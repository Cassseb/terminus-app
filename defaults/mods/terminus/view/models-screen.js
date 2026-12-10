// Terminus · a tela `models-screen` (pacote T2): a aba Modelo do gerenciador — o ModelsScreen.tsx do Terminus em
// Electron (0.2.56), refeito em gpui-kit com as medidas do manager.css dele e as cores do tema.
//
//   à esquerda   as sessões do Claude Code e do Antigravity por grupo (as sem grupo no fim), com o modelo e o
//                esforço de agora em cada linha; marcar uma a uma, o grupo inteiro pela caixa dele, ou pelos
//                atalhos: Todas, Nenhuma, Só Claude / Só Antigravity e um por grupo; a busca a partir de 9.
//   à direita    o painel da troca: os atalhos da skill de orquestração (Força, Dia a dia, Economia, Rápido),
//                o modelo, o esforço (o que o modelo não tem, riscado; quem fica de fora do lote, dito), a frase
//                do que vai acontecer ("Trocar para Sonnet 5.5 com esforço high nestas 2 sessões.") com quem
//                recebe, o "Aplicar em N" e a fila ("Na fila", com cancelar).
//
// Toda tela é uma função pura (3.9): `modelsScreen(t, dados, ações, { compact, width })`.
//   dados    { snap, mode, attention, now }   o modo e a fila vêm em `snap.automation` (a parte `automation`, G1)
//   ações    { request(op, payload), openManager(tab), close() }
// "Aplicar em N" é `session.action { sessionIds, action }`: o motor enfileira (o pedido novo substitui o do mesmo
// tipo, nunca por cima de uma pergunta aberta nem do seu rascunho) e responde `{ queued, skipped }`. A conta é de
// view/models-calc.js (roda no Node, com testes); o render só desenha.
//
// O que se marca vem do clique na linha da sessão (T1): `svc.modelsSelected = { sessionIds }` (e o evento
// `models.select`) — a tela lê ao desenhar, marca só essas e zera o recado.
//
// No espelho (decisão D1), "Aplicar" age NA HORA, pelo executor, mas só nas sessões das abas deste Terminus; as de
// fora (do Electron) aparecem apagadas, sem caixa, e a tela diz por quê. Parado: nada se marca nem se aplica.
//
// Movimento (nativo do gpui-kit, sem timer): o que é marcado acende em opacidade; a caixa de marcar enche e o
// traço do "algumas" aparece em opacidade; o contorno violeta do cartão da troca acende quando há o que aplicar;
// as frases de baixo de cada escolha, o resumo de quem recebe e o recado do "Aplicar" abrem e fecham pela altura
// medida (triggers-ui.js `reveal`), então nada pula; o Aplicar esmaece quando não há o que aplicar.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { currentService } from "../service.js";
import { T } from "../texts/models.js";
import { chip } from "./parts.js";
import { queueView } from "./queue.js";
import { groupColor } from "./groups-calc.js";
import * as C from "./models-calc.js";
import { ICON as UI, FADE, alpha, ink, lines, onAccent, stop, reveal, iconButton, pill, card } from "./triggers-ui.js";

const ICON = { ...UI, sliders: "mods/terminus/icons/sliders.svg" };
/** A coluna da direita (o `.gs.mo` do Electron: 340 px); abaixo de tanto, a tela vira uma coluna só. */
const DOCK_W = 340;
const TWO_COLUMNS_FROM = 760;
const LIST_MAX_H = 560;
const LIST_MAX_H_NARROW = 360;

