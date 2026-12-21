# Painel Nodus

Painel dos agentes de IA da Nodus. Cada agente vendido (o Telles da Edna Telles Imóveis, um agente de delivery no WhatsApp, o próximo cliente) aparece no mesmo painel:

- **Conversas** do Messenger e do WhatsApp, em tempo real. A equipe responde por aqui e o agente pausa naquela conversa até ser devolvida a ele (ou volta sozinho depois de `PAUSA_HORAS` sem resposta da equipe). Filtros **Todas**, **Com a IA** e **Precisa de humano** (a equipe assumiu, ou o agente passou o cliente para a equipe com uma visita ou um resumo), com a etiqueta "Esperando resposta" quando a última mensagem é do cliente.
- **Atendimento em tela grande**: três colunas (lista, conversa e o painel do cliente com nome, telefone, resumo do interesse e **notas internas** amarelas, que só a equipe vê e nunca vão para o cliente nem para o agente). Abaixo de 1280 px o painel do cliente vira gaveta. Mensagens carregadas de 50 em 50 ao rolar para cima. **Respostas rápidas**: `/` no campo de resposta (ex.: `/endereco`), com `{nome}` e `{atendente}`. **Presença**: "Rafael também está com esta conversa aberta" e "Rafael está digitando", para duas pessoas não responderem o mesmo cliente. Atalhos: `Ctrl+K` busca, `Alt+↓/↑` troca de conversa, `Esc` fecha a gaveta.
- **Temperatura do lead** (Quente, Morno, Frio): etiqueta e filtro na lista, destaque para quente ainda sem atendimento, card no painel do cliente com troca manual em 1 clique (a leitura automática respeita), motivo, renda ou orçamento, o que procura, e telefone com "Copiar" e "Abrir no WhatsApp". Alerta com som na primeira vez que um lead fica quente. A leitura vem de um passo separado do n8n com o Haiku: veja `n8n/classificar-lead.md`.
- **Empresa**: o cliente edita os dados que o agente usa (horário, endereço, pagamentos, links, regras, perguntas frequentes) e as respostas rápidas da equipe. Cada mudança vira evento com o nome de quem mudou.
- **Avisos**: contador no título da aba com as conversas aguardando resposta humana (ex.: `(2) Painel Nodus`), som e notificação do navegador quando um cliente é passado para a equipe e, para a equipe Nodus, quando um cliente abre ou responde um chamado urgente. Cada pessoa liga ou desliga em **Conta**. Se a conexão cai, aparece "Reconectando ao painel…" e, quando volta, o painel busca o que chegou nesse meio-tempo.
- **Eventos**: tudo o que cada agente fez, em tempo real: quem escreveu, o que o agente respondeu (e quanto custou), quando a equipe assumiu, visitas agendadas, posts, chamados e erros.
- **Chamados**: o cliente abre um chamado quando o agente erra ou quando quer mudar alguma coisa. A equipe Nodus recebe na hora (no painel e, se quiser, no WhatsApp pelo n8n), responde e muda o status.
- **Posts**: as postagens que estão nas Páginas do Facebook de cada cliente (com reações, comentários e compartilhamentos) e, para imobiliárias, os posts automáticos: lê o catálogo do site, escolhe os imóveis com mais chance de venda e publica um por dia em cada Página, com fotos, legenda do Claude, link e CRECI.
- **Custos** de cada cliente e da Nodus inteira: dólar do dia (atualizado sozinho), valor real cobrado pela Anthropic (com a chave de administrador), custo por conversa e por post, e quanto sobra de cada assinatura.
- **Acessos**: login por e-mail e senha. A equipe Nodus vê tudo. O cliente vê só as conversas, os eventos, os chamados e os posts do agente dele, e nunca vê os custos.

Cada cliente aparece identificado pelo número da API e o nome da empresa, por exemplo `+55 65 99999-0000 — Edna Telles Imóveis`, em cima de cada conversa, chamado e evento.

