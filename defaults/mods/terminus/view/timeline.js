// Terminus · a tela `timeline` (pacote G3): a "Conversa do grupo" — o `Talk` do GroupsScreen.tsx do Terminus em
// Electron, no desenho do manager.css dele (.gd-talk): cada mensagem num bloco de raio 10, fundo da cor do texto a 3%,
// 7 × 9 de respiro; no alto "@de → @para", ⇄ o grupo ligado (violeta), "· há 3 min" e o estado à direita (na fila,
// entregue em verde, não entregue e expirou em vermelho, com o erro no cursor); embaixo o texto, até 6 linhas. As
// últimas 6; "ver as 40 últimas" abre até 40 numa área de até 320 de altura, rolada até a mais nova.
//
// Toda tela é uma função pura (3.9): `timelineView(t, dados, ações, { groupId, compact, width })`.
//   dados   { snap, mode, now, groupId?, messages? }   `messages`: as do grupo (a tela de Grupos as passa); sem elas,
//           `snap.relay.byGroup[groupId]` (o que a parte `relay` põe no retrato). `snap.relay.note`: o aviso do correio.
//   Devolve o elemento, ou null sem `groupId`.
//
// Nada pula: a mensagem nova nasce com altura 0 e cresce até a dela (a altura e a opacidade são transições nativas do
// gpui-kit, sem timer); a que sai do recorte das 6 encolhe até 0. A altura de cada linha vem do `on_size_change` dela
// (em px da janela: dividida pelo zoom), guardada aqui no módulo (view/timeline-calc.js, `createMotion`). A conta das
// linhas é de timeline-calc.js; o render só desenha.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
// pelo namespace: o `ScrollHandle` e o `settings` são opcionais aqui (sem eles, a área rola sozinha e o zoom vale 1),
// e assim as telas que importam esta peça carregam também com os módulos de mentira dos testes delas
import * as base from "gpui-base";
import * as herdr from "herdr";
import { T } from "../texts/relay.js";
import { messagesOf, talkSlice, rowModel, noteText, createMotion, TALK_ALL, TALK_LAST } from "./timeline-calc.js";

// Os números do manager.css (.gd-talk): nada muda de tamanho com o estado.
const GAP = 8; // entre as mensagens
const LIST_MAX = 320; // a área rolável de "ver as 40 últimas"
const LINE = 17; // 12 px × 1,45
const CLAMP = 6; // o texto vai até 6 linhas
const GROW = { duration: 180, easing: "ease-out" };
const FADE = { duration: 150, easing: "ease-out" };
const FADE_AWAY = { duration: 120, easing: "ease-in" };
const MORE_H = 18; // "ver as 40 últimas" (12 px)
const NOTE_H = 18; // o aviso do correio (11 px), numa linha

// ── O estado da tela (no módulo, como o do cartão e o da tela de Grupos) ────────────────────────────────────────
const motion = createMotion();
const ui = {
  /** grupo → "ver as 40 últimas" aberto */
  all: new Map(),
  /** grupo → o ScrollHandle da área rolável (nasce no clique: não pode nascer no render) */
  scroll: new Map(),
  /** grupo → quantas mensagens havia no último desenho (chegou uma: rola até ela) */
  count: new Map(),
};

const alpha = (c, a) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? `${c}${Math.round(a * 255).toString(16).padStart(2, "0")}` : c);
// os botões param a pressão: numa janela, a pressão que o mod não para arrasta a janela
const stop = (_e, cx) => cx.stop_propagation();
const zoom = () => {
  try {
    return Number(herdr.settings?.()?.zoom) || 1;
  } catch {
    return 1;
  }
};
// as cores do Electron pelo tema: --m-warn, --green, --violet (o mesmo da tela de Grupos), --muted
const tone = (t, kind) => (kind === "warn" ? t.ansi1 : kind === "ok" ? t.ansi2 : t.muted);

/** Uma mensagem (o `li` do .gd-talk). Os ids são os do desenho de reserva da tela de Grupos (gd-talk-…): as mesmas
 * partes com os mesmos nomes; só um grupo aparece de cada vez, e o id da mensagem é único. */
function bubble(t, r) {
  return v_flex().id(`gd-talk-${r.id}`).w_full().min_w(0).px(9).py(7).rounded(10).bg(alpha(t.foreground, 0.03)).text_size(12)
    .child(h_flex().w_full().min_w(0).gap(4).flex_wrap().items_center().text_size(11)
      .child(div().font_semibold().child(r.from))
      .child(div().child(r.to))
      .when(Boolean(r.cross), (e) => e.child(div().id(`gd-talk-cross-${r.id}`).tooltip(T.cross).text_size(10.5).font_semibold().text_color(t.accent).child(r.cross)))
      .child(div().text_color(t.muted).child(r.when))
      .child(div().id(`gd-talk-st-${r.id}`).ml_auto().text_size(10.5).text_color(tone(t, r.tone)).when(Boolean(r.error), (e) => e.tooltip(r.error)).child(r.status)))
    .child(div().mt(4).w_full().text_size(12).line_height(`${LINE}px`).max_h(LINE * CLAMP).overflow_hidden().child(r.text));
}

