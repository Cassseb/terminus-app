// Peças pequenas que as duas colunas dividem: cores por faixa, chips, o ponto de estado e as
// datas na língua da tela (as funções de lib/format.js são em português).
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { IS_EN } from "../texts.js";
import { fmtAgo, fmtResetAt, fmtWhen } from "../lib/format.js";

// rateTier e ctxTier dão low | mid | high (| none): verde, âmbar, vermelho.
export const tierColor = (t, tier) => (tier === "high" ? t.ansi1 : tier === "mid" ? t.ansi3 : tier === "low" ? t.ansi2 : t.dim);

// O mesmo chip do Files e do Changes (a contagem de arquivos).
export const chip = (text, color, t) =>
  div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(color ?? t.muted).flex_none().child(text);

// waiting precisa de você, busy trabalha, idle está parada.
export function stateDot(t, state) {
  const dot = div().size(8).rounded_full().flex_none();
  if (state === "waiting") return dot.bg(t.blocked);
  if (state === "busy") return dot.bg(t.working).loop("opacity", { from: 0.35, to: 1, period: 1200 });
  return dot.border(1.5).border_color(t.idle ?? t.dim);
}

export const stateColor = (t, state) => (state === "waiting" ? t.blocked : state === "busy" ? t.working : t.muted);

// A barra fina: a faixa, o preenchimento em %, e (opcional) a marca de quanto da janela já passou.
export function bar(t, pct, color, height, mark) {
  const p = Math.max(0, Math.min(100, pct ?? 0));
  const track = div().relative().w_full().h(height).rounded_full().bg(t.raised)
    .child(div().h_full().w(`${p}%`).rounded_full().bg(color));
  if (mark != null) {
    track.child(div().absolute().top(-2).left(`${Math.max(0, Math.min(100, mark * 100))}%`).w(2).h(height + 4).rounded(1).bg(t.muted));
  }
  return track;
}

const DAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const hm = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const dm = (ms) => {
  const d = new Date(ms);
  return `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
};

/** "14:30", "qui 00:00", "27/09 00:00" (em inglês: "Thu 00:00", "09/27 00:00"). */
export function resetAt(at, now) {
  if (!IS_EN) return fmtResetAt(at, now);
  if (sameDay(at, now)) return hm(at);
  if (at - now < 7 * 86_400_000) return `${DAYS_EN[new Date(at).getDay()]} ${hm(at)}`;
  return `${dm(at)} ${hm(at)}`;
}

/** Para frases: "às 16:10", "qui às 00:00" ("at 16:10", "Thu at 00:00"). */
export function when(at, now) {
  if (!IS_EN) return fmtWhen(at, now);
  if (sameDay(at, now)) return `at ${hm(at)}`;
  if (at - now < 7 * 86_400_000) return `${DAYS_EN[new Date(at).getDay()]} at ${hm(at)}`;
  return `${dm(at)} at ${hm(at)}`;
}

/** "há 5 min", "há 2 h" ("5 min ago"); "" sem data; "agora". */
export function ago(ms, now) {
  if (!ms) return "";
  if (!IS_EN) return fmtAgo(ms, now);
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 45) return "now";
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`;
}

/** Só o tempo, sem o "há": "5 min", "2 h". */
export const span = (ms, now) => ago(ms, now).replace(/^há /, "").replace(/ ago$/, "");

/** Texto do número com vírgula decimal em português. */
export const dec = (n, digits = 1) => {
  const s = n.toFixed(digits);
  return IS_EN ? s : s.replace(".", ",");
};

export const section = (t, label, right) =>
  h_flex().items_center().gap(8).px(4).h(26).flex_none().text_size(11.5).text_color(t.muted)
    .child(div().font_medium().child(label))
    .child(div().flex_1())
    .when(Boolean(right), (el) => el.child(right));
