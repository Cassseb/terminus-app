// O medidor de ritmo de um limite, como o do Terminus em Electron (RateRow do Panel.tsx): o ritmo
// de agora contra o que cabe até o reset sem esgotar, e embaixo a média da janela e o pico.
// A conta está em gauge-calc.js (testada no Node); aqui só o desenho.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { T } from "../texts.js";
import { fmtRate, spanText, spanShort, perHour } from "../fmt.js";
import { GAUGE_W, gaugeModel } from "./gauge-calc.js";

// 30% de opacidade em hex: a faixa fica discreta, só o ponto chama a atenção
const FAINT = "4d";

// A faixa: verde até o que cabe (a metade esquerda), âmbar daí até o dobro, a divisa no meio.
// O ponto é o ritmo (ou a média, cedo na janela); o traço fino é a média quando o ponto é o de agora.
// Tudo em px: a largura é fixa, então não precisa de porcentagem nem de margem negativa.
function track(t, m) {
  const px = (frac) => frac * GAUGE_W;
  const el = h_flex().relative().w(GAUGE_W).h(3).flex_none().rounded(2)
    .when(m.dot == null, (e) => e.opacity(0.35))
    .child(div().h_full().w(GAUGE_W / 2).bg(t.ansi2 + FAINT))
    .child(div().h_full().w(GAUGE_W / 2).bg(t.ansi3 + FAINT))
    .child(div().absolute().top(-2).left(GAUGE_W / 2 - 0.5).w(1).h(7).bg(t.muted).opacity(0.5));
  if (m.tick != null) el.child(div().absolute().top(-3).left(px(m.tick) - 0.75).w(1.5).h(9).rounded(1).bg(t.muted).opacity(0.75));
  if (m.dot != null) el.child(div().absolute().top(-2).left(px(m.dot) - 3.5).size(7).rounded_full().bg(m.over ? t.ansi3 : t.ansi2));
  return el;
}

/**
 * A linha do ritmo (agora, medidor, cabe até) e a de baixo (média e pico); null sem ritmo.
 * @param {ReturnType<import("../lib/pace.js").effectivePace>} pc
 */
export function rateBlock(t, w, pc) {
  const m = gaugeModel(w, pc);
  if (!m) return null;
  const need = fmtRate(m.needed, m.unit);
  const strong = (s, color) => div().text_color(color ?? t.foreground).font_medium().child(s);
  const row = h_flex().items_center().gap(9).text_size(10.5).text_color(t.dim).whitespace_nowrap()
    .child(h_flex().min_w(76).gap(4).flex_none()
      .child(m.rate == null
        ? div().child(T.rateEarly)
        : h_flex().gap(4).child(div().child(m.recent ? T.rateNow : T.rate)).child(strong(fmtRate(m.rate, m.unit)))))
    .child(track(t, m))
    .child(h_flex().flex_1().min_w(0).justify_end().gap(4)
      .child(div().child(m.over ? T.mustDrop : T.fits)).child(strong(need, m.over ? t.ansi3 : t.ansi2)));
  // embaixo: "média da janela X · agora = nos últimos N min · últimas 4 h: 4,5 pontos/h".
  // Cada parte inteira numa peça, para a quebra só cair entre elas
  const parts = [];
  if (m.avgRate != null) {
    parts.push(T.avgWindow(fmtRate(m.avgRate, m.unit)));
    parts.push(T.nowSpan(spanText(m.spanMs ?? 0)));
  }
  if (m.burst) parts.push(T.peak(spanShort(m.burst.spanMs), perHour(m.burst.rate)));
  if (!parts.length) return row;
  const sub = h_flex().flex_wrap().gap_x(4).text_size(10).text_color(t.dim);
  parts.forEach((p, i) => sub.child(div().whitespace_nowrap().child(i ? `· ${p}` : p)));
  return v_flex().gap(3).child(row).child(sub);
}
