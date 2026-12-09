// Terminus · a tela `reopen` (pacote G6): "Reabrir" (um membro fora do ar) e "Reabrir todas (N)" (o
// cabeçalho do grupo). Reabrir é sempre uma aba do espaço do grupo (D6): não há mais "onde abrir".
//
// Toda tela é uma função pura (t, dados, ações, { compact, width }) que devolve o elemento, ou null
// enquanto não há o que mostrar (screens.js). Os dados, além dos de sempre ({ snap, mode, attention, now }):
//   member  a linha de um membro do grupo ({ sessionId, name, agent, online, leader, peer }): o botão "Reabrir"
//   group   { id, name, roster: [member…] }: o botão "Reabrir todas (N)" (sem `member`)
//   reopen  o estado do serviço (svc.reopen.state()); sem ele, lê do serviço já ligado
// As ações: `request(op, payload)`; os pedidos são `reopen` e `reopen.all` (units/reopen-core.js). O andamento
// chega pelo estado do serviço (o serviço pede um redesenho a cada mudança): a tela não guarda nada.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { currentService } from "../service.js";
import { reopenModel } from "./reopen-model.js";

// Numa janela, a pressão que o mod não para arrasta a janela: os botões a param.
const stop = (_e, cx) => cx.stop_propagation();

function stateOf(data) {
  if (data?.reopen) return data.reopen;
  try {
    return currentService()?.reopen?.state?.() ?? null;
  } catch {
    return null;
  }
}

/** A frase de estado, na cor do que ela diz. */
function statusLine(t, status, compact) {
  if (!status || status.idle) return null;
  const color = status.bad ? t.blocked : status.ok ? t.done : t.muted;
  return div().text_size(compact ? 10 : 10.5).text_color(color).min_w(0).child(status.text);
}

function button(t, m, actions, compact) {
  const el = h_flex()
    .id(`reopen-${m.kind}-${m.id}`)
    .gap(5)
    .px(compact ? 6 : 8)
    .py(compact ? 2 : 3)
    .rounded(5)
    .border_1()
    .items_center()
    .flex_none()
    .text_size(compact ? 10.5 : 11)
    .font_medium()
    .tooltip(m.tip);
  if (m.disabled || m.busy) return el.border_color(t.border).text_color(t.dim).child(m.label);
  return el
    .border_color(t.accent)
    .text_color(t.accent)
    .cursor_pointer()
    .hover((e) => e.bg(t.hover))
    .on_mouse_down("left", stop)
    .on_click(() => {
      // o resultado (inclusive o erro) volta pelo estado do serviço; aqui só se faz o pedido
      Promise.resolve(actions?.request?.(m.request.op, m.request.payload)).catch(() => {});
    })
    .child(m.label);
}

export function reopenView(t, data, actions, opts = {}) {
  const compact = Boolean(opts?.compact);
  const m = reopenModel({ member: data?.member ?? null, group: data?.group ?? null, mode: data?.mode ?? null, state: stateOf(data) });
  if (!m) return null;
  const line = statusLine(t, m.status, compact);
  // o membro: o estado ao lado do botão (a linha dele já mostra "fora do ar"); o grupo: o andamento embaixo
  if (m.kind === "member") {
    return h_flex().gap(8).items_center().min_w(0).child(div().flex_1().min_w(0).truncate().child(line ?? div().text_size(10.5).text_color(t.dim).child(m.status.text))).child(button(t, m, actions, compact));
  }
  return v_flex().gap(3).min_w(0).child(button(t, m, actions, compact)).when(Boolean(line), (e) => e.child(line));
}
