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

test('custos: o cartão da empresa mostra o gasto até hoje (soma de "Por dia"); a projeção só entra na sobra e no Cadastro', () => {
  const dias = [0.4753, 0.0782, 0.478, 0.6392, 0.079];
  const uso = dias.map((custo_usd, i) => ({
    agente_id: 't', tipo: 'conversa', conversa_id: 1, modelo: 'claude-sonnet-5-5', entrada: 1, saida: 1, cache_leitura: 0, cache_escrita: 0, custo_usd, criado_em: Date.parse(`2026-12-${18 + i}T15:00:00Z`),
  }));
  const r = resumoDoMes({
    repo: { usoNoIntervalo: () => uso, postsNoIntervalo: () => [] },
    config: { custos: { taxaCobranca: 0.05, vps: 40 } },
    agentes: [{ id: 't', nome: 'Telles', assinatura: 500 }],
    totalDeAgentes: 1,
    cambio: { dolar: 1, iof: 0 },
    custoReal: null,
    agora: Date.parse('2026-12-22T18:00:00Z'),
  });
  const soma = r.porDia.reduce((n, d) => n + d.reais, 0);
  assert.ok(Math.abs(r.porAgente[0].ia - soma) < 1e-9, 'cartão = soma dos dias');
  assert.ok(Math.abs(r.assinatura.ia - (soma / 22) * 31) < 1e-9, 'projeção = ritmo de 22 dias esticado para 31');
  assert.ok(Math.abs(r.porAgente[0].sobra - (500 - 25 - 40 - r.assinatura.ia)) < 1e-9, 'a sobra usa a projeção');
});
