import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { custoUsd, precoDoModelo, usdParaReais } from '../src/claude.js';
import { dinheiro, imovelDaPagina, textoLimpo, urlsDeImoveis } from '../src/catalogo.js';
import { abrirBanco } from '../src/db.js';
import { filaDaPagina, pontuar } from '../src/ranking.js';
import { textoFinal } from '../src/posts.js';
import { intervaloDoMes, meiaNoite, partesNoFuso, podePostar } from '../src/tempo.js';
import { historicoParaClaude, janelaDaConversa } from '../src/app.js';

const html = fs.readFileSync(new URL('./fixture-imovel.html', import.meta.url), 'utf8');
const xml = fs.readFileSync(new URL('./fixture-sitemap.xml', import.meta.url), 'utf8');
const DIA = 864e5;

test('sitemap: só pega páginas de imóvel', () => {
  const urls = urlsDeImoveis(xml);
  assert.equal(urls.length, 2);
  assert.ok(urls.every((u) => u.includes('/imovel/')));
});

test('página do Tecimob vira imóvel', () => {
  const i = imovelDaPagina(html, 'https://ednatellesimoveis.com.br/imovel/x/410');
  assert.equal(i.ref, '410');
  assert.equal(i.preco, 420000);
  assert.equal(i.preco_anterior, null);
  assert.equal(i.quartos, 2);
  assert.equal(i.suites, 1);
  assert.equal(i.area, 75);
  assert.equal(i.mcmv, true);
  assert.equal(i.bairro, 'Parque do Bosque');
  assert.equal(i.cidade, 'Tangará da Serra/MT');
  assert.equal(i.tipo, 'Casa');
  assert.equal(i.fotos.length, 13);
  assert.equal(i.atualizado_site, 1794918541000);
  assert.ok(!/[<>*]/.test(i.descricao), 'descrição sem HTML nem markdown');
  assert.ok(!/\p{Extended_Pictographic}/u.test(i.descricao), 'descrição sem emoji');
});

test('dinheiro e texto', () => {
  assert.equal(dinheiro('R$420.000,00'), 420000);
  assert.equal(dinheiro('R$ 1.234.567,89'), 1234567.89);
  assert.equal(dinheiro('R$0,00'), null);
  assert.equal(dinheiro('Consulte'), null);
  assert.equal(textoLimpo('<p>Olá &amp; tchau</p><p>linha 2</p>'), 'Olá & tchau\nlinha 2');
});

test('custo do Claude por modelo', () => {
  // 10 mil de entrada + 500 de saída no Haiku 5.5: 10000*0.1 + 500*0.5 = 1250 / 1e6
  assert.equal(custoUsd('claude-haiku-5-5', { input_tokens: 10000, output_tokens: 500 }), 0.00125);
  // Sonnet 5.5 com cache: 2000 entrada, 8000 cache lido, 300 saída
  const s = custoUsd('claude-sonnet-5-5', { input_tokens: 2000, cache_read_input_tokens: 8000, output_tokens: 300 });
  assert.ok(Math.abs(s - (2000 * 2 + 8000 * 0.1 + 300 * 10) / 1e6) < 1e-12);
  // Cache de 1 hora custa 2x a entrada
  const h = custoUsd('claude-sonnet-5-5', { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1000, cache_creation: { ephemeral_1h_input_tokens: 1000 } });
  assert.ok(Math.abs(h - (1000 * 4) / 1e6) < 1e-12);
  assert.equal(precoDoModelo('claude-sonnet-5-20260101').nome, 'claude-sonnet-5');
  assert.equal(precoDoModelo('claude-sonnet-5-5').nome, 'claude-sonnet-5-5');
  assert.equal(custoUsd('modelo-desconhecido', { input_tokens: 1 }), null);
  assert.ok(Math.abs(usdParaReais(1, { dolar: 5.75, iof: 0.035 }) - 5.95125) < 1e-9);
});

