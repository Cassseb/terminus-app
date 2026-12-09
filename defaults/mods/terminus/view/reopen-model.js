// Terminus: o que a tela de reabrir mostra e pede, sem desenhar nada (pacote G6). Roda no Node para o
// teste (terminus-tests/reopen-unit.test.mjs), como o card-answer.js faz com o cartão. A tela
// (view/reopen.js) só põe isto em elementos.
//
// O que entra (os dados de uma tela, 3.9 do desenho, e o estado do serviço):
//   member  uma linha do grupo como a do Groups.tsx: { sessionId, name, agent, online, leader, peer }
//           (um membro fora do ar ganha o botão "Reabrir")
//   group   { id, name, roster: [member…] } (o botão "Reabrir todas (N)" do cabeçalho)
//   mode    o modo do app (mode.js): o parado não abre nada
//   state   svc.reopen.state() (units/reopen-core.js): { items, batches }
//
// O que sai: null (nada a mostrar) ou
//   { kind: 'member' | 'group', id, label, tip, busy, disabled, why, status: { text, bad, ok } | null,
//     request: { op, payload } }

import { T } from '../texts/reopen.js';

/** As fases em que o trabalho ainda anda. */
const ACTIVE = new Set(['queued', 'opening', 'starting', 'ready', 'back']);
/** Os agentes que sabem retomar uma sessão (o Antigravity e o OpenCode, não). */
const RESUMABLE = new Set(['claude', 'codex']);

const answeredText = (item) => (item.answered ?? []).map((k) => T.answered[k] ?? k).join(', ');

/** A frase do que uma sessão está fazendo, ou o que deu errado. */
export function itemStatus(item) {
  if (!item) return null;
  switch (item.phase) {
    case 'failed':
      return { text: T.phase.failed(item.error ?? '?'), bad: true, ok: false };
    case 'done':
      return { text: item.answered?.length ? T.phase.doneAnswered(answeredText(item)) : T.phase.done, bad: false, ok: true };
    case 'starting':
      return { text: item.answered?.length ? T.phase.startingAnswered(answeredText(item)) : T.phase.starting, bad: false, ok: false };
    default:
      return { text: T.phase[item.phase] ?? '', bad: false, ok: false };
  }
}

/** O botão desligado e por quê (o modo parado do mode.js: nada roda). */
const blocked = (mode) => (mode && mode.executor === false ? T.err.parked : null);

/** A linha de um membro fora do ar. */
function memberModel(member, state, mode) {
  if (!member || member.online) return null;
  const item = (state?.items ?? []).find((i) => i.sessionId === member.sessionId) ?? null;
  const busy = Boolean(item && ACTIVE.has(item.phase));
  const agent = member.agent ?? 'claude';
  const unsupported = RESUMABLE.has(agent) ? null : T.err.unsupported(agent);
  const why = unsupported ?? blocked(mode);
  const status = itemStatus(item) ?? { text: T.offline, bad: false, ok: false, idle: true };
  return {
    kind: 'member',
    id: member.sessionId,
    label: busy ? T.reopening : item?.phase === 'failed' ? T.retry : T.reopen,
    tip: why ?? T.reopenTip,
    busy,
    disabled: Boolean(why),
    why,
    status,
    request: { op: 'reopen', payload: { sessionId: member.sessionId, groupId: null, name: member.name ?? null, agent: member.agent ?? null } },
  };
}

/** O cabeçalho do grupo: "Reabrir todas (N)" / "Reabrir as fechadas (N)", e o andamento. */
function groupModel(group, state, mode) {
  const roster = group?.roster ?? [];
  const offline = roster.filter((m) => !m.online && RESUMABLE.has(m.agent ?? 'claude'));
  // o que o serviço está fazendo por este grupo (um membro que já subiu deixa de estar "fora do ar", e ainda conta)
  const mine = (state?.items ?? []).filter((i) => i.groupId === group.id || roster.some((m) => m.sessionId === i.sessionId));
  const live = mine.filter((i) => ACTIVE.has(i.phase));
  const busy = live.length > 0;
  if (!offline.length && !busy) return null;
  const why = blocked(mode);
  const total = busy ? live.length : offline.length;
  // quantas já abriram a aba
  const opened = live.filter((i) => i.phase !== 'queued' && i.phase !== 'opening').length;
  let status = null;
  if (busy) {
    const next = live.find((i) => i.phase === 'queued' || i.phase === 'opening');
    status = next ? { text: T.progress(live.indexOf(next) + 1, live.length, next.name), bad: false, ok: false } : { text: T.phase.starting, bad: false, ok: false };
  } else {
    // o resultado do último lote, enquanto o estado o guarda
    const last = mine.reduce((m, i) => (!m || i.at > m.at ? i : m), null);
    const recent = last ? mine.filter((i) => i.batch === last.batch) : [];
    const failed = recent.filter((i) => i.phase === 'failed');
    if (recent.length && recent.every((i) => i.phase === 'failed' || i.phase === 'done')) {
      status = {
        text: failed.length ? `${T.allDone(recent.length, failed.length)}: ${failed[0].name}, ${failed[0].error}` : T.allDone(recent.length, 0),
        bad: failed.length > 0,
        ok: failed.length === 0,
      };
    }
  }
  const everyone = offline.length === roster.length;
  return {
    kind: 'group',
    id: group.id ?? 'group',
    label: busy ? T.reopenAllBusy(Math.min(opened + 1, total), total) : everyone ? T.reopenAll(offline.length) : T.reopenClosed(offline.length),
    tip: why ?? T.reopenAllTip,
    busy,
    disabled: Boolean(why),
    why,
    status,
    request: {
      op: 'reopen.all',
      payload: { groupId: group.id ?? null, members: offline.map((m) => ({ sessionId: m.sessionId, name: m.name ?? null, agent: m.agent ?? null })) },
    },
  };
}

/**
 * @param {{ member?: object | null, group?: object | null, mode?: object | null, state?: object | null }} o
 */
export function reopenModel({ member = null, group = null, mode = null, state = null } = {}) {
  if (member) {
    const m = memberModel(member, state, mode);
    if (m && group?.id) m.request.payload.groupId = group.id;
    return m;
  }
  return group ? groupModel(group, state, mode) : null;
}
