// Um n8n pequeno, só para testes: roda as etapas pelas ligações, com o código e as fórmulas de verdade.
// Quem fala com o mundo (Meta, WhatsApp, Claude) é a função `internet` que o teste passa.
const agoraFalso = (texto) => ({ setZone() { return this; }, setLocale() { return this; }, toFormat: () => texto });

/** Uma fórmula do n8n: "={{ x }}" devolve o valor; "=texto {{ x }} texto" devolve texto; sem "=" é literal. */
export function formula(valor, contexto) {
  if (typeof valor !== 'string' || !valor.startsWith('=')) return valor;
  const nomes = Object.keys(contexto);
  const calcular = (e) => new Function(...nomes, `return (${e});`)(...Object.values(contexto));
  const inteira = valor.match(/^=\{\{((?:(?!\}\})[\s\S])*)\}\}$/);
  if (inteira) return calcular(inteira[1]);
  return valor.slice(1).replace(/\{\{([\s\S]*?)\}\}/g, (_, e) => String(calcular(e)));
}

export async function executar(wf, { inicio, itens, estado, internet, agente, agora = 'quarta-feira, 06/01/2027 14:00' }) {
  const feito = {};
  const visitados = [];
  const no = (nome) => {
    const n = wf.nodes.find((x) => x.name === nome);
    if (!n) throw new Error(`Ligação para uma etapa que não existe: "${nome}"`);
    return n;
  };
  const $ = (nome) => {
    no(nome);
    if (!feito[nome]) throw new Error(`A etapa "${nome}" ainda não rodou`);
    return { all: () => feito[nome], first: () => feito[nome][0], item: feito[nome][0], isExecuted: true };
  };
  const contexto = (item, i) => ({ $, $json: item?.json ?? {}, $itemIndex: i, $now: agoraFalso(agora), $workflow: { id: 'este-fluxo' } });
  const pedir = async (n, item, i) => {
    const p = n.parameters;
    const c = contexto(item, i);
    const url = new URL(formula(p.url, c));
    for (const q of (p.sendQuery && p.queryParameters.parameters) || []) url.searchParams.set(q.name, String(formula(q.value, c)));
    const corpo = p.sendBody ? JSON.parse(formula(p.jsonBody, c)) : undefined;
    try {
      return { json: await internet({ etapa: n.name, metodo: p.method, url, corpo }) };
    } catch (e) {
      if (n.onError === 'continueRegularOutput') return { json: { error: { message: e.message } } };
      throw e;
    }
  };
  const rodar = async (n, entrada) => {
    const itensDaEtapa = n.executeOnce ? entrada.slice(0, 1) : entrada;
    const p = n.parameters;
    const tipo = n.type.split('.').pop();
    if (tipo === 'code') {
      const r = new Function('$', '$input', '$json', '$getWorkflowStaticData', '$now', p.jsCode)($, { all: () => itensDaEtapa, first: () => itensDaEtapa[0] }, itensDaEtapa[0].json, () => estado, agoraFalso(agora));
      if (!Array.isArray(r) || r.some((x) => !x || typeof x.json !== 'object')) throw new Error(`"${n.name}" não devolveu uma lista de itens`);
      return r;
    }
    if (tipo === 'if') return itensDaEtapa.filter((x, i) => formula(p.conditions.conditions[0].leftValue, contexto(x, i)) === true);
    if (tipo === 'httpRequest') {
      const saida = [];
      for (const [i, x] of itensDaEtapa.entries()) saida.push(await pedir(n, x, i));
      return saida;
    }
    if (tipo === 'agent') {
      const c = contexto(itensDaEtapa[0], 0);
      return [{ json: { output: await agente({ texto: formula(p.text, c), sistema: formula(p.options.systemMessage, c), $ }) } }];
    }
    if (tipo === 'executeWorkflow') return internet({ etapa: n.name, itens: structuredClone(itensDaEtapa) }) || [];
    if (tipo === 'respondToWebhook') return [{ json: { codigo: formula(p.options.responseCode, contexto(itensDaEtapa[0], 0)), texto: formula(p.responseBody, contexto(itensDaEtapa[0], 0)) } }];
    if (['webhook', 'wait', 'executeWorkflowTrigger', 'errorTrigger'].includes(tipo)) return itensDaEtapa;
    throw new Error(`O mini n8n não conhece a etapa do tipo ${n.type}`);
  };
  // Ordem do n8n (executionOrder v1): um ramo inteiro por vez, de cima para baixo na tela.
  const seguir = async (nome, entrada) => {
    try {
      feito[nome] = await rodar(no(nome), entrada);
    } catch (e) {
      e.etapa ||= nome;
      throw e;
    }
    visitados.push(nome);
    if (!feito[nome].length) return;
    const proximas = (wf.connections[nome]?.main?.[0] || []).map((x) => no(x.node)).sort((a, b) => a.position[1] - b.position[1] || a.position[0] - b.position[0]);
    for (const p of proximas) await seguir(p.name, feito[nome]);
  };
  await seguir(inicio, itens);
  return { feito, visitados };
}
