// Terminus: a conta da tela de Grupos (o GroupsScreen.tsx do Terminus em Electron, 0.2.55), sem desenho (roda
// no Node para os testes): a lista com a busca, o estado de cada membro, o grupo aberto em linhas, o que o modo
// deixa fazer, o rascunho do editor e o AVISO EXATO que cada terminal vai receber (o `announcement` do Electron,
// sobre o grupo já normalizado como o motor o grava). A tela (groups-screen.js) só põe isto em elementos.
//
// O que se calcula a cada retrato é guardado (uma vez por retrato e por busca): o render só desenha.
//
// O grupo que chega aqui é o da parte `automation` (units/automation.js), em `snap.automation.groups`: o `view` do
// lib/automation-engine.js — com `members` (sessionId, peer, handle, agent, title, persona?, temp?), `leader` (o id da
// sessão), `view?`, `links` ({ id, groupId, mode, name, color }) e `roster` ({ sessionId, peer, handle, agent, name,
// online, state, leader }).

import { announcement, farewell, normalizeGroup, GROUP_COLORS, mention, memberAddress } from "../lib/automation.js";
import { slug } from "../lib/relay.js";
import { openOrder } from "../lib/terminal-look.js";
import { needsYou } from "./groups-calc.js";

/** A frase do aviso de ação em andamento, o rascunho e os flashes duram tanto (o `say` do Electron). */
export const FLASH_MS = 4500;
/** O grupo recém-salvo espera tanto pelo retrato que o traz. */
export const WAIT_MS = 4000;

/** Sem acento e em minúsculas. */
export const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const addr = (m) => m.peer ?? m.handle ?? "";

// ── o estado de um membro ──────────────────────────────────────────────────────────────────────────

/**
 * O estado de um membro, num selo só (a `memberStatus` do Electron): `key` pinta (off, ask, stuck, busy, idle) e
 * `label` diz (off, perm, ask, stuck, busy, idle; os textos estão em texts/groups-screen.js, `state`).
 */
export function memberStatus(online, s) {
  if (!online || !s) return { key: "off", label: "off" };
  if (s.pending || s.state === "waiting") return { key: "ask", label: s.pending?.kind === "permission" ? "perm" : "ask" };
  if (s.stuck) return { key: "stuck", label: "stuck" };
  if (s.state === "busy") return { key: "busy", label: "busy" };
  return { key: "idle", label: "idle" };
}

// ── o que o modo deixa fazer ───────────────────────────────────────────────────────────────────────

/**
 * O que a tela deixa fazer agora. `snap.automation.mode` é o do motor ('owner' | 'mirror' | 'parked' | null); `appMode`
 * é o de mode.js (o parado não roda o executor).
 *   edit      criar, editar, desfazer, ligar, persona, líder, tirar, adicionar (só o dono)
 *   announce  "Avisar de novo" (o dono e o espelho: só a quem está nas abas)
 *   view      aberto/resumido/oculto (o espelho vale só aqui)
 *   command   o comando geral (a regra por sessão é do commandBlock)
 *   organize  o Organizar (mexe só nas abas, não nos dados do Electron)
 * `note`: a frase que explica o porquê (null: o dono).
 */
export function perms(snap, appMode = null) {
  const a = snap?.automation ?? null;
  const mode = a?.mode ?? null;
  const ready = mode != null;
  return {
    mode,
    ready,
    edit: mode === "owner",
    announce: mode === "owner" || mode === "mirror",
    view: ready,
    command: mode === "owner" || mode === "mirror",
    organize: ready && appMode?.executor !== false,
    note: mode === "mirror" ? "mirror" : mode === "parked" ? "parked" : null,
  };
}

// ── a lista ────────────────────────────────────────────────────────────────────────────────────────

/** Os grupos que a busca deixa (o nome, os membros e o @ deles; o @ do começo da busca não conta). */
export function filterGroups(groups, query) {
  const q = norm(String(query ?? "").trim().replace(/^@/, ""));
  if (!q) return groups;
  return groups.filter((g) => norm([g.name, ...g.roster.map((m) => `${m.name} ${addr(m)}`)].join(" ")).includes(q));
}

const sessionById = (snap) => new Map((snap?.sessions ?? []).map((s) => [s.id, s]));