// ── O estado da tela ─────────────────────────────────────────────────────────────────────────────
const ui = {
  /** As sessões marcadas (ids). */
  picked: new Set(),
  model: "keep",
  effort: "keep",
  /** O recado do que o motor aceitou, o erro, e se o pedido está indo. */
  done: null,
  error: null,
  applying: false,
  query: "",
  search: null,
  /** Quem recebia da última vez: o resumo continua desenhado enquanto a altura fecha. */
  lastTargets: null,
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
export function resetModelsScreen() {
  if (ui.search) graveyard.push(ui.search);
  Object.assign(ui, { picked: new Set(), model: "keep", effort: "keep", done: null, error: null, applying: false, query: "", search: null, lastTargets: null });
  lastText.clear();
  sweep();
}

function requestOf(actions) {
  if (typeof actions?.request === "function") return actions.request;
  return (op, payload) => {
    const svc = currentService();
    return svc ? svc.request(op, payload) : Promise.resolve({ error: T.loading });
  };
}

/** A marcação que veio de fora (o clique no modelo da linha da sessão, T1): marca só essas e zera o recado. */
function consumePreselect(list, mode) {
  const svc = currentService();
  const sel = svc?.modelsSelected;
  if (!sel) return;
  svc.modelsSelected = null;
  const ids = (Array.isArray(sel.sessionIds) ? sel.sessionIds : []).filter((id) => list.some((s) => s.id === id && C.pickable(s, mode)));
  ui.picked = new Set(ids);
  ui.done = null;
  ui.error = null;
}

/** Quem fechou deixa a marca (a sessão que volta não reaparece marcada). */
function prune(list) {
  for (const id of [...ui.picked]) if (!list.some((s) => s.id === id)) ui.picked.delete(id);
}

function pick(next, cx) {
  ui.picked = next;
  ui.done = null;
  ui.error = null;
  cx.notify();
}

function touch(cx) {
  ui.done = null;
  ui.error = null;
  cx.notify();
}

// ── As peças pequenas ────────────────────────────────────────────────────────────────────────────
const fill = (el) => el.absolute().top(0).left(0).right(0).bottom(0);

/** A cor do tema pelo nome (`ansi5`…); a de reserva é a do texto. */
const tone = (t, key) => C.toneOf(t, key);

/** O aviso em cima da tela (o do espelho e o do parado). */
function banner(t, text, id) {
  return h_flex().id(id).gap(8).items_start().px(12).py(9).rounded(10).text_size(12).text_color(t.foreground)
    .bg(ink(t, 0.05)).border_1().border_color(lines(t).line)
    .child(div().pt(1).flex_none().text_color(t.muted).child(svg(ICON.alert).size(12)))
    .child(div().min_w(0).child(text));
}

/** A caixa de marcar (15 px): enche com a cor da marca; "algumas" mostra um traço. */
function checkbox(t, id, state, { disabled = false } = {}) {
  const filled = state !== "off";
  return div().id(id).relative().flex_none().size(16).rounded(5).border_1().border_color(filled ? t.accent : ink(t, 0.28))
    .when(disabled, (e) => e.opacity(0.4))
    .child(fill(div()).rounded(4).bg(t.accent).opacity(filled ? 1 : 0).transition("opacity", FADE))
    .child(fill(div()).flex().items_center().justify_center().text_color(onAccent(t)).opacity(state === "on" ? 1 : 0).transition("opacity", FADE)
      .child(svg(ICON.check).size(11)))
    .child(fill(div()).flex().items_center().justify_center().opacity(state === "some" ? 1 : 0).transition("opacity", FADE)
      .child(div().w(8).h(2).rounded(1).bg(onAccent(t))));
}

/** O medidor de esforço (`.emeter`): cinco barrinhas que sobem; as acesas na cor do nível (o ultracode, em violeta). */
function meter(t, level, key, { ultra = false, off = false } = {}) {
  const on = off ? ink(t, 0.1) : ultra ? t.accent : tone(t, key);
  return h_flex().flex_none().items_end().gap(1.5).h(13)
    .children([1, 2, 3, 4, 5].map((i) => div().w(2.5).h(3 + i * 2).rounded(1).bg(i <= level ? on : ink(t, 0.14))));
}

/** Uma pílula de escolha na cor do que ela é (o `.pill.tinted`): ligada, o fundo e a borda tingem; apagada e riscada se o modelo não tem. */
function tonePill(t, id, label, onClick, { on = false, color = null, lead = null, disabled = false, hint = null } = {}) {
  const c = color ?? t.accent;
  const el = h_flex().id(id).flex_none().h(27).px(11).gap(6).items_center().rounded(14).text_size(12).font_medium().whitespace_nowrap()
    .border(1.5)
    .when(on, (e) => e.bg(alpha(c, 0.16)).border_color(alpha(c, 0.72)).text_color(t.foreground))
    .when(!on, (e) => e.bg(ink(t, 0.04)).border_color(ink(t, 0.09)).text_color(disabled ? t.dim : t.muted))
    .on_mouse_down("left", stop)
    .when(Boolean(hint), (e) => e.tooltip(hint))
    .when(Boolean(lead), (e) => e.child(lead))
    .child(div().child(label));
  if (disabled) return el.opacity(0.5).line_through();
  return el.cursor_pointer().hover((s) => (on ? s : s.bg(ink(t, 0.08)).text_color(t.foreground))).on_click((_e, cx) => onClick(cx));
}

/** Uma linha que abre e fecha pela altura (a última frase continua desenhada enquanto fecha); null se nunca houve frase. */
function softLine(id, text, make) {
  if (text) lastText.set(id, text);
  const shown = text ?? lastText.get(id);
  if (!shown) return null;
  return reveal(id, make(shown).id(`${id}-in`), { open: Boolean(text) });
}

const caption = (t, color) => (text) => div().w_full().pt(8).px(2).text_size(11.5).text_color(color ?? t.muted).child(text);

// ── A coluna das sessões ─────────────────────────────────────────────────────────────────────────
function searchField(t, count) {
  const clear = (cx) => {
    ui.query = "";
    if (ui.search) graveyard.push(ui.search);
    ui.search = null;
    cx.notify();
  };
  const frame = (el) => el.flex_1().min_w(0).h(30).px(10).rounded(9).bg(ink(t, 0.045)).border_1().border_color(ink(t, 0.11)).text_size(12);
  const keys = (e, cx) => {
    if (e.key === "escape" && ui.query) {
      clear(cx);
      cx.stop_propagation();
    }
  };
  const box = ui.search
    ? h_flex().id("mo-search-box").flex_1().min_w(0).on_key_down(keys)
      .child(frame(Input.new(ui.search)).text_color(t.foreground).focus((s) => s.border_color(alpha(t.accent, 0.75))))
    : frame(h_flex().id("mo-search-fake")).items_center().text_color(ui.query ? t.foreground : t.dim).cursor_pointer()
      .tooltip(T.searchKeys)
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => {
        sweep();
        const input = InputState.new({ placeholder: T.search(count), value: ui.query });
        input.on("change", (_e, cx) => {
          ui.query = input.value();
          cx.notify();
        });
        ui.search = input;
        cx.notify();
        input.focus();
        cx.timer.after(80, () => input.focus());
      })
      .child(div().min_w(0).truncate().child(ui.query || T.search(count)));
  return h_flex().gap(6).items_center()
    .child(svg(ICON.search).size(12).flex_none().text_color(t.dim))
    .child(box)
    .when(Boolean(ui.query), (e) => e.child(iconButton(t, "mo-search-x", ICON.x, (cx) => clear(cx), { tip: T.clearSearch, size: 26 })));
}

