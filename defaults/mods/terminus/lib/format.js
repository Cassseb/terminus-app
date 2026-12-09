// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/format.mjs), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
// Formatação compartilhada entre o processo principal e a tela. As regras de
// texto e de faixa espelham ~/.claude/statusline.js, para o notch e a
// statusline nunca dizerem a mesma coisa de dois jeitos.

/** @param {number | null | undefined} n */
export function fmtTok(n) {
  if (n == null || Number.isNaN(n)) return '—';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'k';
  return String(n);
}

/**
 * Contagem regressiva até o reset: "3d 11h", "2h 05min", "54min", "<1min".
 * @param {number | null | undefined} resetsAt epoch em ms
 * @param {number} now epoch em ms
 * @returns {{ text: string, warn: boolean } | null}
 */
export function fmtReset(resetsAt, now) {
  if (!resetsAt) return null;
  const diff = Math.floor((resetsAt - now) / 1000);
  if (diff <= 0) return { text: 'agora', warn: true };
  if (diff < 60) return { text: '<1min', warn: true };
  const totalMin = Math.floor(diff / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h >= 24) return { text: `${Math.floor(h / 24)}d ${String(h % 24).padStart(2, '0')}h`, warn: false };
  if (h <= 0) return { text: `${m}min`, warn: false };
  return { text: `${h}h ${String(m).padStart(2, '0')}min`, warn: false };
}

/**
 * O ritmo em pontos do limite por hora (janela de 5 h) ou por dia (semana):
 * "17%/h", "5,1%/dia", "<0,1%/dia". Abaixo de 10, uma casa decimal.
 * @param {number | null | undefined} perMs pontos percentuais por ms
 * @param {'h' | 'dia'} unit
 */
export function fmtRate(perMs, unit) {
  if (perMs == null || !Number.isFinite(perMs) || perMs < 0) return '—';
  const v = perMs * (unit === 'dia' ? 86_400_000 : 3_600_000);
  if (v === 0) return `0%/${unit}`;
  if (v < 0.05) return `<0,1%/${unit}`;
  return `${v >= 9.95 ? Math.round(v) : v.toFixed(1).replace('.', ',')}%/${unit}`;
}

/** Por hora nas janelas curtas, por dia nas de vários dias. @param {number} durMs */
export function rateUnit(durMs) {
  return durMs >= 2 * 86_400_000 ? 'dia' : 'h';
}

/** @param {number} ms */
export function clock(ms) {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/**
 * Quando o reset acontece, em hora local: "14:30", "qui 00:00" ou "27/09 00:00".
 * @param {number} resetsAt
 * @param {number} now
 */
export function fmtResetAt(resetsAt, now) {
  const d = new Date(resetsAt);
  const n = new Date(now);
  const sameDay = d.toDateString() === n.toDateString();
  if (sameDay) return clock(resetsAt);
  if (resetsAt - now < 7 * 24 * 3600 * 1000) return `${WEEKDAYS[d.getDay()]} ${clock(resetsAt)}`;
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${clock(resetsAt)}`;
}

/**
 * Para frases: "às 16:10", "qui às 00:00", "27/09 às 00:00".
 * @param {number} at
 * @param {number} now
 */
export function fmtWhen(at, now) {
  const d = new Date(at);
  if (d.toDateString() === new Date(now).toDateString()) return `às ${clock(at)}`;
  if (at - now < 7 * 24 * 3600 * 1000) return `${WEEKDAYS[d.getDay()]} às ${clock(at)}`;
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} às ${clock(at)}`;
}

/**
 * @param {number | null | undefined} ms
 * @param {number} now
 */
export function fmtAgo(ms, now) {
  if (!ms) return '';
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 45) return 'agora';
  const min = Math.round(s / 60);
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}

/** @param {number | null | undefined} ms */
export function fmtDuration(ms) {
  if (!ms || ms < 0) return '—';
  const totalMin = Math.floor(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h >= 24) return `${Math.floor(h / 24)}d ${String(h % 24).padStart(2, '0')}h`;
  if (h <= 0) return `${m}min`;
  return `${h}h ${String(m).padStart(2, '0')}min`;
}

/** @param {number | null | undefined} usd */
export function fmtUsd(usd) {
  if (usd == null || Number.isNaN(usd)) return '—';
  return usd >= 100 ? `$${usd.toFixed(0)}` : `$${usd.toFixed(2)}`;
}

/**
 * Faixa de uma janela de limite, com os cortes da statusline (60% e 85%).
 * @param {number | null | undefined} pct 0–100
 * @returns {'low' | 'mid' | 'high'}
 */
export function rateTier(pct) {
  const p = Math.max(0, Math.min(100, pct || 0));
  if (p >= 85) return 'high';
  if (p >= 60) return 'mid';
  return 'low';
}

/**
 * Faixa do contexto, com os cortes da statusline (50% e 80%).
 * @param {number | null | undefined} pct 0–100
 * @returns {'low' | 'mid' | 'high' | 'none'}
 */
export function ctxTier(pct) {
  if (pct == null) return 'none';
  if (pct < 50) return 'low';
  if (pct < 80) return 'mid';
  return 'high';
}

/**
 * "Opus 5.5 (1M context)" → { name: "Opus 5.5", tag: "1M" }. O rótulo longo
 * não cabe na barra; o tamanho do contexto vira uma etiqueta ao lado.
 * @param {string | null | undefined} label
 */
export function splitModelLabel(label) {
  const s = String(label || 'Claude').trim();
  const m = s.match(/^(.*?)\s*\((\d+(?:\.\d+)?[kKmM])\s*context\)\s*$/);
  if (m) return { name: m[1], tag: m[2].toUpperCase() };
  return { name: s, tag: null };
}
