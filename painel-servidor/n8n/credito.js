// Tabela e simulador de financiamento do agente. É o ÚNICO lugar com taxas e tetos: as instruções do agente mandam usar a ferramenta.
// Mudou a regra da Caixa? Mude a TABELA aqui (ou no nó "Simular parcela" do n8n) e a data em "conferida_em".

export const TABELA = {
  vale_desde: '2027-01-04', // Resolução CCFGTS 1.171/2026
  conferida_em: '2026-12-30',
  // Da mais barata para a mais cara. Taxas nominais ao ano, Centro-Oeste. teto = valor máximo do imóvel.
  // Vale a primeira linha em que a renda e o valor do imóvel cabem.
  linhas: [
    { nome: 'Minha Casa Minha Vida, Faixa 1', renda_ate: 2160, teto: 240000, com_fgts: 4.25, sem_fgts: 4.75 },
    { nome: 'Minha Casa Minha Vida, Faixa 1', renda_ate: 2850, teto: 240000, com_fgts: 4.5, sem_fgts: 5 },
    { nome: 'Minha Casa Minha Vida, Faixa 1', renda_ate: 3200, teto: 240000, com_fgts: 4.75, sem_fgts: 5.25 },
    { nome: 'Minha Casa Minha Vida, Faixa 2', renda_ate: 3500, teto: 240000, com_fgts: 5, sem_fgts: 5.5 },
    { nome: 'Minha Casa Minha Vida, Faixa 2', renda_ate: 4000, teto: 240000, com_fgts: 5.5, sem_fgts: 6 },
    { nome: 'Minha Casa Minha Vida, Faixa 2', renda_ate: 5000, teto: 240000, com_fgts: 6.5, sem_fgts: 7 },
    { nome: 'Minha Casa Minha Vida, Faixa 3', renda_de: 5000.01, renda_ate: 7600, teto: 400000, com_fgts: 7, sem_fgts: 7.5 },
    { nome: 'Minha Casa Minha Vida, Faixa 3', renda_ate: 9600, teto: 400000, com_fgts: 7.66, sem_fgts: 8.16 },
    // Imóvel usado: só com metade do valor de entrada e renda até 12 mil.
    { nome: 'Caixa Pró-Cotista', teto: 1000000, com_fgts: 8.66, so_com_fgts: true, usado: { entrada: 0.5, renda_ate: 12000 }, tr: true },
    // O corte para 9% (renda até 11.600) pode valer só no Norte e no Nordeste: até a Caixa confirmar, fica a taxa maior.
    { nome: 'Minha Casa Minha Vida, Classe Média', renda_ate: 13000, teto: 600000, com_fgts: 10, sem_fgts: 10 },
    { nome: 'SBPE (crédito comum da Caixa)', com_fgts: 11.49, sem_fgts: 11.49, tr: true },
  ],
  anos: 35, // prazo máximo
  idade_no_fim: 80.5, // idade máxima no fim do contrato
  entrada: 0.2, // parte do valor que costuma ficar como entrada
  renda: 0.3, // parte da renda que cabe na parcela
};

