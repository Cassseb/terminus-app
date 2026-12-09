// A conta do medidor de ritmo, sem desenho (gauge.js desenha). Fica à parte, sem import de
// gpui, para o Node testar (terminus-tests/limits.test.mjs). É a mesma conta do RateRow do
// Panel.tsx do Terminus em Electron.
import { rateUnit } from "../lib/format.js";

/** Largura do medidor em px (a do Electron). */
export const GAUGE_W = 60;

/**
 * O que o medidor mostra de um limite.
 * O ritmo de agora (ou a média, cedo na janela) contra o que cabe até o reset sem esgotar:
 *   razão = ritmo / cabe;  o ponto anda de 0 a 2 razões (a metade esquerda é "cabe", a direita
 *   é "passa", a divisa no meio é razão 1). O traço fino é a média da janela, quando o ponto
 *   já é o ritmo de agora. `w.burst` (o pico da semana) vem do retrato.
 * @param {{ burst?: { rate: number, spanMs: number } | null }} w
 * @param {ReturnType<import("../lib/pace.js").effectivePace>} pc
 */
export function gaugeModel(w, pc) {
  if (!pc) return null;
  const recent = pc.basis === "recent";
  // cabe = 0 só com o limite já cheio (que nem chega aqui): conta como "passou"
  const toRatio = (r) => (r == null ? null : pc.needed > 0 ? r / pc.needed : Infinity);
  const ratio = toRatio(pc.rate);
  const avgRatio = recent ? toRatio(pc.avgRate) : null;
  // 0..1 na faixa de 0 a 2 razões; passar do dobro encosta na ponta
  const frac = (r) => (r == null ? null : Math.min(r, 2) / 2);
  const burst = w?.burst && w.burst.rate > 0 ? { rate: w.burst.rate, spanMs: w.burst.spanMs } : null;
  return {
    unit: rateUnit(pc.durMs),
    recent,
    rate: pc.rate, // null: cedo demais na janela para medir
    needed: pc.needed,
    avgRate: recent ? pc.avgRate : null, // a média só vira linha própria quando o ritmo é o de agora
    spanMs: recent ? pc.recentSpanMs : null,
    ratio,
    avgRatio,
    dot: frac(ratio),
    tick: frac(avgRatio),
    over: ratio != null && ratio > 1,
    burst,
  };
}
