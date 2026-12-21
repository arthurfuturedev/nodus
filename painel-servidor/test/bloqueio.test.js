// Bloqueio de login. Conta com duas etapas (equipe Nodus): só o IP bloqueia, e a equipe é avisada; ninguém que
// erre a senha de propósito tranca o dono fora. Conta sem duas etapas (cliente): bloqueio por e-mail, como antes.
// PROXIES_CONFIAVEIS: quantos proxies há na frente do painel (Traefik = 1; Cloudflare + Traefik = 2).
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, test } from 'node:test';
import { criarAgendador } from '../src/agendador.js';
import { criarRegistroDeEventos } from '../src/atualizacoes.js';
import { criarApp } from '../src/app.js';
import { hashSenha } from '../src/auth.js';
import { normalizarAgentes, validarConfig } from '../src/config.js';
import { abrirBanco } from '../src/db.js';
import { criarMeta } from '../src/meta.js';
import { criarPosts } from '../src/posts.js';
import { CHAVE_DE_TESTE, entrarNoPainel } from './apoio-duas-etapas.js';

const configBase = {
  n8nChave: 'chave-n8n-de-teste-com-24-chars',
  anthropicChave: 'sk-teste',
  graphVersao: 'v26.0',
  humanAgentAprovado: false,
  pausaHoras: 12,
  origens: ['https://arthurfuturedev.github.io'],
  custos: { dolar: 5.75, iof: 0.035, taxaCobranca: 0.0499, vps: 42.99 },
  painelUrl: 'https://arthurfuturedev.github.io/nodus/painel/',
  segredoChave: CHAVE_DE_TESTE,
  agentes: normalizarAgentes([{ id: 'telles', nome: 'Telles', cliente: 'Edna Telles Imóveis', empresa_id: 'edna', canais: [{ tipo: 'messenger', id: '111', nome: 'Keni', token: 'tok-keni' }] }]),
};
const fetchFalso = async () => new Response('{}', { status: 500 });
const servidores = [];
after(() => servidores.forEach((s) => s.close()));

async function subir(extra = {}) {
  const config = { ...configBase, ...extra };
  const repo = abrirBanco(':memory:');
  repo.criarEmpresa({ id: 'edna', nome: 'Edna Telles Imóveis' });
  repo.criarUsuario({ nome: 'Arthur', email: 'arthur@nodus.com', senha_hash: hashSenha('senha-do-arthur'), papel: 'nodus', dono: true });
  repo.criarUsuario({ nome: 'Edna', email: 'edna@imob.com', senha_hash: hashSenha('senha-da-edna'), papel: 'cliente', agentes: ['telles'], empresa_id: 'edna' });
  const meta = criarMeta({ graphVersao: config.graphVersao, agentes: config.agentes, fetchImpl: fetchFalso });
  const evento = criarRegistroDeEventos({ repo, avisar: () => {} });
  const posts = criarPosts({ config, repo, meta, evento, fetchImpl: fetchFalso });
  const agendador = criarAgendador({ config, repo, posts, evento, log: {}, opcoesCatalogo: { fetchImpl: fetchFalso, pausaMs: 0 } });
  const app = criarApp({ config, repo, meta, posts, agendador, atualizacoes: null, evento, fetchImpl: fetchFalso });
  const servidor = http.createServer((req, res) => app.lidar(req, res));
  servidores.push(servidor);
  await new Promise((ok) => servidor.listen(0, ok));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const login = async (email, senha, xff) => {
    const r = await fetch(`${base}/api/entrar`, { method: 'POST', headers: { 'content-type': 'application/json', ...(xff ? { 'x-forwarded-for': xff } : {}) }, body: JSON.stringify({ email, senha }) });
    return { status: r.status, dados: await r.json() };
  };
  const sistema = () => repo.listarEventos({ agentes: [], incluirSemAgente: true, limite: 300 }).map((e) => `${e.nivel}|${e.texto}`);
  return { base, login, sistema };
}

