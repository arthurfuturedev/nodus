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
  aba: 'conversas',
  filtroAgente: '',
  filtroCanal: '',
  filtroFila: '',
  busca: '',
  totalNaoLidas: 0,
  chamadosNovos: 0,
  reconectando: false,
  conversas: [],
  atual: null,
  detalhe: null,
  postsAgente: null,
  postsPagina: null,
  custosAgente: '',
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

function brl(n, casas) {
  if (n == null || Number.isNaN(n)) return '—';
  const c = casas ?? (n !== 0 && Math.abs(n) < 1 ? 4 : 2);
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: c, maximumFractionDigits: c });
}
const inteiro = (n) => Number(n || 0).toLocaleString('pt-BR');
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
const nomeDe = (c) => c.contato_nome || (c.canal === 'whatsapp' ? `+${c.contato_id}` : `Contato final ${String(c.contato_id).slice(-4)}`);

async function api(caminho, { metodo = 'GET', corpo } = {}) {
  if (estado.demo) return window.NODUS_DEMO.pedir(caminho, { metodo, corpo });
  let r;
  try {
    r = await fetch(API + caminho, {
      method: metodo,
      headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...(estado.token ? { authorization: `Bearer ${estado.token}` } : {}) },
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
  if (!r.ok) throw new Error(dados.erro || `Erro ${r.status}`);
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
function aviso(texto, { erro = false, acao } = {}) {
  const el = $('#aviso');
  el.className = `aviso visivel${erro ? ' erro-aviso' : ''}`;
  el.textContent = texto;
  el.style.pointerEvents = acao ? 'auto' : 'none';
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
    ...lista.map((a) => `<option value="${esc(a.id)}">${esc(identTexto(a))} (${esc(a.nome)})</option>`),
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
/** "+55 65 99646-1328 — Edna Telles Imóveis": quem é o cliente, sempre em cima. */
function ident({ numero, cliente, nome }) {
  const partes = [fone(numero), cliente || nome].filter(Boolean);
  if (!partes.length) return '';
  return `<span class="ident">${partes.map((p, i) => (i === partes.length - 1 ? `<b>${esc(p)}</b>` : esc(p))).join(' — ')}</span>`;
}
const identTexto = ({ numero, cliente, nome }) => [fone(numero), cliente || nome].filter(Boolean).join(' — ');

// ---------- Entrar ----------
function mostrarEntrar() {
  pararEventos();
  estado.usuario = null;
  estado.totalNaoLidas = 0;
  estado.chamadosNovos = 0;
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
  location.hash = '#conversas';
  iniciarApp();
});
$('#sair-demo').addEventListener('click', () => {
  estado.demo = false;
  location.hash = '';
  mostrarEntrar();
});

// ---------- Conta ----------
$('#abrir-conta').addEventListener('click', () => {
  const u = estado.usuario;
  $('#conta-quem').innerHTML = `${esc(u.nome)}<br><span class="mudo pequeno">${esc(u.email)}, ${u.dono ? 'dono da Nodus' : u.papel === 'nodus' ? 'equipe Nodus' : 'cliente'}</span>`;
  $('#conta-nodus').hidden = true;
  $('#senha-erro').textContent = '';
  $('#form-senha').reset();
  desenharAvisosConta();
  $('#dialogo-conta').showModal();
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
    aviso('Quer ser avisado com som e notificação quando um cliente for passado para a equipe?', { acao: { rotulo: 'Ativar avisos', fn: pedirPermissaoDeAvisos } });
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
function irPara(hash) {
  const [aba, id] = (hash || '#conversas').slice(1).split('/');
  const permitidas = ['conversas', 'eventos', 'chamados', ...(estado.agentes.some((a) => a.temPaginas) ? ['posts'] : []), ...(nodus() ? ['custos', 'acessos'] : [])];
  estado.aba = permitidas.includes(aba) ? aba : 'conversas';
  for (const nome of ['conversas', 'eventos', 'chamados', 'posts', 'custos', 'acessos']) $(`#aba-${nome}`).hidden = nome !== estado.aba;
  document.querySelectorAll('.trilho-item[data-aba]').forEach((a) => {
    a.hidden = !permitidas.includes(a.dataset.aba);
    if (a.dataset.aba === estado.aba) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (estado.aba === 'conversas') {
    if (id) abrirConversa(Number(id));
    else $('#aba-conversas').dataset.detalhe = 'nao';
  }
  if (estado.aba === 'eventos') carregarEventos();
  if (estado.aba === 'chamados') {
    carregarChamados();
    if (id) abrirChamado(Number(id));
    else $('#aba-chamados').dataset.detalhe = 'nao';
  }
  if (estado.aba === 'posts') carregarPosts();
  if (estado.aba === 'custos') carregarCustos();
  if (estado.aba === 'acessos') carregarAcessos();
}
window.addEventListener('hashchange', () => estado.usuario && irPara(location.hash));

// ---------- Conversas ----------
function desenharFiltros() {
  const select = $('#filtro-agente');
  select.hidden = estado.agentes.length < 2;
  opcoesDeAgente(select, estado.agentes, { todos: true, valor: estado.filtroAgente });
  const a = agente(estado.filtroAgente) || (estado.agentes.length === 1 ? estado.agentes[0] : null);
  const canais = a ? a.canais : [];
  const caixa = $('#filtro-canais');
  caixa.hidden = canais.length < 2;
  caixa.innerHTML = [{ id: '', nome: 'Todas' }, ...canais]
    .map((c) => `<button type="button" class="pilula" data-canal="${esc(c.id)}" aria-pressed="${c.id === estado.filtroCanal}">${esc(c.nome)}</button>`)
    .join('');
}
$('#filtro-agente').addEventListener('change', (e) => {
  estado.filtroAgente = e.target.value;
  estado.filtroCanal = '';
  desenharFiltros();
  carregarConversas();
});
$('#filtro-canais').addEventListener('click', (e) => {
  const b = e.target.closest('[data-canal]');
  if (!b) return;
  estado.filtroCanal = b.dataset.canal;
  desenharFiltros();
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
  const q = new URLSearchParams();
  if (estado.filtroAgente) q.set('agente_id', estado.filtroAgente);
  if (estado.filtroCanal) q.set('pagina_id', estado.filtroCanal);
  if (estado.busca) q.set('busca', estado.busca);
  try {
    estado.conversas = await api(`/api/conversas?${q}`);
  } catch (e) {
    if (silencioso && e.rede) return;
    return aviso(e.message, { erro: true });
  }
  desenharLista();
}

// Fila "Precisa de humano": a equipe assumiu ("Eu respondo") ou o agente passou o cliente para a equipe (visita, resumo).
const precisaHumano = (c) => c.precisa_humano ?? !c.agente_ativo;

function tagDaFila(c) {
  if (c.esperando) return '<span class="tag-fila tag-esperando">Esperando resposta</span>';
  if (c.agente_ativo && precisaHumano(c)) return '<span class="tag-fila tag-humano">Passado para a equipe</span>';
  return '';
}

function desenharLista() {
  const lista = $('#lista-conversas');
  const variosAgentes = estado.agentes.length > 1 && !estado.filtroAgente;
  const naFila = estado.conversas.filter(precisaHumano);
  const visiveis = estado.filtroFila === 'humano' ? naFila : estado.filtroFila === 'ia' ? estado.conversas.filter((c) => !precisaHumano(c)) : estado.conversas;
  $('#num-humano').hidden = !naFila.length;
  $('#num-humano').textContent = String(naFila.length);
  if (!visiveis.length) {
    const vazio = estado.busca
      ? 'Nada encontrado com essa busca.'
      : estado.filtroFila === 'humano'
        ? 'Nenhuma conversa precisa de humano agora.'
        : estado.filtroFila === 'ia'
          ? 'Nenhuma conversa com a IA agora.'
          : 'Nenhuma conversa ainda. Assim que um cliente mandar mensagem, ela aparece aqui.';
    lista.innerHTML = `<li class="lista-vazia">${vazio}</li>`;
  } else {
    lista.innerHTML = visiveis
      .map((c) => {
        const onde = [variosAgentes ? c.agente_nome : '', c.pagina_nome].filter(Boolean).join(', ');
        const comIa = c.agente_ativo && !precisaHumano(c);
        const dica = comIa ? `${c.agente_nome} respondendo` : c.agente_ativo ? `${c.agente_nome} passou para a equipe` : 'Equipe atendendo';
        return `<li><button type="button" class="item-conversa${c.nao_lidas ? ' nao-lida' : ''}" data-id="${c.id}" aria-current="${c.id === estado.atual}">
          ${variosAgentes ? ident(c) : ''}
          <span class="item-nome"><span class="ponto ${comIa ? 'ponto-telles' : 'ponto-voce'}" title="${esc(dica)}"></span>${esc(nomeDe(c))}</span>
          <span class="item-hora">${esc(horaCurta(c.ultima_em))}</span>
          <span class="item-previa">${esc(c.ultima_msg || '')}</span>
          <span class="item-lado">${c.nao_lidas ? `<span class="badge" aria-label="${c.nao_lidas} não lidas">${c.nao_lidas}</span>` : ''}</span>
          <span class="item-pagina">${tagDaFila(c)}${esc(onde)}</span>
        </button></li>`;
      })
      .join('');
  }
  const total = estado.conversas.reduce((s, c) => s + (c.id === estado.atual ? 0 : c.nao_lidas), 0);
  $('#contador').hidden = !total;
  $('#contador').textContent = total > 99 ? '99+' : String(total);
  estado.totalNaoLidas = total;
  atualizarTitulo();
}

// Contador no título da aba: mensagens não lidas e chamados novos. Ex.: "(2) Painel Nodus".
function atualizarTitulo() {
  const n = estado.totalNaoLidas + estado.chamadosNovos;
  document.title = n ? `(${n > 99 ? '99+' : n}) Painel Nodus` : 'Painel Nodus';
}

$('#filtro-fila').addEventListener('click', (e) => {
  const b = e.target.closest('[data-fila]');
  if (!b) return;
  estado.filtroFila = b.dataset.fila;
  document.querySelectorAll('#filtro-fila .pilula').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  desenharLista();
});

$('#lista-conversas').addEventListener('click', (e) => {
  const b = e.target.closest('.item-conversa');
  if (b) location.hash = `#conversas/${b.dataset.id}`;
});

async function abrirConversa(id, { manterRolagem = false } = {}) {
  estado.atual = id;
  $('#aba-conversas').dataset.detalhe = 'sim';
  let dados;
  try {
    dados = await api(`/api/conversas/${id}`);
  } catch (e) {
    if (manterRolagem && e.rede) return;
    return aviso(e.message, { erro: true });
  }
  if (estado.atual !== id) return;
  const mesma = estado.detalhe?.conversa.id === id;
  estado.detalhe = dados;
  desenharConversa({ mesma, manterRolagem });
  const item = estado.conversas.find((c) => c.id === id);
  if (item) item.nao_lidas = 0;
  desenharLista();
}

function etiquetaJanela(c, humanAgentAprovado) {
  const j = c.janela;
  if (!j.ate) return '<span class="etiqueta">Sem mensagem do cliente ainda</span>';
  if (j.aberta) return `<span class="etiqueta etiqueta-ok">Pode responder até ${esc(dataHora(j.ate))}</span>`;
  if (humanAgentAprovado && j.humanAgentAte && Date.now() < j.humanAgentAte) {
    return `<span class="etiqueta etiqueta-alerta">Fora das 24 h: resposta como agente humano até ${esc(dataHora(j.humanAgentAte))}</span>`;
  }
  return '<span class="etiqueta etiqueta-alerta">Fora da janela de 24 h</span>';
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

function htmlMensagens(mensagens, nomeAgente) {
  let diaAnterior = '';
  let autorAnterior = '';
  return mensagens
    .map((m) => {
      const dia = new Date(m.criado_em).toDateString();
      let partes = '';
      if (dia !== diaAnterior) {
        partes += `<li class="dia">${esc(rotuloDia(m.criado_em))}</li>`;
        diaAnterior = dia;
        autorAnterior = '';
      }
      const quem = m.autor === 'agente' ? nomeAgente : m.autor === 'equipe' ? m.usuario_nome || 'Equipe' : '';
      const chave = `${m.autor}:${quem}`;
      const mostrarAutor = m.autor !== 'cliente' && chave !== autorAnterior;
      autorAnterior = chave;
      const classe = m.autor === 'agente' ? 'msg-telles' : m.autor === 'equipe' ? 'msg-voce' : 'msg-cliente';
      partes += `<li class="msg ${classe}${m.erro ? ' msg-erro' : ''}">
        ${mostrarAutor ? `<span class="msg-autor">${esc(quem)}</span>` : ''}
        <div class="msg-balao">${esc(m.texto)}</div>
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
  const nomeAgente = c.agente_nome;

  const ligada = canalTemToken(c.agente_id, c.pagina_id);
  const nota = !ligada
    ? c.agente_ativo
      ? `Vai responder pela caixa de entrada da Página? Clique em Eu respondo e ${nomeAgente} fica quieto nesta conversa.`
      : `${nomeAgente} está quieto nesta conversa. Clique em ${nomeAgente} responde para ele voltar.`
    : c.agente_ativo
    ? `Se alguém da equipe responder por aqui, ${nomeAgente} pausa nesta conversa.`
    : pausaHoras > 0
      ? `${nomeAgente} volta sozinho se o cliente escrever depois de ${pausaHoras} h sem resposta da equipe.`
      : `${nomeAgente} só volta quando alguém devolver a conversa.`;

  const compor = !ligada
    ? `<p class="compor-bloqueado compor-info">Esta Página ainda não está ligada ao painel. Acompanhe por aqui e responda pela caixa de entrada da Página (Meta Business Suite). ${
        estado.usuario.dono ? 'Para responder por aqui, ligue a Página na aba Posts.' : 'Um dono da Nodus liga a Página para responder por aqui.'
      }</p>`
    : podeResponder(c, humanAgentAprovado)
    ? `<form class="compor" id="compor">
        <textarea id="compor-texto" class="campo" rows="1" placeholder="Escreva sua resposta" aria-label="Sua resposta" maxlength="2000"></textarea>
        <button type="submit" class="botao botao-principal">Enviar</button>
        <p class="compor-dica">Enter envia. Shift + Enter quebra a linha.</p>
      </form>`
    : `<p class="compor-bloqueado">${
        c.janela.ate
          ? 'A Meta não deixa responder pelo app depois de 24 horas da última mensagem do cliente. Responda direto pelo aplicativo ou espere o cliente escrever de novo.'
          : 'Ainda não há mensagem do cliente nesta conversa.'
      }</p>`;

  area.innerHTML = `
    <header class="conversa-topo">
      <div>
        <a class="botao botao-fantasma botao-pequeno voltar" href="#conversas">Voltar para conversas</a>
        ${ident(c)}
        <h2 class="contato">${esc(nomeDe(c))}</h2>
        <div class="contato-detalhes">
          ${estado.agentes.length > 1 ? `<span class="etiqueta">${esc(nomeAgente)}</span>` : ''}
          <span class="etiqueta">${esc(c.pagina_nome)}${c.canal === 'whatsapp' && !/whatsapp/i.test(c.pagina_nome) ? ' (WhatsApp)' : ''}</span>
          ${etiquetaJanela(c, humanAgentAprovado)}
        </div>
      </div>
      <div class="quem" role="radiogroup" aria-label="Quem responde esta conversa">
        <button type="button" role="radio" class="quem-telles" data-ativo="true" aria-checked="${c.agente_ativo}"><svg aria-hidden="true"><use href="#i-ondas"/></svg>${esc(nomeAgente)} responde</button>
        <button type="button" role="radio" class="quem-voce" data-ativo="false" aria-checked="${!c.agente_ativo}">Eu respondo</button>
      </div>
      <p class="quem-nota">${esc(nota)}</p>
    </header>
    <ol class="mensagens">${htmlMensagens(mensagens, nomeAgente)}</ol>
    ${compor}`;

  const novaLista = $('.mensagens', area);
  if (!manterRolagem || estavaNoFim) novaLista.scrollTop = novaLista.scrollHeight;

  const campo = $('#compor-texto');
  if (campo) {
    campo.value = rascunho;
    ajustarAltura(campo);
    campo.addEventListener('input', () => ajustarAltura(campo));
    campo.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        $('#compor').requestSubmit();
      }
    });
    $('#compor').addEventListener('submit', enviarResposta);
    if (!mesma) campo.focus({ preventScroll: true });
  }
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
  await comBotao($('#compor button'), async () => {
    await api(`/api/conversas/${id}/responder`, { metodo: 'POST', corpo: { texto: conteudo } });
    campo.value = '';
    await abrirConversa(id);
    carregarConversas();
  });
}

$('#conversa').addEventListener('click', async (e) => {
  const b = e.target.closest('.quem button');
  if (!b || b.getAttribute('aria-checked') === 'true') return;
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
const NOMES_EVENTO = { mensagem: 'mensagens recebidas', resposta: 'respostas do agente', equipe: 'respostas da equipe', visita: 'visitas agendadas', post: 'posts', chamado: 'chamados', erro: 'erros' };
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
      <span class="evento-texto">${esc(e.texto)}</span>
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
    $('#resumo-24h').innerHTML = Object.entries(NOMES_EVENTO)
      .filter(([tipo]) => tipo !== 'erro' || r.ultimas24h.erro)
      .map(([tipo, nome]) => `<div class="numero-24h"><b>${inteiro(r.ultimas24h[tipo] || 0)}</b><span>${esc(nome)} em 24 h</span></div>`)
      .join('');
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
  atualizarTitulo();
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
      const classe = meu ? 'msg-voce' : m.lado === 'nodus' ? 'msg-telles msg-equipe-nodus' : 'msg-cliente';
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
          <span class="etiqueta">Aberto por ${esc(c.autor_nome || 'alguém que saiu')} em ${esc(dataHora(c.criado_em))}</span>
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
  else if (c.erro) el.textContent = `A última leitura do site falhou: ${c.erro}`;
  else if (c.total) el.textContent = `${inteiro(c.ativos)} imóveis à venda no catálogo, lido em ${dataHora(c.atualizado_em)}. Atualiza sozinho todo domingo.`;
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
    status.textContent = `Não deu para ler a Página: ${e.message}`;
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
    ? `<p class="pequeno">Ligue a ${esc(canal.nome)} ao painel para ver curtidas e comentários e responder as conversas por aqui. Cole um token de Página dela (começa com EA).</p>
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
$('#mes').addEventListener('change', carregarCustos);
$('#custos-agente').addEventListener('change', (e) => {
  estado.custosAgente = e.target.value;
  carregarCustos();
});

async function carregarCustos() {
  const campo = $('#mes');
  if (!campo.value) campo.value = mesAtualTexto();
  const select = $('#custos-agente');
  select.hidden = estado.agentes.length < 2;
  opcoesDeAgente(select, estado.agentes, { todos: true, valor: estado.custosAgente });
  let r;
  try {
    r = await api(`/api/custos?mes=${campo.value}${estado.custosAgente ? `&agente_id=${estado.custosAgente}` : ''}`);
  } catch (e) {
    return aviso(e.message, { erro: true });
  }
  const pct = (n) => `${(n * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
  estado.ultimoCambio = r.cambio.dolar * (1 + r.cambio.iof);
  $('#custos-sub').textContent = r.agentes.length === 1 ? identTexto(r.agentes[0]) : `Todos os ${r.agentes.length} clientes da Nodus.`;
  $('#cotacao').innerHTML = `
    <span>Dólar <b>${brl(r.cambio.dolar, 2)}</b> + IOF ${pct(r.cambio.iof)}</span>
    <span class="mudo pequeno">${r.cambio.em ? `${esc(r.cambio.fonte)}, atualizado ${esc(dataHora(r.cambio.em))}` : 'valor fixo do .env, ainda sem atualização automática'}</span>
    <span class="mudo pequeno">${
      r.real
        ? `<span class="real-badge">Ligado ao painel da Claude</span>, atualizado ${esc(dataHora(r.real.atualizadoEm))}`
        : r.realLigado
          ? r.realErro
            ? `Painel da Claude: ${esc(r.realErro)}`
            : 'Valor real da Claude só por cliente que tiver workspace próprio na Anthropic'
          : estado.usuario.dono
            ? 'Ainda sem o valor real cobrado pela Anthropic'
            : 'Valor real da Anthropic: um dono da Nodus liga no painel'
    }</span>
    <button type="button" class="botao botao-pequeno" id="atualizar-custos">Atualizar agora</button>`;
  const ligar = $('#ligar-anthropic');
  ligar.hidden = estado.demo || r.realLigado || !estado.usuario.dono;
  ligar.innerHTML = ligar.hidden
    ? ''
    : `<p class="pequeno">Ligue ao valor real cobrado pela Anthropic: crie uma Admin key no Claude Console (Settings, Admin keys) e cole aqui. Ela só lê relatórios de custo e fica guardada no servidor.</p>
      <form class="ligar-linha" id="form-ligar-anthropic">
        <input type="password" class="campo" id="chave-anthropic" autocomplete="off" spellcheck="false" placeholder="sk-ant-admin..." aria-label="Admin key da Anthropic" required>
        <button type="submit" class="botao botao-principal">Ligar</button>
      </form>`;
  $('#form-ligar-anthropic')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const campo = $('#chave-anthropic');
    await comBotao(e.submitter || $('#form-ligar-anthropic button'), async () => {
      await api('/api/custos/chave', { metodo: 'POST', corpo: { chave: campo.value.trim() } });
      campo.value = '';
      aviso('Painel ligado ao custo real da Anthropic.');
      await carregarCustos();
    });
  });
  $('#atualizar-custos').addEventListener('click', (e) =>
    comBotao(e.currentTarget, async () => {
      await api('/api/custos/atualizar', { metodo: 'POST' });
      await carregarCustos();
      aviso('Dólar e custo da Claude atualizados.');
    }),
  );
  const a = r.assinatura;
  const umAgente = r.agentes.length === 1;
  $('#conta').innerHTML = `
    <h2>${umAgente ? `Quanto sobra de ${esc(r.agentes[0].nome)}` : `Quanto sobra dos ${r.agentes.length} agentes`}${r.mesEmAndamento ? ' neste mês' : ''}</h2>
    <dl class="conta-linhas">
      <div class="conta-linha"><dt>${umAgente ? 'Assinatura' : 'Assinaturas'}</dt><dd>${brl(a.valor, 2)}</dd></div>
      <div class="conta-linha menos"><dt>Taxa do Mercado Pago</dt><dd>${brl(a.taxaCobranca, 2)}</dd></div>
      <div class="conta-linha menos"><dt>${umAgente ? 'Parte da VPS' : 'VPS'}</dt><dd>${brl(a.vps, 2)}</dd></div>
      <div class="conta-linha menos"><dt>Claude API (${r.mesEmAndamento ? 'projeção do mês, ' : ''}${r.ia.fonteDaProjecao === 'real' ? 'valor real da Anthropic' : 'estimado pelo painel'})</dt><dd>${brl(a.ia, 2)}</dd></div>
    </dl>
    <dl class="conta-total${a.sobra < 0 ? ' negativo' : ''}"><dt>Sobra</dt><dd>${brl(a.sobra, 2)}</dd></dl>
    <p class="conta-nota">${r.mesEmAndamento ? 'A projeção segue o ritmo de gasto dos dias que já passaram. ' : ''}Não entram impostos nem o tempo da equipe.</p>`;
  $('#indicadores').innerHTML = [
    ...(r.real ? [[brl(r.real.reais), `Cobrado pela Anthropic até ontem (US$ ${r.real.usd.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`]] : []),
    [brl(r.ia.total), r.real ? 'Estimado pelo painel até agora' : 'Gasto com IA até agora (estimado)'],
    [brl(r.conversas.custoMedio), `Custo médio por conversa (${inteiro(r.conversas.quantidade)} no mês)`],
    [brl(r.posts.custoMedio), `Custo médio por post (${inteiro(r.posts.publicados)} no mês)`],
    [`${brl(r.ia.conversas)} / ${brl(r.ia.posts)}`, 'IA nas conversas / nos posts'],
  ]
    .map(([v, rot]) => `<div class="indicador"><span class="indicador-valor">${esc(v)}</span><span class="indicador-rotulo">${esc(rot)}</span></div>`)
    .join('');
  $('#bloco-por-agente').hidden = r.porAgente.length < 2;
  $('#por-agente').innerHTML = `<thead><tr><th>Cliente</th><th>Conversas</th><th>Posts</th><th>IA no mês</th><th>Assinatura</th><th>Sobra</th></tr></thead><tbody>${r.porAgente
    .map((x) => `<tr><td>${esc(identTexto(x))}</td><td>${inteiro(x.conversas)}</td><td>${inteiro(x.posts)}</td><td>${brl(x.ia)}</td><td>${brl(x.assinatura, 2)}</td><td>${brl(x.sobra, 2)}</td></tr>`)
    .join('')}</tbody>`;
  $('#por-modelo').innerHTML = r.porModelo.length
    ? `<thead><tr><th>Modelo</th><th>Chamadas</th><th>Entrada</th><th>Cache lido</th><th>Saída</th><th>Custo</th></tr></thead><tbody>${r.porModelo
        .map((m) => `<tr><td>${esc(m.modelo)}</td><td>${inteiro(m.chamadas)}</td><td>${inteiro(m.entrada)}</td><td>${inteiro(m.cache_leitura)}</td><td>${inteiro(m.saida)}</td><td>${brl(m.reais)}</td></tr>`)
        .join('')}</tbody>`
    : '<tbody><tr><td class="mudo">Nenhuma chamada registrada neste mês.</td></tr></tbody>';
  $('#por-dia').innerHTML = r.porDia.length
    ? `<thead><tr><th>Dia</th><th>Conversas</th><th>Chamadas de post</th><th>Custo</th></tr></thead><tbody>${r.porDia
        .map((d) => `<tr><td>${esc(d.dia.split('-').reverse().slice(0, 2).join('/'))}</td><td>${inteiro(d.conversas)}</td><td>${inteiro(d.chamadasPost)}</td><td>${brl(d.reais)}</td></tr>`)
        .join('')}</tbody>`
    : '<tbody><tr><td class="mudo">Sem dados neste mês.</td></tr></tbody>';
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
        <td>${esc(u.nome)}${u.dono ? '<span class="selo selo-dono">Dono</span>' : ''}${u.id === estado.usuario.id ? ' <span class="mudo pequeno">(você)</span>' : ''}</td>
        <td>${esc(u.email)}</td>
        <td>${u.papel === 'nodus' ? 'Tudo (equipe Nodus)' : esc(nomes(u.agentes))}</td>
        <td>${u.ultimo_acesso ? esc(dataHora(u.ultimo_acesso)) : '<span class="mudo">Nunca entrou</span>'}</td>
        <td>${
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

function abrirAcesso(u = null) {
  estado.editando = u;
  const f = $('#form-acesso');
  f.reset();
  $('#acesso-titulo').textContent = u ? `Editar ${u.nome}` : 'Novo acesso';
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
  if (papel === 'cliente' && !agentesMarcados.length) {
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
        const r = await api('/api/usuarios', { metodo: 'POST', corpo: { nome, email: $('#acesso-email').value, papel, agentes: agentesMarcados } });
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
    if (dados.id && dados.id === estado.atual && estado.aba === 'conversas') abrirConversa(dados.id, { manterRolagem: true });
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
      hash: dados.conversa_id ? `#conversas/${dados.conversa_id}` : '#eventos',
    });
  }
  if (evento === 'chamado' && dados.urgente && dados.por === 'cliente' && nodus()) {
    alertar({ titulo: dados.novo ? 'Chamado urgente' : 'Resposta em chamado urgente', texto: dados.assunto, hash: `#chamados/${dados.id}`, urgente: true });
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
  const eu = await api('/api/eu');
  estado.usuario = eu.usuario;
  estado.agentes = eu.agentes;
  if (estado.filtroAgente && !agente(estado.filtroAgente)) estado.filtroAgente = '';
  $('#entrar').hidden = true;
  $('#app').hidden = false;
  $('#faixa-demo').hidden = !estado.demo;
  if (estado.demo) $('#trocar-visao').textContent = nodus() ? 'Ver como o cliente vê' : 'Ver como a equipe Nodus vê';
  desenharFiltros();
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
