// Atendimento pelo painel: notas internas, dados do contato, presença, respostas rápidas,
// mensagens aos poucos e base de conhecimento editável pelo cliente.
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { criarRegistroDeEventos } from '../src/atualizacoes.js';
import { criarApp } from '../src/app.js';
import { hashSenha } from '../src/auth.js';
import { limparAtalho, limparConhecimento, LIMITE_TOTAL, textoDoConhecimento } from '../src/conhecimento.js';
import { normalizarAgentes } from '../src/config.js';
import { abrirBanco } from '../src/db.js';
import { criarMeta } from '../src/meta.js';

const PAGINA = '900000000000001';
const config = {
  n8nChave: 'chave-n8n-de-teste-com-24-chars',
  anthropicAdminChave: '',
  graphVersao: 'v26.0',
  pausaHoras: 12,
  origens: [],
  custos: { dolar: 5.75, iof: 0.035, taxaCobranca: 0.0499, vps: 42.99 },
  agentes: normalizarAgentes([
    { id: 'telles', nome: 'Telles', cliente: 'Edna Telles Imóveis', numero: '5565999990000', conhecimento: true, canais: [{ tipo: 'messenger', id: PAGINA, nome: 'Página do Keni' }] },
    { id: 'ana', nome: 'Ana', cliente: 'Sabor da Serra', canais: [{ tipo: 'whatsapp', id: 'w1', nome: 'WhatsApp' }] },
  ]),
};
const fetchFalso = async () => new Response(JSON.stringify({ error: { message: 'sem rede no teste' } }), { status: 500 });

let externo;
let interno;
let B;
let I;
let repo;
const tokens = {};

before(async () => {
  repo = abrirBanco(':memory:');
  repo.criarUsuario({ nome: 'Arthur', email: 'arthur@nodus.com', senha_hash: hashSenha('senha-do-arthur'), papel: 'nodus', dono: true });
  repo.criarUsuario({ nome: 'Rafael', email: 'rafael@edna.com', senha_hash: hashSenha('senha-do-rafael'), papel: 'cliente', agentes: ['telles'] });
  repo.criarUsuario({ nome: 'Zé', email: 'ze@sabor.com', senha_hash: hashSenha('senha-do-ze-123'), papel: 'cliente', agentes: ['ana'] });
  const meta = criarMeta({ graphVersao: config.graphVersao, agentes: config.agentes, fetchImpl: fetchFalso });
  let avisarApp = () => {};
  const evento = criarRegistroDeEventos({ repo, avisar: (e, d) => avisarApp(e, d) });
  const app = criarApp({ config, repo, meta, evento, fetchImpl: fetchFalso });
  avisarApp = app.avisar;
  externo = http.createServer((req, res) => app.lidar(req, res));
  interno = http.createServer((req, res) => app.lidarInterno(req, res));
  await new Promise((ok) => externo.listen(0, ok));
  await new Promise((ok) => interno.listen(0, ok));
  B = `http://127.0.0.1:${externo.address().port}`;
  I = `http://127.0.0.1:${interno.address().port}`;
  for (const [quem, email, senha] of [['arthur', 'arthur@nodus.com', 'senha-do-arthur'], ['rafael', 'rafael@edna.com', 'senha-do-rafael'], ['ze', 'ze@sabor.com', 'senha-do-ze-123']]) {
    tokens[quem] = (await pedir(B, '/api/entrar', { metodo: 'POST', corpo: { email, senha } })).dados.token;
  }
  after(() => app.fechar());
});

after(() => {
  externo.close();
  interno.close();
});

async function pedir(base, caminho, { metodo = 'GET', corpo, quem } = {}) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...(quem ? { authorization: `Bearer ${tokens[quem]}` } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, dados: await r.json().catch(() => null) };
}

const novaConversa = async (contato_id, texto = 'Oi') =>
  (await pedir(I, '/api/n8n/mensagem-recebida', { metodo: 'POST', corpo: { pagina_id: PAGINA, contato_id, texto } })).dados;

