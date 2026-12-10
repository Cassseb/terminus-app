// Terminus · a peça `takeover-card` (pacote S9): o cartão "Aposentar o Terminus (Electron)" da aba Instalação — o que a
// parte takeover (units/takeover-core.js) diz em `snap.takeover`: o Electron aberto ou fechado (pela lista dos
// processos), as conferências antes da troca, o botão com a confirmação, os passos da troca e da volta, e, aposentado,
// "Devolver ao Electron…" (também com a confirmação). Numa prova com pasta própria, nada (null).
//
// Peça pura (3.9): `takeoverCard(t, takeover, ações, { now })`.
//   takeover  o `snap.takeover`
//   ações     { request(op, payload) }: 'takeover.check', 'takeover.retire' { confirm: true }, 'takeover.restore' { confirm: true }
//
// Movimento nativo, sem timer: o cartão e a confirmação aparecem suaves (fadeIn); as linhas dos passos nascem na altura
// delas; o que está andando gira (o ícone de conferir).
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { currentService } from "../service.js";
import { T, IS_EN } from "../texts/takeover.js";
import { palette, ago } from "./parts.js";
import { alpha, fadeIn, button, card } from "./triggers-ui.js";

const ICON = {
  check: "mods/terminus/icons/check-12.svg",
  alert: "mods/terminus/icons/alert-12.svg",
  refresh: "mods/terminus/icons/refresh.svg",
};

// ── o estado da peça ─────────────────────────────────────────────────────────────────────────────
const ui = { confirm: null, acting: false, error: null };

/** O estado de volta ao começo (os testes). */
export function resetTakeoverCard() {
  Object.assign(ui, { confirm: null, acting: false, error: null });
}

