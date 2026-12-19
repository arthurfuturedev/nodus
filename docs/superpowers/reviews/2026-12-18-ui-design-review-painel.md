# Visual Review: Painel Nodus (todas as telas)

One session: the lenses were not independent of each other.

Rodou na edição de plugin do Agentic Design Kit (`agentic-design-standards:ui-design-review`). Nenhum script do kit rodou. O que o kit faria por script foi feito assim:
- contraste composto, alvos de toque, cortes e respiro inferior: medidos com JavaScript dentro da página renderizada (Playwright + Chrome);
- validador de tokens: feito à mão sobre as variáveis do `:root` de `app.css`, porque não existe `tokens.json`;
- varredura de código: feita lendo os arquivos;
- detector de sinais de IA: não rodou. O julgamento é por revisão.

As outras duas lentes (`design-refine` e `distinctiveness-review`) não rodaram nesta passada. A revisão de distinção anterior está em `2026-12-18-distinctiveness-painel.md`.

## Verdict: MAJOR REVISION

Quase todas as correções são pequenas e conhecidas. O veredito é MAJOR por dois motivos:
- Há falhas de correção sistêmicas: a borda de todos os campos e a paleta de segmentos, que reaproveita as cores de significado.
- Não existe uma regra que governe tipo e raio: são 17 tamanhos de fonte e 14 raios diferentes.

Corrigir as telas uma a uma sem definir essa escala faz o desvio voltar.

| Dimension | Result | Reason |
|---|---|---|
| Correctness | fail | Conversa de outra empresa continua na tela; borda dos campos a 1,3:1; cores de segmento iguais às cores de estado; no celular, a aba atual fica fora da tela e o filtro de mês sai cortado. |
| Consistency | fail | Dois jeitos diferentes para o mesmo filtro de lista; "Empresas", "Empresa" e "Cadastro" lado a lado; sem escala de tipo e de raio. |
| Contextual fitness | fail | Erros crus da Meta e do servidor, em inglês e com códigos, aparecem para o cliente; instrução de desenvolvedor desatualizada na tela. |
| Craft | pass (com notas) | Texto legível em todas as telas, foco visível e formulários com rótulo em cima. As notas abaixo são locais. |

As três camadas do sistema:
- **Existência:** só há tokens de cor. Espaço, tipo, raio e z-index não têm tokens, e não há `DESIGN.md`.
- **Qualidade:** os pares de texto passam com folga (mudo entre 5,5 e 6,9:1). As bordas de componente não passam (1,3 a 1,6:1). A paleta de segmento colide com a de estado.
- **Aplicação:** os valores de tipo e raio derivam. O filtro de lista usa dois idiomas.

## Failures

### F1. Conversa de outra empresa continua aberta ao trocar de empresa

[Verified] Na largura de 1440, o dono abre a conversa "Mariana Lopes" na Edna, volta para Empresas e entra no Restaurante. A lista do Restaurante diz "Nenhuma conversa ainda.", mas o painel da direita continua mostrando a conversa da Mariana, com a caixa de resposta ativa. Captura: `vazia-d.png`.

- **Cause:** `limparContextoDaEmpresa()` (`painel/app.js:589`) zera `estado.atual` e `estado.detalhe`, mas não redesenha `#conversa` nem fecha `#lado`.
- **Preserve:** a troca de empresa sem recarregar a página e os filtros zerados.
- **Change:** depois do `Object.assign`, pôr `#conversa` de volta no estado vazio ("Escolha uma conversa."), esconder `#lado`, pôr `#aba-conversas` com `data-detalhe='nao'` e fazer o mesmo com `#chamado`.
- **Scope:** Conversas e Chamados dentro da empresa, em 1440 e em 375, para o dono. O cliente não troca de empresa.
- **Why:** standard/correctness. A tela mostra dado de um cliente dentro do contexto de outro.
- **How:** quatro linhas em `limparContextoDaEmpresa()`, reaproveitando o HTML vazio que já existe em `index.html:108`.
- **Proof:** abrir uma conversa na Edna, entrar no Restaurante e ver "Escolha uma conversa." com a caixa de resposta ausente. Repetir com um chamado aberto.
- **Uncertainty:** nenhuma.

