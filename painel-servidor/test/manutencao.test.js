// Dados pessoais dos contatos: apagar a pedido (LGPD), prazo de guarda e cópia de segurança diária.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { abrirBanco } from '../src/db.js';
import { criarManutencao } from '../src/manutencao.js';

const DIA = 24 * 3600 * 1000;

function conversaCom(repo, contato_id, quando) {
  const c = repo.conversa({ agente_id: 'telles', canal: 'messenger', pagina_id: 'p1', contato_id, contato_nome: `Contato ${contato_id}` }, quando);
  repo.registrarMensagem({ conversa_id: c.id, autor: 'cliente', texto: `Oi, sou ${contato_id}` }, quando);
  repo.criarNota({ conversa_id: c.id, usuario_id: null, texto: 'ligar amanhã' }, quando);
  repo.registrarEvento({ agente_id: 'telles', tipo: 'mensagem', conversa_id: c.id, texto: `Contato ${contato_id} escreveu: "Oi"` }, quando);
  return c.id;
}

test('repo: apagar os dados de um contato leva mensagens, notas e eventos dele, e só dele', () => {
  const repo = abrirBanco(':memory:');
  const agora = Date.now();
  const a = conversaCom(repo, 'a', agora);
  const b = conversaCom(repo, 'b', agora);
  assert.equal(repo.apagarConversa(a), true);
  assert.equal(repo.conversaPorId(a), null);
  assert.equal(repo.mensagens(a, 50).length, 0);
  assert.equal(repo.notas(a).length, 0);
  const textos = repo.listarEventos({ agentes: ['telles'], limite: 50 }).map((e) => e.texto).join(' ');
  assert.ok(!textos.includes('Contato a'), 'o evento com o nome do contato some');
  assert.ok(textos.includes('Contato b'));
  assert.equal(repo.mensagens(b, 50).length, 1);
  assert.equal(repo.apagarConversa(a), false);
});

test('manutenção: apaga conversas paradas há mais que o prazo e guarda uma cópia antes', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nodus-manut-'));
  const dbArquivo = path.join(pasta, 'painel.db');
  const repo = abrirBanco(dbArquivo);
  const agora = Date.UTC(2028, 11, 20, 12);
  const velha = conversaCom(repo, 'velha', agora - 800 * DIA);
  const nova = conversaCom(repo, 'nova', agora - 30 * DIA);
  fs.mkdirSync(path.join(pasta, 'arquivos', 'horizonte'), { recursive: true });
  fs.writeFileSync(path.join(pasta, 'arquivos', 'horizonte', 'doc.pdf'), '%PDF-1.4');
  const avisos = [];
  const m = criarManutencao({ repo, config: { dbArquivo, arquivosDir: path.join(pasta, 'arquivos'), retencaoMeses: 24, backupsDias: 3 }, evento: (e) => avisos.push(e) });
  const r = await m.rodar(agora);
  assert.equal(r.apagadas, 1);
  assert.equal(repo.conversaPorId(velha), null);
  assert.ok(repo.conversaPorId(nova));
  // A cópia é feita antes de apagar: a conversa velha ainda está nela.
  const copia = abrirBanco(r.copia);
  assert.ok(copia.conversaPorId(velha));
  assert.ok(fs.existsSync(path.join(path.dirname(r.copia), 'arquivos', 'horizonte', 'doc.pdf')));
  assert.match(avisos.map((a) => a.texto).join(' '), /1 conversa parada há mais de 24 meses/);
});

test('manutenção: guarda só as últimas cópias, roda uma vez por dia e prazo 0 não apaga nada', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'nodus-manut-'));
  const dbArquivo = path.join(pasta, 'painel.db');
  const repo = abrirBanco(dbArquivo);
  const inicio = Date.UTC(2027, 0, 1, 12);
  const velha = conversaCom(repo, 'velha', inicio - 900 * DIA);
  const m = criarManutencao({ repo, config: { dbArquivo, arquivosDir: path.join(pasta, 'arquivos'), retencaoMeses: 0, backupsDias: 3 }, evento: () => {} });
  for (let d = 0; d < 5; d++) await m.rodar(inicio + d * DIA);
  assert.equal(await m.rodarSePreciso(inicio + 4 * DIA + 3600_000), null, 'no mesmo dia não roda de novo');
  const copias = fs.readdirSync(path.join(pasta, 'backups'));
  assert.equal(copias.length, 3);
  assert.ok(repo.conversaPorId(velha), 'prazo 0 = nunca apaga');
});
