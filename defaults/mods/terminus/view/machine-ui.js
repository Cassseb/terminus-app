// Terminus · as peças de desenho da máquina (pacote S1): a barra que anda até o valor novo, o cartão
// de um recurso e o ícone. O movimento é o NATIVO do gpui-kit (`transition` em width/opacity): o script só diz o
// valor novo; nada anima por timer. Usadas por view/machine-card.js (o painel) e view/machine-screen.js (a aba).
import { div, svg } from "gpui-kit";
import { ink, alpha } from "./triggers-ui.js";

export const ICON = {
  cpu: "mods/terminus/icons/cpu.svg",
  open: "mods/terminus/icons/external.svg",
  refresh: "mods/terminus/icons/refresh.svg",
  alert: "mods/terminus/icons/alert.svg",
  check: "mods/workspace-chrome/check.svg",
  x: "mods/workspace-chrome/x.svg",
  down: "mods/workspace-chrome/chevron-down.svg",
  up: "mods/terminus/icons/chevron-up.svg",
};

/** A barra corre até o valor novo (o `transition: width 0.3–0.4s` do Electron). */
export const FILL = { duration: 380, easing: "ease-out" };

/** A largura medida de cada barra (px). Quando chega, a tela se pinta de novo e a barra corre do zero ao valor. */
const widths = new Map();
export const forgetMeters = () => widths.clear();

/**
 * A barra fina de um recurso: a trilha e o preenchimento, na cor do nível. `id` estável; `width` (px) quando a
 * tela já a sabe (a aba calcula a das células); sem ela, a barra mede a própria trilha e só então preenche.
 */
export function meter(t, id, pct, color, { height = 4, width = null } = {}) {
  const w = width ?? widths.get(id) ?? null;
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  const fill = w == null ? 0 : Math.round((Math.max(p, p > 0 ? 3 : 0) / 100) * w * 10) / 10;
  const el = div().id(id).relative().w_full().h(height).flex_none().rounded_full().bg(ink(t, 0.08)).overflow_hidden()
    .child(div().id(`${id}-fill`).absolute().left(0).top(0).h(height).w(fill).rounded_full().bg(color).transition("width", FILL));
  if (width != null) return el;
  return el.on_size_change((size, cx) => {
    const old = widths.get(id);
    if (old != null && Math.abs(old - size.width) < 0.5) return;
    widths.delete(id); // reinsere no fim: as mais antigas saem primeiro
    widths.set(id, size.width);
    if (widths.size > 200) widths.delete(widths.keys().next().value);
    cx.notify();
  });
}

/** O ícone (herda a cor do texto). */
export const icon = (path, size = 12) => svg(path).size(size).flex_none();

/** A cor do nível sobre um fundo translúcido (a pílula de status). */
export const tinted = (color, a = 0.15) => alpha(color, a);