### F2. Bordas dos campos abaixo de 3:1

[Verified] O `.campo` (`app.css:64-68`) usa a borda `--linha` (`rgba(226,232,245,.10)`). Composta, ela fica a 1,28:1 sobre `--painel` e 1,31:1 sobre `--painel2`. O fundo do campo (`--painel2`) fica a 1,10:1 do cartão. Em foco de mouse, a borda vai para `--linha-forte`, a 1,64:1.

- **Cause:** a borda do componente compartilhado `.campo`.
- **Preserve:** a altura dos campos, o raio de 8px, o fundo `--painel2` e o anel de foco do teclado (ciano, 9,4:1).
- **Change:** `border: 1px solid var(--linha)` → `border: 1px solid var(--borda-campo)`, com um token novo `--borda-campo: #6b7489`. Medido: 3,79:1 sobre painel, 4,13 sobre tinta, 3,44 sobre painel2 e 3,03 sobre painel3. Em `.campo:focus`, a borda passa a `var(--mudo)`.
- **Scope:** todos os inputs, selects e textareas (login, busca, filtros, diálogos, Empresa, lado da conversa, caixa de resposta). Os botões contornados não entram: o texto deles já identifica o componente.
- **Why:** standard/correctness, WCAG 1.4.11 (contraste de componente). O contorno é o que identifica o campo.
- **How:** um token em `:root` e duas linhas em `.campo`.
- **Proof:** borda medida a 3:1 ou mais contra a superfície em volta, em login, Nova empresa, Novo agente, Empresa e caixa de resposta, em 1440 e 375, nos estados padrão, foco e erro. Nenhum campo pode parecer botão.
- **Uncertainty:** há duas opções. `#636c80` passa nas três superfícies principais, mas fica em 2,69 sobre painel3. `#6b7489` passa nas quatro. Fique com `#6b7489`, a não ser que haja campo sobre painel3 só em casos raros e o resultado fique pesado.

### F3. Cores de segmento reaproveitam as cores de estado (vazamento da paleta semântica)

[Verified] Em `app.css:559-565`, cada segmento ganha a cor de um estado:

| Segmento | Cor | Estado que já usa essa cor |
|---|---|---|
| imobiliária | `#8dbff5` | lead frio |
| alimentação | `#f7966b` | lead quente |
| saúde | `#4ade95` | ok / ativa |
| serviços | `#62d6e3` | cor de ação e foco |
| comércio | `#a99cff` | eventos da equipe |

Essas cores pintam a faixa lateral do cartão (`app.css:578`), a barra de topo da ficha (`app.css:616`) e o selo com as iniciais. Na Visão geral, a única cliente real aparece em azul "frio".

- **Cause:** o bloco `[data-segmento]` que define `--seg`.
- **Preserve:** o chip de segmento escrito ("Imobiliária") e o selo com iniciais ou logo.
- **Change:** tirar a faixa de 4px de `.cartao-empresa::before` e a barra de 5px de `.identidade::before`. O selo sem logo passa a usar `--painel3` com texto `--texto`. O segmento fica só no chip escrito.
- **Scope:** os cartões da Visão geral, a ficha (Cadastro), o selo no trilho e o hover do cartão (`app.css:579`).
- **Why:** standard/correctness. É a regra Tier 1 "Semantic-palette leak": uma cor de estado usada como categoria corrompe o sinal. A faixa e a barra também são decoração sem dado novo, porque o chip já diz o segmento.
- **How:** remover duas regras e o bloco de seis cores.
- **Proof:** na Visão geral e na ficha, em escala de cinza e em cor, a única cor de estado à vista deve ser estado de verdade (ativa, CNPJ faltando, lead quente). Re-renderizar Visão geral e Cadastro em 1440 e 375.
- **Uncertainty:** se você quiser cor por segmento, ela precisa de uma paleta própria, sem nenhum matiz do conjunto de estado. Isso é decisão sua, não da revisão.