/**
 * A linha com o movimento: a caixa de fora (um bloco, para o conteúdo manter a altura dele mesmo com ela em 0) anima a
 * altura e a opacidade; a de dentro é medida. Entrando: nasce em 0 e vai à medida. Saindo: vai a 0. Na área rolável
 * (as 40), a nova só aparece em opacidade, já na altura dela, para a rolagem até ela acertar.
 */
function row(t, item, now, { scrolling }) {
  const key = item.key;
  const inner = div().id(`tl-${key}-m`).w_full().pb(GAP).child(bubble(t, rowModel(item.m, now)))
    .on_size_change((size, cx) => {
      if (motion.measured(key, size.height / zoom())) cx.notify();
    });
  const h = motion.height(key);
  let w = div().id(`tl-${key}-w`).w_full().flex_none().overflow_hidden();
  if (item.phase === "leave") w = w.h(0).opacity(0);
  else if (item.phase === "enter") w = scrolling ? w.opacity(0) : w.h(0).opacity(0);
  else w = (h != null ? w.h(h) : w).opacity(1);
  return w.transition("height", GROW).transition("opacity", item.phase === "leave" ? FADE_AWAY : FADE).child(inner);
}

/** Uma linha de baixo que entra e sai sem pular: sempre no lugar, com altura 0 quando não há o que mostrar. */
const slot = (id, shown, height, child) =>
  div().id(id).w_full().flex_none().overflow_hidden().h(shown ? height : 0).opacity(shown ? 1 : 0)
    .transition("height", GROW).transition("opacity", shown ? FADE : FADE_AWAY).child(child);

function moreLink(t, groupId, all, total) {
  return h_flex().h(MORE_H).items_center().child(div().id(`tl-more-${groupId}`).text_size(12).text_color(t.accent).cursor_pointer()
    .hover((e) => e.opacity(0.8))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      const next = !all;
      ui.all.set(groupId, next);
      // abrir e fechar o recorte é um clique: a lista troca de uma vez (como no Electron), sem 34 linhas animando
      motion.reset(groupId);
      if (next) {
        try {
          let handle = ui.scroll.get(groupId);
          if (!handle && base.ScrollHandle) {
            handle = base.ScrollHandle.new();
            ui.scroll.set(groupId, handle);
          }
          handle?.scroll_to_item(Math.min(TALK_ALL, total) - 1);
        } catch {
          ui.scroll.delete(groupId);
        }
      }
      cx.notify();
    })
    .child(all ? T.last : T.more(Math.min(TALK_ALL, total))));
}

/** A Conversa do grupo. */
export function timelineView(t, data = {}, _actions = {}, opts = {}) {
  const groupId = opts.groupId ?? data.groupId ?? null;
  if (!groupId) return null;
  const now = Number(data.now) || Date.now();
  const messages = messagesOf(data, groupId);
  const all = ui.all.get(groupId) === true;
  motion.nextPass();
  const items = motion.rows(groupId, talkSlice(messages, all), now);
  const note = noteText(data.snap?.relay?.note ?? null);
  // o aviso: uma linha (o texto inteiro no cursor), sempre no lugar
  const noteLine = slot(`tl-note-wrap-${groupId}`, Boolean(note), NOTE_H,
    div().id(`tl-note-${groupId}`).h(NOTE_H).flex().items_center().text_size(11).text_color(t.muted).truncate().when(Boolean(note), (e) => e.tooltip(note)).child(note ?? ""));
  const body = v_flex().id(`tl-${groupId}`).w_full().min_w(0);
  if (!items.length) {
    return body
      .child(div().text_size(12).line_height("18px").text_color(t.muted).child(T.empty))
      .child(noteLine);
  }
  const handle = all ? ui.scroll.get(groupId) ?? null : null;
  let list = v_flex().id(`tl-list-${groupId}`).w_full().min_w(0)
    .children(items.map((item) => row(t, item, now, { scrolling: all })));
  if (all) {
    list = list.max_h(LIST_MAX).overflow_y_scrollbar();
    if (handle) {
      list = list.track_scroll(handle);
      // chegou mensagem com a área aberta: rola até a mais nova (o scrollIntoView do Electron)
      if (ui.count.has(groupId) && ui.count.get(groupId) !== messages.length) {
        try {
          handle.scroll_to_item(items.length - 1);
        } catch {}
      }
    }
  }
  ui.count.set(groupId, messages.length);
  return body
    .child(list)
    .child(slot(`tl-more-wrap-${groupId}`, messages.length > TALK_LAST, MORE_H, moreLink(t, groupId, all, messages.length)))
    .child(noteLine);
}
