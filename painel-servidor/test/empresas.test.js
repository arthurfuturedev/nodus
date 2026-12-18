// Área Empresas: cadastro de empresas, agentes no banco, acessos, documentos e logo. Só os donos da Nodus.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashSenha } from '../src/auth.js';
import { abrirBanco } from '../src/db.js';

test('repo: empresa, agente salvo, documento e acesso da empresa', () => {
  const repo = abrirBanco(':memory:');
  const id = repo.criarEmpresa({ id: 'edna', nome: 'Edna Telles', cnpj: '57484350000198', segmento: 'imobiliaria' });
  assert.equal(id, 'edna');
  assert.equal(repo.empresaPorCnpj('57484350000198').id, 'edna');
  assert.equal(repo.empresa('edna').status, 'implantacao');

  repo.atualizarEmpresa('edna', { status: 'pausada' });
  const e = repo.empresa('edna');
  assert.equal(e.status, 'pausada');
  assert.equal(e.nome, 'Edna Telles');
  assert.equal(e.segmento, 'imobiliaria');

  repo.salvarAgente({ id: 'telles', empresa_id: 'edna', dados: { id: 'telles', nome: 'Telles', canais: [] } });
  repo.salvarAgente({ id: 'telles', empresa_id: 'edna', dados: { id: 'telles', nome: 'Telles 2', canais: [] } });
  const salvos = repo.listarAgentesSalvos();
  assert.equal(salvos.length, 1);
  assert.equal(salvos[0].dados.nome, 'Telles 2');
  assert.equal(salvos[0].empresa_id, 'edna');

  const doc = repo.criarDocumento({ empresa_id: 'edna', nome: 'Cartão CNPJ', tipo: 'cnpj', mime: 'application/pdf', tamanho: 10, arquivo: 'a.pdf', usuario_id: null });
  assert.equal(repo.documentos('edna').length, 1);
  assert.equal(repo.documento(doc).nome, 'Cartão CNPJ');
  repo.apagarDocumento(doc);
  assert.equal(repo.documentos('edna').length, 0);

  const u = repo.criarUsuario({ nome: 'Edna', email: 'edna@x.com', senha_hash: hashSenha('senha-da-edna'), papel: 'cliente', agentes: ['telles'], empresa_id: 'edna' });
  assert.deepEqual(repo.usuariosDaEmpresa('edna').map((x) => x.id), [u]);
  assert.equal(repo.usuarioPorId(u).empresa_id, 'edna');
  const outro = repo.criarUsuario({ nome: 'Zé', email: 'ze@x.com', senha_hash: hashSenha('senha-do-ze-1'), papel: 'cliente' });
  repo.definirEmpresaDoUsuario(outro, 'edna');
  assert.equal(repo.usuariosDaEmpresa('edna').length, 2);
  repo.criarSessao('h1', u, Date.now() + 60_000);
  repo.apagarSessoesDaEmpresa('edna');
  assert.equal(repo.sessao('h1'), null);
  assert.equal(repo.listarEmpresas().length, 1);
});
