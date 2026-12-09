// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/pace.mjs), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
// Ritmo de consumo: compara o que já se gastou da janela com o quanto dela já
// passou, e projeta onde o uso chega no reset. Serve para responder "vou bater
// no limite antes de ele voltar?" — o número sozinho não diz isso. Dá também o
// ritmo em número: quanto se gasta (a média desde o começo da janela) e quanto
// cabe daqui até o reset sem esgotar.

export const WINDOW_MS = { five_hour: 5 * 3600e3, seven_day: 7 * 24 * 3600e3 };
// Cedo demais na janela a projeção é ruído: 3% de uso em 4 minutos "esgotaria"
// em duas horas.
const MIN_ELAPSED_MS = { five_hour: 15 * 60e3, seven_day: 12 * 3600e3 };

/**
 * A duração da janela. As semanais extras (por modelo, como "7d Fable")
 * também são de 7 dias; janela de duração desconhecida não tem ritmo.
 * @param {{ id: string, label?: string }} w
 */
export function windowMs(w) {
  if (WINDOW_MS[w.id]) return WINDOW_MS[w.id];
  if (/^weekly/.test(w.id) || /^7d\b/.test(w.label || '')) return WINDOW_MS.seven_day;
  return null;
}

/**
 * @param {{ id: string, label?: string, used: number, resetsAt: number | null, rolled?: boolean, since?: number | null }} w
 * @param {number} now
 * @returns {null | {
 *   elapsedFrac: number, expected: number, delta: number, projected: number,
 *   exhaustsAt: number | null, status: 'over' | 'ok',
 *   durMs: number, rate: number | null, needed: number
 * }} `rate` e `needed` em pontos percentuais por ms; `rate` é null cedo demais na janela
 */
export function pace(w, now) {
  const dur = windowMs(w);
  if (!dur || !w.resetsAt || w.rolled) return null;
  const remaining = w.resetsAt - now;
  if (remaining <= 0 || remaining > dur) return null;
  // Limite redefinido no meio da janela (`since`, 25/09: 93% → 1% com o mesmo
  // reset): o gasto recomeça dali, e a média desde o começo da janela diluiria
  // o 1% em quatro dias.
  const span = w.since && w.since > w.resetsAt - dur && w.since <= now ? w.resetsAt - w.since : dur;
  const elapsed = span - remaining;
  const elapsedFrac = elapsed / span;
  const expected = elapsedFrac * 100;
  // o que cabe por ms daqui até o reset sem esgotar
  const needed = Math.max(0, 100 - w.used) / remaining;
  const base = { elapsedFrac, expected, delta: w.used - expected, durMs: dur, needed };
  if (w.used >= 100) return { ...base, projected: w.used, exhaustsAt: now, status: 'over', rate: elapsed > 0 ? w.used / elapsed : null };
  const minElapsed = dur === WINDOW_MS.five_hour ? MIN_ELAPSED_MS.five_hour : MIN_ELAPSED_MS.seven_day;
  if (elapsed < minElapsed) return { ...base, projected: w.used, exhaustsAt: null, status: 'ok', rate: null };
  const rate = w.used / elapsed;
  const projected = w.used + rate * remaining;
  let exhaustsAt = null;
  if (rate > 0) {
    const t = now + (100 - w.used) / rate;
    if (t < w.resetsAt) exhaustsAt = t;
  }
  // Projeção linear a partir do zero: quem gastou mais do que o tempo passado
  // sempre projeta acima de 100%, então 'adiantado' e 'esgota' são o mesmo caso.
  return { ...base, projected, exhaustsAt, status: exhaustsAt ? 'over' : 'ok', rate };
}

// ── O ritmo de agora ─────────────────────────────────────────────────────
// A média desde o começo da janela esconde o que está acontecendo agora: um
// dia parado e uma manhã intensa dão a mesma média. O ritmo de agora é quanto
// o % do limite subiu na última hora (janela de 5 h) ou nas últimas 24 h
// (semana), pelas leituras que o notch guardou. O % é da CONTA: já inclui o
// uso por outro computador, pelo app desktop e pelo site — nada disso
// precisa aparecer para entrar na conta.
export const RECENT_MS = { five_hour: 60 * 60e3, seven_day: 24 * 3600e3 };
// A semana só tem ritmo de agora com um dia inteiro de leituras (23 h, a
// folga do espaçamento): o uso tem ciclo — trabalho pesado de dia, parado à
// noite —, e 3,6 h de pico esticadas para 24 h davam "108%/dia" e "acaba
// sábado" (25/09). Antes disso, vale a média da janela; o pico aparece à parte,
// em pontos por hora (burstRate), sem virar previsão.
const MIN_RECENT_MS = { five_hour: 15 * 60e3, seven_day: 23 * 3600e3 };
/** O pico das últimas horas (até 6 h, ao menos 30 min de leituras), só para mostrar. */
export const BURST_MS = { max: 6 * 3600e3, min: 30 * 60e3 };

/**
 * @param {Array<[number, number]>} samples leituras [quando, % usado] da janela, em ordem
 * @param {number} dur a duração da janela
 * @returns {{ rate: number, spanMs: number, at: number } | null} pontos percentuais por ms
 */
