// Resumo de custos: o valor real cobrado pela Anthropic só vai para quem ele de fato descreve.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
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

test('custos: o valor real é dividido pelo uso de cada um, e as partes somam o total', () => {
  const gasto = { a: 3, b: 1, c: 0.5 };
  const linhas = Object.entries(gasto).map(([agente_id, custo_usd]) => ({ agente_id, tipo: 'conversa', conversa_id: 1, modelo: 'm', entrada: 1, saida: 1, cache_leitura: 0, cache_escrita: 0, custo_usd, criado_em: agora - 1000 }));
  const todos = [ag('a'), ag('b'), ag('c', 'w1')];
  const base = {
    repo: { usoNoIntervalo: (i, f, ids) => linhas.filter((l) => ids.includes(l.agente_id)), postsNoIntervalo: () => [] },
    config, totalDeAgentes: 3, todos, mes: '2026-12', cambio, custoReal: { ligado: true, mes: '2026-12', usd: 10, ate: agora, em: agora, porWorkspace: { w1: 2 } }, agora,
  };
  const total = resumoDoMes({ ...base, agentes: todos });
  const cada = todos.map((a) => resumoDoMes({ ...base, agentes: [a] }));
  const perto = (x, y, m) => assert.ok(Math.abs(x - y) < 1e-9, `${m}: ${x} e ${y}`);
  perto(cada[0].assinatura.ia, 3 * cada[1].assinatura.ia, 'quem usou o triplo paga o triplo');
  perto(cada.reduce((n, r) => n + r.assinatura.ia, 0), total.assinatura.ia, 'IA das partes = IA do total');
  perto(cada.reduce((n, r) => n + r.assinatura.sobra, 0), total.assinatura.sobra, 'sobra das partes = sobra do total');
  todos.forEach((a, i) => perto(total.porAgente[i].sobra, cada[i].assinatura.sobra, `cartão e tela de ${a.id}`));
  assert.equal(cada[0].real, null, 'não diz que a parte é o valor cobrado');
  assert.deepEqual(cada.map((r) => r.ia.fonteDaProjecao), ['rateio', 'rateio', 'real']);
  assert.equal(resumoDoMes({ ...base, custoReal: null, agentes: [todos[0]] }).ia.fonteDaProjecao, 'estimado');
});

test('custos: empresa em implantação não paga VPS nem entra na sobra; o gasto dela aparece à parte e sai do total da Nodus', () => {
  const gasto = { a: 3, b: 1, nova: 2 };
  const linhas = Object.entries(gasto).map(([agente_id, custo_usd]) => ({ agente_id, tipo: 'conversa', conversa_id: 1, modelo: 'm', entrada: 1, saida: 1, cache_leitura: 0, cache_escrita: 0, custo_usd, criado_em: agora - 1000 }));
  const todos = [ag('a'), ag('b'), ag('nova')];
  const perto = (x, y, m) => assert.ok(Math.abs(x - y) < 1e-9, `${m}: ${x} e ${y}`);
  for (const custoReal of [null, { ligado: true, mes: '2026-12', usd: 12, ate: agora, em: agora, porWorkspace: {} }]) {
    const conta = (agentes, impl = () => false) =>
      resumoDoMes({
        repo: { usoNoIntervalo: (i, f, ids) => linhas.filter((l) => ids.includes(l.agente_id)), postsNoIntervalo: () => [] },
        config, totalDeAgentes: 3, todos, mes: '2026-12', cambio, custoReal, agora, agentes, situacao: (x) => (impl(x) ? 'implantacao' : 'ativa'),
      });
    const nova = (x) => x.id === 'nova';
    const total = conta(todos, nova);
    const [a, b, n] = todos.map((x) => conta([x], nova));
    // Só a e b dividem a VPS de R$ 30.
    perto(a.assinatura.vps, 15, 'VPS por empresa ativa');
    assert.deepEqual([n.assinatura.vps, n.assinatura.valor, n.assinatura.ia, n.assinatura.sobra], [0, 0, 0, null], 'em implantação: sem VPS, sem mensalidade, sem sobra');
    assert.ok(n.assinatura.implantacao > 0, 'o gasto dela aparece à parte');
    perto(total.assinatura.vps, 30, 'a VPS inteira continua na conta');
    perto(total.assinatura.valor, 200, 'só as mensalidades de quem está ativo');
    perto(total.assinatura.implantacao, n.assinatura.implantacao, 'à parte no total');
    perto(total.assinatura.sobra, a.assinatura.sobra + b.assinatura.sobra - n.assinatura.implantacao, 'a sobra da Nodus desconta a implantação');
    assert.equal(total.porAgente[2].sobra, null);
    assert.equal(total.porAgente[2].situacao, 'implantacao');
    perto(total.assinatura.ia + total.assinatura.implantacao, conta(todos).assinatura.ia, 'a IA não muda, só muda de linha');

    // Ninguém ativo: a VPS inteira é custo da Nodus, e de nenhuma empresa.
    const ninguem = conta(todos, () => true);
    perto(ninguem.assinatura.vps, 30, 'VPS inteira na Nodus');
    perto(ninguem.assinatura.sobra, -30 - ninguem.assinatura.implantacao, 'a Nodus paga tudo');
    assert.equal(conta([todos[0]], () => true).assinatura.vps, 0);
  }
  // Com uma empresa só, a tela dela e a da Nodus têm os mesmos agentes: quem chama diz de quem é a conta.
  const uma = (daNodus) => resumoDoMes({ repo: { usoNoIntervalo: () => [], postsNoIntervalo: () => [] }, config, totalDeAgentes: 1, mes: '2026-12', cambio, custoReal: null, agora, agentes: [ag('a')], situacao: () => 'implantacao', daNodus }).assinatura;
  assert.deepEqual([uma(true).vps, uma(true).sobra, uma(false).vps, uma(false).sobra], [30, -30, 0, null]);
});

