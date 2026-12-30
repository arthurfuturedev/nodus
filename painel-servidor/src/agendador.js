// Relógio do painel: para cada agente com posts, um post por dia em cada Página e catálogo do site lido todo dia.

import { atualizarCatalogo } from './catalogo.js';
import { chaveDoDia, horaMinuto, meiaNoite, partesNoFuso, podePostar } from './tempo.js';

export function criarAgendador({ config, repo, posts, avisar = () => {}, evento = () => {}, log = console, opcoesCatalogo = {} }) {
  const agentesComPosts = () => config.agentes.filter((a) => a.posts.ativo);
  // O catálogo também responde o cliente (o agente procura imóveis nele): vale para todo agente com site, com ou sem posts.
  const agentesComSite = () => config.agentes.filter((a) => a.posts.site);
  const estados = new Map(); // catálogo de cada agente
  const postando = new Set();
  const feitos = new Set();
  let timer = null;

  function estadoCatalogo(agente_id) {
    if (!estados.has(agente_id)) estados.set(agente_id, { rodando: false, feitos: 0, total: 0, ultimoResultado: null, erro: null });
    return estados.get(agente_id);
  }

  async function rodarCatalogo(agente) {
    const estado = estadoCatalogo(agente.id);
    if (estado.rodando) return estado;
    Object.assign(estado, { rodando: true, feitos: 0, total: 0, erro: null });
    avisar('catalogo', { agente_id: agente.id });
    try {
      estado.ultimoResultado = await atualizarCatalogo({
        site: agente.posts.site,
        agente_id: agente.id,
        repo,
        ...opcoesCatalogo,
        aoProgredir: ({ feitos: n, total }) => {
          estado.feitos = n;
          estado.total = total;
          if (n % 20 === 0 || n === total) avisar('catalogo', { agente_id: agente.id });
        },
      });
      log.info?.(`[catalogo ${agente.id}] ${JSON.stringify(estado.ultimoResultado)}`);
      const r = estado.ultimoResultado;
      evento({ agente_id: agente.id, tipo: 'catalogo', nivel: r.erros ? 'aviso' : 'info', texto: `Catálogo do site lido: ${r.salvos} imóveis${r.erros ? `, ${r.erros} páginas com erro` : ''}${r.desativados ? `, ${r.desativados} saíram do site` : ''}.` });
    } catch (e) {
      estado.erro = e.message;
      log.error?.(`[catalogo ${agente.id}] ${e.message}`);
      evento({ agente_id: agente.id, tipo: 'erro', nivel: 'erro', texto: `A leitura do catálogo do site falhou: ${e.message}` });
    } finally {
      estado.rodando = false;
      avisar('catalogo', { agente_id: agente.id });
    }
    return estado;
  }

  async function rodarPostsDoDia(agente, agora = Date.now()) {
    if (postando.has(agente.id)) return;
    if (!repo.ajuste(`posts_ativos:${agente.id}`, true)) return;
    if (!podePostar(agora, agente.posts.fuso, agente.posts.semSabado).pode) return;
    postando.add(agente.id);
    try {
      const p = partesNoFuso(agora, agente.posts.fuso);
      const inicioDoDia = meiaNoite(p.ano, p.mes, p.dia, agente.posts.fuso);
      for (const canal of agente.canais.filter((c) => c.tipo === 'messenger')) {
        if (repo.postouDesde(canal.id, inicioDoDia)) continue;
        try {
          const r = await posts.publicar({ agente, pagina_id: canal.id, origem: 'automatico' });
          log.info?.(`[posts ${agente.id}] ${canal.nome}: imóvel ${r.ref} publicado (${r.fb_post_id})`);
        } catch (e) {
          log.error?.(`[posts ${agente.id}] ${canal.nome}: ${e.message}`);
        }
      }
    } finally {
      postando.delete(agente.id);
    }
  }

  function tique(agora = Date.now()) {
    for (const agente of agentesComPosts()) {
      const { fuso, horario, dias } = agente.posts;
      const p = partesNoFuso(agora, fuso);
      const hm = horaMinuto(agora, fuso);
      const dia = chaveDoDia(agora, fuso);
      if (dias.includes(p.diaSemana) && hm === horario && !feitos.has(`posts:${agente.id}:${dia}`)) {
        feitos.add(`posts:${agente.id}:${dia}`);
        rodarPostsDoDia(agente, agora);
      }
    }
    for (const agente of agentesComSite()) {
      const { fuso } = agente.posts;
      const vez = `catalogo:${agente.id}:${chaveDoDia(agora, fuso)}`;
      if (horaMinuto(agora, fuso) === '06:00' && !feitos.has(vez)) {
        feitos.add(vez);
        rodarCatalogo(agente);
      }
    }
    if (feitos.size > 500) feitos.clear();
  }

  return {
    iniciar() {
      timer = setInterval(() => tique(), 20_000);
      timer.unref?.();
      // Primeira vez: catálogo vazio é lido logo, um agente depois do outro.
      setTimeout(async () => {
        for (const a of agentesComSite()) if (repo.resumoCatalogo(a.id).total === 0) await rodarCatalogo(a);
      }, 5_000).unref?.();
    },
    parar() {
      clearInterval(timer);
    },
    rodarCatalogo,
    rodarPostsDoDia,
    estadoCatalogo,
    tique,
  };
}
