// Toda cor da tela sai de uma variável em :root. Sem isto, um tema novo deixa pedaços com a cor do antigo.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const ler = (f) => fs.readFileSync(new URL(`../../painel/${f}`, import.meta.url), 'utf8');
const COR = /#[0-9a-f]{3,8}\b(?=[\s;,)"'/])|\b(?:rgb|hsl)a?\(|(?<![-\w])(?:white|black)(?![-\w])/i;

test('app.css: nenhuma cor fixa fora de :root', () => {
  const css = ler('app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const raiz = /:root \{[\s\S]*?\n\}/.exec(css)[0];
  assert.equal(css.match(/:root \{/g).length, 1, 'as variáveis ficam num lugar só');
  const fixas = css
    .replace(raiz, '')
    .split('\n')
    .filter((l) => COR.test(l) && !/mask-image/.test(l) && !/::backdrop/.test(l)); // na máscara, preto é "mostrar"; no fundo do diálogo, é a reserva de navegador antigo
  assert.deepEqual(fixas, []);
  const usadas = new Set([...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));
  const definidas = new Set([...css.matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
  assert.deepEqual([...usadas].filter((v) => !definidas.has(v)), [], 'toda variável usada existe');
});

test('index.html e app.js: nenhuma cor fixa', () => {
  const html = ler('index.html').split('\n').filter((l) => COR.test(l.replace(/href="#[^"]*"|url\(#[^)]*\)/g, '')) && !/theme-color/.test(l));
  assert.deepEqual(html, []);
  const js = ler('app.js').split('\n').filter((l) => /#[0-9a-f]{6}\b|rgba?\(\d|style\.(color|background)/i.test(l));
  assert.deepEqual(js, []);
});
