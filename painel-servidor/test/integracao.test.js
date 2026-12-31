// Sobe o painel de verdade (HTTP) com Meta, Claude e o site da imobiliária simulados.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { criarAgendador } from '../src/agendador.js';
import { criarAtualizacoes, criarRegistroDeEventos } from '../src/atualizacoes.js';
import { criarApp } from '../src/app.js';
import { hashSenha } from '../src/auth.js';
import { normalizarAgentes } from '../src/config.js';
import { abrirBanco } from '../src/db.js';
import { criarMeta } from '../src/meta.js';
import { criarPosts } from '../src/posts.js';

const htmlImovel = fs.readFileSync(new URL('./fixture-imovel.html', import.meta.url), 'utf8');
const sitemap = fs.readFileSync(new URL('./fixture-sitemap.xml', import.meta.url), 'utf8');

const config = {
  n8nChave: 'chave-n8n-de-teste-com-24-chars',
  anthropicChave: 'sk-teste',
  anthropicAdminChave: 'sk-ant-admin01-teste',
  graphVersao: 'v26.0',
  humanAgentAprovado: false,
  pausaHoras: 12,
  origens: ['https://arthurfuturedev.github.io'],
  custos: { dolar: 5.75, iof: 0.035, taxaCobranca: 0.0499, vps: 42.99 },
  avisoChamadosUrl: 'https://n8n.exemplo/webhook/chamados',
  painelUrl: 'https://arthurfuturedev.github.io/nodus/painel/',
  agentes: normalizarAgentes([
    {
      id: 'telles',
      nome: 'Telles',
      cliente: 'Imobiliária Horizonte',
      assinatura: 500,
      canais: [
        { tipo: 'messenger', id: '111', nome: 'Keni', token: 'tok-keni', creci: '11111-F' },
        { tipo: 'messenger', id: '222', nome: 'Eliel', token: 'tok-eliel', creci: '22222-F' },
      ],
      posts: { ativo: true, site: 'https://horizonte.exemplo', sobre: 'corretores da Imobiliária Horizonte', fuso: 'America/Cuiaba', semSabado: true, fotos: 4 },
      numero: '5565999990000',
    },
    { id: 'delivery', nome: 'Ana', cliente: 'Restaurante de teste', assinatura: 400, workspace: 'wrkspc_delivery', canais: [{ tipo: 'whatsapp', id: '999', nome: 'WhatsApp', numero: '5565999990001', token: 'tok-wa' }] },
  ]),
};

