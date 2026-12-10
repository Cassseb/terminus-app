// Terminus: os textos da aba Maestro do gerenciador, em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português.
// As frases em português são as do MaestroScreen.tsx do Terminus em Electron (0.2.56): a conversa, o que o Maestro
// vê e os ajustes (as funções, os modelos, os tetos e o gasto). Os nomes e as descrições de cada função vêm do
// lib/assistant.js (o catálogo `FUNCTIONS`, sem mudar).
// S2 (o assistente master): a autonomia, quando cada função roda e o Histórico (os ajustes); `card`, a nota do Maestro
// no cartão (as frases do AssistNote e do AssistAsk do PendingCard.tsx); `auto`, os porquês da parte `maestro-auto` e a
// tradução dos avisos das funções do Electron (que vêm literais, em português) para o inglês.
const LANGUAGE = "__TERMINUS_LANGUAGE__";

const pt = {
  title: "O líder da máquina",
  views: { chat: "Conversa", sees: "O que ele vê", settings: "Ajustes", list: "Conversas" },
  settingsTip: "As funções, os modelos, os tetos e o gasto do Maestro",
  stateOn: "ligado",
  stateBusy: "lendo as sessões…",
  stateOff: "desligado",
  stateMirror: "o do Terminus (Electron)",
  stateParked: "parado",
  today: (money) => `hoje ${money}`,
  waitingTip: "Propostas que esperam o seu clique",

  // ── as conversas (à esquerda) ──
  conversations: "Conversas",
  searchIn: (n) => `Buscar em ${n} conversas`,
  clear: "limpar a busca",
  toDo: (n) => ` · ${n} por fazer`,
  listEmpty: "Ainda nenhuma conversa. Pergunte qualquer coisa sobre as suas sessões, peça uma ação ou um lembrete.",
  listNone: (q) => `Nenhuma conversa com “${q}”.`,

  // ── a conversa (no meio) ──
  helloTitle: "O líder da máquina",
  hello: "Eu leio todas as suas sessões (Claude Code, Codex e Antigravity), os grupos, os limites e a máquina. Pergunte o que quiser, ou peça uma ação: eu proponho, e nada acontece sem o seu clique em “Fazer”.",
  helloMirror: "Enquanto o Terminus (Electron) estiver aberto, as conversas aparecem aqui como estão lá — para ler. Perguntas novas, por lá.",
  older: (n) => `Ver as ${n} anteriores`,
  send: "Mandar",
  placeholder: "Fale com o Maestro… (Enter manda · Shift+Enter quebra a linha)",
  placeholderOff: "O Maestro está desligado: ligue em Ajustes.",
  quickTip: (full) => `Pôr na caixa (dá para mudar antes de mandar): ${full}`,
  quick: [
    { label: "O que cada grupo faz", text: "O que cada grupo está fazendo agora?" },
    { label: "Quem espera por mim", text: "Quem está esperando uma resposta minha?" },
    { label: "Quem gasta mais limite", text: "Quem está gastando mais limite? Proponha onde baixar o modelo ou o esforço." },
    { label: "A máquina está apertada?", text: "A máquina está apertada? Proponha o que fechar ou encerrar." },
    { label: "Economia até a janela reiniciar", text: "Economia em todos os grupos até a janela de 5 h reiniciar." },
    { label: "O que aconteceu hoje", text: "Resuma o que aconteceu hoje." },
  ],

  // ── o que o Maestro vê (à direita) ──
  groups: "Os grupos",
  noGroups: "Nenhum grupo.",
  openGroup: "Abrir o grupo",
  machine: "A máquina",
  noMachine: "A leitura da máquina chega com a aba Máquina.",
  memory: "Memória",
  commit: "Compromisso",
  disk: (name) => `Disco ${name}`,
  cpu: "CPU",
  gb: (mb) => `${(mb / 1024).toFixed(1).replace(".", ",")} GB`,
  limits: "Os limites",
  noLimits: "Os limites ainda não chegaram.",
  five: "Sessão de 5 h",
  week: "Semana",
  reminders: "Lembretes",
  noReminders: "Nenhum. Peça: “me lembre de … às 15h”.",

  // ── os ajustes ──
  maestro: "O Maestro",
  onSub: "ligado: parado, não gasta nada",
  offSub: "desligado",
  todayCard: "Hoje",
  calls: (n) => `${n} chamada${n === 1 ? "" : "s"}`,
  weekCard: "Na semana",
  weekSub: "somando todas as funções",
  caps: "Tetos",
  capFive: "5 h até",
  capDay: "por dia US$",
  capsNote: "acima do teto da janela de 5 h, só roda o que você perguntar; o limite do dia vale para tudo (0 = sem limite)",
  fnOn: "Ligada — clique para desligar",
  fnOff: "Desligada — clique para ligar",
  metric: (m, money) => `hoje ${m?.today.calls ?? 0}× · ${money(m?.today.usd ?? 0)} · semana ${m?.week.calls ?? 0}× · média ${money(m?.avgUsd ?? 0)}${m?.fails ? ` · ${m.fails} com erro` : ""}`,
  noModel: "sem modelo: não gasta limite",
  every: "A cada",
  minutes: (n) => `${n} min`,
  notifyUpdates: "Avisar quando chegar uma nova (só se mudou algo)",
  perGroup: "Cada grupo pode ter o ajuste dele na engrenagem ⚙ da atualização, na tela de Grupos.",
  // S2: quando cada função roda (o que o Electron faz desde 01/10: "só faça as coisas se programado e solicitado")
  autoCard: "Desligada, só roda quando você pede no cartão (“Maestro · …”); ligada, roda sozinha a cada pergunta que couber.",
  autoWatch: "Só roda sozinha com a função ligada.",
  autonomy: "Autonomia",
  autonomyLabels: { observe: "só observa e sugere", confirm: "age com confirmação", act: "age sozinha" },
  autonomyNote: "Fica guardada; hoje a função só explica no cartão, e nada acontece sem o seu clique.",
  // os nomes do catálogo do Electron (lib/assistant.js, FUNCTIONS), para o histórico
  fnNames: {
    ask: "Fale com o Maestro",
    updates: "Atualizações",
    diagnose: "Diagnóstico na hora",
    conflict: "Conflito entre sessões",
    remind: "Lembretes",
    triage: "Triagem da pergunta grande",
    review: "Revisor antes do aval",
    loop: "Loop de erro",
    permission: "Permissão explicada",
  },
  history: "Histórico",
  historyHint: "cada chamada do Maestro, com o custo, e os avisos das funções",
  historyEmpty: "Nada ainda: quando uma função rodar (ou você perguntar), aparece aqui.",
  historyMirror: "O do Terminus (Electron): as chamadas que ele gravou e os avisos do log dele.",
  historyFail: "com erro",
  historyNoModel: "sem modelo",
  historyEvent: "aviso",
  talk: "A conversa dele",
  talkHint: "ver o que ele leu e conversar direto, num terminal",
  openTerminal: "Abrir no terminal",
  openTip: "O Maestro ainda não conversou: pergunte algo primeiro",
  opened: "aberta numa aba nova",
  soon: "Chegam nas próximas versões",
  readOnly: "Os ajustes são do Terminus (Electron) enquanto ele estiver aberto: aqui só se leem.",
  failed: "não deu",

  // ── o que o Maestro disse no cartão (o AssistNote e o AssistAsk do PendingCard.tsx, S2) ──
  card: {
    tag: "Maestro",
    asked: (q) => `você pediu: ${q}`,
    risk: (r) => `risco ${r}`,
    risksHead: "Antes de aprovar, confira:",
    noRisk: "O revisor não viu risco no que mudou.",
    suggestion: "Sugestão do Maestro",
    suggestionTip: "A resposta que o Maestro sugere — clicar a envia",
    review: "Revisar o que mudou",
    permission: "Explicar a permissão",
    triage: "Resumir e sugerir a resposta",
    presetTip: "Chama o Maestro só para esta pergunta (gasta um pouco do limite)",
    working: "o Maestro está lendo…",
    askOther: "ou peça outra coisa ao Maestro…",
    askMore: "pedir mais ao Maestro…",
    inputTip: "Ex.: explique o passo 2 · escreva uma resposta dizendo que só amanhã · quais os riscos? (Enter envia)",
  },
  // o diagnóstico do Maestro na linha da sessão (o `title` do `sess-diag` do Electron)
  diagTip: (at, text) => `Diagnóstico do Maestro, ${at}:\n${text}`,

  // ── as funções que rodam sozinhas (a parte `maestro-auto`) ──
  auto: {
    gone: "esta pergunta já não está aberta",
    mirror: "O assistente é o do Terminus (Electron) enquanto ele estiver aberto: aqui só se mostra o que ele gravou.",
    parked: "O Terminus novo ainda não é o dono: nada roda sozinho.",
    loading: "O Maestro ainda está carregando.",
    // os avisos vêm das funções do Electron, literais e em português: aqui ficam como estão
    event: (e) => e,
  },
};