/** Roda dentro do n8n: não pode usar nada de fora dela. Devolve sempre um texto, que só o agente lê. */
export function simular(pedido, tabela, hoje) {
  const numero = (v) => {
    const s = String(v ?? '').toLowerCase();
    const n = Number((s.match(/[\d.,]+/) || [''])[0].replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    return n > 0 ? n * (/\bmil\b/.test(s) && n < 10000 ? 1000 : 1) : 0;
  };
  const dinheiro = (v) => `R$ ${String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, '.')}`;
  const valor = numero(pedido.valor_imovel);
  const entrada = numero(pedido.entrada);
  const renda = numero(pedido.renda_familiar);
  const idade = numero(pedido.idade);
  const fgts = pedido.tres_anos_fgts === true || pedido.tres_anos_fgts === 'true';
  if (!renda) return 'Falta a renda da família (somada, antes dos descontos). Pergunte ao cliente e simule de novo.';

  const novo = pedido.imovel_novo === true || pedido.imovel_novo === 'true';
  // Sem saber se é novo, vale a regra do usado, que é a mais dura: melhor surpreender para menos.
  const serveUsado = (l) => novo || !l.usado || (valor > 0 && entrada >= valor * l.usado.entrada && renda <= l.usado.renda_ate);
  const linha = tabela.linhas.find((l) => renda >= (l.renda_de || 0) && renda <= (l.renda_ate || Infinity) && valor <= (l.teto || Infinity) && (fgts || !l.so_com_fgts) && serveUsado(l));
  const taxa = fgts ? linha.com_fgts : linha.sem_fgts;
  const anos = Math.max(Math.min(tabela.anos, numero(pedido.anos) || tabela.anos, idade ? Math.floor(tabela.idade_no_fim - idade) : tabela.anos), 1);
  const n = anos * 12;
  const juros = taxa / 1200;
  const fator = juros / (1 - (1 + juros) ** -n);
  const cabe = renda * tabela.renda;
  const alcance = Math.min(cabe / fator, (linha.teto || Infinity) * (1 - tabela.entrada));

  const saida = [`${linha.nome}: juros de ${String(taxa).replace('.', ',')}% ao ano${linha.tr ? ' mais TR' : ''} ${fgts ? '(com 3 anos de FGTS)' : '(sem 3 anos de FGTS)'}.${linha.teto ? ` Imóvel de até ${dinheiro(linha.teto)}.` : ''}`];
  if (valor) {
    const minima = valor * tabela.entrada;
    const financiado = valor - Math.max(entrada, minima);
    if (financiado <= 0) return 'Com essa entrada não precisa de financiamento: é compra à vista.';
    const fixa = financiado * fator;
    const primeira = financiado / n + financiado * juros;
    if (entrada < minima) saida.push(`A entrada mínima costuma ser ${tabela.entrada * 100}%: ${dinheiro(minima)}. Faltam ${dinheiro(minima - entrada)} (FGTS conta como entrada). A conta abaixo já usa a entrada mínima.`);
    saida.push(`Financia ${dinheiro(financiado)} em ${anos} anos. Parcela: ${dinheiro(fixa)} (parcela fixa), ou começa em ${dinheiro(primeira)} e cai todo mês. Fora seguros e taxas, que somam um pouco.`);
    saida.push(
      `30% da renda são ${dinheiro(cabe)}: ${
        primeira <= cabe ? 'cabe.' : fixa <= cabe ? 'cabe na parcela fixa; na que cai todo mês, passa um pouco no começo.' : `não cabe. Com essa renda financia até ${dinheiro(alcance)}. Precisa de mais entrada, somar a renda de outra pessoa ou um imóvel mais barato.`
      }`,
    );
  } else {
    saida.push(`Com essa renda financia até ${dinheiro(alcance)} em ${anos} anos (parcela de ${dinheiro(Math.min(cabe, alcance * fator))}). A entrada soma nesse valor.`);
  }
  if (hoje - new Date(tabela.conferida_em) > 150 * 864e5) saida.push('ATENÇÃO: tabela antiga. Diga que o corretor confirma a taxa atual.');
  saida.push('É uma estimativa: quem aprova é o banco. Diga isso ao cliente em poucas palavras.');
  return saida.join('\n');
}

/** O texto que vai dentro do nó "Simular parcela" do n8n. */
export const codigoDaFerramenta = (tabela = TABELA) =>
  `// Taxas e tetos ficam só aqui. Mudou a regra da Caixa? Altere a TABELA e a data "conferida_em".\nconst TABELA = ${JSON.stringify(tabela, null, 2)};\n\n${simular.toString()}\n\nreturn simular(query, TABELA, new Date());`;