Demonstração com dados fictícios (para mostrar a clientes): https://arthurfuturedev.github.io/nodus/painel/?demo=1. Nela há o botão "Ver como o cliente vê".

## Onde fica cada parte

| Parte | Pasta | Onde roda |
| --- | --- | --- |
| Telas | `painel/` | GitHub Pages: `arthurfuturedev.github.io/nodus/painel/` |
| Servidor (Meta, Claude, conversas, chamados, contas, posts) | `painel-servidor/` | VPS da Hostinger, junto do n8n |

O GitHub Pages só serve páginas prontas: não roda programa, não guarda dados e não pode ter os tokens da Meta. Por isso o servidor fica na VPS. O código está no GitHub, mas contas, senhas, tokens e conversas ficam só no banco da VPS: nada disso vai para o repositório. E só você consegue mudar o repositório.

## 1. Instalar na VPS (um comando)

Entre na VPS por SSH, como root, e rode:

```bash
curl -fsSL https://raw.githubusercontent.com/arthurfuturedev/nodus/main/painel-servidor/instalar.sh | bash
```

O instalador:

1. baixa o código em `/opt/painel-nodus`;
2. cria o `.env` com uma chave nova para o n8n e um `agentes.json` de exemplo (com os posts desligados), e a `SEGREDO_CHAVE` das duas etapas se ela ainda não existir (nunca troca uma que já existe);
3. acha o Traefik do n8n e põe o painel no mesmo endereço HTTPS, em `https://SEU-N8N/painel/` (sem mexer no n8n). Com `PAINEL_DOMINIO` no `.env`, o painel ganha também um endereço só dele, com as telas e a API no mesmo lugar;
4. sobe o painel com Docker;
5. pergunta o e-mail do Arthur e do Keni e cria as duas contas de dono, mostrando a senha provisória de cada um.

Rodar de novo atualiza o código e mantém tudo o que já existe. Se o n8n roda na mesma VPS, o painel entra na rede Docker dele: o n8n chama `http://painel-nodus:3000/api/n8n/...` com o cabeçalho `x-api-key`, por dentro, sem passar pela internet. A porta 3001, que aceita sem chave, continua até `PORTA_INTERNA=0` (veja Segurança).

**Na VPS da Nodus (Hostinger):** o painel está em `https://n8n-osff.srv2209279.hstgr.cloud/painel/`, e o GitHub Pages já aponta para ele em `painel/config.js`.

Se a VPS não tiver Traefik, o painel fica em `127.0.0.1:3210` (a 3000 é do WAHA) e dá para abrir com o Caddy: `apt install caddy` e, no `/etc/caddy/Caddyfile`, `painel.seudominio.com.br { reverse_proxy 127.0.0.1:3210 }`.

## 2. Contas

- **Donos** (Arthur e Keni): veem tudo e são os únicos que criam ou mudam contas da equipe Nodus. Ninguém mexe numa conta de dono pelo painel, nem o outro dono: só a própria pessoa troca a senha, em **Conta**. Esqueceu a senha? Na VPS: `cd /opt/painel-nodus/painel-servidor && docker compose exec painel-nodus node scripts/conta.js dono "Arthur" seu@email.com` gera uma nova.
- **Equipe Nodus**: vê tudo e cuida dos acessos dos clientes.
- **Cliente**: vê só os agentes marcados para ele.

Em **Acessos**, **Novo acesso** gera uma senha provisória, que aparece uma vez para você mandar à pessoa. Senha guardada com scrypt e sessão de 12 horas (30 dias com "Manter conectado").

**Verificação em duas etapas (donos e equipe Nodus, obrigatória):** no primeiro acesso, o painel só mostra a tela de ativar. A pessoa confirma a senha (uma sessão sozinha não ativa: ativar derruba as outras sessões), lê o QR num app autenticador (Google Authenticator, Microsoft Authenticator, 1Password), digita o código e recebe 10 códigos de recuperação, que aparecem uma vez só. Daí em diante, o login pede senha e código. Ativar derruba as sessões abertas só com a senha.

