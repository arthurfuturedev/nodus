// O fluxo do agente no Messenger, inteiro, pronto para importar no n8n. Este arquivo é a cópia de segurança do fluxo.
//
// montarFluxo({ ... }) devolve o JSON do fluxo. Para gerar o arquivo: node n8n/gerar.js dados.json instrucoes.md > fluxo.json
// Aqui não entram chaves, telefones nem as instruções de um cliente: o repositório é público. Chaves ficam nas credenciais
// do n8n e os telefones no nó "Config", que se recusa a rodar enquanto algum estiver como PREENCHER.
import { codigoDaFerramenta } from './credito.js';
import {
  AVISAR_CLIENTE, AVISAR_EQUIPE, DEIXOU_WHATSAPP, EQUIPE_RESPONDEU, INSISTIR, INSISTIR_RAPIDO, LEITURA_VAZIA, MINUTOS_SEM_NOME, PODE_RESPONDER, RESUMIR_PARADO, SEGURAR_SEM_NOME,
} from './pausa-unica.js';

const GRAPH = 'https://graph.facebook.com/v25.0';
const PAINEL = 'http://painel-nodus:3001/api/n8n';
const HORA = 3600e3;

const CONFIG = ({ paginas, agente, imobiliaria, cidade, site, appId }) => `// ===== PREENCHA AQUI =====
// Só no n8n: estes telefones não podem ir para o GitHub, que é público. Com DDI e DDD, exemplo: 5565999990000
const CORRETORES = {
${paginas.map((p) => `  '${p.id}': { nome: ${JSON.stringify(p.corretor)}, whatsapp: 'PREENCHER' }, // ${p.nome}`).join('\n')}
};
const DONOS_DA_NODUS = ['PREENCHER', 'PREENCHER']; // Arthur e Keni: recebem os avisos de erro e de queda
const FB_APP_ID = ${JSON.stringify(appId)}; // o app da Meta, para saber o que foi o agente que mandou
// ===== DAQUI PARA BAIXO NÃO MEXA =====
const body = $('Mensagem recebida').first().json.body || {};
const pagina = String(((body.entry || [])[0] || {}).id || '');
const corretor = CORRETORES[pagina];
if (!corretor) throw new Error('Config: a Página ' + pagina + ' não está na lista CORRETORES.');
const so = (v) => String(v).replace(/\\D/g, '');
const donos = DONOS_DA_NODUS.map(so).filter(Boolean);
if (!so(corretor.whatsapp)) throw new Error('Config: falta o WhatsApp de ' + corretor.nome + '.');
if (donos.length !== DONOS_DA_NODUS.length) throw new Error('Config: falta o WhatsApp dos donos da Nodus.');
// Guardado para o aviso de erro, que roda fora deste caminho.
$getWorkflowStaticData('global').donos = donos;
const conta = ($input.first().json.data || []).find((p) => String(p.id) === pagina);
if (!conta || !conta.access_token) throw new Error('Config: a Meta não devolveu a chave da Página ' + pagina + '. Confira a credencial de "Tokens das Páginas".');
return [{ json: {
  body, NOME_AGENTE: ${JSON.stringify(agente)}, NOME_IMOBILIARIA: ${JSON.stringify(imobiliaria)}, CIDADE: ${JSON.stringify(cidade)}, SITE: ${JSON.stringify(site)},
  NOME_CORRETOR: corretor.nome, NUMERO_CORRETOR: so(corretor.whatsapp), NUMEROS_NODUS: donos, FB_APP_ID, PAGE_ID: pagina, PAGE_TOKEN: conta.access_token,
} }];`;

const PALAVRA = `// Troque o PREENCHER por uma palavra inventada por você. A mesma palavra vai no app da Meta, em "Verificar token".
const PALAVRA = 'PREENCHER';
const q = $input.first().json.query || {};
const certa = PALAVRA !== 'PREENCHER' && q['hub.verify_token'] === PALAVRA;
return [{ json: certa ? { codigo: 200, resposta: q['hub.challenge'] } : { codigo: 403, resposta: 'palavra errada' } }];`;

const FILTRAR = `// Só entende a mensagem do cliente. Quem decide se o agente responde é o painel.
const out = [];
for (const item of $input.all()) {
  const b = item.json.body || {};
  if (b.object !== 'page') continue;
  for (const entry of b.entry || []) {
    for (const ev of entry.messaging || []) {
      const m = ev.message || {};
      // Mensagem da própria Página: a etapa "Equipe respondeu pela Meta?" cuida dela.
      if (m.is_echo) continue;
      const psid = ev.sender && ev.sender.id;
      if (!psid) continue;
      let texto = String(m.text || (ev.postback && ev.postback.title) || '').trim();
      if (!texto) {
        if (!m.attachments) continue;
        texto = '[O cliente mandou um áudio, foto ou arquivo que você não consegue abrir. Peça com simpatia para ele escrever em texto.]';
      }
      out.push({ json: { canal: 'messenger', psid, texto, em: Date.now(), mid: m.mid || (ev.postback && ev.postback.mid) || null } });
    }
  }
}
return out;`;

const LEMBRAR = `// A memória do n8n apaga a conversa depois de 1 hora parada (e quando o n8n reinicia). O painel guarda tudo:
// quem volta depois de um tempo chega ao agente com a conversa anterior junto.
const st = $getWorkflowStaticData('global');
st.ultima = st.ultima || {};
const agora = Date.now();
for (const p of Object.keys(st.ultima)) if (agora - st.ultima[p] > ${50 * 60e3}) delete st.ultima[p];
const historico = ($('Painel: mensagem recebida').first().json || {}).historico || [];
return $input.all().map((item) => {
  const { psid } = item.json;
  let texto = item.json.texto;
  const jaTem = /O que foi dito, para não perguntar de novo/.test(texto);
  const outros = historico.length > 1;
  if (outros && !st.ultima[psid] && !jaTem) {
    const conversa = historico.map((m) => (m.role === 'user' ? 'Cliente: ' : 'Você: ') + m.content).join('\\n').slice(-6000);
    texto = '[Aviso do sistema, não é o cliente falando. Este cliente já conversou com você antes. A conversa até aqui:\\n' + conversa
      + '\\nNão se apresente de novo nem repita perguntas. Responda só à última mensagem do cliente.]\\n' + texto;
  }
  st.ultima[psid] = agora;
  return { json: { ...item.json, texto }, pairedItem: item.pairedItem };
});`;

const BALOES = `// Separa a resposta do agente: os balões, os imóveis para mostrar e os dados para o corretor.
const ctx = $('Filtrar mensagem').first().json;
let raw = String($json.output || '').replace(/\\[agora:[^\\]]*\\]/gi, '');
let resumo = null;
const k = raw.search(/\\[PASSAR_CORRETOR\\]/i);
if (k >= 0) {
  const bloco = raw.slice(k);
  raw = raw.slice(0, k);
  try { resumo = JSON.parse(bloco.slice(bloco.indexOf('{'), bloco.lastIndexOf('}') + 1)); } catch { resumo = { observacoes: bloco.replace(/\\[PASSAR_CORRETOR\\]/i, '').trim().slice(0, 800) }; }
}
const refs = [...raw.matchAll(/\\[IMOVEIS:([^\\]]*)\\]/gi)].flatMap((m) => m[1].split(/[\\s,;]+/)).filter(Boolean).slice(0, 5);
raw = raw.replace(/\\[IMOVEIS:[^\\]]*\\]/gi, '').replace(/\\*\\*?/g, '');
const partes = raw.split(/^\\s*---+\\s*$/m).map((s) => s.trim()).filter(Boolean);
// No máximo 3 balões: o que passar disso vai junto no terceiro, nada se perde.
const baloes = (partes.length > 3 ? [...partes.slice(0, 2), partes.slice(2).join('\\n\\n')] : partes).map((s) => s.slice(0, 1900));
if (!baloes.length && refs.length) baloes.push('Dá uma olhada nestas opções:');
if (!baloes.length && resumo) baloes.push('Combinado. O ' + $('Config').first().json.NOME_CORRETOR + ' continua com você por aqui.');
if (!baloes.length) throw new Error('O agente devolveu uma resposta vazia e o cliente ficou sem resposta.');
${SEGURAR_SEM_NOME}return baloes.map((text, i) => ({ json: { psid: ctx.psid, text, ultimo: i === baloes.length - 1, passar, resumo, refs } }));`;

const MONTAR_CARDS = `// Os imóveis que o agente escolheu viram cards do Messenger. Se algum saiu do site ou o painel não respondeu, vai o link do site.
const ctx = $('Montar balões').first().json;
const achados = ($input.first().json || {}).imoveis || [];
const real = (v) => 'R$ ' + String(Math.round(v)).replace(/\\B(?=(\\d{3})+$)/g, '.');
const conta = (n, um, muitos) => (n ? n + ' ' + (n === 1 ? um : muitos) : null);
const elements = achados.map((i) => ({
  title: ((i.tipo || 'Imóvel') + ' • ' + real(i.preco)).slice(0, 80),
  subtitle: [conta(i.quartos, 'quarto', 'quartos'), conta(i.suites, 'suíte', 'suítes'), i.banheiros ? i.banheiros + ' banh.' : null, i.area ? i.area + ' m²' : null, i.bairro].filter(Boolean).join(' • ').slice(0, 80),
  ...(i.foto ? { image_url: i.foto } : {}),
  ...(i.url ? { default_action: { type: 'web_url', url: i.url }, buttons: [{ type: 'web_url', url: i.url, title: 'Ver fotos e detalhes' }] } : {}),
}));
const message = elements.length
  ? { attachment: { type: 'template', payload: { template_type: 'generic', elements } } }
  : { text: 'As opções estão todas aqui: ' + $('Config').first().json.SITE };
