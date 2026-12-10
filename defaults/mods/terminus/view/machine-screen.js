// Terminus · a tela `machine-screen` (pacote S1): a aba Máquina do gerenciador — o MachineScreen.tsx do Terminus em
// Electron (0.2.56, refeita em 19/10), em função e em desenho (manager.css: os mesmos espaços, raios e tamanhos; as
// cores saem de theme()). No alto, o resumo (tudo em ordem, ou o pior) com "Pedir ao Maestro o que fechar"; os
// cartões de cada recurso na cor do nível; o gráfico da última meia hora (memória, compromisso e CPU, com a linha de
// 90%) ao lado dos avisos; e quem pesa — as sessões com o que abriram (com FECHAR, que pede confirmação) e os
// programas —, cada um com a barra do tamanho dele, e "Ler agora".
//
// Toda tela é uma função pura (3.9): `machineScreen(t, dados, ações, { compact, width })`.
//   dados   { snap, mode, attention, now }   o retrato: snap.machine (o `machineView`), snap.machinePrefs,
//           snap.machineDetail ("O que pesa": { at, reading, error, sessions, apps })
//   ações   { request(op, payload) → Promise, openManager(tab), close() }; os pedidos: machine.detail { refresh },
//           machine.kill { pid }, machine.prefs { show?, alerts? } e, do G7, maestro.ask { text }
//
// O estado da tela (o fechar que espera o segundo clique, o aviso de agora) fica aqui no módulo, como o do cartão e o
// das caixas. Movimento: o NATIVO do gpui-kit (`transition` em width/height/opacity, `spring` no liga-desliga, `spin`
// no "Ler agora"); as barras correm até o valor novo e o que aparece nasce crescendo, sem pulo.
import { div, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { currentService } from "../service.js";
import { T } from "../texts/machine.js";
import { ago } from "./parts.js";
import { ink, alpha, button, toggle, card, reveal, stop } from "./triggers-ui.js";
import {
  cellsOf, notesOf, worstOf, levelColor, chartReady, chartSeries, chartSpanMin, yOf, barFractions, gridOf,
  WIDE_FROM, GAP, PAD, DEFAULT_WIDTH,
} from "./machine-calc.js";
import { meter, icon, trace, ICON } from "./machine-ui.js";

/** O aviso de uma ação (o que o Maestro respondeu, o que fechou) fica à vista por tanto. */
export const FLASH_MS = 7000;
/** O "Fechar mesmo?" espera o segundo clique por tanto. */
export const CONFIRM_MS = 4000;
/** O gráfico. */
export const CHART_H = 150;
const KICK_MS = 8000;

const ui = {
  confirm: null, // { pid, at }
  busy: new Set(), // pids fechando
  flash: null, // { text, tone, at }
  flashLast: null, // o último texto (some animando, sem sumir o texto antes)
  asking: false,
  reading: false,
  kickAt: 0,
  /** O liga-desliga muda na hora; o retrato chega até 2 s depois. */
  pref: {},
};

const setFlash = (text, tone = "info") => {
  ui.flash = { text, tone, at: Date.now() };
  ui.flashLast = { text, tone };
};

// ── O resumo ───────────────────────────────────────────────────────────────────────────────────────
function hero(t, m, now, ctx) {
  const worst = worstOf(m);
  const color = levelColor(t, worst);
  const notes = notesOf(m);
  const title = worst === "ok" ? T.allGood : (notes[0] ?? T.allGood);
  const sub = notes.length > 1 ? T.andMore(notes.slice(1).join(" · ")) : worst === "ok" ? T.allGoodSub : T.needsAttention;
  return h_flex().id("mc-head").gap(12).items_center().flex_wrap().px(14).py(12).rounded(14)
    .bg(ink(t, 0.03)).border_1().border_color(worst === "ok" ? ink(t, 0.07) : alpha(color, 0.35))
    .child(h_flex().gap(12).items_center().flex_1().min_w(220)
      .child(div().id("mc-head-icon").flex_none().size(32).rounded(10).flex().items_center().justify_center().bg(alpha(color, 0.16)).text_color(color)
        .child(icon(worst === "ok" ? ICON.check : ICON.alert, 16)))
      .child(v_flex().gap(2).flex_1().min_w(0)
        .child(div().text_size(17).font_semibold().text_color(t.foreground).child(title))
        .child(div().text_size(12).text_color(t.muted).child(`${sub} · ${T.measured(ago(m.at, now))}`))))
    .child(button(t, "mc-ask", ui.asking ? T.asking : T.askMaestro, (cx) => askMaestro(ctx, cx), { small: true, primary: worst !== "ok", disabled: ui.asking, tip: T.askMaestroTip }));
}

function askMaestro(ctx, cx) {
  if (ui.asking) return;
  ui.asking = true;
  cx.notify();
  const done = (text, tone) => {
    ui.asking = false;
    setFlash(text, tone);
    cx.notify();
  };
  const call = ctx.actions?.request ? ctx.actions.request("maestro.ask", { text: T.askText }) : Promise.reject(new Error("pedido desconhecido: maestro.ask"));
  Promise.resolve(call).then(
    (r) => (r?.error ? done(String(r.error), "bad") : done(T.asked, "ok")),
    (e) => done(/desconhecido|unknown/i.test(String(e?.message ?? e)) ? T.noMaestro : String(e?.message ?? e), "bad"),
  );
}

/** O aviso de uma ação: abre e fecha crescendo (a altura e a opacidade). */
function flashLine(t, now) {
  const open = Boolean(ui.flash) && now - ui.flash.at < FLASH_MS;
  const f = ui.flashLast;
  const tone = f.tone === "bad" ? t.ansi1 : f.tone === "ok" ? t.ansi2 : t.muted;
  const inner = div().id("mc-flash").px(12).py(8).mb(0).rounded(10).text_size(11.5)
    .bg(alpha(tone, 0.12)).border_1().border_color(alpha(tone, 0.3)).text_color(f.tone === "info" ? t.muted : tone)
    .child(f.text);
  return reveal("mc-flash", inner, { open });
}

// ── Os recursos ────────────────────────────────────────────────────────────────────────────────────
function cell(t, c, w) {
  const color = levelColor(t, c.level);
  const tone = c.level === "ok" ? ink(t, 0.07) : alpha(color, c.level === "crit" ? 0.45 : 0.35);
  return v_flex().id(`mc-cell-${c.key}`).flex_none().w(w).gap(7).px(13).py(12).rounded(13).min_w(0)
    .bg(c.level === "crit" ? alpha(color, 0.07) : ink(t, 0.03)).border_1().border_color(tone).tooltip(c.title)
    .child(h_flex().gap(8).items_baseline().min_w(0)
      .child(div().flex_1().min_w(0).truncate().text_size(11).font_semibold().text_color(t.muted).child(c.label.toUpperCase()))
      .child(div().flex_none().text_size(17).font_semibold().text_color(c.level === "ok" ? t.foreground : color).child(c.value)))
    .child(meter(t, `mc-bar-${c.key}`, c.pct, color, { height: 5, width: w - 26 }))
    .child(div().text_size(11.5).text_color(t.muted).child(c.detail));
}

function cellsRow(t, cells, grid) {
  return h_flex().id("mc-cells").flex_wrap().gap(GAP).children(cells.map((c) => cell(t, c, grid.cell)));
}

// ── O gráfico ──────────────────────────────────────────────────────────────────────────────────────
const seriesColor = (t, key) => (key === "mem" ? t.ansi4 ?? t.accent : key === "commit" ? t.accent : t.ansi6 ?? t.ansi2);

/** A linha de 90%, tracejada (o `.mc-warn` do Electron: 4 e 4), feita uma vez só. */
let warnPath = null;
const warnLine = () => (warnPath ??= PathBuilder.stroke(1).dash_array([4, 4]).move_to("0%", 0.5).line_to("100%", 0.5).build());

function chart(t, history) {
  if (!chartReady(history)) return div().px(2).py(14).text_size(12).text_color(t.muted).child(T.chartWait);
  const series = chartSeries(history);
  const box = div().id("mc-chart").relative().w_full().h(CHART_H).rounded(8).bg(ink(t, 0.025)).overflow_hidden();
  for (const v of [25, 50, 75]) box.child(div().absolute().left(0).w_full().top(yOf(v, CHART_H)).h(1).bg(ink(t, 0.07)));
  box.child(div().id("mc-warn").absolute().left(0).top(yOf(90, CHART_H) - 0.5).w_full().h(1)
    .child(globalThis.window.paint_path(warnLine(), alpha(t.ansi1, 0.6)).w_full().h(1)));
  // uma linha por série, o traço inteiro de uma vez (a `polyline` do Electron, 1,8 px), x em % da largura
  for (const s of series) {
    const line = trace(`mc-line-${s.key}`, history.map((p) => p[s.key]), null, CHART_H, seriesColor(t, s.key), { width: 1.8, pad: 0 });
    if (line) box.child(div().id(`mc-line-${s.key}`).absolute().left(0).top(0).w_full().h(CHART_H).child(line));
  }
  const legend = h_flex().flex_wrap().gap_x(12).gap_y(4).items_center().text_size(11).text_color(t.muted)
    .children(series.map((s) => h_flex().gap(5).items_center()
      .child(div().w(10).h(3).rounded(2).bg(seriesColor(t, s.key)))
      .child(div().child(s.label(T)))))
    .child(h_flex().gap(5).items_center().child(div().w(10).h(2).rounded(1).bg(alpha(t.ansi1, 0.6))).child(div().child(T.chartWarn)));
  return v_flex().gap(6)
    .child(box)
    .child(h_flex().gap(8).items_center().flex_wrap().text_size(11).text_color(t.muted)
      .child(div().flex_none().child(T.chartFrom(chartSpanMin(history))))
      .child(div().flex_1().min_w(0).flex().justify_center().child(legend))
      .child(div().flex_none().child(T.chartNow)));
}

// ── Os avisos ──────────────────────────────────────────────────────────────────────────────────────
function prefOn(snap, key) {
  const real = snap.machinePrefs?.[key] !== false;
  if (key in ui.pref) {
    if (ui.pref[key] === real) delete ui.pref[key];
    else return ui.pref[key];
  }
  return real;
}

function switchRow(t, id, on, title, hint, onToggle) {
  return h_flex().id(id).gap(10).items_start().px(10).py(8).rounded(10).bg(ink(t, 0.03)).cursor_pointer()
    .hover((s) => s.bg(ink(t, 0.055)))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => onToggle(cx))
    .child(div().mt(1).child(toggle(t, `${id}-toggle`, on, (cx) => onToggle(cx))))
    .child(v_flex().gap(2).flex_1().min_w(0)
      .child(div().text_size(12.5).font_semibold().text_color(t.foreground).child(title))
      .child(div().text_size(11.5).text_color(t.muted).child(hint)));
}

