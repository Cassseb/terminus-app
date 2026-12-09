// Terminus · a tela `settings-screen` (pacote S7): a aba Ajustes do gerenciador — o SettingsScreen.tsx do Terminus em
// Electron (0.2.56), refeito em gpui-kit com as medidas do manager.css dele e as cores do tema. Só o que é do Terminus:
// o que o Herdr já tem (o tema comum, a fonte, o idioma, o som dos agentes, as atualizações) fica com ele, e aqui há só
// o caminho até lá.
//
//   Aparência     os temas Preto e Vidro (o Herdr acha os outros), o tamanho do texto (o zoom do app, em passos), o que
//                 o painel mostra (Tudo / Só os limites / Só as sessões) e o formato do notch (comandos terminus.notch-*)
//   Avisos        os do Electron: terminou ou espera você, som, 80% e 100%, 10 min antes do reinício, a máquina
//   Respostas     as respostas prontas do cartão: clicar edita, Enter ou sair do campo salva, a lixeira tira
//   Personas      a lista, "Nova persona" e "Abrir a pasta" (os pedidos `persona.*` da parte `personas`)
//   Levar         exportar e importar a configuração (os pedidos `look.export` e `look.import.*`, units/look-core.js)
//   Sobre         o nome, os atalhos do keys.json e o caminho para as atualizações do Herdr
//
// ONDE SE GRAVA: o `terminus.look` do `shared` do app (look.js). A tela escreve direto (`setShared` repinta todas as
// cópias na hora), sem pedido nem espera; o que mexe no app (zoom, tema, notch) é `run(...)` na hora.
//
// Toda tela é uma função pura (3.9): `settingsScreen(t, dados, ações, { compact, width })`.
//   dados    { snap, mode, attention, now }
//   ações    { request(op, payload), openManager(tab), close() }
//
// Movimento (nativo do gpui-kit, sem timer): o realce das escolhas corre por baixo com mola (`spring` em `left`);
// o liga-desliga corre com mola; o anel do tema escolhido acende em opacidade; as linhas das respostas prontas e os
// recados abrem e fecham pela altura medida (triggers-ui.js `reveal`), então nada pula.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { shared, setShared, run, settings, themes, updates, pickFiles, pickFolder } from "herdr";
import { currentService } from "../service.js";
import { T } from "../texts/look.js";
import { QUICK_MAX, VIEWS, SCALES, NOTCH_LAYOUTS, PREF_KEYS, createLookStore, scaleOf } from "../look.js";
import { applyLook } from "../units/look-core.js";
import * as C from "./settings-calc.js";
import { ICON, FADE, GHOST_MS, KNOB_SPRING, alpha, ink, lines, stop, reveal, button, link, iconButton, toggle, card, tag } from "./triggers-ui.js";

const store = createLookStore({ shared, setShared });
const env = { store, run: (name, args) => run(name, args), zoom: () => Number(settings()?.zoom ?? 1) };
/** O que o app mostra depois de um comando (o zoom, o tema, o notch) pode demorar um quadro: a escolha fica à vista até lá. */
const PENDING_MS = 1500;
/** Abaixo desta largura, o rótulo vai em cima do controle. */
const WIDE_FROM = 600;

// ── O estado da tela ─────────────────────────────────────────────────────────────────────────────
const ui = {
  /** As respostas prontas: linhas { key, text, gone?, goneAt? }; null até a primeira vez. */
  rows: null,
  seq: 0,
  /** O que a tela sabe da lista salva (a lista de fora que difere dela refaz as linhas). */
  known: null,
  /** A linha em edição: { key, state, text }. */
  edit: null,
  /** O que se escolheu e o app ainda não mostrou: chave → { value, at }. */
  pend: {},
  /** Os recados de cada seção ({ text, bad } | null) e se há um pedido andando. */
  msg: { personas: null, carry: null },
  busy: { personas: false, carry: false },
  /** A importação esperando o "Importar": { path, file, app, triggers, groups, backups, mine }. */
  preview: null,
  lastPreview: null,
};
// caixas que saíram da tela: só se liberam num evento (release fora do render não é garantido)
const graveyard = [];
/** A última frase de cada linha que abre e fecha: ela continua desenhada enquanto a altura fecha. */
const lastText = new Map();

