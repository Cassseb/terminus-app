// Terminus · a tela `groups` (pacote G1): a caixa de cada grupo no painel — a mesma do Groups.tsx e do
// Panel.tsx do Terminus em Electron (0.2.56): a régua na cor do grupo, o líder primeiro com ★, o @nome,
// os membros fora do ar no lugar deles, o Comando geral (que diz por que não vai, quando não vai), o
// lápis que abre a tela de Grupos, e o aberto/resumido/oculto — com a busca, "Resumir todos" e o
// rodapé "N grupos ocultos", a partir de dois grupos.
//
// Toda tela é uma função pura (3.9): `groupsView(t, dados, ações, { compact, width })`.
//   dados   { snap, now, mode?, row?(sessão, i) → elemento(s) }   `row` desenha a linha de cada sessão (o
//           painel dá a dele, com o cartão de resposta); sem ela, uma linha curta (o notch, a coluna
//           estreita). `mode` é o de mode.js (o parado não reabre nada).
//   ações   { request(op, payload) → Promise<{ ok } | { error }>, openManager(tab) }
// Devolve null quando não há grupo (o painel mostra a lista de sempre).
//
// O estado da tela (a busca, a caixa do comando geral, o aviso de 3,5 s) fica aqui no módulo, como o do
// cartão (view/card.js): as caixas de texto (InputState) não podem nascer no render, então nascem no
// clique; até lá, uma caixa de mentira com o mesmo jeito. A conta (que grupos, que sessões, por que o
// comando não vai) é de groups-calc.js, que roda no Node para os testes.
//
// O "Reabrir" do membro fora do ar e o "Reabrir todas (N)" do cabeçalho são a peça do G6
// (view/reopen.js, `reopenView`), ligada aqui. Ficam para os outros pacotes (cada um acrescenta o seu
// aqui ou na linha da sessão): o "Organizar" (G2) e os pedidos do líder (G5).
// A Atualização do Maestro (S3, view/group-update.js, o `UpdateBlock` do Groups.tsx) fecha a caixa do grupo aberto que tem
// alguém no ar (resumido não a mostra), com a régua e o título dela.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { G } from "../texts/groups.js";
import { groupSections, panelSections, groupColor, headerFacts, commandBlock, commandWhyText, foldAll } from "./groups-calc.js";
import { reopenView } from "./reopen.js";
import { groupUpdate } from "./group-update.js";

const ICON = {
  open: "mods/workspace-chrome/chevron-down.svg",
  closed: "mods/workspace-chrome/chevron-right.svg",
  edit: "mods/workspace-chrome/square-pen.svg",
  search: "mods/workspace-chrome/search.svg",
  clear: "mods/workspace-chrome/x.svg",
};
const FLASH_MS = 3500;

// ── O estado da tela ───────────────────────────────────────────────────────────────────────────
const ui = { query: "", search: null, hiddenOpen: false, boxes: new Map() };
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

function boxOf(id) {
  let b = ui.boxes.get(id);
  if (!b) {
    b = { cmdOpen: false, input: null, text: "", status: null, sending: false };
    ui.boxes.set(id, b);
  }
  return b;
}

/** O grupo que sumiu larga o estado (e a caixa). Chamada pelo render. */
function prune(groups) {
  for (const [id, b] of ui.boxes) {
    if (groups.some((g) => g.id === id)) continue;
    if (b.input) graveyard.push(b.input);
    ui.boxes.delete(id);
  }
}

/** O aviso curto embaixo do cabeçalho (o `flash` do Groups.tsx): some em 3,5 s. */
function flash(b, text, bad, cx) {
  const at = Date.now();
  b.status = { text, bad, at };
  cx.notify();
  cx.timer.after(FLASH_MS, (cx) => {
    if (b.status?.at !== at) return;
    b.status = null;
    cx.notify();
  });
}

const failed = (e) => ({ error: String(e?.message ?? e) });

