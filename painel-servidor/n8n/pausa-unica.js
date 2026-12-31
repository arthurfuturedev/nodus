// Correção da pausa do fluxo "Agente Messenger" (n8n): uma pausa só, a do painel.
//
// corrigirFluxo(fluxo) recebe o fluxo como está no n8n e devolve uma CÓPIA corrigida. Não muda o original.
// A cópia nasce segura para testar: outro endereço de webhook (a Meta não chama) e dados presos (pinData) nas
// etapas que falam com a Meta, o WhatsApp e o painel. O n8n ignora dados presos quando o fluxo está publicado.
// Cada troca de texto precisa achar o trecho exatamente uma vez: se o fluxo mudou, dá erro em vez de estragar.

const PAINEL = 'http://painel-nodus:3001/api/n8n';
// Com o cliente esperando a resposta: 3 tentativas, no máximo uns 20 s.
export const INSISTIR_RAPIDO = { retryOnFail: true, maxTries: 3, waitBetweenTries: 3000 };
// O que não pode se perder (passagem, resposta da equipe): 5 tentativas, o máximo do n8n, cerca de 45 s.
export const INSISTIR = { retryOnFail: true, maxTries: 5, waitBetweenTries: 5000 };
export const MINUTOS_SEM_NOME = 10;

export const EQUIPE_RESPONDEU = `// A equipe respondeu pelo app da Meta (não foi o Telles nem o painel): o painel guarda a mensagem e pausa o Telles.
const cfg = $('Config').first().json;
const st = $getWorkflowStaticData('global');
st.pausas = st.pausas || {};
const out = [];
for (const item of $input.all()) {
  const b = item.json.body || {};
  if (b.object !== 'page') continue;
  for (const entry of b.entry || []) {
    for (const ev of entry.messaging || []) {
      const m = ev.message || {};
      if (!m.is_echo || !ev.recipient || !ev.recipient.id) continue;
      if (m.app_id && String(m.app_id) === String(cfg.FB_APP_ID)) continue;
      const texto = String(m.text || '').trim() || '[A equipe mandou uma foto ou um arquivo pelo app da Meta.]';
      st.pausas[ev.recipient.id] = { desde: Date.now(), ate: Date.now() + 24 * 3600e3 };
      out.push({ json: { psid: ev.recipient.id, texto, mid: m.mid || null } });
    }
  }
}
return out;`;

export const PODE_RESPONDER = `// Quem decide se o Telles responde é o painel. Se o painel não responder, o Telles segue atendendo,
// menos quem está em pausa conhecida: st.pausas guarda aqui no n8n uma cópia da última pausa de cada cliente.
const st = $getWorkflowStaticData('global');
st.comEquipe = st.comEquipe || {};
st.faltaNome = st.faltaNome || {};
st.pausas = st.pausas || {};
const agora = Date.now();
for (const p of Object.keys(st.pausas)) if (st.pausas[p].ate <= agora) delete st.pausas[p];
const respostas = $input.all();
const saida = [];
$('Filtrar mensagem').all().forEach((o, i) => {
  const r = (respostas[i] && respostas[i].json) || {};
  const psid = o.json.psid;
  if (r.agente_deve_responder === false) {
    if (r.duplicada) return;
    st.comEquipe[psid] = agora;
    st.pausas[psid] = { desde: (st.pausas[psid] || {}).desde || agora, ate: r.pausa_ate || agora + 24 * 3600e3 };
    return;
  }
  const painelRespondeu = r.agente_deve_responder === true;
  if (!painelRespondeu && st.pausas[psid]) return;
  delete st.pausas[psid];
  const notas = [];
  if (st.comEquipe[psid] && painelRespondeu) {
    const conversa = (r.historico || []).slice(-10).map((m) => (m.role === 'user' ? 'Cliente: ' : 'Nós: ') + m.content).join('\\n');
    notas.push('Esta conversa esteve com a equipe e voltou para você. O que foi dito, para não perguntar de novo:\\n' + conversa + '\\nResponda só à última mensagem do cliente.');
    delete st.comEquipe[psid];
  }
  if (st.faltaNome[psid]) {
    notas.push('Você já ia passar este cliente ao corretor e só faltava o nome. Dados que você já tem: ' + JSON.stringify(st.faltaNome[psid])
      + '. Se ele disse o nome agora, passe já, com o bloco completo. Se ele não quer dizer, passe com "nome":"não informou". Se ele mudou de assunto, responda e peça o nome de novo.');
  }
  const texto = notas.length ? '[Aviso do sistema, não é o cliente falando. ' + notas.join('\\n') + ']\\n' + o.json.texto : o.json.texto;
  saida.push({ json: { ...o.json, texto }, pairedItem: { item: i } });
});
return saida;`;

