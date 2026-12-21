// Apoio dos testes: entra no painel como a pessoa faria. Quem é da equipe Nodus passa pela segunda etapa
// (e ativa na primeira vez, guardando o segredo aqui na memória do teste). Cliente entra só com a senha.
import { codigoTotp, passoDe } from '../src/totp.js';

// Chave do cofre só para os testes (32 bytes fixos, sem valor fora daqui).
export const CHAVE_DE_TESTE = Buffer.alloc(32, 9).toString('base64');

const contas = new Map(); // "base|email" -> { segredo, ultimo, reservas }

// O servidor não aceita o mesmo passo duas vezes: usa o próximo livre e, se acabar a janela, um código de recuperação.
function proximoCodigo(conta) {
  const passo = Math.max(conta.ultimo + 1, passoDe() - 1);
  if (passo > passoDe() + 1) return conta.reservas.pop();
  conta.ultimo = passo;
  return codigoTotp(conta.segredo, passo);
}

/** POST /api/entrar e, para a equipe, a segunda etapa. Devolve { status, dados } no formato do login. */
export async function entrarNoPainel(base, { email, senha, manter, cabecalhos = {} }) {
  const post = async (caminho, corpo, token) => {
    const r = await fetch(base + caminho, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...cabecalhos, ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(corpo || {}),
    });
    return { status: r.status, dados: await r.json().catch(() => null) };
  };
  const chave = `${base}|${String(email).trim().toLowerCase()}`;
  const r = await post('/api/entrar', { email, senha, manter });
  if (r.status === 200 && r.dados?.precisa_codigo) {
    const conta = contas.get(chave);
    if (!conta) throw new Error(`${email}: o teste não sabe o segredo das duas etapas desta conta.`);
    return post('/api/entrar/codigo', { desafio: r.dados.desafio, codigo: proximoCodigo(conta) });
  }
  if (r.status === 200 && r.dados?.usuario?.precisa_totp) {
    const ini = await post('/api/totp/iniciar', { senha }, r.dados.token);
    if (ini.status !== 200) throw new Error(`${email}: não iniciou as duas etapas (${ini.status} ${JSON.stringify(ini.dados)})`);
    const conta = { segredo: ini.dados.segredo, ultimo: -Infinity, reservas: [] };
    const conf = await post('/api/totp/confirmar', { senha, codigo: proximoCodigo(conta) }, r.dados.token);
    if (conf.status !== 200) throw new Error(`${email}: não ativou as duas etapas (${conf.status} ${JSON.stringify(conf.dados)})`);
    conta.reservas = conf.dados.codigos_recuperacao;
    contas.set(chave, conta);
    return { status: 200, dados: { ...r.dados, usuario: { ...r.dados.usuario, totp: true, precisa_totp: false } } };
  }
  return r;
}
