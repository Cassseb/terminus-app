// Terminus · a tela `maestro-screen`: a aba Maestro do gerenciador — o MaestroScreen.tsx do Terminus em Electron
// (0.2.56, "quero a tela com o maestro", 19/10), com o `.ms-*` e o `.mset-*` do manager.css dele, em função e em
// desenho do gpui-kit. A caixa do painel é para a pergunta rápida; aqui é a conversa inteira, com espaço.
//
// Em cima: a marca, o estado (ligado, lendo as sessões…, o gasto de hoje), as propostas que esperam e as vistas
// (Conversa · O que ele vê · Ajustes). À esquerda, as conversas (a busca, por dia, as propostas por fazer); no meio, a
// caixa de escrever com os pedidos de sempre num clique e a conversa — a mais nova em cima, cada pergunta com a
// resposta, as propostas com "Fazer" e o modelo e o custo; à direita (com largura), o que o Maestro vê agora: os
// grupos, a máquina, os limites e os lembretes. Em Ajustes: ligar e desligar, o gasto de hoje e da semana, os tetos,
// cada função com o modelo e a medição, a conversa dele num terminal e o que vem depois.
//
// D7: no espelho (e no parado) a tela mostra o Maestro do Terminus (Electron) só para ler — as conversas dele, sem a
// caixa de escrever e sem "Fazer", e os ajustes sem clique —, com a faixa que diz por quê.
//
// S2 (o assistente master): em Ajustes, cada função com o modelo e, nas que podem agir, a autonomia; quando ela roda
// (desligada, só no pedido do cartão); e o Histórico — as chamadas do livro do Maestro (função, sessão, modelo, custo)
// e os avisos das funções sem modelo (conflito, loop), de `snap.maestroAuto` (units/maestro-auto-core.js). No espelho,
// o histórico é o do Electron: as chamadas que ele gravou no assistant.json e os avisos do log dele.
//
// Toda tela é uma função pura (3.9): `maestroScreen(t, dados, ações, { compact, width, height? })`.
//   dados   { snap, mode, attention, now }   (snap.maestro, da parte `maestro`; snap.automation, snap.limits e
//           snap.machine — o retrato da máquina da S1, no formato do `machineView` do Electron — para "o que ele vê")
//   ações   { request(op, payload), openManager(tab), close() }
//
// A conversa vem da mais nova para a mais velha, com a caixa em cima: o que acabou de chegar aparece logo embaixo da
// caixa, sem precisar rolar (a rolagem por código só existe depois de um clique). O clique numa conversa da lista
// rola até ela (o ScrollHandle nasce no clique) e a marca. O que entra aparece em opacidade; o que abre, pela altura
// (o movimento nativo de view/triggers-ui.js).
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { FUNCTIONS, MODELS, UPDATE_EVERY, AUTONOMY, AUTONOMY_LABEL } from "../lib/assistant.js";
import { currentService } from "../service.js";
import { T } from "../texts/maestro-screen.js";
import { T as B } from "../texts/maestro.js";
import { boxModel, historyDays, searchHistory, proposalCounts, metaOf, money, hhmm, spendOf, dayLabel, usd, modelName } from "./maestro-calc.js";
import { boxState, composer, proposalsBlock, answerText, maestroTag, reminderRow, requestOf, poke, whyBanner, waitLine, teal } from "./maestro-box.js";
import { ICON, alpha, ink, lines, stop, reveal, fadeIn, refade, nextPass, button, segmented, toggle, choice, countPill } from "./triggers-ui.js";
import { groupColor } from "./groups-calc.js";

const amber = (t) => t.ansi3;
/** A altura do corpo do gerenciador (a janela de 560 menos o título e as abas), quando a tela não sabe a dela. */
const BODY_H = 490;
const LIST_W = 230;
const SIDE_W = 260;
const WIDE_FROM = 1040;
const MID_FROM = 620;
/** A conversa mostra tantas de cada vez (as mais novas); "Ver as anteriores" traz mais. */
const PAGE = 12;

// ── O estado da tela ──────────────────────────────────────────────────────────────────────────────
const ui = {
  view: "chat", // 'chat' | 'sees' | 'settings' | 'list'
  query: "",
  search: null,
  mark: null, // a conversa escolhida na lista
  limit: PAGE,
  handle: null, // o ScrollHandle da conversa (nasce num clique)
  count: null, // quantas conversas havia no último desenho (chegou uma: volta ao alto)
  caps: { fivePct: null, usdPerDay: null }, // as caixas dos tetos (nascem no clique)
  capText: { fivePct: null, usdPerDay: null },
  status: null, // { text, bad }
  soon: false,
};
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
/** O estado de volta ao começo (os testes). */
export function resetMaestroScreen() {
  for (const h of [ui.search, ui.caps.fivePct, ui.caps.usdPerDay]) if (h) graveyard.push(h);
  Object.assign(ui, { view: "chat", query: "", search: null, mark: null, limit: PAGE, handle: null, count: null, caps: { fivePct: null, usdPerDay: null }, capText: { fivePct: null, usdPerDay: null }, status: null, soon: false });
  sweep();
}

