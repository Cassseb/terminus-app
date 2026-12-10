// O notch: o Terminus numa janela do sistema por cima de todos os programas, como o do Terminus em
// Electron (App.tsx, Bar.tsx, PendingCard.tsx, Toast.tsx, styles.css). Quem abre a janela, a põe no
// lugar, a mostra e esconde (Ctrl+Alt+Z) é o Rust (src/terminus_notch.rs); esta tela é a página dele.
//
// - A barra: o anel (5h por fora, a semana por dentro, a marca do Terminus no centro, o aro de atividade),
//   a pasta e o branch, o modelo, o modo, o contexto, os dois limites e os chips. A largura acompanha o que
//   ela diz (cresce na hora, encolhe depois de 2,5 s parada).
// - Quando uma sessão espera você, o CARTÃO DESCE SOZINHO da barra (a barra não mostra a pergunta): o
//   cabeçalho (quem, o quê, há quanto tempo, onde roda), "‹ 1 de N ›", "Ir ao terminal", × (esconde; o
//   chip "● N pendentes" traz de volta) e o cartão de responder (view/card.js). Com um cartão na tela o
//   painel não abre; uma pergunta que chega fecha o painel. Depois das perguntas, o gatilho que espera o
//   seu OK (view/trigger-card.js), na ordem da fila do serviço (`svc.attention`).
// - Os avisos passageiros ("X terminou", "X espera você", 80%/100%, os das automações) descem 5 s, param
//   com o ponteiro em cima, o clique leva ao terminal; com o painel aberto flutuam por cima dele.
// - O painel abre com o ponteiro parado em cima da barra (260 ms; passando rápido, espera parar) e fecha
//   320 ms depois de ele sair, aberto no mínimo 900 ms; digitando, nada fecha.
// - O movimento é nativo (gpui `.spring`): o corpo cresce com a mola (abrir 0,46 s, o cartão 0,42 s,
//   passando um pouco do ponto), fecha seco (0,3 s); a janela cresce antes e só encolhe depois (o Rust).
//
// O estado é desta cópia (`self`); os dados vêm do serviço único (service.js, `connect(cx, "notch")`).
import { div, svg, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, run, nextCommand, notify, shared, setShared, settings } from "herdr";
import { notch, notchAction, notchFit } from "terminus";
import { IS_EN, T } from "../texts.js";
import { limitsView, machineView, incidentBanner } from "./limits.js";
import { totalsLine } from "./sessions.js";
import { notchSessions, notchLimitsCompact } from "./notch-sessions.js";
import { pendingCard } from "./card.js";
import { triggerCard, openTrigger } from "./trigger-card.js";
import { holdOpen } from "./attach.js";
import { ago, sessionTitle } from "./parts.js";
import { LOOK_KEY, normalizeLook, decorateSnap } from "../look.js";
import * as N from "./notch-calc.js";
import { TX as BX, paletteFor, notchTheme, alpha, ring, barContent, grip, sideTab, sideHead, toastView } from "./notch-bar.js";

// Os textos desta tela, nas duas línguas.
const TX = IS_EN
  ? {
      layouts: { top: "Top bar", symbol: "Symbol only", side: "Side", float: "Floating" },
      layoutTip: "How the notch shows",
      hide: (key) => `Hide (${key})`,
      nextScreen: "Other screen",
      nextScreenTip: "Move the notch to the next screen (it stays there)",
      off: "Turn off",
      offTip: "Turn the notch off: the Notch button in the panel turns it back on",
      keep: "Keep open",
      keepTip: "Keep the panel open (a click on the bar does it too)",
      refresh: "Refresh",
      triggers: "Triggers",
      groups: "Groups",
      buttonOn: "Notch",
      buttonOff: "Notch off",
      buttonTip: (on, key) => (on ? `The notch is on: ${key} shows and hides it from anywhere. Click to turn it off.` : "Turn the notch on: a bar above every program"),
      verbs: { permission: "asks for permission", plan: "wants a plan approved", asks: "asks", error: "stopped on an error", review: "wants to confirm", decision: "needs a decision" },
      waitingSince: (x) => `waiting ${x}`,
      of: (i, n) => `${i} of ${n}`,
      prev: "previous",
      next: "next",
      goTerminal: "Go to terminal",
      goTerminalTip: "Go to this session's terminal",
      hideCard: "Hide this question (the bar keeps counting it)",
      hiddenTitle: (name) => `${name} is waiting for you`,
      hiddenBody: "The notch is hidden — click to show it and answer.",
    }
  : {
      layouts: { top: "Barra no topo", symbol: "Só o símbolo", side: "Na lateral", float: "Flutuante" },
      layoutTip: "Como o notch aparece",
      hide: (key) => `Ocultar (${key})`,
      nextScreen: "Outra tela",
      nextScreenTip: "Levar o notch para a próxima tela (ele fica nela)",
      off: "Desligar",
      offTip: "Desligar o notch: o botão Notch do painel liga de novo",
      keep: "Manter aberto",
      keepTip: "Manter o painel aberto (o clique na barra também)",
      refresh: "Atualizar",
      triggers: "Gatilhos",
      groups: "Grupos",
      buttonOn: "Notch",
      buttonOff: "Notch desligado",
      buttonTip: (on, key) => (on ? `O notch está ligado: ${key} mostra e oculta de qualquer lugar. Clique para desligar.` : "Ligar o notch: uma barra por cima de todos os programas"),
      verbs: { permission: "pede permissão", plan: "quer aprovar um plano", asks: "pergunta", error: "parou por um erro", review: "quer confirmar", decision: "precisa de uma decisão" },
      waitingSince: (x) => `esperando ${x}`,
      of: (i, n) => `${i} de ${n}`,
      prev: "anterior",
      next: "próxima",
      goTerminal: "Ir ao terminal",
      goTerminalTip: "Ir ao terminal desta sessão",
      hideCard: "Esconder esta pergunta (a barra continua contando)",
      hiddenTitle: (name) => `${name} espera você`,
      hiddenBody: "O notch está oculto — clique para mostrar e responder.",
    };

const LAYOUTS = ["top", "symbol", "side", "float"];
const KEEP_KEY = "terminus.notch.keepOpen";
const FLOAT_OPEN_KEY = "terminus.notch.floatOpen";
/** O painel fechado sai da tela depois que a animação de fechar termina (o UNMOUNT_AFTER_MS do Electron). */
const PANEL_EXIT_MS = 450;
/** De quanto em quanto a cópia confere o ponteiro, os avisos e o que expira (só repinta se algo mudou). */
const POLL_MS = 150;
/** O rodapé da lateral tem duas linhas. */
const footH = (layout) => (layout === "side" ? 62 : N.FOOT_H);

