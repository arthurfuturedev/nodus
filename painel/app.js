// Painel Nodus: interface. JavaScript puro, sem dependências.

const $ = (seletor, raiz = document) => raiz.querySelector(seletor);

const CONFIG = window.NODUS_PAINEL || { api: '' };
const API = String(CONFIG.api || '').replace(/\/$/, '');
const NO_GITHUB = /\.github\.io$/.test(location.hostname);
const SERVIDOR_LIGADO = Boolean(API) || !NO_GITHUB;
const CHAVE_TOKEN = 'nodus_painel_token';

const estado = {
  demo: false,
  token: localStorage.getItem(CHAVE_TOKEN) || sessionStorage.getItem(CHAVE_TOKEN) || '',
  usuario: null,
  agentes: [],
  todosAgentes: [],
  empresa: null, // empresa em que o dono está "dentro" (ou a do cliente)
  aba: 'conversas',
  filtroAgente: '',
  filtroCanal: '',
  filtroFila: '',
  filtroTemp: '',
  busca: '',
  totalEsperando: 0,
  chamadosNovos: 0,
  reconectando: false,
  visiveis: [],
  presenca: new Map(), // conversa_id -> [{ id, nome, digitando }]
  respostas: new Map(), // agente_id -> respostas rápidas
  ladoAberto: window.innerWidth >= 1280 && lerLocal('nodus_painel_lado') !== '0',
  ladoSujo: false,
  carregandoAntigas: false,
  empresaAgente: '',
  conhecimentoSujo: false,
  editandoResposta: null,
  conversas: [],
  atual: null,
  detalhe: null,
  postsAgente: null,
  postsPagina: null,
  custosAgente: '',
  custosEmpresa: null,
  usuarios: [],
  editando: null,
  chamados: [],
  chamadoAtual: null,
  chamadoDetalhe: null,
  filtroChamados: 'abertos',
  eventos: null,
};

// ---------- Utilidades ----------
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
const urlSegura = (u) => (typeof u === 'string' && /^(https:\/\/|data:image\/svg\+xml)/.test(u) ? u : '#');
const nodus = () => estado.usuario?.papel === 'nodus';
const agente = (id) => estado.agentes.find((a) => a.id === id);

// Dinheiro sempre com 2 casas. Gasto de menos de um centavo não aparece como zero.
function brl(n) {
  if (n == null || Number.isNaN(n)) return '—';
  if (n > 0 && n < 0.01) return '<\u00a0R$\u00a00,01';
  return (Math.abs(n) < 0.005 ? 0 : n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
const inteiro = (n) => Number(n || 0).toLocaleString('pt-BR');
// Meses como "2027-02", no fuso da conta.
const mesDeHoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
const nomeDoMes = (mes) => new Date(`${mes}-15T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const precoCurto = (n) => (n ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }) : 'Preço sob consulta');
const mesmoDia = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const hhmm = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function horaCurta(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  if (mesmoDia(d, new Date())) return hhmm(ms);
  if (mesmoDia(d, new Date(Date.now() - 864e5))) return 'ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
function rotuloDia(ms) {
  const d = new Date(ms);
  if (mesmoDia(d, new Date())) return 'Hoje';
  if (mesmoDia(d, new Date(Date.now() - 864e5))) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' });
}
const dataHora = (ms) => `${new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${hhmm(ms)}`;
// Leitura automática do lead mais velha que a última mensagem do cliente: o que está na ficha pode ter mudado.
// Ajuste da equipe não conta: aí lead_em é a hora do clique, não a de uma leitura.
const fichaDesatualizada = (c) => Boolean(!c.lead_manual && c.lead_em && c.ultima_entrada_em > c.lead_em);
const diaMes = (ms) => new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
// Quem está atendendo de verdade, e até quando. A pausa conta da última resposta da equipe, ou da passagem.
// agente_ativo com humano_em: passagem gravada antes da pausa única, quando o fluxo do n8n calava o agente por 24 h sozinho.
function atendimento(c, pausaHoras, humanAgentAprovado) {
  const HORA = 3600e3;
  const ate = c.agente_ativo ? c.humano_em && c.humano_em + 24 * HORA : pausaHoras > 0 && c.pausado_em ? c.pausado_em + pausaHoras * HORA : null;
  if (ate && ate > Date.now()) return { equipe: true, ate, texto: `${c.agente_nome} em pausa até ${dataHora(ate)}`, dica: `A conversa está com a equipe. Depois disso, ${c.agente_nome} volta a responder sozinho. Não é o prazo do Messenger.` };
  // Prazo vencido e ninguém em pausa: nem o agente nem a equipe conseguem escrever até o cliente voltar.
  if (c.agente_ativo && !podeResponder(c, humanAgentAprovado)) return { equipe: false, aguardando: true, texto: 'Aguardando o cliente escrever', dica: `${c.agente_nome} volta a responder quando o cliente escrever.` };
  if (c.agente_ativo) return { equipe: false, texto: `${c.agente_nome} está respondendo`, dica: '' };
  return ate
    ? { equipe: true, texto: `${c.agente_nome} volta na próxima mensagem`, dica: `A pausa venceu em ${dataHora(ate)}. ${c.agente_nome} responde quando o cliente escrever.` }
    : { equipe: true, texto: `${c.agente_nome} em pausa`, dica: 'A conversa está com a equipe até alguém devolver.' };
}
const htmlEstado = (quem) => `<span class="quem-estado" data-ativo="${!quem.equipe && !quem.aguardando}"${quem.aguardando ? ' data-aguardando="true"' : ''}${quem.dica ? ` title="${esc(quem.dica)}"` : ''}>${quem.equipe || quem.aguardando ? '' : '<svg aria-hidden="true"><use href="#i-ondas"/></svg>'}${esc(quem.texto)}</span>`;
const nomeDe = (c) => c.contato_nome || (c.canal === 'whatsapp' ? `+${c.contato_id}` : `Contato final ${String(c.contato_id).slice(-4)}`);

// Dentro de uma empresa, a equipe Nodus manda x-empresa: o servidor devolve só o que é dela.
const cabecalhoEmpresa = () => (estado.usuario?.papel === 'nodus' && estado.empresa?.id ? { 'x-empresa': estado.empresa.id } : {});

async function api(caminho, { metodo = 'GET', corpo } = {}) {
  if (estado.demo) return window.NODUS_DEMO.pedir(caminho, { metodo, corpo, empresa: cabecalhoEmpresa()['x-empresa'] || '' });
  let r;
  try {
    r = await fetch(API + caminho, {
      method: metodo,
      headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...(estado.token ? { authorization: `Bearer ${estado.token}` } : {}), ...cabecalhoEmpresa() },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch {
    const erro = new Error('Não consegui falar com o servidor do painel. Confira a internet ou se o servidor está no ar.');
    erro.rede = true;
    throw erro;
  }
  const dados = await r.json().catch(() => ({}));
  if (r.status === 401 && caminho !== '/api/entrar') {
    esquecerToken();
    mostrarEntrar();
    throw new Error(dados.erro || 'Entre de novo no painel.');
  }
  // detalhe: o texto técnico que o servidor só manda para a equipe Nodus.
  if (!r.ok) throw Object.assign(new Error(dados.erro || `Erro ${r.status}`), { detalhe: dados.detalhe || null });
  return dados;
}

function guardarToken(token, manter) {
  esquecerToken();
  estado.token = token;
  (manter ? localStorage : sessionStorage).setItem(CHAVE_TOKEN, token);
}
function esquecerToken() {
  estado.token = '';
  localStorage.removeItem(CHAVE_TOKEN);
  sessionStorage.removeItem(CHAVE_TOKEN);
}

let avisoTimer;
function aviso(texto, { erro = false, acao, dispensar } = {}) {
  const el = $('#aviso');
  el.className = `aviso visivel${erro ? ' erro-aviso' : ''}${acao ? ' com-acao' : ''}`;
  el.textContent = texto;
  if (acao) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'botao botao-pequeno';
    b.textContent = acao.rotulo;
    b.style.marginLeft = '10px';
    b.addEventListener('click', () => {
      el.classList.remove('visivel');
      acao.fn();
    });
    el.append(b);
  }
  if (acao && dispensar) {
    const n = document.createElement('button');
    n.type = 'button';
    n.className = 'botao botao-pequeno botao-fantasma aviso-dispensar';
    n.textContent = dispensar;
    n.addEventListener('click', () => el.classList.remove('visivel'));
    el.append(n);
  }
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => el.classList.remove('visivel'), acao ? 7000 : 4200);
}

async function comBotao(botao, fn) {
  botao.disabled = true;
  try {
    return await fn();
  } catch (e) {
    aviso(e.message, { erro: true });
  } finally {
    botao.disabled = false;
  }
}

function opcoesDeAgente(select, lista, { todos = false, valor = '' } = {}) {
  select.innerHTML = [
    todos ? `<option value="">Todos os clientes</option>` : '',
    ...lista.map((a) => `<option value="${esc(a.id)}">${esc(a.nome)}, ${esc(a.cliente || identTexto(a))}</option>`),
  ].join('');
  select.value = valor;
}

// ---------- Identificação: número da API e empresa ----------
function fone(numero) {
  const d = String(numero || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4);
    const resto = d.slice(4);
    return `+55 ${ddd} ${resto.slice(0, resto.length - 4)}-${resto.slice(-4)}`;
  }
  return d.length > 6 ? `+${d}` : d;
}
/** "Imobiliária Horizonte  +55 65 99999-0000": a empresa primeiro, o número de resumos ao lado, mais apagado. */
function ident({ numero, cliente, nome }) {
  const quem = cliente || nome;
  const tel = fone(numero);
  if (!quem && !tel) return '';
  return `<span class="ident">${quem ? `<b>${esc(quem)}</b>` : ''}${tel ? `<span class="ident-tel">${esc(tel)}</span>` : ''}</span>`;
}
const identTexto = ({ numero, cliente, nome }) => {
  const quem = cliente || nome;
  const tel = fone(numero);
  return quem && tel ? `${quem} (${tel})` : quem || tel || '';
};

// Região escondida e curta para leitores de tela (a área da conversa não é "ao vivo" inteira).
function anunciar(texto) {
  const el = $('#anuncio');
  el.textContent = '';
  setTimeout(() => (el.textContent = texto), 50);
}

// Erros da Meta e da rede viram frases com o que fazer. O texto cru só a equipe Nodus vê.
const ERROS_CONHECIDOS = [
  [/#10\b|pages_read_user_content|Page Public Content Access/i, 'A Página está ligada, mas falta uma permissão no app da Meta para ler curtidas e comentários. A Nodus já foi avisada.'],
  [/#190\b|Session has expired|token.*(expir|inv[aá]lid)|expirou/i, 'O acesso à Página venceu. A Nodus precisa ligar a Página de novo.'],
  [/ENOTFOUND|fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up|Não consegui falar com a Meta/i, 'Sem conexão agora. O painel tenta de novo sozinho.'],
];
function mensagemDeErro(texto, padrao = 'Algo falhou agora. Tente de novo em alguns minutos.') {
  const bruto = String(texto || '');
  return ERROS_CONHECIDOS.find(([rx]) => rx.test(bruto))?.[1] || (/[A-Za-z]{3,} [a-z]{3,} [a-z]{3,}/.test(bruto) && /\b(the|this|is|requires|failed|error)\b/i.test(bruto) ? padrao : bruto);
}

// ---------- Entrar ----------
function mostrarEntrar() {
  pararEventos();
  estado.usuario = null;
  estado.totalEsperando = 0;
  estado.chamadosNovos = 0;
  sairDaConversa();
  atualizarTitulo();
  mostrarReconectando(false);
  $('#app').hidden = true;
  $('#entrar').hidden = false;
  $('#form-entrar').hidden = !SERVIDOR_LIGADO;
  $('#sem-servidor').hidden = SERVIDOR_LIGADO;
  $('#ver-demo').className = SERVIDOR_LIGADO ? 'botao botao-fantasma' : 'botao botao-principal';
  if (SERVIDOR_LIGADO) $('#email').focus();
}

$('#form-entrar').addEventListener('submit', async (e) => {
  e.preventDefault();
  const erro = $('#erro-entrar');
  erro.textContent = '';
  const botao = $('#form-entrar button[type="submit"]');
  botao.disabled = true;
  try {
    const r = await api('/api/entrar', { metodo: 'POST', corpo: { email: $('#email').value, senha: $('#senha').value, manter: $('#manter').checked } });
    guardarToken(r.token, $('#manter').checked);
    $('#senha').value = '';
    await iniciarApp();
  } catch (err) {
    erro.textContent = err.message;
  } finally {
    botao.disabled = false;
  }
});

$('#ver-demo').addEventListener('click', () => {
  estado.demo = true;
  iniciarApp();
});
$('#trocar-visao').addEventListener('click', () => {
  window.NODUS_DEMO.trocarPapel();
  estado.chamadoAtual = null;
  estado.atual = null;
  // Sem disparar hashchange: ele rodaria ainda com o usuário anterior e pediria a tela dos donos.
  history.replaceState(null, '', '#conversas');
  iniciarApp();
});
$('#sair-demo').addEventListener('click', () => {
  estado.demo = false;
  location.hash = '';
  mostrarEntrar();
});

// ---------- Conta ----------
// Aparência: troca na hora e fica guardada neste aparelho (tema.js).
function desenharTema() {
  document.querySelectorAll('#escolher-tema [data-escolha]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.escolha === window.NODUS_TEMA.atual())));
}
$('#escolher-tema').addEventListener('click', (e) => {
  const b = e.target.closest('[data-escolha]');
  if (!b) return;
  window.NODUS_TEMA.mudar(b.dataset.escolha);
  desenharTema();
});

$('#abrir-conta').addEventListener('click', () => {
  const u = estado.usuario;
  $('#conta-titulo').textContent = u.nome;
  $('#conta-email').innerHTML = `${esc(u.email)}<span class="so-computador">, ${u.dono ? 'dono da Nodus' : u.papel === 'nodus' ? 'equipe Nodus' : 'cliente'}</span>`;
  $('#conta-email').title = u.email;
  $('#ir-acessos').hidden = !dono();
  $('#conta-anthropic').hidden = !dono();
  document.querySelectorAll('#dialogo-conta details').forEach((d) => (d.open = false));
  $('#senha-erro').textContent = '';
  $('#form-senha').reset();
  $('#form-anthropic').reset();
  $('#anthropic-erro').textContent = '';
  desenharAvisosConta();
  desenharTema();
  $('#dialogo-conta').showModal();
  $('#dialogo-conta').scrollTop = 0;
});
$('#conta-anthropic').addEventListener('toggle', (e) => e.target.open && desenharCustoReal());

// Valor real cobrado pela Anthropic: só os donos ligam. A chave vai direto para o servidor e nunca volta para a tela.
async function desenharCustoReal() {
  const r = await api('/api/custos').catch((e) => ({ erro: e.message }));
  if (r.erro) return void ($('#anthropic-estado').textContent = r.erro);
  $('#anthropic-estado').textContent = r.realLigado
    ? r.realErro || `Ligado. Custos usa o valor cobrado pela Anthropic${r.real ? `, atualizado em ${dataHora(r.real.atualizadoEm)}` : ''}.`
    : 'Hoje o gasto com IA é estimado pelo painel. Para usar o valor cobrado, crie uma Admin key no Claude Console (Settings, Admin keys) e cole aqui. Ela só lê relatórios de custo e fica guardada no servidor.';
  $('#form-anthropic').hidden = r.realLigado;
}

$('#form-anthropic').addEventListener('submit', async (e) => {
  e.preventDefault();
  const campo = $('#chave-anthropic');
  await comBotao(e.submitter || $('#form-anthropic button'), async () => {
    $('#anthropic-erro').textContent = '';
    try {
      await api('/api/custos/chave', { metodo: 'POST', corpo: { chave: campo.value.trim() } });
      campo.value = '';
      await desenharCustoReal();
      if (estado.aba === 'custos') await carregarCustos(estado.custosEmpresa);
    } catch (err) {
      $('#anthropic-erro').textContent = err.message;
    }
  });
});

$('#ir-acessos').addEventListener('click', () => {
  $('#dialogo-conta').close();
  location.hash = '#acessos';
});

// ---------- Empresa: base de conhecimento e respostas rápidas ----------
async function carregarEmpresa() {
  const sel = $('#empresa-agente');
  const valor = agente(estado.empresaAgente) ? estado.empresaAgente : estado.agentes[0]?.id || '';
  opcoesDeAgente(sel, estado.agentes, { valor });
  sel.hidden = estado.agentes.length < 2;
  estado.empresaAgente = valor;
  const a = agente(valor);
  if (!a) return;
  const comConhecimento = nodus() || a.conhecimento;
  $('#bloco-conhecimento').hidden = !comConhecimento;
  try {
    const [k] = await Promise.all([
      comConhecimento ? api(`/api/conhecimento?agente_id=${encodeURIComponent(valor)}`) : null,
      carregarRespostas(valor, { forcar: true }),
    ]);
    if (estado.empresaAgente !== valor) return;
    if (k) desenharConhecimento(k, a);
    desenharRespostas();
  } catch (e) {
    aviso(e.message, { erro: true });
  }
}

$('#empresa-agente').addEventListener('change', (e) => {
  if (estado.conhecimentoSujo && !confirm('Há mudanças não salvas nos dados da empresa. Trocar de agente mesmo assim?')) {
    e.target.value = estado.empresaAgente;
    return;
  }
  estado.empresaAgente = e.target.value;
  cancelarEdicaoResposta();
  carregarEmpresa();
});

function desenharConhecimento(k, a) {
  estado.conhecimentoSujo = false;
  estado.camposConhecimento = k.campos;
  $('#conhecimento-intro').textContent = `${a.nome} usa estes dados para responder os clientes. Depois de salvar, vale a partir da próxima mensagem. Deixe em branco o que não se aplica.`;
  const desligado = $('#conhecimento-desligado');
  desligado.hidden = k.ligado;
  desligado.textContent = `Só a equipe Nodus vê este aviso: o fluxo de ${a.nome} ainda não lê estes dados, e o cliente ainda não vê esta parte. Para ligar, abra Cadastro, ${a.nome}, Editar e marque "O fluxo já lê os dados da empresa".`;
  const linhas = (max) => (max > 1000 ? 5 : max > 500 ? 3 : 2);
  $('#form-conhecimento').innerHTML = `${k.campos
    .map(
      (c) => `<div class="campo-conhecimento">
        <label for="k-${c.id}">${esc(c.rotulo)}</label>
        <span class="dica" id="k-${c.id}-dica">${esc(c.dica)}</span>
        <textarea id="k-${c.id}" class="campo" data-campo="${c.id}" maxlength="${c.max}" rows="${linhas(c.max)}" aria-describedby="k-${c.id}-dica">${esc(k.valores[c.id] || '')}</textarea>
        <span class="contagem" data-contagem="${c.id}"></span>
      </div>`,
    )
    .join('')}
    <details class="previa-prompt"><summary>Ver o texto que vai para ${esc(a.nome)}</summary><pre id="previa-conhecimento">${esc(k.texto || 'Nada preenchido ainda.')}</pre></details>
    <div class="conhecimento-rodape">
      <span class="pequeno mudo">${k.atualizado_em ? `Atualizado por ${esc(k.atualizado_por || 'alguém')} em ${esc(dataHora(k.atualizado_em))}.` : 'Ainda não preenchido.'}${
        nodus() && k.tokens ? ` Cerca de ${inteiro(k.tokens)} tokens a mais no prompt de cada resposta.` : ''
      }</span>
      <button type="submit" class="botao botao-principal" id="salvar-conhecimento" disabled>Salvar dados da empresa</button>
    </div>`;
  atualizarContagens();
}

function atualizarContagens() {
  for (const c of estado.camposConhecimento || []) {
    const t = $(`#k-${c.id}`);
    const el = $(`[data-contagem="${c.id}"]`);
    if (!t || !el) continue;
    el.textContent = `${t.value.length}/${c.max}`;
    el.classList.toggle('perto', t.value.length > c.max * 0.9);
  }
}

$('#form-conhecimento').addEventListener('input', () => {
  estado.conhecimentoSujo = true;
  $('#salvar-conhecimento').disabled = false;
  atualizarContagens();
});
$('#form-conhecimento').addEventListener('submit', async (e) => {
  e.preventDefault();
  const valores = Object.fromEntries([...document.querySelectorAll('#form-conhecimento [data-campo]')].map((t) => [t.dataset.campo, t.value]));
  const agente_id = estado.empresaAgente;
  await comBotao($('#salvar-conhecimento'), async () => {
    const r = await api('/api/conhecimento', { metodo: 'POST', corpo: { agente_id, valores } });
    if (estado.empresaAgente !== agente_id) return;
    desenharConhecimento(r, agente(agente_id));
    aviso(r.alterados.length ? 'Dados da empresa salvos. Valem a partir da próxima mensagem.' : 'Nada mudou.');
  });
});
window.addEventListener('beforeunload', (e) => {
  if (estado.conhecimentoSujo || estado.ladoSujo) e.preventDefault();
});

function desenharRespostas() {
  const lista = estado.respostas.get(estado.empresaAgente) || [];
  $('#lista-respostas').innerHTML = lista.length
    ? lista
        .map(
          (r) => `<li class="resposta-item">
          <b>/${esc(r.atalho)}</b>
          <p>${esc(r.texto)}</p>
          <span class="resposta-acoes">
            <button type="button" class="botao botao-pequeno botao-fantasma" data-editar="${r.id}">Editar</button>
            <button type="button" class="botao botao-pequeno botao-fantasma" data-apagar="${r.id}">Apagar</button>
          </span>
        </li>`,
        )
        .join('')
    : '<li class="vazio-bloco">Nenhuma resposta rápida ainda. Comece pelas mais pedidas: endereço, horário e formas de pagamento.</li>';
}

function cancelarEdicaoResposta() {
  estado.editandoResposta = null;
  $('#form-resposta').reset();
  $('#resposta-salvar').textContent = 'Adicionar resposta';
  $('#resposta-cancelar').hidden = true;
}
$('#resposta-cancelar').addEventListener('click', cancelarEdicaoResposta);

$('#form-resposta').addEventListener('submit', async (e) => {
  e.preventDefault();
  const agente_id = estado.empresaAgente;
  await comBotao($('#resposta-salvar'), async () => {
    const r = await api('/api/respostas', {
      metodo: 'POST',
      corpo: { id: estado.editandoResposta, agente_id, atalho: $('#resposta-atalho').value, texto: $('#resposta-texto').value },
    });
    aviso(`Resposta /${r.atalho} salva.`);
    cancelarEdicaoResposta();
    await carregarRespostas(agente_id, { forcar: true });
    desenharRespostas();
  });
});

$('#lista-respostas').addEventListener('click', async (e) => {
  const editar = e.target.closest('[data-editar]');
  const apagar = e.target.closest('[data-apagar]');
  const lista = estado.respostas.get(estado.empresaAgente) || [];
  if (editar) {
    const r = lista.find((x) => x.id === Number(editar.dataset.editar));
    if (!r) return;
    estado.editandoResposta = r.id;
    $('#resposta-atalho').value = r.atalho;
    $('#resposta-texto').value = r.texto;
    $('#resposta-salvar').textContent = 'Salvar alteração';
    $('#resposta-cancelar').hidden = false;
    $('#resposta-atalho').focus();
  }
  if (apagar) {
    const r = lista.find((x) => x.id === Number(apagar.dataset.apagar));
    if (!r || !confirm(`Apagar a resposta /${r.atalho}?`)) return;
    await comBotao(apagar, async () => {
      await api(`/api/respostas/${r.id}/apagar`, { metodo: 'POST' });
      if (estado.editandoResposta === r.id) cancelarEdicaoResposta();
      await carregarRespostas(estado.empresaAgente, { forcar: true });
      desenharRespostas();
    });
  }
});

// ---------- Atalhos de teclado ----------
document.addEventListener('keydown', (e) => {
  if (!estado.usuario || document.querySelector('dialog[open]')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (estado.aba !== 'conversas') location.hash = '#conversas';
    setTimeout(() => $('#busca').focus(), 0);
    return;
  }
  if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && estado.aba === 'conversas' && estado.visiveis.length) {
    e.preventDefault();
    const i = estado.visiveis.findIndex((c) => c.id === estado.atual);
    const proxima = estado.visiveis[Math.min(Math.max(i + (e.key === 'ArrowDown' ? 1 : -1), 0), estado.visiveis.length - 1)];
    if (proxima && proxima.id !== estado.atual) location.hash = `#conversas/${proxima.id}`;
    return;
  }
  if (e.key === 'Escape' && estado.ladoAberto && window.innerWidth < 1280 && estado.aba === 'conversas') alternarLado(false);
});

// ---------- Avisos: som e notificação do navegador ----------
const CHAVE_AVISOS = 'nodus_painel_avisos';
const CHAVE_AVISOS_PERGUNTADO = 'nodus_painel_avisos_perguntado';
const temNotificacao = 'Notification' in window;
let somCtx = null;

function lerLocal(chave) {
  try {
    return localStorage.getItem(chave);
  } catch {
    return null;
  }
}
function gravarLocal(chave, valor) {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    /* modo privado sem armazenamento: vale só nesta visita */
  }
}
const avisosLigados = () => lerLocal(CHAVE_AVISOS) !== '0';

