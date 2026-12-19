// Resumo de custo do mês: quanto a IA gastou (estimado pelo painel e, quando ligado, o valor real da Anthropic),
// por conversa, por post, por cliente, e quanto sobra das assinaturas.

import { chaveDoDia, intervaloDoMes, mesAtual } from './tempo.js';

const FUSO_DA_CONTA = 'America/Sao_Paulo';
const DIA = 24 * 3600 * 1000;

export function resumoDoMes({ repo, config, agentes, totalDeAgentes, mes, cambio, custoReal, agora = Date.now() }) {
  const fuso = FUSO_DA_CONTA;
  const mesTexto = /^\d{4}-\d{2}$/.test(mes || '') ? mes : mesAtual(agora, fuso);
  const { inicio, fim, diasNoMes } = intervaloDoMes(mesTexto, fuso);
  const ids = agentes.map((a) => a.id);
  const uso = repo.usoNoIntervalo(inicio, fim, ids);
  const posts = repo.postsNoIntervalo(inicio, fim, ids);
  const brl = (usd) => usd * cambio.dolar * (1 + cambio.iof);

  const conversas = new Set();
  let usdConversas = 0;
  let usdPosts = 0;
  let semPreco = 0;
  const porModelo = new Map();
  const porDia = new Map();
  const porAgenteUsd = new Map(ids.map((id) => [id, { usd: 0, conversas: new Set(), posts: 0 }]));

  for (const u of uso) {
    const usd = u.custo_usd ?? 0;
    if (u.custo_usd == null) semPreco++;
    const doAgente = porAgenteUsd.get(u.agente_id);
    if (doAgente) doAgente.usd += usd;
    if (u.tipo === 'conversa') {
      usdConversas += usd;
      if (u.conversa_id) {
        conversas.add(u.conversa_id);
        doAgente?.conversas.add(u.conversa_id);
      }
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
  for (const p of posts) {
    const a = porAgenteUsd.get(p.agente_id);
    if (a) a.posts++;
  }

  const usdEstimado = usdConversas + usdPosts;
  const mesEmAndamento = agora >= inicio && agora < fim;
  const diasPassados = Math.max(1, Math.ceil((Math.min(agora, fim) - inicio) / DIA));
  const projetar = (valor, dias) => (mesEmAndamento && dias > 0 ? (valor / dias) * diasNoMes : valor);

  // Valor real da Anthropic: o total da organização, ou o do workspace do agente (se cada cliente tiver o seu).
  let real = null;
  if (custoReal?.ligado && custoReal.mes === mesTexto) {
    // O total da organização só descreve todos os agentes juntos. Um grupo (uma empresa) só tem valor real
    // se cada agente dele tiver o próprio workspace na Anthropic.
    const todos = agentes.length >= totalDeAgentes;
    const comWorkspace = agentes.every((a) => a.workspace);
    const usd = todos
      ? custoReal.usd
      : comWorkspace
        ? agentes.reduce((s, a) => s + (custoReal.porWorkspace?.[a.workspace] ?? 0), 0)
        : null;
    if (usd != null) {
      const [ano, mesNum] = mesTexto.split('-').map(Number);
      const diasCompletos = custoReal.ate ? Math.max(0, Math.round((custoReal.ate - Date.UTC(ano, mesNum - 1, 1)) / DIA)) : 0;
      real = { usd, reais: brl(usd), ate: custoReal.ate, atualizadoEm: custoReal.em, projecao: brl(projetar(usd, diasCompletos)) };
    }
  }

  const c = config.custos;
  const iaProjetada = real ? real.projecao : brl(projetar(usdEstimado, diasPassados));
  const assinaturas = agentes.reduce((s, a) => s + a.assinatura, 0);
  const taxa = assinaturas * c.taxaCobranca;
  const vpsPorAgente = c.vps / Math.max(totalDeAgentes, 1);
  const vps = vpsPorAgente * agentes.length;

  return {
    mes: mesTexto,
    mesEmAndamento,
    agentes: agentes.map((a) => ({ id: a.id, nome: a.nome, cliente: a.cliente, numero: a.numero, assinatura: a.assinatura })),
    cambio,
    ia: {
      total: brl(usdEstimado),
      usd: usdEstimado,
      projecao: iaProjetada,
      conversas: brl(usdConversas),
      posts: brl(usdPosts),
      chamadasSemPreco: semPreco,
      fonteDaProjecao: real ? 'real' : 'estimado',
    },
    real,
    realLigado: Boolean(custoReal?.ligado),
    realErro: custoReal?.erro?.mensagem || null,
    conversas: { quantidade: conversas.size, custoMedio: conversas.size ? brl(usdConversas) / conversas.size : null },
    posts: { publicados: posts.length, custoMedio: posts.length ? brl(usdPosts) / posts.length : null },
    assinatura: { valor: assinaturas, taxaCobranca: taxa, vps, ia: iaProjetada, sobra: assinaturas - taxa - vps - iaProjetada },
    porAgente: agentes.map((a) => {
      const x = porAgenteUsd.get(a.id);
      const ia = brl(projetar(x.usd, diasPassados));
      return {
        id: a.id,
        nome: a.nome,
        cliente: a.cliente,
        numero: a.numero,
        conversas: x.conversas.size,
        posts: x.posts,
        ia: brl(x.usd),
        assinatura: a.assinatura,
        sobra: a.assinatura - a.assinatura * c.taxaCobranca - vpsPorAgente - ia,
      };
    }),
    porModelo: [...porModelo.values()].map((m) => ({ ...m, reais: brl(m.usd) })).sort((a, b) => b.usd - a.usd),
    porDia: [...porDia.values()]
      .map((d) => ({ dia: d.dia, reais: brl(d.usd), conversas: d.conversas.size, chamadasPost: d.chamadasPost }))
      .sort((a, b) => (a.dia < b.dia ? 1 : -1)),
  };
}
