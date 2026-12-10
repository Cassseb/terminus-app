// O cartão de resposta: quando uma sessão espera você (pergunta, permissão, plano, revisão ou o
// "Perguntas para você" do fim do turno), o cartão mostra o que o Claude pede e as respostas
// possíveis; responder digita no terminal da sessão (actions.answer → lib/answer.js).
// É o PendingCard.tsx do Terminus em Electron, com as mesmas respostas: os objetos que ele manda
// saem de card-answer.js, que roda no Node para o teste.
//
// Anexos (pacote T3, o Attach.tsx do Electron): toda caixa de texto do cartão tem o clipe, o "Colar
// imagem" (e o Ctrl+V), a fileira de anexos com a miniatura e ×, e a prévia grande; arrastar arquivos para
// a caixa também anexa. O valor da caixa (st.text[nome]) é o de verdade — o texto com os caminhos no fim,
// como o Electron monta — e é ele que vai ao terminal; a caixa de texto mostra só o que se escreveu.
// As peças e o controlador estão em attach.js (e attach-calc.js, puro, com testes).
//
// FICAM PARA DEPOIS (não estão nesta versão): rascunhos guardados entre aberturas (drafts.ts), o
// copiar, "Ir ao terminal" e o pager/esconder entre vários cartões.
//
// A nota do Maestro (o AssistNote e o AssistAsk do Electron, pacote S2): em cima do corpo, o que o Maestro disse da
// pergunta — o resumo e a resposta sugerida (que vai com um clique), os riscos antes do aval, o que a permissão faz — e
// o pedido: "Maestro · Resumir e sugerir a resposta" (ou "Revisar o que mudou", ou "Explicar a permissão") e a caixa
// "ou peça outra coisa ao Maestro…". Vem de `s.pending.assist`, que a parte `maestro-auto` só põe no dono com o
// Maestro ligado: no espelho (o Electron aberto) não há nota nem pedido (decisões D1 e D7).
//
// "Levar ao líder" (o LeaderDecides, pacote G5): na pergunta de um membro de grupo com o líder no
// ar, a linha "membro do grupo X: quem decide é o líder" e o botão, de view/leader-requests.js.
//
// Estado: o cartão é uma função chamada pelo render da coluna das sessões, e as caixas de texto
// (InputState) não podem nascer dentro do render. Então o estado de cada sessão fica aqui no
// módulo, e a caixa nasce num evento: ao apontar o mouse no cartão (on_hover) ou ao clicar nela.
// Até lá, o que aparece é uma caixa de mentira com o mesmo jeito.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextView } from "gpui-base";
import { settings } from "herdr";
import { T } from "../texts.js";
import * as A from "./card-answer.js";
import { toLeaderLine, requestOf } from "./leader-requests.js";
import { attachOf, bindAttach, attachButtons, attachRow, attachDrop } from "./attach.js";
import { asksForRelease } from "../lib/assistant.js";
import { T as TS } from "../texts/maestro-screen.js";

/** A largura que a fileira de anexos supõe (a coluna lateral é de 404 px, menos o respiro do cartão): errar para menos só deixa folga. */
const ATTACH_WIDTH = 340;

// ── O estado de cada sessão ────────────────────────────────────────────────
const states = new Map(); // id da sessão → estado
// Caixas que saíram da tela: só se liberam num evento (release fora do render não é garantido).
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

function bury(st) {
  for (const input of st.inputs.values()) graveyard.push(input);
  st.inputs = new Map();
}

// Pergunta nova (ou a próxima de várias) recomeça do zero; `seq` (o que se aprendeu da
// sequência de perguntas da sessão) fica.
function reset(st, key) {
  bury(st);
  st.key = key;
  st.status = { kind: "idle" };
  st.text = {}; // o texto de cada caixa (com os caminhos dos anexos no fim), pelo nome
  st.att = {}; // os anexos de cada caixa (attach.js)
  st.checks = null; // pergunta da tela, múltipla escolha
  st.picked = null; // perguntas do transcript: a resposta de cada uma
  st.mchecks = new Set(); // reply de uma pergunta só, múltipla escolha
  st.saidAll = false;
  st.assist = { busy: false, err: null, waitUntil: 0 }; // o pedido ao Maestro (S2): indo, o erro, esperando a nota
}

function stateFor(s, p) {
  let st = states.get(s.id);
  if (!st) {
    st = { seq: A.newSeq(), inputs: new Map(), makers: new Map(), submits: new Map() };
    reset(st, p.key);
    states.set(s.id, st);
  } else if (st.key !== p.key) reset(st, p.key);
  // refeitos a cada render, com o que o render de agora sabe
  st.makers = new Map();
  st.submits = new Map();
  return st;
}

/** Quem deixou de ter pendência larga o estado (e as caixas). Chamada pelo render da coluna. */
export function pruneCards(snap) {
  const alive = new Set((snap.sessions ?? []).filter((s) => s.pending).map((s) => s.id));
  for (const [id, st] of states) {
    if (alive.has(id)) continue;
    bury(st);
    states.delete(id);
  }
}

// ── Peças ──────────────────────────────────────────────────────────────────
// Markdown nativo (negrito, código, listas) para o que o Claude escreveu.
const md = (ctx, name, text, size = 12.5, color) =>
  div().w_full().min_w(0).text_size(size).text_color(color ?? ctx.t.foreground)
    .child(TextView.markdown(`c-${ctx.sid}-${name}`, String(text ?? "")).raw_html(false).selectable(true));

const dim = (ctx, text, size = 11) => div().text_size(size).text_color(ctx.t.dim).child(text);

// Um link pequeno (só texto) que serve mesmo com o cartão só de leitura.
const linkish = (ctx, id, label, onClick) =>
  div().id(`c-${ctx.sid}-${id}`).text_size(11).text_color(ctx.t.accent).cursor_pointer().hover((e) => e.opacity(0.8))
    .on_click((_e, cx) => onClick(cx)).child(label);

