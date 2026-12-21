// Rotas HTTP do painel e da integração com o n8n. Sem framework: node:http puro.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chaveConfere, criarLimitador, DURACAO_CURTA, DURACAO_LONGA, hashSenha, hashToken, lerBearer, novoToken, senhaConfere, senhaProvisoria } from './auth.js';
import { custoUsd, lerUso } from './claude.js';
import { buscarCnpj, cnpjValido, formatarCnpj, limparCnpj, SEGMENTOS } from './cnpj.js';
import { CAMPOS_CONHECIMENTO, camposAlterados, limparAtalho, limparConhecimento, textoDoConhecimento, tokensEstimados } from './conhecimento.js';
import { resumoDoMes } from './custos.js';
import { REGRAS } from './ranking.js';
import { slug } from './registro.js';
import { criarCofre, ErroCofre } from './segredo.js';
import { DIA } from './tempo.js';
import { conferirCodigo, gerarCodigosRecuperacao, gerarSegredo, hashRecuperacao, uriOtpauth } from './totp.js';

const TELAS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'painel');
const HORA = 3600 * 1000;

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const CSP = ["default-src 'self'", "img-src 'self' https: data: blob:", "style-src 'self'", "font-src 'self'", "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'"].join('; ');

const MB = 1024 * 1024;
const TIPOS_DE_DOCUMENTO = { cnpj: 'Cartão CNPJ', contrato: 'Contrato social', outro: 'Documento' };

/** Tipo do arquivo pelos primeiros bytes (o nome e o content-type do navegador não contam). */
function tipoDoArquivo(b) {
  if (b.length >= 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}

/** Resposta que é um arquivo do disco (logo, documento), não JSON. */
class RespostaArquivo {
  constructor({ caminho, mime, nome, baixar }) {
    Object.assign(this, { caminho, mime, nome, baixar });
  }
}

export class ErroHttp extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

function texto(valor, campo, { max = 4000, obrigatorio = true } = {}) {
  if (valor == null || valor === '') {
    if (obrigatorio) throw new ErroHttp(400, `Falta o campo ${campo}.`);
    return null;
  }
  const t = String(valor).trim();
  if (obrigatorio && !t) throw new ErroHttp(400, `O campo ${campo} está vazio.`);
  return t.slice(0, max);
}

/** Histórico no formato da Messages API: começa com user, papéis alternados. */
export function historicoParaClaude(mensagens, limite = 20) {
  const saida = [];
  for (const m of mensagens.slice(-limite)) {
    if (m.erro) continue;
    const role = m.autor === 'cliente' ? 'user' : 'assistant';
    const ultimo = saida[saida.length - 1];
    if (ultimo && ultimo.role === role) ultimo.content += `\n${m.texto}`;
    else saida.push({ role, content: m.texto });
  }
  while (saida.length && saida[0].role !== 'user') saida.shift();
  return saida;
}

/** Quebra a resposta em balões, como uma pessoa faria: um por parágrafo, no máximo 3, até 2000 caracteres cada. */
export function dividirResposta(textoResposta, dividir = true) {
  const LIMITE = 2000;
  let partes = dividir ? textoResposta.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean) : [textoResposta.trim()];
  if (partes.length > 3) partes = [...partes.slice(0, 2), partes.slice(2).join('\n\n')];
  const saida = [];
  for (const parte of partes) {
    let resto = parte;
    while (resto.length > LIMITE) {
      const corte = Math.max(resto.lastIndexOf('\n', LIMITE), resto.lastIndexOf('. ', LIMITE) + 1, resto.lastIndexOf(' ', LIMITE));
      const ponto = corte > LIMITE / 2 ? corte : LIMITE;
      saida.push(resto.slice(0, ponto).trim());
      resto = resto.slice(ponto).trim();
    }
    if (resto) saida.push(resto);
  }
  return saida;
}

export function janelaDaConversa(conversa, agora = Date.now()) {
  const ultima = conversa.ultima_entrada_em;
  if (!ultima) return { aberta: false, ate: null, humanAgentAte: null };
  return { aberta: agora - ultima < DIA, ate: ultima + DIA, humanAgentAte: conversa.canal === 'messenger' ? ultima + 7 * DIA : null };
}

const agentePublico = (a, temToken = () => false) => ({
  id: a.id,
  empresa_id: a.empresa_id || null,
  nome: a.nome,
  cliente: a.cliente,
  numero: a.numero,
  canais: a.canais.map(({ id, nome, tipo, numero }) => ({ id, nome, tipo, numero, temToken: temToken(id) })),
  temPosts: a.posts.ativo,
  temPaginas: a.canais.some((c) => c.tipo === 'messenger'),
  conhecimento: Boolean(a.conhecimento),
  posts: a.posts.ativo ? { horario: a.posts.horario, dias: a.posts.dias, fuso: a.posts.fuso, semSabado: a.posts.semSabado } : null,
});

const trecho = (t, n = 90) => {
  const limpo = String(t || '').replace(/\s+/g, ' ').trim();
  return limpo.length > n ? `${limpo.slice(0, n - 1)}…` : limpo;
};

// Carrossel de imóveis: aceita os elements do Messenger (title, subtitle, image_url, default_action.url, buttons)
// ou o formato do painel. Só links e fotos https; no máximo 10 (o limite do Messenger).
const urlSegura = (u) => {
  const s = String(u || '').trim();
  return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s.slice(0, 600) : null;
};
function normalizarCards(lista) {
  if (!Array.isArray(lista)) return [];
  return lista
    .slice(0, 10)
    .map((e) => ({
      titulo: String(e?.titulo ?? e?.title ?? '').trim().slice(0, 120),
      subtitulo: String(e?.subtitulo ?? e?.subtitle ?? '').trim().slice(0, 240),
      link: urlSegura(e?.link ?? e?.default_action?.url ?? e?.buttons?.find?.((b) => b?.url)?.url),
      foto: urlSegura(e?.foto ?? e?.image_url),
    }))
    .filter((c) => c.titulo || c.link);
}
const textoDosCards = (cards) => `Mandou ${cards.length === 1 ? '1 imóvel' : `${cards.length} imóveis`}: ${cards.map((c) => [c.titulo, c.subtitulo].filter(Boolean).join(' — ')).join('; ')}`.slice(0, 2000);

// Temperatura do lead.
const ROTULO_TEMPERATURA = { QUENTE: 'quente', MORNO: 'morno', FRIO: 'frio' };
const temperaturaValida = (t) => {
  const s = String(t ?? '').trim().toUpperCase();
  return ROTULO_TEMPERATURA[s] ? s : undefined;
};

// Telefone vindo do fluxo: só se parecer telefone.
const telefoneDoFluxo = (t) => {
  const s = String(t ?? '').trim().slice(0, 30);
  return /^[\d\s()+.-]{8,30}$/.test(s) ? s : null;
};

// Equipe Nodus (donos e equipe) entra com senha e código de 6 dígitos. Sem as duas etapas ativas, a sessão só serve para ativar.
const exigeDuasEtapas = (u) => u.papel === 'nodus';
const temDuasEtapas = (u) => exigeDuasEtapas(u) && Boolean(u.totp_ativo_em);
const usuarioPublico = (u) => ({
  id: u.id,
  nome: u.nome,
  email: u.email,
  papel: u.papel,
  dono: !!u.dono,
  totp: temDuasEtapas(u),
  precisa_totp: exigeDuasEtapas(u) && !temDuasEtapas(u),
});
// O que uma sessão da equipe ainda sem duas etapas pode fazer.
const LIVRES_SEM_DUAS_ETAPAS = new Set(['GET /api/eu', 'POST /api/sair', 'POST /api/totp/iniciar', 'POST /api/totp/confirmar']);
const DESAFIO_MS = 5 * 60 * 1000;
const TENTATIVAS_DO_CODIGO = 5;

const SITUACOES = ['implantacao', 'ativa', 'pausada', 'arquivada'];
// Empresa pausada ou arquivada: o agente para de responder (as mensagens continuam chegando).
const empresaParada = (e) => e?.status === 'pausada' || e?.status === 'arquivada';

/** Campos da empresa vindos da tela. Vazio vira null (apaga); o que não veio fica undefined (não muda). */
function camposDaEmpresa(corpo, { criando }) {
  const t = (k, max) => {
    if (corpo[k] === undefined) return undefined;
    const s = String(corpo[k] ?? '').trim().slice(0, max);
    return s || null;
  };
  const c = {
    nome: t('nome', 80),
    razao_social: t('razao_social', 120),
    responsavel: t('responsavel', 80),
    telefone: t('telefone', 30),
    email: t('email', 120),
    endereco: t('endereco', 200),
    cidade: t('cidade', 60),
    uf: t('uf', 3)?.toUpperCase() ?? t('uf', 3),
    cep: t('cep', 9),
    observacoes: t('observacoes', 2000),
  };
  if (criando && !c.nome) throw new ErroHttp(400, 'Falta o nome da empresa.');
  if (!criando && corpo.nome !== undefined && !c.nome) throw new ErroHttp(400, 'O nome da empresa não pode ficar vazio.');
  if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) throw new ErroHttp(400, 'E-mail da empresa inválido.');
  if (c.uf && !/^[A-Z]{2}$/.test(c.uf)) throw new ErroHttp(400, 'UF são duas letras, como MT.');
  if (corpo.cnpj !== undefined) {
    const cnpj = limparCnpj(corpo.cnpj);
    if (cnpj && !cnpjValido(cnpj)) throw new ErroHttp(400, 'CNPJ inválido: confira os números.');
    c.cnpj = cnpj || null;
  }
  if (corpo.segmento !== undefined) c.segmento = Object.hasOwn(SEGMENTOS, corpo.segmento) ? corpo.segmento : 'outro';
  if (corpo.status !== undefined) {
    if (!SITUACOES.includes(corpo.status)) throw new ErroHttp(400, 'Situação inválida.');
    c.status = corpo.status;
  }
  if (corpo.vencimento !== undefined) {
    const d = corpo.vencimento === null || corpo.vencimento === '' ? null : Number(corpo.vencimento);
    if (d !== null && !(Number.isInteger(d) && d >= 1 && d <= 31)) throw new ErroHttp(400, 'Vencimento é um dia do mês, de 1 a 31.');
    c.vencimento = d;
  }
  return c;
}

/** Agente vindo da tela (sem token: token só pelo "Ligar Página"). */
function camposDoAgente(corpo) {
  const c = {};
  if (corpo.nome !== undefined) c.nome = String(corpo.nome || '').trim().slice(0, 60);
  if (corpo.numero !== undefined) c.numero = String(corpo.numero || '').replace(/\D/g, '').slice(0, 20);
  if (corpo.assinatura !== undefined) {
    const v = Number(corpo.assinatura || 0);
    if (!Number.isFinite(v) || v < 0) throw new ErroHttp(400, 'Mensalidade inválida.');
    c.assinatura = Math.round(v * 100) / 100;
  }
  if (corpo.fluxo !== undefined) c.fluxo = String(corpo.fluxo || '').trim();
  if (corpo.conhecimento !== undefined) c.conhecimento = corpo.conhecimento === true;
  if (corpo.canais !== undefined) {
    if (!Array.isArray(corpo.canais) || corpo.canais.length > 20) throw new ErroHttp(400, 'Canais inválidos.');
    c.canais = corpo.canais.map((x) => ({
      tipo: x?.tipo,
      id: String(x?.id ?? '').trim().slice(0, 64),
      nome: String(x?.nome ?? '').trim().slice(0, 60),
      numero: String(x?.numero ?? '').replace(/\D/g, '').slice(0, 20),
      creci: String(x?.creci ?? '').trim().slice(0, 30),
    }));
  }
  return c;
}

const CATEGORIAS = { problema: 'Problema no agente', alteracao: 'Pedido de alteração', duvida: 'Dúvida', financeiro: 'Financeiro' };
const STATUS = ['aberto', 'andamento', 'resolvido'];

