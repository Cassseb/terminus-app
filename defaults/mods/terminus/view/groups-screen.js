// Terminus · a tela `groups-screen` (pacote G4): a aba Grupos do gerenciador — o GroupsScreen.tsx do Terminus em
// Electron (0.2.55, refeita em 19/10 e com os grupos ligados de 09/11), em função e em desenho (manager.css: os
// mesmos espaços, raios, tamanhos de letra e estados; as cores saem de theme()).
//
// À esquerda, todos os grupos de uma vez (a cor, quantos no ar, o líder, ⇄, resumido/oculto, uma bolinha por membro, o
// que espera você e o que está na fila), a busca a partir de 2 grupos (pelo nome, pelos membros e pelo @) e as sessões
// sem grupo. À direita, o grupo escolhido: o cabeçalho (como aparece no painel: Aberto/Resumido/Oculto; Reabrir todas,
// Organizar abas, Avisar de novo, Editar, Desfazer), o comando geral, os membros em linhas (estado, nome, ★, agente,
// modelo, @, persona, fazer líder, Terminal ou Reabrir, tirar), Adicionar (terminal novo ou sessão aberta), e ao lado a
// Atualização do Maestro, os Grupos ligados (Só os líderes / Todos), a Conversa do grupo e a fila. O editor é em passos
// (nome e cor, quem entra + líder + persona, avisar) e mostra o AVISO EXATO que cada terminal vai receber.
//
// Toda tela é uma função pura (3.9): `groupsScreen(t, dados, ações, { compact, width })`.
//   dados   { snap, mode, attention, now }   o retrato (snap.automation: grupos, fila, modo; snap.personas;
//           snap.leaderRequests; snap.relay?.byGroup), o modo de mode.js e a hora
//   ações   { request(op, payload) → Promise<{ ok } | { error }>, openManager(tab), close() }
//
// As peças das outras partes, ligadas por contrato (cada uma é uma função de tela e pode devolver null enquanto o pacote
// dela não a preenche; a tela segue sem ela):
//   G2  view/organize.js     organizeView(t, { snap, mode, now, organize }, { organizeGo, organizeCancel }) — a prévia do Organizar
//   G3  view/timeline.js     timelineView(t, { snap, mode, now, groupId, messages }, ações, { groupId, compact, width }) — a Conversa
//                            do grupo; sem ela (ou null), esta tela desenha a lista do Electron com `snap.relay.byGroup[id]`
//   G5  view/member-form.js  memberForm(t, { snap, mode }, ações, { groupId, onDone }) — o membro novo
//   G5  view/leader-requests.js  leaderRequests(t, { snap, mode }, ações, { groupId }) — os pedidos de terminal do líder
//   G6  view/reopen.js       reopenView(t, { member?, group?, mode }, ações, { compact }) — Reabrir e Reabrir todas
//   S3  view/group-update.js groupUpdate(t, { snap, mode, now, group }, ações, { groupId, compact }) — a Atualização do Maestro
//
// O estado da tela (a busca, o que está aberto, o rascunho do editor) fica aqui no módulo, como o do cartão e o das
// caixas: as caixas de texto (InputState) não nascem no render, então nascem no clique; até lá, uma caixa de mentira.
// A conta (a lista, os membros, o aviso exato) é de groups-screen-calc.js, guardada por retrato: o render só desenha.
// O que aparece ganha opacidade em 150 ms pela transição nativa (`transition`), sem animar por JS.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea } from "gpui-base";
import { run } from "herdr";
import { currentService } from "../service.js";
import { T, IS_EN } from "../texts/groups-screen.js";
import { G } from "../texts/groups.js";
import { fmtAgo } from "../lib/format.js";
import { GROUP_COLORS } from "../lib/automation.js";
import { groupColor, commandBlock, commandWhyText, PANEL_VIEWS } from "./groups-calc.js";
import {
  FLASH_MS, WAIT_MS, perms, listModel, stepGroup, detailModel, looseSessions, saveOf, personaSave, removeSave, joinSave,
  blankDraft, draftFrom, editorRows, orderedRows, toggleMember, peerLabel, draftPayload, canSave, noticeSample, talkShown,
} from "./groups-screen-calc.js";
import { memberForm } from "./member-form.js";
import { leaderRequests } from "./leader-requests.js";
import { reopenView } from "./reopen.js";
import { organizeView } from "./organize.js";
import { timelineView } from "./timeline.js";
import { groupUpdate } from "./group-update.js";

const ICON = {
  plus: "mods/workspace-chrome/plus.svg",
  search: "mods/workspace-chrome/search.svg",
  clear: "mods/workspace-chrome/x.svg",
  edit: "mods/workspace-chrome/square-pen.svg",
  terminal: "mods/workspace-chrome/terminal.svg",
  check: "mods/workspace-chrome/check.svg",
  remove: "mods/workspace-chrome/x.svg",
  down: "mods/workspace-chrome/chevron-down.svg",
  right: "mods/workspace-chrome/chevron-right.svg",
};

// Os tamanhos fixos da tela (manager.css): nada muda de tamanho com o estado.
const SIDE_W = 250;
const STACK_BELOW = 620; // abaixo disto a lista vai para cima do grupo
const GRID_FROM = 1000; // a partir disto, a coluna lateral fica ao lado
const SIDE_COL_W = 300;
const PERSONA_W = 136;
const GO_W = 86;
const ACT = 28;
const FADE = { duration: 150, easing: "ease-out" };

// ── O estado da tela ──────────────────────────────────────────────────────────────────────────────
const ui = {
  sel: null, // o grupo escolhido
  view: "view", // 'view' | 'new' | 'edit'
  newMembers: [],
  query: "",
  search: null,
  looseOpen: false,
  flash: null, // { text, bad, at, on }
  organize: null, // { groupId, plan, busy, result, error }
  adding: false,
  addTab: "new",
  addPersona: {}, // sessionId → persona escolhida ao adicionar
  addPersonaOpen: null,
  linking: false,
  linkTo: "",
  linkMode: "leaders",
  askDelete: false,
  askOut: null,
  personaOpen: null,
  cmd: new Map(), // groupId → { input, text, sending }
  draft: null,
  busy: new Set(),
  fade: {},
  wait: null, // { id, until }: o grupo salvo que o retrato ainda não trouxe
  bound: null,
  unbind: null,
  event: null, // o `groups.select` que chegou
  consumed: false,
  textAll: false,
  talkAll: false,
};
const graveyard = [];

/** O estado de volta ao começo (os testes; e quando o gerenciador fecha de vez). */
export function resetGroupsScreen() {
  for (const h of [ui.search, ui.draft?.input, ...[...ui.cmd.values()].map((b) => b.input)]) if (h) graveyard.push(h);
  try {
    ui.unbind?.();
  } catch {
    // já saiu
  }
  Object.assign(ui, {
    sel: null, view: "view", newMembers: [], query: "", search: null, looseOpen: false, flash: null, organize: null, adding: false,
    addTab: "new", addPersona: {}, addPersonaOpen: null, linking: false, linkTo: "", linkMode: "leaders", askDelete: false,
    askOut: null, personaOpen: null, cmd: new Map(), draft: null, busy: new Set(), fade: {}, wait: null, bound: null, unbind: null,
    event: null, consumed: false, textAll: false, talkAll: false,
  });
  sweep();
}
function sweep() {
  while (graveyard.length) {
    try {
      graveyard.pop().release();
    } catch {
      // já liberada
    }
  }
}

const stop = (_e, cx) => cx.stop_propagation();
/** Pede um retrato agora (o redesenho de quem não tem `cx`: as peças dos outros pacotes chamam as ações sem ele). */
const poke = () => {
  try {
    currentService()?.tickNow?.();
  } catch {
    // sem serviço: o próximo retrato redesenha
  }
};
const failed = (e) => ({ error: String(e?.message ?? e) });

/** O pedido do serviço: o das ações, senão o do serviço único. */
const requester = (actions) =>
  actions?.request ?? ((op, payload) => {
    const svc = currentService();
    return svc ? svc.request(op, payload) : Promise.resolve({ error: T.loading });
  });

/** Um pedido: espera a resposta (nunca lança) e redesenha. */
function ask(actions, cx, op, payload, then) {
  cx.spawn(async (cx) => {
    let r;
    try {
      r = await requester(actions)(op, payload);
    } catch (e) {
      r = failed(e);
    }
    then?.(r ?? {}, cx);
    cx.notify();
  });
}

/** O aviso curto embaixo do cabeçalho (o `say` do Electron): fica 4,5 s e some em 150 ms. */
function say(cx, text, bad = false) {
  const at = Date.now();
  ui.flash = { text, bad, at, on: true };
  cx.notify();
  cx.timer.after(FLASH_MS, (cx) => {
    if (ui.flash?.at !== at) return;
    ui.flash = { ...ui.flash, on: false };
    cx.notify();
  });
}

