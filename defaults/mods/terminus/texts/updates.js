// Terminus: os textos do pacote S3 (o resumo dos grupos: as Atualizações), em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português. As frases em
// português são as do UpdateBlock do Groups.tsx do Terminus em Electron (0.2.56); as do espelho e do parado são nossas
// (o Electron não tem esses estados).
const LANGUAGE = "__TERMINUS_LANGUAGE__";

const two = (n) => String(n).padStart(2, "0");

const pt = {
  decimal: ",",
  models: { haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" },

  // ── o cartão (Groups.tsx: UpdateBlock) ──
  title: "Atualização",
  status: { "no rumo": "No rumo", atenção: "Atenção", parado: "Parado" },
  working: "lendo o grupo…",
  none: "ainda nenhuma",
  ago: (min) => (min < 1 ? "agora" : min < 60 ? `há ${min} min` : `há ${Math.round(min / 60)} h`),
  auto: (min, notify) => `sozinha a cada ${min} min${notify ? ", com aviso" : ""}`,
  manual: "só no botão",
  run: "Atualizar",
  running: "Lendo…",
  runTip: "Pedir agora ao Maestro o objetivo, o status e o próximo passo de cada terminal",
  gearTip: "Como este grupo se atualiza",
  rule: {
    auto: "Atualizar sozinho",
    notify: "Avisar quando chegar uma nova",
    general: (on, min) => `o geral: ${on ? `sim, a cada ${min} min` : "não"}`,
    generalNotify: (on) => `o geral: ${on ? "sim" : "não"}`,
    inherit: "Como o geral",
    yes: "Sim",
    no: "Não",
    manual: "Só no botão",
    note: "O geral (o intervalo e o aviso) fica na aba Maestro, em Atualizações.",
  },
  byTerminal: (n) => `Por terminal (${n})`,
  rows: { now: "Agora", next: "Depois", block: "Trava" },
  meta: (time, model, usd) => `${time}${model ? ` · ${model}` : ""}${usd ? ` · US$ ${usd}` : ""}`,
  leaderTip: "líder do grupo",

  // ── o espelho e o parado: o Maestro daqui não roda (decisão D7) ──
  mirror: "Com o Terminus (Electron) aberto, a atualização do Maestro é a dele: veja no cartão do grupo por lá. Aqui o Maestro fica desligado para não haver dois gastando.",
  mirrorRule: (auto, min, notify) => (auto ? `Lá, ela roda sozinha a cada ${min} min${notify ? ", com aviso" : ""}.` : "Lá, ela só roda no botão."),
  parked: "O Terminus (Electron) está fechado e este ainda não assumiu os grupos: nada se atualiza agora.",
  loading: "carregando…",

  // ── os erros que o cartão mostra ──
  err: {
    gone: "o grupo não existe mais",
    running: "já está atualizando",
    noneOpen: "nenhuma sessão deste grupo está aberta",
    badFormat: "a resposta veio fora do formato",
    badFormatAgain: "a resposta veio fora do formato — peça de novo",
    noMaestro: "o Maestro ainda não carregou",
    mirrorConfig: "os ajustes da atualização são do Terminus (Electron) enquanto ele estiver aberto",
    badRule: "ajuste que não existe",
    lost: "a cópia do Terminus que pedia fechou no meio: peça de novo",
    notWritable: "este Terminus ainda não carregou os ajustes do Maestro",
  },

  // ── o aviso (o evento 'auto' do Electron) ──
  noticeTitle: (name) => `Atualização · ${name}`,
  // o `${status} — ${objetivo}. ${resumo}` do Electron (o status como o modelo o escreveu: no rumo, atenção, parado)
  noticeBody: (status, objective, summary) => `${status} — ${objective}${summary ? `. ${summary}` : ""}`,
};

const en = {
  decimal: ".",
  models: { haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" },

  title: "Update",
  status: { "no rumo": "On track", atenção: "Attention", parado: "Stopped" },
  working: "reading the group…",
  none: "none yet",
  ago: (min) => (min < 1 ? "now" : min < 60 ? `${min} min ago` : `${Math.round(min / 60)} h ago`),
  auto: (min, notify) => `on its own every ${min} min${notify ? ", with a notice" : ""}`,
  manual: "button only",
  run: "Update",
  running: "Reading…",
  runTip: "Ask the Maestro now for the goal, the status and the next step of each terminal",
  gearTip: "How this group updates",
  rule: {
    auto: "Update on its own",
    notify: "Notify when a new one arrives",
    general: (on, min) => `the general one: ${on ? `yes, every ${min} min` : "no"}`,
    generalNotify: (on) => `the general one: ${on ? "yes" : "no"}`,
    inherit: "Like the general",
    yes: "Yes",
    no: "No",
    manual: "Button only",
    note: "The general one (the interval and the notice) is in the Maestro tab, under Updates.",
  },
  byTerminal: (n) => `Per terminal (${n})`,
  rows: { now: "Now", next: "Next", block: "Blocked" },
  meta: (time, model, usd) => `${time}${model ? ` · ${model}` : ""}${usd ? ` · US$ ${usd}` : ""}`,
  leaderTip: "group leader",

  mirror: "With Terminus (Electron) open, the Maestro update is its own: see it on the group's card there. Here the Maestro stays off so two are never spending.",
  mirrorRule: (auto, min, notify) => (auto ? `There, it runs on its own every ${min} min${notify ? ", with a notice" : ""}.` : "There, it only runs on the button."),
  parked: "Terminus (Electron) is closed and this one hasn't taken over the groups yet: nothing updates now.",
  loading: "loading…",

  err: {
    gone: "the group no longer exists",
    running: "already updating",
    noneOpen: "no session of this group is open",
    badFormat: "the answer came in the wrong format",
    badFormatAgain: "the answer came in the wrong format — ask again",
    noMaestro: "the Maestro hasn't loaded yet",
    mirrorConfig: "the update settings belong to Terminus (Electron) while it is open",
    badRule: "no such setting",
    lost: "the Terminus copy that was asking closed midway: ask again",
    notWritable: "this Terminus hasn't loaded the Maestro settings yet",
  },

  noticeTitle: (name) => `Update · ${name}`,
  noticeBody: (status, objective, summary) => `${status} — ${objective}${summary ? `. ${summary}` : ""}`,
};

export const IS_EN = LANGUAGE === "en";
export const T = IS_EN ? en : pt;
/** As duas línguas, para os testes. */
export const byLanguage = { pt, en };
/** "15:04" (o `toLocaleTimeString('pt-BR', { hour, minute })` do Electron; o QuickJS não tem Intl). */
export const hhmm = (ms) => {
  const d = new Date(ms);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};
