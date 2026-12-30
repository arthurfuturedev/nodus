// Gera o arquivo do fluxo para importar no n8n:
//   node n8n/gerar.js dados.json instrucoes.md > fluxo.json
// dados.json: { nome, agente, imobiliaria, cidade, site, vende, appId, paginas: [{ id, nome, corretor }] }
// Os dois arquivos são do cliente: guarde fora deste repositório, que é público.
import fs from 'node:fs';
import { montarFluxo } from './telles.js';

const [dados, instrucoes] = process.argv.slice(2);
if (!dados || !instrucoes) {
  console.error('Uso: node n8n/gerar.js dados.json instrucoes.md > fluxo.json');
  process.exit(1);
}
process.stdout.write(`${JSON.stringify(montarFluxo({ ...JSON.parse(fs.readFileSync(dados, 'utf8')), instrucoes: fs.readFileSync(instrucoes, 'utf8') }), null, 2)}\n`);
