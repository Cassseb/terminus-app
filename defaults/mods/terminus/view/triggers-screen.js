// Terminus · a tela `triggers-screen` (pacote T1): a aba Gatilhos do gerenciador — o TriggersScreen.tsx do
// Terminus em Electron (0.2.56), refeito em gpui-kit com as medidas do manager.css dele.
//
//   à esquerda   todos os gatilhos (os ligados em cima; os desligados recolhíveis), cada um com a condição curta,
//                o que faz, se é automático, quantas sessões já passaram do limiar e quantos avisos esperam você,
//                com o liga-desliga na própria linha; a busca a partir de 6 (↑ ↓ escolhem, Enter abre, Esc limpa);
//                embaixo, os exemplos de um clique.
//   à direita    o escolhido: a frase, "Esperando você" (Rodar agora / Dispensar), "Agora" (uma barra por sessão
//                até o limiar, âmbar quando passou), o último disparo, como ele age e a fila (view/queue.js);
//                Editar, Duplicar e Apagar. Ou o editor em passos: Quando → Em quais sessões (com "Exceto") →
//                Fazer (com "não subir o esforço"; a mensagem com os anexos da T3) → Como; a frase final e o
//                "Já bate agora em X" antes de salvar.
//
// Toda tela é uma função pura (3.9): `triggersScreen(t, dados, ações, { compact, width })`.
//   dados    { snap, mode, attention, now }   os gatilhos vêm em `snap.automation` (o `view` do motor, G1)
//   ações    { request(op, payload), openManager(tab), close() }
// A conta (o rascunho, a frase, o "já bate", a lista) é de view/triggers-calc.js, que roda no Node; o render só
// desenha (a lista se refaz só quando o retrato, a busca ou o "desligados" mudam).
//
// No espelho e no parado (decisão D1) a tela mostra os gatilhos do Terminus (Electron) SÓ PARA LER e diz por quê:
// sem Novo, Editar, Duplicar, Apagar, liga-desliga, Rodar agora nem Dispensar. O "cancelar" da fila vale só nas
// ações deste Terminus (view/queue.js).
//
// O estado da tela (o escolhido, o rascunho, a busca) fica aqui no módulo, como o das outras telas: as caixas de
// texto (InputState, TextareaState) não podem nascer no render, então nascem no clique que abre o editor (ou na
// caixa da busca), e as que saem só se liberam no evento seguinte.
//
// Movimento (nativo, sem timer): o escolhido e o editor aparecem em opacidade; o que abre e fecha dentro deles
// (o passo "Como", o "Exceto", a linha do "já bate", os desligados, os exemplos, um aviso que sai, o erro) anda
// pela altura medida (triggers-ui.js `reveal`), então nada pula; o liga-desliga e o "Automático / Pedir
// confirmação" correm com mola; as barras de "Agora" andam até o valor novo.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { currentService } from "../service.js";
import { T } from "../texts/triggers.js";
import { METRICS, EFFORT_NAMES, effortsFor, fmtMetric } from "../lib/automation.js";
import { ago } from "./parts.js";
import { queueView } from "./queue.js";
import { attachOf, bindAttach, attachButtons, attachRow, attachDrop } from "./attach.js";
import * as C from "./triggers-calc.js";
import {
  ICON, GHOST_MS, alpha, ink, lines, onAccent, stop, fadeIn, refade, nextPass, reveal, forgetReveal, button, link, iconButton, pill, choice,
  segmented, toggle, tag, countPill, card, hintText, BAR,
} from "./triggers-ui.js";

/** A coluna da esquerda tem largura fixa (a do `.gs`: 250 px); abaixo de tanto, a tela vira uma coluna só. */
const SIDE_W = 250;
const TWO_COLUMNS_FROM = 640;
/** O detalhe ganha duas colunas a partir desta largura (o `.gd-grid` do Electron). */
const GRID_FROM = 600;
const SIDE_COL_W = 280;
const FLASH_MS = 3500;

// ── O estado da tela ─────────────────────────────────────────────────────────────────────────────
const ui = {
  sel: null,
  editing: null,
  editSeq: 0,
  query: "",
  search: null,
  offOpen: null,
  exOpen: false,
  confirmDelete: null,
  flash: null, // { text, bad, at, on }
  saving: false,
  saveError: null,
  lastSaveError: "",
  lastHits: "",
  inputs: { threshold: null, command: null, text: null },
  /** Os anexos da mensagem do editor aberto (attach.js): um controlador por editor. */
  att: null,
  /** O liga-desliga de cada gatilho enquanto o motor não confirma (a linha muda na hora). */
  toggles: new Map(),
  /** "Rodar agora" e "Dispensar" no "Esperando você": noticeId → { kind: 'sending' | 'error', text? }. */
  notices: new Map(),
  /** Os avisos que saíram por clique daqui (somem na hora, antes do retrato). */
  gone: new Set(),
  /** A lista dos avisos do escolhido, para o que sai fechar no lugar (C.withGhosts). */
  noticePlace: { triggerId: null, store: {} },
  /** A largura de uma faixa de "Agora" (medida no primeiro desenho): a barra anda em px, com transição. */
  trackW: 0,
  /** A largura do editor (medida): a fileira de anexos calcula a altura com ela. */
  editorW: 0,
};
// caixas que saíram da tela: só se liberam num evento (release fora do render não é garantido)
const graveyard = [];

function sweep() {
  while (graveyard.length) {
    try {
      graveyard.pop().release();
    } catch {
      // já liberada
    }
  }
}

function bury(...states) {
  for (const s of states) if (s) graveyard.push(s);
}