/** A peça do G6 (Reabrir), sem derrubar a caixa se ela falhar. */
function reopenPiece(t, data, ctx) {
  try {
    return reopenView(t, { ...data, mode: ctx.appMode }, ctx.actions, { compact: true });
  } catch (e) {
    console.log(`terminus: o reabrir falhou: ${e?.message ?? e}`);
    return null;
  }
}

/** Um pedido do clique: espera a resposta e redesenha. */
function ask(actions, cx, op, payload, then) {
  cx.spawn(async (cx) => {
    let r;
    try {
      r = actions?.request ? await actions.request(op, payload) : failed(G.loading);
    } catch (e) {
      r = failed(e);
    }
    then?.(r ?? {}, cx);
    cx.notify();
  });
}

// ── Peças ──────────────────────────────────────────────────────────────────────────────────────
const stop = (_e, cx) => cx.stop_propagation();

/** Um botão pequeno de texto (o grp-cmd do Electron). `off`: apagado, mas o clique ainda diz por quê. */
function smallButton(t, id, label, onClick, { on = false, off = false, tip, color } = {}) {
  return h_flex().id(id).gap(4).px(7).py(2).rounded(5).border_1().items_center().flex_none().text_size(11)
    .border_color(on ? (color ?? t.accent) : t.border)
    .bg(on ? (color ?? t.accent) + "22" : t.raised)
    .text_color(off ? t.dim : t.foreground)
    .when(off, (el) => el.opacity(0.6))
    .when(Boolean(tip), (el) => el.tooltip(tip))
    .cursor_pointer().hover((el) => el.bg(t.hover))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => onClick(cx))
    .child(label);
}

/** Um ícone clicável (o lápis, a seta). */
function iconButton(t, id, icon, onClick, tip) {
  return div().id(id).p(3).rounded(4).flex_none().text_color(t.muted).cursor_pointer()
    .hover((el) => el.bg(t.hover).text_color(t.foreground))
    .tooltip(tip)
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => onClick(cx))
    .child(svg(icon).size(11));
}

/** A caixa de texto de uma linha: a de verdade nasce no clique; até lá, uma de mentira. */
function field(t, id, holder, placeholder, onSubmit) {
  if (holder.input) {
    return Input.new(holder.input).flex_1().min_w(0).h(28).px(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12).text_color(t.foreground);
  }
  const make = (cx) => {
    sweep();
    const input = InputState.new({ placeholder, value: holder.text ?? "" });
    input.on("change", (_e, cx) => {
      holder.text = input.value();
      cx.notify();
    });
    input.on("submit", (_e, cx) => onSubmit(cx));
    holder.input = input;
    cx.notify();
    input.focus();
    // o primeiro foco, antes de a caixa estar na tela, pode não pegar
    cx.timer.after(80, () => input.focus());
  };
  const shown = holder.text;
  return h_flex().id(id).flex_1().min_w(0).h(28).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
    .text_size(12).text_color(shown ? t.foreground : t.dim).cursor_pointer()
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => make(cx))
    .child(div().min_w(0).truncate().child(shown || placeholder));
}

