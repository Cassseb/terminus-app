// Terminus: os textos do pacote S4 (Codex, OpenCode e Antigravity), em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português.
// As frases em português são as do Terminus em Electron (Panel.tsx, agents.ts e main.mjs, 0.2.56).
const LANGUAGE = "__TERMINUS_LANGUAGE__";

const pt = {
  /** O nome curto (a etiqueta) e o do programa ("Sessão do Codex"). */
  names: { claude: "Claude", codex: "Codex", opencode: "OpenCode", agy: "Antigravity" },
  apps: { claude: "Claude Code", codex: "Codex", opencode: "OpenCode", agy: "Antigravity CLI" },
  /** A dica da etiqueta de cada agente, na linha da sessão. */
  tagTip: {
    claude: "Sessão do Claude Code, o mais completo: responde por aqui, troca modelo e esforço e entra em gatilhos e grupos",
    codex: "Sessão do Codex: aparece e responde por aqui; trocar modelo, gatilhos e grupos são só do Claude Code",
    opencode: "Sessão do OpenCode: aparece e responde por aqui (pelo plugin do Terminus); trocar modelo, gatilhos e grupos são só do Claude Code",
    agy: "Sessão do Antigravity CLI: aparece, responde e troca o modelo e o esforço por aqui",
  },
  // ── os limites dos outros agentes ──
  section: "Outros agentes",
  fresh: (ago, source) => `atualizado ${ago} · ${source}`,
  source: { codex: "última resposta do Codex", agy: "statusline do Antigravity" },
  noReading: "Nenhuma leitura ainda.",
  opencodeNote: "O OpenCode não informa limites: o custo de cada sessão dele aparece na linha dela.",
  chipTip: (label, name, pct, at) => `Limite de ${label} da conta do ${name}: ${pct}% usados${at ? ` · reinicia ${at}` : ""}`,
  windowTip: (title, pct, at) => `${title}: ${pct}% usados${at ? ` · reinicia ${at}` : ""}`,
  noBarLimits: { codex: "o Codex ainda não disse os limites", agy: "o Antigravity ainda não disse a cota", opencode: "o OpenCode não informa limites" },
  // ── a linha da sessão ──
  tokens: (n) => `${n} tok`,
  tokensTip: (n, app) => `${n} tokens nesta sessão (o ${app} não diz o custo em dólar)`,
  // ── as respostas (o cartão mostra estas frases quando algo não dá) ──
  err: {
    loading: "carregando…",
    nothing: "não há mais nada pendente nesta sessão",
    unknown: "agente desconhecido",
    outside: (app) => `esta sessão do ${app} roda fora do Terminus: responda no terminal dela`,
    typeFailed: (app) => `não consegui digitar no terminal do ${app}`,
    codexSteps: "essa resposta não dá para digitar no Codex (múltipla escolha?) — responda no terminal",
    codexDraft: "há um rascunho na caixa do Codex — apague ou envie antes",
    opencodeRequest: "essa resposta não dá para mandar ao OpenCode — responda no terminal",
    opencodeRefused: "o OpenCode não aceitou a resposta",
    opencodeSilent: "o OpenCode desta sessão não respondeu (está aberto, com o plugin do Terminus?)",
    opencodeTaken: "o OpenCode pegou o pedido e não disse se deu certo",
    agyChanged: "o pedido do Antigravity mudou na tela — confira o cartão de novo",
    agyOption: "essa opção não existe no pedido do Antigravity",
    agyKind: "essa resposta não dá para mandar ao Antigravity — responda no terminal dele",
    empty: "a resposta está vazia",
    agySettings: "não achei o arquivo settings.json do Antigravity CLI",
    agySwitch: (why) => `não consegui trocar o modelo do Antigravity: ${why}`,
    agyChangedFile: "o settings.json do Antigravity mudou enquanto eu gravava — tente de novo",
    noAnswer: "ainda não há resposta para copiar",
  },
};

const en = {
  names: { claude: "Claude", codex: "Codex", opencode: "OpenCode", agy: "Antigravity" },
  apps: { claude: "Claude Code", codex: "Codex", opencode: "OpenCode", agy: "Antigravity CLI" },
  tagTip: {
    claude: "Claude Code session, the most complete: answers from here, switches model and effort, and joins triggers and groups",
    codex: "Codex session: shows up and answers from here; model switching, triggers and groups are Claude Code only",
    opencode: "OpenCode session: shows up and answers from here (through the Terminus plugin); model switching, triggers and groups are Claude Code only",
    agy: "Antigravity CLI session: shows up, answers and switches model and effort from here",
  },
  section: "Other agents",
  fresh: (ago, source) => `updated ${ago} · ${source}`,
  source: { codex: "Codex's last reply", agy: "Antigravity statusline" },
  noReading: "No reading yet.",
  opencodeNote: "OpenCode doesn't report limits: each of its sessions shows its cost on its own line.",
  chipTip: (label, name, pct, at) => `${label} limit of the ${name} account: ${pct}% used${at ? ` · resets ${at}` : ""}`,
  windowTip: (title, pct, at) => `${title}: ${pct}% used${at ? ` · resets ${at}` : ""}`,
  noBarLimits: { codex: "Codex hasn't reported its limits yet", agy: "Antigravity hasn't reported its quota yet", opencode: "OpenCode doesn't report limits" },
  tokens: (n) => `${n} tok`,
  tokensTip: (n, app) => `${n} tokens in this session (${app} doesn't report a dollar cost)`,
  err: {
    loading: "loading…",
    nothing: "nothing is pending in this session anymore",
    unknown: "unknown agent",
    outside: (app) => `this ${app} session runs outside Terminus: answer in its terminal`,
    typeFailed: (app) => `couldn't type in the ${app} terminal`,
    codexSteps: "this answer can't be typed into Codex (multiple choice?) — answer in the terminal",
    codexDraft: "there's a draft in the Codex box — clear or send it first",
    opencodeRequest: "this answer can't be sent to OpenCode — answer in the terminal",
    opencodeRefused: "OpenCode didn't accept the answer",
    opencodeSilent: "this session's OpenCode didn't answer (is it open, with the Terminus plugin?)",
    opencodeTaken: "OpenCode took the request and didn't say whether it worked",
    agyChanged: "the Antigravity request changed on screen — check the card again",
    agyOption: "this option isn't in the Antigravity request",
    agyKind: "this answer can't be sent to Antigravity — answer in its terminal",
    empty: "the answer is empty",
    agySettings: "couldn't find the Antigravity CLI settings.json",
    agySwitch: (why) => `couldn't switch the Antigravity model: ${why}`,
    agyChangedFile: "the Antigravity settings.json changed while saving — try again",
    noAnswer: "there's no answer to copy yet",
  },
};

export const IS_EN = LANGUAGE === "en";
export const T = IS_EN ? en : pt;
