// A cópia corrigida do fluxo "Agente Messenger", etapa por etapa, conversando com o painel de verdade (local).
// Simulado aqui: o n8n (um executor pequeno), a Meta, o WhatsApp e o Claude. De verdade: o código das etapas e o painel.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, mock, test } from 'node:test';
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
const NUMEROS_NODUS = ['5500000000001', '5500000000002']; // Arthur e Keni, falsos
const semRede = async () => new Response('{}', { status: 500 });

let repo;
let externo;
let interno;
let token;
let painelNoAr;
let memoria; // staticData do fluxo: dura entre as execuções
let enviado;
let claude;
let haiku; // a leitura da ficha
let contagens; // execuções que esperam os 10 minutos
let mid = 0;

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.now() });
  repo = abrirBanco(':memory:');
  repo.criarUsuario({ nome: 'Arthur', email: 'arthur@nodus.com', senha_hash: hashSenha('senha-do-arthur'), papel: 'nodus', dono: true });
  const meta = criarMeta({ graphVersao: 'v26.0', agentes: config.agentes, fetchImpl: semRede });
  const evento = criarRegistroDeEventos({ repo, avisar: () => {} });
  const app = criarApp({ config, repo, meta, evento, fetchImpl: semRede });
  externo = http.createServer((q, s) => app.lidar(q, s));
  interno = http.createServer((q, s) => app.lidarInterno(q, s));
  await new Promise((ok) => externo.listen(0, '127.0.0.1', ok));
  await new Promise((ok) => interno.listen(0, '127.0.0.1', ok));
  await entrar();
  after(() => app.fechar());
});
after(() => {
  externo.close();
  interno.close();
});
beforeEach(() => {
  painelNoAr = true;
  memoria = {};
  enviado = { cliente: [], whatsapp: [], nodus: [] };
  claude = () => 'Oi!';
  haiku = () => ({ temperatura: 'MORNO' });
  contagens = [];
});

const entrar = async () => (token = (await pedirAoPainel('/api/entrar', { email: 'arthur@nodus.com', senha: 'senha-do-arthur' })).token);
const pedirAoPainel = async (caminho, corpo) =>
  (await fetch(`http://127.0.0.1:${externo.address().port}${caminho}`, {
    method: corpo ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  })).json();