const stop = (cx) => {
  try {
    cx?.stop_propagation?.();
  } catch {
    // sem o stop: o clique também chega à barra (que só liga e desliga o "manter aberto")
  }
};

/**
 * A cópia do notch para o main.js: `{ render(cx), leave() }`. `deps.connect` liga a cópia ao serviço único
 * (store.js; os testes passam um de mentira).
 */
export function notchSurface(cx, _p, deps = {}) {
  const self = {
    cx,
    snap: null,
    failed: false,
    link: null,
    subFor: null,
    todo: [],
    layout: null,
    shown: true,
    active: false,
    // o ponteiro em cima do corpo (o GPUI), onde (a barra, a fileira) e a velocidade dele
    hot: false,
    zone: null,
    move: null,
    hoverEpoch: 0,
    // o painel: aberto pelo ponteiro, pelo comando, mantido aberto, o símbolo aberto inteiro, a flutuante aberta
    hover: false,
    forced: false,
    openedAt: 0,
    keepOpen: shared(KEEP_KEY) === true,
    floatOpen: shared(FLOAT_OPEN_KEY) !== false,
    expanded: false,
    // os cartões: o escolhido (uma sessão), os escondidos no ×, o último à vista (o que fica preso)
    cardId: null,
    dismissed: new Set(),
    lastCard: null,
    cardGone: null,
    cardShown: false,
    // os avisos passageiros, a onda no anel, os avisos das automações já vistos
    memory: null,
    toasts: [],
    toastAt: 0,
    toastHot: false,
    seenNotices: new Set(),
    flash: null,
    refreshing: 0,
    // o que se mediu (px do mod) e a largura sem vai e vem
    sizes: { bar: null, card: null, attn: null, toast: null, panel: null, limits: null, sessions: null },
    steady: { width: null, phase: "", smallerSince: null },
    // o que fica na tela saindo (a fileira e o painel), a caixa pedida ao Rust e a mola de agora
    linger: null,
    panelUntil: 0,
    lastRow: null,
    lastFit: "",
    lastBox: null,
    growing: true,
  };
  const link = typeof deps.connect === "function"
    ? deps.connect(cx, "notch", {
        onSnapshot: (snap, cx) => onSnapshot(self, snap, cx),
        onNotice: (n, cx) => onNotice(self, n, cx),
      })
    : null;
  if (link) {
    self.link = link;
    // as teclas chegam a toda cópia à vista; o serviço atende cada uma uma vez só
    cx.spawn(async (cx) => {
      for (;;) link.member.command(String(await nextCommand()));
    });
  }
  subscribe(self);
  cx.timer.every(POLL_MS, (cx) => poll(self, cx));
  self.render = (cx) => render(self, cx);
  self.leave = () => self.link?.member.leave();
  return self;
}

// ── O que chega ────────────────────────────────────────────────────────────────────────────────────

/** Os comandos do notch que são da página (abrir, fechar, manter, a pergunta da frente): pelo serviço. */
function subscribe(self) {
  const svc = self.link?.svc;
  if (!svc || self.subFor === svc) return;
  self.subFor = svc;
  svc.on?.("notch.do", (a) => self.todo.push(String(a ?? "")));
}

function onSnapshot(self, snap, cx) {
  self.snap = snap;
  const r = N.eventsBetween(self.memory, snap, Date.now());
  self.memory = r.memory;
  const events = N.allowedEvents(r.events, lookNow().prefs);
  if (events.length) announce(self, events, cx);
  cx.notify();
}

/** O rascunho que não voltou à caixa, a resposta pelo número que falhou: um aviso que desce. */
function onNotice(self, n, cx) {
  const found = self.snap?.sessions?.find((s) => s.id === n.sessionId);
  const name = found ? sessionTitle(found).title : "";
  const title = n.kind === "answer" ? T.notice.answerFailed(name, n.error) : n.kind === "draft" ? (n.stashed ? T.notice.draftStashed(name) : T.notice.draftLost(name)) : null;
  if (!title) return;
  pushToast(self, { key: `n-${Date.now()}`, events: [{ kind: "info", title }] });
  cx.notify();
}

/** Os eventos de um retrato: a onda no anel, os avisos, o cartão novo na frente e, oculto, o aviso do app. */
function announce(self, events, cx) {
  flash(self, N.toneOf(events));
  const simple = events.filter((e) => e.kind !== "pending");
  if (simple.length) pushToast(self, { key: `e-${Date.now()}`, events: simple });
  const p = events.find((e) => e.kind === "pending");
  // a pergunta nova só vai para a frente se não houver outra na tela
  if (p && !self.cardShown) self.cardId = p.sessionId;
  const st = notch();
  if (p && st && st.on !== false && st.shown === false) {
    try {
      notify({ title: TX.hiddenTitle(p.name ?? ""), body: TX.hiddenBody, level: "warning", action: { name: "terminus.notch-show" } });
    } catch {
      // sem o aviso do app
    }
  }
}

/** A onda no anel: nasce pequena e, no tique seguinte (poll), cresce e some em 1 s (a transição nativa). */
function flash(self, tone) {
  if (tone) self.flash = { tone, at: Date.now(), go: false };
}

function pushToast(self, item) {
  if (!self.toasts.length) self.toastAt = Date.now();
  self.toasts.push(item);
  while (self.toasts.length > N.TOAST_QUEUE) self.toasts.shift();
}

/** O aviso da frente sai (o das automações também sai da fila do serviço). */
function dropToast(self) {
  const gone = self.toasts.shift();
  self.toastAt = Date.now();
  if (gone?.notice) self.link?.member.request("toast.dismiss", { id: gone.notice.id }).catch(() => {});
}

