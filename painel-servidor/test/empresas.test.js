// Área Empresas: cadastro de empresas, agentes no banco, acessos, documentos e logo. Só os donos da Nodus.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import { criarApp } from '../src/app.js';
import { criarRegistroDeEventos } from '../src/atualizacoes.js';
import { hashSenha } from '../src/auth.js';
import { abrirBanco } from '../src/db.js';
import { buscarCnpj, cnpjValido, formatarCnpj, limparCnpj, segmentoDoCnae, SEGMENTOS } from '../src/cnpj.js';
import { criarMeta } from '../src/meta.js';
import { criarRegistro } from '../src/registro.js';

test('repo: empresa, agente salvo, documento e acesso da empresa', () => {
  const repo = abrirBanco(':memory:');
  const id = repo.criarEmpresa({ id: 'horizonte', nome: 'Horizonte', cnpj: '11444777000161', segmento: 'imobiliaria' });
  assert.equal(id, 'horizonte');
  assert.equal(repo.empresaPorCnpj('11444777000161').id, 'horizonte');
  assert.equal(repo.empresa('horizonte').status, 'implantacao');

  repo.atualizarEmpresa('horizonte', { status: 'pausada' });
  const e = repo.empresa('horizonte');
  assert.equal(e.status, 'pausada');
  assert.equal(e.nome, 'Horizonte');
  assert.equal(e.segmento, 'imobiliaria');

  repo.salvarAgente({ id: 'telles', empresa_id: 'horizonte', dados: { id: 'telles', nome: 'Telles', canais: [] } });
  repo.salvarAgente({ id: 'telles', empresa_id: 'horizonte', dados: { id: 'telles', nome: 'Telles 2', canais: [] } });
  const salvos = repo.listarAgentesSalvos();
  assert.equal(salvos.length, 1);
  assert.equal(salvos[0].dados.nome, 'Telles 2');
  assert.equal(salvos[0].empresa_id, 'horizonte');

  const doc = repo.criarDocumento({ empresa_id: 'horizonte', nome: 'Cartão CNPJ', tipo: 'cnpj', mime: 'application/pdf', tamanho: 10, arquivo: 'a.pdf', usuario_id: null });
  assert.equal(repo.documentos('horizonte').length, 1);
  assert.equal(repo.documento(doc).nome, 'Cartão CNPJ');
  repo.apagarDocumento(doc);
  assert.equal(repo.documentos('horizonte').length, 0);

  const u = repo.criarUsuario({ nome: 'Vera', email: 'vera@x.com', senha_hash: hashSenha('senha-da-vera'), papel: 'cliente', agentes: ['telles'], empresa_id: 'horizonte' });
  assert.deepEqual(repo.usuariosDaEmpresa('horizonte').map((x) => x.id), [u]);
  assert.equal(repo.usuarioPorId(u).empresa_id, 'horizonte');
  const outro = repo.criarUsuario({ nome: 'Zé', email: 'ze@x.com', senha_hash: hashSenha('senha-do-ze-1'), papel: 'cliente' });
  repo.definirEmpresaDoUsuario(outro, 'horizonte');
  assert.equal(repo.usuariosDaEmpresa('horizonte').length, 2);
  repo.criarSessao('h1', u, Date.now() + 60_000);
  repo.apagarSessoesDaEmpresa('horizonte');
  assert.equal(repo.sessao('h1'), null);
  assert.equal(repo.listarEmpresas().length, 1);
});

// ---------- Registro vivo de agentes ----------
const LISTA = [
  { id: 'telles', nome: 'Telles', cliente: 'Imobiliária Horizonte', assinatura: 500, canais: [{ tipo: 'messenger', id: 'p1', nome: 'Keni', token: 'EAAtokendapagina' }] },
  { id: 'ana', nome: 'Ana', cliente: 'Sabor da Serra', canais: [{ tipo: 'whatsapp', id: 'w1', nome: 'WhatsApp' }] },
];

test('registro: importa a lista uma vez, cria empresa pelo nome do cliente e liga os acessos', () => {
  const repo = abrirBanco(':memory:');
  const u = repo.criarUsuario({ nome: 'Vera', email: 'vera@x.com', senha_hash: hashSenha('senha-da-vera'), papel: 'cliente', agentes: ['telles'] });
  const registro = criarRegistro({ repo });
  assert.equal(registro.importarLista(LISTA), true);
  const empresas = repo.listarEmpresas();
  assert.equal(empresas.length, 2);
  const horizonte = empresas.find((e) => e.nome === 'Imobiliária Horizonte');
  assert.equal(horizonte.id, 'imobiliaria-horizonte');
  assert.equal(horizonte.status, 'ativa');
  assert.equal(horizonte.segmento, 'imobiliaria');
  assert.equal(empresas.find((e) => e.nome === 'Sabor da Serra').segmento, 'outro');
  assert.equal(registro.get('telles').empresa_id, horizonte.id);
  assert.equal(registro.get('telles').canais[0].token, 'EAAtokendapagina');
  assert.equal(repo.usuarioPorId(u).empresa_id, horizonte.id);

  assert.equal(registro.importarLista(LISTA), false);
  assert.equal(repo.listarEmpresas().length, 2);
  assert.equal(criarRegistro({ repo }).lista().length, 2, 'depois de reiniciar, os agentes vêm do banco');
  assert.equal(registro.importarArquivo('/nao/existe/agentes.json'), false);
});