// O navegador só deixa tocar som depois de um clique ou tecla na página.
function prepararSom() {
  if (somCtx || !window.AudioContext) return;
  try {
    somCtx = new AudioContext();
  } catch {
    somCtx = null;
  }
}
document.addEventListener('pointerdown', prepararSom, { capture: true });
document.addEventListener('keydown', prepararSom, { capture: true });

function tocarSom(urgente = false) {
  if (!somCtx) return;
  if (somCtx.state === 'suspended') somCtx.resume().catch(() => {});
  const inicio = somCtx.currentTime + 0.02;
  (urgente ? [880, 660, 880] : [660, 880]).forEach((freq, i) => {
    const osc = somCtx.createOscillator();
    const ganho = somCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const t = inicio + i * 0.16;
    ganho.gain.setValueAtTime(0.0001, t);
    ganho.gain.exponentialRampToValueAtTime(0.2, t + 0.02);
    ganho.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    osc.connect(ganho).connect(somCtx.destination);
    osc.start(t);
    osc.stop(t + 0.15);
  });
}

function notificacaoDoSistema(titulo, texto, hash) {
  if (!temNotificacao || Notification.permission !== 'granted') return false;
  try {
    const n = new Notification(titulo, { body: texto || '', tag: hash || titulo });
    n.onclick = () => {
      window.focus();
      if (hash) location.hash = hash;
      n.close();
    };
    return true;
  } catch {
    return false; // no celular o Chrome só notifica por service worker
  }
}

// Som sempre; notificação do sistema se o painel estiver em outra aba ou minimizado; senão, o aviso na própria tela.
function alertar({ titulo, texto, hash, urgente = false, linha }) {
  if (!avisosLigados()) return;
  tocarSom(urgente);
  if (document.hidden && notificacaoDoSistema(titulo, texto, hash)) return;
  aviso(linha || `${titulo}${texto ? `: ${texto}` : ''}`, hash ? { acao: { rotulo: 'Abrir', fn: () => (location.hash = hash) } } : {});
}

async function pedirPermissaoDeAvisos() {
  prepararSom();
  gravarLocal(CHAVE_AVISOS_PERGUNTADO, '1');
  if (temNotificacao && Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch {
      /* navegador antigo */
    }
  }
  desenharAvisosConta();
}

function desenharAvisosConta() {
  $('#avisos-ligados').checked = avisosLigados();
  const permissao = temNotificacao ? Notification.permission : 'sem';
  $('#avisos-permitir').hidden = permissao !== 'default';
  $('#avisos-estado').textContent = {
    granted: 'Notificações permitidas. Elas aparecem quando o painel está em outra aba ou minimizado.',
    denied: 'As notificações estão bloqueadas neste navegador. Para liberar, clique no cadeado ao lado do endereço. O som continua.',
    default: 'Para ser avisado com o painel em outra aba, permita as notificações.',
    sem: 'Este navegador não mostra notificações. O som continua.',
  }[permissao];
}

$('#avisos-ligados').addEventListener('change', (e) => {
  gravarLocal(CHAVE_AVISOS, e.target.checked ? '1' : '0');
  if (e.target.checked) pedirPermissaoDeAvisos();
});
$('#avisos-permitir').addEventListener('click', pedirPermissaoDeAvisos);
$('#avisos-testar').addEventListener('click', () => {
  prepararSom();
  tocarSom();
  if (!notificacaoDoSistema('Teste do Painel Nodus', 'É assim que o painel avisa.', '')) aviso('Teste de aviso: é assim que o painel avisa.');
});

// Pergunta uma vez por navegador, num aviso com botão (o navegador só mostra o pedido depois de um clique).
function oferecerAvisos() {
  if (estado.demo || !temNotificacao || Notification.permission !== 'default' || !avisosLigados() || lerLocal(CHAVE_AVISOS_PERGUNTADO)) return;
  setTimeout(() => {
    aviso('Quer ser avisado com som e notificação quando um cliente for passado para a equipe?', { acao: { rotulo: 'Ativar avisos', fn: pedirPermissaoDeAvisos }, dispensar: 'Agora não' });
    gravarLocal(CHAVE_AVISOS_PERGUNTADO, '1');
  }, 1500);
}
document.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

$('#form-senha').addEventListener('submit', async (e) => {
  e.preventDefault();
  const botao = e.submitter;
  await comBotao(botao, async () => {
    try {
      await api('/api/senha', { metodo: 'POST', corpo: { atual: $('#senha-atual').value, nova: $('#senha-nova').value } });
      $('#dialogo-conta').close();
      aviso('Senha trocada.');
    } catch (err) {
      $('#senha-erro').textContent = err.message;
    }
  });
});

$('#sair').addEventListener('click', async () => {
  $('#dialogo-conta').close();
  if (estado.demo) {
    estado.demo = false;
    return mostrarEntrar();
  }
  await api('/api/sair', { metodo: 'POST' }).catch(() => {});
  esquecerToken();
  location.hash = '';
  mostrarEntrar();
});

// ---------- Navegação ----------
// Dono: em cima, Visão geral (empresas), Chamados e Custos. Dentro de uma empresa, a mesma interface do cliente
// (Conversas, Eventos, Chamados, Empresa, Posts) mais o Cadastro. #e/<empresa>/<aba> entra direto numa empresa.
const CHAVE_EMPRESA = 'nodus_painel_empresa';
const SO_NO_TOPO = ['empresas', 'custos', 'acessos'];