/** O estado de volta ao começo (os testes). */
export function resetTriggersScreen() {
  bury(ui.search, ui.inputs.threshold, ui.inputs.command, ui.inputs.text);
  Object.assign(ui, {
    sel: null, editing: null, editSeq: 0, query: "", search: null, offOpen: null, exOpen: false, confirmDelete: null, flash: null,
    saving: false, saveError: null, lastSaveError: "", lastHits: "", inputs: { threshold: null, command: null, text: null }, att: null,
    toggles: new Map(), notices: new Map(), gone: new Set(), noticePlace: { triggerId: null, store: {} }, trackW: 0, editorW: 0,
  });
  sweep();
}

function requestOf(actions) {
  if (typeof actions?.request === "function") return actions.request;
  return (op, payload) => {
    const svc = currentService();
    return svc ? svc.request(op, payload) : Promise.resolve({ error: T.loading });
  };
}

/** Um pedido do clique: espera a resposta (nunca lança) e redesenha. */
function ask(actions, cx, op, payload, then) {
  cx.spawn(async (cx) => {
    let r;
    try {
      r = await requestOf(actions)(op, payload);
    } catch (e) {
      r = { error: String(e?.message ?? e) };
    }
    then?.(r ?? {}, cx);
    cx.notify();
  });
}

/** O aviso curto embaixo do cabeçalho do escolhido (o `gd-flash`): fica 3,5 s e fecha pela altura. */
function flash(text, bad, cx) {
  const at = Date.now();
  ui.flash = { text, bad, at, on: true };
  cx.notify();
  cx.timer.after(FLASH_MS, (cx) => {
    if (ui.flash?.at !== at) return;
    ui.flash = { ...ui.flash, on: false };
    cx.notify();
  });
}

// ── O editor: as caixas nascem no clique que o abre ──────────────────────────────────────────────
function startEditing(draft, cx) {
  sweep();
  bury(ui.inputs.threshold, ui.inputs.command, ui.inputs.text);
  const d = { ...draft };
  ui.editing = d;
  const threshold = InputState.new({ value: d.threshold });
  threshold.on("change", (_e, cx) => {
    if (ui.editing) ui.editing = { ...ui.editing, threshold: threshold.value() };
    cx.notify();
  });
  const command = InputState.new({ value: d.command, placeholder: T.commandPlaceholder });
  command.on("change", (_e, cx) => {
    if (ui.editing) ui.editing = { ...ui.editing, command: command.value() };
    cx.notify();
  });
  // a mensagem: o valor de verdade (texto + os caminhos dos anexos no fim) fica em `ui.editing.text`; a caixa
  // mostra só o texto (o molde da T3: attach.js)
  const holder = {};
  ui.att = attachOf(holder, "text", { get: () => ui.editing?.text ?? "", set: (v) => { if (ui.editing) ui.editing = { ...ui.editing, text: v }; } });
  const text = TextareaState.new({ value: ui.att.shown(), placeholder: T.textPlaceholder, rows: 3 });
  try {
    text.set_auto_grow(3, 8);
  } catch {
    // sem crescer sozinho, fica nas 3 linhas
  }
  bindAttach(ui.att, text);
  ui.inputs = { threshold, command, text };
  ui.editSeq += 1;
  ui.saveError = null;
  ui.saving = false;
  ui.confirmDelete = null;
  cx.notify();
}

function closeInputs() {
  bury(ui.inputs.threshold, ui.inputs.command, ui.inputs.text);
  ui.inputs = { threshold: null, command: null, text: null };
  ui.att = null;
  ui.editing = null;
  ui.saving = false;
  ui.saveError = null;
}

function stopEditing(cx, selected = undefined) {
  closeInputs();
  if (selected) ui.sel = selected;
  if (ui.sel) refade(`ts-detail:${ui.sel}`);
  cx.notify();
}

function patch(p, cx) {
  if (!ui.editing) return;
  ui.editing = { ...ui.editing, ...p };
  cx.notify();
}

function save(actions, cx) {
  const d = ui.editing;
  if (!d || ui.saving) return;
  const payload = C.toPayload(d);
  if (!C.validPayload(payload)) return;
  ui.saving = true;
  ui.saveError = null;
  cx.notify();
  ask(actions, cx, "trigger.save", payload, (r, cx) => {
    ui.saving = false;
    if (r.error) {
      ui.saveError = r.error;
      ui.lastSaveError = r.error;
    } else stopEditing(cx, r.id ?? d.id);
  });
}

// ── A coluna da esquerda ─────────────────────────────────────────────────────────────────────────
/** O liga-desliga de agora: o que o dono clicou, até o motor confirmar. */
function enabledOf(tr) {
  const want = ui.toggles.get(tr.id);
  if (want === undefined) return tr.enabled;
  if (want === tr.enabled) {
    ui.toggles.delete(tr.id);
    return tr.enabled;
  }
  return want;
}

function flip(actions, tr, cx) {
  const next = !enabledOf(tr);
  ui.toggles.set(tr.id, next);
  cx.notify();
  ask(actions, cx, "trigger.toggle", { id: tr.id, enabled: next }, (r, cx) => {
    if (!r.error) return;
    ui.toggles.delete(tr.id);
    flash(r.error, true, cx);
  });
}

function pick(id, cx) {
  if (!id) return;
  if (ui.sel !== id || ui.editing) refade(`ts-detail:${id}`);
  ui.sel = id;
  ui.confirmDelete = null;
  if (ui.editing) stopEditing(cx);
  else cx.notify();
}