test('registro: nome do cliente vem da empresa', () => {
  const repo = abrirBanco(':memory:');
  const registro = criarRegistro({ repo });
  registro.importarLista(LISTA);
  repo.atualizarEmpresa('imobiliaria-horizonte', { nome: 'Horizonte Imobiliária' });
  registro.recarregar();
  assert.equal(registro.get('telles').cliente, 'Horizonte Imobiliária');
});

test('registro: canal repetido em dois agentes é recusado e nada muda', () => {
  const repo = abrirBanco(':memory:');
  const registro = criarRegistro({ repo });
  registro.importarLista(LISTA);
  let mudou = 0;
  registro.aoMudar(() => mudou++);
  assert.throws(() => registro.salvarAgente({ id: 'novo', nome: 'Novo', canais: [{ tipo: 'messenger', id: 'p1', nome: 'X' }] }, 'imobiliaria-horizonte'), /p1/);
  assert.equal(registro.get('novo'), undefined);
  assert.equal(repo.listarAgentesSalvos().length, 2);
  assert.throws(() => registro.salvarAgente({ id: 'novo', nome: 'Novo', fluxo: 'javascript:alert(1)', canais: [] }, 'imobiliaria-horizonte'), /fluxo/);
  assert.equal(mudou, 0);
});

test('registro: agente salvo vale na hora, inclusive para o meta, e o token antigo fica', () => {
  const repo = abrirBanco(':memory:');
  const registro = criarRegistro({ repo });
  registro.importarLista(LISTA);
  const meta = criarMeta({ graphVersao: 'v26.0', agentes: registro.lista() });
  registro.aoMudar((lista) => meta.recarregar(lista));
  const mapa = registro.mapa;
  const novo = registro.salvarAgente({ id: 'eliel', nome: 'Eliel', fluxo: 'https://n8n.exemplo.com/workflow/abc', canais: [{ tipo: 'messenger', id: 'p9', nome: 'Eliel' }] }, 'imobiliaria-horizonte');
  assert.equal(novo.cliente, 'Imobiliária Horizonte');
  assert.equal(novo.fluxo, 'https://n8n.exemplo.com/workflow/abc');
  assert.equal(registro.mapa, mapa);
  assert.ok(mapa.has('eliel'));
  assert.equal(meta.agenteDoCanal('p9'), 'eliel');
  // Editar sem mandar o token (a tela nunca recebe o token) mantém o token salvo.
  registro.salvarAgente({ id: 'telles', nome: 'Telles', canais: [{ tipo: 'messenger', id: 'p1', nome: 'Página do Keni' }] }, 'imobiliaria-horizonte');
  assert.equal(registro.get('telles').canais[0].token, 'EAAtokendapagina');
  assert.equal(registro.get('telles').canais[0].nome, 'Página do Keni');
  assert.equal(registro.get('telles').assinatura, 500, 'o que a tela não mandou continua igual');
});

// ---------- CNPJ ----------
test('cnpj: dígitos verificadores', () => {
  assert.equal(limparCnpj('11.444.777/0001-61'), '11444777000161');
  assert.equal(cnpjValido('11.444.777/0001-61'), true);
  assert.equal(cnpjValido('11.444.777/0001-62'), false);
  assert.equal(cnpjValido('11111111111111'), false);
  assert.equal(cnpjValido('123'), false);
  assert.equal(formatarCnpj('11444777000161'), '11.444.777/0001-61');
});

test('cnpj: segmento pelo CNAE', () => {
  assert.equal(segmentoDoCnae(6822600), 'imobiliaria');
  assert.equal(segmentoDoCnae('5611-2/01'), 'alimentacao');
  assert.equal(segmentoDoCnae('4744001'), 'madeireira');
  assert.equal(segmentoDoCnae('1610203'), 'madeireira');
  assert.equal(segmentoDoCnae('9999999'), 'outro');
  assert.ok(SEGMENTOS.imobiliaria && SEGMENTOS.alimentacao && SEGMENTOS.madeireira && SEGMENTOS.outro);
});