function alertsCard(t, ctx, w) {
  const { snap, actions } = ctx;
  const set = (key) => (cx) => {
    const next = !prefOn(snap, key);
    ui.pref[key] = next;
    cx.notify();
    Promise.resolve(actions?.request?.("machine.prefs", { [key]: next })).catch(() => {
      delete ui.pref[key];
      cx.notify();
    });
  };
  const level = (color, text) => h_flex().gap(7).items_baseline().text_size(11.5).text_color(t.muted)
    .child(div().flex_none().size(8).rounded_full().bg(color)).child(div().flex_1().min_w(0).child(text));
  return card(t, "mc-alerts", T.alertsTitle, {}, [
    v_flex().gap(10)
      .child(switchRow(t, "mc-sw-alerts", prefOn(snap, "alerts"), T.alertsOn, T.alertsOnHint, set("alerts")))
      .when(Boolean(snap.electronAlive), (e) => e.child(div().px(4).text_size(11.5).text_color(t.dim).child(T.alertsElectron)))
      .child(switchRow(t, "mc-sw-show", prefOn(snap, "show"), T.showOn, T.showOnHint, set("show")))
      .child(v_flex().gap(5).mt(2).child(level(t.ansi3, T.levelWarn)).child(level(t.ansi1, T.levelCrit))),
  ]).when(w != null, (e) => e.w(w)).flex_none();
}