/** A busca: a caixa de verdade nasce no clique; ↑ ↓ andam pela lista, Enter abre o primeiro, Esc limpa. */
function searchField(t, count, model, current) {
  const clear = (cx) => {
    ui.query = "";
    bury(ui.search);
    ui.search = null;
    cx.notify();
  };
  const keys = (e, cx) => {
    if (e.key === "down" || e.key === "up") pick(C.stepSelection(model.order, current?.id ?? null, e.key === "down" ? 1 : -1), cx);
    else if (e.key === "escape" && ui.query) clear(cx);
    else return;
    cx.stop_propagation();
  };
  const frame = (el) => el.flex_1().min_w(0).h(30).px(10).rounded(9).bg(ink(t, 0.045)).border_1().border_color(ink(t, 0.11)).text_size(12);
  if (ui.search) {
    return h_flex().id("ts-search-box").flex_1().min_w(0).on_key_down(keys)
      .child(frame(Input.new(ui.search)).text_color(t.foreground).focus((s) => s.border_color(alpha(t.accent, 0.75))));
  }
  return frame(h_flex().id("ts-search-fake")).items_center().text_color(ui.query ? t.foreground : t.dim).cursor_pointer()
    .tooltip(T.searchKeys)
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      sweep();
      const input = InputState.new({ placeholder: T.search(count), value: ui.query });
      input.on("change", (_e, cx) => {
        ui.query = input.value();
        cx.notify();
      });
      // Enter: abre o primeiro do que a busca achou
      input.on("submit", (_e, cx) => {
        const m = listOf(currentTriggers, currentNotices);
        if (m.order[0]) pick(m.order[0].id, cx);
      });
      ui.search = input;
      cx.notify();
      input.focus();
      cx.timer.after(80, () => input.focus());
    })
    .child(div().min_w(0).truncate().child(ui.query || T.search(count)));
}

function listItem(t, tr, model, current, editable, actions) {
  const on = enabledOf(tr);
  const active = !ui.editing && current?.id === tr.id;
  const how = C.howOf(tr);
  const cond = C.condOf(tr);
  const over = C.overCount(tr);
  const waiting = model.waitingBy.get(tr.id) ?? 0;
  const l = lines(t);
  const howTone = how === "auto" ? t.accent : how === "ask" ? t.blocked : t.muted;
  return h_flex().id(`ts-item-${tr.id}`).flex_none().gap(10).items_center().px(11).py(10).rounded(12)
    .bg(active ? alpha(t.accent, 0.1) : l.raise).border_1().border_color(active ? alpha(t.accent, 0.45) : l.line)
    .cursor_pointer().when(!active, (e) => e.hover((s) => s.bg(ink(t, 0.05))))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => pick(tr.id, cx))
    .child(toggle(t, `ts-item-${tr.id}-tg`, on, (cx) => flip(actions, tr, cx), { mini: true, tip: on ? T.toggleOn : T.toggleOff, disabled: !editable }))
    .child(v_flex().flex_1().min_w(0).gap(2).opacity(on ? 1 : 0.55).transition("opacity", { duration: 200, easing: "ease-out" })
      .child(h_flex().gap(4).min_w(0).text_size(12.5).font_semibold().text_color(t.foreground)
        .child(div().flex_none().child(cond.label))
        .child(div().flex_none().font_bold().child(cond.value)))
      .child(h_flex().gap(4).min_w(0).text_size(11).text_color(t.muted)
        .child(div().min_w(0).truncate().child(`${C.actionShort(tr.action)} ·`))
        .child(div().flex_none().text_color(howTone).child(T.how[how]))))
    .child(h_flex().gap(5).items_center().flex_none()
      .when(waiting > 0, (e) => e.child(countPill(t, `ts-item-${tr.id}-wait`, waiting, t.blocked, T.pillWaiting)))
      .when(over > 0 && on, (e) => e.child(countPill(t, `ts-item-${tr.id}-over`, over, t.accent, T.pillOver(over)))));
}

/** Um cabeçalho recolhível ("▾ Desligados 3", "▸ Comece por um exemplo 4"). */
function foldHead(t, id, open, label, count, onClick, { mt = 0 } = {}) {
  return h_flex().id(id).flex_none().gap(5).items_center().mt(mt).px(2).text_size(10.5).font_bold().text_color(t.muted)
    .cursor_pointer().hover((s) => s.text_color(t.foreground))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => onClick(cx))
    .child(svg(open ? ICON.down : ICON.right).size(10).flex_none())
    .child(div().flex_1().child(label.toUpperCase()))
    .when(count != null, (e) => e.child(div().text_color(t.dim).child(String(count))));
}