function limparContextoDaEmpresa() {
  sairDaConversa();
  Object.assign(estado, { filtroAgente: '', filtroCanal: '', filtroFila: '', filtroTemp: '', conversas: [], atual: null, detalhe: null, chamados: [], chamadoAtual: null, chamadoDetalhe: null, eventos: null, postsAgente: null, postsPagina: null, empresaAgente: '', custosAgente: '' });
  estado.respostas.clear();
  $('#filtro-lista').querySelectorAll('[data-filtro]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filtro === '')));
  // A tela também volta ao vazio: nada da empresa anterior pode continuar à vista.
  $('#lista-conversas').innerHTML = '';
  $('#conversa').innerHTML = '<div class="vazio"><p class="mudo">Escolha uma conversa.</p></div>';
  $('#lado').hidden = true;
  $('#lado').innerHTML = '';
  $('#aba-conversas').dataset.detalhe = 'nao';
  $('#chamado').innerHTML = '<div class="vazio"><svg class="vazio-marca" aria-hidden="true"><use href="#logo"/></svg><p id="chamado-vazio-texto">Escolha um chamado para ver a conversa.</p></div>';
  $('#aba-chamados').dataset.detalhe = 'nao';
}

async function entrarNaEmpresa(id) {
  if (estado.empresa?.id === id) return;
  estado.empresa = { id };
  try {
    const eu = await api('/api/eu');
    estado.empresa = eu.empresa || { id, nome: id, segmento: 'outro' };
    estado.agentes = eu.agentes;
  } catch (e) {
    estado.empresa = null;
    estado.agentes = estado.todosAgentes;
    throw e;
  }
  gravarLocal(CHAVE_EMPRESA, id);
  limparContextoDaEmpresa();
  desenharFiltros();
  carregarConversas({ silencioso: true });
  atualizarContadorChamados();
}

function sairDaEmpresa() {
  if (!estado.empresa) return;
  estado.empresa = null;
  gravarLocal(CHAVE_EMPRESA, '');
  estado.agentes = estado.todosAgentes;
  limparContextoDaEmpresa();
  desenharFiltros();
  atualizarContadorChamados();
}

/** Endereço de uma conversa ou chamado que pode ser de outra empresa (avisos): entra na empresa certa. */
function hashNoAgente(agente_id, aba, id) {
  const empresa = dono() ? estado.todosAgentes.find((a) => a.id === agente_id)?.empresa_id : null;
  return empresa ? `#e/${encodeURIComponent(empresa)}/${aba}${id ? `/${id}` : ''}` : `#${aba}${id ? `/${id}` : ''}`;
}

function abasPermitidas() {
  const temEmpresa = estado.agentes.length > 0;
  const temPaginas = estado.agentes.some((a) => a.temPaginas);
  if (dono() && !estado.empresa) return ['empresas', 'chamados', 'custos', 'acessos'];
  const doCliente = ['conversas', 'eventos', 'chamados', ...(temEmpresa ? ['empresa'] : []), ...(temPaginas ? ['posts'] : [])];
  if (dono()) return [...doCliente, 'cadastro'];
  // Custos e sobra só para os donos (o servidor também recusa para a equipe).
  if (nodus()) return [...doCliente, 'acessos'];
  return doCliente;
}

function desenharTrilho(permitidas) {
  const naEmpresa = Boolean(estado.empresa);
  $('#trilho-voltar').hidden = !(dono() && naEmpresa);
  const bloco = $('#trilho-empresa');
  bloco.hidden = !naEmpresa;
  if (naEmpresa) {
    const e = estado.empresa;
    bloco.innerHTML = `${dono() ? `<a href="#cadastro" class="trilho-empresa-link" title="Cadastro de ${esc(e.nome)}">` : '<span class="trilho-empresa-link">'}${htmlSelo(e, 'selo-trilho')}<span class="trilho-empresa-nome">${esc(e.nome)}</span>${dono() ? '</a>' : '</span>'}`;
    pintarLogos(bloco, [e]);
  }
  // Celular do dono dentro de uma empresa: 4 itens embaixo e o resto em "Mais" (o CSS só esconde no celular).
  const comMais = dono() && naEmpresa;
  $('.trilho').classList.toggle('com-mais', comMais);
  $('#trilho-mais').hidden = !comMais;
  if (comMais && document.querySelector(`.trilho-item[data-no-mais][data-aba="${estado.aba}"]`)) $('#trilho-mais').setAttribute('aria-current', 'page');
  else $('#trilho-mais').removeAttribute('aria-current');
  $('#trilho-marca').setAttribute('href', dono() ? '#empresas' : '#conversas');
  document.querySelectorAll('.trilho-item[data-aba]').forEach((a) => {
    a.hidden = !permitidas.includes(a.dataset.aba) || a.dataset.aba === 'acessos';
    if (a.dataset.aba === estado.aba) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  // Para a equipe, "Empresa" se confundia com "Empresas" e "Cadastro": é o que o agente sabe.
  $('#rotulo-empresa').textContent = nodus() ? 'Conhecimento' : 'Empresa';
  $('#aba-empresa .titulo-aba').textContent = nodus() ? 'O que o agente sabe' : 'Empresa';
  // No celular a barra rola de lado: o item da aba atual sempre fica à vista.
  const ativo = document.querySelector('.trilho-item[aria-current="page"]');
  if (ativo && matchMedia('(max-width: 860px)').matches) ativo.scrollIntoView({ inline: 'center', block: 'nearest' });
  marcarSobraDoTrilho();
}

// Esmaece a borda da barra de baixo quando há itens escondidos para aquele lado.
function marcarSobraDoTrilho() {
  const t = $('.trilho');
  t.classList.toggle('mais-a-direita', t.scrollLeft + t.clientWidth < t.scrollWidth - 4);
  t.classList.toggle('mais-a-esquerda', t.scrollLeft > 4);
}
$('.trilho').addEventListener('scroll', marcarSobraDoTrilho, { passive: true });
window.addEventListener('resize', marcarSobraDoTrilho);

$('#trilho-mais').addEventListener('click', () => {
  $('#menu-mais-itens').innerHTML = [...document.querySelectorAll('.trilho-item[data-no-mais]')]
    .filter((x) => !x.hidden)
    .map((x) => (x.id === 'abrir-conta' ? `<button type="button" class="menu-mais-item" id="mais-conta">${x.innerHTML}</button>` : `<a class="menu-mais-item" href="${esc(x.getAttribute('href'))}"${x.getAttribute('aria-current') ? ' aria-current="page"' : ''}>${x.innerHTML.replace(/ id="[^"]*"/g, '')}</a>`))
    .join('');
  $('#menu-mais').showModal();
});
$('#menu-mais').addEventListener('click', (e) => {
  const naConta = e.target.closest('#mais-conta');
  // Fecha ao escolher um item ou ao tocar fora da folha.
  if (naConta || e.target.closest('a') || e.target === e.currentTarget) e.currentTarget.close();
  if (naConta) $('#abrir-conta').click();
});

async function irPara(hash) {
  let partes = (hash && hash !== '#' ? hash : '#').slice(1).split('/');
  // Entrada direta numa empresa (cartão da Visão geral, avisos de outra empresa).
  if (partes[0] === 'e' && partes[1]) {
    if (dono()) {
      try {
        await entrarNaEmpresa(decodeURIComponent(partes[1]));
      } catch (e) {
        aviso(e.message, { erro: true });
        partes = ['empresas'];
      }
    }
    if (partes[0] === 'e') partes = partes.slice(2).length ? partes.slice(2) : ['conversas'];
    history.replaceState(null, '', `#${partes.join('/')}`);
  }
  // Endereço antigo da ficha.
  if (partes[0] === 'empresas' && partes[1] && dono()) return irPara(`#e/${partes[1]}/cadastro`);
  let [aba, id] = partes;
  if (dono() && estado.empresa && SO_NO_TOPO.includes(aba)) sairDaEmpresa();
  const permitidas = abasPermitidas();
  if (!permitidas.includes(aba)) {
    // Tela que esta pessoa não pode ver (ou endereço vazio): abre a primeira permitida, e o endereço passa a dizer qual é.
    aba = permitidas[0];
    id = undefined;
    history.replaceState(null, '', `#${aba}`);
  }
  const trocouDeAba = estado.aba !== aba;
  estado.aba = aba;
  const secao = aba === 'cadastro' ? 'empresas' : aba;
  for (const nome of ['empresas', 'conversas', 'eventos', 'chamados', 'empresa', 'posts', 'custos', 'acessos']) $(`#aba-${nome}`).hidden = nome !== secao;
  if (aba !== 'conversas') sairDaConversa();
  desenharTrilho(permitidas);
  const NOMES = { empresas: 'Visão geral', conversas: 'Conversas', eventos: 'Eventos', chamados: 'Chamados', empresa: nodus() ? 'Conhecimento' : 'Empresa', posts: 'Posts', cadastro: 'Cadastro', custos: 'Custos', acessos: 'Acessos' };
  estado.tituloDaTela = estado.empresa && dono() ? `${NOMES[aba]}, ${estado.empresa.nome}` : NOMES[aba];
  atualizarTitulo();
  // Quem navega pelo teclado ou com leitor de tela cai no título da tela nova, não fica no menu.
  if (trocouDeAba && document.activeElement?.closest('.trilho')) {
    const h1 = [...document.querySelectorAll(`#aba-${secao} h1`)].find((h) => h.offsetParent);
    if (h1) {
      h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
    }
  }
  if (aba === 'conversas') {
    if (id) abrirConversa(Number(id));
    else $('#aba-conversas').dataset.detalhe = 'nao';
  }
  if (aba === 'eventos') carregarEventos();
  if (aba === 'chamados') {
    carregarChamados();
    if (id) abrirChamado(Number(id));
    else $('#aba-chamados').dataset.detalhe = 'nao';
  }
  if (aba === 'empresas') carregarEmpresas('');
  if (aba === 'cadastro') carregarEmpresas(estado.empresa.id);
  if (aba === 'empresa') carregarEmpresa();
  if (aba === 'posts') carregarPosts();
  if (aba === 'custos') carregarCustos(id ? decodeURIComponent(id) : '');
  if (aba === 'acessos') carregarAcessos();
}
window.addEventListener('hashchange', () => estado.usuario && irPara(location.hash));

// ---------- Conversas ----------
function desenharFiltros() {
  const select = $('#filtro-agente');
  select.hidden = estado.agentes.length < 2;
  opcoesDeAgente(select, estado.agentes, { todos: true, valor: estado.filtroAgente });
  const a = agente(estado.filtroAgente) || (estado.agentes.length === 1 ? estado.agentes[0] : null);
  const canais = a ? a.canais : [];
  const paginas = $('#filtro-pagina');
  paginas.hidden = canais.length < 2;
  paginas.innerHTML = [{ id: '', nome: 'Todas as Páginas' }, ...canais].map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}</option>`).join('');
  paginas.value = estado.filtroCanal;
}
$('#filtro-agente').addEventListener('change', (e) => {
  estado.filtroAgente = e.target.value;
  estado.filtroCanal = '';
  desenharFiltros();
  carregarConversas();
});
$('#filtro-pagina').addEventListener('change', (e) => {
  estado.filtroCanal = e.target.value;
  carregarConversas();
});

let buscaTimer;
$('#busca').addEventListener('input', (e) => {
  clearTimeout(buscaTimer);
  buscaTimer = setTimeout(() => {
    estado.busca = e.target.value.trim();
    carregarConversas();
  }, 250);
});

// silencioso: recarga de fundo (evento em tempo real). Sem rede, quem avisa é o "Reconectando…", e a lista volta quando a conexão voltar.
async function carregarConversas({ silencioso = false } = {}) {
  if (dono() && !estado.empresa) {
    estado.conversas = [];
    estado.totalEsperando = 0;
    return;
  }
  const q = new URLSearchParams();
  if (estado.filtroAgente) q.set('agente_id', estado.filtroAgente);
  if (estado.filtroCanal) q.set('pagina_id', estado.filtroCanal);
  if (estado.busca) q.set('busca', estado.busca);
  try {
    // Com busca ou filtro a lista vem cortada: o número do menu continua o da empresa inteira.
    const [conversas, fila] = await Promise.all([api(`/api/conversas?${q}`), String(q) ? api('/api/fila') : null]);
    estado.conversas = conversas;
    estado.totalEsperando = fila ? fila.esperando : conversas.filter((c) => c.esperando).length;
  } catch (e) {
    if (silencioso && e.rede) return;
    return aviso(e.message, { erro: true });
  }
  for (const c of estado.conversas) if (c.pessoas) estado.presenca.set(c.id, c.pessoas);
  desenharLista();
}

// Âmbar pede ação e entra em "Precisa de você": passado e ninguém assumiu, ou o cliente escreveu e ninguém respondeu.
// Violeta diz com quem está. A regra é do servidor (situacaoDaConversa).
const comQuem = (c) => (c.com_quem ? `Com ${primeiroNome(c.com_quem)}` : 'Com a equipe');
function haQuanto(ms) {
  const min = Math.max(1, Math.floor((Date.now() - ms) / 60e3));
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  return `há ${d} ${d === 1 ? 'dia' : 'dias'}`;
}
// Acima de 1 h esperando, a etiqueta fica preenchida.
const esperaDemais = (desde) => Date.now() - desde >= 3600e3;
function tagDaFila(c) {
  if (c.situacao === 'com_equipe') return `<span class="tag-fila tag-humano" title="O cliente não está esperando resposta.">${esc(comQuem(c))}</span>`;
  if (!c.esperando) return '';
  const desde = c.esperando_desde;
  const [texto, dica] =
    c.situacao === 'esperando_equipe'
      ? ['Esperando a equipe', `Passada em ${dataHora(desde)}. Ninguém assumiu ainda.`]
      : ['Esperando resposta', `${comQuem(c)}. O cliente escreveu em ${dataHora(desde)} e ninguém respondeu.`];
  return `<span class="tag-fila tag-esperando${esperaDemais(desde) ? ' tag-cheia' : ''}" data-desde="${desde}" data-texto="${texto}" title="${esc(dica)}">${texto} ${haQuanto(desde)}</span>`;
}
// O "há 2 h" da lista anda sozinho, e a etiqueta se preenche quando passa de 1 h.
setInterval(() => {
  document.querySelectorAll('.tag-fila[data-desde]').forEach((el) => {
    const desde = Number(el.dataset.desde);
    el.textContent = `${el.dataset.texto} ${haQuanto(desde)}`;
    el.classList.toggle('tag-cheia', esperaDemais(desde));
  });
}, 30e3);

// Presença: quem mais (fora eu) está com a conversa aberta.
const pessoasDe = (id) => (estado.presenca.get(id) || []).filter((p) => p.id !== estado.usuario?.id);
const juntarNomes = (nomes) => (nomes.length < 2 ? nomes[0] || '' : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`);
const primeiroNome = (s) => String(s || '').trim().split(/\s+/)[0] || '';
function quemNaLista(c) {
  const outros = pessoasDe(c.id);
  if (!outros.length) return '';
  const digitando = outros.some((p) => p.digitando);
  return `<span class="item-quem">${esc(juntarNomes(outros.map((p) => primeiroNome(p.nome))))} ${digitando ? 'digitando' : 'vendo'}</span>`;
}

// Temperatura do lead (leitura automática ou ajuste da equipe).
const ROTULO_TEMP = { QUENTE: 'Quente', MORNO: 'Morno', FRIO: 'Frio' };
const tagTemp = (c) =>
  c.lead_temperatura && ROTULO_TEMP[c.lead_temperatura]
    ? `<span class="temp temp-${c.lead_temperatura.toLowerCase()}" title="${esc(c.lead_motivo || '')}">${ROTULO_TEMP[c.lead_temperatura]}</span>`
    : '';
// Quente e ainda sem ninguém da equipe atendendo.
const quenteSemAtendimento = (c) => c.lead_temperatura === 'QUENTE' && (c.agente_ativo || c.esperando);

function desenharLista() {
  const lista = $('#lista-conversas');
  const variosAgentes = estado.agentes.length > 1 && !estado.filtroAgente;
  // Dentro de uma empresa (ou para o cliente) todo mundo é da mesma empresa: sem a linha "telefone — empresa".
  const mostrarEmpresa = variosAgentes && !estado.empresa;
  // Quem espera há mais tempo primeiro.
  const naFila = estado.conversas.filter((c) => c.esperando).sort((a, b) => a.esperando_desde - b.esperando_desde);
  let visiveis = estado.filtroFila === 'humano' ? naFila : estado.conversas;
  if (estado.filtroTemp) visiveis = visiveis.filter((c) => c.lead_temperatura === estado.filtroTemp);
  $('#num-humano').hidden = !naFila.length;
  $('#num-humano').textContent = String(naFila.length);
  const quentes = estado.conversas.filter((c) => c.lead_temperatura === 'QUENTE').length;
  $('#num-quentes').hidden = !quentes;
  $('#num-quentes').textContent = String(quentes);
  if (!visiveis.length) {
    const vazio = estado.busca
      ? 'Nada encontrado com essa busca.'
      : estado.filtroFila === 'humano'
        ? 'Nada esperando por você.'
        : estado.filtroTemp
          ? 'Nenhum lead quente agora.'
          : 'Nenhuma conversa ainda.';
    lista.innerHTML = `<li class="lista-vazia">${vazio}</li>`;
  } else {
    lista.innerHTML = visiveis
      .map((c) => {
        const onde = [variosAgentes ? c.agente_nome : '', c.pagina_nome].filter(Boolean).join(', ');
        const comIa = c.situacao === 'ia';
        const dica = comIa ? (c.janela?.aberta === false ? 'Aguardando o cliente escrever' : `${c.agente_nome} respondendo`) : c.situacao === 'esperando_equipe' ? 'Esperando a equipe' : comQuem(c);
        return `<li><button type="button" class="item-conversa${c.nao_lidas ? ' nao-lida' : ''}${quenteSemAtendimento(c) ? ' item-quente' : ''}" data-id="${c.id}" aria-current="${c.id === estado.atual}">
          ${mostrarEmpresa ? ident(c) : ''}
          <span class="item-nome"><span class="ponto ${comIa ? 'ponto-telles' : 'ponto-voce'}" title="${esc(dica)}"></span><span class="item-nome-texto" title="${esc(nomeDe(c))}">${esc(nomeDe(c))}</span>${tagTemp(c)}</span>
          <span class="item-hora">${esc(horaCurta(c.ultima_em))}</span>
          <span class="item-previa">${esc(c.ultima_msg || '')}</span>
          <span class="item-lado">${c.nao_lidas ? `<span class="badge" aria-label="${c.nao_lidas} não lidas">${c.nao_lidas}</span>` : ''}</span>
          <span class="item-pagina">${tagDaFila(c)}${esc(onde)}${quemNaLista(c)}</span>
        </button></li>`;
      })
      .join('');
  }
  estado.visiveis = visiveis;
  // O número do menu é o de "Precisa de você". As não lidas ficam marcadas na lista.
  const total = estado.totalEsperando;
  $('#contador').hidden = !total;
  $('#contador').innerHTML = `${total > 99 ? '99+' : total}<span class="sr-only"> ${total === 1 ? 'precisa' : 'precisam'} de você</span>`;
  atualizarTitulo();
}

// Título da aba: conversas aguardando resposta humana. Ex.: "(2) Painel Nodus".
function atualizarTitulo() {
  const n = estado.totalEsperando;
  const tela = estado.tituloDaTela ? `${estado.tituloDaTela} | ` : '';
  document.title = `${n ? `(${n > 99 ? '99+' : n}) ` : ''}${tela}Painel Nodus`;
}

// Um controle só: Todas, Precisa de você, Quentes.
$('#filtro-lista').addEventListener('click', (e) => {
  const b = e.target.closest('[data-filtro]');
  if (!b) return;
  const f = b.dataset.filtro;
  estado.filtroFila = f === 'humano' ? 'humano' : '';
  estado.filtroTemp = f === 'QUENTE' ? 'QUENTE' : '';
  document.querySelectorAll('#filtro-lista [data-filtro]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  desenharLista();
});

$('#lista-conversas').addEventListener('click', (e) => {
  const b = e.target.closest('.item-conversa');
  if (b) location.hash = `#conversas/${b.dataset.id}`;
});

// Abre com as últimas 50 mensagens; numa atualização, mantém as antigas que já foram carregadas.
async function abrirConversa(id, { manterRolagem = false } = {}) {
  estado.atual = id;
  $('#aba-conversas').dataset.detalhe = 'sim';
  // Folga de 25 para as mensagens que chegaram desde a última vez, sem perder as antigas já carregadas.
  const carregadas = estado.detalhe?.conversa.id === id ? estado.detalhe.mensagens.length + 25 : 0;
  const limite = Math.min(Math.max(50, carregadas), 500);
  let dados;
  try {
    dados = await api(`/api/conversas/${id}?limite=${limite}`);
  } catch (e) {
    if (manterRolagem && e.rede) return;
    return aviso(e.message, { erro: true });
  }
  if (estado.atual !== id) return;
  const mesma = estado.detalhe?.conversa.id === id;
  const ultimaAntes = mesma ? estado.detalhe.mensagens.at(-1)?.id : null;
  estado.detalhe = dados;
  // O leitor de tela ouve só a mensagem nova do cliente, não a conversa inteira redesenhada.
  const nova = dados.mensagens.at(-1);
  if (mesma && nova && nova.id !== ultimaAntes && nova.autor === 'cliente') anunciar(`Nova mensagem de ${nomeDe(dados.conversa)}: ${String(nova.texto || '').slice(0, 140)}`);
  if (dados.conversa.pessoas) estado.presenca.set(id, dados.conversa.pessoas);
  desenharConversa({ mesma, manterRolagem });
  if (estado.aba === 'conversas') entrarNaConversa(id);
  carregarRespostas(dados.conversa.agente_id);
  const item = estado.conversas.find((c) => c.id === id);
  if (item) item.nao_lidas = 0;
  desenharLista();
}

async function carregarAntigas() {
  const d = estado.detalhe;
  if (!d?.tem_mais || estado.carregandoAntigas || !d.mensagens.length) return;
  estado.carregandoAntigas = true;
  const id = d.conversa.id;
  try {
    const r = await api(`/api/conversas/${id}?antes=${d.mensagens[0].id}&limite=50`);
    if (estado.detalhe?.conversa.id !== id) return;
    estado.detalhe.mensagens = [...r.mensagens, ...estado.detalhe.mensagens];
    estado.detalhe.tem_mais = r.tem_mais;
    const lista = $('#conversa .mensagens');
    const altura = lista.scrollHeight;
    const topo = lista.scrollTop;
    lista.innerHTML = htmlLista(estado.detalhe);
    lista.scrollTop = lista.scrollHeight - altura + topo;
  } catch (e) {
    if (!e.rede) aviso(e.message, { erro: true });
  } finally {
    estado.carregandoAntigas = false;
  }
}

const htmlLista = (d) =>
  `${d.tem_mais ? '<li class="mais-antigas"><button type="button" class="botao botao-pequeno botao-fantasma" id="mais-antigas">Ver mensagens anteriores</button></li>' : ''}${htmlMensagens(
    d.mensagens,
    d.conversa.agente_nome,
    // Com mensagens antigas por carregar, um marco de antes delas ficaria solto no topo.
    (d.marcos || []).filter((m) => TEXTO_DO_MARCO[m.tipo] && (!d.tem_mais || m.em >= (d.mensagens[0]?.criado_em ?? 0))),
  )}`;

function etiquetaJanela(c, humanAgentAprovado) {
  const j = c.janela;
  if (!j.ate) return '';
  const canal = c.canal === 'whatsapp' ? 'WhatsApp' : 'Messenger';
  const falta = j.ate - Date.now();
  if (falta > 0) {
    const n = falta >= 3600e3 ? Math.floor(falta / 3600e3) : Math.ceil(falta / 60e3);
    const dica = `A Meta deixa responder até ${dataHora(j.ate)}: 24 h depois da última mensagem do cliente. Não é a pausa de ${c.agente_nome}.`;
    return `<span class="prazo"${falta < 3 * 3600e3 ? ' data-pouco="true"' : ''} title="${esc(dica)}">Prazo do ${canal}: ${n === 1 ? 'resta' : 'restam'} ${n} ${falta >= 3600e3 ? 'h' : 'min'}</span>`;
  }
  if (humanAgentAprovado && j.humanAgentAte && Date.now() < j.humanAgentAte) {
    return `<span class="prazo" data-pouco="true">Prazo do ${canal} vencido: responder como agente humano até ${esc(dataHora(j.humanAgentAte))}</span>`;
  }
  return `<span class="prazo" data-vencido="true" title="${esc(`Venceu em ${dataHora(j.ate)}. A Meta só deixa responder de novo quando o cliente escrever.`)}">Prazo do ${canal} vencido</span>`;
}

// Endereço da caixa de entrada da Página na Meta. É só um link: não usa a API nem pede permissão ao app.
// Quem abre precisa ter acesso à Página. Se a Meta não reconhecer o contato, abre a lista de conversas da Página.
function linkDaMeta(c) {
  if (estado.demo || c.canal !== 'messenger') return '';
  const pagina = encodeURIComponent(c.pagina_id);
  return `https://business.facebook.com/latest/inbox/all?asset_id=${pagina}&mailbox_id=${pagina}&selected_item_id=${encodeURIComponent(c.contato_id)}&thread_type=FB_MESSAGE`;
}

function canalTemToken(agente_id, canal_id) {
  const canal = agente(agente_id)?.canais.find((x) => x.id === canal_id);
  return canal ? canal.temToken !== false : true;
}

async function recarregarAgentes() {
  const eu = await api('/api/eu');
  estado.agentes = eu.agentes;
}

function podeResponder(c, humanAgentAprovado) {
  const j = c.janela;
  if (!j.ate) return false;
  return j.aberta || Boolean(humanAgentAprovado && j.humanAgentAte && Date.now() < j.humanAgentAte);
}

// Carrossel de imóveis que o agente mandou no Messenger: foto, título, detalhes e link para o site.
const linkSeguro = (u) => (/^https:\/\/[^\s"'<>]+$/i.test(u || '') ? u : '');
const fotoSegura = (u) => (/^(https:\/\/[^\s"'<>]+|data:image\/[a-z+]+[;,][^"'<>]*)$/i.test(u || '') ? u : '');
function htmlCards(cards) {
  const itens = cards
    .map((k) => {
      const link = linkSeguro(k.link);
      const foto = fotoSegura(k.foto);
      const miolo = `${foto ? `<img src="${esc(foto)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="msg-card-sem-foto" aria-hidden="true"></span>'}
        <b>${esc(k.titulo || 'Imóvel')}</b>${k.subtitulo ? `<span>${esc(k.subtitulo)}</span>` : ''}${link ? '<em>Ver no site</em>' : ''}`;
      return link ? `<a class="msg-card" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${miolo}</a>` : `<div class="msg-card">${miolo}</div>`;
    })
    .join('');
  return `<div class="msg-balao msg-balao-cards">Mandou ${cards.length === 1 ? '1 imóvel' : `${cards.length} imóveis`}</div><div class="msg-cards" role="list">${itens}</div>`;
}

const TEXTO_DO_MARCO = {
  passou: () => 'Passada para a equipe',
  assumiu: (m) => `${primeiroNome(m.quem)} assumiu`,
  devolveu: () => 'Devolvida para a IA',
  voltou: () => 'Voltou para a IA',
};
const DICA_DO_MARCO = {
  passou: (m) => `Por ${m.quem}`,
  devolveu: (m) => `Por ${m.quem}`,
  voltou: () => 'Sozinha: a pausa venceu sem resposta da equipe',
};

function htmlMensagens(mensagens, nomeAgente, marcos = []) {
  let diaAnterior = '';
  let autorAnterior = '';
  // Os marcos entram pela hora. No mesmo instante, a mensagem vem antes (sort é estável).
  const linhas = [...mensagens, ...marcos].sort((a, b) => (a.criado_em ?? a.em) - (b.criado_em ?? b.em));
  return linhas
    .map((m) => {
      if (m.em) {
        const dia = new Date(m.em).toDateString();
        const separador = dia !== diaAnterior ? `<li class="dia">${esc(rotuloDia(m.em))}</li>` : '';
        diaAnterior = dia;
        autorAnterior = '';
        return `${separador}<li class="marco" title="${esc(DICA_DO_MARCO[m.tipo]?.(m) || '')}">${esc(TEXTO_DO_MARCO[m.tipo](m))} às ${esc(hhmm(m.em))}</li>`;
      }
      const dia = new Date(m.criado_em).toDateString();
      let partes = '';
      if (dia !== diaAnterior) {
        partes += `<li class="dia">${esc(rotuloDia(m.criado_em))}</li>`;
        diaAnterior = dia;
        autorAnterior = '';
      }
      const quem = m.autor === 'agente' ? nomeAgente : m.autor === 'equipe' ? primeiroNome(m.usuario_nome) || 'Equipe' : '';
      const chave = `${m.autor}:${quem}`;
      const mostrarAutor = m.autor !== 'cliente' && chave !== autorAnterior;
      autorAnterior = chave;
      const classe = m.autor === 'agente' ? 'msg-telles' : m.autor === 'equipe' ? 'msg-voce' : 'msg-cliente';
      const cards = m.anexos?.cards || [];
      partes += `<li class="msg ${classe}${m.erro ? ' msg-erro' : ''}">
        ${mostrarAutor ? `<span class="msg-autor"${m.usuario_nome ? ` title="${esc(m.usuario_nome)}"` : ''}>${esc(quem)}</span>` : ''}
        ${cards.length ? htmlCards(cards) : `<div class="msg-balao">${esc(m.texto)}</div>`}
        <span class="msg-hora">${esc(hhmm(m.criado_em))}${m.erro ? ` (não enviada: ${esc(m.erro)})` : ''}</span>
      </li>`;
      return partes;
    })
    .join('');
}

function desenharConversa({ mesma = false, manterRolagem = false } = {}) {
  const { conversa: c, mensagens, humanAgentAprovado, pausaHoras } = estado.detalhe;
  const area = $('#conversa');
  const rascunho = mesma ? $('#compor-texto')?.value || '' : '';
  const lista = $('.mensagens', area);
  const estavaNoFim = !lista || lista.scrollHeight - lista.scrollTop - lista.clientHeight < 80;
  const topoAntes = lista?.scrollTop || 0;
  const nNotas = estado.detalhe.notas?.length || 0;
  const nomeAgente = c.agente_nome;
  const quem = atendimento(c, pausaHoras, humanAgentAprovado);

  const ligada = canalTemToken(c.agente_id, c.pagina_id);
  // O que acontece ao trocar quem responde: vai no title do botão, não como parágrafo fixo na tela.
  const nota = c.agente_ativo
    ? `Você passa a responder e ${nomeAgente} para de responder nesta conversa.`
    : pausaHoras > 0
      ? `${nomeAgente} volta a responder. Ele também volta sozinho se o cliente escrever depois de ${pausaHoras} h sem resposta da equipe.`
      : `${nomeAgente} volta a responder nesta conversa.`;

  const naMeta = linkDaMeta(c) ? `<a class="botao botao-pequeno" href="${esc(linkDaMeta(c))}" target="_blank" rel="noopener noreferrer">Abrir na caixa de entrada da Meta</a>` : '';
  const compor = !ligada
    ? `<div class="compor-bloqueado"><p>Esta Página ainda não responde pelo painel. Responda pela caixa de entrada da Meta${
        dono() ? ' ou <a href="#cadastro">ligue a Página no Cadastro</a>.' : '. A Nodus liga a Página para você responder por aqui.'
      }</p>${naMeta}</div>`
    : podeResponder(c, humanAgentAprovado)
    ? `<form class="compor" id="compor">
        <ul class="rapidas" id="rapidas" role="listbox" aria-label="Respostas rápidas" hidden></ul>
        <textarea id="compor-texto" class="campo" rows="1" placeholder="Escreva sua resposta ou / para as respostas rápidas" aria-label="Sua resposta" aria-controls="rapidas" aria-autocomplete="list" maxlength="2000"></textarea>
        <button type="submit" class="botao botao-principal">Enviar</button>
      </form>`
    : `<div class="compor-bloqueado"><p>${
        c.janela.ate
          ? 'Passaram 24 horas da última mensagem do cliente: a Meta só deixa responder pelo aplicativo dela, ou quando o cliente escrever de novo.'
          : 'O cliente ainda não mandou mensagem.'
      }</p>${c.janela.ate ? naMeta : ''}</div>`;

  const telefone = c.telefone || '';
  area.innerHTML = `
    <header class="conversa-topo topo-cliente">
      <div class="topo-nome">
        <a class="botao botao-fantasma botao-icone voltar" href="#conversas" aria-label="Voltar para a lista"><svg aria-hidden="true"><use href="#i-voltar"/></svg></a>
        <h2 class="contato" title="${esc(nomeDe(c))}">${esc(nomeDe(c))}</h2>
        ${tagTemp(c)}
      </div>
      <p class="contato-meta">
        ${telefone ? `<span class="so-computador">${esc(telefone)}</span>` : ''}
        <span class="meta-pagina">${esc(c.pagina_nome)}${c.canal === 'whatsapp' && !/whatsapp/i.test(c.pagina_nome) ? ' (WhatsApp)' : ''}</span>
        ${estado.agentes.length > 1 ? `<span class="so-computador">${esc(nomeAgente)}</span>` : ''}
        ${etiquetaJanela(c, humanAgentAprovado)}
      </p>
      ${htmlEstado(quem)}
      ${
        quem.aguardando
          ? ''
          : `<button type="button" class="botao botao-pequeno${c.agente_ativo ? ' botao-assumir' : ' botao-devolver'}" id="trocar-quem" data-ativo="${!c.agente_ativo}" title="${esc(nota)}" aria-label="${c.agente_ativo ? 'Assumir conversa' : `Devolver ao ${esc(nomeAgente)}`}">${c.agente_ativo ? 'Assumir<span class="so-computador"> conversa</span>' : `Devolver<span class="so-computador"> ao ${esc(nomeAgente)}</span>`}</button>`
      }
      <button type="button" class="botao botao-pequeno botao-fantasma alternar-lado" id="alternar-lado" aria-controls="lado" aria-expanded="${estado.ladoAberto}" aria-label="Dados do cliente${nNotas ? `, ${nNotas} ${nNotas === 1 ? 'nota' : 'notas'}` : ''}" title="Dados do cliente"><svg class="so-celular" aria-hidden="true"><use href="#i-cliente"/></svg><span class="so-computador">Dados do cliente</span>${nNotas ? ` <b>${nNotas}</b>` : ''}</button>
    </header>
    <ol class="mensagens">${htmlLista(estado.detalhe)}</ol>
    <p class="presenca" id="presenca" role="status" hidden></p>
    ${compor}`;

  const novaLista = $('.mensagens', area);
  if (!manterRolagem || estavaNoFim) novaLista.scrollTop = novaLista.scrollHeight;
  else novaLista.scrollTop = topoAntes;
  novaLista.addEventListener('scroll', () => novaLista.scrollTop < 60 && carregarAntigas(), { passive: true });
  desenharPresenca();

  const campo = $('#compor-texto');
  if (campo) {
    campo.value = rascunho;
    ajustarAltura(campo);
    campo.addEventListener('input', () => {
      ajustarAltura(campo);
      atualizarRapidas();
      avisarDigitando();
    });
    campo.addEventListener('keydown', (e) => {
      if (rapidas.aberto && rapidas.itens.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        moverRapida(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (rapidas.aberto && rapidas.itens.length && (e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
        e.preventDefault();
        escolherRapida(rapidas.ativo);
        return;
      }
      if (rapidas.aberto && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        fecharRapidas();
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        fecharRapidas();
        $('#compor').requestSubmit();
      }
    });
    campo.addEventListener('blur', () => setTimeout(fecharRapidas, 120));
    $('#rapidas').addEventListener('mousedown', (e) => {
      const li = e.target.closest('li[data-i]');
      if (!li) return;
      e.preventDefault();
      escolherRapida(Number(li.dataset.i));
    });
    $('#compor').addEventListener('submit', enviarResposta);
    if (!mesma) campo.focus({ preventScroll: true });
  }
  desenharLado();
}

// Os prazos do cabeçalho andam sozinhos, sem redesenhar a conversa. Quando o do Messenger vence, a caixa de resposta fecha.
setInterval(() => {
  const d = estado.detalhe;
  if (!d || estado.aba !== 'conversas' || d.conversa.id !== estado.atual) return;
  const c = d.conversa;
  if (c.janela.aberta && c.janela.ate <= Date.now()) {
    c.janela.aberta = false;
    return desenharConversa({ mesma: true, manterRolagem: true });
  }
  for (const [seletor, html] of [['#conversa .prazo', etiquetaJanela(c, d.humanAgentAprovado)], ['#conversa .quem-estado', htmlEstado(atendimento(c, d.pausaHoras, d.humanAgentAprovado))]]) {
    const molde = document.createElement('template');
    molde.innerHTML = html;
    const el = $(seletor);
    const novo = molde.content.firstElementChild;
    if (el && novo && !el.isEqualNode(novo)) el.replaceWith(novo);
  }
}, 30e3);

// ---------- Respostas rápidas: / no campo de resposta ----------
const rapidas = { aberto: false, itens: [], ativo: 0, inicio: 0 };
const curto = (t, n = 80) => {
  const limpo = String(t || '').replace(/\s+/g, ' ').trim();
  return limpo.length > n ? `${limpo.slice(0, n - 1)}…` : limpo;
};

async function carregarRespostas(agente_id, { forcar = false } = {}) {
  if (!agente_id || (estado.respostas.has(agente_id) && !forcar)) return estado.respostas.get(agente_id) || [];
  try {
    estado.respostas.set(agente_id, await api(`/api/respostas?agente_id=${encodeURIComponent(agente_id)}`));
  } catch {
    /* sem respostas rápidas agora; tenta de novo na próxima conversa */
  }
  return estado.respostas.get(agente_id) || [];
}

function atualizarRapidas() {
  const campo = $('#compor-texto');
  const caixa = $('#rapidas');
  if (!campo || !caixa || !estado.detalhe) return;
  const antes = campo.value.slice(0, campo.selectionStart);
  const m = /(^|\s)\/([\w-]*)$/.exec(antes);
  if (!m) return fecharRapidas();
  const busca = m[2].toLowerCase();
  const lista = estado.respostas.get(estado.detalhe.conversa.agente_id) || [];
  const comecam = lista.filter((r) => r.atalho.startsWith(busca));
  const contem = lista.filter((r) => !r.atalho.startsWith(busca) && (r.atalho.includes(busca) || r.texto.toLowerCase().includes(busca)));
  rapidas.itens = [...comecam, ...contem].slice(0, 8);
  rapidas.inicio = antes.length - busca.length - 1;
  rapidas.ativo = 0;
  rapidas.aberto = true;
  caixa.hidden = false;
  caixa.innerHTML = rapidas.itens.length
    ? rapidas.itens.map((r, i) => `<li role="option" id="rapida-${i}" data-i="${i}" aria-selected="${i === 0}"><b>/${esc(r.atalho)}</b><span>${esc(curto(r.texto))}</span></li>`).join('')
    : `<li class="rapidas-vazio">Nenhuma resposta rápida${busca ? ` com /${esc(busca)}` : ''}. <a href="#empresa">Criar na aba Empresa</a></li>`;
  campo.setAttribute('aria-activedescendant', rapidas.itens.length ? 'rapida-0' : '');
}

function moverRapida(passo) {
  rapidas.ativo = (rapidas.ativo + passo + rapidas.itens.length) % rapidas.itens.length;
  document.querySelectorAll('#rapidas li[data-i]').forEach((li) => li.setAttribute('aria-selected', String(Number(li.dataset.i) === rapidas.ativo)));
  $(`#rapida-${rapidas.ativo}`)?.scrollIntoView({ block: 'nearest' });
  $('#compor-texto')?.setAttribute('aria-activedescendant', `rapida-${rapidas.ativo}`);
}

// {nome}: primeiro nome do cliente (some se não souber). {atendente}: primeiro nome de quem está respondendo.
function preencherModelo(t) {
  const c = estado.detalhe.conversa;
  return t
    .replace(/\{nome\}/gi, c.contato_nome ? primeiroNome(c.contato_nome) : '')
    .replace(/\{atendente\}/gi, primeiroNome(estado.usuario?.nome))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ ([,.!?])/g, '$1');
}

function escolherRapida(i) {
  const r = rapidas.itens[i];
  const campo = $('#compor-texto');
  if (!r || !campo) return;
  const fim = campo.selectionStart;
  const texto = preencherModelo(r.texto);
  campo.value = campo.value.slice(0, rapidas.inicio) + texto + campo.value.slice(fim);
  const pos = rapidas.inicio + texto.length;
  campo.setSelectionRange(pos, pos);
  fecharRapidas();
  ajustarAltura(campo);
  campo.focus();
}

function fecharRapidas() {
  rapidas.aberto = false;
  rapidas.itens = [];
  const caixa = $('#rapidas');
  if (caixa) caixa.hidden = true;
  $('#compor-texto')?.removeAttribute('aria-activedescendant');
}

// ---------- Presença: quem está vendo ou digitando ----------
const presenca = { conversa: null, timer: null, digitandoAte: 0, ultimoEnvio: 0 };

function enviarPresenca(id, corpo, { keepalive = false } = {}) {
  if (estado.demo || !id || !estado.token) return;
  fetch(`${API}/api/conversas/${id}/presenca`, {
    method: 'POST',
    keepalive,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${estado.token}` },
    body: JSON.stringify(corpo),
  }).catch(() => {});
}

function entrarNaConversa(id) {
  if (presenca.conversa === id) return;
  sairDaConversa();
  presenca.conversa = id;
  presenca.digitandoAte = 0;
  enviarPresenca(id, { vendo: true });
  presenca.timer = setInterval(() => {
    if (!document.hidden) enviarPresenca(presenca.conversa, { vendo: true, digitando: Date.now() < presenca.digitandoAte });
  }, 20_000);
}

function sairDaConversa() {
  if (!presenca.conversa) return;
  clearInterval(presenca.timer);
  enviarPresenca(presenca.conversa, { vendo: false }, { keepalive: true });
  presenca.conversa = null;
}

function avisarDigitando() {
  if (!presenca.conversa) return;
  const agora = Date.now();
  const jaAvisado = agora < presenca.digitandoAte && agora - presenca.ultimoEnvio < 5_000;
  presenca.digitandoAte = agora + 6_000;
  if (jaAvisado) return;
  presenca.ultimoEnvio = agora;
  enviarPresenca(presenca.conversa, { vendo: true, digitando: true });
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && presenca.conversa) enviarPresenca(presenca.conversa, { vendo: true });
});
window.addEventListener('pagehide', sairDaConversa);

function desenharPresenca() {
  const el = $('#presenca');
  if (!el || !estado.detalhe) return;
  const outros = pessoasDe(estado.detalhe.conversa.id);
  const digitando = outros.filter((p) => p.digitando);
  el.hidden = !outros.length;
  el.classList.toggle('digitando', digitando.length > 0);
  el.textContent = digitando.length
    ? `${juntarNomes(digitando.map((p) => p.nome))} ${digitando.length > 1 ? 'estão' : 'está'} digitando uma resposta agora.`
    : outros.length
      ? `${juntarNomes(outros.map((p) => p.nome))} também ${outros.length > 1 ? 'estão' : 'está'} com esta conversa aberta.`
      : '';
}

// ---------- Painel lateral: dados do cliente e notas internas ----------
function rotuloSituacao(c, quem) {
  if (quem.aguardando) return quem.texto;
  if (c.situacao === 'esperando_equipe') return `Esperando a equipe desde ${dataHora(c.humano_em)}`;
  if (c.situacao === 'esperando_resposta') return `Esperando resposta. ${comQuem(c)}`;
  if (c.situacao === 'com_equipe') return comQuem(c);
  return `${c.agente_nome} atendendo`;
}

const htmlNotas = (notas) =>
  notas.length
    ? notas
        .map(
          (n) => `<li class="nota">
          <span class="nota-texto">${esc(n.texto)}</span>
          <span class="nota-rodape"><span>${esc(n.usuario_nome || 'Equipe')}, ${esc(dataHora(n.criado_em))}</span>${
            n.usuario_id === estado.usuario?.id || nodus() ? `<button type="button" class="nota-apagar" data-nota="${n.id}">Apagar</button>` : ''
          }</span>
        </li>`,
        )
        .join('')
    : '<li class="notas-vazio">Nenhuma nota ainda.</li>';

function desenharLado() {
  const lado = $('#lado');
  const d = estado.detalhe;
  if (!d) {
    lado.hidden = true;
    return;
  }
  const c = d.conversa;
  const chave = JSON.stringify([c.id, c.contato_nome, c.telefone, c.resumo, c.resumo_por, c.resumo_em, c.agente_ativo, c.situacao, c.com_quem, c.humano_em, c.pausado_em, c.janela.ate, atendimento(c, d.pausaHoras, d.humanAgentAprovado).texto, d.notas, c.lead_temperatura, c.lead_manual, c.lead_motivo, c.lead_orcamento, c.lead_interesse, c.lead_em, fichaDesatualizada(c)]);
  if (lado.dataset.chave === chave && !lado.hidden) return;
  const pausa = atendimento(c, d.pausaHoras, d.humanAgentAprovado);
  const mesma = lado.dataset.conversa === String(c.id);
  const guardado = mesma
    ? { nome: $('#lado-nome')?.value, telefone: $('#lado-telefone')?.value, resumo: $('#lado-resumo')?.value, nota: $('#nota-texto')?.value, foco: lado.contains(document.activeElement) ? document.activeElement.id : '' }
    : null;
  const sujo = mesma && estado.ladoSujo;
  if (!mesma) estado.ladoSujo = false;
  lado.hidden = false;
  lado.dataset.conversa = c.id;
  lado.dataset.chave = chave;
  const quando = c.resumo_em ? ` em ${dataHora(c.resumo_em)}` : '';
  const origem = c.resumo
    ? c.resumo_por === 'equipe'
      ? `Escrito pela equipe${quando}.`
      : `Escrito por ${c.agente_nome}${quando}.`
    : `Preenchido por ${c.agente_nome} quando passa o cliente para a equipe. A equipe também pode escrever.`;
  lado.innerHTML = `
    <header class="lado-topo"><h2>Cliente</h2><button type="button" class="botao botao-pequeno botao-fantasma" id="fechar-lado">Fechar</button></header>
    <section class="lado-bloco lead-card"${ROTULO_TEMP[c.lead_temperatura] ? ` data-lead="${c.lead_temperatura.toLowerCase()}"` : ''} aria-labelledby="titulo-lead">
      <h3 id="titulo-lead">Lead</h3>
      <div class="temp-seletor" role="group" aria-label="Temperatura do lead">
        ${Object.keys(ROTULO_TEMP)
          .map((t) => `<button type="button" class="temp-opcao temp-${t.toLowerCase()}" data-temp="${t}" aria-pressed="${c.lead_temperatura === t}">${ROTULO_TEMP[t]}</button>`)
          .join('')}
      </div>
      <p class="lead-origem${fichaDesatualizada(c) ? ' lead-antigo' : ''}"${fichaDesatualizada(c) ? ` title="Leitura automática em ${esc(dataHora(c.lead_em))}"` : ''}>${
        c.lead_manual
          ? `Ajustado pela equipe. <button type="button" class="link-botao" data-temp-auto>Voltar ao automático</button>`
          : fichaDesatualizada(c)
            ? `Ficha de ${esc(diaMes(c.lead_em))}. Há mensagens mais novas.`
            : c.lead_em
              ? `Leitura automática em ${esc(dataHora(c.lead_em))}.`
              : c.lead_temperatura
                ? 'De volta ao automático: a próxima leitura atualiza a temperatura.'
                : 'Ainda sem leitura automática. A equipe pode marcar com 1 clique.'
      }</p>
      ${c.lead_motivo ? `<p class="lead-motivo">${esc(c.lead_motivo)}</p>` : ''}
      <dl class="lado-fato">
        <dt>Renda ou orçamento</dt><dd>${esc(c.lead_orcamento || '—')}</dd>
        <dt>Procura</dt><dd>${esc(c.lead_interesse || '—')}</dd>
      </dl>
    </section>
    <form class="lado-bloco" id="form-contato">
      <h3>Dados</h3>
      <label for="lado-nome">Nome</label>
      <input id="lado-nome" class="campo" maxlength="120" value="${esc(c.contato_nome || '')}" placeholder="${esc(nomeDe(c))}" autocomplete="off">
      <label for="lado-telefone">Telefone</label>
      <input id="lado-telefone" class="campo" type="tel" maxlength="30" value="${esc(c.telefone || '')}" placeholder="Ainda não informado" autocomplete="off">
      ${c.telefone ? `<div class="tel-acoes"><button type="button" class="botao botao-pequeno botao-fantasma" data-copiar-tel>Copiar</button>${linkWhatsapp(c.telefone) ? `<a class="botao botao-pequeno botao-fantasma" href="${esc(linkWhatsapp(c.telefone))}" target="_blank" rel="noopener noreferrer">Abrir no WhatsApp</a>` : ''}</div>` : ''}
      <label for="lado-resumo">Resumo do interesse</label>
      <textarea id="lado-resumo" class="campo" rows="4" maxlength="1500" placeholder="O que procura, orçamento, prazo">${esc(c.resumo || '')}</textarea>
      <span class="lado-origem">${esc(origem)}</span>
      <div class="lado-salvar"><span></span><button type="submit" class="botao botao-pequeno botao-principal" id="salvar-contato" disabled>Salvar dados</button></div>
    </form>
    <section class="lado-bloco" aria-label="Atendimento">
      <h3>Atendimento</h3>
      <dl class="lado-fato">
        <dt>Situação</dt><dd>${esc(rotuloSituacao(c, pausa))}</dd>
        ${pausa.ate ? `<dt>Pausa de ${esc(c.agente_nome)}</dt><dd>Até ${esc(dataHora(pausa.ate))}</dd>` : ''}
        ${c.janela.ate ? `<dt>Prazo do ${c.canal === 'whatsapp' ? 'WhatsApp' : 'Messenger'}</dt><dd>${c.janela.ate > Date.now() ? 'Até' : 'Venceu em'} ${esc(dataHora(c.janela.ate))}</dd>` : ''}
        <dt>Canal</dt><dd>${esc(c.pagina_nome)} (${c.canal === 'whatsapp' ? 'WhatsApp' : 'Messenger'})</dd>
        <dt>Desde</dt><dd>${c.criado_em ? esc(dataHora(c.criado_em)) : '—'}</dd>
      </dl>
    </section>
    <section class="lado-bloco" aria-labelledby="titulo-notas">
      <h3 id="titulo-notas">Notas internas</h3>
      <p class="lado-origem">Só a equipe vê. Não vão para o cliente nem para ${esc(c.agente_nome)}.</p>
      <ol class="notas" id="notas">${htmlNotas(d.notas || [])}</ol>
      <form class="form-nota" id="form-nota">
        <textarea id="nota-texto" class="campo" rows="2" maxlength="2000" placeholder="Ex.: liguei, pediu retorno às 15h" aria-label="Nova nota interna"></textarea>
        <button type="submit" class="botao botao-pequeno">Adicionar nota</button>
      </form>
    </section>
    ${
      dono()
        ? `<section class="lado-bloco" aria-labelledby="titulo-dados-pessoais">
      <h3 id="titulo-dados-pessoais">Dados pessoais</h3>
      <p class="lado-origem">O contato pediu para apagar os dados dele? Isto apaga a conversa, as mensagens e as notas do painel, sem volta. A conversa continua na caixa de entrada da Meta.</p>
      <button type="button" class="botao botao-pequeno botao-perigo" data-apagar-contato>Apagar dados deste contato</button>
    </section>`
        : ''
    }`;
  if (guardado) {
    if (sujo) {
      $('#lado-nome').value = guardado.nome;
      $('#lado-telefone').value = guardado.telefone;
      $('#lado-resumo').value = guardado.resumo;
      $('#salvar-contato').disabled = false;
    }
    $('#nota-texto').value = guardado.nota || '';
    if (guardado.foco) $(`#${guardado.foco}`)?.focus({ preventScroll: true });
  }
}

// wa.me precisa do número com DDI. Número brasileiro sem DDI (10 ou 11 dígitos) ganha o 55.
function linkWhatsapp(telefone) {
  let n = String(telefone || '').replace(/\D/g, '');
  if (n.length === 10 || n.length === 11) n = `55${n}`;
  return n.length >= 12 && n.length <= 15 ? `https://wa.me/${n}` : '';
}

function alternarLado(abrir = !estado.ladoAberto) {
  estado.ladoAberto = abrir;
  $('#aba-conversas').classList.toggle('lado-aberto', abrir);
  $('#alternar-lado')?.setAttribute('aria-expanded', String(abrir));
  if (window.innerWidth >= 1280) gravarLocal('nodus_painel_lado', abrir ? '1' : '0');
}

$('#lado').addEventListener('click', async (e) => {
  const botao = e.target.closest('[data-apagar-contato]');
  if (!botao || !estado.detalhe) return;
  const c = estado.detalhe.conversa;
  if (!confirm(`Apagar todos os dados de ${nomeDe(c)}? A conversa, as mensagens e as notas saem do painel e não voltam.`)) return;
  await comBotao(botao, async () => {
    await api(`/api/conversas/${c.id}/apagar`, { metodo: 'POST' });
    aviso(`Dados de ${nomeDe(c)} apagados.`);
    estado.atual = null;
    estado.detalhe = null;
    location.hash = '#conversas';
    carregarConversas({ silencioso: true });
  });
});
$('#lado').addEventListener('input', (e) => {
  if (['lado-nome', 'lado-telefone', 'lado-resumo'].includes(e.target.id)) {
    estado.ladoSujo = true;
    $('#salvar-contato').disabled = false;
  }
});
$('#lado').addEventListener('keydown', (e) => {
  if (e.target.id === 'nota-texto' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    $('#form-nota').requestSubmit();
  }
});
$('#lado').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = estado.detalhe?.conversa.id;
  if (!id) return;
  if (e.target.id === 'form-contato') {
    await comBotao($('#salvar-contato'), async () => {
      const r = await api(`/api/conversas/${id}/contato`, {
        metodo: 'POST',
        corpo: { contato_nome: $('#lado-nome').value, telefone: $('#lado-telefone').value, resumo: $('#lado-resumo').value },
      });
      estado.ladoSujo = false;
      if (estado.detalhe?.conversa.id === id) estado.detalhe.conversa = { ...estado.detalhe.conversa, ...r.conversa };
      $('#lado').dataset.chave = '';
      desenharLado();
      aviso('Dados do cliente salvos.');
      carregarConversas({ silencioso: true });
    });
  }
  if (e.target.id === 'form-nota') {
    const campo = $('#nota-texto');
    if (!campo.value.trim()) return campo.focus();
    await comBotao($('#form-nota button'), async () => {
      const r = await api(`/api/conversas/${id}/notas`, { metodo: 'POST', corpo: { texto: campo.value } });
      campo.value = '';
      if (estado.detalhe?.conversa.id === id) estado.detalhe.notas = r.notas;
      desenharLado();
      atualizarBotaoLado();
    });
  }
});
$('#lado').addEventListener('click', async (e) => {
  if (e.target.id === 'fechar-lado') return alternarLado(false);
  const temp = e.target.closest('[data-temp], [data-temp-auto]');
  if (temp && estado.detalhe) {
    const id = estado.detalhe.conversa.id;
    const valor = temp.hasAttribute('data-temp-auto') ? null : temp.dataset.temp;
    if (valor && estado.detalhe.conversa.lead_temperatura === valor && estado.detalhe.conversa.lead_manual) return;
    await comBotao(temp, async () => {
      const r = await api(`/api/conversas/${id}/lead`, { metodo: 'POST', corpo: { temperatura: valor } });
      if (estado.detalhe?.conversa.id === id) estado.detalhe.conversa = { ...estado.detalhe.conversa, ...r.conversa };
      desenharLado();
      carregarConversas({ silencioso: true });
    });
    return;
  }
  if (e.target.closest('[data-copiar-tel]')) {
    const t = estado.detalhe?.conversa.telefone || '';
    try {
      await navigator.clipboard.writeText(t);
      aviso('Telefone copiado.');
    } catch {
      aviso(`Telefone: ${t}`);
    }
    return;
  }
  const b = e.target.closest('[data-nota]');
  if (!b || !confirm('Apagar esta nota?')) return;
  const id = estado.detalhe.conversa.id;
  await comBotao(b, async () => {
    const r = await api(`/api/conversas/${id}/notas/${b.dataset.nota}/apagar`, { metodo: 'POST' });
    if (estado.detalhe?.conversa.id === id) estado.detalhe.notas = r.notas;
    desenharLado();
    atualizarBotaoLado();
  });
});

function atualizarBotaoLado() {
  const b = $('#alternar-lado');
  if (!b || !estado.detalhe) return;
  const n = estado.detalhe.notas?.length || 0;
  b.innerHTML = `Dados do cliente${n ? `<b>${n} ${n === 1 ? 'nota' : 'notas'}</b>` : ''}`;
}

function ajustarAltura(t) {
  t.style.height = 'auto';
  t.style.height = `${Math.min(t.scrollHeight, 200)}px`;
}

async function enviarResposta(e) {
  e.preventDefault();
  const campo = $('#compor-texto');
  const conteudo = campo.value.trim();
  if (!conteudo) return;
  const id = estado.atual;
  await comBotao($('#compor button[type=submit]'), async () => {
    await api(`/api/conversas/${id}/responder`, { metodo: 'POST', corpo: { texto: conteudo } });
    campo.value = '';
    presenca.digitandoAte = 0;
    enviarPresenca(id, { vendo: true, digitando: false });
    await abrirConversa(id);
    carregarConversas();
  });
}

$('#conversa').addEventListener('click', async (e) => {
  if (e.target.id === 'mais-antigas') return carregarAntigas();
  if (e.target.closest('#alternar-lado')) return alternarLado();
  const b = e.target.closest('#trocar-quem');
  if (!b) return;
  const ativo = b.dataset.ativo === 'true';
  const nomeAgente = estado.detalhe.conversa.agente_nome;
  await comBotao(b, async () => {
    await api(`/api/conversas/${estado.atual}/agente`, { metodo: 'POST', corpo: { ativo } });
    aviso(ativo ? `${nomeAgente} voltou a responder esta conversa.` : `Você assumiu esta conversa. ${nomeAgente} não responde mais aqui.`);
    await abrirConversa(estado.atual, { manterRolagem: true });
    carregarConversas();
  });
});

// ---------- Eventos ----------
const RESUMO_24H = [['mensagem', 'Mensagens recebidas'], ['resposta', 'Respostas da IA'], ['visita', 'Visitas agendadas']];
estado.eventosAgente = '';
estado.eventosTipo = '';
estado.eventos_ultimo = null;

$('#eventos-agente').addEventListener('change', (e) => {
  estado.eventosAgente = e.target.value;
  carregarEventos();
});
$('#filtro-eventos').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tipo]');
  if (!b) return;
  estado.eventosTipo = b.dataset.tipo;
  document.querySelectorAll('#filtro-eventos .pilula').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  carregarEventos();
});
$('#mais-eventos').addEventListener('click', () => carregarEventos({ mais: true }));

// Para o cliente, um evento de erro mostra o que aconteceu e o que vem depois, sem o código técnico.
function textoDeErroParaCliente(texto) {
  const t = String(texto || '');
  const i = t.indexOf(': ');
  return i < 0 ? t : `${t.slice(0, i)}. ${mensagemDeErro(t.slice(i + 2), 'A Nodus já foi avisada.')}`;
}

function htmlEvento(e, diaAnterior) {
  const dia = new Date(e.criado_em).toDateString();
  const separador = dia !== diaAnterior ? `<li class="evento-dia">${esc(rotuloDia(e.criado_em))}</li>` : '';
  const link = e.conversa_id ? `<a href="#conversas/${e.conversa_id}">Abrir conversa</a>` : e.chamado_id ? `<a href="#chamados/${e.chamado_id}">Abrir chamado</a>` : '';
  const quem = e.agente_id ? identTexto({ numero: agente(e.agente_id)?.numero, cliente: e.cliente, nome: e.agente_nome }) : 'Sistema';
  const custo = e.custo_usd != null && estado.ultimoCambio ? `<span>Custo ${esc(brl(e.custo_usd * estado.ultimoCambio))}</span>` : '';
  return `${separador}<li class="evento ev-${esc(e.tipo)} nivel-${esc(e.nivel)}">
    <span class="evento-hora">${esc(hhmm(e.criado_em))}</span>
    <span class="evento-ponto" aria-hidden="true"></span>
    <div class="evento-corpo">
      <span class="evento-texto">${esc(e.tipo === 'erro' && !nodus() ? textoDeErroParaCliente(e.texto) : e.texto)}</span>
      <span class="evento-rodape">${estado.agentes.length > 1 || !e.agente_id ? `<span>${esc(quem)}</span>` : ''}${custo}${link}</span>
    </div>
  </li>`;
}

async function carregarEventos({ mais = false } = {}) {
  const select = $('#eventos-agente');
  select.hidden = estado.agentes.length < 2;
  opcoesDeAgente(select, estado.agentes, { todos: true, valor: estado.eventosAgente });
  const q = new URLSearchParams();
  if (estado.eventosAgente) q.set('agente_id', estado.eventosAgente);
  if (estado.eventosTipo) q.set('tipo', estado.eventosTipo);
  if (mais && estado.eventos_ultimo) q.set('antes', estado.eventos_ultimo.id);
  let r;
  try {
    r = await api(`/api/atividade?${q}`);
  } catch (e) {
    return aviso(e.message, { erro: true });
  }
  if (nodus() && !estado.ultimoCambio) {
    api('/api/custos').then((c) => (estado.ultimoCambio = c.cambio.dolar * (1 + c.cambio.iof))).catch(() => {});
  }
  const lista = $('#lista-eventos');
  let diaAnterior = mais && estado.eventos_ultimo ? new Date(estado.eventos_ultimo.criado_em).toDateString() : '';
  const html = r.itens
    .map((e) => {
      const h = htmlEvento(e, diaAnterior);
      diaAnterior = new Date(e.criado_em).toDateString();
      return h;
    })
    .join('');
  if (mais) lista.insertAdjacentHTML('beforeend', html);
  else lista.innerHTML = html || '<li class="vazio-bloco">Nenhum evento ainda. Assim que um cliente escrever ou o agente fizer alguma coisa, aparece aqui.</li>';
  if (r.itens.length) estado.eventos_ultimo = r.itens.at(-1);
  $('#mais-eventos').hidden = r.itens.length < 80;
  if (!mais) {
    $('#resumo-24h').innerHTML = RESUMO_24H.map(([tipo, nome]) => `<div class="numero-24h"><b>${inteiro(r.ultimas24h[tipo] || 0)}</b><span>${nome}</span></div>`).join('');
  }
}

// ---------- Chamados ----------
const NOMES_STATUS = { aberto: 'Aberto', andamento: 'Em andamento', resolvido: 'Resolvido' };
const selo = (status) => `<span class="selo selo-${status}">${NOMES_STATUS[status]}</span>`;

$('#filtro-chamados').addEventListener('click', (e) => {
  const b = e.target.closest('[data-status]');
  if (!b) return;
  estado.filtroChamados = b.dataset.status;
  document.querySelectorAll('#filtro-chamados .pilula').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  carregarChamados();
});

async function carregarChamados() {
  try {
    estado.chamados = await api(`/api/chamados?status=${estado.filtroChamados}`);
  } catch (e) {
    return aviso(e.message, { erro: true });
  }
  desenharListaChamados();
  atualizarContadorChamados();
}

async function atualizarContadorChamados() {
  const todos = estado.filtroChamados === 'todos' ? estado.chamados : await api('/api/chamados?status=todos').catch(() => []);
  const novos = todos.filter((c) => c.novo && c.id !== estado.chamadoAtual).length;
  $('#contador-chamados').hidden = !novos;
  $('#contador-chamados').textContent = String(novos);
  estado.chamadosNovos = novos;
}

function desenharListaChamados() {
  const lista = $('#lista-chamados');
  const variosAgentes = estado.agentes.length > 1;
  if (!estado.chamados.length) {
    const vazio = { abertos: 'Nenhum chamado em aberto.', resolvidos: 'Nenhum chamado resolvido ainda.', todos: 'Nenhum chamado ainda.' }[estado.filtroChamados];
    lista.innerHTML = `<li class="lista-vazia">${vazio} ${nodus() ? '' : 'Se o agente fizer algo errado ou você quiser mudar alguma coisa, abra um chamado.'}</li>`;
    return;
  }
  lista.innerHTML = estado.chamados
    .map(
      (c) => `<li><button type="button" class="item-conversa item-chamado${c.novo ? ' nao-lida' : ''}" data-id="${c.id}" aria-current="${c.id === estado.chamadoAtual}">
        ${variosAgentes ? ident(c) : ''}
        <span class="item-nome">${esc(c.assunto)}</span>
        <span class="item-hora">${esc(horaCurta(c.atualizado_em))}</span>
        <span class="item-previa">${esc(c.ultima_msg || '')}</span>
        <span class="item-lado">${c.novo ? '<span class="badge" aria-label="Novidade">1</span>' : ''}</span>
        <span class="item-pagina chamado-status">${selo(c.status)}${c.urgente ? '<span class="selo selo-urgente">Urgente</span>' : ''}<span>${esc(c.categoria_nome)}</span></span>
      </button></li>`,
    )
    .join('');
}

$('#lista-chamados').addEventListener('click', (e) => {
  const b = e.target.closest('.item-chamado');
  if (b) location.hash = `#chamados/${b.dataset.id}`;
});

async function abrirChamado(id) {
  estado.chamadoAtual = id;
  $('#aba-chamados').dataset.detalhe = 'sim';
  let dados;
  try {
    dados = await api(`/api/chamados/${id}`);
  } catch (e) {
    return aviso(e.message, { erro: true });
  }
  if (estado.chamadoAtual !== id) return;
  const mesmo = estado.chamadoDetalhe?.chamado.id === id;
  estado.chamadoDetalhe = dados;
  desenharChamado(mesmo);
  const item = estado.chamados.find((c) => c.id === id);
  if (item) item.novo = false;
  desenharListaChamados();
  atualizarContadorChamados();
}

function desenharChamado(mesmo) {
  const { chamado: c, mensagens } = estado.chamadoDetalhe;
  const area = $('#chamado');
  const rascunho = mesmo ? $('#chamado-resposta')?.value || '' : '';
  const souNodus = nodus();
  const controleStatus = souNodus
    ? `<select class="campo" id="chamado-novo-status" aria-label="Status do chamado">${Object.entries(NOMES_STATUS)
        .map(([v, n]) => `<option value="${v}" ${v === c.status ? 'selected' : ''}>${n}</option>`)
        .join('')}</select>`
    : c.status !== 'resolvido'
      ? '<button type="button" class="botao botao-pequeno" id="encerrar-chamado">Já foi resolvido</button>'
      : '';
  let diaAnterior = '';
  const corpo = mensagens
    .map((m) => {
      const dia = new Date(m.criado_em).toDateString();
      const separador = dia !== diaAnterior ? `<li class="dia">${esc(rotuloDia(m.criado_em))}</li>` : '';
      diaAnterior = dia;
      const meu = (m.lado === 'nodus') === souNodus;
      // Quem está logado fica à direita; o outro lado, à esquerda.
      const classe = meu ? 'msg-voce' : m.lado === 'nodus' ? 'msg-cliente msg-equipe-nodus' : 'msg-cliente';
      const quem = m.lado === 'nodus' ? `${m.usuario_nome || 'Equipe'} (Nodus)` : m.usuario_nome || 'Cliente';
      return `${separador}<li class="msg ${classe}"><span class="msg-autor">${esc(quem)}</span><div class="msg-balao">${esc(m.texto)}</div><span class="msg-hora">${esc(hhmm(m.criado_em))}</span></li>`;
    })
    .join('');
  area.innerHTML = `
    <header class="conversa-topo">
      <div>
        <a class="botao botao-fantasma botao-pequeno voltar" href="#chamados">Voltar para chamados</a>
        ${ident(c)}
        <h2 class="contato">${esc(c.assunto)}</h2>
        <div class="contato-detalhes chamado-status">
          ${selo(c.status)}${c.urgente ? '<span class="selo selo-urgente">Urgente</span>' : ''}
          <span class="etiqueta">${esc(c.categoria_nome)}</span>
          <span class="chamado-quando">Aberto por ${esc(c.autor_nome || 'alguém que saiu')} em ${esc(dataHora(c.criado_em))}</span>
        </div>
      </div>
      <div class="chamado-status">${controleStatus}</div>
    </header>
    <ol class="mensagens">${corpo}</ol>
    <form class="compor" id="compor-chamado">
      <textarea id="chamado-resposta" class="campo" rows="1" placeholder="${c.status === 'resolvido' && !souNodus ? 'Escreva aqui para reabrir o chamado' : 'Escreva uma mensagem'}" aria-label="Mensagem do chamado" maxlength="5000"></textarea>
      <button type="submit" class="botao botao-principal">Enviar</button>
      <p class="compor-dica">${souNodus ? 'O cliente vê a sua resposta no painel dele.' : 'A equipe Nodus recebe o aviso na hora.'}</p>
    </form>`;
  const lista = $('.mensagens', area);
  lista.scrollTop = lista.scrollHeight;
  const campo = $('#chamado-resposta');
  campo.value = rascunho;
  ajustarAltura(campo);
  campo.addEventListener('input', () => ajustarAltura(campo));
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $('#compor-chamado').requestSubmit();
    }
  });
  $('#compor-chamado').addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = campo.value.trim();
    if (!t) return;
    await comBotao($('#compor-chamado button'), async () => {
      await api(`/api/chamados/${c.id}/mensagens`, { metodo: 'POST', corpo: { texto: t } });
      campo.value = '';
      await abrirChamado(c.id);
      carregarChamados();
    });
  });
  $('#chamado-novo-status')?.addEventListener('change', async (e) => {
    await comBotao(e.target, async () => {
      await api(`/api/chamados/${c.id}/status`, { metodo: 'POST', corpo: { status: e.target.value } });
      aviso(`Chamado marcado como ${NOMES_STATUS[e.target.value].toLowerCase()}.`);
      await abrirChamado(c.id);
      carregarChamados();
    });
  });
  $('#encerrar-chamado')?.addEventListener('click', async (e) => {
    await comBotao(e.currentTarget, async () => {
      await api(`/api/chamados/${c.id}/status`, { metodo: 'POST', corpo: { status: 'resolvido' } });
      aviso('Chamado encerrado. Se voltar a acontecer, é só escrever nele.');
      await abrirChamado(c.id);
      carregarChamados();
    });
  });
}

