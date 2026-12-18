#!/usr/bin/env bash
# Instala ou atualiza o Painel Nodus na VPS, ao lado do n8n. Rode na VPS, como root:
#   curl -fsSL https://raw.githubusercontent.com/arthurfuturedev/nodus/main/painel-servidor/instalar.sh | bash
# Rodar de novo atualiza o código e mantém .env, contas, empresas, agentes e conversas (ficam no banco).
set -euo pipefail
# Tudo dentro de { } para o bash ler o script inteiro antes de rodar: no "curl | bash",
# um comando que lê a entrada (como docker compose exec) comeria o resto do script.
{

PASTA=${PASTA:-/opt/painel-nodus}
REPO=${REPO:-https://github.com/arthurfuturedev/nodus.git}

passo() { printf '\n\033[1;36m%s\033[0m\n' "$*"; }
falha() { printf '\n\033[1;31m%s\033[0m\n' "$*" >&2; exit 1; }
perguntar() { local r=""; { read -r -p "$1" r </dev/tty; } 2>/dev/null || true; printf '%s' "$r"; }

passo "1/5 Conferindo a VPS"
command -v docker >/dev/null || falha "Docker não encontrado. O modelo de VPS com n8n da Hostinger já vem com ele."
docker compose version >/dev/null 2>&1 || falha "Falta o plugin docker compose."
command -v git >/dev/null || { apt-get update -qq && apt-get install -y -qq git >/dev/null; }
command -v openssl >/dev/null || { apt-get update -qq && apt-get install -y -qq openssl >/dev/null; }

passo "2/5 Baixando o código do GitHub em $PASTA"
if [ -d "$PASTA/.git" ]; then
  git -C "$PASTA" pull --ff-only -q
else
  git clone -q --depth 1 "$REPO" "$PASTA"
fi
cd "$PASTA/painel-servidor"

if [ ! -f .env ]; then
  cp .env.example .env
  sed -i "s/^N8N_API_KEY=.*/N8N_API_KEY=$(openssl rand -hex 24)/; s/^ADMIN_EMAIL=.*/ADMIN_EMAIL=/; s/^ADMIN_SENHA=.*/ADMIN_SENHA=/" .env
  chmod 600 .env
  echo "Criei o .env com uma chave nova para o n8n."
fi
if [ ! -f agentes.json ]; then
  # Instalação nova: lista vazia. Empresas e agentes são cadastrados no painel (aba Empresas).
  # O arquivo existe só porque o docker-compose o monta; ele é copiado para o banco uma única vez.
  echo '[]' > agentes.json
  echo "Criei um agentes.json vazio. Cadastre empresas e agentes no painel, aba Empresas."
fi

# O painel roda como o usuário node (uid 1000) dentro do contêiner: só ele e o root leem os tokens.
chown 1000:1000 agentes.json && chmod 600 agentes.json

passo "3/5 Procurando o Traefik do n8n para usar o mesmo HTTPS"
URL=""
TRAEFIK=$(docker ps --format '{{.Names}} {{.Image}}' | awk 'tolower($2) ~ /traefik/ {print $1; exit}')
N8N=$(docker ps --format '{{.Names}} {{.Image}}' | awk 'tolower($2) ~ /n8n/ && tolower($1 $2) !~ /worker|runner/ {print $1; exit}')
if [ -n "$TRAEFIK" ] && [ -n "$N8N" ]; then
  ROTULOS=$(docker inspect -f '{{range $k, $v := .Config.Labels}}{{$k}}={{$v}}{{"\n"}}{{end}}' "$N8N")
  REGRA=$(printf '%s\n' "$ROTULOS" | grep -E '^traefik\.http\.routers\.[^.]+\.rule=' | head -1 | cut -d= -f2- || true)
  DOMINIO=$(printf '%s' "$REGRA" | grep -oE 'Host\(`[^`]+`\)' | head -1 | sed -E 's/Host\(`([^`]+)`\)/\1/' || true)
  RESOLVER=$(printf '%s\n' "$ROTULOS" | grep -E '^traefik\.http\.routers\.[^.]+\.tls\.certresolver=' | head -1 | cut -d= -f2- || true)
  ENTRADA=$(printf '%s\n' "$ROTULOS" | grep -E '^traefik\.http\.routers\.[^.]+\.entrypoints=' | head -1 | cut -d= -f2- || true)
  case ",${ENTRADA}," in *,websecure,*) ENTRADA=websecure ;; esac   # só a entrada HTTPS
  REDE=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' "$TRAEFIK" | grep -v '^$' | head -1 || true)
  # Rede do n8n: o painel entra nela para o n8n falar com ele em http://painel-nodus:3001, sem passar pela internet.
  REDE_N8N=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{"\n"}}{{end}}' "$N8N" | grep -v '^$' | grep -v '^host$' | head -1 || true)
  if [ -n "$DOMINIO" ] && [ -n "$REDE" ]; then
    # Na Hostinger o Traefik roda na rede do host e já alcança qualquer contêiner; nos outros casos o painel entra na rede dele.
    REDES="default"
    [ -n "$REDE_N8N" ] && REDES="$REDES, n8n"
    [ "$REDE" != "host" ] && [ "$REDE" != "$REDE_N8N" ] && REDES="$REDES, traefik"
    {
      echo "# Gerado pelo instalar.sh: o painel responde em https://${DOMINIO}/painel/ pelo mesmo Traefik do n8n."
      echo "services:"
      echo "  painel-nodus:"
      echo "    networks: [${REDES}]"
      echo "    labels:"
      echo "      - traefik.enable=true"
      [ "$REDE" != "host" ] && echo "      - traefik.docker.network=${REDE}"
      echo "      - traefik.http.routers.painel-nodus.rule=Host(\`${DOMINIO}\`) && PathPrefix(\`/painel\`)"
      echo "      - traefik.http.routers.painel-nodus.entrypoints=${ENTRADA:-websecure}"
      echo "      - traefik.http.routers.painel-nodus.tls=true"
      [ -n "$RESOLVER" ] && echo "      - traefik.http.routers.painel-nodus.tls.certresolver=${RESOLVER}"
      echo "      - traefik.http.routers.painel-nodus.middlewares=painel-nodus-barra,painel-nodus-prefixo"
      echo "      - traefik.http.middlewares.painel-nodus-barra.redirectregex.regex=^(https?://[^/]+/painel)\$\$"
      echo "      - traefik.http.middlewares.painel-nodus-barra.redirectregex.replacement=\$\${1}/"
      echo "      - traefik.http.middlewares.painel-nodus-prefixo.stripprefix.prefixes=/painel"
      echo "      - traefik.http.services.painel-nodus.loadbalancer.server.port=3000"
      echo "networks:"
      echo "  default: {}"
      if [ -n "$REDE_N8N" ]; then
        echo "  n8n:"
        echo "    external: true"
        echo "    name: ${REDE_N8N}"
      fi
      if [ "$REDE" != "host" ] && [ "$REDE" != "$REDE_N8N" ]; then
        echo "  traefik:"
        echo "    external: true"
        echo "    name: ${REDE}"
      fi
    } > docker-compose.override.yml
    URL="https://${DOMINIO}/painel"
    echo "Achei: o painel vai responder em $URL"
  fi