/** A linha de um grupo na lista. */
function listItem(g, byId, jobs) {
  const online = g.roster.filter((m) => m.online).length;
  const leader = g.roster.find((m) => m.leader) ?? null;
  const waiting = g.roster.filter((m) => {
    const s = byId.get(m.sessionId);
    return s && needsYou(s);
  }).length;
  const mine = new Set(g.members.map((m) => m.sessionId));
  const st = g.update?.objective ? g.update.status : null;
  return {
    id: g.id,
    group: g,
    name: g.name,
    color: g.color,
    online,
    total: g.roster.length,
    leader,
    waiting,
    jobs: jobs.filter((j) => mine.has(j.sessionId)).length,
    links: (g.links ?? []).map((l) => l.name),
    view: g.view ?? null,
    update: st === "atenção" ? "warn" : st === "parado" ? "idle" : st ? "ok" : null,
    dots: g.roster.map((m) => {
      const s = byId.get(m.sessionId) ?? null;
      const k = memberStatus(m.online, s);
      return { id: m.sessionId, key: k.key, label: k.label, name: m.name, leader: Boolean(m.leader) };
    }),
  };
}

let listMemo = { snap: null, query: null, out: null };

/**
 * A lista de grupos e as sessões sem grupo: `{ all, items, loose }` (all: os itens sem a busca; items: os que a
 * busca deixa). Guardada por retrato e por busca.
 */
export function listModel(snap, query = "") {
  if (listMemo.snap === snap && listMemo.query === query && listMemo.out) return listMemo.out;
  const groups = snap?.automation?.groups ?? [];
  const jobs = snap?.automation?.jobs ?? [];
  const byId = sessionById(snap);
  const all = groups.map((g) => listItem(g, byId, jobs));
  const keep = new Set(filterGroups(groups, query).map((g) => g.id));
  const inGroup = new Set(groups.flatMap((g) => g.members.map((m) => m.sessionId)));
  const out = {
    all,
    items: all.filter((i) => keep.has(i.id)),
    loose: (snap?.sessions ?? []).filter((s) => !inGroup.has(s.id)),
    groups,
  };
  listMemo = { snap, query, out };
  return out;
}

/** O grupo seguinte (dir 1) ou anterior (-1) entre os que a busca deixa; o mesmo se não há. */
export function stepGroup(items, currentId, dir) {
  if (!items.length) return null;
  const i = items.findIndex((x) => x.id === currentId);
  return items[Math.max(0, Math.min(items.length - 1, i < 0 ? 0 : i + dir))].id;
}

// ── o grupo aberto ─────────────────────────────────────────────────────────────────────────────────

let detailMemo = { snap: null, id: null, out: null };

/**
 * O grupo aberto: os membros em linhas (o líder primeiro, depois pelo nome), os fora do ar, a fila, as ligações.
 * Guardado por retrato e por grupo.
 */
export function detailModel(snap, groupId) {
  if (detailMemo.snap === snap && detailMemo.id === groupId && detailMemo.out) return detailMemo.out;
  const groups = snap?.automation?.groups ?? [];
  const g = groups.find((x) => x.id === groupId) ?? null;
  let out = null;
  if (g) {
    const byId = sessionById(snap);
    const leader = g.roster.find((m) => m.leader) ?? null;
    const only = g.roster.length === 1;
    const rows = openOrder(g.roster, leader?.sessionId ?? null).map((m) => {
      const member = g.members.find((x) => x.sessionId === m.sessionId) ?? null;
      const s = byId.get(m.sessionId) ?? null;
      return {
        m,
        member,
        s,
        status: memberStatus(m.online, s),
        persona: member?.persona ?? "",
        temp: Boolean(member?.temp),
        fixedPersona: Boolean(m.leader || only),
        canLead: !m.leader && !only,
        only,
        address: s?.where?.terminal ?? null,
        model: s?.model?.label ? `${s.model.label}${s.effort ? ` · ${s.effort}` : ""}` : null,
        peer: addr(m),
      };
    });
    const mine = new Set(g.members.map((m) => m.sessionId));
    const jobs = (snap?.automation?.jobs ?? []).filter((j) => mine.has(j.sessionId)).map((j) => ({
      id: j.id,
      label: j.label,
      reason: j.reason ?? null,
      who: g.roster.find((m) => m.sessionId === j.sessionId)?.name ?? null,
      electron: Boolean(j.electron),
    }));
    const links = (g.links ?? []).map((l) => {
      const other = groups.find((x) => x.id === l.groupId) ?? null;
      const lead = other?.roster.find((m) => m.leader) ?? null;
      return { link: l, lead: lead ? { name: lead.name, online: lead.online } : null };
    });
    const free = groups.filter((x) => x.id !== g.id && !(g.links ?? []).some((l) => l.groupId === x.id));
    out = {
      group: g,
      leader,
      online: g.roster.filter((m) => m.online).length,
      offline: g.roster.filter((m) => !m.online),
      rows,
      jobs,
      links,
      free: free.map((x) => ({ id: x.id, name: x.name })),
      messages: snap?.relay?.byGroup?.[g.id] ?? [],
      others: g.roster.filter((m) => !m.leader).map((m) => m.name),
    };
  }
  detailMemo = { snap, id: groupId, out };
  return out;
}

