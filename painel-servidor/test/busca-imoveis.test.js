// O agente do n8n procura imóveis no catálogo que o painel lê do site.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { criarAgendador } from '../src/agendador.js';
import { criarApp } from '../src/app.js';
import { buscarImoveis } from '../src/busca-imoveis.js';
import { normalizarAgentes } from '../src/config.js';
import { abrirBanco } from '../src/db.js';
import { criarMeta } from '../src/meta.js';
import { meiaNoite } from '../src/tempo.js';

const PAGINA = '900000000000001';
const casa = (ref, preco, quartos, bairro, extra = {}) => ({
  ref, url: `https://imobiliaria.exemplo/imovel/casa/${ref}`, titulo: `Casa ${ref}`, tipo: 'Casa', bairro, cidade: 'Cidade Exemplo/MT', preco, preco_anterior: null,
  quartos, suites: 1, banheiros: 2, vagas: 2, area: 80, situacao: null, mcmv: preco <= 400000, financiavel: true, status: null, transacao: 'Venda',
  fotos: [`https://fotos.exemplo/${ref}.jpg`], descricao: 'Texto longo que não interessa', atualizado_site: null, ...extra,
});
const LISTA = [
  casa('101', 285000, 2, 'Vila Nova'), casa('102', 390000, 3, 'Jardim Floriza'), casa('103', 400000, 3, 'Jardim Buritis'), casa('104', 620000, 4, 'Centro'),
  casa('105', 1500, 3, 'Centro', { transacao: 'Aluguel' }), casa('106', null, 3, 'Centro'), casa('107', 180000, null, 'Vila Nova', { tipo: 'Terreno', quartos: null, area: 300 }),
];
const refs = (r) => r.imoveis.map((i) => i.ref);

test('busca: valor, quartos e bairro sem acento; do mais caro que cabe para o mais barato; aluguel e sem preço ficam fora', () => {
  assert.deepEqual(refs(buscarImoveis(LISTA, { valor_max: 400000 })), ['103', '102', '101', '107']);
  assert.deepEqual(refs(buscarImoveis(LISTA, { valor_max: 400000, quartos: 3 })), ['103', '102']);
  assert.deepEqual(refs(buscarImoveis(LISTA, { bairro: 'jardim buritis' })), ['103']);
  assert.deepEqual(refs(buscarImoveis(LISTA, { tipo: 'terreno' })), ['107']);
  assert.deepEqual(refs(buscarImoveis(LISTA, { tipo: 'casas', limite: 2 })), ['104', '103']);
});

test('busca sem resultado afrouxa um critério por vez e diz qual, para o agente não fingir que achou', () => {
  const noBairro = buscarImoveis(LISTA, { bairro: 'Centro', valor_max: 400000, quartos: 3 });
  assert.deepEqual([refs(noBairro), noBairro.afrouxado], [['103', '102'], ['bairro']]);
  const caro = buscarImoveis(LISTA, { valor_max: 270000, quartos: 2 });
  assert.deepEqual([refs(caro), caro.afrouxado], [['101'], ['valor (até 10% acima)']]);
  const nada = buscarImoveis(LISTA, { valor_max: 50000 });
  assert.deepEqual([nada.imoveis, nada.total], [[], 0]);
});

test('por referência: na ordem pedida, ignora o que saiu do site; os campos são só os que o agente usa', () => {
  const r = buscarImoveis(LISTA, { refs: '103, 999,101' });
  assert.deepEqual(refs(r), ['103', '101']);
  assert.deepEqual(r.imoveis[0], {
    ref: '103', titulo: 'Casa 103', tipo: 'Casa', bairro: 'Jardim Buritis', cidade: 'Cidade Exemplo/MT', preco: 400000, quartos: 3, suites: 1, banheiros: 2, vagas: 2, area: 80, situacao: null,
    mcmv: true, url: 'https://imobiliaria.exemplo/imovel/casa/103', foto: 'https://fotos.exemplo/103.jpg',
  });
});

let interno;
let externo;
let repo;
let app;
before(async () => {
  repo = abrirBanco(':memory:');
  const agentes = normalizarAgentes([{ id: 'telles', nome: 'Telles', cliente: 'X', canais: [{ tipo: 'messenger', id: PAGINA, nome: 'P' }], posts: { ativo: false, site: 'https://imobiliaria.exemplo' } }]);
  const config = { n8nChave: 'chave-n8n-de-teste-com-24-chars', graphVersao: 'v26.0', pausaHoras: 24, origens: [], custos: {}, agentes };
  app = criarApp({ config, repo, meta: criarMeta({ graphVersao: 'v26.0', agentes, fetchImpl: async () => new Response('{}') }), evento: () => {}, fetchImpl: async () => new Response('{}') });
  interno = http.createServer((q, s) => app.lidarInterno(q, s));
  externo = http.createServer((q, s) => app.lidar(q, s));
  for (const s of [interno, externo]) await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
});
after(() => {
  interno.close();
  externo.close();
  app.fechar();
});
const pedir = (servidor, caminho, headers = {}) => fetch(`http://127.0.0.1:${servidor.address().port}${caminho}`, { headers });

test('rota do n8n: catálogo vazio avisa; com imóveis responde a busca; de fora precisa da chave; Página desconhecida é recusada', async () => {
  const vazio = await (await pedir(interno, `/api/n8n/imoveis?pagina_id=${PAGINA}&valor_max=400000`)).json();
  assert.deepEqual([vazio.catalogo_vazio, vazio.imoveis], [true, []]);
  for (const i of LISTA) repo.salvarImovel('telles', i);
  const r = await (await pedir(interno, `/api/n8n/imoveis?pagina_id=${PAGINA}&valor_max=400000&quartos=3&limite=1`)).json();
  assert.deepEqual([refs(r), r.total, r.catalogo_vazio], [['103'], 2, false]);
  assert.equal((await pedir(externo, `/api/n8n/imoveis?pagina_id=${PAGINA}`)).status, 401);
  assert.equal((await pedir(interno, '/api/n8n/imoveis?pagina_id=1')).status, 404);
  // O Claude às vezes manda o parâmetro vazio, "null" ou "R$ 400 mil".
  const torto = await (await pedir(interno, `/api/n8n/imoveis?pagina_id=${PAGINA}&valor_max=R%24%20400.000&quartos=null&bairro=&tipo=undefined`)).json();
  assert.deepEqual(refs(torto), ['103', '102', '101', '107']);
});

test('catálogo: agente com site é lido todo dia às 6h, mesmo sem posts automáticos; sem site, nunca', async () => {
  const lidos = [];
  const agentes = normalizarAgentes([
    { id: 'com-site', canais: [], posts: { ativo: false, site: 'https://a.exemplo', fuso: 'America/Cuiaba' } },
    { id: 'sem-site', canais: [] },
  ]);
  const fetchImpl = async (u) => (lidos.push(String(u)), new Response('<loc>nada</loc>'));
  const ag = criarAgendador({ config: { agentes }, repo: abrirBanco(':memory:'), posts: {}, log: {}, opcoesCatalogo: { fetchImpl } });
  const seis = (d) => meiaNoite(2027, 1, d, 'America/Cuiaba') + 6 * 3600e3;
  for (const d of [5, 5, 6]) {
    ag.tique(seis(d));
    await new Promise((ok) => setTimeout(ok, 10));
  }
  assert.deepEqual(lidos, ['https://a.exemplo/sitemap.xml', 'https://a.exemplo/sitemap.xml']);
});
