# X0 · As sondas (09/12/2026)

As 7 perguntas do pacote X0 (`fases-3-4-6.md`, 4.2), medidas numa prova isolada, antes de os outros pacotes codarem em cima delas.

- App: `35b2e13` (`prova3/app/terminus/terminus.exe`). Núcleo: `prova3/core/` (`tm.exe`, `terminus-core.exe`). Claude Code 2.1.340, Haiku 5.5.
- Prova: `~/terminus-herdr/prova-x0/` (casa `prova-x0/home`, `HC_SESSION=prova-x0`, ambiente sem `CLAUDECODE`, `CLAUDE_CODE_*`, `CLAUDE_PID`, `CLAUDE_EFFORT` e sem a variável `claude`). A pasta de trabalho dos agentes é `prova-x0/trabalho` (fora de repositório git).
- Os scripts estão em `terminus-tests/e2e/sondas/`; a saída crua de cada um, em `prova-x0/log/`.
- Agentes reais gastos: 4 sessões curtas em Haiku (2 `claude -p` na sonda 1 e 2 interativas na sonda 3, cada uma fechada logo com `tm kill`). Custo: cerca de US$ 0,006 e 0,005 nas duas `-p`; as interativas ficaram em 58 mil tokens de contexto cada.
- Nada foi gravado nas pastas do Electron; o canal `terminus-relay-<usuário>` nunca foi aberto (o canal de teste foi `\\.\pipe\terminus-relay-x0sonda1`).

## Resumo

| # | Pergunta | Resposta | O que muda no desenho |
|---|---|---|---|
| 1 | `--mcp-config` com um `terminus` próprio vence o do usuário? | **Sim**, mesmo sem `--strict-mcp-config` | Nada a acrescentar na 3.2. O `--strict-mcp-config` fica só por economia (373 ferramentas MCP a menos) |
| 2 | O ajudante Win32 do Electron alcança um terminal aberto pelo `tm`? | **Sim**: `screen` e `type` em `cmd`, PowerShell e no `claude` | A entrega do Electron nas abas do novo funciona; **D5 não é preciso** |
| 3 | O gancho imprime o papel de `<prova>/dados/papeis/<sid>.json`? | **Parcial**: sim, mas só se o `TERMINUS_DATA_DIR` estiver no ambiente do Claude; abrir o app/núcleo com ele **não basta** | A receita das provas (3.2, 3.10) muda: a sessão da prova abre pelo `terminal.run` com `env` (`coreCall`, R1, ou `tm connect`) |
| 4 | O escopo de módulo é compartilhado entre o painel e uma janela? | **Sim** | A 3.5 vale como está; o `lease`/`post` no R1 não é preciso |
| 5 | `tab.new {space, argv, name, focus:false}` cai no espaço pedido? `tm run --keep --label …` vira aba? | **Sim** nas duas; ids: `sp`/`tb` + 32 hex | A 3.7 vale; o vínculo do `terminal.run` com rótulos adota na hora e com o id de aba que a gente escolher |
| 6 | `terminus do 'mod.op {json}'` chega inteiro ao `nextCommand()`? | **Sim**, com 4 limites | `terminus.op` vai no nome do comando, até cerca de 32 KB, e **chega a todas as cópias à vista** (o serviço tem de deduplicar) |
| 7 | `writeTextFile` funciona fora da casa do app e com 3 MB? | **Parcial**: fora da casa sim; **3 MB não** (limite de 1 MiB) | A 3.3 ("gravação por `writeTextFile`") não serve ao `relay.json` grande: o R1 precisa de uma gravação condicionada maior |

---

## Sonda 1 · o `terminus` do `--mcp-config` vence o do usuário?

**Pergunta.** O `terminus` do escopo de usuário (`~/.claude.json`) aponta para o canal do Electron. Um `claude --mcp-config f.json`, com um servidor também chamado `terminus`, o substitui? E com `--strict-mcp-config`?

