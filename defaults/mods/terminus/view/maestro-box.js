// Terminus · a tela `maestro-box` (pacote G7): a caixa do Maestro — o AskBox do Assistant.tsx do Terminus em Electron
// (0.2.56), com o `.ask-box`, o `.ask-answer` e o `.ask-acts` do styles.css dele (os mesmos espaços, raios e tamanhos
// de letra; as cores saem de theme(): o verde-água da marca do Maestro é o `ansi6`, o âmbar o `ansi3`).
//
// De cima para baixo: a linha do Maestro (a marca, o estado, o gasto de hoje, as propostas que esperam e o
// Histórico), a faixa do porquê quando ele não pergunta (D7: no espelho é o Maestro do Electron, só para ler), a caixa
// de escrever (Enter manda, Shift+Enter quebra a linha), a resposta (a pergunta, "só a resposta", ×, o texto e as
// propostas numa rolagem só, e a linha do modelo e do custo) ou o histórico (a busca, por dia, cada conversa abre com
// a resposta, as propostas e "Perguntar de novo"), e os lembretes.
//
// As propostas: cada uma com "Fazer" e ×, e "Fazer todas" — nada acontece sem o clique; o que aconteceu fica escrito
// embaixo de cada uma. No espelho aparecem sem os botões (quem faz as dele é o Electron).
//
// Toda tela é uma função pura (3.9): `maestroBox(t, dados, ações, { compact, width, id })`.
//   dados   { snap, now }   (o `snap.maestro` da parte `maestro`; ou `dados.maestro`)
//   ações   { request(op, payload), openManager(tab) }   sem elas, as do serviço único
//   id      o da caixa (cada superfície a sua: o painel, o notch, o gerenciador): o estado dela fica por id
// O painel usa `panelMaestroBox(t, snap, now, ações)`. Também daqui: as peças que a aba Maestro (maestro-screen.js)
// reaproveita — `composer`, `proposalsBlock`, `answerText`, `maestroTag`, `reminderRow`, `requestOf`.
//
// O movimento é o nativo do gpui-kit (view/triggers-ui.js): cada parte abre e fecha pela altura medida (`reveal`), o
// que troca no lugar aparece em opacidade (`fadeIn`), o "lendo as sessões…" pulsa com `.loop` e o anel gira com
// `.spin` — nada anima por timer, e o corpo de uma conversa fechada nem se desenha.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea, InputState, Input, TextView } from "gpui-base";
import { currentService } from "../service.js";
import { T } from "../texts/maestro.js";
import { boxModel, proposalRow, proposalsHead, metaOf, historyDays, searchHistory, proposalCounts, spentOf, usd, money, reminderChips, withoutEnter, spendOf } from "./maestro-calc.js";
import { ICON, alpha, ink, lines, stop, reveal, fadeIn, refade, nextPass, button, GHOST_MS } from "./triggers-ui.js";

const SPINNER = "mods/workspace-chrome/spinner.svg";
const SEND = "mods/terminus/icons/send.svg";
/** O "lendo as sessões…" pulsa (nativo, só enquanto aparece). */
const PULSE = { from: 0.45, to: 1, period: 1600 };
/** A rolagem da resposta (o `.ask-box .ask-answer-body` do Electron dá 118 px; o painel daqui tem a coluna inteira). */
const ANSWER_MAX = 170;
const PINNED_MAX = 420;
const HIST_MAX = 260;

/** O verde-água da marca do Maestro (o `--teal` do Electron). */
export const teal = (t) => t.ansi6;
const amber = (t) => t.ansi3;

