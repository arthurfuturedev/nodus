// Demonstração do Painel Nodus: responde como o servidor, com empresas e conversas fictícias.
// Nada sai daqui: nenhuma mensagem é enviada e nenhum post é publicado.
(function () {
  const agora = Date.now();
  const min = 60e3;
  const hora = 60 * min;
  const dia = 24 * hora;

  const agentes = [
    {
      id: 'bia',
      nome: 'Bia',
      cliente: 'Imobiliária Horizonte',
      assinatura: 500,
      canais: [
        { id: 'p1', nome: 'Rafael Corretor', tipo: 'messenger' },
        { id: 'p2', nome: 'Carla Imóveis', tipo: 'messenger' },
      ],
      temPosts: true,
      posts: { horario: '11:00', dias: [0, 1, 2, 3, 4, 5], fuso: 'America/Sao_Paulo', semSabado: true },
    },
    {
      id: 'ana',
      nome: 'Ana',
      cliente: 'Sabor da Serra Delivery',
      assinatura: 400,
      canais: [{ id: 'w1', nome: 'WhatsApp do delivery', tipo: 'whatsapp' }],
      temPosts: false,
      posts: null,
    },
  ];
  const nomeAgente = (id) => agentes.find((a) => a.id === id).nome;
  const nomeCanal = (id) => agentes.flatMap((a) => a.canais).find((c) => c.id === id).nome;

  let proximoId = 1;
  const conversas = [];
  function conversa(agente_id, pagina_id, canal, contato_nome, msgs, { agenteAtivo = true, naoLidas = 0 } = {}) {
    const c = { id: proximoId++, agente_id, pagina_id, canal, contato_id: `c${proximoId}`, contato_nome, agente_ativo: agenteAtivo, nao_lidas: naoLidas, mensagens: [] };
    for (const [autor, texto, quando, usuario_nome] of msgs) c.mensagens.push({ id: proximoId++, autor, texto, criado_em: agora + quando, usuario_nome: usuario_nome || null });
    conversas.push(c);
  }

  conversa('bia', 'p1', 'messenger', 'Mariana Lopes', [
    ['cliente', 'Boa tarde! Vi a casa de 2 quartos no Jardim das Flores. Ainda está disponível?', -52 * min],
    ['agente', 'Boa tarde, Mariana! Está sim. É a de 2 quartos com suíte, pronta para morar, por R$ 285 mil.', -51 * min],
    ['agente', 'Ela entra no Minha Casa Minha Vida. Quer que eu veja quanto ficaria a parcela pra você?', -51 * min],
    ['cliente', 'Quero sim. Eu ganho uns 4 mil por mês, meu marido também trabalha', -40 * min],
    ['agente', 'Somando a renda dos dois, vocês entram numa faixa boa, com taxa bem menor que a do financiamento comum. Pra simular certinho preciso só da idade de vocês e se algum tem FGTS.', -39 * min],
    ['cliente', 'Tenho 31 e ele 34. Os dois têm FGTS', -6 * min],
  ], { naoLidas: 1 });
  conversa('bia', 'p1', 'messenger', 'Diego Martins', [
    ['cliente', 'Vocês aceitam carro como parte do pagamento no apartamento do Centro?', -3 * hora],
    ['agente', 'Oi, Diego! Vou confirmar com o corretor e já te retorno.', -3 * hora + min],
    ['equipe', 'Oi Diego, aqui é o Rafael. O proprietário avalia sim, depende do carro. Qual modelo e ano?', -2 * hora, 'Rafael'],
    ['cliente', 'Hilux 2019, 98 mil km', -25 * min],
  ], { agenteAtivo: false, naoLidas: 1 });
  conversa('bia', 'p2', 'messenger', 'Patrícia Nunes', [
    ['cliente', 'Oi, tem terreno em condomínio fechado?', -26 * hora],
    ['agente', 'Oi, Patrícia! Tenho opções sim. Você procura em qual região da cidade?', -26 * hora + min],
  ]);
  conversa('ana', 'w1', 'whatsapp', 'João Pedro', [
    ['cliente', 'Boa noite, ainda dá tempo de pedir?', -18 * min],
    ['agente', 'Boa noite, João! Dá sim, a cozinha fecha às 23h. O cardápio está aqui: saborda.serra/cardapio', -17 * min],
    ['cliente', 'Quero 2 x-tudo e uma coca 2 litros', -9 * min],
    ['agente', 'Anotado: 2 x-tudo e 1 Coca-Cola 2 L, total R$ 64,00. Retira ou entrega?', -9 * min],
    ['cliente', 'Entrega. Rua das Palmeiras, 120', -2 * min],
  ], { naoLidas: 2 });
  conversa('ana', 'w1', 'whatsapp', 'Luciana', [
    ['cliente', 'Vocês têm opção sem glúten?', -5 * hora],
    ['agente', 'Oi, Luciana! Temos o bowl de frango e a salada da casa, os dois sem glúten.', -5 * hora + min],
  ]);

  // Imóveis com "foto" desenhada aqui mesmo, para não depender de sites de fora.
  function foto(cor1, cor2) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${cor1}"/><stop offset="1" stop-color="${cor2}"/></linearGradient></defs><rect width="160" height="120" fill="url(#g)"/><path d="M50 78V54l30-22 30 22v24z" fill="rgba(11,14,20,.55)"/><rect x="72" y="60" width="16" height="18" fill="rgba(236,239,245,.7)"/></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }
  const cores = [['#62d6e3', '#a99cff'], ['#4ade95', '#62d6e3'], ['#a99cff', '#f2b65a'], ['#8dbff5', '#4ade95'], ['#f2b65a', '#a99cff'], ['#62d6e3', '#8dbff5']];
  const imoveis = [
    { ref: '101', titulo: 'Casa com suíte no Jardim das Flores', bairro: 'Jardim das Flores', preco: 285000, quartos: 2, area: 78, motivos: ['Minha Casa Minha Vida', 'Pronto para morar', 'Faixa de preço que mais procuram', '12 fotos', 'Nunca foi postado'], pontos: 83 },
    { ref: '87', titulo: 'Casa térrea perto do centro', bairro: 'Vila Nova', preco: 320000, quartos: 2, area: 90, motivos: ['Minha Casa Minha Vida', 'Pronto para morar', 'Faixa de preço que mais procuram', 'Nunca foi postado'], pontos: 73 },
    { ref: '64', titulo: 'Sobrado com área gourmet', bairro: 'Parque das Árvores', preco: 590000, preco_anterior: 640000, quartos: 3, area: 160, motivos: ['Aceita financiamento', 'Preço baixou', 'Pronto para morar', 'Preço médio', '9 fotos'], pontos: 66 },
    { ref: '112', titulo: 'Apartamento com 2 vagas no Centro', bairro: 'Centro', preco: 410000, quartos: 2, area: 84, motivos: ['Aceita financiamento', 'Pronto para morar', 'Preço médio', 'Anúncio atualizado há pouco'], pontos: 46 },
    { ref: '45', titulo: 'Casa em construção no Residencial Sol', bairro: 'Residencial Sol', preco: 350000, quartos: 3, area: 105, motivos: ['Aceita financiamento', 'Em obra', 'Faixa de preço que mais procuram'], pontos: 40 },
    { ref: '23', titulo: 'Casa alto padrão com piscina', bairro: 'Jardim Europa', preco: 980000, quartos: 4, area: 240, motivos: ['Aceita financiamento', 'Pronto para morar', '14 fotos', 'Nunca foi postado'], pontos: 38 },
  ].map((i, n) => ({ ...i, prioridade: 0, foto: foto(...cores[n]), url: 'https://arthurfuturedev.github.io/nodus/' }));
  const posts = [
    { id: 1, agente_id: 'bia', pagina_id: 'p2', ref: '88', titulo: 'Casa no Jardim Primavera', status: 'publicado', fb_post_id: null, criado_em: agora - 26 * hora },
    { id: 2, agente_id: 'bia', pagina_id: 'p1', ref: '71', titulo: 'Apartamento com suíte no Centro', status: 'publicado', fb_post_id: null, criado_em: agora - 27 * hora },
  ];
  let postsAtivos = true;
  const usuarios = [
    { id: 1, nome: 'Você (demonstração)', email: 'voce@nodus.exemplo', papel: 'nodus', agentes: [], criado_em: agora - 30 * dia, ultimo_acesso: agora },
    { id: 2, nome: 'Rafael', email: 'rafael@horizonte.exemplo', papel: 'cliente', agentes: ['bia'], criado_em: agora - 20 * dia, ultimo_acesso: agora - 2 * hora },
    { id: 3, nome: 'Seu Zé (dono)', email: 'ze@saborda.exemplo', papel: 'cliente', agentes: ['ana'], criado_em: agora - 10 * dia, ultimo_acesso: null },
  ];

  const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status });
  const janela = (c) => {
    const ultima = [...c.mensagens].reverse().find((m) => m.autor === 'cliente')?.criado_em;
    return ultima ? { aberta: Date.now() - ultima < dia, ate: ultima + dia, humanAgentAte: c.canal === 'messenger' ? ultima + 7 * dia : null } : { aberta: false, ate: null, humanAgentAte: null };
  };
  function resumo(c) {
    const ultima = c.mensagens.at(-1);
    return { id: c.id, agente_id: c.agente_id, canal: c.canal, pagina_id: c.pagina_id, contato_id: c.contato_id, contato_nome: c.contato_nome, agente_ativo: c.agente_ativo, nao_lidas: c.nao_lidas, ultima_msg: ultima?.texto, ultima_em: ultima?.criado_em, agente_nome: nomeAgente(c.agente_id), pagina_nome: nomeCanal(c.pagina_id), janela: janela(c) };
  }
  function custos(agente_id) {
    const lista = agente_id ? agentes.filter((a) => a.id === agente_id) : agentes;
    const fator = agente_id === 'bia' ? 0.62 : agente_id === 'ana' ? 0.38 : 1;
    const assinatura = lista.reduce((s, a) => s + a.assinatura, 0);
    const taxa = assinatura * 0.0499;
    const vps = (42.99 * lista.length) / agentes.length;
    const ia = 61.4 * fator;
    const porDia = Array.from({ length: 16 }, (_, n) => ({ dia: new Date(agora - n * dia).toISOString().slice(0, 10), reais: (2.1 + (n % 4) * 0.35) * fator, conversas: Math.round((9 + (n % 5)) * fator), chamadasPost: agente_id === 'ana' ? 0 : 2 }));
    return {
      mes: new Date().toISOString().slice(0, 7),
      mesEmAndamento: true,
      agentes: lista.map(({ id, nome, cliente, assinatura: v }) => ({ id, nome, cliente, assinatura: v })),
      cambio: { dolar: 5.75, iof: 0.035 },
      ia: { total: 35.9 * fator, projecao: ia, conversas: 35.7 * fator, posts: agente_id === 'ana' ? 0 : 0.21 },
      conversas: { quantidade: Math.round(172 * fator), custoMedio: 0.2075 },
      posts: { publicados: agente_id === 'ana' ? 0 : 32, custoMedio: agente_id === 'ana' ? null : 0.0066 },
      assinatura: { valor: assinatura, taxaCobranca: taxa, vps, ia, sobra: assinatura - taxa - vps - ia },
      porModelo: [
        { modelo: 'claude-sonnet-5-5', chamadas: Math.round(390 * fator), entrada: Math.round(585000 * fator), cache_leitura: Math.round(3120000 * fator), saida: Math.round(46800 * fator), reais: 30.2 * fator },
        { modelo: 'claude-haiku-5-5', chamadas: Math.round(610 * fator), entrada: Math.round(915000 * fator), cache_leitura: Math.round(4880000 * fator), saida: Math.round(73200 * fator), reais: 5.7 * fator },
      ],
      porDia,
    };
  }
  const textoDoPost = (i, pagina) =>
    `${i.preco_anterior ? 'Baixou o preço! ' : ''}${i.titulo}, ${i.quartos} quartos e ${i.area} m², por ${i.preco.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })}.\n` +
    `${i.motivos.includes('Minha Casa Minha Vida') ? 'Dá para financiar pelo Minha Casa Minha Vida, com a menor taxa do mercado. ' : 'Aceita financiamento. '}` +
    `Chama aqui no Messenger que eu simulo a parcela pra você.\n\nFotos e detalhes: ${i.url}\n\nCRECI 00000-F (${pagina})`;

  async function pedir(caminho, { metodo = 'GET', corpo = {} } = {}) {
    await new Promise((ok) => setTimeout(ok, 120));
    const url = new URL(caminho, 'https://demo');
    const p = url.pathname;
    const q = (k) => url.searchParams.get(k);
    const rota = `${metodo} ${p}`;

    if (rota === 'GET /api/eu') return { usuario: { id: 1, nome: 'Você (demonstração)', email: 'voce@nodus.exemplo', papel: 'nodus' }, agentes };
    if (rota === 'POST /api/sair' || rota === 'POST /api/senha') return { ok: true };

    if (rota === 'GET /api/conversas') {
      const busca = (q('busca') || '').toLowerCase();
      return conversas
        .filter((c) => (!q('agente_id') || c.agente_id === q('agente_id')) && (!q('pagina_id') || c.pagina_id === q('pagina_id')))
        .filter((c) => !busca || c.contato_nome.toLowerCase().includes(busca) || c.mensagens.some((m) => m.texto.toLowerCase().includes(busca)))
        .map(resumo)
        .sort((a, b) => b.ultima_em - a.ultima_em);
    }
    const mConversa = /^\/api\/conversas\/(\d+)(\/responder|\/agente)?$/.exec(p);
    if (mConversa) {
      const c = conversas.find((x) => x.id === Number(mConversa[1]));
      if (!c) throw erro(404, 'Conversa não encontrada.');
      if (!mConversa[2]) {
        c.nao_lidas = 0;
        return { conversa: resumo(c), mensagens: c.mensagens, humanAgentAprovado: false, pausaHoras: 12 };
      }
      if (mConversa[2] === '/responder') {
        if (!janela(c).aberta) throw erro(409, 'Passaram mais de 24 horas da última mensagem do cliente.');
        c.mensagens.push({ id: proximoId++, autor: 'equipe', texto: corpo.texto, criado_em: Date.now(), usuario_nome: 'Você' });
        c.agente_ativo = false;
        return { ok: true, conversa: resumo(c) };
      }
      c.agente_ativo = corpo.ativo === true;
      return { conversa: resumo(c) };
    }

    if (rota === 'GET /api/ajustes') return { posts_ativos: postsAtivos, ...agentes[0].posts };
    if (rota === 'POST /api/ajustes') {
      postsAtivos = corpo.posts_ativos;
      return { posts_ativos: postsAtivos };
    }
    if (rota === 'GET /api/catalogo') return { total: 148, ativos: 142, atualizado_em: agora - 3 * dia, rodando: false, feitos: 0, total_site: 0, erro: null };
    if (rota === 'POST /api/catalogo/atualizar') return { ok: true };
    if (rota === 'GET /api/posts/fila') {
      const postadosAqui = new Set(posts.filter((x) => Date.now() - x.criado_em < 7 * dia).map((x) => x.ref));
      return imoveis
        .filter((i) => i.prioridade !== -1 && !postadosAqui.has(i.ref))
        .map((i) => ({ ...i, pontos: i.pontos + (i.prioridade === 1 ? 50 : 0), motivos: i.prioridade === 1 ? ['Priorizado por você', ...i.motivos] : i.motivos }))
        .sort((a, b) => b.pontos - a.pontos);
    }
    if (rota === 'GET /api/posts') return posts.map((x) => ({ ...x, pagina_nome: nomeCanal(x.pagina_id) })).sort((a, b) => b.criado_em - a.criado_em);
    if (rota === 'POST /api/imoveis/prioridade') {
      imoveis.find((i) => i.ref === corpo.ref).prioridade = corpo.valor;
      return { ok: true };
    }
    if (rota === 'POST /api/posts/previa') {
      await new Promise((ok) => setTimeout(ok, 600));
      const lista = await pedir(`/api/posts/fila?agente_id=bia&pagina_id=${corpo.pagina_id}`);
      const i = corpo.ref ? imoveis.find((x) => x.ref === corpo.ref) : lista[0];
      const pagina = nomeCanal(corpo.pagina_id);
      return { ref: i.ref, titulo: i.titulo, url: i.url, pagina, fotos: [i.foto, ...imoveis.filter((x) => x !== i).slice(0, 3).map((x) => x.foto)], texto: textoDoPost(i, pagina) };
    }
    if (rota === 'POST /api/posts/publicar') {
      const i = imoveis.find((x) => x.ref === corpo.ref);
      posts.push({ id: posts.length + 1, agente_id: 'bia', pagina_id: corpo.pagina_id, ref: corpo.ref, titulo: i?.titulo, status: 'publicado', fb_post_id: null, criado_em: Date.now() });
      return { id: posts.length, fb_post_id: null, ref: corpo.ref };
    }

    if (rota === 'GET /api/custos') return custos(q('agente_id'));

    if (rota === 'GET /api/usuarios') return usuarios;
    if (rota === 'POST /api/usuarios') {
      if (usuarios.some((u) => u.email === String(corpo.email).toLowerCase())) throw erro(409, 'Já existe um acesso com esse e-mail.');
      usuarios.push({ id: usuarios.length + 1, nome: corpo.nome, email: String(corpo.email).toLowerCase(), papel: corpo.papel, agentes: corpo.papel === 'nodus' ? [] : corpo.agentes, criado_em: Date.now(), ultimo_acesso: null });
      return { id: usuarios.length, senhaProvisoria: 'demo-sem-senha' };
    }
    const mUsuario = /^\/api\/usuarios\/(\d+)(\/remover)?$/.exec(p);
    if (mUsuario && metodo === 'POST') {
      const i = usuarios.findIndex((u) => u.id === Number(mUsuario[1]));
      if (mUsuario[2]) {
        usuarios.splice(i, 1);
        return { ok: true };
      }
      Object.assign(usuarios[i], { nome: corpo.nome ?? usuarios[i].nome, papel: corpo.papel ?? usuarios[i].papel, agentes: corpo.agentes ?? usuarios[i].agentes });
      return { ok: true, senhaProvisoria: corpo.novaSenha ? 'demo-sem-senha' : null };
    }
    throw erro(404, `A demonstração não tem ${rota}.`);
  }

  window.NODUS_DEMO = { pedir };
})();
