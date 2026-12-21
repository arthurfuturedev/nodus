// Login: senha com scrypt, sessão por token aleatório (guardado só como hash), limite de tentativas.

import crypto from 'node:crypto';

export const DURACAO_LONGA = 30 * 24 * 3600 * 1000; // "manter conectado"
export const DURACAO_CURTA = 12 * 3600 * 1000;

const sha256 = (texto) => crypto.createHash('sha256').update(String(texto)).digest();

export function hashSenha(senha) {
  const sal = crypto.randomBytes(16);
  const chave = crypto.scryptSync(String(senha), sal, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${sal.toString('base64url')}$${chave.toString('base64url')}`;
}

export function senhaConfere(senha, guardado) {
  const [tipo, salB64, chaveB64] = String(guardado || '').split('$');
  if (tipo !== 'scrypt' || !salB64 || !chaveB64) {
    // Mesmo custo de tempo quando o e-mail não existe, para não revelar quem tem conta.
    crypto.scryptSync('x', 'sal-fixo-qualquer', 64);
    return false;
  }
  const esperada = Buffer.from(chaveB64, 'base64url');
  const chave = crypto.scryptSync(String(senha), Buffer.from(salB64, 'base64url'), esperada.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(chave, esperada);
}

export function novoToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token) {
  return sha256(token).toString('hex');
}

/** Senha provisória legível: 3 grupos de 4, sem letras que se confundem. */
export function senhaProvisoria() {
  const letras = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(12);
  const s = [...bytes].map((b) => letras[b % letras.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

export function chaveConfere(recebida, correta) {
  if (!recebida || !correta) return false;
  return crypto.timingSafeEqual(sha256(recebida), sha256(correta));
}

export function lerBearer(cabecalho = '') {
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,})$/.exec(String(cabecalho).trim());
  return m ? m[1] : null;
}

/** Bloqueia depois de 8 senhas erradas em 15 minutos (por IP e por e-mail). */
export function criarLimitador({ maximo = 8, janelaMs = 15 * 60 * 1000 } = {}) {
  const tentativas = new Map();
  return {
    bloqueado(chave, agora = Date.now()) {
      const t = (tentativas.get(chave) || []).filter((x) => agora - x < janelaMs);
      tentativas.set(chave, t);
      return t.length >= maximo;
    },
    /** Devolve quantas falhas a chave tem na janela, contando esta. */
    falhou(chave, agora = Date.now()) {
      const t = [...(tentativas.get(chave) || []).filter((x) => agora - x < janelaMs), agora];
      tentativas.set(chave, t);
      return t.length;
    },
    maximo,
    limpar(chave) {
      tentativas.delete(chave);
    },
  };
}
