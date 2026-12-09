// Terminus · a tela `session-tools` (pacote T2): o ⋯ da linha da sessão — o SessionTools.tsx e o menu do Panel.tsx do
// Terminus em Electron (0.2.56), refeitos em gpui-kit. Duas peças, que o view/sessions.js (do G1, passado à T1 e
// agora à T2) põe na linha:
//
//   toolsButton(t, s, actions?)             o ⋯ da primeira linha da sessão: abre e fecha o painel de baixo.
//   sessionTools(t, dados, ações, opções)   o painel de baixo da linha (ou null com o ⋯ fechado):
//                                           dados { snap, session, now }; ações { request(op, payload), openManager };
//                                           opções { compact, width } (o painel e o notch usam o mesmo).
//
// O painel é a fileira de entradas e, embaixo, o que a entrada escolhida pede:
//   Mensagem            uma caixa e "Enviar": `session.message` (o motor enfileira: com a sessão trabalhando entra na fila
//                       do Claude Code; com uma pergunta aberta, espera você responder).
//   Comando             uma caixa (e /compact, /clear de um clique): `session.command` (o comando começa com /).
//   Nova sessão aqui    abre outro Claude na pasta da sessão, numa ABA do espaço dela (`tab.new`, D6), sem tirar você
//                       do que está vendo. Não passa pelo executor: vale em qualquer modo.
//   Copiar a última resposta   lê o fim do histórico da sessão (`lastAssistantText`) e põe na área de transferência.
//   Apelido             um nome seu, só no Terminus, no `state.json` (formato do Electron: `nicknames[id] = { name, at }`).
//                       Vazio volta ao nome dela. SÓ NO DONO: no espelho e no parado a entrada fica apagada e diz por quê.
// No espelho (decisão D1) a mensagem e o comando só vão às sessões das abas deste Terminus (o executor não digita nas
// de fora); a entrada das outras fica apagada, com o porquê.
//
// A caixa de texto (InputState) não pode nascer no render: nasce no clique da entrada (uma só viva por vez, para
// qualquer sessão), e a que sai só se libera num evento seguinte. A fileira de anexos da mensagem é da T3 (ela liga
// em `messageField`, abaixo, depois desta).
//
// Movimento (nativo, sem timer): o painel abre e fecha pela altura medida do conteúdo (triggers-ui.js `reveal`) com
// a opacidade, e muda de altura sozinho quando uma caixa aparece ou o recado entra; o ⋯ aceso e as entradas só trocam
// de cor. O recado de depois da ação (3,5 s) fecha o painel sozinho.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
// o app inteiro, não só três nomes: um `herdr` de mentira (os testes de quem desenha o painel) sem eles não quebra a carga
import * as herdr from "herdr";
import { currentService } from "../service.js";
import { T } from "../texts/models.js";
import { createJsonFile } from "../jsonfile.js";
import { terminalOfSession, labelOf } from "../units/members-core.js";
import * as C from "./session-tools-calc.js";
import { ICON as UI, GHOST_MS, alpha, ink, stop, reveal, forgetReveal, button } from "./triggers-ui.js";

const ICON = {
  message: "mods/terminus/icons/chat.svg",
  command: "mods/workspace-chrome/terminal.svg",
  newHere: "mods/terminus/icons/new-term.svg",
  copy: "mods/terminus/icons/copy.svg",
  nick: UI.edit,
  send: "mods/terminus/icons/send.svg",
  check: UI.check,
  alert: UI.alert,
};
/** O recado de depois da ação fica tanto tempo e o painel fecha (o `flashStatus` do Electron: 2,6 a 4,5 s). */
const FLASH_MS = 3500;

// ── O estado ─────────────────────────────────────────────────────────────────────────────────────
// uma entrada por sessão com o ⋯ aberto: { tool: 'menu' | 'message' | 'command' | 'nick', open, closedAt, text,
// sending, error, flash: { text, bad, at } | null }
const ui = { open: new Map(), input: null, inputFor: null, nickFile: null };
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

function buryInput() {
  if (ui.input) graveyard.push(ui.input);
  ui.input = null;
  ui.inputFor = null;
}

