// Simulador de financiamento do agente: contas conferidas à mão e a tabela num lugar só.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codigoDaFerramenta, simular, TABELA } from '../n8n/credito.js';

const HOJE = new Date('2027-01-10T12:00:00Z');
const conta = (pedido) => simular(pedido, TABELA, HOJE);

test('parcela: Price e SAC batem com a fórmula, e a taxa vem da linha mais barata que serve', () => {
  // 300 mil com 60 mil de entrada: 240 mil em 420 meses a 7,5% ao ano (0,625% ao mês).
  const r = conta({ valor_imovel: 300000, entrada: 60000, renda_familiar: 7000, tres_anos_fgts: false });
  assert.match(r, /Minha Casa Minha Vida, Faixa 3: juros de 7,5% ao ano/);
  assert.match(r, /Financia R\$ 240\.000 em 35 anos/);
  assert.match(r, /R\$ 1\.618 \(parcela fixa\)/); // 240000*0,00625/(1-1,00625^-420)
  assert.match(r, /começa em R\$ 2\.071 e cai todo mês/); // 240000/420 + 240000*0,00625
  assert.match(r, /30% da renda são R\$ 2\.100: cabe/);
});

test('com 3 anos de FGTS a taxa cai; renda baixa com casa acima do teto da faixa usa a linha de cima', () => {
  assert.match(conta({ valor_imovel: 300000, entrada: 60000, renda_familiar: 7000, tres_anos_fgts: true }), /juros de 7% ao ano/);
  assert.match(conta({ valor_imovel: 200000, entrada: 40000, renda_familiar: 3000, tres_anos_fgts: false }), /Faixa 1: juros de 5,25% ao ano/);
  assert.match(conta({ valor_imovel: 300000, entrada: 60000, renda_familiar: 3000, tres_anos_fgts: false }), /Faixa 3: juros de 8,16% ao ano/);
  // Pró-Cotista: imóvel novo com 20% de entrada; usado só com metade do valor e renda até R$ 12 mil. Sem saber, vale a regra do usado.
  assert.match(conta({ valor_imovel: 500000, entrada: 200000, renda_familiar: 20000, tres_anos_fgts: true, imovel_novo: true }), /Pró-Cotista: juros de 8,66% ao ano/);
  assert.match(conta({ valor_imovel: 500000, entrada: 200000, renda_familiar: 20000, tres_anos_fgts: true }), /SBPE/);
  assert.match(conta({ valor_imovel: 420000, entrada: 220000, renda_familiar: 9000, tres_anos_fgts: true }), /Pró-Cotista/);
  // Classe Média no Centro-Oeste: 10% até a Caixa confirmar se o corte para 9% vale aqui.
  assert.match(conta({ valor_imovel: 500000, entrada: 100000, renda_familiar: 11000, tres_anos_fgts: true }), /Classe Média: juros de 10% ao ano/);
  assert.match(conta({ valor_imovel: 900000, entrada: 200000, renda_familiar: 30000, tres_anos_fgts: false }), /SBPE.*juros de 11,49% ao ano/);
});

test('entrada curta, renda curta e idade: diz o que falta, sem prometer aprovação', () => {
  const semEntrada = conta({ valor_imovel: 300000, entrada: 10000, renda_familiar: 7000, tres_anos_fgts: false });
  assert.match(semEntrada, /entrada mínima costuma ser 20%: R\$ 60\.000\. Faltam R\$ 50\.000/i);
  const pouca = conta({ valor_imovel: 300000, entrada: 60000, renda_familiar: 5500, tres_anos_fgts: false });
  assert.match(pouca, /30% da renda são R\$ 1\.650: cabe/);
  const curta = conta({ valor_imovel: 390000, entrada: 78000, renda_familiar: 5500, tres_anos_fgts: false });
  assert.match(curta, /não cabe.*financia até R\$ 244\.\d{3}/s);
  assert.match(conta({ valor_imovel: 300000, entrada: 60000, renda_familiar: 9000, idade: 60 }), /em 20 anos/);
  assert.match(curta, /quem aprova é o banco/i);
});

test('só a renda: diz até quanto financia; sem renda: pede; tabela velha: avisa', () => {
  assert.match(conta({ renda_familiar: 7000 }), /financia até R\$ 311\.\d{3}/);
  assert.match(conta({ valor_imovel: 300000 }), /falta a renda/i);
  assert.doesNotMatch(conta({ renda_familiar: 7000 }), /tabela antiga/i);
  assert.match(simular({ renda_familiar: 7000 }, TABELA, new Date('2027-08-01')), /tabela antiga/i);
});

test('o código que vai para o n8n é este mesmo e devolve texto', () => {
  const rodar = new Function('query', codigoDaFerramenta());
  const r = rodar({ valor_imovel: 300000, entrada: 60000, renda_familiar: 7000, tres_anos_fgts: false });
  assert.equal(typeof r, 'string');
  assert.match(r, /R\$ 1\.618/);
});
