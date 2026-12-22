// Correção da pausa do fluxo "Agente Messenger" (n8n): uma pausa só, a do painel.
//
// corrigirFluxo(fluxo) recebe o fluxo como está no n8n e devolve uma CÓPIA corrigida. Não muda o original.
// A cópia nasce segura para testar: outro endereço de webhook (a Meta não chama) e dados presos (pinData) nas
// etapas que falam com a Meta, o WhatsApp e o painel. O n8n ignora dados presos quando o fluxo está publicado.
// Cada troca de texto precisa achar o trecho exatamente uma vez: se o fluxo mudou, dá erro em vez de estragar.

const PAINEL = 'http://painel-nodus:3001/api/n8n';
// O n8n permite no máximo 5 tentativas, com até 5 s entre elas: cobre um reinício do painel.
const INSISTIR = { retryOnFail: true, maxTries: 5, waitBetweenTries: 5000 };

const EQUIPE_RESPONDEU = `// A equipe respondeu pelo app da Meta (não foi o Telles nem o painel): o painel guarda a mensagem e pausa o Telles.
const cfg = $('Config').first().json;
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
      out.push({ json: { psid: ev.recipient.id, texto, mid: m.mid || null } });
    }
  }
}
return out;`;

const PODE_RESPONDER = `// Só o painel decide se o Telles responde. Sem um "pode" claro, ele fica calado e a etapa "Avisar a equipe?" avisa.
const st = $getWorkflowStaticData('global');
st.comEquipe = st.comEquipe || {};
st.faltaNome = st.faltaNome || {};
const respostas = $input.all();
const saida = [];
$('Filtrar mensagem').all().forEach((o, i) => {
  const r = (respostas[i] && respostas[i].json) || {};
  const psid = o.json.psid;
  if (r.agente_deve_responder !== true) {
    if (r.agente_deve_responder === false && !r.duplicada) st.comEquipe[psid] = Date.now();
    return;
  }
  const notas = [];
  if (st.comEquipe[psid]) {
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

const AVISAR_EQUIPE = `// O cliente escreveu e o Telles ficou calado: a equipe recebe no WhatsApp o nome e a mensagem.
const cfg = $('Config').first().json;
const st = $getWorkflowStaticData('global');
st.nomes = st.nomes || {};
const respostas = $input.all();
const saida = [];
$('Filtrar mensagem').all().forEach((o, i) => {
  const r = (respostas[i] && respostas[i].json) || {};
  const { psid, texto } = o.json;
  if (r.contato_nome) st.nomes[psid] = r.contato_nome;
  if (r.duplicada || r.agente_deve_responder === true) return;
  const semPainel = r.agente_deve_responder !== false;
  const nome = r.contato_nome || st.nomes[psid] || 'sem nome (contato final ' + String(psid).slice(-4) + ')';
  const text = [
    semPainel ? '*O painel não respondeu e o Telles ficou calado*' : '*Cliente esperando a equipe*',
    'Cliente: ' + nome,
    'Mensagem: "' + String(texto).slice(0, 500) + '"',
    '',
    semPainel
      ? 'Responda pela caixa de entrada da Página (Meta Business Suite) e avise a Nodus.'
      : 'O Telles não respondeu. Responda pelo painel, ou clique em "Devolver ao Telles" para ele voltar.',
  ].join('\\n');
  saida.push({ json: { session: 'default', chatId: String(cfg.NUMERO_CORRETOR || '').replace(/\\D/g, '') + '@c.us', text }, pairedItem: { item: i } });
});
return saida;`;

const SEGURAR_SEM_NOME = `// Sem o nome do cliente o lead ainda não passa: o Telles pergunta uma vez e espera a resposta.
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
    if (semNome || recusou) resumo.nome = $('Painel: mensagem recebida').first().json.contato_nome || '';
    delete st.faltaNome[ctx.psid];
  }
}
`;

const REGRA_DO_NOME =
  'Antes de passar, você precisa saber o nome do cliente. Se ainda não souber, pergunte só o nome nesta mensagem, não diga que já vai passar e não coloque o bloco. ' +
  'Quando ele responder, passe. Se ele não quiser dizer, estiver chateado ou pedir uma pessoa, passe na hora com o nome \\"não informou\\". ' +
  'Peça o nome no máximo duas vezes: se ele falar de outra coisa e não disser, passe com o nome \\"não informou\\". ' +
  'Na mensagem em que você passa, não faça pergunta nova: daí em diante quem responde é o corretor.';

export function corrigirFluxo(original, { nome = 'Agente Messenger (cópia corrigida, NÃO publicar)', caminho = 'messenger-copia-de-teste' } = {}) {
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
  resumir.name = 'Resumir para o corretor';
  wf.connections['Resumir para o corretor'] = wf.connections['Pausar e resumir'];
  delete wf.connections['Pausar e resumir'];
  for (const saidas of Object.values(wf.connections)) for (const ramos of Object.values(saidas)) for (const ramo of ramos) for (const x of ramo || []) if (x.node === 'Pausar e resumir') x.node = 'Resumir para o corretor';

  // 4. O painel confirma antes de o Telles responder. mid evita guardar (e responder) a mesma mensagem duas vezes.
  trocar('Painel: mensagem recebida', 'jsonBody', 'texto: $json.texto }', 'texto: $json.texto, mid: $json.mid }');
  Object.assign(no('Painel: mensagem recebida'), INSISTIR);
  Object.assign(no('Painel: passou ao corretor'), INSISTIR);
  no('Painel: pode responder?').parameters.jsCode = PODE_RESPONDER;

  // 5. Mensagem que chega na pausa (ou com o painel fora do ar) avisa a equipe no WhatsApp.
  const codigo = no('Painel: pode responder?');
  criar('Avisar a equipe?', codigo, [820, 880], { ...codigo.parameters, jsCode: AVISAR_EQUIPE });
  criar('Avisar a equipe (WhatsApp)', no('Avisar corretor'), [1040, 880], structuredClone(no('Avisar corretor').parameters));
  ligar('Painel: mensagem recebida', 'Avisar a equipe?');
  ligar('Avisar a equipe?', 'Avisar a equipe (WhatsApp)');

  // 6. Resposta da equipe pelo app da Meta também vai para o painel, que pausa.
  criar('Equipe respondeu pela Meta?', codigo, [600, 60], { ...codigo.parameters, jsCode: EQUIPE_RESPONDEU });
  criar('Painel: resposta da equipe', no('Painel: mensagem recebida'), [820, 60], {
    ...structuredClone(no('Painel: mensagem recebida').parameters),
    url: `${PAINEL}/eco`,
    jsonBody: "={{ JSON.stringify({ pagina_id: $('Config').first().json.PAGE_ID, contato_id: $json.psid, texto: $json.texto, mid: $json.mid }) }}",
  });
  ligar('Config', 'Equipe respondeu pela Meta?');
  ligar('Equipe respondeu pela Meta?', 'Painel: resposta da equipe');

  // 7. A leitura do lead voltava vazia: o Haiku gastava os 300 tokens pensando e parava antes de escrever.
  trocar('Lead: ler conversa', 'jsonBody', 'max_tokens: 300,', "max_tokens: 300, thinking: { type: 'disabled' },");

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
  painel = { conversa_id: 0, agente_id: 'telles', contato_nome: 'Cliente de Teste', duplicada: false, agente_deve_responder: true, historico: [], conhecimento: '' },
} = {}) {
  const body = { object: 'page', entry: [{ id: 'pagina-de-teste', time: 0, messaging: [{ sender: { id: cliente }, recipient: { id: 'pagina-de-teste' }, timestamp: 0, message: { mid: 'mensagem-de-teste', text: texto } }] }] };
  const ok = (vezes = 1) => Array.from({ length: vezes }, () => ({ json: { teste: 'não enviado de verdade' } }));
  return {
    'Mensagem recebida': [{ json: { headers: {}, params: {}, query: {}, body } }],
    'Tokens das Páginas': [{ json: { data: [] } }],
    Config: [{ json: { body, NOME_AGENTE: 'Telles', NOME_IMOBILIARIA: 'Edna Telles Imóveis', NOME_CORRETOR: 'Keni', NUMERO_CORRETOR: '5500000000000', FB_APP_ID: 'app-de-teste', PAGE_ID: 'pagina-de-teste', PAGE_TOKEN: 'token-falso' } }],
    'Painel: mensagem recebida': [{ json: painel }],
    // Quatro itens: a passagem olha o último balão, e o Telles manda de 1 a 4.
    'Enviar balões': ok(4),
    ...Object.fromEntries(
      [
        'Digitando...', 'Avisar corretor', 'Avisar a equipe (WhatsApp)', 'Avisar bloqueio', 'Enviar cards', 'Contato: perfil no Facebook',
        'Painel: resposta enviada', 'Painel: passou ao corretor', 'Painel: resposta não entregue', 'Painel: cards enviados', 'Painel: lead', 'Painel: nome do contato', 'Painel: resposta da equipe',
      ].map((n) => [n, ok()]),
    ),
  };
}
