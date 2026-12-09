// Terminus · a tela `attach` (pacote T3): os anexos de toda caixa que manda texto a um terminal — o clipe,
// a fileira de cartõezinhos (a miniatura com ×, ou o nome), a prévia grande e o erro. É o Attach.tsx do
// Terminus em Electron (0.2.56), com as cores do tema. As contas e o controlador de uma caixa estão em
// attach-calc.js (puro, com testes); o que pede ao app (seletor, área de transferência), em attach-host.js.
//
// Como uma caixa usa (o cartão de resposta, o comando geral, o gatilho):
//
//   const att = attachOf(holder, "nome", { get: () => holder.text, set: (v) => { holder.text = v; } });
//   // …onde a caixa de texto (InputState) nasce:
//   InputState.new({ placeholder, value: att.shown() });
//   bindAttach(att, input);                       // `change` (o texto sem os caminhos) e Ctrl+V sem texto
//   // …no desenho:
//   v_flex()                                      // SEM gap: a fileira fechada tem altura 0
//     .child(attachDrop(h_flex().gap(6).child(field).child(attachButtons(t, data, actions, opts)).child(enviar), att))
//     .child(attachRow(t, data, actions, opts))
//   // …ao enviar: o valor de verdade (texto + caminhos) é `holder.text`, como no Electron; depois de enviar,
//   // `holder.text = ""` e a fileira se fecha sozinha (o `sync` do desenho).
//
//   data   { att, id, disabled? }   o controlador, um prefixo estável para os ids, e `disabled` (enviando)
//   ações  não usa (o seletor e a área de transferência vêm de attach-host.js)
//   opts   { compact, width }       compact: só os ícones; width: a largura da caixa (para a altura da fileira)
//
// Movimento: nativo do gpui-kit. A fileira abre e fecha em `height` e `opacity`, a prévia também, o erro
// também; os ids e as alturas são estáveis (contas em attach-calc.js), nada pula.
import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { T } from "../texts/attach.js";
import { attachHost } from "./attach-host.js";
import {
  createAttachments, CHIP_H, THUMB_W, NAME_MAX_W, CHIP_GAP, STRIP_PAD, PREVIEW_H, PREVIEW_H_COMPACT, PREVIEW_CAPTION_H,
  ERROR_H, stripHeight, previewHeight, keyOf,
} from "./attach-calc.js";

export { holdOpen } from "./attach-calc.js";

const ICON = {
  clip: "mods/terminus/icons/clip.svg",
  image: "mods/terminus/icons/image.svg",
  x: "mods/workspace-chrome/x.svg",
};

/** O abrir e fechar da fileira, da prévia e do erro: um pouco menos de 0,25 s, como o Electron. */
const OPEN = { duration: 200, easing: "ease-out" };
const FADE = { duration: 160, easing: "ease-out" };

const stop = (_e, cx) => cx.stop_propagation();

/**
 * O controlador de uma caixa, guardado em `holder.att[nome]` (o estado de cada caixa mora no módulo, fora
 * do render). `get`/`set`: onde o valor de verdade da caixa (texto + caminhos) fica.
 */
export function attachOf(holder, name, { get, set, host = attachHost() }) {
  holder.att ??= {};
  return (holder.att[name] ??= createAttachments({ getValue: get, setValue: set, host }));
}

/** Liga a caixa de texto (InputState) ao controlador: o que se digita, e o Ctrl+V de uma imagem. */
export function bindAttach(att, input) {
  input.on("change", (_e, cx) => {
    att.type(input.value());
    cx.notify();
  });
  // a colagem que não achou texto (uma imagem, por exemplo): o Electron também cola a imagem como anexo
  input.on("paste_other", (_e, cx) => att.paste(cx));
}

/** Arquivos soltos na caixa viram anexos (o gpui não avisa quando o arquivo está por cima, então a caixa não acende). */
export const attachDrop = (el, att) => el.on_drop((e, cx) => att.drop(e?.paths ?? [], cx));

// ── Os botões ──────────────────────────────────────────────────────────────────────────────────────
function pill(t, id, { icon, label, tip, onClick, off = false, compact }) {
  const el = h_flex().id(id).h(30).px(compact || !label ? 8 : 9).gap(5).rounded(8).flex_none().items_center().justify_center()
    .bg(t.raised).border_1().border_color(t.border).text_size(11.5).text_color(off ? t.dim : t.muted)
    .tooltip(tip)
    .child(svg(icon).size(12).flex_none())
    .when(Boolean(label) && !compact, (e) => e.child(label))
    .transition("opacity", FADE)
    .opacity(off ? 0.5 : 1);
  return el.cursor_pointer()
    .hover((e) => e.bg(t.hover).text_color(t.foreground))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => onClick(cx));
}

/**
 * O clipe (abre o seletor) e o "Colar imagem". Sem o `pasteImage` do app o segundo fica apagado e o
 * clique diz por quê (a mesma frase do tooltip).
 */
