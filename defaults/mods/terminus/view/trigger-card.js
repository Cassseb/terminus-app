// Terminus · a peça `trigger-card` (pacote T1): o cartão do gatilho que pede confirmação — o TriggerCard.tsx do
// Terminus em Electron (0.2.56): o que bateu ("Contexto chegou a 82%"), há quanto tempo, a frase do gatilho, a
// pergunta ("Rodar /compact em berger02?"), as sessões com o valor de cada uma (a que fechou, riscada) e Rodar
// agora / Ignorar (`notice.run` / `notice.dismiss`). Com vários, um de cada vez, com ‹ 1 de 3 ›. "Gatilhos" abre a
// aba Gatilhos do gerenciador já no gatilho deste aviso.
//
// Toda tela é uma função pura (3.9): `triggerCard(t, dados, ações, { compact, width, noticeId, id, inset })`.
//   dados    { snap, now }        os avisos vêm em `snap.automation.notices` (o `view` do motor, G1)
//   ações    { request(op, payload), openManager(tab) }   sem elas, as do serviço único
//   noticeId mostra esse aviso (o notch desenha o item 'trigger' da `svc.attention` que está na frente)
//   id       o prefixo dos ids e do estado (um por lugar: o painel e o notch podem desenhar ao mesmo tempo)
//   inset    [x, embaixo]: a margem em volta, dentro da caixa que abre e fecha (o painel usa [8, 4])
// Devolve null quando não há aviso (nem um saindo).
//
// No espelho e no parado (decisão D1) os avisos são os do Terminus (Electron), SÓ PARA LER: sem Rodar agora nem
// Ignorar (nem o ×), com a frase de quem decide.
//
// Movimento (nativo): o cartão entra crescendo em altura e aparecendo; Rodar agora (deu certo) e Ignorar tiram o
// aviso na hora — o próximo entra no lugar (a altura anda até a dele, o conteúdo aparece suave) ou, se era o último,
// o cartão fecha a altura e o que vem embaixo sobe junto. A falha reabre o aviso, com a frase embaixo.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { currentService } from "../service.js";
import { T } from "../texts/triggers.js";
import { ago } from "./parts.js";
import { pickNotice, noticeQuestion, accessOf } from "./triggers-calc.js";
import { ICON, FADE_OUT_MS, GHOST_MS, alpha, ink, button, iconButton, fadeIn, nextPass, reveal, forgetReveal, stop } from "./triggers-ui.js";

/** O estado de cada lugar: a posição no pager, o andamento de cada aviso e o último desenhado (o que fecha). */
const places = new Map();
const placeOf = (id) => {
  let p = places.get(id);
  if (!p) places.set(id, (p = { index: 0, status: new Map(), leaving: new Set(), last: null, ghostUntil: 0 }));
  return p;
};

function requestOf(actions) {
  if (typeof actions?.request === "function") return actions.request;
  return (op, payload) => {
    const svc = currentService();
    return svc ? svc.request(op, payload) : Promise.resolve({ error: T.loading });
  };
}

/**
 * Abre a aba Gatilhos do gerenciador no gatilho `triggerId`: o serviço guarda a escolha (`svc.triggersSelected`,
 * e o evento `triggers.select`), que a tela de Gatilhos lê ao desenhar.
 */
export function openTrigger(triggerId, actions = null) {
  const svc = currentService();
  if (svc && triggerId) {
    svc.triggersSelected = triggerId;
    svc.emit?.("triggers.select", { triggerId });
  }
  if (typeof actions?.openManager === "function") actions.openManager("triggers");
  else svc?.openManager?.("triggers");
}

/** Rodar agora: pede; deu certo, o aviso sai (o próximo entra); deu errado, fica com a frase. */
function run(place, actions, n, cx) {
  place.status.set(n.id, { kind: "sending" });
  cx.notify();
  cx.spawn(async (cx) => {
    let r;
    try {
      r = await requestOf(actions)("notice.run", { id: n.id });
    } catch (e) {
      r = { error: String(e?.message ?? e) };
    }
    if (r?.error) place.status.set(n.id, { kind: "error", text: r.error });
    else {
      place.status.delete(n.id);
      place.leaving.add(n.id);
    }
    cx.notify();
  });
}

