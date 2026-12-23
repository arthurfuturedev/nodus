// Banco SQLite embutido no Node (node:sqlite). Um arquivo só, sem instalar nada.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { FUSO_DA_CONTA, mesAtual } from './tempo.js';

const ESQUEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS conversas (
  id INTEGER PRIMARY KEY,
  agente_id TEXT NOT NULL,
  canal TEXT NOT NULL,
  pagina_id TEXT NOT NULL,
  contato_id TEXT NOT NULL,
  contato_nome TEXT,
  agente_ativo INTEGER NOT NULL DEFAULT 1,
  nao_lidas INTEGER NOT NULL DEFAULT 0,
  ultima_msg TEXT,
  ultima_em INTEGER,
  ultima_entrada_em INTEGER,
  pausado_em INTEGER,
  humano_em INTEGER,
  telefone TEXT,
  resumo TEXT,
  resumo_por TEXT,
  resumo_em INTEGER,
  lead_temperatura TEXT,
  lead_motivo TEXT,
  lead_orcamento TEXT,
  lead_interesse TEXT,
  lead_manual INTEGER NOT NULL DEFAULT 0,
  lead_em INTEGER,
  lead_quente_em INTEGER,
  lead_nome TEXT,
  pausa_avisada INTEGER,
  passado_em INTEGER,
  equipe_em INTEGER,
  com_quem TEXT,
  criado_em INTEGER NOT NULL,
  UNIQUE (canal, pagina_id, contato_id)
);
CREATE INDEX IF NOT EXISTS conversas_agente ON conversas (agente_id, ultima_em);

CREATE TABLE IF NOT EXISTS mensagens (
  id INTEGER PRIMARY KEY,
  conversa_id INTEGER NOT NULL REFERENCES conversas(id) ON DELETE CASCADE,
  autor TEXT NOT NULL CHECK (autor IN ('cliente', 'agente', 'equipe')),
  texto TEXT NOT NULL,
  mid TEXT UNIQUE,
  usuario_id INTEGER,
  erro TEXT,
  anexos TEXT,
  criado_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mensagens_conversa ON mensagens (conversa_id, criado_em);

CREATE TABLE IF NOT EXISTS uso (
  id INTEGER PRIMARY KEY,
  agente_id TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('conversa', 'post')),
  conversa_id INTEGER,
  modelo TEXT,
  entrada INTEGER NOT NULL DEFAULT 0,
  saida INTEGER NOT NULL DEFAULT 0,
  cache_escrita INTEGER NOT NULL DEFAULT 0,
  cache_leitura INTEGER NOT NULL DEFAULT 0,
  custo_usd REAL,
  criado_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS uso_data ON uso (criado_em);

CREATE TABLE IF NOT EXISTS imoveis (
  agente_id TEXT NOT NULL,
  ref TEXT NOT NULL,
  url TEXT NOT NULL,
  titulo TEXT,
  tipo TEXT,
  bairro TEXT,
  cidade TEXT,
  preco REAL,
  preco_anterior REAL,
  quartos INTEGER,
  suites INTEGER,
  banheiros INTEGER,
  vagas INTEGER,
  area REAL,
  situacao TEXT,
  mcmv INTEGER NOT NULL DEFAULT 0,
  financiavel INTEGER NOT NULL DEFAULT 0,
  status TEXT,
  transacao TEXT,
  fotos TEXT NOT NULL DEFAULT '[]',
  descricao TEXT,
  atualizado_site INTEGER,
  visto_em INTEGER NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1,
  prioridade INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (agente_id, ref)
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY,
  agente_id TEXT NOT NULL,
  pagina_id TEXT NOT NULL,
  ref TEXT NOT NULL,
  texto TEXT NOT NULL,
  fb_post_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('publicado', 'erro')),
  erro TEXT,
  origem TEXT NOT NULL DEFAULT 'automatico',
  criado_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS posts_agente ON posts (agente_id, criado_em);

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  papel TEXT NOT NULL CHECK (papel IN ('nodus', 'cliente')),
  dono INTEGER NOT NULL DEFAULT 0,
  criado_em INTEGER NOT NULL,
  ultimo_acesso INTEGER
);

CREATE TABLE IF NOT EXISTS usuario_agentes (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  agente_id TEXT NOT NULL,
  PRIMARY KEY (usuario_id, agente_id)
);