**Como foi medida.** `sondas/sonda1.mjs`, duas sessões `claude -p --model haiku --output-format stream-json --verbose` na pasta de trabalho da prova.
- Um servidor MCP de teste (cópia do `mcp-server.cjs` do Electron, só lida) com uma ferramenta extra, `terminus_sonda_x0`, que o do Electron não tem, e um aviso ao abrir. Ele aponta para o canal de teste `\\.\pipe\terminus-relay-x0sonda1`, onde um ouvinte Node (`sondas/ouvinte.mjs`) anota cada linha.
- Sem `--strict-mcp-config`, a sessão **não chamou ferramenta nenhuma**: o evento `init` do stream-json diz qual `terminus` carregou. Chamar o `terminus_peers` ali, se o do usuário vencesse, falaria com o Electron, que está aberto.
- Com `--strict-mcp-config`, a sessão chamou `terminus_peers`, e o ouvinte anotou.

**Resposta: sim, vence nos dois casos.**

Evidência (`prova-x0/log/sonda1-*.json`):
- Sem estrito, o `init` lista **um** `terminus`, `status: connected`, `source: "dynamic"` (o do `--mcp-config`), com as 6 ferramentas de sempre mais `terminus_sonda_x0`. Os outros servidores vieram do usuário (`rea`, `zteams*`, `source: "user"`) e do claude.ai. O `terminus` do usuário não aparece. Eram 373 ferramentas MCP.
- Com estrito, só o `terminus` de teste (7 ferramentas). O Haiku usou `ToolSearch` e depois `mcp__terminus__terminus_peers`, e a resposta foi `OUVINTE-X0-RECEBEU op=terminus_peers`.
- O ouvinte recebeu `{"v":1,"op":"terminus_peers","who":{"claudeSession":"5b56d756-…","ppid":24832,"pid":27152,"cwd":"…\\prova-x0\\trabalho"}}`; o `ppid` é o do `claude`.
- Na sonda 3 (interativa, sem estrito), o mesmo `terminus_peers` também chegou ao ouvinte, com o `claudeSession` da sessão.

**O que muda no desenho.**
- 3.2: o "Se a sonda X0-1 mostrar que o do usuário vence, entra também `--strict-mcp-config`" **não se aplica**. O `--mcp-config` basta para isolar o correio.
- O `--strict-mcp-config` continua útil nas provas para não carregar os servidores do usuário (rede, custo, tempo); ele só tira os demais.
- O `who` que o servidor manda já traz `claudeSession` e `ppid`: o `resolveSender` do novo pode contar com eles.

---

## Sonda 2 · o `terminus-win.exe` alcança um terminal do `tm`?

**Pergunta.** `%USERPROFILE%\znotch\bin\terminus-win.exe screen <pid>` e `type <pid>` alcançam um `cmd` aberto pelo `tm` da prova (a entrega do correio do Electron nas abas do novo)?

**Como foi medida.** `sondas/sonda2.mjs`: `tm run --bg --keep` de um `cmd` e de um PowerShell; o pid vem do `tm get <t> --json`. O ajudante lê a tela, digita `text:` + `key:enter` e lê de novo; confere com o `tm read`. Depois um processo neto (um `node` dentro do `cmd`). Na sonda 3 o mesmo, contra o `claude` real. Só contra pids da prova.

**Resposta: sim.**

Evidência (`prova-x0/log/sonda2.json`, `sonda3*.json`):
- `cmd` (t15, pid 25632): `type` → `{"ok":true,"keys":18}`; `screen` depois mostra `…>echo SONDA2-OK-aç` e `SONDA2-OK-aç`; o `tm read` mostra o mesmo. A acentuação passou (UTF-8).
- PowerShell (t16): `{"ok":true,"keys":35}`; `screen` mostra `SONDA2-PS-OK`.
- Neto (o `node` em primeiro plano, pid 27168): `screen` leu 5 linhas. O `type` de `ctrl-s` nele devolveu `ok` com `keys:0` (não investiguei: não é o caso do `text:` + Enter).
- `claude` real (pid 26636, depois 10460): o `screen` mostrou a caixa (`❯ Try "…"`, a barra de estado); `type` de uma pergunta de 213 teclas mais Enter foi respondida pelo Haiku; o `screen` depois mostrou a resposta.
- `find <pid>` devolveu a cadeia de pids `[cmd, um processo do console, terminus-core serve, terminus-core connect, terminus.exe]`: o ajudante sobe até a janela do app.
- Isso confirma o que o código do núcleo promete: o ConPTY é criado com flags 0 (o mesmo caso do VS Code), então o `AttachConsole` alcança o console.