function ensureHandle() {
  if (ui.handle) return ui.handle;
  try {
    ui.handle = ScrollHandle.new();
  } catch {
    ui.handle = null;
  }
  return ui.handle;
}

// ── A conversa ────────────────────────────────────────────────────────────────────────────────────
function question(t, id, q, at) {
  return h_flex().id(id).w_full().justify_end()
    .child(v_flex().max_w("86%").gap(3).px(12).py(8).rounded(12).bg(alpha(t.accent, 0.12)).border_1().border_color(alpha(t.accent, 0.2))
      .child(div().text_size(12.5).line_height("18px").text_color(t.foreground).child(q))
      .child(h_flex().justify_end().child(div().text_size(10).text_color(t.dim).child(hhmm(at)))));
}

function turn(t, h, m, readOnly, actions) {
  const marked = ui.mark === h.at;
  const st = boxState("ms");
  return v_flex().id(`ms-${h.at}`).w_full().gap(8).p(8).rounded(12)
    .bg(marked ? alpha(teal(t), 0.06) : ink(t, 0)).border_1().border_color(marked ? alpha(teal(t), 0.3) : ink(t, 0))
    .child(question(t, `ms-q-${h.at}`, h.q, h.at))
    .child(v_flex().w_full().gap(6).pl(12).border_l(2).border_color(h.ok ? teal(t) : amber(t))
      .child(maestroTag(t))
      .child(h.a ? answerText(t, `ms-md-${h.at}`, h.a) : div().text_size(12).text_color(amber(t)).child(h.error ?? ""))
      .when(Boolean(h.proposals?.length), (e) => e.child(proposalsBlock(t, h, st, actions, { id: `ms-acts-${h.at}`, readOnly, doing: m.doing ?? null })))
      .child(div().text_size(10.5).text_color(t.dim).child(metaOf(h))));
}

function thread(t, m, model, actions, { height }) {
  const items = m.history ?? [];
  const rev = items.slice().reverse();
  const shown = rev.slice(0, ui.limit);
  // chegou uma conversa: a rolagem (se já existe) volta ao alto, onde ela aparece
  if (ui.count != null && ui.count !== items.length && ui.handle) {
    try {
      ui.handle.scroll_to_item(0);
    } catch {
      // sem a rolagem: a conversa nova já está em cima
    }
  }
  ui.count = items.length;
  // o clique já mostra a pergunta e o "lendo as sessões…", sem esperar o retrato
  const sent = boxState("ms-compose");
  const asking = model.state !== "live" ? [] : (m.asking?.length ? m.asking : sent.sending ? [{ q: sent.sentText ?? "", at: sent.sentAt ?? Date.now() }] : []);
  const kids = [
    // a pergunta que está indo: ids e chave fixos (a do clique e a do retrato são a mesma no desenho: nada pisca)
    ...asking.slice(0, 1).map((a) => fadeIn(v_flex().id("ms-ask-now").w_full().gap(8).p(8)
      .child(question(t, "ms-askq-now", a.q, a.at))
      .child(v_flex().w_full().gap(6).pl(12).border_l(2).border_color(teal(t)).child(maestroTag(t)).child(waitLine(t, "ms-wait-now"))), "ms-ask-now")),
    ...shown.map((h) => fadeIn(turn(t, h, m, model.readOnly, actions), `ms-turn-${h.at}`)),
  ];
  if (rev.length > shown.length) {
    const more = Math.min(PAGE, rev.length - shown.length);
    kids.push(h_flex().id("ms-older").w_full().justify_center().py(4).child(div().id("ms-older-link").text_size(12).text_color(t.accent).cursor_pointer()
      .hover((s) => s.underline()).on_mouse_down("left", stop)
      .on_click((_e, cx) => {
        ui.limit += PAGE;
        cx.notify();
      }).child(T.older(more))));
  }
  if (!kids.length) {
    kids.push(v_flex().id("ms-hello").w_full().gap(8).px(16).py(18).rounded(14).bg(lines(t).raise).border_1().border_color(lines(t).line)
      .child(maestroTag(t))
      .child(div().text_size(15).font_semibold().child(T.helloTitle))
      .child(div().text_size(12.5).line_height("19px").text_color(t.muted).child(model.readOnly ? T.helloMirror : T.hello)));
  }
  let el = v_flex().id("ms-thread").w_full().max_h(height).overflow_y_scrollbar().gap(12).pr(6).children(kids);
  if (ui.handle) el = el.track_scroll(ui.handle);
  return el;
}