/** Executa o fluxo pelas ligações, como o n8n: cada etapa recebe os itens da anterior; sem itens, o ramo para. */
async function executar(wf, messaging, { inicio = 'Config', itens: primeiros, estado = memoria } = {}) {
  const feito = {};
  const $ = (n) => ({ all: () => feito[n], first: () => feito[n][0], item: feito[n]?.[0] });
  const avaliar = (expr, $json, $itemIndex) => new Function('$', '$json', '$itemIndex', `return ${expr.replace(/^=\{\{/, '').replace(/\}\}$/, '')}`)($, $json, $itemIndex);
  const body = { object: 'page', entry: [{ id: PAGINA, messaging }] };
  const rodar = async (n, itens) => {
    const p = n.parameters;
    if (n.name === 'Config') return [{ json: { ...CONFIG, body } }];
    if (n.type.endsWith('.code')) {
      const r = new Function('$', '$input', '$json', '$getWorkflowStaticData', p.jsCode)($, { all: () => itens, first: () => itens[0] }, itens[0].json, () => estado);
      return Array.isArray(r) ? r : [r];
    }
    if (n.type.endsWith('.if')) return itens.filter((x, i) => avaliar(p.conditions.conditions[0].leftValue, x.json, i));
    if (n.type.endsWith('.executeWorkflowTrigger') || n.type.endsWith('.wait')) return itens;
    if (n.type.endsWith('.executeWorkflow')) {
      contagens.push({ wf, itens: structuredClone(itens) });
      return [];
    }
    if (n.type.endsWith('.agent')) return [{ json: { output: claude(itens[0].json) } }];
    return Promise.all(itens.map(async (x, i) => {
      const corpo = JSON.parse(avaliar(p.jsonBody, x.json, i));
      if (p.url.startsWith('http://painel-nodus:3001')) {
        if (!painelNoAr) return { json: { error: { message: 'connect ECONNREFUSED' } } };
        const r = await fetch(p.url.replace('http://painel-nodus:3001', `http://127.0.0.1:${interno.address().port}`), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
        return { json: r.ok ? await r.json() : { error: { message: String(r.status) } } };
      }
      if (n.name === 'Lead: ler conversa') {
        const lido = haiku();
        const usage = { input_tokens: 2000, output_tokens: 300 };
        return { json: lido ? { model: 'claude-haiku-5-5', content: [{ type: 'text', text: JSON.stringify(lido) }], usage } : { model: 'claude-haiku-5-5', stop_reason: 'max_tokens', content: [{ type: 'thinking' }], usage } };
      }
      if (p.url.endsWith('/me/messages')) enviado.cliente.push(corpo.texto);
      if (p.url.includes('waha')) (NUMEROS_NODUS.some((n) => corpo.chatId === `${n}@c.us`) ? enviado.nodus : enviado.whatsapp).push(corpo.text);
      return { json: {} };
    }));
  };
  const seguir = async (nome, itens) => {
    feito[nome] = await rodar(wf.nodes.find((n) => n.name === nome), itens);
    if (!feito[nome].length) return;
    for (const { node } of wf.connections[nome]?.main[0] || []) await seguir(node, feito[nome]);
  };
  await seguir(inicio, primeiros || [{ json: { body } }]);
}
/** O relógio anda 10 minutos e cada contagem volta sozinha, com o staticData velho que o n8n guardou na execução. */
async function passar10min() {
  mock.timers.tick(10 * 60e3);
  for (const { wf, itens } of contagens.splice(0)) {
    const velho = structuredClone(memoria);
    await executar(wf, [], { inicio: 'Depois de 10 minutos', itens, estado: velho });
    assert.deepEqual(velho, memoria, 'a contagem não grava no fluxo: apagaria o que mudou enquanto esperava');
  }
}
const doCliente = (wf, psid, text) => (mock.timers.tick(1000), executar(wf, [{ sender: { id: psid }, recipient: { id: PAGINA }, message: { mid: `m${++mid}`, text } }]));
const daEquipePelaMeta = (wf, psid, text, app_id) => executar(wf, [{ sender: { id: PAGINA }, recipient: { id: psid }, message: { mid: `m${++mid}`, is_echo: true, app_id, text } }]);
const conversa = async (psid) => (await pedirAoPainel('/api/conversas')).find((c) => c.contato_id === psid);
const mensagens = async (psid) => (await pedirAoPainel(`/api/conversas/${(await conversa(psid)).id}`)).mensagens.map((m) => `${m.autor}: ${m.texto}`);
const AVISO = 'Já passei seu contato para o Keni. Ele continua o atendimento com você.';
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
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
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
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
  claude = () => PASSAR('');
  await doCliente(wf, 'p2', '65 90000-0000');
  claude = () => PASSAR('não informou');
  await doCliente(wf, 'p2', 'prefiro não dizer');
  assert.equal(enviado.whatsapp.length, 1);
  assert.match(enviado.whatsapp[0], /Nome: não informado\n/);
  assert.equal((await conversa('p2')).contato_nome, null);
});

test('na pausa: a mensagem aparece no painel, avisa no WhatsApp e o Telles não responde; "Devolver" desfaz', async () => {
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
  claude = () => PASSAR('Arthur');
  await doCliente(wf, 'p3', 'Quero visitar, sou o Arthur');
  enviado = { cliente: [], whatsapp: [], nodus: [] };
  await doCliente(wf, 'p3', 'Pode ser às 10h?');
  assert.ok((await mensagens('p3')).includes('cliente: Pode ser às 10h?'));
  assert.deepEqual(enviado.cliente, [AVISO]);
  assert.equal(enviado.whatsapp.length, 1);
  assert.match(enviado.whatsapp[0], /esperando a equipe\*\nCliente: Arthur\nMensagem: "Pode ser às 10h\?"/);

  enviado.cliente = [];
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
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
  await doCliente(wf, 'p4', 'Oi');
  await daEquipePelaMeta(wf, 'p4', 'Oi! (balão do Telles)', APP);
  assert.equal((await conversa('p4')).agente_ativo, true);
  await daEquipePelaMeta(wf, 'p4', 'Aqui é o Keni', '999');
  assert.ok((await mensagens('p4')).includes('equipe: Aqui é o Keni'));
  assert.equal((await conversa('p4')).agente_ativo, false);
});