- Perdeu o celular: entra com um código de recuperação (cada um vale uma vez).
- Alguém da equipe sem celular e sem códigos: um dono abre **Acessos → Editar → Zerar duas etapas**, e a pessoa ativa de novo.
- Dono sem celular e sem códigos: só pela VPS, `docker compose exec painel-nodus node scripts/conta.js duas-etapas seu@email.com`. `conta.js listar` mostra quem ainda não ativou.
- Clientes continuam só com a senha.

Limite de login: 8 senhas erradas em 15 minutos bloqueiam o IP. Conta sem duas etapas (clientes) também é bloqueada pelo e-mail. Conta com duas etapas não é bloqueada pelo e-mail, porque a senha sozinha não entra e o bloqueio deixaria qualquer um trancar o dono fora; a equipe recebe o aviso em Eventos. O passo do código tem limite próprio: 5 erros derrubam a tentativa (e avisam a equipe de que a senha está com outra pessoa), e 8 erros em 15 minutos param a conta nesse passo.

## Empresas (só os donos)

A aba **Empresas** é a primeira tela dos donos. Nela ficam as empresas clientes, cada uma com um cartão de identidade
(logo, nome, razão social, CNPJ, segmento, situação), os agentes, os acessos do cliente e os documentos (cartão CNPJ,
contrato social). Tudo muda na hora, sem reiniciar.

- **Nova empresa**: digite o CNPJ e use **Buscar dados** (BrasilAPI, dados públicos da Receita). Confira e salve.
- **Implantação**: a ficha mostra o que falta (dados, agente, fluxo do n8n, token da Página, acesso, primeira conversa).
- **Agentes**: nome, mensalidade, WhatsApp dos resumos, link do fluxo no n8n e canais (ID da Página ou do número).
  O token da Página é colado depois, em **Colar token** no cartão do agente; ele nunca volta para a tela.
- **Situação**: *pausada* faz o painel responder `agente_deve_responder: false` ao n8n (o agente para de responder,
  as mensagens continuam chegando); *arquivada* faz o mesmo e desconecta e bloqueia os acessos do cliente.
- **Documentos e logo**: PDF, JPG ou PNG até 15 MB; logo PNG, JPG ou WebP até 2 MB. O tipo é conferido pelo conteúdo.
  Os arquivos ficam em `ARQUIVOS_DIR` (padrão: `dados/arquivos`, junto do banco), então entram no mesmo backup.

**Dados pessoais (LGPD):** um dono pode apagar os dados de um contato no painel lateral da conversa ("Apagar dados deste contato"). Todo dia o painel faz uma cópia do banco e dos arquivos em `dados/backups` (guarda `BACKUPS_DIAS`, padrão 14) e, depois da cópia, apaga as conversas sem mensagem há mais de `RETENCAO_MESES` (padrão 24; 0 desliga). A política pública fica em `privacidade.html`, com o canal vendas.nodus@gmail.com.

Os agentes ficam no banco. Na primeira vez que esta versão sobe, o `agentes.json` é copiado para lá (uma empresa por
`cliente`, já ativa) e não é mais lido depois disso: edite pela aba Empresas.

## 3. agentes.json (só para a primeira cópia)

```json
{
  "id": "telles",
  "nome": "Telles",
  "cliente": "Edna Telles Imóveis",
  "numero": "5565999990000",
  "workspace": "",
  "assinatura": 500,
  "canais": [
    { "tipo": "messenger", "id": "ID_DA_PAGINA", "nome": "Keni", "token": "TOKEN_DA_PAGINA", "creci": "CRECI_DO_KENI" },
    { "tipo": "whatsapp", "id": "ID_DO_NUMERO", "nome": "WhatsApp", "numero": "5565999990000", "token": "TOKEN" }
  ],
  "posts": { "ativo": true, "site": "https://ednatellesimoveis.com.br", "sobre": "corretores da Edna Telles Imóveis, em Tangará da Serra (MT)",
             "horario": "11:00", "dias": [0,1,2,3,4,5], "fuso": "America/Cuiaba", "semSabado": true, "fotos": 6, "modelo": "claude-haiku-5-5" }
}
```