function sweep() {
  while (graveyard.length) {
    try {
      graveyard.pop().release();
    } catch {
      // já liberada
    }
  }
}

/** O estado de volta ao começo (os testes). */
export function resetSettingsScreen() {
  if (ui.edit) graveyard.push(ui.edit.state);
  Object.assign(ui, { rows: null, seq: 0, known: null, edit: null, pend: {}, msg: { personas: null, carry: null }, busy: { personas: false, carry: false }, preview: null, lastPreview: null });
  lastText.clear();
  sweep();
}

function requestOf(actions) {
  if (typeof actions?.request === "function") return actions.request;
  return (op, payload) => {
    const svc = currentService();
    return svc ? svc.request(op, payload) : Promise.resolve({ error: T.err.loading });
  };
}

/** A escolha que o app ainda não mostrou, ou o que ele mostra (a escolha caduca quando ele a mostra, ou em PENDING_MS). */
function shown(key, actual, now = Date.now()) {
  const p = ui.pend[key];
  if (!p) return actual;
  if (p.value === actual || now - p.at > PENDING_MS) {
    delete ui.pend[key];
    return actual;
  }
  return p.value;
}
function pending(key, value, cx) {
  ui.pend[key] = { value, at: Date.now() };
  cx.timer.after(PENDING_MS + 100, (cx) => cx.notify());
}

// ── As peças ─────────────────────────────────────────────────────────────────────────────────────
const fill = (el) => el.absolute().top(0).left(0).right(0).bottom(0);

/** Uma linha que abre e fecha pela altura (o último texto continua desenhado enquanto fecha); null se nunca houve texto. */
function softLine(id, text, make) {
  if (text) lastText.set(id, text);
  const kept = text ?? lastText.get(id);
  if (!kept) return null;
  return reveal(id, make(kept).id(`${id}-in`), { open: Boolean(text) });
}

/** O recado de uma seção: verde, ou vermelho se deu errado. */
function messageLine(t, id, msg) {
  const text = msg?.text ?? null;
  const bad = msg ? Boolean(msg.bad) : (lastText.get(`${id}-bad`) ?? false);
  if (msg) lastText.set(`${id}-bad`, bad);
  return softLine(id, text, (shownText) => div().w_full().pt(8).px(2).text_size(11.5).text_color(bad ? t.ansi1 : t.ansi2).child(shownText));
}

/** Uma linha de ajuste: o rótulo (e a dica) à esquerda e o controle à direita; estreita, um em cima do outro. */
function row(t, id, label, hint, control, { wide, first = false } = {}) {
  const l = lines(t);
  const head = v_flex().gap(2).min_w(0)
    .child(div().text_size(12.5).font_semibold().text_color(t.foreground).child(label))
    .when(Boolean(hint), (e) => e.child(div().text_size(11.5).text_color(t.muted).child(hint)));
  return (wide ? h_flex().gap(18).items_start() : v_flex().gap(8)).id(id).min_w(0).py(11)
    .when(!first, (e) => e.border_t(1).border_color(l.line))
    .child(wide ? head.w(190).flex_none().pt(4) : head)
    .child(div().min_w(0).when(wide, (e) => e.flex_1()).child(control));
}

/**
 * As escolhas lado a lado com o realce que corre por baixo (o `.seg2` do Electron, com mola). Todas com a mesma
 * largura, para o realce ter onde parar; `value` fora das opções (null) apaga o realce.
 */
