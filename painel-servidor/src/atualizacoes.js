// Informações que o painel mantém atualizadas sozinho:
// - dólar comercial (AwesomeAPI ou ExchangeRate-API, sem chave), para converter o custo do Claude em reais;
// - custo real cobrado pela Anthropic no mês (Usage & Cost Admin API), quando há ANTHROPIC_ADMIN_KEY.

const HORA = 3600 * 1000;

export function criarAtualizacoes({ config, repo, fetchImpl = fetch, log = console }) {
  // Duas fontes sem chave: a AwesomeAPI (ao longo do dia) e, se ela recusar (limite de uso), a ExchangeRate-API (1 vez por dia).
  const FONTES_DO_DOLAR = [
    {
      nome: 'dólar comercial, AwesomeAPI',
      url: 'https://economia.awesomeapi.com.br/json/last/USD-BRL',
      // ask = venda: o preço de comprar o dólar, que é o que a fatura do cartão usa como base.
      ler: (j) => Number(j?.USDBRL?.ask || j?.USDBRL?.bid),
    },
    {
      nome: 'dólar do dia, ExchangeRate-API',
      url: 'https://open.er-api.com/v6/latest/USD',
      ler: (j) => (j?.result === 'success' ? Number(j?.rates?.BRL) : NaN),
    },
  ];

  async function atualizarDolar() {
    const falhas = [];
    for (const fonte of FONTES_DO_DOLAR) {
      try {
        const r = await fetchImpl(fonte.url, { headers: { 'user-agent': 'PainelNodus/1.0' }, signal: AbortSignal.timeout(10_000) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.message || `erro ${r.status}`);
        const dolar = fonte.ler(j);
        if (!(dolar > 2 && dolar < 20)) throw new Error('cotação fora do esperado');
        repo.salvarAjuste('cambio', { dolar, fonte: fonte.nome, em: Date.now() });
        return dolar;
      } catch (e) {
        falhas.push(`${fonte.nome}: ${e.message}`);
      }
    }
    log.error?.(`[dólar] não atualizou (${falhas.join('; ')})`);
    return null;
  }

  function cambio() {
    const c = repo.ajuste('cambio', null);
    return c ? { ...c, iof: config.custos.iof } : { dolar: config.custos.dolar, fonte: 'valor fixo do .env', em: null, iof: config.custos.iof };
  }

  /**
   * Soma o custo do mês (UTC) no relatório da Anthropic, até o fim de ontem: o dia de hoje só aparece depois que acaba.
   * Os valores vêm em centavos de dólar, como texto decimal.
   */
  // A chave de administrador vem do .env ou é colada por um dono no painel (fica só no banco da VPS).
  const chaveAdmin = () => config.anthropicAdminChave || repo.ajuste('anthropic_admin', null)?.chave || '';

  /** Confere uma Admin key pedindo um dia do relatório de custos. Lança erro em português se não servir. */
  async function testarChave(chave) {
    const fim = new Date();
    fim.setUTCHours(0, 0, 0, 0);
    const url = new URL('https://api.anthropic.com/v1/organizations/cost_report');
    url.searchParams.set('starting_at', new Date(fim.getTime() - 24 * 3600 * 1000).toISOString());
    url.searchParams.set('ending_at', fim.toISOString());
    url.searchParams.set('limit', '1');
    let r;
    try {
      r = await fetchImpl(url, { headers: { 'x-api-key': chave, 'anthropic-version': '2026-10-21', 'user-agent': 'PainelNodus/1.0' }, signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw Object.assign(new Error(`Não consegui falar com a Anthropic agora (${e.cause?.code || e.name || e.message}).`), { externo: true });
    }
    if (r.ok) return true;
    const j = await r.json().catch(() => ({}));
    const motivo = r.status === 401 || r.status === 403 ? 'a Anthropic não aceitou esta chave. Ela precisa ser uma Admin key (começa com sk-ant-admin) de quem é administrador da organização' : j?.error?.message || `erro ${r.status}`;
    throw Object.assign(new Error(`Chave recusada: ${motivo}.`), { regra: true });
  }

  async function atualizarCustoReal(agora = Date.now()) {
    const chave = chaveAdmin();
    if (!chave) return null;
    const d = new Date(agora);
    const inicio = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    const fim = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    const mes = new Date(inicio).toISOString().slice(0, 7);
    if (fim <= inicio) {
      repo.salvarAjuste('custo_real', { mes, usd: 0, porWorkspace: {}, ate: null, em: agora });
      return 0;
    }
    try {
      let pagina = null;
      let centavos = 0;
      const porWorkspace = {};
      do {
        const url = new URL('https://api.anthropic.com/v1/organizations/cost_report');
        url.searchParams.set('starting_at', new Date(inicio).toISOString());
        url.searchParams.set('ending_at', new Date(fim).toISOString());
        url.searchParams.append('group_by[]', 'workspace_id');
        url.searchParams.set('limit', '31');
        if (pagina) url.searchParams.set('page', pagina);
        const r = await fetchImpl(url, {
          headers: { 'x-api-key': chave, 'anthropic-version': '2026-10-21', 'user-agent': 'PainelNodus/1.0' },
          signal: AbortSignal.timeout(20_000),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error?.message || `erro ${r.status}`);
        for (const bucket of j.data || []) {
          for (const item of bucket.results || []) {
            const valor = Number(item.amount) || 0;
            centavos += valor;
            const w = item.workspace_id || 'padrao';
            porWorkspace[w] = (porWorkspace[w] || 0) + valor / 100;
          }
        }
        pagina = j.has_more ? j.next_page : null;
      } while (pagina);
      const usd = centavos / 100;
      repo.salvarAjuste('custo_real', { mes, usd, porWorkspace, ate: fim, em: agora });
      return usd;
    } catch (e) {
      log.error?.(`[custo real] não atualizou: ${e.message}`);
      repo.salvarAjuste('custo_real_erro', { mensagem: e.message, em: agora });
      return null;
    }
  }

  function custoReal() {
    return { ...repo.ajuste('custo_real', null), erro: repo.ajuste('custo_real_erro', null), ligado: Boolean(chaveAdmin()), pelo: config.anthropicAdminChave ? 'env' : chaveAdmin() ? 'painel' : null };
  }

  let timer = null;
  return {
    atualizarDolar,
    atualizarCustoReal,
    testarChave,
    cambio,
    custoReal,
    iniciar() {
      const rodar = () => {
        atualizarDolar();
        atualizarCustoReal();
      };
      setTimeout(rodar, 2_000).unref?.();
      timer = setInterval(rodar, 3 * HORA);
      timer.unref?.();
    },
    parar() {
      clearInterval(timer);
    },
  };
}

/** Grava um evento e avisa as telas abertas. Usado por todo o servidor. */
export function criarRegistroDeEventos({ repo, avisar }) {
  return (dados) => {
    try {
      repo.registrarEvento(dados);
      // Vai junto o que a tela precisa para avisar (som e notificação). Nunca o custo.
      avisar('evento', {
        agente_id: dados.agente_id || null,
        tipo: dados.tipo || null,
        nivel: dados.nivel || 'info',
        conversa_id: dados.conversa_id || null,
        texto: dados.tipo === 'visita' || dados.tipo === 'resumo' ? String(dados.texto || '').slice(0, 200) : undefined,
      });
    } catch (e) {
      console.error(`[eventos] ${e.message}`);
    }
  };
}