test('pausa: um aviso só ao cliente, e nenhum depois que a equipe assume ou responde', async () => {
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
  const passar = async (psid) => {
    claude = () => PASSAR('Arthur');
    await doCliente(wf, psid, 'Sou o Arthur');
    enviado = { cliente: [], whatsapp: [], nodus: [] };
  };
  await passar('a1');
  // Duas mensagens ao mesmo tempo: quem conta é o painel, então sai um aviso só.
  await Promise.all([doCliente(wf, 'a1', 'Oi'), doCliente(wf, 'a1', 'tudo bem?')]);
  await doCliente(wf, 'a1', 'alguém aí?');
  assert.deepEqual(enviado.cliente, [AVISO]);
  assert.equal(enviado.whatsapp.length, 3, 'a equipe continua avisada de cada mensagem');
  assert.ok((await mensagens('a1')).includes(`agente: ${AVISO}`));
  assert.equal((await conversa('a1')).esperando, true, 'o aviso automático não tira a conversa da fila');

  await passar('a2');
  await daEquipePelaMeta(wf, 'a2', 'Oi, aqui é o Keni', '999');
  await doCliente(wf, 'a2', 'Oi Keni');
  assert.deepEqual(enviado.cliente, []);

  await passar('a3');
  await pedirAoPainel(`/api/conversas/${(await conversa('a3')).id}/agente`, { ativo: false });
  await doCliente(wf, 'a3', 'Oi');
  assert.deepEqual(enviado.cliente, []);

  // Pausa nova, aviso novo.
  await pedirAoPainel(`/api/conversas/${(await conversa('a1')).id}/agente`, { ativo: true });
  await passar('a1');
  await doCliente(wf, 'a1', 'Oi de novo');
  assert.deepEqual(enviado.cliente, [AVISO]);
});

test('deixou o WhatsApp e não disse o nome em 10 minutos: o corretor recebe o lead uma vez só', async () => {
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
  haiku = () => ({ temperatura: 'QUENTE', motivo: 'Quer visitar', telefone: '65 90000-0000', orcamento: '600 mil', interesse: 'Casa no Floriza', nome: null });
  claude = () => 'Qual é o seu nome?';
  await doCliente(wf, 'n1', 'Quero visitar, 65 90000-0000');
  assert.equal(contagens.length, 1);
  mock.timers.tick(9 * 60e3);
  await doCliente(wf, 'n1', 'tem garagem?');
  assert.deepEqual(enviado.whatsapp, []);
  await passar10min();
  assert.equal(enviado.whatsapp.length, 1);
  assert.match(enviado.whatsapp[0], /Nome: não informado\nWhatsApp: 65 90000-0000\nProcura: Casa no Floriza\nRenda ou orçamento: 600 mil[\s\S]*não disse o nome em 10 minutos/);
  const c = await conversa('n1');
  assert.equal(c.agente_ativo, false);
  assert.ok(c.humano_em);
  assert.equal(c.contato_nome, null);

  // Devolvida ao Telles, ela não volta a ser "passada" pelo relógio: o corretor já sabe dela.
  await pedirAoPainel(`/api/conversas/${c.id}/agente`, { ativo: true });
  await doCliente(wf, 'n1', 'obrigado');
  await passar10min();
  assert.equal(enviado.whatsapp.length, 1);
});