/** De tempos em tempos: o ponteiro que saiu sem o GPUI ver, o teclado, os avisos e o que expira. */
function poll(self, cx) {
  subscribe(self);
  const st = notch();
  const now = Date.now();
  let dirty = false;
  for (const a of self.todo.splice(0)) {
    command(self, a, cx);
    dirty = true;
  }
  if (st) {
    if (self.hot && st.pointer === false) onHot(self, false, cx);
    if (st.layout !== self.layout) {
      self.layout = st.layout;
      self.hover = false;
      self.expanded = false;
      self.linger = null;
      self.steady = { width: null, phase: "", smallerSince: null };
      dirty = true;
    }
    if (Boolean(st.active) !== self.active) {
      self.active = Boolean(st.active);
      // o teclado foi para outro lugar com o ponteiro fora: fecha
      if (!self.active && !self.hot) leaveLater(self, cx);
      dirty = true;
    }
    if (st.shown !== self.shown) {
      self.shown = st.shown;
      if (!st.shown) {
        self.hot = false;
        self.hover = false;
      }
      dirty = true;
    }
  }
  // os avisos passageiros das automações (fonte `automation-notices` da fila do serviço)
  for (const n of self.link?.svc?.attention ?? []) {
    if (n.kind !== "notice" || self.seenNotices.has(n.id)) continue;
    self.seenNotices.add(n.id);
    pushToast(self, { key: `a-${n.id}`, notice: n });
    flash(self, n.level === "error" ? "limit" : "finished");
    // o "Só avisar" com o notch escondido vira aviso do app (D8)
    if (n.system && st && st.shown === false) {
      try {
        notify({ title: n.title ?? "", body: n.body ?? undefined, level: n.level === "error" ? "error" : "info" });
      } catch {
        // sem o aviso do app
      }
    }
    dirty = true;
  }
  if (self.seenNotices.size > 200) self.seenNotices = new Set([...self.seenNotices].slice(-100));
  if (self.toasts.length && now - self.toastAt >= N.TOAST_MS && !(self.open ? self.toastHot : self.hot)) {
    dropToast(self);
    dirty = true;
  }
  if (self.linger && now >= self.linger.until) {
    self.linger = null;
    dirty = true;
  }
  if (self.panelUntil && now >= self.panelUntil) {
    self.panelUntil = 0;
    dirty = true;
  }
  if (self.steady.smallerSince != null && now - self.steady.smallerSince >= N.SHRINK_AFTER_MS) dirty = true;
  if (self.cardGone != null && now - self.cardGone >= N.HOLD_MS) dirty = true;
  if (self.flash && !self.flash.go && now - self.flash.at >= 20) {
    self.flash.go = true;
    dirty = true;
  }
  if (self.flash && now - self.flash.at > 1150) {
    self.flash = null;
    dirty = true;
  }
  if (self.refreshing && now - self.refreshing > 1500) {
    self.refreshing = 0;
    dirty = true;
  }
  if (dirty) cx.notify();
}

/** `terminus.notch-open | -close | -keep | -front` (store.js manda para cá pelo serviço). */
function command(self, a, _cx) {
  if (a === "open") {
    self.forced = true;
    self.expanded = true;
    self.floatOpen = true;
    setOpen(self, true);
  } else if (a === "close") {
    self.forced = false;
    self.expanded = false;
    setOpen(self, false);
  } else if (a === "keep") toggleKeep(self);
  else if (a === "front") showFront(self);
}

// ── O ponteiro: abrir e fechar (o useHotPointer do Electron) ─────────────────────────────────────────

function setOpen(self, open) {
  if (open && !self.hover) self.openedAt = Date.now();
  self.hover = open;
  if (!open) self.expanded = false;
}

/** Digitando no cartão (a janela com o teclado) ou com o seletor de anexo aberto, nada fecha. */
const typing = (self) => self.active || holdOpen.n > 0;

function leaveLater(self, cx) {
  const epoch = ++self.hoverEpoch;
  const left = self.hover ? self.openedAt + N.MIN_OPEN_MS - Date.now() : 0;
  cx.timer.after(Math.max(N.CLOSE_GRACE_MS, left), (cx) => {
    if (self.hoverEpoch !== epoch || self.hot || typing(self)) return;
    self.forced = false;
    setOpen(self, false);
    cx.notify();
  });
}

function onHot(self, hot, cx) {
  if (self.hot === hot) return;
  self.hot = hot;
  if (!hot) {
    self.zone = null;
    if (!typing(self)) leaveLater(self, cx);
    else self.hoverEpoch += 1;
    cx.notify();
    return;
  }
  const epoch = ++self.hoverEpoch;
  // com a pergunta na tela o painel não abre; aberto, nada a fazer
  if (self.questionUp || self.hover) return void cx.notify();
  // só abre com o ponteiro quase parado em cima da barra: atravessando, espera
  const tryOpen = (cx) => {
    if (self.hoverEpoch !== epoch || !self.hot || self.questionUp) return;
    const moving = self.move && Date.now() - self.move.at < 90 && self.move.speed > N.PASSING_SPEED;
    if (moving || self.zone === "row") return void cx.timer.after(N.RETRY_MS, tryOpen);
    setOpen(self, true);
    cx.notify();
  };
  cx.timer.after(self.noticeUp ? N.OPEN_DELAY_WITH_NOTICE_MS : N.OPEN_DELAY_MS, tryOpen);
  // o painel já monta (escondido) enquanto espera: abrindo, ele já tem a altura medida
  cx.notify();
}

function onMove(self, e) {
  const p = e?.position;
  if (!p) return;
  const at = Date.now();
  const prev = self.move;
  const dt = prev ? at - prev.at : 0;
  const speed = prev && dt > 0 ? Math.hypot(p.x - prev.x, p.y - prev.y) / dt : prev?.speed ?? 0;
  self.move = { x: p.x, y: p.y, at, speed };
}

function toggleKeep(self) {
  self.keepOpen = !self.keepOpen;
  try {
    setShared(KEEP_KEY, self.keepOpen);
  } catch {
    // só nesta sessão
  }
  if (!self.keepOpen) self.forced = false;
}

/** A pergunta da frente: a que está na tela, ou a primeira que espera você — mesmo escondida no ×. */
function showFront(self) {
  const waiting = (self.snap?.sessions ?? []).filter((s) => s.pending);
  if (!waiting.length) {
    pushToast(self, { key: `f-${Date.now()}`, events: [{ kind: "info", title: BX.toast.nothing }] });
    return;
  }
  const front = waiting.find((s) => s.id === self.lastCard?.id) ?? waiting[0];
  self.dismissed.delete(front.pending.key);
  self.cardId = front.id;
}

/** O teclado de volta ao programa que o tinha (o clique num botão do notch não fica com ele). */
const release = () => {
  try {
    notchAction("release");
  } catch {
    // sem o Rust novo
  }
};

/** O terminal de uma sessão: a janela principal na frente e o painel dela em foco. */
function goTerminal(self, sessionOrAddress) {
  let address = typeof sessionOrAddress === "string" ? sessionOrAddress : null;
  if (!address && sessionOrAddress) {
    try {
      address = self.link?.svc?.io?.term?.terminalOf(sessionOrAddress) ?? null;
    } catch {
      address = null;
    }
  }
  if (!address) return false;
  try {
    notchAction("focus-app");
    run("pane.focus", { terminal: address });
    return true;
  } catch {
    return false;
  }
}

function request(self, op, payload) {
  return self.link ? self.link.member.request(op, payload) : Promise.resolve({ error: T.loading });
}

