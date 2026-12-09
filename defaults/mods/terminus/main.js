// O painel do Terminus: os limites de uso em cima e as sessões do Claude Code embaixo.
// O motor de dados (store.js) entrega o "retrato"; esta tela só o desenha.
// É também o roteador das cópias do mod, por props().surface: "panel" (este painel, o padrão),
// "manager" (a janela do gerenciador, manager.js) e "notch" (a janela por cima de todos os programas,
// view/notch.js; src/terminus_notch.rs a abre com props { notch: true }).
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, window, props, nextCommand } from "herdr";
import { surfaceOf } from "./service.js";
import { managerSurface } from "./manager.js";
// Para ver sem o motor (retrato de amostra): trocar "./store.js" por "./dev-store.js" na linha abaixo.
import { start, connect } from "./store.js";
import { T } from "./texts.js";
import { limitsView, incidentBanner } from "./view/limits.js";
import { sessionsView, totalsLine } from "./view/sessions.js";
import { notchSurface, notchButton } from "./view/notch.js";

// Quanto tempo o aviso do rascunho fica à vista.
const NOTICE_MS = 30_000;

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
    this.actions = { answer: (id, answer) => engine.answer(id, answer, cx) };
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
    const snap = this.snap;
    const now = Date.now();
    const totals = snap ? totalsLine(snap) : null;
    const banner = snap ? incidentBanner(t, snap) : null;
    const notice = this.notice ? noticeText(this.notice, snap) : null;
    const notchToggle = notchButton(t);
    return v_flex().id("terminus").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, (el) => el.text_size(12.5))
        .when(!bare, (el) => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child(T.title))
        .when(Boolean(snap?.account), (el) => el.child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(snap.account)))
        .child(div().flex_1())
        .when(Boolean(notchToggle), (el) => el.child(notchToggle)))
      .child(snap
        ? v_flex().id("terminus-scroll").flex_1().min_h(0).overflow_y_scrollbar().py(6).gap(4)
          .when(Boolean(banner), (el) => el.child(div().px(8).pb(4).child(banner)))
          .when(Boolean(notice), (el) => el.child(div().mx(8).mb(4).px(10).py(6).rounded(6).border_1().border_color(t.blocked).text_size(12).child(notice)))
          .child(limitsView(t, snap, now))
          .child(sessionsView(t, snap, now, this.actions))
        : div().flex_1().p(14).text_size(12).text_color(t.dim).child(T.loading))
      .when(Boolean(totals), (el) => el.child(h_flex().flex_none().h(30).px(14).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5).text_color(t.muted)
        .child(div().flex_1().min_w(0).truncate().child(totals.text))
        .when(totals.add > 0 || totals.del > 0, (e) => e.child(div().text_color(t.ansi2).child(`+${totals.add}`)).child(div().text_color(t.ansi1).child(`−${totals.del}`)))));
  }

  // A cópia saiu (a janela fechou, o painel saiu do layout): o serviço passa o trabalho a outra na hora.
  async close() {
    (this.screen?.leave ?? this.leave)?.();
  }
}

// O aviso do rascunho que o Terminus guardou para responder e não conseguiu devolver igual.
function noticeText(n, snap) {
  const name = snap?.sessions?.find((s) => s.id === n.sessionId)?.name ?? "";
  if (n.kind === "answer") return T.notice.answerFailed(name, n.error);
  if (n.kind !== "draft") return null;
  return n.stashed ? T.notice.draftStashed(name) : T.notice.draftLost(name);
}
