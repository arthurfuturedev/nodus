// Datas no fuso da imobiliária (Cuiabá por padrão), sem dependências.

const HORA = 3600 * 1000;
export const DIA = 24 * HORA;

const formatadores = new Map();
function formatador(fuso) {
  if (!formatadores.has(fuso)) {
    formatadores.set(
      fuso,
      new Intl.DateTimeFormat('en-US', {
        timeZone: fuso,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        weekday: 'short',
      }),
    );
  }
  return formatadores.get(fuso);
}

const DIAS_SEMANA = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Partes da data no fuso: { ano, mes, dia, hora, minuto, diaSemana (0 = domingo) } */
export function partesNoFuso(ms, fuso) {
  const p = Object.fromEntries(formatador(fuso).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return {
    ano: Number(p.year),
    mes: Number(p.month),
    dia: Number(p.day),
    hora: Number(p.hour),
    minuto: Number(p.minute),
    segundo: Number(p.second),
    diaSemana: DIAS_SEMANA[p.weekday],
  };
}

/** Diferença (ms) entre o horário local do fuso e UTC naquele instante. */
function deslocamento(ms, fuso) {
  const p = partesNoFuso(ms, fuso);
  const comoUtc = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo);
  return comoUtc - Math.floor(ms / 1000) * 1000;
}

/** Instante (ms UTC) da meia-noite local de uma data no fuso. */
export function meiaNoite(ano, mes, dia, fuso) {
  const palpite = Date.UTC(ano, mes - 1, dia);
  const primeiro = palpite - deslocamento(palpite, fuso);
  return palpite - deslocamento(primeiro, fuso);
}

export function chaveDoDia(ms, fuso) {
  const p = partesNoFuso(ms, fuso);
  return `${p.ano}-${String(p.mes).padStart(2, '0')}-${String(p.dia).padStart(2, '0')}`;
}

export function horaMinuto(ms, fuso) {
  const p = partesNoFuso(ms, fuso);
  return `${String(p.hora).padStart(2, '0')}:${String(p.minuto).padStart(2, '0')}`;
}

/** Intervalo [início, fim) de um mês "AAAA-MM" no fuso. */
export function intervaloDoMes(mesTexto, fuso) {
  const [ano, mes] = mesTexto.split('-').map(Number);
  const inicio = meiaNoite(ano, mes, 1, fuso);
  const fim = mes === 12 ? meiaNoite(ano + 1, 1, 1, fuso) : meiaNoite(ano, mes + 1, 1, fuso);
  return { inicio, fim, diasNoMes: Math.round((fim - inicio) / DIA) };
}

/** O mês da conta (mensalidade, custo, situação da empresa) vira à meia-noite deste fuso. */
export const FUSO_DA_CONTA = 'America/Sao_Paulo';

export function mesAtual(ms, fuso) {
  const p = partesNoFuso(ms, fuso);
  return `${p.ano}-${String(p.mes).padStart(2, '0')}`;
}

/**
 * Para quem guarda o sábado (como a equipe da imobiliária): nada de post do pôr do sol de sexta ao fim do sábado.
 * Regra simples e segura: sexta só até as 16h59, sábado nunca.
 */
export function podePostar(ms, fuso, semSabado = true) {
  if (!semSabado) return { pode: true };
  const p = partesNoFuso(ms, fuso);
  if (p.diaSemana === 6) return { pode: false, motivo: 'Sábado não sai post.' };
  if (p.diaSemana === 5 && p.hora >= 17) return { pode: false, motivo: 'Sexta depois das 17h não sai post.' };
  return { pode: true };
}
