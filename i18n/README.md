# Terminus em português do Brasil

O Terminus abre em português ou em inglês: a pessoa escolhe na primeira tela (boas-vindas) e pode
trocar em Ajustes › Aparência. A escolha fica em `settings.json` (`"language": "pt-BR"` ou `"en"`);
sem ela, vale o idioma do sistema. Trocar reinicia o app (os terminais continuam rodando).

Os arquivos do Herdr não mudam. A compilação (`scripts/terminus_build.rs`) gera cada mod que vem
junto (`defaults/mods`, `defaults/frame`) duas vezes: em inglês e, com este dicionário, em português.
Os textos do próprio app (tela de instalação, avisos, menu do Mac) passam por `brand::text`, que usa
`src.json`. Ordem: as duas mudanças conferidas de `terminus_build.rs` → a tradução → os nomes
(Herdr → Terminus, `hc` → `tm`).

## O formato

`pt-BR/<grupo>.json`, um objeto por arquivo de origem:

```json
{
  "defaults/frame/welcome/main.js": {
    "Welcome to Herdr": "Boas-vindas ao Herdr",
    "Not now? Add machine is in the machine menu at the bottom of the sidebar.": "Agora não? “Adicionar máquina” fica no menu de máquinas, no pé da barra lateral.",
    "_pulados": { "Idle": "também é comparado com o estado do agente (linha 120): não é só texto" }
  }
}
```

- **A chave é o conteúdo exato de uma string do código-fonte original**, entre as aspas, como está
  escrito: com os escapes (`“`, `\n`, `\"`) e, em template string, com os `${...}` iguais.
- A compilação troca só a string inteira: `"chave"`, `'chave'` ou `` `chave` ``. Pedaço de string
  não muda; se o texto é montado em partes, traduza cada parte que é uma string inteira.
- **O valor é o que vai entre as mesmas aspas**: mantenha os `${...}` idênticos e na ordem que o
  português pedir; não use a aspa delimitadora sem escape (dentro de `"..."`, use “ ” ou `\"`).
- **Escreva os nomes do Herdr como estão na origem** (Herdr, herdr-core, `hc`): a compilação os
  troca por Terminus, terminus-core e `tm` depois da tradução.
- **Não traduza o que é lógica**: ids, nomes de comando (`app.restart`), chaves (`ctrl-shift-p`),
  nomes de arquivo, cores, ícones, regex, valores comparados (`=== "done"`), chaves de objeto e
  textos que o código usa para decidir algo. Na dúvida, procure onde a string é usada; se ela também
  é lógica, ponha em `_pulados` com o motivo.
- `_pulados` é só registro (a compilação ignora chaves que começam com `_`).

## Glossário (use sempre os mesmos)

| Inglês | Português |
|---|---|
| space / spaces | espaço / espaços |
| tab / tabs | aba / abas |
| pane | painel |
| terminal | terminal |
| agent / agents | agente / agentes |
| helper (sub-agent) | ajudante |
| layout | layout |
| mod | mod |
| settings | ajustes |
| look (Settings › Look) | aparência |
| appearance | aparência (modo claro/escuro) |
| theme | tema |
| light / dark / system | claro / escuro / sistema |
| machine / this computer | máquina / este computador |
| worktree | worktree |
| files / changes | arquivos / alterações |
| welcome | boas-vindas |
| what's new | novidades |
| updates / update | atualizações / atualizar |
| privacy / alerts / keyboard | privacidade / alertas / teclado |
| search or run | buscar ou executar |
| working / needs you (blocked) / done / idle | trabalhando / precisa de você / terminou / parado |
| sound | som |
| zoom / size | zoom / tamanho |
| restart / quit / close | reiniciar / sair / fechar |
| download / install | baixar / instalar |
| copy / paste | copiar / colar |
| rename / duplicate / clone | renomear / duplicar / duplicar |
| keybinds / shortcuts | atalhos |
| prompt / command palette | paleta de comandos |
| feedback | feedback |
| core (herdr-core) | núcleo (herdr-core) |
| sidebar | barra lateral |
| toast / notification | aviso |
| Not now / Next / Back / Done | Agora não / Próximo / Voltar / Concluir |

Tom: português do Brasil direto e curto, "você", sem gerúndio de telemarketing, frases curtas como as
do original. Botões no infinitivo ("Copiar", "Reiniciar"), títulos sem ponto final.

## Conferir

Da pasta `app/`:

- `python -I scripts/terminus-i18n-check.py i18n/pt-BR/<grupo>.json --faltam` confere cada chave na
  origem, os `${...}` e as aspas, e lista as strings da origem que ainda não têm tradução nem estão em
  `_pulados`.
- `python -I scripts/terminus-i18n-js-check.py` aplica os dicionários como a compilação e confere,
  com o `node --check`, que todo arquivo traduzido continua JavaScript válido.

A CI falha se uma chave não existir mais na origem (o Herdr mudou o texto: atualize a chave) e roda
o `node --check` nos mods que a compilação gerou, nas duas línguas.

## Ainda em inglês (de propósito)

- O que os agentes e o terminal leem: `AGENTS.md`, `SKILL.md`, a ajuda de `terminus` e de `tm`.
- O que também é lógica no código: estados de máquina vindos do núcleo ("connected"), os estados de
  agente ("working", "idle"), as dificuldades do Campo Minado, o calendário do Windows 98.
- Mensagens montadas com template dentro de template (algumas de Ajustes › Máquinas e Atualizações)
  saem com pedaços em inglês; resolver pede tratar o template aninhado na compilação.
- As notas de versão (What's New) são o `CHANGELOG.md` do Herdr.
