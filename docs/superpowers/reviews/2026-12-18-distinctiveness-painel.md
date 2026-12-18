## distinctiveness-review · Painel Nodus (Empresas, ficha, Conversas)

UNVERIFIED — detector not run in this edition; judged by review (render + code).
Direction source: approved system (de facto) — o site da Nodus usa a mesma tinta #0B0E14, o ciano #62D6E3, Bricolage Grotesque e Geist. Não há brief visual escrito para o painel.
Surfaces: Empresas → Operate · Ficha → Operate/Read · Conversas → Operate · Login → Operate
AI product: yes — o painel mostra e controla o que um agente de IA responde aos clientes da empresa.
Machine evidence: static n/a · browser n/a · scan.sh n/a (judged by review; detector not run). Renders: produção 1536px (Empresas, ficha, Conversas), local 1440px e 390px.

### Judgement gates

| Gate | Verdict | Where | Reason |
| --- | --- | --- | --- |
| `generic-page-shape` | JUSTIFIED | Conversas | Lista + conversa + dados do cliente é a forma do trabalho de atendimento. |
| `build-repeat` | NOT ASSESSABLE | — | Não há registro de builds. |
| `category-reflex` | JUSTIFIED | Conversas | Caixa de entrada em três colunas: a equipe da empresa precisa reconhecer para agir. |
| `direction-drift` | NOT ASSESSABLE | — | Não há direção escrita além do site. |
| `costume` | CLEAR | — | — |
| `centred-hero` | JUSTIFIED | login | Tela de uma tarefa só (entrar). |
| `identical-card-grid` | JUSTIFIED | Empresas | Empresas são itens paralelos que o dono compara. |
| `hero-metric-layout` | JUSTIFIED | ficha, números | Mensalidade, IA e sobra são dados reais do banco, que o dono veio ver. |
| `default-nav-footer` | CLEAR | — | — |
| `single-font` | CLEAR | — | Duas famílias, com hierarquia. Ressalva: a Bricolage 800 aparece em todo título interno (nome do contato, "Conversas"), linguagem de página de venda numa tela de trabalho. |
| `tracked-caps-labels` | CONFIRMED SLOP | painel lateral (ATENDIMENTO, NOTAS INTERNAS, DADOS PESSOAIS) | Caixa alta espaçada como voz dos rótulos, sem marca que peça isso. |
| `pill-everything` | CONFIRMED SLOP | Conversas: 3 fileiras de filtros, chips do topo da conversa, etiquetas da lista | Pílula para filtro, estado, Página, janela de 24 h e alternância: sem papel por raio. |
| `acid-on-black` | NEEDS INTENT | app inteiro | O ciano no quase-preto é da marca (site). Pergunta: o painel do cliente usa o dia inteiro a mesma cara da marca? Sim → JUSTIFIED (só marcar estado com o ciano). Não → CONFIRMED SLOP (tela de trabalho com fundo próprio). |
| `broadsheet-default` | CLEAR | — | — |
| `unearned-decoration` | CLEAR | — | Faixa de cor do segmento e linha tracejada dos números têm função (identificar, agrupar). |
| `decorative-background` | CLEAR | — | — |
| `rough-svg-illustration` | CLEAR | — | — |
| `redrawn-chrome` | CLEAR | — | — |
| `lottie-for-simple` | CLEAR | — | — |
| `mixed-icon-sets` | CLEAR | — | Um só desenho de ícones de linha. |
| `highlight-misplaced` | CLEAR | — | — |
| `uniform-hover` | CLEAR | — | — |
| `imitation-material` | CLEAR | — | — |
| `geometric-crop` | CLEAR | — | — |
| `invented-evidence` | CLEAR | demonstração | Dados de exemplo com faixa "Demonstração". |
| `success-theatre` | CLEAR | — | — |
| `tooltip-timing` | CLEAR | — | — |
| `auto-advance` | CLEAR | — | — |
| `radio-tab-jump` | CLEAR | — | — |
| `row-alignment` | CONFIRMED SLOP | topo da conversa | Chips, botão-texto "Dados do cliente" e a alternância em alturas diferentes na mesma linha. |
| `input-geometry` | CONFIRMED SLOP | app.css `.campo:focus` | Foco mostrado só trocando a cor da borda, com outline removido. |
| `missing-states` | CLEAR | — | Botões têm foco visível global. |
| `hero-fit` | CLEAR | — | Telas de trabalho. |
| `section-head-collapse` | CLEAR | — | Cabeçalhos quebram no celular. |
| `ai-generated-marker` | CLEAR | — | Mensagem do agente marcada com o nome dele, sem brilho ou varinha. |
| `ai-chat-default` | JUSTIFIED | Conversas | A tarefa é mesmo conversa com o cliente final. |
| `ai-prompt-hero` | CLEAR | — | — |
| `ai-badge-decoration` | CLEAR | — | Modelos só aparecem em Custos, para a Nodus. |
| `ai-undesigned-run` | CLEAR | — | — |
| `ai-persona-voice` | CONFIRMED SLOP | textos de ajuda da Conversas | Frases explicativas em toda parte ("Telles fica quieto nesta conversa", estado vazio com parágrafo) no lugar de rótulos e estados claros. |

Indicadores somados (nível 3): pílulas em tudo, caixa alta espaçada, quase-preto com um ciano, pontuação de glifos (meta com "·" e "—" no topo da conversa). Quatro juntos: a tela parece montada por padrão.

### Sameness read

A Conversas trocaria de lugar com qualquer painel de atendimento gerado: fundo azul-quase-preto, ciano, pílulas, títulos em Bricolage. O que só existe aqui é o cartão de identidade da empresa (logo real, cor por segmento) e o agente com nome próprio na conversa ("Telles responde"). É isso que a reorganização por empresa deve pôr na frente.