test('fuso de Cuiabá e o sábado', () => {
  const fuso = 'America/Cuiaba';
  const meia = meiaNoite(2026, 12, 18, fuso); // sexta
  assert.equal(new Date(meia).toISOString(), '2026-12-18T04:00:00.000Z');
  assert.equal(partesNoFuso(meia, fuso).diaSemana, 5);
  assert.equal(podePostar(meia + 11 * 3600e3, fuso).pode, true); // sexta 11h
  assert.equal(podePostar(meia + 17 * 3600e3, fuso).pode, false); // sexta 17h
  assert.equal(podePostar(meia + 30 * 3600e3, fuso).pode, false); // sábado 6h
  assert.equal(podePostar(meia + 48 * 3600e3 + 11 * 3600e3, fuso).pode, true); // domingo 11h
  assert.equal(podePostar(meia + 30 * 3600e3, fuso, false).pode, true); // agente que posta no sábado
  const { diasNoMes } = intervaloDoMes('2026-02', fuso);
  assert.equal(diasNoMes, 28);
});

test('ranking: MCMV barato ganha, repetição é bloqueada', () => {
  const agora = Date.UTC(2026, 11, 17, 15);
  const base = { ativo: true, prioridade: 0, status: 'Disponível', transacao: 'VENDA', fotos: Array(10).fill('https://x'), situacao: 'Pronto para morar' };
  const imoveis = [
    { ...base, ref: 'A', preco: 870000, mcmv: false, financiavel: true },
    { ...base, ref: 'B', preco: 260000, mcmv: true, financiavel: true },
    { ...base, ref: 'C', preco: 620000, preco_anterior: 670000, mcmv: false, financiavel: true },
    { ...base, ref: 'D', preco: 300000, mcmv: true, fotos: ['https://x'] }, // poucas fotos
    { ...base, ref: 'E', preco: 250000, mcmv: true, prioridade: -1 }, // pulado
  ];
  const fila = filaDaPagina(imoveis, [], '1', agora);
  assert.deepEqual(fila.map((x) => x.imovel.ref), ['B', 'C', 'A']);

  // B saiu na Página 2 há 3 dias: na Página 1 não pode sair esta semana
  const posts = [{ ref: 'B', pagina_id: '2', criado_em: agora - 3 * DIA }];
  assert.equal(filaDaPagina(imoveis, posts, '1', agora)[0].imovel.ref, 'C');
  // Depois de 10 dias pode, mas com penalidade
  const r = pontuar(imoveis[1], { posts: [{ ref: 'B', pagina_id: '2', criado_em: agora - 10 * DIA }], pagina_id: '1', agora });
  assert.ok(r.motivos.includes('Postado nos últimos 60 dias'));
  // Na mesma Página, bloqueado por 30 dias
  assert.ok(pontuar(imoveis[1], { posts: [{ ref: 'B', pagina_id: '1', criado_em: agora - 20 * DIA }], pagina_id: '1', agora }).fora);
  // Priorizado vai para o topo
  imoveis[0].prioridade = 1;
  assert.equal(filaDaPagina(imoveis, [], '1', agora)[0].imovel.ref, 'A');
});

test('texto final leva link e CRECI', () => {
  const t = textoFinal('Casa pronta para morar.', { url: 'https://site/imovel/1' }, { creci: '12345-F' });
  assert.match(t, /Fotos e detalhes: https:\/\/site\/imovel\/1/);
  assert.match(t, /CRECI 12345-F$/);
});

test('histórico para o Claude começa com o cliente e alterna papéis', () => {
  const h = historicoParaClaude([
    { autor: 'agente', texto: 'Oi! Sou o Telles.' },
    { autor: 'cliente', texto: 'Oi' },
    { autor: 'cliente', texto: 'Tem casa no Jardim Itália?' },
    { autor: 'agente', texto: 'Tenho sim.' },
    { autor: 'equipe', texto: 'Aqui é o Keni.' },
    { autor: 'cliente', texto: 'Legal' },
  ]);
  assert.deepEqual(h.map((m) => m.role), ['user', 'assistant', 'user']);
  assert.equal(h[0].content, 'Oi\nTem casa no Jardim Itália?');
  assert.equal(h[1].content, 'Tenho sim.\nAqui é o Keni.');
});

