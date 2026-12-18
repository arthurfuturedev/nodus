// Graph API da Meta: responder no Messenger ou no WhatsApp e publicar na Página.

export class ErroMeta extends Error {
  constructor(mensagem, { status, codigo, subcodigo } = {}) {
    super(mensagem);
    this.externo = true;
    this.status = status;
    this.codigo = codigo;
    this.subcodigo = subcodigo;
  }
}

/**
 * tokenExtra(id): token colado por um dono no painel, para canais sem token no agentes.json.
 */
export function criarMeta({ graphVersao, agentes, fetchImpl = fetch, tokenExtra = () => null }) {
  const base = `https://graph.facebook.com/${graphVersao}`;
  const canais = new Map();
  function montarCanais(lista) {
    canais.clear();
    for (const a of lista) for (const c of a.canais) canais.set(c.id, { ...c, agente_id: a.id });
  }
  montarCanais(agentes);

  const tokenDe = (c) => c.token || tokenExtra(c.id) || '';

  function canal(id) {
    const c = canais.get(String(id));
    if (!c) throw new ErroMeta(`O canal ${id} não está no agentes.json.`);
    const token = tokenDe(c);
    if (!token) throw Object.assign(new ErroMeta(`A ${c.nome} ainda está sem token no painel.`), { semToken: true });
    return { ...c, token };
  }

  async function chamar(metodo, caminho, token, dados = {}) {
    const url = new URL(base + caminho);
    const init = { method: metodo, headers: { authorization: `Bearer ${token}` } };
    if (metodo === 'GET') {
      for (const [k, valor] of Object.entries(dados)) url.searchParams.set(k, String(valor));
    } else {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(dados);
    }
    let resposta;
    try {
      resposta = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new ErroMeta(`Não consegui falar com a Meta agora (${e.cause?.code || e.name || e.message}). Tente de novo em instantes.`);
    }
    const corpo = await resposta.json().catch(() => ({}));
    if (!resposta.ok || corpo.error) {
      const e = corpo.error || {};
      throw new ErroMeta(traduzirErro(e, resposta.status), { status: resposta.status, codigo: e.code, subcodigo: e.error_subcode });
    }
    return corpo;
  }

  return {
    /** Agentes mudaram (cadastro pelo painel): canais novos valem na hora. */
    recarregar(lista) {
      montarCanais(lista);
    },

    /** Agente dono do canal (Página do Messenger ou número do WhatsApp), ou null. */
    agenteDoCanal(id) {
      return canais.get(String(id))?.agente_id ?? null;
    },

    /** O canal tem token (no agentes.json ou colado no painel)? */
    temToken(id) {
      const c = canais.get(String(id));
      return Boolean(c && tokenDe(c));
    },

    /** Confere se o token é de verdade desta Página e devolve o nome dela. */
    async conferirTokenDaPagina(pagina_id, token) {
      const c = canais.get(String(pagina_id));
      if (!c || c.tipo !== 'messenger') throw new ErroMeta('Esta Página não está em nenhum agente.');
      const eu = await chamar('GET', '/me', token, { fields: 'id,name' });
      if (String(eu.id) !== String(c.id)) {
        throw Object.assign(new ErroMeta(`Este token é de "${eu.name || eu.id}", não da ${c.nome}. Gere um token de Página (não de usuário) para ela.`), { regra: true });
      }
      return eu.name || c.nome;
    },

    dadosDoCanal(id) {
      const c = canais.get(String(id));
      return c ? { id: c.id, nome: c.nome, tipo: c.tipo, numero: c.numero, creci: c.creci, agente_id: c.agente_id } : null;
    },

    /**
     * Responde o cliente. Até 24 h depois da última mensagem dele, resposta normal.
     * No Messenger, depois disso só com a tag HUMAN_AGENT (até 7 dias), que a Meta precisa aprovar.
     */
    async enviarMensagem({ pagina_id, contato_id, texto, humanAgent = false }) {
      const c = canal(pagina_id);
      if (c.tipo === 'whatsapp') {
        const r = await chamar('POST', `/${c.id}/messages`, c.token, {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: String(contato_id),
          type: 'text',
          text: { body: texto, preview_url: false },
        });
        return { mid: r.messages?.[0]?.id || null };
      }
      const dados = {
        recipient: { id: String(contato_id) },
        message: { text: texto },
        messaging_type: humanAgent ? 'MESSAGE_TAG' : 'RESPONSE',
      };
      if (humanAgent) dados.tag = 'HUMAN_AGENT';
      const r = await chamar('POST', `/${c.id}/messages`, c.token, dados);
      return { mid: r.message_id || null };
    },

    /** Nome do contato no Messenger (pode falhar sem permissão; aí aparece pelo código). */
    async nomeDoContato({ pagina_id, contato_id }) {
      const c = canal(pagina_id);
      if (c.tipo !== 'messenger') return null;
      const r = await chamar('GET', `/${contato_id}`, c.token, { fields: 'first_name,last_name' });
      return [r.first_name, r.last_name].filter(Boolean).join(' ') || null;
    },

    /** Postagens que estão na Página do Facebook (feitas pelo painel ou por qualquer pessoa da Página). */
    async postsDaPagina({ pagina_id, limite = 25 }) {
      const c = canal(pagina_id);
      if (c.tipo !== 'messenger') return [];
      const r = await chamar('GET', `/${c.id}/published_posts`, c.token, {
        fields: 'id,message,created_time,permalink_url,full_picture,shares,reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0)',
        limit: limite,
      });
      return (r.data || []).map((p) => ({
        id: p.id,
        texto: p.message || '',
        criado_em: Date.parse(p.created_time),
        link: p.permalink_url || null,
        foto: p.full_picture || null,
        reacoes: p.reactions?.summary?.total_count ?? 0,
        comentarios: p.comments?.summary?.total_count ?? 0,
        compartilhamentos: p.shares?.count ?? 0,
      }));
    },

    /**
     * Sobe as fotos sem publicar e cria um post com todas juntas. Se a Meta recusar as fotos
     * (formato, tamanho, link fora do ar), publica com o link do imóvel, e o Facebook monta a prévia.
     */
    async publicarComFotos({ pagina_id, texto, fotos, link }) {
      const c = canal(pagina_id);
      if (c.tipo !== 'messenger') throw new ErroMeta('Posts só saem em Páginas do Facebook.');
      const ids = [];
      for (const url of fotos) {
        try {
          const r = await chamar('POST', `/${c.id}/photos`, c.token, { url, published: false });
          ids.push(r.id);
        } catch (e) {
          if (problemaDeAcesso(e)) throw e;
        }
      }
      if (ids.length === 0) {
        if (!link) throw new ErroMeta('A Meta recusou todas as fotos e o post não tem link para usar no lugar.');
        return (await chamar('POST', `/${c.id}/feed`, c.token, { message: texto, link })).id;
      }
      return (await chamar('POST', `/${c.id}/feed`, c.token, { message: texto, attached_media: ids.map((id) => ({ media_fbid: id })) })).id;
    },
  };
}

