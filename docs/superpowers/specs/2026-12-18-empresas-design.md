# Área Empresas do Painel Nodus

Data: 18/12/2026. Pedido do Arthur, aprovado em conversa ("siga essa minha ideia e deixe bem alinhado").

## Para que serve

Quando a Nodus fecha uma empresa nova, os donos (Arthur e Keni) cadastram tudo pelo painel em minutos:
a empresa, os agentes dela e o acesso do cliente. Hoje isso exige o console da VPS (o arquivo `agentes.json`)
e reiniciar o painel. Também é o lugar para guardar os documentos de cada cliente (cartão CNPJ, contrato social)
e para ver de relance quem é quem.

Hoje só existe a imobiliária (Edna Telles). Bistrôs e madeireiras estão encaminhados, então nada pode ser
amarrado a imóveis.

## Metas

- Aba **Empresas** no mesmo painel e com o mesmo login, visível só para os donos. É a primeira tela deles ao entrar.
- Lista de empresas em cartões: logo (ou iniciais), nome, CNPJ, segmento, situação, agentes, mensalidade, sobra do mês, implantação.
- Ficha da empresa com um **cartão de identidade no topo** (logo, nome, razão social, CNPJ, segmento, cidade, cliente desde)
  e, abaixo: implantação, agentes, acessos, dados cadastrais e documentos.
- Cadastrar empresa (com busca dos dados pelo CNPJ), agentes (canais, fluxo do n8n, mensalidade) e acessos do cliente.
- Subir logo e documentos (PDF, JPG, PNG). Só os donos veem e baixam.
- Mudança vale na hora, sem reiniciar.

## Fora do escopo

- Cobrança automática.
- Criar o fluxo do n8n pelo painel (cada ramo terá um fluxo diferente; o painel só guarda o link).
- Histórico próprio da empresa (os eventos continuam na aba Eventos, por agente).

## O que não pode acontecer

- Cliente ou equipe não-dona ver ou baixar dados e documentos de empresas.
- Token de Página voltar para a tela.
- Perder o cadastro atual do Telles na troca do arquivo para o banco.
- Apagar dados por engano: empresa é arquivada, nunca apagada.

## Abordagens consideradas

1. **Página separada só do admin**: segundo login e segundo lugar para proteger. Descartada.
2. **Área Empresas dentro do painel, só para donos** (escolhida): mesmo login, o servidor recusa quem não é dono.
3. **Gerar o fluxo do n8n a partir de um modelo**: só compensa quando houver vários clientes do mesmo ramo. Fica para depois.

## Como fica

### Dados

- `empresas`: id (slug), nome (fantasia), razão social, CNPJ (só dígitos, único), segmento, situação
  (`implantacao`, `ativa`, `pausada`, `arquivada`), responsável, telefone, e-mail, endereço, cidade, UF, CEP,
  dia de vencimento, observações, logo.
- `agentes`: id, empresa, JSON do agente no formato do `agentes.json` (mais o link do fluxo do n8n).
  O nome da empresa do agente passa a vir da empresa.
- `documentos`: empresa, nome, tipo (CNPJ, contrato social, outro), formato, tamanho, quem subiu, quando.
  O arquivo fica na pasta de dados da VPS (entra no backup junto com o banco).
- `usuarios.empresa_id`: o acesso do cliente pertence a uma empresa.

### Regras

- Na primeira vez que a versão nova sobe, o `agentes.json` é copiado para o banco: uma empresa por nome de
  cliente, já como `ativa`. O arquivo continua lá como cópia e não é mais lido depois disso.
- Mensalidade continua por agente (é o que a aba Custos já usa); a empresa mostra a soma.
- Empresa `pausada` ou `arquivada`: o agente para de responder (o painel diz isso ao n8n), as mensagens continuam chegando.
- Empresa `arquivada`: os acessos do cliente param de entrar e são desconectados.
- Agente novo numa empresa: todos os acessos dessa empresa passam a vê-lo.
- Documento: só PDF, JPG ou PNG, conferido pelo conteúdo do arquivo, até 15 MB. Logo: PNG, JPG ou WebP, até 2 MB.
- CNPJ conferido pelos dígitos verificadores. A busca de dados usa a BrasilAPI (pública) e só preenche o formulário.

## Decisões minhas (o Arthur confere)

- No lugar do cadastro em 3 telas seguidas, a ficha da empresa tem uma lista de **implantação**
  (dados, agente, fluxo do n8n, Página ligada, acesso do cliente, primeira conversa). Na vida real o token
  ou o fluxo costumam ficar prontos dias depois; a lista mostra o que falta.
- Para donos, a aba "Empresa" antiga (base de conhecimento do agente) passa a se chamar "Conhecimento",
  para não confundir com "Empresas". Para o cliente continua "Empresa".
- Pausar a empresa para o agente (pela resposta `agente_deve_responder`).
- Busca de dados pelo CNPJ.
