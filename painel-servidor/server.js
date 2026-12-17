// Painel Nodus: conversas, posts e custos de todos os agentes de IA da Nodus.
import http from 'node:http';
import { criarAgendador } from './src/agendador.js';
import { criarApp } from './src/app.js';
import { hashSenha } from './src/auth.js';
import { carregarConfig, validarConfig } from './src/config.js';
import { abrirBanco } from './src/db.js';
import { criarMeta } from './src/meta.js';
import { criarPosts } from './src/posts.js';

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

const repo = abrirBanco(config.dbArquivo);

// Primeiro acesso: cria a conta da equipe Nodus com ADMIN_EMAIL e ADMIN_SENHA.
if (repo.contarUsuarios() === 0) {
  if (config.adminEmail) {
    repo.criarUsuario({ nome: 'Equipe Nodus', email: config.adminEmail, senha_hash: hashSenha(config.adminSenha), papel: 'nodus', dono: true });
    console.log(`Conta criada para ${config.adminEmail}. Troque a senha no painel e apague ADMIN_SENHA do .env.`);
  } else {
    console.warn('Nenhuma conta ainda. Crie a de dono com: node scripts/conta.js dono "Seu nome" seu@email.com');
  }
}

const meta = criarMeta({ graphVersao: config.graphVersao, agentes: config.agentes });

// posts e agendador avisam o painel aberto (tempo real) através do app, criado logo abaixo.
let avisarPainel = () => {};
const avisar = (evento, dados) => avisarPainel(evento, dados);

const posts = criarPosts({ config, repo, meta, avisar });
const agendador = criarAgendador({ config, repo, posts, avisar });
const app = criarApp({ config, repo, meta, posts, agendador });
avisarPainel = app.avisar;

const servidor = http.createServer((req, res) => app.lidar(req, res));
servidor.listen(config.porta, () => {
  console.log(`Painel Nodus no ar na porta ${config.porta}`);
  for (const a of config.agentes) {
    const canais = a.canais.map((c) => `${c.nome} (${c.tipo})`).join(', ') || 'nenhum canal';
    console.log(`- ${a.nome} (${a.cliente}): ${canais}${a.posts.ativo ? `; posts às ${a.posts.horario}, ${a.posts.fuso}` : ''}`);
  }
  if (!config.agentes.length) console.warn(`Nenhum agente. Crie ${config.agentesArquivo} a partir de agentes.exemplo.json.`);
  console.log(`Telas liberadas para: ${config.origens.join(', ') || 'só este endereço'}`);
  agendador.iniciar();
});

function desligar() {
  agendador.parar();
  app.fechar();
  servidor.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', desligar);
process.on('SIGINT', desligar);