export const AVISAR_EQUIPE = `// WhatsApp do corretor: cliente que escreveu e está com a equipe. A queda do painel não é assunto dele: vai em "Avisar a Nodus?".
const cfg = $('Config').first().json;
const st = $getWorkflowStaticData('global');
st.nomes = st.nomes || {};
const respostas = $input.all();
const saida = [];
$('Filtrar mensagem').all().forEach((o, i) => {
  const r = (respostas[i] && respostas[i].json) || {};
  const { psid, texto, em } = o.json;
  if (r.contato_nome) st.nomes[psid] = r.contato_nome;
  if (r.duplicada || r.agente_deve_responder === true) return;
  const painelRespondeu = r.agente_deve_responder === false;
  // Sem o painel, vale a pausa que já existia quando a mensagem chegou (a que nasceu nesta mesma execução não conta).
  const p = (st.pausas || {})[psid];
  if (!painelRespondeu && !(p && p.desde < em)) return;
  const text = ['*Cliente esperando a equipe*', 'Cliente: ' + (r.contato_nome || st.nomes[psid] || 'sem nome (contato final ' + String(psid).slice(-4) + ')'), 'Mensagem: "' + String(texto).slice(0, 500) + '"', '',
    painelRespondeu ? 'O Telles não respondeu. Responda pelo painel, ou clique em "Devolver ao Telles" para ele voltar.' : 'O Telles não respondeu. Responda pela caixa de entrada da Página (Meta Business Suite).'].join('\\n');
  saida.push({ json: { session: 'default', chatId: String(cfg.NUMERO_CORRETOR || '').replace(/\\D/g, '') + '@c.us', text }, pairedItem: { item: i } });
});
return saida;`;

// Os números entram só na cópia que vai para o n8n: este repositório é público.
const AVISAR_NODUS = (numeros) => `// Queda do painel: só para os donos da Nodus, uma vez por hora, até o painel voltar.
const DONOS = ${JSON.stringify(numeros)};
const cfg = $('Config').first().json;
const st = $getWorkflowStaticData('global');
const respostas = $input.all();
const saida = [];
$('Filtrar mensagem').all().forEach((o, i) => {
  const r = (respostas[i] && respostas[i].json) || {};
  if (r.duplicada) return;
  if (typeof r.agente_deve_responder === 'boolean') { delete st.queda; return; }
  if (st.queda && Date.now() - st.queda <= 3600e3) return;
  st.queda = Date.now();
  const text = ['*O painel da Nodus não respondeu*', 'Chegou uma mensagem na Página do ' + cfg.NOME_CORRETOR + ' e o painel não atendeu.', '',
    'O Telles continua respondendo, menos quem já está com a equipe. As conversas deste período não ficam gravadas no painel.'].join('\\n');
  for (const numero of DONOS) saida.push({ json: { session: 'default', chatId: numero + '@c.us', text }, pairedItem: { item: i } });
});
return saida;`;

export const AVISAR_CLIENTE = `// Primeira mensagem do cliente depois da passagem, sem ninguém da equipe ainda: um aviso só. Quem conta é o painel.
const cfg = $('Config').first().json;
const respostas = $input.all();
const saida = [];
$('Filtrar mensagem').all().forEach((o, i) => {
  if (!respostas[i] || respostas[i].json.avisar_cliente !== true) return;
  saida.push({ json: { psid: o.json.psid, text: 'Já passei seu contato para o ' + cfg.NOME_CORRETOR + '. Ele continua o atendimento com você.' }, pairedItem: { item: i } });
});
return saida;`;

