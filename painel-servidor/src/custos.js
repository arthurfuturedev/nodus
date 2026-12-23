// Resumo de custo do mês: quanto a IA gastou (estimado pelo painel e, quando ligado, o valor real da Anthropic),
// por conversa, por post, por cliente, e quanto sobra das assinaturas.

import { chaveDoDia, FUSO_DA_CONTA, intervaloDoMes, mesAtual } from './tempo.js';

const DIA = 24 * 3600 * 1000;

/**
 * agentes: de quem é a conta (todos, os de uma empresa, ou um). todos: todos os agentes da Nodus, para dividir o valor real.
 * daNodus: a conta é a da Nodus inteira, não a de uma empresa (com uma empresa só, os agentes são os mesmos).
 * situacao(agente, fim): como a empresa dele estava no fim do mês. Em implantação ou arquivada, não paga VPS e não entra na sobra;
 * o gasto de IA dela no mês aparece à parte e sai da sobra total da Nodus. null: ainda não estava no painel, fica fora da conta.
 * mensalidade(agente, mes): quanto ele pagava naquele mês (um aumento não muda os meses anteriores).
 * Sem nenhuma empresa ativa, a VPS inteira é custo da Nodus.
 * A mesma função serve Visão geral, Cadastro e Custos: a sobra de uma empresa não pode mudar de uma tela para outra.
 */
