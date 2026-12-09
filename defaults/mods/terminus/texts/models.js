// Terminus: os textos do pacote T2 (o modelo em lote e o ⋯ da sessão), em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português.
//
// As frases em português são as do Terminus em Electron (ModelsScreen.tsx e SessionTools.tsx, 0.2.56): a tela de
// Modelo (a pesquisa de 19/10 e a skill de orquestração: os nomes e o que cada modelo é, o que cada esforço custa,
// os atalhos Força, Dia a dia, Economia e Rápido) e o ⋯ da linha da sessão. Onde lá se dizia "abrir em" (o
// Reabrir), aqui a sessão nova é sempre uma aba (D6); o ⋯ ganha o "Comando", que o Electron manda por outra porta.
//
// As chaves de modelo e de esforço (opus, sonnet, haiku, fable, default, argon, flash; low … ultracode) são as do
// lib/automation.js: o motor as entende. O nome dos modelos ("Opus 5.5") é o mesmo nas duas línguas.
const LANGUAGE = "__TERMINUS_LANGUAGE__";

// Os nomes: iguais nas duas línguas.
const NAMES = {
  claude: { opus: "Opus 5.5", fable: "Fable 5.1", sonnet: "Sonnet 5.5", haiku: "Haiku 5.5" },
  agy: { argon: "Gemini 4 Argon", flash: "Gemini 3.8 Flash", sonnet: "Claude Sonnet 5.5", opus: "Claude Opus 5.5" },
  mixed: { fable: "Fable / Argon", sonnet: "Sonnet 5.5", opus: "Opus 5.5", haiku: "Haiku / Flash" },
};