$('#novo-chamado').addEventListener('click', () => {
  const f = $('#form-chamado');
  f.reset();
  $('#chamado-erro').textContent = '';
  const select = $('#chamado-agente');
  opcoesDeAgente(select, estado.agentes, { valor: estado.agentes[0]?.id || '' });
  select.hidden = $('#chamado-agente-rotulo').hidden = estado.agentes.length < 2;
  $('#dialogo-chamado').showModal();
});

$('#form-chamado').addEventListener('submit', async (e) => {
  e.preventDefault();
  await comBotao(e.submitter, async () => {
    try {
      const c = await api('/api/chamados', {
        metodo: 'POST',
        corpo: {
          agente_id: $('#chamado-agente').value || estado.agentes[0]?.id,
          categoria: $('#chamado-categoria').value,
          assunto: $('#chamado-assunto').value,
          texto: $('#chamado-texto').value,
          urgente: $('#chamado-urgente').checked,
        },
      });
      $('#dialogo-chamado').close();
      aviso(nodus() ? 'Chamado aberto.' : 'Chamado aberto. A equipe Nodus já foi avisada.');
      estado.filtroChamados = 'abertos';
      document.querySelectorAll('#filtro-chamados .pilula').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.status === 'abertos')));
      location.hash = `#chamados/${c.id}`;
    } catch (err) {
      $('#chamado-erro').textContent = err.message;
    }
  });
});

