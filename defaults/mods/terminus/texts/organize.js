// Terminus: os textos do pacote G2 (o "Organizar" das abas de um grupo), em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português.
const LANGUAGE = "__TERMINUS_LANGUAGE__";

const pt = {
  title: "Organizar as abas deste grupo",
  what: "Cada aba fica com o nome da sessão e o grupo vai para a frente do espaço, o líder primeiro, depois pelo nome. A cor e o ★ do grupo já aparecem sozinhos. Só mexe em quem está parado, sem pergunta e com a caixa vazia: nada é interrompido no meio.",
  tagRename: "renomeia",
  tagKeep: "já está",
  tagSkip: "fica",
  rename: (from, to) => `“${from}” vira “${to}”`,
  moves: (space, n) => (n === 1 ? `${space}: 1 aba muda de lugar` : `${space}: ${n} abas mudam de lugar`),
  inPlace: (space) => `${space}: na ordem certa`,
  orderKept: (space, why) => `${space}: a ordem fica (${why})`,
  go: (n) => (n > 0 ? `Organizar (${n})` : "Organizar"),
  nothing: "Nada a organizar agora.",
  cancel: "Cancelar",
  busy: "Organizando…",
  loading: "Lendo as abas…",
  done: (renamed, moved) => {
    const parts = [renamed ? (renamed === 1 ? "1 aba renomeada" : `${renamed} abas renomeadas`) : "", moved ? (moved === 1 ? "1 movimento" : `${moved} movimentos`) : ""].filter(Boolean);
    return parts.length ? `Pronto: ${parts.join(" · ")}.` : "Nada a organizar agora.";
  },
  why: {
    closed: "sessão fechada",
    outside: "roda fora das abas do Terminus",
    notab: "sem aba à vista",
    multi: "a aba tem mais de um terminal",
    busy: "trabalhando",
    waiting: "esperando você",
    draft: "com texto na caixa",
    noscreen: "não li a tela dela",
  },
  errors: {
    "group-gone": "o grupo não existe mais",
    "no-groups": "ainda não li os grupos",
    "not-ready": "o Terminus ainda está começando; tente de novo",
  },
};

const en = {
  title: "Organize this group's tabs",
  what: "Each tab takes its session's name, and the group moves to the front of the space, the leader first, then by name. The group's color and ★ already show on their own. It only touches sessions that are idle, with no open question and an empty prompt box: nothing is interrupted halfway.",
  tagRename: "renames",
  tagKeep: "already",
  tagSkip: "stays",
  rename: (from, to) => `“${from}” becomes “${to}”`,
  moves: (space, n) => (n === 1 ? `${space}: 1 tab moves` : `${space}: ${n} tabs move`),
  inPlace: (space) => `${space}: already in order`,
  orderKept: (space, why) => `${space}: the order stays (${why})`,
  go: (n) => (n > 0 ? `Organize (${n})` : "Organize"),
  nothing: "Nothing to organize right now.",
  cancel: "Cancel",
  busy: "Organizing…",
  loading: "Reading the tabs…",
  done: (renamed, moved) => {
    const parts = [renamed ? (renamed === 1 ? "1 tab renamed" : `${renamed} tabs renamed`) : "", moved ? (moved === 1 ? "1 move" : `${moved} moves`) : ""].filter(Boolean);
    return parts.length ? `Done: ${parts.join(" · ")}.` : "Nothing to organize right now.";
  },
  why: {
    closed: "session closed",
    outside: "runs outside Terminus's tabs",
    notab: "no tab in view",
    multi: "the tab has more than one terminal",
    busy: "working",
    waiting: "waiting for you",
    draft: "text in the box",
    noscreen: "couldn't read its screen",
  },
  errors: {
    "group-gone": "the group no longer exists",
    "no-groups": "the groups haven't been read yet",
    "not-ready": "Terminus is still starting; try again",
  },
};

export const IS_EN = LANGUAGE === "en";
export const T = IS_EN ? en : pt;
