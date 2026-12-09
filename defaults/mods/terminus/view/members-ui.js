// Terminus · as peças de desenho do pacote G5 (o formulário de membro novo, os pedidos do líder e o "Levar ao líder"):
// os tons e os botões do Terminus em Electron (styles.css e manager.css: `.pbtn`, `.lreq-btn`, `.gd-tabs`), com as
// cores do theme() — o ouro e o âmbar são o `ansi3` do tema, o violeta o `ansi5`, o vermelho o `ansi1`, e a "tinta"
// (o rgba(var(--ink), a) dele) é o `foreground` com transparência.
//
// O movimento é o nativo do gpui-kit (`.transition` em opacity, height, left): roda no GPUI, sem timer e sem render
// a mais; cada elemento que anima tem id estável e o valor explícito. O que o CSS dele anima e o GPUI não (a cor do
// fundo no hover, o `scale(0.97)` do clique) muda na hora.
//
// E o caminho dos pedidos: `requestOf(actions)` (as ações da tela, ou o serviço único) e `sendFrom` (um pedido em
// andamento, com o resultado no estado da peça).
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { currentService } from "../service.js";
import { T } from "../texts/members.js";

/** As durações (as do CSS do Electron: 0.15 s nos botões; um pouco mais no que abre e fecha). */
export const FADE = { duration: 150, easing: "ease-out" };
export const SLIDE = { duration: 180, easing: "ease-out" };

const hex2 = (a) => Math.max(0, Math.min(255, Math.round(a * 255))).toString(16).padStart(2, "0");
/** A cor `#rrggbb` com a transparência `a` (0..1). */
export const alpha = (c, a) => `${String(c ?? "#808080").slice(0, 7)}${hex2(a)}`;
/** A "tinta" do Electron: o texto do tema a `a` de opacidade (fundos e linhas). */
export const ink = (t, a) => alpha(t.foreground, a);

/** Mistura `c` com `d` (o `color-mix` do CSS): `p` de `d`. Só `#rrggbb`. */
export function mix(c, d, p) {
  const rgb = (x) => {
    const m = /^#?([0-9a-f]{6})/i.exec(String(x ?? ""));
    const n = m ? parseInt(m[1], 16) : 0x808080;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const a = rgb(c);
  const b = rgb(d);
  return `#${a.map((v, i) => hex2((v + (b[i] - v) * p) / 255)).join("")}`;
}

/** Os tons de cada peça, do tema. */
export const tones = (t) => ({
  text: t.foreground,
  text2: ink(t, 0.78),
  muted: t.muted,
  gold: t.ansi3,
  amber: t.ansi3,
  violet: t.ansi5,
  red: t.ansi1,
  green: t.ansi2,
  line: ink(t, 0.12),
});

/** O texto escuro sobre o ouro/âmbar (o `#1a1406` do Electron). */
const ON_GOLD = "#1a1406";

/**
 * Um botão do Electron: `kind` 'small' (o `.pbtn.small`), 'quiet' (o `.lreq-btn`), 'gold' (o `.lreq-btn.primary`) ou
 * 'primary' (o `.pbtn.primary`). Apagado (0.5) quando não pode, com a opacidade em transição; `minW` segura a
 * largura quando o rótulo troca ("Abrir" → "abrindo…").
 */
export function button(t, id, label, onClick, { kind = "small", disabled = false, tip = null, minW = 0 } = {}) {
  const c = tones(t);
  const big = kind === "primary";
  const gold = kind === "gold" || kind === "primary";
  const bg = gold ? c.gold : kind === "quiet" ? ink(t, 0.08) : ink(t, 0.04);
  const hover = gold ? mix(c.gold, "#ffffff", 0.15) : kind === "quiet" ? ink(t, 0.13) : ink(t, 0.08);
  let el = h_flex().id(id).h(big ? 28 : 24).px(big ? 12 : kind === "quiet" ? 11 : 10).rounded(big ? 9 : kind === "quiet" ? 8 : 7)
    .items_center().justify_center().flex_none().whitespace_nowrap()
    .text_size(big ? 12 : kind === "small" ? 11 : 11.5)
    .bg(bg)
    .text_color(gold ? ON_GOLD : kind === "small" ? c.text2 : c.text)
    .opacity(disabled ? 0.5 : 1).transition("opacity", FADE)
    .child(label);
  if (gold || kind === "quiet") el = el.font_semibold();
  if (kind === "small") el = el.border_1().border_color(c.line);
  if (minW) el = el.min_w(minW);
  if (disabled) return el;
  return el.cursor_pointer()
    .hover((e) => e.bg(hover).text_color(gold ? ON_GOLD : c.text))
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .on_click((_e, cx) => onClick(cx));
}

/** Um link de texto (o `.lreq-more`): mudo, e o texto ao passar. */
export function textLink(t, id, label, onClick, { enabled = true, size = 11, color = null } = {}) {
  const el = div().id(id).text_size(size).text_color(color ?? t.muted).opacity(enabled ? 1 : 0.5).transition("opacity", FADE).child(label);
  return enabled ? el.cursor_pointer().hover((e) => e.text_color(t.foreground)).on_click((_e, cx) => onClick(cx)) : el;
}

/**
 * Quantas linhas um texto ocupa numa largura (para a altura do que abre e fecha animar até o tamanho certo).
 * `charPx`: a largura média de uma letra no tamanho do texto.
 */
export function linesFor(text, width, charPx = 6.2) {
  const per = Math.max(12, Math.floor((Math.max(120, width) - 4) / charPx));
  return String(text ?? "").split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / per)), 0);
}

/** O `request` das ações; sem ele, o do serviço único (a tela é só desenho: o pedido roda na anfitriã). */
export function requestOf(actions) {
  if (typeof actions?.request === "function") return actions.request;
  return (op, payload) => {
    const svc = currentService();
    return svc ? svc.request(op, payload) : Promise.reject(new Error(T.notReady));
  };
}

/** Um pedido em andamento numa tela: roda, guarda o resultado no `st` e pinta de novo. */
export function sendFrom(cx, st, run, after = () => {}) {
  st.busy = true;
  st.err = null;
  cx.notify();
  cx.spawn(async (cx) => {
    let r;
    try {
      r = await run();
    } catch (e) {
      r = { error: String(e?.message ?? e) };
    }
    st.busy = false;
    if (!r?.ok) st.err = r?.error ?? T.failed;
    after(r);
    cx.notify();
  });
}