// ── O cabeçalho do grupo ───────────────────────────────────────────────────────────────────────
function header(t, sec, ctx) {
  const g = sec.group;
  const c = groupColor(t, g.color);
  const b = boxOf(g.id);
  const facts = headerFacts(g, ctx.live(g));
  const leader = facts.leader;
  const block = commandBlock(g, { mode: ctx.mode, sessions: ctx.sessions });
  const why = commandWhyText(G, block);
  const setView = (view, cx) => ask(ctx.actions, cx, "group.view", { id: g.id, view }, (r, cx) => r.error && flash(b, r.error, true, cx));

  const meta = h_flex().gap(5).items_center().min_w(0).flex_wrap().text_size(11).text_color(t.muted)
    .child(div().child(facts.allOnline ? G.sessions(facts.online) : G.online(facts.online, facts.total)))
    .child(div().text_color(t.dim).child("·"))
    .child(leader
      ? h_flex().gap(3).items_center().child(div().text_color(c).child("★")).child(div().max_w(140).truncate().child(leader.name ?? ""))
      : div().child(G.noLeader))
    // resumido: o que importa num olhar
    .when(sec.compact && facts.waiting > 0, (el) => el.child(div().text_color(t.blocked).child(G.waitingYou(facts.waiting))))
    .when(sec.compact && facts.busy > 0, (el) => el.child(div().text_color(t.working).child(G.working(facts.busy))))
    // os grupos ligados a este
    .children((g.links ?? []).map((l) => div().id(`grp-${g.id}-link-${l.id}`).px(5).rounded(4).border_1().border_color(groupColor(t, l.color) + "66")
      .text_color(groupColor(t, l.color)).tooltip(G.linkTip(l.name, l.mode)).child(`⇄ ${l.name}`)))
    .when(sec.hiddenMatch, (el) => el.child(div().px(5).rounded(4).bg(t.raised).text_color(t.dim).child(G.hiddenTag)));

  const sendCommand = (cx) => {
    const text = (b.text ?? "").trim();
    if (!text || b.sending) return;
    b.sending = true;
    cx.notify();
    ask(ctx.actions, cx, "group.command", { id: g.id, text }, (r, cx) => {
      b.sending = false;
      if (r.error) return flash(b, r.error, true, cx);
      b.text = "";
      if (b.input) {
        graveyard.push(b.input);
        b.input = null;
      }
      b.cmdOpen = false;
      flash(b, G.commandSent(leader?.name ?? null), false, cx);
    });
  };

  // todas fechadas (ou algumas): "Reabrir todas (N)", com o andamento embaixo (G6)
  const reopenAll = sec.compact ? null : reopenPiece(t, { group: g }, ctx);
  const actionsRow = h_flex().gap(4).items_center().flex_none()
    .when(Boolean(reopenAll), (el) => el.child(reopenAll))
    .child(smallButton(t, `grp-${g.id}-cmd`, `➤ ${G.command}`, (cx) => {
      if (block) return flash(b, why, true, cx);
      b.cmdOpen = !b.cmdOpen;
      cx.notify();
    }, { on: b.cmdOpen, off: Boolean(block), tip: block ? why : G.commandTip(leader?.name ?? ""), color: c }))
    .child(iconButton(t, `grp-${g.id}-edit`, ICON.edit, (cx) => {
      ctx.openGroup(g.id);
      cx.notify();
    }, G.editTip))
    .child(sec.hiddenMatch
      ? smallButton(t, `grp-${g.id}-show`, G.show, (cx) => setView("open", cx), { tip: G.showTip })
      : smallButton(t, `grp-${g.id}-hide`, G.hide, (cx) => setView("hidden", cx), { tip: G.hideTip }));

  const line = h_flex().gap(6).items_center().min_w(0)
    .when(!sec.hiddenMatch, (el) => el.child(iconButton(t, `grp-${g.id}-fold`, sec.compact ? ICON.closed : ICON.open, (cx) => setView(sec.compact ? "open" : "compact", cx), sec.compact ? G.foldOpen : G.foldCompact)))
    .child(h_flex().gap(6).items_center().min_w(0).flex_1()
      .child(div().size(8).rounded_full().flex_none().bg(c))
      .child(div().min_w(0).max_w(180).truncate().text_size(12.5).font_semibold().text_color(t.foreground).child(g.name))
      .child(div().min_w(0).flex_1().child(meta)))
    .child(actionsRow);

  return v_flex().gap(5).px(4).pt(5).pb(3)
    .child(line)
    .when(b.cmdOpen && !block, (el) => el.child(h_flex().gap(6).items_center().pl(18)
      .child(field(t, `grp-${g.id}-cmd-box`, b, G.commandPlaceholder(leader?.name ?? ""), sendCommand))
      .child(smallButton(t, `grp-${g.id}-cmd-go`, b.sending ? G.sending : G.sendToLeader, sendCommand, { on: Boolean((b.text ?? "").trim()) && !b.sending, off: !(b.text ?? "").trim() || b.sending, color: c }))))
    .when(Boolean(b.status), (el) => el.child(div().pl(18).text_size(11).text_color(b.status.bad ? t.ansi1 : t.muted).child(b.status.text)));
}

