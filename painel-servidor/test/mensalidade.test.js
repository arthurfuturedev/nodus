// A mensalidade é guardada por mês: um aumento vale a partir do mês escolhido, e os meses anteriores não mudam.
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
import { abrirBanco } from '../src/db.js';
import { criarMeta } from '../src/meta.js';
import { criarRegistro } from '../src/registro.js';

const hoje = new Date(Date.now() - 3 * 3600e3);
const dia = (m, d = 15) => Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() + m, d, 15);
const mes = (m) => new Date(dia(m)).toISOString().slice(0, 7);
const config = { n8nChave: 'chave-n8n-de-teste-com-24-chars', graphVersao: 'v26.0', pausaHoras: 24, origens: [], custos: { dolar: 5, iof: 0, taxaCobranca: 0, vps: 40 }, agentes: [] };
const semRede = async () => new Response('{}', { status: 500 });

test('aumento vale a partir do mês escolhido (padrão: o atual) e não mexe nos meses anteriores', async () => {
  const repo = abrirBanco(':memory:');
  const registro = criarRegistro({ repo });
  repo.criarUsuario({ nome: 'Dono', email: 'dono@x.com', senha_hash: hashSenha('senha-do-dono-1'), papel: 'nodus', dono: true });
  repo.criarEmpresa({ id: 'imob', nome: 'Imob', status: 'ativa' }, dia(-3));
  repo.salvarAgente({ id: 'telles', empresa_id: 'imob', dados: { id: 'telles', nome: 'Telles', assinatura: 500, canais: [] } }, dia(-3));
  repo.definirMensalidade('telles', mes(-3), 500);
  registro.recarregar();
  const meta = criarMeta({ graphVersao: 'v26.0', agentes: [], fetchImpl: semRede });
  const app = criarApp({ config, repo, meta, registro, atualizacoes: null, evento: criarRegistroDeEventos({ repo, avisar: () => {} }), fetchImpl: semRede });
  const servidor = http.createServer((q, s) => app.lidar(q, s));
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  let token;
  const pedir = async (c, corpo) => {
    const r = await fetch(`http://127.0.0.1:${servidor.address().port}${c}`, { method: corpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: corpo && JSON.stringify(corpo) });
    return { status: r.status, ...(await r.json()) };
  };
  const conta = async (m) => (await pedir(`/api/custos?mes=${mes(m)}`)).assinatura;
  const valores = async () => [await conta(-2), await conta(-1), await conta(0)].map((a) => a.valor);
  const ficha = async () => pedir('/api/empresas/imob');
  try {
    token = (await pedir('/api/entrar', { email: 'dono@x.com', senha: 'senha-do-dono-1' })).token;
    assert.deepEqual(await valores(), [500, 500, 500]);

    // Sem dizer o mês: a partir do atual.
    assert.equal((await pedir('/api/agentes/telles', { assinatura: 600 })).status, 200);
    assert.deepEqual(await valores(), [500, 500, 600]);
    assert.equal((await conta(-1)).sobra, 460, 'a sobra do mês passado não muda');
    assert.equal((await ficha()).empresa.mensalidade, 600);

    // Aumento marcado para o futuro: hoje continua igual, e a ficha mostra o que vem.
    await pedir('/api/agentes/telles', { assinatura: 700, assinatura_desde: mes(2) });
    assert.deepEqual(await valores(), [500, 500, 600]);
    let f = await ficha();
    assert.deepEqual([f.empresa.mensalidade, f.agentes[0].assinatura, f.agentes[0].mensalidades.at(-1)], [600, 600, { mes: mes(2), valor: 700 }]);
    // Mudar outra coisa do agente não apaga o aumento marcado.
    await pedir('/api/agentes/telles', { nome: 'Telles', assinatura: 600 });
    assert.equal((await ficha()).agentes[0].mensalidades.at(-1).valor, 700);
    // Voltar ao valor de hoje a partir daquele mês cancela o aumento.
    await pedir('/api/agentes/telles', { assinatura: 600, assinatura_desde: mes(2) });
    f = await ficha();
    assert.deepEqual(f.agentes[0].mensalidades, [{ mes: mes(-3), valor: 500 }, { mes: mes(0), valor: 600 }]);

    // Mês que já passou é recusado: a conta fechada não muda.
    for (const ruim of [mes(-1), '2026-13', '12/2026', 'ontem']) assert.equal((await pedir('/api/agentes/telles', { assinatura: 1, assinatura_desde: ruim })).status, 400, ruim);
    assert.deepEqual(await valores(), [500, 500, 600]);

    // Agente novo que só começa a pagar no mês que vem.
    await pedir('/api/empresas/imob/agentes', { nome: 'Lia', assinatura: 300, assinatura_desde: mes(1) });
    assert.equal((await conta(0)).valor, 600);
  } finally {
    servidor.close();
    app.fechar();
  }
});

test('banco antigo: a mensalidade de hoje vale desde o cadastro; a que uma versão antiga mudou entra no mês atual', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mensalidade-'));
  const arquivo = path.join(pasta, 'painel.db');
  const cru = (fn) => {
    const db = new DatabaseSync(arquivo);
    fn(db);
    db.close();
  };
  const mudarNaVersaoAntiga = (valor) => cru((db) => db.prepare('UPDATE agentes SET dados = json_set(dados, ?, ?) WHERE id = ?').run('$.assinatura', valor, 'telles'));
  abrirBanco(arquivo).salvarAgente({ id: 'telles', empresa_id: null, dados: { id: 'telles', nome: 'Telles', assinatura: 500, canais: [] } }, dia(-2));
  cru((db) => db.exec('DROP TABLE mensalidades'));
  let repo = abrirBanco(arquivo);
  assert.deepEqual(repo.mensalidades('telles'), [{ mes: mes(-2), valor: 500 }]);
  mudarNaVersaoAntiga(620);
  repo = abrirBanco(arquivo);
  assert.deepEqual([repo.mensalidadeEm('telles', mes(-1)), repo.mensalidadeEm('telles', mes(0))], [500, 620]);
  // Um aumento marcado que já entrou em vigor não é desfeito porque o cadastro ainda guarda o valor de antes.
  repo.definirMensalidade('telles', mes(-1), 500);
  repo.definirMensalidade('telles', mes(0), 700);
  mudarNaVersaoAntiga(500);
  repo = abrirBanco(arquivo);
  assert.equal(repo.mensalidadeEm('telles', mes(0)), 700);
  fs.rmSync(pasta, { recursive: true, force: true });
});