/** O estado de volta ao começo (os testes). */
export function resetSessionTools() {
  buryInput();
  for (const id of ui.open.keys()) forgetReveal(`stl-${id}`);
  ui.open = new Map();
  ui.nickFile = null;
  sweep();
}

const stateOf = (id) => ui.open.get(id) ?? null;

function serviceOf(actions) {
  const svc = currentService();
  return {
    svc,
    request: typeof actions?.request === "function" ? actions.request : (op, payload) => (svc ? svc.request(op, payload) : Promise.resolve({ error: T.off.loading })),
  };
}

/** Um pedido do clique: espera a resposta (nunca lança) e redesenha. */
function ask(actions, cx, op, payload, then) {
  cx.spawn(async (cx) => {
    let r;
    try {
      r = await serviceOf(actions).request(op, payload);
    } catch (e) {
      r = { error: String(e?.message ?? e) };
    }
    then?.(r ?? {}, cx);
    cx.notify();
  });
}

// ── Abrir, fechar, recado ────────────────────────────────────────────────────────────────────────
function openPanel(id, cx) {
  buryInput();
  ui.open.set(id, { tool: "menu", open: true, closedAt: null, text: "", sending: false, error: null, flash: null });
  cx.notify();
}

/** Fecha pela altura; o painel continua desenhado, fechando, e depois larga o estado (a próxima abertura cresce do zero). */
function closePanel(id, cx) {
  const st = stateOf(id);
  if (!st || !st.open) return;
  const at = Date.now();
  st.open = false;
  st.closedAt = at;
  if (ui.inputFor === id) buryInput();
  cx.notify();
  cx.timer.after(GHOST_MS, (cx) => {
    const cur = stateOf(id);
    if (cur && !cur.open && cur.closedAt === at) {
      ui.open.delete(id);
      forgetReveal(`stl-${id}`);
      cx.notify();
    }
  });
}

/** O recado curto; `fold`: o painel fecha sozinho depois dele (se ainda estiver no menu). */
function flash(id, text, bad, cx, { fold = false } = {}) {
  const st = stateOf(id);
  if (!st) return;
  const at = Date.now();
  st.flash = { text, bad, at };
  st.error = null;
  cx.notify();
  cx.timer.after(FLASH_MS, (cx) => {
    const cur = stateOf(id);
    if (!cur || cur.flash?.at !== at) return;
    cur.flash = null;
    if (fold && !bad && cur.tool === "menu") closePanel(id, cx);
    else cx.notify();
  });
}

const sessionNow = (s) => currentService()?.snap?.sessions?.find((x) => x.id === s.id) ?? s;

// ── As ações das entradas ────────────────────────────────────────────────────────────────────────
/** A caixa de texto de verdade: nasce no clique da entrada, com o foco. */
function startInput(s, tool, actions, cx) {
  sweep();
  buryInput();
  const st = stateOf(s.id);
  if (!st) return;
  const placeholder = tool === "message" ? T.messagePlaceholder(s.name) : tool === "command" ? T.commandPlaceholder : T.nickPlaceholder(s.baseName ?? s.name);
  if (tool === "nick") st.text = s.name ?? "";
  const input = InputState.new({ placeholder, value: st.text });
  input.on("change", (_e, cx) => {
    st.text = input.value();
    st.error = null;
    cx.notify();
  });
  input.on("submit", (_e, cx) => submit(s, tool, actions, cx));
  ui.input = input;
  ui.inputFor = s.id;
  st.tool = tool;
  st.error = null;
  cx.notify();
  input.focus();
  // o primeiro foco, antes de a caixa estar na tela, pode não pegar
  cx.timer.after(80, () => input.focus());
}

/** O arquivo de estado onde o apelido mora (o do modo: o do Electron adotado, ou o da prova). */
function nickFile(svc) {
  const path = svc?.io?.paths?.electronState;
  if (!path || !svc?.io?.fileHost) return null;
  if (ui.nickFile?.path !== path) ui.nickFile = createJsonFile({ path, host: svc.io.fileHost, empty: () => ({}), log: (line) => svc.log?.(`apelido: ${line}`) });
  return ui.nickFile;
}