export const DEIXOU_WHATSAPP = `// Deixou o WhatsApp e ainda não foi passado: começa a contar os minutos em outra execução, para não segurar esta.
// Usa a leitura da ficha e, se ela falhar, procura um celular no que o cliente escreveu.
if ($('Montar balões').first().json.passar === true) return [];
const cfg = $('Config').first().json;
const ctx = $('Filtrar mensagem').first().json;
const ficha = (($input.first().json || {}).content || []).map((c) => c.text || '').join('');
const painel = $('Painel: mensagem recebida').first().json || {};
const doCliente = (painel.historico || []).filter((m) => m.role === 'user').map((m) => m.content).concat(ctx.texto).join('\\n');
const telefone = (ficha.match(/"telefone"\\s*:\\s*"([^"]{8,30})"/) || [])[1]
  || (doCliente.match(/(?<!\\d)(?:\\+?55[\\s.-]?)?(?:\\(?\\d{2}\\)?[\\s.-]?)?9\\d{4}[\\s.-]?\\d{4}(?!\\d)/) || [])[0];
if (!telefone) return [];
return [{ json: { pagina_id: cfg.PAGE_ID, contato_id: ctx.psid, corretor: cfg.NOME_CORRETOR, numero: cfg.NUMERO_CORRETOR, telefone } }];`;

export const RESUMIR_PARADO = `// O painel disse que é hora de passar este cliente (ou não respondeu: aí avisa assim mesmo, o corretor não pode ficar sem saber).
const r = $input.first().json || {};
const t = $('Esperar 10 minutos').first().json;
if (r.passar === false) return [];
const semPainel = r.passar !== true;
const text = [
  '*Novo cliente pelo Messenger*',
  'Nome: ' + (r.nome || 'não informado' + (r.contato_nome ? ' (no Facebook: ' + r.contato_nome + ')' : '')),
  'WhatsApp: ' + (r.telefone || t.telefone),
  'Procura: ' + (r.interesse || '-'),
  'Renda ou orçamento: ' + (r.orcamento || '-'),
  'Motivo: ' + (r.motivo || '-'),
  '',
  r.nome ? 'Ele parou de responder há 10 minutos.' : 'Ele deixou o WhatsApp e não disse o nome em 10 minutos.',
  semPainel
    ? 'Veja a conversa na caixa de entrada da Página (Meta Business Suite).'
    : 'O Telles fica quieto com esse cliente até alguém clicar em "Devolver ao Telles" ou passar 24 h sem resposta da equipe.',
].join('\\n');
return [{ json: { session: 'default', chatId: String(t.numero || '').replace(/\\D/g, '') + '@c.us', text } }];`;

export const LEITURA_VAZIA = `// Leitura da ficha cobrada mas sem resposta útil: o custo vai para Custos mesmo assim. A leitura boa já conta em "Painel: lead".
const resposta = $input.first().json || {};
if (!resposta.usage) return [];
const bruto = (resposta.content || []).map((c) => c.text || '').join('');
let lead = null;
for (const t of [bruto, (bruto.match(/\\{[\\s\\S]*\\}/) || [])[0]]) { try { lead = lead || JSON.parse(t); } catch { /* não é JSON */ } }
if (['QUENTE', 'MORNO', 'FRIO'].includes(String((lead || {}).temperatura || '').trim().toUpperCase())) return [];
return [{ json: { pagina_id: $('Config').first().json.PAGE_ID, conversa_id: ($('Painel: mensagem recebida').first().json || {}).conversa_id || null, modelo: resposta.model || 'claude-haiku-5-5', uso: resposta.usage } }];`;

export const SEGURAR_SEM_NOME = `// Sem o nome do cliente o lead ainda não passa: o Telles pergunta uma vez e espera a resposta.
const st = $getWorkflowStaticData('global');
st.faltaNome = st.faltaNome || {};
let passar = !!resumo;
if (resumo) {
  const nome = String(resumo.nome || '').trim();
  const recusou = /n[ãa]o (informou|quis)/i.test(nome);
  const semNome = !nome || /^(-|n\\/?a|null|undefined|cliente)$/i.test(nome);
  const antes = st.faltaNome[ctx.psid];
  if (semNome && !antes) {
    st.faltaNome[ctx.psid] = resumo;
    passar = false;
    if (!/nome/i.test(baloes.join(' '))) baloes.push('Só me diz seu nome, pra eu já passar pra ele?');
  } else {
    // Já perguntou uma vez: passa com o que tem. Sem nome dito, vale o do Facebook, que o painel conhece.
    resumo = { ...antes, ...Object.fromEntries(Object.entries(resumo).filter(([, valor]) => valor)) };
    if (semNome || recusou) {
      resumo.nome = $('Painel: mensagem recebida').first().json.contato_nome || '';
      resumo.sem_nome = true;
    }
    delete st.faltaNome[ctx.psid];
  }
}
`;

