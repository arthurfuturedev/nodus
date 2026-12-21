// Cofre do painel: guarda cifrado o que não pode ficar legível no banco (hoje, o segredo do TOTP).
// AES-256-GCM com a SEGREDO_CHAVE do .env, que fica fora do volume do banco.
// Formato: v1:base64(iv de 12 bytes | etiqueta de 16 | cifra). O "campo" (ex.: totp:7) entra como dado
// autenticado: a cifra de um usuário copiada para a linha de outro não abre.
import crypto from 'node:crypto';

const AVISO_SEM_CHAVE =
  'A verificação em duas etapas está desligada porque falta SEGREDO_CHAVE no .env do painel. Na VPS, rode o instalar.sh de novo: ele cria a chave.';

export class ErroCofre extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

/** Lê a SEGREDO_CHAVE (32 bytes em base64). Vazia devolve null; fora do formato, lança com a explicação. */
export function lerChaveDoCofre(valor) {
  const texto = String(valor ?? '').trim();
  if (!texto) return null;
  const bytes = /^[A-Za-z0-9+/]+={0,2}$/.test(texto) ? Buffer.from(texto, 'base64') : Buffer.alloc(0);
  if (bytes.length !== 32) throw new Error('SEGREDO_CHAVE precisa ter 32 bytes em base64. Gere com: openssl rand -base64 32');
  return bytes;
}

export function criarCofre(valorDaChave) {
  const chave = Buffer.isBuffer(valorDaChave) ? valorDaChave : lerChaveDoCofre(valorDaChave);
  const exigirChave = () => {
    if (!chave) throw new ErroCofre(503, AVISO_SEM_CHAVE);
  };
  return {
    disponivel: !!chave,
    cifrar(texto, campo) {
      exigirChave();
      const iv = crypto.randomBytes(12);
      const cifra = crypto.createCipheriv('aes-256-gcm', chave, iv);
      cifra.setAAD(Buffer.from(String(campo)));
      const corpo = Buffer.concat([cifra.update(String(texto), 'utf8'), cifra.final()]);
      return `v1:${Buffer.concat([iv, cifra.getAuthTag(), corpo]).toString('base64')}`;
    },
    abrir(guardado, campo) {
      exigirChave();
      try {
        const m = /^v1:([A-Za-z0-9+/=]+)$/.exec(String(guardado || ''));
        const bytes = Buffer.from(m[1], 'base64');
        const decifra = crypto.createDecipheriv('aes-256-gcm', chave, bytes.subarray(0, 12));
        decifra.setAAD(Buffer.from(String(campo)));
        decifra.setAuthTag(bytes.subarray(12, 28));
        return Buffer.concat([decifra.update(bytes.subarray(28)), decifra.final()]).toString('utf8');
      } catch {
        throw new ErroCofre(500, 'O segredo guardado não abriu: a SEGREDO_CHAVE mudou ou o dado foi alterado.');
      }
    },
  };
}