/** Botão: apagado enquanto envia (ou quando a sessão não responde por aqui, quando nem aparece). */
function button(ctx, id, label, onClick, { primary = false, disabled = false, tip } = {}) {
  if (!ctx.interactive) return null;
  const t = ctx.t;
  const on = ctx.live && !disabled;
  const el = h_flex().id(`c-${ctx.sid}-${id}`).px(10).py(5).rounded(6).border_1().items_center().flex_none().text_size(12).font_medium()
    .border_color(primary && on ? t.solid : t.input).bg(primary && on ? t.solid : t.raised)
    .text_color(primary && on ? t.solid_foreground : t.foreground).child(label);
  if (!on) return el.opacity(0.45);
  return el.cursor_pointer().hover((e) => e.opacity(0.88)).when(Boolean(tip), (e) => e.tooltip(tip)).on_click((_e, cx) => onClick(cx));
}

const buttonRow = (...kids) => h_flex().gap(6).flex_wrap().items_center().children(kids.filter(Boolean));

/**
 * As opções, uma embaixo da outra. Com `checks`, viram caixas de marcar (múltipla escolha).
 * Só de leitura (a sessão não responde por aqui) ou enviando, não respondem ao clique.
 */
function optionList(ctx, idp, options, { picked, checks, onPick }) {
  const t = ctx.t;
  return v_flex().gap(4).children(options.map((o, i) => {
    const rec = A.isRecommended(o.label);
    const on = checks ? checks.has(i) : picked === i;
    const badge = checks
      ? div().size(14).flex_none().rounded(3).border_1().border_color(on ? t.accent : t.input).bg(on ? t.accent : t.background)
        .text_size(10).text_color(t.accent_foreground).text_center().child(on ? "✓" : "")
      : div().w(16).flex_none().text_size(11).text_color(on ? t.accent : t.dim).child(String(i + 1));
    const row = h_flex().id(`c-${ctx.sid}-${idp}-${i}`).gap(8).items_start().px(8).py(6).rounded(6).border_1()
      .border_color(on ? t.accent : t.border).bg(on ? t.accent + "22" : t.raised)
      .child(badge)
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).items_center().flex_wrap()
          // min_w(0): numa coluna estreita (a lateral do notch, 404 px) o texto quebra em vez de vazar
          .child(div().min_w(0).flex_shrink_1().text_size(12.5).text_color(t.foreground).child(A.stripRecommended(o.label)))
          .when(rec, (e) => e.child(div().px(4).rounded(3).bg(t.accent + "22").text_size(9.5).text_color(t.accent).child(T.card.recommended))))
        .when(Boolean(o.description), (e) => e.child(div().text_size(11).text_color(t.dim).child(o.description))));
    if (!ctx.interactive) return row;
    if (!ctx.live) return row.opacity(0.5);
    return row.cursor_pointer().hover((e) => e.bg(t.hover)).on_click((_e, cx) => onPick(i, cx));
  }));
}

/** O que o Claude disse antes de perguntar — é o que explica a decisão. */
function said(ctx, text, name = "said") {
  if (!text) return null;
  const cut = A.tailParas(text, 1600);
  const st = ctx.st;
  return v_flex().gap(4).pl(8).border_l(2).border_color(ctx.t.border)
    .when(cut.trimmed, (e) => e.child(linkish(ctx, `${name}-more`, st.saidAll ? T.card.showEnd : T.card.showAll, (cx) => {
      st.saidAll = !st.saidAll;
      cx.notify();
    })))
    .child(md(ctx, name, st.saidAll ? text : cut.text, 12, ctx.t.muted));
}

/**
 * Uma caixa de texto de uma linha (Enter envia). A caixa de verdade (InputState) nasce num
 * evento; enquanto não nasceu, desenha-se uma de mentira que mostra o texto de `st.text`.
 */
function field(ctx, name, placeholder, onSubmit) {
  const { t, st } = ctx;
  const att = ctx.attach(name);
  st.submits.set(name, onSubmit);
  const make = (cx, focus) => {
    sweep();
    let input = st.inputs.get(name);
    if (!input) {
      input = InputState.new({ placeholder, value: att.shown() });
      // o que se digita (sem os caminhos dos anexos) e o Ctrl+V de uma imagem
      bindAttach(att, input);
      input.on("submit", (_e, cx) => st.submits.get(name)?.(cx));
      st.inputs.set(name, input);
      cx.notify();
    }
    if (focus) {
      input.focus();
      // o primeiro foco, antes de a caixa estar na tela, pode não pegar
      cx.timer.after(80, () => input.focus());
    }
  };
  st.makers.set(name, make);
  const input = st.inputs.get(name);
  if (input) {
    return Input.new(input).flex_1().min_w(0).h(30).px(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12).text_color(t.foreground);
  }
  const shown = att.shown();
  return h_flex().id(`c-${ctx.sid}-f-${name}`).flex_1().min_w(0).h(30).px(8).items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
    .text_size(12).text_color(shown ? t.foreground : t.dim).cursor_pointer()
    .on_click((_e, cx) => make(cx, true))
    .child(div().min_w(0).truncate().child(shown || placeholder));
}

/**
 * A caixa de texto com os anexos: a caixa, o clipe e o "Colar imagem" ao lado (e o que mais vier em
 * `after`), e embaixo a fileira de anexos e a prévia (altura 0 sem anexo: por isso a coluna não tem gap).
 * Soltar arquivos na linha da caixa anexa.
 */
function attachedField(ctx, name, placeholder, onSubmit, after = null) {
  const att = ctx.attach(name);
  const data = { att, id: `att-${ctx.sid}-${name}`, disabled: !ctx.live };
  const opts = { compact: true, width: ATTACH_WIDTH };
  return v_flex().w_full()
    .child(attachDrop(h_flex().gap(6).items_center()
      .child(field(ctx, name, placeholder, onSubmit))
      .child(attachButtons(ctx.t, data, null, opts))
      .when(Boolean(after), (e) => e.child(after)), att))
    .child(attachRow(ctx.t, data, null, opts));
}

/** A caixa com o botão de enviar ao lado. `onSend(texto, cx)` só roda com texto (ou só anexo). */
function textRow(ctx, name, placeholder, onSend, label = T.card.send) {
  if (!ctx.interactive) return null;
  const submit = (cx) => {
    const v = (ctx.st.text[name] ?? "").trim();
    if (v && ctx.live) onSend(v, cx);
  };
  const hint = `${placeholder} (${T.card.enterSends})`;
  return attachedField(ctx, name, hint, submit, button(ctx, `${name}-go`, label, submit, { disabled: !(ctx.st.text[name] ?? "").trim() }));
}