/** A fileira de atalhos de marcar: Todas, uma por grupo, Só Claude / Só Antigravity, Nenhuma e o contador. */
function quickRow(t, shortcuts, n, total) {
  const dot = (c) => div().size(7).rounded_full().flex_none().bg(c);
  return h_flex().gap(6).flex_wrap().items_center()
    .children(shortcuts.map((s) => pill(t, `mo-q-${s.id}`, s.kind === "group"
      ? h_flex().gap(6).items_center().child(dot(groupColor(t, s.color))).child(div().child(s.label)).child(div().text_size(10.5).text_color(t.muted).child(String(s.count)))
      : h_flex().gap(6).items_center().child(div().child(s.label)).child(div().text_size(10.5).font_bold().text_color(t.muted).child(String(s.count))),
    (cx) => pick(new Set(s.ids), cx), { on: s.on, disabled: s.ids.length === 0, hint: s.tip ?? null })))
    .child(div().id("mo-q-none").flex_none().h(27).px(11).flex().items_center().rounded(14).text_size(12).font_medium().text_color(t.muted)
      .opacity(n > 0 ? 1 : 0.45).transition("opacity", FADE)
      .when(n > 0, (e) => e.cursor_pointer().hover((s) => s.bg(ink(t, 0.07)).text_color(t.foreground)).on_click((_e, cx) => pick(new Set(), cx)))
      .on_mouse_down("left", stop)
      .child(T.none))
    .child(div().flex_1())
    .child(div().flex_none().text_size(11).text_color(t.muted).child(T.picked(n, total)));
}

