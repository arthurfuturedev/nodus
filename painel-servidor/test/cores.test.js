// Toda cor da tela sai de uma variável em :root. Sem isto, um tema novo deixa pedaços com a cor do antigo.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const ler = (f) => fs.readFileSync(new URL(`../../painel/${f}`, import.meta.url), 'utf8');
const COR = /#[0-9a-f]{3,8}\b(?=[\s;,)"'/])|\b(?:rgb|hsl)a?\(|(?<![-\w])(?:white|black)(?![-\w])/i;

test('app.css: nenhuma cor fixa fora de :root', () => {
  const css = ler('app.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const raizes = css.match(/:root(\[data-tema='claro'\])? \{[\s\S]*?\n\}/g);
  assert.equal(raizes.length, 2, 'as variáveis ficam em dois lugares: o escuro e o claro');
  const fixas = css
    .replace(raizes[0], '')
    .replace(raizes[1], '')
    .split('\n')
    .filter((l) => COR.test(l) && !/mask-image/.test(l) && !/::backdrop/.test(l)); // na máscara, preto é "mostrar"; no fundo do diálogo, é a reserva de navegador antigo
  assert.deepEqual(fixas, []);
  const usadas = new Set([...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));
  const definidas = new Set([...css.matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
  assert.deepEqual([...usadas].filter((v) => !definidas.has(v)), [], 'toda variável usada existe');
});

// ---------- Contraste nos dois modos ----------
const variaveis = (seletor) => {
  const bloco = ler('app.css').replace(/\/\*[\s\S]*?\*\//g, '').split(`${seletor} {`)[1].split('\n}')[0];
  return Object.fromEntries([...bloco.matchAll(/(--[\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]));
};
const escuro = variaveis('\n:root');
const claro = { ...escuro, ...variaveis(":root[data-tema='claro']") };
const misturar = (a, b, parte) => a.map((x, i) => x * parte + b[i] * (1 - parte));
/** Cor de uma expressão do CSS por cima de uma base (para o que é meio transparente). */
function cor(tema, expressao, base) {
  const v = expressao.trim();
  if (v === 'transparent') return base;
  if (v.startsWith('var(')) return cor(tema, tema[v.slice(4, -1)], base);
  const mistura = /^color-mix\(in srgb, (var\([^)]+\)) (\d+)%, (.+)\)$/.exec(v);
  if (mistura) return misturar(cor(tema, mistura[1], base), cor(tema, mistura[3], base), mistura[2] / 100);
  assert.match(v, /^#[0-9a-f]{6}$/, `${v} é uma cor inteira`);
  return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
}
const brilho = (c) => c.map((x) => x / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
const contraste = (a, b) => {
  const [x, y] = [brilho(a), brilho(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

for (const [modo, tema] of Object.entries({ escuro, claro })) {
  test(`modo ${modo}: todo texto tem contraste de 4,5 ou mais no fundo em que aparece`, () => {
    const v = (nome) => `var(${nome})`;
    const fundos = ['--tinta', '--painel', '--painel2'];
    // [texto, fundo, o que está atrás do fundo quando ele é meio transparente]
    const pares = [
      ...['--texto', '--mudo'].flatMap((t) => [...fundos, '--painel3'].map((f) => [t, f])),
      ['--sinal-texto', '--painel3'], ['--violeta', '--painel3'],
      ...['--sinal-texto', '--violeta', '--alerta', '--erro', '--ok', '--quente'].flatMap((t) => fundos.map((f) => [t, f])),
      ['--texto', '--fundo-botao'], ['--mudo', '--fundo-botao'], ['--sinal-texto', '--fundo-botao'], ['--texto', '--fundo-campo'], ['--mudo', '--fundo-campo'], ['--mudo', '--fundo-desligado'], ['--texto', '--aba-ativa'],
      ...['--painel', '--painel2', '--painel3'].flatMap((atras) => [['--alerta', '--fundo-espera', atras], ['--violeta', '--fundo-com-alguem', atras], ['--quente', '--fundo-quente', atras], ['--morno', '--fundo-morno', atras], ['--frio', '--fundo-frio', atras], ['--alerta', '--selo-alerta', atras], ['--ok', '--selo-ok', atras]]),
      ['--violeta', '--selo-violeta'], ['--erro', '--selo-erro'], ['--sinal', '--selo-sinal', '--painel2'], ['--alerta', '--fila-alerta', '--painel2'], ['--quente', '--fila-quente', '--painel2'], ['--erro', '--fundo-pdf'], ['--frio', '--fundo-imagem'],
      ['--sobre-alerta', '--alerta-cheio'], ['--sobre-quente', '--quente'], ['--sobre-morno', '--morno'], ['--sobre-frio', '--frio'], ['--sobre-erro', '--erro'],
      ['--sinal-tinta', '--sinal'], ['--balao-cliente-texto', '--balao-cliente'], ['--balao-ia-texto', '--balao-ia', '--tinta'], ['--sinal-texto', '--balao-ia', '--tinta'], ['--balao-equipe-texto', '--balao-equipe'],
    ];
    const fracos = pares
      .map(([t, f, atras = '--painel']) => [t, f, atras, contraste(cor(tema, v(t)), cor(tema, v(f), cor(tema, v(atras))))])
      .filter((p) => p[3] < 4.5)
      .map(([t, f, atras, r]) => `${t} em ${f} sobre ${atras}: ${r.toFixed(2)}`);
    assert.deepEqual(fracos, []);
  });
}

test('Quente, Morno, Frio, "Esperando" e "Com alguém" têm cores diferentes nos dois modos', () => {
  for (const tema of [escuro, claro]) assert.equal(new Set(['--quente', '--morno', '--frio', '--alerta', '--violeta'].map((n) => cor(tema, `var(${n})`).join())).size, 5);
});

test('tema.js: escuro sem escolha, troca na hora, guarda por aparelho e aguenta armazenamento bloqueado', () => {
  const codigo = ler('tema.js');
  const abrir = (localStorage) => {
    const raiz = { dataset: {} };
    const barra = { setAttribute: (_, v) => (barra.cor = v) };
    const window = {};
    const ouvintes = {};
    new Function('window', 'document', 'localStorage', 'addEventListener', codigo)(window, { documentElement: raiz, querySelector: () => barra }, localStorage, (n, fn) => (ouvintes[n] = fn));
    return { raiz, barra, tema: window.NODUS_TEMA, ouvintes };
  };
  const guardado = {};
  const armazem = { getItem: (k) => guardado[k] ?? null, setItem: (k, v) => (guardado[k] = v) };
  let p = abrir(armazem);
  assert.deepEqual([p.raiz.dataset.tema, p.tema.atual(), p.barra.cor], [undefined, 'escuro', escuro['--tinta']]);
  p.tema.mudar('claro');
  assert.deepEqual([p.raiz.dataset.tema, p.tema.atual(), p.barra.cor], ['claro', 'claro', claro['--tinta']]);
  p = abrir(armazem);
  assert.equal(p.tema.atual(), 'claro', 'na próxima vez já abre claro');
  p.ouvintes.storage({ key: 'nodus-tema', newValue: 'escuro' });
  assert.equal(p.tema.atual(), 'escuro', 'outra aba trocou');
  guardado['nodus-tema'] = 'roxo';
  assert.equal(abrir(armazem).tema.atual(), 'escuro');
  const bloqueado = { getItem: () => { throw new Error('bloqueado'); }, setItem: () => { throw new Error('bloqueado'); } };
  p = abrir(bloqueado);
  p.tema.mudar('claro');
  assert.equal(p.tema.atual(), 'claro');
});

test('o tema entra antes do CSS e do resto da página', () => {
  const html = ler('index.html');
  assert.ok(html.indexOf('src="tema.js') > 0 && html.indexOf('src="tema.js') < html.indexOf('rel="stylesheet"'));
  assert.match(html, /Content-Security-Policy" content="default-src 'self'/);
});

test('index.html e app.js: nenhuma cor fixa', () => {
  const html = ler('index.html').split('\n').filter((l) => COR.test(l.replace(/href="#[^"]*"|url\(#[^)]*\)/g, '')) && !/theme-color/.test(l));
  assert.deepEqual(html, []);
  const js = ler('app.js').split('\n').filter((l) => /#[0-9a-f]{6}\b|rgba?\(\d|style\.(color|background)/i.test(l));
  assert.deepEqual(js, []);
});
