// Lê o catálogo do site da imobiliária (Tecimob): sitemap.xml + dados de cada página de imóvel.

const AGENTE_HTTP = 'PainelNodus/1.0 (leitura do catalogo para posts)';

export function urlsDeImoveis(xml) {
  const urls = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => decodificar(m[1]));
  return [...new Set(urls.filter((u) => /\/imovel\/[^/]+\/[^/]+\/?$/.test(u)))];
}

export function extrairNextData(html) {
  const m = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

/** "R$420.000,00" -> 420000. Zero ou texto sem número -> null. */
export function dinheiro(valor) {
  if (valor == null) return null;
  if (typeof valor === 'number') return valor > 0 ? valor : null;
  const limpo = String(valor).replace(/[^\d,]/g, '').replace(',', '.');
  const n = Number.parseFloat(limpo);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function numero(valor) {
  if (valor == null || valor === '') return null;
  const s = String(valor).trim();
  // "1.200,50" e "134,78" (formato brasileiro) ou "134.78"
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  return Number.isFinite(n) ? n : null;
}

function decodificar(texto) {
  return String(texto)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

/** Descrição do site em texto puro: sem HTML, sem markdown, sem emojis. */
export function textoLimpo(html, limite = 1500) {
  if (!html) return null;
  const texto = decodificar(
    String(html)
      .replace(/<\s*br\s*\/?>/gi, '\n')
      .replace(/<\/(p|li|div|h\d)>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\*\*/g, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
  return texto.slice(0, limite) || null;
}

/** Converte o HTML de uma página de imóvel do Tecimob nos campos que o painel usa. */
export function imovelDaPagina(html, url) {
  const dados = extrairNextData(html);
  const prop = dados?.props?.initialState?.property;
  const d = prop?.data || prop;
  if (!d || !d.reference) return null;

  const comodos = d.rooms || {};
  const valor = (k) => (comodos[k]?.value == null ? null : Number(comodos[k].value));
  const cidade = d.neighborhood?.city;

  return {
    ref: String(d.reference),
    url,
    titulo: d.title_formatted || d.meta_title || null,
    tipo: d.subtype?.type?.title || d.subtype?.title || null,
    bairro: d.neighborhood?.name || null,
    cidade: [cidade?.name, cidade?.state?.acronym].filter(Boolean).join('/') || null,
    preco: dinheiro(d.price),
    preco_anterior: d.is_previous_price ? dinheiro(d.previous_price) : null,
    quartos: valor('bedroom'),
    suites: valor('suite'),
    banheiros: valor('bathroom'),
    vagas: valor('garage'),
    area: numero(d.areas?.primary_area?.value),
    situacao: d.situation || null,
    mcmv: !!d.is_financeable_mcmv,
    financiavel: !!d.is_financeable,
    status: d.status || null,
    transacao: d.transaction || null,
    fotos: (d.images_extra || []).map((i) => i?.file_url?.large || i?.file_url?.medium).filter(Boolean),
    descricao: textoLimpo(d.description),
    atualizado_site: d.updated_at_timestamp ? Number(d.updated_at_timestamp) * 1000 : null,
  };
}

async function baixarTexto(url, fetchImpl) {
  const r = await fetchImpl(url, { headers: { 'user-agent': AGENTE_HTTP, accept: 'text/html,application/xml' } });
  if (!r.ok) throw new Error(`${url} respondeu ${r.status}`);
  return r.text();
}

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Atualiza o catálogo inteiro. Baixa devagar (3 por vez, com pausa) para não pesar no site.
 * Só desativa imóveis que sumiram se quase tudo deu certo, para um erro de rede não apagar a fila.
 */
export async function atualizarCatalogo({ site, agente_id, repo, fetchImpl = fetch, concorrencia = 3, pausaMs = 400, aoProgredir }) {
  const inicio = Date.now();
  const xml = await baixarTexto(`${site}/sitemap.xml`, fetchImpl);
  const urls = urlsDeImoveis(xml);
  if (urls.length === 0) throw new Error('O sitemap do site não trouxe nenhum imóvel.');

  let salvos = 0;
  let erros = 0;
  let proximo = 0;

  async function trabalhador() {
    while (proximo < urls.length) {
      const url = urls[proximo++];
      try {
        const imovel = imovelDaPagina(await baixarTexto(url, fetchImpl), url);
        if (imovel) {
          repo.salvarImovel(agente_id, imovel, Date.now());
          salvos++;
        } else {
          erros++;
        }
      } catch {
        erros++;
      }
      aoProgredir?.({ feitos: salvos + erros, total: urls.length });
      if (pausaMs) await esperar(pausaMs);
    }
  }

  await Promise.all(Array.from({ length: concorrencia }, trabalhador));

  let desativados = 0;
  if (erros <= urls.length * 0.1) desativados = repo.desativarAusentes(agente_id, inicio);
  return { total: urls.length, salvos, erros, desativados, duracaoMs: Date.now() - inicio };
}
