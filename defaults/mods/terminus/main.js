// O painel do Terminus, na ordem do Electron: o que pede você (as perguntas e o gatilho a confirmar), os limites,
// a máquina e as sessões, cada um no seu bloco. O layout principal nasce SEM ele (o dono, 09/12: a superfície é o
// notch); o botão "Terminus" da barra de abas o abre para quem quiser.
// O motor de dados (store.js) entrega o "retrato"; esta tela só o desenha.
// É também o roteador das cópias do mod, por props().surface: "panel" (este painel, o padrão),
// "manager" (a janela do gerenciador, manager.js) e "notch" (a janela por cima de todos os programas,
// view/notch.js; src/terminus_notch.rs a abre com props { notch: true }).
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, window, props, nextCommand, shared, setShared, run } from "herdr";
import { surfaceOf, currentService } from "./service.js";
import { managerSurface } from "./manager.js";
import { createLookStore, decorateSnap } from "./look.js";
import { viewSwitch, settingsButton } from "./view/view-switch.js";
import { panelMaestroBox, maestroPinned } from "./view/maestro-box.js";
// Para ver sem o motor (retrato de amostra): trocar "./store.js" por "./dev-store.js" na linha abaixo.
import { start, connect, openManager } from "./store.js";
import { T } from "./texts.js";
import { limitsView, machineView, incidentBanner } from "./view/limits.js";
import { attentionView, sessionsView, totalsLine } from "./view/sessions.js";
import { notchSurface, notchButton } from "./view/notch.js";

// Quanto tempo o aviso do rascunho fica à vista.
const NOTICE_MS = 30_000;

// Os ajustes do Terminus (look.js): o `terminus.look` do shared. O painel lê a cada quadro (o `setShared` de qualquer cópia
// o repinta) e o seletor do cabeçalho grava direto.
const lookStore = createLookStore({ shared, setShared });

export default class Terminus extends View {
  init(_props, cx) {
    // o gerenciador (uma janela) é outra tela; o painel e o notch seguem aqui
    if (surfaceOf(_props ?? props()) === "manager") return void (this.screen = managerSurface(cx, _props ?? props()));
    // o notch (a janela por cima de todos os programas) é outra página, sobre o mesmo serviço
    if (surfaceOf(_props ?? props()) === "notch") return void (this.screen = notchSurface(cx, _props ?? props(), { connect }));
    this.snap = null;
    this.notice = null;
    const engine = start(
      cx,
      // os avisos de "terminou" e "espera você" saem do serviço, uma vez só para todas as cópias
      (snap, cx) => {
        this.snap = snap;
        cx.notify();
      },
      (notice, cx) => {
        this.notice = { ...notice, at: Date.now() };
        cx.notify();
      },
    );
    this.leave = engine.leave;
    // O cartão responde por aqui; o cx do init dura (é o que espera entre as teclas).
    // O clique na linha leva ao terminal da sessão (o jump do Electron): a aba dela no app.
    this.actions = { answer: (id, answer) => engine.answer(id, answer, cx), go: (s) => goTerminal(s) };
    // "terminus.answer-N" (um atalho do keys.json, ou `terminus do`), "terminus.manager", "terminus.op {…}":
    // a mesma tecla chega a cada cópia à vista, e o serviço a atende uma vez só (store.js, service.js).
    cx.spawn(async (cx) => {
      for (;;) engine.command(String(await nextCommand()));
    });
    // Os tempos ("há 5 min", "reinicia em 2h") andam sozinhos: repinta de vez em quando.
    cx.timer.every(15000, (cx) => {
      if (this.notice && Date.now() - this.notice.at > NOTICE_MS) this.notice = null;
      if (this.snap && window()?.visible !== false) cx.notify();
    });
  }