**O que muda no desenho.**
- 3.2, "Se a X0-2 falhar…": **não falhou**. A entrega do Electron nas abas do novo, pelo ajudante, está de pé; **a decisão D5 não é necessária** para o Windows.
- Sem restrição de pid: o do `tm get` (o do processo do terminal) e o do `claude` (o `foreground.pid`) funcionam.

---

## Sonda 3 · o gancho do Electron imprime o papel gravado em `<prova>/dados/papeis/<sid>.json`?

**Pergunta.** Com o núcleo da prova aberto com `TERMINUS_DATA_DIR`, o gancho do Electron (`terminus-hook-role.cjs`, registrado no `~/.claude/settings.json`) num Haiku imprime o papel gravado na pasta da prova?

**Como foi medida.** `sondas/sonda3.mjs`. Uma sessão interativa em Haiku (`--session-id <uuid>`, para gravar antes `dados/papeis/<uuid>.json` com um cartão `CARTAO-X0-…` e uma linha `LINHA-X0-…`). Pergunta ao Haiku pela linha de contexto do começo da sessão. O transcript (`hook_success` de `SessionStart:startup` e de `UserPromptSubmit`) é a evidência. Duas rodadas: sem o `env` no `terminal.run` (controle) e com ele.

**Resposta: parcial.** O gancho funciona, mas a variável **não chega** pelo jeito que o desenho previa.

Evidência (`prova-x0/log/sonda3.json` e `sonda3-com-env.json`):
- **Controle** (app e núcleo abertos com `TERMINUS_DATA_DIR`, sessão aberta pelo `tm run`): os dois ganchos rodaram (`hook_success`, saída 0) e imprimiram só o texto fixo do Terminus. O Haiku respondeu `NAO-VI`. Um `echo %TERMINUS_DATA_DIR%` num `cmd` aberto pelo `tm run` mostrou `%TERMINUS_DATA_DIR%` vazio, com `HC_SESSION=prova-x0` presente.
- **Por quê**, pelo código do núcleo (`platform/mod.rs`, `core_environment`; `windows_env.rs`): no Windows o núcleo implícito nasce com `env_clear` e o ambiente do usuário lido do registro, mais uma lista fixa (`HC_SESSION`, `XDG_*`, `USERPROFILE`, `LOCALAPPDATA`, `APPDATA`, `USERNAME`…). O que o app tinha no ambiente não vai para o núcleo, e o `child_env` só repassa `HC_SESSION`. (Isso também deixa as sessões sem `CLAUDECODE`.)
- **Com o `env` no `terminal.run`**, enviado pelo `tm connect` (uma linha JSON-RPC: `{"id":1,"method":"terminal.run","params":{"argv":[…],"cwd":…,"env":{"TERMINUS_DATA_DIR":"…\\dados"},"keep":true,"labels":{}}}`): o `echo` mostrou `DD=[%USERPROFILE%\terminus-herdr\prova-x0\dados]`. No Haiku (sessão `a061f2a6-…`), o `SessionStart:startup` imprimiu `…ela não vai.\nCARTAO-X0-ee5174: você é membro de um grupo de teste da prova X0.`, o `UserPromptSubmit` carregou a linha `LINHA-X0-…`, e o Haiku copiou o cartão literalmente.
- Na mesma sessão: o `~/.claude/sessions/<pid>.json` existia ao fim (lido depois da primeira mensagem; antes dela não o conferi, a armadilha já conhecida), com `sessionId`, `pid`, `status`; e o `terminus_peers` chegou ao ouvinte (sonda 1) com o `claudeSession` igual.
- O gancho de `Stop` também usa o `TERMINUS_DATA_DIR` (`hooks/stop.log`, pelo código); nas duas rodadas nenhum `stop.log` apareceu na prova, e nada foi gravado na pasta do Electron.

**O que muda no desenho.**
- 3.2 e 3.10: "o núcleo da prova é aberto com `TERMINUS_DATA_DIR`" **não funciona no Windows**. Trocar por: a sessão da prova abre pelo `terminal.run` com `env: { TERMINUS_DATA_DIR }`, por `tm connect` (nos scripts) ou pelo `coreCall` do R1 (no mod).
- Como a sonda 5 mostra, `terminal.run` com os rótulos `herdr.space`/`herdr.tab` vira aba: dá para abrir o membro de prova **com ambiente e como aba**, o que o `tab.new` (sem `env`) não faz. Isso reforça o `coreCall` do R1 como o caminho de abrir sessões de prova.
- Fora das provas (modo dono depois da aposentadoria, ou espelho) nenhuma variável é preciso: o gancho usa a pasta padrão, que é a adotada.
- A `dataDir` das provas precisa ficar sob a pasta pessoal: o `readTail`/`fileInfo`/`listFiles` do módulo `terminus` só leem sob ela (`terminus_host.rs`, `in_home`).