- `numero`: o número da API do cliente, com 55 e DDD. Aparece como `+55 65 99999-0000 — Edna Telles Imóveis` em todo o painel. Um canal de WhatsApp pode ter o `numero` dele.
- `workspace` (opcional): o id do workspace do cliente na Anthropic. Com um workspace por cliente, a aba Custos mostra o valor real de cada um; sem isso, mostra o real só no total da Nodus.
- `id` do canal: o id da Página (Messenger) ou o id do número no WhatsApp Cloud API. É por ele que o painel sabe de qual agente é cada mensagem que o n8n manda.
- `token` (opcional): de preferência de um **usuário do sistema** do Meta Business, que não expira. Sem token no arquivo, um dono pode colar o token da Página na aba **Posts** (botão **Ligar Página**): o painel confere se o token é mesmo daquela Página, guarda no banco da VPS e nunca mostra de volta. Sem token nenhum, a Página aparece mesmo assim: conversas para acompanhar e os posts que o agente fez.
- `conhecimento` (opcional): `true` quando o fluxo do n8n já põe os dados da empresa no prompt do agente (veja a seção 5). Só então o cliente vê "Dados da empresa" na aba Empresa; a equipe Nodus vê sempre, com um aviso enquanto não estiver ligado.
- `posts` só para agentes de imobiliária com site Tecimob. `semSabado: true` não posta no sábado nem na sexta depois das 17h.
- Depois de editar: `docker compose restart`.

Permissões do app na Meta: `pages_messaging`, `pages_manage_metadata`, `pages_manage_posts` e `pages_read_engagement` (esta também mostra as postagens e as reações na aba Posts). Opcional: **Human Agent**, para responder no Messenger até 7 dias depois da última mensagem do cliente (sem ele, só nas 24 h; o painel avisa e bloqueia). No WhatsApp, `whatsapp_business_messaging`.

## 4. .env

| Variável | O que é |
| --- | --- |
| `N8N_API_KEY` | Criada pelo instalador. A mesma vai na credencial do n8n. |
| `AVISO_CHAMADOS_URL` | Webhook do n8n que recebe um aviso quando o cliente abre ou responde um chamado (assunto, cliente, urgente, link). Com ele, o n8n manda no WhatsApp de vocês. |
| `ORIGENS_PERMITIDAS` | Endereços que podem abrir o painel. Já vem com o GitHub Pages. |
| `ANTHROPIC_API_KEY` | Para as legendas dos posts. |
| `ANTHROPIC_ADMIN_KEY` | Chave de administrador da Anthropic (`sk-ant-admin01-...`). Com ela, a aba Custos busca a cada 3 horas o valor real cobrado no mês (até o fim de ontem, que é o que a Anthropic libera). Também dá para um dono colar a chave na própria aba **Custos**, sem mexer no `.env`. |
| `IOF`, `TAXA_COBRANCA`, `VPS_MENSAL` | Números da aba Custos. O dólar se atualiza sozinho a cada 3 horas (AwesomeAPI e, se ela recusar por limite de uso, ExchangeRate-API); `DOLAR` só vale se as duas falharem. A VPS é dividida entre os agentes. |
| `PORTA_INTERNA` | Porta só para o n8n na rede Docker (padrão 3001; `0` desliga). |
| `SEGREDO_CHAVE` | Cifra no banco o segredo das duas etapas (AES-256-GCM). Criada pelo instalador; guarde uma cópia no gerenciador de senhas e **nunca troque**: com outra chave, ninguém da equipe entra até zerar e ativar de novo. Vazia: a equipe fica sem acesso (só a tela de ativar, que avisa o que falta). |
| `PROXIES_CONFIAVEIS` | Quantos proxies há na frente do painel, para achar o IP de quem chama. `1` com o Traefik (padrão). Veja Segurança antes de pôr Cloudflare. |
| `PAINEL_DOMINIO` | Endereço só do painel (ex.: `painel.nodus.com.br`, DNS já na VPS). O instalador refaz o `docker-compose.override.yml` com ele a cada atualização. |
| `PAINEL_ROTA_ANTIGA` | `0` tira o caminho antigo `https://SEU-N8N/painel/` depois da troca de endereço. |