const chamadas = [];
async function fetchFalso(url, init = {}) {
  const u = String(url);
  const corpo = init.body ? JSON.parse(init.body) : null;
  chamadas.push({ url: u, metodo: init.method || 'GET', corpo, auth: init.headers?.authorization });
  const resposta = (dados, status = 200) => new Response(typeof dados === 'string' ? dados : JSON.stringify(dados), { status });
  if (u.endsWith('/sitemap.xml')) return resposta(sitemap);
  if (u.includes('/imovel/')) return resposta(htmlImovel.replace('"reference": "410"', `"reference": "${u.split('/').pop()}"`));
  if (u === 'https://n8n.exemplo/webhook/chamados') return resposta({ ok: true });
  if (u.startsWith('https://economia.awesomeapi.com.br/')) return resposta({ USDBRL: { bid: '5.70', ask: '5.71' } });
  if (u.startsWith('https://api.anthropic.com/v1/organizations/cost_report')) {
    // 250 centavos no workspace do delivery e 1.000 no padrão: US$ 12,50 no total.
    return resposta({ data: [{ starting_at: 'x', ending_at: 'y', results: [{ amount: '250', currency: 'USD', workspace_id: 'wrkspc_delivery' }, { amount: '1000', currency: 'USD', workspace_id: null }] }], has_more: false, next_page: null });
  }
  if (u.includes('/published_posts')) {
    return resposta({ data: [
      { id: '111_999', message: 'Casa no Bairro das Flores', created_time: '2026-12-16T14:00:00+0000', permalink_url: 'https://facebook.com/111_999', full_picture: 'https://x/f.jpg', reactions: { summary: { total_count: 12 } }, comments: { summary: { total_count: 3 } }, shares: { count: 2 } },
      { id: '111_500', message: 'Post feito na mão pelo Keni', created_time: '2026-12-10T10:00:00+0000', permalink_url: 'https://facebook.com/111_500' },
    ] });
  }
  if (u.startsWith('https://api.anthropic.com/')) {
    return resposta({ model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'Casa pronta para morar no Bairro das Flores, aceita Minha Casa Minha Vida. Chama no Messenger.' }], usage: { input_tokens: 900, output_tokens: 120 } });
  }
  if (u.includes('graph.facebook.com')) {
    if (u.endsWith('/999/messages')) return resposta({ messaging_product: 'whatsapp', messages: [{ id: `wamid.${chamadas.length}` }] });
    if (u.endsWith('/messages')) return resposta({ recipient_id: corpo.recipient.id, message_id: `m_${chamadas.length}` });
    if (u.endsWith('/photos')) return resposta({ id: `foto_${chamadas.length}` });
    if (u.endsWith('/feed')) return resposta({ id: '111_999' });
    if ((init.method || 'GET') === 'GET') return resposta({ first_name: 'Maria', last_name: 'Souza' });
  }
  return resposta({ error: { message: 'rota falsa não prevista' } }, 500);
}

let servidor;
let base;
let repo;
let agendador;
let atualizacoes;
const tokens = {};

