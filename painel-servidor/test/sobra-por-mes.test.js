// A situação da empresa vale por mês: arquivar ou ativar hoje não muda os meses que já passaram.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { criarApp } from '../src/app.js';
import { criarRegistroDeEventos } from '../src/atualizacoes.js';
import { hashSenha } from '../src/auth.js';
import { normalizarAgentes } from '../src/config.js';
import { abrirBanco } from '../src/db.js';
import { criarMeta } from '../src/meta.js';

// O mês da conta é o de Brasília. mes: 0 = este, -1 = o passado.
const hoje = new Date(Date.now() - 3 * 3600e3);
const dia = (mes, d) => Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() + mes, d, 15);
const chave = (ms) => new Date(ms).toISOString().slice(0, 7);
const canal = (id) => ({ tipo: 'messenger', id, nome: id, token: 'tok' });
const config = {
  n8nChave: 'chave-n8n-de-teste-com-24-chars', graphVersao: 'v26.0', pausaHoras: 24, origens: [], custos: { dolar: 5, iof: 0, taxaCobranca: 0, vps: 40 },
  agentes: normalizarAgentes([
    { id: 'fica', nome: 'Fica', empresa_id: 'fica', assinatura: 500, canais: [canal('1')] },
    { id: 'sai', nome: 'Sai', empresa_id: 'sai', assinatura: 300, canais: [canal('2')] },
    { id: 'entra', nome: 'Entra', empresa_id: 'entra', assinatura: 200, canais: [canal('3')] },
  ]),
};
const semRede = async () => new Response('{}', { status: 500 });

async function comPainel(repo, fn) {
  const meta = criarMeta({ graphVersao: 'v26.0', agentes: config.agentes, fetchImpl: semRede });
  const app = criarApp({ config, repo, meta, atualizacoes: null, evento: criarRegistroDeEventos({ repo, avisar: () => {} }), fetchImpl: semRede });
  const servidor = http.createServer((q, s) => app.lidar(q, s));
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  let token;
  const pedir = async (caminho, corpo) =>
    (await fetch(`http://127.0.0.1:${servidor.address().port}${caminho}`, { method: corpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: corpo && JSON.stringify(corpo) })).json();
  try {
    token = (await pedir('/api/entrar', { email: 'dono@x.com', senha: 'senha-do-dono-1' })).token;
    await fn(pedir);
  } finally {
    servidor.close();
    app.fechar();
  }
}

test('arquivar ou ativar vale a partir do mês da mudança; os meses anteriores não mudam', async () => {
  const repo = abrirBanco(':memory:');
  repo.criarUsuario({ nome: 'Dono', email: 'dono@x.com', senha_hash: hashSenha('senha-do-dono-1'), papel: 'nodus', dono: true });
  repo.criarEmpresa({ id: 'fica', nome: 'Fica', status: 'ativa' }, dia(-3, 5));
  repo.criarEmpresa({ id: 'sai', nome: 'Sai', status: 'ativa' }, dia(-3, 5));
  repo.criarEmpresa({ id: 'entra', nome: 'Entra', status: 'implantacao' }, dia(-1, 10));
  await comPainel(repo, async (pedir) => {
    const ver = async (ms) => {
      const r = await pedir(`/api/custos?mes=${chave(ms)}`);
      return { valor: r.assinatura.valor, vps: r.assinatura.vps, sobra: r.assinatura.sobra, empresas: Object.fromEntries(r.porEmpresa.map((e) => [e.id, [e.status, e.sobra]])) };
    };
    const antes = { m2: await ver(dia(-2, 1)), m1: await ver(dia(-1, 1)), m0: await ver(dia(0, 1)) };
    assert.deepEqual(antes.m2, { valor: 800, vps: 40, sobra: 760, empresas: { fica: ['ativa', 480], sai: ['ativa', 280] } }, 'quem entrou depois não aparece no mês em que não existia');
    assert.deepEqual(antes.m1.empresas.entra, ['implantacao', null]);

    await pedir('/api/empresas/sai', { status: 'arquivada' });
    await pedir('/api/empresas/entra', { status: 'ativa' });
    assert.deepEqual(await ver(dia(-2, 1)), antes.m2);
    assert.deepEqual(await ver(dia(-1, 1)), antes.m1);
    assert.deepEqual(await ver(dia(0, 1)), { valor: 700, vps: 40, sobra: 660, empresas: { fica: ['ativa', 480], entra: ['ativa', 180] } }, 'arquivada sem gasto no mês nem aparece');

    // A tela da empresa segue a mesma regra, e Visão geral e Cadastro mostram o mês de agora.
    const doMes = async (id, ms) => (await pedir(`/api/custos?empresa_id=${id}&mes=${chave(ms)}`));
    assert.deepEqual([(await doMes('sai', dia(-1, 1))).assinatura.sobra, (await doMes('sai', dia(-1, 1))).empresa.status], [280, 'ativa']);
    assert.deepEqual([(await doMes('sai', dia(0, 1))).assinatura.sobra, (await doMes('sai', dia(0, 1))).empresa.status], [null, 'arquivada']);
    assert.deepEqual([(await doMes('entra', dia(-2, 1))).assinatura.sobra, (await doMes('entra', dia(-2, 1))).empresa.status], [null, null]);
    assert.equal((await pedir('/api/empresas')).find((e) => e.id === 'sai').mes.sobra, null);
    assert.equal((await pedir('/api/empresas/entra')).mes.sobra, 180);

    const vazio = await pedir(`/api/custos?mes=${chave(dia(-5, 1))}`);
    assert.deepEqual([vazio.assinatura.sobra, vazio.assinatura.vps, vazio.porEmpresa], [null, 0, []], 'antes da primeira empresa não há conta');

    // Arquivou e voltou no mesmo mês: vale a última situação.
    await pedir('/api/empresas/sai', { status: 'ativa' });
    assert.equal((await ver(dia(0, 1))).valor, 1000);
  });
});

test('banco antigo, sem histórico: a situação de hoje vale desde o cadastro; a arquivada, desde a última mudança', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'historico-'));
  const arquivo = path.join(pasta, 'painel.db');
  const repo = abrirBanco(arquivo);
  repo.criarEmpresa({ id: 'x', nome: 'X', status: 'ativa' }, dia(-3, 5));
  repo.criarEmpresa({ id: 'y', nome: 'Y', status: 'ativa' }, dia(-3, 5));
  repo.atualizarEmpresa('y', { status: 'arquivada' }, dia(-1, 5));
  const cru = new DatabaseSync(arquivo);
  cru.exec('DROP TABLE empresas_situacao');
  cru.close();
  const novo = abrirBanco(arquivo);
  assert.deepEqual([novo.situacaoDaEmpresaEm('x', dia(-2, 1)), novo.situacaoDaEmpresaEm('y', dia(-2, 1)), novo.situacaoDaEmpresaEm('y', dia(0, 1)), novo.situacaoDaEmpresaEm('x', dia(-4, 1))], ['ativa', 'ativa', 'arquivada', null]);
  // A versão antiga do painel mudou a situação sem gravar o histórico: na volta, o registro se acerta.
  const fora = new DatabaseSync(arquivo);
  fora.prepare("UPDATE empresas SET status = 'pausada', atualizado_em = ? WHERE id = 'x'").run(dia(0, 1));
  fora.close();
  const volta = abrirBanco(arquivo);
  assert.deepEqual([volta.situacaoDaEmpresaEm('x', dia(-1, 1)), volta.situacaoDaEmpresaEm('x', dia(0, 2))], ['ativa', 'pausada']);
  fs.rmSync(pasta, { recursive: true, force: true });
});
