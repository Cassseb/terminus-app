// Terminus · o seletor do cabeçalho do painel (pacote S7): Tudo / Só os limites / Só as sessões (o `ViewSwitch` do
// Panel.tsx do Electron: três ícones de 12 px num cartucho de 26 × 23, o escolhido com o fundo aceso) e o botão que
// abre os Ajustes do gerenciador. É uma função pura `(t, view, ações)` → o elemento.
//
// Movimento (nativo do gpui-kit, sem timer): o realce corre por baixo dos ícones, com mola, de um para o outro
// (`spring` em `left`); só o valor muda no clique.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { T } from "../texts/look.js";
import { ink, stop, KNOB_SPRING } from "./triggers-ui.js";

const ICON = {
  full: "mods/terminus/icons/view-all.svg",
  limits: "mods/terminus/icons/view-limits.svg",
  sessions: "mods/terminus/icons/view-sessions.svg",
  settings: "mods/terminus/icons/sliders.svg",
};
/** A largura e a altura de cada botão, e o respiro do cartucho (o `.view-switch` do Electron: 26 × 23, vão e borda de 2). */
export const CELL = { w: 26, h: 23, gap: 2, pad: 2 };
export const VIEW_ORDER = ["full", "limits", "sessions"];

/** A posição do realce de cada escolha (para o teste conferir que corre de uma para a outra). */
export const markLeft = (view) => CELL.pad + Math.max(0, VIEW_ORDER.indexOf(view)) * (CELL.w + CELL.gap);

/**
 * O cartucho dos três ícones.
 * @param {(view: 'full' | 'limits' | 'sessions', cx: any) => void} onPick
 */
export function viewSwitch(t, view, onPick) {
  const tips = { full: T.switch.full, limits: T.switch.limits, sessions: T.switch.sessions };
  return div().id("terminus-view-switch").relative().flex_none().p(CELL.pad).rounded(9).bg(ink(t, 0.03)).border_1().border_color(ink(t, 0.11))
    .child(div().id("terminus-view-mark").absolute().top(CELL.pad).left(markLeft(view)).w(CELL.w).h(CELL.h).rounded(7).bg(ink(t, 0.11))
      .spring("left", KNOB_SPRING))
    .child(h_flex().gap(CELL.gap).children(VIEW_ORDER.map((v) => {
      const on = v === view;
      return div().id(`terminus-view-${v}`).w(CELL.w).h(CELL.h).flex().items_center().justify_center().rounded(7)
        .text_color(on ? t.foreground : t.muted)
        .on_mouse_down("left", stop)
        .tooltip(tips[v])
        .when(!on, (e) => e.cursor_pointer().hover((s) => s.text_color(t.foreground).bg(ink(t, 0.05))).on_click((_e, cx) => onPick(v, cx)))
        .child(svg(ICON[v]).size(12));
    })));
}

/** O botão que abre a aba Ajustes do gerenciador (o ícone dos ajustes, 24 px; acende ao passar o ponteiro). */
export function settingsButton(t, onClick) {
  return div().id("terminus-open-settings").flex_none().size(24).rounded(8).flex().items_center().justify_center().text_color(t.muted)
    .cursor_pointer().on_mouse_down("left", stop)
    .hover((s) => s.bg(ink(t, 0.07)).text_color(t.foreground))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick(cx);
    })
    .tooltip(T.switch.settings)
    .child(svg(ICON.settings).size(12));
}