function submit(s0, tool, actions, cx) {
  const st = stateOf(s0.id);
  if (!st || st.sending) return;
  const s = sessionNow(s0);
  if (tool === "nick") return saveNick(s, st, cx);
  const v = tool === "message" ? C.messageOf(st.text) : C.commandOf(st.text);
  if (v.error) {
    st.error = T[v.error];
    cx.notify();
    return;
  }
  st.sending = true;
  st.error = null;
  cx.notify();
  const payload = tool === "message" ? { sessionId: s.id, text: v.text } : { sessionId: s.id, command: v.command };
  ask(actions, cx, tool === "message" ? "session.message" : "session.command", payload, (r, cx) => {
    st.sending = false;
    if (r.error) {
      st.error = r.error;
      return;
    }
    st.text = "";
    buryInput();
    st.tool = "menu";
    const queued = Boolean(C.waitKind(s));
    flash(s.id, tool === "message" ? (queued ? T.flash.queued : T.flash.sent) : T.flash.commandQueued(v.command), false, cx, { fold: true });
  });
}

function saveNick(s, st, cx) {
  const { svc } = serviceOf(null);
  const file = nickFile(svc);
  if (!file) {
    st.error = T.err.noState;
    cx.notify();
    return;
  }
  st.sending = true;
  st.error = null;
  cx.notify();
  cx.spawn(async (cx) => {
    let r;
    try {
      r = await C.saveNickname(file, s, st.text);
    } catch (e) {
      r = { error: String(e?.message ?? e) };
    }
    st.sending = false;
    if (r.error) {
      st.error = T.err[r.error] ?? r.error;
      cx.notify();
      return;
    }
    buryInput();
    st.tool = "menu";
    st.text = "";
    flash(s.id, r.nick ? T.flash.nickSaved : T.flash.nickCleared(s.baseName ?? s.dirName ?? s.name), false, cx, { fold: true });
    svc?.tickNow?.();
  });
}

function copyLast(s, cx) {
  const { svc } = serviceOf(null);
  if (!svc?.io) return flash(s.id, T.err.noTranscript, true, cx);
  cx.spawn(async (cx) => {
    let r;
    try {
      r = await C.lastReply(svc.io, sessionNow(s));
    } catch (e) {
      r = { error: String(e?.message ?? e) };
    }
    if (r.error) return flash(s.id, T.err[r.error] ?? r.error, true, cx);
    try {
      cx.write_to_clipboard(r.text);
    } catch {
      svc.clipboard?.(r.text);
    }
    flash(s.id, T.flash.copied(r.chars), false, cx, { fold: true });
  });
}

function newHere(s, cx) {
  const { svc } = serviceOf(null);
  flash(s.id, T.flash.opening, false, cx);
  cx.spawn(async (cx) => {
    let r;
    try {
      let agents = null;
      try {
        agents = await herdr.knownAgents();
      } catch {
        // sem o programs.json: vale o nome do programa
      }
      const list = (() => {
        try {
          return herdr.terminals() ?? [];
        } catch {
          return [];
        }
      })();
      const spaceOf = (x) => {
        const address = svc ? terminalOfSession(svc, x) : (x.where?.terminal ?? null);
        const t = address ? list.find((y) => y.address === address) : null;
        return t ? labelOf(t, "herdr.space") : null;
      };
      r = C.newSessionOf(s, { agents, spaceOf });
      if (!r.error) await herdr.run("tab.new", { ...(r.space ? { space: r.space } : {}), folder: r.folder, argv: r.argv, name: r.name, focus: false });
    } catch (e) {
      r = { error: T.err.failed(String(e?.message ?? e)) };
    }
    if (r.error) return flash(s.id, T.err[r.error] ?? r.error, true, cx);
    flash(s.id, T.flash.opened(s.dirName ?? s.cwd ?? ""), false, cx, { fold: true });
  });
}