function requestOf(actions) {
  if (typeof actions?.request === "function") return actions.request;
  return (op, payload) => {
    const svc = currentService();
    return svc ? svc.request(op, payload) : Promise.resolve({ error: T.err.loading });
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n) => String(n).padStart(2, "0");

/** A data e a hora de um ISO ("10/12, 17:30"; em inglês "Dec 10, 17:30"). */
export function whenText(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "";
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`;
  return IS_EN ? `${MONTHS[d.getMonth()]} ${d.getDate()}, ${hm}` : `${two(d.getDate())}/${two(d.getMonth() + 1)}, ${hm}`;
}

/** A frase do começo do cartão, pela fase. */
export function leadOf(tk, now = Date.now()) {
  switch (tk?.phase) {
    case "open":
      return T.lead.open(tk.electron?.count ?? 0);
    case "ready":
      return T.lead.ready;
    case "blocked":
      return T.lead.blocked;
    case "retired":
      return T.lead.retired(whenText(tk.retiredAt));
    case "back":
      return tk.back?.at ? T.lead.back(ago(tk.back.at, now)) : T.lead.waiting;
    case "working":
      return null;
    default:
      return T.lead.loading;
  }
}

const toneOf = (c, state) => (state === "block" || state === "fail" ? c.high : state === "warn" ? c.mid : state === "ok" ? c.green : state === "running" ? c.sonnet : c.faint);

function mark(c, state) {
  const sc = toneOf(c, state);
  const box = div().flex_none().size(16).mt(1).rounded_full().flex().items_center().justify_center().bg(alpha(sc, 0.15)).text_color(sc);
  if (state === "running") return box.child(svg(ICON.refresh).size(10).spin(900));
  if (state === "todo" || state === "info" || state === "skip") return box.text_size(10).child("–");
  return box.child(svg(state === "ok" ? ICON.check : ICON.alert).size(10));
}

function row(t, c, id, state, title, detail) {
  return h_flex().id(id).items_start().gap(8).py(4).min_w(0)
    .child(mark(c, state))
    .child(v_flex().flex_1().min_w(0)
      .child(div().text_size(12).font_semibold().text_color(c.text).child(title))
      .when(Boolean(detail), (e) => e.child(div().mt(1).text_size(11.5).text_color(c.muted).child(String(detail)))));
}

function preList(t, c, pre) {
  return v_flex().id("takeover-pre").gap(2).mt(8)
    .child(div().text_size(11).font_bold().text_color(c.faint).child(T.pre.title))
    .children(pre.items.map((x) => row(t, c, `takeover-pre-${x.id}`, x.state, T.pre[x.id]?.title ?? x.id, x.detail)));
}

function stepList(t, c, id, steps) {
  return v_flex().id(id).gap(2).mt(8).children(steps.map((x) => row(t, c, `${id}-${x.id}`, x.state, T.steps[x.id] ?? x.id, x.detail)));
}

function confirmBox(t, c, kind, onYes, onNo) {
  const tone = kind === "restore" ? c.mid : t.accent;
  return fadeIn(
    v_flex().id(`takeover-confirm-${kind}`).gap(8).mt(10).px(12).py(10).rounded(10).bg(alpha(tone, 0.08)).border_1().border_color(alpha(tone, 0.3))
      .child(div().text_size(12).text_color(c.text).child(kind === "restore" ? T.confirm.restore : T.confirm.retire))
      .child(h_flex().gap(8).flex_wrap()
        .child(button(t, `takeover-yes-${kind}`, kind === "restore" ? T.buttons.restoreNow : T.buttons.retireNow, onYes, { primary: true, disabled: ui.acting }))
        .child(button(t, `takeover-no-${kind}`, T.buttons.cancel, onNo, { disabled: ui.acting }))),
    `takeover-confirm-${kind}`,
  );
}

/**
 * @param {any} t  theme()
 * @param {any} tk o `snap.takeover`
 * @param {{ request?: (op: string, payload?: any) => Promise<any> }} actions
 * @param {{ now?: number }} [opts]
 */
export function takeoverCard(t, tk, actions, opts = {}) {
  if (!tk || tk.phase === "hidden") return null;
  const c = palette(t);
  const now = Number(opts.now) || Date.now();
  const request = requestOf(actions);
  const send = (op, payload) => (cx) => {
    if (ui.acting) return;
    ui.acting = true;
    ui.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try {
        r = await request(op, payload);
      } catch (e) {
        r = { error: String(e?.message ?? e) };
      }
      ui.acting = false;
      if (r?.error) ui.error = r.error;
      else ui.confirm = null;
      cx.notify();
    });
  };
  const ask = (kind) => (cx) => {
    ui.confirm = kind;
    ui.error = null;
    cx.notify();
  };
  const cancel = (cx) => {
    ui.confirm = null;
    cx.notify();
  };
  // a confirmação de uma coisa que não vale mais (a fase mudou) some
  if (ui.confirm === "retire" && !tk.canRetire) ui.confirm = null;
  if (ui.confirm === "restore" && !tk.canRestore) ui.confirm = null;

  const lead = leadOf(tk, now);
  const restored = !tk.authority && tk.last?.op === "restore" && tk.last.ok && tk.returnedAt ? T.lead.restored(ago(Date.parse(tk.returnedAt), now)) : null;
  const tone = tk.phase === "back" || tk.phase === "open" ? c.mid : tk.phase === "retired" ? c.green : c.violet;
  const body = [];
  if (restored) body.push(div().id("takeover-restored").text_size(12).text_color(c.text).child(restored));
  if (lead) body.push(div().id("takeover-lead").text_size(12).text_color(c.muted).child(lead));
  if (tk.phase === "working" && tk.job) body.push(stepList(t, c, "takeover-steps", tk.job.steps));
  else if (tk.last && !tk.last.ok) body.push(stepList(t, c, "takeover-last", tk.last.steps));
  if (["open", "ready", "blocked"].includes(tk.phase) && tk.pre?.items?.length) body.push(preList(t, c, tk.pre));

  const buttons = h_flex().id("takeover-actions").gap(8).flex_wrap().mt(10);
  if (tk.phase === "working") buttons.child(button(t, "takeover-working", T.buttons.working, () => {}, { primary: true, disabled: true }));
  else if (tk.authority) {
    if (ui.confirm !== "restore") buttons.child(button(t, "takeover-restore", T.buttons.restore, ask("restore"), { disabled: !tk.canRestore }));
  } else if (ui.confirm !== "retire") {
    buttons.child(button(t, "takeover-recheck", T.buttons.recheck, send("takeover.check", {}), { disabled: ui.acting, icon: ICON.refresh }));
    buttons.child(button(t, "takeover-retire", T.buttons.retire, ask("retire"), { primary: true, disabled: !tk.canRetire }));
  }
  body.push(buttons);
  if (ui.confirm === "retire") body.push(confirmBox(t, c, "retire", send("takeover.retire", { confirm: true }), cancel));
  if (ui.confirm === "restore") body.push(confirmBox(t, c, "restore", send("takeover.restore", { confirm: true }), cancel));
  const error = ui.error ?? (tk.last && !tk.last.ok ? tk.last.error : null);
  if (error) body.push(div().id("takeover-error").mt(6).text_size(12).text_color(c.high).child(String(error)));
  return fadeIn(card(t, "takeover", T.title, { tone }, body), `takeover-${tk.phase}`);
}