export function recentRate(samples, dur) {
  if (!Array.isArray(samples) || samples.length < 2) return null;
  const long = dur > WINDOW_MS.five_hour;
  const span = long ? RECENT_MS.seven_day : RECENT_MS.five_hour;
  const minSpan = long ? MIN_RECENT_MS.seven_day : MIN_RECENT_MS.five_hour;
  const [tLast, uLast] = samples[samples.length - 1];
  let from = samples[0];
  for (const s of samples) {
    if (s[0] <= tLast - span) from = s;
    else break;
  }
  const dt = tLast - from[0];
  if (dt < minSpan) return null;
  return { rate: Math.max(0, uLast - from[1]) / dt, spanMs: dt, at: tLast };
}

// Queda que conta como limite redefinido; um ou dois pontos é arredondamento entre as fontes.
export const DROP_POINTS = 3;

/**
 * Guarda uma leitura no histórico da janela: quando o número muda, ou a cada
 * 5 min parado (o "parado" também conta no ritmo). Janela nova (outro reset)
 * recomeça do zero; guarda umas 26 h, o que o ritmo da semana precisa. O % que
 * CAI na mesma janela é o limite redefinido (25/09, 93% → 1%, o mesmo reset):
 * as leituras de antes não dizem nada do ritmo daqui em diante, e o histórico
 * recomeça ali (`restartedAt`, que vira o `since` da janela).
 * @param {{ resetsAt: number, samples: Array<[number, number]>, restartedAt?: number } | undefined} h
 * @param {{ used: number, resetsAt: number }} w
 * @param {number} at
 * @returns {{ h: { resetsAt: number, samples: Array<[number, number]>, restartedAt?: number }, changed: boolean, dropped: number | null }}
 */
export function addSample(h, w, at) {
  const fresh = !h || Math.abs(h.resetsAt - w.resetsAt) >= 120_000;
  let cur = fresh ? { resetsAt: w.resetsAt, samples: [] } : h;
  let last = cur.samples[cur.samples.length - 1];
  if (last && at <= last[0]) return { h: cur, changed: fresh, dropped: null };
  let dropped = null;
  if (last && w.used <= last[1] - DROP_POINTS) {
    dropped = last[1];
    cur = { resetsAt: w.resetsAt, samples: [], restartedAt: at };
    last = undefined;
  }
  if (last && last[1] === w.used && at - last[0] < 5 * 60_000) return { h: cur, changed: fresh, dropped: null };
  const samples = [...cur.samples, [at, w.used]];
  const keepFrom = at - 26 * 3600_000;
  while (samples.length > 2 && (samples[0][0] < keepFrom || samples.length > 800)) samples.shift();
  return { h: { ...cur, samples }, changed: true, dropped };
}

/**
 * O ritmo que vale para decidir: o de agora quando há leituras bastante, a
 * média da janela quando não. `avgRate` é sempre a média; `basis` diz qual
 * entrou na projeção.
 * @param {{ id: string, label?: string, used: number, resetsAt: number | null, rolled?: boolean, recent?: { rate: number, spanMs: number } | null }} w
 * @param {number} now
 */
export function effectivePace(w, now) {
  const p = pace(w, now);
  if (!p) return null;
  const r = w.recent;
  if (!r || !(r.rate >= 0) || w.used >= 100) return { ...p, avgRate: p.rate, basis: 'average', recentSpanMs: null };
  const remaining = w.resetsAt - now;
  const projected = w.used + r.rate * remaining;
  let exhaustsAt = null;
  if (r.rate > 0) {
    const t = now + (100 - w.used) / r.rate;
    if (t < w.resetsAt) exhaustsAt = t;
  }
  return { ...p, avgRate: p.rate, rate: r.rate, recentSpanMs: r.spanMs, projected, exhaustsAt, status: exhaustsAt ? 'over' : 'ok', basis: 'recent' };
}

/**
 * Quanto do % usado veio de FORA desta máquina (outro computador, o app, o
 * site): a soma do que subiu entre leituras em que nenhuma sessão daqui gastou
 * nada. Serve para a fatia de cada sessão não levar o uso dos outros.
 * @param {Array<[number, number]>} samples
 * @param {(from: number, to: number) => number} localCost o custo das sessões daqui entre dois instantes
 */
export function externalUse(samples, localCost) {
  let ext = 0;
  if (!Array.isArray(samples)) return 0;
  for (let i = 1; i < samples.length; i++) {
    const [t0, u0] = samples[i - 1];
    const [t1, u1] = samples[i];
    const du = u1 - u0;
    if (du > 0 && !(localCost(t0, t1) > 0)) ext += du;
  }
  return ext;
}

/**
 * O pico recente: quanto o limite subiu nas últimas horas (até 6 h), por
 * milissegundo. Só para mostrar ("últimas 3,6 h: 4,5 pontos/h"); a previsão e
 * os avisos usam recentRate/effectivePace.
 * @param {Array<[number, number]>} samples
 */
export function burstRate(samples) {
  if (!Array.isArray(samples) || samples.length < 2) return null;
  const [tLast, uLast] = samples[samples.length - 1];
  const from = samples.find((x) => x[0] >= tLast - BURST_MS.max) ?? samples[0];
  const dt = tLast - from[0];
  if (dt < BURST_MS.min) return null;
  return { rate: Math.max(0, uLast - from[1]) / dt, spanMs: dt, at: tLast };
}
