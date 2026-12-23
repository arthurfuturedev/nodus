// Demonstração do Painel Nodus: responde como o servidor, com empresas e conversas fictícias.
// Nada sai daqui: nenhuma mensagem é enviada e nenhum post é publicado.
(function () {
  const agora = Date.now();
  const min = 60e3;
  const hora = 60 * min;
  const dia = 24 * hora;

  let papel = 'nodus';

  const agentes = [
    {
      id: 'bia',
      nome: 'Bia',
      cliente: 'Imobiliária Horizonte',
      numero: '5511900000001',
      assinatura: 500,
      canais: [
        { id: 'p1', nome: 'Rafael Corretor', tipo: 'messenger' },
        { id: 'p2', nome: 'Carla Imóveis', tipo: 'messenger' },
      ],
      temPosts: true,
      temPaginas: true,
      conhecimento: true,
      posts: { horario: '11:00', dias: [0, 1, 2, 3, 4, 5], fuso: 'America/Sao_Paulo', semSabado: true },
    },
    {
      id: 'ana',
      nome: 'Ana',
      cliente: 'Sabor da Serra Delivery',
      numero: '5519900000002',
      assinatura: 400,
      canais: [{ id: 'w1', nome: 'WhatsApp do delivery', tipo: 'whatsapp', numero: '5519900000002' }],
      temPosts: false,
      temPaginas: false,
      conhecimento: true,
      posts: null,
    },
    {
      id: 'nilo',
      nome: 'Nilo',
      cliente: 'Madeireira Pinheiro',
      numero: '5565900000003',
      assinatura: 397,
      canais: [{ id: 'w2', nome: 'WhatsApp da madeireira', tipo: 'whatsapp', numero: '5565900000003', temToken: false }],
      temPosts: false,
      temPaginas: false,
      conhecimento: true,
      posts: null,
    },
  ];
  // Mensalidade por mês, com a mesma regra do servidor: o valor novo vale do mês escolhido em diante.
  const mesEm = (n) => {
    const d = new Date();
    return new Date(Date.UTC(d.getFullYear(), d.getMonth() + n, 15)).toISOString().slice(0, 7);
  };
  function mudarMensalidade(a, valor, desde = mesEm(0)) {
    a.mensalidades = (a.mensalidades || []).filter((m) => m.mes < desde);
    if (a.mensalidades.at(-1)?.valor !== valor) a.mensalidades.push({ mes: desde, valor });
    a.assinatura = a.mensalidades.findLast((m) => m.mes <= mesEm(0))?.valor ?? 0;
  }
  for (const a of agentes) mudarMensalidade(a, a.assinatura, mesEm(-2));
  mudarMensalidade(agentes[1], 450, mesEm(2));
  let escopo = ''; // empresa em que a equipe está "dentro" (cabeçalho x-empresa no servidor de verdade)
  const meusAgentes = () => (papel === 'nodus' ? agentes.filter((a) => !escopo || empresaDoAgente[a.id] === escopo) : agentes.filter((a) => a.id === 'bia'));
  const vejo = (agente_id) => meusAgentes().some((a) => a.id === agente_id);
  const nomeAgente = (id) => agentes.find((a) => a.id === id).nome;
  const nomeCanal = (id) => agentes.flatMap((a) => a.canais).find((c) => c.id === id).nome;

  let proximoId = 1;
  const conversas = [];
  function conversa(agente_id, pagina_id, canal, contato_nome, msgs, { agenteAtivo = true, naoLidas = 0, passadoEm = null, telefone = null, resumo = null, notas = [], pessoas = [], lead = null } = {}) {
    const c = {
      id: proximoId++, agente_id, pagina_id, canal, contato_id: `c${proximoId}`, contato_nome, agente_ativo: agenteAtivo, nao_lidas: naoLidas, humano_em: passadoEm,
      telefone, resumo, resumo_por: resumo ? 'agente' : null, resumo_em: resumo ? passadoEm || agora - hora : null, pessoas, mensagens: [],
      lead_temperatura: lead?.[0] || null, lead_motivo: lead?.[1] || null, lead_orcamento: lead?.[2] || null, lead_interesse: lead?.[3] || null,
      lead_manual: Boolean(lead?.[4]), lead_em: lead ? agora - 5 * min : null,
      notas: notas.map(([texto, quando, usuario_nome, usuario_id]) => ({ id: proximoId++, texto, criado_em: agora + quando, usuario_nome, usuario_id })),
    };
    // A pausa conta da passagem ou da última resposta da equipe, como no servidor.
    if (passadoEm) c.agente_ativo = false;
    const primeira = msgs.find(([autor]) => autor === 'equipe');
    c.marcos = [
      ...(passadoEm ? [{ tipo: 'passou', quem: nomeAgente(agente_id), em: passadoEm }] : []),
      ...(primeira ? [{ tipo: 'assumiu', quem: primeira[3], em: agora + primeira[2] - 1000 }] : []),
    ];
    c.pausado_em = c.agente_ativo ? null : passadoEm || agora + (msgs.findLast(([autor]) => autor === 'equipe')?.[2] ?? 0);
    for (const [autor, texto, quando, usuario_nome, anexos] of msgs) c.mensagens.push({ id: proximoId++, autor, texto, criado_em: agora + quando, usuario_nome: usuario_nome || null, anexos: anexos || null });
    conversas.push(c);
  }

  conversa('bia', 'p1', 'messenger', 'Mariana Lopes', [
    ['cliente', 'Boa tarde! Vi a casa de 2 quartos no Jardim das Flores. Ainda está disponível?', -52 * min],
    ['agente', 'Boa tarde, Mariana! Está sim. É a de 2 quartos com suíte, pronta para morar, por R$ 285 mil.', -51 * min],
    ['agente', 'Ela entra no Minha Casa Minha Vida. Quer que eu veja quanto ficaria a parcela pra você?', -51 * min],
    ['cliente', 'Quero sim. Eu ganho uns 4 mil por mês, meu marido também trabalha. Tem outras nessa faixa?', -40 * min],
    ['agente', 'Mandou 3 imóveis', -40 * min, null, { cards: [
      { titulo: 'Casa • R$ 285.000', subtitulo: '2 quartos • 1 suíte • 78 m² • Jardim das Flores', link: 'https://exemplo.com/imovel/101', foto: foto('#62d6e3', '#a99cff') },
      { titulo: 'Casa • R$ 299.000', subtitulo: '2 quartos • 70 m² • quintal • Vila Nova', link: 'https://exemplo.com/imovel/104', foto: foto('#4ade95', '#62d6e3') },
      { titulo: 'Apartamento • R$ 265.000', subtitulo: '2 quartos • 58 m² • Centro', link: 'https://exemplo.com/imovel/107', foto: foto('#a99cff', '#f2b65a') },
    ] }],
    ['agente', 'Somando a renda dos dois, vocês entram numa faixa boa, com taxa bem menor que a do financiamento comum. Pra simular certinho preciso só da idade de vocês e se algum tem FGTS.', -39 * min],
    ['cliente', 'Tenho 31 e ele 34. Os dois têm FGTS', -6 * min],
  ], {
    naoLidas: 1,
    lead: ['QUENTE', 'Renda somada compatível, os dois têm FGTS', 'Renda familiar ~R$ 8 mil; FGTS dos dois', 'Casa 2 quartos até R$ 300 mil, MCMV'],
  });
  conversa('bia', 'p1', 'messenger', 'Diego Martins', [
    ['cliente', 'Vocês aceitam carro como parte do pagamento no apartamento do Centro?', -3 * hora],
    ['agente', 'Oi, Diego! Vou confirmar com o corretor e já te retorno.', -3 * hora + min],
    ['equipe', 'Oi Diego, aqui é o Rafael. O proprietário avalia sim, depende do carro. Qual modelo e ano?', -2 * hora, 'Rafael'],
    ['cliente', 'Hilux 2019, 98 mil km', -25 * min],
  ], {
    agenteAtivo: false, naoLidas: 1, telefone: '(11) 98123-4567', resumo: 'Apartamento do Centro, quer dar uma Hilux 2019 como parte do pagamento.',
    notas: [['Proprietário aceita carro até R$ 150 mil. Pedir fotos da Hilux.', -100 * min, 'Rafael', 2]],
    pessoas: [{ id: 2, nome: 'Rafael', digitando: true }],
    lead: ['MORNO', 'Quer dar carro na troca, ainda avaliando', 'Carro de até R$ 150 mil como parte', 'Apartamento no Centro'],
  });
  conversa('bia', 'p2', 'messenger', 'Carla Souza', [
    ['cliente', 'Gostei do sobrado com área gourmet. Dá pra ver na sexta?', -75 * min],
    ['agente', 'Dá sim, Carla! Sexta às 9h ou às 15h, qual fica melhor pra você?', -74 * min],
    ['cliente', 'Às 9h', -70 * min],
    ['agente', 'Fechado: sexta às 9h no sobrado do Parque das Árvores. Passei pro corretor, ele te chama aqui pra confirmar.', -69 * min],
  ], {
    passadoEm: agora - 69 * min,
    resumo: 'Visita marcada: sexta às 9h no sobrado do Parque das Árvores (R$ 590 mil). Renda familiar ainda não informada.',
    notas: [['Liguei às 10h, caixa postal. Tentar de novo à tarde.', -40 * min, 'Você (demonstração)', 1]],
    lead: ['QUENTE', 'Visita marcada para sexta', null, 'Sobrado com área gourmet, Parque das Árvores', true],
  });
  conversa('bia', 'p2', 'messenger', 'Patrícia Nunes', [
    ['cliente', 'Oi, tem terreno em condomínio fechado?', -26 * hora],
    ['agente', 'Oi, Patrícia! Tenho opções sim. Você procura em qual região da cidade?', -26 * hora + min],
  ], { lead: ['FRIO', 'Só perguntou se tem terreno, não respondeu mais', null, 'Terreno em condomínio fechado'] });
  conversa('ana', 'w1', 'whatsapp', 'João Pedro', [
    ['cliente', 'Boa noite, ainda dá tempo de pedir?', -18 * min],
    ['agente', 'Boa noite, João! Dá sim, a cozinha fecha às 23h. O cardápio está aqui: saborda.serra/cardapio', -17 * min],
    ['cliente', 'Quero 2 x-tudo e uma coca 2 litros', -9 * min],
    ['agente', 'Anotado: 2 x-tudo e 1 Coca-Cola 2 L, total R$ 64,00. Retira ou entrega?', -9 * min],
    ['cliente', 'Entrega. Rua das Palmeiras, 120', -2 * min],
  ], { naoLidas: 2, telefone: '+55 19 99876-5432' });
  conversa('ana', 'w1', 'whatsapp', 'Luciana', [
    ['cliente', 'Vocês têm opção sem glúten?', -5 * hora],
    ['agente', 'Oi, Luciana! Temos o bowl de frango e a salada da casa, os dois sem glúten.', -5 * hora + min],
  ]);

  // Respostas rápidas e dados da empresa (aba Empresa).
  let respostas = [
    { id: proximoId++, agente_id: 'bia', atalho: 'endereco', texto: 'Oi {nome}! A Imobiliária Horizonte fica na Av. Paulista, 1000, sala 12. Atendemos de segunda a sexta, das 9h às 18h.' },
    { id: proximoId++, agente_id: 'bia', atalho: 'agendar', texto: '{nome}, posso agendar sua visita. Qual dia e horário ficam melhores pra você? Atendemos de segunda a sexta (na sexta, até as 17h).' },
    { id: proximoId++, agente_id: 'bia', atalho: 'tabela', texto: 'Segue a tabela de imóveis disponíveis: horizonte.exemplo/tabela. Qualquer dúvida, é só chamar. {atendente}' },
    { id: proximoId++, agente_id: 'ana', atalho: 'cardapio', texto: 'O cardápio completo está aqui: saborda.serra/cardapio' },
  ];
  const CAMPOS = [
    { id: 'sobre', rotulo: 'Sobre a empresa', dica: 'O que vocês fazem, desde quando, o que os diferencia.', max: 1200 },
    { id: 'horario', rotulo: 'Horário de atendimento', dica: 'Ex.: segunda a sexta, das 8h às 18h. Sábado fechado.', max: 400 },
    { id: 'endereco', rotulo: 'Endereço', dica: 'Rua, número, bairro e cidade. Um ponto de referência ajuda.', max: 400 },
    { id: 'pagamentos', rotulo: 'Formas de pagamento', dica: 'Pix, cartão, boleto, financiamento, entrada mínima.', max: 600 },
    { id: 'links', rotulo: 'Links úteis', dica: 'Site, catálogo, cardápio, Instagram. Um por linha.', max: 600 },
    { id: 'regras', rotulo: 'Regras do atendimento', dica: 'O que o agente nunca deve prometer, prazos, taxa de entrega, política de troca.', max: 1500 },
    { id: 'outras', rotulo: 'Perguntas frequentes e outras informações', dica: 'Uma pergunta e a resposta por linha.', max: 2000 },
  ];
  const conhecimento = {
    bia: {
      valores: {
        sobre: 'Imobiliária em São Paulo desde 2009. Casas e apartamentos para venda, com foco em Minha Casa Minha Vida.',
        horario: 'Segunda a sexta, das 9h às 18h. Sexta, visitas só até as 17h. Sábado fechado.',
        endereco: 'Av. Paulista, 1000, sala 12, Bela Vista, São Paulo.',
        pagamentos: 'Financiamento Caixa (MCMV, SBPE, Pró-Cotista), FGTS na entrada, à vista com desconto a combinar.',
        regras: 'Nunca prometer aprovação de crédito. Não passar o endereço exato do imóvel antes da visita agendada.',
      },
      atualizado_em: agora - 3 * dia,
      atualizado_por: 'Rafael',
    },
  };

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
    { id: 3, agente_id: 'bia', pagina_id: 'p2', ref: '23', titulo: 'Casa alto padrão com piscina', status: 'erro', erro: 'Token da Página expirou ou é inválido. Gere um novo e atualize o agentes.json.', fb_post_id: null, criado_em: agora - 50 * hora },
  ];
  let postsAtivos = true;
  const usuarios = [
    { id: 1, nome: 'Você (demonstração)', email: 'voce@nodus.exemplo', papel: 'nodus', dono: true, agentes: [], criado_em: agora - 30 * dia, ultimo_acesso: agora },
    { id: 4, nome: 'Sócio', email: 'socio@nodus.exemplo', papel: 'nodus', dono: true, agentes: [], criado_em: agora - 30 * dia, ultimo_acesso: agora - 5 * hora },
    { id: 2, nome: 'Rafael', email: 'rafael@horizonte.exemplo', papel: 'cliente', agentes: ['bia'], criado_em: agora - 20 * dia, ultimo_acesso: agora - 2 * hora },
    { id: 3, nome: 'Seu Zé (dono)', email: 'ze@saborda.exemplo', papel: 'cliente', agentes: ['ana'], criado_em: agora - 10 * dia, ultimo_acesso: null },
  ];


  // Empresas (área dos donos).
  const empresas = [
    { id: 'imobiliaria-horizonte', nome: 'Imobiliária Horizonte', razao_social: 'HORIZONTE NEGOCIOS IMOBILIARIOS LTDA', cnpj: '11222333000181', segmento: 'imobiliaria', status: 'ativa', responsavel: 'Carla Mendes', telefone: '(11) 3333-0000', email: 'contato@horizonte.exemplo', endereco: 'Rua das Acácias, 120, Centro', cidade: 'Campinas', uf: 'SP', cep: '13010-000', vencimento: 10, observacoes: '', criado_em: agora - 95 * dia, atualizado_em: agora - 3 * dia },
    { id: 'sabor-da-serra', nome: 'Sabor da Serra Delivery', razao_social: 'SABOR DA SERRA ALIMENTOS LTDA', cnpj: null, segmento: 'alimentacao', status: 'ativa', responsavel: 'José Ramos', telefone: '(19) 99000-0002', email: null, endereco: null, cidade: 'Holambra', uf: 'SP', cep: null, vencimento: 5, observacoes: '', criado_em: agora - 40 * dia, atualizado_em: agora - 9 * dia },
    { id: 'madeireira-pinheiro', nome: 'Madeireira Pinheiro', razao_social: 'MADEIREIRA PINHEIRO LTDA', cnpj: null, segmento: 'madeireira', status: 'implantacao', responsavel: null, telefone: null, email: null, endereco: null, cidade: 'Tangará da Serra', uf: 'MT', cep: null, vencimento: null, observacoes: 'Quer atendimento no WhatsApp e orçamento de tábuas.', criado_em: agora - 2 * dia, atualizado_em: agora - 2 * dia },
  ];
  const empresaDoAgente = { bia: 'imobiliaria-horizonte', ana: 'sabor-da-serra', nilo: 'madeireira-pinheiro' };
  const empresaDoUsuario = { 2: 'imobiliaria-horizonte', 3: 'sabor-da-serra' };
  const documentos = [
    { id: 1, empresa_id: 'imobiliaria-horizonte', nome: 'Cartão CNPJ', tipo: 'cnpj', mime: 'application/pdf', tamanho: 108400, criado_em: agora - 90 * dia, usuario_nome: 'Você' },
    { id: 2, empresa_id: 'imobiliaria-horizonte', nome: 'Contrato social', tipo: 'contrato', mime: 'application/pdf', tamanho: 1320000, criado_em: agora - 90 * dia, usuario_nome: 'Você' },
  ];
  const SEG = { imobiliaria: 'Imobiliária', alimentacao: 'Alimentação', madeireira: 'Madeireira', comercio: 'Comércio', servicos: 'Serviços', saude: 'Saúde', outro: 'Outro' };
  const fmtCnpj = (c) => (c ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : '');
  const agentesDe = (id) => agentes.filter((a) => empresaDoAgente[a.id] === id);
  const acessosDe = (id) => usuarios.filter((u) => empresaDoUsuario[u.id] === id).map((u) => ({ ...u, empresa_id: id }));
  function passosDe(e) {
    const ags = agentesDe(e.id);
    return [
      { chave: 'dados', rotulo: 'Dados da empresa e CNPJ', feito: Boolean(e.cnpj && e.responsavel) },
      { chave: 'agente', rotulo: 'Agente cadastrado', feito: ags.length > 0 },
      { chave: 'fluxo', rotulo: 'Fluxo do n8n ligado', feito: ags.length > 0 && ags.every((a) => a.fluxo) },
      { chave: 'pagina', rotulo: 'Canal com token no painel', feito: ags.some((a) => a.canais.some((c) => c.temToken !== false)) },
      { chave: 'acesso', rotulo: 'Acesso do cliente criado', feito: acessosDe(e.id).length > 0 },
      { chave: 'conversa', rotulo: 'Primeira conversa recebida', feito: conversas.some((c) => empresaDoAgente[c.agente_id] === e.id) },
    ];
  }
  const baseEmpresa = (e) => ({ ...e, tem_logo: false, cnpj_formatado: fmtCnpj(e.cnpj), segmento_nome: SEG[e.segmento], mensalidade: agentesDe(e.id).reduce((n, a) => n + a.assinatura, 0) });
  // Uma conta só para todas as telas, como no servidor: o que cada um usou, a taxa, a parte da VPS e a sobra.
  // Empresa em implantação ou arquivada não paga VPS nem tem sobra: o gasto de IA dela sai da sobra total da Nodus.
  const PESOS = { bia: 0.62, ana: 0.38, nilo: 0.04 };
  const situacaoDoAgente = (a) => empresas.find((e) => e.id === empresaDoAgente[a.id])?.status || 'ativa';
  const naSobra = (a) => !['implantacao', 'arquivada'].includes(situacaoDoAgente(a));
  function contaDe(lista, { daNodus = false } = {}) {
    const f = lista.reduce((s, a) => s + (PESOS[a.id] || 0), 0);
    const iaDe = (l) => l.reduce((s, a) => s + 61.4 * (PESOS[a.id] || 0), 0);
    const ativos = lista.filter(naSobra);
    const totalAtivos = agentes.filter(naSobra).length;
    const valor = ativos.reduce((s, a) => s + a.assinatura, 0);
    const taxaCobranca = valor * 0.0499;
    const vps = totalAtivos ? (42.99 * ativos.length) / totalAtivos : daNodus ? 42.99 : 0;
    const ia = iaDe(ativos);
    const implantacao = iaDe(lista.filter((a) => situacaoDoAgente(a) === 'implantacao'));
    const arquivadas = iaDe(lista.filter((a) => situacaoDoAgente(a) === 'arquivada'));
    return { f, valor, taxaCobranca, vps, ia, implantacao, arquivadas, sobra: daNodus || ativos.length ? valor - taxaCobranca - vps - ia - implantacao - arquivadas : null };
  }
  const mesDe = (e) => {
    const lista = agentesDe(e.id);
    if (!lista.length) return null;
    const { f, ia, implantacao, arquivadas, sobra } = contaDe(lista);
    return { ia: ia + implantacao + arquivadas, sobra, conversas: Math.round(172 * f) };
  };
  const resumoEmpresa = (e) => {
    const p = passosDe(e);
    const doEmpresa = conversas.filter((c) => empresaDoAgente[c.agente_id] === e.id);
    const fila = { esperando: doEmpresa.filter((c) => resumo(c).esperando).length, quentes: doEmpresa.filter((c) => c.lead_temperatura === 'QUENTE').length };
    return { ...baseEmpresa(e), agentes: agentesDe(e.id).map((a) => ({ id: a.id, nome: a.nome })), acessos: acessosDe(e.id).length, mes: mesDe(e), fila, implantacao: { feitos: p.filter((x) => x.feito).length, total: p.length } };
  };
  const fichaEmpresa = (e) => ({
    empresa: baseEmpresa(e),
    agentes: agentesDe(e.id).map((a) => ({ ...a, fluxo: a.fluxo || 'https://n8n.exemplo/workflow/demo', canais: a.canais.map((c) => ({ ...c, temToken: c.temToken !== false })) })),
    acessos: acessosDe(e.id),
    documentos: documentos.filter((d) => d.empresa_id === e.id).sort((a, b) => b.criado_em - a.criado_em),
    implantacao: passosDe(e),
    mes: mesDe(e),
  });
  const slugDemo = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'empresa';

  const CATEGORIAS = { problema: 'Problema no agente', alteracao: 'Pedido de alteração', duvida: 'Dúvida', financeiro: 'Financeiro' };
  const chamados = [
    {
      id: 1, agente_id: 'bia', assunto: 'O agente marcou visita num sábado', categoria: 'problema', urgente: true, status: 'andamento', autor_nome: 'Rafael', criado_em: agora - 20 * hora,
      mensagens: [
        ['cliente', 'Rafael', 'Um cliente pediu visita e a Bia ofereceu sábado às 10h. A gente não trabalha no sábado.', -20 * hora],
        ['nodus', 'Arthur', 'Obrigado por avisar, Rafael. Já reforcei a regra de horários no agente. Pode testar pedindo uma visita?', -18 * hora],
      ],
      novoNodus: false, novoCliente: true,
    },
    {
      id: 2, agente_id: 'bia', assunto: 'Trocar a foto de capa dos posts', categoria: 'alteracao', urgente: false, status: 'aberto', autor_nome: 'Rafael', criado_em: agora - 3 * hora,
      mensagens: [['cliente', 'Rafael', 'Queria que os posts começassem pela foto da fachada, não da sala.', -3 * hora]],
      novoNodus: true, novoCliente: false,
    },
    {
      id: 3, agente_id: 'ana', assunto: 'Cardápio novo de dezembro', categoria: 'alteracao', urgente: false, status: 'resolvido', autor_nome: 'Seu Zé (dono)', criado_em: agora - 4 * dia,
      mensagens: [
        ['cliente', 'Seu Zé (dono)', 'Mandei o cardápio novo com as pizzas de Natal. Dá para colocar no agente?', -4 * dia],
        ['nodus', 'Arthur', 'Feito! A Ana já oferece as pizzas de Natal e os preços novos.', -4 * dia + 3 * hora],
      ],
      novoNodus: false, novoCliente: false,
    },
  ].map((c) => ({ ...c, mensagens: c.mensagens.map(([lado, usuario_nome, texto, quando], i) => ({ id: c.id * 100 + i, lado, usuario_nome, texto, criado_em: agora + quando })) }));
  const novoPraMim = (c) => (papel === 'nodus' ? c.novoNodus : c.novoCliente);
  function resumoChamado(c) {
    const a = agentes.find((x) => x.id === c.agente_id);
    const ultima = c.mensagens.at(-1);
    return { id: c.id, agente_id: c.agente_id, assunto: c.assunto, categoria: c.categoria, categoria_nome: CATEGORIAS[c.categoria], urgente: c.urgente, status: c.status, autor_nome: c.autor_nome, criado_em: c.criado_em, atualizado_em: ultima.criado_em, ultima_msg: ultima.texto, agente_nome: a.nome, cliente: a.cliente, numero: a.numero, novo: novoPraMim(c) };
  }

  let idEvento = 1000;
  const eventos = [
    ['ana', 'mensagem', 'João Pedro escreveu: "Entrega. Rua das Palmeiras, 120"', -2 * min, { conversa_id: 4 }],
    ['ana', 'resposta', 'Ana respondeu João Pedro: "Anotado: 2 x-tudo e 1 Coca-Cola 2 L, total R$ 64,00. Retira ou entrega?"', -9 * min, { conversa_id: 4, custo_usd: 0.0021 }],
    ['bia', 'mensagem', 'Mariana Lopes escreveu: "Tenho 31 e ele 34. Os dois têm FGTS"', -6 * min, { conversa_id: 1 }],
    ['bia', 'silencio', 'Bia não respondeu Diego Martins: a equipe está atendendo.', -25 * min, { conversa_id: 2 }],
    ['bia', 'mensagem', 'Diego Martins escreveu: "Hilux 2019, 98 mil km"', -25 * min, { conversa_id: 2 }],
    ['bia', 'resposta', 'Bia respondeu Mariana Lopes: "Somando a renda dos dois, vocês entram numa faixa boa, com taxa bem menor..."', -39 * min, { conversa_id: 1, custo_usd: 0.0112 }],
    ['bia', 'visita', 'Visita agendada: Roberto Alves, sexta às 9h, casa do Jardim Europa. Resumo enviado no WhatsApp da equipe.', -2 * hora, {}],
    ['bia', 'equipe', 'Rafael respondeu Diego Martins pelo painel. Bia pausou nessa conversa.', -2 * hora - 5 * min, { conversa_id: 2 }],
    ['bia', 'pausa', 'Rafael assumiu a conversa com Diego Martins.', -2 * hora - 6 * min, { conversa_id: 2 }],
    ['bia', 'chamado', 'Rafael abriu o chamado "Trocar a foto de capa dos posts".', -3 * hora, { chamado_id: 2 }],
    ['bia', 'post', 'Post publicado na Página Rafael Corretor: Casa térrea perto do centro.', -26 * hora, {}],
    ['bia', 'post', 'Post publicado na Página Carla Imóveis: Apartamento com suíte no Centro.', -26 * hora - 2 * min, {}],
    ['ana', 'erro', 'A resposta de Ana para Luciana não saiu: a Meta limitou a quantidade de chamadas. Tente de novo em alguns minutos.', -5 * hora, { nivel: 'erro', conversa_id: 5 }],
    ['bia', 'catalogo', 'Catálogo do site lido: 142 imóveis, 3 saíram do site.', -3 * dia, {}],
  ]
    .map(([agente_id, tipo, texto, quando, extra]) => ({ id: idEvento--, agente_id, tipo, texto, nivel: extra.nivel || 'info', conversa_id: extra.conversa_id || null, chamado_id: extra.chamado_id || null, custo_usd: extra.custo_usd ?? null, criado_em: agora + quando }))
    .sort((a, b) => b.criado_em - a.criado_em);

  const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status });
  const janela = (c) => {
    const ultima = [...c.mensagens].reverse().find((m) => m.autor === 'cliente')?.criado_em;
    return ultima ? { aberta: Date.now() - ultima < dia, ate: ultima + dia, humanAgentAte: c.canal === 'messenger' ? ultima + 7 * dia : null } : { aberta: false, ate: null, humanAgentAte: null };
  };
  function resumo(c) {
    const ultima = c.mensagens.at(-1);
    const a = agentes.find((x) => x.id === c.agente_id);
    const precisa_humano = !c.agente_ativo || Boolean(c.humano_em);
    const situacao = c.humano_em ? 'esperando_equipe' : c.agente_ativo ? 'ia' : ultima?.autor === 'cliente' ? 'esperando_resposta' : 'com_equipe';
    const semResposta = c.mensagens.slice(c.mensagens.findLastIndex((m) => m.autor !== 'cliente') + 1)[0]?.criado_em;
    const esperando_desde = situacao === 'esperando_equipe' ? c.humano_em : situacao === 'esperando_resposta' ? semResposta : null;
    const com_quem = situacao.startsWith('com') || situacao === 'esperando_resposta' ? c.marcos.findLast((m) => m.tipo === 'assumiu')?.quem || null : null;
    const { telefone, resumo: interesse, resumo_por, resumo_em, pessoas, lead_temperatura, lead_motivo, lead_orcamento, lead_interesse, lead_manual, lead_em } = c;
    return {
      precisa_humano, situacao, com_quem, esperando: situacao.startsWith('esperando'), esperando_desde, humano_em: c.humano_em, pausado_em: c.pausado_em,
      telefone, resumo: interesse, resumo_por, resumo_em, pessoas, notas: c.notas.length, criado_em: c.mensagens[0]?.criado_em,
      lead_temperatura, lead_motivo, lead_orcamento, lead_interesse, lead_manual, lead_em,
      id: c.id, agente_id: c.agente_id, canal: c.canal, pagina_id: c.pagina_id, contato_id: c.contato_id, contato_nome: c.contato_nome, agente_ativo: c.agente_ativo, nao_lidas: c.nao_lidas, ultima_msg: ultima?.texto, ultima_em: ultima?.criado_em, agente_nome: a.nome, cliente: a.cliente, numero: a.numero, pagina_nome: nomeCanal(c.pagina_id), janela: janela(c) };
  }
  function custos(agente_id, empresa_id) {
    let lista = empresa_id ? agentesDe(empresa_id) : agentes;
    if (agente_id) lista = agentes.filter((a) => a.id === agente_id);
    const { f: fator, ...conta } = contaDe(lista, { daNodus: !agente_id && !empresa_id });
    const comPosts = lista.some((a) => a.id === 'bia');
    const ia = conta.ia + conta.implantacao + conta.arquivadas;
    const porDia = Array.from({ length: 16 }, (_, n) => ({ dia: new Date(agora - n * dia).toISOString().slice(0, 10), reais: (2.1 + (n % 4) * 0.35) * fator, conversas: Math.round((9 + (n % 5)) * fator), chamadasPost: comPosts ? 2 : 0 }));
    const realUsd = lista.length === agentes.length ? 5.62 : null;
    return {
      mes: new Date().toISOString().slice(0, 7),
      mesEmAndamento: true,
      agentes: lista.map(({ id, nome, cliente, numero, assinatura: v }) => ({ id, nome, cliente, numero, assinatura: v })),
      cambio: { dolar: 5.71, iof: 0.035, fonte: 'dólar comercial, AwesomeAPI', em: agora - 40 * min },
      real: realUsd ? { usd: realUsd, reais: realUsd * 5.71 * 1.035, ate: agora - 15 * hora, atualizadoEm: agora - 40 * min, projecao: ia } : null,
      realLigado: true,
      realErro: null,
      porAgente: lista.map((a) => {
        const { f, sobra } = contaDe([a]);
        return { id: a.id, nome: a.nome, cliente: a.cliente, numero: a.numero, conversas: Math.round(172 * f), posts: a.id === 'bia' ? 32 : 0, ia: 35.9 * f, assinatura: a.assinatura, situacao: situacaoDoAgente(a), sobra };
      }),
      ia: { total: 35.9 * fator, projecao: ia, conversas: 35.7 * fator, posts: comPosts ? 0.21 : 0, fonteDaProjecao: realUsd ? 'real' : 'rateio' },
      conversas: { quantidade: Math.round(172 * fator), custoMedio: 0.2075 },
      posts: { publicados: comPosts ? 32 : 0, custoMedio: comPosts ? 0.0066 : null },
      assinatura: conta,
      empresa: empresa_id ? (({ id, nome, segmento, status, atualizado_em }) => ({ id, nome, segmento, status, atualizado_em, tem_logo: false }))(empresas.find((e) => e.id === empresa_id)) : undefined,
      porEmpresa: empresas
        .map((e) => {
          const meus = lista.filter((a) => empresaDoAgente[a.id] === e.id);
          if (!meus.length) return null;
          const { f, sobra } = contaDe(meus);
          const assinatura = meus.reduce((n, a) => n + a.assinatura, 0);
          return { id: e.id, nome: e.nome, segmento: e.segmento, status: e.status, tem_logo: false, atualizado_em: e.atualizado_em, agentes: meus.map((a) => a.id), assinatura, ia: 35.9 * f, sobra, conversas: Math.round(172 * f), posts: meus.some((a) => a.id === 'bia') ? 32 : 0 };
        })
        .filter(Boolean),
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

  async function pedir(caminho, { metodo = 'GET', corpo = {}, empresa = '' } = {}) {
    await new Promise((ok) => setTimeout(ok, 120));
    escopo = papel === 'nodus' ? empresa : '';
    const url = new URL(caminho, 'https://demo');
    const p = url.pathname;
    const q = (k) => url.searchParams.get(k);
    const rota = `${metodo} ${p}`;

    if (rota === 'GET /api/eu') {
      const comEmpresa = (lista) => lista.map((a) => ({ ...a, empresa_id: empresaDoAgente[a.id] || null }));
      const resumo = (id) => {
        const e = empresas.find((x) => x.id === id);
        return e ? { id: e.id, nome: e.nome, segmento: e.segmento, tem_logo: false, atualizado_em: e.atualizado_em } : null;
      };
      return papel === 'nodus'
        ? { usuario: { id: 1, nome: 'Você (demonstração)', email: 'voce@nodus.exemplo', papel: 'nodus', dono: true }, agentes: comEmpresa(meusAgentes()), empresa: escopo ? resumo(escopo) : null }
        : { usuario: { id: 2, nome: 'Rafael', email: 'rafael@horizonte.exemplo', papel: 'cliente', dono: false }, agentes: comEmpresa(meusAgentes()), empresa: resumo('imobiliaria-horizonte') };
    }
    if (/^\/api\/(custos|usuarios)/.test(p) && papel !== 'nodus') throw erro(403, 'Só a equipe Nodus pode ver isto.');
    if (rota === 'POST /api/sair' || rota === 'POST /api/senha') return { ok: true };
    if (/^\/api\/(empresas|agentes|cnpj)/.test(p) && papel !== 'nodus') throw erro(403, 'Só os donos da Nodus veem e mexem nas empresas.');
    if (rota === 'GET /api/empresas') return empresas.map(resumoEmpresa);
    if (rota === 'POST /api/empresas') {
      if (!String(corpo.nome || '').trim()) throw erro(400, 'Falta o nome da empresa.');
      const e = { id: slugDemo(corpo.nome), nome: corpo.nome, razao_social: corpo.razao_social || null, cnpj: String(corpo.cnpj || '').replace(/\D/g, '') || null, segmento: corpo.segmento || 'outro', status: 'implantacao', responsavel: corpo.responsavel || null, telefone: corpo.telefone || null, email: corpo.email || null, endereco: corpo.endereco || null, cidade: corpo.cidade || null, uf: (corpo.uf || '').toUpperCase() || null, cep: corpo.cep || null, vencimento: Number(corpo.vencimento) || null, observacoes: corpo.observacoes || '', criado_em: Date.now(), atualizado_em: Date.now() };
      if (empresas.some((x) => x.id === e.id)) e.id += '-2';
      empresas.push(e);
      return fichaEmpresa(e);
    }
    if (/^\/api\/cnpj\/\d{14}$/.test(p)) return { cnpj: p.slice(-14), razao_social: 'EMPRESA DE EXEMPLO LTDA', nome: 'Empresa de Exemplo', segmento: 'comercio', atividade: 'Comércio varejista (exemplo)', endereco: 'Avenida Brasil, 100, Centro', cidade: 'Tangará da Serra', uf: 'MT', cep: '78300-000', telefone: '(65) 3326-0000', email: null, situacao: 'ATIVA', ja_cadastrada: null };
    const mEmpresa = /^\/api\/empresas\/([a-z0-9-]+)(\/agentes|\/logo|\/documentos(?:\/(\d+)\/apagar)?)?$/.exec(p);
    if (mEmpresa) {
      const e = empresas.find((x) => x.id === mEmpresa[1]);
      if (!e) throw erro(404, 'Empresa não encontrada.');
      const sub = mEmpresa[2] || '';
      if (!sub && metodo === 'GET') return fichaEmpresa(e);
      if (!sub) {
        for (const k of ['nome', 'razao_social', 'segmento', 'status', 'responsavel', 'telefone', 'email', 'endereco', 'cidade', 'uf', 'cep', 'observacoes']) if (corpo[k] !== undefined) e[k] = corpo[k] || null;
        if (corpo.cnpj !== undefined) e.cnpj = String(corpo.cnpj || '').replace(/\D/g, '') || null;
        if (corpo.vencimento !== undefined) e.vencimento = Number(corpo.vencimento) || null;
        e.atualizado_em = Date.now();
        return fichaEmpresa(e);
      }
      if (sub === '/agentes') {
        const id = slugDemo(corpo.nome);
        agentes.push({ id, nome: corpo.nome, cliente: e.nome, numero: corpo.numero || '', assinatura: Number(corpo.assinatura) || 0, fluxo: corpo.fluxo || '', canais: (corpo.canais || []).map((c) => ({ ...c, temToken: false })), temPosts: false, temPaginas: (corpo.canais || []).some((c) => c.tipo === 'messenger'), conhecimento: Boolean(corpo.conhecimento), posts: null });
        empresaDoAgente[id] = e.id;
        mudarMensalidade(agentes.at(-1), Number(corpo.assinatura) || 0, corpo.assinatura_desde);
        return { agente: agentes.at(-1), ...fichaEmpresa(e) };
      }
      if (sub === '/logo') throw erro(400, 'Na demonstração a logo não é guardada.');
      if (sub === '/documentos') {
        const a = corpo.arquivo || {};
        documentos.push({ id: documentos.length + 1, empresa_id: e.id, nome: q('nome') || 'Documento', tipo: q('tipo') || 'outro', mime: a.tipo || 'application/pdf', tamanho: a.tamanho || 0, criado_em: Date.now(), usuario_nome: 'Você' });
        return { documento: documentos.at(-1) };
      }
      if (mEmpresa[3]) {
        documentos.splice(documentos.findIndex((d) => d.id === Number(mEmpresa[3])), 1);
        return { ok: true };
      }
    }
    const mAgente = /^\/api\/agentes\/([a-z0-9-]+)$/.exec(p);
    if (mAgente && metodo === 'POST') {
      const a = agentes.find((x) => x.id === mAgente[1]);
      if (!a) throw erro(404, 'Agente não encontrado.');
      Object.assign(a, { nome: corpo.nome ?? a.nome, numero: corpo.numero ?? a.numero, fluxo: corpo.fluxo ?? a.fluxo, conhecimento: corpo.conhecimento ?? a.conhecimento });
      if (corpo.assinatura !== undefined) mudarMensalidade(a, Number(corpo.assinatura) || 0, corpo.assinatura_desde);
      if (corpo.canais) a.canais = corpo.canais.map((c) => ({ ...c, temToken: a.canais.find((x) => x.id === c.id)?.temToken ?? false }));
      return { agente: a };
    }
    if (rota === 'POST /api/canais/token') throw erro(400, 'Na demonstração não dá para ligar Páginas.');


    if (rota === 'GET /api/conversas') {
      const busca = (q('busca') || '').toLowerCase();
      return conversas
        .filter((c) => vejo(c.agente_id) && (!q('agente_id') || c.agente_id === q('agente_id')) && (!q('pagina_id') || c.pagina_id === q('pagina_id')))
        .filter((c) => !busca || c.contato_nome.toLowerCase().includes(busca) || c.mensagens.some((m) => m.texto.toLowerCase().includes(busca)))
        .map(resumo)
        .sort((a, b) => b.ultima_em - a.ultima_em);
    }
    if (rota === 'GET /api/fila') return { esperando: conversas.filter((c) => vejo(c.agente_id) && resumo(c).esperando).length };
    const mConversa = /^\/api\/conversas\/(\d+)(\/responder|\/agente|\/notas|\/notas\/\d+\/apagar|\/contato|\/presenca|\/lead|\/apagar)?$/.exec(p);
    if (mConversa) {
      const c = conversas.find((x) => x.id === Number(mConversa[1]));
      if (!c || !vejo(c.agente_id)) throw erro(404, 'Conversa não encontrada.');
      if (mConversa[2] === '/apagar') {
        if (papel !== 'nodus') throw erro(403, 'Só os donos da Nodus apagam os dados de um contato.');
        conversas.splice(conversas.indexOf(c), 1);
        return { ok: true };
      }
      const eu = papel === 'nodus' ? { id: 1, nome: 'Você (demonstração)' } : { id: 2, nome: 'Rafael' };
      if (!mConversa[2]) {
        c.nao_lidas = 0;
        return { conversa: resumo(c), mensagens: c.mensagens, tem_mais: false, notas: c.notas, marcos: c.marcos, humanAgentAprovado: false, pausaHoras: 24 };
      }
      if (mConversa[2] === '/presenca') return { pessoas: c.pessoas };
      if (mConversa[2] === '/lead') {
        if (corpo.temperatura === null) Object.assign(c, { lead_manual: false, lead_em: null });
        else Object.assign(c, { lead_temperatura: corpo.temperatura, lead_manual: true, lead_em: Date.now() });
        return { conversa: resumo(c) };
      }
      if (mConversa[2] === '/notas') {
        c.notas.push({ id: proximoId++, texto: String(corpo.texto).trim(), criado_em: Date.now(), usuario_nome: eu.nome, usuario_id: eu.id });
        return { notas: c.notas };
      }
      if (mConversa[2].endsWith('/apagar')) {
        const id = Number(mConversa[2].split('/')[2]);
        c.notas = c.notas.filter((n) => n.id !== id);
        return { notas: c.notas };
      }
      if (mConversa[2] === '/contato') {
        c.contato_nome = corpo.contato_nome || c.contato_nome;
        c.telefone = corpo.telefone || null;
        if ((corpo.resumo || null) !== c.resumo) Object.assign(c, { resumo: corpo.resumo || null, resumo_por: 'equipe', resumo_em: Date.now() });
        return { conversa: resumo(c) };
      }
      if (mConversa[2] === '/responder') {
        if (!janela(c).aberta) throw erro(409, 'Passaram mais de 24 horas da última mensagem do cliente.');
        if (c.agente_ativo) c.marcos.push({ tipo: 'assumiu', quem: eu.nome, em: Date.now() - 1000 });
        c.mensagens.push({ id: proximoId++, autor: 'equipe', texto: corpo.texto, criado_em: Date.now(), usuario_nome: papel === 'nodus' ? 'Você' : 'Rafael' });
        c.agente_ativo = false;
        c.pausado_em = Date.now();
        c.humano_em = null;
        return { ok: true, conversa: resumo(c) };
      }
      c.agente_ativo = corpo.ativo === true;
      c.marcos.push({ tipo: c.agente_ativo ? 'devolveu' : 'assumiu', quem: eu.nome, em: Date.now() });
      c.pausado_em = c.agente_ativo ? null : Date.now();
      c.humano_em = null;
      return { conversa: resumo(c) };
    }

    if (rota === 'GET /api/respostas') return respostas.filter((r) => vejo(r.agente_id) && (!q('agente_id') || r.agente_id === q('agente_id'))).sort((a, b) => a.atalho.localeCompare(b.atalho));
    if (rota === 'POST /api/respostas') {
      if (!vejo(corpo.agente_id)) throw erro(404, 'Agente não encontrado.');
      const atalho = String(corpo.atalho || '').trim().replace(/^\/+/, '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-').replace(/[^a-z0-9_-]/g, '').slice(0, 30);
      if (!atalho) throw erro(400, 'Escreva o atalho, por exemplo endereco (sem espaço).');
      if (!String(corpo.texto || '').trim()) throw erro(400, 'Falta o campo texto.');
      const mesma = respostas.find((r) => r.agente_id === corpo.agente_id && r.atalho === atalho);
      if (mesma && mesma.id !== corpo.id) throw erro(409, `Já existe a resposta /${atalho}.`);
      const r = respostas.find((x) => x.id === corpo.id) || respostas[respostas.push({ id: proximoId++, agente_id: corpo.agente_id }) - 1];
      Object.assign(r, { atalho, texto: String(corpo.texto).trim() });
      return r;
    }
    const mResposta = /^\/api\/respostas\/(\d+)\/apagar$/.exec(p);
    if (mResposta) {
      respostas = respostas.filter((r) => r.id !== Number(mResposta[1]));
      return { ok: true };
    }
    if (p === '/api/conhecimento') {
      const id = metodo === 'GET' ? q('agente_id') : corpo.agente_id;
      if (!vejo(id)) throw erro(404, 'Agente não encontrado.');
      const k = conhecimento[id] || (conhecimento[id] = { valores: {}, atualizado_em: null, atualizado_por: null });
      let alterados = [];
      if (metodo === 'POST') {
        const novos = Object.fromEntries(CAMPOS.map((c) => [c.id, String(corpo.valores?.[c.id] || '').trim().slice(0, c.max)]));
        alterados = CAMPOS.filter((c) => (k.valores[c.id] || '') !== novos[c.id]).map((c) => c.rotulo);
        if (alterados.length) Object.assign(k, { valores: novos, atualizado_em: Date.now(), atualizado_por: papel === 'nodus' ? 'Você (demonstração)' : 'Rafael' });
      }
      const a = agentes.find((x) => x.id === id);
      const partes = CAMPOS.filter((c) => k.valores[c.id]).map((c) => `${c.rotulo}:\n${k.valores[c.id]}`);
      const texto = partes.length ? `Dados da empresa ${a.cliente}, mantidos pelo próprio cliente no painel. Use estes dados como verdade. Se o cliente perguntar algo que não está aqui, não invente: diga que vai confirmar com a equipe.\n\n${partes.join('\n\n')}` : '';
      return { campos: CAMPOS, ...k, texto, ligado: true, tokens: Math.ceil(texto.length / 3.5), alterados };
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

    if (rota === 'GET /api/custos') return custos(q('agente_id'), q('empresa_id'));
    if (rota === 'POST /api/custos/atualizar') return { ok: true };

    if (rota === 'GET /api/atividade') {
      const lista = eventos.filter((e) => vejo(e.agente_id) && (!q('agente_id') || e.agente_id === q('agente_id')) && (!q('tipo') || e.tipo === q('tipo')) && (!q('antes') || e.id < Number(q('antes'))));
      const ultimas24h = {};
      for (const e of eventos.filter((x) => vejo(x.agente_id) && (!q('agente_id') || x.agente_id === q('agente_id')) && agora - x.criado_em < dia)) ultimas24h[e.tipo] = (ultimas24h[e.tipo] || 0) + 1;
      return {
        itens: lista.slice(0, 80).map((e) => ({ ...e, agente_nome: nomeAgente(e.agente_id), cliente: agentes.find((a) => a.id === e.agente_id).cliente, custo_usd: papel === 'nodus' ? e.custo_usd : null })),
        ultimas24h,
      };
    }
    if (rota === 'GET /api/posts/pagina') {
      return [
        { id: 'f1', texto: 'Casa térrea perto do centro, 2 quartos e 90 m², por R$ 320 mil. Dá para financiar pelo Minha Casa Minha Vida. Chama no Messenger que eu simulo a parcela.', criado_em: agora - 26 * hora, foto: imoveis[1].foto, reacoes: 48, comentarios: 9, compartilhamentos: 4, link: null, do_painel: true },
        { id: 'f2', texto: 'Apartamento com suíte no Centro, pronto para morar. Aceita financiamento.', criado_em: agora - 2 * dia, foto: imoveis[3].foto, reacoes: 31, comentarios: 5, compartilhamentos: 2, link: null, do_painel: true },
        { id: 'f3', texto: 'Hoje entregamos as chaves para a família Souza! Obrigado pela confiança.', criado_em: agora - 4 * dia, foto: null, reacoes: 112, comentarios: 27, compartilhamentos: 3, link: null, do_painel: false },
      ];
    }

    if (rota === 'GET /api/chamados') {
      const status = q('status');
      return chamados
        .filter((c) => vejo(c.agente_id) && (status === 'abertos' ? c.status !== 'resolvido' : status === 'resolvidos' ? c.status === 'resolvido' : true))
        .map(resumoChamado)
        .sort((a, b) => b.atualizado_em - a.atualizado_em);
    }
    if (rota === 'POST /api/chamados') {
      const c = { id: chamados.length + 1, agente_id: corpo.agente_id, assunto: corpo.assunto, categoria: corpo.categoria, urgente: !!corpo.urgente, status: 'aberto', autor_nome: papel === 'nodus' ? 'Você' : 'Rafael', criado_em: Date.now(), novoNodus: papel !== 'nodus', novoCliente: papel === 'nodus', mensagens: [] };
      c.mensagens.push({ id: c.id * 100, lado: papel === 'nodus' ? 'nodus' : 'cliente', usuario_nome: c.autor_nome, texto: corpo.texto, criado_em: Date.now() });
      chamados.push(c);
      return resumoChamado(c);
    }
    const mChamado = /^\/api\/chamados\/(\d+)(\/mensagens|\/status)?$/.exec(p);
    if (mChamado) {
      const c = chamados.find((x) => x.id === Number(mChamado[1]));
      if (!c || !vejo(c.agente_id)) throw erro(404, 'Chamado não encontrado.');
      if (!mChamado[2]) {
        if (papel === 'nodus') c.novoNodus = false;
        else c.novoCliente = false;
        return { chamado: resumoChamado(c), mensagens: c.mensagens };
      }
      if (mChamado[2] === '/mensagens') {
        const meuLado = papel === 'nodus' ? 'nodus' : 'cliente';
        c.mensagens.push({ id: c.id * 100 + c.mensagens.length, lado: meuLado, usuario_nome: papel === 'nodus' ? 'Você' : 'Rafael', texto: corpo.texto, criado_em: Date.now() });
        if (meuLado === 'cliente' && c.status === 'resolvido') c.status = 'aberto';
        return { ok: true };
      }
      if (papel !== 'nodus' && corpo.status !== 'resolvido') throw erro(403, 'O cliente só pode encerrar o chamado.');
      c.status = corpo.status;
      return { chamado: resumoChamado(c) };
    }

    if (rota === 'GET /api/usuarios') return usuarios;
    if (rota === 'POST /api/usuarios') {
      if (usuarios.some((u) => u.email === String(corpo.email).toLowerCase())) throw erro(409, 'Já existe um acesso com esse e-mail.');
      const novoId = Math.max(...usuarios.map((u) => u.id)) + 1;
      const agentesDoNovo = corpo.empresa_id ? agentesDe(corpo.empresa_id).map((a) => a.id) : corpo.papel === 'nodus' ? [] : corpo.agentes;
      usuarios.push({ id: novoId, nome: corpo.nome, email: String(corpo.email).toLowerCase(), papel: corpo.papel, agentes: agentesDoNovo, criado_em: Date.now(), ultimo_acesso: null });
      if (corpo.empresa_id) empresaDoUsuario[novoId] = corpo.empresa_id;
      return { id: novoId, senhaProvisoria: 'demo-sem-senha' };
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

  window.NODUS_DEMO = {
    pedir,
    trocarPapel() {
      papel = papel === 'nodus' ? 'cliente' : 'nodus';
    },
  };
})();
