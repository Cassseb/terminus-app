// Terminus · a tela `setup-screen` (pacote S5): a aba Instalação do gerenciador — o SetupScreen.tsx do Terminus em
// Electron (0.2.56), refeito em gpui-kit com as medidas do manager.css dele (.st, .st-head, .st-counts, .st-filter,
// .st-areas, .st-row, .st-foot) e as cores dele (parts.js `palette`: o verde, o âmbar, o vermelho e o azul do
// "arrumado agora"). O que o doutor conferiu (e, no dono, arrumou) nesta máquina, por área — Claude Code, Codex e
// OpenCode, Antigravity, Sistema e o Terminus —, com o que pede você primeiro, o filtro "Só o que pede atenção",
// "Conferir de novo" e o botão Instalar o Claude Code (só onde o doutor daqui pode instalar).
//
// No espelho, um aviso diz que quem cuida agora é o Terminus (Electron), e a lista é a da última conferência dele.
// S9: logo abaixo, o cartão "Aposentar o Terminus (Electron)" (view/takeover-card.js), com a volta.
//
// Toda tela é uma função pura (3.9): `setupScreen(t, dados, ações, { compact, width })`.
//   dados    { snap (snap.setup, da parte doctor), mode, attention, now }
//   ações    { request(op, payload): 'doctor.run' e 'doctor.action' { action: 'install-claude' } }
//
// Movimento (nativo do gpui-kit, sem timer): o tom do cabeçalho troca por camadas que acendem em opacidade; as linhas
// abrem e fecham pela altura medida (triggers-ui.js `reveal`) quando o filtro muda ou o detalhe cresce, e a primeira
// vez já nascem na altura delas (nada pula); as áreas e as contagens aparecem suaves; o ícone de "Conferir de novo"
// gira enquanto confere. Render barato: as contas saem de setup-calc.js, guardadas enquanto o retrato for o mesmo.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { currentService } from "../service.js";
import { T, IS_EN } from "../texts/doctor.js";
import { palette, ago } from "./parts.js";
import { FADE, alpha, ink, lines, stop, reveal, fadeIn, nextPass, pill, onAccent } from "./triggers-ui.js";
import { setupModel, columnsFor, gridRows } from "./setup-calc.js";
import { takeoverCard } from "./takeover-card.js";

const ICON = {
  shield: "mods/terminus/icons/shield.svg",
  check: "mods/terminus/icons/check-12.svg",
  alert: "mods/terminus/icons/alert-12.svg",
  refresh: "mods/terminus/icons/refresh.svg",
};
/** O clique em "Conferir de novo" fica à vista por tanto tempo, até o retrato dizer que está conferindo. */
const PRESS_MS = 2000;
const PAD = 16;
const GAP = 12;

// ── o estado da tela ─────────────────────────────────────────────────────────────────────────────
const ui = { onlyNeeds: false, pressedUntil: 0, error: null, acting: false };

/** O estado de volta ao começo (os testes). */
export function resetSetupScreen() {
  Object.assign(ui, { onlyNeeds: false, pressedUntil: 0, error: null, acting: false });
}

function requestOf(actions) {
  if (typeof actions?.request === "function") return actions.request;
  return (op, payload) => {
    const svc = currentService();
    return svc ? svc.request(op, payload) : Promise.resolve({ error: T.err.loading });
  };
}

/** As cores do Electron para cada estado (--sc) e para cada tom do cabeçalho (--g). */
const stateColor = (c, s) => (s === "fixed" ? c.sonnet : s === "warn" ? c.mid : s === "error" ? c.high : s === "skip" ? c.faint : c.green);
const toneColor = (c, tone) => (tone === "bad" ? c.high : tone === "warn" ? c.mid : c.green);
/** Os selos das áreas (o `.agent-badge` do Electron). */
const BADGE = {
  claude: (c) => ({ bg: alpha(c.violet, 0.14), fg: c.violet, line: alpha(c.violet, 0.25) }),
  agy: () => ({ bg: "#3b82f624", fg: "#60a5fa", line: "#3b82f640" }),
  codex: () => ({ bg: "#10b98124", fg: "#34d399", line: "#10b98140" }),
  editors: () => ({ bg: "#8b5cf624", fg: "#a78bfa", line: "#8b5cf640" }),
  sys: (c) => ({ bg: alpha(c.ink, 0.08), fg: c.text2, line: null }),
};
const upper = (s) => String(s).toLocaleUpperCase(IS_EN ? "en-US" : "pt-BR");
const fill = (el) => el.absolute().top(0).left(0).right(0).bottom(0);