## 5. Ligar no n8n

**O Telles já está ligado (dezembro de 2026).** Os fluxos da VPS ganharam nós que começam com "Painel:", sempre com "continuar se der erro": se o painel cair, o agente e os posts seguem normais.

- **Agente Messenger**: `Painel: mensagem recebida` e `Painel: pode responder?` entre "Filtrar mensagem" e o agente (se alguém clicar em **Eu respondo** no painel, o Telles fica quieto naquela conversa); `Painel: resposta enviada` depois de "Enviar balões"; `Painel: passou ao corretor` depois de "Pausar e resumir" (vira evento de visita ou resumo); `Painel: resposta não entregue` depois de "Checar bloqueio".
- **Postar imóveis na Página do Keni / do Eliel**: `Painel: post feito` depois de "Marcar como postado" chama `POST /api/n8n/post` com `pagina_id`, `ref`, `fb_post_id`, `erro`, `texto` e `foto`.

Os posts automáticos do painel ficam desligados (`"posts": { "ativo": false }`) porque quem posta é o n8n. O nó AI Agent não devolve os tokens, então `Painel: resposta enviada` manda uma estimativa (caracteres ÷ 3,5, com o modelo `claude-sonnet-5-5`). O valor certo vem da Admin key da Anthropic, colada na aba Custos.

**Outro agente que já funciona:** importe `n8n/ganchos-para-fluxo-que-ja-funciona.json` e copie os três nós para dentro dele:

1. **Painel: mensagem recebida** logo depois do webhook.
2. **Agente deve responder?** antes do nó do Claude (se alguém da equipe assumiu a conversa, o agente fica quieto).
3. **Painel: resposta enviada** depois do nó que envia a resposta, com o texto, o id da mensagem e o `usage` do Claude (para o custo aparecer).

**Agente novo:** importe `n8n/fluxo-completo-agente-novo.json`. Nele, quem envia a resposta é o painel, com o token certo de cada canal.