/** A resposta do cartão (o pedido `answer` do serviço); respondida, o teclado volta para onde estava. */
async function answer(self, id, a) {
  let r;
  try {
    r = await (self.link ? self.link.member.request("answer", { sessionId: id, answer: a }, self.cx) : Promise.resolve({ error: T.loading }));
  } catch (e) {
    r = { error: String(e?.message ?? e) };
  }
  if (r?.ok && !Number.isInteger(a?.nav)) release();
  return r;
}

/** Os ajustes do Terminus (S7, `terminus.look` no shared): o que mostrar, os avisos, as respostas prontas. */
function lookNow() {
  try {
    return normalizeLook(shared(LOOK_KEY));
  } catch {
    return normalizeLook(null);
  }
}

function decorated(self, look) {
  const key = (look.quickReplies ?? []).join("\u0000");
  const m = self.decorated;
  if (m && m.snap === self.snap && m.key === key) return m.out;
  const out = decorateSnap(self.snap, look);
  self.decorated = { snap: self.snap, key, out };
  return out;
}

// ── O desenho ───────────────────────────────────────────────────────────────────────────────────────

/** Um botão discreto (o `.pbtn.ghost` do Electron). */
function ghost(c, id, label, onClick, { tip, icon, on = false } = {}) {
  return h_flex().id(id).gap(6).items_center().flex_none().h(26).px(10).rounded(8).text_size(11.5)
    .text_color(on ? c.text : c.text2).when(on, (el) => el.bg(alpha(c.ink, 0.08)))
    .cursor_pointer().hover((el) => el.bg(alpha(c.ink, 0.08)).text_color(c.text))
    .when(Boolean(tip), (el) => el.tooltip(tip))
    .on_click((_e, cx) => {
      stop(cx);
      onClick(cx);
    })
    .when(Boolean(icon), (el) => el.child(svg(icon).size(12).flex_none().text_color(on ? c.text : c.text2)))
    .child(label);
}

/** Os filetes côncavos que soldam o corpo à borda da tela (um quadrado menos o quarto de círculo de dentro). */
function fillet(color, corner, s) {
  const p = PathBuilder.fill();
  if (corner === "tl") p.move_to(0, 0).line_to(s, 0).line_to(s, s).arc_to(s, s, 0, false, false, 0, 0);
  else if (corner === "tr") p.move_to(s, 0).line_to(0, 0).line_to(0, s).arc_to(s, s, 0, false, true, s, 0);
  else if (corner === "rt") p.move_to(s, 0).line_to(s, s).line_to(0, s).arc_to(s, s, 0, false, false, s, 0);
  else p.move_to(s, s).line_to(s, 0).line_to(0, 0).arc_to(s, s, 0, false, true, s, s);
  return globalThis.window.paint_path(p.close().build(), color).absolute().size(s);
}

/** O cabeçalho do cartão: quem pede e o quê, há quanto tempo, onde roda; o paginador, ir ao terminal e ×. */
function cardHead(self, c, s, cards, index, now, narrow = false) {
  const p = s.pending;
  const name = sessionTitle(s);
  const held = p.kind === "reply" ? p.held ?? null : null;
  const since = s.since && !(held && s.state === "busy") ? ago(s.since, now) : "";
  const fresh = !since || since === "agora" || since === "now";
  const where = s.where ?? p.where ?? null;
  const total = cards.length;
  const step = (by) => (_e, cx) => {
    stop(cx);
    self.cardId = N.stepCard(cards, s.id, by);
    release();
    cx.notify();
  };
  // estreito (a lateral, 404 px): as ferramentas descem para a linha de onde roda, e "Ir ao terminal" vira só o ícone
  const tools = h_flex().gap(8).items_center().flex_none();
  const head = narrow ? v_flex().gap(6) : h_flex().gap(14).items_start();
  return head
    .child(v_flex().flex_1().min_w(0).gap(4)
      .child(h_flex().gap(8).items_center().min_w(0).text_size(13).whitespace_nowrap()
        .child(div().size(7).flex_none().rounded_full().bg(c.amber).loop("opacity", { from: 0.35, to: 1, period: 1400 }))
        .child(div().min_w(0).flex_shrink_1().truncate().font_semibold().text_color(c.text).child(name.title))
        .child(div().flex_none().text_color(c.text2).child(TX.verbs[N.verbOf(p)]))
        .when(!fresh, (el) => el.child(div().min_w(0).truncate().text_size(11.5).text_color(c.muted).child(`· ${TX.waitingSince(since)}`))))
      .child(h_flex().pl(15).gap(10).items_center().min_w(0).overflow_hidden().text_size(11).text_color(c.muted).whitespace_nowrap()
        .when(Boolean(where?.host), (el) => el.child(div().flex_none().child(where.host)))
        .when(Boolean(where?.terminal), (el) => el.child(h_flex().flex_none().gap(4).items_center().px(6).h(18).rounded(6).bg(alpha(c.ink, 0.055)).text_color(c.text2)
          .child(svg("mods/terminus/icons/notch-terminal.svg").size(11).text_color(c.text2)).child(String(where.terminal))))
        .when(!name.fromDir, (el) => el.child(div().flex_none().text_color(c.dir).child(s.dirName ?? "")))
        .when(Boolean(s.git), (el) => el.child(h_flex().flex_none().gap(4).items_center().text_color(c.git)
          .child(svg("mods/terminus/icons/notch-branch.svg").size(10).text_color(c.git)).child(s.git.branch)))))
    .child(tools.when(narrow, (el) => el.pl(15)).when(narrow, (el) => el.child(div().flex_1()))
      .when(total > 1, (el) => el.child(h_flex().gap(4).items_center().text_size(11).text_color(c.muted)
        .child(div().id("notch-card-prev").size(20).rounded(6).flex().items_center().justify_center().text_color(c.text2).cursor_pointer()
          .hover((e) => e.bg(alpha(c.ink, 0.08))).tooltip(TX.prev).on_click(step(-1)).child("‹"))
        .child(TX.of(index + 1, total))
        .child(div().id("notch-card-next").size(20).rounded(6).flex().items_center().justify_center().text_color(c.text2).cursor_pointer()
          .hover((e) => e.bg(alpha(c.ink, 0.08))).tooltip(TX.next).on_click(step(1)).child("›"))))
      .when(where?.canAnswer !== false || Boolean(s.pid), (el) => el.child(ghost(c, "notch-card-go", narrow ? "" : TX.goTerminal, () => goTerminal(self, s), { tip: TX.goTerminalTip, icon: "mods/terminus/icons/notch-terminal.svg" })))
      .child(div().id("notch-card-x").size(24).rounded(7).flex().items_center().justify_center().text_size(16).text_color(c.muted).cursor_pointer()
        .hover((e) => e.bg(alpha(c.ink, 0.08)).text_color(c.text)).tooltip(TX.hideCard)
        .on_click((_e, cx) => {
          stop(cx);
          self.dismissed.add(p.key);
          self.cardId = null;
          release();
          cx.notify();
        })
        .child("×")));
}