test('janela de 24 h', () => {
  const agora = Date.now();
  assert.equal(janelaDaConversa({ ultima_entrada_em: agora - 3600e3 }, agora).aberta, true);
  assert.equal(janelaDaConversa({ ultima_entrada_em: agora - 25 * 3600e3 }, agora).aberta, false);
  assert.equal(janelaDaConversa({ ultima_entrada_em: null }, agora).aberta, false);
});

test('banco: mensagem repetida do webhook não duplica, resposta da equipe pausa o agente', () => {
  const repo = abrirBanco(':memory:');
  const c = repo.conversa({ agente_id: 'telles', canal: 'messenger', pagina_id: '1', contato_id: 'psid1' });
  assert.equal(c.agente_ativo, true);
  assert.ok(repo.registrarMensagem({ conversa_id: c.id, autor: 'cliente', texto: 'Oi', mid: 'm1' }));
  assert.equal(repo.registrarMensagem({ conversa_id: c.id, autor: 'cliente', texto: 'Oi', mid: 'm1' }), null);
  assert.equal(repo.conversaPorId(c.id).nao_lidas, 1);
  repo.registrarMensagem({ conversa_id: c.id, autor: 'equipe', texto: 'Olá, aqui é o Keni', mid: 'm2' });
  const depois = repo.conversaPorId(c.id);
  assert.equal(depois.agente_ativo, false);
  assert.ok(depois.pausado_em);
  assert.equal(repo.definirAgente(c.id, true).agente_ativo, true);
  assert.equal(repo.conversaPorId(c.id).pausado_em, null);
});

test('senha com scrypt e senha provisória', async () => {
  const { hashSenha, senhaConfere, senhaProvisoria, lerBearer } = await import('../src/auth.js');
  const h = hashSenha('uma senha boa');
  assert.ok(senhaConfere('uma senha boa', h));
  assert.ok(!senhaConfere('outra', h));
  assert.ok(!senhaConfere('qualquer', undefined));
  assert.match(senhaProvisoria(), /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  assert.equal(lerBearer('Bearer abcdefghijklmnopqrstuvwxyz'), 'abcdefghijklmnopqrstuvwxyz');
  assert.equal(lerBearer('Basic xyz'), null);
});

test('agentes.json: valida ids, canais repetidos e tira o sábado de quem guarda', async () => {
  const { normalizarAgentes } = await import('../src/config.js');
  const [a] = normalizarAgentes([{ id: 'telles', canais: [{ tipo: 'messenger', id: 1 }], posts: { ativo: true, site: 'https://x/', dias: [0, 5, 6], semSabado: true } }]);
  assert.deepEqual(a.posts.dias, [0, 5]);
  assert.equal(a.posts.site, 'https://x');
  assert.equal(a.canais[0].id, '1');
  assert.throws(() => normalizarAgentes([{ id: 'A B' }]), /id/);
  assert.throws(() => normalizarAgentes([{ id: 'aa', canais: [{ tipo: 'messenger', id: '1' }] }, { id: 'bb', canais: [{ tipo: 'messenger', id: '1' }] }]), /mais de um agente/);
  assert.throws(() => normalizarAgentes([{ id: 'aa', posts: { ativo: true } }]), /site/);
});

test('resposta longa vira balões de até 2000 caracteres', async () => {
  const { dividirResposta } = await import('../src/app.js');
  assert.deepEqual(dividirResposta('Oi!\n\nTudo bem?'), ['Oi!', 'Tudo bem?']);
  assert.deepEqual(dividirResposta('Oi!\n\nTudo bem?', false), ['Oi!\n\nTudo bem?']);
  assert.equal(dividirResposta('a\n\nb\n\nc\n\nd').length, 3);
  const longa = dividirResposta('palavra '.repeat(600));
  assert.ok(longa.length >= 3 && longa.every((p) => p.length <= 2000));
});