// ── O estado de cada caixa (por id) ───────────────────────────────────────────────────────────────
// As caixas de texto (TextareaState, InputState) não podem nascer no render: nascem no clique; até lá, uma caixa de
// mentira que mostra o rascunho. As que saem só se liberam num evento.
const boxes = new Map();
const graveyard = [];
function sweep() {
  while (graveyard.length) {
    try {
      graveyard.pop().release();
    } catch {
      // já liberada
    }
  }
}
const blank = () => ({
  input: null,
  text: "",
  sending: false,
  sentText: null, // a pergunta que acabou de ir (o "pensando" na hora do clique)
  sentAt: null,
  error: null,
  lastError: "",
  closedAt: null, // a resposta fechada no × (a próxima pergunta a traz de volta)
  pinned: false, // "só a resposta"
  hist: false, // o histórico no lugar da resposta
  query: "",
  search: null,
  openAt: null, // a conversa aberta no histórico
  closing: null, // { at, until }: a que está fechando (o corpo some depois da animação)
  clicked: new Set(), // propostas clicadas que o retrato ainda não trouxe
  propErrors: new Map(),
});
/** O estado de uma caixa (as telas que reaproveitam as peças guardam o seu por id). */
export function boxState(id) {
  if (!boxes.has(id)) boxes.set(id, blank());
  return boxes.get(id);
}
/** Tudo de volta ao começo (os testes). */
export function resetMaestroBox() {
  for (const st of boxes.values()) for (const h of [st.input, st.search]) if (h) graveyard.push(h);
  boxes.clear();
  sweep();
}
/** A caixa `id` está em "só a resposta" (a superfície que a mostra pode esconder o resto). */
export const maestroPinned = (id = "mb-panel") => boxes.get(id)?.pinned === true;

/** O caminho dos pedidos: as ações da tela, ou o serviço único. */
export function requestOf(actions) {
  if (typeof actions?.request === "function") return actions.request;
  return (op, payload) => {
    const svc = currentService();
    return svc ? svc.request(op, payload) : Promise.resolve({ error: T.why.loading });
  };
}
/** Pede um retrato já (quem não tem `cx`: a resposta de um pedido). */
export const poke = () => {
  try {
    currentService()?.tickNow?.();
  } catch {
    // sem serviço: o próximo retrato redesenha
  }
};
const openTab = (actions, tab) => {
  if (typeof actions?.openManager === "function") actions.openManager(tab);
  else currentService()?.openManager?.(tab);
};

// ── Peças ─────────────────────────────────────────────────────────────────────────────────────────
/** A marca "MAESTRO" (o `.assist-tag`: 9,5 px forte, no verde-água). */
export const maestroTag = (t) => div().flex_none().text_size(9.5).font_semibold().text_color(teal(t)).child(T.tag.toUpperCase());

/** O texto do Maestro, em markdown nativo, selecionável. */
export const answerText = (t, id, text, { size = 12.5, color = null } = {}) =>
  div().w_full().min_w(0).text_size(size).text_color(color ?? t.foreground)
    .child(TextView.markdown(id, String(text ?? "")).raw_html(false).selectable(true));

/** O `.ask-tool` (22 px, pílula) e o `.ask-x` (22 px, redondo). */
function tool(t, id, label, onClick, { tip = null, on = false } = {}) {
  return div().id(id).flex_none().h(22).px(9).flex().items_center().rounded(11).text_size(11).whitespace_nowrap()
    .bg(on ? alpha(teal(t), 0.16) : ink(t, 0.05)).border_1().border_color(on ? alpha(teal(t), 0.5) : ink(t, 0.11))
    .text_color(on ? t.foreground : ink(t, 0.78))
    .cursor_pointer().hover((s) => s.bg(ink(t, 0.1)).text_color(t.foreground))
    .on_mouse_down("left", stop)
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick(cx);
    })
    .child(label);
}
function roundX(t, id, onClick, { tip = null, size = 22 } = {}) {
  return div().id(id).flex_none().size(size).rounded_full().flex().items_center().justify_center().text_color(t.muted)
    .cursor_pointer().hover((s) => s.bg(ink(t, 0.1)).text_color(t.foreground))
    .on_mouse_down("left", stop)
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick(cx);
    })
    .child(svg(ICON.x).size(size > 18 ? 11 : 9));
}

