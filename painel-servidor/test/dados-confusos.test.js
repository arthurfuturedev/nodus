// Fase 2 do plano: dados errados ou confusos.
// - Evento do fluxo com "-" no lugar do nome do contato: vira o nome do contato ou "um cliente".
// - Posts: erro de permissão da Meta aparece em português para todos; o detalhe técnico só vai para a equipe Nodus,
//   e a equipe é avisada de verdade (evento do sistema), uma vez por dia por Página.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { criarAgendador } from '../src/agendador.js';
import { criarRegistroDeEventos } from '../src/atualizacoes.js';
import { criarApp } from '../src/app.js';
import { hashSenha } from '../src/auth.js';
import { normalizarAgentes } from '../src/config.js';
import { abrirBanco } from '../src/db.js';
import { criarMeta } from '../src/meta.js';
import { criarPosts } from '../src/posts.js';

const config = {
  n8nChave: 'chave-n8n-de-teste-com-24-chars',
  anthropicChave: 'sk-teste',
  graphVersao: 'v26.0',
  humanAgentAprovado: false,
  pausaHoras: 12,
  origens: [],
  custos: { dolar: 5.75, iof: 0.035, taxaCobranca: 0.0499, vps: 42.99 },
  painelUrl: 'https://arthurfuturedev.github.io/nodus/painel/',
  agentes: normalizarAgentes([
    { id: 'telles', nome: 'Telles', cliente: 'Imobiliária Exemplo', empresa_id: 'imob', canais: [{ tipo: 'messenger', id: '901', nome: 'Página', token: 'tok' }] },
  ]),
};
const ERRO_DA_META = {
  error: {
    message: "(#10) This endpoint requires the 'pages_read_engagement' permission or the 'Page Public Content Access' feature.",
    type: 'OAuthException',
    code: 10,
  },
};
let chamadasMeta = 0;
const fetchFalso = async (url) => {
  if (String(url).includes('published_posts')) {
    chamadasMeta++;
    return new Response(JSON.stringify(ERRO_DA_META), { status: 403 });
  }
  return new Response('{}', { status: 500 });
};

