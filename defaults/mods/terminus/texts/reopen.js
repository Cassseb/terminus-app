// Terminus: os textos do pacote G6 (reabrir), em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português.
//
// Reabrir é sempre uma aba do espaço do grupo (decisão D6): somem as escolhas console, VS Code e
// Windows Terminal do Terminus em Electron. As frases de estado seguem as do Groups.tsx dele.
const LANGUAGE = "__TERMINUS_LANGUAGE__";

const AGENT = { claude: "Claude Code", codex: "Codex", agy: "Antigravity", opencode: "OpenCode" };
const agentName = (a) => AGENT[a] ?? a;

const pt = {
  // os botões
  reopen: "Reabrir",
  retry: "Tentar de novo",
  reopening: "Reabrindo…",
  reopenAll: (n) => `Reabrir todas (${n})`,
  reopenClosed: (n) => `Reabrir as fechadas (${n})`,
  reopenAllBusy: (i, n) => `Reabrindo… ${i} de ${n}`,
  reopenTip: "Abrir de novo esta sessão numa aba do espaço do grupo, na mesma conversa",
  reopenAllTip: "Abrir de novo as sessões fechadas do grupo, uma por vez, numa aba do espaço dele (o líder primeiro)",
  offline: "fora do ar",
  // o que cada fase mostra
  phase: {
    queued: "na fila…",
    opening: "abrindo a aba…",
    starting: "esperando o terminal subir…",
    startingAnswered: (what) => `respondi ${what}; esperando o prompt…`,
    ready: "pronta; esperando voltar ao grupo…",
    back: "voltou; avisando o grupo…",
    done: "reaberta: volta ao grupo quando o terminal subir",
    doneAnswered: (what) => `reaberta (respondi ${what})`,
    failed: (why) => why,
  },
  // o que o Terminus responde sozinho na subida (watchStartup do Electron)
  answered: { mcp: "os servidores MCP ligados", trust: "confiar na pasta" },
  progress: (i, n, name) => `abrindo ${i} de ${n}: ${name}…`,
  allDone: (n, failed) => (failed ? `${n - failed} de ${n} reabertas; ${failed} não abriram` : n === 1 ? "reaberta: volta ao grupo quando subir" : `as ${n} reabertas: voltam ao grupo quando subirem`),
  // os motivos de não abrir (o que o main.mjs do Electron dizia, e o que o Herdr acrescenta)
  err: {
    loading: "o Terminus ainda está carregando; tente em um instante",
    parked: "o Terminus novo está parado (o Terminus em Electron está fechado e o novo ainda não é o dono): nada abre agora",
    noEngine: "o Terminus ainda não leu as sessões; tente em um instante",
    badId: "esta sessão não tem um id que o agente reconheça",
    unsupported: (agent) => `o ${agentName(agent)} não tem como retomar uma sessão: só o Claude Code e o Codex reabrem`,
    online: "a sessão já está aberta: use o terminal dela",
    noTranscript: "não achei a conversa desta sessão",
    noRollout: "não achei a conversa desta sessão do Codex",
    transcript: (why) => `não consegui ler a conversa: ${why}`,
    noFolder: (cwd) => `a pasta desta sessão não existe mais${cwd ? ` (${cwd})` : ""}`,
    noCwd: "não sei em que pasta esta sessão trabalhava",
    noSpace: "não achei um espaço para abrir a aba",
    openFailed: (why) => `não consegui abrir a aba: ${why}`,
    noTab: "a aba não apareceu: confira se a pasta existe e se o agente está instalado",
    tabClosed: "a aba foi fechada antes de a sessão subir",
    noPrompt: (secs, what) => `não vi o prompt em ${secs} s${what ? ` (respondi ${what})` : ""}: confira o terminal`,
    typing: (why) => `não consegui responder à tela de abertura (${why}): responda no terminal`,
    noBack: "o terminal subiu, mas a sessão não voltou ao grupo em 2 min: confira o terminal",
    notInGroup: "esta sessão não está em nenhum grupo",
    noGroup: "o grupo não existe mais",
    nothing: "não há sessões fechadas neste grupo",
  },
};

const en = {
  reopen: "Reopen",
  retry: "Try again",
  reopening: "Reopening…",
  reopenAll: (n) => `Reopen all (${n})`,
  reopenClosed: (n) => `Reopen the closed ones (${n})`,
  reopenAllBusy: (i, n) => `Reopening… ${i} of ${n}`,
  reopenTip: "Open this session again in a tab of the group's space, in the same conversation",
  reopenAllTip: "Open the group's closed sessions again, one at a time, in tabs of its space (the leader first)",
  offline: "offline",
  phase: {
    queued: "queued…",
    opening: "opening the tab…",
    starting: "waiting for the terminal to start…",
    startingAnswered: (what) => `answered ${what}; waiting for the prompt…`,
    ready: "ready; waiting to rejoin the group…",
    back: "back; telling the group…",
    done: "reopened: rejoins the group when the terminal starts",
    doneAnswered: (what) => `reopened (answered ${what})`,
    failed: (why) => why,
  },
  answered: { mcp: "the MCP servers on", trust: "trusting the folder" },
  progress: (i, n, name) => `opening ${i} of ${n}: ${name}…`,
  allDone: (n, failed) => (failed ? `${n - failed} of ${n} reopened; ${failed} did not open` : n === 1 ? "reopened: rejoins the group when it starts" : `all ${n} reopened: they rejoin the group when they start`),
  err: {
    loading: "Terminus is still loading; try again in a moment",
    parked: "the new Terminus is parked (the Electron Terminus is closed and the new one is not the owner yet): nothing opens now",
    noEngine: "Terminus has not read the sessions yet; try again in a moment",
    badId: "this session has no id the agent recognizes",
    unsupported: (agent) => `${agentName(agent)} cannot resume a session: only Claude Code and Codex reopen`,
    online: "the session is already open: use its terminal",
    noTranscript: "could not find this session's conversation",
    noRollout: "could not find this Codex session's conversation",
    transcript: (why) => `could not read the conversation: ${why}`,
    noFolder: (cwd) => `this session's folder no longer exists${cwd ? ` (${cwd})` : ""}`,
    noCwd: "do not know which folder this session worked in",
    noSpace: "could not find a space to open the tab in",
    openFailed: (why) => `could not open the tab: ${why}`,
    noTab: "the tab did not appear: check that the folder exists and the agent is installed",
    tabClosed: "the tab was closed before the session started",
    noPrompt: (secs, what) => `did not see the prompt in ${secs} s${what ? ` (answered ${what})` : ""}: check the terminal`,
    typing: (why) => `could not answer the opening screen (${why}): answer in the terminal`,
    noBack: "the terminal started, but the session did not rejoin the group in 2 min: check the terminal",
    notInGroup: "this session is in no group",
    noGroup: "the group no longer exists",
    nothing: "this group has no closed sessions",
  },
};

export const IS_EN = LANGUAGE === "en";
export const T = IS_EN ? en : pt;
