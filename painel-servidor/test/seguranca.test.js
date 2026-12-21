// Segurança das contas: sessões, separação entre empresas, trilha de auditoria e erros sem detalhe interno.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { criarAgendador } from '../src/agendador.js';
import { criarRegistroDeEventos } from '../src/atualizacoes.js';
import { criarApp } from '../src/app.js';
import { CHAVE_DE_TESTE, entrarNoPainel } from './apoio-duas-etapas.js';
import { hashSenha } from '../src/auth.js';
import { normalizarAgentes } from '../src/config.js';
import { abrirBanco } from '../src/db.js';
import { criarMeta } from '../src/meta.js';
import { criarPosts } from '../src/posts.js';

const config = {
  n8nChave: 'chave-n8n-de-teste-com-24-chars',
  segredoChave: CHAVE_DE_TESTE,
  anthropicChave: 'sk-teste',
  graphVersao: 'v26.0',
  humanAgentAprovado: false,
  pausaHoras: 12,
  origens: ['https://arthurfuturedev.github.io'],
  custos: { dolar: 5.75, iof: 0.035, taxaCobranca: 0.0499, vps: 42.99 },
  painelUrl: 'https://arthurfuturedev.github.io/nodus/painel/',
  agentes: normalizarAgentes([
    { id: 'telles', nome: 'Telles', cliente: 'Edna Telles Imóveis', empresa_id: 'edna', canais: [{ tipo: 'messenger', id: '111', nome: 'Keni', token: 'tok-keni' }] },
    { id: 'ana', nome: 'Ana', cliente: 'Restaurante', empresa_id: 'restaurante', canais: [{ tipo: 'whatsapp', id: '999', nome: 'WhatsApp', token: 'tok-wa' }] },
  ]),
};

const fetchFalso = async () => new Response(JSON.stringify({ error: { message: 'sem rede no teste' } }), { status: 500 });

let servidor;
let base;
let repo;
const sistema = () => repo.listarEventos({ agentes: [], incluirSemAgente: true, limite: 300 }).map((e) => e.texto);