function sideColumn(t, triggers, model, current, editable, actions) {
  const l = lines(t);
  const head = h_flex().h(26).gap(8).items_center().justify_between()
    .child(div().text_size(11).font_bold().text_color(t.muted).child(T.title.toUpperCase()))
    .when(editable, (e) => e.child(button(t, "ts-new", T.newTrigger, (cx) => startEditing(C.blankDraft(), cx), { primary: true, small: true, icon: ICON.plus })));

  const item = (tr) => listItem(t, tr, model, current, editable, actions);
  const offList = v_flex().id("ts-off-list").gap(6).pt(6).children(model.off.map(item));
  const list = v_flex().id("ts-list").gap(6)
    .children(model.on.map(item))
    .when(model.off.length > 0, (e) => e
      .child(foldHead(t, "ts-off-head", model.showOff, T.offSection, model.off.length, (cx) => {
        ui.offOpen = !model.showOff;
        cx.notify();
      }, { mt: 8 }))
      .child(reveal("ts-off", offList, { open: model.showOff, natural: true })))
    .when(model.empty, (e) => e.child(div().text_size(12).text_color(t.muted).child(T.empty)))
    .when(model.noMatch, (e) => e.child(div().text_size(12).text_color(t.muted).child(T.noMatch(ui.query))));

  // os exemplos: abertos quando não há gatilho; com gatilhos, recolhíveis
  const exOpen = model.empty || ui.exOpen;
  const exList = v_flex().id("ts-ex-list").gap(5).pt(5).children(C.EXAMPLES.map((ex) => h_flex().id(`ts-ex-${ex.id}`).gap(6).items_start().px(6).py(5).rounded(8)
    .text_size(11.5).text_color(t.foreground).cursor_pointer().hover((s) => s.bg(ink(t, 0.06)))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => startEditing(C.exampleDraft(ex), cx))
    .child(div().pt(2).flex_none().text_color(t.accent).child(svg(ICON.bolt).size(11)))
    .child(div().min_w(0).child(T.examples[ex.id]))));
  const examples = editable
    ? v_flex().id("ts-examples").px(12).py(10).rounded(12).border_1().border_color(l.line)
      .child(model.empty
        ? div().px(2).text_size(10.5).font_bold().text_color(t.muted).child(T.examplesTitle.toUpperCase())
        : foldHead(t, "ts-examples-head", exOpen, T.examplesTitle, C.EXAMPLES.length, (cx) => {
          ui.exOpen = !ui.exOpen;
          cx.notify();
        }))
      .child(reveal("ts-ex", exList, { open: exOpen, natural: true }))
    : null;

  return v_flex().id("ts-side").gap(12).min_w(0)
    .child(head)
    .when(model.waiting > 0, (e) => e.child(h_flex().id("ts-wait").gap(6).items_center().px(10).py(7).rounded(10).text_size(11.5).font_semibold()
      .text_color(t.blocked).bg(alpha(t.blocked, 0.11))
      .child(svg(ICON.bolt).size(11).flex_none())
      .child(div().min_w(0).child(T.waiting(model.waiting)))))
    .when(model.search, (e) => e.child(h_flex().gap(6).items_center()
      .child(svg(ICON.search).size(12).flex_none().text_color(t.dim))
      .child(searchField(t, triggers.length, model, current))
      .when(Boolean(ui.query), (x) => x.child(iconButton(t, "ts-search-x", ICON.x, (cx) => {
        ui.query = "";
        bury(ui.search);
        ui.search = null;
        cx.notify();
      }, { tip: T.clearSearch, size: 24 })))))
    .child(list)
    .when(Boolean(examples), (e) => e.child(examples));
}

// ── O escolhido ──────────────────────────────────────────────────────────────────────────────────
function detailHead(t, tr, editable, actions) {
  const on = enabledOf(tr);
  const how = C.howOf(tr);
  const howTone = how === "auto" ? t.accent : how === "ask" ? t.blocked : t.muted;
  const l = lines(t);
  const del = ui.confirmDelete === tr.id;
  const tools = editable
    ? h_flex().gap(6).items_center().flex_wrap()
      .child(toggle(t, `ts-detail-${tr.id}-tg`, on, (cx) => flip(actions, tr, cx), { tip: on ? T.toggleOn : T.toggleOff }))
      .child(button(t, "ts-edit", T.edit, (cx) => startEditing(C.fromTrigger(tr), cx), { small: true, icon: ICON.edit }))
      .child(button(t, "ts-duplicate", T.duplicate, (cx) => startEditing(C.duplicateDraft(tr), cx), { small: true, icon: ICON.plus, tip: T.duplicateTip }))
      .child(del
        ? h_flex().id("ts-delete-ask").gap(8).items_center().text_size(12).text_color(t.foreground)
          .child(div().child(T.deleteAsk))
          .child(link(t, "ts-delete-yes", T.deleteYes, (cx) => ask(actions, cx, "trigger.delete", { id: tr.id }, (r, cx) => {
            ui.confirmDelete = null;
            if (r.error) flash(r.error, true, cx);
            else ui.sel = null;
          }), { danger: true }))
          .child(link(t, "ts-delete-no", T.deleteNo, (cx) => {
            ui.confirmDelete = null;
            cx.notify();
          }))
        : iconButton(t, "ts-delete", ICON.trash, (cx) => {
          ui.confirmDelete = tr.id;
          cx.notify();
        }, { tip: T.deleteTip, danger: true }))
    : div().id("ts-readonly-tag").tooltip(T.readOnlyTip).child(tag(t, T.readOnlyTag, t.muted));
  return h_flex().id("ts-head").gap(16).items_start().flex_wrap().px(16).py(14).rounded(14)
    .bg(on ? alpha(t.accent, 0.07) : l.raise).border_1().border_color(on ? alpha(t.accent, 0.28) : l.line)
    .child(v_flex().flex_1().min_w(240).gap(8)
      .child(h_flex().gap(6)
        .child(tag(t, T.how[how], howTone))
        .when(!on, (e) => e.child(tag(t, T.tagOff, t.muted))))
      .child(div().text_size(15).font_semibold().line_height("22px").text_color(t.foreground).child(tr.text ?? "")))
    .child(div().self_center().child(tools));
}

/** Um aviso do "Esperando você": o que bateu, a frase, quem e há quanto tempo, Rodar agora / Dispensar. */
function noticeRow(t, n, first, editable, actions, now) {
  const st = ui.notices.get(n.id) ?? { kind: "idle" };
  const busy = st.kind === "sending";
  const go = (op) => (cx) => {
    ui.notices.set(n.id, { kind: "sending" });
    cx.notify();
    ask(actions, cx, op, { id: n.id }, (r) => {
      if (r.error) ui.notices.set(n.id, { kind: "error", text: r.error });
      else {
        ui.notices.delete(n.id);
        ui.gone.add(n.id);
      }
    });
  };
  return v_flex().id(`ts-notice-${n.id}`).gap(4).pb(2)
    .when(!first, (e) => e.mt(10).pt(10).border_t(1).border_color(lines(t).line))
    .child(h_flex().flex_wrap().gap(4).text_size(12.5).text_color(t.foreground)
      .child(div().font_bold().child(n.title))
      .child(div().child(n.text)))
    .child(div().mb(4).text_size(11.5).text_color(t.muted).child(`${C.noticeWho(n)} · ${ago(n.at, now)}`))
    .when(editable, (e) => e.child(h_flex().gap(6)
      .child(button(t, `ts-notice-${n.id}-run`, busy ? T.running : T.runNow, go("notice.run"), { primary: true, small: true, icon: ICON.check, disabled: busy }))
      .child(button(t, `ts-notice-${n.id}-dismiss`, T.dismiss, go("notice.dismiss"), { small: true, disabled: busy }))))
    .when(!editable, (e) => e.child(div().text_size(11.5).text_color(t.muted).child(T.card.mirrorWhy)))
    .when(st.kind === "error", (e) => e.child(div().text_size(11.5).text_color(t.ansi1).child(st.text)));
}

