// O fluxo novo do agente, de ponta a ponta, conversando com o painel de verdade (local).
// Simulado aqui: o n8n (mini-n8n.js), a Meta, o WhatsApp e o Claude. De verdade: o código e as fórmulas das etapas e o painel.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, mock, test } from 'node:test';
import { montarFluxo } from '../n8n/telles.js';
import { criarApp } from '../src/app.js';
import { criarRegistroDeEventos } from '../src/atualizacoes.js';
import { hashSenha } from '../src/auth.js';
import { normalizarAgentes } from '../src/config.js';
import { abrirBanco } from '../src/db.js';
import { criarMeta } from '../src/meta.js';
import { executar, formula } from './mini-n8n.js';

const PAGINA = '900000000000001';
const OUTRA = '900000000000002';
const APP = '555';
const CORRETOR = '5500000000009';
const DONOS = ['5500000000001', '5500000000002'];
const DADOS = {
  nome: 'Agente de teste', agente: 'Telles', imobiliaria: 'Imobiliária Exemplo', cidade: 'Cidade Exemplo (MT)', site: 'https://imobiliaria.exemplo', vende: 'Vende casas, apartamentos e terrenos.', appId: APP,
  paginas: [{ id: PAGINA, nome: 'Página do Keni', corretor: 'Keni' }, { id: OUTRA, nome: 'Página do Eliel', corretor: 'Eliel' }],
  instrucoes: 'Você é {NOME_AGENTE}, da {NOME_IMOBILIARIA}, em {CIDADE}. Passe ao {NOME_CORRETOR} com [PASSAR_CORRETOR]{"nome":"..."}. Site: {SITE}.',
};
/** O fluxo como fica depois que alguém preenche os telefones no n8n. */
function preenchido(wf = montarFluxo(DADOS)) {
  const c = wf.nodes.find((n) => n.name === 'Config').parameters;
  c.jsCode = c.jsCode.replaceAll("whatsapp: 'PREENCHER'", `whatsapp: '+55 (00) 00000-0009'`).replace("['PREENCHER', 'PREENCHER']", JSON.stringify(DONOS));
  return wf;
}

const config = {
  n8nChave: 'chave-n8n-de-teste-com-24-chars', graphVersao: 'v26.0', pausaHoras: 24, origens: [], custos: {},
  agentes: normalizarAgentes([{ id: 'telles', nome: 'Telles', cliente: 'Imobiliária', canais: [{ tipo: 'messenger', id: PAGINA, nome: 'Página do Keni' }, { tipo: 'messenger', id: OUTRA, nome: 'Página do Eliel' }], posts: { ativo: false, site: 'https://imobiliaria.exemplo' } }]),
};
const semRede = async () => new Response('{}', { status: 500 });

let repo;
let externo;
let interno;
let token;
let wf;
let estado;
let claude;
let haiku;
let meta; // o que a Meta responde a cada envio
let painelNoAr;
let saiu;
let contagens;
let mid = 0;

before(async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-06T18:00:00Z') });
  repo = abrirBanco(':memory:');
  repo.criarUsuario({ nome: 'Arthur', email: 'arthur@nodus.com', senha_hash: hashSenha('senha-do-arthur'), papel: 'nodus', dono: true });
  const app = criarApp({ config, repo, meta: criarMeta({ graphVersao: 'v26.0', agentes: config.agentes, fetchImpl: semRede }), evento: criarRegistroDeEventos({ repo, avisar: () => {} }), fetchImpl: semRede });
  externo = http.createServer((q, s) => app.lidar(q, s));
  interno = http.createServer((q, s) => app.lidarInterno(q, s));
  for (const s of [externo, interno]) await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  token = (await pedirAoPainel('/api/entrar', { email: 'arthur@nodus.com', senha: 'senha-do-arthur' })).token;
  const casa = (ref, preco, quartos, bairro) => repo.salvarImovel('telles', {
    ref, url: `https://imobiliaria.exemplo/imovel/${ref}`, titulo: `Casa ${ref}`, tipo: 'Casa', bairro, cidade: 'Cidade Exemplo/MT', preco, preco_anterior: null, quartos, suites: 1, banheiros: 2, vagas: 2, area: 75,
    situacao: null, mcmv: true, financiavel: true, status: null, transacao: 'Venda', fotos: [`https://fotos.exemplo/${ref}.jpg`], descricao: '', atualizado_site: null,
  });
  casa('101', 285000, 2, 'Vila Nova');
  casa('102', 390000, 3, 'Jardim Floriza');
  after(() => app.fechar());
});
after(() => {
  externo.close();
  interno.close();
});
beforeEach(() => {
  wf = preenchido();
  estado = {};
  claude = () => 'Oi!';
  haiku = () => ({ temperatura: 'MORNO', motivo: 'perguntou de casas' });
  meta = () => ({ message_id: `enviada-${++mid}` });
  painelNoAr = true;
  saiu = { cliente: [], corretor: [], donos: [], leituras: [], digitando: 0 };
  contagens = [];
});