| Chamada (pela porta interna, ou com o cabeçalho `x-api-key` de fora) | Manda | Recebe |
| --- | --- | --- |
| `POST /api/n8n/mensagem-recebida` | `pagina_id`, `contato_id`, `texto`, `mid` | `conversa_id`, `agente_id`, `agente_deve_responder`, `historico`, `contato_nome` (null quando o painel ainda não sabe o nome: o fluxo busca no perfil e manda em `/api/n8n/contato`) e `conhecimento` (os dados da empresa editados pelo cliente, prontos para o prompt; vazio se nada foi preenchido) |
| `POST /api/n8n/resposta-enviada` | `conversa_id`, `texto`, `mid`, `modelo`, `uso` | só registra |
| `POST /api/n8n/responder` | `conversa_id`, `texto`, `modelo`, `uso` | o painel envia (até 3 balões) e registra |
| `POST /api/n8n/eco` | `pagina_id`, `contato_id`, `texto`, `mid` | resposta dada pelo app da Meta aparece no painel e o agente pausa |
| `POST /api/n8n/uso` | `agente_id` ou `conversa_id`, `modelo`, `uso` | só o custo |
| `POST /api/n8n/evento` | `pagina_id` ou `conversa_id`, `tipo` (`visita`, `resumo`, `erro`, `outro`), `texto`, e `contato_id` (o psid no Messenger); opcionais `resumo` (o resumo completo mandado ao corretor) e `nome` | aparece na aba Eventos. Ex.: "Visita agendada: Maria, sexta às 9h". Com `contato_id` ou `conversa_id`, `visita` e `resumo` põem a conversa na fila "Precisa de humano" e avisam a equipe (o painel não cala o agente: isso continua com o fluxo). |
| `POST /api/n8n/resposta-enviada` com `cards` | `pagina_id`, `contato_id`, `mid` e `cards` (os `elements` do carrossel que foi ao Messenger), ou `erro` se o envio falhou | os imóveis aparecem na conversa como cards com foto e link |
| `POST /api/n8n/lead` | `pagina_id` e `contato_id` (ou `conversa_id`), `temperatura` (`QUENTE`, `MORNO`, `FRIO`), e `motivo`, `telefone`, `orcamento`, `interesse` | grava a leitura do lead. Se a equipe ajustou à mão, a temperatura fica; na primeira vez quente, evento e alerta |
| `POST /api/n8n/contato` | `pagina_id` e `contato_id` (ou `conversa_id`), e `nome`, `telefone`, `resumo` | preenche o painel do cliente. Não passa por cima do que a equipe escreveu à mão |
| `GET /api/n8n/conhecimento` | `?agente_id=` ou `?pagina_id=` | `texto`, `valores` e `atualizado_em` dos dados da empresa |
| `POST /api/n8n/post` | `pagina_id`, `ref`, `fb_post_id` ou `erro`, `texto`, `foto` | aparece em Posts e em Eventos |

**Dados da empresa no prompt:** no nó do agente, acrescente ao prompt de sistema `{{ $('Painel: mensagem recebida').item.json.conhecimento }}` e tire do prompt fixo o que o cliente passou a editar (horário, endereço), para não haver duas versões. Depois marque `"conhecimento": true` no agentes.json e rode `docker compose restart`. Cada 1.000 caracteres preenchidos somam uns 290 tokens ao prompt de cada resposta (a aba Empresa mostra a conta para a equipe Nodus).

Se o fluxo usa o nó AI Agent do n8n, ele não devolve os tokens. Para o custo aparecer, a chamada do Claude precisa ser por HTTP Request.

## 6. Posts: como o imóvel é escolhido

Pesos em `src/ranking.js`: priorizado no painel +50, Minha Casa Minha Vida +30, preço baixou +20, até R$ 350 mil +15 (até R$ 600 mil +8), pronto para morar +10, 8 fotos ou mais +10, nunca postado +10, anúncio atualizado há pouco +8, aceita financiamento +10, postado nos últimos 60 dias −15. Fica fora: imóvel que saiu do site ou não está disponível, com menos de 3 fotos, pulado no painel, ou postado em qualquer Página nos últimos 7 dias (nesta Página, 30). O catálogo é lido do `sitemap.xml` do site todo domingo às 6h. Se a Meta recusar as fotos, o post sai com o link do imóvel.

## 7. Rodar no computador e testes

```bash
cd painel-servidor
cp .env.example .env && cp agentes.exemplo.json agentes.json   # preencha
node --disable-warning=ExperimentalWarning scripts/conta.js dono "Arthur" seu@email.com
npm run dev        # http://localhost:3000
npm test           # 130 testes: duas etapas (TOTP, códigos de recuperação, QR lido de volta pelo OpenCV quando há python3 com cv2), bloqueio de login, cofre da SEGREDO_CHAVE, instalador, site, ranking, custos reais, dólar, eventos, postagens da Página, tokens colados pelos donos, porta interna do n8n, fila "Precisa de humano", avisos em tempo real, notas internas, dados do contato, presença, respostas rápidas, mensagens aos poucos, base de conhecimento, login, donos, chamados, Messenger, WhatsApp e agenda
```

