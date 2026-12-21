// Verificação em duas etapas da equipe Nodus: obrigatória para quem tem papel nodus (donos e equipe),
// código de 6 dígitos do app autenticador ou código de recuperação. Clientes continuam só com senha.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { criarAgendador } from '../src/agendador.js';
import { criarRegistroDeEventos } from '../src/atualizacoes.js';
import { criarApp } from '../src/app.js';
import { hashSenha, hashToken } from '../src/auth.js';
import { normalizarAgentes } from '../src/config.js';
import { abrirBanco } from '../src/db.js';
import { criarMeta } from '../src/meta.js';
import { criarPosts } from '../src/posts.js';
import { codigoTotp, passoDe } from '../src/totp.js';

const configBase = {
  n8nChave: 'chave-n8n-de-teste-com-24-chars',
  anthropicChave: 'sk-teste',
  graphVersao: 'v26.0',
  humanAgentAprovado: false,
  pausaHoras: 12,
  origens: ['https://arthurfuturedev.github.io'],
  custos: { dolar: 5.75, iof: 0.035, taxaCobranca: 0.0499, vps: 42.99 },
  painelUrl: 'https://arthurfuturedev.github.io/nodus/painel/',
  segredoChave: Buffer.alloc(32, 9).toString('base64'),
  agentes: normalizarAgentes([{ id: 'telles', nome: 'Telles', cliente: 'Edna Telles Imóveis', empresa_id: 'edna', canais: [{ tipo: 'messenger', id: '111', nome: 'Keni', token: 'tok-keni' }] }]),
};

const fetchFalso = async () => new Response(JSON.stringify({ error: { message: 'sem rede no teste' } }), { status: 500 });

