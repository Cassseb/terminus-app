// Terminus · os gatilhos na linha da sessão e no painel (pacote T1): as peças que o view/sessions.js (do G1, que
// passa à T1 e depois à T2 pela tabela 4.6) põe no painel, para a mudança lá ser de poucas linhas.
//
//   watchChip(t, s, snap)            o valor que o gatilho olha, na linha da sessão: "ϟ Contexto 82%", em âmbar
//                                    quando já passou do limiar (o primeiro gatilho ligado que passou, o que espera
//                                    você antes); o clique abre a aba Gatilhos nesse gatilho. null quando nenhum passou.
//   openModels(sessionId, actions?)  o clique no modelo/esforço da linha: abre a aba Modelo (T2) com a sessão marcada
//                                    — `svc.modelsSelected = { sessionIds: [id] }` e o evento `models.select` (o
//                                    mesmo molde do `svc.groupsSelected` do G4 e do `svc.triggersSelected` daqui).
//   panelTriggerCard(t, snap, now, actions)   o cartão do gatilho que pede confirmação no alto do painel (o
//                                    `trigger-card` com o id do painel), ou null.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { currentService } from "../service.js";
import { T } from "../texts/triggers.js";
import { sessionWatch } from "./triggers-calc.js";
import { triggerCard, openTrigger } from "./trigger-card.js";
import { ICON, alpha, stop } from "./triggers-ui.js";

/** O valor que o gatilho olha, na linha da sessão (ou null). */
export function watchChip(t, s, snap, actions = null) {
  const w = sessionWatch(snap?.automation ?? null, s?.id);
  if (!w) return null;
  const tone = w.waiting ? t.blocked : t.ansi3;
  return h_flex().id(`session-${s.id}-watch`).flex_none().gap(3).items_center().px(5).h(18).rounded(4)
    .bg(alpha(tone, 0.13)).text_size(10.5).text_color(tone).font_medium()
    .tooltip(w.tip).cursor_pointer().hover((e) => e.bg(alpha(tone, 0.22)))
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      openTrigger(w.triggerId, actions);
    })
    .child(svg(ICON.bolt).size(10).flex_none())
    .child(div().child(w.label + (w.more > 0 ? ` +${w.more}` : "")));
}

/** Abre a aba Modelo com a sessão marcada. */
export function openModels(sessionId, actions = null) {
  const svc = currentService();
  if (svc && sessionId) {
    svc.modelsSelected = { sessionIds: [sessionId] };
    svc.emit?.("models.select", { sessionIds: [sessionId] });
  }
  if (typeof actions?.openManager === "function") actions.openManager("models");
  else svc?.openManager?.("models");
}

/** A dica do clique no modelo da linha. */
export const modelTip = T.modelTip;

/** O cartão do gatilho a confirmar no alto do painel (ou null). */
export function panelTriggerCard(t, snap, now, actions = null) {
  return triggerCard(t, { snap, now }, actions, { id: "panel-tcard", inset: [8, 4] });
}
