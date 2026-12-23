// Custos e sobra (a margem da Nodus) só para os donos. A equipe Nodus que não é dona e os clientes não recebem
// nem o resumo de Custos, nem o custo de IA de cada resposta em Eventos.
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
  agentes: normalizarAgentes([{ id: 'telles', nome: 'Telles', cliente: 'Imobiliária Exemplo', empresa_id: 'imob', assinatura: 497, canais: [{ tipo: 'messenger', id: '901', nome: 'Página', token: 'tok' }] }]),
};
const fetchFalso = async () => new Response('{}', { status: 500 });

let servidor;
let base;
const tokens = {};
before(async () => {
  const repo = abrirBanco(':memory:');
  repo.criarEmpresa({ id: 'imob', nome: 'Imobiliária Exemplo' });
  repo.criarUsuario({ nome: 'Dono', email: 'dono@nodus.com', senha_hash: hashSenha('senha-do-dono-1'), papel: 'nodus', dono: true });
  repo.criarUsuario({ nome: 'Equipe', email: 'equipe@nodus.com', senha_hash: hashSenha('senha-da-equipe'), papel: 'nodus' });
  repo.criarUsuario({ nome: 'Cliente', email: 'cliente@imob.com', senha_hash: hashSenha('senha-do-cliente'), papel: 'cliente', agentes: ['telles'], empresa_id: 'imob' });
  const c = repo.conversa({ agente_id: 'telles', canal: 'messenger', pagina_id: '901', contato_id: 'p1', contato_nome: 'Lead' });
  repo.registrarEvento({ agente_id: 'telles', tipo: 'resposta', texto: 'Telles respondeu Lead', conversa_id: c.id, custo_usd: 0.0123 });
  const meta = criarMeta({ graphVersao: config.graphVersao, agentes: config.agentes, fetchImpl: fetchFalso });
  const evento = criarRegistroDeEventos({ repo, avisar: () => {} });
  const posts = criarPosts({ config, repo, meta, evento, fetchImpl: fetchFalso });
  const agendador = criarAgendador({ config, repo, posts, evento, log: {}, opcoesCatalogo: { fetchImpl: fetchFalso, pausaMs: 0 } });
  const app = criarApp({ config, repo, meta, posts, agendador, atualizacoes: null, evento, fetchImpl: fetchFalso });
  servidor = http.createServer((req, res) => app.lidar(req, res));
  await new Promise((ok) => servidor.listen(0, ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
  for (const [quem, email, senha] of [['dono', 'dono@nodus.com', 'senha-do-dono-1'], ['equipe', 'equipe@nodus.com', 'senha-da-equipe'], ['cliente', 'cliente@imob.com', 'senha-do-cliente']]) {
    const r = await fetch(`${base}/api/entrar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, senha }) });
    tokens[quem] = (await r.json()).token;
  }
});
after(() => servidor.close());

const pedir = async (caminho, quem, metodo = 'GET', corpo) => {
  const r = await fetch(base + caminho, { method: metodo, headers: { authorization: `Bearer ${tokens[quem]}`, 'content-type': 'application/json' }, body: corpo && JSON.stringify(corpo) });
  return { status: r.status, dados: await r.json() };
};

test('Custos: o dono vê; a equipe que não é dona e o cliente recebem "proibido"', async () => {
  const dono = await pedir('/api/custos', 'dono');
  assert.equal(dono.status, 200);
  assert.ok(dono.dados.porEmpresa, 'o dono recebe o resumo com a sobra por empresa');
  for (const quem of ['equipe', 'cliente']) {
    for (const caminho of ['/api/custos', '/api/custos?empresa_id=imob', '/api/custos?agente_id=telles']) {
      const r = await pedir(caminho, quem);
      assert.equal(r.status, 403, `${quem} ${caminho}`);
      assert.equal(r.dados.erro, 'Só os donos da Nodus veem os custos.');
      assert.equal(r.dados.porEmpresa, undefined);
    }
  }
});

test('Atualizar Custos (dólar e custo real da Anthropic): só o dono', async () => {
  assert.equal((await pedir('/api/custos/atualizar', 'equipe', 'POST')).status, 403);
  assert.equal((await pedir('/api/custos/atualizar', 'cliente', 'POST')).status, 403);
  assert.equal((await pedir('/api/custos/atualizar', 'dono', 'POST')).status, 200);
});

test('Eventos: o custo de IA de cada resposta vai só para o dono', async () => {
  const doDono = (await pedir('/api/atividade', 'dono')).dados.itens.find((e) => e.tipo === 'resposta');
  assert.equal(doDono.custo_usd, 0.0123);
  for (const quem of ['equipe', 'cliente']) {
    const r = await pedir('/api/atividade', quem);
    assert.equal(r.status, 200, 'Eventos continua abrindo');
    const e = r.dados.itens.find((x) => x.tipo === 'resposta');
    assert.ok(e, `${quem} vê o evento`);
    assert.equal(e.custo_usd, null, `${quem} não recebe o custo`);
  }
});

test('empresa em implantação: sem sobra em nenhuma tela; ao virar Ativa, a mesma sobra em todas', async () => {
  const telas = async () => {
    const [topo, empresa, visao, ficha] = (await Promise.all(['/api/custos', '/api/custos?empresa_id=imob', '/api/empresas', '/api/empresas/imob'].map((c) => pedir(c, 'dono')))).map((r) => r.dados);
    return { nodus: topo.assinatura, cartao: topo.porEmpresa[0].sobra, empresa: empresa.assinatura, visao: visao[0].mes.sobra, ficha: ficha.mes.sobra };
  };
  const antes = await telas();
  assert.deepEqual([antes.cartao, antes.empresa.sobra, antes.visao, antes.ficha], [null, null, null, null]);
  assert.deepEqual([antes.nodus.valor, antes.nodus.vps, antes.empresa.vps], [0, 42.99, 0]);
  assert.ok(Math.abs(antes.nodus.sobra - (-42.99 - antes.nodus.implantacao)) < 1e-9, 'sem empresa ativa, a Nodus paga a VPS inteira');
  assert.equal((await pedir('/api/empresas/imob', 'dono', 'POST', { nome: 'Imobiliária Exemplo', segmento: 'imobiliaria', status: 'ativa' })).status, 200);
  const depois = await telas();
  for (const sobra of [depois.cartao, depois.empresa.sobra, depois.visao, depois.ficha]) assert.equal(sobra, depois.nodus.sobra);
  assert.equal(depois.nodus.valor, 497);
});