/** O "o Maestro está lendo as sessões…": o anel gira e o texto pulsa, os dois nativos. */
export function waitLine(t, id, text = T.wait) {
  return h_flex().id(id).gap(7).items_center().min_h(20)
    .child(svg(SPINNER).size(11).flex_none().text_color(teal(t)).spin(900))
    .child(div().id(`${id}-text`).text_size(11.5).text_color(t.muted).loop("opacity", PULSE).child(text));
}

/**
 * A caixa de escrever: um textarea que cresce de `minRows` a `maxRows` linhas (o `useAutoGrow` do Electron), com o
 * botão de mandar ao lado. Enter manda; Shift+Enter (e Ctrl+Enter) quebra a linha. `onSend(texto, cx, pronto)`:
 * `pronto(resultado)` quando o pedido volta; com erro, o texto volta para a caixa.
 */
export function composer(t, st, { id, placeholder, minRows = 1, maxRows = 5, minH = 34, onSend, label = T.ask, busy = false, enabled = true, iconOnly = false }) {
  const bury = () => {
    if (st.input) graveyard.push(st.input);
    st.input = null;
  };
  const send = (cx) => {
    const input = st.input;
    const raw = input ? input.value() : st.text;
    let cursor;
    try {
      cursor = input?.selected_range?.()?.start;
    } catch {
      cursor = undefined;
    }
    const clean = withoutEnter(raw, cursor);
    const text = clean.trim();
    if (!text || st.sending || busy || !enabled) {
      if (input && clean !== raw) input.set_value(clean);
      st.text = clean;
      cx.notify();
      return;
    }
    st.sending = true;
    st.sentText = text;
    st.sentAt = Date.now();
    st.error = null;
    st.text = "";
    if (input) input.set_value("");
    cx.notify();
    onSend(text, cx, (r) => {
      st.sending = false;
      if (r?.error) {
        st.error = r.error;
        st.lastError = r.error;
        // o texto volta à caixa: a de verdade sai (não se mexe nela fora de um evento) e a de mentira o mostra
        st.text = text;
        bury();
      }
      poke();
    });
  };
  const make = (cx) => {
    sweep();
    const s = TextareaState.new({ placeholder, value: st.text, rows: minRows });
    try {
      s.set_auto_grow(minRows, maxRows);
    } catch {
      // sem o crescer: fica nas linhas dadas
    }
    s.on("change", (_e, cx) => {
      st.text = s.value();
      // escrever de novo tira o erro da vez anterior (a linha fecha deslizando)
      st.error = null;
      cx.notify();
    });
    s.on("submit", (e, cx) => {
      if (e?.shift || e?.secondary) return;
      send(cx);
    });
    st.input = s;
    cx.notify();
    s.focus();
    cx.timer.after(80, () => s.focus());
  };
  const frame = (el) => el.flex_1().min_w(0).min_h(minH).px(11).py(7).rounded(10).bg(ink(t, 0.045)).border_1().border_color(ink(t, 0.11))
    .text_size(12.5).text_color(t.foreground);
  const field = st.input
    ? frame(Textarea.new(st.input)).focus((s) => s.border_color(alpha(teal(t), 0.7)))
    : frame(h_flex().id(`${id}-fake`).items_start().cursor_pointer().on_mouse_down("left", stop).on_click((_e, cx) => make(cx))
      .child(div().min_w(0).line_height("19px").text_color(st.text ? t.foreground : t.dim).child(st.text || placeholder)));
  const waiting = busy || st.sending;
  const can = enabled && !waiting && Boolean(String(st.text ?? "").trim());
  const go = button(t, `${id}-go`, iconOnly ? "" : waiting ? T.thinking : label, (cx) => send(cx), { primary: true, disabled: !can, icon: SEND }).h(minH);
  return h_flex().id(id).w_full().gap(8).items_start().child(field).child(go);
}