function noticesCard(t, tr, notices, editable, actions, now) {
  if (ui.noticePlace.triggerId !== tr.id) ui.noticePlace = { triggerId: tr.id, store: {} };
  const visible = notices.filter((n) => !ui.gone.has(n.id));
  const shown = C.withGhosts(ui.noticePlace.store, visible, (n) => n.id, now, GHOST_MS);
  const boxId = `ts-notices-${tr.id}`;
  if (!shown.length) {
    forgetReveal(boxId);
    return null;
  }
  const rows = shown.map((o, i) => reveal(`ts-n-${o.item.id}`, noticeRow(t, o.item, i === 0, editable, actions, now), { open: !o.gone }));
  // o espaço até o cartão de baixo vai DENTRO da caixa que fecha (um `gap` sobraria, e sumiria de uma vez)
  const body = div().id(`ts-notices-pad-${tr.id}`).pb(14).child(card(t, `ts-notices-card-${tr.id}`, T.waitingCard, { hint: T.waitingCardHint, tone: t.blocked }, rows));
  return reveal(boxId, body, { open: visible.length > 0 });
}

function liveBar(t, tr, b) {
  const W = ui.trackW;
  const fill = b.over ? t.ansi3 : alpha(t.accent, 0.75);
  const track = div().id(`ts-bar-${tr.id}-${b.key}-track`).relative().flex_1().min_w(0).h(8).rounded(4).bg(ink(t, 0.07))
    // a largura da faixa: medida uma vez, para a barra andar em px (só px anima)
    .on_size_change((size, cx) => {
      if (Math.abs(size.width - ui.trackW) < 1) return;
      ui.trackW = size.width;
      cx.notify();
    })
    .child(W > 0
      ? div().id(`ts-bar-${tr.id}-${b.key}-fill`).absolute().left(0).top(0).h(8).w(Math.round(b.fill * W)).rounded(4).bg(fill).transition("width", BAR)
      : div().absolute().left(0).top(0).h(8).w(`${b.fill * 100}%`).rounded(4).bg(fill))
    .child(W > 0
      ? div().id(`ts-bar-${tr.id}-${b.key}-mark`).absolute().top(-3).h(14).w(2).left(Math.round(b.mark * W) - 1).rounded(1).bg(t.foreground).opacity(0.55).transition("left", BAR)
      : div().absolute().top(-3).h(14).w(2).left(`${b.mark * 100}%`).rounded(1).bg(t.foreground).opacity(0.55));
  return h_flex().id(`ts-bar-${tr.id}-${b.key}`).gap(10).items_center().text_size(12)
    .child(div().w(150).flex_none().truncate().text_color(t.foreground).child(b.name ?? T.account))
    .child(track)
    .child(div().id(`ts-bar-${tr.id}-${b.key}-val`).w(56).flex_none().text_right().font_semibold().text_color(b.over ? t.ansi3 : t.foreground)
      .tooltip(b.over ? T.barOver : T.barLeft(b.left)).child(b.value));
}

function nowCard(t, tr) {
  const bars = C.liveBars(tr);
  const m = METRICS[tr.metric];
  const on = enabledOf(tr);
  return card(t, "ts-now", T.nowTitle, { hint: m?.kind === "window" ? T.nowHintWindow : T.nowHintSession }, [
    bars.length === 0
      ? div().text_size(12).text_color(t.muted).child(on ? T.nowEmpty : T.nowOff)
      : v_flex().id("ts-bars").gap(8).max_h(340).overflow_y_scrollbar().children(bars.map((b) => liveBar(t, tr, b))),
    hintText(t, `${T.metrics[tr.metric]?.hint ?? m?.hint ?? ""}.`, { mt: 8 }),
  ]);
}

function sideCards(t, tr, snap, actions, now) {
  const m = METRICS[tr.metric];
  const how = C.howOf(tr);
  const f = tr.lastFired;
  const rules = [T.rules[how], m?.kind === "window" ? T.rules.window : T.rules.session, T.rules.restart];
  return [
    card(t, "ts-fired", T.lastFiredTitle, {}, [
      f
        ? h_flex().gap(6).items_center().text_size(12).text_color(t.foreground)
          .child(svg(ICON.clock).size(11).flex_none().text_color(t.muted))
          .child(div().min_w(0).child(T.lastFired(ago(f.at, now), f.sessions ?? [], fmtMetric(tr.metric, f.value))))
        : div().text_size(12).text_color(t.muted).child(T.neverFired),
    ]),
    card(t, "ts-how", T.howTitle, {}, [
      v_flex().gap(4).children(rules.map((r, i) => h_flex().id(`ts-rule-${i}`).gap(6).items_start().text_size(12).text_color(t.muted)
        .child(div().flex_none().child("•"))
        .child(div().min_w(0).child(r)))),
    ]),
    queueView(t, { snap, now }, actions, { id: "ts-queue" }),
  ].filter(Boolean);
}

