---
name: terminus-perguntas
description: Formato obrigatório das perguntas para o usuário, que as responde pelo Terminus (o notch na tela que mostra e responde as sessões do Claude Code). Use SEMPRE que for terminar uma resposta com uma ou mais perguntas, pedidos de decisão, aprovação, escolha ou confirmação — inclusive quando for uma pergunta só, e inclusive depois de compactar o contexto. Sem este formato, o Terminus pode deixar perguntas de fora do cartão, e o usuário responde sem vê-las.
---

<!-- terminus-perguntas v6 · instalada e conferida pelo Terminus; editar aqui é desfeito na próxima conferência -->

# Perguntas para o Terminus

O usuário responde às suas perguntas pelo **Terminus**: um notch na tela que lê o fim da sua resposta e monta um cartão com cada pergunta, com botões de Sim e Não, as opções e um campo de texto. Ele só lê com certeza o formato abaixo. Uma pergunta fora dele pode sumir do cartão, e o usuário responde as outras sem saber que ela existia.

## O formato

No **fim** da resposta, e só lá:

```
**Perguntas para você:**
1. Posso publicar a trilha nova hoje? Ela já passou nas provas.
2. Qual ordem usar no menu Gestão? (escolha uma)
   - a) A dos slides (recomendado) — fica igual ao que ele mostrou
   - b) A de hoje — nada muda para a equipe
3. Quais telas entram na revisão de hoje? (pode marcar várias)
   - a) Agenda — a que mudou mais
   - b) Pacientes — a busca nova
   - c) Relatórios — só o filtro de data
4. Que nome vai no botão de ajuda?
```

## As regras

1. **O título é exatamente `**Perguntas para você:**`**, numa linha sozinha, logo antes da lista.
2. **Um item por pergunta**, numerados a partir de 1, mesmo quando é uma só. Nada de juntar duas perguntas num item.
3. **Cada item começa pela pergunta**, que termina em `?`. O contexto, se precisar, vem depois dela, na mesma linha, em uma ou duas frases.
4. **Opções** são subitens `- a)`, `- b)`… (de 2 a 6): o rótulo curto antes do travessão e o que acontece depois. Marque a que você recomenda com `(recomendado)` no rótulo.
5. **Diga o tipo de toda pergunta com opções**, logo depois do `?`: **`(escolha uma)`** quando só uma vale (uma opção exclui as outras), **`(pode marcar várias)`** quando ele pode escolher mais de uma (as opções se somam: o que liberar, o que entra, quais telas). É por essa marca que o Terminus mostra botões de uma escolha ou caixas de marcar; sem ela, a pergunta vira escolha única e o usuário não consegue marcar duas.
6. **Sim ou não** é pergunta fechada ("Posso publicar hoje?", "Adoto a ordem dos slides?"). **Pergunta aberta** começa por Qual, Como, Que, Onde, Quando, Quanto…: o Terminus dá o campo de texto para ela.
7. **Nenhuma pergunta no meio do texto nem depois da lista.** Depois dela, no máximo uma linha curta (por exemplo, a sua recomendação).
8. **Tudo que pede uma resposta entra na lista.** Se você escreveria "decida", "me diga", "aprova?", "o que só você decide", é um item.
9. Se não há nada para o usuário decidir, **não crie a seção**.

## A marca do fim (sempre)

**Toda** resposta final termina com uma linha só com a marca do Terminus, que diz se ela pede algo ao usuário. Ela fica invisível no terminal, e é por ela que o Terminus sabe, com certeza, se abre o cartão:

- pede resposta, decisão, aprovação, escolha ou confirmação → `responder` (as perguntas vêm antes, no formato acima);
- não pede nada → `pronto`.

A forma muda com o agente, porque cada terminal esconde uma:

- **Claude Code:** `[ ](terminus:responder)` ou `[ ](terminus:pronto)` — o colchete com um espaço dentro;
- **Codex, OpenCode e Antigravity:** `[//]: # (terminus:responder)` ou `[//]: # (terminus:pronto)`.

Sempre uma das duas, sozinha na última linha, fora de bloco de código, sem comentar. Nas mensagens para outras sessões, ela não vai.

## Como as respostas chegam

O Terminus digita as respostas na sessão, numa linha só:

```
1) Sim · 2) a) A dos slides (recomendado) · 3) a) Agenda, c) Relatórios · 4) Central de ajuda
```

- O número é o do item. "Sim" e "Não" respondem a pergunta fechada; uma letra é a opção escolhida (na de várias, as marcadas vêm separadas por vírgula); o resto é texto livre.
- **Item sem resposta não aparece na linha.** Não tome silêncio como sim: pergunte de novo só o que faltou, no mesmo formato.
- Uma resposta que muda o plano ("Não, espere o cliente") vale mais que a sua recomendação.
- Às vezes a linha termina com um lembrete do Terminus citando esta skill: é para você seguir o formato nas próximas perguntas, não uma resposta.

## Quando outra coisa chega antes da resposta

Com perguntas suas ainda sem resposta, às vezes chega outra coisa antes do usuário: a mensagem de outra sessão (`<cross-session-message>`), o aviso de que uma tarefa em segundo plano terminou (`<task-notification>`), a retomada depois do limite de uso ou uma mensagem que começa com "(mensagem automática do Terminus…)" (um gatilho ou um grupo do Terminus). **Nada disso é a resposta do usuário.**

- Trate o que chegou e, **no fim dessa resposta, repita as perguntas que continuam abertas**, no mesmo formato e sob o mesmo título. Uma linha curta antes do título pode avisar: "Continuam abertas as perguntas de antes."
- Não dê nenhuma por respondida por causa do que chegou, nem quando a outra sessão opinou sobre ela: quem decide é o usuário.
- Se o que chegou mudou uma pergunta (ela perdeu o sentido, ou as opções mudaram), ajuste o item e diga por quê numa frase.
- O Terminus guarda o cartão das perguntas de antes até o usuário responder. A resposta pode chegar depois, com a marca "(respostas às suas perguntas de antes)" na frente.

## A ferramenta AskUserQuestion

Também serve, e o Terminus a mostra inteira. Prefira-a para até 4 perguntas, cada uma com 2 a 4 opções claras e sem contexto longo. Para o resto (decisões com contexto, perguntas abertas, mais de 4 perguntas), use o formato acima.

## Exemplos

Uma pergunta só (no Claude Code):

```
Deixei o conserto pronto e testado.

**Perguntas para você:**
1. Posso fazer o commit e publicar?

[ ](terminus:responder)
```

Nada a decidir:

```
Publiquei a versão e conferi o site no ar.

[ ](terminus:pronto)
```

Decisões com contexto (o caso que mais falha fora do formato):

```
**Perguntas para você:**
1. Adoto a ordem dos slides? Gestão, Operacional e Treinamentos viram menus próprios.
2. Oportunidades volta? O pedido é dele, e a ordem de tirar foi sua.
3. Para onde vão Chat e Ajustes, que os slides não citam?
4. O que fazer com os 16 itens que não existiam?
   - a) Selo "em breve" (recomendado) — aparecem no menu, fechados, até ele mandar o escopo
   - b) Esconder — somem até existir
```

Errado (o Terminus pode perder a 2 e a 3):

```
O que só você decide:
1. Adotar a ordem dos slides? …
2. O "Outros": hoje ele abre ali mesmo os itens…
3. Para onde vai o que os slides não citam: Chat e Ajustes…
```
