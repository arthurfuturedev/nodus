# Painel Nodus

Painel dos agentes de IA da Nodus. Cada agente vendido (o Telles da Edna Telles Imóveis, um agente de delivery no WhatsApp, o próximo cliente) aparece no mesmo painel:

- **Conversas** do Messenger e do WhatsApp, em tempo real. A equipe responde por aqui e o agente pausa naquela conversa até ser devolvida a ele (ou volta sozinho depois de `PAUSA_HORAS` sem resposta da equipe).
- **Posts** automáticos no Facebook para agentes de imobiliária: lê o catálogo do site, escolhe os imóveis com mais chance de venda e publica um por dia em cada Página, com fotos, legenda do Claude, link e CRECI.
- **Custos** de cada agente e da Nodus inteira: tokens do Claude, custo por conversa e por post, e quanto sobra das assinaturas.
- **Acessos**: login por e-mail e senha. A equipe Nodus vê tudo. Um cliente vê só as conversas e os posts do agente dele, nunca os custos.

Demonstração com dados fictícios: https://arthurfuturedev.github.io/nodus/painel/

## Onde fica cada parte

| Parte | Pasta | Onde roda |
| --- | --- | --- |
| Telas (login, conversas, posts, custos, acessos) | `painel/` | GitHub Pages: `arthurfuturedev.github.io/nodus/painel/` |
| Servidor (fala com a Meta e o Claude, guarda conversas, agenda posts) | `painel-servidor/` | VPS da Hostinger, junto do n8n |

O GitHub Pages só serve páginas prontas: não roda programa, não guarda dados e não pode ter os tokens da Meta. Por isso o servidor fica na VPS. Enquanto ele não está no ar, as telas no GitHub mostram só a demonstração. Quando estiver, é só pôr o endereço dele em `painel/config.js` e o login passa a funcionar ali mesmo. O servidor também serve as mesmas telas no endereço dele, para quando houver domínio próprio.

## 1. Subir o servidor na VPS

```bash
git clone https://github.com/arthurfuturedev/nodus.git
cd nodus/painel-servidor
cp .env.example .env               # preencha (seção 3)
cp agentes.exemplo.json agentes.json   # preencha (seção 2)
docker compose up -d --build
docker compose logs -f             # deve listar os agentes e "Painel Nodus no ar na porta 3000"
```

A porta 3000 fica fechada para a internet. Para abrir com HTTPS:

**Traefik** (o modelo de n8n da Hostinger usa): ponha o serviço na mesma rede do Traefik e acrescente estes labels, com o domínio e o certresolver que o seu n8n usa. Pode ser um subdomínio novo ou o mesmo domínio do n8n com um caminho.

```yaml
    labels:
      - traefik.enable=true
      - traefik.http.routers.painel.rule=Host(`painel.seudominio.com.br`)
      - traefik.http.routers.painel.entrypoints=websecure
      - traefik.http.routers.painel.tls.certresolver=mytlschallenge
      - traefik.http.services.painel.loadbalancer.server.port=3000
```

**Caddy**: `apt install caddy` e, no `/etc/caddy/Caddyfile`, `painel.seudominio.com.br { reverse_proxy 127.0.0.1:3000 }`.

Depois, em `painel/config.js` no GitHub, troque `api: ''` pelo endereço HTTPS do servidor e faça o commit. O servidor já aceita pedidos de `https://arthurfuturedev.github.io` (`ORIGENS_PERMITIDAS`).

## 2. agentes.json: um bloco por agente

```json
{
  "id": "telles",
  "nome": "Telles",
  "cliente": "Edna Telles Imóveis",
  "assinatura": 500,
  "canais": [
    { "tipo": "messenger", "id": "ID_DA_PAGINA", "nome": "Keni", "token": "TOKEN_DA_PAGINA", "creci": "CRECI_DO_KENI" },
    { "tipo": "whatsapp", "id": "ID_DO_NUMERO", "nome": "WhatsApp", "token": "TOKEN" }
  ],
  "posts": { "ativo": true, "site": "https://ednatellesimoveis.com.br", "sobre": "corretores da Edna Telles Imóveis, em Tangará da Serra (MT)",
             "horario": "11:00", "dias": [0,1,2,3,4,5], "fuso": "America/Cuiaba", "semSabado": true, "fotos": 6, "modelo": "claude-haiku-5-5" }
}
```

- `id` do canal: o id da Página (Messenger) ou o id do número no WhatsApp Cloud API. É por ele que o painel sabe de qual agente é cada mensagem que o n8n manda.
- `token`: de preferência de um **usuário do sistema** do Meta Business, que não expira.
- `posts` só para agentes de imobiliária com site Tecimob. `semSabado: true` não posta no sábado nem na sexta depois das 17h.
- `agentes.json` tem tokens: fica só na VPS e está no `.gitignore`.