---

## Sonda 4 · o escopo de módulo é compartilhado entre o painel e uma janela do mesmo mod?

**Pergunta.** O código de módulo (escopo de topo) de um mod é compartilhado entre o painel e uma janela do mesmo mod?

**Como foi medida.** `sondas/sonda4.mjs` + o mod de teste `sonda` (`prova-x0/home/mods/sonda`, de `sondas/mod-sonda.mjs`). No topo do módulo ele sorteia um `EVAL_ID` e tem um contador `COPIES`; cada cópia, no `init`, incrementa o contador e anota os dois. Uma aba só com o mod (`tab.new {mod, props:{surface:"panel"}}`) e a janela (`openOverlay {kind:"window", key}`).

**Resposta: sim.**

Evidência (`prova-x0/log/sonda4.json`, `sonda.log`):
- Painel `panel#4` e janela `window#5`, vivos ao mesmo tempo: `evalId` igual (`t3fwz3`) e `evalAt` igual (o módulo avaliou **uma vez**), `copiesInModule` 4 e 5 (o contador de módulo foi visto por todas).
- O `evalId` e o `evalAt` eram os mesmos de cópias abertas e fechadas antes: o módulo sobrevive a todas as cópias fecharem (o que o AGENTS.md diz).

**O que muda no desenho.**
- 3.5: o serviço único em escopo de módulo **vale como está**; o `lease(nome, dono, ttl)` e o `post/next` no R1 **não são preciso**.
- Cuidados (do AGENTS.md e vistos no `app.log` ao editar o mod): salvar o código do mod reavalia o módulo e solta as tarefas das cópias (`a reload stranded script tasks…`); o serviço tem de se refazer no `init` das cópias, e nada de `globalThis` no topo do módulo.

---

## Sonda 5 · `tab.new {space, …}` e `tm run --label …`

**Pergunta.** `tab.new {space, argv, name, focus:false}` cai no espaço pedido? `tm run --keep --label herdr.space=<id> --label herdr.tab=<novo>` vira aba? Qual o formato do id?

**Como foi medida.** `sondas/sonda5.mjs`, sem mod: dois espaços (A à vista, B em segundo plano); `terminus do tab.new`; `tm run --bg --keep --no-parent --label …`; confere por `terminus ls`.

**Resposta: sim nas duas.**

Evidência (`prova-x0/log/sonda5.json`):
- `tab.new {space:<B>, argv:[powershell…], name:"sonda5-a", focus:false}` → `{space:<B>, tab:"tb0858…", terminal:"t6"}`. A aba caiu em B, com o nome pedido; o espaço à vista seguiu sendo A e a aba ativa de A não mudou.
- Formato: espaço `sp` + 32 hex; aba `tb` + 32 hex; terminal `t<N>`; painel `p` + 32 hex. Uma aba só com mod devolve `{space, tab, pane}`.
- `tm run --bg --keep --no-parent --label herdr.space=<B> --label herdr.tab=tb2f95…` (um id de aba **inventado**, no formato do app) → o terminal virou aba de B **com o id que passei**, em **0,7 s**. Um id curto qualquer (`tb-sonda5-curto`) também. Só com `herdr.space` (sem `herdr.tab`) vira uma aba de id `adopt:tb:t9`. O nome da aba adotada é um número (`3`, `4`, `5`): renomear com `tab.rename`.
- A adoção liga o `keep` sozinha. O `tm run` sem `--bg` fica esperando o programa.

**O que muda no desenho.**
- 3.7: "membro novo nasce como aba desse espaço (`tab.new {space, …}`)" está confirmado, e o "membro reaberto" pode ser o `terminal.run` com rótulos, com id de aba nosso (o vínculo fica estável e conhecido de antemão).
- Quando o membro precisa de `env` (provas, sonda 3), o caminho é `coreCall terminal.run {env, labels:{herdr.space, herdr.tab}}`, e não o `tab.new` (que não leva `env`).
- Os ids de espaço e de aba são strings; não presumir o formato `tb`+hex ao ler (aparecem `adopt:tb:t9` e ids livres).

