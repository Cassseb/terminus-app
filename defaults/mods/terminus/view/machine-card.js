// Terminus · a tela `machine-card` (pacote S1): o cartão da máquina — o `MachineBlock` do Machine.tsx do Electron
// (0.2.56; styles.css: .mach-bar, .mach-bar-metrics, .mach-trend, .mach-inline-*). Em cima, a linha da barra: o
// título "Máquina" (no painel compacto quem o diz é o título do bloco, e o cartão vem sem ele), a pílula do pior
// nível (a nota do que aperta, ou "em ordem"), "Mais" e o botão que abre a aba Máquina. Embaixo, sempre à vista, os
// recursos em duas colunas — memória, compromisso no Windows, swap no Mac e no Linux, discos sem repetir, CPU —, cada
// um com o número na cor do nível e uma barrinha de 3 px. "Mais" abre (a altura corre, sem pulo) a tendência da última
// meia hora de cada um e as sessões que mais pesam, com o atalho para o painel completo; "Menos" recolhe.
//
// Toda tela é uma função pura (t, dados, ações, { compact, width, where, titled }) que devolve o elemento, ou null
// enquanto não há o que mostrar (antes da 1ª amostra, ou com "Mostrar no painel" desligado).
//   dados   { snap, now }       o retrato: snap.machine (o `machineView`), snap.machinePrefs ({ show, alerts }),
//                               snap.machineDetail (as sessões que pesam, só lido com o cartão aberto)
//   ações   { openManager(tab) }  sem ela, o serviço único (service.js) abre a aba
//   where   a superfície ("panel", "notch"): o aberto/fechado e as medidas são de cada uma — o painel e o notch
//           desenham no mesmo contexto, e uma medida de largura dividida entre os dois repintaria sem parar
//   titled  false: sem o título na linha da barra (o bloco do painel compacto já o tem)
//
// Movimento: o cartão nasce crescendo e "Mais" abre e fecha pela altura e a opacidade (`reveal`), as barras correm até
// o valor novo (`transition` de width): tudo nativo do gpui-kit, nada anima por timer. A tendência é um traço só por
// recurso (o `PathBuilder` do gpui), refeito quando chega ponto novo.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { currentService } from "../service.js";
import { T } from "../texts/machine.js";
import { reveal, stop } from "./triggers-ui.js";
import { palette, alpha, ago } from "./parts.js";
import { cellsOf, notesOf, worstOf } from "./machine-calc.js";
import { meter, icon, trace, ICON } from "./machine-ui.js";

/** Aberto ou fechado, por superfície (a tela é uma função pura; o estado mora aqui no módulo). */
const ui = new Map();
const stateOf = (where) => {
  let s = ui.get(where);
  if (!s) ui.set(where, (s = { open: false }));
  return s;
};
/** A altura mínima da linha da barra (o `.mach-bar-row`). */
export const BAR_H = 24;
/** A tendência: o tamanho do traço de cada recurso (o `Spark` do Electron). */
export const SPARK_W = 60;
export const SPARK_H = 14;
/** O verde da barrinha "em ordem" (o `.bar-fill.lvl-ok` do Electron é fixo, não o verde da paleta). */
export const OK_GREEN = "#10b981";
const HISTORY_KEY = { mem: "mem", commit: "commit", cpu: "cpu" };

/** A cor de cada nível no cartão: as do Electron (o --mid e o --high), o verde fixo para "em ordem". */
const tone = (c, level) => (level === "crit" ? c.high : level === "warn" ? c.mid : OK_GREEN);
const ink = (c, a) => alpha(c.ink, a);

/** Os recursos em duas colunas (o `.mach-bar-metrics`: gap 6 × 10); a última fileira pode ficar com um só. */
function metrics(c, cells, sfx) {
  const rows = [];
  for (let i = 0; i < cells.length; i += 2) rows.push(cells.slice(i, i + 2));
  return v_flex().id(`machine-metrics${sfx}`).gap(6).pt(8)
    .children(rows.map((row) => h_flex().gap(10).items_start()
      .children(row.map((x) => metric(c, x, sfx)))
      .when(row.length === 1, (e) => e.child(div().flex_1().min_w(0)))));
}