/** O modelo e o esforço de agora em uma sessão (`ModelBits compact`). */
function modelBits(t, s) {
  const m = C.rowModel(s);
  if (!m) return div().text_size(11.5).text_color(t.muted).child(T.unknownModel);
  const level = C.EFFORT_LEVEL[m.effort] ?? 0;
  return h_flex().gap(6).items_center().flex_none()
    .child(div().text_size(11.5).font_medium().text_color(m.family ? tone(t, C.MODEL_TONE[m.family]) : t.foreground).whitespace_nowrap().child(m.name))
    .when(Boolean(m.tag), (e) => e.child(chip(m.tag, t.dim, t)))
    .when(Boolean(m.effort), (e) => e.child(h_flex().gap(4).items_center()
      .child(div().text_size(11).text_color(t.muted).child(m.effort))
      .when(level > 0, (x) => x.child(meter(t, level, m.effort, { ultra: m.effort === "ultracode" })))));
}

function stateMark(t, s) {
  const waiting = s.state === "waiting" || Boolean(s.pending);
  const dot = div().size(8).rounded_full().flex_none();
  if (waiting) return dot.bg(t.blocked);
  if (s.state === "busy") return dot.bg(t.working);
  return dot.border(1.5).border_color(t.idle ?? t.dim);
}

function sessionRow(t, s, on, reason, onToggle) {
  const free = reason == null;
  const agy = s.agent === "agy";
  const el = h_flex().id(`mo-row-${s.id}`).relative().flex_none().gap(9).items_center().px(6).py(5).rounded(9).text_size(12)
    .tooltip(free ? T.rowTip(s.cwd ?? "") : T.outsideTip)
    .child(fill(div()).rounded(9).bg(alpha(t.accent, 0.11)).opacity(on ? 1 : 0).transition("opacity", FADE))
    .child(checkbox(t, `mo-row-${s.id}-cb`, on ? "on" : "off", { disabled: !free }))
    .child(stateMark(t, s))
    .child(h_flex().flex_1().min_w(0).items_center()
      .child(div().flex_shrink_1().min_w(0).truncate().font_semibold().text_color(t.foreground).child(s.name))
      .when(Boolean(s.dirName), (e) => e.child(div().flex_shrink_1().min_w(0).truncate().text_color(t.muted).child(` · ${s.dirName}`))))
    .when(!free, (e) => e.child(div().flex_none().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.dim).child(T.outside)))
    .child(chip(agy ? T.agent.agy : T.agent.claude, agy ? t.ansi4 : t.muted, t))
    .child(modelBits(t, s));
  if (!free) return el.opacity(0.5);
  return el.cursor_pointer().hover((e) => e.bg(ink(t, 0.04)))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => onToggle(cx));
}

function sectionBlock(t, sec, rows, mode) {
  const st = C.sectionState(sec, ui.picked, mode);
  const l = lines(t);
  const head = h_flex().id(`mo-sec-${sec.id}-head`).gap(8).items_center().px(2).pb(6).pt(2).text_size(12.5)
    .child(checkbox(t, `mo-sec-${sec.id}-cb`, st.all ? "on" : st.some ? "some" : "off", { disabled: st.ids.length === 0 }))
    .when(Boolean(sec.color), (e) => e.child(div().w(3).h(14).rounded(2).flex_none().bg(groupColor(t, sec.color))))
    .child(div().min_w(0).truncate().font_semibold().child(sec.name))
    .child(div().flex_none().text_color(t.muted).child(String(sec.list.length)));
  const headEl = st.ids.length
    ? head.cursor_pointer().on_mouse_down("left", stop).on_click((_e, cx) => pick(C.pickedBySection(ui.picked, st.ids, st.all), cx))
    : head;
  return v_flex().id(`mo-sec-${sec.id}`).flex_none().px(10).pt(8).pb(6).rounded(12).bg(l.raise).border_1().border_color(l.line)
    .child(headEl)
    .children(rows);
}