/** Um pedido com guarda (um por vez por `key`) e o aviso do resultado. */
function act(actions, cx, key, op, payload, ok, after) {
  if (ui.busy.has(key)) return;
  ui.busy.add(key);
  cx.notify();
  ask(actions, cx, op, payload, (r, cx) => {
    ui.busy.delete(key);
    if (r.error) say(cx, r.error, true);
    else if (ok) say(cx, typeof ok === "function" ? ok(r) : ok);
    after?.(r, cx);
  });
}

/** O que acaba de aparecer entra com opacidade em 150 ms: nasce em 0 e vai a 1 no quadro seguinte. */
function fadeIn(key, cx) {
  ui.fade[key] = 0;
  cx.notify();
  cx.timer.after(24, (cx) => {
    ui.fade[key] = 1;
    cx.notify();
  });
}
const fading = (el, key) => el.opacity(ui.fade[key] ?? 1).transition("opacity", FADE);

const ago = (ms, now) => {
  if (!IS_EN) return fmtAgo(ms, now);
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 45) return "now";
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`;
};

// ── Ir para o grupo, abrir o editor ────────────────────────────────────────────────────────────────
function resetTransient() {
  ui.adding = false;
  ui.addPersonaOpen = null;
  ui.linking = false;
  ui.linkTo = "";
  ui.askDelete = false;
  ui.askOut = null;
  ui.personaOpen = null;
  ui.organize = null;
  ui.flash = null;
}

function pick(id, cx) {
  ui.sel = id;
  ui.view = "view";
  resetTransient();
  fadeIn("detail", cx);
}

function openEditor(cx, kind, initial) {
  sweep();
  if (ui.draft?.input) graveyard.push(ui.draft.input);
  const d = { ...initial, input: null, showText: false, saving: false, err: null, personaOpen: null };
  d.input = InputState.new({ placeholder: T.namePlaceholder, value: initial.name ?? "" });
  d.input.on("change", (_e, cx) => {
    d.name = d.input.value();
    cx.notify();
  });
  d.input.on("submit", (_e, cx) => cx.notify());
  ui.draft = d;
  ui.view = kind;
  resetTransient();
  fadeIn("editor", cx);
  if (kind === "new") {
    d.input.focus();
    cx.timer.after(80, () => d.input.focus());
  }
}

function closeEditor(cx, id) {
  if (ui.draft?.input) graveyard.push(ui.draft.input);
  ui.draft = null;
  if (id) {
    ui.wait = { id, until: Date.now() + WAIT_MS };
    pick(id, cx);
  } else {
    ui.view = "view";
    fadeIn("detail", cx);
  }
  cx.notify();
}

/** O grupo que o lápis do painel escolheu (`svc.groupsSelected` e o evento `groups.select`). */
function listenSelect() {
  const svc = currentService();
  if (!svc) return;
  if (ui.bound !== svc) {
    try {
      ui.unbind?.();
    } catch {
      // o serviço antigo já saiu
    }
    ui.bound = svc;
    ui.unbind = svc.on?.("groups.select", (d) => {
      if (d?.groupId) ui.event = d.groupId;
    });
  }
  // o gerenciador abre depois do clique no lápis: o que ficou marcado vale na primeira vez
  if (!ui.consumed) {
    ui.consumed = true;
    if (svc.groupsSelected) ui.event = svc.groupsSelected;
  }
}

/** Vai para o grupo que chegou pelo evento. Chamada pelo render (não há `cx` aqui: o redesenho vem do retrato). */
function consumeSelect() {
  if (!ui.event) return;
  const id = ui.event;
  ui.event = null;
  ui.sel = id;
  ui.view = "view";
  resetTransient();
  ui.fade.detail = 1;
}

/** Ir ao terminal da sessão (pane.focus). */
function focusTerminal(address) {
  if (!address) return;
  try {
    run("pane.focus", { terminal: address });
  } catch {
    // sem a API: nada a fazer
  }
}

// ── As peças pequenas (manager.css) ────────────────────────────────────────────────────────────────
const ink = (t, a) => `${t.foreground}${a}`; // a cor do texto com transparência (o `rgba(var(--ink), …)` do Electron)
const AMBER = (t) => t.ansi3;
const WARN = (t) => t.ansi1;

/** O botão do Electron (.btn, .btn.small): `primary` é o violeta; `on` o contorno; `disabled` apagado e sem clique. */
function btn(t, id, label, onClick, { primary = false, on = false, disabled = false, tip = null, small = true, w = null } = {}) {
  const el = h_flex().id(id).gap(7).px(small ? 10 : 13).h(small ? 26 : 30).rounded(10).items_center().justify_center().flex_none().text_size(small ? 11.5 : 12.5).font_semibold()
    .border_1()
    .border_color(primary ? t.accent : on ? t.accent : ink(t, "1c"))
    .bg(primary ? t.accent : ink(t, "0b"))
    .text_color(primary ? t.accent_foreground ?? t.background : t.foreground)
    .when(w != null, (e) => e.w(w))
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .child(label);
  if (disabled) return el.opacity(0.45);
  return el.cursor_pointer()
    .hover((e) => e.bg(primary ? t.accent : ink(t, "14")).opacity(primary ? 0.9 : 1))
    .active((e) => e.opacity(0.8))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => onClick(cx));
}

/** Um link pequeno (.link). */
function link(t, id, label, onClick, { color = null, tip = null } = {}) {
  return div().id(id).text_size(11).text_color(color ?? t.accent).cursor_pointer().flex_none()
    .hover((e) => e.opacity(0.8))
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => onClick(cx))
    .child(label);
}

/** Um botão só de ícone, 28 x 28 (.gm-act). */
function iconBtn(t, id, icon, onClick, { tip = null, danger = false, disabled = false, label = null } = {}) {
  const el = h_flex().id(id).w(ACT).h(ACT).rounded(8).items_center().justify_center().flex_none().text_size(13).text_color(t.muted)
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .child(label ?? svg(icon).size(11));
  if (disabled) return el.opacity(0.45);
  return el.cursor_pointer()
    .hover((e) => e.bg(danger ? WARN(t) + "1f" : ink(t, "14")).text_color(danger ? WARN(t) : t.foreground))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => onClick(cx));
}

/** O selo de cor + texto de um número (.gd-count). */
const count = (t, n) => div().min_w(16).px(5).rounded(8).text_size(10.5).font_semibold().text_center().text_color(t.muted).bg(ink(t, "12")).child(String(n));

/** O ponto de estado (.sdot): 7 px. */
function stateDot(t, key, { online = true } = {}) {
  const dot = div().size(7).rounded_full().flex_none();
  if (!online || key === "off") return dot.border(1.5).border_color(t.dim);
  if (key === "ask") return dot.bg(AMBER(t)).loop("opacity", { from: 0.45, to: 1, period: 1200 });
  if (key === "busy") return dot.bg(t.foreground).loop("opacity", { from: 0.4, to: 1, period: 1600 });
  if (key === "stuck") return dot.bg(WARN(t));
  return dot.bg(t.dim);
}

/** O selo do estado do membro (.gst): 18 px de altura em qualquer estado. */
function statusChip(t, st, tip) {
  const k = st.key;
  const color = k === "ask" ? AMBER(t) : k === "stuck" ? WARN(t) : k === "busy" ? t.foreground : t.muted;
  const bg = k === "ask" ? AMBER(t) + "24" : k === "stuck" ? WARN(t) + "1f" : ink(t, "0f");
  return h_flex().gap(5).h(18).pl(6).pr(7).rounded(9).items_center().flex_none().bg(bg).text_size(10.5).font_semibold().text_color(color)
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .child(stateDot(t, k).size(6))
    .child(T.state[st.label]);
}

/** O crachá do agente (.agent-badge.mini). */
function agentBadge(t, agent) {
  const a = agent || "claude";
  const c = a === "agy" ? t.ansi4 : a === "codex" ? t.ansi2 : a === "opencode" ? t.ansi3 : t.ansi5;
  const name = { claude: "Claude", codex: "Codex", agy: "Antigravity", opencode: "OpenCode" }[a] ?? a;
  return div().px(5).h(14).rounded(6).flex_none().text_size(9.5).font_semibold().text_color(c).bg(c + "24").border_1().border_color(c + "40").child(name);
}

/** O controle de dois ou três estados (.gl-mode): o dono escolhe um. */
function segmented(t, id, options, value, onPick, { disabled = false, label = null } = {}) {
  return h_flex().id(id).gap(0).p(2).rounded(8).items_center().flex_none().bg(ink(t, "0d"))
    .when(Boolean(label), (e) => e.child(div().px(6).text_size(10.5).text_color(t.dim).child(label)))
    .children(options.map((o) => {
      const on = o.value === value;
      const el = div().id(`${id}-${o.value}`).h(22).px(9).rounded(6).flex_none().text_size(11).text_color(on ? t.foreground : t.muted)
        .when(on, (e) => e.bg(ink(t, "1a")).font_semibold())
        .when(Boolean(o.hint), (e) => e.tooltip(o.hint))
        .child(o.label);
      if (disabled) return el.opacity(on ? 0.8 : 0.45);
      if (on) return el;
      return el.cursor_pointer().hover((e) => e.text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => onPick(o.value, cx));
    }));
}

/** O bloco com título, dica e ação (.gd-card). */
function card(t, id, title, { hint = null, action = null, n = null } = {}, ...body) {
  return v_flex().id(id).px(14).pt(13).pb(14).gap(10).rounded(14).min_w(0).bg(ink(t, "08")).border_1().border_color(ink(t, "12"))
    .child(h_flex().gap(10).items_center().min_h(26)
      .child(h_flex().gap(4).items_center().flex_none()
        .child(div().text_size(13).font_semibold().child(title))
        .when(n != null, (e) => e.child(count(t, n))))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.muted).child(hint ?? ""))
      .when(Boolean(action), (e) => e.child(action)))
    .children(body.filter(Boolean));
}

const empty = (t, text) => div().text_size(12).text_color(t.muted).child(text);

/** Uma caixa de texto: a de verdade nasce no clique; até lá, uma de mentira do mesmo tamanho. */
function textBox(t, id, holder, { placeholder, multi = false, h = multi ? 74 : 28, onSubmit = () => {} }) {
  const frame = (el) => el.w_full().min_w(0).h(h).px(8).rounded(multi ? 11 : 8).border_1().border_color(t.input).bg(t.background).text_size(12).text_color(t.foreground);
  if (holder.input) return frame(multi ? Textarea.new(holder.input) : Input.new(holder.input));
  const make = (cx) => {
    sweep();
    const input = multi ? TextareaState.new({ placeholder, value: holder.text ?? "", rows: 3 }) : InputState.new({ placeholder, value: holder.text ?? "" });
    input.on("change", (_e, cx) => {
      holder.text = input.value();
      cx.notify();
    });
    input.on("submit", (_e, cx) => onSubmit(cx));
    holder.input = input;
    cx.notify();
    input.focus();
    cx.timer.after(80, () => input.focus());
  };
  const shown = holder.text;
  return frame(h_flex().id(id).when(multi, (e) => e.items_start().pt(6)).when(!multi, (e) => e.items_center()).text_color(shown ? t.foreground : t.dim).cursor_pointer()
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => make(cx))
    .child(div().min_w(0).truncate().child(shown || placeholder)));
}

// ── A lista (gs-side) ──────────────────────────────────────────────────────────────────────────────
function listItem(t, ctx, it) {
  const c = groupColor(t, it.color);
  const active = ctx.activeId === it.id && ui.view !== "new";
  const status = it.update === "warn" ? AMBER(t) : it.update === "idle" ? t.muted : t.ansi2;
  return v_flex().id(`gs-item-${it.id}`).relative().gap(8).pl(16).pr(12).py(10).rounded(12).flex_none()
    .bg(active ? c + "1c" : ink(t, "08")).border_1().border_color(active ? c + "73" : ink(t, "12"))
    .cursor_pointer().hover((e) => e.bg(active ? c + "22" : c + "10"))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => pick(it.id, cx))
    .child(div().absolute().left(6).top(10).bottom(10).w(3).rounded(2).bg(c).opacity(0.75))
    .child(h_flex().gap(10).items_center()
      .child(v_flex().gap(2).flex_1().min_w(0)
        .child(div().truncate().text_size(13).font_semibold().child(it.name))
        .child(h_flex().gap(0).min_w(0).overflow_hidden().text_size(11).text_color(t.muted).whitespace_nowrap()
          .child(div().text_color(it.online ? t.muted : WARN(t)).child(T.onlineOf(it.online, it.total)))
          .child(div().child(" · "))
          .child(it.leader ? div().child(`★ ${it.leader.name}`) : div().child(T.noLeader))
          .when(it.links.length > 0, (e) => e.child(div().id(`gs-link-${it.id}`).tooltip(T.linkedTip(it.links.join(", "))).text_color(t.foreground).child(` · ⇄ ${it.links.length}`)))
          .when(Boolean(it.view), (e) => e.child(div().id(`gs-view-${it.id}`).tooltip(it.view === "hidden" ? T.hiddenTip : T.compactTip).text_color(t.dim).child(` · ${it.view === "hidden" ? T.hiddenMark : T.compactMark}`)))))
      .child(h_flex().gap(5).items_center().flex_none()
        .when(it.waiting > 0, (e) => e.child(h_flex().id(`gs-wait-${it.id}`).tooltip(T.waitingTip(it.waiting)).min_w(18).h(18).px(5).rounded(9).items_center().justify_center().text_size(10.5).font_semibold().text_color(AMBER(t)).bg(AMBER(t) + "29").child(String(it.waiting))))
        .when(it.jobs > 0, (e) => e.child(h_flex().id(`gs-jobs-${it.id}`).tooltip(T.jobsTip(it.jobs)).gap(2).min_w(18).h(18).px(5).rounded(9).items_center().justify_center().text_size(10.5).font_semibold().text_color(t.accent).bg(t.accent + "26").child(`⚡${it.jobs}`)))
        .when(Boolean(it.update), (e) => e.child(div().size(8).rounded_full().flex_none().bg(status)))))
    .child(h_flex().gap(4).flex_wrap().pl(1)
      .children(it.dots.map((d) => {
        const dot = div().size(7).rounded_full().flex_none();
        const fill = d.key === "off" ? dot.border(1.5).border_color(t.dim) : d.key === "ask" ? dot.bg(AMBER(t)) : d.key === "busy" ? dot.bg(t.foreground) : d.key === "stuck" ? dot.bg(WARN(t)) : dot.bg(t.dim);
        // a coroa do líder: um anel; o tamanho é o mesmo para todos (11 px)
        return div().id(`gs-dot-${it.id}-${d.id}`).tooltip(`${d.name}: ${T.state[d.label]}`).size(11).rounded_full().flex_none().items_center().justify_center()
          .border(1.5).border_color(d.leader ? AMBER(t) + "b3" : "#00000000").child(fill);
      })));
}

function sidebar(t, ctx) {
  const { list, perm, snap } = ctx;
  const holder = {
    get input() {
      return ui.search;
    },
    set input(v) {
      ui.search = v;
    },
    get text() {
      return ui.query;
    },
    set text(v) {
      ui.query = v ?? "";
    },
  };
  const clear = (cx) => {
    ui.query = "";
    if (ui.search) {
      graveyard.push(ui.search);
      ui.search = null;
    }
    cx.notify();
  };
  const noSession = (snap.sessions ?? []).length < 1;
  const newOff = noSession || !perm.edit;
  const loose = list.loose;
  return v_flex().gap(12).min_w(0).when(!ctx.stacked, (e) => e.w(SIDE_W).flex_none()).when(ctx.stacked, (e) => e.w_full())
    .child(h_flex().gap(8).items_center().justify_between().h(26)
      .child(div().text_size(11).font_semibold().text_color(t.muted).child(T.title.toUpperCase()))
      .child(btn(t, "gs-new", `+ ${T.newGroup}`, (cx) => openEditor(cx, "new", blankDraft(list.groups)), { primary: true, disabled: newOff, tip: !perm.edit ? T.mirrorOff : noSession ? T.newNeedsSession : T.newTip })))
    .when(list.groups.length > 1, (e) => e.child(h_flex().gap(6).items_center()
      .child(svg(ICON.search).size(12).flex_none().text_color(t.dim))
      .child(div().flex_1().min_w(0).child(textBox(t, "gs-search", holder, { placeholder: T.search(list.groups.length), onSubmit: (cx) => {
        const id = stepGroup(list.items, ctx.activeId, 1);
        if (id) pick(id, cx);
      } })))
      .when(Boolean(ui.query), (x) => x.child(iconBtn(t, "gs-search-x", ICON.clear, clear, { tip: T.clearSearch })))))
    .child(v_flex().id("gs-list").gap(6)
      .children(list.items.map((it) => listItem(t, ctx, it)))
      .when(list.groups.length === 0, (e) => e.child(div().text_size(12).text_color(t.muted).child(T.emptyList)))
      .when(list.groups.length > 0 && list.items.length === 0, (e) => e.child(div().text_size(12).text_color(t.muted).child(T.noMatch(ui.query)))))
    .when(loose.length > 0, (e) => e.child(v_flex().id("gs-loose").gap(6).px(12).py(10).rounded(12).border_1().border_color(ink(t, "12"))
      .child(h_flex().id("gs-loose-title").gap(6).items_center().justify_between().cursor_pointer()
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          ui.looseOpen = !ui.looseOpen;
          cx.notify();
        })
        .child(div().text_size(11).font_semibold().text_color(t.muted).child(`${ui.looseOpen ? "▾" : "▸"} ${T.loose.toUpperCase()}`))
        .child(div().text_size(11).font_semibold().text_color(t.muted).child(String(loose.length))))
      .when(ui.looseOpen, (x) => x.child(v_flex().gap(4).children(loose.map((s) => h_flex().id(`gs-loose-${s.id}`).gap(6).items_center().min_w(0).text_size(12).tooltip(s.cwd ?? "")
        .child(stateDot(t, memberKey(s)))
        .child(div().flex_1().min_w(0).truncate().child(s.name))
        .child(agentBadge(t, s.agent))))))
      .child(link(t, "gs-loose-new", T.createWith(loose.length), (cx) => openEditor(cx, "new", blankDraft(list.groups, loose.map((s) => s.id))), { color: perm.edit ? t.accent : t.dim }))))
    .child(div().id("gs-chain").tooltip(T.chainTip).px(2).text_size(11).text_color(t.muted)
      .child(h_flex().flex_wrap().items_center()
        .child(div().child(T.chainA)).child(div().text_color(t.foreground).font_semibold().child(T.chainB)).child(div().child(T.chainC))
        .child(div().text_color(t.foreground).font_semibold().child(T.chainD)).child(div().child(T.chainE))));
}

const memberKey = (s) => (s.pending || s.state === "waiting" ? "ask" : s.state === "busy" ? "busy" : "idle");

// ── O grupo escolhido ──────────────────────────────────────────────────────────────────────────────
function header(t, ctx, d) {
  const { actions, perm, appMode } = ctx;
  const g = d.group;
  const c = groupColor(t, g.color);
  const viewOptions = PANEL_VIEWS.map((v) => ({ value: v, label: T.views[v], hint: T.viewHints[v] }));
  const value = g.view ?? "open";
  const org = ui.organize?.groupId === g.id ? ui.organize : null;
  const organize = (cx) => {
    if (org && !org.busy) {
      ui.organize = null;
      cx.notify();
      return;
    }
    ui.organize = { groupId: g.id, plan: null, busy: true, result: null, error: null };
    cx.notify();
    ask(actions, cx, "decor.organize", { group: g.id, dryRun: true }, (r, cx) => {
      if (ui.organize?.groupId !== g.id) return;
      ui.organize = r.error ? { groupId: g.id, error: r.error } : { groupId: g.id, plan: r, busy: false };
      cx.notify();
    });
  };
  const reopenAll = d.offline.length > 0 ? reopenPiece(t, { group: g, mode: appMode }, actions) : null;
  return v_flex().id(`gd-head-${g.id}`).gap(10).px(16).py(14).rounded(14).bg(c + "14").border_1().border_color(c + "4d")
    .child(h_flex().gap(12).items_center().min_w(0)
      .child(div().size(12).rounded(4).flex_none().bg(c))
      .child(div().max_w(320).truncate().text_size(19).font_semibold().child(g.name))
      .child(h_flex().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_size(12).text_color(t.muted)
        .child(div().child(`${T.members(g.roster.length)} · ${d.online === g.roster.length ? T.allOnline : T.someOnline(d.online)} · `))
        .child(d.leader ? div().child(`★ ${d.leader.name}`) : div().child(T.noLeader))))
    .child(h_flex().gap(8).items_center().flex_wrap()
      .child(segmented(t, `gd-view-${g.id}`, viewOptions, value, (v, cx) => act(actions, cx, `view:${g.id}`, "group.view", { id: g.id, view: v }), { disabled: !perm.view, label: T.panel }))
      .child(div().flex_1())
      .child(h_flex().gap(6).items_center().flex_wrap().justify_end()
        .when(Boolean(reopenAll), (e) => e.child(reopenAll))
        .when(d.online > 0, (e) => e.child(btn(t, `gd-org-${g.id}`, ui.organize?.busy && org ? T.organizing : T.organize, organize, { on: Boolean(org), disabled: !perm.organize || Boolean(org?.busy), tip: T.organizeTip })))
        .child(btn(t, `gd-announce-${g.id}`, `➤ ${T.announce}`, (cx) => act(actions, cx, `announce:${g.id}`, "group.announce", { id: g.id }, T.announced), { disabled: !perm.announce || ui.busy.has(`announce:${g.id}`), tip: perm.announce ? T.announceTip : T.mirrorOff }))
        .child(btn(t, `gd-edit-${g.id}`, `✎ ${T.edit}`, (cx) => openEditor(cx, "edit", draftFrom(g)), { disabled: !perm.edit, tip: perm.edit ? T.editTip : T.mirrorOff }))
        .child(deleteBox(t, ctx, g))))
    ;
}

function deleteBox(t, ctx, g) {
  const { actions, perm } = ctx;
  if (!ui.askDelete) return iconBtn(t, `gd-del-${g.id}`, ICON.remove, (cx) => {
    ui.askDelete = true;
    cx.notify();
  }, { tip: perm.edit ? T.deleteTip : T.mirrorOff, danger: true, disabled: !perm.edit });
  const go = (notify) => (cx) => act(actions, cx, `del:${g.id}`, "group.delete", { id: g.id, notify }, null, () => {
    ui.askDelete = false;
  });
  return h_flex().gap(8).items_center().flex_wrap().text_size(12)
    .child(div().child(T.deleteAsk(g.name)))
    .child(link(t, `gd-del-yes-${g.id}`, T.deleteNotify, go(true), { color: WARN(t) }))
    .child(link(t, `gd-del-quiet-${g.id}`, T.deleteQuiet, go(false), { color: WARN(t) }))
    .child(link(t, `gd-del-no-${g.id}`, T.no, (cx) => {
      ui.askDelete = false;
      cx.notify();
    }));
}

/** O Reabrir (G6), sem derrubar a tela se a peça falhar. */
function reopenPiece(t, data, actions) {
  try {
    return reopenView(t, data, actions, { compact: false });
  } catch (e) {
    console.log(`terminus: o reabrir falhou: ${e?.message ?? e}`);
    return null;
  }
}

/** Uma peça de outro pacote: null se ela não está pronta ou se falhou (a tela segue sem ela). */
function piece(name, fn) {
  try {
    return fn() ?? null;
  } catch (e) {
    console.log(`terminus: a peça ${name} falhou: ${e?.message ?? e}`);
    return null;
  }
}

function commandCard(t, ctx, d) {
  const { actions, perm, snap } = ctx;
  const g = d.group;
  const leader = d.leader;
  let st = ui.cmd.get(g.id);
  if (!st) ui.cmd.set(g.id, (st = { input: null, text: "", sending: false }));
  const block = leader ? commandBlock(g, { mode: perm.mode, sessions: snap.sessions ?? [] }) : null;
  // o líder fechado não bloqueia: o comando espera ele voltar (o Electron)
  const hard = block && block.why !== "leaderOffline" ? commandWhyText(G, block) : null;
  const text = (st.text ?? "").trim();
  const send = (cx) => {
    if (!text || st.sending || hard) return;
    st.sending = true;
    cx.notify();
    ask(actions, cx, "group.command", { id: g.id, text }, (r, cx) => {
      st.sending = false;
      if (r.error) return say(cx, r.error, true);
      st.text = "";
      if (st.input) {
        graveyard.push(st.input);
        st.input = null;
      }
      say(cx, T.commandQueued(leader.name));
    });
  };
  const body = !leader
    ? empty(t, T.commandNoLeader)
    : hard
      ? empty(t, hard)
      : v_flex().gap(8)
        .child(textBox(t, `gd-cmd-box-${g.id}`, st, { placeholder: T.commandPlaceholder(leader.name, d.others), multi: true, onSubmit: send }))
        .child(h_flex().gap(10).items_center().h(26)
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(AMBER(t)).child(!leader.online ? T.commandLeaderClosed : ""))
          .child(btn(t, `gd-cmd-go-${g.id}`, st.sending ? T.sending : `➤ ${T.sendToLeader}`, send, { primary: true, small: false, disabled: !text || st.sending })));
  return card(t, `gd-cmd-${g.id}`, T.commandTitle, { hint: leader ? T.commandHint(leader.name) : T.commandNeedsLeader }, body);
}

// ── Os membros ─────────────────────────────────────────────────────────────────────────────────────
function personaPills(t, id, personas, value, onPick, enabled) {
  return h_flex().gap(5).flex_wrap().items_center()
    .children([{ id: "", title: T.noPersona }, ...personas].map((p) => {
      const on = (value || "") === p.id;
      const el = div().id(`${id}-${p.id || "none"}`).px(8).py(3).rounded(6).border_1().text_size(11.5).flex_none()
        .border_color(on ? t.accent : t.border).bg(on ? t.accent + "22" : ink(t, "08")).text_color(on ? t.foreground : t.muted)
        .when(Boolean(p.description), (e) => e.tooltip(p.description))
        .child(p.title);
      if (!enabled) return el.opacity(on ? 0.7 : 0.45);
      return el.cursor_pointer().hover((e) => e.bg(on ? t.accent + "33" : ink(t, "14"))).on_mouse_down("left", stop).on_click((_e, cx) => onPick(p.id, cx));
    }));
}

/** O seletor da persona: um botão de 136 px que abre as opções embaixo (o `select` do Electron). */
function personaChip(t, id, label, open, enabled, onToggle) {
  const el = h_flex().id(id).w(PERSONA_W).h(ACT).px(8).gap(4).rounded(8).items_center().flex_none().text_size(11.5).tooltip(T.personaTip)
    .bg(ink(t, "0f")).border_1().border_color(open ? t.accent : ink(t, "1c")).text_color(t.foreground)
    .child(div().flex_1().min_w(0).truncate().child(label))
    .child(svg(open ? ICON.down : ICON.right).size(10).flex_none().text_color(t.muted));
  if (!enabled) return el.opacity(0.45);
  return el.cursor_pointer().hover((e) => e.bg(ink(t, "14"))).on_mouse_down("left", stop).on_click((_e, cx) => onToggle(cx));
}

function memberRow(t, ctx, d, r) {
  const { actions, perm, snap, appMode } = ctx;
  const g = d.group;
  const { m, s, status } = r;
  const personas = (snap.personas ?? []).filter((p) => !p.leader);
  const personaTitle = personas.find((p) => p.id === r.persona)?.title ?? null;
  const id = (x) => `gm-${g.id}-${m.sessionId}-${x}`;
  const ask_ = status.key === "ask";
  const tip = s?.since && m.online ? T.stateSince(T.state[status.label], ago(s.since, ctx.now)) : T.state[status.label];
  const setPersona = (v, cx) => act(actions, cx, `persona:${m.sessionId}`, "group.save", personaSave(g, m.sessionId, v), v ? T.personaSet(m.name, personas.find((p) => p.id === v)?.title ?? v) : T.personaCleared(m.name), () => {
    ui.personaOpen = null;
  });
  const out = ui.askOut === m.sessionId;
  const reopenRow = !m.online ? reopenPiece(t, { member: m, group: g, mode: appMode }, actions) : null;
  return v_flex().id(id("row")).relative().gap(6).px(12).py(9).rounded(11).flex_none()
    .bg(r.m.leader ? AMBER(t) + "0a" : ink(t, "06")).border_1().border_color(r.m.leader ? AMBER(t) + "61" : ask_ ? AMBER(t) + "4d" : ink(t, "12"))
    .hover((e) => e.bg(r.m.leader ? AMBER(t) + "10" : ink(t, "0b")))
    .when(!m.online, (e) => e.opacity(0.7))
    .when(ask_, (e) => e.child(div().absolute().left(0).top(4).bottom(4).w(3).rounded(2).bg(AMBER(t))))
    .child(h_flex().gap(12).items_center().min_w(0)
      .child(h_flex().gap(8).items_center().flex_1().min_w(0).h(20)
        .child(m.online
          ? div().id(id("name")).min_w(0).truncate().text_size(13).font_semibold().cursor_pointer().tooltip(T.terminalTip(m.name, s?.cwd ?? null))
            .hover((e) => e.underline())
            .on_mouse_down("left", stop).on_click(() => focusTerminal(r.address)).child(m.name)
          : div().id(id("name")).min_w(0).truncate().text_size(13).font_semibold().child(m.name))
        .when(m.leader, (e) => e.child(div().id(id("lead")).tooltip(T.leaderTagTip).flex_none().text_size(11).font_semibold().text_color(AMBER(t)).child(`★ ${T.leaderTag}`))))
      .child(h_flex().gap(4).items_center().flex_none()
        .child(r.fixedPersona
          ? h_flex().id(id("persona-fixed")).w(PERSONA_W).h(ACT).px(8).rounded(8).items_center().flex_none().text_size(11.5).text_color(AMBER(t)).tooltip(T.personaFixedTip).child(`★ ${T.personaFixed}`)
          : personaChip(t, id("persona"), personaTitle ?? T.noPersona, ui.personaOpen === m.sessionId, perm.edit, (cx) => {
            ui.personaOpen = ui.personaOpen === m.sessionId ? null : m.sessionId;
            ui.askOut = null;
            cx.notify();
          }))
        .child(r.canLead
          ? iconBtn(t, id("lead-btn"), null, (cx) => act(actions, cx, `lead:${m.sessionId}`, "group.save", saveOf(g, { leader: m.sessionId }), T.nowLeader(m.name)), { tip: perm.edit ? T.makeLeaderTip : T.mirrorOff, label: "★", disabled: !perm.edit })
          : div().size(ACT).flex_none())
        .child(m.online
          ? btn(t, id("go"), `› ${T.terminal}`, () => focusTerminal(r.address), { tip: T.goTip, w: GO_W, small: false, disabled: !r.address })
          : div().w(GO_W).flex_none())
        .child(iconBtn(t, id("out"), ICON.remove, (cx) => {
          ui.askOut = out ? null : m.sessionId;
          ui.personaOpen = null;
          cx.notify();
        }, { tip: r.only ? T.onlyTip : T.removeTip, danger: true, disabled: !perm.edit })))
    )
    .child(h_flex().gap(6).items_center().h(18).min_w(0).overflow_hidden()
      .child(statusChip(t, status, tip))
      .child(agentBadge(t, m.agent))
      .when(Boolean(r.model), (e) => e.child(div().id(id("model")).flex_none().text_size(11).text_color(t.muted).tooltip(T.modelTip).child(r.model)))
      .child(div().min_w(0).truncate().text_size(11).text_color(t.muted).child(`@${r.peer}`))
      .when(r.temp, (e) => e.child(div().id(id("temp")).flex_none().text_size(10.5).text_color(AMBER(t)).tooltip(T.tempTip).child(T.tempTag)))
      .when(Boolean(s?.dirName), (e) => e.child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(`· ${s.dirName}`))))
    .when(Boolean(reopenRow), (e) => e.child(div().id(id("reopen")).child(reopenRow)))
    .when(ui.personaOpen === m.sessionId && !r.fixedPersona, (e) => e.child(v_flex().gap(6).pt(6).border_t(1).border_color(ink(t, "12"))
      .child(personaPills(t, id("pp"), personas, r.persona, setPersona, perm.edit))))
    .when(out, (e) => e.child(h_flex().id(id("confirm")).gap(8).items_center().flex_wrap().pt(6).border_t(1).border_color(ink(t, "12")).text_size(12)
      .child(div().child(r.only ? T.removeOnly : T.removeAsk(m.name)))
      .when(!r.only, (x) => x.child(link(t, id("out-yes"), T.removeYes, (cx) => act(actions, cx, `out:${m.sessionId}`, "group.save", removeSave(g, m.sessionId), T.left(m.name), () => {
        ui.askOut = null;
      }), { color: WARN(t) })))
      .child(link(t, id("out-no"), r.only ? T.ok : T.no, (cx) => {
        ui.askOut = null;
        cx.notify();
      }))));
}

function addOpen(t, ctx, d) {
  const { actions, perm, snap } = ctx;
  const g = d.group;
  const loose = looseSessions(snap);
  const personas = (snap.personas ?? []).filter((p) => !p.leader);
  if (!loose.length) return empty(t, T.allInGroups);
  return v_flex().gap(6).children(loose.map((s) => {
    const open = ui.addPersonaOpen === s.id;
    const value = ui.addPersona[s.id] ?? "";
    return v_flex().id(`gd-open-${s.id}`).gap(6).px(10).py(6).rounded(10).bg(ink(t, "06")).border_1().border_color(ink(t, "12"))
      .child(h_flex().gap(8).items_center().min_w(0)
        .child(stateDot(t, memberKey(s)))
        .child(div().id(`gd-open-name-${s.id}`).min_w(0).truncate().font_semibold().tooltip(s.cwd ?? "").child(s.name))
        .child(agentBadge(t, s.agent))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(s.dirName ?? ""))
        .child(personaChip(t, `gd-open-persona-${s.id}`, personas.find((p) => p.id === value)?.title ?? T.noPersona, open, perm.edit, (cx) => {
          ui.addPersonaOpen = open ? null : s.id;
          cx.notify();
        }))
        .child(btn(t, `gd-open-add-${s.id}`, `+ ${T.addBtn}`, (cx) => act(actions, cx, `join:${s.id}`, "group.save", joinSave(g, s, value), T.joined(s.name)), { disabled: !perm.edit || ui.busy.has(`join:${s.id}`) })))
      .when(open, (e) => e.child(personaPills(t, `gd-open-pp-${s.id}`, personas, value, (v, cx) => {
        ui.addPersona[s.id] = v;
        ui.addPersonaOpen = null;
        cx.notify();
      }, perm.edit)));
  }));
}

function addPanel(t, ctx, d) {
  const { actions, perm, snap, appMode } = ctx;
  const loose = looseSessions(snap);
  const tab = (id, label, n) => {
    const on = ui.addTab === id;
    return h_flex().id(`gd-tab-${id}`).gap(6).items_center().h(28).px(10).rounded(8).flex_none().text_size(12).text_color(on ? t.foreground : t.muted)
      .when(on, (e) => e.bg(ink(t, "14")).font_semibold())
      .when(!on, (e) => e.cursor_pointer().hover((x) => x.text_color(t.foreground)).on_mouse_down("left", stop).on_click((_e, cx) => {
        ui.addTab = id;
        cx.notify();
      }))
      .child(label)
      .when(n > 0, (e) => e.child(count(t, n)));
  };
  const form = ui.addTab === "new"
    ? piece("member-form", () => memberForm(t, { snap, mode: appMode, now: ctx.now }, actions, { groupId: d.group.id, onDone: () => {
      ui.adding = false;
      poke();
    } }))
    : addOpen(t, ctx, d);
  return fading(v_flex().id(`gd-add-${d.group.id}`).gap(10).p(10).rounded(10).border_1().border_color(ink(t, "12")).bg(ink(t, "06"))
    .child(h_flex().gap(4).items_center()
      .child(tab("new", T.addNew, 0))
      .child(tab("open", T.addOpen, loose.length)))
    .child(form ?? empty(t, T.loading))
    .when(!perm.edit, (e) => e.child(div().text_size(11).text_color(AMBER(t)).child(T.mirrorOff))), "add");
}

function membersCard(t, ctx, d) {
  const { perm } = ctx;
  const g = d.group;
  const action = btn(t, `gd-add-btn-${g.id}`, ui.adding ? T.close : `+ ${T.add}`, (cx) => {
    ui.adding = !ui.adding;
    if (ui.adding) fadeIn("add", cx);
    cx.notify();
  }, { on: ui.adding, disabled: !perm.edit, tip: perm.edit ? null : T.mirrorOff });
  return card(t, `gd-members-${g.id}`, T.membersTitle, { n: g.roster.length, action },
    ui.adding ? addPanel(t, ctx, d) : null,
    v_flex().gap(6).children(d.rows.map((r) => memberRow(t, ctx, d, r))));
}

// ── A coluna lateral ───────────────────────────────────────────────────────────────────────────────
function linksCard(t, ctx, d) {
  const { actions, perm } = ctx;
  const g = d.group;
  const modes = [
    { value: "leaders", label: T.modeLeaders, hint: T.modeLeadersHint },
    { value: "all", label: T.modeAll, hint: T.modeAllHint },
  ];
  const action = btn(t, `gl-add-${g.id}`, ui.linking ? T.close : `+ ${T.link}`, (cx) => {
    ui.linking = !ui.linking;
    if (ui.linking) fadeIn("link", cx);
    cx.notify();
  }, { on: ui.linking, disabled: !perm.edit || ctx.list.groups.length < 2, tip: perm.edit ? T.linkTip : T.mirrorOff });
  const items = d.links.map(({ link: l, lead }) => v_flex().id(`gl-item-${l.id}`).gap(5).px(9).py(8).rounded(10).bg(groupColor(t, l.color) + "10").border_1().border_color(groupColor(t, l.color) + "33")
    .child(h_flex().gap(6).items_center().justify_between()
      .child(h_flex().id(`gl-name-${l.id}`).gap(7).items_center().min_w(0).cursor_pointer().tooltip(T.linkOpenTip(l.name))
        .hover((e) => e.opacity(0.85))
        .on_mouse_down("left", stop).on_click((_e, cx) => pick(l.groupId, cx))
        .child(div().size(9).rounded(3).flex_none().bg(groupColor(t, l.color)))
        .child(div().min_w(0).truncate().text_size(12.5).font_semibold().child(l.name)))
      .child(iconBtn(t, `gl-off-${l.id}`, ICON.remove, (cx) => act(actions, cx, `unlink:${l.id}`, "link.delete", { id: l.id }, T.unlinked(g.name, l.name)), { tip: perm.edit ? T.linkOffTip : T.mirrorOff, danger: true, disabled: !perm.edit })))
    .child(h_flex().gap(6).items_center().justify_between().flex_wrap()
      .child(div().text_size(11).text_color(t.muted).child(lead ? `★ ${lead.name}${lead.online ? "" : T.linkClosed}` : T.noLeader))
      .child(segmented(t, `gl-mode-${l.id}`, modes, l.mode, (v, cx) => act(actions, cx, `mode:${l.id}`, "link.save", { a: g.id, b: l.groupId, mode: v }, T.modeSet(g.name, l.name, v)), { disabled: !perm.edit }))));
  const addBox = ui.linking
    ? fading(v_flex().id(`gl-add-box-${g.id}`).gap(8).pt(2)
      .child(d.free.length === 0
        ? empty(t, T.linkNone)
        : v_flex().gap(8)
          .child(h_flex().gap(5).flex_wrap().children(d.free.map((x) => {
            const on = ui.linkTo === x.id;
            return div().id(`gl-pick-${x.id}`).px(8).py(3).rounded(6).border_1().text_size(11.5).flex_none().cursor_pointer()
              .border_color(on ? t.accent : t.border).bg(on ? t.accent + "22" : ink(t, "08")).text_color(on ? t.foreground : t.muted)
              .hover((e) => e.bg(on ? t.accent + "33" : ink(t, "14")))
              .on_mouse_down("left", stop).on_click((_e, cx) => {
                ui.linkTo = x.id;
                cx.notify();
              }).child(x.name);
          })))
          .child(h_flex().gap(8).items_center().flex_wrap()
            .child(segmented(t, `gl-new-mode-${g.id}`, modes, ui.linkMode, (v, cx) => {
              ui.linkMode = v;
              cx.notify();
            }))
            .child(btn(t, `gl-go-${g.id}`, T.link, (cx) => {
              const to = d.free.find((x) => x.id === ui.linkTo);
              if (!to) return;
              act(actions, cx, `link:${g.id}`, "link.save", { a: g.id, b: to.id, mode: ui.linkMode }, T.linked(to.name), () => {
                ui.linkTo = "";
                ui.linking = false;
              });
            }, { primary: true, disabled: !ui.linkTo })))), "link")
    : null;
  return card(t, `gl-card-${g.id}`, T.linksTitle, { n: d.links.length, hint: T.linksHint, action },
    d.links.length === 0 && !ui.linking ? empty(t, T.linksEmpty) : null,
    d.links.length > 0 ? v_flex().gap(6).children(items) : null,
    addBox);
}

/** A Conversa do grupo: a peça do G3, ou (sem ela) a lista do Electron. */
function talkBody(t, ctx, d) {
  const { snap, appMode, actions, now } = ctx;
  const g = d.group;
  const fromPiece = piece("timeline", () => timelineView(t, { snap, mode: appMode, now, groupId: g.id, messages: d.messages }, actions, { groupId: g.id, compact: true, width: ctx.width }));
  if (fromPiece) return fromPiece;
  if (!d.messages.length) return empty(t, T.talkEmpty);
  const shown = talkShown(d.messages, ui.talkAll);
  return v_flex().gap(8)
    .child(v_flex().gap(6).children(shown.map((m) => {
      const bad = m.status === "failed" || m.status === "expired";
      return v_flex().id(`gd-talk-${m.id}`).gap(2).pl(10).border_l(2).border_color(bad ? WARN(t) + "80" : m.status === "delivered" ? t.ansi2 + "80" : ink(t, "1c"))
        .child(h_flex().gap(6).items_center().flex_wrap().text_size(11.5)
          .child(div().font_semibold().child(`@${m.from}`)).child(div().child(`→ @${m.to}`))
          .when(Boolean(m.cross), (e) => e.child(div().id(`gd-talk-cross-${m.id}`).tooltip(T.talkCross).text_size(10.5).font_semibold().text_color(t.accent).child(`⇄ ${m.cross}`)))
          .child(div().text_color(t.muted).child(`· ${ago(m.at, now)}`))
          .child(div().id(`gd-talk-st-${m.id}`).tooltip(m.error ?? "").text_size(10.5).text_color(bad ? WARN(t) : m.status === "delivered" ? t.ansi2 : t.muted).child(T.talkStatus[m.status] ?? m.status)))
        .child(div().text_size(12).text_color(t.muted).child(m.text));
    })))
    .when(d.messages.length > 6, (e) => e.child(link(t, `gd-talk-more-${g.id}`, ui.talkAll ? T.talkLast : T.talkMore(Math.min(40, d.messages.length)), (cx) => {
      ui.talkAll = !ui.talkAll;
      cx.notify();
    })));
}

function jobsCard(t, ctx, d) {
  const { actions } = ctx;
  return card(t, `gd-jobs-${d.group.id}`, T.jobsTitle, { n: d.jobs.length, hint: T.jobsHint },
    d.jobs.length === 0
      ? empty(t, T.jobsEmpty)
      : v_flex().gap(6).children(d.jobs.map((j) => h_flex().id(`gd-job-${j.id}`).gap(6).items_center().text_size(12)
        .child(div().text_color(t.accent).flex_none().child("⚡"))
        .child(h_flex().flex_1().min_w(0).gap(4).flex_wrap()
          .child(div().child(`${j.label} →`)).child(div().font_semibold().child(j.who ?? T.jobSession))
          .when(Boolean(j.reason), (e) => e.child(div().italic().text_color(t.muted).child(`· ${j.reason}`))))
        .child(j.electron
          ? div().id(`gd-job-x-${j.id}`).tooltip(T.jobElectron).text_size(11).text_color(t.dim).child(T.jobCancel)
          : link(t, `gd-job-x-${j.id}`, T.jobCancel, (cx) => act(actions, cx, `job:${j.id}`, "job.cancel", { id: j.id }))))));
}

function detailView(t, ctx, d) {
  const { snap, appMode, actions, now } = ctx;
  const g = d.group;
  const org = ui.organize?.groupId === g.id
    ? piece("organize", () => organizeView(t, { snap, mode: appMode, now, organize: ui.organize }, {
      ...actions,
      organizeGo: (groupId) => {
        if (!ui.organize || ui.organize.busy) return;
        ui.organize = { ...ui.organize, busy: true };
        poke();
        Promise.resolve()
          .then(() => requester(actions)("decor.organize", { group: groupId }))
          .catch(failed)
          .then((r) => {
            ui.organize = r?.error ? { groupId, error: r.error } : { groupId, result: r };
            poke();
          });
      },
      organizeCancel: () => {
        ui.organize = null;
        poke();
      },
    }, {}))
    : null;
  const reqs = piece("leader-requests", () => leaderRequests(t, { snap, mode: appMode }, actions, { groupId: g.id }));
  const update = d.online > 0 ? piece("group-update", () => groupUpdate(t, { snap, mode: appMode, now, group: g }, actions, { groupId: g.id, compact: true })) : null;
  const main = v_flex().gap(14).min_w(0).flex_1()
    .child(commandCard(t, ctx, d))
    .child(membersCard(t, ctx, d));
  const side = v_flex().gap(14).min_w(0)
    .when(ctx.wide, (e) => e.w(SIDE_COL_W).flex_none())
    .when(!ctx.wide, (e) => e.w_full())
    .when(Boolean(update), (e) => e.child(card(t, `gd-update-${g.id}`, T.updateTitle, { hint: T.updateHint }, update)))
    .child(linksCard(t, ctx, d))
    .child(card(t, `gd-talk-card-${g.id}`, T.talkTitle, { hint: T.talkHint }, talkBody(t, ctx, d)))
    .child(jobsCard(t, ctx, d));
  const flash = ui.flash;
  return fading(v_flex().id(`gd-${g.id}`).gap(14).min_w(0)
    .child(header(t, ctx, d))
    .when(Boolean(org), (e) => e.child(org))
    // o aviso tem a sua altura sempre: nada pula quando ele chega
    .child(h_flex().gap(6).items_center().h(16).px(2).text_size(12).text_color(flash?.bad ? WARN(t) : t.ansi2)
      .opacity(flash?.on ? 1 : 0).transition("opacity", FADE)
      .child(flash?.bad ? "" : "✓").child(div().min_w(0).truncate().child(flash?.text ?? "")))
    .when(Boolean(reqs), (e) => e.child(reqs))
    .child(ctx.wide ? h_flex().gap(14).items_start().child(main).child(side) : v_flex().gap(14).child(main).child(side)), "detail");
}

// ── O editor (criar e editar) ──────────────────────────────────────────────────────────────────────
function step(t, n, title, ...body) {
  return h_flex().gap(12).py(12).items_start().border_t(n === 1 ? 0 : 1).border_color(ink(t, "12"))
    .child(div().size(22).rounded_full().flex_none().mt(1).items_center().justify_center().text_size(11).font_semibold().text_color(t.accent).bg(t.accent + "1f").child(String(n)))
    .child(v_flex().gap(8).flex_1().min_w(0).child(div().text_size(12.5).font_semibold().child(title)).children(body.filter(Boolean)));
}

/** A caixinha de marcar: 15 px, marcada ou não (o mesmo tamanho). */
const checkBox = (t, on) => h_flex().size(15).rounded(4).flex_none().items_center().justify_center().border_1().border_color(on ? t.accent : ink(t, "40")).bg(on ? t.accent : "#00000000")
  .when(on, (e) => e.child(svg(ICON.check).size(10).text_color(t.accent_foreground ?? t.background)));

function checkbox(t, id, on, label, onToggle, { disabled = false, tip = null } = {}) {
  const el = h_flex().id(id).gap(9).items_center().min_w(0).child(checkBox(t, on)).child(div().min_w(0).truncate().text_size(12).text_color(t.foreground).child(label))
    .when(Boolean(tip), (e) => e.tooltip(tip));
  if (disabled) return el.opacity(0.55);
  return el.cursor_pointer().on_mouse_down("left", stop).on_click((_e, cx) => onToggle(cx));
}

function pickRow(t, ctx, d0, r, existing) {
  const personas = (ctx.snap.personas ?? []).filter((p) => !p.leader);
  const on = d0.members.includes(r.sessionId);
  const id = (x) => `ed-${r.sessionId}-${x}`;
  const open = d0.personaOpen === r.sessionId;
  const value = d0.personas[r.sessionId] ?? "";
  const stateKey = r.online ? (r.state === "busy" ? "busy" : r.state === "waiting" ? "ask" : "idle") : "off";
  return v_flex().id(id("row")).gap(6).px(10).py(6).rounded(10).flex_none()
    .bg(on ? t.accent + "12" : ink(t, "06")).border_1().border_color(on ? t.accent + "59" : ink(t, "12"))
    .when(Boolean(r.other) || !r.online, (e) => e.opacity(0.55))
    .child(h_flex().gap(10).items_center().min_w(0)
      .child(h_flex().id(id("check")).gap(8).items_center().flex_1().min_w(0)
        .when(!r.other, (e) => e.cursor_pointer().on_mouse_down("left", stop).on_click((_e, cx) => {
          Object.assign(d0, toggleMember(d0, r.sessionId));
          cx.notify();
        }))
        .child(checkBox(t, on))
        .child(stateDot(t, stateKey, { online: r.online }))
        .child(div().min_w(0).truncate().font_semibold().child(r.name))
        .child(div().flex_none().text_size(12).text_color(t.muted).child(`@${peerLabel(r, existing)}`))
        .child(agentBadge(t, r.agent))
        .child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(r.dir ?? ""))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(r.online ? T.stateOf[r.state ?? "idle"] : T.stateOf.off))
        .when(Boolean(r.other), (e) => e.child(div().flex_none().text_size(11).text_color(t.dim).child(T.inOther(r.other)))))
      .when(on, (e) => e.child(personaChip(t, id("persona"), personas.find((p) => p.id === value)?.title ?? T.noPersona, open, true, (cx) => {
        d0.personaOpen = open ? null : r.sessionId;
        cx.notify();
      })))
      .when(on, (e) => e.child(h_flex().id(id("leader")).gap(5).h(24).px(9).rounded(8).items_center().flex_none().text_size(11.5).tooltip(T.leaderTagTip)
        .text_color(d0.leader === r.sessionId ? AMBER(t) : t.muted).bg(d0.leader === r.sessionId ? AMBER(t) + "24" : "#00000000")
        .when(d0.leader === r.sessionId, (x) => x.font_semibold())
        .cursor_pointer().hover((x) => x.text_color(AMBER(t)).bg(AMBER(t) + "14"))
        .on_mouse_down("left", stop).on_click((_e, cx) => {
          d0.leader = d0.leader === r.sessionId ? null : r.sessionId;
          cx.notify();
        })
        .child(`★ ${d0.leader === r.sessionId ? T.isLeader : T.makeLeader}`))))
    .when(on && open, (e) => e.child(personaPills(t, id("pp"), personas, value, (v, cx) => {
      d0.personas = { ...d0.personas, [r.sessionId]: v || null };
      d0.personaOpen = null;
      cx.notify();
    }, true)));
}

function noticeBlock(t, d, snap) {
  const n = noticeSample(d, snap, T);
  const box = (key, head, text) => v_flex().id(`ed-notice-${key}`).gap(2).pl(12).py(8).pr(12).rounded(10).bg(ink(t, "08")).border_l(2).border_color(t.accent + "99")
    .child(div().text_size(11).font_semibold().text_color(t.muted).child(head))
    .child(div().text_size(12).text_color(t.foreground).child(text));
  if (n.error) return div().text_size(11.5).text_color(WARN(t)).child(T.noticeError(n.error));
  if (!d.members.length) return div().text_size(11.5).text_color(t.dim).child(T.noticeEmpty);
  return v_flex().gap(8)
    .when(n.off, (e) => e.child(div().text_size(11.5).text_color(t.muted).child(T.noticeOff)))
    .when(n.unchanged, (e) => e.child(div().text_size(11.5).text_color(t.muted).child(T.noticeNone)))
    .children(n.announces.map((a) => box(a.sessionId, T.noticeFor(a.who, a.leader), a.text)))
    .children(n.farewells.map((f) => box(`bye-${f.sessionId}`, T.noticeFarewell(f.who), f.text)))
    .when(n.personas > 0, (e) => e.child(div().text_size(11.5).text_color(t.muted).child(T.noticePersonas(n.personas))));
}

function editor(t, ctx) {
  const { actions, snap, perm } = ctx;
  const d = ui.draft;
  if (!d) return null;
  const { rows, existing } = editorRows(snap, d.id);
  const ordered = orderedRows(rows, d);
  const c = groupColor(t, d.color);
  const mayAnnounce = d.announce;
  const save = (cx) => {
    if (d.saving || !canSave(d) || !perm.edit) return;
    d.saving = true;
    d.err = null;
    cx.notify();
    ask(actions, cx, "group.save", draftPayload(d, rows, existing), (r, cx) => {
      d.saving = false;
      if (r.error) {
        d.err = r.error;
        return;
      }
      closeEditor(cx, r.id ?? d.id);
    });
  };
  return fading(v_flex().id("ed-root").px(18).pt(16).pb(14).rounded(16).bg(t.surface).border_1().border_color(c + "40")
    .child(div().text_size(14.5).font_semibold().mb(6).child(d.id ? T.editorEdit(existing?.name ?? d.name) : T.editorNew))
    .when(!perm.edit, (e) => e.child(div().text_size(11.5).text_color(AMBER(t)).pb(6).child(T.mirrorOff)))
    .child(step(t, 1, T.step1,
      h_flex().gap(14).items_center().flex_wrap()
        .child(div().w(300).max_w(360).child(textBox(t, "ed-name", { get input() { return d.input; }, set input(v) { d.input = v; }, get text() { return d.name; }, set text(v) { d.name = v ?? ""; } }, { placeholder: T.namePlaceholder })))
        .child(h_flex().gap(6).items_center().children(GROUP_COLORS.map((col) => {
          const on = d.color === col;
          const cc = groupColor(t, col);
          // o anel é sempre do mesmo tamanho: só muda de cor
          return div().id(`ed-color-${col}`).size(30).rounded_full().flex_none().items_center().justify_center().border(2).border_color(on ? cc : "#00000000")
            .cursor_pointer().on_mouse_down("left", stop).on_click((_e, cx) => {
              d.color = col;
              cx.notify();
            }).child(div().size(22).rounded_full().bg(cc));
        })))))
    .child(step(t, 2, T.step2,
      v_flex().gap(4).children(ordered.map((r) => pickRow(t, ctx, d, r, existing))),
      div().text_size(11.5).text_color(t.muted).child(T.pickHint)))
    .child(step(t, 3, T.step3,
      checkbox(t, "ed-announce", mayAnnounce, d.id ? T.announceEdit : T.announceNew, (cx) => {
        d.announce = !d.announce;
        cx.notify();
      }),
      link(t, "ed-show-text", d.showText ? T.hideText : T.showText, (cx) => {
        d.showText = !d.showText;
        cx.notify();
      }),
      d.showText ? noticeBlock(t, d, snap) : null))
    .child(div().h(18).pt(2).text_size(11.5).text_color(WARN(t)).child(d.err ?? ""))
    .child(h_flex().gap(8).justify_end().pt(4)
      .child(btn(t, "ed-cancel", T.cancel, (cx) => closeEditor(cx, null), { small: false }))
      .child(btn(t, "ed-save", d.saving ? T.saving : d.id ? `✓ ${T.save}` : `✓ ${d.announce ? T.createNotify : T.create}`, save, { primary: true, small: false, disabled: d.saving || !canSave(d) || !perm.edit }))), "editor");
}

// ── A tela ─────────────────────────────────────────────────────────────────────────────────────────
function welcome(t, ctx) {
  const { perm, snap, list } = ctx;
  const off = (snap.sessions ?? []).length < 1 || !perm.edit;
  return v_flex().id("gs-welcome").gap(10).items_start().max_w(560).p(28).rounded(16).bg(ink(t, "08")).border_1().border_color(ink(t, "12"))
    .child(div().text_size(18).font_semibold().child(T.welcomeTitle))
    .child(div().text_size(13).text_color(t.muted).child(T.welcomeA))
    .child(h_flex().flex_wrap().items_center().text_size(13).text_color(t.muted)
      .child(div().child(T.welcomeB1)).child(div().font_semibold().text_color(t.foreground).child(T.welcomeB2))
      .child(div().child(T.welcomeB3)).child(div().font_semibold().text_color(t.foreground).child(T.welcomeB4)).child(div().child(T.welcomeB5)))
    .child(btn(t, "gs-welcome-new", `+ ${T.createFirst}`, (cx) => openEditor(cx, "new", blankDraft(list.groups)), { primary: true, small: false, disabled: off, tip: !perm.edit ? T.mirrorOff : null }));
}

const loading = (t) => div().px(14).py(18).text_size(12).text_color(t.muted).child(T.loading);

/**
 * A aba Grupos.
 * @returns o elemento (nunca null: sem retrato, a frase de carregando)
 */
export function groupsScreen(t, data, actions, opts = {}) {
  const snap = data?.snap ?? null;
  if (!snap) return loading(t);
  if (!snap.automation) return div().px(14).py(18).text_size(12).text_color(t.muted).child(T.loading);
  listenSelect();
  consumeSelect();
  const perm = perms(snap, data.mode ?? null);
  const list = listModel(snap, ui.query);
  const groups = list.groups;
  // a lista que a busca deixa, e o grupo escolhido (ou o primeiro)
  if (ui.wait && (groups.some((g) => g.id === ui.wait.id) || Date.now() > ui.wait.until)) ui.wait = null;
  const current = groups.find((g) => g.id === ui.sel) ?? groups[0] ?? null;
  const waitingNew = Boolean(ui.wait) && !groups.some((g) => g.id === ui.wait.id);
  const width = opts.width ?? null;
  const ctx = {
    snap,
    data,
    actions,
    perm,
    list,
    appMode: data.mode ?? null,
    now: data.now ?? Date.now(),
    width,
    stacked: width != null && width < STACK_BELOW,
    wide: width != null && width >= GRID_FROM,
    activeId: current?.id ?? null,
  };
  if (ui.view === "new" && !perm.edit) ui.view = "view";
  if (ui.view === "edit" && (!current || !ui.draft)) ui.view = "view";
  if (ui.view !== "view" && !ui.draft) ui.view = "view";
  let main;
  if (ui.view === "new" || ui.view === "edit") main = editor(t, ctx);
  else if (waitingNew) main = div().px(14).py(18).text_size(12).text_color(t.muted).child(T.waiting);
  else if (current) main = detailView(t, ctx, detailModel(snap, current.id));
  else main = welcome(t, ctx);
  // o estado de um grupo que sumiu se larga
  for (const id of ui.cmd.keys()) {
    if (groups.some((g) => g.id === id)) continue;
    const b = ui.cmd.get(id);
    if (b?.input) graveyard.push(b.input);
    ui.cmd.delete(id);
  }
  const banner = perm.note
    ? div().id("gs-banner").px(12).py(8).rounded(10).text_size(11.5).text_color(AMBER(t)).bg(AMBER(t) + "14").border_1().border_color(AMBER(t) + "33")
      .child(perm.note === "mirror" ? T.mirrorBanner : T.parkedBanner)
    : null;
  const body = ctx.stacked
    ? v_flex().gap(14).child(sidebar(t, ctx)).child(main)
    : h_flex().gap(18).items_start().child(sidebar(t, ctx)).child(div().flex_1().min_w(0).child(main));
  return v_flex().id("gs-root").gap(12).p(14).min_w(0)
    .when(Boolean(banner), (e) => e.child(banner))
    .child(body);
}