---

## Sonda 6 · `terminus do 'terminus.op {…}'` chega inteiro ao `nextCommand()`?

**Pergunta.** O comando de teste `terminus.op {…json…}` chega inteiro ao `nextCommand()` do mod?

**Como foi medida.** `sondas/sonda6.mjs` (o `terminus.exe` chamado por `execFile`, sem shell) + o mod `sonda` com **duas cópias à vista** (painel e janela). O mod anota o comprimento, um hash FNV-1a e o começo/fim do texto de cada comando recebido; o script compara com o enviado.

**Resposta: sim**, com quatro limites.

Evidência (`prova-x0/log/sonda6.json`):
- JSON com aspas duplas e simples, barras, `\n`, acentos, emoji, `\t`, `.` e `:` (166 caracteres): chegou **inteiro** (mesmo comprimento e hash) e `JSON.parse` aceitou.
- 4 KB, 16 KB e 30 KB: inteiros. 33 KB: o `terminus.exe` nem abre (`ENAMETOOLONG`: o limite de 32767 da linha de comando do Windows).
- O texto que o mod recebe é `op {…}`: o `<mod>.` é tirado (o app divide no **primeiro** `.`, `mods::send_command`).
- A forma `terminus do sonda.op '{"k":"noop"}'` (o JSON como 2º argumento) **chega só como `op`**: os argumentos são descartados (`send_command(m, c)` só leva o nome).
- 20 comandos em seguida: 20 em cada cópia, **na ordem** (fila sem limite, `async_channel::unbounded`).
- **Cada cópia à vista recebe o comando**: com painel e janela, os dois receberam. Com o painel escondido (outra aba selecionada), só a janela recebeu; ao voltar, os dois de novo. Sem cópia à vista nenhuma: `{"error":"unknown command \"nomod.op\": … need the mod loaded"}` e saída 1.
- A resposta do `terminus do` é só `{"ok":true}`: não devolve nada do que o mod fez.

**O que muda no desenho.**
- 3.10 e F1: o `terminus.op` se escreve `terminus do 'terminus.op {…json…}'` (um argumento só), com o JSON **no nome**. Limite de uns 32 KB: o que for maior vai por arquivo (grava e manda o caminho).
- O comando chega a **todas** as cópias à vista. O `service.js` tem de tratar o `terminus.op` só na cópia anfitriã (ou deduplicar por um id dentro do JSON); uma cópia escondida não recebe, então a anfitriã tem de ser uma à vista, ou o teste mostra o erro.
- O resultado de uma op volta por arquivo/log (ou pelo estado que a prova lê), não pela resposta do `terminus do`.
- No PowerShell 5.1 as aspas do JSON se perdem ao chamar um `.exe`: as provas chamam por Node (`execFile`) ou pelo Git Bash.

---

## Sonda 7 · `writeTextFile` fora da casa do app e com 3 MB

**Pergunta.** `writeTextFile` funciona fora da casa do app e com 3 MB?

**Como foi medida.** `sondas/sonda7.mjs` + o mod `sonda` (ações `write`, `read`, `tail`, `stale`). A cópia grava; o script confere no disco.

**Resposta: parcial.** Fora da casa, sim. 3 MB, **não**.

Evidência (`prova-x0/log/sonda7.json`):

| Caso | Resultado |
|---|---|
| 100 bytes em pasta existente fora da casa do app | gravou (100 bytes no disco) |
| 100 bytes em pasta que não existe (`…/nova/sub/`) | gravou e **criou as pastas** |
| 100 bytes dentro da prova mas fora de `home/` | gravou |
| 100 bytes **fora da pasta pessoal** (`C:/sonda-x0-fora`) | gravou |
| exatamente 1 MiB (1 048 576 bytes) | gravou |
| 1 MiB + 1 byte | **recusou**: `Text file exceeds 1 MiB` |
| 3 MB ASCII, 3 MB com acentos (1,5 M de `ç`), 10 MB | **recusou**: `Text file exceeds 1 MiB` (nada no disco) |
| `readTextFile` de um arquivo de 3 MB | **recusou** (o mesmo erro) |
| regravar um arquivo de 3 MB | **recusou**: o `expected` vem do `readTextFile`, que também recusa; um arquivo acima de 1 MiB **não pode mais ser regravado** pelo mod |
| `expected` errado em arquivo pequeno | recusou (`The file changed outside Herdr…`), conteúdo intacto |
| `readTail(path, 16 MB)` (módulo `terminus`) num arquivo de 3 MB | leu os 3 145 728 caracteres; `fileInfo` devolveu `{size, mtime}` |