export function resumoDoMes({ repo, config, agentes: pedidos, totalDeAgentes: cadastrados, todos: conhecidos = pedidos, mes, cambio, custoReal, situacao = () => 'ativa', mensalidade = (a) => a.assinatura, daNodus = pedidos.length >= cadastrados, agora = Date.now() }) {
  const fuso = FUSO_DA_CONTA;
  const mesTexto = /^\d{4}-\d{2}$/.test(mes || '') ? mes : mesAtual(agora, fuso);
  const { inicio, fim, diasNoMes } = intervaloDoMes(mesTexto, fuso);
  // Quem não existia no mês sai da conta, a não ser que tenha gasto: aí o gasto não pode sumir do total.
  const doMes = new Map(conhecidos.concat(pedidos).map((a) => [a.id, situacao(a, fim)]));
  const semCadastro = [...doMes].filter(([, s]) => !s).map(([id]) => id);
  if (semCadastro.length) for (const u of repo.usoNoIntervalo(inicio, fim, semCadastro)) doMes.set(u.agente_id, 'implantacao');
  const noMes = (a) => Boolean(doMes.get(a.id));
  const agentes = pedidos.filter(noMes).map((a) => ({ ...a, assinatura: mensalidade(a, mesTexto) }));
  const todos = conhecidos.filter(noMes);
  const totalDeAgentes = cadastrados - (conhecidos.length - todos.length);
  const situacaoDe = (a) => doMes.get(a.id);
  const naSobra = (a) => !['implantacao', 'arquivada'].includes(situacaoDe(a));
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
  const realDoMes = custoReal?.ligado && custoReal.mes === mesTexto ? custoReal : null;
  const [ano, mesNum] = mesTexto.split('-').map(Number);
  const diasCompletos = realDoMes?.ate ? Math.max(0, Math.round((realDoMes.ate - Date.UTC(ano, mesNum - 1, 1)) / DIA)) : 0;
  if (realDoMes) {
    // O total da organização só descreve todos os agentes juntos. Um grupo (uma empresa) só tem valor real
    // se cada agente dele tiver o próprio workspace na Anthropic.
    const saoTodos = agentes.length >= totalDeAgentes;
    const comWorkspace = agentes.length > 0 && agentes.every((a) => a.workspace);
    const usd = saoTodos
      ? custoReal.usd
      : comWorkspace
        ? agentes.reduce((s, a) => s + (custoReal.porWorkspace?.[a.workspace] ?? 0), 0)
        : null;
    if (usd != null) {
      real = { usd, reais: brl(usd), ate: custoReal.ate, atualizadoEm: custoReal.em, projecao: brl(projetar(usd, diasCompletos)) };
    }
  }

  // IA de cada agente no mês, projetada. Com o valor real ligado, quem tem workspace próprio usa o dele, e o resto da
  // conta da Anthropic é dividido pelo uso que o painel registrou de cada um. Assim as partes somam o total.
  const estimado = new Map(todos.map((a) => [a.id, 0]));
  if (realDoMes) for (const u of repo.usoNoIntervalo(inicio, fim, [...estimado.keys()])) estimado.set(u.agente_id, (estimado.get(u.agente_id) || 0) + (u.custo_usd ?? 0));
  const doWorkspace = (a) => realDoMes.porWorkspace?.[a.workspace] ?? 0;
  const semWorkspace = todos.filter((a) => !a.workspace);
  const resto = realDoMes ? Math.max(0, realDoMes.usd - todos.filter((a) => a.workspace).reduce((s, a) => s + doWorkspace(a), 0)) : 0;
  const usoSemWorkspace = semWorkspace.reduce((s, a) => s + estimado.get(a.id), 0);
  const iaDoAgente = (a) => {
    if (!realDoMes) return brl(projetar(porAgenteUsd.get(a.id).usd, diasPassados));
    if (a.workspace) return brl(projetar(doWorkspace(a), diasCompletos));
    const parte = usoSemWorkspace > 0 ? (estimado.get(a.id) || 0) / usoSemWorkspace : 1 / Math.max(semWorkspace.length, 1);
    return brl(projetar(resto * parte, diasCompletos));
  };

  const c = config.custos;
  const ativos = agentes.filter(naSobra);
  const totalAtivos = totalDeAgentes - todos.filter((a) => !naSobra(a)).length;
  const iaProjetada = real ? real.projecao : agentes.reduce((s, a) => s + iaDoAgente(a), 0);
  const iaDe = (qual) => agentes.filter((a) => situacaoDe(a) === qual).reduce((s, a) => s + iaDoAgente(a), 0);
  const implantacao = iaDe('implantacao');
  const arquivadas = iaDe('arquivada');
  const iaDosAtivos = ativos.length ? iaProjetada - implantacao - arquivadas : 0;
  const assinaturas = ativos.reduce((s, a) => s + a.assinatura, 0);
  const taxa = assinaturas * c.taxaCobranca;
  const vpsPorAgente = totalAtivos > 0 ? c.vps / totalAtivos : 0;
  // Mês anterior à primeira empresa do painel: não há conta a fazer.
  const contaDaNodus = daNodus && (todos.length > 0 || !conhecidos.length);
  const vps = totalAtivos > 0 ? vpsPorAgente * ativos.length : contaDaNodus ? c.vps : 0;
  // Empresa em implantação ou arquivada não tem sobra. A Nodus tem sempre.
  const temSobra = contaDaNodus || ativos.length > 0;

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
      fonteDaProjecao: real ? 'real' : realDoMes ? 'rateio' : 'estimado',
    },
    real,
    realLigado: Boolean(custoReal?.ligado),
    realErro: custoReal?.erro?.mensagem || null,
    conversas: { quantidade: conversas.size, custoMedio: conversas.size ? brl(usdConversas) / conversas.size : null },
    posts: { publicados: posts.length, custoMedio: posts.length ? brl(usdPosts) / posts.length : null },
    assinatura: { valor: assinaturas, taxaCobranca: taxa, vps, ia: iaDosAtivos, implantacao, arquivadas, sobra: temSobra ? assinaturas - taxa - vps - iaDosAtivos - implantacao - arquivadas : null },
    porAgente: agentes.map((a) => {
      const x = porAgenteUsd.get(a.id);
      const ia = iaDoAgente(a);
      return {
        id: a.id,
        nome: a.nome,
        cliente: a.cliente,
        numero: a.numero,
        conversas: x.conversas.size,
        posts: x.posts,
        ia: brl(x.usd),
        assinatura: a.assinatura,
        situacao: situacaoDe(a),
        sobra: !naSobra(a) ? null : a.assinatura - a.assinatura * c.taxaCobranca - vpsPorAgente - ia,
      };
    }),
    porModelo: [...porModelo.values()].map((m) => ({ ...m, reais: brl(m.usd) })).sort((a, b) => b.usd - a.usd),
    porDia: [...porDia.values()]
      .map((d) => ({ dia: d.dia, reais: brl(d.usd), conversas: d.conversas.size, chamadasPost: d.chamadasPost }))
      .sort((a, b) => (a.dia < b.dia ? 1 : -1)),
  };
}