function composerBlock(t, m, model, actions) {
  const st = boxState("ms-compose");
  const req = requestOf(actions);
  const ask = (text, _cx, done) => {
    ui.mark = null;
    ensureHandle();
    // a pergunta que vai aparece suave em cima da conversa
    refade("ms-ask-now");
    req("maestro.ask", { text }).then(done, (e) => done({ error: String(e?.message ?? e) }));
  };
  const put = (text, cx) => {
    if (st.input) {
      st.input.set_value(text);
      st.input.focus();
    }
    st.text = text;
    cx.notify();
  };
  return v_flex().id("ms-compose").w_full().gap(8)
    .child(composer(t, st, { id: "ms-ask", placeholder: m.askOn ? T.placeholder : B.placeholderRemind, minRows: 2, maxRows: 6, minH: 52, onSend: ask, label: T.send, busy: model.thinking }))
    .child(h_flex().id("ms-quick").w_full().gap(6).flex_wrap()
      .children(T.quick.map((q, i) => div().id(`ms-quick-${i}`).flex_none().h(24).px(10).flex().items_center().rounded(12)
        .text_size(11.5).text_color(ink(t, 0.78)).bg(ink(t, 0.04)).border_1().border_color(ink(t, 0.11))
        .cursor_pointer().hover((s) => s.bg(alpha(teal(t), 0.1)).border_color(alpha(teal(t), 0.4)).text_color(t.foreground))
        .tooltip(T.quickTip(q.text))
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => put(q.text, cx))
        .child(q.label))))
    .when(Boolean(st.error), (e) => e.child(div().text_size(11.5).text_color(amber(t)).child(st.error)));
}

// ── As conversas (a lista) ────────────────────────────────────────────────────────────────────────
function go(at, m, model, cx) {
  ui.mark = at;
  ui.view = "chat";
  const rev = (m.history ?? []).slice().reverse();
  const i = rev.findIndex((h) => h.at === at);
  if (i >= ui.limit) ui.limit = i + 1;
  const handle = ensureHandle();
  const asking = model.state === "live" ? Math.min(1, m.asking?.length ?? 0) : 0;
  try {
    handle?.scroll_to_item(asking + Math.max(0, i));
  } catch {
    // sem a rolagem: a marca já mostra qual é
  }
  cx.notify();
}

function searchBox(t, total) {
  const frame = (el) => el.w_full().h(28).px(9).rounded(8).bg(ink(t, 0.045)).border_1().border_color(ink(t, 0.11)).text_size(12);
  if (ui.search) {
    return h_flex().w_full().gap(6).items_center()
      .child(frame(Input.new(ui.search)).flex_1().text_color(t.foreground).focus((s) => s.border_color(alpha(teal(t), 0.7))))
      .when(Boolean(ui.query), (e) => e.child(div().id("ms-search-x").flex_none().size(22).rounded_full().flex().items_center().justify_center().text_color(t.muted)
        .cursor_pointer().hover((s) => s.bg(ink(t, 0.1))).tooltip(T.clear).on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          ui.query = "";
          ui.search?.set_value("");
          cx.notify();
        }).child(svg(ICON.x).size(10))));
  }
  return frame(h_flex().id("ms-search-fake").gap(6).items_center().cursor_pointer().text_color(ui.query ? t.foreground : t.dim)
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      sweep();
      const s = InputState.new({ placeholder: T.searchIn(total), value: ui.query });
      s.on("change", (_e, cx) => {
        ui.query = s.value();
        cx.notify();
      });
      ui.search = s;
      cx.notify();
      s.focus();
      cx.timer.after(80, () => s.focus());
    })
    .child(svg(ICON.search).size(11).flex_none())
    .child(div().min_w(0).truncate().child(ui.query || T.searchIn(total))));
}