/** Ignorar: sai na hora (o próximo entra) e o pedido vai logo depois; a falha o traz de volta. */
function dismiss(place, actions, n, cx) {
  place.leaving.add(n.id);
  place.status.delete(n.id);
  cx.notify();
  cx.timer.after(FADE_OUT_MS, (cx) => {
    cx.spawn(async (cx) => {
      let r;
      try {
        r = await requestOf(actions)("notice.dismiss", { id: n.id });
      } catch (e) {
        r = { error: String(e?.message ?? e) };
      }
      if (r?.error) {
        place.leaving.delete(n.id);
        place.status.set(n.id, { kind: "error", text: r.error });
      }
      cx.notify();
    });
  });
}

/** Um chip de sessão: o nome e o valor; a fechada, riscada e apagada. */
function sessionChip(t, prefix, n, s) {
  return h_flex().id(`${prefix}-${n.id}-s-${s.id}`).flex_none().gap(4).px(8).h(21).items_center().rounded(7).text_size(11)
    .bg(ink(t, 0.05)).text_color(t.muted)
    .when(!s.online, (e) => e.opacity(0.5).line_through().tooltip(T.card.closedTip))
    .child(div().child(s.name))
    .child(div().font_semibold().text_color(t.foreground).child(s.value));
}

function pager(t, prefix, place, pick) {
  const step = (d) => (_e, cx) => {
    cx.stop_propagation();
    place.index = (pick.index + d + pick.total) % pick.total;
    cx.notify();
  };
  const arrow = (id, icon, d, tip) => div().id(id).size(20).rounded(6).flex().items_center().justify_center().text_color(t.foreground)
    .cursor_pointer().hover((s) => s.bg(ink(t, 0.08))).on_mouse_down("left", stop).on_click(step(d)).tooltip(tip).child(svg(icon).size(11));
  return h_flex().gap(4).items_center().flex_none().text_size(11).text_color(t.muted)
    .child(arrow(`${prefix}-prev`, ICON.left, -1, T.card.prev))
    .child(div().min_w(34).text_center().child(T.card.pager(pick.index + 1, pick.total)))
    .child(arrow(`${prefix}-next`, ICON.right, 1, T.card.next));
}

