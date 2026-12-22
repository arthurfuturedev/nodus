# Classificação do lead (Quente, Morno, Frio)

O painel guarda e mostra a temperatura de cada conversa. Quem lê a conversa e decide é um passo **separado** do fluxo, com o Claude Haiku 5.5. A resposta do agente ao cliente **não muda**: ele continua escrevendo texto normal, com os marcadores de sempre.

Por que separado, e não o agente devolvendo JSON em toda resposta:

- **Custo.** O JSON a mais sairia como tokens de saída do Sonnet (US$ 10 por milhão), em toda resposta. A leitura com o Haiku custa US$ 0,10 por milhão de entrada e US$ 0,50 de saída. Para 600 conversas por mês, fica algo como R$ 5 a R$ 14 com o Haiku, contra uns R$ 30 com o JSON dentro do Sonnet (estimativa).
- **Risco.** Se o agente quebrar o JSON, o cliente recebe lixo ou nada. Os nós que montam os balões, buscam imóveis e passam ao corretor leem o texto do agente e teriam de ser refeitos.
- **Isenção.** Quem vende não é o melhor juiz do próprio lead. Um leitor à parte, com a regra "na dúvida, a temperatura mais baixa", tende a errar menos para cima.

## Onde entra no fluxo "Agente Messenger"

Depois de `Painel: resposta enviada`, três nós, todos com **continuar se der erro** (se falharem, o agente segue normal):

1. **Lead: ler conversa** (HTTP Request)
   - POST `https://api.anthropic.com/v1/messages`
   - Autenticação: *Predefined credential type* → **Anthropic** (a mesma credencial do nó `Claude`).
   - Cabeçalho `anthropic-version: 2023-06-01`.
   - `thinking: disabled` é obrigatório: o Haiku 5.5 pensa por padrão, o pensamento conta nos 300 tokens e a resposta volta vazia (foi o que aconteceu em 22/12/2026). Não mande `temperature`.
   - Corpo (JSON):
     ```
     ={{ JSON.stringify({
       model: 'claude-haiku-5-5',
       max_tokens: 300,
       thinking: { type: 'disabled' },
       system: <o prompt abaixo, com os dados da empresa do painel no fim>,
       messages: [{ role: 'user', content: 'Conversa (mais antiga primeiro):\n\n' +
         ($('Painel: mensagem recebida').first().json.historico || []).map(m => (m.role === 'user' ? 'Cliente: ' : 'Atendente: ') + m.content).join('\n') +
         '\nAtendente: ' + <texto da resposta que acabou de ir> }]
     }) }}
     ```
2. **Lead: interpretar** (Code) — o código no fim deste arquivo.
3. **Painel: lead** (HTTP Request) — POST `http://painel-nodus:3001/api/n8n/lead` com a saída do passo 2. Opcional: um segundo POST para `/api/n8n/uso` com `modelo` e `uso`, para o custo da leitura aparecer em Custos.

## Prompt do leitor (system)

```
Você lê a conversa entre o atendente virtual de uma imobiliária e um cliente no Messenger e classifica o cliente (lead). Você não conversa com ninguém: devolve só um JSON.

Empresa: Edna Telles Imóveis, Tangará da Serra (MT). Vende casas, apartamentos e terrenos, com financiamento pela Caixa (Minha Casa Minha Vida, SBPE, Pró-Cotista).

Temperaturas:

QUENTE: alta chance de fechar logo. Precisa de pelo menos dois destes sinais:
- renda, entrada ou orçamento informados e compatíveis com o imóvel que procura (ou acima dele), ou pagamento à vista;
- urgência ou prazo curto ("quero mudar este mês", "quero visitar", aceitou ou pediu visita);
- deixou telefone ou WhatsApp, ou pediu para falar com uma pessoa.

MORNO: interesse real, ainda decidindo. Faz perguntas específicas sobre imóveis, compara opções, depende de aprovação de crédito ou planeja para daqui a alguns meses.

FRIO: só disse oi ou perguntou preço sem dar detalhes; orçamento claramente incompatível (por exemplo, renda baixa querendo imóvel de alto padrão sem entrada); ou procura algo fora da região ou do tipo de imóvel que a empresa vende.

Regras:
- Julgue pelos fatos que o cliente disse. Não pelo tom do atendente nem pela simpatia do cliente.
- Nunca invente telefone, renda, entrada ou orçamento. Se o cliente não disse, use null.
- Na dúvida entre duas temperaturas, escolha a mais baixa.
- motivo: até 10 palavras, em português, citando os fatos. Exemplo: "Renda R$ 9 mil, casa até R$ 300 mil, quer visitar".
- interesse: o que o cliente procura, em até 15 palavras, ou null.
- orcamento: renda, entrada ou valor que o cliente disse, como ele disse, ou null.

Responda somente com este JSON, sem nenhum texto antes ou depois e sem crases:
{"temperatura":"QUENTE ou MORNO ou FRIO","motivo":"...","telefone":null,"orcamento":null,"interesse":null}
```

Se o painel tiver dados da empresa preenchidos (aba Empresa), acrescente ao fim do prompt `$('Painel: mensagem recebida').first().json.conhecimento`. Isso ajuda a julgar "fora da área de atuação".

Para outro tipo de negócio (delivery, loja), troque a linha "Empresa:" e os sinais de QUENTE pelos daquele negócio.

## Código do nó "Lead: interpretar"

```js
// Lê o JSON do Haiku com tolerância: aceita texto antes/depois e ```json em volta.
// Sem uma temperatura válida, não manda nada ao painel (melhor nenhuma etiqueta do que uma errada).
const resposta = $json;
const bruto = (resposta.content || []).map((c) => c.text || '').join('').trim();
let lead = null;
try {
  lead = JSON.parse(bruto);
} catch {
  const m = bruto.replace(/```(json)?/gi, '').match(/\{[\s\S]*\}/);
  if (m) {
    try { lead = JSON.parse(m[0]); } catch { lead = null; }
  }
}
const temperatura = String(lead?.temperatura || '').trim().toUpperCase();
if (!['QUENTE', 'MORNO', 'FRIO'].includes(temperatura)) return [];
const limpo = (v, max) => {
  const s = v == null ? '' : String(v).trim();
  return s && !/^(null|-|n\/?a)$/i.test(s) ? s.slice(0, max) : null;
};
return [{
  json: {
    pagina_id: $('Config').first().json.PAGE_ID,
    contato_id: $('Filtrar mensagem').first().json.psid,
    temperatura,
    motivo: limpo(lead.motivo, 160),
    telefone: limpo(lead.telefone, 30),
    orcamento: limpo(lead.orcamento, 120),
    interesse: limpo(lead.interesse, 300),
    modelo: resposta.model || 'claude-haiku-5-5',
    uso: resposta.usage || null,
  },
}];
```

## O que o painel faz com isso

- Etiqueta Quente, Morno ou Frio na lista, filtro por temperatura e destaque para quente ainda sem atendimento.
- Card do lead no painel do cliente: temperatura com troca manual em 1 clique, motivo, renda ou orçamento, o que procura, telefone com "Copiar" e "Abrir no WhatsApp".
- Ajuste manual vale até alguém clicar em "Voltar ao automático": a leitura não passa por cima, só atualiza orçamento e o que procura.
- Na primeira vez que um lead fica quente: evento "Lead quente: …" e alerta com som e notificação. Esfriar e esquentar de novo não repete o alerta.
- Ficar quente **não** pausa o agente nem passa ao corretor. A passagem continua com o `[PASSAR_CORRETOR]` do fluxo; o alerta é para a equipe acompanhar.
