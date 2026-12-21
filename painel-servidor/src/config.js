// Configuração do painel: o .env (segredos e números gerais) e o agentes.json (um bloco por agente vendido).
import fs from 'node:fs';
import path from 'node:path';
import { lerChaveDoCofre } from './segredo.js';

const env = process.env;

function numero(valor, padrao) {
  const n = Number(valor);
  return valor !== undefined && valor !== '' && Number.isFinite(n) ? n : padrao;
}

const PADRAO_POSTS = {
  ativo: false,
  catalogo: 'tecimob',
  site: '',
  sobre: '',
  horario: '11:00',
  dias: [0, 1, 2, 3, 4, 5],
  fuso: 'America/Sao_Paulo',
  semSabado: true,
  fotos: 6,
  modelo: 'claude-haiku-5-5',
};

function linkDoFluxo(valor, id) {
  const s = String(valor || '').trim();
  if (!s) return '';
  if (!/^https:\/\/[^\s"'<>]+$/i.test(s) || s.length > 300) throw new Error(`${id}: o "fluxo" precisa ser o link https do fluxo no n8n.`);
  return s;
}

/** Valida e completa a lista de agentes. Lança erro com a explicação do que está errado. */
export function normalizarAgentes(lista) {
  if (!Array.isArray(lista)) throw new Error('agentes.json precisa ser uma lista [ ... ].');
  const ids = new Set();
  const canais = new Set();
  return lista.map((a, i) => {
    const onde = `agente ${i + 1}`;
    if (!a || !/^[a-z0-9-]{2,40}$/.test(a.id || '')) throw new Error(`${onde}: "id" precisa ter só letras minúsculas, números e hífen (ex.: "telles").`);
    if (ids.has(a.id)) throw new Error(`O id "${a.id}" aparece duas vezes.`);
    ids.add(a.id);
    const canaisDoAgente = (a.canais || []).map((c, j) => {
      if (!['messenger', 'whatsapp'].includes(c.tipo)) throw new Error(`${a.id}, canal ${j + 1}: "tipo" é messenger ou whatsapp.`);
      if (!c.id) throw new Error(`${a.id}, canal ${j + 1}: falta o "id" (da Página ou do número).`);
      const chave = String(c.id);
      if (canais.has(chave)) throw new Error(`O canal ${chave} está em mais de um agente.`);
      canais.add(chave);
      return {
        tipo: c.tipo,
        id: chave,
        nome: String(c.nome || chave),
        numero: c.numero ? String(c.numero) : '',
        token: c.token ? String(c.token) : '',
        creci: c.creci ? String(c.creci) : '',
      };
    });
    const posts = { ...PADRAO_POSTS, ...(a.posts || {}) };
    posts.dias = (posts.dias || []).map(Number).filter((d) => d >= 0 && d <= 6 && !(posts.semSabado && d === 6));
    posts.fotos = Math.min(Math.max(numero(posts.fotos, 6), 1), 10);
    posts.site = String(posts.site || '').replace(/\/$/, '');
    if (posts.ativo && !posts.site) throw new Error(`${a.id}: posts ativos precisam do "site" do catálogo.`);
    return {
      id: a.id,
      nome: String(a.nome || a.id),
      cliente: String(a.cliente || ''),
      assinatura: numero(a.assinatura, 0),
      numero: a.numero ? String(a.numero) : '',
      workspace: a.workspace ? String(a.workspace) : '',
      canais: canaisDoAgente,
      posts,
      // true quando o fluxo do n8n já lê a base de conhecimento do painel (só então o cliente vê a aba Dados da empresa).
      conhecimento: a.conhecimento === true,
      // Link do fluxo deste agente no n8n (só para a equipe abrir).
      fluxo: linkDoFluxo(a.fluxo, a.id),
      empresa_id: a.empresa_id ? String(a.empresa_id) : null,
    };
  });
}

export function lerAgentes(arquivo) {
  if (!fs.existsSync(arquivo)) return [];
  let texto;
  try {
    texto = fs.readFileSync(arquivo, 'utf8');
  } catch (e) {
    throw new Error(`Não consegui ler ${arquivo} (${e.code || e.message}). Na VPS, rode: chown 1000:1000 agentes.json`);
  }
  let dados;
  try {
    dados = JSON.parse(texto);
  } catch (e) {
    throw new Error(`${arquivo} não é um JSON válido (${e.message}).`);
  }
  return normalizarAgentes(dados);
}

export function carregarConfig() {
  const agentesArquivo = env.AGENTES_ARQUIVO || './agentes.json';
  return {
    porta: numero(env.PORTA, 3000),
    portaInterna: numero(env.PORTA_INTERNA, 3001),
    // Quantos proxies há na frente do painel: 1 com o Traefik; 2 com Cloudflare na frente do Traefik (ver README).
    proxiesConfiaveis: String(env.PROXIES_CONFIAVEIS ?? '').trim() === '' ? 1 : Number(env.PROXIES_CONFIAVEIS),
    adminEmail: (env.ADMIN_EMAIL || '').trim().toLowerCase(),
    adminSenha: env.ADMIN_SENHA || '',
    n8nChave: env.N8N_API_KEY || '',
    // Cifra o segredo do TOTP no banco (src/segredo.js). Vazia: a verificação em duas etapas fica fechada.
    segredoChave: env.SEGREDO_CHAVE || '',
    anthropicChave: env.ANTHROPIC_API_KEY || '',
    anthropicAdminChave: env.ANTHROPIC_ADMIN_KEY || '',
    graphVersao: env.GRAPH_VERSAO || 'v26.0',
    humanAgentAprovado: env.HUMAN_AGENT_APROVADO === 'true',
    pausaHoras: numero(env.PAUSA_HORAS, 12),
    origens: (env.ORIGENS_PERMITIDAS || 'https://arthurfuturedev.github.io')
      .split(',')
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean),
    avisoChamadosUrl: env.AVISO_CHAMADOS_URL || '',
    painelUrl: (env.PAINEL_URL || 'https://arthurfuturedev.github.io/nodus/painel/').trim(),
    // Os agentes ficam no banco (src/registro.js). Este arquivo só é lido na primeira vez, para copiar.
    agentesArquivo,
    agentes: [],
    custos: {
      dolar: numero(env.DOLAR, 5.75),
      iof: numero(env.IOF, 0.035),
      taxaCobranca: numero(env.TAXA_COBRANCA, 0.0499),
      vps: numero(env.VPS_MENSAL, 42.99),
    },
    dbArquivo: env.DB_ARQUIVO || './dados/painel.db',
    // Prazo de guarda das conversas (meses sem nenhuma mensagem; 0 desliga) e quantas cópias diárias guardar.
    retencaoMeses: numero(env.RETENCAO_MESES, 24),
    backupsDias: numero(env.BACKUPS_DIAS, 14),
    // Logos e documentos das empresas: junto do banco, para entrar no mesmo backup.
    arquivosDir: env.ARQUIVOS_DIR || path.join(path.dirname(env.DB_ARQUIVO || './dados/painel.db'), 'arquivos'),
  };
}

export function validarConfig(config) {
  const faltando = [];
  if (!config.n8nChave || config.n8nChave.length < 24) faltando.push('N8N_API_KEY (mínimo 24 caracteres)');
  if (config.adminEmail && config.adminSenha.length < 10) faltando.push('ADMIN_SENHA (mínimo 10 caracteres)');
  const proxies = config.proxiesConfiaveis;
  if (proxies !== undefined && !(Number.isInteger(proxies) && proxies >= 0 && proxies <= 5)) {
    faltando.push('PROXIES_CONFIAVEIS (número inteiro de 0 a 5: 1 com o Traefik, 2 com Cloudflare na frente)');
  }
  try {
    lerChaveDoCofre(config.segredoChave);
  } catch (e) {
    faltando.push(e.message);
  }
  return faltando;
}
