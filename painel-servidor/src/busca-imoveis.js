// Busca de imóveis para o agente do n8n: lê o catálogo que o painel já guarda do site.

const semAcento = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
// O Claude às vezes preenche um filtro que não sabe com "", "null" ou 0: isso é filtro vazio.
const termo = (v) => (/^(null|undefined|nenhum|qualquer|tanto faz)?$/.test(semAcento(v)) ? '' : semAcento(v));
// "R$ 400.000", "400 mil" e 400000 são o mesmo valor.
function reais(v) {
  const s = termo(v);
  const n = Number((s.match(/[\d.,]+/) || [''])[0].replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  return n > 0 ? n * (/\bmil\b/.test(s) && n < 10000 ? 1000 : 1) : 0;
}

const resumir = (i) => ({
  ref: i.ref, titulo: i.titulo, tipo: i.tipo, bairro: i.bairro, cidade: i.cidade, preco: i.preco, quartos: i.quartos, suites: i.suites, banheiros: i.banheiros,
  vagas: i.vagas, area: i.area, situacao: i.situacao, mcmv: i.mcmv, url: i.url, foto: i.fotos?.[0] || null,
});

/**
 * Imóveis à venda, com preço. Com `refs`, devolve esses, na ordem pedida. Com filtros, do mais caro que cabe no bolso
 * para o mais barato. Sem resultado, afrouxa um critério e diz qual em `afrouxado`: o agente não pode fingir que achou.
 */
export function buscarImoveis(lista, filtros = {}) {
  const aVenda = lista.filter((i) => i.preco > 0 && !/alug|loca/.test(semAcento(i.transacao)));
  const limite = Math.min(Math.max(Math.trunc(Number(filtros.limite)) || 5, 1), 10);
  const refs = termo(filtros.refs).split(/[\s,;]+/).filter(Boolean);
  if (refs.length) {
    const achados = refs.map((r) => aVenda.find((i) => semAcento(i.ref) === r)).filter(Boolean).slice(0, limite);
    return { imoveis: achados.map(resumir), total: achados.length, afrouxado: [] };
  }

  const tipo = termo(filtros.tipo).replace(/s$/, '');
  const bairro = termo(filtros.bairro);
  const quartos = reais(filtros.quartos);
  const valor = reais(filtros.valor_max);
  const testes = {
    tipo: (i) => !tipo || semAcento(i.tipo).includes(tipo),
    bairro: (i) => !bairro || semAcento(i.bairro).includes(bairro),
    quartos: (i) => !quartos || i.quartos >= quartos,
    valor: (i) => !valor || i.preco <= valor,
  };
  const passar = (t) => aVenda.filter((i) => Object.values(t).every((ok) => ok(i))).sort((a, b) => b.preco - a.preco);
  const tentativas = [
    [[], testes],
    ...(bairro ? [[['bairro'], { ...testes, bairro: () => true }]] : []),
    ...(valor ? [[['valor (até 10% acima)'], { ...testes, valor: (i) => i.preco <= valor * 1.1 }]] : []),
    ...(quartos > 1 ? [[['quartos (um a menos)'], { ...testes, quartos: (i) => i.quartos >= quartos - 1 }]] : []),
  ];
  for (const [afrouxado, t] of tentativas) {
    const achados = passar(t);
    if (achados.length) return { imoveis: achados.slice(0, limite).map(resumir), total: achados.length, afrouxado };
  }
  return { imoveis: [], total: 0, afrouxado: [] };
}
