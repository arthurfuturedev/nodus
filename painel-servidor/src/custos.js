// Resumo de custo do mês: quanto a IA gastou, por conversa, por post, e quanto sobra das assinaturas.

import { usdParaReais } from './claude.js';
import { chaveDoDia, intervaloDoMes, mesAtual } from './tempo.js';

const FUSO_DA_CONTA = 'America/Sao_Paulo';

/** agentes: os agentes que entram na conta (um só, ou todos). totalDeAgentes: quantos dividem a VPS. */
export function resumoDoMes({ repo, config, agentes, totalDeAgentes, mes, agora = Date.now() }) {
  const fuso = FUSO_DA_CONTA;
  const mesTexto = /^\d{4}-\d{2}$/.test(mes || '') ? mes : mesAtual(agora, fuso);
  const { inicio, fim, diasNoMes } = intervaloDoMes(mesTexto, fuso);
  const ids = agentes.map((a) => a.id);
  const uso = repo.usoNoIntervalo(inicio, fim, ids);
  const posts = repo.postsNoIntervalo(inicio, fim, ids);
  const brl = (usd) => usdParaReais(usd, config.custos);

  const conversas = new Set();
  let usdConversas = 0;
  let usdPosts = 0;
  let semPreco = 0;
  const porModelo = new Map();
  const porDia = new Map();

  for (const u of uso) {
    const usd = u.custo_usd ?? 0;
    if (u.custo_usd == null) semPreco++;
    if (u.tipo === 'conversa') {
      usdConversas += usd;
      if (u.conversa_id) conversas.add(u.conversa_id);
    } else {
      usdPosts += usd;
    }
    const nome = u.modelo || 'desconhecido';
    const m = porModelo.get(nome) || { modelo: nome, chamadas: 0, entrada: 0, saida: 0, cache_leitura: 0, cache_escrita: 0, usd: 0 };
    m.chamadas++;
    m.entrada += u.entrada;
    m.saida += u.saida;
    m.cache_leitura += u.cache_leitura;
    m.cache_escrita += u.cache_escrita;
    m.usd += usd;
    porModelo.set(nome, m);

    const dia = chaveDoDia(u.criado_em, fuso);
    const d = porDia.get(dia) || { dia, usd: 0, conversas: new Set(), chamadasPost: 0 };
    d.usd += usd;
    if (u.tipo === 'conversa' && u.conversa_id) d.conversas.add(u.conversa_id);
    if (u.tipo === 'post') d.chamadasPost++;
    porDia.set(dia, d);
  }

  const usdTotal = usdConversas + usdPosts;
  const diasPassados = Math.max(1, Math.ceil((Math.min(agora, fim) - inicio) / (24 * 3600 * 1000)));
  const mesEmAndamento = agora >= inicio && agora < fim;
  const iaProjetada = brl(mesEmAndamento ? (usdTotal / diasPassados) * diasNoMes : usdTotal);

  const c = config.custos;
  const assinaturas = agentes.reduce((s, a) => s + a.assinatura, 0);
  const taxa = assinaturas * c.taxaCobranca;
  const vps = (c.vps * agentes.length) / Math.max(totalDeAgentes, 1);

  return {
    mes: mesTexto,
    mesEmAndamento,
    agentes: agentes.map((a) => ({ id: a.id, nome: a.nome, cliente: a.cliente, assinatura: a.assinatura })),
    cambio: { dolar: c.dolar, iof: c.iof },
    ia: { total: brl(usdTotal), usd: usdTotal, projecao: iaProjetada, conversas: brl(usdConversas), posts: brl(usdPosts), chamadasSemPreco: semPreco },
    conversas: { quantidade: conversas.size, custoMedio: conversas.size ? brl(usdConversas) / conversas.size : null },
    posts: { publicados: posts.length, custoMedio: posts.length ? brl(usdPosts) / posts.length : null },
    assinatura: { valor: assinaturas, taxaCobranca: taxa, vps, ia: iaProjetada, sobra: assinaturas - taxa - vps - iaProjetada },
    porModelo: [...porModelo.values()].map((m) => ({ ...m, reais: brl(m.usd) })).sort((a, b) => b.usd - a.usd),
    porDia: [...porDia.values()]
      .map((d) => ({ dia: d.dia, reais: brl(d.usd), conversas: d.conversas.size, chamadasPost: d.chamadasPost }))
      .sort((a, b) => (a.dia < b.dia ? 1 : -1)),
  };
}