async function subir(config) {
  const repo = abrirBanco(':memory:');
  repo.criarEmpresa({ id: 'edna', nome: 'Edna Telles Imóveis' });
  const ids = {
    arthur: repo.criarUsuario({ nome: 'Arthur', email: 'arthur@nodus.com', senha_hash: hashSenha('senha-do-arthur'), papel: 'nodus', dono: true }),
    keni: repo.criarUsuario({ nome: 'Keni', email: 'keni@nodus.com', senha_hash: hashSenha('senha-do-keni-1'), papel: 'nodus', dono: true }),
    lia: repo.criarUsuario({ nome: 'Lia', email: 'lia@nodus.com', senha_hash: hashSenha('senha-da-lia-123'), papel: 'nodus' }),
    edna: repo.criarUsuario({ nome: 'Edna', email: 'edna@imob.com', senha_hash: hashSenha('senha-da-edna'), papel: 'cliente', agentes: ['telles'], empresa_id: 'edna' }),
  };
  const meta = criarMeta({ graphVersao: config.graphVersao, agentes: config.agentes, fetchImpl: fetchFalso });
  let avisarApp = () => {};
  const evento = criarRegistroDeEventos({ repo, avisar: (e, d) => avisarApp(e, d) });
  const posts = criarPosts({ config, repo, meta, evento, fetchImpl: fetchFalso });
  const agendador = criarAgendador({ config, repo, posts, evento, log: {}, opcoesCatalogo: { fetchImpl: fetchFalso, pausaMs: 0 } });
  const app = criarApp({ config, repo, meta, posts, agendador, atualizacoes: null, evento, fetchImpl: fetchFalso });
  avisarApp = app.avisar;
  const servidor = http.createServer((req, res) => app.lidar(req, res));
  await new Promise((ok) => servidor.listen(0, ok));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  async function pedir(caminho, { metodo = 'GET', corpo, token, ip } = {}) {
    const r = await fetch(base + caminho, {
      method: metodo,
      headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(ip ? { 'x-forwarded-for': ip } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const t = await r.text();
    let dados;
    try {
      dados = JSON.parse(t);
    } catch {
      dados = t;
    }
    return { status: r.status, dados };
  }
  const sistema = () => repo.listarEventos({ agentes: [], incluirSemAgente: true, limite: 300 }).map((e) => `${e.nivel}|${e.texto}`);
  return { repo, ids, servidor, pedir, sistema };
}

let s;
before(async () => {
  s = await subir(configBase);
});
after(() => s.servidor.close());

const entrar = (email, senha, extra = {}) => s.pedir('/api/entrar', { metodo: 'POST', corpo: { email, senha, manter: true }, ...extra });

// Código de um passo que ainda não foi usado por esta conta (o servidor recusa repetir).
const ultimo = new Map();
const segredos = new Map();
const reservas = new Map();
function proximoCodigo(segredo, email) {
  const passo = Math.max((ultimo.get(email) ?? -Infinity) + 1, passoDe() - 1);
  // Mais de três entradas da mesma conta em 30 s: usa um código de recuperação, como faria a pessoa.
  if (passo > passoDe() + 1) return reservas.get(email).pop();
  ultimo.set(email, passo);
  return codigoTotp(segredo, passo);
}

const SENHAS = { 'arthur@nodus.com': 'senha-do-arthur', 'keni@nodus.com': 'senha-do-keni-1', 'lia@nodus.com': 'senha-da-lia-123', 'rui@nodus.com': 'senha-do-rui-123' };

async function ativar(token, email) {
  const senha = SENHAS[email];
  const ini = await s.pedir('/api/totp/iniciar', { metodo: 'POST', token, corpo: { senha } });
  assert.equal(ini.status, 200, JSON.stringify(ini.dados));
  const conf = await s.pedir('/api/totp/confirmar', { metodo: 'POST', token, corpo: { senha, codigo: proximoCodigo(ini.dados.segredo, email) } });
  assert.equal(conf.status, 200, JSON.stringify(conf.dados));
  segredos.set(email, ini.dados.segredo);
  reservas.set(email, conf.dados.codigos_recuperacao.slice(5));
  return { segredo: ini.dados.segredo, recuperacao: conf.dados.codigos_recuperacao };
}

async function entrarComCodigo(email, senha) {
  const d = (await entrar(email, senha)).dados.desafio;
  assert.ok(d, `${email} deveria pedir código`);
  const r = await s.pedir('/api/entrar/codigo', { metodo: 'POST', corpo: { desafio: d, codigo: proximoCodigo(segredos.get(email), email) } });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  return r.dados.token;
}

test('equipe sem duas etapas: entra só para ativar; o resto do painel e o aviso ao vivo ficam fechados', async () => {
  const r = await entrar('lia@nodus.com', 'senha-da-lia-123');
  assert.equal(r.status, 200);
  assert.ok(r.dados.token);
  assert.equal(r.dados.usuario.precisa_totp, true);
  const eu = await s.pedir('/api/eu', { token: r.dados.token });
  assert.equal(eu.status, 200);
  assert.equal(eu.dados.usuario.precisa_totp, true);
  assert.deepEqual(eu.dados.agentes, [], 'antes das duas etapas, nem a lista de agentes');
  for (const caminho of ['/api/conversas', '/api/usuarios', '/api/eventos', '/api/empresas']) {
    const x = await s.pedir(caminho, { token: r.dados.token });
    assert.equal(x.status, 403, caminho);
    assert.equal(x.dados.precisa_totp, true, caminho);
  }
  const senha = await s.pedir('/api/senha', { metodo: 'POST', token: r.dados.token, corpo: { atual: 'senha-da-lia-123', nova: 'outra-senha-da-lia' } });
  assert.equal(senha.status, 403, 'nem trocar a senha antes de ativar');
  assert.equal((await s.pedir('/api/sair', { metodo: 'POST', token: r.dados.token })).status, 200);
});

test('ativar: código errado não ativa; o certo ativa, guarda o segredo cifrado, dá 10 códigos de recuperação e derruba os outros aparelhos', async () => {
  const outro = (await entrar('arthur@nodus.com', 'senha-do-arthur')).dados.token;
  const este = (await entrar('arthur@nodus.com', 'senha-do-arthur')).dados.token;
  const ini = await s.pedir('/api/totp/iniciar', { metodo: 'POST', token: este, corpo: { senha: 'senha-do-arthur' } });
  assert.equal(ini.status, 200);
  assert.match(ini.dados.segredo, /^[A-Z2-7]{32}$/);
  segredos.set('arthur@nodus.com', ini.dados.segredo);
  assert.equal(ini.dados.uri, `otpauth://totp/Nodus:arthur%40nodus.com?secret=${ini.dados.segredo}&issuer=Nodus`);

  const guardado = s.repo.usuarioPorId(s.ids.arthur);
  assert.match(guardado.totp_segredo, /^v1:/);
  assert.ok(!guardado.totp_segredo.includes(ini.dados.segredo), 'o banco não guarda o segredo legível');
  assert.equal(guardado.totp_ativo_em, null, 'ainda não ativou');

  const errado = await s.pedir('/api/totp/confirmar', { metodo: 'POST', token: este, corpo: { senha: 'senha-do-arthur', codigo: '000000' } });
  assert.equal(errado.status, 400);
  assert.equal((await s.pedir('/api/conversas', { token: este })).status, 403);

  const conf = await s.pedir('/api/totp/confirmar', { metodo: 'POST', token: este, corpo: { senha: 'senha-do-arthur', codigo: proximoCodigo(ini.dados.segredo, 'arthur@nodus.com') } });
  assert.equal(conf.status, 200);
  assert.equal(conf.dados.codigos_recuperacao.length, 10);
  reservas.set('arthur@nodus.com', conf.dados.codigos_recuperacao.slice(5));
  assert.equal(conf.dados.sessoes_encerradas, 1);
  assert.equal((await s.pedir('/api/conversas', { token: este })).status, 200, 'este aparelho segue, agora completo');
  assert.equal((await s.pedir('/api/eu', { token: outro })).status, 401, 'a sessão aberta só com senha caiu');
  const eu = await s.pedir('/api/eu', { token: este });
  assert.equal(eu.dados.usuario.totp, true);
  assert.equal(eu.dados.usuario.precisa_totp, false);
  assert.equal((await s.pedir('/api/totp/iniciar', { metodo: 'POST', token: este, corpo: { senha: 'senha-do-arthur' } })).status, 409, 'já ativa: não troca o segredo por cima');
  assert.ok(s.sistema().some((t) => /^info\|Arthur ativou a verificação em duas etapas/.test(t)));
  assert.ok(!JSON.stringify(s.repo.usuarioPorId(s.ids.arthur).totp_recuperacao).includes(conf.dados.codigos_recuperacao[0]), 'os códigos de recuperação ficam só como hash');
});

test('ativar pede a senha atual: só com a sessão (aberta antes do deploy, ou roubada) não ativa nem derruba ninguém', async () => {
  const id = s.repo.criarUsuario({ nome: 'Teo', email: 'teo@nodus.com', senha_hash: hashSenha('senha-do-teo-123'), papel: 'nodus' });
  const roubada = (await entrar('teo@nodus.com', 'senha-do-teo-123')).dados.token;
  const doTeo = (await entrar('teo@nodus.com', 'senha-do-teo-123')).dados.token;
  const ip = '203.0.113.70';

  const semSenha = await s.pedir('/api/totp/iniciar', { metodo: 'POST', token: roubada, ip });
  assert.equal(semSenha.status, 400);
  assert.match(semSenha.dados.erro, /senha/);
  const confSemSenha = await s.pedir('/api/totp/confirmar', { metodo: 'POST', token: roubada, ip, corpo: { codigo: '123456' } });
  assert.equal(confSemSenha.status, 400);
  assert.equal(s.repo.usuarioPorId(id).totp_segredo, null, 'sem a senha, nem o segredo pendente é criado');

  // Sem senha e com senha errada contam no limitador, como no login: 8 em 15 minutos bloqueiam o IP e a conta (sem duas etapas).
  for (let i = 0; i < 6; i++) {
    const r = await s.pedir('/api/totp/iniciar', { metodo: 'POST', token: roubada, ip, corpo: { senha: `chute-${i}` } });
    assert.equal(r.status, 400);
    assert.match(r.dados.erro, /senha atual não confere/);
  }
  assert.equal((await s.pedir('/api/totp/iniciar', { metodo: 'POST', token: roubada, ip, corpo: { senha: 'senha-do-teo-123' } })).status, 429, 'a oitava errada bloqueou: nem a certa passa');
  assert.equal((await entrar('teo@nodus.com', 'senha-do-teo-123', { ip: '198.51.100.71' })).status, 429, 'o login da conta também fica bloqueado');
  assert.ok(s.sistema().some((t) => /^aviso\|Login de teo@nodus\.com bloqueado por 15 minutos: 8 senhas erradas seguidas \(último IP 203\.0\.113\.70\)/.test(t)));
  assert.equal((await s.pedir('/api/eu', { token: doTeo })).status, 200, 'a sessão da pessoa de verdade continua aberta');
  assert.equal(s.repo.usuarioPorId(id).totp_ativo_em, null);
});

test('conta com duas etapas só aceita sessão que passou pelo código; a da ativação e a do login com código valem', async () => {
  const id = s.repo.criarUsuario({ nome: 'Rui', email: 'rui@nodus.com', senha_hash: hashSenha('senha-do-rui-123'), papel: 'nodus' });
  const daAtivacao = (await entrar('rui@nodus.com', 'senha-do-rui-123')).dados.token;
  await ativar(daAtivacao, 'rui@nodus.com');
  assert.equal((await s.pedir('/api/conversas', { token: daAtivacao })).status, 200, 'a sessão em que a pessoa ativou continua valendo');
  const comCodigo = await entrarComCodigo('rui@nodus.com', 'senha-do-rui-123');
  assert.equal((await s.pedir('/api/conversas', { token: comCodigo })).status, 200, 'a do login com código também');

  // Sessão sem a marca: como as que o código antigo cria (ex.: depois de voltar o merge e reaplicar), ou qualquer caminho que pule o código.
  s.repo.criarSessao(hashToken('sessao-sem-a-marca-de-duas-etapas'), id, Date.now() + 3_600_000);
  assert.equal((await s.pedir('/api/eu', { token: 'sessao-sem-a-marca-de-duas-etapas' })).status, 401, 'recusada');
  assert.equal(s.repo.sessao(hashToken('sessao-sem-a-marca-de-duas-etapas')), null, 'e apagada');
  assert.equal((await s.pedir('/api/conversas', { token: daAtivacao })).status, 200, 'as marcadas seguem');

  // Cliente não tem duas etapas: a sessão dele não precisa da marca.
  const edna = s.repo.usuarioPorEmail('edna@imob.com');
  s.repo.criarSessao(hashToken('sessao-da-cliente-sem-marca-xyz'), edna.id, Date.now() + 3_600_000);
  assert.equal((await s.pedir('/api/eu', { token: 'sessao-da-cliente-sem-marca-xyz' })).status, 200);
});

test('entrar com duas etapas: a senha certa pede o código; código errado conta, o certo entra e não serve de novo', async () => {
  const { segredo, recuperacao } = await ativar((await entrar('keni@nodus.com', 'senha-do-keni-1')).dados.token, 'keni@nodus.com');
  const r = await entrar('keni@nodus.com', 'senha-do-keni-1');
  assert.equal(r.status, 200);
  assert.equal(r.dados.precisa_codigo, true);
  assert.equal(r.dados.token, undefined, 'sem token antes do código');
  assert.ok(r.dados.desafio);

  const errado = await s.pedir('/api/entrar/codigo', { metodo: 'POST', corpo: { desafio: r.dados.desafio, codigo: '000000' } });
  assert.equal(errado.status, 401);
  assert.equal(errado.dados.tentativas_restantes, 4);

  const codigo = proximoCodigo(segredo, 'keni@nodus.com');
  const certo = await s.pedir('/api/entrar/codigo', { metodo: 'POST', corpo: { desafio: r.dados.desafio, codigo } });
  assert.equal(certo.status, 200);
  assert.ok(certo.dados.token);
  assert.equal(certo.dados.usuario.email, 'keni@nodus.com');
  assert.equal((await s.pedir('/api/conversas', { token: certo.dados.token })).status, 200);
  assert.equal((await s.pedir('/api/entrar/codigo', { metodo: 'POST', corpo: { desafio: r.dados.desafio, codigo } })).status, 401, 'o desafio é de uso único');

  const repetido = await s.pedir('/api/entrar/codigo', { metodo: 'POST', corpo: { desafio: (await entrar('keni@nodus.com', 'senha-do-keni-1')).dados.desafio, codigo } });
  assert.equal(repetido.status, 401, 'o mesmo código de 6 dígitos não entra duas vezes');

  const d = (await entrar('keni@nodus.com', 'senha-do-keni-1')).dados.desafio;
  const comRecuperacao = await s.pedir('/api/entrar/codigo', { metodo: 'POST', corpo: { desafio: d, codigo: recuperacao[0].toUpperCase() } });
  assert.equal(comRecuperacao.status, 200, 'código de recuperação entra');
  assert.equal(comRecuperacao.dados.recuperacao_restantes, 9);
  assert.ok(s.sistema().some((t) => /^aviso\|Keni entrou com um código de recuperação \(restam 9\)/.test(t)));
  const d2 = (await entrar('keni@nodus.com', 'senha-do-keni-1')).dados.desafio;
  assert.equal((await s.pedir('/api/entrar/codigo', { metodo: 'POST', corpo: { desafio: d2, codigo: recuperacao[0] } })).status, 401, 'cada código de recuperação vale uma vez');
});

test('código errado 5 vezes: o desafio morre e a equipe é avisada de que a senha está com outra pessoa', async () => {
  const desafio = (await entrar('keni@nodus.com', 'senha-do-keni-1', { ip: '203.0.113.9' })).dados.desafio;
  for (let i = 0; i < 5; i++) {
    const r = await s.pedir('/api/entrar/codigo', { metodo: 'POST', corpo: { desafio, codigo: '111111' }, ip: '203.0.113.9' });
    assert.equal(r.status, 401);
  }
  const depois = await s.pedir('/api/entrar/codigo', { metodo: 'POST', corpo: { desafio, codigo: '222222' }, ip: '203.0.113.9' });
  assert.equal(depois.status, 401);
  assert.match(depois.dados.erro, /senha de novo/);
  assert.ok(s.sistema().some((t) => /^erro\|Senha certa de keni@nodus\.com, mas o código errou 5 vezes \(IP 203\.0\.113\.9\)/.test(t)));
});

test('cliente continua só com senha e não tem duas etapas', async () => {
  const r = await entrar('edna@imob.com', 'senha-da-edna');
  assert.equal(r.status, 200);
  assert.ok(r.dados.token);
  assert.equal(r.dados.precisa_codigo, undefined);
  assert.equal(r.dados.usuario.precisa_totp, false);
  assert.equal((await s.pedir('/api/conversas', { token: r.dados.token })).status, 200);
  assert.equal((await s.pedir('/api/totp/iniciar', { metodo: 'POST', token: r.dados.token, corpo: { senha: 'senha-da-edna' } })).status, 403);
});

test('zerar as duas etapas: só dono, e só de alguém da equipe (dono só pela VPS)', async () => {
  await ativar((await entrar('lia@nodus.com', 'senha-da-lia-123')).dados.token, 'lia@nodus.com');
  const tokenLia = await entrarComCodigo('lia@nodus.com', 'senha-da-lia-123');
  const usuarios = await s.pedir('/api/usuarios', { token: tokenLia });
  assert.equal(usuarios.status, 200);
  assert.equal(usuarios.dados.find((u) => u.email === 'lia@nodus.com').totp, true);
  assert.equal(usuarios.dados.find((u) => u.email === 'edna@imob.com').totp, false);
  assert.ok(!JSON.stringify(usuarios.dados).includes('v1:'), 'a lista não leva o segredo, nem cifrado');
  assert.equal((await s.pedir(`/api/usuarios/${s.ids.lia}`, { metodo: 'POST', token: tokenLia, corpo: { zerarTotp: true } })).status, 403, 'a equipe não zera, nem a própria');
  const arthur = await entrarComCodigo('arthur@nodus.com', 'senha-do-arthur');
  assert.equal((await s.pedir(`/api/usuarios/${s.ids.keni}`, { metodo: 'POST', token: arthur, corpo: { zerarTotp: true } })).status, 403, 'conta de dono não muda pela API');
  assert.equal((await s.pedir(`/api/usuarios/${s.ids.edna}`, { metodo: 'POST', token: arthur, corpo: { zerarTotp: true } })).status, 400, 'cliente não tem duas etapas');
});

test('dono zera as duas etapas da Lia: as sessões dela caem e ela precisa ativar de novo', async () => {
  const keni = await entrarComCodigo('arthur@nodus.com', 'senha-do-arthur');
  const sessaoLia = s.repo.usuarioPorId(s.ids.lia);
  assert.ok(sessaoLia.totp_ativo_em);
  const r = await s.pedir(`/api/usuarios/${s.ids.lia}`, { metodo: 'POST', token: keni, corpo: { zerarTotp: true } });
  assert.equal(r.status, 200);
  const lia = s.repo.usuarioPorId(s.ids.lia);
  assert.equal(lia.totp_ativo_em, null);
  assert.equal(lia.totp_segredo, null);
  assert.ok(s.sistema().some((t) => /^aviso\|Arthur zerou a verificação em duas etapas de Lia \(lia@nodus\.com\)/.test(t)));
  const depois = await entrar('lia@nodus.com', 'senha-da-lia-123');
  assert.equal(depois.dados.usuario.precisa_totp, true, 'volta a entrar só para ativar');
});

test('cliente promovido a equipe passa a precisar das duas etapas', async () => {
  const keni = await entrarComCodigo('arthur@nodus.com', 'senha-do-arthur');
  const sessao = (await entrar('edna@imob.com', 'senha-da-edna')).dados.token;
  assert.equal((await s.pedir(`/api/usuarios/${s.ids.edna}`, { metodo: 'POST', token: keni, corpo: { papel: 'nodus' } })).status, 200);
  const x = await s.pedir('/api/conversas', { token: sessao });
  assert.equal(x.status, 403);
  assert.equal(x.dados.precisa_totp, true);
  assert.equal((await s.pedir(`/api/usuarios/${s.ids.edna}`, { metodo: 'POST', token: keni, corpo: { papel: 'cliente', agentes: ['telles'] } })).status, 200);
});

test('sem SEGREDO_CHAVE: a equipe não ativa nem usa as duas etapas (fica fechado), e o cliente entra normal', async () => {
  const sem = await subir({ ...configBase, segredoChave: '' });
  try {
    const lia = await sem.pedir('/api/entrar', { metodo: 'POST', corpo: { email: 'lia@nodus.com', senha: 'senha-da-lia-123' } });
    assert.equal(lia.dados.usuario.precisa_totp, true);
    const ini = await sem.pedir('/api/totp/iniciar', { metodo: 'POST', token: lia.dados.token, corpo: { senha: 'senha-da-lia-123' } });
    assert.equal(ini.status, 503);
    assert.match(ini.dados.erro, /SEGREDO_CHAVE/);
    assert.equal((await sem.pedir('/api/conversas', { token: lia.dados.token })).status, 403);
    // Conta que já tinha duas etapas (chave perdida depois): a senha certa não basta.
    sem.repo.guardarTotpPendente(sem.ids.keni, 'v1:AAAA');
    sem.repo.ativarTotp(sem.ids.keni, { passo: 1, recuperacao: [] });
    const keni = await sem.pedir('/api/entrar', { metodo: 'POST', corpo: { email: 'keni@nodus.com', senha: 'senha-do-keni-1' } });
    assert.equal(keni.status, 503);
    assert.equal(keni.dados.token, undefined);
    assert.equal((await sem.pedir('/api/entrar', { metodo: 'POST', corpo: { email: 'edna@imob.com', senha: 'senha-da-edna' } })).status, 200);
  } finally {
    sem.servidor.close();
  }
});
