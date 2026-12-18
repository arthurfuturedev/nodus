// Base de conhecimento editável pelo cliente: os dados da empresa que o agente usa para responder.
// Fica no banco (ajuste "conhecimento:<agente>") e chega ao n8n na resposta de /api/n8n/mensagem-recebida
// e em GET /api/n8n/conhecimento. Tudo isso vai no prompt de cada resposta, por isso há limite de tamanho.

export const CAMPOS_CONHECIMENTO = [
  { id: 'sobre', rotulo: 'Sobre a empresa', dica: 'O que vocês fazem, desde quando, o que os diferencia.', max: 1200 },
  { id: 'horario', rotulo: 'Horário de atendimento', dica: 'Ex.: segunda a sexta, das 8h às 18h. Sábado fechado.', max: 400 },
  { id: 'endereco', rotulo: 'Endereço', dica: 'Rua, número, bairro e cidade. Um ponto de referência ajuda.', max: 400 },
  { id: 'pagamentos', rotulo: 'Formas de pagamento', dica: 'Pix, cartão, boleto, financiamento, entrada mínima.', max: 600 },
  { id: 'links', rotulo: 'Links úteis', dica: 'Site, catálogo, cardápio, Instagram. Um por linha.', max: 600 },
  { id: 'regras', rotulo: 'Regras do atendimento', dica: 'O que o agente nunca deve prometer, prazos, taxa de entrega, política de troca.', max: 1500 },
  { id: 'outras', rotulo: 'Perguntas frequentes e outras informações', dica: 'Uma pergunta e a resposta por linha.', max: 2000 },
];

export const LIMITE_TOTAL = 6000;

/** Só os campos conhecidos, sem espaços sobrando, cortados no limite de cada um e no total. */
export function limparConhecimento(valores = {}) {
  const limpo = {};
  let total = 0;
  for (const campo of CAMPOS_CONHECIMENTO) {
    const bruto = typeof valores[campo.id] === 'string' ? valores[campo.id] : '';
    let t = bruto.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, campo.max);
    t = t.slice(0, Math.max(0, LIMITE_TOTAL - total));
    total += t.length;
    limpo[campo.id] = t;
  }
  return limpo;
}

/** Texto pronto para entrar no prompt do agente. Vazio se o cliente não preencheu nada. */
export function textoDoConhecimento(cliente, valores = {}) {
  const partes = CAMPOS_CONHECIMENTO.filter((c) => valores[c.id]).map((c) => `${c.rotulo}:\n${valores[c.id]}`);
  if (!partes.length) return '';
  const quem = cliente ? ` ${cliente}` : '';
  return `Dados da empresa${quem}, mantidos pelo próprio cliente no painel. Use estes dados como verdade. Se o cliente perguntar algo que não está aqui, não invente: diga que vai confirmar com a equipe.\n\n${partes.join('\n\n')}`;
}

export const tokensEstimados = (t) => Math.ceil(String(t || '').length / 3.5);

/** Nomes dos campos que mudaram, para o evento ("Horário de atendimento, Endereço"). */
export function camposAlterados(antes = {}, depois = {}) {
  return CAMPOS_CONHECIMENTO.filter((c) => (antes[c.id] || '') !== (depois[c.id] || '')).map((c) => c.rotulo);
}

/** Atalho de resposta rápida: minúsculas, números, hífen e sublinhado, sem a barra. */
export function limparAtalho(valor) {
  return String(valor || '')
    .trim()
    .replace(/^\/+/, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 30);
}
