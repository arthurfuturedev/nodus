// Posts automáticos: escolhe o imóvel, pede a legenda ao Claude e publica na Página. Um conjunto por agente.

import { custoUsd, gerarTexto, lerUso } from './claude.js';
import { filaDaPagina, REGRAS } from './ranking.js';
import { DIA, podePostar } from './tempo.js';

// Erro de regra do negócio (aparece como aviso, não como falha do sistema).
const regra = (mensagem) => Object.assign(new Error(mensagem), { regra: true });

export function sistemaDaLegenda(agente) {
  const sobre = agente.posts.sobre || `corretores da ${agente.cliente || 'imobiliária'}`;
  return `Você escreve posts de Facebook para ${sobre}.

Como escrever:
- Português do Brasil, tom de conversa, humano e com espírito vendedor. Nada de cara de anúncio de robô.
- Sem emojis, sem hashtags, sem palavras inteiras em maiúsculas.
- No máximo 5 linhas curtas, até 550 caracteres no total.
- Comece pelo que mais chama atenção nesse imóvel (preço que baixou, Minha Casa Minha Vida, pronto para morar, quartos, área).
- Use só os dados recebidos. Não invente metragem, preço, condição de pagamento, entrada, parcela ou vizinhança.
- Se o imóvel aceita Minha Casa Minha Vida, diga que dá para financiar e convide para simular a parcela pelo Messenger.
- Termine convidando a pessoa a chamar no Messenger da página.
- Não escreva link, telefone nem CRECI: eles entram depois, automaticamente.

Responda só com o texto do post.`;
}

const reais = (n) => (n ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }) : null);

export function pedidoDeLegenda(imovel) {
  const local = [imovel.bairro, imovel.cidade].filter(Boolean).join(', ');
  const linhas = [
    `Imóvel ref. ${imovel.ref}`,
    imovel.titulo && `Título no site: ${imovel.titulo}`,
    imovel.tipo && `Tipo: ${imovel.tipo}`,
    local && `Local: ${local}`,
    imovel.preco && `Preço: ${reais(imovel.preco)}`,
    imovel.preco_anterior && imovel.preco_anterior > (imovel.preco || 0) && `Preço anterior: ${reais(imovel.preco_anterior)}`,
    imovel.quartos != null && `Quartos: ${imovel.quartos}${imovel.suites ? ` (${imovel.suites} suíte)` : ''}`,
    imovel.banheiros != null && `Banheiros: ${imovel.banheiros}`,
    imovel.vagas != null && `Vagas: ${imovel.vagas}`,
    imovel.area && `Área construída: ${imovel.area} m²`,
    imovel.situacao && `Situação: ${imovel.situacao}`,
    `Minha Casa Minha Vida: ${imovel.mcmv ? 'sim' : 'não'}`,
    `Aceita financiamento: ${imovel.financiavel ? 'sim' : 'não'}`,
    imovel.descricao && `Descrição do site:\n${imovel.descricao}`,
  ];
  return linhas.filter(Boolean).join('\n');
}

/** Junta a legenda com o link do imóvel e o CRECI (exigência para anúncio de imóvel). */
export function textoFinal(legenda, imovel, canal) {
  const partes = [legenda.trim(), `Fotos e detalhes: ${imovel.url}`];
  if (canal?.creci) partes.push(`CRECI ${canal.creci}`);
  return partes.join('\n\n');
}

export function criarPosts({ config, repo, meta, avisar = () => {}, evento = () => {}, fetchImpl = fetch }) {
  function canalDoAgente(agente, pagina_id) {
    const c = agente.canais.find((x) => x.id === String(pagina_id) && x.tipo === 'messenger');
    if (!c) throw regra('Essa Página não é deste agente.');
    return c;
  }

  function fila(agente, pagina_id, agora = Date.now()) {
    const posts = repo.postsDesde(agente.id, agora - REGRAS.penalidadeAteDias * DIA);
    return filaDaPagina(repo.imoveisAtivos(agente.id), posts, pagina_id, agora);
  }

  /** Gera a legenda de um imóvel (o primeiro da fila, se nenhum for escolhido). Grava o custo. */
  async function previa({ agente, pagina_id, ref }) {
    const canal = canalDoAgente(agente, pagina_id);
    const imovel = ref ? repo.imovel(agente.id, ref) : fila(agente, pagina_id)[0]?.imovel;
    if (!imovel) throw regra('Não há imóvel disponível na fila. Atualize o catálogo.');

    const r = await gerarTexto({
      chave: config.anthropicChave,
      modelo: agente.posts.modelo,
      sistema: sistemaDaLegenda(agente),
      mensagem: pedidoDeLegenda(imovel),
      maxTokens: 500,
      fetchImpl,
    });
    repo.registrarUso({ agente_id: agente.id, tipo: 'post', modelo: r.modelo, ...lerUso(r.usage), custo_usd: custoUsd(r.modelo, r.usage) });
    return { ref: imovel.ref, imovel, canal, texto: textoFinal(r.texto, imovel, canal), fotos: imovel.fotos.slice(0, agente.posts.fotos) };
  }

  /** Publica. Se não vier texto, gera antes. */
  async function publicar({ agente, pagina_id, ref, texto, origem = 'automatico' }, agora = Date.now()) {
    const permitido = podePostar(agora, agente.posts.fuso, agente.posts.semSabado);
    if (!permitido.pode) throw regra(permitido.motivo);
    canalDoAgente(agente, pagina_id);

    let alvo;
    if (texto && ref) {
      const imovel = repo.imovel(agente.id, ref);
      if (!imovel) throw regra(`Imóvel ${ref} não está no catálogo.`);
      alvo = { ref, texto, fotos: imovel.fotos.slice(0, agente.posts.fotos), url: imovel.url };
    } else {
      const p = await previa({ agente, pagina_id, ref });
      alvo = { ref: p.ref, texto: p.texto, fotos: p.fotos, url: p.imovel.url };
    }

    const registro = { agente_id: agente.id, pagina_id, ref: alvo.ref, texto: alvo.texto, origem };
    const pagina = agente.canais.find((c) => c.id === String(pagina_id))?.nome || pagina_id;
    const titulo = repo.imovel(agente.id, alvo.ref)?.titulo || `imóvel ref. ${alvo.ref}`;
    try {
      const fbId = await meta.publicarComFotos({ pagina_id, texto: alvo.texto, fotos: alvo.fotos, link: alvo.url });
      const id = repo.registrarPost({ ...registro, fb_post_id: fbId, status: 'publicado' }, Date.now());
      avisar('post', { agente_id: agente.id, id });
      evento({ agente_id: agente.id, tipo: 'post', texto: `Post publicado na Página ${pagina}: ${titulo}${origem === 'manual' ? ' (publicado na mão)' : ''}.` });
      return { id, fb_post_id: fbId, ref: alvo.ref };
    } catch (e) {
      repo.registrarPost({ ...registro, status: 'erro', erro: e.message }, Date.now());
      avisar('post', { agente_id: agente.id });
      evento({ agente_id: agente.id, tipo: 'erro', nivel: 'erro', texto: `O post de ${titulo} na Página ${pagina} não saiu: ${e.message}` });
      throw e;
    }
  }

  return { fila, previa, publicar };
}
