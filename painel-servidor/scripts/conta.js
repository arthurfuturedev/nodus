// Contas de dono da Nodus, feitas direto no servidor (fora do painel, para ninguém mexer por lá).
//   node scripts/conta.js dono "Arthur" arthur@exemplo.com   cria o dono, ou gera uma senha nova se ele já existe
//   node scripts/conta.js listar                              mostra quem tem acesso
//   node scripts/conta.js duas-etapas email@exemplo.com       zera a verificação em duas etapas (celular e códigos perdidos)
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
  console.log('Entre no painel: ele pede para ativar a verificação em duas etapas (app autenticador). Depois, troque a senha em Conta.');
} else if (comando === 'duas-etapas' && nome) {
  // Aqui "nome" é o e-mail: node scripts/conta.js duas-etapas email@exemplo.com
  const u = repo.usuarioPorEmail(nome);
  if (!u) {
    console.error(`Não achei ${nome}.`);
    process.exit(1);
  }
  if (u.papel !== 'nodus') {
    console.error(`${u.email} é acesso de cliente: não usa verificação em duas etapas.`);
    process.exit(1);
  }
  repo.zerarTotp(u.id);
  repo.apagarSessoesDoUsuario(u.id);
  repo.registrarEvento({ tipo: 'sistema', nivel: 'aviso', texto: `Verificação em duas etapas de ${u.nome} (${u.email}) zerada na VPS. As sessões abertas foram encerradas.` });
  console.log(`Verificação em duas etapas de ${u.email} zerada. Ao entrar com a senha, o painel pede para ler um QR novo no app autenticador.`);
} else if (comando === 'listar') {
  for (const u of repo.listarUsuarios()) {
    const duasEtapas = u.papel === 'nodus' ? `  duas etapas: ${u.totp ? 'ativa' : 'falta ativar'}` : '';
    console.log(`${u.dono ? 'dono   ' : u.papel === 'nodus' ? 'equipe ' : 'cliente'}  ${u.email}  (${u.nome})${duasEtapas}${u.agentes.length ? `  agentes: ${u.agentes.join(', ')}` : ''}`);
  }
} else {
  console.log('Uso:\n  node scripts/conta.js dono "Nome" email@exemplo.com\n  node scripts/conta.js listar\n  node scripts/conta.js duas-etapas email@exemplo.com');
  process.exit(comando ? 1 : 0);
}