/**
 * As propostas de uma resposta (o `Proposals` do Assistant.tsx): o cabeçalho ("Proposto — nada acontece sem o seu
 * clique:"), "Fazer todas" quando há mais de uma, e cada uma com "Fazer" e ×; o que aconteceu fica embaixo dela.
 */
export function proposalsBlock(t, item, st, actions, { id, readOnly = false, doing = null }) {
  const list = item?.proposals ?? [];
  if (!list.length) return null;
  const busyHere = doing?.at === item.at;
  const head = proposalsHead(list, { readOnly, doing: Boolean(doing) });
  const key = (p) => `${item.at}:${p.id}`;
  const req = requestOf(actions);
  const settle = (k) => (r) => {
    st.clicked.delete(k);
    if (r?.error) st.propErrors.set(k, r.error);
    poke();
  };
  const run = (p, cx) => {
    const k = key(p);
    st.clicked.add(k);
    st.propErrors.delete(k);
    cx.notify();
    req("maestro.proposal", { op: "run", at: item.at, id: p.id }).then(settle(k), (e) => settle(k)({ error: String(e?.message ?? e) }));
  };
  const drop = (p, cx) => {
    const k = key(p);
    st.propErrors.delete(k);
    cx.notify();
    req("maestro.proposal", { op: "drop", at: item.at, id: p.id }).then(settle(k), (e) => settle(k)({ error: String(e?.message ?? e) }));
  };
  const all = (cx) => {
    const open = list.filter((p) => p.status === "proposed");
    for (const p of open) st.clicked.add(key(p));
    cx.notify();
    req("maestro.proposals.run", { at: item.at }).then((r) => {
      for (const p of open) st.clicked.delete(key(p));
      if (r?.error) st.propErrors.set(key(open[0]), r.error);
      poke();
    });
  };
  return v_flex().id(id).w_full().mt(8).px(8).py(6).rounded(8).bg(ink(t, 0.05)).gap(4)
    .child(h_flex().gap(8).items_center().min_h(22)
      .child(div().flex_1().min_w(0).text_size(10.5).text_color(t.muted).child(head.text))
      .when(head.all, (e) => e.child(button(t, `${id}-all`, T.doAll, all, { small: true, disabled: !head.allEnabled || busyHere }).h(22).px(9).text_size(11))))
    .children(list.map((p) => {
      const k = key(p);
      const row = proposalRow(p, { readOnly, doing: busyHere, clicked: st.clicked.has(k) });
      const err = st.propErrors.get(k) ?? row.error;
      return h_flex().id(`${id}-${p.id}`).gap(8).items_center().min_h(26)
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().text_size(11.5).line_height("16px").text_color(row.faded ? t.muted : t.foreground).when(row.struck, (e) => e.line_through()).child(row.text))
          .when(Boolean(row.note), (e) => e.child(div().text_size(10.5).text_color(t.dim).child(row.note)))
          .when(Boolean(err), (e) => e.child(div().text_size(10.5).text_color(amber(t)).child(err))))
        .when(row.open && !readOnly, (e) => e.child(h_flex().flex_none().gap(4).items_center()
          .child(button(t, `${id}-${p.id}-do`, row.running ? T.doing : T.do, (cx) => run(p, cx), { primary: true, small: true, disabled: !row.canDo }).h(24).px(10).text_size(11.5))
          .child(row.canDrop ? roundX(t, `${id}-${p.id}-x`, (cx) => drop(p, cx), { tip: T.drop }) : div().size(22))));
    }));
}