test('disse o nome e continua conversando: não corta a conversa; parou de responder: aí passa, com o nome', async () => {
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
  claude = () => 'Prefere às 9h ou às 10h30?';
  haiku = () => ({ temperatura: 'QUENTE', telefone: '65 90000-0000', nome: 'Arthur' });
  await doCliente(wf, 'n2', 'Arthur, 65 90000-0000');
  const primeira = contagens.splice(0);
  mock.timers.tick(6 * 60e3);
  await doCliente(wf, 'n2', 'tem suíte?');
  const segunda = contagens.splice(0);
  mock.timers.tick(4 * 60e3);
  for (const x of primeira) await executar(x.wf, [], { inicio: 'Depois de 10 minutos', itens: x.itens, estado: structuredClone(memoria) });
  assert.deepEqual(enviado.whatsapp, [], 'ele escreveu há 4 minutos');
  mock.timers.tick(6 * 60e3);
  for (const x of segunda) await executar(x.wf, [], { inicio: 'Depois de 10 minutos', itens: x.itens, estado: structuredClone(memoria) });
  assert.equal(enviado.whatsapp.length, 1);
  assert.match(enviado.whatsapp[0], /Nome: Arthur\n[\s\S]*parou de responder/);
});

test('sem WhatsApp, ou com o lead já passado, não há contagem; WhatsApp na mensagem conta mesmo com a leitura vazia', async () => {
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
  await doCliente(wf, 'n3', 'Procuro casa até 300000, CPF 12345678901');
  assert.equal(contagens.length, 0);
  haiku = () => null;
  await doCliente(wf, 'n3', 'me chama no (65) 99999-0000');
  assert.equal(contagens.length, 1);
  contagens = [];
  claude = () => PASSAR('Rita');
  await doCliente(wf, 'n3', 'Rita');
  assert.equal(contagens.length, 0);
});

test('leitura que volta vazia entra em Custos, uma vez', async () => {
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
  const doHaiku = () => repo.db.prepare("SELECT COUNT(*) AS n, SUM(saida) AS saida, SUM(custo_usd) AS usd FROM uso WHERE modelo = 'claude-haiku-5-5'").get();
  const antes = doHaiku();
  haiku = () => null;
  await doCliente(wf, 'c1', 'Oi');
  assert.equal(doHaiku().n, antes.n + 1);
  assert.equal(doHaiku().saida, (antes.saida || 0) + 300);
  assert.ok(doHaiku().usd > (antes.usd || 0));
  haiku = () => ({ temperatura: 'FRIO' });
  await doCliente(wf, 'c1', 'Oi');
  assert.equal(doHaiku().n, antes.n + 2, 'a leitura boa continua contando uma vez');
});

test('painel fora do ar: o Telles responde quem não está em pausa conhecida, e só Arthur e Keni são avisados da queda, uma vez', async () => {
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
  claude = () => PASSAR('Rita');
  await doCliente(wf, 'f1', 'Sou a Rita');
  claude = () => 'Oi!';
  await doCliente(wf, 'f2', 'Oi');
  enviado = { cliente: [], whatsapp: [], nodus: [] };
  painelNoAr = false;

  await doCliente(wf, 'f2', 'Tem casa?');
  await doCliente(wf, 'f3', 'Oi, sou novo');
  assert.deepEqual(enviado.cliente, ['Oi!', 'Oi!']);
  assert.equal(enviado.nodus.length, 2, 'um aviso para cada dono, uma vez só');
  assert.match(enviado.nodus[0], /painel da Nodus não respondeu[\s\S]*Página do Keni[\s\S]*continua respondendo/);
  assert.deepEqual(enviado.whatsapp, [], 'o corretor não fica sabendo da queda');

  await doCliente(wf, 'f1', 'Keni?');
  assert.deepEqual(enviado.cliente, ['Oi!', 'Oi!'], 'pausa conhecida: o Telles não fala por cima da equipe');
  assert.match(enviado.whatsapp[0], /Cliente esperando a equipe[\s\S]*Cliente: Rita\nMensagem: "Keni\?"[\s\S]*caixa de entrada da Página/);
  assert.doesNotMatch(enviado.whatsapp[0], /painel|fora do ar/i, 'o corretor sabe do cliente, não da queda');

  // A pausa guardada também vence.
  mock.timers.tick(25 * 3600e3);
  await entrar(); // a sessão do teste também venceu
  await doCliente(wf, 'f1', 'Oi?');
  assert.equal(enviado.cliente.length, 3);

  // Voltou: a próxima queda avisa de novo. E a primeira mensagem dela pode ser de quem está em pausa.
  painelNoAr = true;
  claude = () => PASSAR('Rita');
  await doCliente(wf, 'f1', 'Sou a Rita');
  painelNoAr = false;
  enviado = { cliente: [], whatsapp: [], nodus: [] };
  await doCliente(wf, 'f1', 'Alguém aí?');
  assert.deepEqual([enviado.nodus.length, enviado.whatsapp.length, enviado.cliente.length], [2, 1, 0]);
});