test('notas internas: a equipe do cliente e a Nodus escrevem; só o autor (ou a Nodus) apaga; nunca vão para o agente', async () => {
  const { conversa_id } = await novaConversa('n1', 'Quero ver a casa');
  const r = await pedir(B, `/api/conversas/${conversa_id}/notas`, { metodo: 'POST', quem: 'rafael', corpo: { texto: 'Liguei, pediu retorno às 15h' } });
  assert.equal(r.status, 200);
  assert.equal(r.dados.notas.length, 1);
  assert.equal(r.dados.notas[0].usuario_nome, 'Rafael');
  assert.equal((await pedir(B, `/api/conversas/${conversa_id}/notas`, { metodo: 'POST', quem: 'ze', corpo: { texto: 'intruso' } })).status, 404);
  const outra = await pedir(B, `/api/conversas/${conversa_id}/notas`, { metodo: 'POST', quem: 'arthur', corpo: { texto: 'Cliente bom para MCMV' } });
  const daNodus = outra.dados.notas[1].id;
  assert.equal((await pedir(B, `/api/conversas/${conversa_id}/notas/${daNodus}/apagar`, { metodo: 'POST', quem: 'rafael' })).status, 403);
  assert.equal((await pedir(B, `/api/conversas/${conversa_id}/notas/${daNodus}/apagar`, { metodo: 'POST', quem: 'arthur' })).status, 200);
  const lista = (await pedir(B, '/api/conversas', { quem: 'rafael' })).dados;
  assert.equal(lista.find((c) => c.id === conversa_id).notas, 1);
  const detalhe = (await pedir(B, `/api/conversas/${conversa_id}`, { quem: 'arthur' })).dados;
  assert.equal(detalhe.notas.length, 1);
  // O histórico que vai para o Claude não tem nota nenhuma.
  const seguinte = await novaConversa('n1', 'E o preço?');
  assert.ok(!JSON.stringify(seguinte.historico).includes('retorno às 15h'));
});

test('dados do contato: a equipe edita; o fluxo preenche sem passar por cima do que a equipe escreveu', async () => {
  const primeira = await novaConversa('d1', 'Procuro casa até 300 mil');
  const { conversa_id } = primeira;
  assert.equal(primeira.contato_nome, null); // o fluxo sabe que precisa buscar o nome
  await pedir(I, '/api/n8n/contato', { metodo: 'POST', corpo: { pagina_id: PAGINA, contato_id: 'd1', telefone: '65 99999-0000', resumo: 'Casa até R$ 300 mil, MCMV', nome: 'Joana' } });
  let c = (await pedir(B, `/api/conversas/${conversa_id}`, { quem: 'rafael' })).dados.conversa;
  assert.equal(c.telefone, '65 99999-0000');
  assert.equal(c.resumo_por, 'agente');
  assert.equal(c.contato_nome, 'Joana');
  const editado = await pedir(B, `/api/conversas/${conversa_id}/contato`, { metodo: 'POST', quem: 'rafael', corpo: { resumo: 'Quer 2 quartos no Jardim das Flores', telefone: '(65) 98888-1111' } });
  assert.equal(editado.status, 200);
  assert.equal(editado.dados.conversa.resumo_por, 'equipe');
  // Passou ao corretor depois: vira evento e entra na fila, mas o resumo da equipe fica.
  await pedir(I, '/api/n8n/evento', { metodo: 'POST', corpo: { pagina_id: PAGINA, contato_id: 'd1', tipo: 'resumo', texto: 'Resumo novo do agente' } });
  c = (await pedir(B, `/api/conversas/${conversa_id}`, { quem: 'rafael' })).dados.conversa;
  assert.equal(c.resumo, 'Quer 2 quartos no Jardim das Flores');
  assert.equal(c.telefone, '(65) 98888-1111');
  assert.equal(c.esperando, true);
  assert.equal((await pedir(B, `/api/conversas/${conversa_id}/contato`, { metodo: 'POST', quem: 'rafael', corpo: { telefone: 'abc' } })).status, 400);
  // Numa conversa nova, o resumo da passagem ao corretor preenche o painel.
  const nova = await novaConversa('d2', 'Quero visitar');
  await pedir(I, '/api/n8n/evento', { metodo: 'POST', corpo: { pagina_id: PAGINA, contato_id: 'd2', tipo: 'visita', texto: 'Visita sexta às 9h', telefone: '65 97777-2222' } });
  c = (await pedir(B, `/api/conversas/${nova.conversa_id}`, { quem: 'rafael' })).dados.conversa;
  assert.equal(c.resumo, 'Visita sexta às 9h');
  assert.equal(c.telefone, '65 97777-2222');
  // Com o resumo completo que foi ao corretor, ele vai para o painel no lugar da frase do evento.
  const outra = await novaConversa('d3', 'Quero financiar');
  await pedir(I, '/api/n8n/evento', { metodo: 'POST', corpo: { pagina_id: PAGINA, contato_id: 'd3', tipo: 'resumo', texto: 'Telles passou Bruna para Keni.', nome: 'Bruna', resumo: 'Nome: Bruna\nRenda familiar: R$ 4.000\nFGTS: sim' } });
  c = (await pedir(B, `/api/conversas/${outra.conversa_id}`, { quem: 'rafael' })).dados.conversa;
  assert.equal(c.resumo, 'Nome: Bruna\nRenda familiar: R$ 4.000\nFGTS: sim');
  assert.equal(c.contato_nome, 'Bruna');
  const ev = (await pedir(B, '/api/atividade?agente_id=telles', { quem: 'rafael' })).dados.itens.find((e) => e.conversa_id === outra.conversa_id && e.tipo === 'resumo');
  assert.equal(ev.texto, 'Telles passou Bruna para Keni.');
});