const chip = (ctx, text, color) =>
  div().px(5).py(1).rounded(4).border_1().border_color(ctx.t.border).text_size(10).text_color(color ?? ctx.t.muted).flex_none().child(text);

// ── Pergunta que só a tela conhece (uma por vez) ───────────────────────────
function screenQuestion(ctx) {
  const { t, st, p } = ctx;
  if (!st.checks) st.checks = new Set(p.options.flatMap((o, i) => (o.checked ? [i] : [])));
  const { qtabs, active, allDone } = A.screenStep(p, st.seq);
  const answerOf = (i) => (st.seq.q[i] ? A.recall(st.seq, st.seq.q[i]) : undefined);
  const go = (nav, cx) => ctx.send(cx, A.answerNav(p.key, nav));

  // as etapas, clicáveis: ir a uma manda ← ou → ao terminal (sem responder nada)
  let tabs = null;
  if (qtabs.length === 1) tabs = chip(ctx, qtabs[0].label);
  else if (qtabs.length > 1) {
    tabs = h_flex().gap(4).flex_wrap().items_center().children([
      ...qtabs.map((tab, i) => {
        const ans = answerOf(i);
        const canGo = active >= 0 && i !== active && ctx.live && ctx.interactive;
        const el = h_flex().id(`c-${ctx.sid}-tab-${i}`).gap(4).px(6).py(2).rounded(4).border_1().items_center().text_size(10.5)
          .border_color(i === active ? t.accent : t.border).text_color(i === active ? t.foreground : t.muted)
          .child(tab.done ? "✓" : String(i + 1))
          .child(div().max_w(120).truncate().child(tab.label))
          .when(Boolean(ans), (e) => e.child(div().max_w(100).truncate().text_color(t.dim).child(ans)));
        return canGo ? el.cursor_pointer().hover((e) => e.bg(t.hover)).on_click((_e, cx) => go(i - active, cx)) : el;
      }),
      dim(ctx, active >= 0 ? T.card.questionOf(active + 1, qtabs.length) : T.card.questions(qtabs.length), 10.5),
    ]);
  }

  const chosen = p.chosen != null ? p.options[p.chosen] : null;
  const pick = (i, cx) => {
    st.seq.a[p.question] = p.options[i]?.label ?? "";
    ctx.send(cx, A.answerOption(p.key, i));
  };
  const toggle = (i, cx) => {
    st.checks = A.toggled(st.checks, i);
    cx.notify();
  };

  return v_flex().gap(8)
    .when(p.context, (e) => e.child(said(ctx, p.context)))
    .child(v_flex().gap(6)
      .when(tabs, (e) => e.child(tabs))
      .when(p.multiSelect, (e) => e.child(dim(ctx, T.card.checkAny)))
      .child(div().text_size(13).font_medium().text_color(t.foreground).child(p.question))
      .when(Boolean(chosen), (e) => e.child(div().text_size(11).text_color(t.muted).child(`✓ ${T.card.yourAnswer} ${chosen.label} — ${T.card.changeIt}`)))
      .child(p.multiSelect
        ? optionList(ctx, "o", p.options, { checks: st.checks, onPick: toggle })
        : optionList(ctx, "o", p.options, { picked: p.chosen ?? null, onPick: pick })))
    .when(p.multiSelect && ctx.interactive, (e) => e.child(h_flex().gap(8).items_center()
      .child(div().flex_1().text_size(11).text_color(t.dim).child(T.card.checked(st.checks.size)))
      .child(button(ctx, "follow", T.card.follow, (cx) => ctx.send(cx, A.answerOptions(p.key, st.checks)), { primary: true, disabled: !st.checks.size }))))
    // "Outra resposta" com o botão de enviar
    .when(!p.multiSelect && Boolean(p.customIndex) && ctx.interactive, (e) => e.child(textRow(ctx, "other", T.card.typeOther, (text, cx) => {
      st.seq.a[p.question] = text;
      ctx.send(cx, A.answerText(p.key, text));
    })))
    // ir e voltar
    .when(qtabs.length > 1 && ctx.interactive, (e) => e.child(buttonRow(
      button(ctx, "prev", T.card.prev, (cx) => go(-1, cx), { disabled: active === 0 || (active < 0 && !qtabs.some((x) => x.done)) }),
      allDone && active >= 0
        ? button(ctx, "next", T.card.reviewSend, (cx) => go(qtabs.length - active, cx))
        : button(ctx, "next", T.card.next, (cx) => go(1, cx), { disabled: active >= 0 && active >= qtabs.length - 1 }))));
}