// ── Quem pesa ──────────────────────────────────────────────────────────────────────────────────────
function closeButton(t, h, session, ctx) {
  const confirming = ui.confirm?.pid === h.pid && Date.now() - ui.confirm.at < CONFIRM_MS;
  const busy = ui.busy.has(h.pid);
  const label = busy ? T.closing : confirming ? T.closeSure : T.close;
  const color = t.ansi1;
  const el = div().id(`mc-kill-${h.pid}`).flex_none().h(20).px(8).flex().items_center().rounded(6).text_size(10.5).font_semibold().whitespace_nowrap()
    .text_color(color).border_1().border_color(alpha(color, confirming ? 0.7 : 0.3)).bg(alpha(color, confirming ? 0.18 : 0.06))
    .on_mouse_down("left", stop).tooltip(confirming ? T.closeSureTip : T.closeTip(h.label, h.pid)).child(label);
  if (busy) return el.opacity(0.5);
  return el.cursor_pointer().hover((s) => s.bg(alpha(color, 0.22))).on_click((_e, cx) => {
    cx.stop_propagation();
    killProcess(h, session, ctx, cx);
  });
}

function killProcess(h, session, ctx, cx) {
  if (ui.busy.has(h.pid)) return;
  if (!(ui.confirm?.pid === h.pid && Date.now() - ui.confirm.at < CONFIRM_MS)) {
    ui.confirm = { pid: h.pid, at: Date.now() };
    cx.notify();
    return;
  }
  ui.confirm = null;
  ui.busy.add(h.pid);
  cx.notify();
  const done = (text, tone) => {
    ui.busy.delete(h.pid);
    setFlash(text, tone);
    cx.notify();
  };
  Promise.resolve(ctx.actions?.request?.("machine.kill", { pid: h.pid })).then(
    (r) => (r?.ok ? done(T.closed(r.label ?? h.label, r.mb ?? h.mb, T.gb), "ok") : done(T.closeFailed(r?.error ?? "?"), "bad")),
    (e) => done(T.closeFailed(String(e?.message ?? e)), "bad"),
  );
}