// ── O desenho ────────────────────────────────────────────────────────────────────────────────────
/** O ⋯ da primeira linha da sessão. */
export function toolsButton(t, s, _actions = null) {
  const on = Boolean(stateOf(s.id)?.open);
  return div().id(`session-${s.id}-tools`).flex_none().px(6).h(18).flex().items_center().justify_center().rounded(5)
    .text_size(13).text_color(on ? t.foreground : t.dim)
    .when(on, (e) => e.bg(t.selected))
    .cursor_pointer().hover((e) => e.bg(t.hover).text_color(t.foreground))
    .tooltip(T.moreTip)
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      if (stateOf(s.id)?.open) closePanel(s.id, cx);
      else openPanel(s.id, cx);
    })
    .child("⋯");
}

/** Uma entrada do menu (`.reopen-opt`): o ícone e o nome; ligada quando é a escolhida; apagada, com o porquê. */
function entry(t, id, icon, label, { on = false, off = null, tip = null, onClick }) {
  const el = h_flex().id(id).flex_none().h(26).px(10).gap(6).items_center().rounded(8).text_size(11.5).font_medium().whitespace_nowrap()
    .border_1()
    .when(on, (e) => e.bg(alpha(t.accent, 0.16)).border_color(alpha(t.accent, 0.6)).text_color(t.foreground))
    .when(!on, (e) => e.bg(ink(t, 0.04)).border_color(ink(t, 0.11)).text_color(t.muted))
    .on_mouse_down("left", stop)
    .tooltip(off ? T.off[off] ?? tip : tip)
    .child(svg(icon).size(11).flex_none())
    .child(div().child(label));
  if (off) return el.opacity(0.45);
  return el.cursor_pointer().hover((e) => (on ? e : e.bg(ink(t, 0.08)).text_color(t.foreground))).on_click((_e, cx) => {
    cx.stop_propagation();
    onClick(cx);
  });
}

/** A caixa de texto de uma linha (a de `groups.js`): a de verdade nasce no clique; sem ela, uma de mentira que a cria. */
function field(t, s, st, tool, actions, placeholder) {
  const frame = (el) => el.flex_1().min_w(0).h(28).px(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12);
  if (ui.input && ui.inputFor === s.id && st.tool === tool) return frame(Input.new(ui.input)).text_color(t.foreground).focus((x) => x.border_color(alpha(t.accent, 0.75)));
  return frame(h_flex().id(`stl-${s.id}-fake`)).items_center().text_color(st.text ? t.foreground : t.dim).cursor_pointer()
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => startInput(s, tool, actions, cx))
    .child(div().min_w(0).truncate().child(st.text || placeholder));
}

/** A mensagem direta: a caixa e o "Enviar" (a T3 põe aqui a fileira de anexos e o clipe, como no Electron). */
function messageField(t, s, st, actions) {
  const empty = !st.text.trim();
  return h_flex().gap(6).items_center()
    .child(field(t, s, st, "message", actions, T.messagePlaceholder(s.name)))
    .child(button(t, `stl-${s.id}-send`, T.send, (cx) => submit(s, "message", actions, cx), { primary: true, small: true, icon: ICON.send, disabled: empty || st.sending }));
}

function commandField(t, s, st, actions) {
  const empty = !st.text.trim();
  return v_flex().gap(6)
    .child(h_flex().gap(6).items_center()
      .child(field(t, s, st, "command", actions, T.commandPlaceholder))
      .child(button(t, `stl-${s.id}-run`, T.run, (cx) => submit(s, "command", actions, cx), { primary: true, small: true, icon: ICON.command, disabled: empty || st.sending })))
    .child(h_flex().gap(5).flex_wrap().children(C.QUICK_COMMANDS.map((c) => div().id(`stl-${s.id}-cmd-${c}`).flex_none().h(22).px(8).flex().items_center().rounded(6)
      .text_size(11).text_color(t.muted).bg(ink(t, 0.04)).border_1().border_color(ink(t, 0.11))
      .cursor_pointer().hover((e) => e.bg(ink(t, 0.08)).text_color(t.foreground))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => {
        cx.stop_propagation();
        st.text = c;
        startInput(s, "command", actions, cx);
      })
      .child(c))));
}

