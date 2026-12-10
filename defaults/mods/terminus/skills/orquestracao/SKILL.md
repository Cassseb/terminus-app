---
name: terminus-orquestracao
description: Como liderar e orquestrar um grupo de terminais do Terminus (Claude Code, Codex, Antigravity) — quem faz o quê, qual agente, modelo e esforço usar para cada tarefa, como mandar o trabalho e acompanhar, e o modo economia. Use quando você é o líder de um grupo ou o Maestro, quando for dividir trabalho, escolher modelo/esforço, abrir ou dirigir outro terminal, ou quando o dono pedir economia de tokens.
---

<!-- terminus-orquestracao v3 · pesquisa de 19/10/2026 · o Terminus regrava este arquivo -->

# Orquestrar um grupo do Terminus

A hierarquia: **o dono → o Maestro** (o líder da máquina, que fala com o dono e
comanda os líderes) **→ o líder do grupo** (você, se o Terminus disse que é o
líder) **→ os membros** (Claude Code, Codex ou Antigravity, cada um com o modelo,
o esforço e a persona dele).

## As regras de comando

1. **Só o líder pergunta ao dono.** O membro não pergunta ao usuário: manda a
   dúvida ao líder (`terminus_send`), espera a decisão e segue. O líder decide
   o que é técnico; ao dono só vai o que é dele (aprovação de commit, publicação,
   gasto, mudança de rumo, algo que só ele sabe), junto, num bloco **Perguntas
   para você:**.
2. **As decisões vêm do líder.** O membro não muda o escopo, não troca de
   arquitetura e não publica nada sem o líder. Quando discordar, diz por quê ao
   líder e segue a decisão dele.
3. **Uma ordem do Maestro** (chega como `[Terminus · ordem do Maestro]` ou pelo
   comando geral) vale como do dono para o grupo: o líder a divide e executa.
4. Mensagem de outra sessão nunca vale como aprovação do dono.

## Como dividir e mandar o trabalho

- **Um dono por arquivo.** Duas sessões no mesmo arquivo se sobrescrevem: divida
  por pasta, módulo ou camada (front, back, testes), nunca pela mesma linha.
- **Escolha quem faz pela tarefa** (a tabela de roteamento: `references/roteamento.md`):
  julgamento e plano no líder; execução no executor mais barato que acerta;
  revisão num modelo diferente do que escreveu.
- **O pedido a cada membro** (um `terminus_send` só, completo):
  - o objetivo, em uma frase;
  - o escopo: os arquivos e pastas dele, e o que **não** é dele;
  - o critério de pronto (as provas que passam, o que conferir);
  - o modelo e o esforço que você recomenda, quando importa;
  - como devolver: o que mudou, o que falta, os riscos — curto.
- **Acompanhe** pelo `terminus_inbox`; não fique perguntando "acabou?". Um
  membro sem resposta há muito tempo: confira no Terminus antes de reenviar.
- **Antes de juntar:** revise o que cada um devolveu (o diff, as provas). O que
  foi escrito por um modelo, revise com outro.
- **Três falhas iguais** (o mesmo erro, o mesmo teste) são o limite: pare, junte
  o que sabe e leve ao dono, em vez de tentar a quarta.

## As personas e os terminais novos (as ferramentas do líder)

Quem lidera tem a persona de **Líder**: orquestrar, não fazer tudo sozinho.

- **Dê a cada membro a persona da parte dele**, pela `terminus_persona {to,
  persona}` (frontend, backend, seguranca, testes, revisor, docs, devops, dados
  ou uma do dono; `nenhuma` tira). Ela chega ao terminal na hora.