test('aguardando humano: passado para a equipe conta até alguém responder ou assumir', async () => {
  const { conversa_id } = await novaConversa('a1', 'Quero falar com corretor');
  const ler = async () => (await pedir(B, '/api/conversas', { quem: 'arthur' })).dados.find((c) => c.id === conversa_id);
  await pedir(I, '/api/n8n/resposta-enviada', { metodo: 'POST', corpo: { pagina_id: PAGINA, contato_id: 'a1', texto: 'Já passei pro corretor' } });
  assert.equal((await ler()).esperando, false);
  await pedir(I, '/api/n8n/evento', { metodo: 'POST', corpo: { pagina_id: PAGINA, contato_id: 'a1', tipo: 'resumo', texto: 'Quer corretor' } });
  assert.equal((await ler()).esperando, true);
  assert.equal((await ler()).situacao, 'esperando_equipe');
  await pedir(B, `/api/conversas/${conversa_id}/agente`, { metodo: 'POST', quem: 'arthur', corpo: { ativo: false } });
  const c = await ler();
  assert.equal(c.esperando, false);
  assert.equal(c.precisa_humano, true);
  assert.deepEqual([c.situacao, c.com_quem], ['com_equipe', 'Arthur']);
  await novaConversa('a1', 'Alguém aí?');
  assert.equal((await ler()).esperando, true);
  assert.equal((await ler()).situacao, 'esperando_resposta');
});