function listColumn(t, mode, list, others, sections, two) {
  const total = list.filter((s) => C.pickable(s, mode)).length;
  const chosen = C.chosenOf(list, ui.picked, mode);
  const shortcuts = C.shortcutsOf(list, sections, ui.picked, mode, T);
  const shown = sections
    .map((sec) => ({ sec, rows: sec.list.filter((s) => C.matches(s, ui.query)) }))
    .filter((x) => x.rows.length);
  const body = shown.map(({ sec, rows }) => sectionBlock(t, sec, rows.map((s) => sessionRow(t, s, ui.picked.has(s.id) && C.pickable(s, mode), C.pickReason(s, mode), (cx) => pick(C.toggled(ui.picked, s.id), cx))), mode));
  const empty = !list.length
    ? div().id("mo-empty").px(4).py(12).text_size(12).text_color(t.muted).child(T.empty)
    : !shown.length ? div().id("mo-nomatch").px(4).py(12).text_size(12).text_color(t.muted).child(T.noMatch(ui.query)) : null;
  const scroller = v_flex().id("mo-sections").gap(10).min_w(0).max_h(two ? LIST_MAX_H : LIST_MAX_H_NARROW).overflow_y_scrollbar()
    .children(body)
    .when(Boolean(empty), (e) => e.child(empty));
  return v_flex().gap(10).min_w(0).flex_1()
    .child(quickRow(t, shortcuts, chosen.length, total))
    .when(list.length > C.SEARCH_FROM, (e) => e.child(searchField(t, list.length)))
    .child(scroller)
    .when(others.length > 0, (e) => e.child(div().id("mo-others").text_size(11.5).text_color(t.muted).px(2).child(T.others(others.map((s) => s.name).join(", ")))));
}

// ── O painel da troca ────────────────────────────────────────────────────────────────────────────
function presetsCard(t, plan) {
  const l = lines(t);
  const cell = (p) => {
    const on = plan.preset === p.id;
    return v_flex().id(`mo-preset-${p.id}`).flex_1().min_w(0).gap(2).px(10).py(8).rounded(10)
      .bg(on ? alpha(t.accent, 0.13) : ink(t, 0.04)).border_1().border_color(on ? alpha(t.accent, 0.5) : l.line)
      .cursor_pointer().hover((s) => (on ? s : s.bg(ink(t, 0.07))))
      .on_mouse_down("left", stop)
      .tooltip(p.hint)
      .on_click((_e, cx) => {
        ui.model = p.model;
        ui.effort = p.effort;
        touch(cx);
      })
      .child(div().text_size(12.5).font_bold().text_color(t.foreground).child(p.label))
      .child(div().truncate().text_size(10.5).text_color(t.muted).child(p.hint.split(" — ")[0]));
  };
  const rows = [];
  for (let i = 0; i < T.presetList.length; i += 2) rows.push(h_flex().gap(6).children(T.presetList.slice(i, i + 2).map(cell)));
  return card(t, "mo-presets-card", T.presets, { hint: T.presetsHint }, [v_flex().gap(6).children(rows)]);
}

function modelCard(t, plan) {
  const pills = plan.models.map((m) => {
    const color = m.tone ? tone(t, m.tone) : null;
    return tonePill(t, `mo-model-${m.value}`, m.label, (cx) => {
      ui.model = m.value;
      touch(cx);
    }, { on: plan.model === m.value, color, hint: m.hint, lead: color ? div().size(7).rounded_full().flex_none().bg(color) : null });
  });
  const cap = plan.model !== "keep" ? plan.hints[plan.target] ?? plan.hints[plan.model] ?? null : null;
  return card(t, "mo-model-card", T.modelTitle[plan.kind], {}, [
    h_flex().flex_wrap().gap(6).children(pills),
    softLine("mo-model-cap", cap, caption(t)),
  ]);
}

