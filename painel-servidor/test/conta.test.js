// scripts/conta.js: o que só se faz na VPS. Zerar as duas etapas de um dono que perdeu o celular e os códigos.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { hashSenha, hashToken } from '../src/auth.js';
import { abrirBanco } from '../src/db.js';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'conta.js');

function rodar(arquivo, ...args) {
  return spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', SCRIPT, ...args], { env: { PATH: process.env.PATH, DB_ARQUIVO: arquivo }, encoding: 'utf8' });
}

test('conta.js duas-etapas: zera o TOTP e derruba as sessões; listar mostra quem tem', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'conta-'));
  const arquivo = path.join(pasta, 'painel.db');
  const repo = abrirBanco(arquivo);
  const id = repo.criarUsuario({ nome: 'Arthur', email: 'arthur@nodus.com', senha_hash: hashSenha('senha-do-arthur'), papel: 'nodus', dono: true });
  repo.criarUsuario({ nome: 'Edna', email: 'edna@imob.com', senha_hash: hashSenha('senha-da-edna'), papel: 'cliente' });
  repo.guardarTotpPendente(id, 'v1:AAAA');
  repo.ativarTotp(id, { passo: 1, recuperacao: [] });
  repo.criarSessao(hashToken('sessao-do-arthur-com-mais-de-20'), id, Date.now() + 60_000);

  const lista = rodar(arquivo, 'listar');
  assert.equal(lista.status, 0, lista.stderr);
  assert.match(lista.stdout, /arthur@nodus\.com.*duas etapas: ativa/);
  assert.match(lista.stdout, /edna@imob\.com/);
  assert.doesNotMatch(lista.stdout.split('\n').find((l) => l.includes('edna')), /duas etapas/);

  const r = rodar(arquivo, 'duas-etapas', 'ARTHUR@nodus.com');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /zerada/);
  const depois = abrirBanco(arquivo);
  assert.equal(depois.usuarioPorId(id).totp_ativo_em, null);
  assert.equal(depois.usuarioPorId(id).totp_segredo, null);
  assert.equal(depois.sessao(hashToken('sessao-do-arthur-com-mais-de-20')), null, 'as sessões caíram');
  assert.ok(depois.listarEventos({ agentes: [], incluirSemAgente: true, limite: 10 }).some((e) => /duas etapas de Arthur.*zerada na VPS/.test(e.texto)));

  assert.notEqual(rodar(arquivo, 'duas-etapas', 'ninguem@x.com').status, 0);
  assert.notEqual(rodar(arquivo, 'duas-etapas', 'edna@imob.com').status, 0, 'cliente não tem duas etapas');
  fs.rmSync(pasta, { recursive: true });
});
