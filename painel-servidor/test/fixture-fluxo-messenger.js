// As etapas do "Agente Messenger" que a pausa única muda, com o código que estava no n8n em 22/12/2026.
// Sem tokens, telefones ou o prompt inteiro: só os trechos que a correção procura.
const no = (name, type, parameters, extra = {}) => ({ id: name, name, type: `n8n-nodes-base.${type}`, typeVersion: 2, position: [0, 0], parameters, ...extra });
const codigo = (name, jsCode) => no(name, 'code', { jsCode });
const http = (name, url, jsonBody) => no(name, 'httpRequest', { method: 'POST', url, jsonBody }, { onError: 'continueRegularOutput' });
const painel = (name, rota, jsonBody) => http(name, `http://painel-nodus:3001/api/n8n/${rota}`, jsonBody);
const se = (name, leftValue) => no(name, 'if', { conditions: { conditions: [{ leftValue }] } });

const FILTRAR = `// Mensagens recebidas pela Página do Facebook (Messenger)
const cfg = $('Config').first().json;
const st = $getWorkflowStaticData('global');
st.pausados = st.pausados || {};

const PROMPT = "Você é {NOME_AGENTE}.\\n\\n## PASSAGEM AO CORRETOR\\n\\nNesse caso:\\n1. Escreva uma mensagem natural ao cliente.\\n2. Coloque o bloco.";

const out = [];
for (const item of $input.all()) {
  const b = item.json.body || {};
  if (b.object !== 'page') continue;
  for (const entry of b.entry || []) {
    for (const ev of entry.messaging || []) {
      const m = ev.message || {};
      // Mensagem enviada pela própria Página: se foi o corretor (não o robô), pausa o robô 24h
      if (m.is_echo) {
        if (!m.app_id || String(m.app_id) !== String(cfg.FB_APP_ID)) {
          st.pausados[ev.recipient.id] = Date.now() + 24 * 3600e3;
        }
        continue;
      }
      const psid = ev.sender && ev.sender.id;
      if (!psid) continue;
      const ate = st.pausados[psid];
      if (ate && Date.now() < ate) continue;
      let texto = String(m.text || (ev.postback && ev.postback.title) || '').trim();
      if (!texto) {
        if (!m.attachments) continue;
        texto = '[O cliente mandou um áudio, foto ou arquivo que você não consegue abrir. Peça com simpatia para ele escrever em texto.]';
      }
      const systemPrompt = PROMPT
        .replaceAll('{NOME_AGENTE}', cfg.NOME_AGENTE)
        + '\\n- Canal: Messenger (Página do Facebook do corretor ' + cfg.NOME_CORRETOR + '). Você não tem o telefone do cliente: antes de passar ao corretor, peça o WhatsApp dele e coloque no campo observacoes do bloco [PASSAR_CORRETOR].'
        + '\\n- Não use formatação com asteriscos; o Messenger mostra texto simples.\\n';
      out.push({ json: { canal: 'messenger', psid, texto, systemPrompt } });
    }
  }
}
return out;`;

const PODE = `// O Painel Nodus diz se a equipe assumiu esta conversa (botão "Eu respondo").
// Se o painel não responder, o Telles segue normal.
const originais = $('Filtrar mensagem').all();
const respostas = $input.all();
const saida = [];
originais.forEach((o, i) => {
  const r = respostas[i] && respostas[i].json;
  if (r && r.agente_deve_responder === false) return;
  saida.push({ json: o.json, pairedItem: { item: i } });
});
return saida;`;

const BALOES = `const ctx = $('Filtrar mensagem').first().json;
let raw = String($json.output || '');
let resumo = null;
let imoveis = '';
const k = raw.search(/\\[PASSAR_CORRETOR\\]/i);
if (k >= 0) {
  const bloco = raw.slice(k).replace(/\\[PASSAR_CORRETOR\\]/i, '').trim();
  raw = raw.slice(0, k);
  resumo = JSON.parse(bloco);
}
const baloes = raw.split(/\\n?\\s*^---\\s*$\\s*\\n?/m).map(s => s.trim()).filter(Boolean).slice(0, 3);
return baloes.map((text, i) => ({ json: { psid: ctx.psid, text, ultimo: i === baloes.length - 1, passar: !!resumo, resumo, imoveis } }));`;

const RESUMIR = `const cfg = $('Config').first().json;
const st = $getWorkflowStaticData('global');
st.pausados = st.pausados || {};
const c = $('Montar balões').item.json;
st.pausados[c.psid] = Date.now() + 24 * 3600e3;
const r = c.resumo || {};
const txt = ['*Novo cliente pelo Messenger*',
  'Nome: ' + (r.nome || '-'), 'Visita: ' + (r.visita || '-'),
  'Obs (WhatsApp do cliente?): ' + (r.observacoes || '-'), '',
  'Responda pela caixa de entrada da Página. O robô ficou pausado 24h para esse cliente.'].join('\\n');
const corretor = String(cfg.NUMERO_CORRETOR || '').replace(/\\D/g, '');
return { json: { session: 'default', chatId: corretor + '@c.us', text: txt } };`;