function segment(t, id, options, value, onPick, width) {
  const i = options.findIndex((o) => o.value === value);
  return div().id(id).relative().flex_none().p(3).rounded(11).bg(ink(t, 0.045)).border_1().border_color(ink(t, 0.11))
    .child(div().id(`${id}-mark`).absolute().top(3).left(3 + Math.max(0, i) * width).w(width).h(27).rounded(8).bg(alpha(t.accent, 0.2))
      .opacity(i < 0 ? 0 : 1).transition("opacity", FADE).spring("left", KNOB_SPRING))
    .child(h_flex().children(options.map((o) => {
      const on = o.value === value;
      return div().id(`${id}-${o.value}`).w(width).h(27).flex().items_center().justify_center().rounded(8)
        .text_size(12).font_semibold().text_color(on ? t.foreground : t.muted).whitespace_nowrap()
        .on_mouse_down("left", stop)
        .when(Boolean(o.tip), (e) => e.tooltip(o.tip))
        .when(!on, (e) => e.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => onPick(o.value, cx)))
        .child(o.label);
    })));
}

/** O cartão de um tema: uma miniatura (o fundo, a barra lateral e o destaque) e o nome; o anel acende no escolhido. */
function themeCard(t, c, label, tip, onPick) {
  const l = lines(t);
  const el = v_flex().id(`st-theme-${c.id}`).relative().w(132).flex_none().gap(8).p(8).rounded(12).bg(l.raise).border_1().border_color(l.line)
    .on_mouse_down("left", stop)
    .tooltip(c.installed ? tip : T.theme.missing)
    .child(fill(div()).rounded(12).border(1.5).border_color(alpha(t.accent, 0.7)).opacity(c.on ? 1 : 0).transition("opacity", FADE))
    .child(div().relative().h(44).w_full().rounded(8).overflow_hidden().bg(c.colors.background).border_1().border_color(l.line2)
      .child(div().absolute().left(0).top(0).bottom(0).w(14).bg(c.colors.chrome))
      .child(div().absolute().left(22).top(10).size(8).rounded_full().bg(c.colors.accent))
      .child(div().absolute().left(22).top(25).h(3).w(52).rounded(2).bg(alpha(c.colors.foreground, 0.55)))
      .child(div().absolute().left(22).top(32).h(3).w(34).rounded(2).bg(alpha(c.colors.foreground, 0.3))))
    .child(div().px(2).text_size(12).font_semibold().text_color(t.foreground).child(label));
  if (!c.installed) return el.opacity(0.5);
  return el.cursor_pointer().hover((s) => (c.on ? s : s.bg(ink(t, 0.06)))).on_click((_e, cx) => {
    cx.stop_propagation();
    onPick(cx);
  });
}

/** Uma opção que liga e desliga: o nome, a explicação e o interruptor (o `Toggle` do Electron). */
function toggleRow(t, id, [title, hint], on, onClick, { disabled = false, first = false } = {}) {
  return h_flex().id(`${id}-row`).gap(14).items_center().min_w(0).py(11)
    .when(!first, (e) => e.border_t(1).border_color(lines(t).line))
    .child(v_flex().flex_1().min_w(0).gap(2).opacity(disabled ? 0.5 : 1).transition("opacity", FADE)
      .child(div().text_size(12.5).font_semibold().text_color(t.foreground).child(title))
      .when(Boolean(hint), (e) => e.child(div().text_size(11.5).text_color(t.muted).child(hint))))
    .child(toggle(t, id, on, onClick, { disabled }));
}

