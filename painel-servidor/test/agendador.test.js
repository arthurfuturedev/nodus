import assert from 'node:assert/strict';
import { test } from 'node:test';
import { criarAgendador } from '../src/agendador.js';
import { normalizarAgentes } from '../src/config.js';
import { abrirBanco } from '../src/db.js';
import { meiaNoite } from '../src/tempo.js';

function montar({ semSabado = true } = {}) {
  const repo = abrirBanco(':memory:');
  const publicados = [];
  const posts = {
    async publicar({ agente, pagina_id }) {
      publicados.push(pagina_id);
      repo.registrarPost({ agente_id: agente.id, pagina_id, ref: `R${publicados.length}`, texto: 't', fb_post_id: 'x', status: 'publicado' }, Date.now());
      return { ref: 'R', fb_post_id: 'x' };
    },
  };
  const agentes = normalizarAgentes([
    {
      id: 'telles',
      canais: [{ tipo: 'messenger', id: '111' }, { tipo: 'messenger', id: '222' }, { tipo: 'whatsapp', id: '333' }],
      posts: { ativo: true, site: 'https://x', horario: '11:00', dias: [0, 1, 2, 3, 4, 5, 6], fuso: 'America/Cuiaba', semSabado },
    },
    { id: 'sem-posts', canais: [{ tipo: 'messenger', id: '444' }] },
  ]);
  const ag = criarAgendador({ config: { agentes }, repo, posts, log: {} });
  return { ag, publicados, repo };
}

const espera = () => new Promise((ok) => setTimeout(ok, 20));
const as11 = (a, m, d) => meiaNoite(a, m, d, 'America/Cuiaba') + 11 * 3600e3;

test('domingo 11h: um post em cada Página do Facebook, só uma vez', async () => {
  const { ag, publicados } = montar();
  ag.tique(as11(2026, 12, 20));
  await espera();
  ag.tique(as11(2026, 12, 20) + 15_000);
  await espera();
  assert.deepEqual(publicados, ['111', '222']);
});

test('sábado 11h: nada sai para quem guarda o sábado', async () => {
  const { ag, publicados } = montar();
  ag.tique(as11(2026, 12, 19));
  await espera();
  assert.deepEqual(publicados, []);
});

test('sábado 11h: sai para agente que posta no sábado', async () => {
  const { ag, publicados } = montar({ semSabado: false });
  ag.tique(as11(2026, 12, 19));
  await espera();
  assert.deepEqual(publicados, ['111', '222']);
});

test('posts desligados no painel: nada sai', async () => {
  const { ag, publicados, repo } = montar();
  repo.salvarAjuste('posts_ativos:telles', false);
  ag.tique(as11(2026, 12, 21));
  await espera();
  assert.deepEqual(publicados, []);
});