function barRow(t, id, head, fraction, color) {
  return v_flex().id(id).gap(4).min_w(0).pr(4)
    .child(head)
    .child(meter(t, `${id}-bar`, fraction * 100, color, { height: 4 }));
}

function sessionsCard(t, d, ctx) {
  const list = d?.sessions ?? [];
  const fr = barFractions(list);
  const body = !d ? [div().text_size(12).text_color(t.muted).child(T.reading)]
    : d.error && !list.length ? [div().text_size(12).text_color(t.muted).child(T.readFailed)]
    : !list.length ? [div().text_size(12).text_color(t.muted).child(T.sessionsNone)]
    : [v_flex().gap(11).children(list.map((s, i) => {
      const head = h_flex().gap(10).items_baseline().text_size(12).min_w(0)
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(t.foreground).tooltip(s.name).child(s.name))
        .child(div().flex_none().text_color(t.muted).child(T.gb(s.mb)));
      const row = barRow(t, `mc-s-${s.id}`, head, fr[i], t.ansi4 ?? t.accent);
      if (s.heavy.length) {
        row.child(v_flex().gap(3).mt(2).children(s.heavy.map((h) => h_flex().id(`mc-h-${h.pid}`).gap(8).items_center().min_w(0).text_size(11).text_color(t.muted)
          .child(div().flex_1().min_w(0).truncate().tooltip(h.label).child(h.label))
          .child(div().flex_none().child(T.gb(h.mb)))
          .child(closeButton(t, h, s, ctx)))));
      }
      return row;
    }))];
  return card(t, "mc-sessions", T.sessionsTitle, { hint: T.sessionsHint }, body).flex_1().min_w(0);
}