test('presença: quem está vendo e digitando aparece para os outros e some ao sair', async () => {
  const { conversa_id } = await novaConversa('p1', 'Oi');
  const controle = new AbortController();
  const r = await fetch(`${B}/api/eventos`, { headers: { authorization: `Bearer ${tokens.arthur}` }, signal: controle.signal });
  const leitor = r.body.pipeThrough(new TextDecoderStream()).getReader();
  await pedir(B, `/api/conversas/${conversa_id}/presenca`, { metodo: 'POST', quem: 'rafael', corpo: { vendo: true, digitando: true } });
  let resto = '';
  let presenca = null;
  while (!presenca) {
    resto += (await leitor.read()).value;
    const bloco = resto.split('\n\n').find((b) => b.startsWith('event: presenca'));
    if (bloco) presenca = JSON.parse(/^data: (.+)$/m.exec(bloco)[1]);
  }
  controle.abort();
  assert.equal(presenca.conversa_id, conversa_id);
  assert.deepEqual(presenca.pessoas.map((p) => [p.nome, p.digitando]), [['Rafael', true]]);
  const naLista = (await pedir(B, '/api/conversas', { quem: 'arthur' })).dados.find((c) => c.id === conversa_id);
  assert.equal(naLista.pessoas[0].nome, 'Rafael');
  await pedir(B, `/api/conversas/${conversa_id}/presenca`, { metodo: 'POST', quem: 'rafael', corpo: { vendo: false } });
  assert.equal((await pedir(B, '/api/conversas', { quem: 'arthur' })).dados.find((c) => c.id === conversa_id).pessoas.length, 0);
  // Cliente de outra empresa não marca presença aqui.
  assert.equal((await pedir(B, `/api/conversas/${conversa_id}/presenca`, { metodo: 'POST', quem: 'ze', corpo: { vendo: true } })).status, 404);
});

test('respostas rápidas: cada empresa tem as suas, atalho limpo e sem repetir', async () => {
  const r = await pedir(B, '/api/respostas', { metodo: 'POST', quem: 'rafael', corpo: { agente_id: 'telles', atalho: '/Endereço Loja', texto: 'Rua das Flores, 100, Centro.' } });
  assert.equal(r.status, 200);
  assert.equal(r.dados.atalho, 'endereco-loja');
  assert.equal((await pedir(B, '/api/respostas', { metodo: 'POST', quem: 'arthur', corpo: { agente_id: 'telles', atalho: 'endereco-loja', texto: 'outra' } })).status, 409);
  assert.equal((await pedir(B, '/api/respostas', { metodo: 'POST', quem: 'ze', corpo: { agente_id: 'telles', atalho: 'x', texto: 'y' } })).status, 404);
  await pedir(B, '/api/respostas', { metodo: 'POST', quem: 'ze', corpo: { agente_id: 'ana', atalho: 'cardapio', texto: 'saborda.serra/cardapio' } });
  assert.deepEqual((await pedir(B, '/api/respostas', { quem: 'rafael' })).dados.map((x) => x.atalho), ['endereco-loja']);
  assert.deepEqual((await pedir(B, '/api/respostas', { quem: 'arthur' })).dados.map((x) => x.atalho).sort(), ['cardapio', 'endereco-loja']);
  const editada = await pedir(B, '/api/respostas', { metodo: 'POST', quem: 'rafael', corpo: { id: r.dados.id, agente_id: 'telles', atalho: 'endereco', texto: 'Rua das Flores, 100.' } });
  assert.equal(editada.dados.atalho, 'endereco');
  assert.equal((await pedir(B, `/api/respostas/${r.dados.id}/apagar`, { metodo: 'POST', quem: 'ze' })).status, 404);
  assert.equal((await pedir(B, `/api/respostas/${r.dados.id}/apagar`, { metodo: 'POST', quem: 'rafael' })).status, 200);
  assert.equal(limparAtalho('  //Tabela de Preços 2027 '), 'tabela-de-precos-2027');
});