/** Um membro fora do ar: a vaga dele continua lá, com o Reabrir (o OfflineMember do Groups.tsx; o botão é do G6). */
function offlineRow(t, g, m, ctx) {
  const c = groupColor(t, g.color);
  const reopen = reopenPiece(t, { member: m, group: g }, ctx);
  return v_flex().id(`grp-${g.id}-off-${m.sessionId}`).gap(3).px(10).py(6).rounded(8)
    .child(h_flex().gap(8).items_center()
      .child(div().size(8).rounded_full().flex_none().border(1.5).border_color(t.dim))
      .child(div().min_w(0).truncate().text_color(t.muted).child(m.name ?? m.peer ?? m.handle ?? m.sessionId))
      .when(m.leader, (el) => el.child(div().flex_none().text_size(11).text_color(c).child("★")))
      .when(Boolean(m.peer ?? m.handle), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(`@${m.peer ?? m.handle}`))))
    .child(reopen ? div().pl(16).child(reopen) : div().pl(16).text_size(11.5).text_color(t.dim).child(G.offline));
}

/** A linha curta de uma sessão (quando quem chama não dá a sua). */
function shortRow(t, s) {
  const waiting = Boolean(s.pending) || s.state === "waiting";
  const dot = div().size(8).rounded_full().flex_none();
  return h_flex().id(`grp-row-${s.id}`).gap(8).items_center().px(10).py(5).rounded(8)
    .child(waiting ? dot.bg(t.blocked) : s.state === "busy" ? dot.bg(t.working) : dot.border(1.5).border_color(t.idle ?? t.dim))
    .child(div().min_w(0).flex_1().truncate().text_color(s.state === "idle" && !waiting ? t.muted : t.foreground).child(s.name ?? s.id))
    .when(Boolean(s.group?.leader), (el) => el.child(div().flex_none().text_size(11).text_color(groupColor(t, s.group.color)).child("★")));
}

/** A caixa de um grupo: a cor dele na régua; resumida, só o cabeçalho e quem espera você. */
function groupBox(t, sec, ctx) {
  const g = sec.group;
  const c = groupColor(t, g.color);
  const rows = sec.sessions.flatMap((s, i) => [].concat(ctx.row(s, i) ?? []));
  return div().id(`grp-${g.id}`).relative().mb(8).rounded(12).bg(c + "0a").border_1().border_color(c + "26")
    // a régua
    .child(div().absolute().left(0).top(8).bottom(8).w(3).rounded(2).bg(c))
    .child(v_flex().pl(8).pr(2).pb(4)
      .child(header(t, sec, ctx))
      .children(rows)
      .children(sec.offline.map((m) => offlineRow(t, g, m, ctx)))
      .children(updatePiece(t, sec, ctx)));
}

/** A Atualização do Maestro no grupo aberto com alguém no ar (S3); uma peça que falha não derruba a caixa. */
function updatePiece(t, sec, ctx) {
  if (sec.compact || !sec.sessions.length) return [];
  try {
    const el = groupUpdate(t, { snap: ctx.snap, mode: ctx.appMode, now: ctx.now, group: sec.group }, ctx.actions, { groupId: sec.group.id, compact: false });
    return el ? [div().mr(8).pb(2).child(el)] : [];
  } catch (e) {
    console.log(`terminus: a peça group-update falhou: ${e?.message ?? e}`);
    return [];
  }
}

// ── As ferramentas (com dois grupos ou mais) e o rodapé dos ocultos ────────────────────────────
function tools(t, groups, ctx) {
  const fa = foldAll(groups);
  const clear = (cx) => {
    ui.query = "";
    if (ui.search) {
      graveyard.push(ui.search);
      ui.search = null;
    }
    cx.notify();
  };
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
  return h_flex().gap(6).items_center().px(4).pb(6)
    .child(h_flex().flex_1().min_w(0).gap(6).items_center()
      .child(svg(ICON.search).size(12).flex_none().text_color(t.dim))
      .child(field(t, "grp-search", holder, G.search(groups.length), (cx) => cx.notify()))
      .when(Boolean(ui.query), (el) => el.child(iconButton(t, "grp-search-x", ICON.clear, clear, G.clearSearch))))
    .when(fa.any, (el) => el.child(smallButton(t, "grp-fold-all", `${fa.anyOpen ? "▾" : "▸"} ${fa.anyOpen ? G.compactAll : G.openAll}`, (cx) => {
      ask(ctx.actions, cx, "group.view", { ids: fa.ids, view: fa.view });
    }, { tip: fa.anyOpen ? G.compactAllTip : G.openAllTip })));
}

