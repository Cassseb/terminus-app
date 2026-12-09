// O notch: o painel do Terminus numa janela do sistema por cima de todos os programas. Quem abre
// a janela, a põe no lugar, a mostra e esconde (Ctrl+Alt+Z) e diz o estado por `notch()` é o
// Rust (src/terminus_notch.rs); esta tela só desenha o que cabe nela.
//
// Recolhido, uma barra fina com o essencial — o anel (a sessão de 5 h por fora, a semana por
// dentro, o losango do Terminus no meio), os dois percentuais e quantas sessões esperam você —;
// com o mouse em cima (ou um clique), o painel inteiro desce: os limites, as sessões e o cartão
// de responder, o mesmo limitsView e sessionsView da janela. O jeito é o do Terminus em
// Electron (Bar.tsx, styles.css): o corpo preto no tema escuro, os cantos de baixo redondos e os
// dois filetes côncavos que o soldam à borda da tela.
import { div, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { notch, notchAction } from "terminus";
import { IS_EN } from "../texts.js";
import { fmtReset, rateTier } from "../fmt.js";
import { limitsView, incidentBanner } from "./limits.js";
import { sessionsView } from "./sessions.js";

// Os textos desta tela, nas duas línguas.
const TX = IS_EN
  ? {
      loading: "Reading the sessions…",
      noSessions: "no open session",
      noLimit: "no limit reading",
      waiting: (n) => `${n} waiting for you`,
      busy: (n) => `${n} working`,
      idle: (n) => `${n} idle`,
      layouts: { top: "Top bar", symbol: "Symbol only", side: "Side", float: "Floating" },
      layoutTip: "How the notch shows",
      hide: (key) => `Hide (${key})`,
      nextScreen: "Other screen",
      nextScreenTip: "Move the notch to the next screen (it stays there)",
      off: "Turn off",
      offTip: "Turn the notch off: the Notch button in the panel turns it back on",
      buttonOn: "Notch",
      buttonOff: "Notch off",
      buttonTip: (on, key) => (on ? `The notch is on: ${key} shows and hides it from anywhere. Click to turn it off.` : "Turn the notch on: a bar above every program"),
      ringTip: (five, week) => `5-hour session: ${five} · week: ${week}`,
      rateTip: (label, used) => `${label}: ${used} used`,
      five: "5-hour session",
      week: "week",
    }
  : {
      loading: "Lendo as sessões…",
      noSessions: "nenhuma sessão aberta",
      noLimit: "sem leitura de limite",
      waiting: (n) => `${n} esperando você`,
      busy: (n) => `${n} trabalhando`,
      idle: (n) => `${n} ${n > 1 ? "paradas" : "parada"}`,
      layouts: { top: "Barra no topo", symbol: "Só o símbolo", side: "Na lateral", float: "Flutuante" },
      layoutTip: "Como o notch aparece",
      hide: (key) => `Ocultar (${key})`,
      nextScreen: "Outra tela",
      nextScreenTip: "Levar o notch para a próxima tela (ele fica nela)",
      off: "Desligar",
      offTip: "Desligar o notch: o botão Notch do painel liga de novo",
      buttonOn: "Notch",
      buttonOff: "Notch desligado",
      buttonTip: (on, key) => (on ? `O notch está ligado: ${key} mostra e oculta de qualquer lugar. Clique para desligar.` : "Ligar o notch: uma barra por cima de todos os programas"),
      ringTip: (five, week) => `sessão de 5 h: ${five} · semana: ${week}`,
      rateTip: (label, used) => `${label}: ${used} usado`,
      five: "sessão de 5 h",
      week: "semana",
    };

const FILLET = 14;
const BAR = 38;
const LAYOUTS = ["top", "symbol", "side", "float"];

// ── As cores: as do Electron (styles.css), no escuro e no claro ──────────────────────────────
const DARK = {
  body: "#000000",
  text: "#ededf2",
  muted: "#7d7d94",
  faint: "#55556a",
  line: "#ffffff17",
  raise: "#ffffff12",
  track: "#ffffff14",
  bed: "#0b0b0e",
  fiveLabel: "#69beff",
  weekLabel: "#ffb24c",
  lowFive: "#4e9cff",
  lowWeek: "#40cc68",
  mid: "#ebba30",
  high: "#ec4848",
  amber: "#f6c040",
  mark: "#f1ece4",
  reset: "#8787a5",
};
const LIGHT = {
  body: "#f8f8fa",
  text: "#1c1c22",
  muted: "#6c6c7e",
  faint: "#9a9aad",
  line: "#1414201f",
  raise: "#14142009",
  track: "#14142014",
  bed: "#e8e8ee",
  fiveLabel: "#1274d8",
  weekLabel: "#c47600",
  lowFive: "#2276e2",
  lowWeek: "#1c9e48",
  mid: "#c48c00",
  high: "#d43030",
  amber: "#c48800",
  mark: "#1f1e24",
  reset: "#64647e",
};

function isDark(hex) {
  const m = /^#?([0-9a-f]{6})/i.exec(String(hex ?? ""));
  if (!m) return true;
  const n = parseInt(m[1], 16);
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 128;
}

const colorsFor = (t) => (isDark(t.background) ? DARK : LIGHT);

/** A cor do número: azul (5 h) ou verde (semana) até a metade, âmbar, vermelho no fim — a escala da statusline. */
function tierColor(c, kind, used) {
  const tier = rateTier(used);
  if (tier === "high") return c.high;
  if (tier === "mid") return c.mid;
  return kind === "five" ? c.lowFive : c.lowWeek;
}

const clamp01 = (x) => Math.max(0, Math.min(1, x));

function limitsOf(snap) {
  const windows = snap?.limits?.windows ?? [];
  const pick = (id) => {
    const w = windows.find((x) => x.id === id);
    return w && !w.rolled ? w : null;
  };
  return { five: pick("five_hour"), week: pick("seven_day") };
}

/** Quem espera você: as sessões esperando, ou com pergunta aberta. */
function waitingCount(snap) {
  const list = snap?.sessions ?? [];
  return Math.max(snap?.counts?.waiting ?? 0, list.filter((s) => s.pending).length);
}

// ── Desenho ──────────────────────────────────────────────────────────────────────────────────
const paint = (path, color) => globalThis.window.paint_path(path, color);

/** Um arco de `frac` da volta, a partir do alto, no sentido do relógio. */
function arcPath(c, r, frac, width) {
  const p = PathBuilder.stroke(width).move_to(c, c - r);
  if (frac >= 0.999) return p.arc_to(r, r, 0, false, true, c, c + r).arc_to(r, r, 0, false, true, c, c - r).build();
  const a = (-90 + 360 * frac) * (Math.PI / 180);
  return p.arc_to(r, r, 0, frac > 0.5, true, c + r * Math.cos(a), c + r * Math.sin(a)).build();
}

const layer = (el, size) => el.absolute().top(0).left(0).size(size);

/**
 * O anel do Electron (Bar.tsx): 5 h por fora, a semana por dentro, sobre o leito escuro; o aro
 * de fora diz a atividade (âmbar pulsando: alguém espera você; um arco: trabalhando).
 */
function ring(c, five, week, activity, size = 30) {
  const C = size / 2;
  const box = div().relative().size(size).flex_none();
  box.child(div().absolute().left(C - 13.2).top(C - 13.2).size(26.4).rounded_full().bg(c.bed));
  if (activity === "waiting") box.child(layer(paint(arcPath(C, 14.3, 1, 1.3), c.amber), size).loop("opacity", { from: 0.35, to: 1, period: 1700 }));
  else if (activity === "busy") box.child(layer(paint(arcPath(C, 14.3, 0.3, 1.3), c.text), size).loop("opacity", { from: 0.3, to: 1, period: 1200 }));
  box.child(layer(paint(arcPath(C, 11.8, 1, 2.4), c.track), size));
  const f5 = clamp01((five?.used ?? 0) / 100);
  if (f5 > 0) box.child(layer(paint(arcPath(C, 11.8, f5, 2.4), tierColor(c, "five", five.used)), size));
  box.child(layer(paint(arcPath(C, 8.6, 1, 1.4), c.track), size));
  const f7 = clamp01((week?.used ?? 0) / 100);
  if (f7 > 0) box.child(layer(paint(arcPath(C, 8.6, f7, 1.4), tierColor(c, "week", week.used)), size));
  // o losango do Terminus no centro
  const d = 3.4;
  const diamond = PathBuilder.fill().move_to(C, C - d).line_to(C + d, C).line_to(C, C + d).line_to(C - d, C).close().build();
  box.child(layer(paint(diamond, c.mark), size));
  return box;
}

/**
 * Os filetes côncavos que soldam o corpo à borda da tela: um quadrado de `s` na cor do corpo,
 * menos o quarto de círculo do lado de dentro. tl e tr: à esquerda e à direita do corpo, no
 * alto; rt e rb: na borda direita, em cima e embaixo do corpo (na lateral).
 */
function fillet(color, corner, s = FILLET) {
  const p = PathBuilder.fill();
  if (corner === "tl") p.move_to(0, 0).line_to(s, 0).line_to(s, s).arc_to(s, s, 0, false, false, 0, 0);
  else if (corner === "tr") p.move_to(s, 0).line_to(0, 0).line_to(0, s).arc_to(s, s, 0, false, true, s, 0);
  else if (corner === "rt") p.move_to(s, 0).line_to(s, s).line_to(0, s).arc_to(s, s, 0, false, false, s, 0);
  else p.move_to(s, s).line_to(s, 0).line_to(0, 0).arc_to(s, s, 0, false, true, s, s);
  return paint(p.close().build(), color).absolute().size(s);
}

const sep = (c) => div().w(1).h(14).flex_none().rounded(1).bg(c.line);

/** A barrinha do limite: o trilho, o preenchimento na cor da faixa. */
function minibar(c, kind, used) {
  const p = clamp01((used ?? 0) / 100) * 100;
  return div().relative().w(46).h(9).flex_none()
    .child(div().absolute().left(0).right(0).top(3).h(3).rounded_full().bg(c.track))
    .child(div().absolute().left(0).top(3).h(3).w(`${p}%`).rounded_full().bg(tierColor(c, kind, used)));
}

/** "5h ▬▬ 23% 2h 10min", como o RateBlock do Electron. */
function rate(c, kind, w, now, { compact = false } = {}) {
  const label = kind === "five" ? "5h" : "7d";
  const reset = compact ? null : fmtReset(w.resetsAt, now);
  return h_flex().id(`notch-rate-${kind}`).gap(6).items_center().flex_none()
    .tooltip(TX.rateTip(kind === "five" ? TX.five : TX.week, `${Math.round(w.used)}%`))
    .child(div().text_size(11).font_bold().text_color(kind === "five" ? c.fiveLabel : c.weekLabel).child(label))
    .when(!compact, (el) => el.child(minibar(c, kind, w.used)))
    .child(div().font_semibold().text_color(tierColor(c, kind, w.used)).child(`${Math.round(w.used)}%`))
    .when(Boolean(reset?.text), (el) => el.child(div().text_size(11.5).text_color(reset.warn ? c.high : c.reset).child(reset.text)));
}

function waitingChip(c, n) {
  return h_flex().id("notch-waiting").gap(5).items_center().flex_none().px(7).py(1).rounded_full().bg(c.raise)
    .tooltip(TX.waiting(n))
    .child(div().size(7).rounded_full().bg(c.amber).loop("opacity", { from: 0.4, to: 1, period: 1700 }))
    .child(div().font_semibold().text_color(c.amber).child(String(n)));
}

/** Os pontinhos da alça (a janela flutuante se arrasta por eles; quem move é o Rust). */
function grip(c) {
  const col = () => v_flex().gap(2).children([0, 1, 2].map(() => div().size(2).rounded_full().bg(c.faint)));
  return h_flex().absolute().left(6).top(12).gap(2).child(col()).child(col());
}

/** A barra: o anel, a sessão em foco, os dois limites e quem espera você. */
function barRow(t, c, st, snap, now, { gripSpace = false } = {}) {
  const { five, week } = limitsOf(snap);
  const waiting = waitingCount(snap);
  const focus = snap?.focus;
  const row = h_flex().id("notch-bar").h(BAR).flex_none().items_center().gap(12).pl(gripSpace ? 24 : 10).pr(16)
    .cursor_pointer().on_click(() => notchAction(st.open ? "close" : "open"))
    .child(ring(c, five, week, snap?.activity ?? "idle"));
  if (!snap) return row.child(div().text_color(c.muted).child(TX.loading));
  row.child(div().flex_1().min_w(0).truncate().font_medium().text_color(c.text)
    .child(focus ? focus.name || focus.dirName || "" : TX.noSessions));
  if (snap.account) row.child(div().flex_none().text_size(11).text_color(c.muted).child(snap.account));
  row.child(sep(c));
  if (five) row.child(rate(c, "five", five, now));
  if (week) row.child(rate(c, "week", week, now));
  if (!five && !week) row.child(div().flex_none().text_color(c.muted).child(snap.limits?.note || TX.noLimit));
  if (waiting > 0) row.child(waitingChip(c, waiting));
  return row;
}

/**
 * O rodapé do painel aberto: os jeitos, ocultar e desligar. Numa coluna só (a lateral, 420 px) não
 * cabe numa linha: os jeitos em cima, as ações embaixo, à direita.
 */
function footer(c, st, columns) {
  const button = (id, label, on, action, tip) => div().id(id).px(8).py(3).rounded(6).text_size(11).flex_none()
    .text_color(on ? c.text : c.muted).when(on, (el) => el.bg(c.raise))
    .cursor_pointer().hover((el) => el.bg(c.raise)).when(Boolean(tip), (el) => el.tooltip(tip))
    .on_click(() => notchAction(action))
    .child(label);
  const layouts = LAYOUTS.map((l) => button(`notch-layout-${l}`, TX.layouts[l], st.layout === l, `layout-${l}`, TX.layoutTip));
  const actions = [
    ...((st.screens ?? 1) > 1 ? [button("notch-screen", TX.nextScreen, false, "screen-next", TX.nextScreenTip)] : []),
    button("notch-hide", TX.hide(st.hotkey), false, "hide"),
    button("notch-off", TX.off, false, "off", TX.offTip),
  ];
  if (columns === 1) {
    return v_flex().flex_none().px(8).py(3).gap(1).border_t(1).border_color(c.line)
      .child(h_flex().h(26).gap(2).items_center().children(layouts))
      .child(h_flex().h(26).gap(2).items_center().justify_end().children(actions));
  }
  return h_flex().h(32).flex_none().px(8).gap(2).items_center().border_t(1).border_color(c.line)
    .children(layouts)
    .child(div().flex_1())
    .children(actions);
}

/** O painel aberto: o aviso do Claude, o do rascunho, os limites e as sessões (com o cartão). */
function panel(t, c, st, snap, now, actions, notice, columns) {
  if (!snap) return div().flex_1().p(14).text_size(12).text_color(c.muted).child(TX.loading);
  const banner = incidentBanner(t, snap);
  const limits = limitsView(t, snap, now);
  const sessions = sessionsView(t, snap, now, actions);
  const content = columns === 2
    ? h_flex().flex_1().min_h(0).items_start()
      .child(v_flex().id("notch-limits").w(320).flex_none().h_full().overflow_y_scrollbar().py(6).child(limits))
      .child(v_flex().id("notch-sessions").flex_1().min_w(0).h_full().overflow_y_scrollbar().py(6).child(sessions))
    : v_flex().id("notch-column").flex_1().min_h(0).overflow_y_scrollbar().py(6).gap(4).child(limits).child(sessions);
  return v_flex().flex_1().min_h(0).border_t(1).border_color(c.line).text_color(t.foreground).text_size(13)
    .when(Boolean(banner), (el) => el.child(div().px(8).pt(6).child(banner)))
    .when(Boolean(notice), (el) => el.child(div().mx(8).mt(6).px(10).py(6).rounded(6).border_1().border_color(t.blocked).text_size(12).child(notice)))
    .child(content)
    .child(footer(c, st, columns));
}

// ── Os jeitos ────────────────────────────────────────────────────────────────────────────────

/** Barra no topo e só o símbolo: pendurados na borda de cima, os filetes dos dois lados. */
function topView(t, c, st, snap, now, actions, notice) {
  const f = st.fillet ?? FILLET;
  const symbol = st.layout === "symbol" && !st.open;
  const r = st.open ? 26 : symbol ? 16 : 18;
  const { five, week } = limitsOf(snap);
  const waiting = waitingCount(snap);
  const body = v_flex().id("notch-body").absolute().top(0).bottom(0).left(f).right(f).bg(c.body).rounded_bl(r).rounded_br(r)
    .overflow_hidden().text_color(c.text).text_size(12.5);
  if (symbol) {
    body.child(div().id("notch-symbol").size_full().flex().items_center().justify_center().cursor_pointer()
      .tooltip(TX.ringTip(five ? `${Math.round(five.used)}%` : "—", week ? `${Math.round(week.used)}%` : "—"))
      .on_click(() => notchAction("open"))
      .child(ring(c, five, week, snap?.activity ?? "idle")));
    if (waiting > 0) body.child(div().absolute().top(6).right(7).size(7).rounded_full().bg(c.amber).loop("opacity", { from: 0.4, to: 1, period: 1700 }));
  } else {
    body.child(barRow(t, c, st, snap, now));
    if (st.open) body.child(panel(t, c, st, snap, now, actions, notice, 2));
  }
  return div().id("terminus-notch-root").size_full().relative()
    .child(fillet(c.body, "tl").top(0).left(0))
    .child(fillet(c.body, "tr").top(0).right(0))
    .child(body);
}

/** Na lateral (borda direita): a aba com o anel e os dois números; aberta, a coluna inteira. */
function sideView(t, c, st, snap, now, actions, notice) {
  const f = st.fillet ?? FILLET;
  const { five, week } = limitsOf(snap);
  const waiting = waitingCount(snap);
  const r = st.open ? 22 : 16;
  const body = v_flex().id("notch-body").absolute().top(f).bottom(f).left(0).right(0).bg(c.body).rounded_tl(r).rounded_bl(r)
    .overflow_hidden().text_color(c.text).text_size(12.5);
  if (!st.open) {
    const pct = (kind, w) => v_flex().items_center().gap(0)
      .child(div().text_size(8.5).font_bold().text_color(kind === "five" ? c.fiveLabel : c.weekLabel).child(kind === "five" ? "5h" : "7d"))
      .child(div().text_size(12).font_semibold().text_color(w ? tierColor(c, kind, w.used) : c.muted).child(w ? `${Math.round(w.used)}%` : "—"));
    body.child(v_flex().id("notch-tab").size_full().items_center().justify_center().gap(6).cursor_pointer()
      .on_click(() => notchAction("open"))
      .child(ring(c, five, week, snap?.activity ?? "idle"))
      .child(div().w(22).h(1).bg(c.line))
      .child(pct("five", five))
      .child(pct("week", week))
      .when(waiting > 0, (el) => el.child(waitingChip(c, waiting))));
  } else {
    const head = h_flex().id("notch-side-head").h(44).flex_none().items_center().gap(10).px(12).cursor_pointer()
      .on_click(() => notchAction("close"))
      .child(ring(c, five, week, snap?.activity ?? "idle"))
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().font_semibold().child(snap?.account || "Claude"))
        .child(div().truncate().text_size(11).text_color(waiting ? c.amber : c.muted).child(doing(snap))))
      .when(Boolean(five), (el) => el.child(rate(c, "five", five, now, { compact: true })))
      .when(Boolean(week), (el) => el.child(rate(c, "week", week, now, { compact: true })));
    body.child(head).child(panel(t, c, st, snap, now, actions, notice, 1));
  }
  return div().id("terminus-notch-root").size_full().relative()
    .child(fillet(c.body, "rt").top(0).right(0))
    .child(fillet(c.body, "rb").bottom(0).right(0))
    .child(body);
}

