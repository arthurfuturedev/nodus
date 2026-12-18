// Manutenção diária: cópia de segurança do banco e dos arquivos (guarda as últimas N)
// e prazo de guarda dos dados pessoais (apaga conversas paradas há mais de N meses).

import fs from 'node:fs';
import path from 'node:path';
import { chaveDoDia } from './tempo.js';

const FUSO = 'America/Sao_Paulo';
const HORA = 3600 * 1000;

export function criarManutencao({ repo, config, evento = () => {}, log = console }) {
  const pastaCopias = path.join(path.dirname(path.resolve(config.dbArquivo)), 'backups');
  let timer = null;

  async function rodar(agora = Date.now()) {
    // 1. Cópia antes de qualquer limpeza.
    const destino = path.join(pastaCopias, `painel-${chaveDoDia(agora, FUSO)}`);
    fs.rmSync(destino, { recursive: true, force: true });
    fs.mkdirSync(destino, { recursive: true });
    const copia = path.join(destino, 'painel.db');
    repo.copiarBanco(copia);
    if (config.arquivosDir && fs.existsSync(config.arquivosDir)) fs.cpSync(config.arquivosDir, path.join(destino, 'arquivos'), { recursive: true });
    const pastas = fs.readdirSync(pastaCopias).filter((n) => /^painel-\d{4}-\d{2}-\d{2}$/.test(n)).sort();
    for (const n of pastas.slice(0, Math.max(0, pastas.length - Math.max(1, config.backupsDias)))) fs.rmSync(path.join(pastaCopias, n), { recursive: true, force: true });

    // 2. Prazo de guarda (0 = desligado).
    let apagadas = 0;
    const meses = Number(config.retencaoMeses) || 0;
    if (meses > 0) {
      const limite = new Date(agora);
      limite.setUTCMonth(limite.getUTCMonth() - meses);
      apagadas = repo.apagarConversasParadas(limite.getTime());
      if (apagadas) {
        const um = apagadas === 1;
        evento({ tipo: 'sistema', texto: `${apagadas} ${um ? 'conversa parada' : 'conversas paradas'} há mais de ${meses} meses ${um ? 'foi apagada' : 'foram apagadas'} (prazo de guarda dos dados).` });
      }
    }
    repo.salvarAjuste('manutencao_em', agora);
    return { copia, apagadas };
  }

  /** Roda no máximo uma vez por dia (no fuso de Brasília). Devolve null se já rodou hoje. */
  async function rodarSePreciso(agora = Date.now()) {
    const ultima = repo.ajuste('manutencao_em', 0);
    if (ultima && chaveDoDia(ultima, FUSO) === chaveDoDia(agora, FUSO)) return null;
    return rodar(agora);
  }

  async function tique() {
    try {
      await rodarSePreciso();
    } catch (e) {
      log.error(`[manutenção] falhou: ${e.message}`);
      evento({ tipo: 'erro', nivel: 'erro', texto: `A cópia de segurança diária do painel falhou: ${e.message}` });
    }
  }

  return {
    rodar,
    rodarSePreciso,
    iniciar() {
      setTimeout(tique, 60_000).unref?.();
      timer = setInterval(tique, HORA);
      timer.unref?.();
    },
    parar() {
      clearInterval(timer);
    },
  };
}