test('mensagens aos poucos: últimas 50 e as anteriores ao rolar, sem repetir nem pular', async () => {
  const { conversa_id } = await novaConversa('m1', 'msg 0');
  for (let i = 1; i < 120; i++) repo.registrarMensagem({ conversa_id, autor: i % 2 ? 'agente' : 'cliente', texto: `msg ${i}` }, 1_700_000_000_000 + i * 1000);
  // A primeira entrou com a hora de agora: refaz com hora antiga para a ordem ficar 0..119.
  repo.db.prepare("UPDATE mensagens SET criado_em = 1700000000000 WHERE conversa_id = ? AND texto = 'msg 0'").run(conversa_id);
  const primeira = (await pedir(B, `/api/conversas/${conversa_id}?limite=50`, { quem: 'rafael' })).dados;
  assert.equal(primeira.mensagens.length, 50);
  assert.equal(primeira.tem_mais, true);
  assert.equal(primeira.mensagens.at(-1).texto, 'msg 119');
  let todas = primeira.mensagens;
  let tem = primeira.tem_mais;
  while (tem) {
    const r = (await pedir(B, `/api/conversas/${conversa_id}?antes=${todas[0].id}&limite=50`, { quem: 'rafael' })).dados;
    todas = [...r.mensagens, ...todas];
    tem = r.tem_mais;
  }
  assert.deepEqual(todas.map((m) => m.texto), Array.from({ length: 120 }, (_, i) => `msg ${i}`));
  assert.equal((await pedir(B, `/api/conversas/${conversa_id}?limite=9999`, { quem: 'rafael' })).dados.mensagens.length, 120);
});

test('base de conhecimento: o cliente edita, vira evento e chega ao n8n pronta para o prompt', async () => {
  const vazio = (await pedir(B, '/api/conhecimento?agente_id=telles', { quem: 'rafael' })).dados;
  assert.equal(vazio.texto, '');
  assert.equal(vazio.ligado, true);
  const salvo = await pedir(B, '/api/conhecimento', { metodo: 'POST', quem: 'rafael', corpo: { agente_id: 'telles', valores: { horario: 'Seg a sex, 8h às 18h. Sábado fechado.', endereco: '  Av. Brasil, 500, Tangará da Serra  ', inventado: 'x' } } });
  assert.equal(salvo.status, 200);
  assert.deepEqual(salvo.dados.alterados, ['Horário de atendimento', 'Endereço']);
  assert.equal(salvo.dados.valores.endereco, 'Av. Brasil, 500, Tangará da Serra');
  assert.equal(salvo.dados.valores.inventado, undefined);
  assert.equal(salvo.dados.atualizado_por, 'Rafael');
  assert.ok(salvo.dados.tokens > 10);
  const resposta = await novaConversa('k1', 'Que horas abre?');
  assert.match(resposta.conhecimento, /Horário de atendimento:\nSeg a sex, 8h às 18h/);
  assert.match(resposta.conhecimento, /Edna Telles Imóveis/);
  const porPagina = (await pedir(I, `/api/n8n/conhecimento?pagina_id=${PAGINA}`)).dados;
  assert.equal(porPagina.texto, resposta.conhecimento);
  const ev = (await pedir(B, '/api/atividade?agente_id=telles', { quem: 'rafael' })).dados.itens.find((e) => e.tipo === 'conhecimento');
  assert.match(ev.texto, /Rafael atualizou os dados da empresa: Horário de atendimento, Endereço/);
  // Outra empresa não vê nem muda.
  assert.equal((await pedir(B, '/api/conhecimento?agente_id=telles', { quem: 'ze' })).status, 404);
  // Salvar igual não gera evento novo.
  const igual = await pedir(B, '/api/conhecimento', { metodo: 'POST', quem: 'rafael', corpo: { agente_id: 'telles', valores: salvo.dados.valores } });
  assert.deepEqual(igual.dados.alterados, []);
  // Limites: cada campo e o total.
  const enorme = limparConhecimento(Object.fromEntries(['sobre', 'horario', 'endereco', 'pagamentos', 'links', 'regras', 'outras'].map((k) => [k, 'x'.repeat(9000)])));
  assert.ok(Object.values(enorme).join('').length <= LIMITE_TOTAL);
  assert.equal(textoDoConhecimento('X', {}), '');
});