/** A fileira de baixo da barra: o cartão, o gatilho ou o aviso, na largura dela (o corpo, crescendo, só revela). */
function rowView(self, c, nt, row, { width, height, snap, now }) {
  const measure = (key) => (size, cx) => {
    const z = settings()?.zoom || 1;
    const h = Math.ceil(size.height / z);
    if (Math.abs((self.sizes[key] ?? 0) - h) < 2) return;
    self.sizes[key] = h;
    cx.notify();
  };
  let content = null;
  if (row.kind === "card") {
    const s = row.card;
    const actions = { answer: (id, a) => answer(self, id, a), request: (op, payload) => request(self, op, payload) };
    let cardEl;
    try {
      cardEl = pendingCard(nt, s, snap, actions, { bare: "notch" });
    } catch (e) {
      cardEl = div().text_size(12).text_color(c.high).child(String(e?.message ?? e));
    }
    content = v_flex().id("notch-card-in").w(width).flex_none().on_size_change(measure("card"))
      .child(v_flex().mx(12).px(14).pt(14).pb(16).gap(14).border_t(1).border_color(c.line)
        .child(cardHead(self, c, s, row.cards, row.index, now, width < 600))
        .child(cardEl));
  } else if (row.kind === "attn") {
    content = v_flex().id("notch-attn-in").w(width).flex_none().on_size_change(measure("attn"))
      .child(v_flex().mx(12).pt(4).pb(10).border_t(1).border_color(c.line).child(row.el));
  } else if (row.kind === "toast") {
    content = v_flex().id("notch-toast-in").w(width).flex_none().pb(4).on_size_change(measure("toast"))
      .child(toastView(c, row.item, {
        onOpen: (_e, cx) => {
          openToast(self, row.item);
          cx.notify();
        },
        onClose: (_e, cx) => {
          if (self.toasts[0] === row.item) dropToast(self);
          release();
          cx.notify();
        },
      }));
  }
  if (!content) return null;
  return div().id(`notch-row-${row.kind}`).w(width).h(height).flex_none().overflow_y_scrollbar()
    // saindo, esmaece enquanto a fileira fecha (a transição precisa do 1 de antes)
    .opacity(row.leaving ? 0 : 1).transition("opacity", { duration: row.leaving ? 220 : 160, easing: "ease-out" })
    .on_hover((h, cx) => {
      if (h) self.zone = "row";
      else if (self.zone === "row") self.zone = null;
      if (row.kind === "toast") self.toastHot = h;
      void cx;
    })
    .child(content);
}

/** O clique no aviso: vai ao terminal da sessão (ou ao do aviso da automação). */
function openToast(self, item) {
  if (self.toasts[0] === item) dropToast(self);
  if (item.notice) {
    if (!goTerminal(self, item.notice.terminal ?? null) && item.notice.sessionId) {
      const s = self.snap?.sessions?.find((x) => x.id === item.notice.sessionId);
      if (s) goTerminal(self, s);
    }
    return;
  }
  const e = (item.events ?? []).find((x) => x.sessionId);
  const s = e && self.snap?.sessions?.find((x) => x.id === e.sessionId);
  if (s) goTerminal(self, s);
}

/** O rodapé do painel: os jeitos, os totais, manter aberto, gatilhos e grupos, atualizar, a tela, ocultar e desligar. */
function footer(self, c, st, snap, layout) {
  const button = (id, label, on, onClick, tip) => div().id(id).px(8).py(3).rounded(6).text_size(11).flex_none()
    .text_color(on ? c.text : c.muted).when(on, (el) => el.bg(alpha(c.ink, 0.07)))
    .cursor_pointer().hover((el) => el.bg(alpha(c.ink, 0.07)).text_color(c.text)).when(Boolean(tip), (el) => el.tooltip(tip))
    .on_click((_e, cx) => {
      stop(cx);
      onClick(cx);
      release();
      cx.notify();
    })
    .child(label);
  const act = (a) => () => notchAction(a);
  const layouts = LAYOUTS.map((l) => button(`notch-layout-${l}`, TX.layouts[l], st.layout === l, act(`layout-${l}`), TX.layoutTip));
  const svc = self.link?.svc ?? null;
  const tc = svc?.triggerCounts?.() ?? null;
  const actions = [
    ...(layout !== "float" ? [button("notch-keep", `${self.keepOpen ? "●" : "○"} ${TX.keep}`, self.keepOpen, () => toggleKeep(self), TX.keepTip)] : []),
    button("notch-triggers-btn", tc?.enabled ? `${TX.triggers} ${tc.enabled}` : TX.triggers, false, () => svc?.openManager?.("triggers")),
    button("notch-groups-btn", TX.groups, false, () => svc?.openManager?.("groups")),
    button("notch-refresh", TX.refresh, false, () => {
      self.refreshing = Date.now();
      request(self, "tick").catch(() => {});
    }),
    ...((st.screens ?? 1) > 1 ? [button("notch-screen", TX.nextScreen, false, act("screen-next"), TX.nextScreenTip)] : []),
    button("notch-hide", TX.hide(st.hotkey ?? "Ctrl+Alt+Z"), false, act("hide")),
    button("notch-off", TX.off, false, act("off"), TX.offTip),
  ];
  const totals = snap ? totalsLine(snap) : null;
  const totalsEl = totals ? h_flex().gap(6).items_center().flex_none().text_size(11).text_color(c.muted).whitespace_nowrap()
    .child(div().child(totals.text))
    .when(totals.add > 0 || totals.del > 0, (e) => e.child(div().text_color(c.lowGreen).child(`+${totals.add}`)).child(div().text_color(c.high).child(`−${totals.del}`))) : null;
  if (layout === "side") {
    return v_flex().h(footH(layout)).flex_none().px(8).py(3).gap(1).border_t(1).border_color(c.line)
      .child(h_flex().h(28).gap(2).items_center().children(layouts))
      .child(h_flex().h(28).gap(2).items_center().justify_end().children(actions.filter((x, i) => i !== 1 && i !== 2)));
  }
  return h_flex().id("notch-foot").h(footH(layout)).flex_none().px(8).gap(2).items_center().border_t(1).border_color(c.line)
    .children(layouts)
    .child(div().flex_1().min_w(8))
    .when(Boolean(totalsEl), (el) => el.child(totalsEl).child(div().w(10)))
    .children(actions);
}

