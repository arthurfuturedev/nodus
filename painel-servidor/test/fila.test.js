// Lead passado: esperando a equipe (ninguém assumiu), com alguém da equipe, ou esperando resposta (o cliente escreveu depois).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { abrirBanco, situacaoDaConversa } from '../src/db.js';

const H = 3600e3;
const T = Date.UTC(2026, 11, 23, 12);

function montar() {
  const repo = abrirBanco(':memory:');
  const arthur = repo.criarUsuario({ nome: 'Arthur Lima', email: 'a@x.com', senha_hash: 'x', papel: 'nodus', dono: true });
  const keni = repo.criarUsuario({ nome: 'Keni Souza', email: 'k@x.com', senha_hash: 'x', papel: 'nodus', dono: true });
  const { id } = repo.conversa({ agente_id: 'telles', canal: 'messenger', pagina_id: 'p', contato_id: 'c1' });
  const msg = (autor, h, extra = {}) => repo.registrarMensagem({ conversa_id: id, autor, texto: 'x', ...extra }, T + h * H);
  const ver = () => {
    const c = repo.conversaPorId(id);
    return [situacaoDaConversa(c), c.com_quem];
  };
  return { repo, id, msg, ver, arthur: arthur?.id ?? arthur, keni: keni?.id ?? keni, fila: () => repo.filaDosAgentes(['telles']).esperando };
}

test('passado e ninguém assumiu: espera a equipe desde a passagem, mesmo que o cliente escreva de novo', () => {
  const { repo, id, msg, ver, fila } = montar();
  msg('cliente', 0);
  msg('agente', 0.1);
  assert.deepEqual([ver(), fila()], [['ia', null], 0]);
  repo.passarParaEquipe(id, T + 1 * H);
  assert.deepEqual([ver(), fila()], [['esperando_equipe', null], 1]);
  msg('cliente', 2);
  msg('agente', 2.01); // o aviso único da pausa
  assert.deepEqual([ver(), fila()], [['esperando_equipe', null], 1]);
  assert.equal(repo.conversaPorId(id).humano_em, T + 1 * H, 'o relógio conta da passagem, não da última mensagem');
});

test('alguém assumiu ou respondeu: fica com essa pessoa e sai da fila; o cliente escreveu e ninguém respondeu: volta para a fila', () => {
  const { repo, id, msg, ver, arthur, keni, fila } = montar();
  msg('cliente', 0);
  repo.passarParaEquipe(id, T + 1 * H);
  repo.definirAgente(id, false, T + 2 * H, 'Arthur Lima');
  assert.deepEqual([ver(), fila()], [['com_equipe', 'Arthur Lima'], 0]);
  msg('cliente', 3);
  assert.deepEqual([ver(), fila()], [['esperando_resposta', 'Arthur Lima'], 1]);
  msg('equipe', 4, { usuario_id: keni });
  assert.deepEqual([ver(), fila()], [['com_equipe', 'Keni Souza'], 0], 'vale quem falou por último');
  msg('equipe', 5); // pelo app da Meta: não dá para saber quem foi
  assert.deepEqual(ver(), ['com_equipe', 'Keni Souza']);
  // Mensagem que não saiu não conta como resposta.
  msg('cliente', 6);
  msg('equipe', 7, { usuario_id: arthur, erro: 'fora da janela' });
  assert.deepEqual([ver(), fila()], [['esperando_resposta', 'Keni Souza'], 1]);
  // Devolvida e passada de novo: começa do zero.
  repo.definirAgente(id, true, T + 8 * H, 'Arthur Lima');
  assert.deepEqual([ver(), fila()], [['ia', null], 0]);
  repo.passarParaEquipe(id, T + 9 * H);
  assert.deepEqual(ver(), ['esperando_equipe', null]);
});

test('o aviso automático da pausa não conta como resposta quando alguém assume sem escrever', () => {
  const { repo, id, msg, ver, fila } = montar();
  msg('cliente', 0);
  repo.passarParaEquipe(id, T + 1 * H);
  msg('cliente', 2);
  msg('agente', 2.01);
  repo.definirAgente(id, false, T + 3 * H, 'Arthur Lima');
  assert.deepEqual([ver(), fila()], [['esperando_resposta', 'Arthur Lima'], 1], 'o "Oi?" do cliente segue sem resposta de gente');
});

test('resposta só pelo app da Meta, sem ninguém ter assumido no painel: com a equipe, sem nome', () => {
  const { repo, id, msg, ver } = montar();
  msg('cliente', 0);
  repo.passarParaEquipe(id, T + 1 * H);
  msg('equipe', 2);
  assert.deepEqual(ver(), ['com_equipe', null]);
});
