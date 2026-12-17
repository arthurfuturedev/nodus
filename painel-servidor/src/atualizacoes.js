// Informações que o painel mantém atualizadas sozinho:
// - dólar comercial (AwesomeAPI, sem chave), para converter o custo do Claude em reais;
// - custo real cobrado pela Anthropic no mês (Usage & Cost Admin API), quando há ANTHROPIC_ADMIN_KEY.

const HORA = 3600 * 1000;

export function criarAtualizacoes({ config, repo, fetchImpl = fetch, log = console }) {
  async function atualizarDolar() {
    try {
      const r = await fetchImpl('https://economia.awesomeapi.com.br/json/last/USD-BRL', {
        headers: { 'user-agent': 'PainelNodus/1.0' },
        signal: AbortSignal.timeout(10_000),
      });
      const j = await r.json();
      // ask = venda: o preço de comprar o dólar, que é o que a fatura do cartão usa como base.
      const dolar = Number(j?.USDBRL?.ask || j?.USDBRL?.bid);
      if (!(dolar > 2 && dolar < 20)) throw new Error('cotação fora do esperado');
      repo.salvarAjuste('cambio', { dolar, fonte: 'dólar comercial, AwesomeAPI', em: Date.now() });
      return dolar;
    } catch (e) {
      log.error?.(`[dólar] não atualizou: ${e.message}`);
      return null;
    }
  }

  function cambio() {
    const c = repo.ajuste('cambio', null);
    return c ? { ...c, iof: config.custos.iof } : { dolar: config.custos.dolar, fonte: 'valor fixo do .env', em: null, iof: config.custos.iof };
  }

  /**
   * Soma o custo do mês (UTC) no relatório da Anthropic, até o fim de ontem: o dia de hoje só aparece depois que acaba.
   * Os valores vêm em centavos de dólar, como texto decimal.
   */
  async function atualizarCustoReal(agora = Date.now()) {
    if (!config.anthropicAdminChave) return null;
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
          headers: { 'x-api-key': config.anthropicAdminChave, 'anthropic-version': '2026-10-21', 'user-agent': 'PainelNodus/1.0' },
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
    return { ...repo.ajuste('custo_real', null), erro: repo.ajuste('custo_real_erro', null), ligado: Boolean(config.anthropicAdminChave) };
  }

  let timer = null;
  return {
    atualizarDolar,
    atualizarCustoReal,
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
      avisar('evento', { agente_id: dados.agente_id || null });
    } catch (e) {
      console.error(`[eventos] ${e.message}`);
    }
  };
}
