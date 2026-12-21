// Verificação em duas etapas: códigos de 6 dígitos do app autenticador (TOTP, RFC 6238: HMAC-SHA1, 30 s)
// e códigos de recuperação de uso único. Sem dependência: só node:crypto.
import crypto from 'node:crypto';

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIODO_MS = 30 * 1000;

export function base32Codificar(bytes) {
  let bits = 0;
  let valor = 0;
  let saida = '';
  for (const b of bytes) {
    valor = (valor << 8) | b;
    bits += 8;
    while (bits >= 5) {
      saida += ALFABETO[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) saida += ALFABETO[(valor << (5 - bits)) & 31];
  return saida;
}

export function base32Decodificar(texto) {
  const limpo = String(texto).toUpperCase().replace(/[\s=]/g, '');
  let bits = 0;
  let valor = 0;
  const bytes = [];
  for (const letra of limpo) {
    const i = ALFABETO.indexOf(letra);
    if (i < 0) throw new Error('Segredo fora do formato base32.');
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export const passoDe = (agora = Date.now()) => Math.floor(agora / PERIODO_MS);

export function codigoTotp(segredo, passo) {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(passo));
  const hmac = crypto.createHmac('sha1', base32Decodificar(segredo)).update(contador).digest();
  const inicio = hmac[hmac.length - 1] & 15;
  return String((hmac.readUInt32BE(inicio) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/**
 * Confere o código no passo atual e em um de cada lado (relógio do celular adiantado ou atrasado).
 * Devolve o passo que bateu, ou null. Passo igual ou anterior ao último usado não vale (o mesmo código não entra duas vezes).
 */
export function conferirCodigo(segredo, codigo, { agora = Date.now(), ultimoPasso = -1 } = {}) {
  const digitado = String(codigo ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(digitado)) return null;
  const atual = passoDe(agora);
  let achou = null;
  // Confere os três sem parar no primeiro, para o tempo da resposta não dizer qual bateu.
  for (const passo of [atual - 1, atual, atual + 1]) {
    const certo = crypto.timingSafeEqual(Buffer.from(codigoTotp(segredo, passo)), Buffer.from(digitado));
    if (certo && passo > ultimoPasso && achou === null) achou = passo;
  }
  return achou;
}

export function gerarSegredo() {
  return base32Codificar(crypto.randomBytes(20));
}

export function uriOtpauth({ segredo, conta, emissor }) {
  const e = encodeURIComponent(emissor);
  return `otpauth://totp/${e}:${encodeURIComponent(conta)}?secret=${segredo}&issuer=${e}`;
}

// Sem letras que se confundem (i, l, o, 0, 1): o código é digitado à mão, olhando um papel.
const LETRAS_RECUPERACAO = 'abcdefghjkmnpqrstuvwxyz23456789';

export function gerarCodigosRecuperacao(quantos = 10) {
  const codigos = new Set();
  while (codigos.size < quantos) {
    const s = [...crypto.randomBytes(10)].map((b) => LETRAS_RECUPERACAO[b % LETRAS_RECUPERACAO.length]).join('');
    codigos.add(`${s.slice(0, 5)}-${s.slice(5)}`);
  }
  return [...codigos];
}

export function hashRecuperacao(codigo) {
  const limpo = String(codigo ?? '').toLowerCase().replace(/[\s-]/g, '');
  return crypto.createHash('sha256').update(limpo).digest('hex');
}
