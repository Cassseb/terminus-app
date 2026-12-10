// Peças pequenas que as vistas dividem (o painel da janela e o painel do notch): a paleta do Electron, as cores
// por faixa, os chips, o ponto de estado, o título de bloco, o nome da sessão e as datas na língua da tela (as
// funções de lib/format.js são em português).
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { IS_EN } from "../texts.js";
import { fmtAgo, fmtResetAt, fmtWhen, ctxTier } from "../lib/format.js";
import { rateTier } from "../fmt.js";
import { sessionTitle } from "./notch-calc.js";

/** O nome da sessão na tela (a conta é pura, em notch-calc.js, para os avisos usarem a mesma). */
export { sessionTitle };

// ── A paleta do Electron (styles.css), no escuro e no claro ────────────────────────────────────────
const MODES = { auto: "#ffba54", default: "#a8a8ba", plan: "#54cec2", acceptEdits: "#b692ff", bypassPermissions: "#ff6c6c", other: "#96b4e6" };
const DARK = {
  dark: true,
  body: "#000000", ink: "#ffffff", text: "#ededf2", text2: "#b9b9c8", muted: "#7d7d94", faint: "#55556a", bed: "#0b0b0e",
  dir: "#aaaad2", git: "#e6aa46", dirty: "#ff7d5f", tok: "#b9b9de", tokLabel: "#76769e", reset: "#8787a5",
  opus: "#cc8cff", sonnet: "#5acdff", haiku: "#69de8a", other: "#cdcdd2", thinking: "#a89ade", fast: "#ff8020",
  fiveLabel: "#69beff", weekLabel: "#ffb24c", lowBlue: "#4e9cff", lowGreen: "#40cc68", mid: "#ebba30", high: "#ec4848",
  amber: "#f6c040", green: "#54d680", violet: "#ba98ff", teal: "#7cd0bc", claude: "#d97757",
  effort: { low: "#9191a5", medium: "#60b0f4", high: "#ffa442", xhigh: "#ff7474", max: "#f258cc", ultracode: "#ca9cff" },
  modes: MODES, a: { raise: 0.028, line: 0.06, line2: 0.09 },
};
const LIGHT = {
  dark: false,
  body: "#f8f8fa", ink: "#141420", text: "#1c1c22", text2: "#3d3d4a", muted: "#6c6c7e", faint: "#9a9aad", bed: "#e8e8ee",
  dir: "#484880", git: "#a86800", dirty: "#d24828", tok: "#464670", tokLabel: "#70708e", reset: "#64647e",
  opus: "#8440ce", sonnet: "#007cc4", haiku: "#1a9246", other: "#50505c", thinking: "#6856ba", fast: "#d65c00",
  fiveLabel: "#1274d8", weekLabel: "#c47600", lowBlue: "#2276e2", lowGreen: "#1c9e48", mid: "#c48c00", high: "#d43030",
  amber: "#c48800", green: "#1c9e50", violet: "#764ee2", teal: "#148a76", claude: "#c2603e",
  effort: { low: "#6c6c80", medium: "#1274ce", high: "#c46a00", xhigh: "#cc3838", max: "#ba2492", ultracode: "#7442da" },
  modes: MODES, a: { raise: 0.035, line: 0.08, line2: 0.12 },
};

/** `#rrggbb` com transparência. */
export const alpha = (hex, a) => `${String(hex).slice(0, 7)}${Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, "0")}`;

function isDark(hex) {
  const m = /^#?([0-9a-f]{6})/i.exec(String(hex ?? ""));
  if (!m) return true;
  const n = parseInt(m[1], 16);
  return 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255) < 128;
}

/** As cores do notch: as do Electron, escuras ou claras conforme o fundo do tema do app. */
export function paletteFor(t) {
  const p = isDark(t?.background) ? DARK : LIGHT;
  return { ...p, raise: alpha(p.ink, p.a.raise), line: alpha(p.ink, p.a.line), line2: alpha(p.ink, p.a.line2), track: alpha(p.ink, 0.08), hover: alpha(p.ink, 0.08) };
}

/**
 * A paleta deste tema, guardada pelo fundo (o render pede a cada quadro; o objeto é o mesmo enquanto o fundo for).
 * Mais de uma: o painel desenha sobre o fundo do app e o notch sobre o dele.
 */
const palettes = new Map();
export function palette(t) {
  const key = String(t?.background ?? "");
  let p = palettes.get(key);
  if (!p) {
    if (palettes.size > 8) palettes.clear();
    palettes.set(key, (p = paletteFor(t)));
  }
  return p;
}

/** A cor do número de um limite (a escala da statusline): azul (5 h) ou verde (semana) até a metade, âmbar, vermelho. */
export function windowColor(c, kind, used) {
  const tier = rateTier(used);
  if (tier === "high") return c.high;
  if (tier === "mid") return c.mid;
  return kind === "five" ? c.lowBlue : c.lowGreen;
}

/** A cor do contexto usado: verde, âmbar, vermelho. */
export function ctxColor(c, pct) {
  const tier = ctxTier(pct);
  return tier === "high" ? c.high : tier === "mid" ? c.mid : tier === "low" ? c.lowGreen : c.muted;
}

/** A cor da família do modelo (o `.fam-*` do Electron). */
export const familyColor = (c, f) => (f === "opus" ? c.opus : f === "sonnet" ? c.sonnet : f === "haiku" ? c.haiku : c.other);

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

/** O anel de "trabalhando" (o `.sm-busy` do Electron: o aro apagado e o arco claro girando), o do app. */
const SPINNER = "mods/workspace-chrome/spinner.svg";

/**
 * O ponto de estado do Electron (`.state-mark`), numa caixa de 12 px para a linha não andar quando ele troca:
 * espera você — o âmbar respirando; trabalhando — o anel girando (0,96 s a volta, nativo); erro — o vermelho;
 * parada — o ponto apagado.
 */
export function stateMark(c, tone) {
  const box = div().w(12).h(16).flex_none().flex().items_center().justify_center();
  if (tone === "waiting") return box.child(div().size(8).rounded_full().bg(c.amber).loop("opacity", { from: 0.4, to: 1, period: 1500 }));
  if (tone === "busy") return box.child(svg(SPINNER).size(11).text_color(c.text).spin(960));
  if (tone === "error") return box.child(div().size(7).rounded_full().bg(c.high));
  return box.child(div().size(6).rounded_full().bg(c.faint));
}

/** O título de um bloco (o `.col-head` do Electron): pequeno, forte, apagado, em maiúsculas; à direita, o que vier. */
export function blockHead(c, label, right = null, id = null) {
  return h_flex().h(24).px(4).gap(8).items_center().flex_none()
    .when(Boolean(id), (el) => el.id(id))
    .child(div().flex_none().text_size(10.5).font_weight(650).text_color(c.muted).child(String(label).toLocaleUpperCase(IS_EN ? "en-US" : "pt-BR")))
    .child(div().flex_1().min_w(0))
    .when(Boolean(right), (el) => el.child(right));
}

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
