<!-- terminus-orquestracao v1 · pesquisa de 19/10/2026 · o Terminus regrava este arquivo -->

# Roteamento: quem faz cada tarefa

## A regra de bolso

1. **Quem decide pensa mais; quem executa custa menos.** O líder e o Maestro
   ficam no modelo forte (Opus 5.5, gpt-6.1-sol high, Argon); a execução de
   escopo claro vai para o executor (Sonnet 5.5, gpt-6.1-sol medium); o que é
   só ler, buscar ou resumir vai para o barato (Haiku 5.5, Luna, Flash).
2. **Revisão por outro modelo.** O que o Claude escreveu, o Codex revisa (e
   vice-versa): erros de um modelo passam mais fácil pelo mesmo modelo.
3. **Suba o esforço antes de subir o modelo.** `medium → high → xhigh` no mesmo
   modelo costuma bastar; o modelo mais caro (Fable, Astra) é o último degrau.
4. **Desça quando a tarefa ficar mecânica.** Renomear, formatar, atualizar
   texto, rodar provas e ler o resultado: `low`.

## Por tipo de tarefa

| Tarefa | Normal | Economia |
|---|---|---|
| Plano, arquitetura, decisão | Opus 5.5 high · gpt-6.1-sol high | Opus 5.5 medium |
| Implementar com escopo claro | Sonnet 5.5 medium · gpt-6.1-sol medium | Sonnet 5.5 low · Luna high |
| Front-end / UI | Opus 5.5 ou Sonnet 5.5 high | Sonnet 5.5 medium |
| UI a partir de imagem, conferir no navegador | Antigravity Argon | Antigravity Flash (e confira) |
| Back-end, migração, refatoração grande | gpt-6.1-sol high/xhigh · Opus 5.5 high | gpt-6.1-sol medium |
| Repositório gigante, muito contexto | Gemini 4 Argon | — |
| Segurança (revisão, caça a falhas) | Opus 5.5 high/xhigh · Argon · Astra | Opus 5.5 high (segurança não se economiza muito) |
| Provas, terminal, loop de testes | Sonnet 5.5 medium · gpt-6.1-sol medium | Haiku 5.5 low · Luna |
| Revisão de código | outro modelo que o que escreveu, high | o mesmo, medium |
| Documentação, resumo, changelog | Haiku 5.5 · Luna | Haiku 5.5 low · Flash |
| Buscar no código, ler logs | Haiku 5.5 low · Luna | Haiku 5.5 low |
| O que falhou 2x no normal | um degrau acima no esforço; depois Fable / Astra | leve ao dono antes de subir |

## O modo economia

Liga quando o dono manda, quando o Maestro propõe e o dono aprova, ou por um
gatilho que o dono criou (ex.: a semana acima de 80%). Enquanto ele vale:

- cada membro desce um degrau (modelo ou esforço) conforme a tabela;
- nada de Fable, gpt-6-astra, `xhigh`, `max`, `ultra`, `ultracode`, equipes de agentes;
- nenhum membro novo sem necessidade; os parados podem fechar (o Maestro propõe);
- mensagens curtas entre as sessões; `/clear` entre tarefas sem ligação;
- trocar de modelo só entre tarefas (trocar no meio perde o cache e gasta mais).

## Os sinais para trocar

- **Subir:** a mesma falha duas vezes; o membro "pensa que acabou" e as provas
  dizem que não; a tarefa virou de julgamento (arquitetura, segurança).
- **Descer:** o trabalho virou repetitivo; o membro está em `high` para formatar
  ou renomear; o limite de 5 h passou de 80%.
- **Trocar de agente:** a cota de um acabou (Claude, Codex e as duas cotas do
  Antigravity são separadas); a tarefa é a força clara de outro (contexto
  gigante → Argon; imagem → Antigravity; volume barato → Luna).