fi
[ -n "$URL" ] || echo "Não achei o Traefik do n8n. O painel fica em http://127.0.0.1:3210 e o README mostra como abrir com HTTPS pelo Caddy."
if [ -n "$URL" ] && ! grep -q '^PAINEL_URL=' .env; then echo "PAINEL_URL=https://arthurfuturedev.github.io/nodus/painel/" >> .env; fi

passo "4/5 Subindo o painel"
docker compose up -d --build
for _ in $(seq 1 30); do
  docker compose exec -T painel-nodus wget -qO- http://127.0.0.1:3000/saude </dev/null >/dev/null 2>&1 && break
  sleep 2
done
docker compose exec -T painel-nodus wget -qO- http://127.0.0.1:3000/saude </dev/null >/dev/null 2>&1 || falha "O painel não respondeu. Veja: docker compose logs painel-nodus"

passo "5/5 Contas dos donos"
CONTAS=$(docker compose exec -T painel-nodus node --disable-warning=ExperimentalWarning scripts/conta.js listar </dev/null || true)
if [ -z "$CONTAS" ]; then
  for NOME in Arthur Keni; do
    VAR="EMAIL_${NOME^^}"   # dá para passar direto: EMAIL_ARTHUR=... EMAIL_KENI=... bash instalar.sh
    EMAIL=${!VAR:-}
    [ -n "$EMAIL" ] || EMAIL=$(perguntar "E-mail de login do ${NOME} (Enter para pular): ")
    if [ -n "$EMAIL" ]; then
      docker compose exec -T painel-nodus node --disable-warning=ExperimentalWarning scripts/conta.js dono "$NOME" "$EMAIL" </dev/null
    fi
  done
  [ -t 0 ] || [ -r /dev/tty ] || echo 'Sem terminal para perguntar. Crie depois: docker compose exec painel-nodus node scripts/conta.js dono "Arthur" seu@email.com'
else
  echo "$CONTAS"
fi

CHAVE=$(grep '^N8N_API_KEY=' .env | cut -d= -f2-)
passo "Pronto"
cat <<FIM
Painel: ${URL:-http://127.0.0.1:3210}
n8n na mesma VPS: chame http://painel-nodus:3001/api/n8n/... (sem chave, só a rede do n8n alcança)
n8n em outro lugar: ${URL:-http://127.0.0.1:3210}/api/n8n/... com o cabeçalho x-api-key: ${CHAVE}

Falta:
1. Cadastrar empresas, agentes e acessos no painel, aba Empresas (só os donos veem)
2. No GitHub, trocar api: '' por api: '${URL:-https://endereço-do-painel}' em painel/config.js
3. Encaixar os ganchos no fluxo do n8n (painel-servidor/n8n/ganchos-para-fluxo-que-ja-funciona.json)

Para atualizar depois, rode o mesmo comando de instalação.
FIM
}