export function attachButtons(t, data, _actions, opts = {}) {
  const { att, id } = data;
  const compact = Boolean(opts.compact);
  const off = Boolean(data.disabled);
  const pasteOff = att.pasteOff;
  return h_flex().gap(6).items_center().flex_none()
    .child(pill(t, `${id}-clip`, {
      icon: ICON.clip, label: T.label, tip: T.tip, compact, off,
      onClick: (cx) => !off && att.pick(cx),
    }))
    .child(pill(t, `${id}-paste`, {
      icon: ICON.image, label: T.paste, tip: pasteOff ?? T.pasteTip, compact, off: off || Boolean(pasteOff),
      onClick: (cx) => !off && att.paste(cx, { loud: true }),
    }));
}

// ── Os cartõezinhos ────────────────────────────────────────────────────────────────────────────────
/** O ×: um círculo escuro sobre a miniatura, ou só o × apagado no cartão do nome. */
function removeButton(t, id, att, path, onImage) {
  const base = h_flex().id(id).absolute().size(16).rounded(8).flex_none().items_center().justify_center()
    .tooltip(T.remove).cursor_pointer()
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      att.remove(path, cx);
    });
  const mark = svg(ICON.x).size(9);
  return onImage
    ? base.top(-5).right(-5).bg(t.background).border_1().border_color(t.border).text_color(t.foreground).opacity(0.9)
      .hover((e) => e.opacity(1)).child(mark)
    : base.top(7).right(4).text_color(t.muted).hover((e) => e.text_color(t.foreground)).child(mark);
}

function chip(t, data, a) {
  const { att, id } = data;
  const key = `${id}-chip-${keyOf(a.path)}`;
  const on = att.open === a.path;
  const ring = on ? t.ansi3 : t.border;
  if (a.image && a.thumb) {
    // a miniatura 42 × 30: clicar abre a imagem grande embaixo
    return div().id(key).relative().flex_none().w(THUMB_W).h(CHIP_H).rounded(8).bg(t.raised).border_1().border_color(ring)
      .tooltip(a.path)
      .child(div().id(`${key}-thumb`).size_full().rounded(7).overflow_hidden().cursor_pointer()
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => att.toggle(a.path, cx))
        .child(image(a.thumb).size_full()))
      .child(removeButton(t, `${key}-x`, att, a.path, true));
  }
  // o nome do arquivo (o do clipe, ou uma imagem de fora da pasta dos anexos, que não tem miniatura)
  return h_flex().id(key).relative().flex_none().h(CHIP_H).pl(9).pr(22).rounded(8).bg(t.raised).border_1().border_color(t.border)
    .items_center().tooltip(a.path)
    .child(div().max_w(NAME_MAX_W).truncate().text_size(11).text_color(t.foreground).child(a.name))
    .child(removeButton(t, `${key}-x`, att, a.path, false));
}

// ── A fileira, a prévia e o erro ────────────────────────────────────────────────────────────────────
/**
 * Embaixo da caixa: a fileira de anexos (abre com a altura), a imagem grande de um anexo e o erro. Tudo
 * existe sempre, com altura 0 quando fechado, para poder animar; sem anexo, não ocupa nada.
 */
export function attachRow(t, data, _actions, opts = {}) {
  const { att, id } = data;
  if (!att) return null;
  att.sync();
  const st = att.st;
  const compact = Boolean(opts.compact);
  const width = opts.width ?? 360;

  // fechando, a fileira segue desenhada com o que tinha (senão sumiria no primeiro quadro)
  const items = st.items.length ? st.items : st.ghost;
  const stripH = stripHeight(st.items, width);
  const strip = div().id(`${id}-strip`).w_full().overflow_hidden().h(stripH).opacity(stripH ? 1 : 0)
    .transition("height", OPEN).transition("opacity", FADE)
    .child(h_flex().w_full().flex_wrap().gap(CHIP_GAP).pt(STRIP_PAD).pr(STRIP_PAD).children(items.map((a) => chip(t, data, a))));

  const shownPath = st.open ?? st.lastOpen;
  const big = shownPath ? items.find((x) => x.path === shownPath && x.thumb) : null;
  const previewH = st.open && big ? previewHeight(compact) : 0;
  const preview = div().id(`${id}-preview`).w_full().overflow_hidden().h(previewH).opacity(previewH ? 1 : 0)
    .transition("height", OPEN).transition("opacity", FADE)
    .child(v_flex().pt(4).gap(0).when(Boolean(big), (e) => e
      .child(div().id(`${id}-big`).w_full().max_w(520).h(compact ? PREVIEW_H_COMPACT : PREVIEW_H).rounded(10).overflow_hidden()
        .bg(t.raised).border_1().border_color(t.border).cursor_pointer().tooltip(T.closePreview)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => att.toggle(big.path, cx))
        .child(image(big.thumb).size_full()))
      .child(h_flex().h(PREVIEW_CAPTION_H).w_full().items_center().text_size(11).text_color(t.muted).truncate().child(big.name))));

  // o erro (some sozinho em 4 s); o texto fica enquanto a linha fecha
  const errorH = st.error ? ERROR_H : 0;
  st.lastError = st.error ?? st.lastError ?? "";
  const error = div().id(`${id}-error`).w_full().overflow_hidden().h(errorH).opacity(errorH ? 1 : 0)
    .transition("height", FADE).transition("opacity", FADE)
    .child(h_flex().h(ERROR_H).items_center().text_size(11).text_color(t.ansi3).truncate().child(st.lastError));

  return v_flex().id(`${id}-attach`).w_full().child(strip).child(preview).child(error);
}