test('dono com duas etapas: senha errada de vários IPs não tranca a conta; a equipe é avisada uma vez', async () => {
  const s = await subir();
  assert.equal((await entrarNoPainel(s.base, { email: 'arthur@nodus.com', senha: 'senha-do-arthur' })).status, 200, 'ativa as duas etapas');
  for (let i = 0; i < 10; i++) assert.equal((await s.login('arthur@nodus.com', `chute-${i}`, `203.0.113.${i}`)).status, 401);
  const depois = await s.login('arthur@nodus.com', 'senha-do-arthur', '198.51.100.20');
  assert.equal(depois.status, 200, 'o dono continua entrando');
  assert.equal(depois.dados.precisa_codigo, true, 'e ainda precisa do código');
  const avisos = s.sistema().filter((t) => t.includes('senhas erradas para arthur@nodus.com'));
  assert.equal(avisos.length, 1);
  assert.match(avisos[0], /^aviso\|8 senhas erradas para arthur@nodus\.com em 15 minutos \(último IP 203\.0\.113\.7\)\. Não bloqueei a conta: ela tem duas etapas/);
});

test('dono com duas etapas: o mesmo IP errando 8 vezes fica bloqueado (o bloqueio por IP continua)', async () => {
  const s = await subir();
  await entrarNoPainel(s.base, { email: 'arthur@nodus.com', senha: 'senha-do-arthur' });
  for (let i = 0; i < 8; i++) await s.login('arthur@nodus.com', `chute-${i}`, '203.0.113.50');
  assert.equal((await s.login('arthur@nodus.com', 'senha-do-arthur', '203.0.113.50')).status, 429);
  assert.equal((await s.login('arthur@nodus.com', 'senha-do-arthur', '203.0.113.51')).status, 200);
});

test('cliente (sem duas etapas) continua com o bloqueio por e-mail', async () => {
  const s = await subir();
  for (let i = 0; i < 8; i++) assert.equal((await s.login('edna@imob.com', `chute-${i}`, `203.0.113.${i}`)).status, 401);
  assert.equal((await s.login('edna@imob.com', 'senha-da-edna', '198.51.100.30')).status, 429);
  assert.ok(s.sistema().some((t) => /^aviso\|Login de edna@imob\.com bloqueado por 15 minutos/.test(t)));
});

test('PROXIES_CONFIAVEIS=2 (Cloudflare + Traefik): vale o penúltimo endereço; com menos endereços, o primeiro', async () => {
  const s = await subir({ proxiesConfiaveis: 2 });
  // Cloudflare escreve o IP do cliente; o Traefik acrescenta o do Cloudflare. O primeiro é inventado por quem chama.
  for (let i = 0; i < 8; i++) await s.login('edna@imob.com', `chute-${i}`, `1.2.3.4, 198.51.100.77, 172.70.${i}.1`);
  assert.ok(s.sistema().some((t) => t.includes('último IP 198.51.100.77')), 'trilha com o IP do cliente, não o do Cloudflare');
  assert.equal((await s.login('arthur@nodus.com', 'senha-do-arthur', '9.9.9.9, 198.51.100.77, 172.70.0.9')).status, 429, 'o IP do cliente ficou bloqueado');
  assert.equal((await s.login('arthur@nodus.com', 'senha-do-arthur', '198.51.100.77, 172.70.0.9')).status, 429);
  // Quem fala direto com a VPS (pulando o Cloudflare): o Traefik deixa só um endereço, o de quem conectou.
  assert.equal((await s.login('arthur@nodus.com', 'senha-do-arthur', '203.0.113.200')).status, 200);
});

test('PROXIES_CONFIAVEIS=0 (sem proxy): o X-Forwarded-For é ignorado e vale quem conectou', async () => {
  const s = await subir({ proxiesConfiaveis: 0 });
  for (let i = 0; i < 8; i++) await s.login(`chute${i}@x.com`, 'x', `203.0.113.${i}`);
  assert.equal((await s.login('edna@imob.com', 'senha-da-edna', '198.51.100.99')).status, 429, 'trocar o cabeçalho não escapa do bloqueio');
});

test('PROXIES_CONFIAVEIS: número inteiro de 0 a 5', () => {
  const base = { n8nChave: 'chave-n8n-de-teste-com-24-chars', adminSenha: '' };
  assert.deepEqual(validarConfig({ ...base, proxiesConfiaveis: 1 }), []);
  assert.deepEqual(validarConfig({ ...base, proxiesConfiaveis: 0 }), []);
  for (const ruim of [-1, 1.5, 6, Number.NaN]) assert.ok(validarConfig({ ...base, proxiesConfiaveis: ruim }).some((f) => /PROXIES_CONFIAVEIS/.test(f)), String(ruim));
});