return [{ json: { body: { recipient: { id: ctx.psid }, messaging_type: 'RESPONSE', message } } }];`;

const RESUMIR = `// WhatsApp do corretor. Quem pausa o agente é o painel, no passo seguinte.
const cfg = $('Config').first().json;
const st = $getWorkflowStaticData('global');
st.comEquipe = st.comEquipe || {};
st.pausas = st.pausas || {};
st.nomes = st.nomes || {};
const c = $('Montar balões').first().json;
const r = c.resumo || {};
st.comEquipe[c.psid] = Date.now(); // na volta, o agente lê o que foi dito
st.pausas[c.psid] = { desde: Date.now(), ate: Date.now() + ${24 * HORA} }; // cópia, para quando o painel cair
if (r.nome) st.nomes[c.psid] = r.nome;
const dito = (v) => { const s = String(v == null ? '' : v).trim(); return /^(-|n\\/?a|null|undefined|não informou|nao informou)?$/i.test(s) ? '' : s; };
const linha = (rotulo, v) => (dito(v) ? rotulo + ': ' + dito(v) : null);
const text = [
  '*Novo cliente pelo Messenger*',
  'Nome: ' + (dito(r.nome) || 'não informado') + (r.sem_nome && dito(r.nome) ? ' (nome do Facebook, ele não disse)' : ''),
  'WhatsApp: ' + (dito(r.whatsapp) || 'não informado'),
  linha('Visita', r.visita), linha('Imóvel', r.imovel), linha('Procura', r.procura), linha('Valor', r.valor), linha('Cidade', r.cidade),
  linha('Renda da família', r.renda), linha('Tipo de renda', r.tipo_renda), linha('FGTS', r.fgts), linha('Entrada', r.entrada), linha('Nome limpo', r.nome_limpo), linha('Linha provável', r.linha),
  linha('Obs', r.observacoes), '',
  'Responda pelo painel. O ' + cfg.NOME_AGENTE + ' fica quieto com esse cliente até alguém clicar em "Devolver ao ' + cfg.NOME_AGENTE + '" ou passar 24 h sem resposta da equipe.',
].filter((l) => l !== null).join('\\n');
return [{ json: { session: 'default', chatId: String(cfg.NUMERO_CORRETOR).replace(/\\D/g, '') + '@c.us', text, nome: r.sem_nome ? '' : dito(r.nome), telefone: dito(r.whatsapp), visita: dito(r.visita) } }];`;

const CHECAR_BLOQUEIO = `// A Meta recusou a mensagem: o cliente ficou sem resposta. Avisa os donos da Nodus, no máximo uma vez por hora.
const erro = $input.all().map((i) => i.json.error).find(Boolean);
const st = $getWorkflowStaticData('global');
if (!erro) { delete st.bloqueio; return []; }
if (st.bloqueio && Date.now() - st.bloqueio <= ${HORA}) return [];
st.bloqueio = Date.now();
const cfg = $('Config').first().json;
const motivo = typeof erro === 'string' ? erro : erro.message || JSON.stringify(erro);
const text = ['*A Meta não entregou a resposta do ' + cfg.NOME_AGENTE + '*', 'Página do ' + cfg.NOME_CORRETOR + '.', 'Motivo: ' + String(motivo).slice(0, 300), '',
  'O cliente ficou sem resposta. Responda pela caixa de entrada da Página.'].join('\\n');