test('lead parado com o painel fora do ar: o corretor recebe o lead, sem saber da queda', async () => {
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
  haiku = () => ({ temperatura: 'QUENTE', telefone: '65 90000-0000' });
  await doCliente(wf, 'q1', 'Meu WhatsApp é 65 90000-0000');
  painelNoAr = false;
  enviado = { cliente: [], whatsapp: [], nodus: [] };
  await passar10min();
  assert.match(enviado.whatsapp[0], /Novo cliente[\s\S]*65 90000-0000[\s\S]*caixa de entrada da Página/);
  assert.doesNotMatch(enviado.whatsapp[0], /painel/i);
});

test('devolvida no painel: a cópia da pausa no n8n é apagada na mensagem seguinte', async () => {
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
  claude = () => PASSAR('Bia');
  await doCliente(wf, 'g1', 'Bia');
  await pedirAoPainel(`/api/conversas/${(await conversa('g1')).id}/agente`, { ativo: true });
  claude = () => 'Oi!';
  await doCliente(wf, 'g1', 'Oi');
  painelNoAr = false;
  enviado.cliente = [];
  await doCliente(wf, 'g1', 'E aí?');
  assert.deepEqual(enviado.cliente, ['Oi!']);
});

test('mensagem repetida pela Meta (mesmo mid) não gera segunda resposta nem segundo aviso', async () => {
  const wf = corrigirFluxo(fluxoMessenger(), { numerosNodus: NUMEROS_NODUS });
  await doCliente(wf, 'p6', 'Oi');
  mid--;
  await doCliente(wf, 'p6', 'Oi');
  assert.equal(enviado.cliente.length, 1);
  assert.deepEqual(enviado.whatsapp, []);
});

test('a cópia nasce desativada, em outro endereço, sem mexer no original, e reclama se o fluxo mudou', () => {
  const original = fluxoMessenger();
  const antes = JSON.stringify(original);
  const wf = corrigirFluxo(original, { numerosNodus: NUMEROS_NODUS });
  assert.equal(JSON.stringify(original), antes);
  assert.equal(wf.active, false);
  assert.deepEqual([...new Set(wf.nodes.filter((n) => n.type.endsWith('.webhook')).map((n) => n.parameters.path))], ['messenger-copia-de-teste']);
  assert.ok(!wf.nodes.some((n) => ['w1', 'w2'].includes(n.webhookId)));
  const saemDeCasa = wf.nodes.filter((n) => (n.type.endsWith('.httpRequest') || n.type.endsWith('.executeWorkflow')) && n.name !== 'Lead: ler conversa').map((n) => n.name);
  for (const n of saemDeCasa) assert.ok(wf.pinData[n], `${n} tem dados presos`);
  assert.match(wf.nodes.find((n) => n.name === 'Lead: ler conversa').parameters.jsonBody, /thinking: \{ type: 'disabled' \}/);
  assert.throws(() => corrigirFluxo(wf, { numerosNodus: NUMEROS_NODUS }), /esperava 1|Falta a etapa/);
  for (const numerosNodus of [undefined, [], ['']]) assert.throws(() => corrigirFluxo(original, { numerosNodus }), /WhatsApp dos donos/, 'sem número, ninguém saberia da queda');
});