before(async () => {
  repo = abrirBanco(':memory:');
  repo.criarUsuario({ nome: 'Arthur', email: 'arthur@nodus.com', senha_hash: hashSenha('senha-do-arthur'), papel: 'nodus', dono: true });
  repo.criarUsuario({ nome: 'Keni', email: 'keni.dono@nodus.com', senha_hash: hashSenha('senha-do-keni-dono'), papel: 'nodus', dono: true });
  repo.criarUsuario({ nome: 'Lia', email: 'lia@nodus.com', senha_hash: hashSenha('senha-da-lia-123'), papel: 'nodus' });
  repo.criarUsuario({ nome: 'Vera', email: 'vera@imob.com', senha_hash: hashSenha('senha-da-vera'), papel: 'cliente', agentes: ['telles'] });
  const meta = criarMeta({ graphVersao: config.graphVersao, agentes: config.agentes, fetchImpl: fetchFalso });
  let avisarApp = () => {};
  const evento = criarRegistroDeEventos({ repo, avisar: (e, d) => avisarApp(e, d) });
  atualizacoes = criarAtualizacoes({ config, repo, fetchImpl: fetchFalso, log: {} });
  const posts = criarPosts({ config, repo, meta, evento, fetchImpl: fetchFalso });
  agendador = criarAgendador({ config, repo, posts, evento, log: {}, opcoesCatalogo: { fetchImpl: fetchFalso, pausaMs: 0 } });
  const app = criarApp({ config, repo, meta, posts, agendador, atualizacoes, evento, fetchImpl: fetchFalso });
  avisarApp = app.avisar;
  servidor = http.createServer((req, res) => app.lidar(req, res));
  await new Promise((ok) => servidor.listen(0, ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(() => servidor.close());

async function pedir(caminho, { metodo = 'GET', corpo, quem, cabecalhos = {} } = {}) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...(quem ? { authorization: `Bearer ${tokens[quem]}` } : {}), ...cabecalhos },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const t = await r.text();
  let dados;
  try {
    dados = JSON.parse(t);
  } catch {
    dados = t;
  }
  return { status: r.status, dados, cabecalhos: r.headers };
}
const n8n = (caminho, corpo, chave = config.n8nChave) => pedir(caminho, { metodo: 'POST', corpo, cabecalhos: { 'x-api-key': chave } });

test('login por e-mail e senha, com token', async () => {
  assert.equal((await pedir('/api/conversas')).status, 401);
  assert.equal((await pedir('/api/entrar', { metodo: 'POST', corpo: { email: 'arthur@nodus.com', senha: 'errada' } })).status, 401);
  assert.equal((await pedir('/api/entrar', { metodo: 'POST', corpo: { email: 'ninguem@x.com', senha: 'senha-do-arthur' } })).status, 401);
  for (const [quem, email, senha] of [['arthur', 'ARTHUR@nodus.com ', 'senha-do-arthur'], ['vera', 'vera@imob.com', 'senha-da-vera'], ['lia', 'lia@nodus.com', 'senha-da-lia-123']]) {
    const r = await pedir('/api/entrar', { metodo: 'POST', corpo: { email, senha, manter: true } });
    assert.equal(r.status, 200);
    tokens[quem] = r.dados.token;
  }
  const eu = await pedir('/api/eu', { quem: 'arthur' });
  assert.equal(eu.dados.usuario.papel, 'nodus');
  assert.deepEqual(eu.dados.agentes.map((a) => a.id), ['telles', 'delivery']);
  assert.ok(!JSON.stringify(eu.dados).includes('tok-'), 'tokens da Meta nunca vão para a tela');
  const vera = await pedir('/api/eu', { quem: 'vera' });
  assert.deepEqual(vera.dados.agentes.map((a) => a.id), ['telles']);
  assert.equal(vera.dados.agentes[0].numero, '5565999990000');
  assert.equal(eu.dados.usuario.dono, true);
});

test('CORS só para o GitHub Pages do Arthur', async () => {
  const ok = await pedir('/api/eu', { metodo: 'OPTIONS', cabecalhos: { origin: 'https://arthurfuturedev.github.io', 'access-control-request-method': 'GET' } });
  assert.equal(ok.status, 204);
  assert.equal(ok.cabecalhos.get('access-control-allow-origin'), 'https://arthurfuturedev.github.io');
  const ruim = await pedir('/api/eu', { metodo: 'OPTIONS', cabecalhos: { origin: 'https://site-estranho.com' } });
  assert.equal(ruim.status, 403);
  assert.equal(ruim.cabecalhos.get('access-control-allow-origin'), null);
});

test('n8n exige chave e canal conhecido', async () => {
  assert.equal((await n8n('/api/n8n/mensagem-recebida', { pagina_id: '111', contato_id: 'p1', texto: 'oi' }, 'errada')).status, 401);
  const r = await n8n('/api/n8n/mensagem-recebida', { pagina_id: '000', contato_id: 'p1', texto: 'oi' });
  assert.equal(r.status, 400);
  assert.match(r.dados.erro, /agentes\.json/);
});

let conversaId;
test('cliente escreve no Messenger: conversa nasce no agente certo', async () => {
  const r = await n8n('/api/n8n/mensagem-recebida', { pagina_id: '111', contato_id: 'psid-1', texto: 'Essa casa aceita Minha Casa Minha Vida?', mid: 'mid-1' });
  assert.equal(r.dados.agente_deve_responder, true);
  assert.equal(r.dados.agente_id, 'telles');
  assert.deepEqual(r.dados.historico, [{ role: 'user', content: 'Essa casa aceita Minha Casa Minha Vida?' }]);
  conversaId = r.dados.conversa_id;
  assert.equal((await n8n('/api/n8n/mensagem-recebida', { pagina_id: '111', contato_id: 'psid-1', texto: 'x', mid: 'mid-1' })).dados.duplicada, true);

  const resp = await n8n('/api/n8n/responder', { conversa_id: conversaId, texto: 'Aceita sim.\n\nQuer que eu simule a parcela?', modelo: 'claude-sonnet-5-5', uso: { input_tokens: 1500, cache_read_input_tokens: 6000, output_tokens: 80 } });
  assert.equal(resp.dados.enviado, true);
  assert.equal(resp.dados.mids.length, 2);
  const envio = chamadas.filter((c) => c.url.endsWith('/111/messages')).pop();
  assert.equal(envio.auth, 'Bearer tok-keni');
  assert.equal(envio.corpo.messaging_type, 'RESPONSE');

  await new Promise((ok) => setTimeout(ok, 50));
  const lista = await pedir('/api/conversas', { quem: 'arthur' });
  assert.equal(lista.dados[0].contato_nome, 'Maria Souza');
  assert.equal(lista.dados[0].agente_nome, 'Telles');
  assert.equal(lista.dados[0].pagina_nome, 'Keni');
  assert.equal(lista.dados[0].cliente, 'Imobiliária Horizonte');
  assert.equal(lista.dados[0].numero, '5565999990000', 'Página sem número usa o número do agente');
});

test('WhatsApp: outro agente, resposta pela Cloud API', async () => {
  const r = await n8n('/api/n8n/mensagem-recebida', { pagina_id: '999', contato_id: '5565999990000', texto: 'Quero um x-tudo', mid: 'wa-1' });
  assert.equal(r.dados.agente_id, 'delivery');
  const resp = await n8n('/api/n8n/responder', { conversa_id: r.dados.conversa_id, texto: 'Anotado! Retira ou entrega?' });
  assert.equal(resp.dados.enviado, true);
  const envio = chamadas.filter((c) => c.url.endsWith('/999/messages')).pop();
  assert.equal(envio.corpo.messaging_product, 'whatsapp');
  assert.equal(envio.corpo.to, '5565999990000');
  assert.equal(envio.auth, 'Bearer tok-wa');
});

test('cliente só vê o próprio agente', async () => {
  const lista = await pedir('/api/conversas', { quem: 'vera' });
  assert.ok(lista.dados.length >= 1 && lista.dados.every((c) => c.agente_id === 'telles'));
  const delivery = (await pedir('/api/conversas', { quem: 'arthur' })).dados.find((c) => c.agente_id === 'delivery');
  assert.equal((await pedir(`/api/conversas/${delivery.id}`, { quem: 'vera' })).status, 404);
  assert.equal((await pedir('/api/conversas?agente_id=delivery', { quem: 'vera' })).status, 404);
  assert.equal((await pedir('/api/custos', { quem: 'vera' })).status, 403);
  assert.equal((await pedir('/api/usuarios', { quem: 'vera' })).status, 403);
});

test('equipe responde pelo painel: sai com o nome de quem respondeu e o agente pausa', async () => {
  const r = await pedir(`/api/conversas/${conversaId}/responder`, { metodo: 'POST', quem: 'vera', corpo: { texto: 'Oi Maria, aqui é a Vera.' } });
  assert.equal(r.status, 200);
  assert.equal(r.dados.conversa.agente_ativo, false);
  const detalhe = await pedir(`/api/conversas/${conversaId}`, { quem: 'arthur' });
  const ultima = detalhe.dados.mensagens.at(-1);
  assert.equal(ultima.autor, 'equipe');
  assert.equal(ultima.usuario_nome, 'Vera');

  assert.equal((await n8n('/api/n8n/mensagem-recebida', { pagina_id: '111', contato_id: 'psid-1', texto: 'Obrigada!', mid: 'mid-2' })).dados.agente_deve_responder, false);
  const bloqueado = await n8n('/api/n8n/responder', { conversa_id: conversaId, texto: 'Resposta atrasada do agente' });
  assert.equal(bloqueado.dados.enviado, false);
});

test('agente volta sozinho depois de PAUSA_HORAS', async () => {
  repo.db.prepare('UPDATE conversas SET pausado_em = ? WHERE id = ?').run(Date.now() - 13 * 3600e3, conversaId);
  const r = await n8n('/api/n8n/mensagem-recebida', { pagina_id: '111', contato_id: 'psid-1', texto: 'Ainda está aí?', mid: 'mid-3' });
  assert.equal(r.dados.agente_deve_responder, true);
});

test('fora das 24 h o painel avisa em vez de enviar', async () => {
  repo.db.prepare('UPDATE conversas SET ultima_entrada_em = ? WHERE id = ?').run(Date.now() - 30 * 3600e3, conversaId);
  const r = await pedir(`/api/conversas/${conversaId}/responder`, { metodo: 'POST', quem: 'arthur', corpo: { texto: 'oi' } });
  assert.equal(r.status, 409);
  assert.match(r.dados.erro, /24 horas/);
});

test('posts: catálogo, fila, prévia e publicação por agente', async () => {
  await agendador.rodarCatalogo(config.agentes[0]);
  assert.equal((await pedir('/api/catalogo?agente_id=telles', { quem: 'vera' })).dados.ativos, 2);
  const fila = await pedir('/api/posts/fila?agente_id=telles&pagina_id=111', { quem: 'vera' });
  assert.equal(fila.dados.length, 2);
  const previa = await pedir('/api/posts/previa', { metodo: 'POST', quem: 'vera', corpo: { agente_id: 'telles', pagina_id: '111' } });
  assert.match(previa.dados.texto, /CRECI 11111-F/);
  assert.equal(previa.dados.fotos.length, 4);
  assert.equal((await pedir('/api/posts/previa', { metodo: 'POST', quem: 'arthur', corpo: { agente_id: 'telles', pagina_id: '999' } })).status, 409);

  const pub = await pedir('/api/posts/publicar', { metodo: 'POST', quem: 'vera', corpo: { agente_id: 'telles', pagina_id: '111', ref: previa.dados.ref, texto: previa.dados.texto } });
  if (pub.status === 409) return assert.match(pub.dados.erro, /Sábado|Sexta/);
  assert.equal(pub.dados.fb_post_id, '111_999');
  const filaEliel = await pedir('/api/posts/fila?agente_id=telles&pagina_id=222', { quem: 'arthur' });
  assert.ok(!filaEliel.dados.some((i) => i.ref === previa.dados.ref));
  await pedir('/api/imoveis/prioridade', { metodo: 'POST', quem: 'vera', corpo: { agente_id: 'telles', ref: filaEliel.dados[0].ref, valor: -1 } });
  assert.equal((await pedir('/api/posts/fila?agente_id=telles&pagina_id=222', { quem: 'vera' })).dados.length, 0);
});

test('custos: equipe Nodus vê por agente e o total', async () => {
  const telles = await pedir('/api/custos?agente_id=telles', { quem: 'arthur' });
  assert.equal(telles.dados.assinatura.valor, 500);
  assert.ok(Math.abs(telles.dados.assinatura.vps - 42.99 / 2) < 1e-9, 'VPS dividida entre os 2 agentes');
  const usdConversa = (1500 * 2 + 6000 * 0.1 + 80 * 10) / 1e6;
  assert.ok(Math.abs(telles.dados.ia.conversas - usdConversa * 5.75 * 1.035) < 1e-9);
  const todos = await pedir('/api/custos', { quem: 'arthur' });
  assert.equal(todos.dados.assinatura.valor, 900);
  assert.ok(Math.abs(todos.dados.assinatura.vps - 42.99) < 1e-9);
});

test('acessos: criar cliente, trocar senha provisória, remover', async () => {
  const novo = await pedir('/api/usuarios', { metodo: 'POST', quem: 'arthur', corpo: { nome: 'Keni', email: 'keni@nodus.com', papel: 'cliente', agentes: ['telles'] } });
  assert.equal(novo.status, 200);
  assert.match(novo.dados.senhaProvisoria, /^\w{4}-\w{4}-\w{4}$/);
  assert.equal((await pedir('/api/usuarios', { metodo: 'POST', quem: 'arthur', corpo: { nome: 'Keni', email: 'keni@nodus.com' } })).status, 409);

  const login = await pedir('/api/entrar', { metodo: 'POST', corpo: { email: 'keni@nodus.com', senha: novo.dados.senhaProvisoria } });
  tokens.keni = login.dados.token;
  assert.equal((await pedir('/api/senha', { metodo: 'POST', quem: 'keni', corpo: { atual: novo.dados.senhaProvisoria, nova: 'curta' } })).status, 400);
  assert.equal((await pedir('/api/senha', { metodo: 'POST', quem: 'keni', corpo: { atual: novo.dados.senhaProvisoria, nova: 'senha-nova-do-keni' } })).status, 200);

  const reset = await pedir(`/api/usuarios/${novo.dados.id}`, { metodo: 'POST', quem: 'arthur', corpo: { novaSenha: true } });
  assert.ok(reset.dados.senhaProvisoria);
  assert.equal((await pedir('/api/eu', { quem: 'keni' })).status, 401, 'nova senha derruba as sessões abertas');

  const lista = await pedir('/api/usuarios', { quem: 'arthur' });
  assert.deepEqual(lista.dados.find((u) => u.email === 'keni@nodus.com').agentes, ['telles']);
  assert.equal((await pedir(`/api/usuarios/${novo.dados.id}/remover`, { metodo: 'POST', quem: 'arthur' })).status, 200);
  assert.equal((await pedir('/api/usuarios/1/remover', { metodo: 'POST', quem: 'arthur' })).status, 400, 'não remove a si mesmo');
});

test('ninguém mexe nas contas dos donos pelo painel', async () => {
  const keni = (await pedir('/api/usuarios', { quem: 'arthur' })).dados.find((u) => u.email === 'keni.dono@nodus.com');
  assert.equal(keni.dono, true);
  for (const quem of ['arthur', 'lia']) {
    assert.equal((await pedir(`/api/usuarios/${keni.id}`, { metodo: 'POST', quem, corpo: { novaSenha: true } })).status, 403, `${quem} não troca a senha do Keni`);
    assert.equal((await pedir(`/api/usuarios/${keni.id}`, { metodo: 'POST', quem, corpo: { papel: 'cliente', agentes: ['telles'] } })).status, 403);
    assert.equal((await pedir(`/api/usuarios/${keni.id}/remover`, { metodo: 'POST', quem })).status, 403);
  }
  // Equipe que não é dona cuida de clientes, mas não cria nem muda gente da equipe.
  assert.equal((await pedir('/api/usuarios', { metodo: 'POST', quem: 'lia', corpo: { nome: 'X', email: 'x@nodus.com', papel: 'nodus' } })).status, 403);
  const cliente = await pedir('/api/usuarios', { metodo: 'POST', quem: 'lia', corpo: { nome: 'Corretor', email: 'corretor@imob.com', papel: 'cliente', agentes: ['telles'] } });
  assert.equal(cliente.status, 200);
  assert.equal((await pedir(`/api/usuarios/${cliente.dados.id}`, { metodo: 'POST', quem: 'lia', corpo: { papel: 'nodus' } })).status, 403);
  // A senha do Keni continua a mesma.
  assert.equal((await pedir('/api/entrar', { metodo: 'POST', corpo: { email: 'keni.dono@nodus.com', senha: 'senha-do-keni-dono' } })).status, 200);
});

test('chamados: cliente abre, equipe é avisada e responde, cliente encerra e reabre', async () => {
  const antes = chamadas.length;
  const novo = await pedir('/api/chamados', { metodo: 'POST', quem: 'vera', corpo: { agente_id: 'telles', assunto: 'O agente passou um preço errado', categoria: 'problema', urgente: true, texto: 'Falou R$ 400 mil na casa do Bairro das Flores, mas é R$ 420 mil.' } });
  assert.equal(novo.status, 200);
  const id = novo.dados.id;
  assert.equal(novo.dados.status, 'aberto');
  await new Promise((ok) => setTimeout(ok, 30));
  const aviso = chamadas.slice(antes).find((c) => c.url === 'https://n8n.exemplo/webhook/chamados');
  assert.equal(aviso.corpo.tipo, 'novo');
  assert.equal(aviso.corpo.chamado.urgente, true);
  assert.equal(aviso.corpo.cliente, 'Imobiliária Horizonte');
  assert.match(aviso.corpo.link, /#chamados\/\d+$/);

  assert.equal((await pedir('/api/chamados?agente_id=delivery', { quem: 'vera' })).status, 404);
  const listaNodus = await pedir('/api/chamados?status=abertos', { quem: 'arthur' });
  assert.equal(listaNodus.dados[0].novo, true);
  assert.equal(listaNodus.dados[0].categoria_nome, 'Problema no agente');

  await pedir(`/api/chamados/${id}`, { quem: 'arthur' });
  assert.equal((await pedir('/api/chamados', { quem: 'arthur' })).dados[0].novo, false, 'lido pela equipe');
  await pedir(`/api/chamados/${id}/mensagens`, { metodo: 'POST', quem: 'arthur', corpo: { texto: 'Corrigido no prompt. Pode testar?' } });
  await pedir(`/api/chamados/${id}/status`, { metodo: 'POST', quem: 'arthur', corpo: { status: 'andamento' } });
  assert.equal((await pedir('/api/chamados', { quem: 'vera' })).dados[0].novo, true, 'cliente vê a resposta como nova');

  assert.equal((await pedir(`/api/chamados/${id}/status`, { metodo: 'POST', quem: 'vera', corpo: { status: 'andamento' } })).status, 403);
  assert.equal((await pedir(`/api/chamados/${id}/status`, { metodo: 'POST', quem: 'vera', corpo: { status: 'resolvido' } })).dados.chamado.status, 'resolvido');
  await pedir(`/api/chamados/${id}/mensagens`, { metodo: 'POST', quem: 'vera', corpo: { texto: 'Voltou a acontecer.' } });
  const detalhe = await pedir(`/api/chamados/${id}`, { quem: 'vera' });
  assert.equal(detalhe.dados.chamado.status, 'aberto', 'mensagem do cliente reabre');
  assert.deepEqual(detalhe.dados.mensagens.map((m) => [m.lado, m.usuario_nome]), [['cliente', 'Vera'], ['nodus', 'Arthur'], ['cliente', 'Vera']]);
});

test('eventos: o que o agente fez aparece na aba, com custo só para a Nodus', async () => {
  const r = await n8n('/api/n8n/evento', { pagina_id: '111', tipo: 'visita', texto: 'Visita agendada: Maria, sexta às 9h com a Vera.' });
  assert.equal(r.status, 200);
  const nodus = await pedir('/api/atividade?agente_id=telles', { quem: 'arthur' });
  const tipos = nodus.dados.itens.map((e) => e.tipo);
  for (const t of ['mensagem', 'resposta', 'equipe', 'silencio', 'pausa', 'visita', 'chamado']) assert.ok(tipos.includes(t), `falta evento ${t}`);
  assert.ok(nodus.dados.itens.find((e) => e.tipo === 'resposta' && e.custo_usd > 0), 'Nodus vê o custo da resposta');
  assert.equal(nodus.dados.ultimas24h.visita, 1);
  const cliente = await pedir('/api/atividade', { quem: 'vera' });
  assert.ok(cliente.dados.itens.every((e) => e.agente_id === 'telles' && e.custo_usd === null), 'cliente vê só o agente dele e sem custo');
  const pagina = await pedir(`/api/atividade?antes=${nodus.dados.itens.at(-1).id}&agente_id=telles`, { quem: 'arthur' });
  assert.ok(pagina.dados.itens.every((e) => e.id < nodus.dados.itens.at(-1).id), 'paginação por id');
});

test('postagens reais da Página, marcando as feitas pelo painel', async () => {
  const r = await pedir('/api/posts/pagina?agente_id=telles&pagina_id=111', { quem: 'vera' });
  assert.equal(r.status, 200);
  assert.equal(r.dados.length, 2);
  const [a, b] = r.dados;
  assert.equal(a.reacoes, 12);
  assert.equal(a.comentarios, 3);
  assert.equal(a.compartilhamentos, 2);
  assert.equal(b.reacoes, 0);
  const chamada = chamadas.filter((c) => c.url.includes('/111/published_posts')).pop();
  assert.equal(chamada.auth, 'Bearer tok-keni');
  if (a.do_painel !== undefined) assert.equal(typeof a.do_painel, 'boolean');
  assert.equal((await pedir('/api/posts/pagina?agente_id=telles&pagina_id=999', { quem: 'arthur' })).status, 400);
});

test('custos com dólar do dia e valor real cobrado pela Anthropic', async () => {
  await atualizacoes.atualizarDolar();
  await atualizacoes.atualizarCustoReal(Date.UTC(2026, 11, 17, 15));
  const todos = await pedir('/api/custos?mes=2026-12', { quem: 'arthur' });
  assert.equal(todos.dados.cambio.dolar, 5.71);
  assert.match(todos.dados.cambio.fonte, /AwesomeAPI/);
  assert.equal(todos.dados.real.usd, 12.5);
  assert.ok(Math.abs(todos.dados.real.reais - 12.5 * 5.71 * 1.035) < 1e-9);
  assert.equal(todos.dados.ia.fonteDaProjecao, 'real');
  // 16 dias completos até ontem: projeção = 12,5 / 16 * 31
  assert.ok(Math.abs(todos.dados.real.projecao - (12.5 / 16) * 31 * 5.71 * 1.035) < 1e-6);
  assert.equal(todos.dados.porAgente.length, 2);
  const delivery = await pedir('/api/custos?mes=2026-12&agente_id=delivery', { quem: 'arthur' });
  assert.equal(delivery.dados.real.usd, 2.5, 'workspace do cliente');
  const telles = await pedir('/api/custos?mes=2026-12&agente_id=telles', { quem: 'arthur' });
  assert.equal(telles.dados.real, null, 'sem workspace próprio, o real por cliente não existe');
  assert.equal(telles.dados.ia.fonteDaProjecao, 'rateio', 'entra com a parte dele: o total menos o workspace do delivery');
  assert.ok(Math.abs(telles.dados.ia.projecao - (10 / 16) * 31 * 5.71 * 1.035) < 1e-6);
  const chamada = chamadas.filter((c) => c.url.includes('cost_report')).pop();
  assert.match(chamada.url, /starting_at=2026-12-01T00%3A00%3A00\.000Z/);
  assert.match(chamada.url, /ending_at=2026-12-17T00%3A00%3A00\.000Z/);
});

test('sair encerra a sessão', async () => {
  await pedir('/api/sair', { metodo: 'POST', quem: 'vera' });
  assert.equal((await pedir('/api/eu', { quem: 'vera' })).status, 401);
});

test('telas e proteção de caminho', async () => {
  assert.equal((await pedir('/')).status, 200);
  const cfg = await pedir('/config.js');
  // A API fica na mesma pasta da página, também atrás do Traefik em /painel/.
  for (const [pagina, esperado] of [['/', ''], ['/painel/', '/painel'], ['/painel/index.html', '/painel']]) {
    const window = {};
    new Function('window', 'location', String(cfg.dados))(window, { pathname: pagina });
    assert.equal(window.NODUS_PAINEL.api, esperado);
  }
  assert.equal((await pedir('/../painel-servidor/server.js')).status, 404);
  assert.equal((await pedir('/%2e%2e/painel-servidor/package.json')).status, 404);
});