function effortCard(t, plan) {
  const pills = plan.efforts.map((e) => {
    const color = e.tone ? tone(t, e.tone) : null;
    return tonePill(t, `mo-effort-${e.value}`, e.label, (cx) => {
      ui.effort = e.value;
      touch(cx);
    }, { on: plan.effort === e.value, color: e.ultra ? t.accent : color, hint: e.hint, disabled: e.disabled, lead: e.level > 0 ? meter(t, e.level, e.tone, { ultra: e.ultra, off: e.disabled }) : null });
  });
  const note = plan.noEffort ? T.noEffortCaption(plan.modelName) : plan.effort !== "keep" ? T.effortNote[plan.effort] ?? null : null;
  const skipped = plan.skippedNow.length ? T.skippedNow(plan.skippedNow.map((s) => s.name).join(", "), plan.skippedNow.length > 1, plan.effort) : null;
  return card(t, "mo-effort-card", T.effortTitle, {}, [
    h_flex().flex_wrap().gap(6).children(pills),
    softLine("mo-effort-cap", note, caption(t)),
    softLine("mo-effort-skip", skipped, caption(t, t.ansi3)),
  ]);
}

/** A frase em partes: o texto corrido e, pintados, o modelo e o esforço (um respiro entre as partes). */
function sentenceEl(t, sentence) {
  return h_flex().id("mo-sentence-in").gap(4).flex_wrap().items_baseline().text_size(13).text_color(t.foreground)
    .children(sentence.parts.map((p, i) => {
      if (typeof p === "string") return div().id(`mo-sp-${i}`).child(p);
      const key = p.tone === "model" ? C.MODEL_TONE[p.key] : C.EFFORT_TONE[p.key];
      return h_flex().id(`mo-sp-${i}`).items_baseline()
        .child(div().font_bold().text_color(tone(t, key)).child(p.text))
        .when(Boolean(p.after), (e) => e.child(div().child(p.after)));
    }));
}