// ── A aparência ──────────────────────────────────────────────────────────────────────────────────
function lookCard(t, look, wide) {
  const now = Date.now();
  let list = [];
  try {
    list = themes() ?? [];
  } catch {
    list = [];
  }
  const cfg = settings() ?? {};
  const themeNow = shown("theme", typeof cfg.theme === "string" ? cfg.theme : null, now);
  const cards = C.themeCards(list, themeNow);
  const names = { black: [T.theme.black, T.theme.blackTip], glass: [T.theme.glass, T.theme.glassTip] };
  const themes_ = h_flex().gap(10).flex_wrap().items_start()
    .children(cards.map((c) => themeCard(t, c, names[c.id][0], names[c.id][1], (cx) => {
      applyLook(env, "theme", c.name);
      pending("theme", c.name, cx);
      cx.notify();
    })))
    .child(button(t, "st-theme-more", T.theme.more, () => run("app.settings", { section: "look" }), { small: true, tip: T.theme.moreTip }));

  const zoom = Number(cfg.zoom ?? 1);
  const scale = shown("scale", scaleOf(zoom, look.zoomBase), now);
  const scaleOptions = SCALES.map((s) => ({ value: s, label: T.text[s] }));
  const custom = softLine("st-scale-custom", scale == null ? T.text.custom(C.zoomPercent(zoom)) : null, (text) => div().w_full().pt(8).px(2).text_size(11.5).text_color(t.ansi3).child(text));
  const sizes = v_flex().gap(0)
    .child(segment(t, "st-scale", scaleOptions, scale, (v, cx) => {
      applyLook(env, "textScale", v);
      pending("scale", v, cx);
      cx.notify();
    }, 84))
    .when(Boolean(custom), (e) => e.child(custom));

  const viewOptions = VIEWS.map((v) => ({ value: v, label: T.show[v] }));
  const views = segment(t, "st-view", viewOptions, look.view, (v, cx) => {
    applyLook(env, "view", v);
    cx.notify();
  }, 112);

  const layoutNow = shown("notch", C.notchLayoutNow(shared("terminus.notch.layout")), now);
  const layoutOptions = NOTCH_LAYOUTS.map((l) => ({ value: l, label: T.notch[l], tip: T.notch[`${l}Tip`] }));
  const notch = v_flex().gap(8)
    .child(segment(t, "st-notch", layoutOptions, layoutNow, (v, cx) => {
      run(C.notchCommand(v));
      pending("notch", v, cx);
      cx.notify();
    }, 104))
    .child(h_flex().gap(8)
      .child(button(t, "st-notch-hide", T.notch.hide, () => run("terminus.notch-hide"), { small: true, tip: T.notch.hideTip }))
      .child(button(t, "st-notch-off", T.notch.off, () => run("terminus.notch-off"), { small: true, tip: T.notch.offTip })));

  return card(t, "st-look", T.sections.look, { hint: T.hints.look }, [
    row(t, "st-row-theme", T.theme.label, T.theme.hint, themes_, { wide, first: true }),
    row(t, "st-row-scale", T.text.label, T.text.hint, sizes, { wide }),
    row(t, "st-row-view", T.show.label, T.show.hint, views, { wide }),
    row(t, "st-row-notch", T.notch.label, T.notch.hint, notch, { wide }),
  ]);
}

// ── os avisos ────────────────────────────────────────────────────────────────────────────────────
function alertsCard(t, look, snap) {
  const rowFor = (key, first) => toggleRow(t, `st-pref-${key}`, T.alerts[key], look.prefs[key] !== false, (cx) => {
    applyLook(env, key, look.prefs[key] === false);
    cx.notify();
  }, { disabled: key === "sound" && look.prefs.peek === false, first });
  const electron = snap?.electronAlive
    ? reveal("st-alerts-electron", div().id("st-alerts-electron-in").w_full().pt(8).px(2).text_size(11.5).text_color(t.muted).child(T.alerts.electronNote), { natural: true })
    : null;
  return card(t, "st-alerts", T.sections.alerts, {}, [
    ...PREF_KEYS.map((k, i) => rowFor(k, i === 0)),
    div().id("st-alerts-herdr").pt(10).child(link(t, "st-alerts-herdr-link", T.alerts.herdrLink, () => run("app.settings", { section: "alerts" }), { tip: T.alerts.herdr })),
    div().pt(4).px(2).text_size(11.5).text_color(t.muted).child(T.alerts.herdr),
    electron,
  ]);
}

// ── as respostas prontas ─────────────────────────────────────────────────────────────────────────
/** A lista salva de agora: as linhas se refazem se ela mudou por fora (um import) e a tela não está editando. */
function syncRows(list) {
  const key = JSON.stringify(list);
  if (!ui.rows || (!ui.edit && ui.known !== key)) {
    ui.rows = C.rowsOf(list, () => ++ui.seq);
    ui.known = key;
  }
  ui.rows = C.purge(ui.rows, Date.now(), GHOST_MS);
}

