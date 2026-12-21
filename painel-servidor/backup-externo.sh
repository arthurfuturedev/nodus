#!/usr/bin/env bash
# Cópia de segurança FORA da VPS.
# O painel já faz uma cópia por dia em dados/backups, mas ela fica no mesmo disco: se a VPS some,
# for invadida ou corromper, a cópia vai junto. Este script pega a cópia mais nova, confere se o banco
# está íntegro, junta o .env e o agentes.json, criptografa com uma senha que só vocês têm e manda para a nuvem.
#
# Preparar uma vez (como root, na VPS):
#   1. apt-get install -y gnupg && curl -fsSL https://rclone.org/install.sh | bash
#   2. rclone config            → crie um remoto chamado "nuvem" (Google Drive, Backblaze B2, Cloudflare R2...)
#   3. openssl rand -base64 32 > /root/.painel-backup-senha && chmod 600 /root/.painel-backup-senha
#      GUARDE ESSA SENHA FORA DA VPS (gerenciador de senhas). Sem ela, a cópia não abre.
#   4. bash backup-externo.sh --testar    → monta e criptografa, sem enviar. Depois rode sem --testar.
#   5. Todo dia às 4h:
#      echo '0 4 * * * root bash /opt/painel-nodus/painel-servidor/backup-externo.sh >> /var/log/painel-backup.log 2>&1' > /etc/cron.d/painel-backup
#
# Restaurar (teste isto pelo menos uma vez, numa pasta à parte):
#   gpg -d painel-nodus-AAAA-MM-DD-HHMM.tar.gz.gpg | tar -xz -C /tmp/restaurar
#   O banco fica em /tmp/restaurar/painel/painel.db e os arquivos em /tmp/restaurar/painel/arquivos.
#   Para voltar o painel: docker compose stop painel-nodus, troque dados/painel.db (apague painel.db-wal e
#   painel.db-shm antigos) e a pasta dados/arquivos no volume, docker compose start painel-nodus.
#
# Opcional: N8N_CONTAINER=nome-do-container-do-n8n também exporta os fluxos e as credenciais do n8n
# (as credenciais saem criptografadas com a chave do n8n: guarde a N8N_ENCRYPTION_KEY no gerenciador de senhas).
set -euo pipefail

PASTA=${PASTA:-/opt/painel-nodus/painel-servidor}
DESTINO=${DESTINO:-nuvem:painel-nodus}
SENHA_ARQUIVO=${SENHA_ARQUIVO:-/root/.painel-backup-senha}
GUARDAR_DIAS=${GUARDAR_DIAS:-30}
N8N_CONTAINER=${N8N_CONTAINER:-}
TESTAR=0
[ "${1:-}" = "--testar" ] && TESTAR=1

agora() { date '+%F %T'; }
falha() { echo "$(agora) [backup] ERRO: $*" >&2; exit 1; }
info() { echo "$(agora) [backup] $*"; }

command -v gpg >/dev/null || falha "falta o gpg: apt-get install -y gnupg"
[ "$TESTAR" = 1 ] || command -v rclone >/dev/null || falha "falta o rclone: curl -fsSL https://rclone.org/install.sh | bash, depois rclone config"
[ -s "$SENHA_ARQUIVO" ] || falha "falta a senha em $SENHA_ARQUIVO (veja o passo 3 no começo deste arquivo)"
chmod 600 "$SENHA_ARQUIVO"

cd "$PASTA"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/pacote"