function detail(t, tr, snap, editable, actions, now, wide) {
  const notices = (snap.automation?.notices ?? []).filter((n) => n.triggerId === tr.id);
  // "Esperando você" traz o espaço dele dentro da caixa que abre e fecha; o resto da coluna tem o gap de sempre
  const waiting = noticesCard(t, tr, notices, editable, actions, now);
  const col2 = sideCards(t, tr, snap, actions, now);
  const col1 = (rest) => v_flex().flex_1().min_w(0)
    .when(Boolean(waiting), (e) => e.child(waiting))
    .child(v_flex().gap(14).min_w(0).children([nowCard(t, tr), ...rest]));
  const grid = wide
    ? h_flex().gap(14).items_start()
      .child(col1([]))
      .child(v_flex().w(SIDE_COL_W).flex_none().gap(14).children(col2))
    : col1(col2);
  // o aviso curto (o `gd-flash`) fica colado no cabeçalho, com o espaço dentro da caixa que abre e fecha
  const fl = ui.flash;
  const flashLine = v_flex().id("ts-flash").pt(10).px(2)
    .child(div().text_size(12).text_color(fl?.bad ? t.ansi1 : t.ansi2).child(fl?.text ?? ""));
  return fadeIn(v_flex().id(`ts-detail-${tr.id}`).gap(14).min_w(0)
    .child(v_flex().min_w(0)
      .child(detailHead(t, tr, editable, actions))
      .when(Boolean(fl), (e) => e.child(reveal("ts-flash", flashLine, { open: fl.on }))))
    .child(grid), `ts-detail:${tr.id}`);
}

function welcome(t, editable) {
  return fadeIn(v_flex().id("ts-welcome").gap(10).items_center().px(24).py(40).rounded(14).border_1().border_color(lines(t).line)
    .child(div().text_color(t.accent).child(svg(ICON.bolt).size(22)))
    .child(div().text_size(16).font_semibold().text_color(t.foreground).child(T.welcomeTitle))
    .child(div().max_w(460).text_center().text_size(12.5).text_color(t.muted).child(T.welcome1))
    .child(div().max_w(460).text_center().text_size(12.5).text_color(t.muted).child(T.welcome2))
    .when(editable, (e) => e.child(div().mt(6).child(button(t, "ts-create-first", T.createFirst, (cx) => startEditing(C.blankDraft(), cx), { primary: true, icon: ICON.plus })))), "ts-welcome");
}

// ── O editor em passos ───────────────────────────────────────────────────────────────────────────
function step(t, n, title, body, first = false) {
  return h_flex().id(`ts-step-${n}`).gap(12).items_start().py(12)
    .when(!first, (e) => e.border_t(1).border_color(lines(t).line))
    .child(div().flex_none().mt(1).size(22).rounded_full().flex().items_center().justify_center()
      .text_size(11).font_semibold().text_color(t.accent).bg(alpha(t.accent, 0.12)).child(String(n)))
    .child(v_flex().flex_1().min_w(0)
      .child(div().mb(8).text_size(12.5).font_semibold().text_color(t.foreground).child(title))
      .children(body.filter(Boolean)));
}

const inputLook = (t, el) => el.h(32).px(10).rounded(9).bg(ink(t, 0.045)).border_1().border_color(ink(t, 0.11)).text_size(12.5).text_color(t.foreground)
  .focus((s) => s.border_color(alpha(t.accent, 0.75)));

const row = (...kids) => h_flex().mt(10).gap(10).items_center().flex_wrap().children(kids.filter(Boolean));

function checkbox(t, id, on, label, onClick) {
  return h_flex().id(id).mt(10).gap(8).items_start().cursor_pointer().on_mouse_down("left", stop).on_click((_e, cx) => onClick(cx))
    .child(div().id(`${id}-box`).flex_none().mt(1).size(15).rounded(4).flex().items_center().justify_center()
      .bg(on ? t.accent : ink(t, 0.04)).border_1().border_color(on ? t.accent : ink(t, 0.3)).text_color(onAccent(t))
      .child(div().opacity(on ? 1 : 0).transition("opacity", { duration: 120, easing: "ease-out" }).child(svg(ICON.check).size(11))))
    .child(div().min_w(0).text_size(12).text_color(t.foreground).child(label));
}

/** A mensagem do gatilho com os anexos (o molde da T3): a caixa, Anexar e Colar imagem, e a fileira embaixo. */
function messageBox(t, width) {
  const att = ui.att;
  const box = Textarea.new(ui.inputs.text).w_full().px(11).py(9).rounded(9).bg(ink(t, 0.045)).border_1().border_color(ink(t, 0.11))
    .text_size(12.5).text_color(t.foreground).focus((s) => s.border_color(alpha(t.accent, 0.75)));
  if (!att) return div().mt(10).child(box);
  const data = { att, id: "ts-text-att" };
  return v_flex().id("ts-text").mt(10).w_full()
    .child(attachDrop(div().id("ts-text-drop").w_full().child(box), att))
    .child(h_flex().mt(8).child(attachButtons(t, data, null, {})))
    .child(attachRow(t, data, null, { width }));
}