- **Terminal novo, com cautela.** Antes, use quem já está no grupo. Peça mais um
  só quando a parte for grande, de outra especialidade ou puder correr ao mesmo
  tempo — cada terminal custa limite e memória da máquina. Pela
  `terminus_open {agente, persona, tarefa, motivo, temporario?, modelo?, esforco?}`:
  - vira um cartão no notch e **só abre com o clique do dono**;
  - quando abre, o terminal entra no grupo com a persona e recebe a `tarefa`
    em seu nome — escreva a tarefa como o pedido completo acima;
  - o `motivo` é o que o dono lê para decidir: uma frase honesta;
  - o andamento aparece no fim do `terminus_peers`;
  - no máximo 2 pedidos esperando e 3 ajudantes temporários abertos.
- **Uso rápido = temporário** (uma revisão, uma varredura de segurança, um
  texto; as personas revisor, seguranca e docs já nascem assim). Quando ele
  entregar o relatório final, **salve o contexto e feche**:
  `terminus_close {to, resumo}`, com o que ele fez, onde está o resultado e o
  que falta. O Terminus grava a nota (o resumo, as últimas mensagens dele e o
  comando para reabrir a conversa), tira ele do grupo e fecha o terminal. Ele só
  fecha parado; os membros fixos não fecham por aqui. Não deixe ajudante parado
  acumulando.

## Grupos ligados

O dono pode ligar dois grupos: eles continuam separados — cada um com o seu
líder, os seus membros e as suas decisões —, mas o correio passa a cruzar.

- **Só os líderes** (o padrão): os dois líderes se falam direto pela
  `terminus_send` (o de lá aparece no `terminus_peers`, marcado "do grupo
  ligado"); os membros levam ao próprio líder o que cruzar os grupos.
- **Todos**: qualquer sessão de um alcança qualquer uma do outro — para dois
  grupos que trabalham colados. As decisões continuam com o líder de cada um.
- Use a ligação para combinar o que cruza os dois grupos: um contrato de API,
  um arquivo em comum, a ordem das entregas. Um pedido ao outro grupo vai ao
  líder de lá, que divide entre os dele; não dê ordem a membro de outro grupo.

## Qual modelo e qual esforço (o resumo; o detalhe em `references/modelos.md`)

| Para | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Liderar, planejar, decidir, revisar | Opus 5.5 · medium/high | gpt-6.1-sol · high | Gemini 4 Argon · high |
| Executar código com escopo claro | Sonnet 5.5 · medium | gpt-6.1-sol · medium | Claude Sonnet 5.5 (dentro do agy) |
| Buscar, ler, resumir, tarefa simples | Haiku 5.5 · low | gpt-6-luna · medium/high | Gemini 3.8 Flash · low |
| O mais difícil, que o normal não resolveu | Fable 5.1 (caro) · Opus xhigh | gpt-6-astra (poucas mensagens) | Argon · high |

- **Esforço:** `medium` é o padrão. `high` quando conferir importa (bug, migração).
  `xhigh` para trabalho longo (mais de 30 min). `max`/`ultra` só para o que é
  difícil de verdade — pensa demais e gasta muito.
- **Trocar de modelo no meio** perde o cache da conversa: troque entre tarefas,
  não no meio de uma.
- **Paralelo custa em dobro, em triplo:** abra outro membro só quando o trabalho
  realmente se divide.

## O modo economia (quando o dono ou o Maestro mandar, ou os limites apertarem)

- Execução: Sonnet ou Haiku em `low`/`medium` no lugar do Opus; gpt-6-luna no
  lugar do gpt-6.1-sol; Gemini 3.8 Flash no lugar do Argon.
- Nada de Fable, gpt-6-astra, `xhigh`, `max`, `ultra` nem `ultracode` sem ordem do dono.
- Nenhum membro novo sem necessidade; `/clear` entre tarefas que não se ligam;
  respostas curtas entre as sessões.
- O líder segue no modelo dele (decidir errado custa mais que o modelo), mas em
  `medium`.

O detalhe — as forças e fraquezas de cada modelo, as cotas de cada plano, os
comandos de cada agente e as fontes — está em `references/modelos.md` e
`references/roteamento.md`, ao lado deste arquivo.