/** O painel aberto: os limites e as sessões (duas colunas no topo; uma na lateral) e o rodapé. */
function panelView(self, c, nt, st, snap, now, layout, { width, height }) {
  const measure = (key) => (size, cx) => {
    const z = settings()?.zoom || 1;
    const h = Math.ceil(size.height / z);
    if (Math.abs((self.sizes[key] ?? 0) - h) < 2) return;
    self.sizes[key] = h;
    const v = self.view ?? "full";
    const lim = v === "sessions" ? 0 : self.sizes.limits ?? 0;
    const ses = v === "limits" ? 0 : self.sizes.sessions ?? 0;
    const cols = layout === "side" ? lim + ses : Math.max(lim, ses);
    self.sizes.panel = cols + footH(layout) + 1;
    cx.notify();
  };
  if (!snap) return v_flex().id("notch-panel").w(width).h(height).flex_none().p(14).text_size(12).text_color(c.muted).border_t(1).border_color(c.line).child(BX.loading);
  const banner = incidentBanner(nt, snap);
  const side = layout === "side";
  // as sessões enxutas, na ordem do Electron (quem pede você, quem trabalha, as paradas); o grupo é um chip na linha
  const rows = notchSessions(self.t ?? nt, c, snap, now, {
    onGo: (s, cx) => {
      goTerminal(self, s);
      cx.notify();
    },
    onAnswer: (s, cx) => {
      if (s.pending?.key) self.dismissed.delete(s.pending.key);
      self.cardId = s.id;
      self.forced = false;
      setOpen(self, false);
      release();
      cx.notify();
    },
    groups: snap.automation?.groups?.length ?? 0,
    onGroups: () => self.link?.svc?.openManager?.("groups"),
    wide: !side,
  });
  const machine = machineView(nt, snap, now, { compact: side, where: "notch" });
  const limits = v_flex().id("notch-limits-in").flex_none().py(8).gap(6).on_size_change(measure("limits"))
    .when(Boolean(banner), (el) => el.child(div().px(10).child(banner)))
    .child(side ? notchLimitsCompact(c, snap, now) : limitsView(nt, snap, now))
    .when(Boolean(machine), (el) => el.child(machine));
  const sessions = v_flex().id("notch-sessions-in").flex_none().py(8).on_size_change(measure("sessions"))
    .when(side, (el) => el.border_t(1).border_color(c.line))
    .child(rows);
  const view = self.view ?? "full";
  const content = layout === "side"
    ? v_flex().id("notch-column").flex_1().min_h(0).overflow_y_scrollbar().when(view !== "sessions", (el) => el.child(limits)).when(view !== "limits", (el) => el.child(sessions))
    : view === "limits"
      ? v_flex().id("notch-limits").flex_1().min_h(0).overflow_y_scrollbar().child(limits)
      : view === "sessions"
        ? v_flex().id("notch-sessions").flex_1().min_h(0).overflow_y_scrollbar().child(sessions)
        : h_flex().flex_1().min_h(0).items_start()
          .child(v_flex().id("notch-limits").w(340).flex_none().h_full().overflow_y_scrollbar().child(limits))
          .child(v_flex().id("notch-sessions").flex_1().min_w(0).h_full().overflow_y_scrollbar().border_l(1).border_color(c.line).child(sessions));
  return v_flex().id("notch-panel").w(width).h(height).flex_none().border_t(1).border_color(c.line).text_color(nt.foreground).text_size(13)
    .on_hover((h, _cx) => {
      if (h) self.zone = "panel";
    })
    .child(content)
    .child(footer(self, c, st, snap, layout));
}

/** O aviso que flutua por cima do painel aberto (sem empurrar nada). */
function floatToast(self, c, item) {
  return div().id(`notch-float-${item.key}`).absolute().top(BAR_TOP).left(0).right(0).flex().justify_center()
    .child(div().id("notch-float-box").w(560).rounded(14).bg(c.dark ? "#0e0e13f7" : "#fcfcfefa").border_1().border_color(c.line2).shadow_lg()
      .on_hover((h, _cx) => {
        self.toastHot = h;
      })
      .child(toastView(c, item, {
        id: "notch-float-toast",
        onOpen: (_e, cx) => {
          openToast(self, item);
          cx.notify();
        },
        onClose: (_e, cx) => {
          if (self.toasts[0] === item) dropToast(self);
          release();
          cx.notify();
        },
      })));
}
const BAR_TOP = N.BAR_H + 8;

/** O que a fileira mostra agora; saindo, o último fica até ela fechar (o useLinger do Electron). */
function rowNow(self, { card, cards, index, attnEl, toast, phase, now }) {
  let row = null;
  if (phase.row === "card" && card) row = { kind: "card", key: `card-${card.id}`, card, cards, index };
  else if (phase.row === "attn" && attnEl) row = { kind: "attn", key: "attn", el: attnEl };
  else if (phase.row === "toast" && toast) row = { kind: "toast", key: toast.key, item: toast };
  if (row) {
    self.lastRow = row;
    self.linger = null;
    return row;
  }
  if (self.lastRow && !phase.open) {
    self.linger = { row: { ...self.lastRow, leaving: true }, until: now + N.ROW_EXIT_MS };
    self.lastRow = null;
  } else if (phase.open) {
    self.lastRow = null;
    self.linger = null;
  }
  return self.linger?.row ?? null;
}