// ---------- Posts ----------
const NOMES_DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
function textoDias(dias) {
  const d = [...dias].sort().join();
  if (d === '0,1,2,3,4,5') return 'de domingo a sexta';
  if (d === '1,2,3,4,5') return 'de segunda a sexta';
  if (d === '0,1,2,3,4,5,6') return 'todos os dias';
  return `em ${[...dias].sort().map((x) => NOMES_DIAS[x]).join(', ')}`;
}
const nomeDoFuso = (fuso) => ({ 'America/Cuiaba': 'Cuiabá', 'America/Sao_Paulo': 'Brasília' })[fuso] || fuso;

function agentesComPosts() {
  return estado.agentes.filter((a) => a.temPaginas);
}

async function carregarPosts() {
  const lista = agentesComPosts();
  if (!lista.find((a) => a.id === estado.postsAgente)) estado.postsAgente = lista[0]?.id;
  const a = agente(estado.postsAgente);
  if (!a) return;
  const select = $('#posts-agente');
  select.hidden = lista.length < 2;
  opcoesDeAgente(select, lista, { valor: a.id });
  const paginas = a.canais.filter((c) => c.tipo === 'messenger');
  if (!paginas.find((c) => c.id === estado.postsPagina)) estado.postsPagina = paginas[0]?.id;
  $('#posts-paginas').innerHTML = paginas
    .map((p) => `<button type="button" class="pilula" data-pagina="${esc(p.id)}" aria-pressed="${p.id === estado.postsPagina}">${esc(p.nome)}</button>`)
    .join('');
  const automaticos = a.temPosts;
  $('#bloco-fila').hidden = !automaticos;
  $('#posts-grade').classList.toggle('so-pagina', !automaticos);
  $('#posts-ativos').closest('.interruptor').hidden = !automaticos;
  carregarPostagens();
  if (!automaticos) {
    $('#posts-regra').textContent = `${identTexto(a)}: postagens que estão nas Páginas do Facebook deste cliente.`;
    carregarFalhas();
    return;
  }
  try {
    const [ajustes] = await Promise.all([api(`/api/ajustes?agente_id=${a.id}`), carregarCatalogo(), carregarFila(), carregarFalhas()]);
    $('#posts-ativos').checked = ajustes.posts_ativos;
    const sabado = ajustes.semSabado ? ' Sábado não sai post, e na sexta só até as 17h.' : '';
    $('#posts-regra').textContent = ajustes.posts_ativos
      ? `${identTexto(a)}: sai um post por dia em cada Página às ${ajustes.horario} (horário de ${nomeDoFuso(ajustes.fuso)}), ${textoDias(ajustes.dias)}.${sabado}`
      : `${identTexto(a)}: os posts automáticos estão desligados. Dá para gerar uma prévia e publicar na mão.`;
  } catch (e) {
    aviso(e.message, { erro: true });
  }
}

$('#posts-agente').addEventListener('change', (e) => {
  estado.postsAgente = e.target.value;
  estado.postsPagina = null;
  carregarPosts();
});
$('#posts-paginas').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pagina]');
  if (!b) return;
  estado.postsPagina = b.dataset.pagina;
  carregarPosts();
});

$('#posts-ativos').addEventListener('change', async (e) => {
  try {
    await api('/api/ajustes', { metodo: 'POST', corpo: { agente_id: estado.postsAgente, posts_ativos: e.target.checked } });
    aviso(e.target.checked ? 'Posts automáticos ligados.' : 'Posts automáticos desligados.');
    carregarPosts();
  } catch (err) {
    e.target.checked = !e.target.checked;
    aviso(err.message, { erro: true });
  }
});

async function carregarCatalogo() {
  const c = await api(`/api/catalogo?agente_id=${estado.postsAgente}`);
  const el = $('#catalogo-status');
  $('#atualizar-catalogo').disabled = c.rodando;
  if (c.rodando) el.textContent = c.total_site ? `Lendo o site: ${c.feitos} de ${c.total_site} imóveis.` : 'Lendo o site da imobiliária.';
  else if (c.erro) el.textContent = nodus() ? `A última leitura do site falhou: ${c.erro}` : 'A última leitura do site não deu certo. O painel tenta de novo sozinho.';
  else if (c.total) el.textContent = `${inteiro(c.ativos)} imóveis à venda no catálogo, lido em ${dataHora(c.atualizado_em)}. Atualiza sozinho todo dia, às 6h.`;
  else el.textContent = 'O catálogo ainda está vazio. Clique em Atualizar catálogo para ler o site.';
}

$('#atualizar-catalogo').addEventListener('click', async (e) => {
  await comBotao(e.currentTarget, async () => {
    await api('/api/catalogo/atualizar', { metodo: 'POST', corpo: { agente_id: estado.postsAgente } });
    aviso('Lendo o site da imobiliária. Leva alguns minutos.');
    await carregarCatalogo();
  });
});

async function carregarFila() {
  const el = $('#fila');
  if (!estado.postsPagina) {
    el.innerHTML = '<li class="vazio-bloco">Este agente não tem Página do Facebook para postar.</li>';
    return;
  }
  const fila = await api(`/api/posts/fila?agente_id=${estado.postsAgente}&pagina_id=${encodeURIComponent(estado.postsPagina)}`);
  if (!fila.length) {
    el.innerHTML = '<li class="vazio-bloco">Nenhum imóvel pronto para post agora. Atualize o catálogo ou espere a semana virar.</li>';
    return;
  }
  el.innerHTML = fila
    .map(
      (i, n) => `<li class="imovel${n === 0 ? ' proximo' : ''}">
        <span class="imovel-pos" aria-label="Posição ${n + 1} na fila">${n + 1}</span>
        ${i.foto ? `<img class="imovel-foto" src="${esc(urlSegura(i.foto))}" alt="" loading="lazy">` : '<span class="imovel-foto"></span>'}
        <div class="imovel-info">
          <span class="imovel-titulo"><a href="${esc(urlSegura(i.url))}" target="_blank" rel="noopener">${esc(i.titulo || `${i.tipo || 'Imóvel'} ref. ${i.ref}`)}</a></span>
          <span class="imovel-linha"><span class="preco">${esc(precoCurto(i.preco))}</span>${i.preco_anterior && i.preco_anterior > i.preco ? `<span class="preco-antigo">${esc(precoCurto(i.preco_anterior))}</span>` : ''}  ${esc([i.bairro, i.quartos ? `${i.quartos} quartos` : '', i.area ? `${i.area} m²` : ''].filter(Boolean).join(', '))}</span>
          <span class="motivos">${i.motivos.map((m) => `<span class="motivo">${esc(m)}</span>`).join('')}</span>
          <span class="imovel-acoes">
            <button type="button" class="botao botao-pequeno" data-acao="previa" data-ref="${esc(i.ref)}">${n === 0 ? 'Ver prévia do próximo post' : 'Ver prévia'}</button>
            <button type="button" class="botao botao-pequeno botao-fantasma" data-acao="prioridade" data-valor="${i.prioridade === 1 ? 0 : 1}" data-ref="${esc(i.ref)}">${i.prioridade === 1 ? 'Tirar prioridade' : 'Priorizar'}</button>
            <button type="button" class="botao botao-pequeno botao-fantasma" data-acao="prioridade" data-valor="-1" data-ref="${esc(i.ref)}">Pular este imóvel</button>
            <span class="pontos">${i.pontos} pontos</span>
          </span>
        </div>
      </li>`,
    )
    .join('');
}

async function definirPrioridade(ref, valor) {
  await api('/api/imoveis/prioridade', { metodo: 'POST', corpo: { agente_id: estado.postsAgente, ref, valor } });
  await carregarFila();
}

$('#fila').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-acao]');
  if (!b) return;
  const ref = b.dataset.ref;
  if (b.dataset.acao === 'previa') return abrirPrevia(ref);
  const valor = Number(b.dataset.valor);
  await comBotao(b, async () => {
    await definirPrioridade(ref, valor);
    if (valor === -1) aviso(`O imóvel ref. ${ref} saiu da fila.`, { acao: { rotulo: 'Desfazer', fn: () => definirPrioridade(ref, 0).catch((err) => aviso(err.message, { erro: true })) } });
    else if (valor === 1) aviso(`O imóvel ref. ${ref} foi para o topo da fila.`);
  });
});

async function carregarPostagens({ atualizar = false } = {}) {
  const el = $('#postagens');
  const status = $('#postagens-status');
  if (!estado.postsPagina) {
    el.innerHTML = '';
    status.textContent = 'Este cliente não tem Página do Facebook.';
    return;
  }
  status.textContent = 'Buscando as postagens na Página...';
  let lista;
  try {
    lista = await api(`/api/posts/pagina?agente_id=${estado.postsAgente}&pagina_id=${encodeURIComponent(estado.postsPagina)}${atualizar ? '&atualizar=1' : ''}`);
  } catch (e) {
    el.innerHTML = '';
    status.textContent = mensagemDeErro(e.message, 'Não deu para ler a Página agora. Tente de novo em alguns minutos.');
    // O texto técnico da Meta só chega para a equipe Nodus (o servidor não manda para o cliente), e fica fechado.
    const detalhe = e.detalhe || (status.textContent !== e.message ? e.message : '');
    if (nodus() && detalhe) status.insertAdjacentHTML('beforeend', `<details class="detalhe-tecnico"><summary>Ver detalhe</summary><p>${esc(detalhe)}</p></details>`);
    return;
  }
  const semNumeros = lista.some((p) => p.reacoes == null);
  status.textContent = !lista.length
    ? ''
    : semNumeros
      ? `As ${lista.length} postagens mais recentes que o agente fez nesta Página.`
      : `As ${lista.length} postagens mais recentes da Página, com curtidas, comentários e compartilhamentos.`;
  el.innerHTML = lista.length
    ? lista
        .map(
          (p) => `<li class="postagem">
        ${p.foto ? `<img class="postagem-foto" src="${esc(urlSegura(p.foto))}" alt="" loading="lazy">` : '<span class="postagem-foto"></span>'}
        <div class="postagem-corpo">
          <span class="chamado-status"><span class="pequeno mudo">${esc(dataHora(p.criado_em))}</span>${p.do_painel ? '<span class="selo selo-painel">Postado pelo agente</span>' : ''}</span>
          <span class="postagem-texto">${esc(p.texto || 'Post sem texto')}</span>
          <span class="postagem-numeros">${p.reacoes == null ? '' : `<span>${inteiro(p.reacoes)} reações</span><span>${inteiro(p.comentarios)} comentários</span><span>${inteiro(p.compartilhamentos)} compartilhamentos</span>`}${p.link ? `<a href="${esc(urlSegura(p.link))}" target="_blank" rel="noopener">Ver no Facebook</a>` : ''}</span>
        </div>
      </li>`,
        )
        .join('')
    : '<li class="vazio-bloco">Nenhuma postagem nesta Página ainda.</li>';
  desenharLigarPagina();
}