function editor(t, snap, now, actions, width) {
  const d = ui.editing;
  const groups = snap.automation?.groups ?? [];
  const sessions = snap.sessions ?? [];
  const windows = snap.limits?.windows ?? [];
  const m = METRICS[d.metric] ?? METRICS.ctx;
  const sentence = C.draftSentence(d, snap, groups);
  const hits = sentence.valid ? C.hitsLine(d, snap, groups, now) : null;
  if (hits) ui.lastHits = hits;
  const l = lines(t);
  const inner = Math.max(200, (ui.editorW || width) - 36 - 34);

  // 1. Quando
  const extra = C.extraWindows(windows);
  const when = [
    choice(t, "ts-metric", d.metric, C.metricOptions(windows), (v, cx) => {
      patch(C.withMetric(ui.editing, v, windows), cx);
      ui.inputs.threshold?.set_value(ui.editing.threshold);
    }),
    reveal("ts-window", v_flex().id("ts-window-row").child(row(choice(t, "ts-window", d.windowId, extra.map((w) => ({ value: w.id, label: w.label })), (v, cx) => patch({ windowId: v }, cx)))),
      { open: d.metric === "limit", natural: true }),
    row(
      div().text_size(12.5).text_color(t.muted).child(T.reach),
      ui.inputs.threshold ? inputLook(t, Input.new(ui.inputs.threshold)).w(90) : null,
      div().text_size(12.5).text_color(t.muted).child(C.unitOf(d.metric)),
    ),
    hintText(t, T.metrics[d.metric]?.hint ?? m.hint),
  ];

  // 2. Em quais sessões (com "Exceto")
  const except = C.exceptCandidates(d, sessions, groups);
  const where = [
    choice(t, "ts-scope", C.scopeKey(d.scope), C.scopeOptions(d, sessions, groups), (v, cx) => patch({ scope: C.scopeFromKey(v) }, cx)),
    reveal("ts-except", h_flex().id("ts-except-row").pt(10).gap(6).items_center().flex_wrap()
      .child(div().mr(2).text_size(11.5).text_color(t.muted).child(T.except))
      .children(except.map((s) => {
        const on = d.except.includes(s.id);
        return pill(t, `ts-except-${s.id}`, `${on ? "✕ " : ""}${s.name}`, (cx) => patch(C.toggleExcept(ui.editing, s.id), cx), { on, small: true, except: true, hint: on ? T.exceptOnTip(s.name) : T.exceptOffTip(s.name) });
      })), { open: except.length > 0, natural: true }),
    reveal("ts-window-note", v_flex().id("ts-window-note-row").child(hintText(t, T.windowNote(d.actionKind === "notify", d.metric.includes("five")))),
      { open: m.kind === "window", natural: true }),
  ];

  // 3. Fazer: as pílulas e, embaixo, o que cada ação pede (a altura anda de uma para a outra)
  const parts = [];
  if (d.actionKind === "notify") parts.push(hintText(t, T.notifyHint));
  if (d.actionKind === "text") {
    if (ui.inputs.text) parts.push(messageBox(t, inner));
    parts.push(hintText(t, T.textHint));
  }
  if (d.actionKind === "command") {
    if (ui.inputs.command) parts.push(div().mt(10).child(inputLook(t, Input.new(ui.inputs.command)).w_full()));
    parts.push(hintText(t, T.commandHint));
  }
  if (d.actionKind === "model") {
    parts.push(row(choice(t, "ts-model", d.model, C.MODEL_ORDER.map((k) => ({ value: k, label: T.models[k] })), (v, cx) => patch(C.withModel(ui.editing, v), cx))));
    const efforts = effortsFor(d.model);
    if (!efforts.length) parts.push(hintText(t, T.haikuNoEffort));
    else {
      parts.push(row(
        div().text_size(12).text_color(t.muted).child(T.effortLabel),
        choice(t, "ts-model-effort", d.modelEffort, [
          { value: "", label: T.effortKeep },
          ...C.EFFORT_ORDER.map((k) => ({ value: k, label: EFFORT_NAMES[k], disabled: !efforts.includes(k), hint: efforts.includes(k) ? null : T.effortMissing(T.models[d.model], k) })),
        ], (v, cx) => patch({ modelEffort: v }, cx), { small: true }),
      ));
    }
    parts.push(hintText(t, T.modelHint));
  }
  if (d.actionKind === "effort") {
    parts.push(row(choice(t, "ts-effort", d.effort, C.EFFORT_ORDER.map((k) => ({ value: k, label: EFFORT_NAMES[k] })), (v, cx) => patch({ effort: v }, cx))));
    parts.push(checkbox(t, "ts-only-lower", d.onlyLower, T.onlyLower, (cx) => patch({ onlyLower: !ui.editing.onlyLower }, cx)));
    parts.push(hintText(t, T.effortHint));
  }
  if (d.actionKind === "mode") {
    parts.push(row(choice(t, "ts-mode", d.mode, C.MODE_ORDER.map((k) => ({ value: k, label: T.modes[k] })), (v, cx) => patch({ mode: v }, cx))));
    parts.push(hintText(t, T.modeHint));
  }
  const what = [
    choice(t, "ts-action", d.actionKind, C.ACTION_ORDER.map((k) => ({ value: k, label: T.actions[k] })), (v, cx) => patch({ actionKind: v }, cx)),
    reveal("ts-what", v_flex().id(`ts-what-${d.actionKind}`).pb(1).children(parts.filter(Boolean)), { natural: true }),
  ];

  // 4. Como (some em "Só avisar")
  const how = [
    segmented(t, "ts-how", [{ value: "auto", label: T.auto }, { value: "ask", label: T.ask }], d.auto ? "auto" : "ask", (v, cx) => patch({ auto: v === "auto" }, cx)),
    hintText(t, d.auto ? T.autoHint : T.askHint),
  ];

  const preview = h_flex().id("ts-preview").mt(4).gap(10).items_start().px(14).py(11).rounded(12).bg(alpha(t.accent, 0.07))
    .child(div().pt(3).flex_none().text_color(t.accent).child(svg(ICON.bolt).size(13)))
    .child(v_flex().flex_1().min_w(0)
      .child(div().text_size(12.5).font_medium().line_height("19px").text_color(sentence.valid ? t.foreground : t.muted).child(sentence.text))
      .child(reveal("ts-hits", h_flex().id("ts-hits-row").pt(6).gap(6).items_center().text_size(12).text_color(t.ansi3)
        .child(svg(ICON.alert).size(11).flex_none())
        .child(div().min_w(0).child(hits ?? ui.lastHits)), { open: Boolean(hits), natural: true })));

  const valid = sentence.valid;
  const head = h_flex().gap(12).items_center().mb(6).flex_wrap()
    .child(div().flex_none().text_size(14.5).font_semibold().text_color(t.foreground).child(d.id ? T.editorEdit : T.editorNew))
    .when(!d.id, (e) => e.child(h_flex().flex_1().min_w(0).gap(6).flex_wrap().justify_end().children(C.EXAMPLES.slice(0, 3).map((ex) =>
      h_flex().id(`ts-ex-inline-${ex.id}`).flex_none().h(24).px(9).items_center().rounded(10).text_size(11).text_color(t.muted)
        .bg(ink(t, 0.04)).border_1().border_color(ink(t, 0.11)).cursor_pointer()
        .hover((s) => s.text_color(t.foreground).bg(alpha(t.accent, 0.1)))
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => startEditing({ ...C.exampleDraft(ex) }, cx))
        .child(T.examples[ex.id])))));

  const el = v_flex().id(`ts-editor-${ui.editSeq}`).min_w(0).px(18).pt(16).pb(14).rounded(16).bg(l.raise).border_1().border_color(l.line2)
    .on_size_change((size, cx) => {
      if (Math.abs(size.width - ui.editorW) < 1) return;
      ui.editorW = size.width;
      cx.notify();
    })
    .child(head)
    .child(step(t, 1, T.step.when, when, true))
    .child(step(t, 2, T.step.where, where))
    .child(step(t, 3, T.step.what, what))
    .child(reveal("ts-step-how", v_flex().id("ts-step-how-inner").child(step(t, 4, T.step.how, how)), { open: d.actionKind !== "notify", natural: true }))
    .child(preview)
    .child(reveal("ts-save-error", v_flex().id("ts-save-error-row").pt(10).child(div().text_size(12.5).text_color(t.ansi1).child(ui.saveError ?? ui.lastSaveError)),
      { open: Boolean(ui.saveError), natural: true }))
    .child(h_flex().mt(12).gap(8).justify_end()
      .child(button(t, "ts-cancel", T.cancelEdit, (cx) => stopEditing(cx)))
      .child(button(t, "ts-save", ui.saving ? T.saving : d.id ? T.save : T.create, (cx) => save(actions, cx), { primary: true, icon: ICON.check, disabled: !valid || ui.saving })));
  // o editor aparece suave; ele mesmo mede a largura (a fileira de anexos usa), então o aparecer vai num invólucro
  return fadeIn(div().id(`ts-editor-wrap-${ui.editSeq}`).child(el), `ts-editor:${ui.editSeq}`);
}