function hiddenFooter(t, hidden, ctx) {
  const waiting = hidden.reduce((n, h) => n + h.waiting, 0);
  return v_flex().gap(6).px(4).pt(2)
    .child(h_flex().id("grp-hidden-head").gap(5).items_center().text_size(11.5).text_color(t.muted).cursor_pointer()
      .hover((el) => el.text_color(t.foreground))
      .on_click((_e, cx) => {
        ui.hiddenOpen = !ui.hiddenOpen;
        cx.notify();
      })
      .child(svg(ui.hiddenOpen ? ICON.open : ICON.closed).size(10).flex_none())
      .child(div().child(G.hiddenCount(hidden.length)))
      .when(waiting > 0, (el) => el.child(div().text_color(t.blocked).child(G.hiddenWaiting(waiting)))))
    .when(ui.hiddenOpen, (el) => el.child(h_flex().gap(5).flex_wrap().pl(15).children(hidden.map((h) => {
      const c = groupColor(t, h.group.color);
      return h_flex().id(`grp-hidden-${h.group.id}`).gap(5).items_center().px(7).py(2).rounded(6).border_1().border_color(c + "55").text_size(11)
        .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(G.showChipTip)
        .on_click((_e, cx) => ask(ctx.actions, cx, "group.view", { id: h.group.id, view: "open" }))
        .child(div().size(7).rounded_full().bg(c))
        .child(div().text_color(t.foreground).child(h.group.name))
        .when(h.waiting > 0, (e) => e.child(div().size(6).rounded_full().bg(t.blocked)))
        .child(div().text_color(t.dim).child(G.showChip));
    }))));
}

/**
 * Os grupos do painel, com as sessões de cada um, e depois as sem grupo.
 * @returns {object | null} o elemento, ou null quando não há grupo nenhum
 */
export function groupsView(t, data, actions, _opts = {}) {
  const snap = data?.snap;
  const groups = snap?.automation?.groups ?? [];
  if (!groups.length) return null;
  prune(groups);
  const sessions = snap.sessions ?? [];
  const ctx = {
    actions,
    snap,
    now: data.now ?? Date.now(),
    mode: snap.automation.mode ?? null,
    appMode: data.mode ?? null,
    sessions,
    row: typeof data.row === "function" ? data.row : (s) => shortRow(t, s),
    live: (g) => sessions.filter((s) => g.members.some((m) => m.sessionId === s.id)),
    openGroup: (id) => {
      // a tela de Grupos (G4) abre neste grupo: `actions.selectGroup`, se quem chama o der
      actions?.selectGroup?.(id);
      actions?.openManager?.("groups");
    },
  };
  const grouped = panelSections(groupSections(sessions, groups), ui.query);
  const out = v_flex().gap(0);
  if (groups.length >= 2) out.child(tools(t, groups, ctx));
  if (ui.query && !grouped.shown.length) out.child(div().px(12).py(10).text_size(12).text_color(t.muted).child(G.noMatch(ui.query)));
  grouped.shown.forEach((sec, si) => {
    if (sec.group) return void out.child(groupBox(t, sec, ctx));
    const rows = sec.sessions.flatMap((s, i) => [].concat(ctx.row(s, i) ?? []));
    out.child(v_flex()
      .when(si > 0, (el) => el.child(div().px(8).pt(4).pb(2).text_size(11).font_medium().text_color(t.dim).child(G.noGroup)))
      .children(rows));
  });
  if (!ui.query && grouped.hidden.length) out.child(hiddenFooter(t, grouped.hidden, ctx));
  return out;
}