const pt = {
  // ── a tela ──
  loading: "Os dados ainda estão carregando…",
  mirror: "Aqui só mudam as sessões das abas deste Terminus; as de fora são do Terminus (Electron).",
  parked: "O Terminus (Electron) está fechado e este ainda não assumiu: nada muda por aqui.",
  all: "Todas",
  none: "Nenhuma",
  onlyClaude: "Só Claude",
  onlyAgy: "Só Antigravity",
  picked: (n, total) => (n ? `${n} de ${total} marcadas` : "nenhuma marcada"),
  search: (n) => `Buscar entre ${n} sessões (nome, pasta, modelo)`,
  searchKeys: "Esc limpa",
  clearSearch: "limpar a busca",
  noMatch: (q) => `Nenhuma sessão com “${q}”.`,
  noGroup: "Sem grupo",
  theSessions: "As sessões",
  empty: "Nenhuma sessão do Claude Code ou do Antigravity aberta.",
  others: (names) => `${names}: o Codex e o OpenCode trocam de modelo pelo próprio /model (a troca por aqui ainda não chega neles).`,
  unknownModel: "modelo ?",
  agent: { claude: "Claude", agy: "Antigravity" },
  state: { busy: "trabalhando", waiting: "esperando você", idle: "parada" },
  outside: "fora das abas",
  outsideTip: "Esta sessão roda fora das abas deste Terminus: o Terminus não digita nela daqui.",
  groupTip: (name, n) => `Marcar as ${n} sessões do grupo “${name}”`,
  rowTip: (cwd) => cwd,

  // ── o painel da troca ──
  presets: "Atalhos",
  presetsHint: "da skill de orquestração",
  presetList: [
    { id: "forca", label: "Força", hint: "Opus 5.5 · high — liderar, planejar, revisar, o que é difícil", model: "opus", effort: "high" },
    { id: "dia", label: "Dia a dia", hint: "Sonnet 5.5 · medium — executar com escopo claro", model: "sonnet", effort: "medium" },
    { id: "eco", label: "Economia", hint: "Sonnet 5.5 · low — quando os limites apertam", model: "sonnet", effort: "low" },
    { id: "rapido", label: "Rápido", hint: "Haiku 5.5 — buscas, leituras e tarefas simples", model: "haiku", effort: "keep" },
  ],
  modelTitle: { agy: "Modelo (Antigravity)", claude: "Modelo (Claude Code)", mixed: "Modelo" },
  effortTitle: "Esforço",
  keep: "manter",
  keepModelHint: "Cada sessão fica no modelo que já usa",
  keepEffortHint: "Cada sessão fica no esforço que já usa",
  labels: {
    claude: { ...NAMES.claude, default: "o padrão" },
    agy: NAMES.agy,
    mixed: NAMES.mixed,
  },
  hints: {
    claude: {
      opus: "Opus 5.5: o melhor para liderar, planejar, revisar e decidir; rende como o Fable na maior parte do trabalho",
      sonnet: "Sonnet 5.5: o executor — rápido, ótimo em código com escopo claro e no terminal",
      haiku: "Haiku 5.5: o mais rápido e barato — buscas, leituras, tarefas simples",
      fable: "Fable 5.1: o mais capaz, para o que o Opus não resolve — lento e caro (no Max, até 50% da semana)",
      default: "O padrão do Claude Code (hoje, o Opus 5.5)",
    },
    agy: {
      argon: "Gemini 4 Argon: contexto longo, refatorações gigantes, imagem e vídeo",
      flash: "Gemini 3.8 Flash: rápido em tarefa curta — confira o que ele diz que testou",
      sonnet: "Claude Sonnet 5.5 dentro do Antigravity (a cota do Claude é à parte da do Gemini)",
      opus: "Claude Opus 5.5 dentro do Antigravity (a cota do Claude é à parte da do Gemini)",
    },
    mixed: {
      fable: "Fable 5.1 no Claude Code · Gemini 4 Argon no Antigravity",
      sonnet: "Sonnet 5.5 nos dois",
      opus: "Opus 5.5 nos dois",
      haiku: "Haiku 5.5 no Claude Code · Gemini 3.8 Flash no Antigravity",
    },
  },
  effortNote: {
    low: "Raciocínio mínimo, respostas imediatas: tarefas mecânicas e buscas.",
    medium: "O equilíbrio de sempre: o padrão para o dia a dia.",
    high: "Pensa antes de responder: quando conferir importa (bug, migração).",
    xhigh: "Raciocínio estendido: trabalho longo, de mais de 30 min.",
    max: "O máximo: só no que é difícil de verdade — pensa demais e gasta muito.",
    ultracode: "xhigh com workflows: o Claude divide o trabalho em muitos agentes (só no Claude Code; gasta os limites bem mais rápido).",
  },
  noEffortModel: (model) => `${model} não tem ajuste de esforço aqui`,
  noEffortLevel: (model, effort) => `${model} não tem esforço ${effort}`,
  noEffortCaption: (model) => `${model} não tem ajuste de esforço por aqui: roda sempre do mesmo jeito.`,
  leftOut: (names) => `Fica de fora: ${names}`,
  skippedNow: (names, many, effort) => `Fica de fora: ${names} — o modelo ${many ? "delas" : "dela"} não tem esforço ${effort}.`,

  // ── a frase e o Aplicar ──
  pickFirst: "Marque as sessões à esquerda e escolha o que trocar.",
  pickAction: "Escolha o modelo, o esforço ou os dois.",
  where: (n) => (n === 1 ? "nesta sessão" : `nestas ${n} sessões`),
  /**
   * A frase em partes (a tela as junta com um respiro; nenhuma começa nem termina em espaço). `m`: { tone, text, key }
   * do modelo; `e`: do esforço, ou null (mantendo o esforço). `after`: a pontuação colada ao que vem pintado.
   */
  sentenceModel: (m, e, where) => (e ? ["Trocar para", m, "com esforço", e, `${where}.`] : ["Trocar para", { ...m, after: "," }, "mantendo o esforço,", `${where}.`]),
  sentenceEffort: (e, where) => ["Trocar o esforço para", e, `${where}.`],
  more: (n) => `+${n}`,
  note: "Só nestas sessões: o padrão das sessões novas não muda. Troca na hora, mesmo trabalhando; com pergunta aberta, depois da sua resposta.",
  noteAgy: "No Antigravity, pela configuração dele, na hora.",
  apply: "Aplicar",
  applyMany: (n) => `Aplicar em ${n} sessões`,
  applying: "Aplicando…",
  done: (queued, out) =>
    `${queued === 1 ? "Trocando agora" : `Trocando agora, uma sessão por vez (${queued})`} — a que estiver com uma pergunta aberta troca depois que você responder.${out.length ? ` Ficou de fora: ${out.join(", ")}.` : ""}`,
  doneOutside: (names) => `Ficou de fora, por ser do Terminus (Electron): ${names.join(", ")}.`,
  queueTitle: "Na fila",

  // ── o ⋯ da sessão ──
  moreTip: "Mais: mensagem direta, comando, sessão nova aqui, copiar a última resposta, apelido",
  menu: { message: "Mensagem", command: "Comando", newHere: "Nova sessão aqui", copy: "Copiar a última resposta", nick: "Apelido", nickChange: "Trocar o apelido" },
  tip: {
    message: "Mandar um recado a esta sessão sem esperar ela perguntar",
    command: "Rodar um comando de barra (/compact, /clear…) nesta sessão",
    newHere: (dir) => `Abrir outro Claude na mesma pasta (${dir})`,
    copy: "Copiar a última resposta do agente",
    nick: "Um nome seu para esta sessão, só no Terminus",
    nickChange: (base) => `Um nome seu para esta sessão, só no Terminus. Vazio volta a “${base}”.`,
  },
  off: {
    outside: "A sessão roda fora das abas deste Terminus: o Terminus não digita nela daqui.",
    parked: "O Terminus (Electron) está fechado e este ainda não assumiu: nada se manda daqui.",
    mirror: "Quem manda agora é o Terminus (Electron): o apelido se muda lá.",
    noFolder: "a sessão não diz em que pasta roda",
    loading: "Os dados ainda estão carregando…",
  },
  messagePlaceholder: (name) => `Mensagem para ${name} (Enter envia)`,
  commandPlaceholder: "/compact  (o comando começa com /)",
  nickPlaceholder: (base) => `${base} (Enter guarda, Esc desiste)`,
  send: "Enviar",
  run: "Rodar",
  save: "Guardar",
  cancel: "Cancelar",
  noteWhere: { pending: "ela está esperando uma resposta sua: a mensagem vai depois dela", busy: "ela está trabalhando: a mensagem entra na fila dela" },
  noteCommand: { pending: "ela está esperando uma resposta sua: o comando roda depois dela", busy: "ela está trabalhando: o comando espera ela parar" },
  commandStarts: "o comando começa com / (ex.: /compact)",
  writeMessage: "escreva a mensagem",
  flash: {
    queued: "mensagem na fila desta sessão",
    sent: "mensagem a caminho",
    commandQueued: (c) => `${c} na fila desta sessão`,
    opening: "abrindo uma sessão nova…",
    opened: (dir) => `sessão nova aberta na pasta ${dir}`,
    copied: (chars) => `a última resposta foi copiada (${chars.toLocaleString("pt-BR")} letras)`,
    nickSaved: "apelido guardado",
    nickCleared: (base) => `a sessão voltou a se chamar “${base}”`,
  },
  err: {
    noReply: "não achei uma resposta do agente para copiar",
    noTranscript: "não achei o histórico desta sessão",
    noFolder: "a sessão não diz em que pasta roda",
    noAgent: "não achei o programa do Claude Code para abrir",
    noState: "o arquivo de estado não está disponível",
    failed: (why) => `não deu certo: ${why}`,
  },
};