### F4. Barra de baixo no celular: a aba atual some da tela

[Verified] Em 375, o dono dentro da empresa tem 8 itens na barra. Em Cadastro, o item ativo fica em x=379–437, fora da tela. Cadastro e Conta só aparecem arrastando a barra para o lado, e a barra de rolagem está escondida (`app.css:696-699`).

- **Cause:** a barra de baixo (`.trilho`) com rolagem lateral escondida e sem levar o item ativo para a área visível.
- **Preserve:** a barra do cliente, que cabe (6 itens, 390/390), e os rótulos com ícone.
- **Change:** opção A (mínima): ao trocar de aba, `item.scrollIntoView({ inline: 'nearest', block: 'nearest' })` e um esmaecido na borda direita quando houver mais itens. Opção B: no celular, Cadastro e Conta saem da barra e entram num item "Mais", deixando seis itens.
- **Scope:** dono e equipe Nodus dentro da empresa, em 375 e 390. O topo do dono (4 itens) e o cliente não mudam.
- **Why:** platform convention: barra de abas com 3 a 5 itens e item ativo inequívoco. Também established principle: o lugar atual precisa estar visível.
- **How:** A é JS em `desenharTrilho()` mais um gradiente de máscara só no celular. B é um item novo e uma folha (`dialog`) com os dois destinos.
- **Proof:** em 375, em todas as abas da empresa, o item ativo inteiro dentro de 0–375. Nenhum destino alcançável só por gesto escondido.
- **Uncertainty:** escolha A se você usa o painel do dono quase só no computador. Escolha B se vai operar pelo celular.

### F5. Cortes no celular: filtro de mês fora da tela e barra da Visão geral espremida

[Verified] Em 375:
- Custos: o campo de mês vai de x=235 a 419 e sai pela direita.
- Visão geral: a busca fica com 86px e mostra só "Buscar"; o filtro de situação fica com 108px e mostra "Todas, m".

- **Cause:** `.aba-topo-acoes` (`app.css:215`) com `.campo-curto { min-width: 0; flex: 1 }` no celular (`app.css:332`). Os três controles brigam por uma linha só.
- **Preserve:** a ordem busca, filtro e ação, e o botão "Nova empresa" visível.
- **Change:** em `@media (max-width: 860px)`, `.aba-topo-acoes { width: 100% }`, a busca com `flex: 1 1 100%` (linha própria), o select e o botão dividindo a linha seguinte, e o campo de mês com `flex: 1 1 140px; min-width: 0`.
- **Scope:** Visão geral, Custos e Chamados do topo. Conferir Eventos e Posts, que usam o mesmo cabeçalho.
- **Why:** standard/correctness: conteúdo e controle cortados. Também established principle: o rótulo do filtro precisa caber.
- **How:** CSS, no bloco de celular.
- **Proof:** em 375 e 390, nenhum controle com `right` maior que a largura da tela, o placeholder da busca inteiro e a opção do select inteira.
- **Uncertainty:** nenhuma.

### F6. Erros crus e instrução de desenvolvedor na tela

[Verified] Exemplos:
- Posts (o cliente também vê): "Não deu para ler a Página: O app não tem permissão para isso. Confira… (#10) This endpoint requires the 'pages_read_user_content' permission…", em inglês e com links.
- Também em Posts: "A última leitura do site falhou: fetch failed" e "(ENOTFOUND)".
- Na aba Empresa, para o dono, o aviso manda editar `agentes.json` e um nó do n8n (`app.js:297`). Desde o Cadastro, isso é feito pelo próprio painel, na caixa "O fluxo já lê os dados da empresa".
- Em Posts, o texto do erro repete o começo: "Não deu para ler a Página: Não consegui…" (`app.js:1916`).

