import assert from 'node:assert/strict';
import { test } from 'node:test';
import { criarMeta } from '../src/meta.js';

function metaCom(respostaFoto) {
  const chamadas = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    const corpo = init.body ? JSON.parse(init.body) : null;
    chamadas.push({ u, corpo });
    if (u.endsWith('/photos')) return respostaFoto(corpo);
    if (u.endsWith('/feed')) return new Response(JSON.stringify({ id: '111_1' }));
    return new Response('{}', { status: 500 });
  };
  const meta = criarMeta({ graphVersao: 'v26.0', agentes: [{ id: 'telles', canais: [{ tipo: 'messenger', id: '111', nome: 'Keni', token: 't' }] }], fetchImpl });
  return { meta, chamadas };
}

test('Meta recusa as fotos: publica com o link do imóvel', async () => {
  const { meta, chamadas } = metaCom(() => new Response(JSON.stringify({ error: { message: 'Invalid image format', code: 324 } }), { status: 400 }));
  const id = await meta.publicarComFotos({ pagina_id: '111', texto: 'Casa', fotos: ['https://x/1.webp', 'https://x/2.webp'], link: 'https://site/imovel/1' });
  assert.equal(id, '111_1');
  const feed = chamadas.find((c) => c.u.endsWith('/feed'));
  assert.equal(feed.corpo.link, 'https://site/imovel/1');
  assert.equal(feed.corpo.attached_media, undefined);
});

test('uma foto recusada: publica com as outras', async () => {
  let n = 0;
  const { meta, chamadas } = metaCom(() => (++n === 1 ? new Response(JSON.stringify({ error: { message: 'bad', code: 324 } }), { status: 400 }) : new Response(JSON.stringify({ id: `f${n}` }))));
  await meta.publicarComFotos({ pagina_id: '111', texto: 'Casa', fotos: ['a', 'b', 'c'], link: 'https://site/1' });
  assert.equal(chamadas.find((c) => c.u.endsWith('/feed')).corpo.attached_media.length, 2);
});

test('token vencido: não tenta outro jeito, mostra o erro', async () => {
  const { meta, chamadas } = metaCom(() => new Response(JSON.stringify({ error: { message: 'expired', code: 190 } }), { status: 400 }));
  await assert.rejects(meta.publicarComFotos({ pagina_id: '111', texto: 'Casa', fotos: ['a'], link: 'https://site/1' }), /Token da Página expirou/);
  assert.ok(!chamadas.some((c) => c.u.endsWith('/feed')));
});