function listColumn(t, m, model, { width, height, now }) {
  const items = m.history ?? [];
  const days = historyDays(items, ui.query, now);
  const found = searchHistory(items, ui.query);
  return v_flex().id("ms-list").w(width).flex_none().gap(8)
    .when(items.length > 5, (e) => e.child(searchBox(t, items.length)))
    .child(v_flex().id("ms-list-scroll").w_full().max_h(height).overflow_y_scrollbar().gap(10).pr(4)
      .when(!items.length, (e) => e.child(div().py(4).text_size(12).line_height("18px").text_color(t.muted).child(T.listEmpty)))
      .when(items.length > 0 && !found.length, (e) => e.child(div().py(4).text_size(12).text_color(t.muted).child(T.listNone(ui.query))))
      .children(days.map((d) => v_flex().id(`ms-day-${d.items[0].at}`).w_full().gap(3)
        .child(div().px(2).text_size(10).font_semibold().text_color(t.dim).child(d.day))
        .children(d.items.map((h) => {
          const on = ui.mark === h.at;
          const c = proposalCounts(h);
          return v_flex().id(`ms-item-${h.at}`).w_full().gap(2).px(9).py(7).rounded(9)
            .bg(on ? alpha(teal(t), 0.12) : ink(t, 0)).border_1().border_color(on ? alpha(teal(t), 0.4) : ink(t, 0))
            .cursor_pointer().hover((s) => s.bg(on ? alpha(teal(t), 0.16) : ink(t, 0.05)))
            .tooltip(h.q)
            .on_mouse_down("left", stop)
            .on_click((_e, cx) => go(h.at, m, model, cx))
            .child(div().w_full().truncate().text_size(12).text_color(h.ok ? t.foreground : amber(t)).child(h.q))
            .child(h_flex().gap(0).text_size(10.5).text_color(t.dim)
              .child(div().child(hhmm(h.at)))
              .when(c.waiting > 0, (e) => e.child(div().text_color(amber(t)).child(T.toDo(c.waiting)))));
        })))));
}

// ── O que o Maestro vê ────────────────────────────────────────────────────────────────────────────
function sideCard(t, id, title, body) {
  return v_flex().id(id).w_full().min_w(0).gap(8).px(14).pt(12).pb(13).rounded(14).bg(lines(t).raise).border_1().border_color(lines(t).line)
    .child(div().text_size(13).font_semibold().child(title))
    .children(body.filter(Boolean));
}
const levelTone = (t, level) => (level === "crit" ? t.ansi1 : level === "warn" ? amber(t) : t.foreground);
function kv(t, id, label, value, level) {
  return h_flex().id(id).w_full().gap(8).items_center().h(22)
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(label))
    .child(div().flex_none().text_size(12.5).font_semibold().text_color(levelTone(t, level)).child(value));
}
const emptyLine = (t, text) => div().text_size(12).line_height("17px").text_color(t.muted).child(text);

function seesCards(t, snap, m, actions, now) {
  const groups = snap?.automation?.groups ?? [];
  const openGroup = (id) => {
    const svc = currentService();
    if (svc) {
      svc.groupsSelected = id;
      svc.emit?.("groups.select", { groupId: id });
    }
    if (typeof actions?.openManager === "function") actions.openManager("groups");
    else svc?.openManager?.("groups");
  };
  const groupsCard = sideCard(t, "ms-sees-groups", T.groups, [
    groups.length ? null : emptyLine(t, T.noGroups),
    ...groups.map((g) => {
      const roster = g.roster ?? [];
      const online = roster.filter((x) => x.online).length;
      const leader = roster.some((x) => x.leader);
      const st = g.update?.objective ? g.update.status : null;
      return h_flex().id(`ms-g-${g.id}`).w_full().gap(8).items_center().h(28).px(6).rounded(8).cursor_pointer()
        .hover((s) => s.bg(ink(t, 0.05)))
        .tooltip(g.update?.objective ?? T.openGroup)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          openGroup(g.id);
        })
        .child(div().w(3).h(14).flex_none().rounded(2).bg(groupColor(t, g.color)))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_medium().child(g.name))
        .child(div().flex_none().text_size(11).text_color(t.muted).child(`${online}/${roster.length}${leader ? " ★" : ""}`))
        .when(Boolean(st), (e) => e.child(div().size(7).flex_none().rounded_full().bg(st === "atenção" ? amber(t) : st === "parado" ? t.dim : t.ansi2)));
    }),
  ]);
  const mc = snap?.machine ?? null;
  const machineCard = sideCard(t, "ms-sees-machine", T.machine, mc
    ? [
      mc.mem ? kv(t, "ms-m-mem", T.memory, `${mc.mem.usedPct}%`, mc.mem.level) : null,
      mc.commit ? kv(t, "ms-m-commit", T.commit, `${mc.commit.pct}%`, mc.commit.level) : null,
      ...(mc.disks ?? []).slice(0, 2).map((d) => kv(t, `ms-m-disk-${d.name}`, T.disk(d.name), T.gb(d.freeMB), d.level)),
      mc.cpu ? kv(t, "ms-m-cpu", T.cpu, `${mc.cpu.pct}%`, mc.cpu.level) : null,
      mc.headline ? div().pt(2).text_size(11.5).line_height("16px").text_color(amber(t)).child(mc.headline) : null,
    ]
    : [emptyLine(t, T.noMachine)]);
  const wins = (snap?.limits?.windows ?? []).filter((w) => w.id === "five_hour" || w.id === "seven_day");
  const limitsCard = sideCard(t, "ms-sees-limits", T.limits, wins.length
    ? wins.map((w) => kv(t, `ms-l-${w.id}`, w.id === "five_hour" ? T.five : T.week, `${Math.round(w.used)}%`, w.used >= 90 ? "crit" : w.used >= 75 ? "warn" : "ok"))
    : [emptyLine(t, T.noLimits)]);
  const rem = m.reminders ?? [];
  const remindersCard = sideCard(t, "ms-sees-rem", T.reminders, [
    rem.length ? reminderRow(t, rem, actions, { id: "ms-rem", now, canRemove: m.owner === true }) : emptyLine(t, T.noReminders),
  ]);
  return [groupsCard, machineCard, limitsCard, remindersCard];
}