test('imóveis mandados no carrossel do Messenger ficam na conversa, com foto e link', async () => {
  const { conversa_id } = await novaConversa('c1', 'quero uma casa até 500k');
  const elements = [
    { title: 'Casa • R$500.000', subtitle: '3 quartos • 75 m² • Jardim Tarumã', image_url: 'https://imagens.tecimob.com.br/a.jpg', default_action: { type: 'web_url', url: 'https://ednatellesimoveis.com.br/imovel/407' }, buttons: [{ type: 'web_url', url: 'https://ednatellesimoveis.com.br/imovel/407', title: 'Ver fotos' }] },
    { title: 'Casa • R$480.000', subtitle: '2 quartos', image_url: 'javascript:alert(1)', buttons: [{ type: 'web_url', url: 'http://inseguro.com/x', title: 'x' }] },
  ];
  const r = await pedir(I, '/api/n8n/resposta-enviada', { metodo: 'POST', corpo: { pagina_id: PAGINA, contato_id: 'c1', mid: 'm_cards_1', cards: elements } });
  assert.equal(r.status, 200);
  const d = (await pedir(B, `/api/conversas/${conversa_id}`, { quem: 'rafael' })).dados;
  const m = d.mensagens.at(-1);
  assert.equal(m.autor, 'agente');
  assert.match(m.texto, /^Mandou 2 imóveis: Casa • R\$500\.000 — 3 quartos/);
  assert.deepEqual(m.anexos.cards[0], { titulo: 'Casa • R$500.000', subtitulo: '3 quartos • 75 m² • Jardim Tarumã', link: 'https://ednatellesimoveis.com.br/imovel/407', foto: 'https://imagens.tecimob.com.br/a.jpg' });
  assert.equal(m.anexos.cards[1].foto, null);
  assert.equal(m.anexos.cards[1].link, null);
  // Repetido (mesmo mid) não duplica.
  await pedir(I, '/api/n8n/resposta-enviada', { metodo: 'POST', corpo: { pagina_id: PAGINA, contato_id: 'c1', mid: 'm_cards_1', cards: elements } });
  assert.equal((await pedir(B, `/api/conversas/${conversa_id}`, { quem: 'rafael' })).dados.mensagens.filter((x) => x.anexos).length, 1);
  // Falhou o envio: fica marcado como não enviado e vira evento de erro.
  await pedir(I, '/api/n8n/resposta-enviada', { metodo: 'POST', corpo: { pagina_id: PAGINA, contato_id: 'c1', cards: elements, erro: { message: 'Token expirado' } } });
  const ultima = (await pedir(B, `/api/conversas/${conversa_id}`, { quem: 'rafael' })).dados.mensagens.at(-1);
  assert.equal(ultima.erro, 'Token expirado');
  const ev = (await pedir(B, '/api/atividade?agente_id=telles', { quem: 'rafael' })).dados.itens;
  assert.ok(ev.some((e) => e.tipo === 'resposta' && /Telles mandou 2 imóveis/.test(e.texto)));
  assert.ok(ev.some((e) => e.tipo === 'erro' && /não conseguiu mandar os imóveis.*Token expirado/.test(e.texto)));
  // Sem texto e sem cards continua sendo erro de pedido.
  assert.equal((await pedir(I, '/api/n8n/resposta-enviada', { metodo: 'POST', corpo: { pagina_id: PAGINA, contato_id: 'c1' } })).status, 400);
});