- **Cause:** as mensagens do servidor e da Meta são repassadas sem tradução (`app.js:1916` e textos de `atualizacoes.js`/`meta.js`). O aviso de `app.js:297` ficou de antes do Cadastro.
- **Preserve:** o detalhe técnico, que continua útil para a equipe Nodus em Eventos.
- **Change:** um mapa de erros conhecidos para frases em português com o que fazer:
  - erro #10 da Meta → "A Página está ligada, mas falta uma permissão no app da Meta para ler curtidas e comentários. A Nodus já foi avisada.";
  - ENOTFOUND / fetch failed → "Sem conexão com a Meta agora. O painel tenta de novo sozinho.".
  O texto cru vai para Eventos e só a equipe vê. O aviso de `app.js:297` passa a ser: "O fluxo de Telles ainda não lê estes dados. Ligue em Cadastro > Telles > Editar > 'O fluxo já lê os dados da empresa'."
- **Scope:** Posts (dono e cliente), Empresa (dono), Eventos (as linhas de erro aparecem para o cliente).
- **Why:** UX/product hypothesis para o tom; standard/correctness para o idioma e para a instrução errada. Um cliente não sabe o que fazer com "ENOTFOUND".
- **How:** uma função `mensagemDeErro(e, { equipe })` no front, mais o texto novo.
- **Proof:** logado como cliente, provocar os três erros e não ver nenhuma palavra em inglês, código ou URL. Logado como equipe, o detalhe aparece em Eventos.
- **Uncertainty:** a lista de erros conhecidos cresce com o uso. Comece pelos três que apareceram nesta revisão.

### F7. Dois idiomas para o mesmo filtro de lista

[Verified] Os filtros de lista de escolha única aparecem de dois jeitos:
- **Conversas** usa `.segmentos` ("Todas / Precisa de você / Quentes"). O item escolhido tem fundo `--painel3` a 1,14:1 do vizinho e só clareia o texto.
- **Chamados, Eventos e Posts** usam `.pilula`, com o escolhido em fundo branco.

Fui eu que criei essa divergência hoje.

- **Cause:** o controle novo `.segmentos` (`app.css:707-710`), criado só para Conversas.
- **Preserve:** os contadores dentro do filtro e a largura total na coluna da lista.
- **Change:** opção A: Conversas volta a usar `.pilula`, como as outras abas. Opção B: Chamados, Eventos e Posts passam a usar `.segmentos`, e o item escolhido ganha um segundo sinal (peso 600 e fundo `--texto` a 12%) para chegar a 3:1 contra o vizinho.
- **Scope:** Conversas, Chamados (topo e empresa), Eventos e as páginas em Posts, em 1440 e 375.
- **Why:** established principle (um idioma por tipo de controle). Também standard/correctness no estado escolhido de `.segmentos`, a 1,14:1.
- **How:** troca de classe no HTML e no JS, ou ajuste de `.segmentos[aria-pressed=true]`.
- **Proof:** um único seletor de filtro no CSS para todas as listas. Escolhido contra não escolhido a 3:1 ou mais, e legível em escala de cinza.
- **Uncertainty:** escolha A (menos mudança) se as pílulas brancas não incomodam. Escolha B se quer menos peso visual nas abas.

### F8. Três rótulos quase iguais para coisas diferentes (dono dentro da empresa)

[Verified] O dono dentro da empresa vê três itens com nomes parecidos:
- "Empresas" volta para a lista de clientes;
- "Empresa" é o que o agente sabe;
- "Cadastro" é a ficha da empresa.

Hoje eu removi o rótulo "Conhecimento" que existia para a equipe.