/** As sessões abertas que ainda não estão em grupo nenhum. */
export const looseSessions = (snap) => {
  const groups = snap?.automation?.groups ?? [];
  return (snap?.sessions ?? []).filter((s) => !groups.some((g) => g.members.some((m) => m.sessionId === s.id)));
};

// ── o que se grava (como o Electron grava) ─────────────────────────────────────────────────────────

/** Os membros como o `group.save` os recebe, com a persona de cada um. */
export const membersOf = (g) =>
  g.members.map((m) => ({ sessionId: m.sessionId, peer: m.peer, handle: m.handle ?? null, agent: m.agent ?? null, title: m.title, persona: m.persona ?? null, ...(m.temp ? { temp: true } : {}) }));

/** O pedido `group.save` de um grupo que já existe, com uma mudança só (`patch`). */
export const saveOf = (g, patch = {}) => ({
  id: g.id,
  name: g.name,
  color: g.color,
  members: patch.members ?? membersOf(g),
  leader: patch.leader !== undefined ? patch.leader : g.leader,
  announce: patch.announce ?? true,
  createdAt: g.createdAt,
});

/** A persona de um membro mudou: o pedido (sem reavisar o grupo todo, só a persona vai). */
export const personaSave = (g, sessionId, persona) =>
  saveOf(g, { members: membersOf(g).map((x) => (x.sessionId === sessionId ? { ...x, persona: persona || null } : x)), announce: false });

/** Tirar um membro (o líder que sai deixa o grupo sem líder). */
export const removeSave = (g, sessionId) =>
  saveOf(g, { members: membersOf(g).filter((x) => x.sessionId !== sessionId), leader: g.leader === sessionId ? null : g.leader });

/** Uma sessão aberta entra no grupo (com a persona escolhida). */
export const joinSave = (g, s, persona) =>
  saveOf(g, { members: [...membersOf(g), { sessionId: s.id, peer: s.peer ?? null, handle: s.peer ? null : slug(s.name), agent: s.agent ?? null, title: s.name, persona: persona || null }] });

// ── o editor ───────────────────────────────────────────────────────────────────────────────────────

/** O rascunho de um grupo novo (a cor é a próxima da lista) ou, com `members`, de um com essas sessões. */
export const blankDraft = (groups, members = []) => ({
  id: undefined,
  name: "",
  color: GROUP_COLORS[groups.length % GROUP_COLORS.length],
  members: [...members],
  leader: null,
  announce: true,
  createdAt: undefined,
  personas: {},
});

/** O rascunho de um grupo que já existe. */
export const draftFrom = (g) => ({
  id: g.id,
  name: g.name,
  color: g.color,
  members: g.members.map((m) => m.sessionId),
  leader: g.leader,
  announce: true,
  createdAt: g.createdAt,
  personas: Object.fromEntries(g.members.map((m) => [m.sessionId, m.persona ?? null])),
});

let rowsMemo = { snap: null, id: null, out: null };

/**
 * As sessões que o editor lista: as abertas de agora e, num grupo que já existe, os membros fora do ar; e em que
 * outro grupo cada uma já está (`other`, uma sessão fica em um grupo só). Guardada por retrato e por grupo.
 */
export function editorRows(snap, groupId) {
  if (rowsMemo.snap === snap && rowsMemo.id === groupId && rowsMemo.out) return rowsMemo.out;
  const groups = snap?.automation?.groups ?? [];
  const existing = groups.find((g) => g.id === groupId) ?? null;
  const otherOf = (id) => groups.find((g) => g.id !== groupId && g.members.some((m) => m.sessionId === id)) ?? null;
  const rows = [
    ...(snap?.sessions ?? []).map((s) => ({ sessionId: s.id, name: s.name, peer: s.peer ?? null, agent: s.agent ?? null, dir: s.dirName ?? "", state: s.state ?? "idle", online: true })),
    ...(existing?.roster.filter((m) => !m.online).map((m) => ({ sessionId: m.sessionId, name: m.name, peer: m.peer ?? null, agent: m.agent ?? null, dir: "", state: null, online: false })) ?? []),
  ].map((r) => ({ ...r, other: otherOf(r.sessionId)?.name ?? null }));
  const out = { rows, existing };
  rowsMemo = { snap, id: groupId, out };
  return out;
}

/** As sessões na ordem do editor: as do grupo primeiro, depois as livres, depois as de outro grupo. */
export function orderedRows(rows, draft) {
  const mine = new Set(draft.members);
  return [...rows].sort((a, b) => Number(mine.has(b.sessionId)) - Number(mine.has(a.sessionId)) || Number(Boolean(a.other)) - Number(Boolean(b.other)));
}

