// Terminus · a tela `leader-requests` (pacote G5): os pedidos de terminal do líder do grupo (o LeaderRequests.tsx do
// Terminus em Electron, com o `.lreq` do styles.css dele): ★ "@líder pede" e o pedido, o motivo, "ver a tarefa"
// (que abre deslizando), "fecha ao terminar" no temporário, Recusar e Abrir. Só abre com o "Abrir" do dono — a
// autonomia "com o meu clique". E a linha "Levar ao líder" do cartão de um membro (o LeaderDecides do
// PendingCard.tsx, o `.pcard-held.pcard-leader`), que o view/card.js desenha.
//
// Toda tela é uma função pura (t, dados, ações, { compact, width }): dados = { snap, mode, … } (os pedidos vêm em
// `snap.leaderRequests`, da parte `leader`); ações = { request(op, payload) } — sem ela (o painel de hoje), o pedido
// vai direto ao serviço único. Opção `groupId`: só os pedidos daquele grupo (a caixa do grupo no painel).
// No espelho os pedidos do Electron aparecem sem os botões: quem decide é ele.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { toLeaderOf } from "../units/leader-core.js";
import { T } from "../texts/members.js";
import { alpha, ink, tones, button, textLink, linesFor, requestOf, sendFrom, FADE, SLIDE } from "./members-ui.js";

export { requestOf, sendFrom };

// O estado de cada pedido na tela (o `useState` do LeaderRequest): a tarefa aberta, enviando, o erro.
const states = new Map();
const stateOf = (id) => states.get(id) ?? states.set(id, { open: false, busy: false, err: null }).get(id);

/** A altura da tarefa aberta: as linhas dela na largura da caixa, até 140 (o `max-height` do Electron; rola). */
const taskHeight = (text, width) => Math.min(140, Math.ceil(linesFor(text, (width ?? 300) - 36, 6.2) * 17) + 12);

function request(t, r, { editable, send, width }) {
  const c = tones(t);
  const st = stateOf(r.id);
  const opening = r.status === "opening" || st.busy;
  const id = (x) => `lreq-${r.id}${x ? `-${x}` : ""}`;
  return v_flex().id(id()).gap(4).px(10).py(8).rounded(11).bg(alpha(c.gold, 0.07)).border_1().border_color(alpha(c.gold, 0.3))
    // ★ "@líder pede" e o pedido
    .child(h_flex().gap(6).items_center().flex_wrap().text_size(12).text_color(c.gold)
      .child(div().text_size(11).child("★"))
      .child(div().text_size(11).text_color(c.muted).child(T.asks(r.from)))
      .child(div().min_w(0).font_semibold().text_color(c.text).child(r.summary)))
    .child(div().text_size(11.5).line_height("17px").text_color(c.text2).child(r.reason))
    // a tarefa: sempre no lugar, abre e fecha deslizando (a altura e a opacidade, no GPUI)
    .child(div().id(id("task")).h(st.open ? taskHeight(r.task, width) : 0).opacity(st.open ? 1 : 0).overflow_hidden().rounded(8).bg(ink(t, 0.04))
      .transition("height", SLIDE).transition("opacity", FADE)
      .child(div().id(id("task-scroll")).size_full().overflow_y_scrollbar().px(8).py(6).text_size(11.5).line_height("17px").text_color(c.text2).child(r.task)))
    .child(h_flex().gap(6).items_center().flex_wrap().mt(2)
      .child(textLink(t, id("more"), st.open ? T.hideTask : T.showTask, (cx) => {
        st.open = !st.open;
        cx.notify();
      }))
      .when(r.temp, (e) => e.child(div().id(id("temp")).text_size(10.5).text_color(c.amber).tooltip(T.closesWhenDoneTip).child(T.closesWhenDone)))
      .child(div().flex_1())
      .children(editable
        ? [
            button(t, id("drop"), T.refuse, (cx) => sendFrom(cx, st, () => send("drop", r.id)), { kind: "quiet", disabled: opening }),
            button(t, id("do"), opening ? T.accepting : T.accept, (cx) => sendFrom(cx, st, () => send("do", r.id)), { kind: "gold", disabled: opening, tip: T.acceptTip, minW: 72 }),
          ]
        : [div().text_size(10.5).text_color(c.muted).child(T.mirrorDecide)]))
    .when(Boolean(st.err), (e) => e.child(div().text_size(11).text_color(c.red).child(st.err)));
}

/**
 * Os pedidos de terminal dos líderes, esperando o clique (o `.lreq-list`). `opts.groupId`: só os de um grupo.
 * @returns o elemento, ou null quando não há pedido.
 */
export function leaderRequests(t, data, actions, opts = {}) {
  const all = data?.snap?.leaderRequests ?? [];
  const list = opts.groupId ? all.filter((r) => r.groupId === opts.groupId) : all;
  for (const id of [...states.keys()]) if (!all.some((r) => r.id === id)) states.delete(id);
  if (!list.length) return null;
  const req = requestOf(actions);
  const editable = data?.mode?.editable === true;
  const send = (op, id) => req("leader.request", { op, id });
  return v_flex().id(`lreq-list${opts.groupId ? `-${opts.groupId}` : ""}`).gap(6).my(4).mr(8)
    .children(list.map((r) => request(t, r, { editable, send, width: opts.width })));
}

// ── "Levar ao líder" (o LeaderDecides do cartão) ──────────────────────────────────────────────────
const asks = new Map(); // `${sessionId}|${key}` → { busy, done, err }

/**
 * A linha do cartão de um membro: "membro do grupo X: quem decide é o líder, Fulano [Levar ao líder]" (o
 * `.pcard-held.pcard-leader`: em âmbar, o nome em negrito, o `.pbtn.small`). null fora de grupo, para o líder, sem
 * líder no ar, ou numa permissão. A mensagem vai ao líder pela fila (o pedido 'leader.ask').
 */
export function toLeaderLine(t, s, snap, actions) {
  const p = s?.pending;
  if (!p || p.kind === "permission") return null;
  const hit = toLeaderOf(snap, s);
  if (!hit) return null;
  const c = tones(t);
  const key = `${s.id}|${p.key ?? ""}`;
  for (const k of [...asks.keys()]) if (k.startsWith(`${s.id}|`) && k !== key) asks.delete(k);
  const st = asks.get(key) ?? asks.set(key, { busy: false, done: false, err: null }).get(key);
  const req = requestOf(actions);
  const label = st.busy ? T.toLeader : st.done ? T.toLeaderDone : st.err ? T.toLeaderAgain : T.toLeader;
  return h_flex().id(`toleader-${s.id}`).gap(6).items_center().flex_wrap().text_size(11).text_color(c.amber).tooltip(T.memberOfTip)
    .child(div().child(T.memberOf(hit.g.name)))
    .child(div().font_semibold().child(hit.leader.name ?? ""))
    .child(button(t, `toleader-go-${s.id}`, label, (cx) => sendFrom(cx, st, () => req("leader.ask", { sessionId: s.id }), (r) => {
      st.done = Boolean(r?.ok);
    }), { kind: "small", disabled: st.busy || st.done, minW: 104 }));
}