// Token, permissão ou limite de chamadas: não adianta tentar outro jeito.
function problemaDeAcesso(e) {
  return [190, 200, 10, 4, 32, 613].includes(e.codigo) || e.status === 401 || e.status === 403;
}

function traduzirErro(e, status) {
  const msg = e.message || `erro ${status}`;
  if (e.code === 190) return `Token da Página expirou ou é inválido. Gere um novo e atualize o agentes.json. (${msg})`;
  if (e.code === 10 && e.error_subcode === 2018278) {
    return 'Passaram mais de 24 horas desde a última mensagem do cliente. A Meta só libera a resposta com a tag de agente humano, que precisa ser aprovada no app.';
  }
  if (e.code === 131047) return 'Passaram mais de 24 horas desde a última mensagem do cliente no WhatsApp. Agora só com mensagem de modelo aprovada.';
  if (e.code === 551 || e.error_subcode === 1545041) return 'Essa pessoa não está disponível para receber mensagens agora.';
  if (e.code === 200 || e.code === 10) return `O app não tem permissão para isso. Confira as permissões aprovadas pela Meta. (${msg})`;
  if (e.code === 4 || e.code === 32 || e.code === 613) return 'A Meta limitou a quantidade de chamadas. Tente de novo em alguns minutos.';
  return `Meta: ${msg}`;
}