// ── Os ajustes ────────────────────────────────────────────────────────────────────────────────────
function smallCard(t, id, label, kids, { tone = null, minW = 150 } = {}) {
  return v_flex().id(id).flex_1().min_w(minW).gap(4).px(12).py(10).rounded(12).bg(tone ? alpha(tone, 0.07) : lines(t).raise)
    .border_1().border_color(tone ? alpha(tone, 0.3) : lines(t).line)
    .child(div().text_size(10.5).font_semibold().text_color(t.dim).child(label.toUpperCase()))
    .children(kids.filter(Boolean));
}

function capField(t, key, value, set, readOnly) {
  const frame = (el) => el.w(64).h(26).px(8).rounded(7).bg(ink(t, 0.045)).border_1().border_color(ink(t, 0.11)).text_size(12.5);
  const input = ui.caps[key];
  if (input) return frame(Input.new(input)).text_color(t.foreground).focus((s) => s.border_color(alpha(teal(t), 0.7)));
  const shown = ui.capText[key] ?? String(value);
  const el = frame(h_flex().id(`ms-cap-${key}`).items_center().text_color(t.foreground).child(shown));
  if (readOnly) return el.opacity(0.6);
  return el.cursor_pointer().on_mouse_down("left", stop).on_click((_e, cx) => {
    sweep();
    const s = InputState.new({ value: shown });
    const commit = () => {
      const n = Number(String(s.value()).replace(",", "."));
      ui.capText[key] = s.value();
      if (Number.isFinite(n)) set({ caps: { [key]: n } });
    };
    s.on("change", () => {
      ui.capText[key] = s.value();
    });
    s.on("submit", () => commit());
    s.on("blur", () => commit());
    ui.caps[key] = s;
    cx.notify();
    s.focus();
    cx.timer.after(80, () => s.focus());
  });
}

function checkLine(t, id, on, label, onClick, disabled) {
  const box = div().size(14).flex_none().rounded(4).flex().items_center().justify_center()
    .bg(on ? t.accent : ink(t, 0.06)).border_1().border_color(on ? t.accent : ink(t, 0.2))
    .when(on, (e) => e.child(svg(ICON.check).size(10).text_color(t.accent_foreground ?? t.background)));
  const el = h_flex().id(id).gap(8).items_center().text_size(12).text_color(t.foreground).child(box).child(div().child(label));
  if (disabled) return el.opacity(0.6);
  return el.cursor_pointer().on_mouse_down("left", stop).on_click((_e, cx) => {
    cx.stop_propagation();
    onClick(cx);
  });
}

/** As funções do cartão (rodam no pedido mesmo desligadas); as outras só rodam ligadas. */
const CARD_FNS = new Set(["triage", "review", "permission"]);

/** O nome de uma função (em inglês, o da tradução; em português, o do catálogo do Electron). */
export const fnName = (id) => T.fnNames?.[id] ?? FUNCTIONS.find((f) => f.id === id)?.title ?? String(id ?? "");

/**
 * Uma linha do histórico (S2), pronta para desenhar: `when` (a hora, ou o dia e a hora), `name` (a função), `detail`
 * (a sessão da chamada, ou o aviso) e `right` (o modelo e o custo, ou "aviso"); `bad`: a chamada que deu erro.
 */
export function historyLine(r, now = Date.now()) {
  const day = dayLabel(r.at, now);
  const when = day === B.today ? hhmm(r.at) : `${day}, ${hhmm(r.at)}`;
  if (r.kind === "event") {
    const e = T.auto.event({ title: r.title, body: r.body });
    return { when, name: fnName(r.fn ?? ""), detail: e.body ? `${e.title} — ${e.body}` : e.title, right: T.historyEvent, bad: false, event: true };
  }
  const right = r.model ? `${modelName(r.model)} · ${usd(r.costUsd)}` : T.historyNoModel;
  return { when, name: fnName(r.fn), detail: r.label ?? "", right: r.ok === false ? `${right} · ${T.historyFail}` : right, bad: r.ok === false, event: false };
}

