// QR Code para o app autenticador ler o segredo da verificação em duas etapas. Sem biblioteca de fora:
// modo byte, correção de erro nível M, versões 1 a 10 (até 213 bytes, sobra para um endereço otpauth://).
// Segue a norma ISO/IEC 18004 no mesmo caminho do gerador de referência de Project Nayuki.

const ECC_POR_BLOCO = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCOS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const BITS_DO_FORMATO_M = 0;

function modulosDeDados(versao) {
  let n = (16 * versao + 128) * versao + 64;
  if (versao >= 2) {
    const alinhamentos = Math.floor(versao / 7) + 2;
    n -= (25 * alinhamentos - 10) * alinhamentos - 55;
    if (versao >= 7) n -= 36;
  }
  return n;
}
const palavrasDeDados = (v) => Math.floor(modulosDeDados(v) / 8) - ECC_POR_BLOCO[v] * BLOCOS[v];

// Aritmética no corpo de Galois GF(256) com o polinômio 0x11D.
function multiplicar(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z;
}
function divisorRs(grau) {
  const r = new Array(grau).fill(0);
  r[grau - 1] = 1;
  let raiz = 1;
  for (let i = 0; i < grau; i++) {
    for (let j = 0; j < r.length; j++) {
      r[j] = multiplicar(r[j], raiz);
      if (j + 1 < r.length) r[j] ^= r[j + 1];
    }
    raiz = multiplicar(raiz, 0x02);
  }
  return r;
}
function restoRs(dados, divisor) {
  const r = divisor.map(() => 0);
  for (const b of dados) {
    const fator = b ^ r.shift();
    r.push(0);
    divisor.forEach((coef, i) => (r[i] ^= multiplicar(coef, fator)));
  }
  return r;
}

function codificar(bytes, versao) {
  const bits = [];
  const por = (valor, n) => {
    for (let i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1);
  };
  por(0b0100, 4);
  por(bytes.length, versao <= 9 ? 8 : 16);
  for (const b of bytes) por(b, 8);
  const capacidade = palavrasDeDados(versao) * 8;
  por(0, Math.min(4, capacidade - bits.length));
  por(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacidade; pad ^= 0xec ^ 0x11) por(pad, 8);
  const palavras = [];
  for (let i = 0; i < bits.length; i += 8) palavras.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  return palavras;
}

function intercalarComEcc(dados, versao) {
  const nBlocos = BLOCOS[versao];
  const eccLen = ECC_POR_BLOCO[versao];
  const total = Math.floor(modulosDeDados(versao) / 8);
  const curtos = nBlocos - (total % nBlocos);
  const tamCurto = Math.floor(total / nBlocos);
  const divisor = divisorRs(eccLen);
  const blocos = [];
  for (let i = 0, k = 0; i < nBlocos; i++) {
    const parte = dados.slice(k, k + tamCurto - eccLen + (i < curtos ? 0 : 1));
    k += parte.length;
    const ecc = restoRs(parte, divisor);
    if (i < curtos) parte.push(0);
    blocos.push(parte.concat(ecc));
  }
  const saida = [];
  for (let i = 0; i < blocos[0].length; i++) {
    blocos.forEach((bloco, j) => {
      if (i !== tamCurto - eccLen || j >= curtos) saida.push(bloco[i]);
    });
  }
  return saida;
}

function posicoesDeAlinhamento(versao, tamanho) {
  if (versao === 1) return [];
  const n = Math.floor(versao / 7) + 2;
  const passo = Math.ceil((versao * 4 + 4) / (n * 2 - 2)) * 2;
  const r = [6];
  for (let pos = tamanho - 7; r.length < n; pos -= passo) r.splice(1, 0, pos);
  return r;
}