test('cnpj: busca na BrasilAPI e sugere segmento', async () => {
  let pedido;
  const fetchFalso = async (url) => {
    pedido = String(url);
    return new Response(
      JSON.stringify({
        cnpj: '11444777000161',
        razao_social: 'IMOBILIARIA EXEMPLO LTDA',
        nome_fantasia: 'IMOBILIARIA EXEMPLO',
        cnae_fiscal: 6822600,
        cnae_fiscal_descricao: 'Gestão e administração da propriedade imobiliária',
        descricao_tipo_de_logradouro: 'AVENIDA',
        logradouro: 'DAS FLORES',
        numero: '100',
        complemento: 'SALA 1',
        bairro: 'CENTRO',
        cep: '78300000',
        uf: 'MT',
        municipio: 'TANGARA DA SERRA',
        ddd_telefone_1: '6533330000',
        email: 'contato@imobiliaria.example',
        descricao_situacao_cadastral: 'ATIVA',
        data_inicio_atividade: '2020-01-15',
      }),
      { status: 200 },
    );
  };
  const d = await buscarCnpj('11.444.777/0001-61', fetchFalso);
  assert.match(pedido, /brasilapi\.com\.br\/api\/cnpj\/v1\/11444777000161$/);
  assert.equal(d.cnpj, '11444777000161');
  assert.equal(d.razao_social, 'IMOBILIARIA EXEMPLO LTDA');
  assert.equal(d.nome, 'Imobiliaria Exemplo');
  assert.equal(d.segmento, 'imobiliaria');
  assert.equal(d.endereco, 'Avenida das Flores, 100, Sala 1, Centro');
  assert.equal(d.cidade, 'Tangara da Serra');
  assert.equal(d.uf, 'MT');
  assert.equal(d.cep, '78300-000');
  assert.equal(d.telefone, '(65) 3333-0000');
  assert.equal(d.email, 'contato@imobiliaria.example');
  assert.equal(d.situacao, 'ATIVA');
  await assert.rejects(buscarCnpj('11444777000162', fetchFalso), /inválido/);
  await assert.rejects(buscarCnpj('11444777000161', async () => new Response('{}', { status: 404 })), /não achei/i);
});

test('cnpj: manda User-Agent e, se a BrasilAPI recusar (429), tenta a Minha Receita', async () => {
  const pedidos = [];
  const fetchFalso = async (url, init) => {
    pedidos.push({ url: String(url), ua: init?.headers?.['user-agent'] });
    if (/brasilapi/.test(String(url))) return new Response('{"message":"Too Many Requests"}', { status: 429 });
    return new Response(JSON.stringify({ razao_social: 'IMOBILIARIA EXEMPLO LTDA', nome_fantasia: 'IMOBILIARIA EXEMPLO', cnae_fiscal: 6822600, municipio: 'TANGARA DA SERRA', uf: 'MT' }), { status: 200 });
  };
  const d = await buscarCnpj('11444777000161', fetchFalso);
  assert.equal(d.razao_social, 'IMOBILIARIA EXEMPLO LTDA');
  assert.equal(d.segmento, 'imobiliaria');
  assert.equal(pedidos.length, 2);
  assert.match(pedidos[1].url, /^https:\/\/minhareceita\.org\/11444777000161$/);
  assert.ok(pedidos.every((p) => p.ua && !/^node$/i.test(p.ua)), 'sem User-Agent próprio a BrasilAPI responde 429');
});