// ── Todas as perguntas de uma chamada (transcript, ou transcript + tela) ───
function questions(ctx) {
  const { t, st, p } = ctx;
  const merged = p.source === "merged" ? p : null;
  const qs = p.questions;
  if (!st.picked || st.picked.length !== qs.length) st.picked = qs.map(() => null);
  // perguntas que o terminal já passou (respondidas lá) não pedem resposta aqui
  const doneInTerminal = (i) => Boolean(merged) && i < merged.current;
  const single = qs.length === 1 && !qs[0].multiSelect;
  const needed = qs.map((_, i) => !doneInTerminal(i));
  const complete = qs.every((_, i) => !needed[i] || st.picked[i]);
  const answered = st.picked.filter((x, i) => x && needed[i]).length;
  const neededCount = needed.filter(Boolean).length;
  const set = (qi, a, cx) => {
    if (single && a) return ctx.send(cx, A.answerList(p.key, [a]));
    st.picked[qi] = a;
    cx.notify();
  };

  const block = (q, qi) => {
    const done = doneInTerminal(qi);
    const now = Boolean(merged) && qi === merged.current;
    const picked = st.picked[qi];
    const checks = picked && "options" in picked ? new Set(picked.options) : new Set();
    const pickedOption = picked && "option" in picked ? picked.option : null;
    return v_flex().gap(6).p(8).rounded(6).border_1().border_color(t.border).when(done, (e) => e.opacity(0.7))
      .child(h_flex().gap(6).flex_wrap().items_center()
        .when(Boolean(q.header), (e) => e.child(chip(ctx, q.header)))
        .when(qs.length > 1, (e) => e.child(dim(ctx, T.card.ofTotal(qi + 1, qs.length), 10.5)))
        .when(q.multiSelect && !done, (e) => e.child(dim(ctx, T.card.checkAny, 10.5)))
        .when(now, (e) => e.child(div().text_size(10.5).text_color(t.accent).child(T.card.nowInTerminal)))
        .when(done, (e) => e.child(div().text_size(10.5).text_color(t.ansi2).child(`✓ ${T.card.doneInTerminal}`)))
        .when(done && Boolean(merged) && ctx.live && ctx.interactive, (e) => e.child(linkish(ctx, `go-${qi}`, T.card.seeOrChange, (cx) => ctx.send(cx, A.answerNav(p.key, qi - merged.current))))))
      .child(div().text_size(13).font_medium().text_color(t.foreground).child(q.question))
      .when(!done, (e) => e
        .child(q.multiSelect
          ? optionList(ctx, `q${qi}`, q.options, {
            checks,
            onPick: (i, cx) => {
              const next = A.toggled(checks, i);
              set(qi, next.size ? { options: A.sortedNumbers(next) } : null, cx);
            },
          })
          : optionList(ctx, `q${qi}`, q.options, { picked: pickedOption, onPick: (option, cx) => set(qi, { option }, cx) }))
        .when(picked && "text" in picked, (x) => x.child(div().text_size(11).text_color(t.muted).child(`✓ ${T.card.yourAnswer} ${picked.text}`)))
        .when(!q.multiSelect && ctx.interactive, (x) => x.child(textRow(ctx, `q${qi}`, T.card.typeOther, (text, cx) => set(qi, { text }, cx)))));
  };

  return v_flex().gap(8)
    .when(p.context ?? merged?.context, (e) => e.child(said(ctx, p.context ?? merged?.context)))
    .children(qs.map(block))
    .when(!single && ctx.interactive, (e) => e.child(h_flex().gap(8).items_center()
      .child(div().flex_1().text_size(11).text_color(t.dim).child(T.card.answeredCount(answered, neededCount)))
      .child(button(ctx, "send", neededCount > 1 ? T.card.sendAnswers : T.card.follow, (cx) => ctx.send(cx, A.answerList(p.key, st.picked)), { primary: true, disabled: !complete }))));
}

// ── Revisão das respostas ──────────────────────────────────────────────────
function review(ctx) {
  const { t, st, p } = ctx;
  A.learnReview(p, st.seq);
  // a revisão é a etapa depois da última pergunta: voltar k etapas leva à pergunta k
  const n = p.answers.length;
  return v_flex().gap(8)
    .child(div().text_size(13).font_medium().text_color(t.foreground).child(T.card.reviewTitle))
    .children(p.answers.map((a, i) => v_flex().gap(2).px(8).py(6).rounded(6).bg(t.raised)
      .child(h_flex().gap(8).items_start()
        .child(div().flex_1().min_w(0).text_size(12).text_color(t.foreground).child(a.question))
        .when(ctx.live && ctx.interactive, (e) => e.child(linkish(ctx, `chg-${i}`, T.card.change, (cx) => ctx.send(cx, A.answerNav(p.key, i - n))))))
      // a resposta que rolou para fora da tela: a que se deu pelo cartão
      .child(div().text_size(11.5).text_color(t.muted).child(`→ ${a.answer ?? A.recall(st.seq, a.question) ?? T.card.answeredElsewhere}`))))
    .when(ctx.interactive, (e) => e.child(buttonRow(...p.options.map((o, i) =>
      button(ctx, `rv-${i}`, /^submit/i.test(o.label) ? T.card.submit : /^cancel/i.test(o.label) ? T.card.cancel : o.label,
        (cx) => ctx.send(cx, A.answerOption(p.key, i)), { primary: i === 0 })))));
}

// Os botões de plano e permissão: uma opção cada, menos a que pede texto (essa vira caixa).
function optionButtons(ctx, labelOf) {
  const { p } = ctx;
  return buttonRow(...p.options.map((o, i) => (o.wantsText ? null
    : button(ctx, `ob-${i}`, labelOf(o.label), (cx) => ctx.send(cx, A.answerOption(p.key, i)), { primary: i === 0, tip: o.label }))));
}

const hasWantsText = (ctx) => ctx.p.options.some((o) => o.wantsText);

function wantsTextRow(ctx, placeholder) {
  const { p } = ctx;
  const at = p.options.findIndex((o) => o.wantsText);
  return textRow(ctx, "want", placeholder, (text, cx) => ctx.send(cx, A.answerOptionText(p.key, at, text)));
}

// ── Plano ──────────────────────────────────────────────────────────────────
function plan(ctx) {
  const { t, p } = ctx;
  return v_flex().gap(8)
    .child(div().text_size(13).font_medium().text_color(t.foreground).child(T.card.planReady))
    .when(Boolean(p.plan), (e) => e.child(v_flex().id(`c-${ctx.sid}-plan`).max_h(260).overflow_y_scrollbar().p(8).rounded(6).bg(t.raised)
      .child(md(ctx, "plan", p.plan, 12))))
    .when(ctx.interactive, (e) => e
      .child(optionButtons(ctx, (label) => {
        const k = A.planLabelKey(label);
        return k ? T.card.plan[k] : label;
      }))
      .when(hasWantsText(ctx), (x) => x.child(wantsTextRow(ctx, T.card.typePlan))));
}

