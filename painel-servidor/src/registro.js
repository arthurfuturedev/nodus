// Registro dos agentes vendidos. Ficam no banco; o agentes.json antigo é copiado uma vez só.
// O Map `mapa` é o mesmo objeto o tempo todo: quem o recebeu vê as mudanças na hora.

import fs from 'node:fs';
import { lerAgentes, normalizarAgentes } from './config.js';
import { FUSO_DA_CONTA, mesAtual } from './tempo.js';

/** "Imobiliária Horizonte" -> "imobiliaria-horizonte" */
export function slug(texto, max = 40) {
  const s = String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/, '');
  return s.length >= 2 ? s : `empresa-${s || 'nova'}`;
}

export function criarRegistro({ repo }) {
  const mapa = new Map();
  const ouvintes = new Set();

  function montar() {
    const empresas = new Map(repo.listarEmpresas().map((e) => [e.id, e]));
    const salvos = repo.listarAgentesSalvos();
    return normalizarAgentes(salvos.map((s) => ({ ...s.dados, empresa_id: s.empresa_id, cliente: empresas.get(s.empresa_id)?.nome ?? s.dados.cliente ?? '' })));
  }

  function recarregar() {
    const lista = montar();
    mapa.clear();
    for (const a of lista) mapa.set(a.id, a);
    for (const fn of ouvintes) fn(lista);
    return lista;
  }

  /** Id de empresa ainda livre a partir de um nome. */
  function idLivre(nome) {
    const base = slug(nome);
    let id = base;
    for (let n = 2; repo.empresa(id); n++) id = `${base}-${n}`;
    return id;
  }

  /** Copia a lista (formato do agentes.json) para o banco, se o banco ainda não tem agentes. */
  function importarLista(lista) {
    if (repo.listarAgentesSalvos().length) return false;
    const agentes = normalizarAgentes(lista);
    const porCliente = new Map();
    for (const a of agentes) {
      const nome = a.cliente || a.nome;
      let empresa_id = porCliente.get(nome);
      if (!empresa_id) {
        empresa_id = idLivre(nome);
        repo.criarEmpresa({ id: empresa_id, nome, status: 'ativa', segmento: /imob|im[oó]v/i.test(nome) ? 'imobiliaria' : 'outro' });
        porCliente.set(nome, empresa_id);
      }
      repo.salvarAgente({ id: a.id, empresa_id, dados: a });
      repo.definirMensalidade(a.id, mesAtual(Date.now(), FUSO_DA_CONTA), a.assinatura);
    }
    // Acessos de cliente que já existiam passam a pertencer à empresa do agente que veem.
    for (const u of repo.listarUsuarios()) {
      if (u.papel !== 'cliente' || u.empresa_id) continue;
      const a = agentes.find((x) => u.agentes.includes(x.id));
      if (a) repo.definirEmpresaDoUsuario(u.id, porCliente.get(a.cliente || a.nome));
    }
    recarregar();
    return true;
  }

  function importarArquivo(caminho) {
    if (!caminho || !fs.existsSync(caminho)) return false;
    return importarLista(lerAgentes(caminho));
  }

  /**
   * Cria ou muda um agente da empresa. Valida a lista inteira antes de gravar (canal repetido, id, fluxo).
   * O que não veio fica como estava; canal sem token mantém o token já salvo (a tela nunca recebe tokens).
   * assinatura_desde ("AAAA-MM"): a mensalidade vale desse mês em diante. Sem ele, vale do mês atual em diante.
   */
  function salvarAgente(dados, empresa_id) {
    const atual = mapa.get(dados.id);
    const canais = (dados.canais ?? atual?.canais ?? []).map((c) => {
      const antigo = atual?.canais.find((x) => x.id === String(c.id));
      return { ...c, token: c.token || antigo?.token || '' };
    });
    const novo = { ...(atual || {}), ...dados, canais, empresa_id };
    const outros = [...mapa.values()].filter((a) => a.id !== novo.id);
    const validado = normalizarAgentes([...outros, novo]).at(-1);
    const { cliente, ...guardar } = validado;
    const hoje = mesAtual(Date.now(), FUSO_DA_CONTA);
    const mudou = repo.mensalidadeEm(validado.id, hoje) !== validado.assinatura;
    if (dados.assinatura_desde || (mudou && (dados.assinatura !== undefined || !atual))) repo.definirMensalidade(validado.id, dados.assinatura_desde || hoje, validado.assinatura);
    repo.salvarAgente({ id: validado.id, empresa_id, dados: { ...guardar, assinatura: repo.mensalidadeEm(validado.id, hoje) } });
    recarregar();
    return mapa.get(validado.id);
  }

  recarregar();

  return {
    mapa,
    lista: () => [...mapa.values()],
    get: (id) => mapa.get(id),
    has: (id) => mapa.has(id),
    importarLista,
    importarArquivo,
    salvarAgente,
    recarregar,
    aoMudar: (fn) => ouvintes.add(fn),
  };
}