const pedirAoPainel = async (caminho, corpo) =>
  (await fetch(`http://127.0.0.1:${externo.address().port}${caminho}`, { method: corpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined })).json();

async function internet({ etapa, metodo, url, corpo, itens }) {
  if (etapa === 'Contar 10 minutos') return contagens.push(itens) && [];
  if (url.hostname === 'painel-nodus') {
    if (!painelNoAr) throw new Error('connect ECONNREFUSED');
    const r = await fetch(`http://127.0.0.1:${interno.address().port}${url.pathname}${url.search}`, { method: metodo, headers: { 'content-type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined });
    if (!r.ok) throw new Error(`${etapa}: ${r.status} ${await r.text()}`);
    return r.json();
  }
  if (url.pathname.endsWith('/me/accounts')) return { data: [{ id: PAGINA, name: 'A', access_token: 'chave-da-pagina-1' }, { id: OUTRA, name: 'B', access_token: 'chave-da-pagina-2' }] };
  if (url.pathname.endsWith('/me/messages')) {
    if (corpo.sender_action) return (saiu.digitando++, {});
    const r = meta(corpo);
    saiu.cliente.push({ chave: url.searchParams.get('access_token'), para: corpo.recipient.id, ...corpo.message });
    return r;
  }
  if (url.hostname === 'graph.facebook.com') return { first_name: 'Maria', last_name: 'Exemplo', id: 'x' };
  if (url.hostname === 'waha') {
    assert.equal(url.pathname, '/api/sendText');
    const numero = corpo.chatId.replace('@c.us', '');
    assert.ok([CORRETOR, ...DONOS].includes(numero), `WhatsApp para número estranho: ${corpo.chatId}`);
    (numero === CORRETOR ? saiu.corretor : saiu.donos).push(corpo.text);
    return { id: 'ok' };
  }
  if (url.hostname === 'api.anthropic.com') {
    saiu.leituras.push(corpo);
    const lido = haiku();
    const usage = { input_tokens: 1500, output_tokens: 90 };
    return lido ? { model: 'claude-haiku-5-5', content: [{ type: 'text', text: JSON.stringify(lido) }], usage } : { model: 'claude-haiku-5-5', stop_reason: 'max_tokens', content: [{ type: 'thinking' }], usage };
  }
  throw new Error(`Endereço que o teste não conhece: ${url}`);
}
/** Uma mensagem que chega pela Meta. Se o fluxo parar com erro, o n8n chama o "Error Trigger" dele mesmo. */
async function chega(ev, { pagina = PAGINA } = {}) {
  mock.timers.tick(1000);
  const itens = [{ json: { headers: {}, query: {}, body: { object: 'page', entry: [{ id: pagina, messaging: [ev] }] } } }];
  try {
    return await executar(wf, { inicio: 'Mensagem recebida', itens, estado, internet, agente: claude });
  } catch (e) {
    await executar(wf, { inicio: 'Deu erro no fluxo', itens: [{ json: { execution: { lastNodeExecuted: e.etapa, error: { message: e.message } } } }], estado, internet });
    return { parou: e.message };
  }
}
const cliente = (psid, text, onde) => chega({ sender: { id: psid }, recipient: { id: PAGINA }, message: { mid: `m${++mid}`, text } }, onde);
async function passar10min() {
  mock.timers.tick(10 * 60e3);
  for (const itens of contagens.splice(0)) await executar(wf, { inicio: 'Depois de 10 minutos', itens, estado: structuredClone(estado), internet });
}
const conversa = async (psid) => (await pedirAoPainel('/api/conversas')).find((c) => c.contato_id === psid);
const mensagens = async (psid) => (await pedirAoPainel(`/api/conversas/${(await conversa(psid)).id}`)).mensagens;
const FICHA = { nome: 'Ana', whatsapp: '65 90000-0000', visita: 'quinta, 07/01, às 10h', imovel: 'Casa no Jardim Floriza, R$ 390.000 (ref. 102)', renda: 'R$ 7.000', tipo_renda: 'CLT', fgts: '5 anos', entrada: 'R$ 60 mil', valor: 'até R$ 400 mil', cidade: '', nome_limpo: null, observacoes: '' };
const passar = (ficha) => `Marcado para quinta às 10h, na casa do Jardim Floriza.\n\n[PASSAR_CORRETOR]${JSON.stringify(ficha)}`;

test('sem os telefones preenchidos o fluxo se recusa a rodar e diz o que falta; Página desconhecida também', async () => {
  wf = montarFluxo(DADOS);
  assert.match((await cliente('a0', 'Oi')).parou, /falta o WhatsApp de Keni/);
  wf = preenchido();
  assert.match((await cliente('a0', 'Oi', { pagina: '1' })).parou, /Página 1 não está na lista/);
  assert.deepEqual(saiu.cliente, []);
});

test('mensagem comum: digitando, balões na ordem, chave da Página certa, tudo no painel e a ficha lida depois da resposta', async () => {
  let visto;
  claude = (j) => ((visto = j), 'Oi! Aqui é o Telles.\n---\n**Qual** é o seu nome?');
  haiku = () => ({ temperatura: 'QUENTE', motivo: 'quer visitar', nome: 'Ana', telefone: null, orcamento: 'até R$ 400 mil', interesse: 'Casa de 3 quartos. Visita quinta, 07/01, às 10h' });
  await cliente('a1', 'Quero uma casa');
  assert.equal(saiu.digitando, 1);
  assert.deepEqual(saiu.cliente.map((m) => [m.chave, m.para, m.text]), [['chave-da-pagina-1', 'a1', 'Oi! Aqui é o Telles.'], ['chave-da-pagina-1', 'a1', 'Qual é o seu nome?']]);
  assert.equal(visto.texto, '[agora: quarta-feira, 06/01/2027 14:00] Quero uma casa');
  assert.match(visto.sistema, /^Você é Telles, da Imobiliária Exemplo, em Cidade Exemplo \(MT\)\. Passe ao Keni com \[PASSAR_CORRETOR\]\{"nome":"\.\.\."\}\. Site: https:\/\/imobiliaria\.exemplo\./);
  assert.match(visto.sistema, /## DADOS DA EMPRESA/);
  assert.deepEqual((await mensagens('a1')).map((m) => `${m.autor}: ${m.texto}`), ['cliente: Quero uma casa', 'agente: Oi! Aqui é o Telles.\n\nQual é o seu nome?']);
  const c = await conversa('a1');
  assert.deepEqual([c.lead_temperatura, c.lead_orcamento, c.lead_interesse, c.contato_nome], ['QUENTE', 'até R$ 400 mil', 'Casa de 3 quartos. Visita quinta, 07/01, às 10h', 'Ana']);
  const [leitura] = saiu.leituras;
  assert.deepEqual([leitura.model, leitura.max_tokens, leitura.thinking], ['claude-haiku-5-5', 300, { type: 'disabled' }]);
  assert.match(leitura.messages[0].content, /Hoje: .*2027[\s\S]*Cliente: Quero uma casa\nAtendente: Oi! Aqui é o Telles\./);
  assert.deepEqual([saiu.corretor, saiu.donos], [[], []]);
});

test('cada Página usa a sua chave e o seu corretor', async () => {
  claude = (j) => (assert.match(j.sistema, /Passe ao Eliel/), 'Oi!');
  await cliente('a2', 'Oi', { pagina: OUTRA });
  assert.equal(saiu.cliente[0].chave, 'chave-da-pagina-2');
});

test('imóveis: viram cards com foto e link, depois do último balão; o painel guarda os cards', async () => {
  claude = () => 'Separei duas.\n---\nQual te agradou?\n[IMOVEIS: 102, 101]';
  await cliente('b1', 'Casa até 400 mil');
  assert.deepEqual(saiu.cliente.slice(0, 2).map((m) => m.text), ['Separei duas.', 'Qual te agradou?']);
  assert.equal(saiu.cliente.length, 3);
  const [um, dois] = saiu.cliente[2].attachment.payload.elements;
  assert.deepEqual([um.title, um.subtitle, um.image_url, um.buttons[0].url], ['Casa • R$ 390.000', '3 quartos • 1 suíte • 2 banh. • 75 m² • Jardim Floriza', 'https://fotos.exemplo/102.jpg', 'https://imobiliaria.exemplo/imovel/102']);
  assert.match(dois.title, /285\.000/);
  assert.match((await mensagens('b1')).at(-1).texto, /Mandou 2 imóveis/);
});

test('imóvel que saiu do site: o cliente recebe o link do site em vez de nada', async () => {
  claude = () => 'Olha esta.\n[IMOVEIS: 999]';
  await cliente('b2', 'Tem outra?');
  assert.equal(saiu.cliente.at(-1).text, 'As opções estão todas aqui: https://imobiliaria.exemplo');
});

test('passagem: resumo completo no WhatsApp do corretor, conversa com a equipe no painel, sem linhas vazias', async () => {
  claude = () => passar(FICHA);
  await cliente('c1', 'Pode ser quinta às 10h');
  assert.equal(saiu.corretor.length, 1);
  assert.match(saiu.corretor[0], /Nome: Ana\nWhatsApp: 65 90000-0000\nVisita: quinta, 07\/01, às 10h\nImóvel: Casa no Jardim Floriza/);
  assert.match(saiu.corretor[0], /Renda da família: R\$ 7\.000/);
  assert.doesNotMatch(saiu.corretor[0], /Cidade:|Nome limpo:|Obs:|null|undefined/);
  const c = await conversa('c1');
  assert.deepEqual([c.agente_ativo, c.contato_nome, c.telefone], [false, 'Ana', '65 90000-0000']);
  assert.doesNotMatch(saiu.cliente.map((m) => m.text).join(), /PASSAR_CORRETOR/);
});

test('na pausa o agente não responde: o cliente recebe um aviso só e o corretor é avisado; "Devolver" traz a conversa de volta', async () => {
  claude = () => passar(FICHA);
  await cliente('c2', 'Quinta às 10h');
  saiu.cliente = [];
  saiu.corretor = [];
  claude = () => assert.fail('o agente não podia responder');
  await cliente('c2', 'Pode ser 11h?');
  await cliente('c2', 'Alô?');
  assert.deepEqual(saiu.cliente.map((m) => m.text), ['Já passei seu contato para o Keni. Ele continua o atendimento com você.']);
  assert.equal(saiu.corretor.length, 2);
  assert.match(saiu.corretor[0], /Cliente: Ana\nMensagem: "Pode ser 11h\?"/);
  await pedirAoPainel(`/api/conversas/${(await conversa('c2')).id}/agente`, { ativo: true });
  let visto;
  claude = (j) => ((visto = j.texto), 'Claro.');
  await cliente('c2', 'Ainda está aí?');
  assert.match(visto, /Pode ser 11h\?/);
  assert.equal(visto.match(/Aviso do sistema/g).length, 1, 'a conversa vai uma vez só');
});

test('sem o nome o agente pergunta antes de passar; na segunda vez passa com o que tem', async () => {
  claude = () => passar({ ...FICHA, nome: '' });
  await cliente('c3', '65 90000-0000');
  assert.deepEqual(saiu.corretor, []);
  assert.match(saiu.cliente.at(-1).text, /seu nome/);
  claude = () => 'Certo.\n\n[PASSAR_CORRETOR]{"nome":"não informou"}';
  await cliente('c3', 'prefiro não dizer');
  assert.equal(saiu.corretor.length, 1);
  assert.match(saiu.corretor[0], /Nome: Maria Exemplo \(nome do Facebook, ele não disse\)\nWhatsApp: 65 90000-0000/);
});

test('deixou o WhatsApp e sumiu: em 10 minutos o corretor recebe', async () => {
  claude = () => 'Anotado! Qual é o seu nome?';
  haiku = () => ({ temperatura: 'QUENTE', telefone: '65 90000-0000', interesse: 'Casa no Centro' });
  await cliente('c4', 'meu zap é 65 90000-0000');
  assert.equal(contagens.length, 1);
  await passar10min();
  assert.equal(saiu.corretor.length, 1);
  assert.match(saiu.corretor[0], /WhatsApp: 65 90000-0000\nProcura: Casa no Centro/);
});

test('cliente que volta horas depois: a memória do n8n já apagou, então a conversa anterior vai junto; dentro da hora, não', async () => {
  const vistos = [];
  claude = (j) => (vistos.push(j.texto), 'Boa escolha, Ana.');
  await cliente('d1', 'Quero casa no Vila Nova');
  await cliente('d1', 'Sou a Ana');
  mock.timers.tick(3 * 3600e3);
  await cliente('d1', 'Voltei');
  assert.doesNotMatch(vistos[0], /Aviso do sistema/);
  assert.doesNotMatch(vistos[1], /Aviso do sistema/);
  assert.match(vistos[2], /já conversou com você antes[\s\S]*Cliente: Quero casa no Vila Nova[\s\S]*Você: Boa escolha, Ana\.[\s\S]*\]\nVoltei$/);
});

test('a leitura da ficha falhou: a equipe Nodus é avisada uma vez por hora, o cliente nem percebe e o custo é contado', async () => {
  haiku = () => null;
  await cliente('e1', 'Oi');
  await cliente('e1', 'Tem casa?');
  assert.equal(saiu.donos.length, 2, 'um aviso para cada dono');
  assert.match(saiu.donos[0], /A leitura do lead falhou[\s\S]*limite de 300 tokens/);
  assert.equal(saiu.cliente.length, 2);
  mock.timers.tick(3601e3);
  await cliente('e1', 'E agora?');
  assert.equal(saiu.donos.length, 4);
});

test('Claude sem crédito ou com resposta vazia: a equipe Nodus fica sabendo; antes o Telles parava calado', async () => {
  await cliente('f0', 'Oi');
  claude = () => {
    throw new Error('Your credit balance is too low to access the Anthropic API');
  };
  await cliente('f1', 'Oi');
  await cliente('f1', 'Oi?');
  assert.equal(saiu.donos.length, 2);
  assert.match(saiu.donos[0], /Etapa: Agente Imobiliária[\s\S]*falta de crédito na conta da Claude/);
  claude = () => '';
  await cliente('f1', 'Oi??');
  assert.match(saiu.donos.at(-1), /Etapa: Montar balões[\s\S]*resposta vazia/);
});

test('a Meta recusou o envio: aviso à Nodus e erro na conversa do painel', async () => {
  meta = () => {
    throw new Error('(#200) sem permissão');
  };
  await cliente('g1', 'Oi');
  assert.equal(saiu.donos.length, 2);
  assert.match(saiu.donos[0], /não entregou a resposta do Telles[\s\S]*sem permissão/);
  assert.match((await mensagens('g1')).at(-1).erro, /sem permissão/);
});

test('painel fora do ar: o agente atende assim mesmo, avisa os donos uma vez e não fala com quem já está com a equipe', async () => {
  claude = () => passar(FICHA);
  await cliente('h1', 'Quinta às 10h');
  saiu = { ...saiu, cliente: [], corretor: [], donos: [] };
  painelNoAr = false;
  claude = () => 'Tenho sim.';
  await cliente('h2', 'Tem casa no Centro?');
  await cliente('h1', 'Oi?');
  assert.deepEqual(saiu.cliente.map((m) => [m.para, m.text]), [['h2', 'Tenho sim.']]);
  assert.equal(saiu.donos.length, 2);
  assert.match(saiu.corretor[0], /Cliente: Ana[\s\S]*Meta Business Suite/);
});

test('a equipe respondeu pelo app da Meta: o painel guarda e o agente pausa; a mensagem do próprio agente não conta', async () => {
  await cliente('i1', 'Oi');
  const eco = (app_id) => chega({ sender: { id: PAGINA }, recipient: { id: 'i1' }, message: { mid: `m${++mid}`, is_echo: true, app_id, text: 'Aqui é o Keni' } });
  await eco(Number(APP));
  assert.equal((await conversa('i1')).agente_ativo, true);
  await eco(263902037430900);
  assert.equal((await conversa('i1')).agente_ativo, false);
  assert.equal((await mensagens('i1')).at(-1).autor, 'equipe');
});

test('áudio ou foto: o agente pede para escrever; mais de 3 balões não perde texto; marcador interno não vaza', async () => {
  let visto;
  claude = (j) => ((visto = j.texto), '[agora: x] Um\n---\nDois\n---\nTrês\n---\nQuatro');
  await chega({ sender: { id: 'j1' }, recipient: { id: PAGINA }, message: { mid: `m${++mid}`, attachments: [{ type: 'audio' }] } });
  assert.match(visto, /não consegue abrir/);
  assert.deepEqual(saiu.cliente.map((m) => m.text), ['Um', 'Dois', 'Três\n\nQuatro']);
});

test('verificação da Meta: só responde com a palavra certa, e nunca com a palavra de fábrica', async () => {
  const pedir = async (palavra) => (await executar(wf, { inicio: 'Verificação Meta', itens: [{ json: { query: { 'hub.verify_token': palavra, 'hub.challenge': '123' } } }], estado, internet })).feito['Responder verificação'][0].json;
  assert.deepEqual(await pedir('PREENCHER'), { codigo: 403, texto: 'palavra errada' });
  const p = wf.nodes.find((n) => n.name === 'Palavra da verificação').parameters;
  p.jsCode = p.jsCode.replace("PALAVRA = 'PREENCHER'", "PALAVRA = 'girassol'");
  assert.deepEqual(await pedir('girassol'), { codigo: 200, texto: '123' });
  assert.equal((await pedir('outra')).codigo, 403);
});

test('ferramenta de busca: os filtros da IA chegam ao painel e filtro vazio não atrapalha', async () => {
  const no = wf.nodes.find((n) => n.name === 'Buscar imoveis');
  const buscar = async (pedido) => {
    const $fromAI = (campo, _descricao, _tipo, padrao) => pedido[campo] ?? padrao;
    const url = new URL(no.parameters.url);
    for (const q of no.parameters.queryParameters.parameters) url.searchParams.set(q.name, String(formula(q.value, { $: () => ({ first: () => ({ json: { PAGE_ID: PAGINA } }) }), $fromAI })));
    return (await internet({ etapa: no.name, metodo: 'GET', url })).imoveis.map((i) => i.ref);
  };
  assert.deepEqual(await buscar({ valor_max: 400000, quartos: 3 }), ['102']);
  assert.deepEqual(await buscar({ valor_max: 300000, bairro: 'vila nova', tipo: 'casa' }), ['101']);
  assert.deepEqual(await buscar({}), ['102', '101']);
});

test('o arquivo sai desligado, sem chave, sem telefone, com todas as ligações certas e todas as etapas alcançadas', () => {
  const limpo = montarFluxo(DADOS);
  const texto = JSON.stringify(limpo);
  assert.equal(limpo.active, false);
  assert.doesNotMatch(texto, /EAA[A-Za-z0-9]{20}|sk-ant-|(?<!\d)55\d{10,11}(?!\d)(?<!5565999990000)/);
  const nomes = limpo.nodes.map((n) => n.name);
  assert.equal(new Set(nomes).size, nomes.length, 'nome repetido');
  const ligadas = new Set(['Leia antes']);
  for (const [de, tipos] of Object.entries(limpo.connections)) {
    ligadas.add(de);
    for (const ramo of Object.values(tipos).flat()) for (const x of ramo) ligadas.add(x.node);
  }
  assert.deepEqual([...ligadas].filter((n) => !nomes.includes(n)), [], 'ligação para etapa que não existe');
  assert.deepEqual(nomes.filter((n) => !ligadas.has(n)), [], 'etapa solta');
  assert.throws(() => montarFluxo({ ...DADOS, instrucoes: 'Oi {NOME_ERRADO}' }), /NOME_ERRADO/);
  assert.throws(() => montarFluxo({ ...DADOS, instrucoes: 'Oi {{ x }}' }), /fórmula/);
});
