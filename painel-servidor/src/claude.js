// Chamada à Claude API e cálculo de custo por chamada.

// USD por milhão de tokens. Fonte: platform.claude.com/docs/en/about-claude/pricing (dez/2026).
// Se a Anthropic mudar os preços, atualize só esta tabela.
export const PRECOS = {
  'claude-haiku-5-5': { entrada: 0.1, saida: 0.5, cacheEscrita: 0.125, cacheLeitura: 0.01 },
  'claude-sonnet-5-5': { entrada: 2, saida: 10, cacheEscrita: 2.5, cacheLeitura: 0.1 },
  'claude-opus-5-5': { entrada: 4, saida: 20, cacheEscrita: 5, cacheLeitura: 0.2 },
  'claude-sonnet-5': { entrada: 2, saida: 10, cacheEscrita: 2.5, cacheLeitura: 0.2 },
  'claude-haiku-4-5': { entrada: 1, saida: 5, cacheEscrita: 1.25, cacheLeitura: 0.1 },
};

// O Haiku 5.5 cobra mais caro quando o prompt passa de 100 mil tokens.
const HAIKU_55_LONGO = { entrada: 0.5, saida: 2.5, cacheEscrita: 0.625, cacheLeitura: 0.05 };

/** Acha o preço pelo início do nome do modelo (aceita sufixos de data). */
export function precoDoModelo(modelo) {
  if (!modelo) return null;
  const nomes = Object.keys(PRECOS).sort((a, b) => b.length - a.length);
  const nome = nomes.find((n) => modelo === n || modelo.startsWith(`${n}-`));
  return nome ? { nome, ...PRECOS[nome] } : null;
}

/** Normaliza o objeto `usage` da resposta da API. */
export function lerUso(usage = {}) {
  const criacao = usage.cache_creation || {};
  const escrita1h = Number(criacao.ephemeral_1h_input_tokens || 0);
  const escritaTotal = Number(usage.cache_creation_input_tokens || 0);
  return {
    entrada: Number(usage.input_tokens || 0),
    saida: Number(usage.output_tokens || 0),
    cache_escrita: escritaTotal,
    cache_escrita_1h: Math.min(escrita1h, escritaTotal),
    cache_leitura: Number(usage.cache_read_input_tokens || 0),
  };
}

/** Custo em USD de uma chamada. Retorna null se o modelo não estiver na tabela. */
export function custoUsd(modelo, usage) {
  const preco = precoDoModelo(modelo);
  if (!preco) return null;
  const u = lerUso(usage);
  const prompt = u.entrada + u.cache_escrita + u.cache_leitura;
  const p = preco.nome === 'claude-haiku-5-5' && prompt > 100_000 ? HAIKU_55_LONGO : preco;
  const escrita5m = u.cache_escrita - u.cache_escrita_1h;
  const total =
    u.entrada * p.entrada +
    u.saida * p.saida +
    escrita5m * p.cacheEscrita +
    u.cache_escrita_1h * p.entrada * 2 +
    u.cache_leitura * p.cacheLeitura;
  return total / 1_000_000;
}

export function usdParaReais(usd, { dolar, iof }) {
  return usd * dolar * (1 + iof);
}

/** Uma chamada simples à Messages API. */
export async function gerarTexto({ chave, modelo, sistema, mensagem, maxTokens = 700, fetchImpl = fetch }) {
  if (!chave) throw Object.assign(new Error('Falta ANTHROPIC_API_KEY no .env do painel.'), { regra: true });
  let resposta;
  try {
    resposta = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': chave,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: modelo,
        max_tokens: maxTokens,
        system: sistema,
        messages: [{ role: 'user', content: mensagem }],
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (e) {
    throw Object.assign(new Error(`Não consegui falar com a Claude API agora (${e.cause?.code || e.name || e.message}).`), { externo: true });
  }
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    throw Object.assign(new Error(`Claude API: ${corpo?.error?.message || `erro ${resposta.status}`}`), { externo: true });
  }
  const texto = (corpo.content || [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  return { texto, usage: corpo.usage || {}, modelo: corpo.model || modelo };
}