test('lead: leitura automática, ajuste manual que a leitura respeita, e aviso só na primeira vez que fica quente', async () => {
  const { conversa_id } = await novaConversa('l1', 'oi, quanto custa a casa?');
  const ler = async () => (await pedir(B, `/api/conversas/${conversa_id}`, { quem: 'rafael' })).dados.conversa;
  const lead = (corpo) => pedir(I, '/api/n8n/lead', { metodo: 'POST', corpo: { pagina_id: PAGINA, contato_id: 'l1', ...corpo } });
  const eventosQuente = async () => (await pedir(B, '/api/atividade?agente_id=telles', { quem: 'rafael' })).dados.itens.filter((e) => e.conversa_id === conversa_id && e.tipo === 'lead');

  assert.equal((await ler()).lead_temperatura, null); // sem leitura ainda: sem etiqueta, não "frio"
  assert.equal((await lead({ temperatura: 'frio', motivo: 'Só perguntou o preço', orcamento: 'null', interesse: null })).status, 200);
  let c = await ler();
  assert.equal(c.lead_temperatura, 'FRIO');
  assert.equal(c.lead_orcamento, null);

  await lead({ temperatura: 'QUENTE', motivo: 'Renda compatível, quer visitar', orcamento: 'Renda R$ 9 mil', interesse: 'Casa 3 quartos até R$ 500 mil', telefone: '65 99999-1111' });
  c = await ler();
  assert.equal(c.lead_temperatura, 'QUENTE');
  assert.equal(c.lead_interesse, 'Casa 3 quartos até R$ 500 mil');
  assert.equal(c.telefone, '65 99999-1111');
  assert.equal((await eventosQuente()).length, 1);
  assert.match((await eventosQuente())[0].texto, /^Lead quente: .*Renda compatível/);

  // Esfriou e esquentou de novo: não avisa outra vez.
  await lead({ temperatura: 'MORNO', motivo: 'Vai pensar' });
  await lead({ temperatura: 'QUENTE', motivo: 'Voltou decidido' });
  assert.equal((await eventosQuente()).length, 1);

  // A equipe marca como morno: a leitura não passa por cima, mas orçamento e interesse ainda atualizam.
  const manual = await pedir(B, `/api/conversas/${conversa_id}/lead`, { metodo: 'POST', quem: 'rafael', corpo: { temperatura: 'MORNO' } });
  assert.equal(manual.status, 200);
  assert.equal(manual.dados.conversa.lead_manual, true);
  const r = await lead({ temperatura: 'QUENTE', motivo: 'IA acha quente', orcamento: 'Entrada de R$ 50 mil' });
  assert.equal(r.dados.temperatura, 'MORNO');
  c = await ler();
  assert.equal(c.lead_temperatura, 'MORNO');
  assert.equal(c.lead_orcamento, 'Entrada de R$ 50 mil');
  assert.notEqual(c.lead_motivo, 'IA acha quente');
  const ajuste = (await pedir(B, '/api/atividade?agente_id=telles', { quem: 'rafael' })).dados.itens.find((e) => e.tipo === 'lead_ajuste' && e.conversa_id === conversa_id);
  assert.match(ajuste.texto, /Rafael marcou .* como morno/);

  // Volta ao automático: a próxima leitura vale.
  await pedir(B, `/api/conversas/${conversa_id}/lead`, { metodo: 'POST', quem: 'rafael', corpo: { temperatura: null } });
  await lead({ temperatura: 'FRIO', motivo: 'Desistiu por agora' });
  c = await ler();
  assert.equal(c.lead_temperatura, 'FRIO');
  assert.equal(c.lead_manual, false);

  // O custo da leitura com o Haiku entra na conversa.
  const antesUso = repo.db.prepare('SELECT COUNT(*) n FROM uso WHERE conversa_id = ?').get(conversa_id).n;
  await lead({ temperatura: 'FRIO', modelo: 'claude-haiku-5-5', uso: { input_tokens: 3000, output_tokens: 120 } });
  const uso = repo.db.prepare('SELECT * FROM uso WHERE conversa_id = ? ORDER BY id DESC LIMIT 1').get(conversa_id);
  assert.equal(repo.db.prepare('SELECT COUNT(*) n FROM uso WHERE conversa_id = ?').get(conversa_id).n, antesUso + 1);
  assert.equal(uso.modelo, 'claude-haiku-5-5');
  assert.ok(Math.abs(uso.custo_usd - (3000 * 0.1 + 120 * 0.5) / 1e6) < 1e-9, uso.custo_usd);

  // Validação e permissão.
  assert.equal((await lead({ temperatura: 'FERVENDO' })).status, 400);
  assert.equal((await pedir(B, `/api/conversas/${conversa_id}/lead`, { metodo: 'POST', quem: 'rafael', corpo: { temperatura: 'X' } })).status, 400);
  assert.equal((await pedir(B, `/api/conversas/${conversa_id}/lead`, { metodo: 'POST', quem: 'ze', corpo: { temperatura: 'QUENTE' } })).status, 404);
});
