// Terminus · as peças de desenho dos gatilhos (pacote T1): os botões, as pílulas de escolha, o liga-desliga, o
// cartão de seção, o aparecer suave e o entrar/sair sem pulo — com as medidas do manager.css e do styles.css do
// Terminus em Electron (0.2.56) e as cores do theme(). O movimento é o nativo do gpui-kit (`transition`/`spring`):
// nada anima por timer; o que o script faz é só dizer o valor novo (no clique, ou quando a medida chega pelo
// `on_size_change`). Usadas por view/triggers-screen.js, view/trigger-card.js e view/queue.js.
//
// Correspondência das cores do Electron: o violeta da marca → `accent` (e `accent_foreground` sobre ele); o âmbar
// do que espera você → `blocked` (a cor do app para "precisa de você"); o âmbar de "já passou do limiar" → `ansi3`
// (o mesmo âmbar do G4); o vermelho de apagar e de erro → `ansi1`; o branco translúcido (rgba(--ink, a)) →
// `alpha(foreground, a)`.
//
// Cuidado do shell: `.child(x)` e `.children([...])` LANÇAM com null/undefined (herdr-shell, `childId`): quem monta
// listas filtra antes (`.filter(Boolean)`), e o que é opcional entra por `.when(...)`.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

export const ICON = {
  bolt: "mods/terminus/icons/bolt.svg",
  trash: "mods/terminus/icons/trash.svg",
  alert: "mods/terminus/icons/alert.svg",
  plus: "mods/workspace-chrome/plus.svg",
  check: "mods/workspace-chrome/check.svg",
  clock: "mods/workspace-chrome/clock.svg",
  edit: "mods/workspace-chrome/square-pen.svg",
  x: "mods/workspace-chrome/x.svg",
  search: "mods/workspace-chrome/search.svg",
  down: "mods/workspace-chrome/chevron-down.svg",
  right: "mods/workspace-chrome/chevron-right.svg",
  left: "mods/workspace-chrome/chevron-left.svg",
};

/** O que aparece e o que some: opacidade, ease-out (a entrada do Electron é de 0,2 a 0,35 s). */
export const FADE = { duration: 160, easing: "ease-out" };
export const FADE_OUT_MS = 140;
const FADE_AWAY = { duration: FADE_OUT_MS, easing: "ease-in" };
/** A altura que abre e fecha (o `grid-template-rows` em px medidos do Electron, 0,2 s). */
export const GROW = { duration: 200, easing: "ease-out" };
/** O que saiu continua desenhado, fechando, por tanto tempo (um pouco mais que GROW). */
export const GHOST_MS = 260;
/** O botão do liga-desliga corre com mola (o `--spring` do Electron), sem passar do ponto. */
export const KNOB_SPRING = { response: 240, damping: 0.86 };
/** A barra de "Agora" anda devagar até o valor novo (o `transition: width 0.6s ease` do Electron). */
export const BAR = { duration: 600, easing: "ease-in-out" };

/** A cor com transparência: '#rrggbb' (ou '#rgb', '#rrggbbaa') e 0 a 1. */
export function alpha(color, a) {
  const c = String(color ?? "");
  let hex = c.startsWith("#") ? c.slice(1) : "";
  if (hex.length === 3) hex = [...hex].map((x) => x + x).join("");
  if (hex.length !== 6 && hex.length !== 8) return c;
  const prior = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
  const v = Math.round(Math.max(0, Math.min(1, a * prior)) * 255);
  return `#${hex.slice(0, 6)}${v.toString(16).padStart(2, "0")}`;
}

/** Os tons do Electron (rgba(--ink, a)) sobre o tema. */
export const ink = (t, a) => alpha(t.foreground, a);
export const lines = (t) => ({ line: ink(t, 0.07), line2: ink(t, 0.11), raise: ink(t, 0.03) });
/** O texto sobre o violeta (o botão cheio). */
export const onAccent = (t) => t.accent_foreground ?? t.background;

// Os botões param a pressão: numa janela, a pressão que o mod não para arrasta a janela.
export const stop = (_e, cx) => cx.stop_propagation();

