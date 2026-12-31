// Agente ligado só pelo n8n: Páginas sem token no agentes.json, porta interna sem chave,
// posts contados pelo n8n e tokens colados pelos donos no painel.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { criarAtualizacoes, criarRegistroDeEventos } from '../src/atualizacoes.js';
import { criarApp } from '../src/app.js';
import { hashSenha } from '../src/auth.js';
import { normalizarAgentes } from '../src/config.js';
import { abrirBanco } from '../src/db.js';
import { criarMeta } from '../src/meta.js';

const TOKEN_KENI = `EAA${'k'.repeat(60)}`;
const TOKEN_OUTRA = `EAA${'x'.repeat(60)}`;

const config = {
  n8nChave: 'chave-n8n-de-teste-com-24-chars',
  anthropicAdminChave: '',
  graphVersao: 'v26.0',
  pausaHoras: 12,
  origens: [],
  custos: { dolar: 5.75, iof: 0.035, taxaCobranca: 0.0499, vps: 42.99 },
  agentes: normalizarAgentes([
    {
      id: 'telles',
      nome: 'Telles',
      cliente: 'Imobiliária Horizonte',
      assinatura: 500,
      numero: '5565999990000',
      canais: [
        { tipo: 'messenger', id: '900000000000001', nome: 'Página do Keni' },
        { tipo: 'messenger', id: '900000000000002', nome: 'Página do Eliel' },
      ],
    },
  ]),
};

const chamadas = [];
async function fetchFalso(url, init = {}) {
  const u = String(url);
  chamadas.push({ url: u, auth: init.headers?.authorization || init.headers?.['x-api-key'] });
  const resposta = (dados, status = 200) => new Response(JSON.stringify(dados), { status });
  if (u.startsWith('https://economia.awesomeapi.com.br/')) return resposta({ USDBRL: { ask: '5.70' } });
  if (u.startsWith('https://api.anthropic.com/v1/organizations/cost_report')) {
    if (init.headers['x-api-key'] !== 'sk-ant-admin01-boa') return resposta({ error: { message: 'invalid x-api-key' } }, 401);
    return resposta({ data: [{ results: [{ amount: '1234', workspace_id: null }] }], has_more: false });
  }
  if (u.includes('graph.facebook.com') && u.includes('/me?')) {
    const tok = init.headers.authorization.replace('Bearer ', '');
    return resposta(tok === TOKEN_KENI ? { id: '900000000000001', name: 'Keni Corretor' } : { id: '555', name: 'Outra Página' });
  }
  if (u.includes('/published_posts')) {
    return resposta({ data: [{ id: '900000000000001_77', message: 'Casa no Centro', created_time: '2026-12-16T14:00:00+0000', reactions: { summary: { total_count: 9 } } }] });
  }
  return resposta({ error: { message: 'rota falsa não prevista' } }, 500);
}

let externo;
let interno;
let baseExterna;
let baseInterna;
let repo;
const tokens = {};

before(async () => {
  repo = abrirBanco(':memory:');
  repo.criarUsuario({ nome: 'Arthur', email: 'arthur@nodus.com', senha_hash: hashSenha('senha-do-arthur'), papel: 'nodus', dono: true });
  repo.criarUsuario({ nome: 'Lia', email: 'lia@nodus.com', senha_hash: hashSenha('senha-da-lia-123'), papel: 'nodus' });
  const meta = criarMeta({ graphVersao: config.graphVersao, agentes: config.agentes, fetchImpl: fetchFalso, tokenExtra: (id) => repo.ajuste(`token:${id}`, null)?.token || null });
  let avisarApp = () => {};
  const evento = criarRegistroDeEventos({ repo, avisar: (e, d) => avisarApp(e, d) });
  const atualizacoes = criarAtualizacoes({ config, repo, fetchImpl: fetchFalso, log: {} });
  const app = criarApp({ config, repo, meta, atualizacoes, evento, fetchImpl: fetchFalso });
  avisarApp = app.avisar;
  externo = http.createServer((req, res) => app.lidar(req, res));
  interno = http.createServer((req, res) => app.lidarInterno(req, res));
  await new Promise((ok) => externo.listen(0, ok));
  await new Promise((ok) => interno.listen(0, ok));
  baseExterna = `http://127.0.0.1:${externo.address().port}`;
  baseInterna = `http://127.0.0.1:${interno.address().port}`;
  for (const [quem, email, senha] of [['arthur', 'arthur@nodus.com', 'senha-do-arthur'], ['lia', 'lia@nodus.com', 'senha-da-lia-123']]) {
    tokens[quem] = (await pedir(baseExterna, '/api/entrar', { metodo: 'POST', corpo: { email, senha } })).dados.token;
  }
});

