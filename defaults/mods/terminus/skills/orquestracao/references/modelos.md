<!-- terminus-orquestracao v1 · pesquisa de 19/10/2026 · o Terminus regrava este arquivo -->

# Os modelos e os agentes (pesquisa de 19/10/2026)

Tudo aqui veio de fontes oficiais quando havia (as URLs no fim). **[não confirmado]**
marca o que não deu para conferir. Os modelos mudam a cada poucas semanas:
quando um nome não funcionar, confira `/model` no agente e avise o dono.

## Claude Code (Anthropic) — o plano Pro/Max

| Modelo | ID / atalho | Melhor em | Fraco em | Custo relativo (API, entrada/saída por M) |
|---|---|---|---|---|
| **Fable 5.1** | `claude-fable-5-1` / `fable` | o mais capaz: sessões de horas, refatorações e migrações enormes, pesquisa profunda | lento; chamadas em paralelo menos consistentes; reescreve arquivos inteiros em edição pequena; no `low` responde de memória | US$ 10 / 50 — no Max usa até 50% do limite semanal; no Pro só com créditos |
| **Opus 5.5** | `claude-opus-5-5` / `opus` | o padrão do Claude Code: julgamento, plano, revisão (achou 72% dos bugs no menor esforço), delegação a subagentes; "no nível do Fable na maior parte do trabalho, 40% mais barato que o Opus 5" | sempre pensa (não desliga); pensa mais por turno que o Opus 5 | US$ 4 / 20 |
| **Sonnet 5.5** | `claude-sonnet-5-5` / `sonnet` | o executor: ~30% mais rápido; Terminal-Bench 4.0 70,6 (acima do Opus, 66,4) | trabalho aberto que pede julgamento contínuo; no `max` às vezes faz revisões extras que estouram o tempo | US$ 2 / 10 |
| **Haiku 5.5** | `claude-haiku-5-5` / `haiku` | busca, leitura, triagem, subagente barato; o mais rápido | código agêntico complexo (Terminal-Bench 39,2); usa ~30% mais tokens que o Haiku 4.5 | a partir de US$ 0,10 / 0,50 |

- Todos têm contexto de 1M e saída de até 128K; o `[1m]` não muda nada neles.
- **Esforço:** `low` · `medium` (padrão do Opus, do Haiku e do Sonnet no Claude Code) ·
  `high` · `xhigh` (trabalho de mais de 30 min) · `max` (o mais difícil; pensa demais).
  O esforço vale para tudo o que sai (texto, ferramentas, pensamento).
- `ultrathink` no pedido: mais raciocínio só naquele turno. `ultracode`: muitos
  subagentes por tarefa — gasta os limites bem mais rápido.
- **Trocar:** `/model` (no seletor, `s` = só esta sessão) e `/effort <nível>`;
  ao abrir: `claude --model sonnet --effort high`. `opusplan` = Opus no plano, Sonnet na execução.
- **Persona da sessão inteira:** `claude --agent <nome>` (o subagente em
  `~/.claude/agents/<nome>.md`, com `model`, `effort`, `tools`, `skills`).
- **Subagentes** (`.claude/agents/*.md`): começam sem a conversa; até 20 ao mesmo
  tempo. **Equipes de agentes** (experimental): ~7x mais tokens.
- **Limites:** janela de 5 h e semanal, comuns ao chat e ao Claude Code; o Max
  5x/20x multiplica o do Pro por sessão. Trocar de modelo não contorna o limite.
  O modo rápido (`/fast`) só gasta créditos.

## Codex CLI (OpenAI) — o plano ChatGPT Plus/Pro

| Modelo | Melhor em | Fraco em | Cota no Plus (mensagens por 5 h) |
|---|---|---|---|
| **gpt-6-astra** | o mais capaz: trabalho difícil de ponta a ponta, tarefa longa e autônoma | caro na cota | 5–45 |
| **gpt-6.1-sol** | o padrão: quase o Astra a ~1/5 do custo; código complexo, agente, revisão | — | 15–160 |
| **gpt-6-luna** | o barato e de volume: extrair, classificar, resumir, código focado | trabalho longo e aberto | 350–3.000 |

- O GPT-5.5 saiu do Codex em 14/10/2026 (quem usava foi para o gpt-6.1-sol);
  `gpt-5.x-codex` não funciona mais na conta do ChatGPT.
- **Esforço:** `low` (Light) · `medium` · `high` · `xhigh` · `max` · `ultra`
  (divide em subagentes; o Luna não tem). Mais esforço, mais tokens e mais tempo.
- **Trocar:** `/model` (e "More reasoning…" para max/ultra); ao abrir:
  `codex -m gpt-6.1-sol -c model_reasoning_effort="high"`; perfis em
  `$CODEX_HOME/<nome>.config.toml` (`--profile`).
