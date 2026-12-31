# Nodus · hubs digitais NFC e agentes de IA para comércios locais

O cliente aproxima o celular de uma placa NFC no balcão ou na mesa e abre uma página com tudo do estabelecimento: cardápio com vídeo dos pratos, agendamento, catálogo, Wi‑Fi, WhatsApp, Instagram e avaliação no Google. Não é preciso baixar nenhum aplicativo.

**Site e demonstrações ao vivo:** https://arthurfuturedev.github.io/nodus/

![Site da Nodus](docs/site.jpg)

## Clientes

| TecLub Eng. Coelho | Agendamento com cadastro do veículo | Jhow's Barbearia | Agendamento |
|---|---|---|---|
| ![](docs/teclub.jpg) | ![](docs/teclub-agenda.jpg) | ![](docs/jhows.jpg) | ![](docs/jhows-agenda.jpg) |

| Boteco Tijuca | Cardápio em vídeo | Ateliê da Moda |
|---|---|---|
| ![](docs/tijuca.jpg) | ![](docs/tijuca-cardapio.jpg) | ![](docs/atelie.jpg) |

Abrir direto: [TecLub](https://arthurfuturedev.github.io/nodus/demos/teclub.html) · [Jhow's](https://arthurfuturedev.github.io/nodus/demos/jhows.html) · [Tijuca](https://arthurfuturedev.github.io/nodus/demos/tijuca.html?mesa=08) · [Ateliê da Moda](https://arthurfuturedev.github.io/nodus/demos/atelie.html)

Todos são clientes reais, publicados com autorização. Os vídeos do cardápio do Tijuca foram cedidos pelo restaurante Backyard para demonstração.

Demonstrações de estudo (empresas fictícias, fora do site): [restaurante com carrinho](https://arthurfuturedev.github.io/nodus/demos/restaurante.html?mesa=12) · [oficina](https://arthurfuturedev.github.io/nodus/demos/oficina.html) · [loja com catálogo](https://arthurfuturedev.github.io/nodus/demos/loja.html)

## O que cada hub faz

- **Um modelo, vários negócios:** todos os hubs saem do mesmo motor (`hub/base.html`). Cada cliente é só uma configuração em JSON com cores, fontes, logo, botões e módulos.
- **Cardápio digital:** categorias, carrinho, vídeo de cada prato num player embutido (com navegação entre pratos e gesto de arrastar), pedido pelo WhatsApp e número da mesa vindo da placa (`?mesa=08`).
- **Agendamento:** escolha de serviços (mais de um), profissional, dia e horário. Respeita o expediente de cada dia, soma tempo e valor e envia o resumo pelo WhatsApp.
- **Catálogo:** filtros por categoria, ficha do produto e ilustrações vetoriais geradas por código.
- **Wi‑Fi:** mostra a rede e copia a senha com um toque.
- **Clube de assinatura:** planos mensais com botão para assinar.
- **Relatório de acessos:** registra aberturas por NFC ou QR code (`?o=nfc` / `?o=qr`), mesa, cliques em cada botão, vídeos vistos, pedidos e agendamentos, via Google Analytics 4 ou Umami. Nenhum dado pessoal é coletado.
- **Hub sob medida:** a TecLub tem um hub próprio (`hub/clientes/teclub/`) com abas de serviços, agendamento em 4 passos com cadastro do veículo e pré-ordem de serviço, calculadora da próxima troca de óleo e vídeos do Instagram.
- **Funciona em qualquer celular:** sem dependências, um único arquivo HTML com imagens embutidas e aviso de falta de conexão.

## Site de vendas

- Demonstrações ao vivo dentro de um celular na própria página, com abas por tipo de negócio.
- Planos com tabela comparativa gerada a partir de uma configuração única (`PLANOS` e `COMPARATIVO`).
- Vitrine da placa de avaliação Google com escolha de cor.
- Montador de pedido: escolhe plano e placas, calcula o total (com preço de combo) e leva ao pagamento da implantação e à assinatura mensal no Mercado Pago.

| Placa de avaliação | Comparativo dos planos |
|---|---|
| ![](docs/placa.jpg) | ![](docs/comparativo.jpg) |

## Painel dos agentes de IA

A Nodus também vende agentes de IA que atendem no WhatsApp, no Messenger e no Instagram. O painel junta todos eles num lugar só: conversas em tempo real (a equipe assume uma conversa e o agente pausa), chamados de suporte abertos pelo cliente, posts automáticos no Facebook para imobiliárias, custo de cada agente e acesso por login, em que cada cliente vê só o agente dele, com a cor e o logo da empresa dele.

**Demonstração com dados fictícios:** https://arthurfuturedev.github.io/nodus/painel/?demo=1 · **[Aba por aba, em 13 páginas](https://github.com/arthurfuturedev/arthurfuturedev/blob/main/painel-nodus/carrossel-painel-nodus.pdf)**

![Painel Nodus](docs/painel.jpg)

As telas (`painel/`) ficam no GitHub Pages; o servidor (`painel-servidor/`) roda em Node, sem dependências, na VPS junto do n8n, e se instala com um comando. Como instalar e ligar no n8n: [painel-servidor/README.md](painel-servidor/README.md).

## Estrutura

```
index.html        site de vendas (página única, sem dependências)
demos/            hubs gerados: clientes reais e demonstrações
hub/
  base.html       motor do hub (HTML, CSS e JavaScript puros)
  gerar.py        configuração dos clientes reais e geração dos arquivos
  ficticias.py    configuração das demonstrações
  dados.json      cardápios, serviços e catálogo
  img/            logos e fotos usadas nos hubs
docs/             prints deste README, com dados fictícios no painel
painel/           telas do painel dos agentes (GitHub Pages)
painel-servidor/  servidor do painel: Meta, Claude, conversas, posts e custos (VPS)
```

## Como gerar os hubs

```bash
python3 hub/gerar.py . demos
```

Cada hub sai como um único arquivo HTML, com as imagens embutidas. No `gerar.py`, o bloco `ANALYTICS` recebe o código do relatório de cada cliente (Google Analytics 4 ou Umami). As placas são gravadas com `?o=nfc` e o QR code com `?o=qr`, para o relatório separar a origem de cada acesso.

## Tecnologias

HTML, CSS e JavaScript sem frameworks · Python para gerar os arquivos · Playwright para os testes · NFC e QR code · Mercado Pago (assinaturas) · Google Analytics 4 / Umami · GitHub Pages · Node 22 com SQLite embutido, Graph API da Meta e Claude API no painel dos agentes

---

Feito por Arthur Rodrigues Oliveira e Keni.