// ── A tela ───────────────────────────────────────────────────────────────────────────────────────
// a lista se refaz só quando o retrato, a busca ou o "desligados" mudam (o render só desenha)
const memo = { key: null, triggers: null, notices: null, value: null };
let currentTriggers = [];
let currentNotices = [];
function listOf(triggers, notices) {
  const key = `${ui.query}|${ui.offOpen}`;
  if (memo.triggers !== triggers || memo.notices !== notices || memo.key !== key) {
    memo.value = C.listModel(triggers, notices, { query: ui.query, offOpen: ui.offOpen });
    memo.triggers = triggers;
    memo.notices = notices;
    memo.key = key;
  }
  return memo.value;
}

function banner(t, text, id) {
  return h_flex().id(id).gap(8).items_start().px(12).py(9).rounded(10).text_size(12).text_color(t.foreground)
    .bg(ink(t, 0.05)).border_1().border_color(lines(t).line)
    .child(div().pt(1).flex_none().text_color(t.muted).child(svg(ICON.alert).size(12)))
    .child(div().min_w(0).child(text));
}

/**
 * A aba Gatilhos.
 * @returns o elemento (sempre: sem gatilho, a tela de boas-vindas; sem motor, o "ainda não carregaram").
 */
export function triggersScreen(t, data, actions, opts = {}) {
  nextPass();
  const snap = data?.snap ?? null;
  const auto = snap?.automation ?? null;
  const now = data?.now ?? Date.now();
  if (!snap || !auto) return v_flex().id("ts").p(16).child(banner(t, T.loading, "ts-loading"));
  const editable = C.accessOf(auto).editable;
  // no espelho (ou parado) não há editor: o que estava aberto fecha (as caixas se liberam no próximo clique)
  if (!editable && ui.editing) closeInputs();
  // a escolha que veio de fora (o "Gatilhos" do cartão, a linha da sessão)
  const svc = currentService();
  if (svc?.triggersSelected) {
    ui.sel = svc.triggersSelected;
    svc.triggersSelected = null;
    if (ui.editing) closeInputs();
    refade(`ts-detail:${ui.sel}`);
  }
  const triggers = auto.triggers ?? [];
  const notices = auto.notices ?? [];
  currentTriggers = triggers;
  currentNotices = notices;
  for (const id of [...ui.notices.keys()]) if (!notices.some((n) => n.id === id)) ui.notices.delete(id);
  for (const id of [...ui.gone]) if (!notices.some((n) => n.id === id)) ui.gone.delete(id);
  for (const id of [...ui.toggles.keys()]) if (!triggers.some((x) => x.id === id)) ui.toggles.delete(id);
  const model = listOf(triggers, notices);
  const current = C.currentOf(triggers, ui.sel);

  const width = opts.width ?? 760;
  const two = width >= TWO_COLUMNS_FROM;
  const mainW = two ? width - SIDE_W - 18 - 32 : width - 32;
  const main = ui.editing
    ? editor(t, snap, now, actions, mainW)
    : current
      ? detail(t, current, snap, editable, actions, now, mainW >= GRID_FROM)
      : welcome(t, editable);
  const side = sideColumn(t, triggers, model, current, editable, actions);
  const readOnly = !editable ? banner(t, auto.mode === "parked" ? T.parked : T.mirror, "ts-readonly") : null;

  return v_flex().id("ts").gap(14).p(16).min_w(0)
    .when(Boolean(readOnly), (e) => e.child(readOnly))
    .child(two
      ? h_flex().gap(18).items_start().min_w(0)
        .child(div().w(SIDE_W).flex_none().child(side))
        .child(v_flex().flex_1().min_w(0).child(main))
      : v_flex().gap(14).min_w(0).child(side).child(main));
}