// ── Permissão lida da tela ─────────────────────────────────────────────────
function screenPermission(ctx) {
  const { t, p } = ctx;
  const tk = A.permTitleKey(p.title);
  const title = tk ? T.card.permTitle[tk[0]](tk[1]) : p.title;
  const mono = typeof settings()?.font_family === "string" ? settings().font_family : null;
  return v_flex().gap(8)
    .when(p.context, (e) => e.child(said(ctx, p.context)))
    .child(div().text_size(13).font_medium().text_color(t.ansi3).child(`⚠ ${title}`))
    .when(Boolean(p.tool || p.detail), (e) => e.child(h_flex().gap(6).items_start()
      .when(Boolean(p.tool), (x) => x.child(div().flex_none().text_size(12).font_semibold().text_color(t.foreground).child(p.tool)))
      .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.muted).when(Boolean(mono), (x) => x.font_family(mono)).child(p.detail))))
    // o que vai ser feito (o comando, o trecho do arquivo), sem as duas primeiras linhas
    .when(p.preview.length > 2, (e) => e.child(v_flex().id(`c-${ctx.sid}-prev`).max_h(140).overflow_y_scrollbar().p(8).rounded(6).bg(t.raised)
      .children(p.preview.slice(2).map((l) => div().text_size(11).text_color(t.muted).when(Boolean(mono), (x) => x.font_family(mono)).child(l)))))
    .when(ctx.interactive, (e) => e
      .child(optionButtons(ctx, (label) => {
        const k = A.permLabelKey(label);
        return k ? T.card.perm[k[0]](k[1]) : label;
      }))
      .when(hasWantsText(ctx), (x) => x.child(wantsTextRow(ctx, T.card.typeNo))));
}

// Permissão do transcript: só o pedido; ela se responde no terminal.
function transcriptPermission(ctx) {
  const { t, p } = ctx;
  return v_flex().gap(6)
    .child(h_flex().gap(6).items_start()
      .child(div().flex_none().text_size(12).font_semibold().text_color(t.ansi3).child(`⚠ ${p.tool ?? ""}`))
      .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.muted).child(p.detail ?? "")))
    .child(dim(ctx, T.card.transcriptPerm));
}

// ── Pergunta no fim de um turno (reply) ────────────────────────────────────
const suggestion = (ctx) =>
  ctx.p.suggestion && ctx.interactive
    ? h_flex().id(`c-${ctx.sid}-sugg`).gap(6).items_center().px(8).py(5).rounded(6).border_1().border_color(ctx.t.border)
      .text_size(11.5).when(!ctx.live, (e) => e.opacity(0.5))
      .when(ctx.live, (e) => e.cursor_pointer().hover((x) => x.bg(ctx.t.hover)).tooltip(T.card.suggestionTip)
        .on_click((_e, cx) => ctx.send(cx, A.answerText(ctx.p.key, ctx.p.suggestion))))
      .child(div().flex_none().text_color(ctx.t.dim).child(T.card.suggestion))
      .child(div().flex_1().min_w(0).truncate().text_color(ctx.t.foreground).child(ctx.p.suggestion))
    : null;

// As respostas prontas, se o retrato trouxer a lista (snap.quickReplies).
function quickReplies(ctx) {
  const list = Array.isArray(ctx.snap?.quickReplies) ? ctx.snap.quickReplies.filter((x) => typeof x === "string" && x.trim()) : [];
  if (!list.length || !ctx.interactive) return null;
  return buttonRow(...list.map((q, i) => button(ctx, `qr-${i}`, q, (cx) => ctx.send(cx, A.answerText(ctx.p.key, q)), { tip: q })));
}

/**
 * A sessão parou por um erro da API: o motivo, o que o Claude Code disse, e o que dá para
 * fazer — tentar de novo, compactar, ou escrever outra coisa.
 */
function apiError(ctx) {
  const { t, p } = ctx;
  const e = A.describeApiError(p.error ?? {});
  const msg = T.card.api[e.kind];
  const rate = e.kind.startsWith("rate");
  const detail = rate ? (e.when ? T.card.api.resets(e.when) : null) : msg.detail ?? null;
  const hint = rate && e.when ? msg.hint : null;
  const label = e.action === "compact" ? T.card.api.compact : rate ? T.card.api.resume : T.card.api.retry;
  const text = e.action === "compact" ? "/compact" : T.card.retryText;
  const raw = String(p.error?.text ?? "");
  return v_flex().gap(8)
    .child(v_flex().gap(3)
      .child(div().text_size(13).font_medium().text_color(t.ansi1).child(`⚠ ${msg.title}`))
      .when(Boolean(detail), (x) => x.child(div().text_size(11.5).text_color(t.muted).child(detail)))
      .child(div().text_size(11).text_color(t.dim).child(raw.length > 300 ? raw.slice(0, 299) + "…" : raw))
      .when(Boolean(hint), (x) => x.child(dim(ctx, hint))))
    .when(Boolean(e.action) && ctx.interactive, (x) => x.child(buttonRow(button(ctx, "retry", label, (cx) => ctx.send(cx, A.answerText(p.key, text)), { primary: true, tip: text }))))
    .when(ctx.interactive, (x) => x.child(textRow(ctx, "reply", T.card.typeElse, (v, cx) => ctx.send(cx, A.answerText(p.key, v)))));
}

function reply(ctx) {
  const { t, p } = ctx;
  if (p.error) return apiError(ctx);
  const r = A.replyQuestions(p);
  const intro = r.intro ? said(ctx, r.intro, "intro") : null;
  const outro = r.outro ? md(ctx, "outro", r.outro, 12, t.muted) : null;
  return r.qs.length > 1 ? multiReply(ctx, r, intro, outro) : singleReply(ctx, r, intro, outro);
}

function singleReply(ctx, r, intro, outro) {
  const { t, st, p } = ctx;
  const q = r.qs[0];
  const opts = q.options.map((o) => ({ label: o.label, description: o.detail }));
  return v_flex().gap(8)
    .when(intro, (e) => e.child(intro))
    .child(md(ctx, "ask", q.question, 13))
    .when(Boolean(q.context), (e) => e.child(md(ctx, "askctx", q.context, 12, t.muted)))
    .when(q.options.length > 0 && !q.multi, (e) => e.child(optionList(ctx, "o", opts, {
      onPick: (i, cx) => ctx.send(cx, A.answerText(p.key, A.optionText(q.options[i]))),
    })))
    // múltipla escolha escrita: marca quantas quiser e envia as marcadas numa linha
    .when(q.options.length > 0 && q.multi, (e) => e.child(v_flex().gap(6)
      .child(dim(ctx, T.card.checkAny))
      .child(optionList(ctx, "o", opts, { checks: st.mchecks, onPick: (i, cx) => { st.mchecks = A.toggled(st.mchecks, i); cx.notify(); } }))
      .when(ctx.interactive, (x) => x.child(h_flex().gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child(T.card.checked(st.mchecks.size)))
        .child(button(ctx, "marked", T.card.sendMarked, (cx) => ctx.send(cx, A.answerText(p.key, A.markedLine(q.options, st.mchecks))), { primary: true, disabled: !st.mchecks.size }))))))
    .when(outro, (e) => e.child(outro))
    .when(q.yesNo && ctx.interactive, (e) => e.child(buttonRow(
      button(ctx, "yes", T.card.yesGo, (cx) => ctx.send(cx, A.answerText(p.key, T.card.yesGoText)), { primary: true }),
      button(ctx, "no", T.card.noWait, (cx) => ctx.send(cx, A.answerText(p.key, T.card.noWaitText))))))
    .when(ctx.interactive, (e) => e.child(textRow(ctx, "reply", T.card.typeReply, (v, cx) => ctx.send(cx, A.answerText(p.key, v)))))
    .when(quickReplies(ctx), (e) => e.child(quickReplies(ctx)))
    .when(suggestion(ctx), (e) => e.child(suggestion(ctx)));
}

