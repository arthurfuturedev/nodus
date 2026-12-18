// Área Empresas: cadastro de empresas, agentes no banco, acessos, documentos e logo. Só os donos da Nodus.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashSenha } from '../src/auth.js';
import { abrirBanco } from '../src/db.js';
import { buscarCnpj, cnpjValido, formatarCnpj, limparCnpj, segmentoDoCnae, SEGMENTOS } from '../src/cnpj.js';
import { criarMeta } from '../src/meta.js';
import { criarRegistro } from '../src/registro.js';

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

// ---------- Registro vivo de agentes ----------
const LISTA = [
  { id: 'telles', nome: 'Telles', cliente: 'Edna Telles Imóveis', assinatura: 500, canais: [{ tipo: 'messenger', id: 'p1', nome: 'Keni', token: 'EAAtokendapagina' }] },
  { id: 'ana', nome: 'Ana', cliente: 'Sabor da Serra', canais: [{ tipo: 'whatsapp', id: 'w1', nome: 'WhatsApp' }] },
];

test('registro: importa a lista uma vez, cria empresa pelo nome do cliente e liga os acessos', () => {
  const repo = abrirBanco(':memory:');
  const u = repo.criarUsuario({ nome: 'Edna', email: 'edna@x.com', senha_hash: hashSenha('senha-da-edna'), papel: 'cliente', agentes: ['telles'] });
  const registro = criarRegistro({ repo });
  assert.equal(registro.importarLista(LISTA), true);
  const empresas = repo.listarEmpresas();
  assert.equal(empresas.length, 2);
  const edna = empresas.find((e) => e.nome === 'Edna Telles Imóveis');
  assert.equal(edna.id, 'edna-telles-imoveis');
  assert.equal(edna.status, 'ativa');
  assert.equal(edna.segmento, 'imobiliaria');
  assert.equal(empresas.find((e) => e.nome === 'Sabor da Serra').segmento, 'outro');
  assert.equal(registro.get('telles').empresa_id, edna.id);
  assert.equal(registro.get('telles').canais[0].token, 'EAAtokendapagina');
  assert.equal(repo.usuarioPorId(u).empresa_id, edna.id);

  assert.equal(registro.importarLista(LISTA), false);
  assert.equal(repo.listarEmpresas().length, 2);
  assert.equal(criarRegistro({ repo }).lista().length, 2, 'depois de reiniciar, os agentes vêm do banco');
  assert.equal(registro.importarArquivo('/nao/existe/agentes.json'), false);
});

test('registro: nome do cliente vem da empresa', () => {
  const repo = abrirBanco(':memory:');
  const registro = criarRegistro({ repo });
  registro.importarLista(LISTA);
  repo.atualizarEmpresa('edna-telles-imoveis', { nome: 'Edna Telles Imobiliária' });
  registro.recarregar();
  assert.equal(registro.get('telles').cliente, 'Edna Telles Imobiliária');
});

test('registro: canal repetido em dois agentes é recusado e nada muda', () => {
  const repo = abrirBanco(':memory:');
  const registro = criarRegistro({ repo });
  registro.importarLista(LISTA);
  let mudou = 0;
  registro.aoMudar(() => mudou++);
  assert.throws(() => registro.salvarAgente({ id: 'novo', nome: 'Novo', canais: [{ tipo: 'messenger', id: 'p1', nome: 'X' }] }, 'edna-telles-imoveis'), /p1/);
  assert.equal(registro.get('novo'), undefined);
  assert.equal(repo.listarAgentesSalvos().length, 2);
  assert.throws(() => registro.salvarAgente({ id: 'novo', nome: 'Novo', fluxo: 'javascript:alert(1)', canais: [] }, 'edna-telles-imoveis'), /fluxo/);
  assert.equal(mudou, 0);
});