const INTERPRETAR = `const resposta = $input.first().json || {};
const bruto = (resposta.content || []).map((c) => c.text || '').join('').trim();
let lead = null;
try { lead = JSON.parse(bruto); } catch { lead = null; }
const temperatura = String(lead?.temperatura || '').trim().toUpperCase();
if (!['QUENTE', 'MORNO', 'FRIO'].includes(temperatura)) return [];
const limpo = (v, max) => (v == null ? null : String(v).trim().slice(0, max) || null);
return [{ json: { pagina_id: $('Config').first().json.PAGE_ID, contato_id: $('Filtrar mensagem').first().json.psid, temperatura, motivo: limpo(lead.motivo, 160),
    telefone: limpo(lead.telefone, 30),
    orcamento: limpo(lead.orcamento, 120), interesse: limpo(lead.interesse, 300), modelo: resposta.model, uso: resposta.usage || null } }];`;

const PG = "pagina_id: $('Config').first().json.PAGE_ID, contato_id: $('Filtrar mensagem').first().json.psid";
const WAHA = '={{ JSON.stringify({ session: $json.session, chatId: $json.chatId, text: $json.text }) }}';
const LIGACOES = {
  'Mensagem recebida': ['Tokens das Páginas'], 'Tokens das Páginas': ['Config'], Config: ['Filtrar mensagem'],
  'Filtrar mensagem': ['Painel: mensagem recebida'], 'Painel: mensagem recebida': ['Painel: pode responder?'], 'Painel: pode responder?': ['Agente Imobiliária'],
  'Agente Imobiliária': ['Montar balões'], 'Montar balões': ['Enviar balões'], 'Enviar balões': ['Passar ao corretor?', 'Painel: resposta enviada'],
  'Passar ao corretor?': ['Pausar e resumir'], 'Pausar e resumir': ['Avisar corretor', 'Painel: passou ao corretor'], 'Painel: resposta enviada': ['Lead: ler conversa'], 'Lead: ler conversa': ['Lead: interpretar'], 'Lead: interpretar': ['Painel: lead'],
};

export const fluxoMessenger = () => ({
  id: 'original', name: 'Agente Messenger', active: true, settings: { executionOrder: 'v1' },
  nodes: [
    no('Verificação Meta', 'webhook', { path: 'messenger' }, { webhookId: 'w1' }),
    no('Mensagem recebida', 'webhook', { path: 'messenger', httpMethod: 'POST' }, { webhookId: 'w2' }),
    http('Tokens das Páginas', 'https://graph.facebook.com/me/accounts', '={{ JSON.stringify({}) }}'),
    codigo('Config', '/* no n8n; aqui o teste devolve a configuração */'),
    codigo('Filtrar mensagem', FILTRAR),
    painel('Painel: mensagem recebida', 'mensagem-recebida', "={{ JSON.stringify({ pagina_id: $('Config').first().json.PAGE_ID, contato_id: $json.psid, texto: $json.texto }) }}"),
    codigo('Painel: pode responder?', PODE),
    { ...no('Agente Imobiliária', 'agent', {}), type: '@n8n/n8n-nodes-langchain.agent' },
    codigo('Montar balões', BALOES),
    http('Enviar balões', 'https://graph.facebook.com/me/messages', '={{ JSON.stringify({ para: $json.psid, texto: $json.text }) }}'),
    se('Passar ao corretor?', "={{ $itemIndex === $('Montar balões').all().length - 1 && $('Montar balões').first().json.passar === true }}"),
    codigo('Pausar e resumir', RESUMIR),
    http('Avisar corretor', 'https://waha.exemplo/api/sendText', WAHA),
    painel('Painel: passou ao corretor', 'evento', `={{ JSON.stringify({ ${PG}, nome: ((String($json.text).match(/Nome: (.*)/) || [])[1] || ''), resumo: String($json.text || '').slice(0, 1500), tipo: /Visita: (?!-)/.test($json.text) ? 'visita' : 'resumo', texto: 'Telles passou ' + ((String($json.text).match(/Nome: (.*)/) || [])[1] || 'um cliente') + ' para ' + $('Config').first().json.NOME_CORRETOR }) }}`),
    painel('Painel: resposta enviada', 'resposta-enviada', `={{ JSON.stringify({ ${PG}, texto: $('Montar balões').all().map(i => i.json.text).filter(Boolean).join('\\n\\n') }) }}`),
    http('Lead: ler conversa', 'https://api.anthropic.com/v1/messages', "={{ JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 300, system: \"- orcamento: renda, entrada ou valor que o cliente disse, como ele disse, ou null.\\n\\nResponda somente com este JSON:\\n{\\\"temperatura\\\":\\\"QUENTE\\\",\\\"telefone\\\":null}\", messages: [] }) }}"),
    codigo('Lead: interpretar', INTERPRETAR),
    painel('Painel: lead', 'lead', '={{ JSON.stringify($json) }}'),
  ],
  connections: Object.fromEntries(Object.entries(LIGACOES).map(([de, para]) => [de, { main: [para.map((node) => ({ node, type: 'main', index: 0 }))] }])),
});