function render(self, cx) {
  void cx;
  const t = theme();
  const c = paletteFor(t);
  const nt = notchTheme(t, c);
  const st = notch() ?? { layout: "top", fillet: N.FILLET, hotkey: "Ctrl+Alt+Z", shown: true, work: null, active: false, pointer: false, screens: 1 };
  const layout = st.layout ?? "top";
  const F = st.fillet ?? N.FILLET;
  const z = settings()?.zoom || 1;
  const now = Date.now();
  const look = lookNow();
  const view = look.view ?? "full";
  if (self.view !== view) {
    self.view = view;
    self.sizes.panel = null;
  }
  // o retrato com as respostas prontas (o card.js as lê de snap.quickReplies), o mesmo objeto enquanto nada muda
  const snap = decorated(self, look);
  const svc = self.link?.svc ?? null;
  const attention = svc?.attention ?? [];
  // os cartões: o escolhido fica; a pergunta nova entra atrás
  const cards = N.cardsOf(snap, attention, self.dismissed);
  const pick = N.pickCard({ cards, cardId: self.cardId, last: self.lastCard, gone: self.cardGone, holding: typing(self), now });
  self.cardGone = pick.gone;
  const card = pick.card;
  if (card) {
    self.lastCard = card;
    self.cardId = card.id;
  }
  self.cardShown = Boolean(card);
  const pendingTotal = (snap?.sessions ?? []).filter((s) => s.pending).length;
  const hidden = Math.max(0, pendingTotal - cards.length);
  // o gatilho que espera o seu OK (depois das perguntas)
  let attnEl = null;
  if (!card) {
    const item = attention.find((x) => x.kind === "trigger");
    if (item) {
      try {
        attnEl = triggerCard(nt, { snap, now }, { request: (op, payload) => request(self, op, payload), openManager: (tab) => svc?.openManager?.(tab) }, { id: "notch-tcard", noticeId: item.noticeId, compact: true });
      } catch (e) {
        console.log(`terminus: o gatilho no notch falhou: ${e?.message ?? e}`);
      }
    }
  }
  const toast = self.toasts[0] ?? null;
  const phase = N.phaseOf({ layout, hover: self.hover || self.forced, keepOpen: self.keepOpen, floatOpen: self.floatOpen, expanded: self.expanded, card: Boolean(card), attn: Boolean(attnEl), toast: Boolean(toast) });
  // a pergunta que chega com o painel aberto fecha o painel
  if (phase.questionUp && (self.hover || self.forced)) {
    self.hover = false;
    self.forced = false;
  }
  if (phase.open && !self.open) self.openedAt = self.openedAt || now;
  if (!phase.open && self.open && layout !== "float") self.panelUntil = now + PANEL_EXIT_MS;
  self.open = phase.open;
  self.questionUp = phase.questionUp;
  self.noticeUp = Boolean(phase.row);
  // a fileira (com o que sai) e o painel (montado com o ponteiro chegando: abre já medido)
  const row = rowNow(self, { card, cards, index: pick.index, attnEl, toast, phase, now });
  const warm = !phase.questionUp && !phase.resting && self.hot;
  const showPanel = phase.open || (!phase.row && (warm || now < self.panelUntil));
  // a largura da barra sem vai e vem, e a caixa que o corpo pede ao Rust
  const phaseKey = [layout, phase.open, phase.row, phase.resting].join("|");
  const barW = N.steadyWidth(self.steady, self.sizes.bar == null ? null : self.sizes.bar, phaseKey, typing(self) || self.hot, now);
  const heights = { ...self.sizes, panel: self.sizes.panel };
  const box = N.boxOf({ layout, phase, barW, heights, view, work: st.work ? { width: st.work.width / z, height: st.work.height / z } : null });
  const prev = self.lastBox;
  if (!prev || prev.width !== box.width || prev.body !== box.body) {
    self.growing = !prev || box.body > prev.body || (box.body === prev.body && box.width > prev.width);
    self.lastBox = box;
  }
  const fitKey = `${Math.ceil(box.width * z)}x${Math.ceil(box.height * z)}`;
  if (fitKey !== self.lastFit) {
    self.lastFit = fitKey;
    try {
      notchFit(Math.ceil(box.width * z), Math.ceil(box.height * z));
    } catch {
      // o Rust de antes não tem o notchFit
    }
  }
  const sp = N.springOf(self.growing, Boolean(phase.row));
  const r = N.radiusOf(layout, phase);
  const ringEl = ring(c, {
    ...(snap ? { five: snap.limits?.windows?.find((w) => w.id === "five_hour") ?? null, week: snap.limits?.windows?.find((w) => w.id === "seven_day") ?? null } : { five: null, week: null }),
    activity: snap?.activity ?? "idle",
    stale: Boolean(snap?.limits?.stale),
    refreshing: Boolean(self.refreshing),
    flash: self.flash,
    onClick: (_e, cx) => {
      stop(cx);
      self.refreshing = Date.now();
      request(self, "tick").catch(() => {});
      release();
      cx.notify();
    },
  });
  const showPending = (_e, cx) => {
    stop(cx);
    self.dismissed = new Set();
    self.cardId = null;
    release();
    cx.notify();
  };
  self.t = t;
  const ctx = { self, t, c, nt, st, snap, now, view, layout, F, r, sp, box, phase, row, showPanel, ringEl, hidden, pendingTotal, showPending, toast };
  if (layout === "side") return sideView(ctx);
  return topView(ctx);
}

/** A fileira da barra (topo, símbolo, flutuante): o anel e o que a barra diz, medida para a largura do corpo. */
function barRow(ctx) {
  const { self, c, st, snap, now, layout, phase, ringEl } = ctx;
  if (phase.resting) {
    const restAlert = ctx.hidden > 0 || (snap?.counts?.waiting ?? 0) > 0;
    return h_flex().id("notch-barrow").h(N.BAR_H).w_full().items_center().justify_center().relative()
      .child(ringEl)
      .when(restAlert, (el) => el.child(div().absolute().top(6).right(7).size(7).rounded_full().bg(c.amber).loop("opacity", { from: 0.4, to: 1, period: 1700 })));
  }
  const tc = self.link?.svc?.triggerCounts?.() ?? null;
  const items = barContent(c, {
    t: ctx.t,
    view: ctx.view,
    snap,
    now,
    failed: self.failed,
    hidden: ctx.hidden,
    pendingTotal: ctx.pendingTotal,
    onShowPending: ctx.showPending,
    triggers: tc,
    onTriggers: (_e, cx) => {
      stop(cx);
      const first = (self.link?.svc?.attention ?? []).find((x) => x.kind === "trigger");
      if (first?.triggerId) openTrigger(first.triggerId);
      else self.link?.svc?.openManager?.("triggers");
      release();
    },
    agoText: snap?.limits?.observedAt ? ago(snap.limits.observedAt, now) : "",
  });
  const inner = h_flex().id("notch-bar-inner").flex_none().h(N.BAR_H).gap(14).pl(layout === "float" ? 6 : 10).pr(20).items_center().whitespace_nowrap()
    .on_size_change((size, cx) => {
      const z = settings()?.zoom || 1;
      const w = Math.ceil(size.width / z);
      if (Math.abs((self.sizes.bar ?? 0) - w) < 1) return;
      self.sizes.bar = w;
      cx.notify();
    })
    // a alça só onde ela arrasta (a flutuante; arrastar o notch preso ainda não existe aqui)
    .when(layout === "float", (el) => el.child(grip(c)))
    .child(ringEl)
    .children(items)
    .when(layout === "symbol" && !phase.questionUp, (el) => el.child(div().id("notch-expand").size(26).flex_none().rounded(9).ml(-4)
      .flex().items_center().justify_center().bg(alpha(c.ink, 0.05)).border_1().border_color(c.line2).cursor_pointer()
      .hover((e) => e.bg(alpha(c.ink, 0.1))).tooltip(phase.open ? BX.collapse : BX.expand)
      .on_click((_e, cx) => {
        stop(cx);
        toggleExpanded(self, phase.open);
        release();
        cx.notify();
      })
      .child(svg("mods/terminus/icons/notch-chevron.svg").size(12).text_color(c.text2).when(phase.open, (e) => e.opacity(0.6)))));
  return h_flex().id("notch-barrow").h(N.BAR_H).w_full().items_center().justify_center()
    .on_hover((h, _cx) => {
      if (h) self.zone = "bar";
      else if (self.zone === "bar") self.zone = null;
    })
    .when(!phase.questionUp, (el) => el.on_click((_e, cx) => {
      if (layout === "float") {
        self.floatOpen = !self.floatOpen;
        try {
          setShared(FLOAT_OPEN_KEY, self.floatOpen);
        } catch {
          // só nesta sessão
        }
      } else if (layout === "symbol") toggleExpanded(self, phase.open);
      else toggleKeep(self);
      release();
      cx.notify();
    }))
    .child(inner);
}