function historyCard(t, auto, now) {
  const rows = Array.isArray(auto?.history) ? auto.history : [];
  const mirror = auto?.source === "electron";
  return v_flex().id("ms-hist").w_full().gap(6).px(14).pt(12).pb(12).rounded(14).bg(lines(t).raise).border_1().border_color(lines(t).line)
    .child(h_flex().gap(10).items_center()
      .child(div().flex_none().text_size(13).font_semibold().child(T.history))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(mirror ? T.historyMirror : T.historyHint)))
    .when(!rows.length, (e) => e.child(div().text_size(12).line_height("17px").text_color(t.muted).child(T.historyEmpty)))
    .children(rows.map((r, i) => {
      const l = historyLine(r, now);
      return h_flex().id(`ms-hist-${i}`).w_full().gap(8).items_center().min_h(24).tooltip(`${l.name} · ${l.detail}`)
        .child(div().w(84).flex_none().truncate().text_size(11).text_color(t.dim).child(l.when))
        .child(div().w(150).flex_none().truncate().text_size(12).font_medium().text_color(l.event ? amber(t) : t.foreground).child(l.name))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(l.detail))
        .child(div().flex_none().text_size(11).text_color(l.bad ? amber(t) : t.dim).child(l.right));
    }));
}

function fnCard(t, f, m, set, readOnly) {
  const c = m.config.functions[f.id] ?? {};
  const mm = m.metrics?.[f.id];
  const setFn = (patch) => set({ functions: { [f.id]: { ...c, ...patch } } });
  const upd = m.config.updates ?? { every: 15, notify: false };
  return v_flex().id(`ms-fn-${f.id}`).flex_1().min_w(0).gap(6).px(14).pt(12).pb(12).rounded(14).bg(lines(t).raise).border_1().border_color(lines(t).line)
    .child(h_flex().gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(13).font_semibold().text_color(c.on ? t.foreground : t.muted).child(f.title))
      .child(toggle(t, `ms-fn-${f.id}-on`, Boolean(c.on), () => setFn({ on: !c.on }), { mini: true, tip: c.on ? T.fnOn : T.fnOff, disabled: readOnly })))
    .child(div().text_size(11).text_color(teal(t)).child(f.when))
    .child(div().text_size(12).line_height("17px").text_color(t.muted).child(f.what))
    .when(Boolean(f.model), (e) => e.child(choice(t, `ms-fn-${f.id}-m`, c.model ?? f.model, MODELS.map((v) => ({ value: v, label: B.models[v] ?? v, disabled: readOnly })), (v) => setFn({ model: v }), { small: true })))
    .child(div().text_size(10.5).text_color(t.dim).child(f.model ? T.metric(mm, money) : T.noModel))
    // S2: a autonomia, nas funções que podem agir nas sessões (o `acts` do catálogo)
    .when(Boolean(f.acts), (e) => e.child(v_flex().gap(4).pt(2)
      .child(div().text_size(11).text_color(t.muted).child(T.autonomy))
      .child(choice(t, `ms-fn-${f.id}-a`, c.autonomy ?? "observe", AUTONOMY.map((v) => ({ value: v, label: T.autonomyLabels?.[v] ?? AUTONOMY_LABEL[v], disabled: readOnly })), (v) => setFn({ autonomy: v }), { small: true }))
      .child(div().text_size(10.5).line_height("15px").text_color(t.dim).child(T.autonomyNote))))
    .when(f.id === "updates", (e) => e.child(v_flex().gap(6).pt(4)
      .child(h_flex().gap(8).items_center().flex_wrap()
        .child(div().text_size(12).text_color(t.muted).child(T.every))
        .child(choice(t, "ms-upd-every", String(upd.every ?? 15), UPDATE_EVERY.map((n) => ({ value: String(n), label: T.minutes(n), disabled: readOnly })), (v) => set({ updates: { every: Number(v) } }), { small: true })))
      .child(checkLine(t, "ms-upd-notify", Boolean(upd.notify), T.notifyUpdates, () => set({ updates: { notify: !upd.notify } }), readOnly))
      .child(div().text_size(11).line_height("16px").text_color(t.dim).child(T.perGroup))))
    .when(Boolean(f.auto) && f.id !== "updates", (e) => e.child(div().text_size(10.5).line_height("15px").text_color(t.dim).child(CARD_FNS.has(f.id) ? T.autoCard : T.autoWatch)));
}