/** Os lembretes (o `.ask-reminders`): "⏰ 15:00 · texto", com o × (só no dono). */
export function reminderRow(t, list, actions, { id, now, canRemove = true }) {
  const chips = reminderChips(list, now);
  const req = requestOf(actions);
  return h_flex().id(id).w_full().gap(6).flex_wrap()
    .children(chips.map((r) => h_flex().id(`${id}-${r.id}`).gap(6).h(22).pl(9).pr(canRemove ? 3 : 9).items_center().rounded(11)
      .bg(ink(t, 0.05)).border_1().border_color(ink(t, 0.11)).text_size(11).text_color(ink(t, 0.78))
      .child(svg(ICON.clock).size(10).flex_none().text_color(t.muted))
      .child(div().max_w(240).truncate().child(r.label))
      .when(canRemove, (e) => e.child(roundX(t, `${id}-${r.id}-x`, () => req("maestro.reminder.delete", { id: r.id }).then(poke, poke), { tip: T.removeReminder, size: 16 })))));
}

// ── A caixa ───────────────────────────────────────────────────────────────────────────────────────
function stateLine(t, m, model) {
  const s = T.state;
  const text = model.state === "live" ? (model.thinking || m?.busy ? s.busy : s.live) : (s[model.state] ?? s.loading);
  const tone = model.state === "live" ? teal(t) : model.state === "mirror" ? ink(t, 0.45) : t.dim;
  const spend = m && model.state !== "loading" ? spendOf(m.metrics) : null;
  return { text, tone, pulse: model.state === "live" && (model.thinking || Boolean(m?.busy)), spend: spend ? T.spentToday(money(spend.today)) : null };
}

function head(t, st, m, model, { id, compact }) {
  const line = stateLine(t, m, model);
  const waiting = model.readOnly ? 0 : m?.waiting ?? 0;
  const histN = Math.max(0, model.total - (model.state === "live" || model.last ? 1 : 0));
  return h_flex().id(`${id}-head`).gap(7).items_center().min_h(22)
    .child(maestroTag(t))
    .child(div().id(`${id}-dot`).size(6).flex_none().rounded_full().bg(line.tone).when(line.pulse, (e) => e.loop("opacity", PULSE)))
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(line.spend && !compact ? `${line.text} · ${line.spend}` : line.text))
    .when(waiting > 0, (e) => e.child(div().id(`${id}-waiting`).flex_none().min_w(18).h(18).px(5).flex().items_center().justify_center().rounded(9)
      .text_size(10.5).font_bold().text_color(amber(t)).bg(alpha(amber(t), 0.15)).tooltip(T.waitingTip(waiting)).child(String(waiting))))
    .when(st.pinned, (e) => e.child(roundX(t, `${id}-unpin`, (cx) => {
      st.pinned = false;
      st.hist = false;
      currentService()?.emit?.("maestro.pinned", { id, pinned: false });
      cx.notify();
    }, { tip: T.unpin })))
    .when(!st.pinned && histN > 0, (e) => e.child(tool(t, `${id}-hist`, T.history(histN), (cx) => {
      st.hist = !st.hist;
      st.closedAt = null;
      // o que entra no lugar aparece suave de novo (a resposta e o histórico trocam no mesmo lugar)
      refade(`${id}-k-hist`);
      if (model.last) refade(`${id}-k-a${model.last.at}`);
      cx.notify();
    }, { tip: T.historyTip, on: st.hist })));
}

/** A faixa do porquê (D7: o do Electron, só ler; o parado; o desligado), com o caminho para a aba Maestro. */
export function whyBanner(t, model, actions, { id, inManager }) {
  const tone = model.state === "off" ? amber(t) : teal(t);
  return v_flex().id(`${id}-why-in`).w_full().gap(3).px(10).py(8).rounded(9).bg(alpha(tone, 0.07)).border_1().border_color(alpha(tone, 0.25))
    .child(div().text_size(12).font_semibold().text_color(t.foreground).child(model.title ?? ""))
    .child(div().text_size(11.5).line_height("17px").text_color(t.muted).child(model.reason ?? ""))
    .when(model.state === "off" && !inManager, (e) => e.child(h_flex().pt(2).child(div().id(`${id}-why-go`).text_size(11.5).text_color(t.accent).cursor_pointer()
      .hover((s) => s.underline()).on_mouse_down("left", stop).on_click((_e, cx) => {
        cx.stop_propagation();
        openTab(actions, "maestro");
      }).child(T.openTab))));
}

