// Contas de dono da Nodus, feitas direto no servidor (fora do painel, para ninguém mexer por lá).
//   node scripts/conta.js dono "Arthur" arthur@exemplo.com   cria o dono, ou gera uma senha nova se ele já existe
//   node scripts/conta.js listar                              mostra quem tem acesso
// No Docker: docker compose exec painel-nodus node scripts/conta.js ...
import { hashSenha, senhaProvisoria } from '../src/auth.js';
import { abrirBanco } from '../src/db.js';

const [comando, nome, email] = process.argv.slice(2);
const repo = abrirBanco(process.env.DB_ARQUIVO || './dados/painel.db');

if (comando === 'dono' && nome && email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  const senha = senhaProvisoria();
  const existente = repo.usuarioPorEmail(email);
  if (existente && !existente.dono) {
    console.error(`${email} já existe e não é dono. Remova o acesso no painel antes, ou use outro e-mail.`);
    process.exit(1);
  }
  if (existente) {
    repo.trocarSenha(existente.id, hashSenha(senha));
    repo.apagarSessoesDoUsuario(existente.id);
    console.log(`Senha nova para ${email}: ${senha}`);
  } else {
    repo.criarUsuario({ nome, email, senha_hash: hashSenha(senha), papel: 'nodus', dono: true });
    console.log(`Conta de dono criada para ${nome} (${email}). Senha provisória: ${senha}`);
  }
  console.log('Entre no painel e troque a senha em Conta.');
} else if (comando === 'listar') {
  for (const u of repo.listarUsuarios()) {
    console.log(`${u.dono ? 'dono   ' : u.papel === 'nodus' ? 'equipe ' : 'cliente'}  ${u.email}  (${u.nome})${u.agentes.length ? `  agentes: ${u.agentes.join(', ')}` : ''}`);
  }
} else {
  console.log('Uso:\n  node scripts/conta.js dono "Nome" email@exemplo.com\n  node scripts/conta.js listar');
  process.exit(comando ? 1 : 0);
}
