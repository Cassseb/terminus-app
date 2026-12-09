// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/share.mjs), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
// Fatia de cada sessão num limite, a partir do livro-razão de custo por fatia
// de 5 minutos (src/main/ledger.mjs). Puro: fica em shared/ para o snapshot.
import { externalUse } from './pace.js';

export const BUCKET_MS = 5 * 60 * 1000;

/**
 * Quanto do limite cada sessão gastou: a janela vai de (reset − duração) até o
 * reset; a fatia de cada sessão é o custo dela ali sobre o custo de todas as
 * sessões desta máquina ali. O que foi gasto FORA daqui (outro computador, o
 * app desktop, o site) não é das sessões daqui: com as leituras do limite ao
 * longo da janela (`samples`), o que subiu enquanto nenhuma sessão daqui
 * gastava sai da conta antes de repartir. Continua estimativa.
 * @param {Record<string, Record<string, number>>} buckets
 * @param {{ used: number, resetsAt: number | null }} w
 * @param {number} durationMs
 * @param {Array<[number, number]> | null} [samples] leituras [quando, % usado] desta janela
 * @returns {Map<string, number>} sessão → pontos percentuais do limite
 */
export function shareOfWindow(buckets, w, durationMs, samples = null) {
  const out = new Map();
  if (!w?.resetsAt || !(w.used > 0)) return out;
  const start = w.resetsAt - durationMs;
  let total = 0;
  const per = new Map();
  for (const [sid, b] of Object.entries(buckets)) {
    let c = 0;
    for (const [k, v] of Object.entries(b)) {
      const t = Number(k);
      if (t + BUCKET_MS > start && t < w.resetsAt) c += v;
    }
    if (c > 0) {
      per.set(sid, c);
      total += c;
    }
  }
  if (!(total > 0)) return out;
  const local = Math.max(0, w.used - externalUse(samples, (from, to) => localCostBetween(buckets, from, to)));
  for (const [sid, c] of per) out.set(sid, (local * c) / total);
  return out;
}

/** O custo das sessões daqui entre dois instantes (as fatias de 5 min que tocam o intervalo). */
export function localCostBetween(buckets, from, to) {
  let c = 0;
  for (const b of Object.values(buckets)) {
    for (const [k, v] of Object.entries(b)) {
      const t = Number(k);
      if (t < to && t + BUCKET_MS > from) c += v;
    }
  }
  return c;
}