/** A resposta (o `.ask-answer`): a pergunta e as ferramentas, o texto e as propostas numa rolagem só, e o rodapé. */
function answerCard(t, st, m, model, actions, { id, pinned }) {
  const thinking = model.thinking;
  const item = thinking ? null : model.last;
  const q = thinking ? model.asking?.q ?? "" : item?.q ?? "";
  const bad = Boolean(item && !item.ok);
  const tone = bad ? amber(t) : teal(t);
  const close = (cx) => {
    st.closedAt = item?.at ?? null;
    cx.notify();
  };
  const body = thinking
    ? waitLine(t, `${id}-wait`)
    : v_flex().w_full().min_w(0)
      .child(item?.a ? answerText(t, `${id}-md-${item.at}`, item.a) : div().text_size(11.5).text_color(amber(t)).child(item?.error ?? ""))
      .when(Boolean(item?.proposals?.length), (e) => e.child(proposalsBlock(t, item, st, actions, { id: `${id}-acts-${item.at}`, readOnly: model.readOnly, doing: m?.doing ?? null })));
  return v_flex().id(`${id}-card`).w_full().gap(6).pl(11).pr(9).pt(9).pb(8).rounded(8).bg(ink(t, 0.03)).border_l(2).border_color(tone)
    .child(h_flex().gap(10).items_start()
      .child(div().flex_1().min_w(0).text_size(11.5).line_height("16px").text_color(t.muted).child(q))
      .child(h_flex().flex_none().gap(4).items_center()
        .when(!pinned && !thinking, (e) => e.child(tool(t, `${id}-pin`, T.onlyAnswer, (cx) => {
          st.pinned = true;
          st.hist = false;
          currentService()?.emit?.("maestro.pinned", { id, pinned: true });
          cx.notify();
        }, { tip: T.onlyAnswerTip })))
        // em "só a resposta" o × é o da linha de cima (volta à caixa); aqui, o que fecha a resposta
        .when(!thinking && !pinned, (e) => e.child(roundX(t, `${id}-close`, close, { tip: T.closeAnswer })))))
    .child(v_flex().id(`${id}-scroll`).w_full().max_h(pinned ? PINNED_MAX : ANSWER_MAX).overflow_y_scrollbar().pr(6).child(body))
    .when(Boolean(item), (e) => e.child(div().text_size(10.5).text_color(t.dim).child(metaOf(item, { withTime: true }))));
}

/** A busca do histórico: a caixa de verdade nasce no clique. */
function searchField(t, st, id) {
  const frame = (el) => el.flex_1().min_w(0).h(26).px(9).rounded(8).bg(ink(t, 0.045)).border_1().border_color(ink(t, 0.11)).text_size(12);
  if (st.search) return frame(Input.new(st.search)).text_color(t.foreground).focus((s) => s.border_color(alpha(teal(t), 0.7)));
  return frame(h_flex().id(`${id}-search-fake`).gap(6).items_center().cursor_pointer().text_color(st.query ? t.foreground : t.dim)
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => {
      sweep();
      const s = InputState.new({ placeholder: T.search, value: st.query });
      s.on("change", (_e, cx) => {
        st.query = s.value();
        cx.notify();
      });
      st.search = s;
      cx.notify();
      s.focus();
      cx.timer.after(80, () => s.focus());
    })
    .child(svg(ICON.search).size(11).flex_none())
    .child(div().min_w(0).truncate().child(st.query || T.search)));
}

