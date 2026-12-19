// Resumo de custos: o valor real cobrado pela Anthropic só vai para quem ele de fato descreve.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resumoDoMes } from '../src/custos.js';
import { abrirBanco } from '../src/db.js';

const config = { custos: { dolar: 5, iof: 0, taxaCobranca: 0, vps: 30 } };
const cambio = { dolar: 5, iof: 0 };
const agora = Date.UTC(2026, 11, 19, 15);
const ag = (id, workspace) => ({ id, nome: id, cliente: id, assinatura: 100, workspace });

test('custos: o total real da organização não é atribuído a um grupo de agentes', () => {
  const repo = abrirBanco(':memory:');
  const custoReal = { ligado: true, mes: '2026-12', usd: 10, ate: agora, em: agora, porWorkspace: { w1: 2, w2: 3 } };
  const todos = [ag('a'), ag('b'), ag('c')];
  const base = { repo, config, totalDeAgentes: 3, mes: '2026-12', cambio, custoReal, agora };

  assert.equal(resumoDoMes({ ...base, agentes: todos }).real.usd, 10, 'todos os agentes: total da organização');
  assert.equal(resumoDoMes({ ...base, agentes: [ag('a'), ag('b')] }).real, null, 'grupo sem workspace: sem valor real');
  assert.equal(resumoDoMes({ ...base, agentes: [ag('a', 'w1'), ag('b', 'w2')] }).real.usd, 5, 'grupo com workspaces: soma deles');
  assert.equal(resumoDoMes({ ...base, agentes: [ag('a', 'w1')] }).real.usd, 2, 'um agente com workspace');
  assert.equal(resumoDoMes({ ...base, agentes: [ag('a')] }).real, null, 'um agente sem workspace');
});
