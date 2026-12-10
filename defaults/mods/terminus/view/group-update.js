// Terminus · a tela `group-update` (pacote S3): o cartão de Atualizações do grupo — o `UpdateBlock` do Groups.tsx do
// Terminus em Electron (0.2.56), com o `.grp-upd` do styles.css e do manager.css dele (os mesmos espaços, raios e tamanhos
// de letra; as cores saem de theme(): o verde-água da marca é o `ansi6`, o verde o `ansi2`, o vermelho de atenção o
// `ansi1`, o apagado o `muted`). O status em pílula ("No rumo", "Atenção", "Parado") e o objetivo do grupo em destaque,
// o resumo embaixo, "Por terminal" com Agora, Depois e Trava de cada sessão, o "Atualizar" como botão de verdade, e a
// engrenagem ⚙ que escolhe, só para este grupo, se atualiza sozinho e se avisa quando chega uma nova.
//
// Toda tela é uma função pura (3.9): `groupUpdate(t, dados, ações, { compact, groupId })`.
//   dados   { snap, mode, now, group }   o grupo do retrato (`snap.automation.groups[…]`, com o `update` que a parte
//           `updates` põe nele e o `roster`); sem `group`, acha-se pelo `groupId`
//   ações   { request(op, payload) → Promise<{ ok } | { error }> }   sem elas, o serviço único. Os pedidos são
//           'updates.run' ({ groupId }) e 'updates.group' ({ groupId, mode?, notify? }) — units/updates-core.js
//   compact `true` dentro de um cartão com título (a coluna lateral da aba Grupos: o `.gd-update`, sem moldura e sem o
//           "ATUALIZAÇÃO"); `false` no painel, com a régua e o título
// Devolve null enquanto o retrato ainda não trouxe o `update` do grupo (o cartão não aparece).
//
// No espelho (o Terminus em Electron aberto) e no parado o Maestro daqui está desligado (D7): o cartão diz de quem é a
// atualização e qual é a regra de lá, sem botão nem engrenagem. O que o Electron resumiu fica só na memória dele.
//
// O movimento é o nativo do gpui-kit: a engrenagem, o corpo (o objetivo e o resumo), "Por terminal" e a linha de erro
// abrem e fecham pela altura medida (`reveal`, view/triggers-ui.js), os botões apagam em opacidade — nada anima por
// timer, e a conta (cardModel) é de view/group-update-calc.js, que roda no Node.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { T } from "../texts/updates.js";
import { cardModel } from "./group-update-calc.js";
import { alpha, ink, stop, reveal, FADE, GHOST_MS } from "./triggers-ui.js";
import { requestOf } from "./members-ui.js";

const REFRESH = "mods/terminus/icons/refresh.svg";
/** Quanto tempo o erro de um pedido fica no cartão. */
const FLASH_MS = 4000;
/** A largura mínima do botão (o rótulo troca de "Atualizar" para "Lendo…" sem mexer no resto da linha). */
const RUN_W = 88;
/** A coluna dos rótulos de Agora, Depois e Trava (o `grid-template-columns: 52px 1fr`). */
const LABEL_W = 52;

// ── O estado de cada cartão (por grupo e superfície) ──────────────────────────────────────────────
const states = new Map();
const stateOf = (id) => states.get(id) ?? states.set(id, { open: false, keepUntil: 0, gear: false, busy: false, err: null, lastErr: "", pick: {} }).get(id);

/** O estado de volta ao começo (os testes; e quando o gerenciador fecha de vez). */
export const resetGroupUpdate = () => states.clear();

/** A cor do status (o `--upd` do Electron): verde no rumo, vermelho em atenção, apagado parado, verde-água sem resumo. */
export const toneColor = (t, tone) => (tone === "ok" ? t.ansi2 : tone === "warn" ? t.ansi1 : tone === "idle" ? t.muted : t.ansi6);

/** Mostra o erro de um pedido por um tempo (o `flash` do painel do Electron). */
function flash(st, text, cx) {
  st.err = text;
  st.lastErr = text;
  cx.notify();
  cx.timer.after(FLASH_MS, () => {
    if (st.err !== text) return;
    st.err = null;
    cx.notify();
  });
}