before(async () => {
  repo = abrirBanco(':memory:');
  repo.criarEmpresa({ id: 'edna', nome: 'Edna Telles Imóveis' });
  repo.criarEmpresa({ id: 'restaurante', nome: 'Restaurante' });
  repo.criarUsuario({ nome: 'Arthur', email: 'arthur@nodus.com', senha_hash: hashSenha('senha-do-arthur'), papel: 'nodus', dono: true });
  repo.criarUsuario({ nome: 'Lia', email: 'lia@nodus.com', senha_hash: hashSenha('senha-da-lia-123'), papel: 'nodus' });
  repo.criarUsuario({ nome: 'Edna', email: 'edna@imob.com', senha_hash: hashSenha('senha-da-edna'), papel: 'cliente', agentes: ['telles'], empresa_id: 'edna' });
  // Cadastro errado de propósito: acesso da Edna com o agente de outra empresa.
  repo.criarUsuario({ nome: 'Corretor', email: 'corretor@imob.com', senha_hash: hashSenha('senha-do-corretor'), papel: 'cliente', agentes: ['telles', 'ana'], empresa_id: 'edna' });
  const meta = criarMeta({ graphVersao: config.graphVersao, agentes: config.agentes, fetchImpl: fetchFalso });
  let avisarApp = () => {};
  const evento = criarRegistroDeEventos({ repo, avisar: (e, d) => avisarApp(e, d) });
  const posts = criarPosts({ config, repo, meta, evento, fetchImpl: fetchFalso });
  const agendador = criarAgendador({ config, repo, posts, evento, log: {}, opcoesCatalogo: { fetchImpl: fetchFalso, pausaMs: 0 } });
  const app = criarApp({ config, repo, meta, posts, agendador, atualizacoes: null, evento, fetchImpl: fetchFalso });
  avisarApp = app.avisar;
  servidor = http.createServer((req, res) => app.lidar(req, res));
  await new Promise((ok) => servidor.listen(0, ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(() => servidor.close());

async function pedir(caminho, { metodo = 'GET', corpo, token, cabecalhos = {} } = {}) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...cabecalhos },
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

async function entrar(email, senha) {
  const r = await entrarNoPainel(base, { email, senha, manter: true });
  assert.equal(r.status, 200, `login de ${email}`);
  return r.dados.token;
}

test('trocar a senha derruba os outros aparelhos e mantém este', async () => {
  const celular = await entrar('edna@imob.com', 'senha-da-edna');
  const computador = await entrar('edna@imob.com', 'senha-da-edna');
  const r = await pedir('/api/senha', { metodo: 'POST', token: celular, corpo: { atual: 'senha-da-edna', nova: 'senha-nova-da-edna' } });
  assert.equal(r.status, 200);
  assert.equal(r.dados.sessoes_encerradas, 1);
  assert.equal((await pedir('/api/eu', { token: celular })).status, 200, 'quem trocou continua dentro');
  assert.equal((await pedir('/api/eu', { token: computador })).status, 401, 'a sessão do outro aparelho caiu');
  assert.ok(sistema().some((t) => /Edna trocou a própria senha e 1 sessão/.test(t)));
});

test('cliente nunca vê agente de outra empresa, mesmo com cadastro errado', async () => {
  const token = await entrar('corretor@imob.com', 'senha-do-corretor');
  const eu = await pedir('/api/eu', { token });
  assert.deepEqual(eu.dados.agentes.map((a) => a.id), ['telles']);
  assert.equal((await pedir('/api/conversas?agente_id=ana', { token })).status, 404);
});

test('API recusa acesso de cliente com agentes de duas empresas', async () => {
  const lia = await entrar('lia@nodus.com', 'senha-da-lia-123');
  const misturado = await pedir('/api/usuarios', { metodo: 'POST', token: lia, corpo: { nome: 'X', email: 'x@imob.com', papel: 'cliente', agentes: ['telles', 'ana'] } });
  assert.equal(misturado.status, 400);
  assert.match(misturado.dados.erro, /uma empresa/);

  const certo = await pedir('/api/usuarios', { metodo: 'POST', token: lia, corpo: { nome: 'Y', email: 'y@imob.com', papel: 'cliente', agentes: ['telles'] } });
  assert.equal(certo.status, 200);
  const edna = repo.usuarioPorEmail('edna@imob.com');
  const mudar = await pedir(`/api/usuarios/${edna.id}`, { metodo: 'POST', token: lia, corpo: { agentes: ['ana'] } });
  assert.equal(mudar.status, 400, 'acesso da empresa Edna não recebe agente do restaurante');
});

test('criar, gerar senha e remover acesso ficam registrados para a equipe', async () => {
  const arthur = await entrar('arthur@nodus.com', 'senha-do-arthur');
  const novo = await pedir('/api/usuarios', { metodo: 'POST', token: arthur, corpo: { nome: 'Bia', email: 'bia@rest.com', papel: 'cliente', agentes: ['ana'] } });
  assert.equal(novo.status, 200);
  await pedir(`/api/usuarios/${novo.dados.id}`, { metodo: 'POST', token: arthur, corpo: { novaSenha: true } });
  await pedir(`/api/usuarios/${novo.dados.id}/remover`, { metodo: 'POST', token: arthur });
  const textos = sistema().join('\n');
  assert.match(textos, /Arthur criou o acesso de Bia \(bia@rest\.com, cliente\)/);
  assert.match(textos, /Arthur gerou uma senha nova para Bia/);
  assert.match(textos, /Arthur removeu o acesso de Bia/);

  // A cliente não enxerga a trilha da equipe.
  const edna = await entrar('edna@imob.com', 'senha-nova-da-edna');
  const eventos = await pedir('/api/atividade', { token: edna });
  assert.ok(!JSON.stringify(eventos.dados).includes('bia@rest.com'));
});

test('senha errada repetida bloqueia o login do cliente e avisa a equipe uma vez só', async () => {
  // Conta sem duas etapas (cliente). Quem tem duas etapas não é bloqueado por e-mail: ver test/bloqueio.test.js.
  repo.criarUsuario({ nome: 'Recepção', email: 'recepcao@imob.com', senha_hash: hashSenha('senha-da-recepcao'), papel: 'cliente', agentes: ['telles'], empresa_id: 'edna' });
  for (let i = 0; i < 8; i++) {
    assert.equal((await pedir('/api/entrar', { metodo: 'POST', corpo: { email: 'recepcao@imob.com', senha: `chute-${i}` }, cabecalhos: { 'x-forwarded-for': '203.0.113.9' } })).status, 401);
  }
  assert.equal((await pedir('/api/entrar', { metodo: 'POST', corpo: { email: 'recepcao@imob.com', senha: 'senha-da-recepcao' }, cabecalhos: { 'x-forwarded-for': '203.0.113.10' } })).status, 429, 'bloqueio é pelo e-mail, não só pelo IP');
  const avisos = sistema().filter((t) => t.startsWith('Login de recepcao@imob.com bloqueado'));
  assert.equal(avisos.length, 1);
  // E-mail que não existe não gera aviso (não vira lista de e-mails chutados).
  for (let i = 0; i < 8; i++) await pedir('/api/entrar', { metodo: 'POST', corpo: { email: 'ninguem@x.com', senha: 'x' }, cabecalhos: { 'x-forwarded-for': `10.0.0.${i}` } });
  assert.ok(!sistema().some((t) => t.includes('ninguem@x.com')));
});

test('erro inesperado não mostra detalhe interno na tela', async () => {
  const arthur = await entrar('arthur@nodus.com', 'senha-do-arthur');
  const original = repo.listarConversas;
  const erroDoConsole = console.error;
  repo.listarConversas = () => {
    throw new Error('SQLITE_CORRUPT: /app/painel-servidor/dados/painel.db');
  };
  console.error = () => {};
  try {
    const r = await pedir('/api/conversas', { token: arthur });
    assert.equal(r.status, 500);
    assert.ok(!r.dados.erro.includes('SQLITE'), 'caminho e erro do banco ficam só no log');
  } finally {
    repo.listarConversas = original;
    console.error = erroDoConsole;
  }
});

test('IP do login: vale o último endereço do X-Forwarded-For (o que o proxy viu), não o que quem chama escreveu', async () => {
  repo.criarUsuario({ nome: 'Vitima', email: 'vitima@imob.com', senha_hash: hashSenha('senha-da-vitima-1'), papel: 'cliente', agentes: ['telles'], empresa_id: 'edna' });
  // Quem ataca escreve o IP da vítima no começo do cabeçalho; o proxy (Traefik) acrescenta o IP real no fim.
  for (let i = 0; i < 8; i++) {
    await pedir('/api/entrar', { metodo: 'POST', corpo: { email: `chute${i}@x.com`, senha: 'x' }, cabecalhos: { 'x-forwarded-for': '198.51.100.50, 203.0.113.66' } });
  }
  const vitima = await pedir('/api/entrar', { metodo: 'POST', corpo: { email: 'vitima@imob.com', senha: 'senha-da-vitima-1' }, cabecalhos: { 'x-forwarded-for': '198.51.100.50' } });
  assert.equal(vitima.status, 200, 'o IP da vítima não fica bloqueado pelos chutes de outra pessoa');

  for (let i = 0; i < 8; i++) {
    await pedir('/api/entrar', { metodo: 'POST', corpo: { email: 'vitima@imob.com', senha: `errada-${i}` }, cabecalhos: { 'x-forwarded-for': `1.2.3.4, 203.0.113.${70 + i}` } });
  }
  const aviso = sistema().find((t) => t.startsWith('Login de vitima@imob.com bloqueado'));
  assert.ok(aviso, 'aviso de bloqueio registrado');
  assert.match(aviso, /último IP 203\.0\.113\.77/);
  assert.ok(!aviso.includes('1.2.3.4'), 'o IP inventado por quem chama não vai para a trilha');
});

/** Abre o canal de avisos ao vivo (/api/eventos) e junta tudo o que chegar. */
function ouvir(token) {
  const recebido = [];
  const req = http.get(`${base}/api/eventos`, { headers: { authorization: `Bearer ${token}` } }, (res) => {
    res.setEncoding('utf8');
    res.on('data', (parte) => recebido.push(parte));
  });
  req.on('error', () => {});
  return { texto: () => recebido.join(''), fechar: () => req.destroy() };
}

test('aviso ao vivo de evento do sistema (sem agente) só vai para a equipe, nunca para o cliente', async () => {
  const cliente = ouvir(await entrar('corretor@imob.com', 'senha-do-corretor'));
  const arthur = await entrar('arthur@nodus.com', 'senha-do-arthur');
  const equipe = ouvir(arthur);
  await new Promise((ok) => setTimeout(ok, 150));
  await pedir('/api/usuarios', { metodo: 'POST', token: arthur, corpo: { nome: 'Caio', email: 'caio@imob.com', papel: 'cliente', agentes: ['telles'] } });
  await new Promise((ok) => setTimeout(ok, 150));
  cliente.fechar();
  equipe.fechar();
  assert.match(equipe.texto(), /"tipo":"sistema"/, 'a equipe recebe o aviso da trilha');
  assert.doesNotMatch(cliente.texto(), /"tipo":"sistema"/, 'o cliente não fica sabendo de acessos criados');
});

test('PORTA_INTERNA=0 desliga a porta interna sem chave (passo final do checklist do n8n)', async () => {
  const { carregarConfig } = await import('../src/config.js');
  const antes = process.env.PORTA_INTERNA;
  try {
    process.env.PORTA_INTERNA = '0';
    assert.equal(carregarConfig().portaInterna, 0);
    delete process.env.PORTA_INTERNA;
    assert.equal(carregarConfig().portaInterna, 3001, 'sem a linha no .env, continua ligada como hoje');
  } finally {
    if (antes === undefined) delete process.env.PORTA_INTERNA;
    else process.env.PORTA_INTERNA = antes;
  }
});
