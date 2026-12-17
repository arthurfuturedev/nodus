// Decide qual imóvel tem mais chance de venda para ir ao post do dia.
// Os pesos ficam aqui em cima para você ajustar depois do primeiro mês.

import { DIA } from './tempo.js';

export const PESOS = {
  mcmv: 30, // Minha Casa Minha Vida: a linha de menor taxa, o público que mais chama
  financiavel: 10, // aceita financiamento (quando não é MCMV)
  precoBaixou: 20, // o site mostra preço anterior maior que o atual
  prontoParaMorar: 10,
  emObra: 5, // em construção ou na planta
  faixaPopular: 15, // até REGRAS.faixaPopularAte
  faixaMedia: 8, // até REGRAS.faixaMediaAte
  muitasFotos: 10, // post com várias fotos rende mais
  atualizado: 8, // mexeram no anúncio há pouco tempo
  nuncaPostado: 10,
  priorizado: 50, // você marcou "Priorizar" no painel
  postadoHaPouco: -15, // já foi para alguma Página nos últimos REGRAS.penalidadeAteDias
};

export const REGRAS = {
  faixaPopularAte: 350_000,
  faixaMediaAte: 600_000,
  minimoFotos: 3,
  muitasFotos: 8,
  diasAtualizado: 30,
  bloqueioOutraPaginaDias: 7, // o mesmo imóvel não sai em duas Páginas na mesma semana
  bloqueioMesmaPaginaDias: 30, // nem repete na mesma Página no mesmo mês
  penalidadeAteDias: 60,
};

const normal = (t) =>
  String(t || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * Pontua um imóvel para uma Página.
 * Retorna { pontos, motivos } ou { fora: 'motivo' } quando não deve ir para post agora.
 */
export function pontuar(imovel, { posts = [], pagina_id, agora = Date.now() }) {
  if (!imovel.ativo) return { fora: 'Saiu do site' };
  if (imovel.prioridade === -1) return { fora: 'Marcado para pular' };
  if (imovel.status && !normal(imovel.status).includes('disponivel')) return { fora: `Status no site: ${imovel.status}` };
  if (imovel.transacao && normal(imovel.transacao) !== 'venda') return { fora: 'Não é venda' };
  if ((imovel.fotos || []).length < REGRAS.minimoFotos) return { fora: 'Poucas fotos no site' };

  const doImovel = posts.filter((p) => p.ref === imovel.ref);
  const recente = (dias, mesmaPagina) =>
    doImovel.some((p) => agora - p.criado_em < dias * DIA && (!mesmaPagina || p.pagina_id === String(pagina_id)));
  if (recente(REGRAS.bloqueioOutraPaginaDias, false)) return { fora: 'Já saiu numa Página nesta semana' };
  if (recente(REGRAS.bloqueioMesmaPaginaDias, true)) return { fora: 'Já saiu nesta Página neste mês' };

  let pontos = 0;
  const motivos = [];
  const somar = (peso, motivo) => {
    pontos += peso;
    motivos.push(motivo);
  };

  if (imovel.prioridade === 1) somar(PESOS.priorizado, 'Priorizado por você');
  if (imovel.mcmv) somar(PESOS.mcmv, 'Minha Casa Minha Vida');
  else if (imovel.financiavel) somar(PESOS.financiavel, 'Aceita financiamento');
  if (imovel.preco_anterior && imovel.preco && imovel.preco_anterior > imovel.preco) somar(PESOS.precoBaixou, 'Preço baixou');

  const situacao = normal(imovel.situacao);
  if (situacao.includes('pronto')) somar(PESOS.prontoParaMorar, 'Pronto para morar');
  else if (situacao.includes('constru') || situacao.includes('planta')) somar(PESOS.emObra, 'Em obra');

  if (imovel.preco && imovel.preco <= REGRAS.faixaPopularAte) somar(PESOS.faixaPopular, 'Faixa de preço que mais procuram');
  else if (imovel.preco && imovel.preco <= REGRAS.faixaMediaAte) somar(PESOS.faixaMedia, 'Preço médio');

  if (imovel.fotos.length >= REGRAS.muitasFotos) somar(PESOS.muitasFotos, `${imovel.fotos.length} fotos`);
  if (imovel.atualizado_site && agora - imovel.atualizado_site < REGRAS.diasAtualizado * DIA) {
    somar(PESOS.atualizado, 'Anúncio atualizado há pouco');
  }

  if (doImovel.length === 0) somar(PESOS.nuncaPostado, 'Nunca foi postado');
  else if (recente(REGRAS.penalidadeAteDias, false)) somar(PESOS.postadoHaPouco, 'Postado nos últimos 60 dias');

  return { pontos, motivos };
}

/** Fila ordenada da Página: os melhores primeiro. Empate: o mais barato primeiro. */
export function filaDaPagina(imoveis, posts, pagina_id, agora = Date.now()) {
  return imoveis
    .map((imovel) => ({ imovel, ...pontuar(imovel, { posts, pagina_id, agora }) }))
    .filter((x) => !x.fora)
    .sort((a, b) => b.pontos - a.pontos || (a.imovel.preco ?? Infinity) - (b.imovel.preco ?? Infinity));
}