/** Grava a lista das linhas; se a limpeza tirou uma repetida, as linhas se refazem. */
function saveRows() {
  const list = C.listOf(ui.rows);
  applyLook(env, "quickReplies", list);
  ui.known = JSON.stringify(list);
  if (!C.sameList(list, C.liveTexts(ui.rows))) ui.rows = C.rowsOf(list, () => ++ui.seq);
}

function stopEditing() {
  const e = ui.edit;
  ui.edit = null;
  if (e) graveyard.push(e.state);
  return e;
}

/** Fecha a linha em edição: o texto novo vale (em branco, a linha sai) e se grava. */
function commitEdit(cx) {
  const e = stopEditing();
  if (!e) return;
  const now = Date.now();
  ui.rows = C.withText(ui.rows, e.key, e.text, now);
  saveRows();
  cx.timer.after(GHOST_MS + 60, (cx) => cx.notify());
  cx.notify();
}

function cancelEdit(cx) {
  const e = stopEditing();
  if (!e) return;
  const r = ui.rows.find((x) => x.key === e.key);
  if (r && !r.text) ui.rows = C.withoutRow(ui.rows, e.key);
  cx.timer.after(GHOST_MS + 60, (cx) => cx.notify());
  cx.notify();
}

function startEdit(row, cx) {
  if (ui.edit?.key === row.key) return;
  if (ui.edit) commitEdit(cx);
  sweep();
  const state = InputState.new({ placeholder: T.quick.placeholder, value: row.text });
  const edit = { key: row.key, state, text: row.text };
  state.on("change", (_e, cx) => {
    edit.text = state.value();
    cx.notify();
  });
  state.on("submit", (_e, cx) => {
    if (ui.edit === edit) commitEdit(cx);
  });
  state.on("blur", (_e, cx) => {
    if (ui.edit === edit) commitEdit(cx);
  });
  ui.edit = edit;
  cx.notify();
  state.focus();
  cx.timer.after(80, () => state.focus());
}

function addRow(cx) {
  if (!C.canAdd(ui.rows)) return;
  if (ui.edit) commitEdit(cx);
  const row = { key: ++ui.seq, text: "" };
  ui.rows = [...ui.rows, row];
  startEdit(row, cx);
}

function removeRow(key, cx) {
  if (ui.edit?.key === key) stopEditing();
  ui.rows = C.withoutRow(ui.rows, key);
  saveRows();
  cx.timer.after(GHOST_MS + 60, (cx) => cx.notify());
  cx.notify();
}

function quickRow(t, r) {
  const editing = ui.edit?.key === r.key;
  const frame = (el) => el.flex_1().min_w(0).h(30).px(10).rounded(9).bg(ink(t, 0.045)).border_1().border_color(ink(t, 0.11)).text_size(12);
  const keys = (e, cx) => {
    if (e.key === "escape" && ui.edit?.key === r.key) {
      cancelEdit(cx);
      cx.stop_propagation();
    }
  };
  const field = editing
    ? h_flex().id(`st-qr-${r.key}-box`).flex_1().min_w(0).on_key_down(keys)
      .child(frame(Input.new(ui.edit.state)).text_color(t.foreground).focus((s) => s.border_color(alpha(t.accent, 0.75))))
    : frame(h_flex().id(`st-qr-${r.key}-text`)).items_center().text_color(r.text ? t.foreground : t.dim).cursor_pointer()
      .tooltip(T.quick.editTip)
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => startEdit(r, cx))
      .child(div().min_w(0).truncate().child(r.text || T.quick.placeholder));
  const inner = h_flex().id(`st-qr-${r.key}-in`).gap(6).items_center().py(2)
    .child(field)
    .child(iconButton(t, `st-qr-${r.key}-x`, ICON.trash, (cx) => removeRow(r.key, cx), { tip: T.quick.remove, danger: true }));
  return reveal(`st-qr-${r.key}`, inner, { open: !r.gone });
}