/**
 * Várias perguntas no fim do turno: um bloco por pergunta, cada um com a resposta dele; um botão
 * só manda tudo numa linha ("1) … · 2) …"), no número que o Claude deu. Dá para mandar só algumas.
 */
function multiReply(ctx, r, intro, outro) {
  const { t, st, p } = ctx;
  const qs = r.qs;
  const name = (i) => `r${i}`;
  const answers = qs.map((_, i) => st.text[name(i)] ?? "");
  const filled = answers.filter((a) => a.trim()).length;
  // a resposta de cada pergunta é o texto com os caminhos dos anexos no fim; as opções marcadas só mexem no texto
  const shownOf = (i) => ctx.attach(name(i)).shown();
  const setAnswer = (i, v, cx) => {
    ctx.attach(name(i)).type(v);
    st.inputs.get(name(i))?.set_value(v);
    cx.notify();
  };
  const sendAll = (cx) => {
    const line = A.replyLine(qs, qs.map((_, i) => st.text[name(i)] ?? ""));
    if (line && ctx.live) ctx.send(cx, A.answerText(p.key, line));
  };
  const block = (q, i) => {
    const n = q.n ?? i + 1;
    const opts = q.options.map((o) => ({ label: o.label, description: o.detail }));
    const cur = shownOf(i);
    return v_flex().gap(6).p(8).rounded(6).border_1().border_color(t.border)
      .child(h_flex().gap(8).items_start()
        .child(div().flex_none().text_size(12).font_semibold().text_color(t.accent).child(String(n)))
        .child(md(ctx, `ask${i}`, q.question, 13)))
      .when(Boolean(q.context), (e) => e.child(md(ctx, `askctx${i}`, q.context, 12, t.muted)))
      .when(q.multi && q.options.length > 0, (e) => e.child(dim(ctx, T.card.checkAny, 10.5)))
      .when(q.options.length > 0, (e) => e.child(optionList(ctx, `q${i}`, opts, {
        picked: q.multi ? undefined : q.options.findIndex((o) => A.optionText(o) === cur),
        checks: q.multi ? A.marked(q.options, cur) : undefined,
        onPick: (oi, cx) => setAnswer(i, q.multi ? A.toggleOption(q.options, cur, oi) : A.optionText(q.options[oi]), cx),
      })))
      .when(q.yesNo && ctx.interactive, (e) => e.child(buttonRow(
        button(ctx, `y${i}`, T.card.yes, (cx) => setAnswer(i, T.card.yes, cx), { primary: cur === T.card.yes }),
        button(ctx, `n${i}`, T.card.no, (cx) => setAnswer(i, T.card.no, cx), { primary: cur === T.card.no }))))
      // aqui o botão é o de baixo, que manda tudo; o Enter da caixa também
      .when(ctx.interactive, (e) => e.child(attachedField(ctx, name(i), `${T.card.typeAnswerOf(n)} (${T.card.enterSends})`, sendAll)));
  };
  return v_flex().gap(8)
    .when(intro, (e) => e.child(intro))
    .children(qs.map(block))
    .when(suggestion(ctx), (e) => e.child(suggestion(ctx)))
    .when(outro, (e) => e.child(outro))
    // uma resposta pronta vale para a mensagem inteira
    .when(quickReplies(ctx), (e) => e.child(quickReplies(ctx)))
    .when(ctx.interactive, (e) => e.child(h_flex().gap(8).items_center()
      .child(div().flex_1().text_size(11).text_color(t.dim).child(filled < qs.length ? T.card.answeredSome(filled, qs.length) : T.card.allAnswered))
      .child(button(ctx, "send", filled > 1 ? T.card.sendAnswers : T.card.sendOne, sendAll, { primary: true, disabled: !filled }))));
}

// ── O que o Maestro disse desta pergunta (o AssistNote do PendingCard.tsx, S2) ──
// Nada roda sozinho (o dono, 01/10: "só faça as coisas se programado e solicitado"): sem nota, o cartão só oferece o
// pedido; quem aperta é você. A nota tem o `.assist-note` do Electron: a marca MAESTRO, a borda verde-água à esquerda.
const teal = (t) => t.ansi6;
const RISK_TONE = { alto: (t) => t.ansi1, médio: (t) => t.ansi3, baixo: (t) => t.ansi2 };
/** Depois do pedido, enquanto a nota não chega (o retrato traz o "lendo"), o cartão segue dizendo que lê. */
const ASSIST_WAIT_MS = 10_000;

const maestroMark = (ctx) => div().flex_none().text_size(9.5).font_semibold().text_color(teal(ctx.t)).child(TS.card.tag.toUpperCase());