// Página sem token: o dono cola o token dela aqui. Ele vai para o servidor e não volta para a tela.
function desenharLigarPagina() {
  const el = $('#ligar-pagina');
  const a = agente(estado.postsAgente);
  const canal = a?.canais.find((c) => c.id === estado.postsPagina);
  if (estado.demo || !canal || canal.temToken !== false) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  el.hidden = false;
  el.innerHTML = estado.usuario.dono
    ? `<p class="pequeno">Ligue a ${esc(canal.nome)} ao painel para ver curtidas e comentários e responder as conversas por aqui. Cole o token dela (começa com EA).</p>
      <form class="ligar-linha" id="form-ligar-pagina">
        <input type="password" class="campo" id="token-pagina" autocomplete="off" spellcheck="false" placeholder="Token da ${esc(canal.nome)}" aria-label="Token da ${esc(canal.nome)}" required>
        <button type="submit" class="botao botao-principal">Ligar Página</button>
      </form>`
    : `<p class="pequeno mudo">Curtidas e comentários aparecem quando um dono da Nodus ligar a ${esc(canal.nome)} ao painel.</p>`;
  $('#form-ligar-pagina')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const campo = $('#token-pagina');
    await comBotao(e.submitter || $('#form-ligar-pagina button'), async () => {
      const r = await api('/api/canais/token', { metodo: 'POST', corpo: { pagina_id: canal.id, token: campo.value.trim() } });
      campo.value = '';
      await recarregarAgentes();
      aviso(`Página "${r.nome}" ligada ao painel.`);
      await carregarPostagens({ atualizar: true });
    });
  });
}

async function carregarFalhas() {
  const lista = await api(`/api/posts?agente_id=${estado.postsAgente}`).catch(() => []);
  const falhas = lista.filter((p) => p.status === 'erro').slice(0, 5);
  $('#falhas-posts').innerHTML = falhas.length
    ? `<h3 class="subtitulo">Posts que não saíram</h3><ol class="publicados">${falhas
        .map((p) => `<li class="post-item"><span class="linha1"><span>${esc(dataHora(p.criado_em))}</span><span>${esc(p.pagina_nome)}</span></span><span class="titulo">${esc(p.titulo || `Imóvel ref. ${p.ref}`)}</span><span class="post-erro">${esc(p.erro)}</span></li>`)
        .join('')}</ol>`
    : '';
}

$('#atualizar-postagens').addEventListener('click', (e) => comBotao(e.currentTarget, () => carregarPostagens({ atualizar: true })));

const previa = { ref: null };
async function abrirPrevia(ref) {
  const dialogo = $('#previa');
  previa.ref = ref;
  $('#previa-sub').textContent = 'Escrevendo o texto com o Claude...';
  $('#previa-sub').className = 'mudo pequeno';
  $('#previa-fotos').innerHTML = '';
  $('#previa-texto').value = '';
  $('#previa-publicar').disabled = true;
  $('#previa-outra').disabled = true;
  if (!dialogo.open) dialogo.showModal();
  try {
    const r = await api('/api/posts/previa', { metodo: 'POST', corpo: { agente_id: estado.postsAgente, pagina_id: estado.postsPagina, ref } });
    previa.ref = r.ref;
    $('#previa-sub').textContent = `${r.titulo || `Imóvel ref. ${r.ref}`}. Vai para a Página ${r.pagina}.`;
    $('#previa-fotos').innerHTML = r.fotos.map((f) => `<img src="${esc(urlSegura(f))}" alt="">`).join('');
    $('#previa-texto').value = r.texto;
    $('#previa-publicar').textContent = `Publicar agora em ${r.pagina}`;
    $('#previa-publicar').disabled = false;
  } catch (e) {
    $('#previa-sub').textContent = e.message;
    $('#previa-sub').className = 'erro pequeno';
  } finally {
    $('#previa-outra').disabled = false;
  }
}
$('#previa-outra').addEventListener('click', () => abrirPrevia(previa.ref));
$('#previa-publicar').addEventListener('click', async (e) => {
  const texto = $('#previa-texto').value.trim();
  if (!texto) return aviso('O texto do post está vazio.', { erro: true });
  await comBotao(e.currentTarget, async () => {
    await api('/api/posts/publicar', { metodo: 'POST', corpo: { agente_id: estado.postsAgente, pagina_id: estado.postsPagina, ref: previa.ref, texto } });
    $('#previa').close();
    aviso('Post publicado.');
    carregarPosts();
  });
});

// ---------- Custos ----------
function mesAtualTexto() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
$('#mes').addEventListener('change', () => carregarCustos(estado.custosEmpresa));
$('#custos-agente').addEventListener('change', (e) => {
  estado.custosAgente = e.target.value;
  carregarCustos(estado.custosEmpresa);
});