function appsCard(t, d, now, ctx) {
  const list = d?.apps ?? [];
  const fr = barFractions(list);
  const reading = ui.reading || Boolean(d?.reading);
  const action = button(t, "mc-read", reading ? T.readingNow : T.readNow, (cx) => readNow(ctx, cx), { small: true, disabled: reading, tip: T.readNowTip });
  const body = !d ? [div().text_size(12).text_color(t.muted).child(T.reading)]
    : !list.length ? [div().text_size(12).text_color(t.muted).child(d.error ? T.readFailed : T.reading)]
    : [v_flex().gap(9).children(list.map((a, i) => {
      const head = h_flex().gap(10).items_baseline().text_size(12).min_w(0)
        .child(h_flex().flex_1().min_w(0).gap(4).items_baseline()
          .child(div().truncate().font_semibold().text_color(t.foreground).child(a.name))
          .when(a.n > 1, (e) => e.child(div().flex_none().text_color(t.dim).child(`×${a.n}`))))
        .child(div().flex_none().text_color(t.muted).child(T.gb(a.mb)));
      return barRow(t, `mc-a-${a.name}`, head, fr[i], t.accent);
    }))];
  if (d?.at) body.push(div().mt(10).text_size(11).text_color(t.dim).child(T.fresh(ago(d.at, now))));
  return card(t, "mc-apps", T.appsTitle, { action }, body).flex_1().min_w(0);
}

function readNow(ctx, cx) {
  if (ui.reading) return;
  ui.reading = true;
  cx.notify();
  const done = () => {
    ui.reading = false;
    cx.notify();
  };
  Promise.resolve(ctx.actions?.request?.("machine.detail", { refresh: true })).then(done, done);
}

// ── A aba ──────────────────────────────────────────────────────────────────────────────────────────
const message = (t, text) => div().px(14).py(18).text_size(12).text_color(t.muted).child(text);

/**
 * A aba Máquina.
 * @returns o elemento (nunca null: sem amostra, a frase de medindo)
 */
export function machineScreen(t, data, actions, opts = {}) {
  const snap = data?.snap ?? null;
  const now = data?.now ?? Date.now();
  if (!snap) return message(t, T.measuring);
  // a tela olha o "O que pesa": o serviço o lê a cada 30 s enquanto isto se repete (e a 1ª vez, já)
  currentService()?.machine?.want?.();
  if (!snap.machineDetail && now - ui.kickAt > KICK_MS) {
    ui.kickAt = now;
    Promise.resolve(actions?.request?.("machine.detail", {})).catch(() => {});
  }
  const m = snap.machine ?? null;
  if (!m) return message(t, T.measuring);
  if (ui.confirm && now - ui.confirm.at >= CONFIRM_MS) ui.confirm = null;
  const ctx = { snap, actions, now };
  const width = opts.width ?? DEFAULT_WIDTH;
  const wide = width >= WIDE_FROM && opts.compact !== true;
  const cells = cellsOf(m);
  const grid = gridOf(width, cells.length);
  const alertsW = Math.max(250, Math.round(grid.inner * 0.37));
  const d = snap.machineDetail ?? null;
  const upper = wide
    ? h_flex().gap(14).items_start().child(v_flex().flex_1().min_w(0).child(chartCard(t, m))).child(alertsCard(t, ctx, alertsW))
    : v_flex().gap(14).child(chartCard(t, m)).child(alertsCard(t, ctx, null).w_full());
  const lower = wide
    ? h_flex().gap(14).items_start().child(sessionsCard(t, d, ctx)).child(appsCard(t, d, now, ctx))
    : v_flex().gap(14).child(sessionsCard(t, d, ctx)).child(appsCard(t, d, now, ctx));
  return v_flex().id("mc-root").gap(14).p(PAD).min_w(0)
    .child(hero(t, m, now, ctx))
    .when(Boolean(ui.flashLast), (e) => e.child(flashLine(t, now)))
    .child(cellsRow(t, cells, grid))
    .child(upper)
    .child(lower);
}

function chartCard(t, m) {
  return card(t, "mc-chart-card", T.chartTitle, { hint: T.chartHint }, [chart(t, m.history)]);
}