function quickCard(t, look) {
  syncRows(look.quickReplies);
  const live = C.liveTexts(ui.rows).length;
  const full = !C.canAdd(ui.rows);
  const empty = live === 0 && !ui.edit && !ui.rows.some((r) => !r.gone);
  return card(t, "st-quick", T.sections.quick, { hint: T.hints.quick(QUICK_MAX) }, [
    v_flex().id("st-qr-list").gap(0).children(ui.rows.map((r) => quickRow(t, r))),
    softLine("st-qr-empty", empty ? T.quick.empty : null, (text) => div().w_full().py(4).px(2).text_size(11.5).text_color(t.muted).child(text)),
    div().pt(8).child(button(t, "st-qr-add", T.quick.add, (cx) => addRow(cx), { small: true, icon: ICON.plus, disabled: full, tip: full ? T.quick.full(QUICK_MAX) : null })),
  ]);
}

// ── as personas ──────────────────────────────────────────────────────────────────────────────────
function personasCard(t, snap, actions) {
  const list = Array.isArray(snap?.personas) ? snap.personas : [];
  const act = (op) => (cx) => {
    if (ui.busy.personas) return;
    ui.busy.personas = true;
    ui.msg.personas = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try {
        r = await requestOf(actions)(`persona.${op}`);
      } catch (e) {
        r = { error: String(e?.message ?? e) };
      }
      ui.busy.personas = false;
      ui.msg.personas = r?.error ? { text: r.error, bad: true } : op === "new" ? { text: T.personas.created, bad: false } : null;
      cx.notify();
    });
  };
  const rows = list.map((p) => h_flex().id(`st-persona-${p.id}`).gap(10).items_center().py(6).min_w(0)
    .child(div().flex_none().text_size(12.5).font_semibold().text_color(t.foreground).child(p.title))
    .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(p.description || T.personas.noDescription))
    .when(Boolean(p.custom), (e) => e.child(tag(t, T.personas.mine, t.accent))));
  return card(t, "st-personas", T.sections.personas, { hint: T.hints.personas }, [
    div().w_full().pb(6).text_size(12).text_color(t.muted).child(T.personas.note),
    v_flex().id("st-persona-list").gap(0).max_h(240).overflow_y_scrollbar().children(rows),
    h_flex().gap(8).pt(10)
      .child(button(t, "st-persona-new", ui.busy.personas ? T.personas.working : T.personas.new, act("new"), { small: true, icon: ICON.plus, disabled: ui.busy.personas }))
      .child(button(t, "st-persona-folder", T.personas.folder, act("folder"), { small: true, disabled: ui.busy.personas })),
    messageLine(t, "st-personas-msg", ui.msg.personas),
  ]);
}