return cfg.NUMEROS_NODUS.map((n) => ({ json: { session: 'default', chatId: n + '@c.us', text } }));`;

const AVISAR_NODUS = `// Queda do painel: só para os donos da Nodus, uma vez por hora, até o painel voltar.
const cfg = $('Config').first().json;
const st = $getWorkflowStaticData('global');
const r = ($input.first() || {}).json || {};
if (r.duplicada) return [];
if (typeof r.agente_deve_responder === 'boolean') { delete st.queda; return []; }
if (st.queda && Date.now() - st.queda <= ${HORA}) return [];
st.queda = Date.now();
const text = ['*O painel da Nodus não respondeu*', 'Chegou uma mensagem na Página do ' + cfg.NOME_CORRETOR + ' e o painel não atendeu.', '',
  'O ' + cfg.NOME_AGENTE + ' continua respondendo, menos quem já está com a equipe. As conversas deste período não ficam gravadas no painel.'].join('\\n');
return cfg.NUMEROS_NODUS.map((n) => ({ json: { session: 'default', chatId: n + '@c.us', text } }));`;

const AVISAR_ERRO = `// Qualquer etapa que pare o fluxo cai aqui (o n8n chama sozinho): falta de crédito na Claude, chave vencida, etc.
// No máximo um aviso por hora para cada etapa.
const e = $input.first().json || {};
const st = $getWorkflowStaticData('global');
st.erros = st.erros || {};
const onde = (e.execution || {}).lastNodeExecuted || 'início';
if (st.erros[onde] && Date.now() - st.erros[onde] <= ${HORA}) return [];
st.erros[onde] = Date.now();
const erro = (e.execution || e.trigger || {}).error || {};
const motivo = String(erro.message || erro.description || 'sem detalhe').slice(0, 300);
const text = ['*O atendimento automático parou numa mensagem*', 'Etapa: ' + onde, 'Erro: ' + motivo, '',
  ...(/credit|balance|billing/i.test(motivo + ' ' + (erro.description || '')) ? ['Parece falta de crédito na conta da Claude.'] : []),
  'Um cliente ficou sem resposta. Veja a caixa de entrada da Página.'].join('\\n');
return (st.donos || []).map((n) => ({ json: { session: 'default', chatId: n + '@c.us', text } }));`;

// O leitor às vezes escreve algo antes ou depois do JSON: pega só o JSON.
const LER_FICHA = `const resposta = $input.first().json || {};
const bruto = (resposta.content || []).map((c) => c.text || '').join('');
let lead = null;
try { lead = JSON.parse((bruto.match(/\\{[\\s\\S]*\\}/) || [])[0]); } catch { lead = null; }
const temperatura = String((lead || {}).temperatura || '').trim().toUpperCase();
const leu = ['QUENTE', 'MORNO', 'FRIO'].includes(temperatura);
`;

const MONTAR_LEITURA = ({ vende }) => `// Depois de cada resposta, um leitor barato (Haiku) preenche a ficha do cliente no painel. Ele não fala com ninguém.
const cfg = $('Config').first().json;
const painel = $('Painel: mensagem recebida').first().json || {};
const conversa = (painel.historico || []).map((m) => (m.role === 'user' ? 'Cliente: ' : 'Atendente: ') + m.content)
  .concat('Atendente: ' + $('Montar balões').all().map((i) => i.json.text).join('\\n')).join('\\n');