O limite é em **bytes** do texto (`mod_files.rs`, `LIMIT`), na leitura e na gravação, e o `readTail` só lê sob a pasta pessoal (`in_home`), até 32 MiB.

**O que muda no desenho.**
- 3.3: "gravação por `writeTextFile(path, text, expected)`" só vale para arquivos até **1 MiB**: serve ao `automations.json`, aos `papeis/*.json`, ao `pedidos-do-lider.json`, mas **não ao `relay.json`** (até 500 mensagens de 6000 caracteres, cerca de 3 MB) nem a nada que passe de 1 MiB.
- O R1 ganha uma gravação para arquivo grande, condicionada, p. ex. `writeFileIf(path, text, expected: { size, mtime } | sha256): Promise<null>` em `terminus_proc.rs`: temp + rename, até 32 MiB, recusa se o arquivo mudou. O `fileInfo` (`size`, `mtime`) e o `readTail` (leitura até 32 MiB) já existem e servem de "expected". O `jsonfile.js` do F2 decide entre `writeTextFile` (até 1 MiB) e esta (acima).
- Alternativa sem Rust: partir o `relay.json` em pedaços de até 1 MiB. Foi descartada porque quebra o "mesmo formato do Electron" (3.3, ponto 5).
- Vale para a aposentadoria também: o `relay.json` real do Electron já pode passar de 1 MiB; o `readTextFile` dele falharia.

---

## Outros achados (úteis a quem for codar)

- `terminal.run` pelo `tm connect` funciona como o R1 prevê para o `coreCall`: `echo '{"id":1,"method":"terminal.run","params":{…}}' | tm connect` devolve uma linha `{"id":1,"result":{"address":"t18",…}}`. O `env` chega ao terminal (sonda 3).
- No `terminus do` o nome do comando passa por `name.split_once(':')` (atalho `comando:valor`) antes de cair em `<mod>.<comando>`: só há problema se o texto antes do primeiro `:` for um comando do app (ex. `tab.select:2`). O `terminus.op {…}` com `:` dentro do JSON passou (sonda 6).
- Um `space.new` com `argv:["cmd.exe"]` pelo app fechou sozinho em menos de um minuto na primeira tentativa (não investiguei; `cmd.exe` por `tm run` e por `tm connect` ficou vivo). Não afeta as sondas.
- O Claude Code grava uma entrada de projeto confiável em `~/.claude.json` para a pasta de trabalho (`prova-x0/trabalho`), como as provas anteriores. Não mexi nisso. Os transcripts e os `~/.claude/sessions/<pid>.json` das sessões da prova foram apagados no fim.

## Como repetir

1. `node terminus-tests/e2e/sondas/monta-prova.mjs <pasta da prova>`: cria `home/mods/sonda`, `mcp/` (servidor de teste, ouvinte, `mcp-terminus.json`), `log/`, `dados/`, `trabalho/` e os `settings.json`/`shared.json` da receita.
2. Abrir o app com `HERDR_APP_HOME=<prova>\home` e `HC_SESSION=<prova>`, sem `CLAUDECODE`/`CLAUDE_CODE_*`/`CLAUDE_PID`/`CLAUDE_EFFORT`; criar dois espaços (`terminus do space.new …`).
3. `PROVA=<prova> node sondaN.mjs` (a 4 antes da 6 e da 7; a 1 aceita `nao-estrito` ou `estrito`; a 3 aceita `SONDA3_SEM_ENV=1` para o controle).
4. Fechar: `tm kill` de cada terminal, `terminus do window.close`, `tm server stop`.

Os scripts são o `comum.mjs` (ajudantes), `sonda1.mjs` a `sonda7.mjs`, `monta-prova.mjs`, `mod-sonda.mjs` (o mod de teste) e `ouvinte.mjs`.