// ── Aparecer suave ───────────────────────────────────────────────────────────────────────────────
// A transição do gpui-kit anima as mudanças DEPOIS que o elemento já está na tela; o primeiro quadro nasce no
// valor final. Então o que aparece nasce com opacidade 0 e, logo depois do primeiro layout (on_size_change, que
// dá um `cx`), pede um quadro novo, já em 1: a transição faz o resto, sem timer. Um segundo render qualquer também
// o mostra (nada fica invisível se o aviso de tamanho não vier).
const born = new Map(); // chave → a passada do render em que apareceu (-1: já apareceu)
let pass = 0;
/** Uma passada nova de render (quem desenha a tela chama uma vez por render). */
export const nextPass = () => ++pass;
/** Esquece a chave: a próxima vez que ela aparecer, aparece suave de novo (ex.: voltar a um gatilho já visto). */
export const refade = (key) => born.delete(key);

/** `leaving`: está saindo (some em opacidade). O elemento precisa de um id estável. */
export function fadeIn(el, key, { leaving = false } = {}) {
  if (!born.has(key)) {
    born.set(key, pass);
    if (born.size > 400) born.delete(born.keys().next().value);
  }
  const first = born.get(key) === pass;
  // o aviso de tamanho só no primeiro quadro de cada aparição: o observador (sem id próprio, não mexe na
  // identidade do elemento) nasce de novo, com o estado dele zerado, e avisa mesmo que o tamanho seja o mesmo
  return el.opacity(first || leaving ? 0 : 1).transition("opacity", leaving ? FADE_AWAY : FADE)
    .when(first, (e) => e.on_size_change((_s, cx) => {
      if (born.get(key) === -1) return;
      born.set(key, -1);
      cx.notify();
    }));
}

// ── Entrar e sair sem pulo ───────────────────────────────────────────────────────────────────────
// A caixa de fora anima a ALTURA (a do conteúdo, medida pelo on_size_change dele) e a opacidade: entrando, nasce
// com altura 0 e cresce até o conteúdo; saindo (`open: false`), volta a 0, e o que vem embaixo sobe junto, sem
// salto. Mudou o conteúdo (uma linha de erro, outro aviso no mesmo lugar): a altura anda até a nova. A caixa de fora
// é um bloco (não flex), para o conteúdo manter a altura dele mesmo com a de fora em 0.
const heights = new Map(); // id → a altura medida do conteúdo

/**
 * `inner` precisa de um id estável e não pode ter outro on_size_change. `natural`: o que já nasce aberto junto com
 * a tela (um passo do editor, a lista dos desligados) aparece na primeira vez na altura dele, sem crescer; dali em
 * diante abre, fecha e muda de altura animando.
 */
export function reveal(id, inner, { open = true, natural = false } = {}) {
  const h = heights.get(id);
  const measured = inner.on_size_change((size, cx) => {
    const old = heights.get(id);
    if (old != null && Math.abs(old - size.height) < 0.5) return;
    heights.delete(id); // reinsere no fim: as mais antigas saem primeiro
    heights.set(id, size.height);
    if (heights.size > 300) heights.delete(heights.keys().next().value);
    cx.notify();
  });
  if (h == null && natural && open) return div().id(`${id}-reveal`).flex_none().w_full().overflow_hidden().child(measured);
  const shown = open && h != null;
  return div().id(`${id}-reveal`).flex_none().w_full().overflow_hidden()
    .h(shown ? h : 0).opacity(shown ? 1 : 0)
    .transition("height", GROW).transition("opacity", shown ? FADE : FADE_AWAY)
    .child(measured);
}

/** A caixa saiu da tela de vez: quando voltar, cresce do zero de novo. */
export const forgetReveal = (id) => heights.delete(id);

// ── Botões ───────────────────────────────────────────────────────────────────────────────────────
/**
 * O `.btn` do gerenciador (30 px, raio 10, 12,5 semibold; `small`: 26 px, 11,5) e o `.pbtn` do cartão
 * (`card`: 28 px, raio 9, 12). `primary`: o botão cheio, no violeta. `disabled`: apagado, sem clique.
 */