/** O miolo de um aviso (o que troca quando o pager anda ou um aviso sai). */
function content(t, prefix, place, actions, n, pick, editable, now, compact) {
  const st = place.status.get(n.id) ?? { kind: "idle" };
  const sending = st.kind === "sending";

  const head = h_flex().gap(10).items_start().min_w(0)
    .child(v_flex().flex_1().min_w(0).gap(4)
      .child(h_flex().gap(6).items_center().min_w(0)
        .child(div().flex_none().text_color(t.accent).child(svg(ICON.bolt).size(13)))
        .child(div().min_w(0).truncate().text_size(13).font_semibold().text_color(t.foreground).child(n.title))
        .child(div().flex_none().text_size(12).text_color(t.muted).child(`· ${ago(n.at, now)}`)))
      .child(div().pl(19).text_size(11).text_color(t.muted).child(n.text ?? "")))
    .child(h_flex().gap(8).items_center().flex_none()
      .when(pick.total > 1, (e) => e.child(pager(t, prefix, place, pick)))
      .child(button(t, `${prefix}-${n.id}-open`, T.card.triggers, () => openTrigger(n.triggerId, actions), { card: true, icon: ICON.edit, tip: T.card.triggersTip }))
      .when(editable, (e) => e.child(iconButton(t, `${prefix}-${n.id}-x`, ICON.x, (cx) => dismiss(place, actions, n, cx), { tip: T.card.ignore, size: 24 }))));

  const acts = editable
    ? h_flex().gap(8).items_center().flex_wrap()
      .child(button(t, `${prefix}-${n.id}-run`, sending ? T.running : T.runNow, (cx) => run(place, actions, n, cx), { primary: true, card: true, icon: ICON.bolt, disabled: sending }))
      .child(button(t, `${prefix}-${n.id}-ignore`, T.card.ignore, (cx) => dismiss(place, actions, n, cx), { card: true, disabled: sending }))
      .when(!compact, (e) => e.child(div().min_w(0).flex_1().text_size(11).text_color(t.dim).child(T.card.hint)))
    : h_flex().id(`${prefix}-${n.id}-why`).gap(6).items_center().text_size(11.5).text_color(t.muted)
      .child(svg(ICON.alert).size(11).flex_none())
      .child(div().min_w(0).child(T.card.mirrorWhy));

  const body = v_flex().gap(10)
    .child(div().text_size(13).font_semibold().text_color(t.foreground).child(noticeQuestion(n)))
    .when((n.sessions ?? []).length > 0, (e) => e.child(h_flex().flex_wrap().gap(6).children(n.sessions.map((s) => sessionChip(t, prefix, n, s)))))
    .child(acts)
    .when(compact && editable, (e) => e.child(div().text_size(11).text_color(t.dim).child(T.card.hint)))
    .when(st.kind === "error", (e) => e.child(div().text_size(11.5).text_color(t.ansi1).child(st.text)));

  return fadeIn(v_flex().id(`${prefix}-${n.id}`).gap(11).min_w(0).child(head).child(body), `${prefix}:${n.id}`);
}

/**
 * O cartão do gatilho a confirmar.
 * @returns o elemento, ou null quando nenhum gatilho espera a sua confirmação.
 */
export function triggerCard(t, data, actions, opts = {}) {
  const prefix = opts.id ?? "tcard";
  const place = placeOf(prefix);
  const snap = data?.snap;
  const auto = snap?.automation;
  const notices = auto?.notices ?? [];
  const now = data?.now ?? Date.now();
  for (const id of [...place.status.keys()]) if (!notices.some((n) => n.id === id)) place.status.delete(id);
  for (const id of [...place.leaving]) if (!notices.some((n) => n.id === id)) place.leaving.delete(id);
  const visible = notices.filter((n) => !place.leaving.has(n.id));
  const pick = pickNotice(visible, { noticeId: opts.noticeId ?? null, index: place.index });
  const { editable } = accessOf(auto);
  const compact = opts.compact === true;
  nextPass();

  let inner;
  let open = true;
  if (pick) {
    place.index = pick.index;
    place.last = { notice: pick.notice, pick, editable };
    place.ghostUntil = 0;
    inner = content(t, prefix, place, actions, pick.notice, pick, editable, now, compact);
  } else {
    // nada a mostrar: o último fecha a altura por um instante (o que vem embaixo sobe junto), depois sai
    if (!place.last) return null;
    if (!place.ghostUntil) place.ghostUntil = now + GHOST_MS;
    if (now >= place.ghostUntil) {
      place.last = null;
      place.ghostUntil = 0;
      forgetReveal(`${prefix}-box`);
      return null;
    }
    open = false;
    inner = content(t, prefix, place, actions, place.last.notice, place.last.pick, place.last.editable, now, compact);
  }

  const box = v_flex().id(`${prefix}-card`).p(compact ? 10 : 12).rounded(compact ? 8 : 10).min_w(0)
    .bg(t.surface).border_1().border_color(alpha(t.accent, 0.35))
    .on_mouse_down("left", stop)
    .child(inner);
  // a margem de quem põe o cartão vai DENTRO da caixa que fecha (senão sobraria quando ele fecha)
  const [x, bottom] = Array.isArray(opts.inset) ? opts.inset : [0, 0];
  const body = x || bottom ? div().id(`${prefix}-inset`).px(x).pb(bottom).child(box) : box;
  return reveal(`${prefix}-box`, body, { open });
}
