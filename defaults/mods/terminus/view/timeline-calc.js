// Terminus · a conta da "Conversa do grupo" (pacote G3), sem gpui: o que view/timeline.js desenha — as linhas (o
// `Talk` do GroupsScreen.tsx do Terminus em Electron: quem → quem, ⇄ o grupo ligado, a hora, o estado, o texto), as
// últimas 6 ou 40, a linha de aviso do correio, e o movimento (quem entra, quem fica, quem sai), para a tela nunca
// pular: a mensagem nova cresce do zero, a que sai do recorte encolhe até sumir.
import { T, IS_EN } from '../texts/relay.js';
import { fmtAgo } from '../lib/format.js';

/** As últimas que aparecem; "ver as 40 últimas" mostra até tanto (o Electron: 6 e 40). */
export const TALK_LAST = 6;
export const TALK_ALL = 40;
/** A que sai do recorte fica desenhada (encolhendo) por tanto tempo. */
export const LEAVE_MS = 400;

/** As mensagens do grupo: as que a tela de Grupos passou (`messages`), ou as do retrato (`snap.relay.byGroup`). */
export function messagesOf(data, groupId) {
  if (Array.isArray(data?.messages)) return data.messages;
  const list = data?.snap?.relay?.byGroup?.[groupId];
  return Array.isArray(list) ? list : [];
}

export const talkSlice = (messages, all) => (all ? messages.slice(-TALK_ALL) : messages.slice(-TALK_LAST));

/** A cor do estado: 'warn' (não entregue, expirou), 'ok' (entregue) ou 'muted' (na fila). */
export const toneOf = (status) => (status === 'failed' || status === 'expired' ? 'warn' : status === 'delivered' ? 'ok' : 'muted');

/** "há 3 min" (o `fmtAgo` do Electron), ou "3 min ago". */
export function ago(ms, now) {
  if (!IS_EN) return fmtAgo(ms, now);
  if (!ms) return '';
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 45) return T.now;
  const min = Math.round(s / 60);
  if (min < 60) return T.ago.min(min);
  const h = Math.floor(min / 60);
  return h < 24 ? T.ago.h(h) : T.ago.d(Math.floor(h / 24));
}

/** Uma linha da conversa, já com os textos. */
export function rowModel(m, now) {
  return {
    id: String(m.id),
    from: `@${m.from}`,
    to: `→ @${m.to}`,
    cross: m.cross ? `⇄ ${m.cross}` : null,
    when: `· ${ago(m.at, now)}`,
    status: T.status[m.status] ?? String(m.status ?? ''),
    tone: toneOf(m.status),
    error: m.error ?? null,
    text: String(m.text ?? ''),
  };
}

/** A linha de aviso embaixo da conversa (o `note` de snap.relay), ou null quando não há o que dizer. */
export function noteText(note) {
  if (!note) return null;
  if (note.kind === 'busy') return T.channelBusy;
  if (note.kind === 'read') return T.readError(note.text ?? '');
  if (note.kind === 'channel') return T.channelError(note.text ?? '');
  return null;
}

/**
 * O movimento das linhas, por grupo (o estado é da tela, no módulo dela). A cada desenho (`nextPass()` antes):
 *   rows(groupId, shown, now) → [{ m, key, phase: 'enter' | 'stay' | 'leave' }]
 *     enter  a linha apareceu agora (mensagem nova, ou entrou no recorte): desenhada com altura 0 até a medida chegar
 *     stay   já estava: com a altura medida (a transição nativa anda quando ela muda)
 *     leave  saiu do recorte: desenhada com altura 0 a partir da medida, por LEAVE_MS, e depois some
 *   measured(key, h) → true quando a tela deve se redesenhar (a medida mudou, ou a linha que cresce foi medida)
 * O primeiro desenho de um grupo não anima nada: tudo 'stay'.
 */
export function createMotion({ leaveMs = LEAVE_MS, max = 300 } = {}) {
  const groups = new Map();
  const heights = new Map();
  const growing = new Set();
  let pass = 0;
  const keyOf = (groupId, id) => `${groupId}:${id}`;

  return {
    keyOf,
    nextPass: () => ++pass,
    height: (key) => heights.get(key),
    /** O próximo desenho do grupo é como o primeiro: nada entra nem sai animado (o clique em "ver as 40" e "só as últimas"). */
    reset: (groupId) => groups.delete(groupId),
    measured(key, h) {
      const grow = growing.delete(key);
      const old = heights.get(key);
      if (!grow && old != null && Math.abs(old - h) < 0.5) return false;
      heights.delete(key); // reinsere no fim: as mais antigas saem primeiro
      heights.set(key, h);
      if (heights.size > max) heights.delete(heights.keys().next().value);
      return true;
    },
    rows(groupId, shown, now) {
      const ids = new Set(shown.map((m) => String(m.id)));
      let st = groups.get(groupId);
      if (!st) {
        st = { shown: new Map([...ids].map((id) => [id, -1])), last: new Map(), leaving: new Map() };
        groups.set(groupId, st);
        if (groups.size > 50) groups.delete(groups.keys().next().value);
      } else {
        for (const id of ids) if (!st.shown.has(id)) st.shown.set(id, pass);
        for (const id of [...st.shown.keys()]) {
          if (ids.has(id)) continue;
          st.shown.delete(id);
          const key = keyOf(groupId, id);
          growing.delete(key);
          // só encolhe o que tem altura medida (a transição precisa de onde partir)
          if (heights.has(key) && st.last.has(id)) st.leaving.set(id, { m: st.last.get(id), at: now });
        }
      }
      for (const [id, l] of [...st.leaving]) if (ids.has(id) || now - l.at > leaveMs) st.leaving.delete(id);
      st.last = new Map(shown.map((m) => [String(m.id), m]));
      const out = [];
      for (const [id, l] of st.leaving) out.push({ m: l.m, key: keyOf(groupId, id), phase: 'leave' });
      for (const m of shown) {
        const id = String(m.id);
        const key = keyOf(groupId, id);
        if (st.shown.get(id) === pass) growing.add(key);
        out.push({ m, key, phase: growing.has(key) ? 'enter' : 'stay' });
      }
      return out;
    },
  };
}
