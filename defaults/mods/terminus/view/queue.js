// Terminus · a peça `queue` (pacote T1): a fila de ações com "cancelar" (`job.cancel`) — o cartão "Na fila" do
// TriggersScreen.tsx e do GroupsScreen.tsx do Terminus em Electron (0.2.56): cada ação com o que ela é, a sessão
// e por que ainda espera ("espera a sessão terminar o que está fazendo").
//
// Toda tela é uma função pura (3.9): `queueView(t, dados, ações, opções)`.
//   dados    { snap, now? }                   a fila vem em `snap.automation.jobs` (a parte `automation`, G1)
//   ações    { request(op, payload) }         sem ela, o pedido vai direto ao serviço único
//   opções   { sessionIds?, bare?, title?, hint?, id? }
//            sessionIds  só as ações dessas sessões (a caixa de um grupo, G4)
//            bare        só a lista, sem o cartão em volta (quem chama põe o dele)
//            id          o prefixo dos ids; um por lugar onde a fila aparece (cada um guarda a sua lista anterior)
// Devolve null quando a fila (filtrada) está vazia e nada está saindo.
//
// No espelho (decisão D1) a fila do Terminus (Electron) aparece só para ler: "cancelar" só nas ações deste
// Terminus (as que o dono mandou daqui, `mine`); as do Electron dizem de quem são. Parado, nada se cancela.
//
// Movimento (nativo): a linha nova cresce em altura e aparece; a que sai (cancelada, ou porque rodou) fecha a
// altura e some, e as de baixo sobem junto — nada pula. Cancelar fecha a linha na hora e só então pede; a falha
// a reabre, com a frase embaixo.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { currentService } from "../service.js";
import { T } from "../texts/triggers.js";
import { queueRows, withGhosts } from "./triggers-calc.js";
import { ICON, FADE_OUT_MS, GHOST_MS, card, link, reveal, forgetReveal } from "./triggers-ui.js";

/** O estado das linhas: as que estão saindo, o erro de cada uma, e a lista anterior de cada lugar (`id`). */
const ui = { leaving: new Set(), errors: new Map(), places: new Map() };

function requestOf(actions) {
  if (typeof actions?.request === "function") return actions.request;
  return (op, payload) => {
    const svc = currentService();
    return svc ? svc.request(op, payload) : Promise.resolve({ error: T.loading });
  };
}

function cancel(actions, id, cx) {
  ui.leaving.add(id);
  ui.errors.delete(id);
  cx.notify();
  // a linha fecha primeiro (a ação some da fila no retrato seguinte)
  cx.timer.after(FADE_OUT_MS, (cx) => {
    cx.spawn(async (cx) => {
      let r;
      try {
        r = await requestOf(actions)("job.cancel", { id });
      } catch (e) {
        r = { error: String(e?.message ?? e) };
      }
      if (r?.error) {
        ui.leaving.delete(id);
        ui.errors.set(id, r.error);
      }
      cx.notify();
    });
  });
}

function whose(t, r, prefix, actions, leaving) {
  if (r.cancellable) return link(t, `${prefix}-${r.id}-cancel`, T.cancel, (cx) => cancel(actions, r.id, cx), { disabled: leaving });
  if (r.electron) return div().id(`${prefix}-${r.id}-whose`).flex_none().text_size(11).text_color(t.dim).tooltip(T.queueElectronTip).child(T.queueElectron);
  return null;
}

function row(t, r, actions, prefix, gone) {
  const leaving = gone || ui.leaving.has(r.id);
  const err = gone ? null : ui.errors.get(r.id);
  const side = whose(t, r, prefix, actions, leaving);
  const line = h_flex().gap(6).items_start().min_w(0).text_size(12)
    .child(div().pt(3).flex_none().text_color(t.accent).child(svg(ICON.bolt).size(10)))
    .child(div().flex_1().min_w(0).text_color(t.foreground)
      .child(h_flex().flex_wrap().gap(4).items_baseline()
        .child(div().child(`${r.label} →`))
        .child(div().font_semibold().child(r.name))
        .when(Boolean(r.reason), (e) => e.child(div().text_color(t.muted).child(`· ${r.reason}`)))))
    .when(Boolean(side), (e) => e.child(side));
  const inner = v_flex().id(`${prefix}-${r.id}-row`).gap(2).pb(6)
    .child(line)
    .when(Boolean(err), (e) => e.child(div().pl(16).text_size(11.5).text_color(t.ansi1).child(err)));
  return reveal(`${prefix}-${r.id}`, inner, { open: !leaving });
}

/**
 * A fila, com cancelar.
 * @returns o elemento, ou null quando não há nada na fila (nem saindo).
 */
export function queueView(t, data, actions, opts = {}) {
  const snap = data?.snap;
  const auto = snap?.automation;
  const prefix = opts.id ?? "queue";
  const place = ui.places.get(prefix) ?? {};
  ui.places.set(prefix, place);
  const rows = auto ? queueRows(auto, snap.sessions ?? [], { sessionIds: opts.sessionIds ?? null }) : [];
  // o que saiu da fila larga o estado
  const live = new Set((auto?.jobs ?? []).map((j) => j.id));
  for (const id of [...ui.leaving]) if (!live.has(id)) ui.leaving.delete(id);
  for (const id of [...ui.errors.keys()]) if (!live.has(id)) ui.errors.delete(id);
  const shown = withGhosts(place, rows, (r) => r.id, data?.now ?? Date.now(), GHOST_MS);
  // quem saiu de vez não guarda a altura (os ids das ações não voltam)
  for (const k of place.dropped ?? []) if (!place.order.includes(k)) forgetReveal(`${prefix}-${k}`);
  place.dropped = place.order.slice();
  if (!shown.length) {
    forgetReveal(`${prefix}-box`);
    return null;
  }
  const list = v_flex().id(`${prefix}-list`).max_h(240).overflow_y_scrollbar()
    .children(shown.map((o) => row(t, o.item, actions, prefix, o.gone)));
  if (opts.bare) return list;
  const count = rows.length;
  const title = h_flex().gap(5).items_center()
    .child(div().child(opts.title ?? T.queueTitle))
    .child(div().px(5).min_w(16).h(16).flex().items_center().justify_center().rounded(8).text_size(10.5).font_bold()
      .text_color(t.muted).bg(t.raised).child(String(Math.max(count, 1))));
  // o cartão inteiro também entra e sai pela altura: a última ação saindo fecha o cartão junto
  return reveal(`${prefix}-box`, card(t, `${prefix}-card`, title, { hint: opts.hint === undefined ? T.queueHint : opts.hint }, [list]), { open: count > 0 });
}
