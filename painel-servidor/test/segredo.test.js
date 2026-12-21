// Cofre: guarda cifrado (AES-256-GCM) o segredo do TOTP, com a chave SEGREDO_CHAVE do .env.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { criarCofre, lerChaveDoCofre } from '../src/segredo.js';

const chave = Buffer.alloc(32, 7).toString('base64');

test('cofre: cifra e abre de volta; o texto não aparece e cada cifra sai diferente', () => {
  const cofre = criarCofre(chave);
  assert.equal(cofre.disponivel, true);
  const a = cofre.cifrar('JBSWY3DPEHPK3PXP', 'totp:1');
  const b = cofre.cifrar('JBSWY3DPEHPK3PXP', 'totp:1');
  assert.match(a, /^v1:[A-Za-z0-9+/=]+$/);
  assert.ok(!a.includes('JBSWY3DPEHPK3PXP'));
  assert.notEqual(a, b, 'IV aleatório: a mesma entrada não gera a mesma cifra');
  assert.equal(cofre.abrir(a, 'totp:1'), 'JBSWY3DPEHPK3PXP');
});

test('cofre: cifra de um usuário não abre como de outro, nem alterada, nem com outra chave', () => {
  const cofre = criarCofre(chave);
  const c = cofre.cifrar('segredo-do-arthur', 'totp:1');
  assert.throws(() => cofre.abrir(c, 'totp:2'), /não abriu/, 'copiar a cifra para a linha de outro usuário não funciona');
  const bytes = Buffer.from(c.slice(3), 'base64');
  bytes[bytes.length - 1] ^= 1;
  assert.throws(() => cofre.abrir(`v1:${bytes.toString('base64')}`, 'totp:1'), /não abriu/);
  assert.throws(() => criarCofre(crypto.randomBytes(32).toString('base64')).abrir(c, 'totp:1'), /não abriu/);
  assert.throws(() => cofre.abrir('texto-sem-formato', 'totp:1'), /não abriu/);
});

test('cofre: sem SEGREDO_CHAVE fica fechado e diz o que fazer', () => {
  const cofre = criarCofre(null);
  assert.equal(cofre.disponivel, false);
  assert.throws(() => cofre.cifrar('x', 'totp:1'), (e) => e.status === 503 && /SEGREDO_CHAVE/.test(e.message));
  assert.throws(() => cofre.abrir('v1:AAAA', 'totp:1'), (e) => e.status === 503 && /SEGREDO_CHAVE/.test(e.message));
});

test('SEGREDO_CHAVE: vazia é null; fora do formato é recusada com a explicação', () => {
  assert.equal(lerChaveDoCofre(undefined), null);
  assert.equal(lerChaveDoCofre('  '), null);
  assert.equal(lerChaveDoCofre(chave).length, 32);
  assert.throws(() => lerChaveDoCofre('curta'), /SEGREDO_CHAVE.*openssl rand -base64 32/);
  assert.throws(() => lerChaveDoCofre(Buffer.alloc(16).toString('base64')), /SEGREDO_CHAVE/);
});

test('config: SEGREDO_CHAVE fora do formato impede o painel de subir; vazia deixa subir (com o TOTP fechado)', async () => {
  const { validarConfig } = await import('../src/config.js');
  const base = { n8nChave: 'chave-n8n-de-teste-com-24-chars', adminSenha: '' };
  assert.ok(validarConfig({ ...base, segredoChave: 'curta' }).some((f) => /SEGREDO_CHAVE/.test(f)));
  assert.deepEqual(validarConfig({ ...base, segredoChave: '' }), []);
  assert.deepEqual(validarConfig({ ...base, segredoChave: chave }), []);
});