- **Cause:** o rótulo da aba `empresa` em `index.html` e a remoção do rótulo da equipe em `app.js`.
- **Preserve:** "Empresa" para o cliente, que não vê Cadastro nem Empresas.
- **Change:** para dono e equipe, o item e o título da aba viram "Conhecimento" (título: "O que o agente sabe").
- **Scope:** trilho, título da aba e título do documento, em 1440 e 375.
- **Why:** established principle (rótulo com cheiro de informação). A revisão de arquitetura de informação (`ia-review`) não existe nesta edição e não rodou.
- **How:** devolver as duas linhas que trocavam o texto quando `nodus()`.
- **Proof:** dentro da empresa, nenhum par de itens do trilho com a mesma raiz de palavra.
- **Uncertainty:** nenhuma.

### F9. Sem escala de tipo e de raio (o sistema não existe por escrito)

[Verified] Inventário de `app.css`:
- **tamanhos de fonte:** 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 26, 30, 32 e 42px. São 17 valores, com vizinhos a 1px.
- **raios:** 2, 5, 6, 8, 9, 10, 12, 14, 16, 18, 22, 24px, 50% e 999px.
- **z-index:** os literais 1, 10, 20, 30 e 60.
- **Separação:** não existe `DESIGN.md` nem `tokens.json`.

- **Cause:** a ausência de contrato. Os valores nasceram componente a componente.
- **Preserve:** as famílias Geist (texto) e Bricolage Grotesque (títulos) e as cores de `:root`.
- **Change:** proposta PROVISÓRIA, que precisa ser validada antes de ir para um `DESIGN.md`:
  - tipo: 12 / 13 / 15 / 18 / 22 / 30 / 42, com uma regra de que tamanho vai em qual papel;
  - raio: 6 (chips) / 8 (campos e botões) / 12 (cartões e diálogos) / 999 (pílula de verdade);
  - z-index por papel: base, lado, aviso, diálogo.
  Os valores atuais se mapeiam para o vizinho mais próximo.
- **Scope:** `app.css` inteiro. O ajuste é feito por papel, não por linha.
- **Why:** established principle: escala com passos distintos, sem vizinhos a 1px. Também project contract ausente.
- **How:** a skill `ui-design-system` (modo Extract) define o sistema. Depois vem uma passada de troca.
- **Proof:** no máximo 7 tamanhos e 4 raios em `app.css`. Re-renderizar as 41 capturas desta revisão sem mudança de hierarquia percebida.
- **Uncertainty:** a escala é um rascunho. Ela muda a densidade da lista de conversas. Valide primeiro em Conversas e Cadastro.

### F10. Região "ao vivo" grande demais

[Inferred] `aria-live="polite"` está no painel inteiro da conversa (`index.html:107`), no do chamado (`:240`) e na grade de empresas (`:134`). Cada redesenho pode fazer o leitor de tela anunciar o painel todo, e não só a mensagem nova.

- **Cause:** o atributo nos contêineres grandes.
- **Change:** tirar o atributo desses três. Anunciar mensagem nova numa região própria, escondida, com "Nova mensagem de Mariana Lopes".
- **Proof:** com o leitor de tela ligado, uma mensagem nova gera um único anúncio curto.
- **Uncertainty:** não testei com leitor de tela. A conclusão vem do código e do ritmo de atualização.

## Warnings and optional notes