/** O que as sessões estão fazendo, numa linha (a cabeça da lateral). */
function doing(snap) {
  if (!snap) return TX.loading;
  const k = snap.counts ?? {};
  const parts = [k.waiting ? TX.waiting(k.waiting) : "", k.busy ? TX.busy(k.busy) : "", k.idle ? TX.idle(k.idle) : ""].filter(Boolean);
  return parts.length ? parts.join(" · ") : TX.noSessions;
}

/** Flutuante: uma janela com cantos em volta, onde foi solta; arrasta-se pelos pontinhos. */
function floatView(t, c, st, snap, now, actions, notice) {
  return v_flex().id("terminus-notch-root").size_full().bg(c.body).rounded(st.open ? 20 : 18).border_1().border_color(c.line)
    .overflow_hidden().relative().text_color(c.text).text_size(12.5)
    .child(barRow(t, c, st, snap, now, { gripSpace: true }))
    .when(st.open, (el) => el.child(panel(t, c, st, snap, now, actions, notice, 2)))
    .child(grip(c));
}

/**
 * A tela inteira do notch. `notice`: o aviso do rascunho (main.js), ou null.
 * @param {object} t as cores do app (theme())
 */
export function notchView(t, snap, now, actions, notice) {
  const st = notch() ?? { layout: "top", open: false, fillet: FILLET, hotkey: "Ctrl+Alt+Z" };
  const c = colorsFor(t);
  if (st.layout === "side") return sideView(t, c, st, snap, now, actions, notice);
  if (st.layout === "float") return floatView(t, c, st, snap, now, actions, notice);
  return topView(t, c, st, snap, now, actions, notice);
}

/** O botão "Notch" no cabeçalho do painel da janela: liga e desliga. Null onde não há notch. */
export function notchButton(t) {
  const st = notch();
  if (!st?.supported) return null;
  const on = Boolean(st.on);
  return div().id("terminus-notch-toggle").flex_none().px(6).py(1).rounded(4).border_1().border_color(t.border).text_size(10.5)
    .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((el) => el.bg(t.hover))
    .tooltip(TX.buttonTip(on, st.hotkey))
    .on_click((_e, cx) => {
      notchAction(on ? "off" : "on");
      cx.timer.after(400, (cx) => cx.notify());
    })
    .child(on ? TX.buttonOn : TX.buttonOff);
}