Permissões do app na Meta: `pages_messaging` (responder e ler o nome do contato), `pages_manage_metadata` (webhook), `pages_manage_posts` e `pages_read_engagement` (posts). Opcional: **Human Agent**, para responder no Messenger até 7 dias depois da última mensagem do cliente (sem ele, só nas 24 h; o painel avisa e bloqueia). No WhatsApp, `whatsapp_business_messaging`.

## 3. .env

| Variável | O que é |
| --- | --- |
| `ADMIN_EMAIL`, `ADMIN_SENHA` | Primeira conta da equipe Nodus, criada quando o banco está vazio. Depois de entrar, troque a senha em **Conta** e apague `ADMIN_SENHA`. |
| `N8N_API_KEY` | `openssl rand -hex 24`. A mesma vai na credencial do n8n. |
| `ORIGENS_PERMITIDAS` | Endereços que podem abrir o painel. Já vem com o GitHub Pages. |
| `ANTHROPIC_API_KEY` | Para as legendas dos posts. |
| `DOLAR`, `IOF`, `TAXA_COBRANCA`, `VPS_MENSAL` | Números da aba Custos. A VPS é dividida entre os agentes. |

## 4. Ligar no n8n

**Agente que já funciona (o Telles):** não troque o fluxo. Importe `n8n/ganchos-para-fluxo-que-ja-funciona.json` e copie os três nós para dentro dele:

1. **Painel: mensagem recebida** logo depois do webhook.
2. **Agente deve responder?** antes do nó do Claude (se alguém da equipe assumiu a conversa, o agente fica quieto).
3. **Painel: resposta enviada** depois do nó que envia a resposta, com o texto, o id da mensagem e o `usage` do Claude (para o custo aparecer).

**Agente novo:** importe `n8n/fluxo-completo-agente-novo.json`. Nele, quem envia a resposta é o painel, com o token certo de cada canal, e não envia se alguém da equipe assumiu enquanto o Claude pensava.

| Chamada (cabeçalho `x-api-key`) | Manda | Recebe |
| --- | --- | --- |
| `POST /api/n8n/mensagem-recebida` | `pagina_id`, `contato_id`, `texto`, `mid` | `conversa_id`, `agente_id`, `agente_deve_responder`, `historico` |
| `POST /api/n8n/resposta-enviada` | `conversa_id`, `texto`, `mid`, `modelo`, `uso` | só registra |
| `POST /api/n8n/responder` | `conversa_id`, `texto`, `modelo`, `uso` | o painel envia (até 3 balões) e registra |
| `POST /api/n8n/eco` | `pagina_id`, `contato_id`, `texto`, `mid` | resposta dada pelo app da Meta aparece no painel e o agente pausa |
| `POST /api/n8n/uso` | `agente_id` ou `conversa_id`, `modelo`, `uso` | só o custo |

Se o fluxo usa o nó AI Agent do n8n, ele não devolve os tokens. Para o custo aparecer, a chamada do Claude precisa ser por HTTP Request.

## 5. Acessos

Em **Acessos** (só para a equipe Nodus): **Novo acesso** com nome, e-mail e o que a pessoa vê. O painel gera uma senha provisória, que aparece uma vez para você mandar à pessoa; ela troca em **Conta**. Para esquecida, **Editar > Gerar nova senha** (desconecta os aparelhos dela).

Login com limite de 8 tentativas em 15 minutos, senha guardada com scrypt e sessão por token (12 horas, ou 30 dias com "Manter conectado").

## 6. Posts: como o imóvel é escolhido

Pesos em `src/ranking.js`: priorizado no painel +50, Minha Casa Minha Vida +30, preço baixou +20, até R$ 350 mil +15 (até R$ 600 mil +8), pronto para morar +10, 8 fotos ou mais +10, nunca postado +10, anúncio atualizado há pouco +8, aceita financiamento +10, postado nos últimos 60 dias −15. Fica fora: imóvel que saiu do site ou não está disponível, com menos de 3 fotos, pulado no painel, ou postado em qualquer Página nos últimos 7 dias (nesta Página, 30). O catálogo é lido do `sitemap.xml` do site todo domingo às 6h. Se a Meta recusar as fotos, o post sai com o link do imóvel.

## 7. Rodar no computador e testes

```bash
cd painel-servidor
cp .env.example .env && cp agentes.exemplo.json agentes.json   # preencha
npm run dev        # http://localhost:3000
npm test           # 34 testes: site, ranking, custos, login, acessos, Messenger, WhatsApp, n8n e agenda
```

Sem dependências: Node 22 puro, banco SQLite num arquivo só (`dados/painel.db`).

Backup: `docker cp painel-nodus:/app/painel-servidor/dados/painel.db ./backup-$(date +%F).db`

Fontes Geist e Bricolage Grotesque servidas pelo próprio painel, licença SIL OFL (`painel/fontes`).