test('custos: arquivada sai da sobra e da VPS, mas o que ela gastou no mês ainda é custo da Nodus; quem não existia no mês some', () => {
  const gasto = { a: 3, b: 1, velha: 2 };
  const linhas = Object.entries(gasto).map(([agente_id, custo_usd]) => ({ agente_id, tipo: 'conversa', conversa_id: 1, modelo: 'm', entrada: 1, saida: 1, cache_leitura: 0, cache_escrita: 0, custo_usd, criado_em: agora - 1000 }));
  const todos = [ag('a'), ag('b'), ag('velha'), ag('futura')];
  const situacao = (x) => ({ velha: 'arquivada', futura: null })[x.id] ?? (x.id === 'futura' ? null : 'ativa');
  const conta = (agentes, extra = {}) =>
    resumoDoMes({ repo: { usoNoIntervalo: (i, f, ids) => linhas.filter((l) => ids.includes(l.agente_id)), postsNoIntervalo: () => [] }, config, totalDeAgentes: 4, todos, mes: '2026-12', cambio, custoReal: null, agora, agentes, situacao, ...extra });
  const total = conta(todos);
  const perto = (x, y, m) => assert.ok(Math.abs(x - y) < 1e-9, `${m}: ${x} e ${y}`);
  assert.deepEqual(total.porAgente.map((x) => [x.id, x.situacao]), [['a', 'ativa'], ['b', 'ativa'], ['velha', 'arquivada']]);
  assert.equal(total.assinatura.valor, 200);
  perto(conta([todos[0]]).assinatura.vps, 15, 'a VPS é só de a e b');
  assert.ok(total.assinatura.arquivadas > 0 && total.assinatura.implantacao === 0);
  perto(total.assinatura.sobra, 200 - 30 - total.assinatura.ia - total.assinatura.arquivadas, 'o gasto da arquivada sai do total');
  assert.equal(conta([todos[2]]).assinatura.sobra, null);
  assert.equal(conta([todos[3]]).assinatura.sobra, null);
  // Uso num mês em que o cadastro ainda não existia: o gasto não pode sumir do total.
  const comUso = conta(todos, { repo: { usoNoIntervalo: (i, f, ids) => [...linhas, { ...linhas[0], agente_id: 'futura' }].filter((l) => ids.includes(l.agente_id)), postsNoIntervalo: () => [] } });
  assert.equal(comUso.porAgente[3].situacao, 'implantacao');
  assert.ok(comUso.assinatura.implantacao > 0);
});

// A demonstração tinha números escritos à mão: a sobra de uma empresa mudava de uma tela para outra.
test('demonstração: a sobra e a IA da empresa são as mesmas em Visão geral, Cadastro e Custos', async () => {
  const janela = {};
  vm.runInNewContext(fs.readFileSync(new URL('../../painel/demo.js', import.meta.url), 'utf8'), { window: janela, setTimeout, console, Date, Math, URL, URLSearchParams, structuredClone });
  const pedir = (c) => janela.NODUS_DEMO.pedir(c);
  const visao = await pedir('/api/empresas');
  const topo = await pedir('/api/custos');
  const comAgente = visao.filter((e) => e.mes);
  assert.ok(comAgente.length >= 2);
  for (const e of comAgente) {
    const ficha = await pedir(`/api/empresas/${e.id}`);
    const custos = await pedir(`/api/custos?empresa_id=${e.id}`);
    const cartao = topo.porEmpresa.find((x) => x.id === e.id);
    const sobras = [e.mes.sobra, ficha.mes.sobra, cartao.sobra, custos.assinatura.sobra];
    if (e.status === 'implantacao') assert.deepEqual(sobras, [null, null, null, null], e.id);
    else for (const sobra of sobras) assert.ok(Math.abs(sobra - custos.assinatura.sobra) < 0.005, `${e.id}: ${sobras}`);
    for (const ia of [e.mes.ia, ficha.mes.ia]) assert.ok(Math.abs(ia - custos.assinatura.ia - custos.assinatura.implantacao) < 0.005);
  }
  assert.ok(topo.assinatura.implantacao > 0, 'a demonstração tem uma empresa em implantação');
  const soma = topo.porEmpresa.reduce((n, e) => n + (e.sobra ?? 0), 0) - topo.assinatura.implantacao;
  assert.ok(Math.abs(soma - topo.assinatura.sobra) < 0.005, 'as empresas ativas, menos a implantação, somam o total');
});