const REGRA_DO_NOME =
  'Antes de passar, você precisa saber o nome do cliente. Se ainda não souber, pergunte só o nome nesta mensagem, não diga que já vai passar e não coloque o bloco. ' +
  'Quando ele responder, passe. Se ele não quiser dizer, estiver chateado ou pedir uma pessoa, passe na hora com o nome \\"não informou\\". ' +
  'Peça o nome no máximo duas vezes: se ele falar de outra coisa e não disser, passe com o nome \\"não informou\\". ' +
  'Na mensagem em que você passa, não faça pergunta nova: daí em diante quem responde é o corretor.';

export function corrigirFluxo(original, { nome = 'Agente Messenger (cópia corrigida, NÃO publicar)', caminho = 'messenger-copia-de-teste', numerosNodus = [] } = {}) {
  const donos = numerosNodus.map((n) => String(n).replace(/\D/g, '')).filter(Boolean);
  if (!donos.length) throw new Error('Falta o WhatsApp dos donos da Nodus: sem ele, ninguém saberia da queda do painel.');
  const wf = structuredClone({ nodes: original.nodes, connections: original.connections, settings: original.settings || {} });
  const no = (n) => {
    const achado = wf.nodes.find((x) => x.name === n);
    if (!achado) throw new Error(`Falta a etapa "${n}".`);
    return achado;
  };
  const trocar = (n, campo, de, para) => {
    const p = no(n).parameters;
    const vezes = p[campo].split(de).length - 1;
    if (vezes !== 1) throw new Error(`Etapa "${n}": o trecho ${de} apareceu ${vezes} vez(es), esperava 1.`);
    p[campo] = p[campo].replace(de, () => para);
  };
  const criar = (n, base, position, parameters) => wf.nodes.push({ ...structuredClone(base), id: crypto.randomUUID(), name: n, position, parameters });
  const ligar = (de, para) => {
    wf.connections[de] ||= { main: [[]] };
    wf.connections[de].main[0].push({ node: para, type: 'main', index: 0 });
  };

  // 1. O filtro não descarta mais ninguém: só entende a mensagem e manda ao painel.
  const FILTRO = 'Filtrar mensagem';
  trocar(FILTRO, 'jsCode', /const st = \$getWorkflowStaticData\('global'\);\s*st\.pausados = st\.pausados \|\| \{\};\n/, '');
  trocar(FILTRO, 'jsCode', /\/\/ Mensagem enviada pela própria Página[^\n]*\n\s*if \(m\.is_echo\) \{[\s\S]*?continue;\s*\}/, '// Mensagem da própria Página: a etapa "Equipe respondeu pela Meta?" cuida dela.\n      if (m.is_echo) continue;');
  trocar(FILTRO, 'jsCode', /\n[^\n]*const ate = st\.pausados\[psid\];\s*if \(ate && Date\.now\(\) < ate\) continue;/, '');
  trocar(FILTRO, 'jsCode', "canal: 'messenger', psid, texto, systemPrompt", "canal: 'messenger', psid, texto, systemPrompt, mid: m.mid || (ev.postback && ev.postback.mid) || null");
  trocar(FILTRO, 'jsCode', 'systemPrompt, mid: ', 'systemPrompt, em: Date.now(), mid: ');
  // 2. O nome vem antes da passagem.
  trocar(FILTRO, 'jsCode', 'antes de passar ao corretor, peça o WhatsApp dele e coloque no campo observacoes', 'antes de passar ao corretor, tenha o nome e o WhatsApp dele. Coloque o WhatsApp no campo observacoes');
  trocar(FILTRO, 'jsCode', 'Nesse caso:\\n1. ', `${REGRA_DO_NOME}\\n\\nNesse caso:\\n1. `);
  trocar('Montar balões', 'jsCode', 'return baloes.map(', `${SEGURAR_SEM_NOME}return baloes.map(`);
  trocar('Montar balões', 'jsCode', 'passar: !!resumo', 'passar');

  // 3. Quem pausa é o painel, no evento "passou ao corretor".
  const resumir = no('Pausar e resumir');
  trocar(resumir.name, 'jsCode', /st\.pausados = st\.pausados \|\| \{\};/, 'st.comEquipe = st.comEquipe || {};');
  trocar(resumir.name, 'jsCode', "$('Montar balões').item.json", "$('Montar balões').first().json");
  trocar(resumir.name, 'jsCode', /st\.pausados\[c\.psid\] = Date\.now\(\) \+ 24 \* 3600e3;/, 'st.comEquipe[c.psid] = Date.now(); // na volta, o Telles lê o que foi dito');
  trocar(resumir.name, 'jsCode', 'Responda pela caixa de entrada da Página. O robô ficou pausado 24h para esse cliente.', 'Responda pelo painel. O Telles fica quieto com esse cliente até alguém clicar em "Devolver ao Telles" ou passar 24 h sem resposta da equipe.');
  trocar(resumir.name, 'jsCode', "'Nome: ' + (r.nome || '-')", "'Nome: ' + (r.nome || 'não informado') + (r.sem_nome && r.nome ? ' (nome do Facebook, ele não disse)' : '')");
  trocar(resumir.name, 'jsCode', 'st.comEquipe = st.comEquipe || {};', 'st.comEquipe = st.comEquipe || {};\nst.pausas = st.pausas || {};');
  trocar(resumir.name, 'jsCode', 'st.comEquipe[c.psid] = Date.now(); // na volta, o Telles lê o que foi dito', 'st.comEquipe[c.psid] = Date.now(); // na volta, o Telles lê o que foi dito\nst.pausas[c.psid] = { desde: Date.now(), ate: Date.now() + 24 * 3600e3 }; // cópia, para quando o painel cair\nst.nomes = st.nomes || {};\nif (c.resumo && c.resumo.nome) st.nomes[c.psid] = c.resumo.nome;');
  resumir.name = 'Resumir para o corretor';
  wf.connections['Resumir para o corretor'] = wf.connections['Pausar e resumir'];
  delete wf.connections['Pausar e resumir'];
  for (const saidas of Object.values(wf.connections)) for (const ramos of Object.values(saidas)) for (const ramo of ramos) for (const x of ramo || []) if (x.node === 'Pausar e resumir') x.node = 'Resumir para o corretor';

  // 4. O painel confirma antes de o Telles responder. mid evita guardar (e responder) a mesma mensagem duas vezes.
  trocar('Painel: mensagem recebida', 'jsonBody', 'texto: $json.texto }', 'texto: $json.texto, mid: $json.mid }');
  Object.assign(no('Painel: mensagem recebida'), INSISTIR_RAPIDO);
  Object.assign(no('Painel: passou ao corretor'), INSISTIR);
  no('Painel: pode responder?').parameters.jsCode = PODE_RESPONDER;

  // 5. Mensagem que chega na pausa avisa o corretor no WhatsApp, e o cliente recebe um aviso só. Queda do painel avisa os donos.
  const codigo = no('Painel: pode responder?');
  criar('Avisar a equipe?', codigo, [820, 880], { ...codigo.parameters, jsCode: AVISAR_EQUIPE });
  criar('Avisar a equipe (WhatsApp)', no('Avisar corretor'), [1040, 880], structuredClone(no('Avisar corretor').parameters));
  ligar('Painel: mensagem recebida', 'Avisar a equipe?');
  ligar('Avisar a equipe?', 'Avisar a equipe (WhatsApp)');
  criar('Avisar a Nodus?', codigo, [820, 1280], { ...codigo.parameters, jsCode: AVISAR_NODUS(donos) });
  criar('Avisar a Nodus (WhatsApp)', no('Avisar corretor'), [1040, 1280], structuredClone(no('Avisar corretor').parameters));
  ligar('Painel: mensagem recebida', 'Avisar a Nodus?');
  ligar('Avisar a Nodus?', 'Avisar a Nodus (WhatsApp)');
  criar('Avisar cliente da pausa?', codigo, [820, 1080], { ...codigo.parameters, jsCode: AVISAR_CLIENTE });
  criar('Enviar aviso da pausa', no('Enviar balões'), [1040, 1080], structuredClone(no('Enviar balões').parameters));
  criar('Painel: aviso enviado', no('Painel: resposta enviada'), [1260, 1080], {
    ...structuredClone(no('Painel: resposta enviada').parameters),
    jsonBody: "={{ JSON.stringify({ pagina_id: $('Config').first().json.PAGE_ID, contato_id: $('Avisar cliente da pausa?').first().json.psid, texto: $('Avisar cliente da pausa?').first().json.text, erro: $json.error ? ($json.error.message || 'erro no envio') : undefined }) }}",
  });
  ligar('Painel: mensagem recebida', 'Avisar cliente da pausa?');
  ligar('Avisar cliente da pausa?', 'Enviar aviso da pausa');
  ligar('Enviar aviso da pausa', 'Painel: aviso enviado');

  // 6. Resposta da equipe pelo app da Meta também vai para o painel, que pausa.
  criar('Equipe respondeu pela Meta?', codigo, [600, 60], { ...codigo.parameters, jsCode: EQUIPE_RESPONDEU });
  criar('Painel: resposta da equipe', no('Painel: mensagem recebida'), [820, 60], {
    ...structuredClone(no('Painel: mensagem recebida').parameters),
    url: `${PAINEL}/eco`,
    jsonBody: "={{ JSON.stringify({ pagina_id: $('Config').first().json.PAGE_ID, contato_id: $json.psid, texto: $json.texto, mid: $json.mid }) }}",
  });
  Object.assign(no('Painel: resposta da equipe'), INSISTIR);
  ligar('Config', 'Equipe respondeu pela Meta?');
  ligar('Equipe respondeu pela Meta?', 'Painel: resposta da equipe');

  // 7. A leitura do lead voltava vazia: o Haiku gastava os 300 tokens pensando e parava antes de escrever.
  trocar('Lead: ler conversa', 'jsonBody', 'max_tokens: 300,', "max_tokens: 300, thinking: { type: 'disabled' },");

  // A leitura também diz o nome que o cliente falou, para o painel saber se ainda falta.
  trocar('Lead: ler conversa', 'jsonBody', 'como ele disse, ou null.', 'como ele disse, ou null.\\n- nome: o nome que o cliente disse ser o dele (não o do atendente nem o do corretor), ou null.');
  trocar('Lead: ler conversa', 'jsonBody', '\\"telefone\\":null', '\\"nome\\":null,\\"telefone\\":null');
  trocar('Lead: interpretar', 'jsCode', 'telefone: limpo(lead.telefone, 30),', 'nome: limpo(lead.nome, 120),\n    telefone: limpo(lead.telefone, 30),');
  // Leitura que volta vazia também é cobrada: entra em Custos.
  criar('Leitura vazia?', codigo, [2720, -300], { ...codigo.parameters, jsCode: LEITURA_VAZIA });
  criar('Painel: custo da leitura vazia', no('Painel: lead'), [2940, -300], { ...structuredClone(no('Painel: lead').parameters), url: `${PAINEL}/uso` });
  ligar('Lead: ler conversa', 'Leitura vazia?');
  ligar('Leitura vazia?', 'Painel: custo da leitura vazia');

  // 8. Deixou o WhatsApp e não disse o nome (ou sumiu): em 10 minutos o corretor recebe assim mesmo.
  // A espera roda em outra execução deste mesmo fluxo: no n8n, uma etapa Wait seguraria todas as outras.
  const nova = (type, typeVersion, n, position, parameters, extra = {}) => wf.nodes.push({ id: crypto.randomUUID(), name: n, type: `n8n-nodes-base.${type}`, typeVersion, position, parameters, ...extra });
  criar('Deixou o WhatsApp?', codigo, [2720, -500], { ...codigo.parameters, jsCode: DEIXOU_WHATSAPP });
  nova('executeWorkflow', 1.2, 'Contar 10 minutos', [2940, -500], {
    source: 'database', workflowId: { __rl: true, mode: 'id', value: '={{ $workflow.id }}' }, mode: 'once', options: { waitForSubWorkflow: false },
  }, { onError: 'continueRegularOutput' });
  nova('executeWorkflowTrigger', 1.1, 'Depois de 10 minutos', [0, 1500], { inputSource: 'passthrough' });
  nova('wait', 1.1, 'Esperar 10 minutos', [220, 1500], { resume: 'timeInterval', amount: MINUTOS_SEM_NOME, unit: 'minutes' }, { webhookId: crypto.randomUUID() });
  criar('Painel: lead parado?', no('Painel: resposta da equipe'), [440, 1500], {
    ...structuredClone(no('Painel: resposta da equipe').parameters),
    url: `${PAINEL}/lead-parado`,
    jsonBody: `={{ JSON.stringify({ pagina_id: $json.pagina_id, contato_id: $json.contato_id, telefone: $json.telefone, corretor: $json.corretor, minutos: ${MINUTOS_SEM_NOME} }) }}`,
  });
  criar('Resumir lead parado', codigo, [660, 1500], { ...codigo.parameters, jsCode: RESUMIR_PARADO });
  criar('Avisar corretor (lead parado)', no('Avisar corretor'), [880, 1500], structuredClone(no('Avisar corretor').parameters));
  ligar('Lead: ler conversa', 'Deixou o WhatsApp?');
  ligar('Deixou o WhatsApp?', 'Contar 10 minutos');
  ligar('Depois de 10 minutos', 'Esperar 10 minutos');
  ligar('Esperar 10 minutos', 'Painel: lead parado?');
  ligar('Painel: lead parado?', 'Resumir lead parado');
  ligar('Resumir lead parado', 'Avisar corretor (lead parado)');

  for (const n of wf.nodes) {
    if (n.type.endsWith('.webhook')) n.parameters.path = caminho;
    if (n.webhookId) n.webhookId = crypto.randomUUID();
  }
  if (/pausados/.test(JSON.stringify(wf))) throw new Error('Sobrou alguma pausa antiga no fluxo.');
  return { name: nome, active: false, nodes: wf.nodes, connections: wf.connections, settings: wf.settings, pinData: dadosDeTeste() };
}

