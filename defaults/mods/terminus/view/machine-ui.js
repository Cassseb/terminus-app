// Terminus · as peças de desenho da máquina (pacote S1): a barra que anda até o valor novo, a linha da última meia
// hora e o ícone. O movimento é o NATIVO do gpui-kit (`transition` em width/opacity): o script só diz o valor novo;
// nada anima por timer. A linha é um traço só (o `PathBuilder` do gpui, como o <path> do SVG do Electron), refeito
// só quando os pontos mudam (a cada 30 s). Usadas por view/machine-card.js (o painel) e view/machine-screen.js (a aba).
import { div, svg, PathBuilder } from "gpui-kit";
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
 * `floor`: o mínimo em % (o que ocupa pouco aparece mesmo assim; o cartão do Electron usa 4% sempre, a aba 3% acima
 * de 0); `track`: a cor da trilha; `radius`: o raio (sem ele, a pílula).
 */
export function meter(t, id, pct, color, { height = 4, width = null, floor = null, track = null, radius = null } = {}) {
  const w = width ?? widths.get(id) ?? null;
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  const least = floor ?? (p > 0 ? 3 : 0);
  const fill = w == null ? 0 : Math.round((Math.max(p, least) / 100) * w * 10) / 10;
  const round = (e) => (radius == null ? e.rounded_full() : e.rounded(radius));
  const el = round(div().id(id).relative().w_full().h(height).flex_none()).bg(track ?? ink(t, 0.08)).overflow_hidden()
    .child(round(div().id(`${id}-fill`).absolute().left(0).top(0).h(height).w(fill)).bg(color).transition("width", FILL));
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

// ── A linha da última meia hora ──────────────────────────────────────────────────────────────────────
/** O traço de cada linha, guardado com os pontos de que saiu: o render pede a cada quadro, os pontos mudam a cada 30 s. */
const traces = new Map();

/**
 * Os pontos de uma linha de 0 a 100 numa caixa `w` × `h` (o `Spark` do Electron: x pela posição no histórico, y com
 * 1 px de folga em cima e embaixo; os vazios ficam de fora e a linha liga os vizinhos). `w` em px ou null: x em %
 * (a caixa que estica, a do gráfico da aba). Menos de dois pontos: null (não há linha).
 * @param {Array<number | null | undefined>} values
 * @returns {Array<[number | string, number]> | null}
 */
export function tracePoints(values, w, h, pad = 1) {
  const list = Array.isArray(values) ? values : [];
  const n = Math.max(list.length - 1, 1);
  const pts = [];
  list.forEach((v, i) => {
    if (v == null || !Number.isFinite(Number(v))) return;
    const x = w == null ? `${Math.round((i / n) * 10000) / 100}%` : Math.round((i / n) * w * 10) / 10;
    const y = Math.round((h - pad - (Math.min(100, Math.max(0, Number(v))) / 100) * (h - 2 * pad)) * 10) / 10;
    pts.push([x, y]);
  });
  return pts.length >= 2 ? pts : null;
}

/**
 * A linha: um elemento só, do tamanho da caixa (`w` null: a largura toda), com o traço na cor dada. `id` estável (o
 * traço guardado é dele); null sem linha.
 */
export function trace(id, values, w, h, color, { width = 1.4, pad = 1 } = {}) {
  const pts = tracePoints(values, w, h, pad);
  if (!pts) return null;
  const key = `${w}|${h}|${width}|${pts.map((p) => p.join(",")).join(" ")}`;
  let memo = traces.get(id);
  if (!memo || memo.key !== key) {
    let b = PathBuilder.stroke(width).move_to(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) b = b.line_to(pts[i][0], pts[i][1]);
    memo = { key, path: b.build() };
    traces.delete(id); // reinsere no fim: as mais antigas saem primeiro
    traces.set(id, memo);
    if (traces.size > 60) traces.delete(traces.keys().next().value);
  }
  const el = globalThis.window.paint_path(memo.path, color).h(h);
  return w == null ? el.w_full() : el.w(w);
}
