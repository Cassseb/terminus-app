// Terminus: os textos do pacote G5 (membros novos, personas, papéis e o líder), em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português.
//
// Ficam de fora, em português como no Terminus em Electron: o que vai DIGITADO aos agentes (a tarefa do
// líder ao ajudante, a pergunta levada ao líder) e o que as ferramentas do líder respondem a ele — os papéis
// e os avisos de lib/ também são só em português.
const LANGUAGE = "__TERMINUS_LANGUAGE__";

const pt = {
  // o espelho (decisão D1): com o Electron aberto, quem edita grupos e papéis é ele
  mirror: "quem manda agora é o Terminus (Electron)",
  mirrorDecide: "decida no Terminus (Electron): é ele que manda agora",
  notReady: "as automações ainda não carregaram",
  noFolder: "escolha a pasta do membro novo (a do líder não está aberta)",
  noPersonasFolder: "a pasta das personas ainda não existe",

  // o formulário do membro novo (o NewMember do GroupsScreen.tsx)
  agent: "Agente",
  agents: { claude: "Claude Code", codex: "Codex", agy: "Antigravity" },
  persona: "Persona",
  noPersona: "sem persona",
  model: "Modelo",
  modelHint: "Só deste terminal: o padrão das sessões novas não muda",
  models: {
    claude: [["default", "o padrão"], ["opus", "Opus 5.5"], ["sonnet", "Sonnet 5.5"], ["haiku", "Haiku 5.5"], ["fable", "Fable 5.1 (caro)"]],
    codex: [["default", "o padrão"], ["gpt-6.1-sol", "gpt-6.1-sol"], ["gpt-6-astra", "gpt-6-astra (poucas mensagens)"], ["gpt-6-luna", "gpt-6-luna (barato)"]],
    agy: [["default", "o padrão"], ["argon", "Gemini 4 Argon"], ["flash", "Gemini 3.8 Flash"], ["sonnet", "Claude Sonnet 5.5"], ["opus", "Claude Opus 5.5"]],
  },
  effort: "Esforço",
  effortDefault: "o padrão",
  noEffort: (model) => `${model} não tem esforço`,
  folder: "Pasta",
  folderLeader: "a do líder",
  folderChoose: "Escolher…",
  folderBack: "voltar à do líder",
  temp: "Temporário",
  tempHint: "fecha ao terminar: o líder salva o contexto e fecha o terminal",
  open: "Abrir na aba do grupo",
  opening: "abrindo…",
  opened: (cmd) => `abrindo: ${cmd} — entra no grupo assim que aparecer`,
  hint: "Abre numa aba nova do espaço do grupo, na pasta do líder. O Claude e o Codex já abrem no modelo e no esforço escolhidos (só neste terminal); o Antigravity troca de modelo logo depois de entrar.",
  newPersona: "Nova persona",
  personasFolder: "Abrir a pasta das personas",
  personaCreated: (file) => `persona nova em ${file}: edite e salve (ela aparece em até 10 s)`,
  failed: "não deu certo",

  // o nome da aba do membro novo
  tabMember: "membro",
  tabTemp: " (temporário)",

  // os pedidos do líder (o LeaderRequests.tsx)
  asks: (from) => `@${from} pede`,
  showTask: "ver a tarefa",
  hideTask: "esconder a tarefa",
  closesWhenDone: "fecha ao terminar",
  closesWhenDoneTip: "O líder salva o contexto e fecha este terminal quando ele entregar",
  refuse: "Recusar",
  accept: "Abrir",
  accepting: "abrindo…",
  acceptTip: "Abre o terminal; ele entra no grupo com a persona e recebe a tarefa em nome do líder",
  requestTitle: (group) => `Terminus · ${group}: o líder pede um terminal`,

  // o cartão de um membro (o LeaderDecides do PendingCard.tsx)
  memberOf: (group) => `membro do grupo “${group}”: quem decide é o líder, `,
  memberOfTip: "Num grupo, só o líder pergunta ao dono e decide: os membros levam as dúvidas a ele",
  toLeader: "Levar ao líder",
  toLeaderDone: "levada ao líder",
  toLeaderAgain: "não deu: tentar de novo",
};

const en = {
  mirror: "the Terminus (Electron) app is in charge now",
  mirrorDecide: "decide in the Terminus (Electron) app: it is in charge now",
  notReady: "automations haven't loaded yet",
  noFolder: "choose the new member's folder (the leader's isn't open)",
  noPersonasFolder: "the personas folder doesn't exist yet",

  agent: "Agent",
  agents: { claude: "Claude Code", codex: "Codex", agy: "Antigravity" },
  persona: "Persona",
  noPersona: "no persona",
  model: "Model",
  modelHint: "This terminal only: the default for new sessions doesn't change",
  models: {
    claude: [["default", "the default"], ["opus", "Opus 5.5"], ["sonnet", "Sonnet 5.5"], ["haiku", "Haiku 5.5"], ["fable", "Fable 5.1 (expensive)"]],
    codex: [["default", "the default"], ["gpt-6.1-sol", "gpt-6.1-sol"], ["gpt-6-astra", "gpt-6-astra (few messages)"], ["gpt-6-luna", "gpt-6-luna (cheap)"]],
    agy: [["default", "the default"], ["argon", "Gemini 4 Argon"], ["flash", "Gemini 3.8 Flash"], ["sonnet", "Claude Sonnet 5.5"], ["opus", "Claude Opus 5.5"]],
  },
  effort: "Effort",
  effortDefault: "the default",
  noEffort: (model) => `${model} has no effort setting`,
  folder: "Folder",
  folderLeader: "the leader's",
  folderChoose: "Choose…",
  folderBack: "back to the leader's",
  temp: "Temporary",
  tempHint: "closes when done: the leader saves the context and closes the terminal",
  open: "Open in the group's tab",
  opening: "opening…",
  opened: (cmd) => `opening: ${cmd} — joins the group as soon as it shows up`,
  hint: "Opens in a new tab of the group's space, in the leader's folder. Claude and Codex open with the chosen model and effort (this terminal only); Antigravity switches model right after it starts.",
  newPersona: "New persona",
  personasFolder: "Open the personas folder",
  personaCreated: (file) => `new persona at ${file}: edit and save it (it shows up within 10 s)`,
  failed: "it didn't work",

  tabMember: "member",
  tabTemp: " (temporary)",

  asks: (from) => `@${from} asks for`,
  showTask: "see the task",
  hideTask: "hide the task",
  closesWhenDone: "closes when done",
  closesWhenDoneTip: "The leader saves the context and closes this terminal when it delivers",
  refuse: "Decline",
  accept: "Open",
  accepting: "opening…",
  acceptTip: "Opens the terminal; it joins the group with the persona and gets the task on the leader's behalf",
  requestTitle: (group) => `Terminus · ${group}: the leader asks for a terminal`,

  memberOf: (group) => `member of the group “${group}”: the leader decides, `,
  memberOfTip: "In a group only the leader asks you and decides: members take their questions to the leader",
  toLeader: "Take to the leader",
  toLeaderDone: "taken to the leader",
  toLeaderAgain: "didn't work: try again",
};

export const IS_EN = LANGUAGE === "en";
export const T = IS_EN ? en : pt;
