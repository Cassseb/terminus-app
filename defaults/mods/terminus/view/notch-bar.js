// Terminus: as peças da barra do notch — a paleta, o anel (com a marca do Terminus no centro, o aro de
// atividade e a onda do aviso), os pedaços da barra (pasta e branch, modelo, modo, contexto, 5h/7d com a
// marca do ritmo, os chips), a aba e o alto da lateral, e o aviso passageiro. São o Bar.tsx, o Toast.tsx e
// o styles.css do Terminus em Electron, peça por peça, nos números dele. view/notch.js monta o corpo.
import { div, svg, image, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { IS_EN } from "../texts.js";
import { fmtReset, rateTier } from "../fmt.js";
import { fmtTok, ctxTier, splitModelLabel, fmtDuration } from "../lib/format.js";
import { effectivePace } from "../lib/pace.js";
import { groupColor } from "./groups-calc.js";

// Os textos da barra, nas duas línguas.
export const TX = IS_EN
  ? {
      loading: "Loading…",
      failed: "Couldn't read the data",
      noSessions: "no open session",
      noLimit: "no limit reading",
      otherAccount: "other account",
      waiting: (n) => `${n} waiting for you`,
      busy: (n) => `${n} working`,
      idle: (n) => `${n} idle`,
      waitingShort: (n) => `${n} waiting`,
      pending: (n) => (n === 1 ? "1 pending" : `${n} pending`),
      pendingTip: "Show the hidden questions again",
      sessionsTip: (n, w) => `${n} ${n === 1 ? "open session" : "open sessions"}${w ? ` — ${w} waiting for you` : ""}`,
      triggers: (n) => `Triggers ${n}`,
      triggersTip: (n, w) => `${n} triggers on${w ? ` · ${w} waiting for your OK` : ""} — open the Triggers tab`,
      ringTip: "Limits · click to read them now",
      rolled: "reset",
      overTip: "At this pace it runs out before the reset",
      usedTip: (p) => `${p}% used`,
      five: "5-hour session",
      week: "week",
      modes: { auto: "auto", default: "manual", plan: "plan", acceptEdits: "accept edits", bypassPermissions: "full access", dontAsk: "don't ask", readOnly: "read-only" },
      expand: "Open it all: the limits, the sessions and the buttons",
      collapse: "Back to the bar",
      thinking: "thinking on",
      fast: "fast mode",
      dirty: "uncommitted changes",
      toast: {
        finished: (name) => `${name} finished`,
        waiting: (name) => `${name} is waiting for you`,
        many: (n, waiting) => `${n} sessions ${waiting ? "need your attention" : "finished"}`,
        worked: (d) => `${d} of work`,
        limitDone: (name) => `${name} limit used up`,
        limitAt: (used, name) => `${used}% of the ${name} used`,
        stuck: (name) => `${name} may be stuck`,
        stuckBody: (min) => `working for ${min} min without any movement — check the terminal`,
        statusBad: (text) => `Claude has a problem: ${text}`,
        statusOk: "Claude is back to normal",
        go: "go to the terminal",
        close: "close",
        nothing: "No question waiting for you",
      },
      incident: (name) => `${name} has a problem — see the status`,
      groupTip: (name, leader) => `group “${name}”${leader ? " — this session is the leader" : ""}`,
    }
  : {
      loading: "Carregando…",
      failed: "Não consegui ler os dados",
      noSessions: "nenhuma sessão aberta",
      noLimit: "sem leitura de limite",
      otherAccount: "outra conta",
      waiting: (n) => `${n} esperando você`,
      busy: (n) => `${n} trabalhando`,
      idle: (n) => `${n} ${n > 1 ? "paradas" : "parada"}`,
      waitingShort: (n) => `${n} esperando`,
      pending: (n) => (n === 1 ? "1 pendente" : `${n} pendentes`),
      pendingTip: "Mostrar as pendências de novo",
      sessionsTip: (n, w) => `${n} ${n === 1 ? "sessão aberta" : "sessões abertas"}${w ? ` — ${w} esperando você` : ""}`,
      triggers: (n) => `Gatilhos ${n}`,
      triggersTip: (n, w) => `${n} gatilhos ligados${w ? ` · ${w} esperando o seu OK` : ""} — abrir a aba Gatilhos`,
      ringTip: "Limites · clique para ler agora",
      rolled: "reiniciou",
      overTip: "No ritmo atual, acaba antes do reset",
      usedTip: (p) => `${p}% usado`,
      five: "sessão de 5h",
      week: "semana",
      modes: { auto: "auto", default: "manual", plan: "plano", acceptEdits: "aceitar edições", bypassPermissions: "permissão total", dontAsk: "não perguntar", readOnly: "só leitura" },
      expand: "Abrir tudo: os limites, as sessões e os botões",
      collapse: "Recolher até a barra",
      thinking: "thinking ligado",
      fast: "fast mode",
      dirty: "mudanças não commitadas",
      toast: {
        finished: (name) => `${name} terminou`,
        waiting: (name) => `${name} espera você`,
        many: (n, waiting) => `${n} sessões ${waiting ? "pedem sua atenção" : "terminaram"}`,
        worked: (d) => `${d} de trabalho`,
        limitDone: (name) => `Limite da ${name} esgotado`,
        limitAt: (used, name) => `${used}% da ${name} usados`,
        stuck: (name) => `${name} pode ter travado`,
        stuckBody: (min) => `trabalhando há ${min} min sem nenhum movimento — confira o terminal`,
        statusBad: (text) => `O Claude está com problema: ${text}`,
        statusOk: "O Claude voltou ao normal",
        go: "ir ao terminal",
        close: "fechar",
        nothing: "Nenhuma pergunta esperando você",
      },
      incident: (name) => `${name} com problema — ver o status`,
      groupTip: (name, leader) => `grupo “${name}”${leader ? " — esta sessão é a líder" : ""}`,
    };

// ── A paleta do Electron (styles.css), no escuro e no claro ────────────────────────────────────────
const MODES = { auto: "#ffba54", default: "#a8a8ba", plan: "#54cec2", acceptEdits: "#b692ff", bypassPermissions: "#ff6c6c", other: "#96b4e6" };
const DARK = {
  dark: true,
  body: "#000000", ink: "#ffffff", text: "#ededf2", text2: "#b9b9c8", muted: "#7d7d94", faint: "#55556a", bed: "#0b0b0e",
  dir: "#aaaad2", git: "#e6aa46", dirty: "#ff7d5f", tok: "#b9b9de", tokLabel: "#76769e", reset: "#8787a5",
  opus: "#cc8cff", sonnet: "#5acdff", haiku: "#69de8a", other: "#cdcdd2", thinking: "#a89ade", fast: "#ff8020",
  fiveLabel: "#69beff", weekLabel: "#ffb24c", lowBlue: "#4e9cff", lowGreen: "#40cc68", mid: "#ebba30", high: "#ec4848",
  amber: "#f6c040", green: "#54d680", violet: "#ba98ff", teal: "#7cd0bc", claude: "#d97757",
  effort: { low: "#9191a5", medium: "#60b0f4", high: "#ffa442", xhigh: "#ff7474", max: "#f258cc", ultracode: "#ca9cff" },
  modes: MODES, a: { raise: 0.028, line: 0.06, line2: 0.09 },
};
const LIGHT = {
  dark: false,
  body: "#f8f8fa", ink: "#141420", text: "#1c1c22", text2: "#3d3d4a", muted: "#6c6c7e", faint: "#9a9aad", bed: "#e8e8ee",
  dir: "#484880", git: "#a86800", dirty: "#d24828", tok: "#464670", tokLabel: "#70708e", reset: "#64647e",
  opus: "#8440ce", sonnet: "#007cc4", haiku: "#1a9246", other: "#50505c", thinking: "#6856ba", fast: "#d65c00",
  fiveLabel: "#1274d8", weekLabel: "#c47600", lowBlue: "#2276e2", lowGreen: "#1c9e48", mid: "#c48c00", high: "#d43030",
  amber: "#c48800", green: "#1c9e50", violet: "#764ee2", teal: "#148a76", claude: "#c2603e",
  effort: { low: "#6c6c80", medium: "#1274ce", high: "#c46a00", xhigh: "#cc3838", max: "#ba2492", ultracode: "#7442da" },
  modes: MODES, a: { raise: 0.035, line: 0.08, line2: 0.12 },
};

/** `#rrggbb` com transparência. */
export const alpha = (hex, a) => `${String(hex).slice(0, 7)}${Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0")}`;

function isDark(hex) {
  const m = /^#?([0-9a-f]{6})/i.exec(String(hex ?? ""));
  if (!m) return true;
  const n = parseInt(m[1], 16);
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 128;
}

/** As cores do notch: as do Electron, escuras ou claras conforme o fundo do tema do app. */
export function paletteFor(t) {
  const p = isDark(t?.background) ? DARK : LIGHT;
  return { ...p, raise: alpha(p.ink, p.a.raise), line: alpha(p.ink, p.a.line), line2: alpha(p.ink, p.a.line2), track: alpha(p.ink, 0.08), hover: alpha(p.ink, 0.08) };
}

/**
 * Um tema do app com as cores do notch, para as peças que desenham com `theme()` (o cartão de responder,
 * os limites, as sessões): no corpo preto elas ficam no desenho do Electron (o botão principal âmbar, as
 * caixas e as linhas em tinta translúcida).
 */
export function notchTheme(t, c) {
  return {
    ...t,
    background: c.dark ? "#0c0c10" : "#ffffff",
    surface: c.body,
    popover: c.dark ? "#111116" : "#ffffff",
    raised: alpha(c.ink, c.dark ? 0.045 : 0.04),
    hover: c.hover,
    selected: alpha(c.ink, 0.1),
    border: c.line,
    input: c.line2,
    foreground: c.text,
    muted: c.text2,
    dim: c.muted,
    solid: c.amber,
    solid_foreground: "#1a1406",
    blocked: c.amber,
  };
}

const clamp01 = (x) => Math.max(0, Math.min(1, x));

/** A cor do número: azul (5 h) ou verde (semana) até a metade, âmbar, vermelho no fim — a escala da statusline. */
export function tierColor(c, kind, used) {
  const tier = rateTier(used);
  if (tier === "high") return c.high;
  if (tier === "mid") return c.mid;
  return kind === "five" ? c.lowBlue : c.lowGreen;
}

const ctxColor = (c, pct) => {
  const tier = ctxTier(pct);
  return tier === "high" ? c.high : tier === "mid" ? c.mid : tier === "low" ? c.lowGreen : c.muted;
};

/** Os dois limites da barra: o 5h e o 7d (com "reiniciou" quando a janela rolou). */
export function limitsOf(snap) {
  const windows = snap?.limits?.windows ?? [];
  return { five: windows.find((x) => x.id === "five_hour") ?? null, week: windows.find((x) => x.id === "seven_day") ?? null };
}

// ── Desenho ────────────────────────────────────────────────────────────────────────────────────────
const paint = (path, color) => globalThis.window.paint_path(path, color);

/** Um arco de `frac` da volta, a partir do alto, no sentido do relógio. */
function arcPath(cc, r, frac, width) {
  const p = PathBuilder.stroke(width).move_to(cc, cc - r);
  if (frac >= 0.999) return p.arc_to(r, r, 0, false, true, cc, cc + r).arc_to(r, r, 0, false, true, cc, cc - r).build();
  const a = (-90 + 360 * frac) * (Math.PI / 180);
  return p.arc_to(r, r, 0, frac > 0.5, true, cc + r * Math.cos(a), cc + r * Math.sin(a)).build();
}

const layer = (el, size) => el.absolute().top(0).left(0).size(size);

const SIZE = 30;
const C = SIZE / 2;

/**
 * O anel (Bar.tsx): 5h por fora, a semana por dentro, sobre o leito escuro, e a marca do Terminus no centro.
 * O aro de fora diz a atividade — um arco girando enquanto trabalha (1,2 s), âmbar pulsando enquanto espera
 * você (1,7 s) — e a onda (`flash`) que sai dele quando chega um aviso. Leitura antiga: tudo a meia luz.
 * @param {{ five, week, activity, stale, refreshing, flash: { tone, at, go } | null, onClick }} o
 */
export function ring(c, o) {
  const { five, week } = o;
  const box = div().id("notch-ring").relative().size(SIZE).flex_none().cursor_pointer().tooltip(TX.ringTip);
  if (o.onClick) box.on_click(o.onClick);
  box.child(div().absolute().left(C - 13.2).top(C - 13.2).size(26.4).rounded_full().bg(c.bed));
  if (o.activity === "waiting") box.child(layer(paint(arcPath(C, 14.3, 1, 1.3), c.amber), SIZE).loop("opacity", { from: 0.25, to: 1, period: 1700 }));
  else if (o.activity === "busy") box.child(svg("mods/terminus/icons/notch-arc.svg").absolute().top(0).left(0).size(SIZE).text_color(c.text).spin(1200));
  const dim = o.stale ? 0.5 : 1;
  const arcs = div().absolute().top(0).left(0).size(SIZE).opacity(dim);
  arcs.child(layer(paint(arcPath(C, 11.8, 1, 2.4), alpha(c.ink, 0.075)), SIZE));
  const f5 = five && !five.rolled ? clamp01((five.used ?? 0) / 100) : 0;
  if (f5 > 0) arcs.child(layer(paint(arcPath(C, 11.8, f5, 2.4), tierColor(c, "five", five.used)), SIZE));
  arcs.child(layer(paint(arcPath(C, 8.6, 1, 1.4), alpha(c.ink, 0.06)), SIZE));
  const f7 = week && !week.rolled ? clamp01((week.used ?? 0) / 100) : 0;
  if (f7 > 0) arcs.child(layer(paint(arcPath(C, 8.6, f7, 1.4), tierColor(c, "week", week.used)), SIZE));
  if (o.refreshing) arcs.loop("opacity", { from: 0.35, to: 1, period: 900 });
  box.child(arcs);
  // a marca do Terminus (o recorte do notch com a luz laranja e o prompt), sempre no centro (o dono, 01/10)
  box.child(image("mods/terminus/icons/notch-mark.svg").absolute().left(C - 7).top(C - 7).size(14).opacity(dim));
  // a onda: um aro que cresce e some em 1 s (ease-out), na cor do aviso
  if (o.flash) {
    const color = o.flash.tone === "waiting" ? alpha(c.amber, 0.95) : o.flash.tone === "limit" ? alpha(c.high, 0.95) : alpha(c.green, 0.95);
    const s = o.flash.go ? SIZE + 18 : SIZE + 4;
    const mo = { duration: 1000, easing: "ease-out" };
    box.child(div().id(`notch-flash-${o.flash.at}`).absolute().left(C - s / 2).top(C - s / 2).w(s).h(s).rounded_full().border_1().border_color(color)
      .opacity(o.flash.go ? 0 : 1).transition("opacity", mo).transition("width", mo).transition("height", mo).transition("left", mo).transition("top", mo));
  }
  return box;
}

/** O traço vertical entre os pedaços da barra. */
export const sep = (c) => div().w(1).h(14).flex_none().rounded(1).bg(c.line2);

/** Pasta e branch (✱ sujo, ↑↓). */
function ident(c, s) {
  const git = s.git;
  return h_flex().id("notch-ident").gap(6).items_center().flex_none().max_w(340).overflow_hidden().tooltip(s.cwd || s.name || "")
    .child(div().flex_none().text_color(c.dir).child(s.dirName || s.name || ""))
    .when(Boolean(git), (el) => el.child(h_flex().gap(4).items_center().flex_none().text_color(c.git)
      .child(svg("mods/terminus/icons/notch-branch.svg").size(10).flex_none().text_color(c.git))
      .child(div().child(git.branch))
      .when(Boolean(git.dirty), (e) => e.child(div().font_bold().text_color(c.dirty).child("✱")))
      .when(git.ahead > 0, (e) => e.child(div().text_size(11).text_color(c.reset).child(`↑${git.ahead}`)))
      .when(git.behind > 0, (e) => e.child(div().text_size(11).text_color(c.reset).child(`↓${git.behind}`)))));
}

const FAMILY = (c, f) => (f === "opus" ? c.opus : f === "sonnet" ? c.sonnet : f === "haiku" ? c.haiku : f === "fable" ? c.fable ?? c.opus : c.other);

/** O modelo (com a etiqueta "1M"), o esforço, ∴ e ↯. */
function modelBits(c, s) {
  const { name, tag } = splitModelLabel(s.model.label);
  return h_flex().gap(6).items_center().flex_none()
    .child(div().font_semibold().text_color(FAMILY(c, s.model.family)).child(name))
    .when(Boolean(tag), (el) => el.child(div().px(4).rounded(5).border_1().border_color(c.line2).text_size(9.5).font_semibold().text_color(c.tokLabel).child(tag)))
    .when(Boolean(s.effort), (el) => el.child(div().font_semibold().text_color(c.effort[s.effort] ?? c.muted).child(s.effort)))
    .when(Boolean(s.thinking), (el) => el.child(div().id("notch-thinking").text_color(c.thinking).tooltip(TX.thinking).child("∴")))
    .when(Boolean(s.fast), (el) => el.child(div().id("notch-fast").font_bold().text_color(c.fast).tooltip(TX.fast).child("↯")));
}

/** O modo num chip colorido: auto âmbar, manual cinza, plano verde-água, aceitar edições violeta, permissão total vermelho. */
function modeChip(c, mode) {
  const col = c.modes[mode] ?? c.modes.other;
  const label = TX.modes[mode] ?? mode;
  const play = mode !== "default" && mode !== "plan" && mode !== "dontAsk" && mode !== "readOnly";
  const icon = play
    ? PathBuilder.fill().move_to(0.5, 1).line_to(4, 4).line_to(0.5, 7).close().move_to(4, 1).line_to(7.5, 4).line_to(4, 7).close().build()
    : PathBuilder.fill().move_to(1.5, 1).line_to(3.2, 1).line_to(3.2, 7).line_to(1.5, 7).close().move_to(4.8, 1).line_to(6.5, 1).line_to(6.5, 7).line_to(4.8, 7).close().build();
  return h_flex().gap(4).items_center().flex_none().h(16).pl(5).pr(6).rounded(6).bg(alpha(col, 0.11)).border_1().border_color(alpha(col, 0.26))
    .text_size(10.5).font_semibold().text_color(col)
    .child(div().relative().size(8).flex_none().child(paint(icon, alpha(col, 0.9)).absolute().top(0).left(0).size(8)))
    .child(label);
}

/** "ctx 120k/200k 60%". */
function ctxBits(c, ctx) {
  return h_flex().gap(1).items_center().flex_none()
    .child(div().mr(4).text_color(c.tokLabel).child("ctx"))
    .child(div().text_color(c.tok).child(fmtTok(ctx.usedTokens)))
    .child(div().mx(1).text_color(c.tokLabel).child("/"))
    .child(div().text_color(c.tok).child(ctx.size ? fmtTok(ctx.size) : "?"))
    .when(ctx.pct != null, (el) => el.child(div().ml(6).font_semibold().text_color(ctxColor(c, ctx.pct)).child(`${Math.round(ctx.pct)}%`)));
}

/** A barrinha do limite: o trilho, o preenchimento na cor da faixa e a marca do ritmo (âmbar se passou). */
function minibar(c, kind, w, now) {
  const p = clamp01((w.used ?? 0) / 100);
  const pc = effectivePace(w, now);
  return div().relative().w(46).h(9).flex_none()
    .child(div().absolute().left(0).top(3).w(46).h(3).rounded(2).bg(alpha(c.ink, 0.08)))
    .child(div().id(`notch-mini-${kind}`).absolute().left(0).top(3).h(3).w(46 * p).rounded(2).bg(tierColor(c, kind, w.used)).transition("width", { duration: 900, easing: "ease-out" }))
    .when(Boolean(pc), (el) => el.child(div().absolute().top(0).left(Math.max(0, Math.min(45, 46 * pc.elapsedFrac - 0.75))).w(1.5).h(9).rounded(1)
      .bg(pc.status === "over" ? c.amber : alpha(c.ink, 0.5))));
}

/** "5h ▬▬ 23% · 2h 10min": o RateBlock do Electron (o ponto âmbar quando o ritmo acaba antes do reset). */
export function rateBlock(c, kind, w, now, { compact = false } = {}) {
  const label = kind === "five" ? "5h" : "7d";
  const reset = compact ? null : fmtReset(w.resetsAt, now);
  const pc = compact ? null : effectivePace(w, now);
  const over = pc?.status === "over" && w.used < 100;
  return h_flex().id(`notch-rate-${kind}`).gap(7).items_center().flex_none()
    .tooltip(over ? TX.overTip : TX.usedTip(Math.round(w.used)))
    .child(div().text_size(11).font_bold().text_color(kind === "five" ? c.fiveLabel : c.weekLabel).child(label))
    .when(!compact, (el) => el.child(minibar(c, kind, w, now)))
    .child(div().font_semibold().text_color(w.rolled ? c.muted : tierColor(c, kind, w.used)).child(w.rolled ? "—" : `${Math.round(w.used)}%`))
    .when(over, (el) => el.child(div().ml(-4).size(5).rounded_full().bg(c.amber)))
    .when(!compact && Boolean(w.rolled || reset?.text), (el) => el.child(div().text_size(11.5).text_color(reset?.warn ? c.high : c.reset).child(w.rolled ? TX.rolled : reset.text)));
}

/** Um chip âmbar com o ponto pulsando ("● 2 pendentes"): clicar mostra de novo. */
export function pendingChip(c, id, label, tip, onClick) {
  return h_flex().id(id).gap(6).items_center().flex_none().h(20).pl(8).pr(9).rounded(10).bg(alpha(c.amber, 0.12)).border_1().border_color(alpha(c.amber, 0.4))
    .text_size(11).font_semibold().text_color(c.amber).cursor_pointer().hover((el) => el.bg(alpha(c.amber, 0.2))).tooltip(tip)
    .on_click(onClick)
    .child(div().size(6).rounded_full().bg(c.amber).loop("opacity", { from: 0.35, to: 1, period: 1400 }))
    .child(label);
}

/**
 * O que a barra mostra depois do anel (BarContent): a conta, a pasta e o branch, outra conta, o modelo, o
 * modo, o contexto, os dois limites (e "há X" com a leitura antiga), a IA com problema, os gatilhos, as
 * pendências escondidas e "⌨ N" (âmbar quando outra sessão espera você).
 * @param {{ snap, now, hidden, onShowPending, triggers, onTriggers }} o
 */
export function barContent(c, o) {
  const { snap, now } = o;
  const out = [];
  if (!snap) return [div().text_color(c.muted).child(o.failed ? TX.failed : TX.loading)];
  // "O que mostrar" (Ajustes): só os limites tira a sessão da barra; só as sessões tira o 5h/7d (o Electron)
  const showSession = o.view !== "limits";
  const showLimits = o.view !== "sessions";
  const s = snap.focus ?? null;
  const { five, week } = limitsOf(snap);
  if (snap.account) out.push(div().flex_none().font_semibold().text_color(c.text).child(snap.account), sep(c));
  if (!showSession) {
    // nada da sessão
  } else if (s) {
    out.push(ident(c, s));
    if (s.otherAccount) out.push(div().flex_none().px(5).rounded_full().bg(alpha(c.amber, 0.14)).border_1().border_color(alpha(c.amber, 0.35)).text_size(10).font_semibold().text_color(c.amber).child(s.otherAccount.name ?? TX.otherAccount));
    // o grupo da sessão, na cor dele (a coroa: ela é a líder)
    if (s.group?.name) {
      const g = o.t ? groupColor(o.t, s.group.color) : c.violet;
      out.push(h_flex().id("notch-group-chip").gap(4).items_center().flex_none().h(17).pl(6).pr(7).rounded(6).bg(alpha(g, 0.11)).border_1().border_color(alpha(g, 0.26))
        .text_size(10.5).font_semibold().text_color(g).tooltip(TX.groupTip(s.group.name, Boolean(s.group.leader)))
        .child(s.group.name).when(Boolean(s.group.leader), (el) => el.child(div().text_size(9).child("♛"))));
    }
    if (s.model) out.push(sep(c), modelBits(c, s));
    if (s.mode) out.push(modeChip(c, s.mode));
    if (s.ctx) out.push(sep(c), ctxBits(c, s.ctx));
  } else out.push(div().flex_none().text_color(c.muted).child(TX.noSessions));
  if (showSession && showLimits) out.push(sep(c));
  const rates = h_flex().gap(16).items_center().flex_none().when(Boolean(snap.limits?.stale), (el) => el.opacity(0.5));
  if (five) rates.child(rateBlock(c, "five", five, now));
  if (week) rates.child(rateBlock(c, "week", week, now));
  if (!five && !week) rates.child(div().text_color(c.muted).child(snap.limits?.note || TX.noLimit));
  if (showLimits) out.push(rates);
  if (showLimits && snap.limits?.stale && snap.limits?.observedAt) out.push(div().flex_none().text_size(11).text_color(c.muted).child(o.agoText ?? ""));
  const a = snap.anthropic ?? (snap.claudeStatus?.state === "incident" ? snap.claudeStatus : null);
  if (a) {
    const col = a.severity === "warn" ? c.amber : c.high;
    out.push(h_flex().id("notch-ai").gap(5).items_center().flex_none().text_size(11.5).font_semibold().text_color(col).tooltip(a.text ?? TX.incident("Claude"))
      .child(div().size(6).rounded_full().bg(col)).child("Claude"));
  }
  if (o.triggers?.enabled) {
    const w = o.triggers.waiting ?? 0;
    out.push(h_flex().id("notch-triggers").gap(4).items_center().flex_none().h(17).px(7).rounded(10).border_1().border_color(w ? alpha(c.violet, 0.45) : c.line2)
      .text_size(10.5).font_semibold().text_color(w ? c.violet : c.muted).cursor_pointer().tooltip(TX.triggersTip(o.triggers.enabled, w))
      .on_click(o.onTriggers).child(TX.triggers(o.triggers.enabled)));
  }
  if (o.hidden > 0) out.push(pendingChip(c, "notch-pending", TX.pending(o.pendingTotal ?? o.hidden), TX.pendingTip, o.onShowPending));
  const total = snap.sessions?.length ?? 0;
  if (total > 0 && showSession) {
    const elsewhere = (snap.counts?.waiting ?? 0) - (s?.state === "waiting" ? 1 : 0);
    out.push(h_flex().id("notch-more").gap(4).items_center().flex_none().h(17).px(7).rounded(10).border_1()
      .border_color(elsewhere > 0 ? alpha(c.amber, 0.45) : c.line2).text_size(10.5).font_semibold().text_color(elsewhere > 0 ? c.amber : c.muted)
      .tooltip(TX.sessionsTip(total, elsewhere > 0 ? elsewhere : 0))
      .child(svg("mods/terminus/icons/notch-terminal.svg").size(10).text_color(elsewhere > 0 ? c.amber : c.muted))
      .child(String(total)));
  }
  return out;
}

/** Os pontinhos da alça (a janela flutuante se arrasta por eles; quem move é o Rust). */
export function grip(c, across = false) {
  const dot = () => div().size(2).rounded_full().bg(c.faint);
  if (across) return v_flex().gap(1.6).flex_none().child(h_flex().gap(3).children([0, 1, 2].map(dot))).child(h_flex().gap(3).children([0, 1, 2].map(dot)));
  return h_flex().gap(1.6).flex_none().w(14).h(26).items_center().justify_center()
    .child(v_flex().gap(3).children([0, 1, 2].map(dot))).child(v_flex().gap(3).children([0, 1, 2].map(dot)));
}

/** O percentual com o rótulo em cima (a aba da lateral). */
function tabRate(c, kind, w) {
  return v_flex().items_center().gap(0)
    .child(div().text_size(8.5).font_bold().text_color(kind === "five" ? c.fiveLabel : c.weekLabel).child(kind === "five" ? "5h" : "7d"))
    .child(div().text_size(12).font_semibold().text_color(w && !w.rolled ? tierColor(c, kind, w.used) : c.muted).child(w && !w.rolled ? `${Math.round(w.used)}%` : "—"));
}

/** Um ponto por sessão, na cor do estado (quem espera vem primeiro), até 6 e "+n". */
function sessionDots(c, snap) {
  const all = snap?.sessions ?? [];
  if (!all.length) return null;
  const order = { waiting: 0, busy: 1, idle: 2 };
  const shown = [...all].sort((a, b) => (order[a.pending ? "waiting" : a.state] ?? 3) - (order[b.pending ? "waiting" : b.state] ?? 3)).slice(0, 6);
  const col = (s) => (s.pending || s.state === "waiting" ? c.amber : s.state === "busy" ? c.green : s.background || s.shells > 0 ? c.violet : c.faint);
  return h_flex().gap(3).items_center().justify_center().flex_wrap().max_w(44)
    .children(shown.map((s) => div().size(5).rounded_full().bg(col(s))))
    .when(all.length > 6, (el) => el.child(div().text_size(8.5).text_color(c.muted).child(`+${all.length - 6}`)));
}

/** A aba da lateral em repouso: o anel, a régua, os dois limites e um ponto por sessão. */
export function sideTab(c, snap, ringEl) {
  const { five, week } = limitsOf(snap);
  return v_flex().size_full().items_center().justify_center().gap(7)
    .child(ringEl)
    .child(div().w(22).h(1).bg(c.line2))
    .child(tabRate(c, "five", five))
    .child(tabRate(c, "week", week))
    .child(sessionDots(c, snap));
}

/** O que as sessões estão fazendo, numa linha (o alto da lateral). */
export function doing(snap) {
  if (!snap) return TX.loading;
  if (!snap.sessions?.length) return TX.noSessions;
  const k = snap.counts ?? {};
  return [k.waiting ? TX.waitingShort(k.waiting) : "", k.busy ? TX.busy(k.busy) : "", k.idle ? TX.idle(k.idle) : ""].filter(Boolean).join(" · ");
}

/** O alto da coluna da lateral aberta: o anel, a conta e o que as sessões fazem, as pendências e os dois limites. */
export function sideHead(c, snap, ringEl, { hidden = 0, onShowPending } = {}) {
  const { five, week } = limitsOf(snap);
  const waiting = snap?.counts?.waiting ?? 0;
  return h_flex().size_full().items_center().gap(10).pl(10).pr(14)
    .child(ringEl)
    .child(v_flex().flex_1().min_w(0)
      .child(div().truncate().font_semibold().text_color(c.text).child(snap?.account || "Claude"))
      .child(div().truncate().text_size(11).text_color(waiting ? c.amber : c.muted).child(doing(snap))))
    .when(hidden > 0, (el) => el.child(pendingChip(c, "notch-side-pending", String(hidden), TX.pendingTip, onShowPending)))
    .child(h_flex().gap(10).items_center().flex_none().child(tabRate(c, "five", five)).child(tabRate(c, "week", week)));
}

/**
 * O aviso passageiro (Toast.tsx): "X terminou · 12 min de trabalho", "X espera você", "3 sessões terminaram",
 * o limite que cruzou 80%/100% e os avisos das automações. O clique vai ao terminal; × fecha.
 * @param {{ events: object[] } | { notice: object }} item
 */
export function toastView(c, item, { onOpen, onClose, id = "notch-toast" } = {}) {
  let icon = "check";
  let text = "";
  let sub = "";
  let tone = "finished";
  let go = false;
  if (item.notice) {
    const n = item.notice;
    tone = n.level === "error" ? "limit" : n.level === "ok" ? "finished" : "auto";
    icon = n.level === "error" ? "alert" : n.level === "ok" ? "check" : "bolt";
    text = n.title ?? "";
    sub = n.body ?? "";
    go = Boolean(n.terminal || n.sessionId);
  } else {
    const events = item.events ?? [];
    const sessions = events.filter((e) => e.kind === "finished" || e.kind === "waiting");
    const first = events[0];
    if (first?.kind === "limit") {
      tone = "limit";
      icon = "alert";
      const name = first.id === "five_hour" ? TX.five : TX.week;
      text = first.level >= 100 ? TX.toast.limitDone(name) : TX.toast.limitAt(Math.round(first.used), name);
    } else if (first?.kind === "info") {
      tone = "auto";
      icon = "bolt";
      text = first.title;
    } else if (first?.kind === "stuck") {
      tone = "limit";
      icon = "alert";
      text = TX.toast.stuck(first.name);
      sub = TX.toast.stuckBody(Math.max(1, Math.round((first.at - first.since) / 60_000)));
      go = true;
    } else if (first?.kind === "reset") {
      tone = "limit";
      icon = "alert";
      text = first.title;
      sub = first.body;
    } else if (first?.kind === "status") {
      tone = first.level === "ok" ? "finished" : "limit";
      icon = first.level === "ok" ? "check" : "alert";
      text = first.level === "ok" ? TX.toast.statusOk : TX.toast.statusBad(first.text);
    } else if (sessions.length > 1) {
      const waiting = sessions.some((e) => e.kind === "waiting");
      tone = waiting ? "waiting" : "finished";
      icon = waiting ? "dot" : "check";
      text = TX.toast.many(sessions.length, waiting);
      sub = sessions.map((e) => e.name).join(" · ");
      go = true;
    } else if (first?.kind === "waiting") {
      tone = "waiting";
      icon = "dot";
      text = TX.toast.waiting(first.name);
      sub = first.waitingFor && first.waitingFor !== "input needed" ? first.waitingFor : "";
      go = true;
    } else if (first) {
      text = TX.toast.finished(first.name);
      sub = first.busyMs && first.busyMs > 60_000 ? TX.toast.worked(fmtDuration(first.busyMs)) : "";
      go = true;
    }
  }
  const col = tone === "waiting" ? c.amber : tone === "limit" ? c.high : tone === "auto" ? c.violet : c.green;
  const glyph = icon === "dot"
    ? div().size(7).rounded_full().bg(c.amber).loop("opacity", { from: 0.35, to: 1, period: 1400 })
    : icon === "check"
      ? svg("mods/terminus/icons/notch-check.svg").size(12).text_color(col)
      : svg(`mods/terminus/icons/${icon === "alert" ? "alert" : "bolt"}.svg`).size(12).text_color(col);
  return h_flex().id(id).h(38).w_full().pl(16).pr(14).gap(9).items_center().text_size(12).whitespace_nowrap()
    .when(go && Boolean(onOpen), (el) => el.cursor_pointer().on_click(onOpen))
    .child(div().size(20).flex_none().rounded_full().bg(alpha(col, 0.14)).flex().items_center().justify_center().child(glyph))
    .child(div().flex_none().font_semibold().text_color(c.text).child(text))
    .when(Boolean(sub), (el) => el.child(div().min_w(0).flex_shrink().truncate().text_color(c.muted).child(sub)))
    .child(div().flex_1())
    .when(go, (el) => el.child(div().flex_none().pl(12).text_size(11).text_color(c.faint).child(TX.toast.go)))
    .child(div().id(`${id}-x`).flex_none().size(22).rounded(7).flex().items_center().justify_center().text_size(15).text_color(c.muted)
      .cursor_pointer().hover((el) => el.bg(c.hover).text_color(c.text)).tooltip(TX.toast.close)
      .on_click((e, cx) => {
        cx.stop_propagation?.();
        onClose?.(e, cx);
      })
      .child("×"));
}