let servidor;
let base;
let repo;
const tokens = {};
before(async () => {
  repo = abrirBanco(':memory:');
  repo.criarEmpresa({ id: 'imob', nome: 'Imobiliária Exemplo' });
  repo.criarUsuario({ nome: 'Dono', email: 'dono@nodus.com', senha_hash: hashSenha('senha-do-dono-1'), papel: 'nodus', dono: true });
  repo.criarUsuario({ nome: 'Cliente', email: 'cliente@imob.com', senha_hash: hashSenha('senha-do-cliente'), papel: 'cliente', agentes: ['telles'], empresa_id: 'imob' });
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
  for (const [quem, email, senha] of [['dono', 'dono@nodus.com', 'senha-do-dono-1'], ['cliente', 'cliente@imob.com', 'senha-do-cliente']]) {
    const r = await fetch(`${base}/api/entrar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, senha }) });
    tokens[quem] = (await r.json()).token;
  }
});
after(() => servidor.close());

async function pedir(caminho, { quem, metodo = 'GET', corpo, n8n = false } = {}) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: {
      ...(corpo ? { 'content-type': 'application/json' } : {}),
      ...(quem ? { authorization: `Bearer ${tokens[quem]}` } : {}),
      ...(n8n ? { 'x-api-key': config.n8nChave } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, dados: await r.json() };
}

test('evento do fluxo com "-" no lugar do nome: vira o nome do contato', async () => {
  repo.conversa({ agente_id: 'telles', canal: 'messenger', pagina_id: '901', contato_id: 'psid-maria', contato_nome: 'Maria Souza' });
  const r = await pedir('/api/n8n/evento', { n8n: true, metodo: 'POST', corpo: { pagina_id: '901', contato_id: 'psid-maria', tipo: 'resumo', nome: '-', texto: 'Telles passou - para Keni' } });
  assert.equal(r.status, 200);
  const e = repo.listarEventos({ agentes: ['telles'], limite: 5 }).find((x) => x.tipo === 'resumo');
  assert.equal(e.texto, 'Telles passou Maria Souza para Keni');
});

test('evento do fluxo com "-" e contato ainda sem nome: vira "um cliente"', async () => {
  repo.conversa({ agente_id: 'telles', canal: 'messenger', pagina_id: '901', contato_id: 'psid-sem-nome' });
  await pedir('/api/n8n/evento', { n8n: true, metodo: 'POST', corpo: { pagina_id: '901', contato_id: 'psid-sem-nome', tipo: 'visita', nome: '-', texto: 'Telles passou - para Keni' } });
  const e = repo.listarEventos({ agentes: ['telles'], limite: 5 }).find((x) => x.tipo === 'visita');
  assert.equal(e.texto, 'Telles passou um cliente para Keni');
});

test('eventos antigos, gravados com "-", aparecem corrigidos em Eventos; traço de verdade no texto fica', async () => {
  const c = repo.conversa({ agente_id: 'telles', canal: 'messenger', pagina_id: '901', contato_id: 'psid-joao', contato_nome: 'João Lima' });
  repo.registrarEvento({ agente_id: 'telles', tipo: 'resumo', conversa_id: c.id, texto: 'Telles passou - para Keni' });
  repo.registrarEvento({ agente_id: 'telles', tipo: 'outro', conversa_id: c.id, texto: 'Visita confirmada - sábado às 10h' });
  repo.registrarEvento({ agente_id: 'telles', tipo: 'resumo', texto: 'Telles passou - para Keni' });
  const itens = (await pedir('/api/atividade', { quem: 'cliente' })).dados.itens;
  assert.ok(itens.some((e) => e.texto === 'Telles passou João Lima para Keni'));
  assert.ok(itens.some((e) => e.texto === 'Telles passou um cliente para Keni'), 'sem conversa ligada: "um cliente"');
  assert.ok(itens.some((e) => e.texto === 'Visita confirmada - sábado às 10h'), 'traço que não está no lugar de um nome não muda');
});

test('Posts sem permissão da Meta: cliente vê a frase em português, sem o detalhe técnico', async () => {
  const r = await pedir('/api/posts/pagina?agente_id=telles&pagina_id=901', { quem: 'cliente' });
  assert.equal(r.status, 502);
  assert.equal(r.dados.erro, 'Falta uma permissão da Meta. A Nodus já foi avisada.');
  assert.equal(r.dados.detalhe, undefined);
  assert.ok(!JSON.stringify(r.dados).includes('This endpoint'), 'nada em inglês para o cliente');
});

test('Posts sem permissão da Meta: a equipe recebe o detalhe técnico e é avisada uma vez por dia', async () => {
  const r = await pedir('/api/posts/pagina?agente_id=telles&pagina_id=901&atualizar=1', { quem: 'dono' });
  assert.equal(r.status, 502);
  assert.equal(r.dados.erro, 'Falta uma permissão da Meta. A Nodus já foi avisada.');
  assert.match(r.dados.detalhe, /\(#10\) This endpoint requires/);
  await pedir('/api/posts/pagina?agente_id=telles&pagina_id=901&atualizar=1', { quem: 'cliente' });
  const avisos = repo.listarEventos({ agentes: [], incluirSemAgente: true, limite: 50 }).filter((e) => /falta uma permissão da Meta/i.test(e.texto));
  assert.equal(avisos.length, 1, 'um aviso só, por mais que a tela tente de novo');
  assert.equal(avisos[0].nivel, 'aviso');
  assert.match(avisos[0].texto, /Posts da Página "Página" \(Telles\)/);
  assert.match(avisos[0].texto, /\(#10\) This endpoint requires/, 'o aviso da equipe leva o detalhe');
  assert.ok(chamadasMeta >= 3);
});