/**
 * O histórico (o HistoryView do Assistant.tsx): a busca, a contagem e o gasto, as conversas por dia (a mais nova
 * primeiro); cada uma abre (deslizando) a resposta, as propostas que ficaram por fazer e "Perguntar de novo".
 */
export function historyPanel(t, st, m, actions, { id, now, max = HIST_MAX, readOnly = false, onReuse = null }) {
  const items = m?.history ?? [];
  const shown = searchHistory(items, st.query);
  const days = historyDays(items, st.query, now);
  // a que fechou continua desenhada só enquanto fecha; depois, o corpo nem se desenha
  if (st.closing && now > st.closing.until) st.closing = null;
  const itemRow = (h) => {
    const open = st.openAt === h.at;
    const drawn = open || st.closing?.at === h.at;
    const c = proposalCounts(h);
    const toggle = (cx) => {
      if (open) st.closing = { at: h.at, until: Date.now() + GHOST_MS };
      st.openAt = open ? null : h.at;
      cx.notify();
    };
    const bodyId = `${id}-hb-${h.at}`;
    return v_flex().id(`${id}-h-${h.at}`).w_full().rounded(8).bg(open ? ink(t, 0.04) : ink(t, 0)).border_1().border_color(open ? lines(t).line : ink(t, 0))
      .child(h_flex().id(`${id}-hq-${h.at}`).gap(8).items_center().px(8).h(28).rounded(8).cursor_pointer()
        .hover((s) => s.bg(ink(t, 0.05)))
        .on_mouse_down("left", stop)
        .tooltip(open ? T.closeTip : T.openTip)
        .on_click((_e, cx) => toggle(cx))
        .child(div().w(34).flex_none().text_size(10.5).text_color(t.dim).child(hhmmOf(h.at)))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(h.ok ? t.foreground : amber(t)).child(h.q))
        .when(c.waiting > 0, (e) => e.child(div().flex_none().px(6).h(17).flex().items_center().rounded(6).text_size(10).font_semibold().bg(alpha(amber(t), 0.15)).text_color(amber(t)).child(T.waitingTag(c.waiting))))
        .when(c.done > 0, (e) => e.child(div().flex_none().px(6).h(17).flex().items_center().rounded(6).text_size(10).bg(ink(t, 0.06)).text_color(t.muted).child(T.doneTag(c.done))))
        .child(svg(open ? ICON.down : ICON.right).size(10).flex_none().text_color(t.dim)))
      .when(drawn, (e) => e.child(reveal(bodyId, v_flex().id(`${bodyId}-in`).w_full().px(10).pb(8).gap(6)
        .child(h.a ? answerText(t, `${id}-hmd-${h.at}`, h.a, { size: 12 }) : div().text_size(11.5).text_color(amber(t)).child(h.error ?? ""))
        .when(Boolean(h.proposals?.length), (x) => x.child(proposalsBlock(t, h, st, actions, { id: `${id}-hacts-${h.at}`, readOnly, doing: m?.doing ?? null })))
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(t.dim).child(metaOf(h)))
          .when(typeof onReuse === "function", (x) => x.child(tool(t, `${id}-reuse-${h.at}`, T.reuse, (cx) => onReuse(h.q, cx), { tip: T.reuseTip })))), { open })));
  };
  return v_flex().id(`${id}-hist-in`).w_full().gap(8)
    .child(h_flex().gap(8).items_center()
      .child(searchField(t, st, id))
      .child(div().flex_none().text_size(10.5).text_color(t.dim).child(T.count(shown.length, usd(spentOf(shown))))))
    .child(v_flex().id(`${id}-hist-list`).w_full().max_h(max).overflow_y_scrollbar().gap(10).pr(4)
      .when(!shown.length, (e) => e.child(div().py(6).text_size(12).text_color(t.muted).child(st.query ? T.histNone : T.histEmpty)))
      .children(days.map((d) => v_flex().id(`${id}-day-${d.items[0].at}`).w_full().gap(3)
        .child(div().px(2).text_size(10).font_semibold().text_color(t.dim).child(d.day))
        .children(d.items.map(itemRow)))));
}
const hhmmOf = (at) => {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** A caixa do Maestro. */
export function maestroBox(t, data = {}, actions = null, opts = {}) {
  const m = data?.maestro ?? data?.snap?.maestro ?? null;
  if (!m) return null;
  const id = opts.id ?? "mb";
  const now = Number(data?.now) || Date.now();
  const compact = opts.compact !== false;
  const st = boxState(id);
  const model = boxModel(m);
  nextPass();
  // o "Perguntar de novo" do histórico: a pergunta vai para a caixa (a de verdade sai; a de mentira a mostra)
  const reuse = (q, cx) => {
    if (st.input) graveyard.push(st.input);
    st.input = null;
    st.text = q;
    st.hist = false;
    cx.notify();
  };
  const req = requestOf(actions);
  const ask = (text, _cx, done) => {
    st.closedAt = null;
    st.hist = false;
    // o "lendo as sessões…" aparece suave no lugar da resposta
    refade(`${id}-k-wait`);
    req("maestro.ask", { text }).then(done, (e) => done({ error: String(e?.message ?? e) }));
  };
  // o clique já mostra a pergunta e o "lendo as sessões…", sem esperar o retrato (que chega em até 1 s)
  const live = st.sending && !model.thinking ? { ...model, thinking: true, asking: { q: st.sentText ?? "", at: st.sentAt ?? now } } : model;
  const last = model.last;
  const answerShown = live.thinking || (Boolean(last) && (st.pinned || st.closedAt !== last.at));
  const histShown = st.hist && model.total > 0 && !st.pinned;
  const mainKey = histShown ? `${id}-k-hist` : live.thinking ? `${id}-k-wait` : `${id}-k-a${last?.at ?? 0}`;
  const main = histShown
    ? historyPanel(t, st, m, actions, { id, now, readOnly: model.readOnly, onReuse: model.canAsk ? reuse : null })
    : answerShown ? answerCard(t, st, m, live, actions, { id, pinned: st.pinned }) : div();
  const narrow = Number(opts.width) > 0 && Number(opts.width) < 300;
  return v_flex().id(id).w_full().gap(8).px(12).py(10).rounded(12).bg(ink(t, 0.025)).border_1().border_color(lines(t).line)
    .child(head(t, st, m, live, { id, compact: compact && narrow }))
    .child(reveal(`${id}-why`, whyBanner(t, model, actions, { id, inManager: opts.inManager === true }), { open: Boolean(model.title) && !st.pinned, natural: true }))
    .when(model.canAsk && !st.pinned, (e) => e.child(composer(t, st, {
      id: `${id}-ask`,
      placeholder: model.placeholder,
      onSend: ask,
      busy: model.thinking,
      iconOnly: narrow,
    })))
    .child(reveal(`${id}-err`, div().id(`${id}-err-in`).w_full().text_size(11.5).text_color(amber(t)).child(st.lastError || ""), { open: Boolean(st.error) }))
    .child(reveal(`${id}-main`, v_flex().id(`${id}-main-in`).w_full().child(fadeIn(div().id(`${mainKey}`).w_full().child(main), mainKey)), { open: histShown || answerShown, natural: true }))
    .child(reveal(`${id}-rems`, reminderRow(t, m.reminders, actions, { id: `${id}-rem`, now, canRemove: model.state === "live" || model.state === "off" }), { open: (m.reminders?.length ?? 0) > 0 && !st.pinned, natural: true }));
}

/** A caixa no painel (o `.ask-box` do Electron, no rodapé): uma linha no main.js. */
export function panelMaestroBox(t, snap, now, actions = null, opts = {}) {
  return maestroBox(t, { snap, now }, actions, { id: "mb-panel", compact: true, ...opts });
}