function goCard(t, plan, actions, chosen, readOnly, sentence) {
  const l = lines(t);
  const ready = Boolean(plan.action) && plan.n > 0 && !readOnly;
  const targets = plan.action && plan.n > 0 ? C.targetsOf(chosen, T) : null;
  const apply = (cx) => {
    if (!ready || ui.applying) return;
    ui.applying = true;
    ui.done = null;
    ui.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try {
        r = await requestOf(actions)("session.action", { sessionIds: chosen.map((s) => s.id), action: plan.action });
      } catch (e) {
        r = { error: String(e?.message ?? e) };
      }
      ui.applying = false;
      if (r?.error) ui.error = r.error;
      else ui.done = C.doneText(r, T);
      cx.notify();
    });
  };
  const note = plan.isAgyOnly ? T.noteAgy : T.note;
  const label = ui.applying ? T.applying : plan.n > 1 ? T.applyMany(plan.n) : T.apply;
  const live = ready && !ui.applying;
  let button = h_flex().id("mo-apply").h(30).px(13).gap(7).items_center().justify_center().rounded(10).w_full()
    .text_size(12.5).font_semibold().bg(t.accent).text_color(onAccent(t)).whitespace_nowrap()
    .opacity(live ? 1 : 0.45).transition("opacity", FADE)
    .on_mouse_down("left", stop)
    .child(svg(ICON.check).size(12).flex_none())
    .child(div().child(label));
  if (live) {
    button = button.cursor_pointer().hover((s) => s.opacity(0.9)).active((s) => s.opacity(0.8)).on_click((_e, cx) => {
      cx.stop_propagation();
      apply(cx);
    });
  }
  const chipOf = (id, text, strong) => div().id(id).px(9).h(20).flex().items_center().rounded_full().text_size(11)
    .when(strong, (e) => e.text_color(t.muted).bg(ink(t, 0.05)).border_1().border_color(ink(t, 0.11)))
    .when(!strong, (e) => e.text_color(t.dim))
    .child(text);
  if (targets) ui.lastTargets = targets;
  const kept = targets ?? ui.lastTargets;
  const targetsEl = kept
    ? h_flex().id("mo-targets-in").flex_wrap().gap(5).pt(8)
      .children([...kept.names.map((name, i) => chipOf(`mo-target-${i}`, name, true)), ...(kept.more ? [chipOf("mo-target-more", kept.more, false)] : [])])
    : null;
  const doneMsg = softLine("mo-done", ui.done, (text) => h_flex().gap(6).items_start().pt(8).px(2).text_size(11.5).text_color(t.ansi2)
    .child(div().pt(1).flex_none().child(svg(ICON.check).size(11)))
    .child(div().min_w(0).child(text)));
  const errMsg = softLine("mo-error", ui.error, (text) => div().w_full().pt(8).px(2).text_size(11.5).text_color(t.ansi1).child(text));
  return v_flex().id("mo-go").relative().min_w(0).px(14).pt(13).pb(14).rounded(14).bg(l.raise).border_1().border_color(l.line)
    .child(fill(div()).rounded(14).border_1().border_color(alpha(t.accent, 0.5)).opacity(ready ? 1 : 0).transition("opacity", FADE))
    .child(reveal("mo-sentence", sentenceEl(t, sentence), { natural: true }))
    .when(Boolean(targetsEl), (e) => e.child(reveal("mo-targets", targetsEl, { open: Boolean(targets) })))
    .child(div().pt(8).text_size(12).text_color(t.muted).child(note))
    .when(Boolean(errMsg), (e) => e.child(errMsg))
    .when(Boolean(doneMsg), (e) => e.child(doneMsg))
    .child(div().pt(10).child(button));
}

function dock(t, snap, now, plan, chosen, readOnly, actions, sentence) {
  const queue = queueView(t, { snap, now }, actions, { id: "mo-queue" });
  return v_flex().gap(10).min_w(0)
    .child(presetsCard(t, plan))
    .child(modelCard(t, plan))
    .child(effortCard(t, plan))
    .child(goCard(t, plan, actions, chosen, readOnly, sentence))
    .when(Boolean(queue), (e) => e.child(queue));
}

/**
 * A aba Modelo.
 * @returns o elemento (sempre: sem o motor, o "ainda carregando").
 */
export function modelsScreen(t, data, actions, opts = {}) {
  const snap = data?.snap ?? null;
  const auto = snap?.automation ?? null;
  const now = data?.now ?? Date.now();
  if (!snap || !auto) return v_flex().id("mo").p(16).child(banner(t, T.loading, "mo-loading"));
  const mode = C.modeOf(auto);
  const { list, others } = C.splitSessions(snap.sessions ?? []);
  consumePreselect(list, mode);
  prune(list);
  const chosen = C.chosenOf(list, ui.picked, mode);
  const plan = C.planOf(chosen, ui.model, ui.effort, T);
  const sentence = C.sentenceOf(plan, T);
  const sections = C.sectionsOf(list, auto.groups ?? [], T);
  const readOnly = mode !== "owner" && mode !== "mirror";

  const width = opts.width ?? 900;
  const two = width >= TWO_COLUMNS_FROM;
  const notice = mode === "parked" ? banner(t, T.parked, "mo-parked") : mode === "mirror" ? banner(t, T.mirror, "mo-mirror") : null;
  const left = listColumn(t, mode, list, others, sections, two);
  const right = dock(t, snap, now, plan, chosen, readOnly, actions, sentence);
  return v_flex().id("mo").gap(14).p(16).min_w(0)
    .when(Boolean(notice), (e) => e.child(notice))
    .child(two
      ? h_flex().gap(18).items_start().min_w(0).child(left).child(div().w(DOCK_W).flex_none().child(right))
      : v_flex().gap(14).min_w(0).child(left).child(right));
}
