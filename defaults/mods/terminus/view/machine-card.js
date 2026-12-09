// Terminus · a tela `machine-card` (pacote S1): o cartão compacto da máquina, no fim da coluna dos limites — o
// `MachineBlock` do Machine.tsx do Electron (0.2.56). Fechado, é só a barra HUD de uns 32 px: o título "Máquina", a
// pílula do pior nível (a nota do que aperta, ou "em ordem"), "Mais" e o botão que abre a aba Máquina; não empurra as
// sessões. "Mais" abre (a altura corre, sem pulo) os recursos em duas colunas — memória, compromisso no Windows, swap
// no Mac e no Linux, discos sem repetir, CPU, cada um com o número na cor do nível e uma barrinha —, a tendência da
// última meia hora de cada um e as sessões que mais pesam, com o atalho para o painel completo; "Menos" recolhe.
//
// Toda tela é uma função pura (t, dados, ações, { compact, width }) que devolve o elemento, ou null enquanto não há o
// que mostrar (antes da 1ª amostra, ou com "Mostrar no painel" desligado).
//   dados   { snap, now }       o retrato: snap.machine (o `machineView`), snap.machinePrefs ({ show, alerts }),
//                               snap.machineDetail (as sessões que pesam, só lido com o cartão aberto)
//   ações   { openManager(tab) }  sem ela, o serviço único (service.js) abre a aba
//
// Movimento: o cartão nasce crescendo e "Mais" abre e fecha pela altura e a opacidade (`reveal`), as barras correm
// até o valor novo (`transition` de width): tudo nativo do gpui-kit, nada anima por timer.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { currentService } from "../service.js";
import { T } from "../texts/machine.js";
import { ink, alpha, reveal, stop } from "./triggers-ui.js";
import { cellsOf, notesOf, levelColor, worstOf, lineSegments } from "./machine-calc.js";
import { meter, icon, ICON } from "./machine-ui.js";

/** O cartão fechado ou aberto: o do painel guarda a escolha (a tela é uma função pura; o estado mora aqui no módulo). */
const ui = { open: false };
/** A altura da barra HUD. */
export const BAR_H = 32;
/** A tendência: o tamanho do traço de cada recurso. */
export const SPARK_W = 60;
export const SPARK_H = 14;
const HISTORY_KEY = { mem: "mem", commit: "commit", cpu: "cpu" };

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

/** O traço da última meia hora: uma coluna por ponto, ligada à anterior (o mesmo desenho do gráfico da aba). */
function spark(t, id, values, color) {
  const segs = lineSegments(values, SPARK_H, 1.5);
  const box = h_flex().id(id).flex_none().relative().w(SPARK_W).h(SPARK_H).overflow_hidden();
  return box.children(segs.map((g, i) => {
    const col = div().id(`${id}-${i}`).relative().flex_1().h(SPARK_H).min_w(0);
    if (g) col.child(div().absolute().left(0).w_full().top(g.top).h(g.h).bg(color));
    return col;
  }));
}

/** A tendência de cada recurso que tem histórico: o nome, a linha de baixo e o traço. */
function trends(t, m, cells) {
  const h = m.history ?? [];
  const rows = cells.filter((c) => HISTORY_KEY[c.key] && h.length >= 2 && h.some((p) => p[HISTORY_KEY[c.key]] != null));
  if (!rows.length) return null;
  return v_flex().id("machine-trends").gap(4).children(rows.map((c) => h_flex().id(`machine-trend-${c.key}`).gap(8).items_center().min_w(0)
    .text_size(10.5).tooltip(T.trendTip(c.label))
    .child(div().flex_none().w(72).truncate().text_color(t.muted).child(c.label))
    .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(c.detail))
    .child(spark(t, `machine-spark-${c.key}`, h.map((p) => p[HISTORY_KEY[c.key]]), levelColor(t, c.level)))));
}