/** Faz um pedido a partir de um clique, guardando o erro (se vier) no cartão. */
function send(cx, st, run, { busy = false, onFail = () => {} } = {}) {
  if (busy) {
    if (st.busy) return;
    st.busy = true;
  }
  st.err = null;
  cx.notify();
  cx.spawn(async (cx) => {
    let r;
    try {
      r = await run();
    } catch (e) {
      r = { error: String(e?.message ?? e) };
    }
    if (busy) st.busy = false;
    if (r?.error) {
      onFail();
      flash(st, r.error, cx);
    } else cx.notify();
  });
}

// ── As peças ──────────────────────────────────────────────────────────────────────────────────────
/** O `.grp-upd-pill`: o status, no tom, em pílula. */
const pill = (text, color) =>
  div().flex_none().h(18).px(8).rounded_full().flex().items_center().text_size(10).font_semibold().text_color(color).bg(alpha(color, 0.16)).child(text);

/** O `.grp-upd-gear`: 24 px, raio 7; ligada, com o fundo. */
function gearButton(t, id, on, onClick) {
  return div().id(id).flex_none().size(24).rounded(7).flex().items_center().justify_center().text_size(13).text_color(on ? t.foreground : t.muted)
    .when(on, (e) => e.bg(ink(t, 0.1)))
    .tooltip(T.gearTip)
    .cursor_pointer().on_mouse_down("left", stop)
    .hover((s) => s.bg(ink(t, 0.1)).text_color(t.foreground))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick(cx);
    })
    .child("⚙");
}

/** O `.grp-upd-run`: o botão "Atualizar", no verde-água da marca; apagado (0,6) enquanto lê ou sem poder. */
function runButton(t, id, m, onClick) {
  const c = t.ansi6;
  const el = h_flex().id(id).flex_none().h(24).min_w(RUN_W).px(11).gap(5).rounded(7).items_center().justify_center().whitespace_nowrap()
    .text_size(11).font_semibold().text_color(c).bg(alpha(c, 0.14)).border_1().border_color(alpha(c, 0.45))
    .opacity(m.canRun ? 1 : 0.6).transition("opacity", FADE)
    .tooltip(m.runTip)
    .on_mouse_down("left", stop)
    .child(svg(REFRESH).size(11).flex_none())
    .child(div().child(m.working ? T.running : T.run));
  if (!m.canRun) return el;
  return el.cursor_pointer()
    .hover((s) => s.bg(alpha(c, 0.26)).text_color(t.foreground))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick(cx);
    });
}

/** Uma linha de ajuste da engrenagem (o `RuleRow`): o nome, o que o geral faz agora, e as opções coladas num trilho. */
function ruleRow(t, id, row, picked, onPick) {
  const value = picked ?? row.value;
  return h_flex().id(id).w_full().gap(8).items_center().justify_between().flex_wrap()
    .child(v_flex().min_w(0)
      .child(div().text_size(11.5).font_semibold().text_color(t.foreground).child(row.label))
      .when(Boolean(row.hint), (e) => e.child(div().text_size(10).text_color(t.dim).child(row.hint))))
    .child(h_flex().flex_none().px(2).py(2).gap(2).rounded(8).bg(ink(t, 0.08))
      .children(row.options.map(([v, text]) => {
        const on = v === value;
        return div().id(`${id}-${v}`).flex_none().px(10).py(3).rounded(6).text_size(11).font_medium().whitespace_nowrap()
          .text_color(on ? t.foreground : t.muted)
          .when(on, (e) => e.bg(ink(t, 0.16)))
          .cursor_pointer().on_mouse_down("left", stop)
          .when(!on, (e) => e.hover((s) => s.text_color(t.foreground)))
          .on_click((_e, cx) => {
            cx.stop_propagation();
            if (!on) onPick(v, cx);
          })
          .child(text);
      })));
}

