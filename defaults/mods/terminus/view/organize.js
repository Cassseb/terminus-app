// Terminus · a tela `organize` (pacote G2): a prévia do "Organizar" (o nome e a ordem das abas de um grupo).
// Uma função pura (t, dados, ações, { compact, width }) que devolve o elemento, ou null enquanto não há o que
// mostrar. O registro das telas está em screens.js; quem hospeda (a tela de Grupos, G4, e a caixa do grupo, G1)
// guarda o estado e passa em `dados.organize`:
//
//   dados.organize = { groupId, plan: { plan, order } | null, busy?, result?: { renamed, moved } | null, error?: string | null }
//        `plan` é o que o pedido `decor.organize { group, dryRun: true }` devolveu (decor.js: planOrganize);
//        `result` é o que ele devolveu ao fazer de verdade. Sem `plan`, nem `result`, nem `error`: nada a mostrar.
//   ações.organizeGo(groupId)    faz o Organizar (sem ela, vale `request('decor.organize', { group })`)
//   ações.organizeCancel()       fecha a prévia
//
// A tela nunca renomeia nem move nada: só mostra. Quem faz é o pedido `decor.organize` (units/decor.js).

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { T } from "../texts/organize.js";
import { chip } from "./parts.js";

const reason = (why) => (why ? T.why[why] ?? why : null);

/** Cada sessão do plano, numa linha: a etiqueta (renomeia, já está, fica), o nome e o porquê. */
function row(t, it) {
  const tag = it.action === "rename" ? chip(T.tagRename, t.accent, t) : it.action === "ok" ? chip(T.tagKeep, t.ansi2, t) : chip(T.tagSkip, t.dim, t);
  const detail = it.action === "rename" ? T.rename(it.from, it.to) : reason(it.why);
  return h_flex().id(`org-${it.sessionId}`).gap(8).items_center().min_h(22)
    .child(tag)
    .child(div().min_w(0).truncate().text_size(12).text_color(it.action === "skip" ? t.muted : t.foreground).child(`${it.leader ? "★ " : ""}${it.name}`))
    .when(Boolean(detail), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(`· ${detail}`)));
}

function orderLine(t, o) {
  const text = o.why ? T.orderKept(o.spaceName || o.space, reason(o.why)) : o.moves ? T.moves(o.spaceName || o.space, o.moves) : T.inPlace(o.spaceName || o.space);
  return div().id(`org-order-${o.group}-${o.space}`).text_size(11).text_color(t.dim).truncate().child(text);
}

const button = (t, id, label, onClick, { primary = false, disabled = false } = {}) => {
  const el = h_flex().id(id).px(10).py(5).rounded(6).border_1().items_center().flex_none().text_size(12).font_medium()
    .border_color(primary && !disabled ? t.solid : t.input).bg(primary && !disabled ? t.solid : t.raised)
    .text_color(primary && !disabled ? t.solid_foreground : t.foreground).child(label);
  if (disabled) return el.opacity(0.45);
  return el.cursor_pointer().hover((e) => e.opacity(0.88)).on_click((_e, cx) => onClick(cx));
};

export function organizeView(t, data, actions, _opts = {}) {
  const o = data?.organize;
  if (!o || (!o.plan && !o.result && !o.error && !o.busy)) return null;
  const box = v_flex().id(`organize-${o.groupId ?? "all"}`).gap(8).p(10).rounded(8).border_1().border_color(t.border).bg(t.surface);
  box.child(div().text_size(12.5).font_semibold().text_color(t.foreground).child(T.title));

  if (o.error) {
    box.child(div().text_size(12).text_color(t.blocked).child(T.errors[o.error] ?? o.error));
  } else if (o.result) {
    box.child(div().text_size(12).text_color(t.muted).child(T.done(o.result.renamed ?? 0, o.result.moved ?? 0)));
  } else if (!o.plan) {
    box.child(div().text_size(12).text_color(t.dim).child(T.loading));
  } else {
    const plan = o.plan.plan ?? [];
    const order = o.plan.order ?? [];
    const work = plan.filter((p) => p.action === "rename").length + order.filter((x) => !x.why && x.moves).length;
    box.child(div().text_size(11.5).text_color(t.muted).child(T.what));
    if (!plan.length) box.child(div().text_size(12).text_color(t.dim).child(T.nothing));
    else {
      box.child(v_flex().gap(2).children(plan.map((it) => row(t, it))));
      box.child(v_flex().gap(2).children(order.map((x) => orderLine(t, x))));
    }
    const go = () => (actions?.organizeGo ? actions.organizeGo(o.groupId) : actions?.request?.("decor.organize", { group: o.groupId }));
    box.child(
      h_flex().gap(6).items_center().justify_end()
        .child(button(t, "org-cancel", T.cancel, () => actions?.organizeCancel?.(), { disabled: Boolean(o.busy) }))
        .child(button(t, "org-go", o.busy ? T.busy : T.go(work), go, { primary: true, disabled: Boolean(o.busy) || work === 0 })),
    );
    return box;
  }
  return box.child(h_flex().justify_end().child(button(t, "org-close", T.cancel, () => actions?.organizeCancel?.())));
}