// Custos seguem a Visão geral: no topo, um cartão por empresa; clicar abre os custos só daquela empresa.
async function carregarCustos(empresaId = '') {
  const outraTela = empresaId !== estado.custosEmpresa;
  if (outraTela) {
    estado.custosEmpresa = empresaId;
    estado.custosAgente = '';
  }
  const campo = $('#mes');
  if (!campo.value) campo.value = mesAtualTexto();
  const daEmpresa = empresaId ? (estado.todosAgentes || estado.agentes).filter((a) => a.empresa_id === empresaId) : [];
  const select = $('#custos-agente');
  select.hidden = daEmpresa.length < 2;
  if (!select.hidden) opcoesDeAgente(select, daEmpresa, { todos: true, valor: estado.custosAgente });
  const q = new URLSearchParams({ mes: campo.value });
  if (empresaId) q.set('empresa_id', empresaId);
  if (empresaId && estado.custosAgente) q.set('agente_id', estado.custosAgente);
  let r;
  try {
    r = await api(`/api/custos?${q}`);
  } catch (e) {
    aviso(e.message, { erro: true });
    if (empresaId) location.hash = '#custos';
    return;
  }
  if (estado.aba !== 'custos' || estado.custosEmpresa !== empresaId) return;
  const pct = (n) => `${(n * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
  estado.ultimoCambio = r.cambio.dolar * (1 + r.cambio.iof);
  const emp = r.empresa || null;
  $('#custos-voltar').hidden = !emp;
  $('#custos-h1').textContent = emp ? emp.nome : 'Custos';
  const selo = $('#custos-selo');
  selo.hidden = !emp;
  selo.innerHTML = emp ? htmlSelo(emp) : '';
  if (emp) pintarLogos(selo, [emp]);
  $('#custos-sub').innerHTML = emp
    ? `${daEmpresa.length || r.agentes.length} ${(daEmpresa.length || r.agentes.length) === 1 ? 'agente' : 'agentes'}. Só os donos veem estes números.${dono() ? ` <a href="#e/${esc(emp.id)}/conversas">Abrir o painel da empresa</a>` : ''}`
    : 'Quanto cada empresa paga, quanto a IA gastou e quanto sobra. Clique numa empresa para ver os custos dela.';
  estado.tituloDaTela = emp ? `Custos de ${emp.nome}` : 'Custos';
  atualizarTitulo();
  $('#bloco-por-empresa').hidden = Boolean(emp);
  if (!emp) desenharCustosPorEmpresa(r);
  $('#cotacao').innerHTML = `
    <span>Dólar a ${brl(r.cambio.dolar)} + IOF de ${pct(r.cambio.iof)}${r.cambio.em ? ` (${esc(r.cambio.fonte)}, ${esc(dataHora(r.cambio.em))})` : ', valor fixo, ainda sem atualização automática'}.</span>
    <span>${
      r.real
        ? `Valor cobrado pela Anthropic atualizado em ${esc(dataHora(r.real.atualizadoEm))}.`
        : r.realLigado
          ? r.realErro
            ? `Anthropic: ${esc(r.realErro)}`
            : 'O valor cobrado pela Anthropic é um só: cada empresa entra com a parte dela, pelo uso.'
          : 'Gasto com IA estimado pelo painel. Para usar o valor cobrado pela Anthropic, <button type="button" class="link-botao" id="ligar-em-conta">ligue em Conta</button>.'
    }</span>
    <button type="button" class="link-botao" id="atualizar-custos">Atualizar agora</button>`;
  $('#ligar-em-conta')?.addEventListener('click', () => {
    $('#abrir-conta').click();
    $('#conta-anthropic').open = true;
  });
  $('#atualizar-custos').addEventListener('click', (e) =>
    comBotao(e.currentTarget, async () => {
      await api('/api/custos/atualizar', { metodo: 'POST' });
      await carregarCustos(estado.custosEmpresa);
      aviso('Dólar e custo da Claude atualizados.');
    }),
  );
  const a = r.assinatura;
  const umAgente = r.agentes.length === 1;
  const quem = estado.custosAgente && umAgente ? r.agentes[0].nome : emp ? emp.nome : 'Nodus';
  const linha = (rotulo, valor, menos = true) => `<div class="conta-linha${menos ? ' menos' : ''}"><dt>${rotulo}</dt><dd>${brl(valor)}</dd></div>`;
  const ia = `(${r.mesEmAndamento ? 'projeção do mês, ' : ''}${FONTE_DA_IA[r.ia.fonteDaProjecao] || FONTE_DA_IA.estimado})`;
  // A situação é a do mês escolhido. Em implantação ou arquivada, a empresa não tem sobra, e o gasto dela é da Nodus.
  const nenhumaAtiva = !emp && r.porAgente.length > 0 && r.porAgente.every((x) => ['implantacao', 'arquivada'].includes(x.situacao));
  const semSobra = {
    implantacao: 'Em implantação: não paga VPS e só entra na conta a partir do mês em que ficar Ativa.',
    arquivada: 'Arquivada: fora da sobra a partir do mês em que foi arquivada. Os meses anteriores não mudam.',
  };
  const linhas =
    a.sobra == null
      ? [
          ...(emp?.status === 'implantacao' ? [linha('Mensalidade, quando a empresa ficar Ativa', r.agentes.reduce((n, x) => n + x.assinatura, 0), false)] : []),
          ...(r.porAgente.length ? [linha(`Claude API, por conta da Nodus ${ia}`, a.implantacao + a.arquivadas)] : []),
        ]
      : [
          linha(emp ? (umAgente ? 'Assinatura' : 'Assinaturas') : 'Assinaturas das empresas ativas', a.valor, false),
          linha('Taxa do Mercado Pago', a.taxaCobranca),
          linha(emp ? 'Parte da VPS' : 'VPS', a.vps),
          linha(`Claude API ${ia}`, a.ia),
          ...(r.porAgente.some((x) => x.situacao === 'implantacao') ? [linha('Claude API das empresas em implantação', a.implantacao)] : []),
          ...(a.arquivadas > 0 ? [linha('Claude API das empresas arquivadas', a.arquivadas)] : []),
        ];
  const nota =
    a.sobra == null
      ? semSobra[emp?.status] || (emp ? 'Esta empresa ainda não estava no painel neste mês.' : 'Nenhuma empresa estava no painel neste mês.')
      : `${nenhumaAtiva ? 'Nenhuma empresa ativa: a VPS inteira é custo da Nodus. ' : ''}${r.mesEmAndamento ? 'Previsão no ritmo de gasto dos dias que já passaram. ' : ''}Sem impostos nem o tempo da equipe.`;
  $('#conta').innerHTML = `
    <div class="sobra">
      <h2>Sobra ${emp || estado.custosAgente ? `de ${esc(quem)}` : 'da Nodus'} ${r.mesEmAndamento ? 'neste mês' : 'no mês'}</h2>
      <p class="sobra-valor${a.sobra == null ? ' mudo' : a.sobra < 0 ? ' negativo' : ''}">${brl(a.sobra)}</p>
      <p class="sobra-nota">${nota}</p>
    </div>
    <dl class="conta-linhas">${linhas.join('')}</dl>`;
  $('#indicadores').innerHTML = [
    ...(r.real ? [[brl(r.real.reais), `Cobrado pela Anthropic até ontem (US$ ${r.real.usd.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`]] : []),
    [brl(r.ia.total), r.real ? 'Estimado pelo painel até agora' : 'Gasto com IA até agora (estimado)'],
    [brl(r.ia.conversas), 'IA nas conversas'],
    [brl(r.ia.posts), 'IA nos posts'],
    [brl(r.conversas.custoMedio), `Custo médio por conversa (${inteiro(r.conversas.quantidade)} no mês)`],
    [brl(r.posts.custoMedio), `Custo médio por post (${inteiro(r.posts.publicados)} no mês)`],
  ]
    .map(([v, rot]) => `<div class="indicador"><span class="indicador-valor">${esc(v)}</span><span class="indicador-rotulo">${esc(rot)}</span></div>`)
    .join('');
  // No topo, a divisão é por empresa (os cartões); dentro de uma empresa com mais de um agente, por agente.
  $('#bloco-por-agente').hidden = !emp || r.porAgente.length < 2;
  $('#por-agente').innerHTML = `<thead><tr><th>Agente</th><th>Conversas</th><th>Posts</th><th>IA no mês</th><th>Assinatura</th><th>Sobra</th></tr></thead><tbody>${r.porAgente
    .map((x) => `<tr><td>${esc(x.nome)}</td><td>${inteiro(x.conversas)}</td><td>${inteiro(x.posts)}</td><td>${brl(x.ia)}</td><td>${brl(x.assinatura)}</td><td>${brl(x.sobra)}</td></tr>`)
    .join('')}</tbody>`;
  $('#por-modelo').innerHTML = r.porModelo.length
    ? `<thead><tr><th>Modelo</th><th>Chamadas</th><th>Entrada</th><th>Cache lido</th><th>Saída</th><th>Custo</th></tr></thead><tbody>${r.porModelo
        .map((m) => `<tr><td>${esc(m.modelo)}</td><td>${inteiro(m.chamadas)}</td><td>${inteiro(m.entrada)}</td><td>${inteiro(m.cache_leitura)}</td><td>${inteiro(m.saida)}</td><td>${brl(m.reais)}</td></tr>`)
        .join('')}</tbody>`
    : '<tbody><tr><td class="mudo">Nenhuma chamada registrada neste mês.</td></tr></tbody>';
  estado.custosPorDia = r.porDia;
  if (outraTela || estado.custosMes !== r.mes) estado.mesInteiro = false;
  estado.custosMes = r.mes;
  desenharPorDia();
  // Veio de um cartão lá embaixo: a sobra da empresa tem que aparecer sem rolar.
  if (outraTela) $('#aba-custos').scrollTop = 0;
}

// Os 7 dias mais recentes; o resto do mês abre no botão.
const DIAS_A_MOSTRA = 7;
function desenharPorDia() {
  const dias = estado.custosPorDia || [];
  $('#por-dia').innerHTML = dias.length
    ? `<thead><tr><th>Dia</th><th>Conversas</th><th>Chamadas de post</th><th>Custo</th></tr></thead><tbody>${(estado.mesInteiro ? dias : dias.slice(0, DIAS_A_MOSTRA))
        .map((d) => `<tr><td>${esc(d.dia.split('-').reverse().slice(0, 2).join('/'))}</td><td>${inteiro(d.conversas)}</td><td>${inteiro(d.chamadasPost)}</td><td>${brl(d.reais)}</td></tr>`)
        .join('')}</tbody>`
    : '<tbody><tr><td class="mudo">Sem dados neste mês.</td></tr></tbody>';
  const botao = $('#ver-mes');
  botao.hidden = dias.length <= DIAS_A_MOSTRA;
  botao.textContent = estado.mesInteiro ? 'Ver só os últimos 7 dias' : 'Ver o mês inteiro';
  botao.setAttribute('aria-expanded', String(Boolean(estado.mesInteiro)));
}
$('#ver-mes').addEventListener('click', () => {
  estado.mesInteiro = !estado.mesInteiro;
  desenharPorDia();
});

const FONTE_DA_IA = { real: 'valor real da Anthropic', rateio: 'valor real, dividido pelo uso', estimado: 'estimado pelo painel' };

function desenharCustosPorEmpresa(r) {
  const grade = $('#custos-empresas');
  const lista = r.porEmpresa || [];
  if (!lista.length) {
    grade.innerHTML = '<p class="vazio-empresas">Nenhuma empresa com agente ainda. Cadastre em Visão geral, Nova empresa.</p>';
    return;
  }
  const sobraRotulo = r.mesEmAndamento ? 'sobra prevista' : 'sobrou';
  grade.innerHTML = lista
    .map((e) => {
      const tag = e.id ? 'a' : 'div';
      const destino = e.id ? ` href="#custos/${esc(e.id)}"` : '';
      const situacao = e.status !== 'ativa' ? `<span class="cartao-marcas"><span class="marca-situacao" data-situacao="${esc(e.status)}">${esc(SITUACOES[e.status] || e.status)}</span></span>` : '';
      return `<${tag} class="cartao-empresa cartao-custo"${destino} data-situacao="${esc(e.status)}">
        <span class="cartao-topo">
          ${htmlSelo(e)}
          <span class="cartao-cabeca">
            <strong class="cartao-nome">${esc(e.nome)}</strong>
            <span class="cartao-razao">${e.agentes.length} ${e.agentes.length === 1 ? 'agente' : 'agentes'}, ${inteiro(e.conversas)} ${e.conversas === 1 ? 'conversa' : 'conversas'} no mês</span>
          </span>
        </span>
        ${situacao}
        <span class="cartao-numeros">
          <span><b>${brl(e.assinatura)}</b><small>por mês</small></span>
          <span><b>${brl(e.ia)}</b><small>IA até agora (estimado)</small></span>
          <span><b class="${e.sobra < 0 ? 'negativo' : ''}">${brl(e.sobra)}</b><small>${e.sobra != null ? sobraRotulo : e.status === 'arquivada' ? 'fora da sobra' : 'sobra ao ativar'}</small></span>
        </span>
      </${tag}>`;
    })
    .join('');
  pintarLogos(grade, lista.filter((e) => e.id));
}

// ---------- Acessos ----------
async function carregarAcessos() {
  try {
    estado.usuarios = await api('/api/usuarios');
  } catch (e) {
    return aviso(e.message, { erro: true });
  }
  const nomes = (ids) => ids.map((id) => agente(id)?.nome || id).join(', ') || 'Nenhum agente';
  $('#tabela-acessos').innerHTML = `<thead><tr><th>Nome</th><th>E-mail</th><th>Vê</th><th>Último acesso</th><th><span class="sr-only">Ações</span></th></tr></thead><tbody>${estado.usuarios
    .map(
      (u) => `<tr>
        <td class="acesso-nome">${esc(u.nome)}${u.dono ? '<span class="selo selo-dono">Dono</span>' : ''}${u.id === estado.usuario.id ? ' <span class="mudo pequeno">(você)</span>' : ''}</td>
        <td data-rotulo="E-mail">${esc(u.email)}</td>
        <td data-rotulo="O que vê">${u.dono ? 'Tudo' : u.papel === 'nodus' ? 'Todos os agentes (custos, só os donos)' : esc(nomes(u.agentes))}</td>
        <td data-rotulo="Último acesso">${u.ultimo_acesso ? esc(dataHora(u.ultimo_acesso)) : '<span class="mudo">Nunca entrou</span>'}</td>
        <td class="acesso-acoes">${
          u.dono || (u.papel === 'nodus' && !estado.usuario.dono)
            ? '<span class="mudo pequeno">Protegida</span>'
            : `<span class="acoes">
          <button type="button" class="botao botao-pequeno botao-fantasma" data-editar="${u.id}">Editar</button>
          ${u.id === estado.usuario.id ? '' : `<button type="button" class="botao botao-pequeno botao-fantasma" data-remover="${u.id}">Remover</button>`}
        </span>`
        }</td>
      </tr>`,
    )
    .join('')}</tbody>`;
}

function abrirAcesso(u = null, empresa = null) {
  estado.editando = u;
  estado.acessoEmpresa = empresa;
  const f = $('#form-acesso');
  f.reset();
  $('#acesso-titulo').textContent = u ? `Editar ${u.nome}` : empresa ? `Acesso para ${empresa.nome}` : 'Novo acesso';
  $('#acesso-salvar').textContent = u ? 'Salvar' : 'Criar acesso';
  $('#acesso-nova-senha').hidden = !u;
  $('#acesso-erro').textContent = '';
  $('#acesso-senha').hidden = true;
  $('#acesso-nome').value = u?.nome || '';
  $('#acesso-email').value = u?.email || '';
  $('#acesso-email').disabled = Boolean(u);
  f.querySelector(`input[name="papel"][value="${u?.papel || 'cliente'}"]`).checked = true;
  $('#opcao-equipe').hidden = !estado.usuario.dono;
  $('#acesso-agentes').innerHTML = `<legend class="pequeno mudo">Agentes</legend>${estado.agentes
    .map((a) => `<label class="marcar"><input type="checkbox" value="${esc(a.id)}" ${u?.agentes.includes(a.id) ? 'checked' : ''}> ${esc(a.nome)}${a.cliente ? ` (${esc(a.cliente)})` : ''}</label>`)
    .join('')}`;
  atualizarCampoAgentes();
  // Acesso criado na ficha da empresa: é de cliente e vê todos os agentes dela.
  f.querySelector('.escolha').hidden = Boolean(empresa);
  if (empresa) $('#acesso-agentes').hidden = true;
  $('#dialogo-acesso').showModal();
}

function atualizarCampoAgentes() {
  const papel = $('#form-acesso').querySelector('input[name="papel"]:checked').value;
  $('#acesso-agentes').hidden = papel === 'nodus';
}
$('#form-acesso').addEventListener('change', (e) => {
  if (e.target.name === 'papel') atualizarCampoAgentes();
});

function mostrarSenha(senha, nome) {
  const caixa = $('#acesso-senha');
  caixa.hidden = false;
  caixa.innerHTML = `<span class="pequeno">Senha provisória de ${esc(nome)}. Ela só aparece agora: copie e mande para a pessoa, que troca depois em Conta.</span><code>${esc(senha)}</code>
    <button type="button" class="botao botao-pequeno" id="copiar-senha">Copiar senha</button>`;
  $('#copiar-senha').addEventListener('click', () => navigator.clipboard?.writeText(senha).then(() => aviso('Senha copiada.')));
}

$('#novo-acesso').addEventListener('click', () => abrirAcesso());
$('#tabela-acessos').addEventListener('click', async (e) => {
  const editar = e.target.closest('[data-editar]');
  if (editar) return abrirAcesso(estado.usuarios.find((u) => u.id === Number(editar.dataset.editar)));
  const remover = e.target.closest('[data-remover]');
  if (remover) {
    const u = estado.usuarios.find((x) => x.id === Number(remover.dataset.remover));
    if (!confirm(`Remover o acesso de ${u.nome}? A pessoa não entra mais no painel.`)) return;
    await comBotao(remover, async () => {
      await api(`/api/usuarios/${u.id}/remover`, { metodo: 'POST' });
      aviso(`Acesso de ${u.nome} removido.`);
      carregarAcessos();
    });
  }
});

$('#form-acesso').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.currentTarget;
  const papel = f.querySelector('input[name="papel"]:checked').value;
  const agentesMarcados = [...$('#acesso-agentes').querySelectorAll('input:checked')].map((i) => i.value);
  const nome = $('#acesso-nome').value.trim();
  $('#acesso-erro').textContent = '';
  if (papel === 'cliente' && !agentesMarcados.length && !estado.acessoEmpresa) {
    $('#acesso-erro').textContent = 'Marque pelo menos um agente para o cliente ver.';
    return;
  }
  await comBotao($('#acesso-salvar'), async () => {
    try {
      if (estado.editando) {
        await api(`/api/usuarios/${estado.editando.id}`, { metodo: 'POST', corpo: { nome, papel, agentes: agentesMarcados } });
        $('#dialogo-acesso').close();
        aviso('Acesso salvo.');
      } else {
        const empresa = estado.acessoEmpresa;
        const r = await api('/api/usuarios', { metodo: 'POST', corpo: empresa ? { nome, email: $('#acesso-email').value, papel: 'cliente', empresa_id: empresa.id } : { nome, email: $('#acesso-email').value, papel, agentes: agentesMarcados } });
        mostrarSenha(r.senhaProvisoria, nome);
        $('#acesso-salvar').hidden = true;
      }
      carregarAcessos();
    } catch (err) {
      $('#acesso-erro').textContent = err.message;
    }
  });
});
$('#dialogo-acesso').addEventListener('close', () => {
  $('#acesso-salvar').hidden = false;
});

$('#acesso-nova-senha').addEventListener('click', async (e) => {
  const u = estado.editando;
  if (!u || !confirm(`Gerar uma senha nova para ${u.nome}? A senha atual deixa de valer e a pessoa sai dos aparelhos onde estava conectada.`)) return;
  await comBotao(e.currentTarget, async () => {
    const r = await api(`/api/usuarios/${u.id}`, { metodo: 'POST', corpo: { novaSenha: true } });
    mostrarSenha(r.senhaProvisoria, u.nome);
  });
});

// ---------- Empresas (só donos) ----------
const SEGMENTOS = { imobiliaria: 'Imobiliária', alimentacao: 'Alimentação', madeireira: 'Madeireira', comercio: 'Comércio', servicos: 'Serviços', saude: 'Saúde', outro: 'Outro' };
const SITUACOES = { implantacao: 'Em implantação', ativa: 'Ativa', pausada: 'Pausada', arquivada: 'Arquivada' };
const TIPOS_DOC = { cnpj: 'Cartão CNPJ', contrato: 'Contrato social', outro: 'Documento' };
const LIMITE_DOCUMENTO = 15 * 1024 * 1024;
const LIMITE_LOGO = 2 * 1024 * 1024;
const dono = () => Boolean(estado.usuario?.dono);
const empresas = { lista: [], ficha: null, logos: new Map(), editando: null, editandoAgente: null, arquivo: null, canal: null };
const caminhoEmpresa = (id) => `/api/empresas/${encodeURIComponent(id)}`;

const PALAVRAS_PEQUENAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o']);
function iniciais(nome) {
  const partes = String(nome || '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((p) => p && !PALAVRAS_PEQUENAS.has(p.toLowerCase()));
  return `${partes[0]?.[0] || ''}${partes[1]?.[0] || ''}`.toUpperCase() || '?';
}
const tamanho = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const desde = (ms) => new Date(ms).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

async function baixarArquivo(caminho) {
  if (estado.demo) throw new Error('Na demonstração os arquivos não abrem.');
  let r;
  try {
    r = await fetch(API + caminho, { headers: { authorization: `Bearer ${estado.token}` } });
  } catch {
    throw new Error('Não consegui falar com o servidor do painel. Confira a internet.');
  }
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    if (r.status === 401) {
      esquecerToken();
      mostrarEntrar();
    }
    throw new Error(d.erro || `Erro ${r.status}`);
  }
  return r.blob();
}

async function enviarArquivo(caminho, arquivo) {
  if (estado.demo) return window.NODUS_DEMO.pedir(caminho, { metodo: 'POST', corpo: { arquivo: { nome: arquivo.name, tamanho: arquivo.size, tipo: arquivo.type } } });
  let r;
  try {
    r = await fetch(API + caminho, { method: 'POST', headers: { 'content-type': arquivo.type || 'application/octet-stream', authorization: `Bearer ${estado.token}` }, body: arquivo });
  } catch {
    throw new Error('Não consegui enviar o arquivo. Confira a internet e tente de novo.');
  }
  const dados = await r.json().catch(() => ({}));
  if (r.status === 401) {
    esquecerToken();
    mostrarEntrar();
  }
  if (!r.ok) throw new Error(dados.erro || `Erro ${r.status}`);
  return dados;
}

// A logo vem com o login, então vira um endereço blob: guardado por empresa e versão.
function urlDaLogo(e) {
  if (!e?.tem_logo || estado.demo) return Promise.resolve(null);
  const chave = `${e.id}:${e.atualizado_em}`;
  if (!empresas.logos.has(chave)) {
    empresas.logos.set(chave, baixarArquivo(`${caminhoEmpresa(e.id)}/logo`).then((b) => URL.createObjectURL(b)).catch(() => null));
  }
  return empresas.logos.get(chave);
}

const htmlSelo = (e, classe = '') =>
  `<span class="selo-empresa ${classe}" data-segmento="${esc(e.segmento)}" data-logo-de="${esc(e.id)}" aria-hidden="true">${esc(iniciais(e.nome))}</span>`;

async function pintarLogos(raiz, fonte) {
  for (const el of raiz.querySelectorAll('[data-logo-de]')) {
    const e = fonte.find((x) => x.id === el.dataset.logoDe);
    const url = await urlDaLogo(e);
    if (url && el.isConnected) {
      el.innerHTML = `<img src="${url}" alt="">`;
      el.classList.add('com-logo');
    }
  }
}

const htmlMarcas = (e) =>
  `<span class="marca-segmento" data-segmento="${esc(e.segmento)}">${esc(SEGMENTOS[e.segmento] || 'Outro')}</span><span class="marca-situacao" data-situacao="${esc(e.status)}">${esc(SITUACOES[e.status] || e.status)}</span>`;

const lugar = (e) => [e.cidade, e.uf].filter(Boolean).join('/');

// ---- Lista ----
async function carregarEmpresasLista() {
  $('#empresas-vista').hidden = false;
  $('#empresa-ficha').hidden = true;
  empresas.ficha = null;
  try {
    empresas.lista = await api('/api/empresas');
  } catch (e) {
    return aviso(e.message, { erro: true });
  }
  desenharEmpresas();
}

function desenharEmpresas() {
  const busca = $('#empresas-busca').value.trim().toLowerCase();
  const soDigitos = busca.replace(/\D/g, '');
  const situacao = $('#empresas-situacao').value;
  const lista = empresas.lista.filter((e) => {
    if (situacao ? e.status !== situacao : e.status === 'arquivada') return false;
    if (!busca) return true;
    return [e.nome, e.razao_social, e.cidade].some((t) => String(t || '').toLowerCase().includes(busca)) || (soDigitos.length >= 3 && String(e.cnpj || '').includes(soDigitos));
  });
  const grade = $('#empresas-grade');
  if (!empresas.lista.length) {
    grade.innerHTML = '<p class="vazio-empresas">Nenhuma empresa ainda. Com o CNPJ em mãos, use "Nova empresa": o painel busca os dados na Receita.</p>';
    return;
  }
  if (!lista.length) {
    grade.innerHTML = '<p class="vazio-empresas">Nenhuma empresa com esse filtro.</p>';
    return;
  }
  grade.innerHTML = lista
    .map((e) => {
      const progresso =
        e.status === 'implantacao'
          ? `<span class="cartao-implantacao"><span class="barra" aria-hidden="true">${Array.from({ length: e.implantacao.total }, (_, i) => `<i${i < e.implantacao.feitos ? ' data-ok' : ''}></i>`).join('')}</span><span>Implantação: ${e.implantacao.feitos} de ${e.implantacao.total} prontos</span></span>`
          : '';
      return `<a class="cartao-empresa" href="#e/${esc(e.id)}/${e.status === 'implantacao' ? 'cadastro' : 'conversas'}" data-segmento="${esc(e.segmento)}" data-situacao="${esc(e.status)}">
        <span class="cartao-topo">
          ${htmlSelo(e)}
          <span class="cartao-cabeca">
            <strong class="cartao-nome">${esc(e.nome)}</strong>
            <span class="cartao-razao">${esc(e.razao_social || 'Razão social não informada')}</span>
          </span>
        </span>
        <span class="cartao-marcas">${htmlMarcas(e)}</span>
        <span class="cartao-cnpj">${e.cnpj_formatado ? `<span>CNPJ <b>${esc(e.cnpj_formatado)}</b></span>` : '<span class="falta">CNPJ não informado</span>'}${lugar(e) ? `<span>${esc(lugar(e))}</span>` : ''}</span>
        ${
          e.fila && (e.fila.esperando || e.fila.quentes)
            ? `<span class="cartao-fila">${e.fila.esperando ? `<span class="fila-esperando">${e.fila.esperando} ${e.fila.esperando === 1 ? 'conversa espera' : 'conversas esperam'} você</span>` : ''}${e.fila.quentes ? `<span class="fila-quentes">${e.fila.quentes} ${e.fila.quentes === 1 ? 'lead quente' : 'leads quentes'}</span>` : ''}</span>`
            : ''
        }
        <span class="cartao-numeros">
          <span><b>${brl(e.mensalidade)}</b><small>por mês</small></span>
          <span><b class="${e.mes && e.mes.sobra < 0 ? 'negativo' : ''}">${e.mes ? brl(e.mes.sobra) : '—'}</b><small>${{ implantacao: 'sobra ao ativar', arquivada: 'fora da sobra' }[e.status] || 'sobra no mês'}</small></span>
          <span><b>${e.agentes.length}</b><small>${e.agentes.length === 1 ? 'agente' : 'agentes'}</small></span>
          <span><b>${e.acessos}</b><small>${e.acessos === 1 ? 'acesso' : 'acessos'}</small></span>
        </span>
        ${progresso}
      </a>`;
    })
    .join('');
  pintarLogos(grade, empresas.lista);
}
$('#empresas-busca').addEventListener('input', () => desenharEmpresas());
$('#empresas-situacao').addEventListener('change', () => desenharEmpresas());

// ---- Ficha ----
async function abrirFichaEmpresa(id) {
  $('#empresas-vista').hidden = true;
  $('#empresa-ficha').hidden = false;
  if (empresas.ficha?.empresa.id !== id) $('#identidade').innerHTML = '<p class="mudo">Carregando…</p>';
  try {
    empresas.ficha = await api(caminhoEmpresa(id));
  } catch (e) {
    aviso(e.message, { erro: true });
    location.hash = '#empresas';
    return;
  }
  desenharFicha();
}

function aplicarFicha(f) {
  empresas.ficha = f;
  const i = empresas.lista.findIndex((e) => e.id === f.empresa.id);
  if (i >= 0) empresas.lista[i] = { ...empresas.lista[i], ...f.empresa };
  desenharFicha();
}

function desenharFicha() {
  const { empresa: e, agentes, acessos, documentos, implantacao, mes } = empresas.ficha;
  const ficha = $('#empresa-ficha');
  ficha.dataset.segmento = e.segmento;
  $('#identidade').innerHTML = `
    <div class="identidade-selo">
      <button type="button" class="selo-botao" id="trocar-logo" title="${e.tem_logo ? 'Trocar a logo' : 'Enviar a logo'}">${htmlSelo(e, 'selo-grande')}<span class="selo-dica">${e.tem_logo ? 'Trocar logo' : 'Enviar logo'}</span></button>
    </div>
    <div class="identidade-texto">
      <p class="identidade-marcas">${htmlMarcas(e)}</p>
      <h1 class="identidade-nome" id="identidade-nome">${esc(e.nome)}</h1>
      <p class="identidade-razao">${esc(e.razao_social || 'Razão social não informada')}</p>
      <p class="identidade-linha">
        <span>${e.cnpj_formatado ? `CNPJ <b>${esc(e.cnpj_formatado)}</b>` : '<span class="falta">CNPJ não informado</span>'}</span>
        ${lugar(e) ? `<span>${esc(lugar(e))}</span>` : ''}
        <span>No painel desde ${esc(desde(e.criado_em))}</span>
      </p>
    </div>
    <dl class="identidade-numeros">
      <div><dt>Mensalidade</dt><dd>${brl(e.mensalidade)}</dd></div>
      <div><dt>IA no mês (projeção)</dt><dd>${mes ? brl(mes.ia) : '—'}</dd></div>
      <div><dt>Sobra no mês</dt><dd class="${mes?.sobra == null ? '' : mes.sobra < 0 ? 'negativo' : 'positivo'}">${mes ? brl(mes.sobra) : '—'}</dd></div>
      <div><dt>Vencimento</dt><dd>${e.vencimento ? `Dia ${e.vencimento}` : '—'}</dd></div>
    </dl>`;
  pintarLogos($('#identidade'), [e]);
  $('#trocar-logo').addEventListener('click', () => $('#arquivo-logo').click());

  const feitos = implantacao.filter((p) => p.feito).length;
  const blocoImpl = $('#implantacao');
  blocoImpl.hidden = feitos === implantacao.length && e.status !== 'implantacao';
  blocoImpl.innerHTML = `<div class="implantacao-topo"><h2>Implantação</h2><span class="mudo pequeno">${feitos} de ${implantacao.length} prontos</span></div>
    <ol class="passos">${implantacao.map((p) => `<li data-feito="${p.feito}"><span class="passo-marca" aria-hidden="true"></span>${esc(p.rotulo)}<span class="sr-only">${p.feito ? ': pronto' : ': falta'}</span></li>`).join('')}</ol>
    ${e.status === 'implantacao' && feitos === implantacao.length ? '<p class="pequeno">Tudo pronto. Mude a situação para Ativa em "Editar".</p>' : ''}`;

  $('#novo-agente').disabled = e.status === 'arquivada';
  $('#ficha-agentes').innerHTML = agentes.length
    ? agentes
        .map(
          (a) => `<article class="agente-ficha">
        <div class="agente-topo">
          <strong>${esc(a.nome)}</strong>
          <span class="mudo pequeno">${brl(a.assinatura)} por mês${a.mensalidades?.filter((m) => m.mes > mesDeHoje()).map((m) => `, ${brl(m.valor)} a partir de ${nomeDoMes(m.mes)}`).join('') || ''}</span>
          <button type="button" class="botao botao-pequeno botao-fantasma" data-editar-agente="${esc(a.id)}">Editar</button>
        </div>
        <ul class="canais-ficha">${
          a.canais.length
            ? a.canais
                .map(
                  (c) => `<li>
              <span class="canal-tipo">${c.tipo === 'whatsapp' ? 'WhatsApp' : 'Messenger'}</span>
              <span class="canal-nome">${esc(c.nome)}</span>
              ${
                c.tipo === 'messenger'
                  ? c.temToken
                    ? '<span class="token-ok">Token no painel</span>'
                    : `<button type="button" class="botao botao-pequeno" data-colar-token="${esc(c.id)}" data-agente="${esc(a.id)}">Colar token</button>`
                  : ''
              }
            </li>`,
                )
                .join('')
            : '<li class="mudo">Nenhum canal ainda.</li>'
        }</ul>
        <p class="agente-rodape pequeno">
          ${a.fluxo ? `<a href="${esc(linkSeguro(a.fluxo))}" target="_blank" rel="noopener noreferrer">Abrir o fluxo no n8n</a>` : '<span class="falta">Fluxo do n8n não ligado</span>'}
          ${a.numero ? `<span class="mudo">Resumos no WhatsApp ${esc(fone(a.numero))}</span>` : ''}
        </p>
      </article>`,
        )
        .join('')
    : '<p class="vazio-bloco">Nenhum agente ainda. Cadastre o primeiro com o nome, os canais e o link do fluxo no n8n.</p>';

  $('#ficha-acessos').innerHTML = acessos.length
    ? `<ul class="acessos-ficha">${acessos
        .map(
          (u) => `<li>
        <span><b>${esc(u.nome)}</b><span class="mudo pequeno">${esc(u.email)}</span></span>
        <span class="mudo pequeno">${u.ultimo_acesso ? `Entrou ${esc(dataHora(u.ultimo_acesso))}` : 'Nunca entrou'}</span>
        <span class="acoes"><button type="button" class="botao botao-pequeno botao-fantasma" data-editar-acesso="${u.id}">Editar</button></span>
      </li>`,
        )
        .join('')}</ul>`
    : '<p class="vazio-bloco">Ninguém da empresa entra no painel ainda. "Criar acesso" gera uma senha provisória para mandar ao cliente.</p>';
  $('#novo-acesso-empresa').disabled = e.status === 'arquivada' || !agentes.length;
  $('#novo-acesso-empresa').title = agentes.length ? '' : 'Cadastre um agente antes: o acesso mostra as conversas dele.';

  const dado = (rotulo, valor, { inteiro = false } = {}) =>
    `<div class="${inteiro ? 'dado-inteiro' : ''}"><dt>${rotulo}</dt><dd>${valor ? esc(valor) : '<span class="mudo">Não informado</span>'}</dd></div>`;
  $('#ficha-dados').innerHTML = [
    dado('Responsável', e.responsavel),
    dado('Telefone', e.telefone),
    dado('E-mail', e.email, { inteiro: true }),
    dado('Endereço', [e.endereco, lugar(e), e.cep].filter(Boolean).join(', '), { inteiro: true }),
    e.observacoes ? dado('Observações internas', e.observacoes, { inteiro: true }) : '',
  ].join('');

  $('#ficha-documentos').innerHTML = documentos.length
    ? documentos
        .map(
          (d) => `<li>
        <span class="doc-icone" data-tipo="${d.mime === 'application/pdf' ? 'pdf' : 'imagem'}" aria-hidden="true">${d.mime === 'application/pdf' ? 'PDF' : 'IMG'}</span>
        <span class="doc-info"><b>${esc(d.nome)}</b><span class="mudo pequeno">${d.nome === TIPOS_DOC[d.tipo] ? '' : `${esc(TIPOS_DOC[d.tipo] || 'Documento')}, `}${esc(tamanho(d.tamanho))}, ${esc(dataHora(d.criado_em))}${d.usuario_nome ? ` por ${esc(primeiroNome(d.usuario_nome))}` : ''}</span></span>
        <span class="acoes">
          <button type="button" class="botao botao-pequeno" data-abrir-doc="${d.id}">Abrir</button>
          <button type="button" class="botao botao-pequeno botao-fantasma" data-baixar-doc="${d.id}">Baixar</button>
          <button type="button" class="botao botao-pequeno botao-fantasma" data-apagar-doc="${d.id}">Apagar</button>
        </span>
      </li>`,
        )
        .join('')
    : '<li class="vazio-bloco">Nenhum documento ainda. Guarde aqui o cartão CNPJ e o contrato social.</li>';
}

$('#arquivo-logo').addEventListener('change', async (ev) => {
  const arquivo = ev.target.files[0];
  ev.target.value = '';
  if (!arquivo || !empresas.ficha) return;
  if (arquivo.size > LIMITE_LOGO) return aviso('A logo pode ter até 2 MB.', { erro: true });
  try {
    aplicarFicha(await enviarArquivo(`${caminhoEmpresa(empresas.ficha.empresa.id)}/logo`, arquivo));
    aviso('Logo salva.');
  } catch (e) {
    aviso(e.message, { erro: true });
  }
});

// ---- Documentos ----
$('#enviar-documento').addEventListener('click', () => $('#arquivo-documento').click());
$('#arquivo-documento').addEventListener('change', (ev) => {
  const arquivo = ev.target.files[0];
  ev.target.value = '';
  if (!arquivo) return;
  if (arquivo.size > LIMITE_DOCUMENTO) return aviso('O documento pode ter até 15 MB.', { erro: true });
  empresas.arquivo = arquivo;
  const nome = arquivo.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
  const tipo = /cnpj/i.test(arquivo.name) ? 'cnpj' : /contrato/i.test(arquivo.name) ? 'contrato' : 'outro';
  $('#form-documento').reset();
  $('#form-documento').querySelector(`input[name="tipo-doc"][value="${tipo}"]`).checked = true;
  $('#documento-nome').value = tipo === 'outro' ? nome : TIPOS_DOC[tipo];
  $('#documento-arquivo').textContent = `${arquivo.name} (${tamanho(arquivo.size)})`;
  $('#documento-erro').textContent = '';
  $('#dialogo-documento').showModal();
});
$('#form-documento').addEventListener('change', (ev) => {
  if (ev.target.name !== 'tipo-doc') return;
  const campo = $('#documento-nome');
  if (!campo.value.trim() || Object.values(TIPOS_DOC).includes(campo.value.trim())) campo.value = ev.target.value === 'outro' ? '' : TIPOS_DOC[ev.target.value];
});
$('#form-documento').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const tipo = $('#form-documento').querySelector('input[name="tipo-doc"]:checked').value;
  const nome = $('#documento-nome').value.trim();
  await comBotao($('#documento-salvar'), async () => {
    try {
      const id = empresas.ficha.empresa.id;
      await enviarArquivo(`${caminhoEmpresa(id)}/documentos?nome=${encodeURIComponent(nome)}&tipo=${tipo}`, empresas.arquivo);
      $('#dialogo-documento').close();
      aviso(`"${nome}" guardado.`);
      abrirFichaEmpresa(id);
    } catch (e) {
      $('#documento-erro').textContent = e.message;
    }
  });
});

$('#ficha-documentos').addEventListener('click', async (ev) => {
  const botao = ev.target.closest('[data-abrir-doc],[data-baixar-doc],[data-apagar-doc]');
  if (!botao) return;
  const id = empresas.ficha.empresa.id;
  const docId = Number(botao.dataset.abrirDoc || botao.dataset.baixarDoc || botao.dataset.apagarDoc);
  const doc = empresas.ficha.documentos.find((d) => d.id === docId);
  if (botao.dataset.apagarDoc) {
    if (!confirm(`Apagar "${doc.nome}"? O arquivo sai do servidor e não volta.`)) return;
    return comBotao(botao, async () => {
      await api(`${caminhoEmpresa(id)}/documentos/${docId}/apagar`, { metodo: 'POST' });
      aviso(`"${doc.nome}" apagado.`);
      abrirFichaEmpresa(id);
    });
  }
  await comBotao(botao, async () => {
    try {
      const url = URL.createObjectURL(await baixarArquivo(`${caminhoEmpresa(id)}/documentos/${docId}`));
      if (botao.dataset.abrirDoc) {
        window.open(url, '_blank', 'noopener');
      } else {
        const a = Object.assign(document.createElement('a'), { href: url, download: `${doc.nome}.${doc.mime === 'application/pdf' ? 'pdf' : doc.mime === 'image/png' ? 'png' : 'jpg'}` });
        document.body.append(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      aviso(e.message, { erro: true });
    }
  });
});

// ---- Cadastro e edição da empresa ----
const mascaraCnpj = (v) => {
  const d = v.replace(/\D/g, '').slice(0, 14);
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
};
$('#empresa-cnpj').addEventListener('input', (ev) => {
  ev.target.value = mascaraCnpj(ev.target.value);
});
$('#empresa-segmento').innerHTML = Object.entries(SEGMENTOS).map(([v, r]) => `<option value="${v}">${r}</option>`).join('');

const CAMPOS_EMPRESA = { nome: 'empresa-nome', razao_social: 'empresa-razao', responsavel: 'empresa-responsavel', telefone: 'empresa-telefone', email: 'empresa-email', endereco: 'empresa-endereco', cidade: 'empresa-cidade', uf: 'empresa-uf', cep: 'empresa-cep', vencimento: 'empresa-vencimento', observacoes: 'empresa-observacoes' };

function abrirFormEmpresa(e = null) {
  empresas.editando = e;
  $('#form-empresa').reset();
  $('#empresa-titulo').textContent = e ? `Editar ${e.nome}` : 'Nova empresa';
  $('#empresa-salvar').textContent = e ? 'Salvar' : 'Cadastrar empresa';
  $('#grupo-situacao').hidden = !e;
  $('#empresa-erro').textContent = '';
  $('#cnpj-dica').textContent = 'Com o CNPJ, o painel preenche o resto com os dados da Receita. Confira antes de salvar.';
  $('#empresa-cnpj').value = e?.cnpj ? mascaraCnpj(e.cnpj) : '';
  for (const [k, id] of Object.entries(CAMPOS_EMPRESA)) $(`#${id}`).value = e?.[k] ?? '';
  $('#empresa-segmento').value = e?.segmento || 'imobiliaria';
  $('#empresa-situacao').value = e?.status || 'implantacao';
  $('#dialogo-empresa').showModal();
  (e ? $('#empresa-nome') : $('#empresa-cnpj')).focus();
}
$('#nova-empresa').addEventListener('click', () => abrirFormEmpresa());
$('#editar-empresa').addEventListener('click', () => abrirFormEmpresa(empresas.ficha.empresa));

$('#buscar-cnpj').addEventListener('click', async (ev) => {
  const cnpj = $('#empresa-cnpj').value.replace(/\D/g, '');
  $('#empresa-erro').textContent = '';
  if (cnpj.length !== 14) {
    $('#empresa-erro').textContent = 'Digite os 14 números do CNPJ.';
    return;
  }
  await comBotao(ev.currentTarget, async () => {
    try {
      const d = await api(`/api/cnpj/${cnpj}`);
      const editando = Boolean(empresas.editando);
      // Na edição, só preenche o que está vazio: o que a equipe escreveu à mão fica.
      for (const [k, id] of Object.entries(CAMPOS_EMPRESA)) {
        const campo = $(`#${id}`);
        if (d[k] && (!editando || !campo.value.trim())) campo.value = d[k];
      }
      if (!editando) $('#empresa-segmento').value = d.segmento;
      $('#cnpj-dica').textContent = `Receita: ${d.situacao || 'situação não informada'}${d.atividade ? `. Atividade: ${d.atividade}` : ''}. Confira e ajuste o nome.`;
      if (d.ja_cadastrada && d.ja_cadastrada.id !== empresas.editando?.id) $('#empresa-erro').textContent = `Este CNPJ já está cadastrado: ${d.ja_cadastrada.nome}.`;
    } catch (e) {
      $('#empresa-erro').textContent = e.message;
    }
  });
});

$('#form-empresa').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const e = empresas.editando;
  const corpo = { cnpj: $('#empresa-cnpj').value, segmento: $('#empresa-segmento').value };
  for (const [k, id] of Object.entries(CAMPOS_EMPRESA)) corpo[k] = $(`#${id}`).value;
  if (!corpo.nome.trim()) {
    $('#empresa-erro').textContent = 'Falta o nome da empresa.';
    return $('#empresa-nome').focus();
  }
  if (e) {
    corpo.status = $('#empresa-situacao').value;
    const avisos = { pausada: `Pausar ${e.nome}? O agente para de responder os clientes até você ativar de novo.`, arquivada: `Arquivar ${e.nome}? O agente para de responder e ninguém da empresa entra mais no painel. A mensalidade sai da sobra a partir deste mês. Os dados e as conversas ficam guardados.` };
    if (corpo.status !== e.status && avisos[corpo.status] && !confirm(avisos[corpo.status])) return;
  }
  await comBotao($('#empresa-salvar'), async () => {
    try {
      const f = await api(e ? caminhoEmpresa(e.id) : '/api/empresas', { metodo: 'POST', corpo });
      $('#dialogo-empresa').close();
      aviso(e ? 'Empresa salva.' : `${f.empresa.nome} cadastrada. Agora o agente e o acesso do cliente.`);
      if (e) {
        aplicarFicha(f);
        recarregarAgentes().catch(() => {});
      } else {
        empresas.lista.push({ ...f.empresa, agentes: [], acessos: 0, implantacao: { feitos: 0, total: f.implantacao.length }, mes: null, mensalidade: 0 });
        location.hash = `#e/${f.empresa.id}/cadastro`;
      }
    } catch (err) {
      $('#empresa-erro').textContent = err.message;
    }
  });
});