const en = {
  loading: "The data is still loading…",
  mirror: "Only the sessions in this Terminus's tabs change here; the others belong to Terminus (Electron).",
  parked: "Terminus (Electron) is closed and this one has not taken over yet: nothing changes here.",
  all: "All",
  none: "None",
  onlyClaude: "Claude only",
  onlyAgy: "Antigravity only",
  picked: (n, total) => (n ? `${n} of ${total} picked` : "none picked"),
  search: (n) => `Search ${n} sessions (name, folder, model)`,
  searchKeys: "Esc clears",
  clearSearch: "clear the search",
  noMatch: (q) => `No session matches “${q}”.`,
  noGroup: "No group",
  theSessions: "The sessions",
  empty: "No Claude Code or Antigravity session is open.",
  others: (names) => `${names}: Codex and OpenCode switch model with their own /model (switching from here does not reach them yet).`,
  unknownModel: "model ?",
  agent: { claude: "Claude", agy: "Antigravity" },
  state: { busy: "working", waiting: "waiting for you", idle: "idle" },
  outside: "outside the tabs",
  outsideTip: "This session runs outside this Terminus's tabs: Terminus does not type into it from here.",
  groupTip: (name, n) => `Pick the ${n} sessions of the “${name}” group`,
  rowTip: (cwd) => cwd,

  presets: "Shortcuts",
  presetsHint: "from the orchestration skill",
  presetList: [
    { id: "forca", label: "Power", hint: "Opus 5.5 · high — lead, plan, review, the hard stuff", model: "opus", effort: "high" },
    { id: "dia", label: "Everyday", hint: "Sonnet 5.5 · medium — execute with a clear scope", model: "sonnet", effort: "medium" },
    { id: "eco", label: "Economy", hint: "Sonnet 5.5 · low — when the limits get tight", model: "sonnet", effort: "low" },
    { id: "rapido", label: "Fast", hint: "Haiku 5.5 — searches, reads and simple tasks", model: "haiku", effort: "keep" },
  ],
  modelTitle: { agy: "Model (Antigravity)", claude: "Model (Claude Code)", mixed: "Model" },
  effortTitle: "Effort",
  keep: "keep",
  keepModelHint: "Each session stays on the model it already uses",
  keepEffortHint: "Each session stays on the effort it already uses",
  labels: {
    claude: { ...NAMES.claude, default: "the default" },
    agy: NAMES.agy,
    mixed: NAMES.mixed,
  },
  hints: {
    claude: {
      opus: "Opus 5.5: the best to lead, plan, review and decide; matches Fable on most work",
      sonnet: "Sonnet 5.5: the executor — fast, great at code with a clear scope and at the terminal",
      haiku: "Haiku 5.5: the fastest and cheapest — searches, reads, simple tasks",
      fable: "Fable 5.1: the most capable, for what Opus cannot solve — slow and expensive (on Max, up to 50% of the week)",
      default: "Claude Code's default (today, Opus 5.5)",
    },
    agy: {
      argon: "Gemini 4 Argon: long context, giant refactors, image and video",
      flash: "Gemini 3.8 Flash: fast on short tasks — double-check what it says it tested",
      sonnet: "Claude Sonnet 5.5 inside Antigravity (the Claude quota is separate from Gemini's)",
      opus: "Claude Opus 5.5 inside Antigravity (the Claude quota is separate from Gemini's)",
    },
    mixed: {
      fable: "Fable 5.1 in Claude Code · Gemini 4 Argon in Antigravity",
      sonnet: "Sonnet 5.5 in both",
      opus: "Opus 5.5 in both",
      haiku: "Haiku 5.5 in Claude Code · Gemini 3.8 Flash in Antigravity",
    },
  },
  effortNote: {
    low: "Minimal reasoning, immediate answers: mechanical tasks and searches.",
    medium: "The usual balance: the default for everyday work.",
    high: "Thinks before answering: when checking matters (bugs, migrations).",
    xhigh: "Extended reasoning: long work, over 30 min.",
    max: "The maximum: only for what is really hard — overthinks and spends a lot.",
    ultracode: "xhigh with workflows: Claude splits the work across many agents (Claude Code only; burns the limits much faster).",
  },
  noEffortModel: (model) => `${model} has no effort setting here`,
  noEffortLevel: (model, effort) => `${model} has no ${effort} effort`,
  noEffortCaption: (model) => `${model} has no effort setting here: it always runs the same way.`,
  leftOut: (names) => `Left out: ${names}`,
  skippedNow: (names, many, effort) => `Left out: ${names} — ${many ? "their" : "its"} model has no ${effort} effort.`,

  pickFirst: "Pick the sessions on the left and choose what to switch.",
  pickAction: "Choose the model, the effort or both.",
  where: (n) => (n === 1 ? "in this session" : `in these ${n} sessions`),
  sentenceModel: (m, e, where) => (e ? ["Switch to", m, "with effort", e, `${where}.`] : ["Switch to", { ...m, after: "," }, "keeping the effort,", `${where}.`]),
  sentenceEffort: (e, where) => ["Switch the effort to", e, `${where}.`],
  more: (n) => `+${n}`,
  note: "Only in these sessions: the default for new sessions does not change. It switches right away, even while working; with an open question, after your answer.",
  noteAgy: "In Antigravity, through its own setting, right away.",
  apply: "Apply",
  applyMany: (n) => `Apply to ${n} sessions`,
  applying: "Applying…",
  done: (queued, out) =>
    `${queued === 1 ? "Switching now" : `Switching now, one session at a time (${queued})`} — the one with an open question switches after you answer.${out.length ? ` Left out: ${out.join(", ")}.` : ""}`,
  doneOutside: (names) => `Left out, as they belong to Terminus (Electron): ${names.join(", ")}.`,
  queueTitle: "Queued",

  moreTip: "More: direct message, command, new session here, copy the last reply, nickname",
  menu: { message: "Message", command: "Command", newHere: "New session here", copy: "Copy the last reply", nick: "Nickname", nickChange: "Change the nickname" },
  tip: {
    message: "Send a note to this session without waiting for it to ask",
    command: "Run a slash command (/compact, /clear…) in this session",
    newHere: (dir) => `Open another Claude in the same folder (${dir})`,
    copy: "Copy the agent's last reply",
    nick: "A name of your own for this session, only in Terminus",
    nickChange: (base) => `A name of your own for this session, only in Terminus. Empty goes back to “${base}”.`,
  },
  off: {
    outside: "The session runs outside this Terminus's tabs: Terminus does not type into it from here.",
    parked: "Terminus (Electron) is closed and this one has not taken over yet: nothing is sent from here.",
    mirror: "Terminus (Electron) is in charge now: change the nickname there.",
    noFolder: "the session does not say which folder it runs in",
    loading: "The data is still loading…",
  },
  messagePlaceholder: (name) => `Message to ${name} (Enter sends)`,
  commandPlaceholder: "/compact  (the command starts with /)",
  nickPlaceholder: (base) => `${base} (Enter saves, Esc cancels)`,
  send: "Send",
  run: "Run",
  save: "Save",
  cancel: "Cancel",
  noteWhere: { pending: "it is waiting for an answer from you: the message goes after it", busy: "it is working: the message joins its queue" },
  noteCommand: { pending: "it is waiting for an answer from you: the command runs after it", busy: "it is working: the command waits for it to stop" },
  commandStarts: "the command starts with / (e.g. /compact)",
  writeMessage: "write the message",
  flash: {
    queued: "message in this session's queue",
    sent: "message on its way",
    commandQueued: (c) => `${c} in this session's queue`,
    opening: "opening a new session…",
    opened: (dir) => `new session opened in the ${dir} folder`,
    copied: (chars) => `the last reply was copied (${chars.toLocaleString("en-US")} characters)`,
    nickSaved: "nickname saved",
    nickCleared: (base) => `the session is called “${base}” again`,
  },
  err: {
    noReply: "I did not find an agent reply to copy",
    noTranscript: "I did not find this session's history",
    noFolder: "the session does not say which folder it runs in",
    noAgent: "I did not find the Claude Code program to open",
    noState: "the state file is not available",
    failed: (why) => `it did not work: ${why}`,
  },
};

export const IS_EN = LANGUAGE === "en";
export const T = IS_EN ? en : pt;
export const byLanguage = { pt, en };