/** O painel da engrenagem (o `.grp-upd-rule`). */
function gearPanel(t, id, m, st, onPick) {
  // a margem de cima é padding de quem abre e fecha (`reveal` mede a caixa, e a margem ficaria de fora)
  return v_flex().id(`${id}-in`).pt(8)
    .child(v_flex().px(10).py(8).gap(8).rounded(10).bg(ink(t, 0.05)).border_1().border_color(ink(t, 0.08))
      .children(m.gear.map((row) => ruleRow(t, `${id}-${row.key}`, row, st.pick[row.key] ?? null, (v, cx) => onPick(row.key, v, cx))))
      .child(div().text_size(10).text_color(t.dim).child(T.rule.note)));
}

/** Uma sessão em "Por terminal" (o `.grp-upd-term`): o nome, ★ no líder, o objetivo dela e as linhas. */
function termCard(t, id, x) {
  return v_flex().id(`${id}-t-${x.id}`).px(8).py(6).gap(2).rounded(8).bg(ink(t, 0.05))
    .child(h_flex().gap(6).items_center().min_w(0)
      .child(div().flex_none().text_size(11.5).font_semibold().text_color(t.foreground).child(x.name))
      .when(x.leader, (e) => e.child(div().flex_none().text_size(10).text_color(t.ansi3).tooltip(T.leaderTip).child("★")))
      .when(Boolean(x.objective), (e) => e.child(div().min_w(0).flex_1().truncate().text_size(11.5).text_color(ink(t, 0.78)).child(x.objective))))
    .children(x.rows.map((r) => h_flex().gap(6).items_start()
      .child(div().w(LABEL_W).flex_none().pt(1).text_size(10).font_semibold().text_color(r.key === "block" ? t.ansi1 : t.dim).child(r.label.toUpperCase()))
      .child(div().min_w(0).flex_1().text_size(11.5).line_height("16px").text_color(r.key === "block" ? t.ansi1 : ink(t, 0.78)).child(r.text))));
}

/** O corpo: o objetivo em destaque, o resumo e o "▸ Por terminal (N)". */
function bodyBlock(t, id, m, st) {
  return v_flex().id(`${id}-body-in`).pt(6)
    .child(div().text_size(13).font_semibold().line_height("18px").text_color(t.foreground).child(m.objective ?? ""))
    .when(Boolean(m.summary), (e) => e.child(div().mt(3).text_size(11.5).line_height("17px").text_color(ink(t, 0.78)).child(m.summary)))
    .when(m.terms.length > 0, (e) => e.child(div().id(`${id}-toggle`).mt(6).text_size(11).text_color(t.muted)
      .cursor_pointer().on_mouse_down("left", stop)
      .hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        st.open = !st.open;
        // fechando, o conteúdo fica desenhado até a altura chegar a zero (depois disso nem se desenha)
        if (!st.open) {
          st.keepUntil = Date.now() + GHOST_MS + 40;
          cx.timer.after(GHOST_MS + 60, () => cx.notify());
        }
        cx.notify();
      })
      .child(`${st.open ? "▾" : "▸"} ${T.byTerminal(m.terms.length)}`)));
}

/** "Por terminal" aberto: um cartão por sessão e a linha da hora, do modelo e do custo. */
function termsBlock(t, id, m) {
  return v_flex().id(`${id}-terms-in`).pt(6).gap(6)
    .children(m.terms.map((x) => termCard(t, id, x)))
    .when(Boolean(m.meta), (e) => e.child(div().text_size(10).text_color(t.dim).child(m.meta)));
}

/**
 * O cartão de Atualizações de um grupo.
 * @returns o elemento, ou null enquanto o retrato não trouxe o `update` do grupo
 */
