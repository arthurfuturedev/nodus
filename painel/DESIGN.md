# Painel Nodus: contrato de design (PROVISÓRIO)

Status: provisório. Foi escrito a partir da revisão visual de 18/12/2026 (`docs/superpowers/reviews/2026-12-18-ui-design-review-painel.md`). O tema foi decidido em 23/12/2026: escuro da marca como padrão e claro como opção. Toda regra daqui vale até ser trocada por decisão do Arthur.

## Para que serve

O painel é de trabalho (registro "Operate"). Quem usa:
- o dono da Nodus, para acompanhar as empresas clientes, os custos e os chamados;
- o cliente (por exemplo, a imobiliária), para ver as conversas do agente, abrir chamados e manter o que o agente sabe.

- **Resultado:** quem atende encontra em segundos a conversa que precisa de uma pessoa e assume sem erro de empresa.
- **Troca aceita:** densidade (texto de 13 a 15px) em troca de ver mais conversas de uma vez.
- **Sempre na mão de uma pessoa:**
  - assumir e devolver a conversa;
  - apagar dados de contato (LGPD);
  - ligar tokens;
  - criar acessos;
  - qualquer mensagem enviada pela equipe.

## Cor

| Papel | Token | Uso |
|---|---|---|
| Fundo da página | `--tinta` `#0b0e14` | fundo |
| Superfície | `--painel` `#151b28` | cartões, blocos, lado |
| Superfície 2 | `--painel2` `#1f283a` | campos, itens dentro de cartão, hover |
| Superfície 3 | `--painel3` `#2b3750` | selo sem logo, chip neutro |
| Texto | `--texto` `#eceff5` | texto principal |
| Texto apagado | `--mudo` `#98a2b5` | meta, legendas (5,5 a 6,9:1) |
| Divisória | `--linha`, `--linha-forte` | só separação; nunca contorno de campo |
| Contorno de campo | `--borda-campo` `#6b7489` | input, select, textarea (3:1 ou mais em todas as superfícies) |
| Ação e foco | `--sinal` `#62d6e3` | botão principal, anel de foco |

Cores de significado, só para estado:
- `--quente`: lead quente;
- `--morno`: lead morno;
- `--frio`: lead frio;
- `--ok`: ativa / pronto;
- `--alerta`: pede ação (alguém está esperando);
- `--erro`: erro;
- `--violeta`: gente da equipe (com quem está, notas, balão).

**Regra:** nenhuma cor de significado vira categoria ou decoração. O segmento de uma empresa é escrito no chip, sem cor própria. Uso permitido: a faixa laranja de 3px no item de lista de um lead quente. Ela é estado (não enfeite) e repete a etiqueta "Quente".

**Um lugar só:** toda cor fica em `:root`, no começo do `app.css`. As "de cada lugar" (balões, selo da IA, letra sobre cor cheia, sombras, logo) nascem das principais com `color-mix` ou `var`, então um tema novo troca as principais e quase tudo acompanha. O teste `cores.test.js` falha se aparecer cor fixa fora dali.

**Escuro e claro:** o escuro é o padrão. O claro fica em `:root[data-tema='claro']`, logo abaixo do escuro, e só troca cores: nada de tamanho ou posição. `tema.js` lê a escolha do aparelho e põe o `data-tema` antes de a página aparecer; a escolha fica em Conta, "Aparência". Nos dois modos, todo texto tem contraste de 4,5 ou mais no fundo em que aparece (o teste `cores.test.js` confere os pares). Regras do claro:

- etiqueta tem fundo bem claro da própria cor e texto escuro da mesma cor;
- âmbar de texto é escuro (`--alerta`); âmbar preenchido é vivo com letra escura (`--alerta-cheio`, `--sobre-alerta`);
- o que se clica ou se preenche (botão, campo, lista de escolher) é branco com borda; cinza é só para o que está desligado;
- a aba ativa do menu tem fundo próprio (`--aba-ativa`), mais forte que os outros cinzas;
- cliente é balão branco com borda, IA é ciano claro com o selo "IA", equipe é violeta cheio com letra branca.

**Lead, nos dois modos:** Quente, Morno e Frio têm cada um a sua cor (`--quente`, `--morno`, `--frio`), e Morno é amarelo, diferente do âmbar de "Esperando". A área "Lead" só ganha cor depois de classificada. O número de "Quentes" usa a cor de Quente.

**Desligado:** cinza, sem borda, com letra legível (`--fundo-desligado`). Nada de deixar meio transparente: a letra some.

**Espera:** "Esperando a equipe" e "Esperando resposta" são âmbar. Acima de 1 h, a etiqueta fica preenchida (`.tag-cheia`). O número de Conversas no menu usa o mesmo âmbar.

## Tipo

Famílias: Geist para o texto e Bricolage Grotesque para títulos e números.

| Tamanho | Papel |
|---|---|
| 12 | legenda, contador, meta pequena |
| 13 | meta, botão pequeno, chip |
| 14 | texto de interface (botão, rótulo, tabela) |
| 15 | corpo de mensagem e de texto longo |
| 16 | número em cartão, título de lado |
| 18 | título de bloco e de seção |
| 22 | nome do contato, título de diálogo, cartão de empresa |
| 26 | título da aba (h1) e número grande |
| 30 | título da tela de entrar |
| 42 | nome da empresa na ficha (clamp 28–42) |

A faixa de 12 a 15 tem passos de 1px por ser uma interface densa. Acima de 15, os passos são distintos. Pendente: decidir se 13 e 14 viram um tamanho só.

## Raio

- **6:** chip, etiqueta, `kbd`.
- **8:** campo, botão, item de lista, aviso, linha dentro de cartão.
- **12:** cartão, bloco, diálogo, balão de mensagem.
- **999:** contador redondo, interruptor.

Exceções registradas:
- o selo (logo ou iniciais) tem raio proporcional ao tamanho, cerca de 21% do lado (`24/112`, `18/84`, `10/44`, `12/56`);
- os segmentos da barra de implantação têm `2px`.

## Componentes

- **Filtro de lista de escolha única:** um só idioma, `.pilulas` / `.pilula`, com o escolhido em fundo `--texto`. Vale para Conversas, Chamados, Eventos e Posts.
- **Ação de linha** (Editar numa linha de lista) é `botao-fantasma`. **Ação de seção** (no cabeçalho do bloco) é botão contornado. As duas podem ter o mesmo rótulo; a prominência segue o papel.
- **Metadado** ("Aberto por… em…") é texto apagado, nunca chip com borda.
- **Erros:** o cliente vê o que aconteceu e o que vem depois, em português. Código técnico só aparece para a equipe Nodus.
- **Celular:** a barra de baixo rola de lado. O item atual sempre fica à vista, e a borda esmaece quando há mais itens.

## Pendente

- **z-index por papel:** base, lado, aviso, diálogo. Hoje são os literais 1, 10, 20, 30 e 60.