after(() => {
  externo.close();
  interno.close();
});

async function pedir(base, caminho, { metodo = 'GET', corpo, quem } = {}) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...(quem ? { authorization: `Bearer ${tokens[quem]}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, dados: await r.json().catch(() => null) };
}

test('porta interna: rotas do n8n sem chave, e nada além delas', async () => {
  const msg = { pagina_id: '900000000000001', contato_id: '900', texto: 'Oi, tem casa no Centro?' };
  assert.equal((await pedir(baseExterna, '/api/n8n/mensagem-recebida', { metodo: 'POST', corpo: msg })).status, 401);
  const r = await pedir(baseInterna, '/api/n8n/mensagem-recebida', { metodo: 'POST', corpo: msg });
  assert.equal(r.status, 200);
  assert.equal(r.dados.agente_deve_responder, true);
  assert.equal((await pedir(baseInterna, '/api/n8n/resposta-enviada', { metodo: 'POST', corpo: { ...msg, texto: 'Tenho sim!' } })).status, 200);
  assert.equal((await pedir(baseInterna, '/api/eu', { quem: 'arthur' })).status, 404);
  assert.equal((await pedir(baseInterna, '/saude')).status, 200);
  const conversas = (await pedir(baseExterna, '/api/conversas', { quem: 'arthur' })).dados;
  assert.equal(conversas.length, 1);
});

test('post feito pelo n8n aparece em Posts e em Eventos, mesmo sem token da Página', async () => {
  const eu = (await pedir(baseExterna, '/api/eu', { quem: 'arthur' })).dados;
  assert.deepEqual(eu.agentes[0].canais.map((c) => c.temToken), [false, false]);
  const ok = await pedir(baseInterna, '/api/n8n/post', {
    metodo: 'POST',
    corpo: { pagina_id: '900000000000001', ref: '410', texto: 'Casa térrea perto do centro', fb_post_id: '900000000000001_42', foto: 'https://cdn.exemplo/casa.jpg' },
  });
  assert.equal(ok.status, 200);
  await pedir(baseInterna, '/api/n8n/post', { metodo: 'POST', corpo: { pagina_id: '900000000000001', ref: '411', texto: 'Outro', erro: 'Token expirou' } });
  const lista = (await pedir(baseExterna, '/api/posts/pagina?agente_id=telles&pagina_id=900000000000001', { quem: 'arthur' })).dados;
  assert.equal(lista.length, 1);
  assert.equal(lista[0].link, 'https://www.facebook.com/900000000000001_42');
  assert.equal(lista[0].foto, 'https://cdn.exemplo/casa.jpg');
  assert.equal(lista[0].reacoes, null);
  const ev = (await pedir(baseExterna, '/api/atividade?agente_id=telles', { quem: 'arthur' })).dados.itens.map((e) => e.tipo);
  assert.ok(ev.includes('post'));
  assert.ok(ev.includes('erro'));
  const falhas = (await pedir(baseExterna, '/api/posts?agente_id=telles', { quem: 'arthur' })).dados.filter((p) => p.status === 'erro');
  assert.equal(falhas[0].erro, 'Token expirou');
});

test('só dono cola o token da Página, e o painel confere se é desta Página', async () => {
  const caminho = '/api/canais/token';
  assert.equal((await pedir(baseExterna, caminho, { metodo: 'POST', quem: 'lia', corpo: { pagina_id: '900000000000001', token: TOKEN_KENI } })).status, 403);
  assert.equal((await pedir(baseExterna, caminho, { metodo: 'POST', quem: 'arthur', corpo: { pagina_id: '900000000000001', token: 'abc' } })).status, 400);
  const errada = await pedir(baseExterna, caminho, { metodo: 'POST', quem: 'arthur', corpo: { pagina_id: '900000000000001', token: TOKEN_OUTRA } });
  assert.equal(errada.status, 409);
  assert.match(errada.dados.erro, /Outra Página/);
  const boa = await pedir(baseExterna, caminho, { metodo: 'POST', quem: 'arthur', corpo: { pagina_id: '900000000000001', token: TOKEN_KENI } });
  assert.equal(boa.status, 200);
  const eu = (await pedir(baseExterna, '/api/eu', { quem: 'arthur' })).dados;
  assert.deepEqual(eu.agentes[0].canais.map((c) => c.temToken), [true, false]);
  assert.ok(!JSON.stringify(eu).includes(TOKEN_KENI), 'o token nunca volta para a tela');
  const lista = (await pedir(baseExterna, '/api/posts/pagina?agente_id=telles&pagina_id=900000000000001', { quem: 'arthur' })).dados;
  assert.equal(lista[0].reacoes, 9);
  assert.equal(chamadas.filter((c) => c.url.includes('/published_posts')).at(-1).auth, `Bearer ${TOKEN_KENI}`);
});

test('só dono liga o custo real com uma Admin key que a Anthropic aceita', async () => {
  const caminho = '/api/custos/chave';
  assert.equal((await pedir(baseExterna, caminho, { metodo: 'POST', quem: 'lia', corpo: { chave: 'sk-ant-admin01-boa' } })).status, 403);
  assert.equal((await pedir(baseExterna, caminho, { metodo: 'POST', quem: 'arthur', corpo: { chave: 'sk-ant-api03-comum' } })).status, 400);
  assert.equal((await pedir(baseExterna, caminho, { metodo: 'POST', quem: 'arthur', corpo: { chave: 'sk-ant-admin01-ruim' } })).status, 409);
  assert.equal((await pedir(baseExterna, caminho, { metodo: 'POST', quem: 'arthur', corpo: { chave: 'sk-ant-admin01-boa' } })).status, 200);
  const custos = (await pedir(baseExterna, '/api/custos', { quem: 'arthur' })).dados;
  assert.equal(custos.realLigado, true);
  assert.ok(!JSON.stringify(custos).includes('sk-ant-admin01-boa'));
});

test('dólar: se a AwesomeAPI recusar por limite de uso, usa a ExchangeRate-API', async () => {
  const repoDolar = abrirBanco(':memory:');
  const falso = async (url) => {
    const u = String(url);
    if (u.includes('awesomeapi')) return new Response(JSON.stringify({ status: 429, code: 'QuotaExceeded', message: 'Quota exceeded' }), { status: 429 });
    if (u.includes('open.er-api.com')) return new Response(JSON.stringify({ result: 'success', rates: { BRL: 5.765826 } }));
    return new Response('{}', { status: 500 });
  };
  const at = criarAtualizacoes({ config, repo: repoDolar, fetchImpl: falso, log: {} });
  assert.equal(await at.atualizarDolar(), 5.765826);
  assert.equal(at.cambio().fonte, 'dólar do dia, ExchangeRate-API');
});

// Lê o fluxo de eventos (SSE) até achar o evento pedido.
async function esperarSse(quem, nome, filtro, gatilho) {
  const controle = new AbortController();
  const r = await fetch(`${baseExterna}/api/eventos`, { headers: { authorization: `Bearer ${tokens[quem]}` }, signal: controle.signal });
  const leitor = r.body.pipeThrough(new TextDecoderStream()).getReader();
  await gatilho();
  let resto = '';
  const limite = Date.now() + 3000;
  try {
    while (Date.now() < limite) {
      const { value, done } = await leitor.read();
      if (done) break;
      resto += value;
      for (const bloco of resto.split('\n\n')) {
        if (!bloco.startsWith(`event: ${nome}\n`)) continue;
        const dados = JSON.parse(/^data: (.+)$/m.exec(bloco)[1]);
        if (filtro(dados)) return dados;
      }
    }
  } finally {
    controle.abort();
  }
  return null;
}

test('passado ao corretor: entra na fila "Precisa de humano", o painel pausa o agente e "Devolver" desfaz', async () => {
  const msg = { pagina_id: '900000000000001', contato_id: '901', texto: 'Quero visitar a casa do Centro sexta de manhã' };
  const { conversa_id } = (await pedir(baseInterna, '/api/n8n/mensagem-recebida', { metodo: 'POST', corpo: msg })).dados;
  const lerConversa = async () => (await pedir(baseExterna, '/api/conversas', { quem: 'arthur' })).dados.find((c) => c.id === conversa_id);
  assert.equal((await lerConversa()).precisa_humano, false);

  const sse = await esperarSse('arthur', 'evento', (d) => d.tipo === 'visita', async () => {
    const r = await pedir(baseInterna, '/api/n8n/evento', { metodo: 'POST', corpo: { pagina_id: msg.pagina_id, contato_id: '901', tipo: 'visita', texto: 'Visita agendada: sexta às 9h' } });
    assert.equal(r.dados.conversa_id, conversa_id);
  });
  assert.equal(sse.conversa_id, conversa_id);
  assert.equal(sse.texto, 'Visita agendada: sexta às 9h');
  assert.equal(sse.custo_usd, undefined);

  let c = await lerConversa();
  assert.equal(c.precisa_humano, true);
  assert.equal(c.agente_ativo, false);
  assert.ok(c.humano_em);
  assert.equal(c.pausado_em, c.humano_em);
  // A pausa é uma só e é do painel: a mensagem que chega nela fica guardada, avisa a equipe e o agente não responde.
  const avisoEquipe = await esperarSse('arthur', 'evento', (d) => d.tipo === 'silencio', async () => {
    const outra = await pedir(baseInterna, '/api/n8n/mensagem-recebida', { metodo: 'POST', corpo: { ...msg, texto: 'Pode ser às 10h?' } });
    assert.equal(outra.dados.agente_deve_responder, false);
  });
  assert.equal(avisoEquipe.conversa_id, conversa_id);
  c = await lerConversa();
  assert.equal(c.esperando, true);
  assert.equal(c.ultima_msg, 'Pode ser às 10h?');

  // "Eu respondo" tira o aviso, mas a conversa continua na fila (agora com a equipe).
  await pedir(baseExterna, `/api/conversas/${conversa_id}/agente`, { metodo: 'POST', quem: 'arthur', corpo: { ativo: false } });
  c = await lerConversa();
  assert.equal(c.humano_em, null);
  assert.equal(c.precisa_humano, true);
  // Devolver ao agente tira da fila.
  await pedir(baseExterna, `/api/conversas/${conversa_id}/agente`, { metodo: 'POST', quem: 'arthur', corpo: { ativo: true } });
  c = await lerConversa();
  assert.equal(c.precisa_humano, false);
  assert.equal(c.esperando, false);

  // Sem contato_id nem conversa_id, só vira evento (como era antes).
  const solto = await pedir(baseInterna, '/api/n8n/evento', { metodo: 'POST', corpo: { pagina_id: msg.pagina_id, tipo: 'resumo', texto: 'Resumo enviado' } });
  assert.equal(solto.status, 200);
  assert.equal(solto.dados.conversa_id, null);
});

test('chamado urgente: o aviso em tempo real diz quem abriu e se é urgente', async () => {
  const sse = await esperarSse('arthur', 'chamado', (d) => d.novo, async () => {
    const r = await pedir(baseExterna, '/api/chamados', { metodo: 'POST', quem: 'lia', corpo: { agente_id: 'telles', assunto: 'Agente parou', texto: 'Ninguém recebe resposta', urgente: true } });
    assert.equal(r.status, 200);
  });
  assert.equal(sse.urgente, true);
  assert.equal(sse.por, 'nodus');
  assert.equal(sse.assunto, 'Agente parou');
});

test('linha do tempo: quem passou, assumiu e devolveu, com nome e hora de verdade', async () => {
  const msg = { pagina_id: '900000000000001', contato_id: '950', texto: 'Oi' };
  const { dados } = await pedir(baseInterna, '/api/n8n/mensagem-recebida', { metodo: 'POST', corpo: msg });
  const id = dados.conversa_id;
  const marcos = async () => (await pedir(baseExterna, `/api/conversas/${id}`, { quem: 'arthur' })).dados.marcos.map((m) => [m.tipo, m.quem]);
  const agente = (ativo) => pedir(baseExterna, `/api/conversas/${id}/agente`, { metodo: 'POST', quem: 'arthur', corpo: { ativo } });
  assert.deepEqual(await marcos(), []);
  const inicio = Date.now();
  await pedir(baseInterna, '/api/n8n/evento', { metodo: 'POST', corpo: { ...msg, tipo: 'resumo', texto: 'Telles passou Rita para Keni' } });
  await agente(false);
  await agente(true);
  assert.deepEqual(await marcos(), [['passou', 'Telles'], ['assumiu', 'Arthur'], ['devolveu', 'Arthur']]);

  // Responder pelo app da Meta também tira do agente, mas só a primeira resposta vira uma linha.
  const eco = (texto) => pedir(baseInterna, '/api/n8n/eco', { metodo: 'POST', corpo: { pagina_id: msg.pagina_id, contato_id: '950', texto } });
  await eco('Aqui é o Keni');
  await eco('Pode ser amanhã?');
  assert.deepEqual((await marcos()).slice(3), [['assumiu', 'A equipe']]);
  const { marcos: linhas } = (await pedir(baseExterna, `/api/conversas/${id}`, { quem: 'arthur' })).dados;
  assert.ok(linhas.every((m) => m.em >= inicio - 1000 && m.em <= Date.now()));
});