# 1. A cópia diária mais nova que o próprio painel fez (o banco sai consistente, sem parar o painel).
ULTIMA=$(docker compose exec -T painel-nodus sh -c 'ls -1d /app/painel-servidor/dados/backups/painel-* 2>/dev/null | sort | tail -1' </dev/null | tr -d '\r')
[ -n "$ULTIMA" ] || falha "o painel ainda não fez nenhuma cópia diária (dados/backups vazio). Veja a aba Eventos."
DIA=${ULTIMA##*/painel-}
IDADE=$(( ( $(date +%s) - $(date -d "$DIA" +%s) ) / 86400 ))
[ "$IDADE" -le 2 ] || info "AVISO: a cópia mais nova do painel é de $DIA ($IDADE dias). A cópia diária pode estar falhando."

# 2. O banco da cópia abre e passa no teste de integridade do SQLite.
CHECAGEM=$(docker compose exec -T painel-nodus node --disable-warning=ExperimentalWarning -e \
  "try { const { DatabaseSync } = require('node:sqlite'); const d = new DatabaseSync(process.argv[1], { readOnly: true }); console.log(d.prepare('PRAGMA integrity_check').get().integrity_check); } catch (e) { console.log(e.message); }" \
  "$ULTIMA/painel.db" </dev/null 2>&1 | tr -d '\r' | tail -1) || true
[ "$CHECAGEM" = "ok" ] || falha "a cópia $ULTIMA não passou no teste de integridade: $CHECAGEM"
docker compose cp "painel-nodus:$ULTIMA" "$TMP/pacote/painel" >/dev/null
info "banco de $DIA íntegro e copiado"

# 3. Configuração (tem a chave do n8n e os tokens antigos): vai junto, criptografada.
for f in .env agentes.json docker-compose.override.yml; do [ -f "$f" ] && cp "$f" "$TMP/pacote/"; done

# 4. Opcional: fluxos e credenciais do n8n. Se falhar, a cópia do painel segue.
if [ -n "$N8N_CONTAINER" ]; then
  if docker exec "$N8N_CONTAINER" sh -c 'n8n export:workflow --all --output=/tmp/nodus-fluxos.json >/dev/null 2>&1 && n8n export:credentials --all --output=/tmp/nodus-credenciais.json >/dev/null 2>&1'; then
    mkdir -p "$TMP/pacote/n8n"
    docker cp "$N8N_CONTAINER:/tmp/nodus-fluxos.json" "$TMP/pacote/n8n/fluxos.json" >/dev/null
    docker cp "$N8N_CONTAINER:/tmp/nodus-credenciais.json" "$TMP/pacote/n8n/credenciais.json" >/dev/null
    docker exec "$N8N_CONTAINER" rm -f /tmp/nodus-fluxos.json /tmp/nodus-credenciais.json || true
    info "fluxos e credenciais do n8n exportados"
  else
    info "AVISO: não consegui exportar o n8n do container $N8N_CONTAINER (a cópia do painel continua)"
  fi
fi

# 5. Empacota, criptografa (AES-256) e confere se abre de volta antes de enviar.
NOME="painel-nodus-$(date +%F-%H%M).tar.gz.gpg"
tar -C "$TMP/pacote" -czf - . | gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$SENHA_ARQUIVO" \
  --symmetric --cipher-algo AES256 -o "$TMP/$NOME"
gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$SENHA_ARQUIVO" -d "$TMP/$NOME" | tar -tzf - | grep -q 'painel/painel.db' \
  || falha "o arquivo criptografado não abriu de volta; nada foi enviado"
TAMANHO=$(du -h "$TMP/$NOME" | cut -f1)

if [ "$TESTAR" = 1 ]; then
  cp "$TMP/$NOME" "/root/$NOME"
  chmod 600 "/root/$NOME"
  info "teste ok: /root/$NOME ($TAMANHO). Abra com: gpg -d /root/$NOME | tar -tz"
  exit 0
fi

# 6. Envia, confere que chegou e apaga da nuvem as cópias com mais de GUARDAR_DIAS dias.
rclone copy "$TMP/$NOME" "$DESTINO" --quiet
rclone lsf "$DESTINO" | grep -qxF "$NOME" || falha "o envio para $DESTINO não apareceu na nuvem"
rclone delete "$DESTINO" --min-age "${GUARDAR_DIAS}d" --include 'painel-nodus-*.tar.gz.gpg' --quiet || info "AVISO: não consegui apagar as cópias antigas"
info "enviado: $DESTINO/$NOME ($TAMANHO)"
