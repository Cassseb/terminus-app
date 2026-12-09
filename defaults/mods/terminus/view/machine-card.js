// Terminus · a tela `machine-card` (pacote S1): o cartão compacto da máquina, no fim da coluna dos limites — o
// `MachineBlock` do Machine.tsx do Electron (0.2.56): o título "Máquina" com a nota do pior nível (ou "em ordem"),
// a grade de cerca de 110 px com os recursos (memória, compromisso no Windows, swap no Mac e no Linux, discos sem
// repetir, CPU), cada um com o número na cor do nível e uma barrinha, e o botão para a aba Máquina (o resto — o
// gráfico, quem pesa, o fechar — mora lá). O cartão todo abre a aba.
//
// Toda tela é uma função pura (t, dados, ações, { compact, width }) que devolve o elemento, ou null enquanto não há o
// que mostrar (antes da 1ª amostra, ou com "Mostrar no painel" desligado).
//   dados   { snap, now }       o retrato: snap.machine (o `machineView`), snap.machinePrefs ({ show, alerts })
//   ações   { openManager(tab) }  sem ela, o serviço único (service.js) abre a aba
//
// Movimento: o cartão nasce crescendo (a altura e a opacidade, `reveal`) e as barras correm até o valor novo, tudo
// pelo `transition` nativo do gpui-kit; nada anima por timer.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { currentService } from "../service.js";
import { T } from "../texts/machine.js";
import { ink, alpha, reveal, stop } from "./triggers-ui.js";
import { cellsOf, notesOf, levelColor, worstOf } from "./machine-calc.js";
import { meter, icon, ICON } from "./machine-ui.js";

/** Os recursos em fileiras de duas colunas (a última pode ficar com um só). */
function tiles(t, cells) {
  const rows = [];
  for (let i = 0; i < cells.length; i += 2) rows.push(cells.slice(i, i + 2));
  return v_flex().gap(7).children(rows.map((row) => h_flex().gap(10).items_start()
    .children(row.map((c) => tile(t, c)))
    .when(row.length === 1, (e) => e.child(div().flex_1().min_w(0)))));
}

function tile(t, c) {
  const color = levelColor(t, c.level);
  return v_flex().id(`machine-tile-${c.key}`).flex_1().min_w(0).gap(3).tooltip(c.title)
    .child(h_flex().gap(6).items_baseline().min_w(0)
      .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.muted).child(c.label))
      .child(div().flex_none().text_size(10.5).font_semibold().text_color(c.level === "ok" ? t.foreground : color).child(c.value)))
    .child(meter(t, `machine-bar-${c.key}`, c.pct, color, { height: 3 }));
}

/** A pílula do estado: a nota do pior nível (com o ícone de alerta) ou "em ordem". */
function status(t, m, notes) {
  const worst = worstOf(m);
  const color = levelColor(t, worst);
  const text = notes.length ? notes[0] : T.inOrder;
  return h_flex().id("machine-status").flex_none().min_w(0).max_w("70%").h(18).px(6).gap(3).items_center().rounded(6)
    .text_size(10).whitespace_nowrap()
    .bg(worst === "ok" ? ink(t, 0.05) : alpha(color, 0.15)).text_color(worst === "ok" ? t.muted : color)
    .when(notes.length > 1, (e) => e.tooltip(notes.join(" · ")))
    .when(worst !== "ok", (e) => e.child(icon(ICON.alert, 10)))
    .child(div().min_w(0).truncate().child(text));
}

export function machineCard(t, data, actions, _opts = {}) {
  const snap = data?.snap ?? null;
  const m = snap?.machine ?? null;
  if (!m || snap?.machinePrefs?.show === false) return null;
  const cells = cellsOf(m);
  if (!cells.length) return null;
  const notes = notesOf(m);
  const worst = worstOf(m);
  const open = () => (actions?.openManager ?? ((tab) => currentService()?.openManager?.(tab)))("machine");
  const inner = v_flex().id("machine-card-inner").gap(8).px(10).py(8).rounded(10)
    .bg(ink(t, 0.035)).border_1().border_color(worst === "crit" ? alpha(t.ansi1, 0.45) : ink(t, 0.08))
    .cursor_pointer().hover((s) => s.bg(ink(t, 0.055)))
    .on_mouse_down("left", stop)
    .on_click(() => open())
    .tooltip(T.open)
    .child(h_flex().gap(8).items_center().h(20)
      .child(h_flex().flex_none().gap(5).items_center().text_size(11).font_semibold().text_color(t.muted).tooltip(T.titleTip)
        .child(icon(ICON.cpu, 12))
        .child(div().child(T.title)))
      .child(div().flex_1().min_w(0))
      .child(status(t, m, notes))
      .child(div().flex_none().size(20).rounded(6).flex().items_center().justify_center().text_color(t.muted).bg(ink(t, 0.05))
        .child(icon(ICON.open, 10))))
    .child(tiles(t, cells));
  return reveal("machine-card", inner);
}