/** Dados presos: nada sai para a Meta, o WhatsApp ou o painel, e a chave da Página é falsa. */
export function dadosDeTeste({
  cliente = 'cliente-de-teste',
  texto = 'Oi! Quero visitar amanhã de manhã a casa de 3 quartos do Jardim Floriza. Meu limite é 600 mil e meu WhatsApp é 65 90000-0000',
  painel = { conversa_id: 0, agente_id: 'telles', contato_nome: 'Cliente de Teste', duplicada: false, agente_deve_responder: true, pausa_ate: null, avisar_cliente: false, historico: [], conhecimento: '' },
} = {}) {
  const body = { object: 'page', entry: [{ id: 'pagina-de-teste', time: 0, messaging: [{ sender: { id: cliente }, recipient: { id: 'pagina-de-teste' }, timestamp: 0, message: { mid: 'mensagem-de-teste', text: texto } }] }] };
  const ok = (vezes = 1) => Array.from({ length: vezes }, () => ({ json: { teste: 'não enviado de verdade' } }));
  return {
    'Mensagem recebida': [{ json: { headers: {}, params: {}, query: {}, body } }],
    'Tokens das Páginas': [{ json: { data: [] } }],
    Config: [{ json: { body, NOME_AGENTE: 'Telles', NOME_IMOBILIARIA: 'Imobiliária Horizonte', NOME_CORRETOR: 'Keni', NUMERO_CORRETOR: '5500000000000', FB_APP_ID: 'app-de-teste', PAGE_ID: 'pagina-de-teste', PAGE_TOKEN: 'token-falso' } }],
    'Painel: mensagem recebida': [{ json: painel }],
    // Quatro itens: a passagem olha o último balão, e o Telles manda de 1 a 4.
    'Enviar balões': ok(4),
    ...Object.fromEntries(
      [
        'Digitando...', 'Avisar corretor', 'Avisar a equipe (WhatsApp)', 'Avisar a Nodus (WhatsApp)', 'Avisar bloqueio', 'Enviar cards', 'Contato: perfil no Facebook',
        'Painel: resposta enviada', 'Painel: passou ao corretor', 'Painel: resposta não entregue', 'Painel: cards enviados', 'Painel: lead', 'Painel: nome do contato', 'Painel: resposta da equipe',
        'Enviar aviso da pausa', 'Painel: aviso enviado', 'Painel: custo da leitura vazia', 'Contar 10 minutos', 'Painel: lead parado?', 'Avisar corretor (lead parado)',
      ].map((n) => [n, ok()]),
    ),
  };
}