/** Um recurso (o `.mach-metric-item`): o nome e o número, e a barrinha de 3 px (no mínimo 4%, como lá). */
function metric(c, x, sfx) {
  const color = tone(c, x.level);
  return v_flex().id(`machine-tile-${x.key}${sfx}`).flex_1().min_w(0).gap(3).tooltip(x.title)
    .child(h_flex().gap(4).items_baseline().min_w(0).text_size(10.5)
      .child(div().flex_1().min_w(0).truncate().text_color(c.muted).child(x.label))
      .child(div().flex_none().font_semibold().text_color(x.level === "ok" ? c.text : color).child(x.value)))
    .child(meter(null, `machine-bar-${x.key}${sfx}`, x.pct, color, { height: 3, floor: 4, track: ink(c, 0.07), radius: 2 }));
}

/** A tendência de cada recurso (o `.mach-trend`: 84 px de nome, o detalhe, 60 px de traço). */
function trends(c, m, cells, sfx) {
  const h = m.history ?? [];
  return v_flex().id(`machine-trends${sfx}`).children(cells.map((x) => {
    const color = tone(c, x.level);
    const values = HISTORY_KEY[x.key] ? h.map((p) => p[HISTORY_KEY[x.key]]) : null;
    const line = values ? trace(`machine-spark-${x.key}${sfx}`, values, SPARK_W, SPARK_H, alpha(color, 0.8)) : null;
    return h_flex().id(`machine-trend-${x.key}${sfx}`).gap(8).py(2).items_center().min_w(0).text_size(11)
      .when(Boolean(line), (e) => e.tooltip(T.trendTip(x.label)))
      .child(div().flex_none().w(84).truncate().text_color(c.text).child(x.label))
      .child(div().flex_1().min_w(0).truncate().text_color(x.level === "ok" ? c.muted : color).child(x.detail))
      .child(div().id(`machine-spark-box-${x.key}${sfx}`).flex_none().w(SPARK_W).h(SPARK_H).when(Boolean(line), (e) => e.child(line)));
  }));
}

/** As sessões que mais pesam (as 4 primeiras), o atalho para o painel completo e de quando é a leitura (o `CompactDetail`). */
function heaviest(c, d, now, open, sfx) {
  const box = v_flex().id(`machine-heavy${sfx}`).pt(8);
  const quiet = (text) => box.child(div().text_size(10.5).font_semibold().text_color(c.muted).child(text));
  if (!d || (d.reading && !d.at)) return quiet(T.reading);
  const sessions = d.sessions ?? [];
  if (d.error && !sessions.length) return quiet(d.error || T.readFailed);
  if (sessions.length) {
    box.child(div().pb(5).text_size(10.5).font_semibold().text_color(c.muted).tooltip(T.heaviestTip).child(T.heaviest));
    box.child(v_flex().gap(3).children(sessions.slice(0, 4).map((s) => {
      const sub = (s.heavy ?? []).map((h) => `${h.label} (${T.gb(h.mb)})`).join(" · ");
      return v_flex().id(`machine-heavy-${s.id}${sfx}`).gap(1).px(6).py(3).rounded(5).bg(ink(c, 0.025)).min_w(0)
        .child(h_flex().gap(6).items_center().min_w(0).text_size(11)
          .child(div().flex_1().min_w(0).truncate().font_medium().text_color(c.text).tooltip(s.name).child(s.name))
          .child(div().flex_none().text_size(10.5).text_color(c.muted).child(T.gb(s.mb))))
        .when(Boolean(sub), (e) => e.child(div().min_w(0).truncate().text_size(9.5).text_color(c.muted).tooltip(sub).child(sub)));
    })));
  }
  box.child(h_flex().id(`machine-full${sfx}`).mt(8).w_full().gap(5).items_center().justify_center().px(8).py(5).rounded(6)
    .bg(ink(c, 0.04)).border_1().border_color(ink(c, 0.08)).text_size(10.5).font_medium().text_color(c.text2)
    .cursor_pointer().tooltip(T.fullTip)
    .hover((s) => s.bg(ink(c, 0.08)).border_color(ink(c, 0.14)).text_color(c.text))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      open();
    })
    .child(icon(ICON.open, 11))
    .child(div().min_w(0).truncate().child(T.fullPanel(sessions.length, d.apps?.length ?? 0))));
  if (d.at) box.child(div().pt(4).px(2).text_size(11).text_color(c.muted).child(T.readAt(ago(d.at, now))));
  return box;
}