function settingsView(t, m, actions, { width, auto = null, now = Date.now() }) {
  const readOnly = m.owner !== true;
  const req = requestOf(actions);
  const set = (patch) => {
    if (readOnly) return;
    req("maestro.config", patch).then((r) => {
      if (r?.error) ui.status = { text: r.error, bad: true };
      poke();
    });
  };
  const cfg = m.config;
  const sp = spendOf(m.metrics);
  const ready = FUNCTIONS.filter((f) => f.ready);
  const later = FUNCTIONS.filter((f) => !f.ready);
  const cols = width >= 640 ? 2 : 1;
  const rows = [];
  for (let i = 0; i < ready.length; i += cols) rows.push(ready.slice(i, i + cols));
  const open = () => {
    req("maestro.open", {}).then((r) => {
      ui.status = r?.error ? { text: r.error, bad: true } : { text: T.opened, bad: false };
      poke();
    });
  };
  return v_flex().id("ms-settings").w_full().gap(12)
    .when(readOnly, (e) => e.child(div().text_size(12).line_height("17px").text_color(t.muted).child(T.readOnly)))
    .child(h_flex().id("ms-set-top").w_full().gap(10).flex_wrap()
      .child(smallCard(t, "ms-set-on", T.maestro, [
        h_flex().gap(8).items_center().pt(2)
          .child(toggle(t, "ms-set-enabled", cfg.enabled, () => set({ enabled: !cfg.enabled }), { disabled: readOnly }))
          .child(div().text_size(11.5).text_color(t.muted).child(cfg.enabled ? T.onSub : T.offSub)),
      ], { tone: cfg.enabled ? teal(t) : null }))
      .child(smallCard(t, "ms-set-today", T.todayCard, [
        div().text_size(18).font_semibold().child(money(sp.today)),
        div().text_size(11).text_color(t.muted).child(T.calls(sp.calls)),
      ]))
      .child(smallCard(t, "ms-set-week", T.weekCard, [
        div().text_size(18).font_semibold().child(money(sp.week)),
        div().text_size(11).text_color(t.muted).child(T.weekSub),
      ]))
      .child(smallCard(t, "ms-set-caps", T.caps, [
        h_flex().gap(6).items_center().text_size(12).text_color(t.muted)
          .child(div().child(T.capFive)).child(capField(t, "fivePct", cfg.caps.fivePct, set, readOnly)).child(div().child("%")),
        h_flex().gap(6).items_center().text_size(12).text_color(t.muted)
          .child(div().child(T.capDay)).child(capField(t, "usdPerDay", cfg.caps.usdPerDay, set, readOnly)),
        div().text_size(10.5).line_height("15px").text_color(t.dim).child(T.capsNote),
      ], { minW: 240 })))
    .children(rows.map((row, i) => h_flex().id(`ms-fns-${i}`).w_full().gap(10).items_start()
      .children(row.map((f) => fnCard(t, f, m, set, readOnly)))
      .when(row.length < cols, (e) => e.child(div().flex_1()))))
    .child(historyCard(t, auto, now))
    .child(v_flex().id("ms-set-foot").w_full().gap(8).px(14).pt(12).pb(12).rounded(14).bg(lines(t).raise).border_1().border_color(lines(t).line)
      .child(h_flex().gap(10).items_center()
        .child(div().text_size(13).font_semibold().child(T.talk))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(T.talkHint))
        .child(button(t, "ms-open", T.openTerminal, () => open(), { small: true, disabled: readOnly || !m.sessionId, tip: m.sessionId ? null : T.openTip, icon: "mods/workspace-chrome/terminal.svg" })))
      .when(Boolean(ui.status), (e) => e.child(div().text_size(11.5).text_color(ui.status.bad ? amber(t) : t.ansi2).child(ui.status.text)))
      .child(h_flex().id("ms-soon-toggle").gap(6).items_center().cursor_pointer().text_size(12).text_color(t.muted)
        .hover((s) => s.text_color(t.foreground))
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          ui.soon = !ui.soon;
          cx.notify();
        })
        .child(svg(ui.soon ? ICON.down : ICON.right).size(10).flex_none())
        .child(div().flex_1().child(T.soon))
        .child(div().text_color(t.dim).child(String(later.length))))
      .child(reveal("ms-soon", v_flex().id("ms-soon-in").w_full().gap(6).pt(2)
        .children(later.map((f) => div().id(`ms-soon-${f.id}`).text_size(12).line_height("17px").text_color(t.muted).child(`${f.title} — ${f.what}`))), { open: ui.soon })));
}

