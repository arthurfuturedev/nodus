// painel/qr.js: o QR que o app autenticador lê para ativar as duas etapas.
// A prova de verdade é ler de volta: com python3 e OpenCV na máquina, cada QR é lido e comparado.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { qrMatriz, qrSvg } from '../../painel/qr.js';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const OTPAUTH = 'otpauth://totp/Nodus:arthur%40nodus.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Nodus';
const temOpenCv = spawnSync('python3', ['-I', '-c', 'import cv2, numpy'], { encoding: 'utf8' }).status === 0;

test('QR: tamanho pela versão, cantos de posição e máscara gravada no formato (nível M)', () => {
  assert.equal(qrMatriz('A').length, 21, 'versão 1');
  const m = qrMatriz(OTPAUTH);
  assert.equal((m.length - 17) % 4, 0);
  const canto = (x0, y0) => [0, 1, 2, 3, 4, 5, 6].every((i) => m[y0][x0 + i] && m[y0 + 6][x0 + i] && m[y0 + i][x0] && m[y0 + i][x0 + 6]);
  assert.ok(canto(0, 0) && canto(m.length - 7, 0) && canto(0, m.length - 7));
  assert.equal(m[m.length - 8][8], true, 'módulo escuro fixo');
  // Formato: 15 bits em volta do canto de cima à esquerda; sem a máscara 0x5412, os 2 primeiros dizem o nível (M = 00).
  for (let k = 0; k < 8; k++) {
    const q = qrMatriz(OTPAUTH, { mascara: k });
    const bits = [0, 1, 2, 3, 4, 5].map((i) => q[i][8]).concat([q[7][8], q[8][8], q[8][7]], [5, 4, 3, 2, 1, 0].map((i) => q[8][i]));
    const valor = bits.reduce((a, b, i) => a | ((b ? 1 : 0) << i), 0) ^ 0x5412;
    assert.equal(valor >>> 10, k, `máscara ${k} gravada`);
  }
  assert.throws(() => qrMatriz('x'.repeat(300)), /grande demais/);
  assert.match(qrSvg('A'), /^<svg [^>]*viewBox="0 0 29 29"/);
});

test('QR: o OpenCV lê de volta o texto exato, em todas as versões (1 a 10) e as 8 máscaras', { skip: !temOpenCv && 'sem python3 com OpenCV nesta máquina' }, () => {
  const textos = ['A', 'Nodus ação ✓', OTPAUTH];
  for (const n of [17, 45, 80, 121, 160, 213]) textos.push(Array.from({ length: n }, (_, i) => 'abcdefghijklmnopqrstuvwxyz0123456789'[(i * 7 + n) % 36]).join(''));
  const casos = [];
  for (const t of textos) {
    casos.push({ t, m: qrMatriz(t).map((l) => l.map(Number).join('')) });
    for (let k = 0; k < 8; k++) casos.push({ t, m: qrMatriz(t, { mascara: k }).map((l) => l.map(Number).join('')) });
  }
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-'));
  const arquivo = path.join(pasta, 'casos.json');
  fs.writeFileSync(arquivo, JSON.stringify(casos));
  const r = spawnSync('python3', ['-I', path.join(AQUI, 'ler-qr.py'), arquivo], { encoding: 'utf8' });
  fs.rmSync(pasta, { recursive: true });
  assert.equal(r.status, 0, r.stderr);
  const linhas = r.stdout.trim().split('\n');
  assert.equal(linhas.length, casos.length);
  linhas.forEach((l, i) => assert.equal(l, 'ok', `${casos[i].t.slice(0, 30)} (${casos[i].m.length}x${casos[i].m.length}): ${l}`));
});