/** A pílula do estado (o `.mach-bar-status`): a nota do pior nível, com o alerta, ou "em ordem". */
function status(c, m, notes, sfx) {
  const worst = worstOf(m);
  const color = tone(c, worst);
  const bad = worst !== "ok";
  return h_flex().id(`machine-status${sfx}`).min_w(0).px(6).py(1).gap(3).items_center().rounded(6)
    .text_size(10).whitespace_nowrap()
    .bg(bad ? alpha(color, 0.15) : ink(c, 0.05)).text_color(bad ? color : c.muted)
    .when(bad, (e) => e.font_semibold().child(icon(ICON.alert, 10)))
    .when(notes.length > 0, (e) => e.tooltip(T.statusTip(notes)))
    .child(div().min_w(0).truncate().child(notes.length ? notes[0] : T.inOrder));
}

/** O botão pequeno da barra (22 px, raio 6): "Mais" com o texto, ↗ quadrado. */
function small(c, id, tip, onClick, kids, { square = false, a = 0.06 } = {}) {
  return h_flex().id(id).flex_none().h(22).when(square, (e) => e.w(22)).when(!square, (e) => e.px(7))
    .gap(3).items_center().justify_center().rounded(6).text_size(10.5).font_medium()
    .bg(ink(c, a)).text_color(c.muted).cursor_pointer().tooltip(tip)
    .hover((s) => s.bg(ink(c, 0.1)).text_color(c.text))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick(cx);
    })
    .children(kids);
}

export function machineCard(t, data, actions, opts = {}) {
  const snap = data?.snap ?? null;
  const m = snap?.machine ?? null;
  if (!m || snap?.machinePrefs?.show === false) return null;
  const cells = cellsOf(m);
  if (!cells.length) return null;
  const now = data?.now ?? Date.now();
  const where = opts.where ?? "panel";
  const sfx = where === "panel" ? "" : `-${where}`;
  const st = stateOf(where);
  const c = palette(t);
  const notes = notesOf(m);
  const worst = worstOf(m);
  const openManager = () => (actions?.openManager ?? ((tab) => currentService()?.openManager?.(tab)))("machine");
  // aberto, o cartão pede o "O que pesa" ao serviço (lido a cada 30 s enquanto isto se repete)
  if (st.open) currentService()?.machine?.want?.();
  const bar = h_flex().id(`machine-bar${sfx}`).min_h(BAR_H).gap(8).items_center()
    .child(h_flex().flex_1().min_w(0).gap(6).items_center()
      .when(opts.titled !== false, (e) => e.child(h_flex().flex_none().gap(5).items_center().text_size(11).font_semibold().text_color(c.text2).tooltip(T.titleTip)
        .child(icon(ICON.cpu, 12))
        .child(div().child(T.title))))
      .child(status(c, m, notes, sfx)))
    .child(h_flex().flex_none().gap(4).items_center()
      .child(small(c, `machine-more${sfx}`, st.open ? T.lessTip : T.moreTip, (cx) => {
        st.open = !st.open;
        cx.notify();
      }, [div().child(st.open ? T.less : T.more), icon(st.open ? ICON.up : ICON.down, 10)]))
      .child(small(c, `machine-open${sfx}`, T.open, () => openManager(), [icon(ICON.open, 10)], { square: true, a: 0.05 })));
  const more = v_flex().id(`machine-more-inner${sfx}`)
    .child(div().pt(8).child(trends(c, m, cells, sfx)))
    .child(heaviest(c, snap.machineDetail ?? null, now, openManager, sfx));
  const inner = v_flex().id(`machine-card-inner${sfx}`).px(10).pt(8).pb(st.open ? 10 : 8).rounded(10)
    .bg(ink(c, 0.035)).border_1().border_color(worst === "crit" ? alpha(c.high, 0.45) : c.line)
    .child(bar)
    .child(metrics(c, cells, sfx))
    .child(reveal(`machine-more${sfx}`, more, { open: st.open }));
  return reveal(`machine-card${sfx}`, inner);
}