/** As sessões que mais pesam (as 4 primeiras) e o atalho para o painel completo. */
function heaviest(t, d, open) {
  const sessions = d?.sessions ?? [];
  const box = v_flex().id("machine-heavy").gap(4);
  if (!d) return box.child(div().text_size(10.5).text_color(t.dim).child(T.reading));
  if (d.error && !sessions.length) return box.child(div().text_size(10.5).text_color(t.dim).child(T.readFailed));
  if (sessions.length) {
    box.child(div().text_size(10.5).text_color(t.muted).font_semibold().child(T.heaviest));
    for (const s of sessions.slice(0, 4)) {
      const sub = s.heavy.map((h) => `${h.label} (${T.gb(h.mb)})`).join(" · ");
      box.child(v_flex().id(`machine-heavy-${s.id}`).gap(1).px(6).py(3).rounded(5).bg(ink(t, 0.025)).min_w(0)
        .child(h_flex().gap(6).items_baseline().min_w(0).text_size(11)
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(s.name))
          .child(div().flex_none().text_size(10.5).text_color(t.muted).child(T.gb(s.mb))))
        .when(Boolean(sub), (e) => e.child(div().min_w(0).truncate().text_size(10).text_color(t.dim).tooltip(sub).child(sub))));
    }
  }
  return box.child(h_flex().id("machine-full").gap(5).items_center().px(8).py(5).rounded(6).bg(ink(t, 0.04)).border_1().border_color(ink(t, 0.08))
    .text_size(10.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(ink(t, 0.08)).text_color(t.foreground))
    .on_mouse_down("left", stop).on_click((_e, cx) => {
      cx.stop_propagation();
      open();
    })
    .child(icon(ICON.open, 11))
    .child(div().min_w(0).truncate().child(T.fullPanel(sessions.length, d.apps?.length ?? 0))));
}

/** A pílula do estado: a nota do pior nível (com o ícone de alerta) ou "em ordem". */
function status(t, m, notes) {
  const worst = worstOf(m);
  const color = levelColor(t, worst);
  const text = notes.length ? notes[0] : T.inOrder;
  return h_flex().id("machine-status").min_w(0).h(18).px(6).gap(3).items_center().rounded(6)
    .text_size(10).whitespace_nowrap()
    .bg(worst === "ok" ? ink(t, 0.05) : alpha(color, 0.15)).text_color(worst === "ok" ? t.muted : color)
    .when(notes.length > 1, (e) => e.tooltip(notes.join(" · ")))
    .when(worst !== "ok", (e) => e.child(icon(ICON.alert, 10)))
    .child(div().min_w(0).truncate().child(text));
}

/** O botão pequeno da barra (22 px, raio 6). */
function small(t, id, tip, onClick, ...kids) {
  return h_flex().id(id).flex_none().h(22).px(7).gap(3).items_center().justify_center().rounded(6).text_size(10.5)
    .bg(ink(t, 0.06)).text_color(t.muted).cursor_pointer().tooltip(tip)
    .hover((s) => s.bg(ink(t, 0.1)).text_color(t.foreground))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick(cx);
    })
    .children(kids);
}

export function machineCard(t, data, actions, _opts = {}) {
  const snap = data?.snap ?? null;
  const m = snap?.machine ?? null;
  if (!m || snap?.machinePrefs?.show === false) return null;
  const cells = cellsOf(m);
  if (!cells.length) return null;
  const notes = notesOf(m);
  const worst = worstOf(m);
  const openManager = () => (actions?.openManager ?? ((tab) => currentService()?.openManager?.(tab)))("machine");
  // aberto, o cartão pede o "O que pesa" ao serviço (lido a cada 30 s enquanto isto se repete)
  if (ui.open) currentService()?.machine?.want?.();
  const bar = h_flex().id("machine-bar").h(BAR_H).gap(8).items_center()
    .child(h_flex().flex_none().gap(5).items_center().text_size(11).font_semibold().text_color(t.muted).tooltip(T.titleTip)
      .child(icon(ICON.cpu, 12))
      .child(div().child(T.title)))
    .child(div().flex_1().min_w(0).flex().items_center().child(status(t, m, notes)))
    .child(small(t, "machine-more", ui.open ? T.lessTip : T.moreTip, (cx) => {
      ui.open = !ui.open;
      cx.notify();
    }, div().child(ui.open ? T.less : T.more), icon(ui.open ? ICON.up : ICON.down, 10)))
    .child(small(t, "machine-open", T.open, () => openManager(), icon(ICON.open, 10)));
  const more = v_flex().id("machine-more-inner").gap(9).pb(8)
    .child(tiles(t, cells))
    .when(Boolean(trends(t, m, cells)), (e) => e.child(trends(t, m, cells)))
    .child(heaviest(t, snap.machineDetail ?? null, openManager));
  const inner = v_flex().id("machine-card-inner").px(10).rounded(10)
    .bg(ink(t, 0.035)).border_1().border_color(worst === "crit" ? alpha(t.ansi1, 0.45) : ink(t, 0.08))
    .child(bar)
    .child(reveal("machine-more", more, { open: ui.open }));
  return reveal("machine-card", inner);
}