  render(cx) {
    if (this.screen) return this.screen.render(cx);
    const t = theme();
    const bare = props()?.bare === true;
    const look = lookStore.get();
    // o retrato com as respostas prontas (view/card.js as lê de snap.quickReplies); sem mudança, o mesmo objeto
    const snap = this.snap ? decorate(this, this.snap, look) : null;
    const now = Date.now();
    const totals = snap ? totalsLine(snap) : null;
    const banner = snap ? incidentBanner(t, snap) : null;
    const notice = this.notice ? noticeText(this.notice, snap) : null;
    const notchToggle = notchButton(t);
    // com a caixa do Maestro em "só a resposta" (o dono a fixou), o painel esconde o resto, como o do Electron
    const pinned = Boolean(snap?.maestro) && maestroPinned("mb-panel");
    const showLimits = look.view !== "sessions" && !pinned;
    const showSessions = look.view !== "limits" && !pinned;
    // os blocos na ordem do Electron: o que pede você, os limites, a máquina, as sessões (o dono, 09/12)
    const attention = snap && !pinned ? attentionView(t, snap, now, this.actions) : null;
    const machine = snap && showLimits ? machineView(t, snap, now, { compact: true }) : null;
    return v_flex().id("terminus").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, (el) => el.text_size(12.5))
        .when(!bare, (el) => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child(T.title))
        // a conta fica no título dos limites (como no Electron); sem os limites à vista, aqui
        .when(Boolean(snap?.account) && !showLimits, (el) => el.child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(snap.account)))
        .child(div().flex_1())
        .when(Boolean(notchToggle), (el) => el.child(notchToggle)))
      .child(snap
        ? v_flex().id("terminus-scroll").flex_1().min_h(0).overflow_y_scrollbar().pt(10).pb(12).gap(16)
          .when(Boolean(banner), (el) => el.child(div().px(8).child(banner)))
          .when(Boolean(notice), (el) => el.child(div().mx(8).px(10).py(6).rounded(8).border_1().border_color(t.blocked).text_size(12).child(notice)))
          .when(Boolean(attention), (el) => el.child(attention))
          .when(showLimits, (el) => el.child(limitsView(t, snap, now, { compact: true })))
          .when(Boolean(machine), (el) => el.child(machine))
          .when(showSessions, (el) => el.child(sessionsView(t, snap, now, this.actions)))
          .when(Boolean(snap.maestro), (el) => el.child(div().px(8).pt(4).child(panelMaestroBox(t, snap, now))))
        : div().flex_1().p(14).text_size(12).text_color(t.dim).child(T.loading))
      .when(Boolean(snap), (el) => el.child(this.footer(t, look, totals)));
  }

  // O rodapé do Electron: à esquerda o seletor Tudo / Só os limites / Só as sessões, depois o total (só com Tudo; nos
  // outros dois o rodapé fica só com ícones e o total vai na dica) e, à direita, os ajustes. Uma linha só, sem altura sobrando.
  footer(t, look, totals) {
    const compact = look.view !== "full";
    return h_flex().id("terminus-foot").flex_none().h(36).px(10).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5).text_color(t.muted)
      .child(viewSwitch(t, look.view, (view) => lookStore.update((s) => ({ ...s, view }))))
      .child(div().id("terminus-totals").flex_1().min_w(0).truncate().when(Boolean(totals), (el) => el.tooltip(totals.text)).when(Boolean(totals) && !compact, (el) => el.child(totals.text)))
      .when(Boolean(totals) && !compact && (totals.add > 0 || totals.del > 0), (e) => e.child(div().flex_none().text_color(t.ansi2).child(`+${totals.add}`)).child(div().flex_none().text_color(t.ansi1).child(`−${totals.del}`)))
      .child(settingsButton(t, () => openManager("settings")));
  }

  // A cópia saiu (a janela fechou, o painel saiu do layout): o serviço passa o trabalho a outra na hora.
  async close() {
    (this.screen?.leave ?? this.leave)?.();
  }
}

// Leva ao terminal da sessão: a aba onde ela roda (term.js acha pelo pid e pela pasta); sem aba, nada.
function goTerminal(s) {
  try {
    const address = currentService()?.io?.term?.terminalOf(s) ?? null;
    if (address) run("pane.focus", { terminal: address });
  } catch (e) {
    console.log(`terminus: ir ao terminal de ${s?.id}: ${e?.message ?? e}`);
  }
}

// O retrato decorado com as respostas prontas, guardado enquanto o retrato e a lista forem os mesmos.
function decorate(self, snap, look) {
  const memo = self.decorated;
  if (memo && memo.snap === snap && memo.list === look.quickReplies.join("\u0000")) return memo.out;
  const out = decorateSnap(snap, look);
  self.decorated = { snap, list: look.quickReplies.join("\u0000"), out };
  return out;
}

// O aviso do rascunho que o Terminus guardou para responder e não conseguiu devolver igual.
function noticeText(n, snap) {
  const name = snap?.sessions?.find((s) => s.id === n.sessionId)?.name ?? "";
  if (n.kind === "answer") return T.notice.answerFailed(name, n.error);
  if (n.kind !== "draft") return null;
  return n.stashed ? T.notice.draftStashed(name) : T.notice.draftLost(name);
}