// ── o cabeçalho ──────────────────────────────────────────────────────────────────────────────────

function countChip(c, id, n, tone, icon, tip) {
  return fadeIn(
    h_flex().id(id).flex_none().h(24).px(9).gap(4).items_center().rounded(12).text_size(12).font_weight(650)
      .text_color(tone).bg(alpha(tone, 0.13)).tooltip(tip)
      .child(svg(icon).size(11).flex_none())
      .child(div().child(String(n))),
    id,
  );
}

function recheckButton(t, busy, onClick) {
  const el = h_flex().id("setup-recheck").flex_none().h(26).px(10).gap(7).items_center().rounded(10)
    .text_size(11.5).font_semibold().whitespace_nowrap().bg(t.accent).text_color(onAccent(t))
    .on_mouse_down("left", stop)
    .child(busy ? svg(ICON.refresh).size(11).flex_none().spin(900) : svg(ICON.refresh).size(11).flex_none())
    .child(div().child(busy ? T.rechecking : T.recheck));
  if (busy) return el.opacity(0.45);
  return el.cursor_pointer().hover((s) => s.opacity(0.9)).active((s) => s.opacity(0.8)).on_click((_e, cx) => {
    cx.stop_propagation();
    onClick(cx);
  });
}

function header(t, c, setup, model, now, onRecheck) {
  const l = lines(t);
  const g = toneColor(c, model.tone);
  const fromElectron = setup?.source === "electron";
  const at = setup?.at ?? null;
  const meta = at
    ? `${fromElectron ? T.head.byElectron(ago(at, now)) : T.head.at(ago(at, now))} · ${fromElectron ? T.head.everyElectron : T.head.every}`
    : `${T.head.never} · ${T.head.every}`;
  // as três cores do tom, uma sobre a outra: a de agora acende (a troca não pula)
  const layers = ["good", "warn", "bad"].map((tone) =>
    fill(div()).id(`setup-head-${tone}`).rounded(14).bg(alpha(toneColor(c, tone), 0.08)).border_1().border_color(alpha(toneColor(c, tone), 0.3))
      .opacity(tone === model.tone ? 1 : 0).transition("opacity", FADE));
  return h_flex().id("setup-head").relative().flex_wrap().items_center().gap(10).px(PAD).py(14).rounded(14).bg(l.raise)
    .children(layers)
    .child(h_flex().relative().gap(12).items_center().min_w(0).flex_1()
      .child(div().flex_none().size(32).rounded(10).flex().items_center().justify_center().bg(alpha(g, 0.16)).text_color(g)
        .child(svg(ICON.shield).size(18)))
      .child(v_flex().min_w(0).gap(2)
        .child(div().text_size(17).font_semibold().text_color(t.foreground).child(T.head[model.headline]))
        .child(div().text_size(12).text_color(c.muted).child(meta))))
    .child(h_flex().relative().flex_none().gap(6).items_center()
      .child(countChip(c, "setup-count-ok", model.count.ok, c.green, ICON.check, T.counts.ok))
      .when(model.count.fixed > 0, (e) => e.child(countChip(c, "setup-count-fixed", model.count.fixed, c.sonnet, ICON.refresh, T.counts.fixed)))
      .when(model.needs > 0, (e) => e.child(countChip(c, "setup-count-need", model.needs, c.mid, ICON.alert, T.counts.need))))
    .child(div().relative().flex_none().child(recheckButton(t, model.busy, onRecheck)));
}

/** Quem cuida da instalação agora (o espelho, o parado, a aposentadoria, a prova): um aviso pequeno, no tom da marca. */
function whoNote(t, c, setup) {
  if (!setup || setup.mode === "loading") return null;
  let title = null;
  let body = null;
  if (setup.mode === "mirror") [title, body] = [T.mirror.title, T.mirror.body];
  else if (setup.mode === "parked") [title, body] = [T.mirror.parkedTitle, T.mirror.parkedBody];
  else if (setup.why === "adopted") [title, body] = [T.mirror.adoptedTitle, T.mirror.adoptedBody];
  else if (setup.why === "own-dir") [title, body] = [T.mirror.ownTitle, T.mirror.ownBody(setup.dataDir ?? "")];
  if (!title) return null;
  const tone = c.violet;
  return fadeIn(
    v_flex().id("setup-who").relative().gap(2).pl(16).pr(14).py(10).rounded(12).bg(alpha(tone, 0.07)).border_1().border_color(alpha(tone, 0.25))
      .child(div().absolute().left(0).top(9).bottom(9).w(3).rounded_r(2).bg(tone))
      .child(div().text_size(12.5).font_semibold().text_color(t.foreground).child(title))
      .child(div().text_size(11.5).text_color(c.muted).child(body)),
    `setup-who-${setup.mode}-${setup.why ?? ""}`,
  );
}