// ---- Agentes ----
function linhaDeCanal(c = {}) {
  const imob = empresas.ficha?.empresa.segmento === 'imobiliaria';
  const linha = document.createElement('div');
  linha.className = 'canal-linha';
  // Cada campo com rótulo visível: preenchido, o placeholder some e o número sozinho não diz o que é.
  linha.innerHTML = `
    <label class="canal-campo canal-campo-tipo"><span>Tipo</span><select class="campo" data-c="tipo"><option value="messenger">Messenger</option><option value="whatsapp">WhatsApp</option></select></label>
    <label class="canal-campo"><span data-rotulo-id>ID da Página</span><input class="campo" data-c="id" placeholder="só números" inputmode="numeric" maxlength="64" value="${esc(c.id || '')}" ${c.id ? 'readonly title="O ID não muda depois de salvo"' : ''}></label>
    <label class="canal-campo"><span>Nome no painel</span><input class="campo" data-c="nome" placeholder="ex.: Página do Keni" maxlength="60" value="${esc(c.nome || '')}"></label>
    ${imob ? `<label class="canal-campo canal-campo-creci"><span>CRECI</span><input class="campo" data-c="creci" maxlength="30" value="${esc(c.creci || '')}"></label>` : ''}
    <button type="button" class="botao botao-pequeno botao-fantasma" data-tirar-canal aria-label="Tirar este canal">Tirar</button>`;
  linha.querySelector('[data-c="tipo"]').value = c.tipo || 'messenger';
  const rotuloId = () => (linha.querySelector('[data-rotulo-id]').textContent = linha.querySelector('[data-c="tipo"]').value === 'whatsapp' ? 'ID do número (Meta)' : 'ID da Página');
  rotuloId();
  linha.querySelector('[data-c="tipo"]').addEventListener('change', rotuloId);
  return linha;
}

// "Vale a partir de": deste mês em diante. Mês que já fechou não aparece, porque a conta dele não muda.
function desenharMesesDaMensalidade() {
  const [ano, mes] = mesDeHoje().split('-').map(Number);
  $('#agente-assinatura-desde').innerHTML = Array.from({ length: 13 }, (_, n) => new Date(Date.UTC(ano, mes - 1 + n, 15)).toISOString().slice(0, 7))
    .map((m, n) => `<option value="${m}">${nomeDoMes(m)}${n ? '' : ' (este mês)'}</option>`)
    .join('');
}
const mensalidadeEm = (a, mes) => a.mensalidades?.findLast((m) => m.mes <= mes)?.valor ?? a.assinatura;
// O que muda ao salvar, dito antes de salvar.
function explicarMensalidade() {
  const a = empresas.editandoAgente;
  const desde = $('#agente-assinatura-desde').value;
  const valor = Number($('#agente-assinatura').value || 0);
  const marcadas = a?.mensalidades?.filter((m) => m.mes > mesDeHoje()) || [];
  const muda = !a || valor !== mensalidadeEm(a, desde);
  const partes = [];
  if (a && muda) partes.push(`Os meses antes de ${nomeDoMes(desde)} continuam como estão.`);
  const caem = marcadas.filter((m) => m.mes > desde || (m.mes === desde && m.valor !== valor));
  if (muda) for (const m of caem) partes.push(`A mudança para ${brl(m.valor)} em ${nomeDoMes(m.mes)} deixa de valer.`);
  else for (const m of marcadas) partes.push(`Já está marcado: ${brl(m.valor)} a partir de ${nomeDoMes(m.mes)}.`);
  $('#agente-assinatura-dica').textContent = partes.join(' ');
  return muda;
}
for (const id of ['#agente-assinatura', '#agente-assinatura-desde']) $(id).addEventListener('input', explicarMensalidade);

function abrirFormAgente(a = null) {
  empresas.editandoAgente = a;
  $('#form-agente').reset();
  $('#agente-titulo').textContent = a ? `Editar ${a.nome}` : `Novo agente para ${empresas.ficha.empresa.nome}`;
  $('#agente-salvar').textContent = a ? 'Salvar' : 'Cadastrar agente';
  $('#agente-erro').textContent = '';
  $('#agente-nome').value = a?.nome || '';
  $('#agente-assinatura').value = a ? a.assinatura : '';
  desenharMesesDaMensalidade();
  explicarMensalidade();
  $('#agente-numero').value = a?.numero || '';
  $('#agente-fluxo').value = a?.fluxo || '';
  $('#agente-conhecimento').checked = Boolean(a?.conhecimento);
  const canais = $('#agente-canais');
  canais.innerHTML = '';
  for (const c of a?.canais?.length ? a.canais : [{}]) canais.append(linhaDeCanal(c));
  $('#dialogo-agente').showModal();
  $('#agente-nome').focus();
}
$('#novo-agente').addEventListener('click', () => abrirFormAgente());
$('#adicionar-canal').addEventListener('click', () => $('#agente-canais').append(linhaDeCanal()));
$('#agente-canais').addEventListener('click', (ev) => {
  if (ev.target.closest('[data-tirar-canal]')) ev.target.closest('.canal-linha').remove();
});

$('#form-agente').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const a = empresas.editandoAgente;
  const canais = [...$('#agente-canais').querySelectorAll('.canal-linha')]
    .map((l) => Object.fromEntries([...l.querySelectorAll('[data-c]')].map((x) => [x.dataset.c, x.value.trim()])))
    .filter((c) => c.id || c.nome);
  const corpo = {
    nome: $('#agente-nome').value.trim(),
    // Só vai quando muda: salvar outra coisa do agente não mexe num aumento já marcado.
    ...(explicarMensalidade() ? { assinatura: $('#agente-assinatura').value || 0, assinatura_desde: $('#agente-assinatura-desde').value } : {}),
    numero: $('#agente-numero').value,
    fluxo: $('#agente-fluxo').value.trim(),
    conhecimento: $('#agente-conhecimento').checked,
    canais,
  };
  if (!corpo.nome) {
    $('#agente-erro').textContent = 'Falta o nome do agente.';
    return;
  }
  if (canais.some((c) => !c.id)) {
    $('#agente-erro').textContent = 'Cada canal precisa do ID (da Página ou do número).';
    return;
  }
  if (a && a.canais.some((c) => !canais.find((x) => x.id === c.id)) && !confirm('Você tirou um canal. As mensagens que chegarem por ele deixam de aparecer no painel. Continuar?')) return;
  await comBotao($('#agente-salvar'), async () => {
    try {
      const id = empresas.ficha.empresa.id;
      await api(a ? `/api/agentes/${encodeURIComponent(a.id)}` : `${caminhoEmpresa(id)}/agentes`, { metodo: 'POST', corpo });
      $('#dialogo-agente').close();
      aviso(a ? 'Agente salvo.' : `${corpo.nome} cadastrado.`);
      await recarregarAgentes().catch(() => {});
      desenharFiltros();
      abrirFichaEmpresa(id);
    } catch (err) {
      $('#agente-erro').textContent = err.message;
    }
  });
});

$('#ficha-agentes').addEventListener('click', (ev) => {
  const editar = ev.target.closest('[data-editar-agente]');
  if (editar) return abrirFormAgente(empresas.ficha.agentes.find((a) => a.id === editar.dataset.editarAgente));
  const colar = ev.target.closest('[data-colar-token]');
  if (colar) {
    const a = empresas.ficha.agentes.find((x) => x.id === colar.dataset.agente);
    empresas.canal = a.canais.find((c) => c.id === colar.dataset.colarToken);
    $('#form-token').reset();
    $('#token-erro').textContent = '';
    $('#token-texto').textContent = `Cole o token da ${empresas.canal.nome} (começa com EA). Com ele, a equipe responde as conversas pelo painel e vê curtidas e comentários. O token fica só no servidor.`;
    $('#dialogo-token').showModal();
  }
});
$('#form-token').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  await comBotao($('#token-salvar'), async () => {
    try {
      const r = await api('/api/canais/token', { metodo: 'POST', corpo: { pagina_id: empresas.canal.id, token: $('#token-valor').value.trim() } });
      $('#token-valor').value = '';
      $('#dialogo-token').close();
      aviso(`Página "${r.nome}" ligada ao painel.`);
      await recarregarAgentes().catch(() => {});
      abrirFichaEmpresa(empresas.ficha.empresa.id);
    } catch (err) {
      $('#token-erro').textContent = err.message;
    }
  });
});

// ---- Acessos da empresa (usa o mesmo diálogo da aba Acessos) ----
$('#novo-acesso-empresa').addEventListener('click', () => abrirAcesso(null, empresas.ficha.empresa));
$('#ficha-acessos').addEventListener('click', (ev) => {
  const editar = ev.target.closest('[data-editar-acesso]');
  if (editar) abrirAcesso(empresas.ficha.acessos.find((u) => u.id === Number(editar.dataset.editarAcesso)));
});
$('#dialogo-acesso').addEventListener('close', () => {
  if (estado.aba === 'empresas' && empresas.ficha) abrirFichaEmpresa(empresas.ficha.empresa.id);
});

function carregarEmpresas(id) {
  if (id) abrirFichaEmpresa(id);
  else carregarEmpresasLista();
}

// ---------- Tempo real ----------
function pararEventos() {
  clearTimeout(estado.reconexaoTimer);
  estado.eventos?.abort();
  estado.eventos = null;
}

let listaTimer;
function tratarEvento(bloco) {
  const evento = /^event: (.+)$/m.exec(bloco)?.[1];
  const dados = JSON.parse(/^data: (.+)$/m.exec(bloco)?.[1] || '{}');
  if (evento === 'conversa') {
    clearTimeout(listaTimer);
    listaTimer = setTimeout(() => carregarConversas({ silencioso: true }), 150);
    if (dados.apagada && dados.id === estado.atual) {
      estado.atual = null;
      estado.detalhe = null;
      if (estado.aba === 'conversas') location.hash = '#conversas';
    } else if (dados.id && dados.id === estado.atual && estado.aba === 'conversas') abrirConversa(dados.id, { manterRolagem: true });
  }
  if (evento === 'evento' && (dados.tipo === 'visita' || dados.tipo === 'resumo')) {
    const conversa = estado.conversas.find((c) => c.id === dados.conversa_id);
    const quem = agente(dados.agente_id)?.nome;
    const titulo = `${quem ? `${quem}: ` : ''}${dados.tipo === 'visita' ? 'visita agendada' : 'cliente passado para a equipe'}`;
    alertar({
      titulo,
      texto: dados.texto || (conversa ? nomeDe(conversa) : ''),
      // Na tela, o texto do fluxo já diz o que houve ("Visita agendada: Maria, sexta às 9h").
      linha: dados.texto ? `${quem ? `${quem}: ` : ''}${dados.texto}` : titulo,
      hash: dados.conversa_id ? hashNoAgente(dados.agente_id, 'conversas', dados.conversa_id) : hashNoAgente(dados.agente_id, 'eventos'),
    });
  }
  // Cliente escreveu e o agente ficou calado: alguém da equipe precisa ver, a não ser que já esteja com a conversa na frente.
  if (evento === 'evento' && dados.tipo === 'silencio' && (document.hidden || estado.aba !== 'conversas' || dados.conversa_id !== estado.atual)) {
    const conversa = estado.conversas.find((c) => c.id === dados.conversa_id);
    const nome = conversa ? nomeDe(conversa) : 'Um cliente';
    alertar({
      titulo: `${nome} está esperando a equipe`,
      texto: dados.texto || '',
      linha: `${nome} escreveu e está esperando a equipe.`,
      hash: dados.conversa_id ? hashNoAgente(dados.agente_id, 'conversas', dados.conversa_id) : hashNoAgente(dados.agente_id, 'eventos'),
    });
  }
  if (evento === 'evento' && dados.tipo === 'lead') {
    const quem = agente(dados.agente_id)?.nome;
    alertar({
      titulo: `${quem ? `${quem}: ` : ''}lead quente`,
      texto: String(dados.texto || '').replace(/^Lead quente:\s*/, ''),
      linha: dados.texto || 'Lead quente',
      hash: dados.conversa_id ? hashNoAgente(dados.agente_id, 'conversas', dados.conversa_id) : hashNoAgente(dados.agente_id, 'eventos'),
      urgente: true,
    });
  }
  if (evento === 'chamado' && dados.urgente && dados.por === 'cliente' && nodus()) {
    alertar({ titulo: dados.novo ? 'Chamado urgente' : 'Resposta em chamado urgente', texto: dados.assunto, hash: hashNoAgente(dados.agente_id, 'chamados', dados.id), urgente: true });
  }
  if (evento === 'evento' && estado.aba === 'eventos') {
    clearTimeout(estado.eventosTimer);
    estado.eventosTimer = setTimeout(() => carregarEventos(), 300);
  }
  if (evento === 'chamado') {
    if (estado.aba === 'chamados') {
      carregarChamados();
      if (dados.id && dados.id === estado.chamadoAtual) abrirChamado(dados.id);
    } else {
      atualizarContadorChamados();
    }
  }
  if (evento === 'presenca') {
    estado.presenca.set(dados.conversa_id, dados.pessoas || []);
    if (dados.conversa_id === estado.atual) desenharPresenca();
    if (estado.aba === 'conversas') desenharLista();
  }
  if (evento === 'respostas') {
    estado.respostas.delete(dados.agente_id);
    if (estado.detalhe?.conversa.agente_id === dados.agente_id) carregarRespostas(dados.agente_id);
    if (estado.aba === 'empresa' && estado.empresaAgente === dados.agente_id) carregarRespostas(dados.agente_id).then(desenharRespostas);
  }
  if (evento === 'conhecimento' && estado.aba === 'empresa' && estado.empresaAgente === dados.agente_id && !estado.conhecimentoSujo) carregarEmpresa();
  if (evento === 'post' && estado.aba === 'posts' && dados.agente_id === estado.postsAgente) carregarPosts();
  if (evento === 'catalogo' && estado.aba === 'posts' && dados.agente_id === estado.postsAgente) carregarCatalogo().catch(() => {});
}

function mostrarReconectando(sim) {
  estado.reconectando = sim;
  $('#reconectando').hidden = !sim;
}

// Voltou depois de uma queda: busca o que pode ter chegado enquanto estava fora.
function recuperarDepoisDaQueda() {
  carregarConversas({ silencioso: true });
  atualizarContadorChamados();
  if (estado.atual && estado.aba === 'conversas') abrirConversa(estado.atual, { manterRolagem: true });
  if (estado.aba === 'eventos') carregarEventos();
  if (estado.aba === 'chamados') carregarChamados();
}

// EventSource não manda o token, então o fluxo de eventos é lido com fetch.
// O servidor manda um ping a cada 25 s: sem nada por 70 s, a conexão morreu calada (proxy, Wi-Fi, notebook que dormiu).
const SILENCIO_MAXIMO = 70_000;
async function conectarEventos() {
  if (estado.demo) return;
  pararEventos();
  clearTimeout(estado.reconexaoTimer);
  const controle = new AbortController();
  estado.eventos = controle;
  let ultimoDado = Date.now();
  const vigia = setInterval(() => {
    if (Date.now() - ultimoDado > SILENCIO_MAXIMO) {
      controle.vencido = true;
      controle.abort();
    }
  }, 10_000);
  try {
    const r = await fetch(`${API}/api/eventos`, { headers: { authorization: `Bearer ${estado.token}` }, signal: controle.signal });
    if (r.status === 401) {
      clearInterval(vigia);
      mostrarReconectando(false);
      return;
    }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    ultimoDado = Date.now();
    if (estado.reconectando) {
      mostrarReconectando(false);
      recuperarDepoisDaQueda();
    }
    const leitor = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let resto = '';
    for (;;) {
      const { value, done } = await leitor.read();
      if (done) break;
      ultimoDado = Date.now();
      resto += value;
      let fim;
      while ((fim = resto.indexOf('\n\n')) >= 0) {
        const bloco = resto.slice(0, fim);
        resto = resto.slice(fim + 2);
        if (bloco.startsWith('event:')) tratarEvento(bloco);
      }
    }
  } catch {
    if (controle.signal.aborted && !controle.vencido) {
      clearInterval(vigia);
      return;
    }
  }
  clearInterval(vigia);
  if (estado.eventos === controle) {
    mostrarReconectando(true);
    estado.reconexaoTimer = setTimeout(conectarEventos, 4000);
  }
}

window.addEventListener('online', () => {
  if (estado.reconectando && estado.token && !estado.demo) conectarEventos();
});

// ---------- Início ----------
async function iniciarApp() {
  estado.empresa = null;
  const eu = await api('/api/eu');
  estado.usuario = eu.usuario;
  estado.agentes = eu.agentes;
  estado.todosAgentes = eu.agentes;
  // Cliente: a empresa dele. Dono: volta para a empresa em que estava, se o endereço não disser outra coisa.
  if (!nodus()) estado.empresa = eu.empresa;
  else if (dono()) {
    const ultima = lerLocal(CHAVE_EMPRESA);
    const topo = /^#(empresas|custos|acessos|e\/)/.test(location.hash) || !location.hash || location.hash === '#';
    if (ultima && !topo) await entrarNaEmpresa(ultima).catch(() => gravarLocal(CHAVE_EMPRESA, ''));
  }
  if (estado.filtroAgente && !agente(estado.filtroAgente)) estado.filtroAgente = '';
  $('#entrar').hidden = true;
  $('#app').hidden = false;
  $('#faixa-demo').hidden = !estado.demo;
  if (estado.demo) $('#trocar-visao').textContent = nodus() ? 'Ver como o cliente vê' : 'Ver como a equipe Nodus vê';
  desenharFiltros();
  $('#aba-conversas').classList.toggle('lado-aberto', estado.ladoAberto);
  await carregarConversas();
  atualizarContadorChamados();
  conectarEventos();
  irPara(location.hash);
  oferecerAvisos();
}

(async () => {
  if (new URLSearchParams(location.search).has('demo')) {
    estado.demo = true;
    return iniciarApp();
  }
  if (!SERVIDOR_LIGADO || !estado.token) return mostrarEntrar();
  try {
    await iniciarApp();
  } catch {
    mostrarEntrar();
  }
})();
