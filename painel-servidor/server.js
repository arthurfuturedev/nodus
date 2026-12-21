// Painel Nodus: conversas, posts e custos de todos os agentes de IA da Nodus.
import http from 'node:http';
import { criarAgendador } from './src/agendador.js';
import { criarAtualizacoes, criarRegistroDeEventos } from './src/atualizacoes.js';
import { criarApp } from './src/app.js';
import { hashSenha } from './src/auth.js';
import { carregarConfig, validarConfig } from './src/config.js';
import { abrirBanco } from './src/db.js';
import { criarManutencao } from './src/manutencao.js';
import { criarMeta } from './src/meta.js';
import { criarPosts } from './src/posts.js';
import { criarRegistro } from './src/registro.js';

let config;
try {
  config = carregarConfig();
} catch (e) {
  console.error(`Não dá para iniciar: ${e.message}`);
  process.exit(1);
}
const faltando = validarConfig(config);
if (faltando.length) {
  console.error(`Não dá para iniciar. Configure no .env:\n- ${faltando.join('\n- ')}`);
  process.exit(1);
}

if (!config.segredoChave) {
  console.warn('SEGREDO_CHAVE vazia no .env: a equipe Nodus não consegue usar a verificação em duas etapas. Rode o instalar.sh de novo, ele cria a chave.');
}

const repo = abrirBanco(config.dbArquivo);

// Agentes: ficam no banco. Na primeira vez, o agentes.json é copiado para lá (ele fica como cópia e não é mais lido).
const registro = criarRegistro({ repo });
try {
  if (registro.importarArquivo(config.agentesArquivo)) console.log(`${config.agentesArquivo} copiado para o banco. Daqui em diante, agentes e empresas mudam pelo painel (aba Empresas).`);
} catch (e) {
  console.error(`Não dá para iniciar: ${e.message}`);
  process.exit(1);
}
Object.defineProperty(config, 'agentes', { get: () => registro.lista(), enumerable: true });

// Primeiro acesso: cria a conta da equipe Nodus com ADMIN_EMAIL e ADMIN_SENHA.
if (repo.contarUsuarios() === 0) {
  if (config.adminEmail) {
    repo.criarUsuario({ nome: 'Equipe Nodus', email: config.adminEmail, senha_hash: hashSenha(config.adminSenha), papel: 'nodus', dono: true });
    console.log(`Conta criada para ${config.adminEmail}. Troque a senha no painel e apague ADMIN_SENHA do .env.`);
  } else {
    console.warn('Nenhuma conta ainda. Crie a de dono com: node scripts/conta.js dono "Seu nome" seu@email.com');
  }
}

// Token de Página colado por um dono no painel vale para canais sem token no agentes.json.
const meta = criarMeta({ graphVersao: config.graphVersao, agentes: config.agentes, tokenExtra: (id) => repo.ajuste(`token:${id}`, null)?.token || null });
registro.aoMudar((lista) => meta.recarregar(lista));

// posts e agendador avisam o painel aberto (tempo real) através do app, criado logo abaixo.
let avisarPainel = () => {};
const avisar = (evento, dados) => avisarPainel(evento, dados);

const evento = criarRegistroDeEventos({ repo, avisar });
const atualizacoes = criarAtualizacoes({ config, repo });
const posts = criarPosts({ config, repo, meta, avisar, evento });
const agendador = criarAgendador({ config, repo, posts, avisar, evento });
const app = criarApp({ config, repo, meta, posts, agendador, atualizacoes, registro, evento });
avisarPainel = app.avisar;
// Todo dia: cópia do banco e dos arquivos em dados/backups (guarda BACKUPS_DIAS) e prazo de guarda das conversas.
const manutencao = criarManutencao({ repo, config, evento });
repo.limparEventosAntigos(Date.now() - 180 * 24 * 3600 * 1000);

const servidor = http.createServer((req, res) => app.lidar(req, res));
servidor.listen(config.porta, () => {
  console.log(`Painel Nodus no ar na porta ${config.porta}`);
  for (const a of config.agentes) {
    const canais = a.canais.map((c) => `${c.nome} (${c.tipo})`).join(', ') || 'nenhum canal';
    console.log(`- ${a.nome} (${a.cliente}): ${canais}${a.posts.ativo ? `; posts às ${a.posts.horario}, ${a.posts.fuso}` : ''}`);
  }
  if (!config.agentes.length) console.warn('Nenhum agente ainda. Cadastre na aba Empresas do painel.');
  console.log(`Telas liberadas para: ${config.origens.join(', ') || 'só este endereço'}`);
  agendador.iniciar();
  atualizacoes.iniciar();
  manutencao.iniciar();
  evento({ tipo: 'sistema', texto: 'Painel ligado.' });
});

// Porta interna para o n8n na mesma rede Docker: rotas /api/n8n sem chave, fora do Traefik.
let interno = null;
if (config.portaInterna) {
  interno = http.createServer((req, res) => app.lidarInterno(req, res));
  interno.listen(config.portaInterna, () => console.log(`Porta interna do n8n: ${config.portaInterna}`));
}

function desligar() {
  interno?.close();
  agendador.parar();
  atualizacoes.parar();
  manutencao.parar();
  app.fechar();
  servidor.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', desligar);
process.on('SIGINT', desligar);
