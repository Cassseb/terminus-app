// O painel do Terminus: os limites de uso em cima e as sessões do Claude Code embaixo.
// O motor de dados (store.js) entrega o "retrato"; esta tela só o desenha.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, window, props } from "herdr";
// Para ver sem o motor (retrato de amostra): trocar "./store.js" por "./dev-store.js" na linha abaixo.
import { start } from "./store.js";
import { T } from "./texts.js";
import { limitsView, incidentBanner } from "./view/limits.js";
import { sessionsView, totalsLine } from "./view/sessions.js";

export default class Terminus extends View {
  init(_props, cx) {
    this.snap = null;
    start(cx, (snap, cx) => {
      this.snap = snap;
      cx.notify();
    });
    // Os tempos ("há 5 min", "reinicia em 2h") andam sozinhos: repinta de vez em quando.
    cx.timer.every(15000, (cx) => {
      if (this.snap && window()?.visible !== false) cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    const bare = props()?.bare === true;
    const snap = this.snap;
    const now = Date.now();
    const totals = snap ? totalsLine(snap) : null;
    const banner = snap ? incidentBanner(t, snap) : null;
    return v_flex().id("terminus").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, (el) => el.text_size(12.5))
        .when(!bare, (el) => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child(T.title))
        .when(Boolean(snap?.account), (el) => el.child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(snap.account)))
        .child(div().flex_1()))
      .child(snap
        ? v_flex().id("terminus-scroll").flex_1().min_h(0).overflow_y_scrollbar().py(6).gap(4)
          .when(Boolean(banner), (el) => el.child(div().px(8).pb(4).child(banner)))
          .child(limitsView(t, snap, now))
          .child(sessionsView(t, snap, now))
        : div().flex_1().p(14).text_size(12).text_color(t.dim).child(T.loading))
      .when(Boolean(totals), (el) => el.child(h_flex().flex_none().h(30).px(14).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5).text_color(t.muted)
        .child(div().flex_1().min_w(0).truncate().child(totals.text))
        .when(totals.add > 0 || totals.del > 0, (e) => e.child(div().text_color(t.ansi2).child(`+${totals.add}`)).child(div().text_color(t.ansi1).child(`−${totals.del}`)))));
  }
}