function toggleExpanded(self, open) {
  if (open) {
    self.expanded = false;
    self.forced = false;
    if (self.keepOpen) toggleKeep(self);
  } else self.expanded = true;
}

/** O corpo por dentro: a barra, a fileira e o painel, cada um centrado na largura final dele. */
function innerColumn(ctx) {
  const { self, c, nt, st, snap, now, layout, box, phase, row, showPanel, toast } = ctx;
  const col = v_flex().absolute().top(0).left(0).right(0).child(barRow(ctx));
  if (row) {
    const width = row.kind === "card" || row.kind === "attn" ? box.rowW : Math.max(box.width, N.TOAST_MIN_W);
    const height = phase.row ? box.rowH : Math.max(1, self.sizes[row.kind] ?? N.GUESS[row.kind] ?? 40);
    const el = rowView(self, c, nt, row, { width, height, snap, now });
    if (el) col.child(h_flex().w_full().justify_center().child(el));
  }
  if (showPanel && !row) {
    const height = phase.open ? box.panelH : Math.max(120, self.sizes.panel ?? N.GUESS.panel);
    col.child(h_flex().w_full().justify_center().child(panelView(self, c, nt, st, snap, now, layout, { width: box.panelW, height })));
  }
  if (phase.floatToast && toast) col.child(floatToast(self, c, toast));
  return col;
}

/** Barra no topo, só o símbolo e flutuante: o corpo centrado no alto da janela. */
function topView(ctx) {
  const { self, c, layout, F, r, sp, box, phase } = ctx;
  const float = layout === "float";
  const hot = (h, cx) => onHot(self, h, cx);
  const move = (e) => onMove(self, e);
  const inner = innerColumn(ctx);
  if (float) {
    const body = div().id("notch-group").relative().flex_none().w(box.width).h(box.body).spring("width", ctx.sp).spring("height", ctx.sp)
      .bg(c.body).rounded(phase.open || phase.row ? 20 : 18).border_1().border_color(c.line2).overflow_hidden().text_color(c.text).text_size(12.5)
      .on_hover(hot).on_mouse_move(move)
      .child(inner);
    return h_flex().id("terminus-notch-root").size_full().justify_center().items_start().child(body);
  }
  const body = div().id("notch-body").absolute().top(0).bottom(0).left(F).right(F).bg(c.body).rounded_bl(r).rounded_br(r).overflow_hidden()
    .text_color(c.text).text_size(12.5)
    .on_hover(hot).on_mouse_move(move)
    .child(inner)
    // o fio claro de 1 px embaixo do corpo (o `inset 0 -1px 0` do Electron): a borda não some sobre fundo escuro
    .child(div().absolute().bottom(0).left(0).right(0).h(1).bg(alpha(c.ink, c.dark ? 0.055 : 0.06)));
  const shadow = div().id("notch-shadow").absolute().top(0).bottom(0).left(F).right(F).rounded_bl(r).rounded_br(r).shadow_xl()
    .opacity(box.shadow ? 1 : 0).transition("opacity", { duration: box.shadow ? 260 : 200, easing: "ease-out" });
  const group = div().id("notch-group").relative().flex_none().w(box.width + 2 * F).h(box.body).spring("width", sp).spring("height", sp)
    .child(shadow)
    .child(fillet(c.body, "tl", F).top(0).left(0))
    .child(fillet(c.body, "tr", F).top(0).right(0))
    .child(body);
  return h_flex().id("terminus-notch-root").size_full().justify_center().items_start().child(group);
}

/** Na lateral (borda direita): a aba em repouso; aberta, a coluna com o alto, a fileira ou o painel. */
function sideView(ctx) {
  const { self, c, nt, st, snap, now, F, r, sp, box, phase, row, showPanel, ringEl } = ctx;
  const hot = (h, cx) => onHot(self, h, cx);
  const inner = v_flex().absolute().top(0).right(0).w(phase.resting ? N.TAB_REST.w : N.SIDE_W);
  if (phase.resting) inner.child(div().id("notch-tab").w(N.TAB_REST.w).h(N.TAB_REST.h).child(sideTab(c, snap, ringEl)));
  else {
    inner.child(div().id("notch-side-head").h(N.SIDE_HEAD_H).w(N.SIDE_W).flex_none()
      .on_hover((h, _cx) => {
        if (h) self.zone = "bar";
        else if (self.zone === "bar") self.zone = null;
      })
      .when(!phase.questionUp, (el) => el.on_click((_e, cx) => {
        toggleKeep(self);
        release();
        cx.notify();
      }))
      .child(sideHead(c, snap, ringEl, { hidden: ctx.hidden, onShowPending: ctx.showPending })));
    if (row) {
      const height = phase.row ? box.rowH : Math.max(1, self.sizes[row.kind] ?? N.GUESS[row.kind] ?? 40);
      const el = rowView(self, c, nt, row, { width: N.SIDE_W, height, snap, now });
      if (el) inner.child(el);
    } else if (showPanel) {
      const height = phase.open ? box.panelH : Math.max(120, self.sizes.panel ?? N.GUESS.panel);
      inner.child(panelView(self, c, nt, st, snap, now, "side", { width: N.SIDE_W, height }));
    }
  }
  const body = div().id("notch-body").absolute().top(F).bottom(F).left(0).right(0).bg(c.body).rounded_tl(r).rounded_bl(r).overflow_hidden()
    .text_color(c.text).text_size(12.5)
    .on_hover(hot).on_mouse_move((e) => onMove(self, e))
    .child(inner);
  const group = div().id("notch-group").relative().flex_none().w(box.width).h(box.body + 2 * F).spring("width", sp).spring("height", sp)
    .child(fillet(c.body, "rt", F).top(0).right(0))
    .child(fillet(c.body, "rb", F).bottom(0).right(0))
    .child(body);
  return h_flex().id("terminus-notch-root").size_full().justify_end().items_center().child(group);
}

/** O botão "Notch" no cabeçalho do painel da janela: liga e desliga. Null onde não há notch. */
export function notchButton(t) {
  let st = null;
  try {
    st = notch();
  } catch {
    st = null;
  }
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