> **Ao mudar as telas (pasta `painel/`):** troque o `?v=` dos quatro arquivos no `painel/index.html` (app.css, config.js, demo.js, app.js) e o do `import` do `qr.js` no começo do `app.js` por um valor novo, por exemplo a data e hora. O GitHub Pages deixa o navegador guardar cada arquivo por alguns minutos; com o `?v=` novo, o HTML novo sempre carrega o JavaScript novo, e ninguém fica com metade de cada versão.

Sem dependências: Node 22 puro, banco SQLite num arquivo só.

Backup: o painel faz uma cópia por dia em `dados/backups`, mas no mesmo disco da VPS. A cópia que vale é a de fora: `backup-externo.sh` (veja abaixo).

## 8. Segurança

- **Cópia fora da VPS:** `backup-externo.sh` pega a cópia diária, confere o banco (`PRAGMA integrity_check`), junta `.env` e `agentes.json`, criptografa (AES-256, senha só de vocês) e manda para a nuvem pelo rclone. As instruções de preparar, agendar e **restaurar** estão no começo do arquivo. `bash backup-externo.sh --verificar ARQUIVO.gpg` confere se uma cópia baixada da nuvem abre com a senha e tem o banco. Teste a restauração uma vez.
- **Porta interna do n8n:** a 3001 aceita `/api/n8n` sem chave para qualquer container na rede do n8n. Ponha o cabeçalho `x-api-key` em todos os nós "Painel:" (apontando para `http://painel-nodus:3000/api/n8n/...`) e depois desligue com `PORTA_INTERNA=0` no `.env`.
- **Duas etapas da equipe:** obrigatórias para quem tem papel nodus (veja Contas). O segredo de cada pessoa fica cifrado no banco com a `SEGREDO_CHAVE`, que mora no `.env`, fora do volume do banco: uma cópia do banco sozinha não serve para gerar códigos. O mesmo código não entra duas vezes. Os códigos de recuperação ficam só como hash. Cada sessão guarda se passou pelo código (login com código ou a própria ativação); conta com duas etapas ativas só aceita sessão que passou, então uma sessão aberta por outro caminho (por exemplo, pelo código antigo depois de voltar o merge) não vale.
- **IP de quem chama (`PROXIES_CONFIAVEIS`):** cada proxy de confiança acrescenta um endereço no fim do `X-Forwarded-For`; o painel conta tantos do fim quantos proxies houver. Hoje é `1` (Traefik). **Com Cloudflare na frente**, o número passa a `2` e duas coisas mudam juntas: (1) o Traefik precisa de `forwardedHeaders.trustedIPs` com as faixas de IP do Cloudflare, senão ele troca o cabeçalho pelo IP do Cloudflare e todo mundo parece vir do mesmo lugar (um chute bloqueia todos); (2) feche as portas 80 e 443 da VPS para quem não é Cloudflare, senão quem falar direto com o IP da VPS pula o Cloudflare. Com `0`, o cabeçalho é ignorado (painel sem proxy na frente).
- **Trocar a senha** derruba as sessões abertas nos outros aparelhos.
- **Acessos de cliente** só veem agentes de uma empresa, mesmo se o cadastro errar.
- **Trilha de auditoria** (aba Eventos e avisos ao vivo, só a equipe vê): criar, mudar, gerar senha e remover acesso; troca de senha; ativar e zerar as duas etapas; entrada com código de recuperação; 8 senhas erradas (com bloqueio, para cliente; só o aviso, para quem tem duas etapas); senha certa com 5 códigos errados; sempre com o IP de quem chamou (`PROXIES_CONFIAVEIS`).
- **Erros inesperados** não mostram detalhe interno na tela; o detalhe fica no log (`docker compose logs painel-nodus`).

Fontes Geist e Bricolage Grotesque servidas pelo próprio painel, licença SIL OFL (`painel/fontes`).