/** Uma caixa de uma linha sem anexos (a do Maestro não manda nada ao terminal): nasce num evento, como as outras. */
function plainField(ctx, name, placeholder, onSubmit, { disabled = false, tip = null } = {}) {
  const { t, st } = ctx;
  st.submits.set(name, onSubmit);
  const make = (cx, focus) => {
    sweep();
    let input = st.inputs.get(name);
    if (!input) {
      input = InputState.new({ placeholder, value: st.text[name] ?? "" });
      input.on("change", () => {
        st.text[name] = input.value();
      });
      input.on("submit", (_e, cx) => st.submits.get(name)?.(cx));
      st.inputs.set(name, input);
      cx.notify();
    }
    if (focus) {
      input.focus();
      cx.timer.after(80, () => input.focus());
    }
  };
  if (!disabled) st.makers.set(name, make);
  const frame = (el) => el.flex_1().min_w(160).h(28).px(9).rounded(8).border_1().border_color(t.border).bg(t.background).text_size(12);
  const input = st.inputs.get(name);
  if (input && !disabled) return frame(Input.new(input)).text_color(t.foreground);
  const shown = st.text[name] ?? "";
  const el = frame(h_flex().id(`c-${ctx.sid}-f-${name}`).items_center().text_color(shown ? t.foreground : t.dim))
    .child(div().min_w(0).truncate().child(shown || placeholder));
  if (disabled) return el.opacity(0.5);
  return el.cursor_pointer().when(Boolean(tip), (e) => e.tooltip(tip)).on_click((_e, cx) => make(cx, true));
}

/** O pedido ao Maestro: o botão pronto (sem nota ainda), a caixa do seu pedido (Enter envia) e o "lendo…". */
function assistAsk(ctx, actions, { working, preset, failed }) {
  const { t, st } = ctx;
  const a = st.assist;
  const req = requestOf(actions);
  const reading = working || a.busy || Date.now() < a.waitUntil;
  const ask = (payload, cx) => {
    if (a.busy || working) return;
    a.busy = true;
    a.err = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try {
        r = await req("maestro.card", { sessionId: ctx.sid, ...payload });
      } catch (e) {
        r = { error: String(e?.message ?? e) };
      }
      a.busy = false;
      if (r?.error) {
        a.err = r.error;
        // o que você escreveu volta para a caixa
        if (payload.ask) {
          st.text.assist = payload.ask;
          st.inputs.get("assist")?.set_value(payload.ask);
        }
      } else a.waitUntil = Date.now() + ASSIST_WAIT_MS;
      cx.notify();
    });
  };
  const send = (cx) => {
    const v = (st.text.assist ?? "").trim();
    if (!v || reading) return;
    st.text.assist = "";
    st.inputs.get("assist")?.set_value("");
    ask({ ask: v }, cx);
  };
  const err = a.err ?? failed;
  return h_flex().id(`c-${ctx.sid}-assist-ask`).w_full().gap(10).items_center().flex_wrap()
    .when(reading, (e) => e.child(div().id(`c-${ctx.sid}-assist-wait`).flex_none().text_size(12).text_color(t.muted)
      .loop("opacity", { from: 0.45, to: 1, period: 1600 }).child(TS.card.working)))
    .when(!reading && Boolean(preset), (e) => e.child(h_flex().id(`c-${ctx.sid}-assist-go`).flex_none().gap(7).px(10).py(5).rounded(6).items_center()
      .border_1().border_color(t.input).bg(t.raised).text_size(12).text_color(t.foreground)
      .cursor_pointer().hover((x) => x.opacity(0.88)).tooltip(TS.card.presetTip)
      .on_click((_e, cx) => ask({}, cx))
      .child(maestroMark(ctx))
      .child(div().child(preset))))
    .child(plainField(ctx, "assist", preset ? TS.card.askOther : TS.card.askMore, send, { disabled: reading, tip: TS.card.inputTip }))
    .when(Boolean(err) && !reading, (e) => e.child(div().w_full().text_size(11.5).text_color(t.ansi1).child(err)));
}

/** O selo do risco da permissão ("risco médio"), nas cores do Electron. */
function riskChip(ctx, risk) {
  const tone = (RISK_TONE[risk] ?? RISK_TONE.médio)(ctx.t);
  return div().flex_none().px(7).rounded_full().text_size(10.5).font_semibold().text_color(tone).bg(`${tone}24`).child(TS.card.risk(risk));
}

/** A resposta que o Maestro sugere: um clique a envia (o `.suggest.assist-suggest`). */
function assistSuggestion(ctx, text) {
  const { t } = ctx;
  const el = h_flex().id(`c-${ctx.sid}-assist-sugg`).gap(8).items_start().px(10).py(6).rounded(8).border_1().border_color(`${teal(t)}66`).bg(`${teal(t)}1a`)
    .child(div().flex_none().text_size(9.5).font_semibold().text_color(teal(t)).child(`✻ ${TS.card.suggestion.toUpperCase()}`))
    .child(div().flex_1().min_w(0).text_size(12).italic().text_color(t.foreground).child(text));
  if (!ctx.live) return el.opacity(0.5);
  return el.cursor_pointer().hover((e) => e.opacity(0.88)).tooltip(TS.card.suggestionTip)
    .on_click((_e, cx) => ctx.send(cx, A.answerText(ctx.p.key, text)));
}

/** A nota do Maestro, ou só o pedido (sem nota ainda). null sem `s.pending.assist` (o espelho, o Maestro desligado). */
function assistNote(ctx, actions) {
  const { t, p } = ctx;
  const a = p.assist;
  if (!a || typeof a !== "object") return null;
  const release = p.kind === "reply" && asksForRelease(p.question ?? p.text ?? "");
  const permission = p.kind === "permission";
  const empty = !a.summary && !a.suggestion && !a.risks && !a.explain && !a.answer;
  const what = release ? TS.card.review : permission ? TS.card.permission : TS.card.triage;
  const ask = assistAsk(ctx, actions, { working: Boolean(a.working), preset: empty ? what : null, failed: a.failed ?? null });
  if (empty) return ask;
  const risks = Array.isArray(a.risks) ? a.risks : null;
  return v_flex().id(`c-${ctx.sid}-assist`).w_full().gap(6).px(12).py(9).rounded(10).border_l(2).border_color(teal(t)).bg(`${teal(t)}12`)
    .max_h(260).overflow_y_scrollbar()
    .child(maestroMark(ctx))
    .when(Boolean(a.answer), (e) => e.child(v_flex().gap(4)
      .when(Boolean(a.asked), (x) => x.child(div().text_size(11).text_color(t.muted).child(TS.card.asked(a.asked))))
      .child(md(ctx, "assist-answer", a.answer, 12.5))))
    .when(Boolean(a.summary), (e) => e.child(div().text_size(12.5).line_height("19px").text_color(t.foreground).child(a.summary)))
    .when(Boolean(a.explain), (e) => e.child(h_flex().gap(6).items_start().flex_wrap()
      .when(Boolean(a.risk), (x) => x.child(riskChip(ctx, a.risk)))
      .child(div().flex_1().min_w(0).text_size(12.5).line_height("19px").text_color(t.foreground).child(a.explain))))
    .when(Boolean(risks?.length), (e) => e.child(v_flex().gap(2)
      .child(div().text_size(12).text_color(t.muted).child(TS.card.risksHead))
      .children((risks ?? []).map((r, i) => h_flex().id(`c-${ctx.sid}-risk-${i}`).gap(6).items_start().pl(6)
        .child(div().flex_none().text_size(12).text_color(t.muted).child("•"))
        .child(div().flex_1().min_w(0).text_size(12.5).line_height("18px").text_color(t.foreground).child(String(r)))))))
    .when(Boolean(risks) && risks.length === 0, (e) => e.child(div().text_size(12.5).text_color(t.foreground).child(TS.card.noRisk)))
    .when(p.kind === "reply" && ctx.interactive && Boolean(a.suggestion), (e) => e.child(assistSuggestion(ctx, a.suggestion)))
    .child(ask);
}

