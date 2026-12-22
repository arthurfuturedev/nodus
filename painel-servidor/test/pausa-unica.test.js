// A cópia corrigida do fluxo "Agente Messenger", etapa por etapa, conversando com o painel de verdade (local).
// Simulado aqui: o n8n (um executor pequeno), a Meta, o WhatsApp e o Claude. De verdade: o código das etapas e o painel.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { corrigirFluxo } from '../n8n/pausa-unica.js';
import { criarApp } from '../src/app.js';
import { criarRegistroDeEventos } from '../src/atualizacoes.js';
import { hashSenha } from '../src/auth.js';
import { normalizarAgentes } from '../src/config.js';
import { abrirBanco } from '../src/db.js';
import { criarMeta } from '../src/meta.js';
import { fluxoMessenger } from './fixture-fluxo-messenger.js';

const PAGINA = '900000000000001';
const APP = '555';
const CONFIG = { NOME_AGENTE: 'Telles', NOME_CORRETOR: 'Keni', NUMERO_CORRETOR: '55 00 00000-0000', FB_APP_ID: APP, PAGE_ID: PAGINA };
const config = {
  n8nChave: 'chave-n8n-de-teste-com-24-chars', graphVersao: 'v26.0', pausaHoras: 24, origens: [], custos: {},
  agentes: normalizarAgentes([{ id: 'telles', nome: 'Telles', cliente: 'Imobiliária', canais: [{ tipo: 'messenger', id: PAGINA, nome: 'Página do Keni' }] }]),
};
const semRede = async () => new Response('{}', { status: 500 });

let repo;
let externo;
let interno;
let token;
let painelNoAr;
let memoria; // staticData do fluxo: dura entre as execuções
let enviado;
let claude;
let mid = 0;

before(async () => {
  repo = abrirBanco(':memory:');
  repo.criarUsuario({ nome: 'Arthur', email: 'arthur@nodus.com', senha_hash: hashSenha('senha-do-arthur'), papel: 'nodus', dono: true });
  const meta = criarMeta({ graphVersao: 'v26.0', agentes: config.agentes, fetchImpl: semRede });
  const evento = criarRegistroDeEventos({ repo, avisar: () => {} });
  const app = criarApp({ config, repo, meta, evento, fetchImpl: semRede });
  externo = http.createServer((q, s) => app.lidar(q, s));
  interno = http.createServer((q, s) => app.lidarInterno(q, s));
  await new Promise((ok) => externo.listen(0, '127.0.0.1', ok));
  await new Promise((ok) => interno.listen(0, '127.0.0.1', ok));
  token = (await pedirAoPainel('/api/entrar', { email: 'arthur@nodus.com', senha: 'senha-do-arthur' })).token;
  after(() => app.fechar());
});
after(() => {
  externo.close();
  interno.close();
});
beforeEach(() => {
  painelNoAr = true;
  memoria = {};
  enviado = { cliente: [], whatsapp: [] };
  claude = () => 'Oi!';
});

const pedirAoPainel = async (caminho, corpo) =>
  (await fetch(`http://127.0.0.1:${externo.address().port}${caminho}`, {
    method: corpo ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  })).json();

