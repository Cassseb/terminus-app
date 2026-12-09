// Terminus: a conta das caixas dos grupos no painel, sem desenho (roda no Node para os testes): as
// sessões juntas por grupo, o que a busca, o "resumido" e o "oculto" mostram, a cor do grupo no tema,
// o cabeçalho e por que o comando geral não vai agora. `groupSections` e `panelSections` são as do
// Groups.tsx do Terminus em Electron (0.2.56), do TypeScript para JavaScript, com a mesma lógica.
//
// O grupo que chega aqui é o da parte `automation` (units/automation.js), em `snap.automation.groups`:
// o do lib/automation-engine.js (`view`), com `members`, `leader`, `color`, `view`, `links` e
// `roster` ({ sessionId, peer, handle, agent, name, online, state, leader }).

import { GROUP_TERMINAL_COLOR } from "../lib/terminal-look.js";

/**
 * As sessões do painel juntas por grupo: cada grupo com as suas (o líder primeiro), e depois as sem
 * grupo. Sem grupo nenhum, é a lista de sempre.
 * @returns {Array<{ group: any | null, sessions: any[], offline: any[] }>}
 */
export function groupSections(sessions, groups) {
  if (!groups.length) return [{ group: null, sessions, offline: [] }];
  const taken = new Set();
  const out = [];
  for (const g of groups) {
    const mine = sessions.filter((s) => g.members.some((m) => m.sessionId === s.id));
    mine.sort((a, b) => Number(b.id === g.leader) - Number(a.id === g.leader));
    for (const s of mine) taken.add(s.id);
    out.push({ group: g, sessions: mine, offline: g.roster.filter((m) => !m.online) });
  }
  const rest = sessions.filter((s) => !taken.has(s.id));
  if (rest.length) out.push({ group: null, sessions: rest, offline: [] });
  return out;
}

/** O jeito de cada grupo no painel: aberto, resumido ou oculto. */
export const PANEL_VIEWS = ["open", "compact", "hidden"];

const fold = (t) => String(t).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const needsYou = (s) => !!s.pending || s.state === "waiting";

/**
 * O que o painel mostra. Sem busca: os ocultos saem (e vão para o rodapé), os resumidos mostram só
 * quem espera você. Com busca: o grupo cujo nome bate aparece inteiro; senão, só as sessões que
 * batem — os ocultos entram também, marcados.
 */
export function panelSections(sections, query) {
  const q = fold(String(query ?? "").trim());
  const shown = [];
  const hidden = [];
  const hit = (...xs) => fold(xs.filter(Boolean).join(" ")).includes(q);
  for (const sec of sections) {
    const view = sec.group?.view ?? "open";
    if (!q) {
      if (sec.group && view === "hidden") hidden.push({ group: sec.group, waiting: sec.sessions.filter(needsYou).length });
      else if (sec.group && view === "compact") shown.push({ ...sec, sessions: sec.sessions.filter(needsYou), offline: [], compact: true, hiddenMatch: false });
      else shown.push({ ...sec, compact: false, hiddenMatch: false });
      continue;
    }
    const whole = !!sec.group && hit(sec.group.name, ...(sec.group.links ?? []).map((l) => l.name));
    const sessions = whole ? sec.sessions : sec.sessions.filter((s) => hit(s.name, s.peer, s.dirName, s.group?.persona));
    const offline = whole ? sec.offline : sec.offline.filter((m) => hit(m.name, m.peer, m.handle));
    if (whole || sessions.length || offline.length) shown.push({ ...sec, sessions, offline, compact: false, hiddenMatch: view === "hidden" });
  }
  return { shown, hidden };
}

/** "terminal.ansiCyan" → 6: a cor de terminal do editor (terminal-look.js) no índice ANSI do tema. */
const ANSI_INDEX = { Black: 0, Red: 1, Green: 2, Yellow: 3, Blue: 4, Magenta: 5, Cyan: 6, White: 7 };

/**
 * A cor do grupo no tema (3.7: as cores saem do tema, pelo GROUP_TERMINAL_COLOR do terminal-look):
 * teal → ansi6, violet → ansi5, amber → ansi3, pink → ansi1, blue → ansi4, lime → ansi2.
 * Devolve o nome da cor do tema ("ansi6"), ou null para uma cor desconhecida.
 */
export function groupColorKey(color) {
  const m = /^terminal\.ansi([A-Za-z]+)$/.exec(GROUP_TERMINAL_COLOR[color] ?? "");
  const i = m ? ANSI_INDEX[m[1]] : undefined;
  return i == null ? null : `ansi${i}`;
}

/** A cor do grupo em `t` (theme()); sem ela, o realce do tema. */
export const groupColor = (t, color) => t[groupColorKey(color)] ?? t.accent;

/** O cabeçalho do grupo: quantos no ar, o líder, e (resumido) quantos esperam e trabalham. */
export function headerFacts(g, liveSessions = []) {
  const leader = g.roster.find((m) => m.leader) ?? null;
  const online = g.roster.filter((m) => m.online).length;
  return {
    leader,
    online,
    total: g.roster.length,
    allOnline: online === g.roster.length,
    waiting: liveSessions.filter(needsYou).length,
    busy: liveSessions.filter((s) => s.state === "busy").length,
  };
}

/**
 * Por que o comando geral não vai agora (null: vai). `mode` é o de `snap.automation.mode`:
 * 'owner' (este Terminus manda), 'mirror' (só nas sessões das abas dele), 'parked' (nada roda).
 * @returns {null | { why: 'noLeader' | 'leaderOffline' | 'outside' | 'parked' | 'loading', name?: string }}
 */
export function commandBlock(g, { mode, sessions = [] } = {}) {
  if (!mode) return { why: "loading" };
  const leader = g.roster.find((m) => m.leader) ?? null;
  if (!leader) return { why: "noLeader" };
  if (!leader.online) return { why: "leaderOffline", name: leader.name };
  if (mode === "parked") return { why: "parked" };
  if (mode === "mirror") {
    const s = sessions.find((x) => x.id === leader.sessionId);
    if (!s?.where?.terminal) return { why: "outside", name: leader.name };
  }
  return null;
}

/** A frase do bloqueio, com os textos da língua (texts/groups.js). */
export function commandWhyText(G, block) {
  if (!block) return null;
  const w = G.commandWhy[block.why];
  return typeof w === "function" ? w(block.name ?? "") : w ?? null;
}

/** O "na fila: …" da linha da sessão (o queue-chip do Panel.tsx): { text, why, tip } ou null. */
export function queueChip(G, queue) {
  if (!Array.isArray(queue) || !queue.length) return null;
  return {
    text: queue.length === 1 ? G.queueOne(queue[0].label) : G.queueMany(queue.length),
    why: queue[0].reason ?? null,
    tip: queue.map((q) => `${q.label}${q.reason ? ` — ${q.reason}` : ""}`).join("\n"),
  };
}

/** "Resumir todos" ou "Abrir todos": o que o botão faz agora, e com quais grupos. */
export function foldAll(groups) {
  const visible = groups.filter((g) => g.view !== "hidden");
  const anyOpen = visible.some((g) => g.view !== "compact");
  return { ids: visible.map((g) => g.id), view: anyOpen ? "compact" : "open", anyOpen, any: visible.length > 0 };
}
