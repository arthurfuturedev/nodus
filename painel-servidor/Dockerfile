# Construa a partir da raiz do repositório: docker compose -f painel-servidor/docker-compose.yml up -d --build
FROM node:22-alpine
WORKDIR /app/painel-servidor
ENV NODE_ENV=production
COPY painel-servidor/package.json painel-servidor/server.js ./
COPY painel-servidor/src ./src
COPY painel-servidor/scripts ./scripts
COPY painel /app/painel
RUN mkdir -p /app/painel-servidor/dados && chown -R node:node /app
USER node
EXPOSE 3000
# 5 s: o Traefik só manda tráfego ao contêiner depois do primeiro teste de saúde, então um intervalo curto encurta a queda em cada atualização.
HEALTHCHECK --interval=5s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/saude || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