test('registro: agente salvo vale na hora, inclusive para o meta, e o token antigo fica', () => {
  const repo = abrirBanco(':memory:');
  const registro = criarRegistro({ repo });
  registro.importarLista(LISTA);
  const meta = criarMeta({ graphVersao: 'v26.0', agentes: registro.lista() });
  registro.aoMudar((lista) => meta.recarregar(lista));
  const mapa = registro.mapa;
  const novo = registro.salvarAgente({ id: 'eliel', nome: 'Eliel', fluxo: 'https://n8n.exemplo.com/workflow/abc', canais: [{ tipo: 'messenger', id: 'p9', nome: 'Eliel' }] }, 'edna-telles-imoveis');
  assert.equal(novo.cliente, 'Edna Telles Imóveis');
  assert.equal(novo.fluxo, 'https://n8n.exemplo.com/workflow/abc');
  assert.equal(registro.mapa, mapa);
  assert.ok(mapa.has('eliel'));
  assert.equal(meta.agenteDoCanal('p9'), 'eliel');
  // Editar sem mandar o token (a tela nunca recebe o token) mantém o token salvo.
  registro.salvarAgente({ id: 'telles', nome: 'Telles', canais: [{ tipo: 'messenger', id: 'p1', nome: 'Página do Keni' }] }, 'edna-telles-imoveis');
  assert.equal(registro.get('telles').canais[0].token, 'EAAtokendapagina');
  assert.equal(registro.get('telles').canais[0].nome, 'Página do Keni');
  assert.equal(registro.get('telles').assinatura, 500, 'o que a tela não mandou continua igual');
});

// ---------- CNPJ ----------
test('cnpj: dígitos verificadores', () => {
  assert.equal(limparCnpj('57.484.350/0001-98'), '57484350000198');
  assert.equal(cnpjValido('57.484.350/0001-98'), true);
  assert.equal(cnpjValido('57.484.350/0001-99'), false);
  assert.equal(cnpjValido('11111111111111'), false);
  assert.equal(cnpjValido('123'), false);
  assert.equal(formatarCnpj('57484350000198'), '57.484.350/0001-98');
});

test('cnpj: segmento pelo CNAE', () => {
  assert.equal(segmentoDoCnae(6822600), 'imobiliaria');
  assert.equal(segmentoDoCnae('5611-2/01'), 'alimentacao');
  assert.equal(segmentoDoCnae('4744001'), 'madeireira');
  assert.equal(segmentoDoCnae('1610203'), 'madeireira');
  assert.equal(segmentoDoCnae('9999999'), 'outro');
  assert.ok(SEGMENTOS.imobiliaria && SEGMENTOS.alimentacao && SEGMENTOS.madeireira && SEGMENTOS.outro);
});

test('cnpj: busca na BrasilAPI e sugere segmento', async () => {
  let pedido;
  const fetchFalso = async (url) => {
    pedido = String(url);
    return new Response(
      JSON.stringify({
        cnpj: '57484350000198',
        razao_social: 'EDNA TELLES IMOBILIARIA LTDA',
        nome_fantasia: 'EDNA TELLES IMOBILIARIA',
        cnae_fiscal: 6822600,
        cnae_fiscal_descricao: 'Gestão e administração da propriedade imobiliária',
        descricao_tipo_de_logradouro: 'AVENIDA',
        logradouro: 'ISMAEL JOSE DO NASCIMENTO',
        numero: '968',
        complemento: 'SETOR W SALA 04',
        bairro: 'JARDIM SANTA LUCIA',
        cep: '78304018',
        uf: 'MT',
        municipio: 'TANGARA DA SERRA',
        ddd_telefone_1: '6599545451',
        email: 'contatoednatelles@gmail.com',
        descricao_situacao_cadastral: 'ATIVA',
        data_inicio_atividade: '2024-09-30',
      }),
      { status: 200 },
    );
  };
  const d = await buscarCnpj('57.484.350/0001-98', fetchFalso);
  assert.match(pedido, /brasilapi\.com\.br\/api\/cnpj\/v1\/57484350000198$/);
  assert.equal(d.cnpj, '57484350000198');
  assert.equal(d.razao_social, 'EDNA TELLES IMOBILIARIA LTDA');
  assert.equal(d.nome, 'Edna Telles Imobiliaria');
  assert.equal(d.segmento, 'imobiliaria');
  assert.equal(d.endereco, 'Avenida Ismael Jose do Nascimento, 968, Setor W Sala 04, Jardim Santa Lucia');
  assert.equal(d.cidade, 'Tangara da Serra');
  assert.equal(d.uf, 'MT');
  assert.equal(d.cep, '78304-018');
  assert.equal(d.telefone, '(65) 9954-5451');
  assert.equal(d.email, 'contatoednatelles@gmail.com');
  assert.equal(d.situacao, 'ATIVA');
  await assert.rejects(buscarCnpj('57484350000199', fetchFalso), /inválido/);
  await assert.rejects(buscarCnpj('57484350000198', async () => new Response('{}', { status: 404 })), /não achei/i);
});