- **Cartões da Visão geral desalinhados:** os números do rodapé não ficam na mesma altura. O cartão com menos conteúdo fica com 23px vazios embaixo (medido). Correção: cartão em coluna flex e `.cartao-numeros { margin-top: auto }`.
- **"Editar" com dois visuais no Cadastro:** contornado no cabeçalho de seção, só texto na linha do agente. Use um só.
- **Eixo esquerdo da ficha:** o conteúdo do cartão de identidade começa 10–12px à direita do conteúdo dos outros cartões (padding de 30 contra 18–20).
- **Chamado:** "Aberto por Edna em 18/12 às 18:06" aparece como chip com borda (`app.js:1674`). É metadado, deve ser texto simples apagado.
- **Eventos no celular:** os 7 números quebram em linhas tortas (flex-wrap com larguras diferentes). Use grade de 2 colunas.
- **Aviso de notificações:** não tem botão "Agora não". No celular, cobre o título por 7 s na primeira vez.
- **Tabelas de Custos:** a rolagem lateral não tem nome nem foco (`index.html:305-322`). Adicione `role="region"`, `aria-label` e `tabindex="0"`.
- **Troca de aba:** não muda o título do documento e não move o foco.
- **Lado da conversa no celular:** sombra de 40px de desfoque e deslocamento negativo (`app.css:432`). É uma folha, então elevação alta é aceitável. Reduza para 16px se quiser seguir o teto do kit.
- **Login:** o subtítulo fala em "custos" para todo mundo, mas o cliente não vê custos.
- **"Ver demonstração" no login:** é uma porta de venda proposital. Fica registrado como decisão.
- **Campos da linha de canal no Novo agente:** só têm placeholder ("ID da Página", "Nome (ex.: …)", "CRECI"). O nome acessível existe, mas some da vista depois de preenchido. Ponha rótulo visível em cima.

### NEEDS INTENT (pergunta aberta para você)

Tema escuro permanente, fundo quase preto e um só ciano: são sinais Tier 2 e 3 de interface gerada.
- Se é a marca da Nodus e você quer mantê-la no painel, vira decisão registrada.
- Se não, o painel ganha um tema de trabalho próprio.

## What's working

- **Texto legível em todas as 41 capturas:** nenhum par de texto ficou abaixo de 4,5:1 no contraste composto medido. O texto apagado fica entre 5,5 e 6,9:1.
- **Foco de teclado visível:** contorno ciano de 2px, a 9,4–11,3:1.
- **Formulários:** os principais têm rótulo em cima, dica e contador no próprio campo.
- **Mensagens do agente e da equipe:** o nome do autor separa umas das outras, sem depender da cor. O que o modelo inferiu aparece marcado ("Leitura automática", "Escrito por Telles").
- **Cliente:** a barra cabe no celular, e o cliente não vê Custos nem Cadastro.
- **Movimento:** há um ramo para movimento reduzido, e a animação contínua indica um estado ao vivo.
- **Fontes:** servidas pelo próprio painel e carregadas.
- **Estrutura:** a hierarquia de cabeçalhos está correta, e os diálogos são nativos, fecham com Esc e prendem o foco.

## Coverage

- **Larguras renderizadas:** 1440×900 e 375×812, com as medidas de corte repetidas em 375.
- **Dono, topo:** login, erro de login, Visão geral, Chamados com um chamado aberto, Custos e Conta.
- **Dono, dentro da empresa:** Conversas, conversa aberta, lado no celular, Eventos, Chamados, Empresa, Posts e Cadastro.
- **Diálogos:** Nova empresa, Novo agente, Criar acesso e Abrir chamado.
- **Outros:** empresa vazia (Restaurante) e foco por teclado.
- **Cliente:** Conversas, Chamados, Empresa e Eventos, em 1440 e 375.
- **Estados vistos:** padrão, escolhido, foco, desabilitado ("Salvar dados"), erro (login e Posts) e vazio (lista, documentos, respostas rápidas, chamados).
- **Medições:** contraste composto de todo nó com texto, alvos abaixo de 24px (só links dentro de texto, cobertos pela exceção de espaçamento), controles sem nome (nenhum), rolagem lateral da página (nenhuma), carregamento de fontes, respiro inferior de cartões e ficha, e contraste das bordas calculado dos tokens.
- **[Not assessable]:**
  - hover e pressionado;
  - carregamento (spinners e esqueletos);
  - sessão expirada, sem conexão e zoom de 200%;
  - diálogo "Colar token" (no teste local todos os canais tinham token);
  - leitor de tela;
  - a seção 7b de IA, só em parte: não havia conversa local com resposta do agente em andamento;
  - idioma do campo de mês: o "December 2026" é o idioma do Chrome de teste, e num Chrome em português aparece "dezembro".

## Lessons (closing step, nothing persisted)