// ── levar a configuração ─────────────────────────────────────────────────────────────────────────
function carryCard(t, actions) {
  const request = requestOf(actions);
  const say = (text, bad, cx) => {
    ui.msg.carry = { text, bad };
    cx.notify();
  };
  const exportIt = (cx) => {
    if (ui.busy.carry) return;
    ui.busy.carry = true;
    ui.msg.carry = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const folder = await pickFolder({ prompt: T.carry.exportPrompt });
        if (!folder) return;
        const r = await request("look.export", { folder });
        if (r?.error) say(r.error, true, cx);
        else say(T.carry.exported(r.triggers ?? 0, r.groups ?? 0, r.path ?? ""), false, cx);
      } catch (e) {
        say(String(e?.message ?? e), true, cx);
      } finally {
        ui.busy.carry = false;
        cx.notify();
      }
    });
  };
  const importIt = (cx) => {
    if (ui.busy.carry) return;
    ui.busy.carry = true;
    ui.msg.carry = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const files = await pickFiles({ prompt: T.carry.importPrompt, multiple: false });
        const path = files?.[0];
        if (!path) return;
        const r = await request("look.import.preview", { path });
        if (r?.error) return say(r.error, true, cx);
        ui.preview = { ...r, path };
        ui.lastPreview = ui.preview;
      } catch (e) {
        say(String(e?.message ?? e), true, cx);
      } finally {
        ui.busy.carry = false;
        cx.notify();
      }
    });
  };
  const apply = (cx) => {
    const p = ui.preview;
    if (!p || ui.busy.carry) return;
    ui.busy.carry = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await request("look.import.apply", { path: p.path });
        ui.preview = null;
        if (r?.error) return say(r.error, true, cx);
        const skipped = r.skipped?.length ? T.carry.skipped(r.skipped.join("; ")) : "";
        say((r.mine ? T.carry.importedOnlyMine : T.carry.imported(r.triggers ?? 0, r.groups ?? 0)) + skipped, Boolean(skipped), cx);
      } catch (e) {
        ui.preview = null;
        say(String(e?.message ?? e), true, cx);
      } finally {
        ui.busy.carry = false;
        cx.notify();
      }
    });
  };
  const p = ui.preview ?? ui.lastPreview;
  const ask = p
    ? v_flex().id("st-import-ask").gap(8).mt(10).p(12).rounded(10).bg(ink(t, 0.04)).border_1().border_color(alpha(t.accent, 0.4))
      .child(div().text_size(12.5).font_semibold().text_color(t.foreground).child(T.carry.ask(p.file, p.app)))
      .child(div().text_size(12).text_color(t.muted).child(p.mine ? T.carry.detailMirror(p.backups) : T.carry.detail(p.triggers, p.groups, p.backups)))
      .child(h_flex().gap(8)
        .child(button(t, "st-import-go", ui.busy.carry ? T.carry.working : T.carry.doImport, apply, { small: true, primary: true, disabled: ui.busy.carry }))
        .child(button(t, "st-import-cancel", T.carry.cancel, (cx) => {
          ui.preview = null;
          cx.notify();
        }, { small: true })))
    : null;
  return card(t, "st-carry", T.sections.carry, {}, [
    div().w_full().text_size(12).text_color(t.muted).child(T.carry.note),
    h_flex().gap(8).pt(10)
      .child(button(t, "st-export", T.carry.export, exportIt, { small: true, disabled: ui.busy.carry }))
      .child(button(t, "st-import", T.carry.import, importIt, { small: true, disabled: ui.busy.carry })),
    ask ? reveal("st-importbox", ask, { open: Boolean(ui.preview) }) : null,
    messageLine(t, "st-carry-msg", ui.msg.carry),
  ]);
}

// ── o sobre ──────────────────────────────────────────────────────────────────────────────────────
function aboutCard(t) {
  let version = "";
  try {
    version = String(updates()?.app?.version ?? "");
  } catch {
    version = "";
  }
  return card(t, "st-about", T.sections.about, {}, [
    div().id("st-about-name").text_size(12.5).text_color(t.foreground).child(`Terminus${version ? ` ${version}` : ""} · ${T.about.by}`),
    div().pt(8).text_size(11.5).text_color(t.muted).child(T.about.keys),
    h_flex().gap(8).items_center().pt(8)
      .child(div().text_size(11.5).text_color(t.muted).child(T.about.updates))
      .child(link(t, "st-about-updates", T.about.updatesLink, () => run("app.settings", { section: "updates" }))),
  ]);
}

/**
 * A aba Ajustes.
 * @returns o elemento (sempre).
 */
export function settingsScreen(t, data, actions, opts = {}) {
  const look = store.get();
  const snap = data?.snap ?? null;
  const wide = (opts.width ?? 760) >= WIDE_FROM;
  return v_flex().id("st").gap(14).p(16).min_w(0)
    .child(lookCard(t, look, wide))
    .child(alertsCard(t, look, snap))
    .child(quickCard(t, look))
    .child(personasCard(t, snap, actions))
    .child(carryCard(t, actions))
    .child(aboutCard(t));
}