export function criarApp({ config, repo, meta, posts, agendador, atualizacoes, registro = null, evento = () => {}, fetchImpl = fetch }) {
  // Com registro (servidor de verdade), o Map é o do registro e muda na hora quando um dono cadastra um agente.
  const agentes = registro ? registro.mapa : new Map(config.agentes.map((a) => [a.id, a]));
  const cachePostsDaPagina = new Map();
  const temToken = (id) => Boolean(meta.temToken?.(id));
  const nomeDoContato = (c) => c.contato_nome || (c.canal === 'whatsapp' ? `+${c.contato_id}` : 'um contato');
  const nomeDoAgente = (id) => agentes.get(id)?.nome || 'O agente';
  const limitador = criarLimitador();
  const ouvintes = new Set();
  const cofre = criarCofre(config.segredoChave || null);
  // Senha certa de quem tem duas etapas: espera o código por 5 minutos (só na memória).
  const desafios = new Map(); // hash do desafio -> { usuario_id, manter, expira, tentativas }

  // ---------- Presença: quem está vendo ou digitando em cada conversa (só na memória) ----------
  const VENDO_MS = 45_000;
  const DIGITANDO_MS = 8_000;
  const presencas = new Map(); // conversa_id -> { agente_id, pessoas: Map(usuario_id -> { nome, ate, digitandoAte }), enviado }
  function pessoasNaConversa(id, agora = Date.now()) {
    const p = presencas.get(Number(id));
    if (!p) return [];
    return [...p.pessoas.entries()]
      .filter(([, x]) => x.ate > agora)
      .map(([uid, x]) => ({ id: uid, nome: x.nome, digitando: x.digitandoAte > agora }));
  }
  function anunciarPresenca(id, agora = Date.now()) {
    const p = presencas.get(id);
    if (!p) return;
    const pessoas = pessoasNaConversa(id, agora);
    const json = JSON.stringify(pessoas);
    if (json !== p.enviado) {
      p.enviado = json;
      avisar('presenca', { agente_id: p.agente_id, conversa_id: id, pessoas });
    }
    if (!pessoas.length) presencas.delete(id);
  }
  function marcarPresenca(conversa, usuario, { vendo, digitando }) {
    const agora = Date.now();
    let p = presencas.get(conversa.id);
    if (vendo) {
      if (!p) presencas.set(conversa.id, (p = { agente_id: conversa.agente_id, pessoas: new Map(), enviado: '[]' }));
      p.pessoas.set(usuario.id, { nome: usuario.nome, ate: agora + VENDO_MS, digitandoAte: digitando ? agora + DIGITANDO_MS : 0 });
    } else {
      p?.pessoas.delete(usuario.id);
    }
    anunciarPresenca(conversa.id, agora);
  }
  const presencaTimer = setInterval(() => {
    const agora = Date.now();
    for (const id of [...presencas.keys()]) anunciarPresenca(id, agora);
  }, 3_000);
  presencaTimer.unref?.();

  function conhecimentoDe(agente) {
    const salvo = repo.ajuste(`conhecimento:${agente.id}`, null);
    const valores = limparConhecimento(salvo?.valores || {});
    return { valores, atualizado_em: salvo?.atualizado_em || null, atualizado_por: salvo?.atualizado_por || null, texto: textoDoConhecimento(agente.cliente, valores) };
  }

  // Aviso com agente vai para quem vê esse agente; aviso sem agente (eventos do sistema, como a trilha de
  // acessos) vai só para a equipe Nodus.
  function avisar(evento, dados = {}) {
    const linha = `event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`;
    for (const o of ouvintes) if (dados.agente_id ? o.agentes.has(dados.agente_id) : o.equipe) o.res.write(linha);
  }

  const pingTimer = setInterval(() => {
    for (const o of ouvintes) o.res.write(': ping\n\n');
  }, 25_000);
  pingTimer.unref?.();

  // ---------- Acesso ----------
  function agentesDe(usuario) {
    if (usuario.papel === 'nodus') return [...agentes.keys()];
    return repo.agentesDoUsuario(usuario.id).filter((id) => agentes.has(id));
  }

  function exigirAgente(usuario, agente_id) {
    const agente = agentes.get(String(agente_id || ''));
    if (!agente || !usuario.agentes.includes(agente.id)) throw new ErroHttp(404, 'Agente não encontrado.');
    return agente;
  }

  function exigirNodus(usuario) {
    if (usuario.papel !== 'nodus') throw new ErroHttp(403, 'Só a equipe Nodus pode ver isto.');
  }

  function exigirDono(usuario) {
    if (!usuario.dono) throw new ErroHttp(403, 'Só os donos da Nodus veem e mexem nas empresas.');
  }

  function exigirEmpresa(id) {
    const e = repo.empresa(id);
    if (!e) throw new ErroHttp(404, 'Empresa não encontrada.');
    return e;
  }

  function exigirRegistro() {
    if (!registro) throw new ErroHttp(503, 'O cadastro de agentes está desligado neste servidor.');
    return registro;
  }

  const agentesDaEmpresa = (id) => [...agentes.values()].filter((a) => a.empresa_id === id);
  const cambioAtual = () => atualizacoes?.cambio() || { dolar: config.custos.dolar, iof: config.custos.iof, fonte: 'valor fixo do .env', em: null };

  const agenteDaFicha = (a) => ({
    ...agentePublico(a, temToken),
    assinatura: a.assinatura,
    fluxo: a.fluxo || '',
    canais: a.canais.map(({ id, nome, tipo, numero, creci }) => ({ id, nome, tipo, numero, creci, temToken: temToken(id) })),
  });

  function implantacao(e, lista, acessos) {
    return [
      { chave: 'dados', rotulo: 'Dados da empresa e CNPJ', feito: Boolean(e.cnpj && e.responsavel) },
      { chave: 'agente', rotulo: 'Agente cadastrado', feito: lista.length > 0 },
      { chave: 'fluxo', rotulo: 'Fluxo do n8n ligado', feito: lista.length > 0 && lista.every((a) => a.fluxo) },
      { chave: 'pagina', rotulo: 'Canal com token no painel', feito: lista.some((a) => a.canais.some((c) => temToken(c.id))) },
      { chave: 'acesso', rotulo: 'Acesso do cliente criado', feito: acessos.length > 0 },
      { chave: 'conversa', rotulo: 'Primeira conversa recebida', feito: repo.contarConversasDosAgentes(lista.map((a) => a.id)) > 0 },
    ];
  }

  // Soma as linhas por agente em uma linha por empresa (agente sem empresa fica em "Sem empresa").
  function porEmpresa(linhasPorAgente, lista) {
    const doAgente = new Map(lista.map((a) => [a.id, a.empresa_id || '']));
    const grupos = new Map();
    for (const l of linhasPorAgente) {
      const id = doAgente.get(l.id) || '';
      if (!grupos.has(id)) {
        const e = id ? repo.empresa(id) : null;
        grupos.set(id, {
          id,
          nome: e?.nome || 'Sem empresa',
          segmento: e?.segmento || 'outro',
          status: e?.status || 'ativa',
          tem_logo: Boolean(e?.logo),
          atualizado_em: e?.atualizado_em || null,
          agentes: [],
          assinatura: 0,
          ia: 0,
          sobra: 0,
          conversas: 0,
          posts: 0,
        });
      }
      const g = grupos.get(id);
      g.agentes.push(l.id);
      g.assinatura += l.assinatura;
      g.ia += l.ia;
      g.sobra += l.sobra;
      g.conversas += l.conversas;
      g.posts += l.posts;
    }
    return [...grupos.values()].sort((a, b) => b.assinatura - a.assinatura || a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  const empresaBase = (e) => ({ ...e, logo: undefined, tem_logo: Boolean(e.logo), cnpj_formatado: e.cnpj ? formatarCnpj(e.cnpj) : '', segmento_nome: SEGMENTOS[e.segmento] || SEGMENTOS.outro });

  function mesDaEmpresa(lista) {
    if (!lista.length) return null;
    const r = resumoDoMes({ repo, config, agentes: lista, totalDeAgentes: agentes.size, cambio: cambioAtual(), custoReal: null });
    return { ia: r.assinatura.ia, sobra: r.assinatura.sobra, conversas: r.conversas.quantidade };
  }

  function resumoDaEmpresa(e) {
    const lista = agentesDaEmpresa(e.id);
    const acessos = repo.usuariosDaEmpresa(e.id);
    const passos = implantacao(e, lista, acessos);
    return {
      ...empresaBase(e),
      agentes: lista.map((a) => ({ id: a.id, nome: a.nome })),
      canais: lista.reduce((n, a) => n + a.canais.length, 0),
      acessos: acessos.length,
      ultimo_acesso: acessos.reduce((m, u) => Math.max(m, u.ultimo_acesso || 0), 0) || null,
      mensalidade: lista.reduce((n, a) => n + a.assinatura, 0),
      mes: mesDaEmpresa(lista),
      fila: repo.filaDosAgentes(lista.map((a) => a.id)),
      implantacao: { feitos: passos.filter((p) => p.feito).length, total: passos.length },
    };
  }

  function fichaDaEmpresa(e) {
    const lista = agentesDaEmpresa(e.id);
    const acessos = repo.usuariosDaEmpresa(e.id).map((u) => ({ ...u, agentes: repo.agentesDoUsuario(u.id) }));
    return {
      empresa: { ...empresaBase(e), mensalidade: lista.reduce((n, a) => n + a.assinatura, 0) },
      agentes: lista.map(agenteDaFicha),
      acessos,
      documentos: repo.documentos(e.id),
      implantacao: implantacao(e, lista, acessos),
      mes: mesDaEmpresa(lista),
    };
  }

  function idLivre(base, existe) {
    let id = base;
    for (let n = 2; existe(id); n++) id = `${base}-${n}`;
    return id;
  }

  /** Grava o agente pelo registro; erro de validação (canal repetido, link do fluxo) vira 400. */
  function gravarAgente(dados, empresa_id) {
    try {
      return exigirRegistro().salvarAgente(dados, empresa_id);
    } catch (e) {
      if (e instanceof ErroHttp) throw e;
      throw new ErroHttp(400, e.message);
    }
  }

  function pastaDaEmpresa(id) {
    if (!config.arquivosDir) throw new ErroHttp(503, 'Pasta de arquivos não configurada neste servidor.');
    const pasta = path.join(config.arquivosDir, id);
    fs.mkdirSync(pasta, { recursive: true });
    return pasta;
  }
  const nomeNovo = (prefixo, ext) => `${prefixo}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  const apagarArquivo = (pasta, nome) => fs.rmSync(path.join(pasta, path.basename(nome)), { force: true });

  // Rotas que recebem o arquivo cru no corpo (não JSON), com limite próprio.
  const rotasDeArquivo = {
    'POST /api/empresas/:id/logo': {
      limite: 2 * MB,
      fn: async ({ usuario, params, bytes }) => {
        exigirDono(usuario);
        const e = exigirEmpresa(params.id);
        const tipo = tipoDoArquivo(bytes);
        if (!tipo || tipo.mime === 'application/pdf') throw new ErroHttp(400, 'A logo precisa ser uma imagem PNG, JPG ou WebP.');
        const pasta = pastaDaEmpresa(e.id);
        const nome = nomeNovo('logo', tipo.ext);
        fs.writeFileSync(path.join(pasta, nome), bytes);
        if (e.logo) apagarArquivo(pasta, e.logo);
        repo.atualizarEmpresa(e.id, { logo: nome });
        return fichaDaEmpresa(repo.empresa(e.id));
      },
    },
    'POST /api/empresas/:id/documentos': {
      limite: 15 * MB,
      fn: async ({ usuario, params, bytes, url }) => {
        exigirDono(usuario);
        const e = exigirEmpresa(params.id);
        const tipoArq = tipoDoArquivo(bytes);
        if (!tipoArq || tipoArq.mime === 'image/webp') throw new ErroHttp(400, 'O documento precisa ser PDF, JPG ou PNG.');
        const tipo = Object.hasOwn(TIPOS_DE_DOCUMENTO, url.searchParams.get('tipo')) ? url.searchParams.get('tipo') : 'outro';
        const nome = String(url.searchParams.get('nome') || TIPOS_DE_DOCUMENTO[tipo]).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 120) || TIPOS_DE_DOCUMENTO[tipo];
        const arquivo = nomeNovo('doc', tipoArq.ext);
        fs.writeFileSync(path.join(pastaDaEmpresa(e.id), arquivo), bytes);
        const id = repo.criarDocumento({ empresa_id: e.id, nome, tipo, mime: tipoArq.mime, tamanho: bytes.length, arquivo, usuario_id: usuario.id });
        evento({ tipo: 'sistema', texto: `${usuario.nome} guardou "${nome}" na empresa ${e.nome}.` });
        return { documento: repo.documentos(e.id).find((d) => d.id === id) };
      },
    },
  };

  function exigirDocumento(empresa, id) {
    const d = repo.documento(id);
    if (!d || d.empresa_id !== empresa.id) throw new ErroHttp(404, 'Documento não encontrado.');
    return d;
  }

  async function lerBytes(req, limite) {
    const partes = [];
    let tamanho = 0;
    for await (const parte of req) {
      tamanho += parte.length;
      if (tamanho > limite) throw new ErroHttp(413, `Arquivo grande demais: o limite é ${Math.round(limite / MB)} MB.`);
      partes.push(parte);
    }
    if (!tamanho) throw new ErroHttp(400, 'Arquivo vazio.');
    return Buffer.concat(partes);
  }

  function enviarArquivo(req, res, r) {
    let tamanho;
    try {
      tamanho = fs.statSync(r.caminho).size;
    } catch {
      return json(res, 404, { erro: 'O arquivo não está mais no servidor.' });
    }
    res.writeHead(200, {
      'content-type': r.mime,
      'content-length': tamanho,
      'content-disposition': `${r.baixar ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(r.nome)}`,
      'cache-control': 'private, no-store',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(r.caminho).pipe(res);
  }

  // Contas de dono (Arthur e Keni): ninguém mexe pelo painel, nem outro dono. Só a própria pessoa troca a senha.
  function exigirPodeMexer(usuario, alvo, papelNovo) {
    if (alvo?.dono) throw new ErroHttp(403, 'Conta de dono da Nodus: só a própria pessoa troca a senha, em Conta. Nada mais muda por aqui.');
    const mexeNaEquipe = alvo?.papel === 'nodus' || papelNovo === 'nodus';
    if (mexeNaEquipe && !usuario.dono) throw new ErroHttp(403, 'Só os donos da Nodus criam ou mudam acessos da equipe.');
  }

  const lado = (usuario) => (usuario.papel === 'nodus' ? 'nodus' : 'cliente');

  function exigirChamado(usuario, id) {
    const c = repo.chamado(id);
    if (!c || !usuario.agentes.includes(c.agente_id)) throw new ErroHttp(404, 'Chamado não encontrado.');
    return c;
  }

  function chamadoCompleto(c, usuario) {
    const a = agentes.get(c.agente_id);
    return {
      ...c,
      agente_nome: a?.nome || c.agente_id,
      cliente: a?.cliente || '',
      numero: a?.numero || '',
      categoria_nome: CATEGORIAS[c.categoria],
      novo: lado(usuario) === 'nodus' ? c.novo_para_nodus : c.novo_para_cliente,
    };
  }

  /** Avisa a equipe (ex.: um webhook do n8n que manda no WhatsApp) quando o cliente abre ou responde um chamado. */
  function avisarEquipe(tipo, chamado, texto, autor) {
    if (!config.avisoChamadosUrl) return;
    const a = agentes.get(chamado.agente_id);
    const corpo = {
      tipo,
      chamado: { id: chamado.id, assunto: chamado.assunto, categoria: CATEGORIAS[chamado.categoria], urgente: !!chamado.urgente, status: chamado.status },
      agente: a?.nome,
      cliente: a?.cliente,
      autor,
      texto: String(texto).slice(0, 1000),
      link: `${config.painelUrl}#chamados/${chamado.id}`,
    };
    Promise.resolve()
      .then(() => fetchImpl(config.avisoChamadosUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(8000) }))
      .catch((e) => console.error(`[chamados] aviso não foi: ${e.message}`));
  }

  function exigirConversa(usuario, id) {
    const c = repo.conversaPorId(id);
    if (!c || !usuario.agentes.includes(c.agente_id)) throw new ErroHttp(404, 'Conversa não encontrada.');
    return c;
  }

  const acessoEncerrado = (u) => u.papel === 'cliente' && Boolean(u.empresa_id) && repo.empresa(u.empresa_id)?.status === 'arquivada';

  function criarSessaoDe(u, manter, { duasEtapas = false } = {}) {
    const token = novoToken();
    const expira_em = Date.now() + (manter ? DURACAO_LONGA : DURACAO_CURTA);
    repo.criarSessao(hashToken(token), u.id, expira_em, { duasEtapas });
    return { token, expira_em, usuario: usuarioPublico(u) };
  }

  /** Código de 6 dígitos do app (uma vez cada) ou código de recuperação (uma vez cada). null se não vale. */
  function conferirSegundaEtapa(u, codigo) {
    const digitado = String(codigo ?? '').trim();
    if (/^[\d\s]+$/.test(digitado)) {
      const passo = conferirCodigo(cofre.abrir(u.totp_segredo, `totp:${u.id}`), digitado, { ultimoPasso: u.totp_ultimo_passo ?? -1 });
      return passo !== null && repo.marcarPassoTotp(u.id, passo) ? {} : null;
    }
    const restantes = repo.usarCodigoRecuperacao(u.id, hashRecuperacao(digitado));
    if (restantes === null) return null;
    evento({ tipo: 'sistema', nivel: 'aviso', texto: `${u.nome} entrou com um código de recuperação (restam ${restantes}).${restantes <= 2 ? ' Peça a um dono para zerar as duas etapas e ative de novo, para ganhar códigos novos.' : ''}` });
    return { restantes };
  }

  /** Senha atual na própria sessão. Erro conta no limitador do login (IP e e-mail) e avisa a equipe no limite. */
  function exigirSenhaAtual(usuario, senha, ip) {
    const chaveEmail = `email:${usuario.email}`;
    if (limitador.bloqueado(`ip:${ip}`) || limitador.bloqueado(chaveEmail)) throw new ErroHttp(429, 'Muitas tentativas. Espere 15 minutos.');
    if (senhaConfere(String(senha || ''), repo.usuarioPorId(usuario.id)?.senha_hash)) return;
    limitador.falhou(`ip:${ip}`);
    const falhas = limitador.falhou(chaveEmail);
    if (falhas === limitador.maximo) {
      evento({ tipo: 'sistema', nivel: 'aviso', texto: `Login de ${usuario.email} bloqueado por 15 minutos: ${falhas} senhas erradas seguidas (último IP ${ip.slice(0, 64) || 'desconhecido'}), na ativação das duas etapas.` });
    }
    throw new ErroHttp(400, senha ? 'A senha atual não confere.' : 'Confirme sua senha para ativar.');
  }

  function usuarioDaSessao(req) {
    const token = lerBearer(req.headers.authorization);
    if (!token) return null;
    const sessao = repo.sessao(hashToken(token));
    if (!sessao) return null;
    const u = repo.usuarioPorId(sessao.usuario_id);
    if (!u || acessoEncerrado(u)) return null;
    // Duas etapas ativas e sessão que não passou pelo código: não vale (e sai do banco).
    if (temDuasEtapas(u) && !sessao.duas_etapas) {
      repo.apagarSessao(sessao.token_hash);
      return null;
    }
    let lista = agentesDe(u);
    let empresa_id = u.papel === 'cliente' ? u.empresa_id || null : null;
    // Defesa extra: um acesso de cliente nunca vê agente de outra empresa, nem se o cadastro errar.
    if (u.papel === 'cliente' && u.empresa_id) {
      lista = lista.filter((id) => {
        const dona = agentes.get(id)?.empresa_id;
        return !dona || dona === u.empresa_id;
      });
    }
    // A equipe Nodus trabalha "dentro" de uma empresa mandando o cabeçalho x-empresa: só os agentes dela.
    const escopo = String(req.headers['x-empresa'] || '').trim().slice(0, 60);
    if (escopo && u.papel === 'nodus') {
      empresa_id = escopo;
      lista = lista.filter((id) => agentes.get(id)?.empresa_id === escopo);
    }
    return { ...usuarioPublico(u), totp_ativo_em: u.totp_ativo_em, agentes: lista, empresa_id, tokenHash: hashToken(token) };
  }

  function conversaCompleta(c, agora = Date.now()) {
    const canal = meta.dadosDoCanal(c.pagina_id);
    const a = agentes.get(c.agente_id);
    return {
      ...c,
      pagina_nome: canal?.nome || c.pagina_id,
      agente_nome: a?.nome || c.agente_id,
      cliente: a?.cliente || '',
      numero: canal?.numero || a?.numero || '',
      janela: janelaDaConversa(c, agora),
      // No WhatsApp o id do contato é o telefone.
      telefone: c.telefone || (c.canal === 'whatsapp' ? c.contato_id : null),
      lead_manual: Boolean(c.lead_manual),
      // Fila "Precisa de humano": a equipe assumiu ("Eu respondo") ou o fluxo passou o cliente ao corretor.
      precisa_humano: !c.agente_ativo || Boolean(c.humano_em),
      // Aguardando resposta humana: passado para a equipe e ninguém respondeu, ou a equipe assumiu e o cliente escreveu por último.
      esperando: Boolean(c.humano_em) || (!c.agente_ativo && Boolean(c.ultima_entrada_em) && c.ultima_entrada_em >= (c.ultima_em || 0)),
      pessoas: pessoasNaConversa(c.id, agora),
    };
  }

  async function nomearSePreciso(conversa) {
    if (conversa.contato_nome || conversa.canal !== 'messenger') return;
    try {
      const nome = await meta.nomeDoContato({ pagina_id: conversa.pagina_id, contato_id: conversa.contato_id });
      if (nome) {
        repo.nomearConversa(conversa.id, nome);
        avisar('conversa', { agente_id: conversa.agente_id, id: conversa.id });
      }
    } catch {
      // Sem permissão para ler o nome: a conversa aparece pelo código do contato.
    }
  }

  function registrarUsoDaConversa(conversa, modelo, usage) {
    if (!usage) return null;
    const custo = custoUsd(modelo, usage);
    repo.registrarUso({ agente_id: conversa.agente_id, tipo: 'conversa', conversa_id: conversa.id, modelo: modelo || null, ...lerUso(usage), custo_usd: custo });
    return custo;
  }

  function conversaDoN8n(corpo) {
    if (corpo.conversa_id) {
      const c = repo.conversaPorId(corpo.conversa_id);
      if (!c) throw new ErroHttp(404, 'Conversa não encontrada.');
      return c;
    }
    const pagina_id = texto(corpo.pagina_id, 'pagina_id', { max: 64 });
    const agente_id = meta.agenteDoCanal(pagina_id);
    if (!agente_id) throw new ErroHttp(400, `O canal ${pagina_id} não está em nenhum agente do agentes.json.`);
    const canal = meta.dadosDoCanal(pagina_id).tipo;
    return repo.conversa({
      agente_id,
      canal,
      pagina_id,
      contato_id: texto(corpo.contato_id, 'contato_id', { max: 128 }),
      contato_nome: texto(corpo.contato_nome, 'contato_nome', { max: 120, obrigatorio: false }),
    });
  }

  // ---------- Rotas do n8n (cabeçalho x-api-key) ----------
  const n8n = {
    'POST /api/n8n/mensagem-recebida': async ({ corpo }) => {
      const agora = Date.now();
      let conversa = conversaDoN8n(corpo);
      const mensagem = texto(corpo.texto, 'texto');
      // A equipe assumiu e sumiu por mais de PAUSA_HORAS? O agente volta a responder.
      if (!conversa.agente_ativo && config.pausaHoras > 0 && conversa.pausado_em && agora - conversa.pausado_em > config.pausaHoras * HORA) {
        conversa = repo.definirAgente(conversa.id, true, agora);
        evento({ agente_id: conversa.agente_id, tipo: 'pausa', conversa_id: conversa.id, texto: `${nomeDoAgente(conversa.agente_id)} voltou a atender ${nomeDoContato(conversa)} sozinho: ${config.pausaHoras} h sem resposta da equipe.` });
      }
      const id = repo.registrarMensagem({ conversa_id: conversa.id, autor: 'cliente', texto: mensagem, mid: corpo.mid || null }, agora);
      if (id === null) return { conversa_id: conversa.id, duplicada: true, agente_deve_responder: false, historico: [] };
      avisar('conversa', { agente_id: conversa.agente_id, id: conversa.id });
      evento({ agente_id: conversa.agente_id, tipo: 'mensagem', conversa_id: conversa.id, texto: `${nomeDoContato(conversa)} escreveu: "${trecho(mensagem)}"` });
      if (!conversa.agente_ativo) {
        evento({ agente_id: conversa.agente_id, tipo: 'silencio', conversa_id: conversa.id, texto: `${nomeDoAgente(conversa.agente_id)} não respondeu ${nomeDoContato(conversa)}: a equipe está atendendo.` });
      }
      nomearSePreciso(conversa);
      const empresa = repo.empresa(agentes.get(conversa.agente_id)?.empresa_id || '');
      const parada = empresaParada(empresa);
      if (parada && conversa.agente_ativo) {
        evento({ agente_id: conversa.agente_id, tipo: 'silencio', conversa_id: conversa.id, texto: `${nomeDoAgente(conversa.agente_id)} não respondeu ${nomeDoContato(conversa)}: a empresa está ${empresa.status} no painel.` });
      }
      return {
        conversa_id: conversa.id,
        agente_id: conversa.agente_id,
        // Sem nome: o fluxo busca o nome do perfil (com o token da Página, que fica no n8n) e manda em /api/n8n/contato.
        contato_nome: conversa.contato_nome || null,
        duplicada: false,
        agente_deve_responder: conversa.agente_ativo && !parada,
        historico: historicoParaClaude(repo.mensagens(conversa.id, 40)),
        // Dados da empresa editados pelo cliente no painel: o fluxo põe isto no prompt do agente.
        conhecimento: conhecimentoDe(agentes.get(conversa.agente_id)).texto,
      };
    },

    // O painel envia a resposta do agente pela Meta e grava tudo. Se a equipe assumiu enquanto o Claude pensava, não envia.
    'POST /api/n8n/responder': async ({ corpo }) => {
      const conversa = conversaDoN8n(corpo);
      const resposta = texto(corpo.texto, 'texto', { max: 6000 });
      const custo = registrarUsoDaConversa(conversa, corpo.modelo, corpo.uso);
      const quem = nomeDoAgente(conversa.agente_id);
      if (!conversa.agente_ativo) {
        evento({ agente_id: conversa.agente_id, tipo: 'silencio', conversa_id: conversa.id, custo_usd: custo, texto: `${quem} ia responder ${nomeDoContato(conversa)}, mas a equipe assumiu a conversa antes. Não foi enviado.` });
        return { enviado: false, motivo: 'A equipe assumiu esta conversa.', conversa_id: conversa.id };
      }
      if (!janelaDaConversa(conversa).aberta) {
        evento({ agente_id: conversa.agente_id, tipo: 'erro', nivel: 'aviso', conversa_id: conversa.id, texto: `${quem} não pôde responder ${nomeDoContato(conversa)}: passaram 24 h da última mensagem dele.` });
        return { enviado: false, motivo: 'Fora da janela de 24 horas.', conversa_id: conversa.id };
      }
      const mids = [];
      try {
        for (const parte of dividirResposta(resposta, corpo.dividir !== false)) {
          const r = await meta.enviarMensagem({ pagina_id: conversa.pagina_id, contato_id: conversa.contato_id, texto: parte });
          repo.registrarMensagem({ conversa_id: conversa.id, autor: 'agente', texto: parte, mid: r.mid });
          mids.push(r.mid);
        }
      } catch (e) {
        evento({ agente_id: conversa.agente_id, tipo: 'erro', nivel: 'erro', conversa_id: conversa.id, texto: `A resposta de ${quem} para ${nomeDoContato(conversa)} não saiu: ${e.message}` });
        throw e;
      }
      avisar('conversa', { agente_id: conversa.agente_id, id: conversa.id });
      evento({ agente_id: conversa.agente_id, tipo: 'resposta', conversa_id: conversa.id, custo_usd: custo, texto: `${quem} respondeu ${nomeDoContato(conversa)}: "${trecho(resposta)}"` });
      return { enviado: true, mids, conversa_id: conversa.id };
    },

    // Para fluxos que já enviam a resposta sozinhos: só registra no painel.
    // cards: o carrossel de imóveis que foi ao Messenger (elements do template generic, ou { titulo, subtitulo, link, foto }).
    'POST /api/n8n/resposta-enviada': async ({ corpo }) => {
      const conversa = conversaDoN8n(corpo);
      const cards = normalizarCards(corpo.cards);
      const resposta = cards.length && !corpo.texto ? textoDosCards(cards) : texto(corpo.texto, 'texto');
      const erro = corpo.erro ? String(typeof corpo.erro === 'string' ? corpo.erro : corpo.erro.message || JSON.stringify(corpo.erro)).slice(0, 300) : null;
      repo.registrarMensagem({ conversa_id: conversa.id, autor: 'agente', texto: resposta, mid: corpo.mid || null, erro, anexos: cards.length ? { cards } : null });
      const custo = registrarUsoDaConversa(conversa, corpo.modelo, corpo.uso);
      avisar('conversa', { agente_id: conversa.agente_id, id: conversa.id });
      const quem = nomeDoAgente(conversa.agente_id);
      const contato = nomeDoContato(conversa);
      evento({
        agente_id: conversa.agente_id,
        tipo: erro ? 'erro' : 'resposta',
        nivel: erro ? 'erro' : 'info',
        conversa_id: conversa.id,
        custo_usd: custo,
        texto: erro
          ? `${quem} não conseguiu mandar ${cards.length ? 'os imóveis' : 'a resposta'} para ${contato}: ${erro}`
          : cards.length
            ? `${quem} mandou ${cards.length === 1 ? '1 imóvel' : `${cards.length} imóveis`} para ${contato}: ${trecho(cards.map((c) => c.titulo).join('; '))}`
            : `${quem} respondeu ${contato}: "${trecho(resposta)}"`,
      });
      return { ok: true, conversa_id: conversa.id };
    },

    // Alguém respondeu pela caixa de entrada da Meta (Business Suite): aparece aqui e o agente pausa.
    'POST /api/n8n/eco': async ({ corpo }) => {
      const conversa = conversaDoN8n(corpo);
      const id = repo.registrarMensagem({ conversa_id: conversa.id, autor: 'equipe', texto: texto(corpo.texto, 'texto'), mid: corpo.mid || null });
      if (id !== null) {
        avisar('conversa', { agente_id: conversa.agente_id, id: conversa.id });
        evento({ agente_id: conversa.agente_id, tipo: 'equipe', conversa_id: conversa.id, texto: `A equipe respondeu ${nomeDoContato(conversa)} pelo app da Meta. ${nomeDoAgente(conversa.agente_id)} pausou nessa conversa.` });
      }
      return { ok: true, conversa_id: conversa.id };
    },

    // O fluxo do n8n conta o que fez: visita agendada, resumo enviado no WhatsApp, etc.
    // Com contato_id (o psid no Messenger) ou conversa_id, visita e resumo põem a conversa na fila "Precisa de humano".
    'POST /api/n8n/evento': async ({ corpo }) => {
      const canal = corpo.pagina_id ? meta.dadosDoCanal(String(corpo.pagina_id)) : null;
      let conversa = corpo.conversa_id ? repo.conversaPorId(corpo.conversa_id) : null;
      if (!conversa && canal && corpo.contato_id) conversa = repo.acharConversa({ canal: canal.tipo, pagina_id: corpo.pagina_id, contato_id: String(corpo.contato_id).slice(0, 128) });
      const agente_id = corpo.agente_id || conversa?.agente_id || meta.agenteDoCanal(corpo.pagina_id);
      if (!agente_id || !agentes.has(agente_id)) throw new ErroHttp(400, 'Diga de qual agente é o evento (agente_id, pagina_id ou conversa_id).');
      const tipo = ['visita', 'resumo', 'erro', 'outro'].includes(corpo.tipo) ? corpo.tipo : 'outro';
      const mensagem = texto(corpo.texto, 'texto', { max: 600 });
      if (conversa && (tipo === 'visita' || tipo === 'resumo')) {
        repo.marcarHumano(conversa.id);
        // resumo: o resumo completo que o fluxo mandou ao corretor (se vier); senão, o texto do evento.
        const nome = texto(corpo.nome, 'nome', { max: 120, obrigatorio: false });
        repo.dadosDoFluxo(conversa.id, {
          resumo: texto(corpo.resumo, 'resumo', { max: 1500, obrigatorio: false }) || mensagem,
          telefone: telefoneDoFluxo(corpo.telefone),
          contato_nome: nome && nome !== '-' ? nome : null,
        });
        avisar('conversa', { agente_id: conversa.agente_id, id: conversa.id });
      }
      evento({ agente_id, tipo, nivel: tipo === 'erro' ? 'erro' : 'info', conversa_id: conversa?.id || null, texto: mensagem });
      return { ok: true, conversa_id: conversa?.id || null };
    },

    // Leitura do lead (Quente, Morno, Frio). Vem de um passo separado do fluxo, que lê a conversa com o Haiku;
    // a resposta do agente ao cliente não muda. Veja n8n/classificar-lead.md.
    'POST /api/n8n/lead': async ({ corpo }) => {
      const canal = corpo.pagina_id ? meta.dadosDoCanal(String(corpo.pagina_id)) : null;
      let conversa = corpo.conversa_id ? repo.conversaPorId(corpo.conversa_id) : null;
      if (!conversa && canal && corpo.contato_id) conversa = repo.acharConversa({ canal: canal.tipo, pagina_id: corpo.pagina_id, contato_id: String(corpo.contato_id).slice(0, 128) });
      if (!conversa) throw new ErroHttp(404, 'Conversa não encontrada (mande conversa_id, ou pagina_id e contato_id).');
      const temperatura = temperaturaValida(corpo.temperatura);
      if (!temperatura) throw new ErroHttp(400, 'Temperatura deve ser QUENTE, MORNO ou FRIO.');
      const campo = (k, max) => {
        const t = texto(corpo[k], k, { max, obrigatorio: false });
        return t && !/^(null|-|n\/?a|nenhum)$/i.test(t) ? t : null;
      };
      const r = repo.leadDoFluxo(conversa.id, { temperatura, motivo: campo('motivo', 160), orcamento: campo('orcamento', 120), interesse: campo('interesse', 300) });
      repo.dadosDoFluxo(conversa.id, { telefone: telefoneDoFluxo(corpo.telefone) });
      // Custo da leitura (Haiku) entra como custo da conversa, com o nome do modelo.
      registrarUsoDaConversa(conversa, corpo.modelo, corpo.uso);
      avisar('conversa', { agente_id: conversa.agente_id, id: conversa.id });
      if (r.virouQuente) {
        evento({ agente_id: conversa.agente_id, tipo: 'lead', nivel: 'info', conversa_id: conversa.id, texto: `Lead quente: ${nomeDoContato(conversa)}${r.conversa.lead_motivo ? ` (${r.conversa.lead_motivo})` : ''}.` });
      }
      return { ok: true, conversa_id: conversa.id, temperatura: r.conversa.lead_temperatura, manual: Boolean(r.conversa.lead_manual), virou_quente: r.virouQuente };
    },

    // O fluxo descobriu dados do cliente (nome, telefone, resumo do interesse): vão para o painel lateral.
    'POST /api/n8n/contato': async ({ corpo }) => {
      const canal = corpo.pagina_id ? meta.dadosDoCanal(String(corpo.pagina_id)) : null;
      let conversa = corpo.conversa_id ? repo.conversaPorId(corpo.conversa_id) : null;
      if (!conversa && canal && corpo.contato_id) conversa = repo.acharConversa({ canal: canal.tipo, pagina_id: corpo.pagina_id, contato_id: String(corpo.contato_id).slice(0, 128) });
      if (!conversa) throw new ErroHttp(404, 'Conversa não encontrada (mande conversa_id, ou pagina_id e contato_id).');
      repo.dadosDoFluxo(conversa.id, {
        contato_nome: texto(corpo.nome, 'nome', { max: 120, obrigatorio: false }),
        telefone: telefoneDoFluxo(corpo.telefone),
        resumo: texto(corpo.resumo, 'resumo', { max: 1500, obrigatorio: false }),
      });
      avisar('conversa', { agente_id: conversa.agente_id, id: conversa.id });
      return { ok: true, conversa_id: conversa.id };
    },

    // Para fluxos que preferem buscar os dados da empresa à parte (?agente_id= ou ?pagina_id=).
    'GET /api/n8n/conhecimento': async ({ url }) => {
      const id = url.searchParams.get('agente_id') || meta.agenteDoCanal(url.searchParams.get('pagina_id'));
      const agente = agentes.get(id || '');
      if (!agente) throw new ErroHttp(404, 'Agente não encontrado (mande agente_id ou pagina_id).');
      const k = conhecimentoDe(agente);
      return { agente_id: agente.id, texto: k.texto, valores: k.valores, atualizado_em: k.atualizado_em };
    },

    // O fluxo de posts do n8n conta o que publicou (ou o erro). Aparece em Posts e em Eventos.
    'POST /api/n8n/post': async ({ corpo }) => {
      const pagina_id = texto(corpo.pagina_id, 'pagina_id', { max: 64 });
      const agente_id = meta.agenteDoCanal(pagina_id);
      if (!agente_id || !agentes.has(agente_id)) throw new ErroHttp(400, `A Página ${pagina_id} não está em nenhum agente do agentes.json.`);
      const fb_post_id = corpo.fb_post_id ? String(corpo.fb_post_id).slice(0, 80) : null;
      const erro = fb_post_id ? null : String(corpo.erro || 'A Meta não devolveu o id do post.').slice(0, 500);
      const ref = String(corpo.ref || '-').slice(0, 32);
      const mensagem = String(corpo.texto || '').slice(0, 5000);
      const foto = /^https:\/\//.test(String(corpo.foto || '')) ? String(corpo.foto).slice(0, 1000) : repo.fotoDoImovel(agente_id, ref);
      repo.registrarPost({ agente_id, pagina_id, ref, texto: mensagem, fb_post_id, status: fb_post_id ? 'publicado' : 'erro', erro, origem: 'n8n', foto });
      cachePostsDaPagina.delete(`${agente_id}:${pagina_id}`);
      const pagina = meta.dadosDoCanal(pagina_id)?.nome || 'Página';
      if (fb_post_id) evento({ agente_id, tipo: 'post', texto: `${nomeDoAgente(agente_id)} postou na ${pagina}: "${trecho(mensagem) || `imóvel ref. ${ref}`}"` });
      else evento({ agente_id, tipo: 'erro', nivel: 'erro', texto: `O post na ${pagina} não saiu: ${erro}` });
      avisar('post', { agente_id });
      return { ok: true };
    },

    'POST /api/n8n/uso': async ({ corpo }) => {
      if (!corpo.uso) throw new ErroHttp(400, 'Falta o campo uso (o objeto usage da resposta do Claude).');
      const agente_id = corpo.agente_id || meta.agenteDoCanal(corpo.pagina_id) || repo.conversaPorId(corpo.conversa_id)?.agente_id;
      if (!agente_id || !agentes.has(agente_id)) throw new ErroHttp(400, 'Diga de qual agente é o uso (agente_id, pagina_id ou conversa_id).');
      repo.registrarUso({ agente_id, tipo: corpo.tipo === 'post' ? 'post' : 'conversa', conversa_id: corpo.conversa_id || null, modelo: corpo.modelo || null, ...lerUso(corpo.uso), custo_usd: custoUsd(corpo.modelo, corpo.uso) });
      return { ok: true };
    },
  };

  // ---------- Rotas do painel (Authorization: Bearer) ----------
  const painel = {
    'GET /api/eu': async ({ usuario }) => {
      if (usuario.precisa_totp) return { usuario: usuarioPublico(usuario), agentes: [], empresa: null };
      const e = usuario.empresa_id ? repo.empresa(usuario.empresa_id) : null;
      return {
        usuario: usuarioPublico(usuario),
        agentes: usuario.agentes.map((id) => agentePublico(agentes.get(id), temToken)),
        empresa: e ? { id: e.id, nome: e.nome, segmento: e.segmento, tem_logo: Boolean(e.logo), atualizado_em: e.atualizado_em } : null,
      };
    },

    'POST /api/sair': async ({ usuario }) => {
      repo.apagarSessao(usuario.tokenHash);
      return { ok: true };
    },

    // Ativar pede a senha atual: uma sessão sozinha (aberta antes das duas etapas existirem, ou roubada) não ativa,
    // porque ativar é o que derruba as outras sessões, inclusive a da pessoa de verdade.
    'POST /api/totp/iniciar': async ({ usuario, corpo, ip }) => {
      exigirNodus(usuario);
      if (usuario.totp) throw new ErroHttp(409, 'A verificação em duas etapas já está ativa. Para usar outro celular, peça a um dono para zerar e ative de novo.');
      exigirSenhaAtual(usuario, corpo.senha, ip);
      const segredo = gerarSegredo();
      repo.guardarTotpPendente(usuario.id, cofre.cifrar(segredo, `totp:${usuario.id}`));
      return { segredo, uri: uriOtpauth({ segredo, conta: usuario.email, emissor: 'Nodus' }) };
    },

    'POST /api/totp/confirmar': async ({ usuario, corpo, ip }) => {
      exigirNodus(usuario);
      if (usuario.totp) throw new ErroHttp(409, 'A verificação em duas etapas já está ativa.');
      exigirSenhaAtual(usuario, corpo.senha, ip);
      const u = repo.usuarioPorId(usuario.id);
      if (!u.totp_segredo) throw new ErroHttp(400, 'Comece pelo QR: toque em "Ativar" e leia o código no app autenticador.');
      const passo = conferirCodigo(cofre.abrir(u.totp_segredo, `totp:${u.id}`), corpo.codigo);
      if (passo === null) throw new ErroHttp(400, 'Código errado. Confira se o app mostra a conta Nodus e digite o código que está na tela agora.');
      const codigos = gerarCodigosRecuperacao();
      repo.ativarTotp(u.id, { passo, recuperacao: codigos.map(hashRecuperacao) });
      repo.marcarSessaoDuasEtapas(usuario.tokenHash);
      // Sessões abertas só com a senha (talvez por quem a roubou) caem. Este aparelho segue.
      const encerradas = repo.apagarOutrasSessoes(u.id, usuario.tokenHash);
      evento({ tipo: 'sistema', texto: `${usuario.nome} ativou a verificação em duas etapas${encerradas ? ` e ${encerradas === 1 ? '1 sessão aberta só com senha foi encerrada' : `${encerradas} sessões abertas só com senha foram encerradas`}` : ''}.` });
      return { ok: true, codigos_recuperacao: codigos, sessoes_encerradas: encerradas };
    },

    'POST /api/senha': async ({ usuario, corpo }) => {
      const atual = repo.usuarioPorId(usuario.id);
      if (!senhaConfere(corpo.atual || '', atual.senha_hash)) throw new ErroHttp(400, 'A senha atual não confere.');
      const nova = texto(corpo.nova, 'nova senha', { max: 200 });
      if (nova.length < 10) throw new ErroHttp(400, 'A nova senha precisa de pelo menos 10 caracteres.');
      repo.trocarSenha(usuario.id, hashSenha(nova));
      // Quem roubou uma sessão perde o acesso quando a pessoa troca a senha. Este aparelho continua entrando.
      const encerradas = repo.apagarOutrasSessoes(usuario.id, usuario.tokenHash);
      evento({ tipo: 'sistema', texto: `${usuario.nome} trocou a própria senha${encerradas ? ` e ${encerradas === 1 ? '1 sessão aberta em outro aparelho foi encerrada' : `${encerradas} sessões abertas em outros aparelhos foram encerradas`}` : ''}.` });
      return { ok: true, sessoes_encerradas: encerradas };
    },

    'GET /api/conversas': async ({ usuario, url }) => {
      const agente_id = url.searchParams.get('agente_id');
      const lista = repo.listarConversas({
        agentes: agente_id ? [exigirAgente(usuario, agente_id).id] : usuario.agentes,
        pagina_id: url.searchParams.get('pagina_id') || undefined,
        busca: (url.searchParams.get('busca') || '').trim().slice(0, 80) || undefined,
      });
      const agora = Date.now();
      const notas = repo.contarNotas(lista.map((c) => c.id));
      return lista.map((c) => ({ ...conversaCompleta(c, agora), notas: notas.get(c.id) || 0 }));
    },

    // ?limite=50 (até 500) traz as últimas; ?antes=<id da mensagem> traz as anteriores, para carregar ao rolar.
    'GET /api/conversas/:id': async ({ usuario, params, url }) => {
      const c = exigirConversa(usuario, params.id);
      const limite = Math.min(Math.max(Number(url.searchParams.get('limite')) || 50, 1), 500);
      const antes = url.searchParams.get('antes');
      if (antes) return repo.mensagensAntes(c.id, antes, limite);
      repo.marcarLida(c.id);
      const { mensagens, tem_mais } = repo.mensagensAntes(c.id, null, limite);
      return {
        conversa: conversaCompleta({ ...c, nao_lidas: 0 }),
        mensagens,
        tem_mais,
        notas: repo.notas(c.id),
        humanAgentAprovado: config.humanAgentAprovado,
        pausaHoras: config.pausaHoras,
      };
    },

    // Notas internas: só a equipe (Nodus e do cliente) vê. Nunca vão para o cliente final nem para o agente.
    'POST /api/conversas/:id/notas': async ({ usuario, params, corpo }) => {
      const c = exigirConversa(usuario, params.id);
      repo.criarNota({ conversa_id: c.id, usuario_id: usuario.id, texto: texto(corpo.texto, 'nota', { max: 2000 }) });
      avisar('conversa', { agente_id: c.agente_id, id: c.id });
      return { notas: repo.notas(c.id) };
    },

    'POST /api/conversas/:id/notas/:nota/apagar': async ({ usuario, params }) => {
      const c = exigirConversa(usuario, params.id);
      const n = repo.nota(params.nota);
      if (!n || n.conversa_id !== c.id) throw new ErroHttp(404, 'Nota não encontrada.');
      if (n.usuario_id !== usuario.id && usuario.papel !== 'nodus') throw new ErroHttp(403, 'Só quem escreveu apaga a nota.');
      repo.apagarNota(n.id);
      avisar('conversa', { agente_id: c.agente_id, id: c.id });
      return { notas: repo.notas(c.id) };
    },

    // Dados do cliente no painel lateral: nome, telefone e resumo do interesse.
    'POST /api/conversas/:id/contato': async ({ usuario, params, corpo }) => {
      const c = exigirConversa(usuario, params.id);
      const campo = (k, max) => (corpo[k] === undefined ? undefined : texto(corpo[k], k, { max, obrigatorio: false }));
      const telefone = campo('telefone', 30);
      if (telefone && !/^[\d\s()+.-]{8,30}$/.test(telefone)) throw new ErroHttp(400, 'Telefone com caracteres estranhos. Use só números, espaço, parênteses, + e -.');
      const atualizada = repo.atualizarContato(c.id, { contato_nome: campo('contato_nome', 120), telefone, resumo: campo('resumo', 1500) });
      avisar('conversa', { agente_id: c.agente_id, id: c.id });
      return { conversa: conversaCompleta(atualizada) };
    },

    // A equipe ajusta a temperatura do lead com 1 clique (ou devolve à leitura automática com null).
    'POST /api/conversas/:id/lead': async ({ usuario, params, corpo }) => {
      const c = exigirConversa(usuario, params.id);
      const temperatura = corpo.temperatura === null ? null : temperaturaValida(corpo.temperatura);
      if (temperatura === undefined) throw new ErroHttp(400, 'Temperatura deve ser QUENTE, MORNO, FRIO ou null (automático).');
      const atualizada = repo.leadManual(c.id, temperatura);
      if (temperatura && temperatura !== c.lead_temperatura) {
        evento({ agente_id: c.agente_id, tipo: 'lead_ajuste', conversa_id: c.id, texto: `${usuario.nome} marcou ${nomeDoContato(c)} como ${ROTULO_TEMPERATURA[temperatura]}.` });
      }
      avisar('conversa', { agente_id: c.agente_id, id: c.id });
      return { conversa: conversaCompleta(atualizada) };
    },

    // Batimento de quem está com a conversa aberta (a cada 20 s) e de quem está digitando.
    'POST /api/conversas/:id/presenca': async ({ usuario, params, corpo }) => {
      const c = exigirConversa(usuario, params.id);
      marcarPresenca(c, usuario, { vendo: corpo.vendo !== false, digitando: corpo.digitando === true });
      return { pessoas: pessoasNaConversa(c.id) };
    },

    // ---------- Respostas rápidas (/endereco, /tabela) ----------
    'GET /api/respostas': async ({ usuario, url }) => {
      const agente_id = url.searchParams.get('agente_id');
      return repo.respostasRapidas(agente_id ? [exigirAgente(usuario, agente_id).id] : usuario.agentes);
    },

    'POST /api/respostas': async ({ usuario, corpo }) => {
      const agente = exigirAgente(usuario, corpo.agente_id);
      const atalho = limparAtalho(corpo.atalho);
      if (!atalho) throw new ErroHttp(400, 'Escreva o atalho, por exemplo endereco (sem espaço).');
      const conteudo = texto(corpo.texto, 'texto', { max: 2000 });
      let id = corpo.id ? Number(corpo.id) : null;
      if (id) {
        const atual = repo.respostaRapida(id);
        if (!atual || atual.agente_id !== agente.id) throw new ErroHttp(404, 'Resposta rápida não encontrada.');
      }
      const mesma = repo.respostaPorAtalho(agente.id, atalho);
      if (mesma && mesma.id !== id) throw new ErroHttp(409, `Já existe a resposta /${atalho}.`);
      if (!id && repo.respostasRapidas([agente.id]).length >= 100) throw new ErroHttp(409, 'Limite de 100 respostas rápidas por agente.');
      id = repo.salvarRespostaRapida({ id, agente_id: agente.id, atalho, texto: conteudo });
      avisar('respostas', { agente_id: agente.id });
      return repo.respostaRapida(id);
    },

    'POST /api/respostas/:id/apagar': async ({ usuario, params }) => {
      const r = repo.respostaRapida(params.id);
      if (!r || !usuario.agentes.includes(r.agente_id)) throw new ErroHttp(404, 'Resposta rápida não encontrada.');
      repo.apagarRespostaRapida(r.id);
      avisar('respostas', { agente_id: r.agente_id });
      return { ok: true };
    },

    // ---------- Base de conhecimento (aba Empresa) ----------
    'GET /api/conhecimento': async ({ usuario, url }) => {
      const agente = exigirAgente(usuario, url.searchParams.get('agente_id'));
      const k = conhecimentoDe(agente);
      return { campos: CAMPOS_CONHECIMENTO, ...k, ligado: Boolean(agente.conhecimento), tokens: tokensEstimados(k.texto) };
    },

    'POST /api/conhecimento': async ({ usuario, corpo }) => {
      const agente = exigirAgente(usuario, corpo.agente_id);
      const antes = conhecimentoDe(agente).valores;
      const valores = limparConhecimento(corpo.valores || {});
      const mudou = camposAlterados(antes, valores);
      if (mudou.length) {
        repo.salvarAjuste(`conhecimento:${agente.id}`, { valores, atualizado_em: Date.now(), atualizado_por: usuario.nome });
        evento({ agente_id: agente.id, tipo: 'conhecimento', texto: `${usuario.nome} atualizou os dados da empresa: ${mudou.join(', ')}.` });
        avisar('conhecimento', { agente_id: agente.id });
      }
      const k = conhecimentoDe(agente);
      return { campos: CAMPOS_CONHECIMENTO, ...k, ligado: Boolean(agente.conhecimento), tokens: tokensEstimados(k.texto), alterados: mudou };
    },

    'POST /api/conversas/:id/responder': async ({ usuario, params, corpo }) => {
      const c = exigirConversa(usuario, params.id);
      const mensagem = texto(corpo.texto, 'texto', { max: 2000 });
      const janela = janelaDaConversa(c);
      let humanAgent = false;
      if (!janela.aberta) {
        if (config.humanAgentAprovado && janela.humanAgentAte && Date.now() < janela.humanAgentAte) humanAgent = true;
        else if (c.canal === 'whatsapp') throw new ErroHttp(409, 'Passaram mais de 24 horas da última mensagem do cliente. No WhatsApp, agora só com mensagem de modelo aprovada.');
        else if (config.humanAgentAprovado) throw new ErroHttp(409, 'Passaram mais de 7 dias da última mensagem do cliente. A Meta não deixa mais responder por aqui.');
        else throw new ErroHttp(409, 'Passaram mais de 24 horas da última mensagem do cliente. Para responder até 7 dias depois, o app precisa da aprovação de agente humano da Meta.');
      }
      const r = await meta.enviarMensagem({ pagina_id: c.pagina_id, contato_id: c.contato_id, texto: mensagem, humanAgent });
      repo.registrarMensagem({ conversa_id: c.id, autor: 'equipe', texto: mensagem, mid: r.mid, usuario_id: usuario.id });
      avisar('conversa', { agente_id: c.agente_id, id: c.id });
      evento({ agente_id: c.agente_id, tipo: 'equipe', conversa_id: c.id, texto: `${usuario.nome} respondeu ${nomeDoContato(c)} pelo painel.${c.agente_ativo ? ` ${nomeDoAgente(c.agente_id)} pausou nessa conversa.` : ''}` });
      return { ok: true, conversa: conversaCompleta(repo.conversaPorId(c.id)) };
    },

    // Pedido do contato pela LGPD: apaga conversa, mensagens, notas e eventos dele. Só os donos; não tem volta.
    'POST /api/conversas/:id/apagar': async ({ usuario, params }) => {
      exigirDono(usuario);
      const c = exigirConversa(usuario, params.id);
      repo.apagarConversa(c.id);
      presencas.delete(c.id);
      avisar('conversa', { agente_id: c.agente_id, id: c.id, apagada: true });
      evento({ agente_id: c.agente_id, tipo: 'sistema', texto: `${usuario.nome} apagou os dados de um contato (conversa, mensagens e notas).` });
      return { ok: true };
    },

    'POST /api/conversas/:id/agente': async ({ usuario, params, corpo }) => {
      const c = exigirConversa(usuario, params.id);
      const atualizada = repo.definirAgente(c.id, corpo.ativo === true);
      avisar('conversa', { agente_id: c.agente_id, id: c.id });
      evento({
        agente_id: c.agente_id,
        tipo: 'pausa',
        conversa_id: c.id,
        texto: corpo.ativo === true ? `${usuario.nome} devolveu a conversa com ${nomeDoContato(c)} para ${nomeDoAgente(c.agente_id)}.` : `${usuario.nome} assumiu a conversa com ${nomeDoContato(c)}.`,
      });
      return { conversa: conversaCompleta(atualizada) };
    },

    'GET /api/posts/fila': async ({ usuario, url }) => {
      const agente = exigirAgente(usuario, url.searchParams.get('agente_id'));
      return posts.fila(agente, url.searchParams.get('pagina_id')).slice(0, 40).map(({ imovel, pontos, motivos }) => ({
        ref: imovel.ref,
        titulo: imovel.titulo,
        tipo: imovel.tipo,
        bairro: imovel.bairro,
        cidade: imovel.cidade,
        preco: imovel.preco,
        preco_anterior: imovel.preco_anterior,
        quartos: imovel.quartos,
        area: imovel.area,
        foto: imovel.fotos[0] || null,
        url: imovel.url,
        prioridade: imovel.prioridade,
        pontos,
        motivos,
      }));
    },

    'GET /api/atividade': async ({ usuario, url }) => {
      const agente_id = url.searchParams.get('agente_id');
      const lista = agente_id ? [exigirAgente(usuario, agente_id).id] : usuario.agentes;
      const tipo = url.searchParams.get('tipo') || undefined;
      const souNodus = usuario.papel === 'nodus';
      const itens = repo
        .listarEventos({ agentes: lista, tipo, antes: url.searchParams.get('antes') || undefined, limite: 80, incluirSemAgente: souNodus && !agente_id })
        .map((e) => ({ ...e, agente_nome: agentes.get(e.agente_id)?.nome || '', cliente: agentes.get(e.agente_id)?.cliente || '', custo_usd: souNodus ? e.custo_usd : null }));
      const hoje = new Date();
      const inicioDoDia = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()).getTime();
      const contagem = Object.fromEntries(repo.contarEventos({ agentes: lista, desde: Date.now() - 24 * HORA, incluirSemAgente: souNodus && !agente_id }).map((x) => [x.tipo, x.n]));
      return { itens, ultimas24h: contagem, inicioDoDia };
    },

    'GET /api/posts/pagina': async ({ usuario, url }) => {
      const agente = exigirAgente(usuario, url.searchParams.get('agente_id'));
      const pagina_id = url.searchParams.get('pagina_id');
      if (!agente.canais.some((c) => c.id === pagina_id && c.tipo === 'messenger')) throw new ErroHttp(400, 'Escolha uma Página deste agente.');
      if (!temToken(pagina_id)) {
        return repo
          .ultimosPosts(agente.id, 200)
          .filter((p) => p.pagina_id === pagina_id && p.status === 'publicado' && p.fb_post_id)
          .slice(0, 25)
          .map((p) => ({
            id: p.fb_post_id,
            texto: p.texto,
            criado_em: p.criado_em,
            link: `https://www.facebook.com/${p.fb_post_id}`,
            foto: p.foto || repo.fotoDoImovel(agente.id, p.ref),
            reacoes: null,
            comentarios: null,
            compartilhamentos: null,
            do_painel: true,
          }));
      }
      const chave = `${agente.id}:${pagina_id}`;
      const guardado = cachePostsDaPagina.get(chave);
      let lista = guardado && Date.now() - guardado.em < 5 * 60 * 1000 ? guardado.lista : null;
      if (!lista || url.searchParams.get('atualizar') === '1') {
        lista = await meta.postsDaPagina({ pagina_id, limite: 25 });
        cachePostsDaPagina.set(chave, { em: Date.now(), lista });
      }
      const doPainel = new Set(repo.ultimosPosts(agente.id, 200).map((p) => p.fb_post_id).filter(Boolean));
      return lista.map((p) => ({ ...p, do_painel: doPainel.has(p.id) }));
    },

    'GET /api/posts': async ({ usuario, url }) => {
      const agente = exigirAgente(usuario, url.searchParams.get('agente_id'));
      return repo.ultimosPosts(agente.id, 40).map((p) => ({ ...p, pagina_nome: meta.dadosDoCanal(p.pagina_id)?.nome || p.pagina_id }));
    },

    'POST /api/posts/previa': async ({ usuario, corpo }) => {
      const agente = exigirAgente(usuario, corpo.agente_id);
      const r = await posts.previa({ agente, pagina_id: texto(corpo.pagina_id, 'pagina_id', { max: 64 }), ref: corpo.ref || undefined });
      return { ref: r.ref, texto: r.texto, fotos: r.fotos, titulo: r.imovel.titulo, url: r.imovel.url, pagina: r.canal.nome };
    },

    'POST /api/posts/publicar': async ({ usuario, corpo }) => {
      const agente = exigirAgente(usuario, corpo.agente_id);
      return posts.publicar({
        agente,
        pagina_id: texto(corpo.pagina_id, 'pagina_id', { max: 64 }),
        ref: texto(corpo.ref, 'ref', { max: 32 }),
        texto: texto(corpo.texto, 'texto', { max: 3000 }),
        origem: 'manual',
      });
    },

    'POST /api/imoveis/prioridade': async ({ usuario, corpo }) => {
      const agente = exigirAgente(usuario, corpo.agente_id);
      const valor = Number(corpo.valor);
      if (![-1, 0, 1].includes(valor)) throw new ErroHttp(400, 'Prioridade precisa ser -1, 0 ou 1.');
      if (!repo.definirPrioridade(agente.id, texto(corpo.ref, 'ref', { max: 32 }), valor)) throw new ErroHttp(404, 'Imóvel não encontrado.');
      return { ok: true };
    },

    'GET /api/catalogo': async ({ usuario, url }) => {
      const agente = exigirAgente(usuario, url.searchParams.get('agente_id'));
      const e = agendador.estadoCatalogo(agente.id);
      return { ...repo.resumoCatalogo(agente.id), rodando: e.rodando, feitos: e.feitos, total_site: e.total, erro: e.erro, ultimo: e.ultimoResultado };
    },

    'POST /api/catalogo/atualizar': async ({ usuario, corpo }) => {
      const agente = exigirAgente(usuario, corpo.agente_id);
      if (!agente.posts.ativo) throw new ErroHttp(400, 'Este agente não tem posts automáticos.');
      agendador.rodarCatalogo(agente);
      return { ok: true };
    },

    'GET /api/ajustes': async ({ usuario, url }) => {
      const agente = exigirAgente(usuario, url.searchParams.get('agente_id'));
      return { posts_ativos: repo.ajuste(`posts_ativos:${agente.id}`, true), ...agentePublico(agente, temToken).posts, modelo_posts: agente.posts.modelo, regras: REGRAS };
    },

    'POST /api/ajustes': async ({ usuario, corpo }) => {
      const agente = exigirAgente(usuario, corpo.agente_id);
      if (typeof corpo.posts_ativos === 'boolean') repo.salvarAjuste(`posts_ativos:${agente.id}`, corpo.posts_ativos);
      return { posts_ativos: repo.ajuste(`posts_ativos:${agente.id}`, true) };
    },

    // Custos: no topo, todas as empresas, com uma linha por empresa; com empresa_id, só os agentes dela.
    'GET /api/custos': async ({ usuario, url }) => {
      exigirNodus(usuario);
      const agente_id = url.searchParams.get('agente_id');
      const empresa_id = url.searchParams.get('empresa_id');
      let empresa = null;
      let lista = [...agentes.values()];
      if (empresa_id) {
        empresa = repo.empresa(empresa_id);
        if (!empresa) throw new ErroHttp(404, 'Empresa não encontrada.');
        lista = lista.filter((a) => a.empresa_id === empresa_id);
      }
      if (agente_id) lista = [exigirAgente(usuario, agente_id)];
      const resumo = resumoDoMes({
        repo,
        config,
        agentes: lista,
        totalDeAgentes: agentes.size,
        mes: url.searchParams.get('mes'),
        cambio: atualizacoes?.cambio() || { dolar: config.custos.dolar, iof: config.custos.iof, fonte: 'valor fixo do .env', em: null },
        custoReal: atualizacoes?.custoReal() || null,
      });
      if (empresa) resumo.empresa = { id: empresa.id, nome: empresa.nome, segmento: empresa.segmento, status: empresa.status, tem_logo: Boolean(empresa.logo), atualizado_em: empresa.atualizado_em };
      resumo.porEmpresa = porEmpresa(resumo.porAgente, lista);
      return resumo;
    },

    // Só os donos colam tokens. Eles ficam no banco da VPS e nunca voltam para a tela.
    'POST /api/canais/token': async ({ usuario, corpo }) => {
      if (!usuario.dono) throw new ErroHttp(403, 'Só os donos da Nodus ligam Páginas.');
      const pagina_id = texto(corpo.pagina_id, 'pagina_id', { max: 64 });
      const agente_id = meta.agenteDoCanal(pagina_id);
      if (!agente_id) throw new ErroHttp(404, 'Página não encontrada.');
      const token = String(corpo.token || '').trim();
      if (!token) {
        repo.salvarAjuste(`token:${pagina_id}`, null);
        cachePostsDaPagina.delete(`${agente_id}:${pagina_id}`);
        evento({ agente_id, tipo: 'sistema', texto: `${usuario.nome} desligou o token da ${meta.dadosDoCanal(pagina_id)?.nome}.` });
        return { ok: true, temToken: temToken(pagina_id) };
      }
      if (!/^EA[A-Za-z0-9]{40,}$/.test(token)) throw new ErroHttp(400, 'Isto não parece um token da Meta. Ele começa com EA e é bem comprido.');
      const nome = await meta.conferirTokenDaPagina(pagina_id, token);
      repo.salvarAjuste(`token:${pagina_id}`, { token, em: Date.now(), por: usuario.id });
      cachePostsDaPagina.delete(`${agente_id}:${pagina_id}`);
      evento({ agente_id, tipo: 'sistema', texto: `${usuario.nome} ligou a Página "${nome}" ao painel.` });
      return { ok: true, temToken: true, nome };
    },

    'POST /api/custos/chave': async ({ usuario, corpo }) => {
      if (!usuario.dono) throw new ErroHttp(403, 'Só os donos da Nodus ligam o painel à Anthropic.');
      if (!atualizacoes) throw new ErroHttp(503, 'Atualizações desligadas neste servidor.');
      const chave = String(corpo.chave || '').trim();
      if (!chave) {
        repo.salvarAjuste('anthropic_admin', null);
        return { ok: true };
      }
      if (!/^sk-ant-admin/.test(chave)) throw new ErroHttp(400, 'Use uma Admin key: ela começa com sk-ant-admin. A chave comum da API não lê os custos.');
      await atualizacoes.testarChave(chave);
      repo.salvarAjuste('anthropic_admin', { chave, em: Date.now(), por: usuario.id });
      await atualizacoes.atualizarCustoReal();
      evento({ tipo: 'sistema', texto: `${usuario.nome} ligou o painel ao custo real da Anthropic.` });
      return { ok: true };
    },

    'POST /api/custos/atualizar': async ({ usuario }) => {
      exigirNodus(usuario);
      await Promise.all([atualizacoes?.atualizarDolar(), atualizacoes?.atualizarCustoReal()]);
      return { ok: true };
    },

    'GET /api/chamados': async ({ usuario, url }) => {
      const agente_id = url.searchParams.get('agente_id');
      const status = ['abertos', 'resolvidos'].includes(url.searchParams.get('status')) ? url.searchParams.get('status') : 'todos';
      return repo.listarChamados({ agentes: agente_id ? [exigirAgente(usuario, agente_id).id] : usuario.agentes, status }).map((c) => chamadoCompleto(c, usuario));
    },

    'POST /api/chamados': async ({ usuario, corpo }) => {
      const agente = exigirAgente(usuario, corpo.agente_id);
      const categoria = Object.hasOwn(CATEGORIAS, corpo.categoria) ? corpo.categoria : 'problema';
      const textoChamado = texto(corpo.texto, 'descrição', { max: 5000 });
      const id = repo.criarChamado({
        agente_id: agente.id,
        usuario_id: usuario.id,
        lado: lado(usuario),
        assunto: texto(corpo.assunto, 'assunto', { max: 120 }),
        categoria,
        urgente: corpo.urgente === true,
        texto: textoChamado,
      });
      const chamado = repo.chamado(id);
      avisar('chamado', { agente_id: agente.id, id, novo: true, urgente: Boolean(chamado.urgente), por: lado(usuario), assunto: chamado.assunto });
      evento({ agente_id: agente.id, tipo: 'chamado', chamado_id: id, nivel: chamado.urgente ? 'aviso' : 'info', texto: `${usuario.nome} abriu o chamado "${chamado.assunto}"${chamado.urgente ? ' (urgente)' : ''}.` });
      if (lado(usuario) === 'cliente') avisarEquipe('novo', chamado, textoChamado, usuario.nome);
      return chamadoCompleto(chamado, usuario);
    },

    'GET /api/chamados/:id': async ({ usuario, params }) => {
      const c = exigirChamado(usuario, params.id);
      repo.marcarChamadoLido(c.id, lado(usuario));
      return { chamado: chamadoCompleto(repo.chamado(c.id), usuario), mensagens: repo.mensagensDoChamado(c.id) };
    },

    'POST /api/chamados/:id/mensagens': async ({ usuario, params, corpo }) => {
      const c = exigirChamado(usuario, params.id);
      const t = texto(corpo.texto, 'mensagem', { max: 5000 });
      repo.responderChamado({ chamado_id: c.id, usuario_id: usuario.id, lado: lado(usuario), texto: t });
      repo.marcarChamadoLido(c.id, lado(usuario));
      avisar('chamado', { agente_id: c.agente_id, id: c.id, urgente: Boolean(c.urgente), por: lado(usuario), assunto: c.assunto });
      if (lado(usuario) === 'cliente') avisarEquipe('resposta', repo.chamado(c.id), t, usuario.nome);
      return { ok: true };
    },

    'POST /api/chamados/:id/status': async ({ usuario, params, corpo }) => {
      const c = exigirChamado(usuario, params.id);
      if (!STATUS.includes(corpo.status)) throw new ErroHttp(400, 'Status inválido.');
      if (lado(usuario) === 'cliente' && corpo.status !== 'resolvido') throw new ErroHttp(403, 'O cliente só pode encerrar o chamado. Para reabrir, é só mandar uma mensagem nele.');
      repo.statusDoChamado(c.id, corpo.status, lado(usuario) === 'nodus');
      avisar('chamado', { agente_id: c.agente_id, id: c.id });
      evento({ agente_id: c.agente_id, tipo: 'chamado', chamado_id: c.id, texto: `${usuario.nome} marcou o chamado "${c.assunto}" como ${{ aberto: 'aberto', andamento: 'em andamento', resolvido: 'resolvido' }[corpo.status]}.` });
      return { chamado: chamadoCompleto(repo.chamado(c.id), usuario) };
    },

    // ---------- Empresas (só donos) ----------
    'GET /api/empresas': async ({ usuario }) => {
      exigirDono(usuario);
      return repo.listarEmpresas().map(resumoDaEmpresa);
    },

    'POST /api/empresas': async ({ usuario, corpo }) => {
      exigirDono(usuario);
      const c = camposDaEmpresa(corpo, { criando: true });
      if (c.cnpj && repo.empresaPorCnpj(c.cnpj)) throw new ErroHttp(409, `Já existe uma empresa com esse CNPJ: ${repo.empresaPorCnpj(c.cnpj).nome}.`);
      const id = idLivre(slug(c.nome), (x) => Boolean(repo.empresa(x)));
      repo.criarEmpresa({ ...Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)), id, status: 'implantacao' });
      evento({ tipo: 'sistema', texto: `${usuario.nome} cadastrou a empresa ${c.nome}.` });
      return fichaDaEmpresa(repo.empresa(id));
    },

    'GET /api/empresas/:id': async ({ usuario, params }) => {
      exigirDono(usuario);
      return fichaDaEmpresa(exigirEmpresa(params.id));
    },

    'POST /api/empresas/:id': async ({ usuario, params, corpo }) => {
      exigirDono(usuario);
      const e = exigirEmpresa(params.id);
      const c = camposDaEmpresa(corpo, { criando: false });
      const dono = c.cnpj ? repo.empresaPorCnpj(c.cnpj) : null;
      if (dono && dono.id !== e.id) throw new ErroHttp(409, `Já existe uma empresa com esse CNPJ: ${dono.nome}.`);
      repo.atualizarEmpresa(e.id, c);
      if (c.nome && c.nome !== e.nome) registro?.recarregar();
      if (c.status && c.status !== e.status) {
        if (c.status === 'arquivada') repo.apagarSessoesDaEmpresa(e.id);
        const textos = { implantacao: 'voltou para implantação', ativa: 'ativou', pausada: 'pausou (o agente para de responder)', arquivada: 'arquivou (os acessos do cliente param de entrar)' };
        evento({ tipo: 'sistema', nivel: empresaParada(c) ? 'aviso' : 'info', texto: `${usuario.nome} ${textos[c.status]} a empresa ${e.nome}.` });
      }
      return fichaDaEmpresa(repo.empresa(e.id));
    },

    'POST /api/empresas/:id/agentes': async ({ usuario, params, corpo }) => {
      exigirDono(usuario);
      const e = exigirEmpresa(params.id);
      if (e.status === 'arquivada') throw new ErroHttp(400, 'Empresa arquivada: reative antes de cadastrar agentes.');
      const c = camposDoAgente(corpo);
      if (!c.nome) throw new ErroHttp(400, 'Falta o nome do agente.');
      const id = idLivre(slug(corpo.id || c.nome), (x) => agentes.has(x));
      const agente = gravarAgente({ canais: [], ...c, id }, e.id);
      for (const u of repo.usuariosDaEmpresa(e.id)) repo.darAgente(u.id, agente.id);
      evento({ agente_id: agente.id, tipo: 'sistema', texto: `${usuario.nome} cadastrou o agente ${agente.nome} na empresa ${e.nome}.` });
      return { agente: agenteDaFicha(agente), ...fichaDaEmpresa(repo.empresa(e.id)) };
    },

    'POST /api/agentes/:id': async ({ usuario, params, corpo }) => {
      exigirDono(usuario);
      const atual = agentes.get(params.id);
      if (!atual) throw new ErroHttp(404, 'Agente não encontrado.');
      const c = camposDoAgente(corpo);
      if (c.nome === '') throw new ErroHttp(400, 'O nome do agente não pode ficar vazio.');
      const agente = gravarAgente({ ...c, id: atual.id }, atual.empresa_id);
      evento({ agente_id: agente.id, tipo: 'sistema', texto: `${usuario.nome} alterou o agente ${agente.nome}.` });
      return { agente: agenteDaFicha(agente) };
    },

    'GET /api/empresas/:id/logo': async ({ usuario, params }) => {
      // O cliente vê a logo da própria empresa (no topo do painel dele); o resto é só dos donos.
      if (!(usuario.papel === 'cliente' && usuario.empresa_id === params.id)) exigirDono(usuario);
      const e = exigirEmpresa(params.id);
      if (!e.logo) throw new ErroHttp(404, 'Esta empresa ainda não tem logo.');
      const caminho = path.join(pastaDaEmpresa(e.id), path.basename(e.logo));
      let tipo;
      try {
        tipo = tipoDoArquivo(fs.readFileSync(caminho).subarray(0, 16));
      } catch {
        throw new ErroHttp(404, 'O arquivo da logo não está mais no servidor. Envie de novo.');
      }
      return new RespostaArquivo({ caminho, mime: tipo?.mime || 'application/octet-stream', nome: `logo-${e.id}.${tipo?.ext || 'img'}` });
    },

    'GET /api/empresas/:id/documentos/:doc': async ({ usuario, params }) => {
      exigirDono(usuario);
      const e = exigirEmpresa(params.id);
      const d = exigirDocumento(e, params.doc);
      const ext = d.arquivo.split('.').pop();
      const nome = d.nome.toLowerCase().endsWith(`.${ext}`) ? d.nome : `${d.nome}.${ext}`;
      return new RespostaArquivo({ caminho: path.join(pastaDaEmpresa(e.id), path.basename(d.arquivo)), mime: d.mime, nome, baixar: true });
    },

    'POST /api/empresas/:id/documentos/:doc/apagar': async ({ usuario, params }) => {
      exigirDono(usuario);
      const e = exigirEmpresa(params.id);
      const d = exigirDocumento(e, params.doc);
      repo.apagarDocumento(d.id);
      apagarArquivo(pastaDaEmpresa(e.id), d.arquivo);
      evento({ tipo: 'sistema', texto: `${usuario.nome} apagou o documento "${d.nome}" da empresa ${e.nome}.` });
      return { ok: true };
    },

    'GET /api/cnpj/:cnpj': async ({ usuario, params }) => {
      exigirDono(usuario);
      try {
        const d = await buscarCnpj(params.cnpj, fetchImpl);
        const ja = repo.empresaPorCnpj(d.cnpj);
        return { ...d, ja_cadastrada: ja ? { id: ja.id, nome: ja.nome } : null };
      } catch (e) {
        if (e.status) throw new ErroHttp(e.status, e.message);
        throw e;
      }
    },

    'GET /api/usuarios': async ({ usuario }) => {
      exigirNodus(usuario);
      return repo.listarUsuarios();
    },

    'POST /api/usuarios': async ({ usuario, corpo }) => {
      exigirNodus(usuario);
      const email = texto(corpo.email, 'e-mail', { max: 120 }).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErroHttp(400, 'E-mail inválido.');
      if (repo.usuarioPorEmail(email)) throw new ErroHttp(409, 'Já existe um acesso com esse e-mail.');
      const papel = corpo.papel === 'nodus' ? 'nodus' : 'cliente';
      exigirPodeMexer(usuario, null, papel);
      // Acesso criado na ficha da empresa: vê todos os agentes dela (e os que vierem depois).
      let empresa_id = null;
      if (papel === 'cliente' && corpo.empresa_id) {
        exigirDono(usuario);
        empresa_id = exigirEmpresa(corpo.empresa_id).id;
      }
      let lista = papel === 'cliente' ? validarAgentes(corpo.agentes) : [];
      if (empresa_id && !lista.length) lista = agentesDaEmpresa(empresa_id).map((a) => a.id);
      if (papel === 'cliente') exigirUmaEmpresa(lista, empresa_id);
      if (papel === 'cliente' && !empresa_id) empresa_id = lista.map((id) => agentes.get(id)?.empresa_id).find(Boolean) || null;
      const senha = senhaProvisoria();
      const nome = texto(corpo.nome, 'nome', { max: 80 });
      const id = repo.criarUsuario({ nome, email, senha_hash: hashSenha(senha), papel, agentes: lista, empresa_id });
      evento({ tipo: 'sistema', texto: `${usuario.nome} criou o acesso de ${nome} (${email}, ${papel === 'nodus' ? 'equipe Nodus' : 'cliente'}).` });
      return { id, senhaProvisoria: senha };
    },

    'POST /api/usuarios/:id': async ({ usuario, params, corpo }) => {
      exigirNodus(usuario);
      const alvo = repo.usuarioPorId(params.id);
      if (!alvo) throw new ErroHttp(404, 'Acesso não encontrado.');
      const papel = corpo.papel === undefined ? undefined : corpo.papel === 'nodus' ? 'nodus' : 'cliente';
      exigirPodeMexer(usuario, alvo, papel);
      if (alvo.id === usuario.id && papel === 'cliente') throw new ErroHttp(400, 'Você não pode tirar o seu próprio acesso da equipe Nodus.');
      const listaNova = corpo.agentes === undefined ? undefined : validarAgentes(corpo.agentes);
      if (listaNova && (papel ?? alvo.papel) === 'cliente') exigirUmaEmpresa(listaNova, alvo.empresa_id);
      const nomeNovo = corpo.nome === undefined ? undefined : texto(corpo.nome, 'nome', { max: 80 });
      if (corpo.zerarTotp === true) {
        if (!usuario.dono) throw new ErroHttp(403, 'Só os donos zeram a verificação em duas etapas.');
        if (alvo.papel !== 'nodus') throw new ErroHttp(400, 'Acesso de cliente não usa verificação em duas etapas.');
      }
      repo.atualizarUsuario(alvo.id, { nome: nomeNovo, papel, agentes: listaNova });
      // Mudou de papel: as duas etapas antigas não valem mais (se voltar para a equipe, ativa de novo).
      if (papel !== undefined && papel !== alvo.papel) repo.zerarTotp(alvo.id);
      if (corpo.zerarTotp === true) {
        repo.zerarTotp(alvo.id);
        repo.apagarSessoesDoUsuario(alvo.id);
        evento({ tipo: 'sistema', nivel: 'aviso', texto: `${usuario.nome} zerou a verificação em duas etapas de ${alvo.nome} (${alvo.email}). As sessões abertas foram encerradas; no próximo acesso, ativa de novo.` });
      }
      if (nomeNovo !== undefined || papel !== undefined || listaNova !== undefined) {
        evento({ tipo: 'sistema', texto: `${usuario.nome} mudou o acesso de ${alvo.nome} (${alvo.email}).` });
      }
      let senhaNova = null;
      if (corpo.novaSenha === true) {
        senhaNova = senhaProvisoria();
        repo.trocarSenha(alvo.id, hashSenha(senhaNova));
        repo.apagarSessoesDoUsuario(alvo.id);
        evento({ tipo: 'sistema', nivel: 'aviso', texto: `${usuario.nome} gerou uma senha nova para ${alvo.nome} (${alvo.email}). As sessões abertas dele foram encerradas.` });
      }
      return { ok: true, senhaProvisoria: senhaNova };
    },

    'POST /api/usuarios/:id/remover': async ({ usuario, params }) => {
      exigirNodus(usuario);
      if (Number(params.id) === usuario.id) throw new ErroHttp(400, 'Você não pode remover o seu próprio acesso.');
      const alvo = repo.usuarioPorId(params.id);
      if (!alvo) throw new ErroHttp(404, 'Acesso não encontrado.');
      exigirPodeMexer(usuario, alvo);
      repo.apagarUsuario(alvo.id);
      evento({ tipo: 'sistema', texto: `${usuario.nome} removeu o acesso de ${alvo.nome} (${alvo.email}).` });
      return { ok: true };
    },
  };

  function validarAgentes(lista) {
    const ids = Array.isArray(lista) ? lista.map(String) : [];
    for (const id of ids) if (!agentes.has(id)) throw new ErroHttp(400, `Agente ${id} não existe.`);
    return [...new Set(ids)];
  }

  /** Acesso de cliente: todos os agentes que ele vê são de uma empresa só (a do acesso, quando ele já tem uma). */
  function exigirUmaEmpresa(lista, empresa_id) {
    const empresas = new Set(lista.map((id) => agentes.get(id)?.empresa_id).filter(Boolean));
    if (empresa_id) empresas.add(empresa_id);
    if (empresas.size > 1) throw new ErroHttp(400, 'Um acesso de cliente só pode ver agentes de uma empresa.');
  }

  function casar(tabela, metodo, caminho) {
    for (const [chave, fn] of Object.entries(tabela)) {
      const [m, molde] = chave.split(' ');
      if (m !== metodo) continue;
      const a = molde.split('/');
      const b = caminho.split('/');
      if (a.length !== b.length) continue;
      const params = {};
      if (a.every((parte, i) => (parte.startsWith(':') ? ((params[parte.slice(1)] = decodeURIComponent(b[i])), true) : parte === b[i]))) return { fn, params };
    }
    return null;
  }

  async function lerCorpo(req) {
    if (req.method === 'GET' || req.method === 'HEAD') return {};
    const partes = [];
    let tamanho = 0;
    for await (const parte of req) {
      tamanho += parte.length;
      if (tamanho > 1_000_000) throw new ErroHttp(413, 'Corpo grande demais.');
      partes.push(parte);
    }
    if (!tamanho) return {};
    try {
      const corpo = JSON.parse(Buffer.concat(partes).toString('utf8'));
      return corpo && typeof corpo === 'object' ? corpo : {};
    } catch {
      throw new ErroHttp(400, 'O corpo precisa ser JSON.');
    }
  }

  function json(res, status, dados) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(dados));
  }

  // IP de quem chama, para o bloqueio de login e a trilha. Cada proxy de confiança na frente do painel acrescenta
  // um endereço no fim do X-Forwarded-For; o que vem antes disso foi escrito por quem chama e pode ser inventado.
  // PROXIES_CONFIAVEIS: 1 com o Traefik (hoje); 2 com Cloudflare + Traefik; 0 sem proxy (vale quem conectou).
  // Com menos endereços que proxies (alguém falando direto com a VPS), vale o primeiro: o Traefik já trocou o
  // cabeçalho de quem não é de confiança pelo endereço de quem conectou.
  function ipDe(req) {
    const proxies = config.proxiesConfiaveis ?? 1;
    const socket = req.socket.remoteAddress || '';
    if (proxies === 0) return socket;
    const lista = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
    return lista[Math.max(0, lista.length - proxies)] || socket;
  }

  function servirTela(req, res, caminho) {
    // Servido pelo próprio servidor, o painel fala com a API do mesmo endereço,
    // inclusive atrás do Traefik em /painel/ (a API fica na mesma pasta da página).
    if (caminho === '/config.js') {
      res.writeHead(200, { 'content-type': TIPOS['.js'], 'cache-control': 'no-cache' });
      return res.end("window.NODUS_PAINEL = { api: location.pathname.replace(/\\/[^/]*$/, '') };\n");
    }
    const relativo = caminho === '/' ? 'index.html' : caminho.slice(1);
    const alvo = path.normalize(path.join(TELAS, relativo));
    if (!alvo.startsWith(TELAS + path.sep)) return json(res, 404, { erro: 'Não encontrado.' });
    fs.readFile(alvo, (erro, conteudo) => {
      if (erro) return json(res, 404, { erro: 'Não encontrado.' });
      const ext = path.extname(alvo);
      res.writeHead(200, {
        'content-type': TIPOS[ext] || 'application/octet-stream',
        'cache-control': ext === '.html' ? 'no-cache' : ext === '.woff2' ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      });
      res.end(req.method === 'HEAD' ? undefined : conteudo);
    });
  }

  function cors(req, res) {
    const origem = String(req.headers.origin || '').replace(/\/$/, '');
    const permitida = origem && config.origens.includes(origem);
    if (permitida) {
      res.setHeader('access-control-allow-origin', origem);
      res.setHeader('vary', 'Origin');
      res.setHeader('access-control-allow-headers', 'authorization, content-type, x-empresa');
      res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
      res.setHeader('access-control-max-age', '600');
    }
    return permitida;
  }

  async function lidar(req, res, { interno = false } = {}) {
    res.setHeader('content-security-policy', CSP);
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-frame-options', 'DENY');
    const url = new URL(req.url, 'http://painel');
    const caminho = url.pathname;

    try {
      if (caminho === '/saude') return json(res, 200, { ok: true });

      if (caminho.startsWith('/api/n8n/')) {
        // Pela porta interna (só a rede do n8n alcança) não precisa de chave.
        if (!interno && !chaveConfere(req.headers['x-api-key'], config.n8nChave)) throw new ErroHttp(401, 'Chave do n8n inválida.');
        const rota = casar(n8n, req.method, caminho);
        if (!rota) throw new ErroHttp(404, 'Rota não encontrada.');
        return json(res, 200, await rota.fn({ corpo: await lerCorpo(req), url, params: rota.params }));
      }

      if (caminho.startsWith('/api/')) {
        const permitida = cors(req, res);
        if (req.method === 'OPTIONS') {
          res.writeHead(permitida ? 204 : 403);
          return res.end();
        }

        if (caminho === '/api/entrar' && req.method === 'POST') {
          const corpo = await lerCorpo(req);
          const email = String(corpo.email || '').trim().toLowerCase().slice(0, 120);
          const ip = ipDe(req);
          const u = repo.usuarioPorEmail(email);
          // Com duas etapas, a senha sozinha não entra: bloquear por e-mail só deixaria qualquer um trancar o dono fora.
          // Fica o bloqueio por IP e o aviso à equipe. Sem duas etapas (clientes), o e-mail também bloqueia.
          const bloqueiaPorEmail = !(u && temDuasEtapas(u));
          if (limitador.bloqueado(`ip:${ip}`) || (bloqueiaPorEmail && limitador.bloqueado(`email:${email}`))) throw new ErroHttp(429, 'Muitas tentativas. Espere 15 minutos.');
          if (!senhaConfere(corpo.senha || '', u?.senha_hash) || !u) {
            limitador.falhou(`ip:${ip}`);
            const falhas = limitador.falhou(`email:${email}`);
            // Conta que existe chegou no limite: a equipe fica sabendo (pode ser alguém tentando adivinhar a senha).
            if (u && falhas === limitador.maximo) {
              const ultimoIp = ip.slice(0, 64) || 'desconhecido';
              evento({
                tipo: 'sistema',
                nivel: 'aviso',
                texto: bloqueiaPorEmail
                  ? `Login de ${u.email} bloqueado por 15 minutos: ${falhas} senhas erradas seguidas (último IP ${ultimoIp}).`
                  : `${falhas} senhas erradas para ${u.email} em 15 minutos (último IP ${ultimoIp}). Não bloqueei a conta: ela tem duas etapas, e a senha sozinha não entra. Se não foi ${u.nome}, vale trocar a senha.`,
              });
            }
            throw new ErroHttp(401, 'E-mail ou senha errados.');
          }
          limitador.limpar(`email:${email}`);
          if (acessoEncerrado(u)) throw new ErroHttp(403, 'O acesso desta empresa foi encerrado. Fale com a Nodus.');
          if (temDuasEtapas(u)) {
            // Confere já se o segredo abre (sem SEGREDO_CHAVE, ou com outra, ninguém passa daqui).
            cofre.abrir(u.totp_segredo, `totp:${u.id}`);
            // O contador do IP só zera depois do código certo: senha certa não dá tentativas novas de código.
            const desafio = novoToken();
            const agora = Date.now();
            for (const [k, d] of desafios) if (d.expira < agora) desafios.delete(k);
            desafios.set(hashToken(desafio), { usuario_id: u.id, manter: Boolean(corpo.manter), expira: agora + DESAFIO_MS, tentativas: 0 });
            return json(res, 200, { precisa_codigo: true, desafio });
          }
          limitador.limpar(`ip:${ip}`);
          return json(res, 200, criarSessaoDe(u, corpo.manter));
        }

        if (caminho === '/api/entrar/codigo' && req.method === 'POST') {
          const corpo = await lerCorpo(req);
          const ip = ipDe(req);
          if (limitador.bloqueado(`ip:${ip}`)) throw new ErroHttp(429, 'Muitas tentativas. Espere 15 minutos.');
          const chave = hashToken(String(corpo.desafio || ''));
          const d = desafios.get(chave);
          const u = d && d.expira > Date.now() ? repo.usuarioPorId(d.usuario_id) : null;
          if (!u || !temDuasEtapas(u) || acessoEncerrado(u)) {
            desafios.delete(chave);
            throw new ErroHttp(401, 'O tempo para digitar o código acabou. Entre com a senha de novo.');
          }
          if (limitador.bloqueado(`codigo:${u.id}`)) throw new ErroHttp(429, 'Muitos códigos errados nesta conta. Espere 15 minutos.');
          const certo = conferirSegundaEtapa(u, corpo.codigo);
          if (!certo) {
            limitador.falhou(`ip:${ip}`);
            limitador.falhou(`codigo:${u.id}`);
            d.tentativas += 1;
            if (d.tentativas >= TENTATIVAS_DO_CODIGO) {
              desafios.delete(chave);
              evento({ tipo: 'sistema', nivel: 'erro', texto: `Senha certa de ${u.email}, mas o código errou ${TENTATIVAS_DO_CODIGO} vezes (IP ${ip.slice(0, 64) || 'desconhecido'}). Se não foi ${u.nome}, a senha está com outra pessoa: troque agora.` });
              throw new ErroHttp(401, `Código errado ${TENTATIVAS_DO_CODIGO} vezes. Entre com a senha de novo.`);
            }
            return json(res, 401, { erro: 'Código errado. Confira o app autenticador e tente de novo.', tentativas_restantes: TENTATIVAS_DO_CODIGO - d.tentativas });
          }
          desafios.delete(chave);
          limitador.limpar(`ip:${ip}`);
          limitador.limpar(`codigo:${u.id}`);
          return json(res, 200, { ...criarSessaoDe(u, d.manter, { duasEtapas: true }), ...(certo.restantes !== undefined ? { recuperacao_restantes: certo.restantes } : {}) });
        }

        const usuario = usuarioDaSessao(req);
        if (!usuario) throw new ErroHttp(401, 'Entre com seu e-mail e senha.');
        if (usuario.precisa_totp && !LIVRES_SEM_DUAS_ETAPAS.has(`${req.method} ${caminho}`)) {
          return json(res, 403, { erro: 'Ative a verificação em duas etapas para usar o painel.', precisa_totp: true });
        }

        if (caminho === '/api/eventos' && req.method === 'GET') {
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
          res.write(': conectado\n\n');
          const ouvinte = { res, agentes: new Set(usuario.agentes), equipe: usuario.papel === 'nodus' };
          ouvintes.add(ouvinte);
          req.on('close', () => ouvintes.delete(ouvinte));
          return;
        }

        const deArquivo = casar(rotasDeArquivo, req.method, caminho);
        if (deArquivo) {
          try {
            exigirDono(usuario);
            const bytes = await lerBytes(req, deArquivo.fn.limite);
            return json(res, 200, await deArquivo.fn.fn({ usuario, bytes, url, params: deArquivo.params }));
          } catch (e) {
            // O corpo pode não ter sido lido até o fim: fecha a conexão para o resto do arquivo não virar o próximo pedido.
            res.setHeader('connection', 'close');
            throw e;
          }
        }
        const rota = casar(painel, req.method, caminho);
        if (!rota) throw new ErroHttp(404, 'Rota não encontrada.');
        const resposta = await rota.fn({ usuario, corpo: await lerCorpo(req), url, params: rota.params, ip: ipDe(req) });
        if (resposta instanceof RespostaArquivo) return enviarArquivo(req, res, resposta);
        return json(res, 200, resposta);
      }

      if (req.method === 'GET' || req.method === 'HEAD') return servirTela(req, res, caminho);
      throw new ErroHttp(404, 'Não encontrado.');
    } catch (e) {
      // ErroHttp: status próprio. Regra do negócio (ex.: sábado): 409. Erro da Meta ou do Claude: 502.
      const publico = e instanceof ErroHttp || e instanceof ErroCofre;
      const status = publico ? e.status : e.regra ? 409 : e.externo ? 502 : 500;
      if (status >= 500) console.error(`[erro] ${req.method} ${caminho}: ${e.stack || e.message}`);
      // Erro que ninguém previu (banco, disco, bug): o detalhe fica só no log do servidor, nunca vai para a tela.
      const inesperado = status === 500 && !publico;
      if (!res.headersSent) return json(res, status, { erro: inesperado ? 'Erro inesperado no servidor. Tente de novo; se continuar, avise a Nodus.' : e.message || 'Erro inesperado.' });
      res.end();
    }
  }

  /** Porta interna: só as rotas do n8n, sem chave. Não passa pelo Traefik, só a rede Docker do n8n chega nela. */
  function lidarInterno(req, res) {
    const caminho = new URL(req.url, 'http://painel').pathname;
    if (caminho !== '/saude' && !caminho.startsWith('/api/n8n/')) return json(res, 404, { erro: 'Não encontrado.' });
    return lidar(req, res, { interno: true });
  }

  return {
    lidar,
    lidarInterno,
    avisar,
    fechar: () => {
      clearInterval(pingTimer);
      clearInterval(presencaTimer);
    },
  };
}