// ---------- Rotas (HTTP) ----------
describe('rotas de empresas', () => {
  const config = {
    n8nChave: 'chave-n8n-de-teste-com-24-chars',
    anthropicAdminChave: '',
    graphVersao: 'v26.0',
    pausaHoras: 12,
    origens: [],
    custos: { dolar: 5.75, iof: 0.035, taxaCobranca: 0.0499, vps: 42.99 },
    agentes: [],
    arquivosDir: fs.mkdtempSync(path.join(os.tmpdir(), 'nodus-arquivos-')),
  };
  const RECEITA = { razao_social: 'MADEIREIRA PINHEIRO LTDA', nome_fantasia: 'MADEIREIRA PINHEIRO', cnae_fiscal: 4744001, municipio: 'TANGARA DA SERRA', uf: 'MT' };
  const fetchFalso = async (url) =>
    /brasilapi/.test(String(url)) ? new Response(JSON.stringify(RECEITA), { status: 200 }) : new Response('{"error":{"message":"sem rede"}}', { status: 500 });
  let repo, registro, app, externo, interno, B, I;
  const tokens = {};

  async function pedir(base, caminho, { metodo = 'GET', corpo, quem } = {}) {
    const r = await fetch(base + caminho, {
      method: metodo,
      headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...(quem ? { authorization: `Bearer ${tokens[quem]}` } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    return { status: r.status, dados: await r.json().catch(() => null) };
  }
  const entrar = async (quem, email, senha) => {
    const r = await pedir(B, '/api/entrar', { metodo: 'POST', corpo: { email, senha } });
    tokens[quem] = r.dados?.token;
    return r;
  };
  async function subir(caminho, bytes, quem, tipo = 'application/octet-stream') {
    const r = await fetch(B + caminho, { method: 'POST', headers: { authorization: `Bearer ${tokens[quem]}`, 'content-type': tipo }, body: bytes });
    return { status: r.status, dados: await r.json().catch(() => null) };
  }
  async function pedirNa(empresa, caminho, quem) {
    const r = await fetch(B + caminho, { headers: { authorization: `Bearer ${tokens[quem]}`, 'x-empresa': empresa } });
    return { status: r.status, dados: await r.json().catch(() => null) };
  }
  const baixar = (caminho, quem) => fetch(B + caminho, { headers: { authorization: `Bearer ${tokens[quem]}` } });
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('resto-do-png')]);
  const mensagem = (pagina_id, contato_id) => pedir(I, '/api/n8n/mensagem-recebida', { metodo: 'POST', corpo: { pagina_id, contato_id, texto: 'Oi' } });

  before(async () => {
    repo = abrirBanco(':memory:');
    repo.criarUsuario({ nome: 'Arthur', email: 'arthur@nodus.com', senha_hash: hashSenha('senha-do-arthur'), papel: 'nodus', dono: true });
    repo.criarUsuario({ nome: 'Bia', email: 'bia@nodus.com', senha_hash: hashSenha('senha-da-bia-1'), papel: 'nodus' });
    repo.criarUsuario({ nome: 'Rafael', email: 'rafael@horizonte.exemplo', senha_hash: hashSenha('senha-do-rafael'), papel: 'cliente', agentes: ['telles'] });
    registro = criarRegistro({ repo });
    registro.importarLista(LISTA);
    const meta = criarMeta({ graphVersao: config.graphVersao, agentes: registro.lista(), fetchImpl: fetchFalso });
    registro.aoMudar((lista) => meta.recarregar(lista));
    let avisar = () => {};
    const evento = criarRegistroDeEventos({ repo, avisar: (e, d) => avisar(e, d) });
    // Valor real da Anthropic ligado, como na produção: a conta por empresa precisa bater com ele.
    const mes = new Date().toLocaleDateString('sv', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
    const atualizacoes = { cambio: () => ({ dolar: 5.5, iof: 0.035, fonte: 'teste', em: 1 }), custoReal: () => ({ ligado: true, mes, usd: 7, ate: Date.now(), em: Date.now(), porWorkspace: {} }) };
    app = criarApp({ config, repo, meta, registro, evento, atualizacoes, fetchImpl: fetchFalso });
    avisar = app.avisar;
    externo = http.createServer((req, res) => app.lidar(req, res));
    interno = http.createServer((req, res) => app.lidarInterno(req, res));
    await new Promise((ok) => externo.listen(0, ok));
    await new Promise((ok) => interno.listen(0, ok));
    B = `http://127.0.0.1:${externo.address().port}`;
    I = `http://127.0.0.1:${interno.address().port}`;
    await entrar('arthur', 'arthur@nodus.com', 'senha-do-arthur');
    await entrar('bia', 'bia@nodus.com', 'senha-da-bia-1');
    await entrar('rafael', 'rafael@horizonte.exemplo', 'senha-do-rafael');
  });
  after(() => {
    app.fechar();
    externo.close();
    interno.close();
  });

  test('empresas: só donos', async () => {
    assert.equal((await pedir(B, '/api/empresas', { quem: 'bia' })).status, 403);
    assert.equal((await pedir(B, '/api/empresas', { quem: 'rafael' })).status, 403);
    assert.equal((await pedir(B, '/api/empresas/imobiliaria-horizonte', { quem: 'rafael' })).status, 403);
    assert.equal((await pedir(B, '/api/cnpj/11444777000161', { quem: 'bia' })).status, 403);
    const r = await pedir(B, '/api/empresas', { quem: 'arthur' });
    assert.equal(r.status, 200);
    const horizonte = r.dados.find((e) => e.id === 'imobiliaria-horizonte');
    assert.equal(horizonte.mensalidade, 500);
    assert.deepEqual(horizonte.agentes.map((a) => a.id), ['telles']);
    assert.equal(horizonte.acessos, 1);
    assert.equal(horizonte.segmento_nome, 'Imobiliária');
    assert.equal(horizonte.implantacao.total, 6);
  });

  test('empresas: cria, recusa CNPJ inválido e repetido', async () => {
    assert.equal((await pedir(B, '/api/empresas', { metodo: 'POST', quem: 'arthur', corpo: { nome: 'Madeireira Pinheiro', cnpj: '11.222.333/0001-82' } })).status, 400);
    const r = await pedir(B, '/api/empresas', { metodo: 'POST', quem: 'arthur', corpo: { nome: 'Madeireira Pinheiro', cnpj: '11.222.333/0001-81', segmento: 'madeireira', uf: 'mt' } });
    assert.equal(r.status, 200);
    assert.equal(r.dados.empresa.id, 'madeireira-pinheiro');
    assert.equal(r.dados.empresa.status, 'implantacao');
    assert.equal(r.dados.empresa.cnpj, '11222333000181');
    assert.equal(r.dados.empresa.cnpj_formatado, '11.222.333/0001-81');
    assert.equal(r.dados.empresa.uf, 'MT');
    assert.equal((await pedir(B, '/api/empresas', { metodo: 'POST', quem: 'arthur', corpo: { nome: 'Outra', cnpj: '11222333000181' } })).status, 409);
    const e = await pedir(B, '/api/empresas/imobiliaria-horizonte', { metodo: 'POST', quem: 'arthur', corpo: { cnpj: '11.444.777/0001-61', razao_social: 'IMOBILIARIA EXEMPLO LTDA', responsavel: 'Horizonte' } });
    assert.equal(e.status, 200);
    assert.equal(e.dados.implantacao.find((p) => p.chave === 'dados').feito, true);
    assert.equal(e.dados.implantacao.find((p) => p.chave === 'acesso').feito, true);
    const busca = await pedir(B, '/api/cnpj/11222333000181', { quem: 'arthur' });
    assert.equal(busca.status, 200);
    assert.equal(busca.dados.nome, 'Madeireira Pinheiro');
    assert.equal(busca.dados.segmento, 'madeireira');
  });

  test('empresas: agente novo responde na hora e os acessos da empresa passam a vê-lo', async () => {
    const r = await pedir(B, '/api/empresas/imobiliaria-horizonte/agentes', {
      metodo: 'POST',
      quem: 'arthur',
      corpo: { nome: 'Eliel', assinatura: 300, fluxo: 'https://n8n.exemplo.com/workflow/abc', canais: [{ tipo: 'messenger', id: 'p9', nome: 'Página do Eliel' }] },
    });
    assert.equal(r.status, 200);
    assert.equal(r.dados.agente.id, 'eliel');
    const m = await mensagem('p9', 'c-eliel');
    assert.equal(m.status, 200);
    assert.equal(m.dados.agente_id, 'eliel');
    const eu = await pedir(B, '/api/eu', { quem: 'rafael' });
    assert.ok(eu.dados.agentes.some((a) => a.id === 'eliel'));
    const repetido = await pedir(B, '/api/empresas/imobiliaria-horizonte/agentes', { metodo: 'POST', quem: 'arthur', corpo: { nome: 'Outro', canais: [{ tipo: 'messenger', id: 'p9', nome: 'X' }] } });
    assert.equal(repetido.status, 400);
    assert.match(repetido.dados.erro, /p9/);
    assert.equal((await pedir(B, '/api/agentes/eliel', { metodo: 'POST', quem: 'rafael', corpo: { nome: 'Hack' } })).status, 403);
    const editado = await pedir(B, '/api/agentes/eliel', { metodo: 'POST', quem: 'arthur', corpo: { assinatura: 350 } });
    assert.equal(editado.status, 200);
    assert.equal(registro.get('eliel').assinatura, 350);
    assert.equal(registro.get('eliel').nome, 'Eliel');
  });

  test('empresas: pausada não deixa o agente responder', async () => {
    await pedir(B, '/api/empresas/imobiliaria-horizonte', { metodo: 'POST', quem: 'arthur', corpo: { status: 'pausada' } });
    assert.equal((await mensagem('p1', 'c-pausa')).dados.agente_deve_responder, false);
    await pedir(B, '/api/empresas/imobiliaria-horizonte', { metodo: 'POST', quem: 'arthur', corpo: { status: 'ativa' } });
    assert.equal((await mensagem('p1', 'c-pausa')).dados.agente_deve_responder, true);
    assert.equal((await pedir(B, '/api/empresas/imobiliaria-horizonte', { metodo: 'POST', quem: 'arthur', corpo: { status: 'qualquer' } })).status, 400);
  });

  test('empresas: arquivada derruba a sessão e bloqueia o login do cliente', async () => {
    assert.equal((await pedir(B, '/api/eu', { quem: 'rafael' })).status, 200);
    await pedir(B, '/api/empresas/imobiliaria-horizonte', { metodo: 'POST', quem: 'arthur', corpo: { status: 'arquivada' } });
    assert.equal((await pedir(B, '/api/eu', { quem: 'rafael' })).status, 401);
    const login = await entrar('rafael', 'rafael@horizonte.exemplo', 'senha-do-rafael');
    assert.equal(login.status, 403);
    assert.match(login.dados.erro, /encerrado/);
    await pedir(B, '/api/empresas/imobiliaria-horizonte', { metodo: 'POST', quem: 'arthur', corpo: { status: 'ativa' } });
    assert.equal((await entrar('rafael', 'rafael@horizonte.exemplo', 'senha-do-rafael')).status, 200);
  });

  test('empresas: token do canal não sai na ficha nem na lista', async () => {
    const ficha = await pedir(B, '/api/empresas/imobiliaria-horizonte', { quem: 'arthur' });
    assert.equal(ficha.status, 200);
    assert.ok(!JSON.stringify(ficha.dados).includes('EAAtokendapagina'));
    assert.equal(ficha.dados.agentes.find((a) => a.id === 'telles').canais[0].temToken, true);
    assert.ok(!JSON.stringify((await pedir(B, '/api/empresas', { quem: 'arthur' })).dados).includes('EAAtokendapagina'));
  });

  test('acessos: acesso criado na empresa vê todos os agentes dela', async () => {
    const r = await pedir(B, '/api/usuarios', { metodo: 'POST', quem: 'arthur', corpo: { nome: 'Vera', email: 'vera@horizonte.exemplo', empresa_id: 'imobiliaria-horizonte' } });
    assert.equal(r.status, 200);
    const u = repo.usuarioPorId(r.dados.id);
    assert.equal(u.empresa_id, 'imobiliaria-horizonte');
    assert.deepEqual(repo.agentesDoUsuario(u.id).sort(), ['eliel', 'telles']);
    assert.equal((await pedir(B, '/api/usuarios', { metodo: 'POST', quem: 'arthur', corpo: { nome: 'X', email: 'x@x.com', empresa_id: 'nao-existe' } })).status, 404);
  });

  test('documentos: sobe PDF, lista, baixa igual e apaga', async () => {
    const r = await subir('/api/empresas/imobiliaria-horizonte/documentos?nome=Cart%C3%A3o%20CNPJ&tipo=cnpj', PDF, 'arthur', 'application/pdf');
    assert.equal(r.status, 200);
    assert.equal(r.dados.documento.nome, 'Cartão CNPJ');
    assert.equal(r.dados.documento.tipo, 'cnpj');
    assert.equal(r.dados.documento.mime, 'application/pdf');
    assert.equal(r.dados.documento.tamanho, PDF.length);
    const id = r.dados.documento.id;
    assert.equal((await pedir(B, '/api/empresas/imobiliaria-horizonte', { quem: 'arthur' })).dados.documentos.length, 1);
    const b = await baixar(`/api/empresas/imobiliaria-horizonte/documentos/${id}`, 'arthur');
    assert.equal(b.status, 200);
    assert.equal(b.headers.get('content-type'), 'application/pdf');
    assert.match(b.headers.get('content-disposition'), /Cart%C3%A3o%20CNPJ\.pdf/);
    assert.ok(Buffer.from(await b.arrayBuffer()).equals(PDF));
    assert.equal((await pedir(B, `/api/empresas/imobiliaria-horizonte/documentos/${id}/apagar`, { metodo: 'POST', quem: 'arthur' })).status, 200);
    assert.equal((await pedir(B, '/api/empresas/imobiliaria-horizonte', { quem: 'arthur' })).dados.documentos.length, 0);
    assert.deepEqual(fs.readdirSync(path.join(config.arquivosDir, 'imobiliaria-horizonte')).filter((n) => n.endsWith('.pdf')), []);
  });

  test('documentos: recusa conteúdo que não é PDF, JPG ou PNG, e arquivo grande demais', async () => {
    const exe = Buffer.from('MZ\x90\x00 isto é um programa');
    const r = await subir('/api/empresas/imobiliaria-horizonte/documentos?nome=contrato.pdf', exe, 'arthur', 'application/pdf');
    assert.equal(r.status, 400);
    assert.match(r.dados.erro, /PDF, JPG ou PNG/);
    const grande = Buffer.concat([PDF, Buffer.alloc(16 * 1024 * 1024)]);
    assert.equal((await subir('/api/empresas/imobiliaria-horizonte/documentos?nome=grande', grande, 'arthur', 'application/pdf')).status, 413);
    assert.equal((await pedir(B, '/api/empresas/imobiliaria-horizonte', { quem: 'arthur' })).dados.documentos.length, 0);
  });

  test('documentos: só donos sobem e baixam', async () => {
    const r = await subir('/api/empresas/imobiliaria-horizonte/documentos?nome=Contrato%20social&tipo=contrato', PDF, 'arthur', 'application/pdf');
    const id = r.dados.documento.id;
    assert.equal((await baixar(`/api/empresas/imobiliaria-horizonte/documentos/${id}`, 'rafael')).status, 403);
    assert.equal((await baixar(`/api/empresas/imobiliaria-horizonte/documentos/${id}`, 'bia')).status, 403);
    assert.equal((await subir('/api/empresas/imobiliaria-horizonte/documentos?nome=x', PDF, 'rafael', 'application/pdf')).status, 403);
    assert.equal((await baixar('/api/empresas/madeireira-pinheiro/documentos/' + id, 'arthur')).status, 404, 'documento de outra empresa não abre pelo endereço errado');
  });

  test('logo: sobe PNG e devolve com o tipo certo', async () => {
    assert.equal((await baixar('/api/empresas/imobiliaria-horizonte/logo', 'arthur')).status, 404);
    assert.equal((await subir('/api/empresas/imobiliaria-horizonte/logo', PDF, 'arthur', 'image/png')).status, 400);
    const r = await subir('/api/empresas/imobiliaria-horizonte/logo', PNG, 'arthur', 'image/png');
    assert.equal(r.status, 200);
    assert.equal(r.dados.empresa.tem_logo, true);
    const b = await baixar('/api/empresas/imobiliaria-horizonte/logo', 'arthur');
    assert.equal(b.status, 200);
    assert.equal(b.headers.get('content-type'), 'image/png');
    assert.ok(Buffer.from(await b.arrayBuffer()).equals(PNG));
    await subir('/api/empresas/imobiliaria-horizonte/logo', PNG, 'arthur', 'image/png');
    assert.equal(fs.readdirSync(path.join(config.arquivosDir, 'imobiliaria-horizonte')).filter((n) => n.startsWith('logo')).length, 1, 'a logo antiga é apagada');
    assert.equal((await baixar('/api/empresas/imobiliaria-horizonte/logo', 'bia')).status, 403, 'equipe que não é dona não baixa');
    // Arquivo sumiu do disco (backup restaurado pela metade): 404, não erro do servidor.
    for (const n of fs.readdirSync(path.join(config.arquivosDir, 'imobiliaria-horizonte'))) if (n.startsWith('logo')) fs.rmSync(path.join(config.arquivosDir, 'imobiliaria-horizonte', n));
    assert.equal((await baixar('/api/empresas/imobiliaria-horizonte/logo', 'arthur')).status, 404);
  });

  test('empresas: UF com mais de duas letras é recusada, não cortada', async () => {
    const r = await pedir(B, '/api/empresas/imobiliaria-horizonte', { metodo: 'POST', quem: 'arthur', corpo: { uf: 'Mato Grosso' } });
    assert.equal(r.status, 400);
    assert.notEqual(repo.empresa('imobiliaria-horizonte').uf, 'MA');
  });

  test('conversa: só o dono apaga os dados de um contato (pedido LGPD)', async () => {
    const { conversa_id } = (await mensagem('p1', 'c-apagar')).dados;
    assert.equal((await pedir(B, `/api/conversas/${conversa_id}/apagar`, { metodo: 'POST', quem: 'rafael' })).status, 403);
    assert.equal((await pedir(B, `/api/conversas/${conversa_id}/apagar`, { metodo: 'POST', quem: 'bia' })).status, 403);
    assert.equal((await pedir(B, `/api/conversas/${conversa_id}/apagar`, { metodo: 'POST', quem: 'arthur' })).status, 200);
    assert.equal((await pedir(B, `/api/conversas/${conversa_id}`, { quem: 'arthur' })).status, 404);
    assert.equal(repo.conversaPorId(conversa_id), null);
  });

  test('escopo: com x-empresa o dono vê só os agentes e conversas daquela empresa; o cliente ignora o cabeçalho', async () => {
    await mensagem('w1', 'c-ana');
    await mensagem('p1', 'c-telles');
    const tudo = await pedir(B, '/api/conversas', { quem: 'arthur' });
    assert.ok(tudo.dados.some((c) => c.agente_id === 'ana') && tudo.dados.some((c) => c.agente_id === 'telles'));
    const horizonte = await pedirNa('imobiliaria-horizonte', '/api/conversas', 'arthur');
    assert.ok(horizonte.dados.length > 0);
    assert.ok(horizonte.dados.every((c) => c.agente_id !== 'ana'));
    const eu = await pedirNa('imobiliaria-horizonte', '/api/eu', 'arthur');
    assert.deepEqual(eu.dados.agentes.map((a) => a.id).sort(), ['eliel', 'telles']);
    assert.equal(eu.dados.empresa.id, 'imobiliaria-horizonte');
    assert.equal(eu.dados.agentes[0].empresa_id, 'imobiliaria-horizonte');
    assert.equal((await pedirNa('nao-existe', '/api/eu', 'arthur')).dados.agentes.length, 0);
    // O número do menu respeita o mesmo escopo.
    const fila = async (empresa, quem) => (await pedirNa(empresa, '/api/fila', quem)).dados.esperando;
    const antes = [await fila('imobiliaria-horizonte', 'arthur'), await fila('sabor-da-serra', 'arthur'), await fila('imobiliaria-horizonte', 'rafael')];
    repo.passarParaEquipe(tudo.dados.find((c) => c.agente_id === 'telles' && c.situacao === 'ia').id);
    assert.deepEqual([await fila('imobiliaria-horizonte', 'arthur'), await fila('sabor-da-serra', 'arthur'), await fila('sabor-da-serra', 'rafael')], [antes[0] + 1, antes[1], antes[2] + 1]);
    const cliente = await pedirNa('sabor-da-serra', '/api/eu', 'rafael');
    assert.ok(cliente.dados.agentes.every((a) => a.empresa_id === 'imobiliaria-horizonte'), 'cliente não troca de empresa pelo cabeçalho');
    assert.equal(cliente.dados.empresa.id, 'imobiliaria-horizonte');
  });

  test('cliente vê a logo da própria empresa e não a de outra', async () => {
    await subir('/api/empresas/imobiliaria-horizonte/logo', PNG, 'arthur', 'image/png');
    assert.equal((await baixar('/api/empresas/imobiliaria-horizonte/logo', 'rafael')).status, 200);
    assert.equal((await baixar('/api/empresas/sabor-da-serra/logo', 'rafael')).status, 403);
  });

  test('custos: o topo traz uma linha por empresa e o filtro por empresa soma só os agentes dela', async () => {
    const todos = await pedir(B, '/api/custos', { quem: 'arthur' });
    assert.equal(todos.status, 200);
    const horizonte = todos.dados.porEmpresa.find((e) => e.id === 'imobiliaria-horizonte');
    assert.equal(horizonte.nome, 'Imobiliária Horizonte');
    assert.equal(horizonte.segmento, 'imobiliaria');
    const ficha = (await pedir(B, '/api/empresas', { quem: 'arthur' })).dados.find((e) => e.id === 'imobiliaria-horizonte');
    assert.equal(horizonte.assinatura, ficha.mensalidade, 'mensalidade da empresa = soma dos agentes dela');
    assert.deepEqual([...horizonte.agentes].sort(), ficha.agentes.map((a) => a.id).sort());
    for (const campo of ['ia', 'sobra', 'conversas', 'posts', 'status', 'tem_logo']) assert.ok(campo in horizonte, campo);
    const cadastro = (await pedir(B, '/api/empresas/imobiliaria-horizonte', { quem: 'arthur' })).dados;
    const tela = (await pedir(B, '/api/custos?empresa_id=imobiliaria-horizonte', { quem: 'arthur' })).dados;
    for (const [onde, sobra] of [['Visão geral', ficha.mes.sobra], ['Cadastro', cadastro.mes.sobra], ['cartão de Custos', horizonte.sobra]]) assert.ok(Math.abs(sobra - tela.assinatura.sobra) < 1e-6, `${onde}: ${sobra} e ${tela.assinatura.sobra}`);
    assert.ok(Math.abs(ficha.mes.ia - tela.assinatura.ia) < 1e-6);
    assert.equal(tela.ia.fonteDaProjecao, 'rateio', 'o teste passa pelo valor real ligado');
    const soma = todos.dados.porEmpresa.reduce((s, e) => s + e.assinatura, 0);
    assert.equal(soma, todos.dados.assinatura.valor, 'as empresas somam o total');

    const so = await pedir(B, '/api/custos?empresa_id=imobiliaria-horizonte', { quem: 'arthur' });
    assert.equal(so.status, 200);
    assert.deepEqual(so.dados.porAgente.map((a) => a.id).sort(), ficha.agentes.map((a) => a.id).sort());
    assert.equal(so.dados.empresa.id, 'imobiliaria-horizonte');
    assert.equal(so.dados.empresa.nome, 'Imobiliária Horizonte');
    assert.equal(so.dados.assinatura.valor, ficha.mensalidade);
    assert.equal(so.dados.porEmpresa.length, 1);
    assert.equal((await pedir(B, '/api/custos?empresa_id=nao-existe', { quem: 'arthur' })).status, 404);
    assert.equal((await pedir(B, '/api/custos?empresa_id=imobiliaria-horizonte', { quem: 'rafael' })).status, 403);
  });

  test('visão geral: cada empresa diz quantas conversas esperam a equipe e quantos leads quentes', async () => {
    const { conversa_id } = (await mensagem('p1', 'c-quente')).dados;
    await pedir(I, '/api/n8n/lead', { metodo: 'POST', corpo: { conversa_id, temperatura: 'QUENTE', motivo: 'quer visitar' } });
    await pedir(I, '/api/n8n/evento', { metodo: 'POST', corpo: { conversa_id, tipo: 'visita', texto: 'Visita marcada' } });
    const lista = (await pedir(B, '/api/empresas', { quem: 'arthur' })).dados;
    const horizonte = lista.find((e) => e.id === 'imobiliaria-horizonte');
    assert.ok(horizonte.fila.esperando >= 1);
    assert.ok(horizonte.fila.quentes >= 1);
    assert.equal(lista.find((e) => e.id === 'sabor-da-serra').fila.quentes, 0);
  });
});
