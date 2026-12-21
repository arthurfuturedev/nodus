// TOTP (RFC 6238) e base32 (RFC 4648), sem dependência: os códigos de 6 dígitos do app autenticador.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  base32Codificar,
  base32Decodificar,
  codigoTotp,
  conferirCodigo,
  gerarCodigosRecuperacao,
  gerarSegredo,
  hashRecuperacao,
  uriOtpauth,
} from '../src/totp.js';

const SEGREDO_RFC = base32Codificar(Buffer.from('12345678901234567890'));

test('base32: vetores da RFC 4648, e lê de volta com minúsculas, espaços e sem "="', () => {
  const casos = [['', ''], ['f', 'MY'], ['fo', 'MZXQ'], ['foo', 'MZXW6'], ['foob', 'MZXW6YQ'], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI']];
  for (const [texto, b32] of casos) {
    assert.equal(base32Codificar(Buffer.from(texto)), b32);
    assert.equal(base32Decodificar(b32).toString(), texto);
  }
  assert.equal(base32Decodificar('mzxw 6ytb oi======').toString(), 'foobar');
  assert.equal(SEGREDO_RFC, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.throws(() => base32Decodificar('MZXW1'), /base32/);
});

test('TOTP: vetores SHA-1 da RFC 6238 (6 últimos dígitos)', () => {
  const vetores = [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']];
  for (const [segundos, codigo] of vetores) assert.equal(codigoTotp(SEGREDO_RFC, Math.floor(segundos / 30)), codigo, `t=${segundos}`);
});

test('conferir: aceita o passo atual e um de cada lado; recusa o resto e o código já usado', () => {
  const agora = 1234567890 * 1000;
  const passo = Math.floor(agora / 30000);
  assert.equal(conferirCodigo(SEGREDO_RFC, '005924', { agora }), passo);
  assert.equal(conferirCodigo(SEGREDO_RFC, codigoTotp(SEGREDO_RFC, passo - 1), { agora }), passo - 1, 'relógio do celular 30 s atrasado');
  assert.equal(conferirCodigo(SEGREDO_RFC, codigoTotp(SEGREDO_RFC, passo + 1), { agora }), passo + 1, 'relógio 30 s adiantado');
  assert.equal(conferirCodigo(SEGREDO_RFC, codigoTotp(SEGREDO_RFC, passo - 2), { agora }), null, 'dois passos atrás já não vale');
  assert.equal(conferirCodigo(SEGREDO_RFC, '005924', { agora, ultimoPasso: passo }), null, 'o mesmo código não entra duas vezes');
  assert.equal(conferirCodigo(SEGREDO_RFC, codigoTotp(SEGREDO_RFC, passo - 1), { agora, ultimoPasso: passo }), null, 'nem um mais antigo que o último usado');
  assert.equal(conferirCodigo(SEGREDO_RFC, ' 005 924 ', { agora }), passo, 'espaços que o app mostra no meio não atrapalham');
  assert.equal(conferirCodigo(SEGREDO_RFC, '00592', { agora }), null);
  assert.equal(conferirCodigo(SEGREDO_RFC, 'abcdef', { agora }), null);
});

test('segredo novo: 160 bits em base32; endereço otpauth para o app ler', () => {
  const s = gerarSegredo();
  assert.match(s, /^[A-Z2-7]{32}$/);
  assert.notEqual(gerarSegredo(), s);
  const uri = uriOtpauth({ segredo: s, conta: 'arthur@nodus.com', emissor: 'Nodus' });
  assert.equal(uri, `otpauth://totp/Nodus:arthur%40nodus.com?secret=${s}&issuer=Nodus`);
});

test('códigos de recuperação: 10, legíveis, diferentes; o hash ignora maiúsculas, espaços e hífen', () => {
  const codigos = gerarCodigosRecuperacao();
  assert.equal(codigos.length, 10);
  assert.equal(new Set(codigos).size, 10);
  for (const c of codigos) assert.match(c, /^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$/);
  assert.equal(hashRecuperacao(codigos[0]), hashRecuperacao(` ${codigos[0].toUpperCase().replace('-', ' ')} `));
  assert.notEqual(hashRecuperacao(codigos[0]), hashRecuperacao(codigos[1]));
});
