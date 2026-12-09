// As datas, o tempo e o ritmo da tela dos limites na língua dela. lib/format.js (trazido do
// Terminus em Electron, sem mudar) só fala português: aqui cada função tem a versão em
// português (a dele, por trás) e a em inglês, e `IS_EN` escolhe. Sem import de gpui, para o
// Node testar as duas (terminus-tests/limits.test.mjs).
import { IS_EN } from "./texts.js";
import * as lib from "./lib/format.js";

export { rateUnit, rateTier } from "./lib/format.js";

const DAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEK_MS = 7 * 24 * 3600 * 1000;
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
// em inglês o mês vem antes: "09/27 00:00"
const monthDay = (ms) => {
  const d = new Date(ms);
  return `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
};

// ── português: o que o Electron mostra, direto da lib ────────────────────────────────────
const pt = {
  fmtReset: lib.fmtReset,
  fmtRate: lib.fmtRate,
  resetAt: lib.fmtResetAt,
  when: lib.fmtWhen,
  ago: lib.fmtAgo,
  // "nos últimos 25 min", "na última hora", "nas últimas 24 h" (a conta do Panel.tsx)
  spanText(ms) {
    const min = Math.round(ms / 60_000);
    if (min < 55) return `nos últimos ${min} min`;
    const h = Math.round(ms / 3_600_000);
    return h <= 1 ? "na última hora" : `nas últimas ${h} h`;
  },
  // o mesmo sem a preposição, para "últimas 4 h: 4,5 pontos/h"
  spanShort: (ms) => pt.spanText(ms).replace(/^n[ao]s? /, ""),
  // pontos por hora com no máximo uma casa, vírgula decimal
  perHour: (rate) => String(Math.round(rate * 3_600_000 * 10) / 10).replace(".", ","),
};

// ── inglês ───────────────────────────────────────────────────────────────────────────────
const en = {
  // "now" no lugar de "agora"; o resto ("2d 06h", "54min") já serve
  fmtReset(resetsAt, now) {
    const r = lib.fmtReset(resetsAt, now);
    return r && r.text === "agora" ? { ...r, text: "now" } : r;
  },
  // "17%/h", "5.1%/day", "<0.1%/day": uma casa abaixo de 10 (a lib diz "dia" e vírgula)
  fmtRate(perMs, unit) {
    if (perMs == null || !Number.isFinite(perMs) || perMs < 0) return "—";
    const v = perMs * (unit === "dia" ? 86_400_000 : 3_600_000);
    const u = unit === "dia" ? "day" : "h";
    if (v === 0) return `0%/${u}`;
    if (v < 0.05) return `<0.1%/${u}`;
    return `${v >= 9.95 ? Math.round(v) : v.toFixed(1)}%/${u}`;
  },
  // "14:30", "Thu 00:00", "09/27 00:00"
  resetAt(at, now) {
    if (sameDay(at, now)) return lib.clock(at);
    if (at - now < WEEK_MS) return `${DAYS_EN[new Date(at).getDay()]} ${lib.clock(at)}`;
    return `${monthDay(at)} ${lib.clock(at)}`;
  },
  // para frases: "at 16:10", "Thu at 00:00", "09/27 at 00:00"
  when(at, now) {
    if (sameDay(at, now)) return `at ${lib.clock(at)}`;
    if (at - now < WEEK_MS) return `${DAYS_EN[new Date(at).getDay()]} at ${lib.clock(at)}`;
    return `${monthDay(at)} at ${lib.clock(at)}`;
  },
  // "5 min ago", "2 h ago", "3 d ago"; "" sem data; "now"
  ago(ms, now) {
    if (!ms) return "";
    const s = Math.max(0, Math.floor((now - ms) / 1000));
    if (s < 45) return "now";
    const min = Math.round(s / 60);
    if (min < 60) return `${min} min ago`;
    const h = Math.floor(min / 60);
    return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`;
  },
  // "in the last 25 min", "in the last hour", "in the last 24 h"
  spanText(ms) {
    const min = Math.round(ms / 60_000);
    if (min < 55) return `in the last ${min} min`;
    const h = Math.round(ms / 3_600_000);
    return h <= 1 ? "in the last hour" : `in the last ${h} h`;
  },
  spanShort: (ms) => en.spanText(ms).replace(/^in the /, ""),
  perHour: (rate) => String(Math.round(rate * 3_600_000 * 10) / 10),
};

/** As duas versões, para o teste; a tela usa as funções abaixo (a língua certa). */
export const byLanguage = { pt, en };

const L = IS_EN ? en : pt;
export const fmtReset = L.fmtReset;
export const fmtRate = L.fmtRate;
export const resetAt = L.resetAt;
export const when = L.when;
export const ago = L.ago;
export const spanText = L.spanText;
export const spanShort = L.spanShort;
export const perHour = L.perHour;