// "Maestro" no cartão. Se quebrar, o cartão segue sem ela.
function assistBlock(ctx, actions) {
  try {
    return assistNote(ctx, actions);
  } catch (e) {
    console.log(`terminus: a nota do Maestro de ${ctx.s.id} falhou: ${e?.message ?? e}`);
    return null;
  }
}

// ── O cartão ───────────────────────────────────────────────────────────────
function body(ctx) {
  const p = ctx.p;
  switch (p.kind) {
    case "question":
      return p.source === "screen" ? screenQuestion(ctx) : questions(ctx);
    case "review":
      return review(ctx);
    case "plan":
      return plan(ctx);
    case "permission":
      return p.source === "screen" ? screenPermission(ctx) : transcriptPermission(ctx);
    default:
      return reply(ctx);
  }
}

// O que avisa de uma pergunta de antes (outro turno a atropelou).
function heldNote(ctx) {
  const held = ctx.p.kind === "reply" ? ctx.p.held : null;
  if (!held) return null;
  const by = T.card.heldBy[held.by];
  const what = typeof by === "function" ? by(held.name) : by ?? T.card.heldBy.other;
  return div().text_size(11).text_color(ctx.t.muted).child(`${T.card.heldHead} · ${what}${ctx.s.state === "busy" ? T.card.heldBusy : ""}`);
}

// "membro do grupo X: quem decide é o líder" com "Levar ao líder" (G5). Se quebrar, o cartão segue sem ela.
function leaderNote(ctx, actions) {
  try {
    return toLeaderLine(ctx.t, ctx.s, ctx.snap, actions);
  } catch (e) {
    console.log(`terminus: "levar ao líder" de ${ctx.s.id} falhou: ${e?.message ?? e}`);
    return null;
  }
}

function footer(ctx) {
  const { t, st } = ctx;
  if (ctx.elsewhere) return div().text_size(11).text_color(t.ansi3).child(T.card.elsewhere);
  if (st.status.kind === "sending") return div().text_size(11).text_color(t.muted).child(T.card.sending);
  if (st.status.kind === "done") return div().text_size(11).text_color(t.ansi2).child(`✓ ${T.card.done}`);
  if (st.status.kind === "error") return div().text_size(11).text_color(t.ansi1).child(st.status.text);
  return null;
}

/**
 * O cartão da pendência de uma sessão. `actions.answer(sessionId, answer)` devolve
 * Promise<{ ok?, error? }>. Sem `actions`, ou com `s.where.canAnswer === false` (a sessão roda
 * fora do Terminus), o cartão só mostra a pergunta, sem botões.
 * `opts.bare`: sem a caixa em volta (o notch põe o cartão no corpo dele, com o cabeçalho e o paginador).
 */
export function pendingCard(t, s, snap, actions, opts = {}) {
  const p = s.pending;
  const st = stateFor(s, p);
  const elsewhere = s.where?.canAnswer === false;
  const interactive = !elsewhere && typeof actions?.answer === "function";
  const busy = st.status.kind === "sending" || st.status.kind === "done";
  const ctx = {
    t, s, p, snap, st, sid: s.id, elsewhere, interactive,
    // os anexos de uma caixa pelo nome; o valor dela é st.text[nome] (o texto com os caminhos no fim)
    attach: (name) => attachOf(st, name, { get: () => st.text[name] ?? "", set: (v) => { st.text[name] = v; } }),
    // pode clicar agora: enquanto envia (ou depois de respondida) os botões ficam apagados
    live: interactive && !busy,
    send(cx, answer) {
      if (!interactive || st.status.kind === "sending" || st.status.kind === "done") return;
      const key = st.key;
      st.status = { kind: "sending" };
      cx.notify();
      cx.spawn(async (cx) => {
        let r;
        try {
          r = await actions.answer(s.id, answer);
        } catch (e) {
          r = { error: String(e?.message ?? e) };
        }
        // a pergunta mudou enquanto isso: o estado novo já recomeçou
        if (st.key === key) {
          // andar entre perguntas não responde nada: o cartão segue aberto
          st.status = r?.ok ? (Number.isInteger(answer.nav) ? { kind: "idle" } : { kind: "done" }) : { kind: "error", text: r?.error ?? T.card.failed };
        }
        cx.notify();
      });
    },
  };
  const leader = leaderNote(ctx, actions);
  const assist = assistBlock(ctx, actions);
  const box = opts.bare ? v_flex().id(`card-${s.id}-${opts.bare}`).gap(10) : v_flex().id(`card-${s.id}`).gap(8).p(10).rounded(8).bg(t.surface).border_1().border_color(t.border);
  return box
    // apontar o mouse no cartão faz nascer as caixas de texto (não dá para nascerem no render)
    .on_hover((hovered, cx) => {
      if (!hovered) return;
      sweep();
      for (const [name, make] of st.makers) if (!st.inputs.has(name)) make(cx, false);
    })
    .when(heldNote(ctx), (e) => e.child(heldNote(ctx)))
    .when(Boolean(leader), (e) => e.child(leader))
    .when(Boolean(assist), (e) => e.child(assist))
    .child(body(ctx))
    .when(footer(ctx), (e) => e.child(footer(ctx)));
}