// ── A tela ────────────────────────────────────────────────────────────────────────────────────────
function header(t, m, model, views, view, { segW }) {
  const sp = spendOf(m.metrics);
  const busy = model.state === "live" && (model.thinking || Boolean(m.busy));
  const stateText = model.state === "live" ? (busy ? T.stateBusy : T.stateOn) : model.state === "mirror" ? T.stateMirror : model.state === "parked" ? T.stateParked : model.state === "off" ? T.stateOff : B.state.loading;
  const tone = model.state === "live" ? teal(t) : model.state === "mirror" ? ink(t, 0.45) : t.dim;
  const waiting = model.readOnly ? 0 : m.waiting ?? 0;
  return h_flex().id("ms-head").w_full().gap(10).items_center().min_h(34)
    .child(maestroTag(t))
    .child(div().flex_none().text_size(14).font_semibold().child(T.title))
    .child(h_flex().id("ms-state").flex_none().gap(6).h(22).px(9).items_center().rounded(11).bg(ink(t, 0.05)).border_1().border_color(ink(t, 0.11))
      .child(div().id("ms-state-dot").size(6).rounded_full().bg(tone).when(busy, (e) => e.loop("opacity", { from: 0.45, to: 1, period: 1600 })))
      .child(div().text_size(11).text_color(t.muted).child(model.state === "loading" ? stateText : `${stateText} · ${T.today(money(sp.today))}`)))
    .when(waiting > 0, (e) => e.child(countPill(t, "ms-waiting", waiting, amber(t), T.waitingTip)))
    .child(div().flex_1())
    .child(segmented(t, "ms-views", views.map((v) => ({ value: v, label: T.views[v] })), view, (v, cx) => {
      ui.view = v;
      // a vista que entra aparece suave de novo
      refade(`ms-view-${v}`);
      cx.notify();
    }, { width: segW }));
}

/** A aba Maestro. */
export function maestroScreen(t, data = {}, actions = null, opts = {}) {
  const snap = data?.snap ?? null;
  const m = snap?.maestro ?? data?.maestro ?? null;
  if (!m) return div().id("ms-loading").p(16).text_size(12).text_color(t.dim).child(B.why.loading);
  nextPass();
  const now = Number(data?.now) || Date.now();
  const model = boxModel(m);
  const width = Math.max(320, Number(opts.width) || 760);
  const wide = width >= WIDE_FROM;
  const mid = width >= MID_FROM;
  const views = wide ? ["chat", "settings"] : mid ? ["chat", "sees", "settings"] : ["list", "chat", "sees", "settings"];
  const view = views.includes(ui.view) ? ui.view : "chat";
  const segW = mid ? 104 : 86;
  // as alturas: o corpo da janela (ou o que a superfície disser) menos o cabeçalho, a faixa e a caixa de escrever
  const bodyH = Math.max(360, Number(opts.height) || BODY_H);
  const headH = 34 + 12 + 28;
  const bannerH = model.title ? 86 : 0;
  const composeH = model.canAsk ? 52 + 8 + 60 + 10 : 0;
  const threadH = Math.max(200, bodyH - headH - bannerH - composeH);
  const listH = Math.max(200, bodyH - headH - bannerH - 36);

  let body;
  if (view === "settings") body = settingsView(t, m, actions, { width: width - 32, auto: snap?.maestroAuto ?? data?.maestroAuto ?? null, now });
  else if (view === "sees") {
    const cards = seesCards(t, snap, m, actions, now);
    body = mid
      ? v_flex().id("ms-sees").w_full().gap(12)
        .child(h_flex().w_full().gap(12).items_start().child(v_flex().flex_1().min_w(0).child(cards[0])).child(v_flex().flex_1().min_w(0).child(cards[1])))
        .child(h_flex().w_full().gap(12).items_start().child(v_flex().flex_1().min_w(0).child(cards[2])).child(v_flex().flex_1().min_w(0).child(cards[3])))
      : v_flex().id("ms-sees").w_full().gap(12).children(cards);
  } else if (view === "list") body = listColumn(t, m, model, { width: width - 32, height: listH, now });
  else {
    body = h_flex().id("ms-chat").w_full().gap(14).items_start()
      .when(mid, (e) => e.child(listColumn(t, m, model, { width: LIST_W, height: listH, now })))
      .child(v_flex().id("ms-main").flex_1().min_w(0).gap(10)
        .when(model.canAsk, (e) => e.child(composerBlock(t, m, model, actions)))
        .child(thread(t, m, model, actions, { height: threadH })))
      .when(wide, (e) => e.child(v_flex().id("ms-side").w(SIDE_W).flex_none().gap(12).children(seesCards(t, snap, m, actions, now))));
  }
  return v_flex().id("ms").w_full().gap(12).px(16).py(14)
    .child(header(t, m, model, views, view, { segW }))
    .child(reveal("ms-why", whyBanner(t, model, actions, { id: "ms", inManager: true }), { open: Boolean(model.title), natural: true }))
    .child(fadeIn(div().id(`ms-view-${view}`).w_full().child(body), `ms-view-${view}`));
}
