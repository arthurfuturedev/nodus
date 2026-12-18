// CNPJ: conferência dos dígitos e busca dos dados públicos na BrasilAPI (só para preencher o cadastro).

export const SEGMENTOS = {
  imobiliaria: 'Imobiliária',
  alimentacao: 'Alimentação',
  madeireira: 'Madeireira',
  comercio: 'Comércio',
  servicos: 'Serviços',
  saude: 'Saúde',
  outro: 'Outro',
};

export const limparCnpj = (s) => String(s ?? '').replace(/\D/g, '');

export function cnpjValido(s) {
  const c = limparCnpj(s);
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const digito = (n) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const soma = pesos.reduce((t, p, i) => t + p * Number(c[i]), 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return digito(12) === Number(c[12]) && digito(13) === Number(c[13]);
}

export function formatarCnpj(s) {
  const c = limparCnpj(s);
  return c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(s ?? '');
}

/** Segmento sugerido pela atividade principal (CNAE). */
export function segmentoDoCnae(codigo) {
  const c = limparCnpj(codigo);
  if (c.startsWith('68')) return 'imobiliaria';
  if (c.startsWith('56')) return 'alimentacao';
  if (/^(16|4671|4744)/.test(c)) return 'madeireira';
  if (/^(86|87|75)/.test(c)) return 'saude';
  if (/^(45|46|47)/.test(c)) return 'comercio';
  if (/^(69|70|71|73|74|82|96)/.test(c)) return 'servicos';
  return 'outro';
}

const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
const titulo = (s) =>
  String(s || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ');

function telefone(t) {
  const d = limparCnpj(t);
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  return d || null;
}

/** Dados públicos do CNPJ, já no formato do cadastro. A busca só preenche o formulário; nada é gravado aqui. */
export async function buscarCnpj(cnpj, fetchImpl = fetch) {
  const c = limparCnpj(cnpj);
  if (!cnpjValido(c)) throw Object.assign(new Error('CNPJ inválido: confira os números.'), { status: 400 });
  // A BrasilAPI recusa (429) quem chega sem User-Agent próprio; a Minha Receita tem os mesmos campos e serve de reserva.
  const fontes = [`https://brasilapi.com.br/api/cnpj/v1/${c}`, `https://minhareceita.org/${c}`];
  let r;
  let falha = '';
  for (const url of fontes) {
    try {
      r = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': 'PainelNodus/1.0 (cadastro de clientes)' }, signal: AbortSignal.timeout(8000) });
    } catch (e) {
      falha = e.cause?.code || e.name;
      r = null;
      continue;
    }
    if (r.ok || r.status === 404 || r.status === 400) break;
    falha = String(r.status);
  }
  if (r?.status === 404 || r?.status === 400) throw Object.assign(new Error('Não achei esse CNPJ na Receita.'), { status: 404 });
  if (!r?.ok) throw Object.assign(new Error(`A consulta do CNPJ falhou (${falha}). Preencha à mão ou tente de novo.`), { externo: true });
  const d = await r.json();
  const rua = [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(' ');
  const cep = limparCnpj(d.cep);
  return {
    cnpj: c,
    razao_social: d.razao_social || '',
    nome: titulo(d.nome_fantasia || d.razao_social),
    segmento: segmentoDoCnae(d.cnae_fiscal),
    atividade: d.cnae_fiscal_descricao || '',
    endereco: [titulo(rua), d.numero, titulo(d.complemento), titulo(d.bairro)].filter(Boolean).join(', '),
    cidade: titulo(d.municipio),
    uf: String(d.uf || '').toUpperCase(),
    cep: cep.length === 8 ? `${cep.slice(0, 5)}-${cep.slice(5)}` : cep,
    telefone: telefone(d.ddd_telefone_1),
    email: d.email ? String(d.email).toLowerCase() : null,
    situacao: d.descricao_situacao_cadastral || null,
    abertura: d.data_inicio_atividade || null,
  };
}