export function button(t, id, label, onClick, { primary = false, small = false, card = false, disabled = false, tip = null, icon = null, danger = false } = {}) {
  const h = card ? 28 : small ? 26 : 30;
  const el = h_flex().id(id).flex_none().h(h).px(card ? 12 : small ? 10 : 13).gap(card ? 6 : 7).items_center().rounded(card ? 9 : 10)
    .text_size(card ? 12 : small ? 11.5 : 12.5).whitespace_nowrap()
    .when(primary, (e) => e.font_semibold().bg(t.accent).text_color(onAccent(t)))
    .when(!primary, (e) => e.font_medium().bg(ink(t, card ? 0.04 : 0.045)).border_1().border_color(ink(t, 0.11)).text_color(danger ? t.ansi1 : t.foreground))
    .when(Boolean(icon), (e) => e.child(svg(icon).size(card ? 12 : 11).flex_none()))
    .child(div().child(label))
    .on_mouse_down("left", stop)
    .when(Boolean(tip), (e) => e.tooltip(tip));
  if (disabled) return el.opacity(0.45);
  return el.cursor_pointer()
    .hover((s) => (primary ? s.opacity(0.9) : s.bg(ink(t, 0.08))))
    .active((s) => s.opacity(0.8))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick(cx);
    });
}

/** O `.link` (o texto clicável, na cor da marca; `danger` em vermelho). */
export function link(t, id, label, onClick, { danger = false, tip = null, disabled = false } = {}) {
  const el = div().id(id).flex_none().text_size(12).text_color(danger ? t.ansi1 : t.accent).on_mouse_down("left", stop).child(label)
    .when(Boolean(tip), (e) => e.tooltip(tip));
  if (disabled) return el.opacity(0.45);
  return el.cursor_pointer().hover((s) => s.underline()).on_click((_e, cx) => {
    cx.stop_propagation();
    onClick(cx);
  });
}

/** O `.icon-btn` (28 px, raio 8). */
export function iconButton(t, id, icon, onClick, { tip = null, danger = false, size = 28 } = {}) {
  return div().id(id).flex_none().size(size).rounded(8).flex().items_center().justify_center().text_color(t.muted)
    .cursor_pointer().on_mouse_down("left", stop)
    .hover((s) => s.bg(ink(t, 0.07)).text_color(danger ? t.ansi1 : t.foreground))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick(cx);
    })
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .child(svg(icon).size(12));
}

// ── Escolhas ─────────────────────────────────────────────────────────────────────────────────────
/**
 * Uma pílula do `Choice` (27 px, raio 14, 12 px): escolhida, no tom da marca com a borda de 1,5 px.
 * `except`: a do "Exceto" ligada, em vermelho. `disabled`: apagada e riscada (o porquê no `hint`).
 */
export function pill(t, id, label, onClick, { on = false, small = false, disabled = false, hint = null, except = false } = {}) {
  const tone = except ? t.ansi1 : t.accent;
  const el = div().id(id).flex_none().h(small ? 24 : 27).px(small ? 9 : 11).flex().items_center().rounded(small ? 12 : 14)
    .text_size(small ? 11.5 : 12).font_medium().whitespace_nowrap()
    .when(on, (e) => e.bg(alpha(tone, except ? 0.1 : 0.16)).border(1.5).border_color(alpha(tone, except ? 0.55 : 0.7)).text_color(except ? t.ansi1 : t.foreground))
    .when(!on, (e) => e.bg(ink(t, 0.04)).border_1().border_color(ink(t, 0.11)).text_color(disabled ? t.dim : t.muted))
    .on_mouse_down("left", stop)
    .when(Boolean(hint), (e) => e.tooltip(hint))
    .child(label);
  if (disabled) return el.opacity(0.45).line_through();
  return el.cursor_pointer().hover((s) => (on ? s : s.bg(ink(t, 0.07)).text_color(t.foreground))).on_click((_e, cx) => onClick(cx));
}

/** As pílulas de uma escolha (o `Choice`): `options` = [{ value, label, hint?, disabled? }]. */
export function choice(t, id, value, options, onPick, { small = false } = {}) {
  return h_flex().flex_wrap().gap(6).children(options.map((o) =>
    pill(t, `${id}-${o.value || "none"}`, o.label, (cx) => onPick(o.value, cx), { on: o.value === value, small, disabled: Boolean(o.disabled), hint: o.hint ?? null })));
}

/**
 * Duas opções lado a lado (o `.seg2`): o realce corre por baixo, com mola, de uma para a outra. As duas têm a
 * mesma largura, para o realce ter onde parar.
 */