/** Executa o fluxo pelas ligações, como o n8n: cada etapa recebe os itens da anterior; sem itens, o ramo para. */
async function executar(wf, messaging) {
  const feito = {};
  const $ = (n) => ({ all: () => feito[n], first: () => feito[n][0], item: feito[n]?.[0] });
  const avaliar = (expr, $json, $itemIndex) => new Function('$', '$json', '$itemIndex', `return ${expr.replace(/^=\{\{/, '').replace(/\}\}$/, '')}`)($, $json, $itemIndex);
  const body = { object: 'page', entry: [{ id: PAGINA, messaging }] };
  const rodar = async (n, itens) => {
    const p = n.parameters;
    if (n.name === 'Config') return [{ json: { ...CONFIG, body } }];
    if (n.type.endsWith('.code')) {
      const r = new Function('$', '$input', '$json', '$getWorkflowStaticData', p.jsCode)($, { all: () => itens, first: () => itens[0] }, itens[0].json, () => memoria);
      return Array.isArray(r) ? r : [r];
    }
    if (n.type.endsWith('.if')) return itens.filter((x, i) => avaliar(p.conditions.conditions[0].leftValue, x.json, i));
    if (n.type.endsWith('.agent')) return [{ json: { output: claude(itens[0].json) } }];
    return Promise.all(itens.map(async (x, i) => {
      const corpo = JSON.parse(avaliar(p.jsonBody, x.json, i));
      if (p.url.startsWith('http://painel-nodus:3001')) {
        if (!painelNoAr) return { json: { error: { message: 'connect ECONNREFUSED' } } };
        const r = await fetch(p.url.replace('http://painel-nodus:3001', `http://127.0.0.1:${interno.address().port}`), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
        return { json: r.ok ? await r.json() : { error: { message: String(r.status) } } };
      }
      if (n.name === 'Enviar balões') enviado.cliente.push(corpo.texto);
      if (p.url.includes('waha')) enviado.whatsapp.push(corpo.text);
      return { json: {} };
    }));
  };
  const seguir = async (nome, itens) => {
    feito[nome] = await rodar(wf.nodes.find((n) => n.name === nome), itens);
    if (!feito[nome].length) return;
    for (const { node } of wf.connections[nome]?.main[0] || []) await seguir(node, feito[nome]);
  };
  await seguir('Config', [{ json: { body } }]);
}
const doCliente = (wf, psid, text) => executar(wf, [{ sender: { id: psid }, recipient: { id: PAGINA }, message: { mid: `m${++mid}`, text } }]);
const daEquipePelaMeta = (wf, psid, text, app_id) => executar(wf, [{ sender: { id: PAGINA }, recipient: { id: psid }, message: { mid: `m${++mid}`, is_echo: true, app_id, text } }]);
const conversa = async (psid) => (await pedirAoPainel('/api/conversas')).find((c) => c.contato_id === psid);
const mensagens = async (psid) => (await pedirAoPainel(`/api/conversas/${(await conversa(psid)).id}`)).mensagens.map((m) => `${m.autor}: ${m.texto}`);
const PASSAR = (nome) => `Anotado! O Keni te chama.\n\n[PASSAR_CORRETOR]${JSON.stringify({ nome, visita: 'quarta de manhã', observacoes: 'WhatsApp: 65 90000-0000' })}`;

test('hoje, no fluxo original: a resposta ao "qual é o seu nome?" é descartada e ninguém vê', async () => {
  const wf = fluxoMessenger();
  claude = () => `Anotado! Qual é o seu nome?\n\n[PASSAR_CORRETOR]${JSON.stringify({ nome: '', visita: 'quarta' })}`;
  await doCliente(wf, 'p0', '65 90000-0000');
  assert.equal(enviado.whatsapp.length, 1, 'passou sem o nome');
  await doCliente(wf, 'p0', 'Arthur');
  assert.ok(!(await mensagens('p0')).includes('cliente: Arthur'), 'o nome não chegou ao painel');
});

test('sem o nome, o Telles pergunta e não passa; com o nome, passa com os dados completos', async () => {
  const wf = corrigirFluxo(fluxoMessenger());
  claude = () => PASSAR('');
  await doCliente(wf, 'p1', '65 90000-0000');
  assert.deepEqual(enviado.whatsapp, []);
  assert.match(enviado.cliente.at(-1), /seu nome/);
  assert.equal((await conversa('p1')).agente_ativo, true);

  let recebido;
  claude = (j) => ((recebido = j.texto), `Fechado, Arthur!\n\n[PASSAR_CORRETOR]${JSON.stringify({ nome: 'Arthur' })}`);
  await doCliente(wf, 'p1', 'Arthur');
  assert.match(recebido, /só faltava o nome/);
  assert.equal(enviado.whatsapp.length, 1);
  assert.match(enviado.whatsapp[0], /Nome: Arthur\nVisita: quarta de manhã\nObs.*65 90000-0000/);
  const c = await conversa('p1');
  assert.equal(c.agente_ativo, false, 'o painel pausou');
  assert.equal(c.contato_nome, 'Arthur');
});

test('cliente que não diz o nome é passado na segunda vez, e a conversa não ganha um nome inventado', async () => {
  const wf = corrigirFluxo(fluxoMessenger());
  claude = () => PASSAR('');
  await doCliente(wf, 'p2', '65 90000-0000');
  claude = () => PASSAR('não informou');
  await doCliente(wf, 'p2', 'prefiro não dizer');
  assert.equal(enviado.whatsapp.length, 1);
  assert.match(enviado.whatsapp[0], /Nome: -/);
  assert.equal((await conversa('p2')).contato_nome, null);
});

test('na pausa: a mensagem aparece no painel, avisa no WhatsApp e o Telles não responde; "Devolver" desfaz', async () => {
  const wf = corrigirFluxo(fluxoMessenger());
  claude = () => PASSAR('Arthur');
  await doCliente(wf, 'p3', 'Quero visitar, sou o Arthur');
  enviado = { cliente: [], whatsapp: [] };
  await doCliente(wf, 'p3', 'Pode ser às 10h?');
  assert.ok((await mensagens('p3')).includes('cliente: Pode ser às 10h?'));
  assert.deepEqual(enviado.cliente, []);
  assert.equal(enviado.whatsapp.length, 1);
  assert.match(enviado.whatsapp[0], /esperando a equipe\*\nCliente: Arthur\nMensagem: "Pode ser às 10h\?"/);

  await pedirAoPainel(`/api/conversas/${(await conversa('p3')).id}/agente`, { ativo: true });
  let recebido;
  claude = (j) => ((recebido = j.texto), 'Claro!');
  await doCliente(wf, 'p3', 'Oi, ainda está aí?');
  assert.deepEqual(enviado.cliente, ['Claro!']);
  assert.match(recebido, /Pode ser às 10h\?/, 'na volta, o Telles lê o que foi dito na pausa');
  claude = (j) => ((recebido = j.texto), 'Sim!');
  await doCliente(wf, 'p3', 'E amanhã?');
  assert.equal(recebido, 'E amanhã?', 'só na primeira mensagem depois da volta');
});

test('resposta da equipe pelo app da Meta aparece no painel e pausa; a do próprio Telles não', async () => {
  const wf = corrigirFluxo(fluxoMessenger());
  await doCliente(wf, 'p4', 'Oi');
  await daEquipePelaMeta(wf, 'p4', 'Oi! (balão do Telles)', APP);
  assert.equal((await conversa('p4')).agente_ativo, true);
  await daEquipePelaMeta(wf, 'p4', 'Aqui é o Keni', '999');
  assert.ok((await mensagens('p4')).includes('equipe: Aqui é o Keni'));
  assert.equal((await conversa('p4')).agente_ativo, false);
});

test('painel fora do ar: o Telles fica calado e a equipe recebe o nome e a mensagem', async () => {
  const wf = corrigirFluxo(fluxoMessenger());
  claude = () => PASSAR('Rita');
  await doCliente(wf, 'p5', 'Sou a Rita');
  await pedirAoPainel(`/api/conversas/${(await conversa('p5')).id}/agente`, { ativo: true });
  await doCliente(wf, 'p5', 'Oi');
  enviado = { cliente: [], whatsapp: [] };
  painelNoAr = false;
  await doCliente(wf, 'p5', 'Tem alguém aí?');
  assert.deepEqual(enviado.cliente, []);
  assert.match(enviado.whatsapp[0], /painel não respondeu[\s\S]*Cliente: Rita\nMensagem: "Tem alguém aí\?"/);
});

test('mensagem repetida pela Meta (mesmo mid) não gera segunda resposta nem segundo aviso', async () => {
  const wf = corrigirFluxo(fluxoMessenger());
  await doCliente(wf, 'p6', 'Oi');
  mid--;
  await doCliente(wf, 'p6', 'Oi');
  assert.equal(enviado.cliente.length, 1);
  assert.deepEqual(enviado.whatsapp, []);
});

test('a cópia nasce desativada, em outro endereço, sem mexer no original, e reclama se o fluxo mudou', () => {
  const original = fluxoMessenger();
  const antes = JSON.stringify(original);
  const wf = corrigirFluxo(original);
  assert.equal(JSON.stringify(original), antes);
  assert.equal(wf.active, false);
  assert.deepEqual([...new Set(wf.nodes.filter((n) => n.type.endsWith('.webhook')).map((n) => n.parameters.path))], ['messenger-copia-de-teste']);
  assert.ok(!wf.nodes.some((n) => ['w1', 'w2'].includes(n.webhookId)));
  const saemDeCasa = wf.nodes.filter((n) => n.type.endsWith('.httpRequest') && n.name !== 'Lead: ler conversa').map((n) => n.name);
  for (const n of saemDeCasa) assert.ok(wf.pinData[n], `${n} tem dados presos`);
  assert.match(wf.nodes.find((n) => n.name === 'Lead: ler conversa').parameters.jsonBody, /thinking: \{ type: 'disabled' \}/);
  assert.throws(() => corrigirFluxo(wf), /esperava 1|Falta a etapa/);
});