function nickField(t, s, st, actions) {
  return h_flex().gap(6).items_center()
    .child(field(t, s, st, "nick", actions, T.nickPlaceholder(s.baseName ?? s.name)))
    .child(button(t, `stl-${s.id}-save`, T.save, (cx) => submit(s, "nick", actions, cx), { primary: true, small: true, icon: ICON.check, disabled: st.sending }));
}

/** O que a entrada escolhida pede, embaixo do menu (ou null no menu). */
function sub(t, s, st, actions) {
  if (st.tool === "message") {
    const wait = C.waitKind(s);
    return v_flex().gap(4).child(messageField(t, s, st, actions))
      .when(Boolean(wait), (e) => e.child(div().id(`stl-${s.id}-note`).px(2).text_size(11).text_color(t.muted).child(T.noteWhere[wait])));
  }
  if (st.tool === "command") {
    const wait = C.waitKind(s);
    return v_flex().gap(4).child(commandField(t, s, st, actions))
      .when(Boolean(wait), (e) => e.child(div().id(`stl-${s.id}-note`).px(2).text_size(11).text_color(t.muted).child(T.noteCommand[wait])));
  }
  if (st.tool === "nick") return nickField(t, s, st, actions);
  return null;
}

/** O painel de baixo da linha da sessão (ou null com o ⋯ fechado). */
export function sessionTools(t, data, actions, _opts = {}) {
  const s = data?.session ?? null;
  const st = s ? stateOf(s.id) : null;
  if (!s || !st) return null;
  const mode = data?.snap?.automation?.mode ?? null;
  const menu = C.menuOf(s, mode);
  const tip = {
    message: T.tip.message,
    command: T.tip.command,
    newHere: T.tip.newHere(s.dirName ?? ""),
    copy: T.tip.copy,
    nick: s.baseName ? T.tip.nickChange(s.baseName) : T.tip.nick,
  };
  const label = { message: T.menu.message, command: T.menu.command, newHere: T.menu.newHere, copy: T.menu.copy, nick: s.baseName ? T.menu.nickChange : T.menu.nick };
  const onClick = {
    message: (cx) => startInput(s, "message", actions, cx),
    command: (cx) => startInput(s, "command", actions, cx),
    newHere: (cx) => newHere(s, cx),
    copy: (cx) => copyLast(s, cx),
    nick: (cx) => startInput(s, "nick", actions, cx),
  };
  const row = h_flex().gap(5).flex_wrap().items_center()
    .children(menu.map((m) => entry(t, `stl-${s.id}-${m.key}`, ICON[m.key], label[m.key], { on: st.tool === m.key, off: m.off, tip: tip[m.key], onClick: onClick[m.key] })));
  const body = sub(t, s, st, actions);
  const note = st.error
    ? h_flex().id(`stl-${s.id}-err`).gap(5).items_start().px(2).text_size(11.5).text_color(t.ansi1)
      .child(div().pt(1).flex_none().child(svg(ICON.alert).size(11))).child(div().min_w(0).child(st.error))
    : st.flash
      ? h_flex().id(`stl-${s.id}-flash`).gap(5).items_start().px(2).text_size(11.5).text_color(st.flash.bad ? t.ansi1 : t.ansi2)
        .child(div().pt(1).flex_none().child(svg(st.flash.bad ? ICON.alert : ICON.check).size(11))).child(div().min_w(0).child(st.flash.text))
      : null;
  // Esc: de volta ao menu, sem enviar (o que se escreveu fica guardado até o painel fechar)
  const keys = (e, cx) => {
    if (e.key !== "escape" || st.tool === "menu") return;
    buryInput();
    st.tool = "menu";
    st.error = null;
    cx.notify();
    cx.stop_propagation();
  };
  const inner = v_flex().id(`stl-${s.id}-in`).gap(6).pl(16).pr(2).pt(2).pb(6).on_key_down(keys)
    .child(row)
    .when(Boolean(body), (e) => e.child(body))
    .when(Boolean(note), (e) => e.child(note));
  return reveal(`stl-${s.id}`, inner, { open: st.open });
}