// ── o filtro ─────────────────────────────────────────────────────────────────────────────────────

function pillLabel(c, text, n) {
  return h_flex().gap(6).items_center().child(div().child(text)).child(div().text_size(10.5).font_weight(650).text_color(c.muted).child(String(n)));
}

function filterRow(t, c, model) {
  const pick = (v) => (cx) => {
    if (ui.onlyNeeds === v) return;
    ui.onlyNeeds = v;
    cx.notify();
  };
  return h_flex().id("setup-filter").flex_wrap().gap(6)
    .child(pill(t, "setup-filter-all", pillLabel(c, T.filter.all, model.checks.length), pick(false), { on: !ui.onlyNeeds }))
    .child(pill(t, "setup-filter-needs", pillLabel(c, T.filter.needs, model.needs), pick(true), { on: ui.onlyNeeds, disabled: !model.needs, hint: model.needs ? null : T.filter.nothing }));
}

// ── as áreas ─────────────────────────────────────────────────────────────────────────────────────

function mark(c, state) {
  const sc = stateColor(c, state);
  const box = div().flex_none().size(18).mt(1).rounded_full().flex().items_center().justify_center().bg(alpha(sc, 0.15)).text_color(sc);
  if (state === "skip") return box.text_size(11).child("–");
  return box.child(svg(state === "ok" || state === "fixed" ? ICON.check : ICON.alert).size(11));
}

function installRow(t, c, setup, onInstall) {
  const busy = Boolean(setup?.installing) || ui.acting;
  const btn = h_flex().id("setup-install").flex_none().h(30).px(13).gap(7).items_center().rounded(10).text_size(12.5).font_semibold().whitespace_nowrap()
    .bg(t.accent).text_color(onAccent(t)).on_mouse_down("left", stop)
    .child(div().child(busy ? T.installing : T.install));
  return h_flex().flex_wrap().items_center().gap(8).mt(8).text_size(11.5)
    .child(busy ? btn.opacity(0.45) : btn.cursor_pointer().hover((s) => s.opacity(0.9)).on_click((_e, cx) => {
      cx.stop_propagation();
      onInstall(cx);
    }))
    .child(div().text_color(c.muted).child(T.installHint));
}

function checkRow(t, c, setup, check, { first, onInstall }) {
  const sc = stateColor(c, check.state);
  const quiet = check.state === "ok" || check.state === "skip";
  const row = h_flex().id(`setup-row-${check.id}-in`).items_start().gap(8).px(6).py(7).rounded(9).min_w(0)
    .when(!first, (e) => e.border_t(1).border_color(ink(t, 0.05)))
    .when(check.state === "error", (e) => e.bg(alpha(c.high, 0.06)))
    .child(mark(c, check.state))
    .child(v_flex().flex_1().min_w(0)
      .child(h_flex().flex_wrap().items_baseline().justify_between().gap(10)
        .child(div().min_w(0).text_size(12.5).font_semibold().text_color(c.text).child(check.title))
        .child(div().flex_none().text_size(10.5).font_bold().text_color(quiet ? c.faint : sc).child(upper(T.states[check.state] ?? check.state))))
      .child(div().mt(2).text_size(11.5).text_color(c.muted).child(check.detail || " "))
      .when(check.action === "install-claude" && Boolean(setup?.canInstall), (e) => e.child(installRow(t, c, setup, onInstall))));
  return row;
}