const en = {
  title: "The machine's leader",
  views: { chat: "Conversation", sees: "What it sees", settings: "Settings", list: "Conversations" },
  settingsTip: "The Maestro's functions, models, caps and spend",
  stateOn: "on",
  stateBusy: "reading the sessions…",
  stateOff: "off",
  stateMirror: "Terminus (Electron)'s",
  stateParked: "stopped",
  today: (money) => `today ${money}`,
  waitingTip: "Proposals waiting for your click",

  conversations: "Conversations",
  searchIn: (n) => `Search ${n} conversations`,
  clear: "clear the search",
  toDo: (n) => ` · ${n} to do`,
  listEmpty: "No conversation yet. Ask anything about your sessions, ask for an action or a reminder.",
  listNone: (q) => `No conversation with “${q}”.`,

  helloTitle: "The machine's leader",
  hello: "I read all your sessions (Claude Code, Codex and Antigravity), the groups, the limits and the machine. Ask anything, or ask for an action: I propose it, and nothing happens without your click on “Do”.",
  helloMirror: "While Terminus (Electron) is open, its conversations show here as they are there — to read. New questions, over there.",
  older: (n) => `See the ${n} earlier ones`,
  send: "Send",
  placeholder: "Talk to the Maestro… (Enter sends · Shift+Enter breaks the line)",
  placeholderOff: "The Maestro is off: turn it on in Settings.",
  quickTip: (full) => `Put it in the box (you can change it before sending): ${full}`,
  quick: [
    { label: "What each group is doing", text: "What is each group doing right now?" },
    { label: "Who is waiting for me", text: "Who is waiting for an answer from me?" },
    { label: "Who spends the most", text: "Who is spending the most limit? Propose where to lower the model or the effort." },
    { label: "Is the machine tight?", text: "Is the machine tight? Propose what to close or end." },
    { label: "Save until the window resets", text: "Save in every group until the 5-hour window resets." },
    { label: "What happened today", text: "Summarize what happened today." },
  ],

  groups: "The groups",
  noGroups: "No groups.",
  openGroup: "Open the group",
  machine: "The machine",
  noMachine: "The machine reading arrives with the Machine tab.",
  memory: "Memory",
  commit: "Commit",
  disk: (name) => `Disk ${name}`,
  cpu: "CPU",
  gb: (mb) => `${(mb / 1024).toFixed(1)} GB`,
  limits: "The limits",
  noLimits: "The limits haven't arrived yet.",
  five: "5-hour session",
  week: "Week",
  reminders: "Reminders",
  noReminders: "None. Ask: “remind me to … at 3pm”.",

  maestro: "The Maestro",
  onSub: "on: idle, spends nothing",
  offSub: "off",
  todayCard: "Today",
  calls: (n) => `${n} call${n === 1 ? "" : "s"}`,
  weekCard: "This week",
  weekSub: "adding every function",
  caps: "Caps",
  capFive: "5 h up to",
  capDay: "per day US$",
  capsNote: "above the 5-hour window cap, only what you ask runs; the daily limit counts for everything (0 = no limit)",
  fnOn: "On — click to turn off",
  fnOff: "Off — click to turn on",
  metric: (m, money) => `today ${m?.today.calls ?? 0}× · ${money(m?.today.usd ?? 0)} · week ${m?.week.calls ?? 0}× · average ${money(m?.avgUsd ?? 0)}${m?.fails ? ` · ${m.fails} with errors` : ""}`,
  noModel: "no model: spends no limit",
  every: "Every",
  minutes: (n) => `${n} min`,
  notifyUpdates: "Notify when a new one arrives (only if something changed)",
  perGroup: "Each group can have its own setting in the update's ⚙ gear, in the Groups tab.",
  autoCard: "Off, it only runs when you ask on the card (“Maestro · …”); on, it runs by itself on every question that fits.",
  autoWatch: "It only runs by itself with the function on.",
  autonomy: "Autonomy",
  autonomyLabels: { observe: "only watches and suggests", confirm: "acts with confirmation", act: "acts by itself" },
  autonomyNote: "It is saved; today the function only explains on the card, and nothing happens without your click.",
  fnNames: {
    ask: "Talk to the Maestro",
    updates: "Updates",
    diagnose: "Instant diagnosis",
    conflict: "Conflict between sessions",
    remind: "Reminders",
    triage: "Big question triage",
    review: "Reviewer before approval",
    loop: "Error loop",
    permission: "Permission explained",
  },
  history: "History",
  historyHint: "every Maestro call, with its cost, and the functions' notices",
  historyEmpty: "Nothing yet: when a function runs (or you ask), it shows here.",
  historyMirror: "Terminus (Electron)'s: the calls it saved and the notices in its log.",
  historyFail: "with errors",
  historyNoModel: "no model",
  historyEvent: "notice",
  talk: "Its conversation",
  talkHint: "see what it read and talk to it directly, in a terminal",
  openTerminal: "Open in a terminal",
  openTip: "The Maestro hasn't talked yet: ask something first",
  opened: "opened in a new tab",
  soon: "Coming in the next versions",
  readOnly: "The settings belong to Terminus (Electron) while it is open: here they are read only.",
  failed: "didn't work",

  card: {
    tag: "Maestro",
    asked: (q) => `you asked: ${q}`,
    risk: (r) => `${{ alto: "high", médio: "medium", baixo: "low" }[r] ?? r} risk`,
    risksHead: "Before approving, check:",
    noRisk: "The reviewer saw no risk in what changed.",
    suggestion: "Maestro's suggestion",
    suggestionTip: "The answer the Maestro suggests — clicking sends it",
    review: "Review what changed",
    permission: "Explain the permission",
    triage: "Summarize and suggest the answer",
    presetTip: "Calls the Maestro just for this question (spends a little of the limit)",
    working: "the Maestro is reading…",
    askOther: "or ask the Maestro something else…",
    askMore: "ask the Maestro more…",
    inputTip: "E.g.: explain step 2 · write an answer saying only tomorrow · what are the risks? (Enter sends)",
  },
  diagTip: (at, text) => `Maestro's diagnosis, ${at}:\n${text}`,

  auto: {
    gone: "this question is no longer open",
    mirror: "The assistant is Terminus (Electron)'s while it is open: here only what it saved is shown.",
    parked: "The new Terminus is not the owner yet: nothing runs by itself.",
    loading: "The Maestro is still loading.",
    // the notices come from the Electron functions, literal and in Portuguese: translated here for the English build
    event: (e) => {
      let title = String(e?.title ?? "");
      let body = e?.body == null ? e?.body : String(e.body);
      let m;
      if ((m = /^Diagnóstico de (.+)$/.exec(title))) title = `Diagnosis of ${m[1]}`;
      else if (title === "Duas sessões no mesmo arquivo") {
        title = "Two sessions on the same file";
        if ((m = /^(.+) — (.+) editaram nos últimos 30 min \((.+)\)$/.exec(body ?? ""))) body = `${m[1]} — ${m[2].replace(/ e ([^,]+)$/, " and $1")} edited in the last 30 min (${m[3]})`;
      } else if ((m = /^(.+) pode estar em loop$/.exec(title))) {
        title = `${m[1]} may be in a loop`;
        if ((m = /^o mesmo erro (\d+) vezes seguidas$/.exec(body ?? ""))) body = `the same error ${m[1]} times in a row`;
        else if ((m = /^(.+) editado (\d+) vezes em 15 min$/.exec(body ?? ""))) body = `${m[1]} edited ${m[2]} times in 15 min`;
      } else if (title === "Lembrete") title = "Reminder";
      return { ...e, title, body };
    },
  },
};

export const IS_EN = LANGUAGE === "en";
export const T = IS_EN ? en : pt;
export const byLanguage = { pt, en };