const system = \`Você lê a conversa entre o atendente virtual de uma imobiliária e um cliente no Messenger e preenche a ficha do cliente (lead). Você não conversa com ninguém: devolve só um JSON.

Empresa: \${cfg.NOME_IMOBILIARIA}, \${cfg.CIDADE}. ${vende}

Temperaturas:

QUENTE: alta chance de fechar logo. Precisa de pelo menos dois destes sinais:
- renda, entrada ou orçamento informados e compatíveis com o imóvel que procura (ou acima dele), ou pagamento à vista;
- urgência ou prazo curto ("quero mudar este mês", "quero visitar", aceitou ou pediu visita);
- deixou telefone ou WhatsApp, ou pediu para falar com uma pessoa.

MORNO: interesse real, ainda decidindo. Faz perguntas específicas sobre imóveis, compara opções, depende de aprovação de crédito ou planeja para daqui a alguns meses.

FRIO: só disse oi ou perguntou preço sem dar detalhes; orçamento claramente incompatível; ou procura algo fora da região ou do tipo de imóvel que a empresa vende.

Regras:
- Julgue pelos fatos que o cliente disse. Não pelo tom do atendente nem pela simpatia do cliente.
- Nunca invente nome, telefone, renda, entrada, valor ou data. Se o cliente não disse, use null.
- Na dúvida entre duas temperaturas, escolha a mais baixa.
- motivo: até 10 palavras, em português, citando os fatos. Exemplo: "Renda R$ 9 mil, casa até R$ 300 mil, quer visitar".
- nome: o nome que o cliente disse ser o dele (não o do atendente nem o do corretor), ou null.
- telefone: o telefone ou WhatsApp que o cliente escreveu, ou null.
- orcamento: valor do imóvel que ele quer ou pode pagar, renda e entrada, como ele disse, ou null.
- interesse: o que o cliente procura e, se já combinou visita, o dia e a hora, em até 25 palavras, ou null. Troque "amanhã" ou "quarta" pela data. Exemplo: "Casa de 3 quartos no Centro. Visita quarta, 06/01, às 10h".

Responda somente com este JSON, sem nenhum texto antes ou depois e sem crases:
{"temperatura":"QUENTE ou MORNO ou FRIO","motivo":"...","nome":null,"telefone":null,"orcamento":null,"interesse":null}\`;
// thinking desligado: ligado, o Haiku gasta os 300 tokens pensando e devolve a ficha vazia.
return [{ json: { corpo: {
  model: 'claude-haiku-5-5', max_tokens: 300, thinking: { type: 'disabled' },
  system: system + (painel.conhecimento ? '\\n\\n## DADOS DA EMPRESA\\n' + painel.conhecimento : ''),
  messages: [{ role: 'user', content: 'Hoje: ' + $now.setZone('America/Cuiaba').setLocale('pt-BR').toFormat('cccc, dd/MM/yyyy') + '\\n\\nConversa (mais antiga primeiro):\\n\\n' + conversa }],
} } }];`;

const INTERPRETAR = `${LER_FICHA}if (!leu) return [];
const limpo = (v, max) => { const s = v == null ? '' : String(v).trim(); return s && !/^(null|-|n\\/?a)$/i.test(s) ? s.slice(0, max) : null; };
return [{ json: {
  pagina_id: $('Config').first().json.PAGE_ID, contato_id: $('Filtrar mensagem').first().json.psid, temperatura, motivo: limpo(lead.motivo, 160), nome: limpo(lead.nome, 120),
  telefone: limpo(lead.telefone, 30), orcamento: limpo(lead.orcamento, 120), interesse: limpo(lead.interesse, 300), modelo: resposta.model || 'claude-haiku-5-5', uso: resposta.usage || null,
} }];`;

const LEITURA_FALHOU = `// A ficha do cliente não foi lida: o painel fica sem a temperatura. Avisa os donos da Nodus, no máximo uma vez por hora.
${LER_FICHA}const st = $getWorkflowStaticData('global');
if (leu) { delete st.leitura; return []; }
if (st.leitura && Date.now() - st.leitura <= ${HORA}) return [];
st.leitura = Date.now();
const cfg = $('Config').first().json;
const motivo = resposta.error ? resposta.error.message || resposta.error : resposta.stop_reason === 'max_tokens' ? 'a leitura parou no meio (limite de 300 tokens)' : 'a leitura voltou sem a ficha';
const text = ['*A leitura do lead falhou*', 'Página do ' + cfg.NOME_CORRETOR + '.', 'Motivo: ' + String(typeof motivo === 'string' ? motivo : JSON.stringify(motivo)).slice(0, 300), '',
  'O ' + cfg.NOME_AGENTE + ' continua respondendo os clientes. No painel, a ficha fica sem Quente, Morno ou Frio até isso voltar.'].join('\\n');
return cfg.NUMEROS_NODUS.map((n) => ({ json: { session: 'default', chatId: n + '@c.us', text } }));`;

/**
 * Monta o fluxo.
 * paginas: [{ id, nome, corretor }]; instrucoes: o texto do agente, com {NOME_AGENTE}, {NOME_IMOBILIARIA}, {CIDADE}, {SITE} e {NOME_CORRETOR}.
 */