const MASCARAS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Matriz de módulos (true = escuro). opcoes.mascara (0 a 7) força uma máscara, para os testes. */
export function qrMatriz(texto, opcoes = {}) {
  const bytes = [...new TextEncoder().encode(String(texto))];
  let versao = 1;
  while (versao <= 10 && 4 + (versao <= 9 ? 8 : 16) + bytes.length * 8 > palavrasDeDados(versao) * 8) versao++;
  if (versao > 10) throw new Error('Texto grande demais para o QR.');
  const tam = versao * 4 + 17;
  const m = Array.from({ length: tam }, () => new Array(tam).fill(false));
  const fixo = Array.from({ length: tam }, () => new Array(tam).fill(false));
  const pintar = (x, y, escuro) => {
    m[y][x] = escuro;
    fixo[y][x] = true;
  };

  for (let i = 0; i < tam; i++) {
    pintar(6, i, i % 2 === 0);
    pintar(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [tam - 4, 3], [3, tam - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && x < tam && y >= 0 && y < tam) pintar(x, y, d !== 2 && d !== 4);
      }
    }
  }
  const alin = posicoesDeAlinhamento(versao, tam);
  alin.forEach((ay, i) =>
    alin.forEach((ax, j) => {
      const noFinder = (i === 0 && j === 0) || (i === 0 && j === alin.length - 1) || (i === alin.length - 1 && j === 0);
      if (noFinder) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) pintar(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }),
  );

  const formato = (mascara) => {
    const dados = (BITS_DO_FORMATO_M << 3) | mascara;
    let resto = dados;
    for (let i = 0; i < 10; i++) resto = (resto << 1) ^ ((resto >>> 9) * 0x537);
    const bits = ((dados << 10) | resto) ^ 0x5412;
    const b = (i) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) pintar(8, i, b(i));
    pintar(8, 7, b(6));
    pintar(8, 8, b(7));
    pintar(7, 8, b(8));
    for (let i = 9; i < 15; i++) pintar(14 - i, 8, b(i));
    for (let i = 0; i < 8; i++) pintar(tam - 1 - i, 8, b(i));
    for (let i = 8; i < 15; i++) pintar(8, tam - 15 + i, b(i));
    pintar(8, tam - 8, true);
  };
  formato(0); // reserva o lugar; a máscara escolhida reescreve
  if (versao >= 7) {
    let resto = versao;
    for (let i = 0; i < 12; i++) resto = (resto << 1) ^ ((resto >>> 11) * 0x1f25);
    const bits = (versao << 12) | resto;
    for (let i = 0; i < 18; i++) {
      const escuro = ((bits >>> i) & 1) === 1;
      const a = tam - 11 + (i % 3);
      const b = Math.floor(i / 3);
      pintar(a, b, escuro);
      pintar(b, a, escuro);
    }
  }

  const palavras = intercalarComEcc(codificar(bytes, versao), versao);
  let i = 0;
  for (let direita = tam - 1; direita >= 1; direita -= 2) {
    if (direita === 6) direita = 5;
    for (let v = 0; v < tam; v++) {
      for (let j = 0; j < 2; j++) {
        const x = direita - j;
        const subindo = ((direita + 1) & 2) === 0;
        const y = subindo ? tam - 1 - v : v;
        if (!fixo[y][x] && i < palavras.length * 8) {
          m[y][x] = ((palavras[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }

  const aplicar = (k) => {
    for (let y = 0; y < tam; y++) for (let x = 0; x < tam; x++) if (!fixo[y][x] && MASCARAS[k](x, y)) m[y][x] = !m[y][x];
  };
  let escolhida = opcoes.mascara;
  if (escolhida === undefined) {
    let menor = Infinity;
    for (let k = 0; k < 8; k++) {
      aplicar(k);
      formato(k);
      const p = penalidade(m);
      if (p < menor) {
        menor = p;
        escolhida = k;
      }
      aplicar(k);
    }
  }
  aplicar(escolhida);
  formato(escolhida);
  return m;
}

// Penalidade da norma: corridas longas, blocos 2x2, padrões parecidos com o do canto e equilíbrio claro/escuro.
function penalidade(m) {
  const tam = m.length;
  let p = 0;
  const somarHistorico = (corrida, h) => {
    if (h[0] === 0) corrida += tam;
    h.pop();
    h.unshift(corrida);
  };
  const padroes = (h) => {
    const n = h[1];
    const meio = n > 0 && h[2] === n && h[3] === n * 3 && h[4] === n && h[5] === n;
    return (meio && h[0] >= n * 4 && h[6] >= n ? 1 : 0) + (meio && h[6] >= n * 4 && h[0] >= n ? 1 : 0);
  };
  const linha = (valor) => {
    let cor = false;
    let corrida = 0;
    const h = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < tam; i++) {
      if (valor(i) === cor) {
        corrida++;
        if (corrida === 5) p += 3;
        else if (corrida > 5) p++;
      } else {
        somarHistorico(corrida, h);
        if (!cor) p += padroes(h) * 40;
        cor = valor(i);
        corrida = 1;
      }
    }
    if (cor) {
      somarHistorico(corrida, h);
      corrida = 0;
    }
    somarHistorico(corrida + tam, h);
    p += padroes(h) * 40;
  };
  for (let y = 0; y < tam; y++) linha((x) => m[y][x]);
  for (let x = 0; x < tam; x++) linha((y) => m[y][x]);
  let escuros = 0;
  for (let y = 0; y < tam; y++) {
    for (let x = 0; x < tam; x++) {
      if (m[y][x]) escuros++;
      if (x < tam - 1 && y < tam - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
    }
  }
  const total = tam * tam;
  p += (Math.ceil(Math.abs(escuros * 20 - total * 10) / total) - 1) * 10;
  return p;
}

/** SVG com margem de 4 módulos, escuro sobre branco (o app precisa de contraste, mesmo no tema escuro). */
export function qrSvg(texto, { rotulo = 'QR Code' } = {}) {
  const m = qrMatriz(texto);
  const tam = m.length + 8;
  let caminho = '';
  m.forEach((linha, y) => linha.forEach((escuro, x) => escuro && (caminho += `M${x + 4} ${y + 4}h1v1h-1z`)));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${tam} ${tam}" shape-rendering="crispEdges" role="img" aria-label="${rotulo.replace(/"/g, '&quot;')}"><rect width="${tam}" height="${tam}" fill="#fff"/><path d="${caminho}" fill="#000"/></svg>`;
}