function areaCard(t, c, setup, area, onInstall) {
  const l = lines(t);
  const badge = (BADGE[area.key] ?? BADGE.sys)(c);
  const attention = area.worst === "error" || area.worst === "warn";
  const border = area.worst === "error" ? alpha(c.high, 0.4) : area.worst === "warn" ? alpha(c.mid, 0.35) : l.line;
  const firstShown = area.all.find((x) => area.shown.has(x.id))?.id;
  const card = v_flex().id(`setup-area-${area.key}`).flex_1().min_w(0).px(14).pt(13).pb(14).rounded(14).bg(l.raise).border_1().border_color(border)
    .child(h_flex().items_baseline().flex_wrap().gap(10).mb(10)
      .child(div().flex_none().px(5).rounded(6).text_size(11.5).font_semibold().bg(badge.bg).text_color(badge.fg)
        .when(Boolean(badge.line), (e) => e.border_1().border_color(badge.line))
        .child(T.areas[area.key] ?? area.key))
      .child(div().min_w(0).text_size(11.5).text_color(c.muted).child(attention ? T.areaHint.attention : T.areaHint.fine)))
    .children(area.all.map((check) =>
      reveal(`setup-row-${check.id}`, checkRow(t, c, setup, check, { first: check.id === firstShown, onInstall }), { open: area.shown.has(check.id), natural: true })));
  return fadeIn(card, `setup-area-${area.key}`);
}

function areasGrid(t, c, setup, model, width, onInstall) {
  const cols = columnsFor(Math.max(0, (width ?? 760) - PAD * 2), { gap: GAP });
  const rows = gridRows(model.areas, cols);
  return v_flex().id("setup-areas").gap(GAP).min_w(0)
    .children(rows.map((row, i) => h_flex().id(`setup-areas-${i}`).items_start().gap(GAP).min_w(0)
      .children([
        ...row.map((a) => areaCard(t, c, setup, a, onInstall)),
        // a última linha incompleta guarda o lugar das que faltam (as larguras ficam iguais)
        ...Array.from({ length: cols - row.length }, (_x, j) => div().id(`setup-areas-${i}-gap-${j}`).flex_1().min_w(0)),
      ])));
}

// ── a tela ───────────────────────────────────────────────────────────────────────────────────────

export function setupScreen(t, data, actions, opts = {}) {
  nextPass();
  const c = palette(t);
  const setup = data?.snap?.setup ?? null;
  const now = Number(data?.now) || Date.now();
  const pressed = ui.pressedUntil > now;
  const model = setupModel(setup, { onlyNeeds: ui.onlyNeeds, busy: pressed });
  // o filtro sem nada que pede você volta para "Tudo"
  if (ui.onlyNeeds && !model.needs && model.checks.length) {
    ui.onlyNeeds = false;
    return setupScreen(t, data, actions, opts);
  }
  const request = requestOf(actions);
  const onRecheck = (cx) => {
    ui.pressedUntil = Date.now() + PRESS_MS;
    ui.error = null;
    cx.notify();
    cx.timer.after(PRESS_MS + 50, (cx) => cx.notify());
    cx.spawn(async (cx) => {
      let r;
      try {
        r = await request("doctor.run", {});
      } catch (e) {
        r = { error: String(e?.message ?? e) };
      }
      if (r?.error) ui.error = r.error;
      cx.notify();
    });
  };
  const onInstall = (cx) => {
    if (ui.acting) return;
    ui.acting = true;
    ui.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try {
        r = await request("doctor.action", { action: "install-claude" });
      } catch (e) {
        r = { error: String(e?.message ?? e) };
      }
      ui.acting = false;
      if (r?.error) ui.error = r.error;
      cx.notify();
    });
  };
  const error = ui.error ?? setup?.error ?? null;
  const note = whoNote(t, c, setup);
  // S9: aposentar o Terminus (Electron), e a volta (units/takeover-core.js)
  const takeover = takeoverCard(t, data?.snap?.takeover ?? null, actions, { now });
  return v_flex().id("setup").gap(14).p(PAD).min_w(0)
    .child(header(t, c, setup, model, now, onRecheck))
    .when(Boolean(note), (e) => e.child(note))
    .when(Boolean(takeover), (e) => e.child(takeover))
    .when(model.checks.length > 0, (e) => e.child(filterRow(t, c, model)))
    .when(!model.checks.length, (e) => e.child(div().id("setup-empty").text_size(12).text_color(c.muted).child(model.busy ? T.emptyBusy : T.empty)))
    .when(model.areas.length > 0, (e) => e.child(areasGrid(t, c, setup, model, opts.width, onInstall)))
    .when(Boolean(error), (e) => e.child(div().id("setup-error").text_size(12).text_color(c.high).child(String(error))))
    .child(div().id("setup-foot").text_size(11.5).text_color(c.faint).child(T.foot(setup?.version ?? null)));
}