CREATE TABLE IF NOT EXISTS sessoes (
  token_hash TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira_em INTEGER NOT NULL,
  criado_em INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chamados (
  id INTEGER PRIMARY KEY,
  agente_id TEXT NOT NULL,
  usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  assunto TEXT NOT NULL,
  categoria TEXT NOT NULL CHECK (categoria IN ('problema', 'alteracao', 'duvida', 'financeiro')),
  urgente INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto', 'andamento', 'resolvido')),
  novo_para_nodus INTEGER NOT NULL DEFAULT 1,
  novo_para_cliente INTEGER NOT NULL DEFAULT 0,
  criado_em INTEGER NOT NULL,
  atualizado_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS chamados_agente ON chamados (agente_id, atualizado_em);

CREATE TABLE IF NOT EXISTS chamado_mensagens (
  id INTEGER PRIMARY KEY,
  chamado_id INTEGER NOT NULL REFERENCES chamados(id) ON DELETE CASCADE,
  usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  lado TEXT NOT NULL CHECK (lado IN ('cliente', 'nodus')),
  texto TEXT NOT NULL,
  criado_em INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY,
  agente_id TEXT,
  tipo TEXT NOT NULL,
  texto TEXT NOT NULL,
  nivel TEXT NOT NULL DEFAULT 'info' CHECK (nivel IN ('info', 'aviso', 'erro')),
  conversa_id INTEGER,
  chamado_id INTEGER,
  custo_usd REAL,
  criado_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS eventos_data ON eventos (criado_em);
CREATE INDEX IF NOT EXISTS eventos_agente ON eventos (agente_id, criado_em);
CREATE INDEX IF NOT EXISTS eventos_conversa ON eventos (conversa_id);

CREATE TABLE IF NOT EXISTS ajustes (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);

-- Notas internas: só a equipe vê. Não vão para o cliente nem para o agente.
CREATE TABLE IF NOT EXISTS notas (
  id INTEGER PRIMARY KEY,
  conversa_id INTEGER NOT NULL REFERENCES conversas(id) ON DELETE CASCADE,
  usuario_id INTEGER,
  texto TEXT NOT NULL,
  criado_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notas_conversa ON notas (conversa_id, criado_em);

-- Respostas rápidas de cada agente (empresa): /endereco, /tabela, /agendar.
CREATE TABLE IF NOT EXISTS respostas_rapidas (
  id INTEGER PRIMARY KEY,
  agente_id TEXT NOT NULL,
  atalho TEXT NOT NULL,
  texto TEXT NOT NULL,
  atualizado_em INTEGER NOT NULL,
  UNIQUE (agente_id, atalho)
);

-- Empresas clientes da Nodus. Só os donos veem e mexem.
CREATE TABLE IF NOT EXISTS empresas (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  razao_social TEXT,
  cnpj TEXT,
  segmento TEXT NOT NULL DEFAULT 'outro',
  status TEXT NOT NULL DEFAULT 'implantacao' CHECK (status IN ('implantacao', 'ativa', 'pausada', 'arquivada')),
  responsavel TEXT,
  telefone TEXT,
  email TEXT,
  endereco TEXT,
  cidade TEXT,
  uf TEXT,
  cep TEXT,
  vencimento INTEGER,
  observacoes TEXT,
  logo TEXT,
  criado_em INTEGER NOT NULL,
  atualizado_em INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS empresas_cnpj ON empresas (cnpj) WHERE cnpj IS NOT NULL;

-- Desde quando cada empresa está em cada situação: a sobra de um mês usa a situação daquele mês.
CREATE TABLE IF NOT EXISTS empresas_situacao (
  id INTEGER PRIMARY KEY,
  empresa_id TEXT NOT NULL,
  status TEXT NOT NULL,
  desde INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS empresas_situacao_empresa ON empresas_situacao (empresa_id, desde);

-- Mensalidade de cada agente a partir de cada mês ("AAAA-MM"): um aumento não muda os meses anteriores.
CREATE TABLE IF NOT EXISTS mensalidades (
  agente_id TEXT NOT NULL,
  mes TEXT NOT NULL,
  valor REAL NOT NULL,
  PRIMARY KEY (agente_id, mes)
);

-- Agentes vendidos: o mesmo formato do antigo agentes.json, em JSON (com os tokens, que nunca saem pela API).
CREATE TABLE IF NOT EXISTS agentes (
  id TEXT PRIMARY KEY,
  empresa_id TEXT,
  dados TEXT NOT NULL,
  criado_em INTEGER NOT NULL,
  atualizado_em INTEGER NOT NULL
);

-- Documentos da empresa (cartão CNPJ, contrato social). O arquivo fica na pasta de dados.
CREATE TABLE IF NOT EXISTS documentos (
  id INTEGER PRIMARY KEY,
  empresa_id TEXT NOT NULL,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL,
  mime TEXT NOT NULL,
  tamanho INTEGER NOT NULL,
  arquivo TEXT NOT NULL,
  usuario_id INTEGER,
  criado_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS documentos_empresa ON documentos (empresa_id, criado_em);
`;

const COLUNAS_EMPRESA = new Set(['id', 'nome', 'razao_social', 'cnpj', 'segmento', 'status', 'responsavel', 'telefone', 'email', 'endereco', 'cidade', 'uf', 'cep', 'vencimento', 'observacoes', 'logo']);

// node:sqlite não aceita undefined nem boolean: converte antes de gravar.
function v(valor) {
  if (valor === undefined) return null;
  if (typeof valor === 'boolean') return valor ? 1 : 0;
  return valor;
}

// anexos é guardado como JSON.
function lerMensagem(m) {
  if (!m || !m.anexos) return m;
  try {
    return { ...m, anexos: JSON.parse(m.anexos) };
  } catch {
    return { ...m, anexos: null };
  }
}

export function abrirBanco(arquivo) {
  if (arquivo !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(arquivo)), { recursive: true });
  const db = new DatabaseSync(arquivo);
  db.exec(ESQUEMA);
  // Colunas novas em bancos antigos.
  const colunas = (tabela) => new Set(db.prepare(`PRAGMA table_info(${tabela})`).all().map((c) => c.name));
  if (!colunas('posts').has('foto')) db.exec('ALTER TABLE posts ADD COLUMN foto TEXT');
  if (!colunas('mensagens').has('anexos')) db.exec('ALTER TABLE mensagens ADD COLUMN anexos TEXT');
  if (!colunas('usuarios').has('empresa_id')) db.exec('ALTER TABLE usuarios ADD COLUMN empresa_id TEXT');
  const colunasConversa = colunas('conversas');
  for (const [nome, tipo] of [
    ['humano_em', 'INTEGER'], ['telefone', 'TEXT'], ['resumo', 'TEXT'], ['resumo_por', 'TEXT'], ['resumo_em', 'INTEGER'],
    ['lead_temperatura', 'TEXT'], ['lead_motivo', 'TEXT'], ['lead_orcamento', 'TEXT'], ['lead_interesse', 'TEXT'],
    ['lead_manual', 'INTEGER NOT NULL DEFAULT 0'], ['lead_em', 'INTEGER'], ['lead_quente_em', 'INTEGER'],
    // lead_nome: o nome que o cliente disse (contato_nome pode ser só o do Facebook). pausa_avisada: 0 = o cliente ainda não foi avisado desta passagem.
    ['lead_nome', 'TEXT'], ['pausa_avisada', 'INTEGER'],
    // passado_em: última passagem para a equipe. equipe_em: última resposta da equipe. com_quem: quem assumiu ou respondeu por último.
    ['passado_em', 'INTEGER'], ['equipe_em', 'INTEGER'], ['com_quem', 'TEXT'],
  ]) {
    if (!colunasConversa.has(nome)) db.exec(`ALTER TABLE conversas ADD COLUMN ${nome} ${tipo}`);
  }
  acertarHistoricoDeSituacao(db);
  acertarMensalidades(db);
  return criarRepositorio(db);
}

/**
 * Empresa sem histórico (banco antigo): vale a situação de hoje desde o cadastro. A arquivada esteve ativa até a última mudança.
 * Situação diferente do histórico (uma versão antiga do painel mudou sem gravar): entra a de hoje, na data da mudança.
 */
function acertarHistoricoDeSituacao(db) {
  const ultima = db.prepare('SELECT status FROM empresas_situacao WHERE empresa_id = ? ORDER BY desde DESC, id DESC LIMIT 1');
  const gravar = db.prepare('INSERT INTO empresas_situacao (empresa_id, status, desde) VALUES (?, ?, ?)');
  for (const e of db.prepare('SELECT id, status, criado_em, atualizado_em FROM empresas').all()) {
    const antes = ultima.get(e.id)?.status;
    if (antes === e.status) continue;
    if (!antes) gravar.run(e.id, e.status === 'arquivada' ? 'ativa' : e.status, e.criado_em);
    if (antes || e.status === 'arquivada') gravar.run(e.id, e.status, e.atualizado_em);
  }
}

/**
 * Agente sem histórico: a mensalidade do cadastro vale desde o mês em que ele entrou.
 * Cadastro com um valor que o histórico nunca teve: uma versão antiga do painel mudou sem gravar, e entra no mês atual.
 */
function acertarMensalidades(db) {
  const deAntes = db.prepare('SELECT mes, valor FROM mensalidades WHERE agente_id = ? AND mes <= ?');
  const gravar = db.prepare('INSERT OR REPLACE INTO mensalidades (agente_id, mes, valor) VALUES (?, ?, ?)');
  const temHistorico = db.prepare('SELECT 1 FROM mensalidades WHERE agente_id = ? LIMIT 1');
  const atual = mesAtual(Date.now(), FUSO_DA_CONTA);
  for (const a of db.prepare('SELECT id, dados, criado_em FROM agentes').all()) {
    const valor = Number(JSON.parse(a.dados).assinatura) || 0;
    if (!temHistorico.get(a.id)) gravar.run(a.id, mesAtual(a.criado_em, FUSO_DA_CONTA), valor);
    else if (!deAntes.all(a.id, atual).some((m) => m.valor === valor)) gravar.run(a.id, atual, valor);
  }
}

function lerImovel(linha) {
  if (!linha) return null;
  return { ...linha, mcmv: !!linha.mcmv, financiavel: !!linha.financiavel, ativo: !!linha.ativo, fotos: JSON.parse(linha.fotos || '[]') };
}

function lerConversa(linha) {
  if (!linha) return null;
  return { ...linha, agente_ativo: !!linha.agente_ativo };
}

/**
 * Quem tem de agir nesta conversa:
 * ia (o agente atende), esperando_equipe (passada e ninguém assumiu), com_equipe (alguém assumiu ou respondeu),
 * esperando_resposta (está com alguém, o cliente escreveu depois e ninguém respondeu).
 */
export function situacaoDaConversa(c) {
  if (c.humano_em) return 'esperando_equipe';
  if (c.agente_ativo) return 'ia';
  const entrada = c.ultima_entrada_em;
  if (!entrada) return 'com_equipe';
  // Depois de uma passagem, só conta o que o cliente escreveu depois dela. O aviso automático da pausa não é resposta de gente.
  const semResposta = entrada > (c.equipe_em || 0) && (c.passado_em ? entrada > c.passado_em : entrada >= (c.ultima_em || 0));
  return semResposta ? 'esperando_resposta' : 'com_equipe';
}
export const esperaGente = (c) => ['esperando_equipe', 'esperando_resposta'].includes(situacaoDaConversa(c));

function criarRepositorio(db) {
  const q = (sql) => db.prepare(sql);
  const sql = {
    gravarSituacao: q('INSERT INTO empresas_situacao (empresa_id, status, desde) VALUES (?, ?, ?)'),
    situacaoEm: q('SELECT status FROM empresas_situacao WHERE empresa_id = ? AND desde < ? ORDER BY desde DESC, id DESC LIMIT 1'),
    agenteCriadoEm: q('SELECT criado_em FROM agentes WHERE id = ?'),
    mensalidadeEm: q('SELECT valor FROM mensalidades WHERE agente_id = ? AND mes <= ? ORDER BY mes DESC LIMIT 1'),
    mensalidades: q('SELECT mes, valor FROM mensalidades WHERE agente_id = ? ORDER BY mes'),
    apagarMensalidades: q('DELETE FROM mensalidades WHERE agente_id = ? AND mes >= ?'),
    gravarMensalidade: q('INSERT INTO mensalidades (agente_id, mes, valor) VALUES (?, ?, ?)'),
    ultimaResposta: q("SELECT MAX(criado_em) AS em FROM mensagens WHERE conversa_id = ? AND autor <> 'cliente' AND erro IS NULL"),
    primeiraDoCliente: q("SELECT MIN(criado_em) AS em FROM mensagens WHERE conversa_id = ? AND autor = 'cliente' AND criado_em > ?"),
    acharConversa: q('SELECT * FROM conversas WHERE canal = ? AND pagina_id = ? AND contato_id = ?'),
    conversaPorId: q('SELECT * FROM conversas WHERE id = ?'),
    criarConversa: q('INSERT INTO conversas (agente_id, canal, pagina_id, contato_id, contato_nome, criado_em) VALUES (?, ?, ?, ?, ?, ?)'),
    nomearConversa: q("UPDATE conversas SET contato_nome = ? WHERE id = ? AND (contato_nome IS NULL OR contato_nome = '')"),
    inserirMensagem: q('INSERT OR IGNORE INTO mensagens (conversa_id, autor, texto, mid, usuario_id, erro, anexos, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    aposCliente: q('UPDATE conversas SET ultima_msg = ?, ultima_em = ?, ultima_entrada_em = ?, nao_lidas = nao_lidas + 1 WHERE id = ?'),
    aposResposta: q('UPDATE conversas SET ultima_msg = ?, ultima_em = ? WHERE id = ?'),
    // Resposta da equipe ou "Eu respondo": a conversa fica com a equipe e sai o aviso de "passado ao corretor".
    // Resposta pelo app da Meta vem sem usuário: fica o nome de quem já estava com a conversa.
    pausarPelaEquipe: q('UPDATE conversas SET agente_ativo = 0, pausado_em = ?1, equipe_em = ?1, humano_em = NULL, com_quem = COALESCE((SELECT nome FROM usuarios WHERE id = ?2), com_quem) WHERE id = ?3'),
    assumir: q('UPDATE conversas SET agente_ativo = 0, pausado_em = ?, humano_em = NULL, com_quem = COALESCE(?, com_quem) WHERE id = ?'),
    devolver: q('UPDATE conversas SET agente_ativo = 1, pausado_em = NULL, humano_em = NULL, passado_em = NULL, com_quem = NULL WHERE id = ?'),
    // O agente passou o cliente: a equipe assume na hora. É a mesma pausa do botão, então "Devolver" e o prazo valem aqui também.
    passarParaEquipe: q('UPDATE conversas SET agente_ativo = 0, pausado_em = ?1, humano_em = ?1, passado_em = ?1, com_quem = NULL, pausa_avisada = 0 WHERE id = ?2'),
    avisarDaPausa: q('UPDATE conversas SET pausa_avisada = 1 WHERE id = ? AND humano_em IS NOT NULL AND pausa_avisada = 0'),
    jaPassou: q("SELECT 1 FROM eventos WHERE conversa_id = ? AND tipo IN ('visita', 'resumo') LIMIT 1"),
    marcarLida: q('UPDATE conversas SET nao_lidas = 0 WHERE id = ?'),
    mensagens: q(`SELECT m.*, u.nome AS usuario_nome FROM (
        SELECT * FROM mensagens WHERE conversa_id = ? ORDER BY criado_em DESC, id DESC LIMIT ?
      ) m LEFT JOIN usuarios u ON u.id = m.usuario_id ORDER BY m.criado_em, m.id`),
    inserirUso: q(`INSERT INTO uso (agente_id, tipo, conversa_id, modelo, entrada, saida, cache_escrita, cache_leitura, custo_usd, criado_em)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    imovel: q('SELECT * FROM imoveis WHERE agente_id = ? AND ref = ?'),
    upsertImovel: q(`
      INSERT INTO imoveis (agente_id, ref, url, titulo, tipo, bairro, cidade, preco, preco_anterior, quartos, suites, banheiros, vagas,
        area, situacao, mcmv, financiavel, status, transacao, fotos, descricao, atualizado_site, visto_em, ativo)
      VALUES ($agente_id, $ref, $url, $titulo, $tipo, $bairro, $cidade, $preco, $preco_anterior, $quartos, $suites, $banheiros, $vagas,
        $area, $situacao, $mcmv, $financiavel, $status, $transacao, $fotos, $descricao, $atualizado_site, $visto_em, 1)
      ON CONFLICT (agente_id, ref) DO UPDATE SET url = excluded.url, titulo = excluded.titulo, tipo = excluded.tipo,
        bairro = excluded.bairro, cidade = excluded.cidade, preco = excluded.preco, preco_anterior = excluded.preco_anterior,
        quartos = excluded.quartos, suites = excluded.suites, banheiros = excluded.banheiros, vagas = excluded.vagas,
        area = excluded.area, situacao = excluded.situacao, mcmv = excluded.mcmv, financiavel = excluded.financiavel,
        status = excluded.status, transacao = excluded.transacao, fotos = excluded.fotos, descricao = excluded.descricao,
        atualizado_site = excluded.atualizado_site, visto_em = excluded.visto_em, ativo = 1`),
    desativarAusentes: q('UPDATE imoveis SET ativo = 0 WHERE agente_id = ? AND visto_em < ?'),
    imoveisAtivos: q('SELECT * FROM imoveis WHERE agente_id = ? AND ativo = 1'),
    definirPrioridade: q('UPDATE imoveis SET prioridade = ? WHERE agente_id = ? AND ref = ?'),
    resumoCatalogo: q('SELECT COUNT(*) AS total, SUM(ativo) AS ativos, MAX(visto_em) AS atualizado_em FROM imoveis WHERE agente_id = ?'),
    inserirPost: q('INSERT INTO posts (agente_id, pagina_id, ref, texto, fb_post_id, status, erro, origem, criado_em, foto) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    fotosDoImovel: q('SELECT fotos FROM imoveis WHERE agente_id = ? AND ref = ?'),
    postsDesde: q("SELECT pagina_id, ref, criado_em FROM posts WHERE agente_id = ? AND status = 'publicado' AND criado_em >= ?"),
    ultimosPosts: q(`SELECT p.*, i.titulo, i.bairro FROM posts p LEFT JOIN imoveis i ON i.agente_id = p.agente_id AND i.ref = p.ref
      WHERE p.agente_id = ? ORDER BY p.criado_em DESC LIMIT ?`),
    postouDesde: q("SELECT COUNT(*) AS n FROM posts WHERE pagina_id = ? AND status = 'publicado' AND criado_em >= ?"),
    ajuste: q('SELECT valor FROM ajustes WHERE chave = ?'),
    salvarAjuste: q('INSERT INTO ajustes (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor'),

    contarUsuarios: q('SELECT COUNT(*) AS n FROM usuarios'),
    usuarioPorEmail: q('SELECT * FROM usuarios WHERE email = ?'),
    usuarioPorId: q('SELECT * FROM usuarios WHERE id = ?'),
    criarUsuario: q('INSERT INTO usuarios (nome, email, senha_hash, papel, dono, criado_em, empresa_id) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    atualizarUsuario: q('UPDATE usuarios SET nome = ?, papel = ? WHERE id = ?'),
    trocarSenha: q('UPDATE usuarios SET senha_hash = ? WHERE id = ?'),
    apagarUsuario: q('DELETE FROM usuarios WHERE id = ?'),
    registrarAcesso: q('UPDATE usuarios SET ultimo_acesso = ? WHERE id = ?'),
    agentesDoUsuario: q('SELECT agente_id FROM usuario_agentes WHERE usuario_id = ?'),
    limparAgentesDoUsuario: q('DELETE FROM usuario_agentes WHERE usuario_id = ?'),
    darAgente: q('INSERT OR IGNORE INTO usuario_agentes (usuario_id, agente_id) VALUES (?, ?)'),
    listarUsuarios: q('SELECT id, nome, email, papel, dono, criado_em, ultimo_acesso, empresa_id FROM usuarios ORDER BY dono DESC, papel DESC, nome'),
    empresa: q('SELECT * FROM empresas WHERE id = ?'),
    empresaPorCnpj: q('SELECT * FROM empresas WHERE cnpj = ?'),
    listarEmpresas: q("SELECT * FROM empresas ORDER BY status = 'arquivada', nome COLLATE NOCASE"),
    listarAgentesSalvos: q('SELECT * FROM agentes ORDER BY criado_em, id'),
    salvarAgente: q(`INSERT INTO agentes (id, empresa_id, dados, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET empresa_id = excluded.empresa_id, dados = excluded.dados, atualizado_em = excluded.atualizado_em`),
    documentos: q('SELECT d.*, u.nome AS usuario_nome FROM documentos d LEFT JOIN usuarios u ON u.id = d.usuario_id WHERE d.empresa_id = ? ORDER BY d.criado_em DESC, d.id DESC'),
    documento: q('SELECT * FROM documentos WHERE id = ?'),
    criarDocumento: q('INSERT INTO documentos (empresa_id, nome, tipo, mime, tamanho, arquivo, usuario_id, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    apagarDocumento: q('DELETE FROM documentos WHERE id = ?'),
    usuariosDaEmpresa: q('SELECT id, nome, email, papel, criado_em, ultimo_acesso, empresa_id FROM usuarios WHERE empresa_id = ? ORDER BY nome'),
    definirEmpresaDoUsuario: q('UPDATE usuarios SET empresa_id = ? WHERE id = ?'),
    apagarSessoesDaEmpresa: q('DELETE FROM sessoes WHERE usuario_id IN (SELECT id FROM usuarios WHERE empresa_id = ?)'),
    criarChamado: q(`INSERT INTO chamados (agente_id, usuario_id, assunto, categoria, urgente, status, novo_para_nodus, novo_para_cliente, criado_em, atualizado_em)
      VALUES (?, ?, ?, ?, ?, 'aberto', ?, ?, ?, ?)`),
    chamado: q(`SELECT c.*, u.nome AS autor_nome FROM chamados c LEFT JOIN usuarios u ON u.id = c.usuario_id WHERE c.id = ?`),
    inserirMensagemChamado: q('INSERT INTO chamado_mensagens (chamado_id, usuario_id, lado, texto, criado_em) VALUES (?, ?, ?, ?, ?)'),
    mensagensDoChamado: q(`SELECT m.*, u.nome AS usuario_nome FROM chamado_mensagens m LEFT JOIN usuarios u ON u.id = m.usuario_id
      WHERE m.chamado_id = ? ORDER BY m.criado_em, m.id`),
    aposMensagemDoCliente: q("UPDATE chamados SET novo_para_nodus = 1, atualizado_em = ?, status = CASE WHEN status = 'resolvido' THEN 'aberto' ELSE status END WHERE id = ?"),
    aposMensagemDaNodus: q('UPDATE chamados SET novo_para_cliente = 1, atualizado_em = ? WHERE id = ?'),
    statusDoChamado: q('UPDATE chamados SET status = ?, atualizado_em = ?, novo_para_cliente = CASE WHEN ? = 1 THEN 1 ELSE novo_para_cliente END WHERE id = ?'),
    lidoPelaNodus: q('UPDATE chamados SET novo_para_nodus = 0 WHERE id = ?'),
    lidoPeloCliente: q('UPDATE chamados SET novo_para_cliente = 0 WHERE id = ?'),
    criarSessao: q('INSERT INTO sessoes (token_hash, usuario_id, expira_em, criado_em) VALUES (?, ?, ?, ?)'),
    sessao: q('SELECT * FROM sessoes WHERE token_hash = ? AND expira_em > ?'),
    apagarSessao: q('DELETE FROM sessoes WHERE token_hash = ?'),
    apagarSessoesDoUsuario: q('DELETE FROM sessoes WHERE usuario_id = ?'),
    apagarOutrasSessoes: q('DELETE FROM sessoes WHERE usuario_id = ? AND token_hash <> ?'),
    limparSessoesVencidas: q('DELETE FROM sessoes WHERE expira_em <= ?'),
  };

  return {
    db,

    /** Acha ou cria a conversa. */
    conversa({ agente_id, canal, pagina_id, contato_id, contato_nome }, agora = Date.now()) {
      let linha = sql.acharConversa.get(canal, String(pagina_id), String(contato_id));
      if (!linha) {
        const r = sql.criarConversa.run(agente_id, canal, String(pagina_id), String(contato_id), v(contato_nome) ?? null, agora);
        linha = sql.conversaPorId.get(r.lastInsertRowid);
      } else if (contato_nome && !linha.contato_nome) {
        sql.nomearConversa.run(contato_nome, linha.id);
        linha = sql.conversaPorId.get(linha.id);
      }
      return lerConversa(linha);
    },

    conversaPorId(id) {
      return lerConversa(sql.conversaPorId.get(Number(id)));
    },

    /** Só acha, não cria. */
    acharConversa({ canal, pagina_id, contato_id }) {
      return lerConversa(sql.acharConversa.get(canal, String(pagina_id), String(contato_id)));
    },

    /** O fluxo passou o cliente para um humano (visita, resumo para o corretor): entra na fila e o agente pausa. */
    passarParaEquipe(id, agora = Date.now()) {
      sql.passarParaEquipe.run(agora, Number(id));
      return lerConversa(sql.conversaPorId.get(Number(id)));
    },

    /** true uma única vez por passagem, e só enquanto ninguém da equipe assumiu ou respondeu. */
    avisarDaPausa(id) {
      return sql.avisarDaPausa.run(Number(id)).changes > 0;
    },

    /** O corretor já recebeu este cliente alguma vez? */
    jaPassou(id) {
      return Boolean(sql.jaPassou.get(Number(id)));
    },

    nomearConversa(id, nome) {
      sql.nomearConversa.run(nome, Number(id));
    },

    /** Grava uma mensagem. Retorna o id, ou null se o mid já existia (reenvio do webhook). Mensagem da equipe pausa o agente. */
    // anexos: { cards: [{ titulo, subtitulo, link, foto }] } quando o agente mandou um carrossel de imóveis.
    registrarMensagem({ conversa_id, autor, texto, mid = null, usuario_id = null, erro = null, anexos = null }, agora = Date.now()) {
      const r = sql.inserirMensagem.run(conversa_id, autor, texto, v(mid), v(usuario_id), v(erro), anexos ? JSON.stringify(anexos) : null, agora);
      if (r.changes === 0) return null;
      if (!erro) {
        if (autor === 'cliente') sql.aposCliente.run(texto, agora, agora, conversa_id);
        else sql.aposResposta.run(texto, agora, conversa_id);
        if (autor === 'equipe') sql.pausarPelaEquipe.run(agora, v(usuario_id), conversa_id);
      }
      return Number(r.lastInsertRowid);
    },

    /** quem: nome de quem assumiu. */
    definirAgente(id, ativo, agora = Date.now(), quem = null) {
      if (ativo) sql.devolver.run(Number(id));
      else sql.assumir.run(agora, quem, Number(id));
      return lerConversa(sql.conversaPorId.get(Number(id)));
    },

    marcarLida(id) {
      sql.marcarLida.run(Number(id));
    },

    listarConversas({ agentes, pagina_id, busca, limite = 300 }) {
      if (!agentes.length) return [];
      const filtros = [`agente_id IN (${agentes.map(() => '?').join(',')})`];
      const args = [...agentes];
      if (pagina_id) {
        filtros.push('pagina_id = ?');
        args.push(String(pagina_id));
      }
      if (busca) {
        filtros.push('(contato_nome LIKE ? OR ultima_msg LIKE ?)');
        args.push(`%${busca}%`, `%${busca}%`);
      }
      const buscar = (mais, fim) => db.prepare(`SELECT * FROM conversas WHERE ${filtros.concat(mais).join(' AND ')} ORDER BY ultima_em DESC NULLS LAST ${fim}`);
      const lista = buscar([], 'LIMIT ?').all(...args, limite);
      // Quem espera a equipe há muito tempo não pode sair da lista porque chegaram conversas mais novas.
      if (lista.length === limite) {
        const ids = new Set(lista.map((c) => c.id));
        lista.push(...buscar('(agente_ativo = 0 OR humano_em IS NOT NULL)', '').all(...args).filter((c) => !ids.has(c.id) && esperaGente(c)));
      }
      return lista.map(lerConversa);
    },

    /** Desde quando o cliente espera gente: da passagem, ou da primeira mensagem dele que ficou sem resposta. null: não espera. */
    esperandoDesde(c) {
      const situacao = situacaoDaConversa(c);
      if (situacao === 'esperando_equipe') return c.humano_em;
      if (situacao !== 'esperando_resposta') return null;
      const respondido = Math.max(c.equipe_em || 0, c.passado_em || sql.ultimaResposta.get(c.id).em || 0);
      return sql.primeiraDoCliente.get(c.id, respondido).em ?? c.ultima_entrada_em;
    },

    mensagens(conversa_id, limite = 200) {
      return sql.mensagens.all(Number(conversa_id), limite).map(lerMensagem);
    },

    /** As últimas `limite` mensagens antes da mensagem `antes` (id), para carregar ao rolar. Traz uma a mais para saber se há mais. */
    mensagensAntes(conversa_id, antes, limite = 50) {
      const ref = antes ? db.prepare('SELECT criado_em, id FROM mensagens WHERE id = ? AND conversa_id = ?').get(Number(antes), Number(conversa_id)) : null;
      const linhas = ref
        ? db
            .prepare(`SELECT m.*, u.nome AS usuario_nome FROM (
                SELECT * FROM mensagens WHERE conversa_id = ? AND (criado_em < ? OR (criado_em = ? AND id < ?))
                ORDER BY criado_em DESC, id DESC LIMIT ?
              ) m LEFT JOIN usuarios u ON u.id = m.usuario_id ORDER BY m.criado_em, m.id`)
            .all(Number(conversa_id), ref.criado_em, ref.criado_em, ref.id, limite + 1)
        : sql.mensagens.all(Number(conversa_id), limite + 1);
      const tem_mais = linhas.length > limite;
      return { mensagens: (tem_mais ? linhas.slice(1) : linhas).map(lerMensagem), tem_mais };
    },

    // ---------- Dados do contato (painel lateral) ----------
    atualizarContato(id, { contato_nome, telefone, resumo }, agora = Date.now()) {
      const atual = sql.conversaPorId.get(Number(id));
      if (!atual) return null;
      db.prepare('UPDATE conversas SET contato_nome = ?, telefone = ? WHERE id = ?').run(
        contato_nome === undefined ? atual.contato_nome : v(contato_nome),
        telefone === undefined ? atual.telefone : v(telefone),
        Number(id),
      );
      if (resumo !== undefined && resumo !== (atual.resumo || null)) {
        db.prepare("UPDATE conversas SET resumo = ?, resumo_por = 'equipe', resumo_em = ? WHERE id = ?").run(v(resumo), agora, Number(id));
      }
      return lerConversa(sql.conversaPorId.get(Number(id)));
    },

    /** O fluxo (n8n) manda dados que descobriu. Não sobrescreve o que a equipe escreveu à mão. */
    dadosDoFluxo(id, { contato_nome, telefone, resumo }, agora = Date.now()) {
      const atual = sql.conversaPorId.get(Number(id));
      if (!atual) return null;
      if (contato_nome && !atual.contato_nome) sql.nomearConversa.run(contato_nome, Number(id));
      if (telefone && !atual.telefone) db.prepare('UPDATE conversas SET telefone = ? WHERE id = ?').run(telefone, Number(id));
      if (resumo && atual.resumo_por !== 'equipe') db.prepare("UPDATE conversas SET resumo = ?, resumo_por = 'agente', resumo_em = ? WHERE id = ?").run(resumo, agora, Number(id));
      return lerConversa(sql.conversaPorId.get(Number(id)));
    },

    // ---------- Classificação do lead (Quente, Morno, Frio) ----------
    /**
     * Leitura automática. Se alguém da equipe ajustou a temperatura à mão, ela fica; orçamento e interesse
     * só são trocados quando vêm preenchidos. Devolve virouQuente na primeira vez que o lead fica quente.
     */
    leadDoFluxo(id, { temperatura, motivo, orcamento, interesse, nome }, agora = Date.now()) {
      const atual = sql.conversaPorId.get(Number(id));
      if (!atual) return null;
      const manual = Boolean(atual.lead_manual);
      const nova = manual || !temperatura ? atual.lead_temperatura : temperatura;
      const virouQuente = nova === 'QUENTE' && !atual.lead_quente_em;
      db.prepare(
        `UPDATE conversas SET lead_temperatura = ?, lead_motivo = ?, lead_orcamento = COALESCE(?, lead_orcamento),
           lead_interesse = COALESCE(?, lead_interesse), lead_nome = COALESCE(?, lead_nome), lead_em = ?, lead_quente_em = CASE WHEN ? THEN ? ELSE lead_quente_em END WHERE id = ?`,
      ).run(nova, manual ? atual.lead_motivo : v(motivo), v(orcamento), v(interesse), v(nome), agora, virouQuente ? 1 : 0, agora, Number(id));
      return { conversa: lerConversa(sql.conversaPorId.get(Number(id))), virouQuente, antes: atual.lead_temperatura };
    },

    /** Ajuste da equipe com 1 clique. temperatura null devolve a classificação à leitura automática. */
    leadManual(id, temperatura, agora = Date.now()) {
      if (temperatura === null) {
        // Sem data de leitura até a próxima: a tela mostra que quem decide agora é a leitura automática.
        db.prepare('UPDATE conversas SET lead_manual = 0, lead_em = NULL WHERE id = ?').run(Number(id));
      } else {
        db.prepare('UPDATE conversas SET lead_temperatura = ?, lead_manual = 1, lead_em = ?, lead_quente_em = CASE WHEN ? = \'QUENTE\' THEN COALESCE(lead_quente_em, ?) ELSE lead_quente_em END WHERE id = ?').run(
          temperatura, agora, temperatura, agora, Number(id),
        );
      }
      return lerConversa(sql.conversaPorId.get(Number(id)));
    },

    // ---------- Notas internas ----------
    notas(conversa_id) {
      return db
        .prepare('SELECT n.id, n.conversa_id, n.usuario_id, n.texto, n.criado_em, u.nome AS usuario_nome FROM notas n LEFT JOIN usuarios u ON u.id = n.usuario_id WHERE n.conversa_id = ? ORDER BY n.criado_em, n.id')
        .all(Number(conversa_id));
    },
    contarNotas(conversa_ids) {
      if (!conversa_ids.length) return new Map();
      const linhas = db.prepare(`SELECT conversa_id, COUNT(*) AS n FROM notas WHERE conversa_id IN (${conversa_ids.map(() => '?').join(',')}) GROUP BY conversa_id`).all(...conversa_ids.map(Number));
      return new Map(linhas.map((l) => [l.conversa_id, l.n]));
    },
    criarNota({ conversa_id, usuario_id, texto }, agora = Date.now()) {
      return Number(db.prepare('INSERT INTO notas (conversa_id, usuario_id, texto, criado_em) VALUES (?, ?, ?, ?)').run(Number(conversa_id), v(usuario_id), texto, agora).lastInsertRowid);
    },
    nota(id) {
      return db.prepare('SELECT * FROM notas WHERE id = ?').get(Number(id)) || null;
    },
    apagarNota(id) {
      db.prepare('DELETE FROM notas WHERE id = ?').run(Number(id));
    },

    // ---------- Respostas rápidas ----------
    respostasRapidas(agentes) {
      if (!agentes.length) return [];
      return db.prepare(`SELECT * FROM respostas_rapidas WHERE agente_id IN (${agentes.map(() => '?').join(',')}) ORDER BY atalho`).all(...agentes);
    },
    respostaRapida(id) {
      return db.prepare('SELECT * FROM respostas_rapidas WHERE id = ?').get(Number(id)) || null;
    },
    respostaPorAtalho(agente_id, atalho) {
      return db.prepare('SELECT * FROM respostas_rapidas WHERE agente_id = ? AND atalho = ?').get(agente_id, atalho) || null;
    },
    salvarRespostaRapida({ id, agente_id, atalho, texto }, agora = Date.now()) {
      if (id) {
        db.prepare('UPDATE respostas_rapidas SET atalho = ?, texto = ?, atualizado_em = ? WHERE id = ?').run(atalho, texto, agora, Number(id));
        return Number(id);
      }
      return Number(db.prepare('INSERT INTO respostas_rapidas (agente_id, atalho, texto, atualizado_em) VALUES (?, ?, ?, ?)').run(agente_id, atalho, texto, agora).lastInsertRowid);
    },
    apagarRespostaRapida(id) {
      db.prepare('DELETE FROM respostas_rapidas WHERE id = ?').run(Number(id));
    },

    registrarUso({ agente_id, tipo, conversa_id = null, modelo = null, entrada = 0, saida = 0, cache_escrita = 0, cache_leitura = 0, custo_usd = null }, agora = Date.now()) {
      sql.inserirUso.run(agente_id, tipo, v(conversa_id), v(modelo), entrada, saida, cache_escrita, cache_leitura, v(custo_usd), agora);
    },

    usoNoIntervalo(inicio, fim, agentes) {
      return db
        .prepare(`SELECT * FROM uso WHERE criado_em >= ? AND criado_em < ? AND agente_id IN (${agentes.map(() => '?').join(',') || "''"}) ORDER BY criado_em`)
        .all(inicio, fim, ...agentes);
    },

    postsNoIntervalo(inicio, fim, agentes) {
      return db
        .prepare(`SELECT * FROM posts WHERE status = 'publicado' AND criado_em >= ? AND criado_em < ? AND agente_id IN (${agentes.map(() => '?').join(',') || "''"})`)
        .all(inicio, fim, ...agentes);
    },

    salvarImovel(agente_id, imovel, vistoEm = Date.now()) {
      sql.upsertImovel.run({
        agente_id,
        ref: imovel.ref,
        url: imovel.url,
        titulo: v(imovel.titulo),
        tipo: v(imovel.tipo),
        bairro: v(imovel.bairro),
        cidade: v(imovel.cidade),
        preco: v(imovel.preco),
        preco_anterior: v(imovel.preco_anterior),
        quartos: v(imovel.quartos),
        suites: v(imovel.suites),
        banheiros: v(imovel.banheiros),
        vagas: v(imovel.vagas),
        area: v(imovel.area),
        situacao: v(imovel.situacao),
        mcmv: imovel.mcmv ? 1 : 0,
        financiavel: imovel.financiavel ? 1 : 0,
        status: v(imovel.status),
        transacao: v(imovel.transacao),
        fotos: JSON.stringify(imovel.fotos || []),
        descricao: v(imovel.descricao),
        atualizado_site: v(imovel.atualizado_site),
        visto_em: vistoEm,
      });
    },

    desativarAusentes(agente_id, antesDe) {
      return sql.desativarAusentes.run(agente_id, antesDe).changes;
    },

    imovel(agente_id, ref) {
      return lerImovel(sql.imovel.get(agente_id, String(ref)));
    },

    imoveisAtivos(agente_id) {
      return sql.imoveisAtivos.all(agente_id).map(lerImovel);
    },

    definirPrioridade(agente_id, ref, valor) {
      return sql.definirPrioridade.run(valor, agente_id, String(ref)).changes > 0;
    },

    resumoCatalogo(agente_id) {
      const r = sql.resumoCatalogo.get(agente_id);
      return { total: r.total || 0, ativos: r.ativos || 0, atualizado_em: r.atualizado_em || null };
    },

    registrarPost({ agente_id, pagina_id, ref, texto, fb_post_id = null, status, erro = null, origem = 'automatico', foto = null }, agora = Date.now()) {
      return Number(sql.inserirPost.run(agente_id, String(pagina_id), String(ref), texto, v(fb_post_id), status, v(erro), origem, agora, v(foto)).lastInsertRowid);
    },

    fotoDoImovel(agente_id, ref) {
      const linha = sql.fotosDoImovel.get(agente_id, String(ref));
      try {
        return JSON.parse(linha?.fotos || '[]')[0] || null;
      } catch {
        return null;
      }
    },

    postsDesde(agente_id, ms) {
      return sql.postsDesde.all(agente_id, ms);
    },

    ultimosPosts(agente_id, limite = 40) {
      return sql.ultimosPosts.all(agente_id, limite);
    },

    postouDesde(pagina_id, ms) {
      return sql.postouDesde.get(String(pagina_id), ms).n > 0;
    },

    ajuste(chave, padrao) {
      const r = sql.ajuste.get(chave);
      return r ? JSON.parse(r.valor) : padrao;
    },

    salvarAjuste(chave, valor) {
      sql.salvarAjuste.run(chave, JSON.stringify(valor));
    },

    // ---------- Eventos: o que o agente está fazendo ----------
    registrarEvento({ agente_id = null, tipo, texto, nivel = 'info', conversa_id = null, chamado_id = null, custo_usd = null }, agora = Date.now()) {
      db.prepare('INSERT INTO eventos (agente_id, tipo, texto, nivel, conversa_id, chamado_id, custo_usd, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(v(agente_id), tipo, String(texto).slice(0, 600), nivel, v(conversa_id), v(chamado_id), v(custo_usd), agora);
    },

    listarEventos({ agentes, tipo, antes, limite = 100, incluirSemAgente = false }) {
      if (!agentes.length && !incluirSemAgente) return [];
      const lista = agentes.map(() => '?').join(',') || "''";
      const filtros = [incluirSemAgente ? `(agente_id IN (${lista}) OR agente_id IS NULL)` : `agente_id IN (${lista})`];
      const args = [...agentes];
      if (tipo) {
        filtros.push('tipo = ?');
        args.push(tipo);
      }
      if (antes) {
        filtros.push('id < ?');
        args.push(Number(antes));
      }
      return db.prepare(`SELECT * FROM eventos WHERE ${filtros.join(' AND ')} ORDER BY id DESC LIMIT ?`).all(...args, Math.min(limite, 300));
    },

    /** Eventos que mudaram quem atende a conversa, do mais antigo ao mais novo. */
    eventosDeAtendimento(conversa_id) {
      return db.prepare("SELECT tipo, texto, criado_em FROM eventos WHERE conversa_id = ? AND tipo IN ('pausa', 'equipe', 'visita', 'resumo') ORDER BY id").all(Number(conversa_id));
    },

    contarEventos({ agentes, desde, incluirSemAgente = false }) {
      const lista = agentes.map(() => '?').join(',') || "''";
      const onde = incluirSemAgente ? `(agente_id IN (${lista}) OR agente_id IS NULL)` : `agente_id IN (${lista})`;
      return db.prepare(`SELECT tipo, COUNT(*) AS n FROM eventos WHERE ${onde} AND criado_em >= ? GROUP BY tipo`).all(...agentes, desde);
    },

    /** Apaga tudo de um contato: conversa, mensagens, notas e os eventos que citam a conversa. */
    apagarConversa(id) {
      const n = Number(id);
      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM mensagens WHERE conversa_id = ?').run(n);
        db.prepare('DELETE FROM notas WHERE conversa_id = ?').run(n);
        db.prepare('DELETE FROM eventos WHERE conversa_id = ?').run(n);
        const r = db.prepare('DELETE FROM conversas WHERE id = ?').run(n);
        db.exec('COMMIT');
        return r.changes > 0;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },

    /** Prazo de guarda: apaga as conversas sem nenhuma mensagem desde antesDe. Devolve quantas. */
    apagarConversasParadas(antesDe) {
      const ids = db.prepare('SELECT id FROM conversas WHERE COALESCE(ultima_em, criado_em) < ?').all(antesDe).map((r) => r.id);
      for (const id of ids) this.apagarConversa(id);
      return ids.length;
    },

    /** Cópia consistente do banco inteiro (funciona com o banco em uso). */
    copiarBanco(destino) {
      db.prepare('VACUUM INTO ?').run(String(destino));
    },

    limparEventosAntigos(antesDe) {
      return db.prepare('DELETE FROM eventos WHERE criado_em < ?').run(antesDe).changes;
    },

    // ---------- Usuários e sessões ----------
    contarUsuarios() {
      return sql.contarUsuarios.get().n;
    },

    usuarioPorEmail(email) {
      return sql.usuarioPorEmail.get(String(email).trim().toLowerCase()) || null;
    },

    usuarioPorId(id) {
      return sql.usuarioPorId.get(Number(id)) || null;
    },

    criarUsuario({ nome, email, senha_hash, papel, dono = false, agentes = [], empresa_id = null }, agora = Date.now()) {
      const id = Number(sql.criarUsuario.run(nome, String(email).trim().toLowerCase(), senha_hash, papel, dono ? 1 : 0, agora, empresa_id).lastInsertRowid);
      for (const a of agentes) sql.darAgente.run(id, a);
      return id;
    },

    atualizarUsuario(id, { nome, papel, agentes }) {
      const atual = sql.usuarioPorId.get(Number(id));
      sql.atualizarUsuario.run(nome ?? atual.nome, papel ?? atual.papel, Number(id));
      if (agentes) {
        sql.limparAgentesDoUsuario.run(Number(id));
        for (const a of agentes) sql.darAgente.run(Number(id), a);
      }
    },

    trocarSenha(id, senha_hash) {
      sql.trocarSenha.run(senha_hash, Number(id));
    },

    apagarUsuario(id) {
      return sql.apagarUsuario.run(Number(id)).changes > 0;
    },

    agentesDoUsuario(id) {
      return sql.agentesDoUsuario.all(Number(id)).map((r) => r.agente_id);
    },

    listarUsuarios() {
      return sql.listarUsuarios.all().map((u) => ({ ...u, dono: !!u.dono, agentes: this.agentesDoUsuario(u.id) }));
    },

    // ---------- Chamados ----------
    criarChamado({ agente_id, usuario_id, lado, assunto, categoria, urgente, texto }, agora = Date.now()) {
      const deCliente = lado === 'cliente';
      const id = Number(sql.criarChamado.run(agente_id, usuario_id, assunto, categoria, urgente ? 1 : 0, deCliente ? 1 : 0, deCliente ? 0 : 1, agora, agora).lastInsertRowid);
      sql.inserirMensagemChamado.run(id, usuario_id, lado, texto, agora);
      return id;
    },

    chamado(id) {
      const c = sql.chamado.get(Number(id));
      return c ? { ...c, urgente: !!c.urgente, novo_para_nodus: !!c.novo_para_nodus, novo_para_cliente: !!c.novo_para_cliente } : null;
    },

    listarChamados({ agentes, status }) {
      if (!agentes.length) return [];
      const filtros = [`c.agente_id IN (${agentes.map(() => '?').join(',')})`];
      const args = [...agentes];
      if (status === 'abertos') filtros.push("c.status != 'resolvido'");
      if (status === 'resolvidos') filtros.push("c.status = 'resolvido'");
      return db
        .prepare(`SELECT c.*, u.nome AS autor_nome,
            (SELECT texto FROM chamado_mensagens m WHERE m.chamado_id = c.id ORDER BY m.criado_em DESC, m.id DESC LIMIT 1) AS ultima_msg
          FROM chamados c LEFT JOIN usuarios u ON u.id = c.usuario_id
          WHERE ${filtros.join(' AND ')} ORDER BY c.atualizado_em DESC LIMIT 300`)
        .all(...args)
        .map((c) => ({ ...c, urgente: !!c.urgente, novo_para_nodus: !!c.novo_para_nodus, novo_para_cliente: !!c.novo_para_cliente }));
    },

    mensagensDoChamado(id) {
      return sql.mensagensDoChamado.all(Number(id));
    },

    responderChamado({ chamado_id, usuario_id, lado, texto }, agora = Date.now()) {
      sql.inserirMensagemChamado.run(Number(chamado_id), usuario_id, lado, texto, agora);
      if (lado === 'cliente') sql.aposMensagemDoCliente.run(agora, Number(chamado_id));
      else sql.aposMensagemDaNodus.run(agora, Number(chamado_id));
    },

    statusDoChamado(id, status, avisarCliente, agora = Date.now()) {
      sql.statusDoChamado.run(status, agora, avisarCliente ? 1 : 0, Number(id));
    },

    marcarChamadoLido(id, lado) {
      (lado === 'nodus' ? sql.lidoPelaNodus : sql.lidoPeloCliente).run(Number(id));
    },

    criarSessao(token_hash, usuario_id, expira_em, agora = Date.now()) {
      sql.limparSessoesVencidas.run(agora);
      sql.criarSessao.run(token_hash, usuario_id, expira_em, agora);
      sql.registrarAcesso.run(agora, usuario_id);
    },

    sessao(token_hash, agora = Date.now()) {
      return sql.sessao.get(token_hash, agora) || null;
    },

    apagarSessao(token_hash) {
      sql.apagarSessao.run(token_hash);
    },

    apagarSessoesDoUsuario(usuario_id) {
      sql.apagarSessoesDoUsuario.run(Number(usuario_id));
    },

    /** Troca de senha: derruba os outros aparelhos e mantém só a sessão de quem trocou. */
    apagarOutrasSessoes(usuario_id, token_hash) {
      return sql.apagarOutrasSessoes.run(Number(usuario_id), String(token_hash)).changes;
    },

    // ---------- Empresas ----------
    listarEmpresas() {
      return sql.listarEmpresas.all();
    },

    empresa(id) {
      return sql.empresa.get(String(id)) || null;
    },

    empresaPorCnpj(cnpj) {
      return cnpj ? sql.empresaPorCnpj.get(String(cnpj)) || null : null;
    },

    criarEmpresa(dados, agora = Date.now()) {
      const campos = { segmento: 'outro', status: 'implantacao', ...dados, criado_em: agora, atualizado_em: agora };
      const nomes = Object.keys(campos).filter((k) => COLUNAS_EMPRESA.has(k) || k === 'criado_em' || k === 'atualizado_em');
      db.prepare(`INSERT INTO empresas (${nomes.join(', ')}) VALUES (${nomes.map(() => '?').join(', ')})`).run(...nomes.map((k) => v(campos[k])));
      sql.gravarSituacao.run(String(campos.id), campos.status, agora);
      return campos.id;
    },

    /** Muda só os campos presentes (undefined fica como está; null apaga). */
    atualizarEmpresa(id, dados, agora = Date.now()) {
      const nomes = Object.keys(dados).filter((k) => COLUNAS_EMPRESA.has(k) && k !== 'id' && dados[k] !== undefined);
      if (!nomes.length) return;
      const antes = sql.empresa.get(String(id))?.status;
      if (dados.status && antes && dados.status !== antes) sql.gravarSituacao.run(String(id), dados.status, agora);
      db.prepare(`UPDATE empresas SET ${nomes.map((k) => `${k} = ?`).join(', ')}, atualizado_em = ? WHERE id = ?`).run(...nomes.map((k) => v(dados[k])), agora, String(id));
    },

    /** Situação da empresa no fim de um período (antes de `limite`), ou null se ela ainda não estava no painel. */
    situacaoDaEmpresaEm(id, limite) {
      return sql.situacaoEm.get(String(id), limite)?.status || null;
    },

    /** Quando o agente foi cadastrado, ou null para os que não vêm do banco. */
    agenteCriadoEm(id) {
      return sql.agenteCriadoEm.get(String(id))?.criado_em ?? null;
    },

    /** Mensalidade que valia num mês, ou null se o agente não tem histórico (não vem do banco). Antes do primeiro mês: 0. */
    mensalidadeEm(agente_id, mes) {
      const linha = sql.mensalidadeEm.get(String(agente_id), mes);
      return linha ? linha.valor : sql.mensalidades.get(String(agente_id)) ? 0 : null;
    },

    mensalidades(agente_id) {
      return sql.mensalidades.all(String(agente_id)).map(({ mes, valor }) => ({ mes, valor }));
    },

    /** O valor vale do mês em diante: o que estava marcado para depois sai. */
    definirMensalidade(agente_id, mes, valor) {
      sql.apagarMensalidades.run(String(agente_id), mes);
      if (this.mensalidadeEm(agente_id, mes) !== valor) sql.gravarMensalidade.run(String(agente_id), mes, valor);
    },

    listarAgentesSalvos() {
      return sql.listarAgentesSalvos.all().map((a) => ({ ...a, dados: JSON.parse(a.dados) }));
    },

    salvarAgente({ id, empresa_id = null, dados }, agora = Date.now()) {
      sql.salvarAgente.run(String(id), empresa_id, JSON.stringify(dados), agora, agora);
    },

    documentos(empresa_id) {
      return sql.documentos.all(String(empresa_id));
    },

    documento(id) {
      return sql.documento.get(Number(id)) || null;
    },

    criarDocumento({ empresa_id, nome, tipo, mime, tamanho, arquivo, usuario_id = null }, agora = Date.now()) {
      return Number(sql.criarDocumento.run(empresa_id, nome, tipo, mime, tamanho, arquivo, usuario_id, agora).lastInsertRowid);
    },

    apagarDocumento(id) {
      sql.apagarDocumento.run(Number(id));
    },

    usuariosDaEmpresa(empresa_id) {
      return sql.usuariosDaEmpresa.all(String(empresa_id));
    },

    definirEmpresaDoUsuario(usuario_id, empresa_id) {
      sql.definirEmpresaDoUsuario.run(empresa_id, Number(usuario_id));
    },

    darAgente(usuario_id, agente_id) {
      sql.darAgente.run(Number(usuario_id), String(agente_id));
    },

    /** Fila de uma empresa: conversas esperando a equipe e leads quentes ainda sem atendimento humano. */
    filaDosAgentes(ids) {
      if (!ids.length) return { esperando: 0, quentes: 0 };
      const lista = db
        .prepare(`SELECT * FROM conversas WHERE (agente_ativo = 0 OR humano_em IS NOT NULL OR lead_temperatura = 'QUENTE') AND agente_id IN (${ids.map(() => '?').join(',')})`)
        .all(...ids);
      return {
        esperando: lista.filter(esperaGente).length,
        quentes: lista.filter((c) => c.lead_temperatura === 'QUENTE' && (c.agente_ativo || esperaGente(c))).length,
      };
    },

    contarConversasDosAgentes(ids) {
      if (!ids.length) return 0;
      return db.prepare(`SELECT COUNT(*) AS n FROM conversas WHERE agente_id IN (${ids.map(() => '?').join(',')})`).get(...ids).n;
    },

    apagarSessoesDaEmpresa(empresa_id) {
      sql.apagarSessoesDaEmpresa.run(String(empresa_id));
    },
  };
}