export function montarFluxo({ nome, agente, imobiliaria, cidade, site, vende, paginas, appId, instrucoes, fuso = 'America/Cuiaba', waha = 'http://waha:3000' }) {
  for (const [k, v] of Object.entries({ nome, agente, imobiliaria, cidade, site, vende, appId, instrucoes })) if (!v) throw new Error(`Falta "${k}" para montar o fluxo.`);
  if (!paginas?.length) throw new Error('Falta pelo menos uma Página.');
  const sobrando = instrucoes.match(/\{(?!NOME_AGENTE\}|NOME_IMOBILIARIA\}|CIDADE\}|SITE\}|NOME_CORRETOR\})[A-Z_]+\}/);
  if (/\{\{|\}\}/.test(instrucoes)) throw new Error('As instruções não podem ter {{ ou }}: o n8n leria como fórmula.');
  if (sobrando) throw new Error(`As instruções usam ${sobrando[0]}, que o fluxo não conhece.`);

  const nodes = [];
  const connections = {};
  const no = (name, type, typeVersion, position, parameters, extra = {}) => nodes.push({ id: crypto.randomUUID(), name, type, typeVersion, position, parameters, ...extra });
  const base = (tipo) => `n8n-nodes-base.${tipo}`;
  const langchain = (tipo) => `@n8n/n8n-nodes-langchain.${tipo}`;
  const SEGUIR = { onError: 'continueRegularOutput' };
  const codigo = (name, pos, jsCode, extra) => no(name, base('code'), 2, pos, { mode: 'runOnceForAllItems', language: 'javaScript', jsCode }, extra);
  const http = (name, pos, parameters, extra) => no(name, base('httpRequest'), 4.2, pos, parameters, extra);
  const json = (jsonBody) => ({ sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody });
  const painel = (name, pos, rota, corpo, extra) => http(name, pos, { method: 'POST', url: `${PAINEL}/${rota}`, ...json(corpo), options: { timeout: 5000 } }, { ...SEGUIR, ...extra });
  const naPagina = { sendQuery: true, specifyQuery: 'keypair', queryParameters: { parameters: [{ name: 'access_token', value: "={{ $('Config').first().json.PAGE_TOKEN }}" }] } };
  const messenger = (name, pos, corpo, extra) => http(name, pos, { method: 'POST', url: `${GRAPH}/me/messages`, ...naPagina, ...json(corpo), options: { timeout: 15000 } }, { ...SEGUIR, ...extra });
  const whatsapp = (name, pos) =>
    http(name, pos, { method: 'POST', url: `${waha}/api/sendText`, authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', ...json('={{ JSON.stringify({ session: $json.session, chatId: $json.chatId, text: $json.text }) }}'), options: { timeout: 15000 } }, {
      ...SEGUIR, ...INSISTIR, credentials: { httpHeaderAuth: { id: '', name: 'WAHA (WhatsApp)' } },
    });
  const se = (name, pos, leftValue) =>
    no(name, base('if'), 2.2, pos, {
      conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 }, conditions: [{ id: crypto.randomUUID(), leftValue, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' },
      looseTypeValidation: true, options: {},
    });
  const ligar = (de, para, tipo = 'main') => {
    connections[de] ||= {};
    connections[de][tipo] ||= [[]];
    connections[de][tipo][0].push({ node: para, type: tipo, index: 0 });
  };
  const caminho = (...nomes) => nomes.slice(1).forEach((n, i) => ligar(nomes[i], n));
  const QUEM = "pagina_id: $('Config').first().json.PAGE_ID, contato_id: $('Filtrar mensagem').first().json.psid";

  no('Leia antes', base('stickyNote'), 1, [-60, -700], {
    height: 420, width: 520,
    content: `## ${agente}: antes de publicar\n1. Abra **Config** e troque cada PREENCHER pelo WhatsApp (corretores e donos da Nodus).\n2. Abra **Palavra da verificação** e troque o PREENCHER por uma palavra sua. A mesma palavra vai no app da Meta.\n3. Escolha as credenciais: **Tokens das Páginas** (Query Auth, nome access_token), **Claude** e **Lead: ler conversa** (Anthropic) e os envios de WhatsApp (Header Auth, nome X-Api-Key).\n4. O painel precisa atender em http://painel-nodus:3001 e o WhatsApp em ${waha}.\n5. Publique e só então aponte o app da Meta para o endereço do webhook.\n\nAs instruções do ${agente} estão no nó **Agente Imobiliária**. As taxas da Caixa, só no nó **Simular parcela**.`,
  });

  // A Meta confere o endereço uma vez, quando ele é cadastrado no app.
  no('Verificação Meta', base('webhook'), 2, [0, -200], { httpMethod: 'GET', path: 'messenger', responseMode: 'responseNode', options: {} }, { webhookId: crypto.randomUUID() });
  codigo('Palavra da verificação', [220, -200], PALAVRA);
  no('Responder verificação', base('respondToWebhook'), 1.1, [440, -200], { respondWith: 'text', responseBody: '={{ $json.resposta }}', options: { responseCode: '={{ $json.codigo }}' } });
  caminho('Verificação Meta', 'Palavra da verificação', 'Responder verificação');

  // Entrada
  no('Mensagem recebida', base('webhook'), 2, [0, 200], { httpMethod: 'POST', path: 'messenger', responseMode: 'onReceived', options: {} }, { webhookId: crypto.randomUUID() });
  http('Tokens das Páginas', [220, 200], { method: 'GET', url: `${GRAPH}/me/accounts?fields=id,name,access_token&limit=100`, authentication: 'genericCredentialType', genericAuthType: 'httpQueryAuth', options: { timeout: 10000 } }, { ...INSISTIR_RAPIDO, credentials: { httpQueryAuth: { id: '', name: 'Meta (chave das Páginas)' } } });
  codigo('Config', [440, 200], CONFIG({ paginas, agente, imobiliaria, cidade, site, appId }));
  codigo('Filtrar mensagem', [660, 200], FILTRAR);
  painel('Painel: mensagem recebida', [880, 200], 'mensagem-recebida', "={{ JSON.stringify({ pagina_id: $('Config').first().json.PAGE_ID, contato_id: $json.psid, texto: $json.texto, mid: $json.mid }) }}", INSISTIR_RAPIDO);
  codigo('Painel: pode responder?', [1100, 200], PODE_RESPONDER);
  codigo('Lembrar conversa', [1320, 200], LEMBRAR);
  messenger('Digitando...', [1540, 200], "={{ JSON.stringify({ recipient: { id: $json.psid }, sender_action: 'typing_on' }) }}");
  caminho('Mensagem recebida', 'Tokens das Páginas', 'Config', 'Filtrar mensagem', 'Painel: mensagem recebida', 'Painel: pode responder?', 'Lembrar conversa', 'Digitando...', 'Agente Imobiliária', 'Montar balões', 'Enviar balões');

  // O agente
  const cfg = (campo) => `{{ $('Config').first().json.${campo} }}`;
  no('Agente Imobiliária', langchain('agent'), 3, [1760, 200], {
    promptType: 'define',
    text: `={{ '[agora: ' + $now.setZone('${fuso}').setLocale('pt-BR').toFormat('cccc, dd/MM/yyyy HH:mm') + '] ' + $('Lembrar conversa').first().json.texto }}`,
    options: {
      systemMessage: `=${instrucoes.trim().replace(/\{(NOME_AGENTE|NOME_IMOBILIARIA|CIDADE|SITE|NOME_CORRETOR)\}/g, (_, campo) => cfg(campo))}\n\n## DADOS DA EMPRESA (editados no Painel Nodus; se algo aqui divergir do que está acima, vale o que está aqui)\n{{ ($('Painel: mensagem recebida').first().json || {}).conhecimento || 'Nada preenchido.' }}`,
      maxIterations: 6,
    },
  }, { retryOnFail: true, maxTries: 2, waitBetweenTries: 3000 });
  // Esforço baixo: sem isso o Sonnet 5.5 pensa no nível alto em toda resposta, e pensar também é cobrado. Temperatura ele ignora.
  no('Claude', langchain('lmChatAnthropic'), 1.6, [1620, 460], { model: { __rl: true, mode: 'id', value: 'claude-sonnet-5-5' }, options: { maxTokensToSample: 4000, thinkingMode: 'adaptive', effort: 'low', promptCaching: '5m' } }, { credentials: { anthropicApi: { id: '', name: 'Anthropic (Claude)' } } });
  no('Memória por cliente', langchain('memoryBufferWindow'), 1.3, [1780, 460], { sessionIdType: 'customKey', sessionKey: "={{ 'fb:' + $('Lembrar conversa').first().json.psid }}", contextWindowLength: 30 });
  no('Simular parcela', langchain('toolCode'), 1.3, [1940, 460], {
    description: 'Calcula o financiamento: qual linha de crédito serve, a taxa, a parcela e se cabe na renda. Use sempre que falar de taxa, parcela, entrada mínima ou de quanto o cliente consegue financiar. Nunca faça essa conta de cabeça.',
    language: 'javaScript', jsCode: codigoDaFerramenta(), specifyInputSchema: true, schemaType: 'manual',
    inputSchema: JSON.stringify({
      type: 'object',
      properties: {
        renda_familiar: { type: 'number', description: 'Renda da família por mês, em reais, somando todos que vão entrar no financiamento' },
        valor_imovel: { type: 'number', description: 'Valor do imóvel em reais. 0 se o cliente só quer saber quanto consegue financiar' },
        entrada: { type: 'number', description: 'Entrada em reais, somando dinheiro e FGTS. 0 se ele não tem ou não disse' },
        tres_anos_fgts: { type: 'boolean', description: 'true se alguém da família tem 3 anos ou mais de carteira assinada, somando todos os empregos' },
        imovel_novo: { type: 'boolean', description: 'true só se o imóvel é novo, nunca morado. Na dúvida, false' },
        idade: { type: 'number', description: 'Idade da pessoa mais velha do financiamento. 0 se não souber' },
      },
      required: ['renda_familiar'],
    }, null, 2),
  });
  const ia = (campo, descricao, tipo, padrao) => `={{ $fromAI('${campo}', '${descricao}', '${tipo}', ${padrao}) }}`;
  no('Buscar imoveis', base('httpRequestTool'), 4.2, [2100, 460], {
    descriptionType: 'manual',
    toolDescription: 'Procura imóveis à venda no catálogo da imobiliária. Devolve até 5, com ref, preço, quartos, bairro e link. Use sempre que for sugerir um imóvel. "afrouxado" diz qual critério precisou ceder: conte isso ao cliente. "catalogo_vazio" quer dizer que a busca está fora do ar: mande o site.',
    method: 'GET', url: `${PAINEL}/imoveis`, sendQuery: true, specifyQuery: 'keypair',
    queryParameters: {
      parameters: [
        { name: 'pagina_id', value: "={{ $('Config').first().json.PAGE_ID }}" },
        { name: 'valor_max', value: ia('valor_max', 'Valor máximo em reais. 0 se o cliente não disse', 'number', 0) },
        { name: 'quartos', value: ia('quartos', 'Mínimo de quartos. 0 se tanto faz', 'number', 0) },
        { name: 'bairro', value: ia('bairro', 'Bairro que o cliente pediu. Vazio se tanto faz', 'string', "''") },
        { name: 'tipo', value: ia('tipo', 'casa, apartamento ou terreno. Vazio se tanto faz', 'string', "''") },
      ],
    },
    options: { timeout: 8000 },
  });
  ligar('Claude', 'Agente Imobiliária', 'ai_languageModel');
  ligar('Memória por cliente', 'Agente Imobiliária', 'ai_memory');
  ligar('Simular parcela', 'Agente Imobiliária', 'ai_tool');
  ligar('Buscar imoveis', 'Agente Imobiliária', 'ai_tool');

  // Resposta: um balão por vez, na ordem
  codigo('Montar balões', [2120, 200], BALOES);
  http('Enviar balões', [2340, 200], {
    method: 'POST', url: `${GRAPH}/me/messages`, ...naPagina, ...json("={{ JSON.stringify({ recipient: { id: $json.psid }, messaging_type: 'RESPONSE', message: { text: $json.text } }) }}"),
    options: { timeout: 15000, batching: { batch: { batchSize: 1, batchInterval: 1200 } } },
  }, SEGUIR);
  codigo('Checar bloqueio', [2560, 1060], CHECAR_BLOQUEIO);
  whatsapp('Avisar bloqueio', [2780, 1060]);
  caminho('Enviar balões', 'Checar bloqueio', 'Avisar bloqueio');

  // Imóveis em cards, depois do último balão
  const NO_ULTIMO = "$itemIndex === $('Montar balões').all().length - 1";
  se('Tem imóveis?', [2560, 0], `={{ ${NO_ULTIMO} && $('Montar balões').first().json.refs.length > 0 }}`);
  http('Dados dos imóveis', [2780, 0], {
    method: 'GET', url: `${PAINEL}/imoveis`, sendQuery: true, specifyQuery: 'keypair',
    queryParameters: { parameters: [{ name: 'pagina_id', value: "={{ $('Config').first().json.PAGE_ID }}" }, { name: 'refs', value: "={{ $('Montar balões').first().json.refs.join(',') }}" }] },
    options: { timeout: 8000 },
  }, SEGUIR);
  codigo('Montar cards', [3000, 0], MONTAR_CARDS);
  messenger('Enviar cards', [3220, 0], '={{ JSON.stringify($json.body) }}');
  const ERRO = "$json.error ? (typeof $json.error === 'string' ? $json.error : ($json.error.message || JSON.stringify($json.error))) : null";
  painel('Painel: cards enviados', [3440, 0], 'resposta-enviada', `={{ JSON.stringify({ ${QUEM}, mid: $json.message_id || null, texto: $('Montar cards').first().json.body.message.text || undefined, cards: (($('Montar cards').first().json.body.message.attachment || {}).payload || {}).elements, erro: ${ERRO} }) }}`);
  caminho('Enviar balões', 'Tem imóveis?', 'Dados dos imóveis', 'Montar cards', 'Enviar cards', 'Painel: cards enviados');

  // Passagem ao corretor
  se('Passar ao corretor?', [2560, 200], `={{ ${NO_ULTIMO} && $('Montar balões').first().json.passar === true }}`);
  codigo('Resumir para o corretor', [2780, 200], RESUMIR);
  whatsapp('Avisar corretor', [3000, 120]);
  painel('Painel: passou ao corretor', [3000, 300], 'evento', `={{ JSON.stringify({ ${QUEM}, nome: $json.nome, telefone: $json.telefone || undefined, resumo: String($json.text).slice(0, 1500), tipo: $json.visita ? 'visita' : 'resumo', texto: $('Config').first().json.NOME_AGENTE + ' passou ' + ($json.nome || 'um cliente') + ' para ' + $('Config').first().json.NOME_CORRETOR + ($json.visita ? '. Visita: ' + $json.visita : '') }) }}`, INSISTIR);
  caminho('Enviar balões', 'Passar ao corretor?', 'Resumir para o corretor', 'Avisar corretor');
  ligar('Resumir para o corretor', 'Painel: passou ao corretor');

  // Registro no painel. O n8n roda os ramos de cima para baixo: este vem primeiro, para o painel mostrar o texto antes dos cards.
  // O agente do n8n não conta os tokens: o uso é uma estimativa pelo tamanho dos textos.
  const fixo = Math.ceil(instrucoes.length / 3.5) + 1200;
  painel('Painel: resposta enviada', [2560, -180], 'resposta-enviada', `={{ JSON.stringify({ ${QUEM}, texto: $('Montar balões').all().map((i) => i.json.text).join('\\n\\n'), modelo: 'claude-sonnet-5-5', uso: { input_tokens: ${fixo} + Math.ceil(JSON.stringify(($('Painel: mensagem recebida').first().json || {}).historico || []).length / 3.5), output_tokens: Math.ceil($('Montar balões').all().map((i) => i.json.text).join('').length / 3.5) }, erro: $('Enviar balões').all().map((i) => i.json.error).filter(Boolean).map((e) => (typeof e === 'string' ? e : e.message || JSON.stringify(e)))[0] || null }) }}`, { executeOnce: true });
  ligar('Enviar balões', 'Painel: resposta enviada');

  // Ficha do lead, depois de cada resposta (e por último, para não atrasar os cards nem a passagem)
  codigo('Lead: montar leitura', [2560, 440], MONTAR_LEITURA({ vende }));
  http('Lead: ler conversa', [2780, 440], {
    method: 'POST', url: 'https://api.anthropic.com/v1/messages', authentication: 'predefinedCredentialType', nodeCredentialType: 'anthropicApi',
    sendHeaders: true, specifyHeaders: 'keypair', headerParameters: { parameters: [{ name: 'anthropic-version', value: '2023-06-01' }] }, ...json('={{ JSON.stringify($json.corpo) }}'), options: { timeout: 30000 },
  }, { ...SEGUIR, ...INSISTIR_RAPIDO, credentials: { anthropicApi: { id: '', name: 'Anthropic (Claude)' } } });
  codigo('Lead: interpretar', [3220, 380], INTERPRETAR);
  painel('Painel: lead', [3440, 380], 'lead', '={{ JSON.stringify($json) }}');
  codigo('Leitura falhou?', [3220, 540], LEITURA_FALHOU);
  whatsapp('Avisar leitura falhou', [3440, 540]);
  codigo('Leitura vazia?', [3220, 700], LEITURA_VAZIA);
  painel('Painel: custo da leitura vazia', [3440, 700], 'uso', '={{ JSON.stringify($json) }}');
  caminho('Enviar balões', 'Lead: montar leitura', 'Lead: ler conversa', 'Lead: interpretar', 'Painel: lead');
  caminho('Lead: ler conversa', 'Leitura falhou?', 'Avisar leitura falhou');
  caminho('Lead: ler conversa', 'Leitura vazia?', 'Painel: custo da leitura vazia');

  // Deixou o WhatsApp e sumiu, ou não disse o nome: em 10 minutos o corretor recebe assim mesmo.
  // A espera roda em outra execução deste mesmo fluxo: uma etapa Wait aqui seguraria todas as outras.
  codigo('Deixou o WhatsApp?', [3220, 860], DEIXOU_WHATSAPP);
  no('Contar 10 minutos', base('executeWorkflow'), 1.2, [3440, 860], { source: 'database', workflowId: { __rl: true, mode: 'id', value: '={{ $workflow.id }}' }, mode: 'once', options: { waitForSubWorkflow: false } }, SEGUIR);
  no('Depois de 10 minutos', base('executeWorkflowTrigger'), 1.1, [0, 1500], { inputSource: 'passthrough' });
  no('Esperar 10 minutos', base('wait'), 1.1, [220, 1500], { resume: 'timeInterval', amount: MINUTOS_SEM_NOME, unit: 'minutes' }, { webhookId: crypto.randomUUID() });
  painel('Painel: lead parado?', [440, 1500], 'lead-parado', `={{ JSON.stringify({ pagina_id: $json.pagina_id, contato_id: $json.contato_id, telefone: $json.telefone, corretor: $json.corretor, minutos: ${MINUTOS_SEM_NOME} }) }}`, INSISTIR);
  codigo('Resumir lead parado', [660, 1500], RESUMIR_PARADO);
  whatsapp('Avisar corretor (lead parado)', [880, 1500]);
  caminho('Lead: ler conversa', 'Deixou o WhatsApp?', 'Contar 10 minutos');
  caminho('Depois de 10 minutos', 'Esperar 10 minutos', 'Painel: lead parado?', 'Resumir lead parado', 'Avisar corretor (lead parado)');

  // Cliente que escreve enquanto a conversa está com a equipe, e queda do painel
  codigo('Avisar a equipe?', [1100, 880], AVISAR_EQUIPE);
  whatsapp('Avisar a equipe (WhatsApp)', [1320, 880]);
  caminho('Painel: mensagem recebida', 'Avisar a equipe?', 'Avisar a equipe (WhatsApp)');
  codigo('Avisar cliente da pausa?', [1100, 1060], AVISAR_CLIENTE);
  messenger('Enviar aviso da pausa', [1320, 1060], "={{ JSON.stringify({ recipient: { id: $json.psid }, messaging_type: 'RESPONSE', message: { text: $json.text } }) }}");
  painel('Painel: aviso enviado', [1540, 1060], 'resposta-enviada', `={{ JSON.stringify({ ${QUEM}, texto: $('Avisar cliente da pausa?').first().json.text, erro: ${ERRO} }) }}`);
  caminho('Painel: mensagem recebida', 'Avisar cliente da pausa?', 'Enviar aviso da pausa', 'Painel: aviso enviado');
  codigo('Avisar a Nodus?', [1100, 1240], AVISAR_NODUS);
  whatsapp('Avisar a Nodus (WhatsApp)', [1320, 1240]);
  caminho('Painel: mensagem recebida', 'Avisar a Nodus?', 'Avisar a Nodus (WhatsApp)');

  // Resposta da equipe pelo app da Meta: o painel guarda e pausa
  codigo('Equipe respondeu pela Meta?', [660, 0], EQUIPE_RESPONDEU);
  painel('Painel: resposta da equipe', [880, 0], 'eco', "={{ JSON.stringify({ pagina_id: $('Config').first().json.PAGE_ID, contato_id: $json.psid, texto: $json.texto, mid: $json.mid }) }}", INSISTIR);
  caminho('Config', 'Equipe respondeu pela Meta?', 'Painel: resposta da equipe');

  // Nome do perfil do Facebook, para a conversa não ficar sem nome
  se('Contato sem nome?', [1100, 700], '={{ !$json.contato_nome && !!$json.conversa_id }}');
  http('Contato: perfil no Facebook', [1320, 700], {
    method: 'GET', url: `=${GRAPH}/{{ $('Filtrar mensagem').first().json.psid }}`, sendQuery: true, specifyQuery: 'keypair',
    queryParameters: { parameters: [{ name: 'fields', value: 'first_name,last_name' }, ...naPagina.queryParameters.parameters] }, options: { timeout: 10000 },
  }, SEGUIR);
  se('Veio o nome?', [1540, 700], '={{ !!$json.first_name }}');
  painel('Painel: nome do contato', [1760, 700], 'contato', `={{ JSON.stringify({ ${QUEM}, nome: [$json.first_name, $json.last_name].filter(Boolean).join(' ') }) }}`);
  caminho('Painel: mensagem recebida', 'Contato sem nome?', 'Contato: perfil no Facebook', 'Veio o nome?', 'Painel: nome do contato');

  // O n8n chama este caminho quando qualquer execução deste fluxo para com erro
  no('Deu erro no fluxo', base('errorTrigger'), 1, [0, 1800], {});
  codigo('Avisar erro?', [220, 1800], AVISAR_ERRO);
  whatsapp('Avisar erro (WhatsApp)', [440, 1800]);
  caminho('Deu erro no fluxo', 'Avisar erro?', 'Avisar erro (WhatsApp)');

  return { name: nome, active: false, nodes, connections, settings: { executionOrder: 'v1', timezone: fuso }, pinData: {} };
}