- **Bucket 1 (rule existed):** F2, F3, F4, F5, F6, F7, F8, F10 and the notes. As regras já cobriam todos esses casos.
- **Bucket 2 (project decision, needs your authorization):**
  - F9: escala de tipo, raio e z-index num `DESIGN.md`;
  - F3: se haverá paleta de categoria separada;
  - NEEDS INTENT: o tema escuro.
- **Bucket 3 (candidate, reported only):** F1. Ao trocar de contexto de dono dos dados (empresa, conta), todo painel que mostra dado desse contexto volta ao estado vazio, e não só o estado em memória. Não registrado.

## Re-check (19/12, depois das correções)

Mesma cobertura da primeira passada: 41 telas, 1440×900 e 375×812, as mesmas medições.
- Nenhum texto ficou abaixo do mínimo. O aviso foi medido parado na tela, porque em transição de opacidade a leitura sai falsa.
- Nenhum controle sem nome.
- Nenhuma rolagem lateral na página.

| Finding | Estado | Prova |
|---|---|---|
| F1 | resolvido | `vazia-d`: o Restaurante mostra "Escolha uma conversa.", sem a conversa da Edna e sem a caixa de resposta. |
| F2 | resolvido | Token `--borda-campo #6b7489`, calculado entre 3,03 e 4,13:1 nas quatro superfícies. A borda renderizada não foi medida por script. |
| F3 | resolvido | Sem faixa lateral, sem barra de topo, selo e chip neutros. As cores de estado ficam só para estado. |
| F4 | resolvido | Em 375, o item ativo fica dentro de 0–375 nas seis abas da empresa. A borda esmaece quando há mais itens. |
| F5 | resolvido | Custos: o lado direito dos controles fica em 359 de 375. Filtro de situação sem corte (texto encurtado para "Sem as arquivadas"). |
| F6 | resolvido para os erros vistos | O cliente lê "Sem conexão agora…" no lugar de "fetch failed" e "ENOTFOUND". A equipe vê o detalhe. O caminho do erro #10 foi testado só pelo mapa, não renderizado aqui. |
| F7 | resolvido | Conversas usa as mesmas pílulas de Chamados, Eventos e Posts. `.segmentos` saiu do CSS. |
| F8 | resolvido | "Conhecimento" para a equipe; título "O que o agente sabe". |
| F9 | parcial | Tamanhos de fonte de 17 para 10; raios em 6 / 8 / 12 / 999, mais as exceções do selo e da barra de 2px. `painel/DESIGN.md` foi criado como PROVISÓRIO. Faltam o z-index por papel e a decisão sobre 13/14. |
| F10 | resolvido no código | As regiões grandes não são mais "ao vivo". Uma região escondida anuncia só a mensagem nova do cliente. Não testado com leitor de tela. |

Notas:
- Feitas: números dos cartões alinhados no pé, eixo esquerdo da ficha em 18px, metadado do chamado como texto, Eventos em 2 colunas no celular, aviso com "Agora não", tabelas com nome e foco, título por tela e foco no h1 ao trocar de aba, sombra do lado com 16px, subtítulo do login e rótulos nos campos do canal.
- "Editar" com dois visuais ficou como está, por decisão: ação de linha é mais discreta que ação de seção. A regra está no `DESIGN.md`.

Introduzido e resolvido nesta passada: o rótulo "Conhecimento" cortava no trilho de 84px. O trilho passou a 96px, e nenhum rótulo corta mais.

Novo nesta passada: Custos por empresa. O topo traz um cartão por empresa; clicar abre o detalhe (agentes, modelo, dia) com "Todos os custos" para voltar. Testado em 1440 e 375 e pela suíte (`custos: o topo traz uma linha por empresa…` e `custos: o total real da organização não é atribuído a um grupo de agentes`).

**Verdict after fixes: MINOR FIXES.** As falhas de correção foram resolvidas. O que resta é limitado e está registrado:
- F9 parcial;
- a pergunta do tema.