- **Instruções:** `~/.codex/AGENTS.md` e o `AGENTS.md` de cada pasta (o mais
  perto vale mais). Skills em `~/.agents/skills`. Subagentes em
  `~/.codex/agents/*.toml` (herdam a sandbox e as aprovações do pai).
- No Pro não há limite de 5 h agora; pode haver o semanal [números não publicados].
  O modo rápido gasta a cota 2,5x mais rápido.

## Antigravity (Google) — `agy`, o plano Google AI

| Modelo | Melhor em | Fraco em |
|---|---|---|
| **Gemini 4 Argon** (de 13/10) | contexto longo (1M; GraphWalks 84,2), refatorações gigantes, multimodal (imagem, vídeo, áudio, PDF), segurança (CWE-bench 68) | só no plano pago [Pro ou só Ultra: não confirmado] |
| **Gemini 3.8 Flash** (o padrão) | rápido, tarefa curta de código | trabalho longo (Terminal-Bench 4.0 19,1); relatos de dizer que as provas passam com o código quebrado — **confira sempre o que ele diz que testou** |
| **Claude Sonnet / Opus 5.5** (dentro do agy) | os mesmos do Claude | numa cota separada da do Gemini |

- O Claude 4.6 e o GPT-OSS saem do Antigravity em 02/11/2026. Não há GPT-5/6 nele.
- **Esforço:** Low, Medium, High (no CLI, `/effort` até max conforme o modelo).
- **Trocar:** `/model`, `/effort`; ao abrir: `agy --model <slug> --effort high`;
  `agy models` lista os nomes. O agy não tem flag de pasta: abra na pasta.
- **Regras:** `~/.gemini/GEMINI.md`, `~/.gemini/AGENTS.md`, `AGENTS.md`/`GEMINI.md`
  da pasta, `.agents/rules/*.md`. Os workflows pararam em 19/10/2026: viraram skills.
- **Cota:** duas — "Gemini" e "Claude e GPT" —, cada uma com 5 h e semana; `/usage` mostra.
- No `agy -p`, uma ferramenta negada não muda o código de saída: leia o `status`.

## O comparativo (outubro de 2026)

| Tarefa | Melhor | Barato/rápido | De onde |
|---|---|---|---|
| Front-end / UI | Opus 5.5 (WebDev Arena 1815) · Sonnet 5.5 · Astra | gpt-6.1-sol | WebDev Arena, 05/10 |
| UI a partir de imagem/mockup, conferir no navegador | Antigravity (Argon, o agente de navegador) | Flash | docs do Antigravity |
| Back-end, refatoração, migração | gpt-6.1-sol high/xhigh · Opus 5.5 · Argon (repositório gigante) | Luna high | DeepSWE, FrontierSWE, GraphWalks |
| Segurança | Argon ≈ Astra (68) · Opus 5.5 (67) — esforço alto | — | CWE-bench v1 (dado do Google) |
| Testes, terminal, loop de provas | Opus 5.5 · Sonnet 5.5 · gpt-6.1-sol | Flash (confira!) | Terminal-Bench 4.0 |
| Documentação, resumo | Luna · Haiku 5.5 | Flash | [sem benchmark de documentação] |
| Trabalho longo e autônomo | Astra / 6.1-sol em max · Opus/Fable xhigh · Argon | — | OSWorld, FrontierSWE |
| Revisão de código | Opus 5.5 · gpt-6.1-sol (outro modelo que o que escreveu) | — | [sem benchmark direto] |

Os números do Google (Argon) e da OpenAI são deles; os do mesmo teste medidos
por terceiros saem um pouco diferentes (ex.: Terminal-Bench 4 pela Artificial
Analysis: Argon 57, Opus 60, Sonnet 64).

## Fontes

- Anthropic: platform.claude.com/docs/en/about-claude/models/overview ·
  code.claude.com/docs/en/model-config · code.claude.com/docs/en/sub-agents ·
  code.claude.com/docs/en/costs · anthropic.com/claude-opus-5-5 ·
  anthropic.com/claude-sonnet-5-5 · anthropic.com/claude-haiku-5-5 ·
  support.claude.com/en/articles/15424964
- OpenAI: learn.chatgpt.com/docs/models · learn.chatgpt.com/docs/pricing ·
  learn.chatgpt.com/docs/config-file/config-reference ·
  learn.chatgpt.com/docs/agent-configuration/subagents
- Google: antigravity.google/docs/models · antigravity.google/docs/plans ·
  antigravity.google/docs/cli/headless · antigravity.google/docs/rules ·
  ai.google.dev/gemini-api/docs/models/gemini-4-argon
- Comparativos: o quadro do lançamento do Gemini 4 Argon (13/10/2026) e a WebDev
  Arena de 05/10/2026 (por fontes secundárias).