export function groupUpdate(t, data, actions, opts = {}) {
  const groups = data?.snap?.automation?.groups ?? [];
  const g = data?.group ?? groups.find((x) => x.id === opts.groupId) ?? null;
  const m = cardModel(g, { now: data?.now ?? Date.now() });
  if (!m) return null;
  const compact = Boolean(opts.compact);
  const id = `gu-${g.id}${compact ? "-c" : ""}`;
  if (states.size > 60) for (const k of [...states.keys()]) if (!groups.some((x) => k === `gu-${x.id}` || k === `gu-${x.id}-c`)) states.delete(k);
  const st = stateOf(id);
  const req = requestOf(actions);
  const color = toneColor(t, m.tone);

  // o que está certo no retrato sai da escolha que ainda esperava o pedido voltar
  for (const row of m.gear) if (st.pick[row.key] !== undefined && st.pick[row.key] === row.value) delete st.pick[row.key];

  const run = (cx) => send(cx, st, () => req("updates.run", { groupId: g.id }), { busy: true });
  const pick = (key, value, cx) => {
    st.pick = { ...st.pick, [key]: value };
    send(cx, st, () => req("updates.group", { groupId: g.id, [key]: value }), { onFail: () => delete st.pick[key] });
  };
  const gearOn = st.gear && m.kind === "live";
  const errText = st.err ?? m.error ?? "";
  if (errText) st.lastErr = errText;

  // o pedido em voo já conta como "lendo": o botão apaga no clique, sem esperar o retrato
  const rm = { ...m, canRun: m.canRun && !st.busy, working: m.working || st.busy };
  const title = div().flex_none().text_size(10).font_semibold().text_color(t.muted).child(T.title.toUpperCase());

  // a linha de cima: a aberta, tudo em uma (o título, o status, o quando, ⚙ e o botão); no cartão da coluna estreita,
  // o título some, o status e os botões na primeira linha e o "quando" embaixo, inteiro (o `.gd-update`)
  let top;
  if (m.kind !== "live") {
    top = compact ? null : h_flex().gap(8).items_center().h(24).child(title);
  } else if (compact) {
    top = v_flex().gap(4)
      .child(h_flex().gap(6).items_center().flex_wrap()
        .when(m.hasData, (e) => e.child(pill(m.status, color)))
        .child(div().flex_1().min_w(0))
        .child(gearButton(t, `${id}-gear`, gearOn, (cx) => {
          st.gear = !st.gear;
          cx.notify();
        }))
        .child(runButton(t, `${id}-run`, rm, run)))
      .child(div().w_full().text_size(11).text_color(t.muted).child(m.when));
  } else {
    top = h_flex().gap(8).items_center().min_w(0)
      .child(title)
      .when(m.hasData, (e) => e.child(pill(m.status, color)))
      .child(div().min_w(0).flex_1().truncate().text_size(10.5).text_color(t.dim).child(m.when))
      .child(gearButton(t, `${id}-gear`, gearOn, (cx) => {
        st.gear = !st.gear;
        cx.notify();
      }))
      .child(runButton(t, `${id}-run`, rm, run));
  }

  const live = m.kind === "live";
  const showTerms = st.open || Date.now() < st.keepUntil;
  const root = v_flex().id(id).min_w(0).w_full()
    .when(!compact, (e) => e.relative().mt(6).pl(12).pr(10).py(8).rounded(10).bg(ink(t, 0.04))
      .child(div().absolute().left(0).top(7).bottom(7).w(3).rounded(2).bg(alpha(color, 0.7))))
    .when(Boolean(top), (e) => e.child(top))
    .when(live, (e) => e
      .child(reveal(`${id}-gear-r`, gearPanel(t, `${id}-gear-in`, m, st, pick), { open: gearOn }))
      .child(reveal(`${id}-err`, div().id(`${id}-err-in`).pt(6).text_size(11.5).text_color(t.ansi1).child(errText || st.lastErr), { open: Boolean(errText) }))
      .child(reveal(`${id}-body`, bodyBlock(t, id, m, st), { open: m.hasData, natural: true }))
      .child(reveal(`${id}-terms`, termsBlock(t, id, showTerms ? m : { ...m, terms: [], meta: null }), { open: m.hasData && st.open && m.terms.length > 0 })))
    .when(!live && Boolean(m.note), (e) => e.child(div().mt(compact ? 0 : 6).text_size(11.5).line_height("17px").text_color(ink(t, 0.78)).child(m.note)));
  return root;
}