/** Marca ou desmarca uma sessão: sai o líder que saiu, e a persona dela some. */
export function toggleMember(d, id) {
  const on = d.members.includes(id);
  const members = on ? d.members.filter((m) => m !== id) : [...d.members, id];
  return { ...d, members, leader: d.leader && members.includes(d.leader) ? d.leader : null };
}

/** O endereço que a sessão terá no grupo (o `@`): o nome do Claude Code, o que já estava guardado, ou o do título. */
export const peerLabel = (r, existing) => r.peer ?? existing?.members.find((m) => m.sessionId === r.sessionId)?.handle ?? slug(r.name);

/** Os membros do rascunho como o `group.save` os recebe (o Electron: peer da sessão, senão o handle guardado ou o do nome). */
export function draftMembers(d, rows, existing) {
  return d.members.map((id) => {
    const r = rows.find((x) => x.sessionId === id);
    const keep = existing?.members.find((m) => m.sessionId === id);
    return { sessionId: id, peer: r?.peer ?? null, handle: r?.peer ? null : keep?.handle ?? slug(r?.name ?? "sessao"), agent: r?.agent ?? null, title: r?.name ?? null, persona: d.personas[id] ?? null };
  });
}

/** O pedido `group.save` do editor. */
export const draftPayload = (d, rows, existing) => ({
  id: d.id,
  name: d.name,
  color: d.color,
  members: draftMembers(d, rows, existing),
  leader: d.leader,
  announce: d.announce,
  createdAt: d.createdAt,
});

/** O editor deixa salvar: ao menos uma sessão e um nome. */
export const canSave = (d) => d.members.length >= 1 && Boolean(d.name.trim());

const rosterKey = (g) => JSON.stringify([g.name, g.leader, g.members.map((m) => m.sessionId).sort()]);

let noticeMemo = { key: null, out: null };

/**
 * O aviso EXATO que cada terminal recebe ao salvar o rascunho: o grupo é normalizado como o motor o grava
 * (`normalizeGroup`, com as sessões vivas: o nome do Claude Code, o handle sem repetir, o título), e o texto é o
 * `announcement` do Electron, sem mudar nada. Num grupo que já existe só avisa de novo quando o nome, as sessões ou o
 * líder mudaram (a regra do `group.save`), e quem sai recebe o adeus (`farewell`).
 * @returns {{ announces: Array<{ sessionId, who, leader, text }>, farewells: Array<{ sessionId, who, text }>, personas: number, off: boolean, unchanged: boolean, error: string | null }}
 */
export function noticeSample(d, snap, T, now = Date.now()) {
  const { rows, existing } = editorRows(snap, d.id);
  const key = JSON.stringify([d.id ?? null, d.name, d.color, d.members, d.leader, d.announce, d.personas, snap?.sessions?.map((s) => [s.id, s.name, s.peer]) ?? [], existing?.updatedAt ?? 0]);
  if (noticeMemo.key === key) return noticeMemo.out;
  const out = { announces: [], farewells: [], personas: 0, off: false, unchanged: false, error: null };
  if (!d.members.length) {
    noticeMemo = { key, out };
    return out;
  }
  let g = null;
  try {
    g = normalizeGroup({ ...draftPayload(d, rows, existing), name: d.name.trim() || T.fallbackName, createdAt: d.createdAt ?? 0 }, now, snap?.sessions ?? []);
  } catch (e) {
    out.error = String(e?.message ?? e);
  }
  if (g) {
    const label = (m) => mention(memberAddress(m));
    const changed = !existing || rosterKey(existing) !== rosterKey(g);
    if (!d.announce) out.off = true;
    else if (!changed) out.unchanged = true;
    else out.announces = g.members.map((m) => ({ sessionId: m.sessionId, who: label(m), leader: g.leader === m.sessionId, text: announcement(g, m.sessionId) }));
    if (existing) {
      out.farewells = existing.members
        .filter((m) => !g.members.some((x) => x.sessionId === m.sessionId))
        .map((m) => ({ sessionId: m.sessionId, who: label(m), text: farewell(existing, m.sessionId) }));
      out.personas = g.members.filter((m) => {
        const before = existing.members.find((x) => x.sessionId === m.sessionId);
        return before && (before.persona ?? null) !== (m.persona ?? null);
      }).length;
    }
  }
  noticeMemo = { key, out };
  return out;
}

// ── a conversa ─────────────────────────────────────────────────────────────────────────────────────

/** As mensagens que a conversa mostra: as 6 últimas, ou as 40 últimas. */
export const talkShown = (messages, all) => (all ? messages.slice(-40) : messages.slice(-6));