export function segmented(t, id, options, value, onPick, { width = 146 } = {}) {
  const i = Math.max(0, options.findIndex((o) => o.value === value));
  return div().id(id).relative().flex_none().p(3).rounded(11).bg(ink(t, 0.045)).border_1().border_color(ink(t, 0.11))
    .child(div().id(`${id}-mark`).absolute().top(3).left(3 + i * width).w(width).h(27).rounded(8).bg(alpha(t.accent, 0.2))
      .spring("left", KNOB_SPRING))
    .child(h_flex().children(options.map((o) => {
      const on = o.value === value;
      return div().id(`${id}-${o.value}`).w(width).h(27).flex().items_center().justify_center().rounded(8)
        .text_size(12).font_semibold().text_color(on ? t.foreground : t.muted)
        .on_mouse_down("left", stop)
        .when(!on, (e) => e.cursor_pointer().hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => onPick(o.value, cx)))
        .child(o.label);
    })));
}

/**
 * O liga-desliga (`.toggle`: 34 × 20, o botão de 14; `mini`: 28 × 16, o de 12). O botão corre com mola; o fundo
 * acende na cor da marca. O clique não chega à linha em volta (ela escolhe o gatilho).
 */
export function toggle(t, id, on, onClick, { mini = false, tip = null, disabled = false } = {}) {
  const W = mini ? 28 : 34;
  const H = mini ? 16 : 20;
  const K = mini ? 12 : 14;
  const P = mini ? 2 : 3;
  const el = div().id(id).relative().flex_none().w(W).h(H).rounded(H / 2).bg(on ? t.accent : ink(t, 0.12))
    .on_mouse_down("left", stop)
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .child(div().id(`${id}-knob`).absolute().top(P).left(on ? W - K - P : P).size(K).rounded_full()
      .bg(on ? "#ffffff" : ink(t, 0.6))
      .spring("left", KNOB_SPRING));
  if (disabled) return el.opacity(0.5);
  return el.cursor_pointer().hover((s) => s.opacity(0.9)).on_click((_e, cx) => {
    cx.stop_propagation();
    onClick(cx);
  });
}

/** Uma etiqueta (`.m-tag`: 20 px, raio 6, 11 px forte), no tom dado. */
export const tag = (t, text, tone, { strong = true } = {}) =>
  div().flex_none().px(8).h(20).flex().items_center().rounded(6).text_size(11).when(strong, (e) => e.font_semibold())
    .bg(alpha(tone, 0.13)).text_color(tone).child(text);

/** A bolinha de contagem (`.gs-pill`: 18 px, 10,5 px forte). */
export const countPill = (t, id, n, tone, tip) =>
  div().id(id).flex_none().min_w(18).h(18).px(5).flex().items_center().justify_center().rounded(9)
    .text_size(10.5).font_bold().text_color(tone).bg(alpha(tone, 0.15)).tooltip(tip).child(String(n));

/**
 * O cartão de uma seção do escolhido (`.gd-card`: raio 14, a linha fina; o título 13 semibold e a dica). `tone`:
 * a borda no tom e o traço de 3 px à esquerda (o `.ts-notices` do Electron, com o âmbar de quem espera você).
 */
export function card(t, id, title, { hint = null, action = null, tone = null } = {}, body = []) {
  const l = lines(t);
  return v_flex().id(id).relative().min_w(0).px(14).pt(13).pb(14).rounded(14).bg(l.raise).border_1().border_color(tone ? alpha(tone, 0.3) : l.line)
    .when(Boolean(tone), (e) => e.child(div().absolute().left(0).top(12).bottom(12).w(3).rounded_r(2).bg(tone)))
    .child(h_flex().gap(10).items_baseline().flex_wrap().mb(10)
      .child(div().text_size(13).font_semibold().text_color(t.foreground).child(title))
      .when(Boolean(hint), (e) => e.child(div().text_size(11.5).text_color(t.muted).child(hint)))
      .when(Boolean(action), (e) => e.child(div().flex_1()).child(action)))
    .children(body.filter(Boolean));
}

/** O texto de dica (`.m-hint`: 12 px, apagado). */
export const hintText = (t, text, { mt = 6 } = {}) => div().mt(mt).text_size(12).text_color(t.muted).child(text);
