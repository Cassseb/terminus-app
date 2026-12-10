// As sessões, como as do Terminus em Electron (Panel.tsx: SessionRow; styles.css: .sess, .state-mark, a coluna
// da lateral). O dono (09/12): "esse terminus na lateral fica confuso" — as sessões ocupavam espaço demais, os
// nomes eram o título vindo da primeira resposta, e o que pede você se perdia no meio. Então:
//
// - cada sessão em DUAS linhas: em cima o estado (o ponto do Electron), o nome, as marcas, a pasta e o branch e,
//   à direita, o custo e o ⋯; embaixo o que ela faz (há quanto tempo), a fila e o gatilho, o modelo e o esforço,
//   o modo e o contexto. O nome é o da tela (parts.js, sessionTitle): o apelido, o título sem o "(Branch)", ou a
//   pasta quando o título é uma resposta ("a) Sim (recomendado)");
// - o que pede você PRIMEIRO, num bloco só no alto (`attentionView`): cada pergunta com quem, o quê, há quanto
//   tempo e onde, e o cartão de responder; depois o gatilho que espera o seu OK. Na lista, quem pede você vem antes
//   de quem trabalha, e quem trabalha antes das paradas (a ordem do Electron);
// - limites, máquina e sessões cada um no seu bloco (main.js e view/notch.js os empilham; os limites estão em
//   view/limits.js).
//
// A mesma linha serve o painel da janela (com o ⋯ e o clique no modelo) e o painel do notch (com o "Responder",
// que desce o cartão; o grupo vira um chip na linha). Com grupos (G1), no painel, as sessões entram nas caixas
// deles (view/groups.js), o líder primeiro, e depois vêm as "Sem grupo".
// O movimento é o nativo do gpui-kit: a linha nova aparece em opacidade (fadeIn), o anel de "trabalhando" gira e
// o ponto de "espera você" respira sem timer; nada pula quando o retrato chega (as linhas têm a altura fixa).
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { IS_EN, T } from "../texts.js";
import { G } from "../texts/groups.js";
import { fmtUsd, splitModelLabel } from "../lib/format.js";
import { personaById } from "../lib/personas.js";
import { currentService } from "../service.js";
import { palette, alpha, stateMark, blockHead, ctxColor, familyColor, sessionTitle, ago, span } from "./parts.js";
import { pendingCard, pruneCards } from "./card.js";
import { groupsView } from "./groups.js";
import { groupColor, queueChip } from "./groups-calc.js";
import { watchChip, openModels, modelTip, panelTriggerCard } from "./trigger-watch.js";
import { toolsButton, sessionTools } from "./session-tools.js";
// S4: o Codex, o OpenCode e o Antigravity — a etiqueta do agente, os tokens, o 5h/7d da conta
import { sessionAgentTag, sessionTokens, sessionLimitChips } from "./agent-limits.js";
import { mixedAgents } from "./agents-calc.js";
import { cardsOf, verbOf, orderSessions, asksYou } from "./notch-calc.js";
import { fadeIn } from "./triggers-ui.js";
// S2: o diagnóstico do Maestro na linha da sessão (o `sess-diag` do Electron)
import { T as TS } from "../texts/maestro-screen.js";

export { orderSessions };

const TX = IS_EN
  ? {
      needsYou: "Needs you",
      // o estado numa palavra ou duas (a linha de baixo tem de caber numa coluna estreita)
      state: { waiting: "waiting for you", permission: "asks for permission", busy: "working", idle: "idle", background: "in the background" },
      pending: { permission: "asks for permission", plan: "wants a plan approved", question: "asks you", review: "wants to confirm", reply: "asks you", error: "stopped on an error" },
      verbs: { permission: "asks for permission", plan: "wants a plan approved", asks: "asks", error: "stopped on an error", review: "wants to confirm", decision: "needs a decision" },
      waitingSince: (x) => `waiting ${x}`,
      goTip: "Click to go to this session's terminal",
      answer: "Answer",
      answerTip: "Bring this question's card down",
      share: (kind, v) => `Estimate: ${v} points of the ${kind === "five" ? "5-hour" : "7-day"} limit came from this session (its share of the cost of all Claude Code sessions on this machine since the window began)`,
      cacheCold: "the prompt cache went cold; the next message rebuilds it",
      cacheWarm: (at) => `prompt cache, expires at ${at}`,
      bgTip: (n) => `${n} background ${n === 1 ? "command" : "commands"} running in this session`,
      lines: "lines added and removed",
      groupTip: (name, leader) => `group “${name}”${leader ? " — this session is the leader" : ""}`,
    }
  : {
      needsYou: "Pede você",
      // o estado numa palavra ou duas (a linha de baixo tem de caber numa coluna estreita)
      state: { waiting: "espera você", permission: "pede permissão", busy: "trabalhando", idle: "parada", background: "em segundo plano" },
      pending: { permission: "pede permissão", plan: "quer aprovar um plano", question: "pergunta", review: "quer confirmar", reply: "pergunta", error: "parou por um erro" },
      verbs: { permission: "pede permissão", plan: "quer aprovar um plano", asks: "pergunta", error: "parou por um erro", review: "quer confirmar", decision: "precisa de uma decisão" },
      waitingSince: (x) => `esperando ${x}`,
      goTip: "Clique para ir ao terminal desta sessão",
      answer: "Responder",
      answerTip: "Descer o cartão desta pergunta",
      share: (kind, v) => `Estimativa: ${v} pontos do limite de ${kind === "five" ? "5 horas" : "7 dias"} vieram desta sessão (a proporção do custo dela entre todas as sessões do Claude Code nesta máquina desde o início da janela)`,
      cacheCold: "o cache de prompt esfriou; a próxima mensagem recria",
      cacheWarm: (at) => `cache de prompt, expira às ${at}`,
      bgTip: (n) => `${n} ${n === 1 ? "comando" : "comandos"} em segundo plano rodando nesta sessão`,
      lines: "linhas acrescentadas e tiradas",
      groupTip: (name, leader) => `grupo “${name}”${leader ? " — esta sessão é a líder" : ""}`,
    };

const BRANCH_ICON = "mods/terminus/icons/notch-branch.svg";

/** S4: há mais de um agente na máquina (a etiqueta do Claude só aparece aí): uma conta por retrato. */
const mixedOf = new WeakMap();
const mixed = (snap) => {
  if (!snap) return false;
  if (!mixedOf.has(snap)) mixedOf.set(snap, mixedAgents(snap));
  return mixedOf.get(snap);
};

const stop = (cx) => {
  try {
    cx?.stop_propagation?.();
  } catch {
    // sem o stop: o clique também chega à linha (que leva ao terminal)
  }
};

// O que a sessão está fazendo, em palavras (o stateLabel do Electron: o que a pessoa tem a fazer, não o "input
// needed" de dentro do Claude Code), curtas como as da linha do notch. `tone` dá a cor: waiting âmbar, busy clara,
// idle apagada, error vermelha.
export function stateOf(s, now) {
  if (s.apiRetry) return { text: `${T.apiRetry}${s.apiRetry.status ? ` (${s.apiRetry.status})` : ""}`, tone: "error" };
  if (s.pending) {
    const k = s.pending.kind;
    return { text: k === "reply" && s.pending.error ? TX.pending.error : TX.pending[k] ?? TX.state.waiting, tone: k === "reply" && s.pending.error ? "error" : "waiting" };
  }
  if (s.stuck) return { text: T.stuck(span(s.stuck.since, now)), tone: "stuck" };
  if (s.state === "waiting") return { text: s.waitingFor === "permission" ? TX.state.permission : TX.state.waiting, tone: "waiting" };
  if (s.state === "idle" && (s.background || s.shells != null)) return { text: TX.state.background, tone: "idle" };
  return { text: TX.state[s.state] ?? s.state, tone: s.state === "busy" ? "busy" : "idle" };
}

const toneColor = (c, tone) => (tone === "waiting" ? c.amber : tone === "error" ? c.high : tone === "stuck" ? c.amber : tone === "busy" ? c.text2 : c.muted);

const two = (n) => String(n).padStart(2, "0");
/**
 * S2: o diagnóstico do Maestro (o porquê da queda, da travada ou do loop: `s.diagnosis`, da parte `maestro-auto`, só no
 * dono e por 2 h) — o `sess-diag` do painel do Electron (a borda verde-água à esquerda, o texto apagado), adaptado ao
 * painel compacto: um sinal na linha de baixo, logo depois do estado, com o começo do texto; o texto inteiro e a hora
 * no tooltip. Ele cede espaço primeiro (sobra ao menos o ✻), e sem diagnóstico não há nada: a linha não cresce.
 */
export function diagChip(c, id, d) {
  const at = new Date(d.at);
  const text = String(d.text ?? "").replace(/\s+/g, " ").trim();
  return h_flex().id(`${id}-diag`).gap(4).items_center().min_w(24).max_w(260).flex_shrink_1().h(15).pl(6).pr(5).rounded(4)
    .border_l(2).border_color(c.teal).bg(alpha(c.teal, 0.08)).text_size(10.5).text_color(c.text2)
    .tooltip(TS.diagTip(`${two(at.getHours())}:${two(at.getMinutes())}`, String(d.text ?? "")))
    .child(div().flex_none().font_semibold().text_color(c.teal).child("✻"))
    .child(div().min_w(0).truncate().child(text));
}

// ── As peças da linha ───────────────────────────────────────────────────────────────────────────

/** O modelo, a etiqueta ("1M"), o esforço, ∴ e ↯ (o ModelBits compacto): um botão que abre a aba Modelo com a sessão. */
function modelBits(t, c, s, id) {
  const { name, tag } = splitModelLabel(s.model.label);
  const el = h_flex().id(`${id}-model`).gap(5).items_center().flex_none().rounded(5)
    .child(div().font_semibold().text_color(familyColor(c, s.model.family)).child(name))
    .when(Boolean(tag), (e) => e.child(div().px(4).rounded(5).border_1().border_color(c.line2).text_size(9.5).font_semibold().text_color(c.tokLabel).child(tag)))
    .when(Boolean(s.effort), (e) => e.child(div().font_semibold().text_color(c.effort[s.effort] ?? c.muted).child(s.effort)))
    .when(Boolean(s.thinking), (e) => e.child(div().text_color(c.thinking).child("∴")))
    .when(Boolean(s.fast), (e) => e.child(div().font_bold().text_color(c.fast).child("↯")));
  // o modelo do Codex e do OpenCode não se troca por aqui
  if (s.agent && s.agent !== "agy") return el;
  return el.cursor_pointer().tooltip(modelTip).hover((e) => e.bg(c.hover))
    .on_mouse_down("left", (_e, cx) => stop(cx))
    .on_click((_e, cx) => {
      stop(cx);
      openModels(s.id);
    });
}

/** O modo num chip na cor dele (o ModeChip do Electron): auto âmbar, manual cinza, plano verde-água, permissão total vermelho. */
function modeChip(c, mode) {
  const col = c.modes[mode] ?? c.modes.other;
  const play = mode !== "default" && mode !== "plan" && mode !== "dontAsk" && mode !== "readOnly";
  return h_flex().gap(3).items_center().flex_none().h(16).px(6).rounded(6).bg(alpha(col, 0.11)).border_1().border_color(alpha(col, 0.26))
    .text_size(10.5).font_semibold().text_color(col)
    .child(div().text_size(8.5).opacity(0.9).child(play ? "▶" : "‖"))
    .child(T.mode[mode] ?? mode);
}

/** O contexto: a barrinha de 26 px e o %, na cor da faixa (verde, âmbar, vermelho). */
function ctxBits(c, pct) {
  const color = ctxColor(c, pct);
  const p = Math.max(0, Math.min(100, pct));
  return h_flex().gap(5).items_center().flex_none()
    .child(div().relative().w(26).h(3).rounded(2).bg(alpha(c.ink, 0.08))
      .child(div().absolute().left(0).top(0).h(3).w(Math.round((26 * p) / 100)).rounded(2).bg(color)))
    .child(div().font_semibold().text_color(color).child(`${Math.round(pct)}%`));
}

/** A pasta e o branch (o `.where` do Electron), e o @nome no grupo; a pasta some quando o nome já é ela. */
function whereBits(c, s, id, name) {
  const peer = s.group && s.peer ? `@${s.peer}` : null;
  const dir = name.fromDir ? null : s.dirName || null;
  const git = s.git?.branch ? s.git : null;
  if (!peer && !dir && !git) return null;
  return h_flex().gap(6).items_center().min_w(0).flex_shrink_1().overflow_hidden().text_size(11).whitespace_nowrap()
    .when(Boolean(peer), (e) => e.child(div().id(`${id}-peer`).flex_none().text_color(c.muted).tooltip(G.peerTip).child(peer)))
    .when(Boolean(dir), (e) => e.child(div().min_w(0).flex_shrink_1().truncate().text_color(c.dir).child(dir)))
    .when(Boolean(git), (e) => e.child(h_flex().min_w(0).flex_shrink_1().gap(3).items_center().text_color(c.git)
      .child(svg(BRANCH_ICON).size(9).flex_none().text_color(c.git))
      .child(div().min_w(0).truncate().child(git.branch))
      .when(Boolean(git.dirty), (x) => x.child(div().flex_none().font_bold().text_color(c.dirty).child("✱")))));
}

const pill = (c, id, color, label, tip) =>
  div().id(id).flex_none().h(16).px(6).rounded(6).flex().items_center().bg(alpha(color, 0.11)).border_1().border_color(alpha(color, 0.26))
    .text_size(10).font_semibold().text_color(color).when(Boolean(tip), (e) => e.tooltip(tip)).child(label);

/**
 * As marcas depois do nome. No painel (os grupos são caixas): ★ líder, a persona, "temporário". No notch (uma lista
 * só): o grupo num chip na cor dele, com a coroa da líder. Sempre: o agente (o do Claude só com outro agente na
 * máquina) e a outra conta.
 */
function tags(t, c, s, id, o) {
  const out = [];
  const g = s.group;
  if (g && o.groupChip && g.name) {
    const gc = groupColor(t, g.color);
    out.push(pill(c, `${id}-group`, gc, g.leader ? `${g.name} ♛` : g.name, TX.groupTip(g.name, g.leader)));
  } else if (g) {
    if (g.leader) out.push(pill(c, `${id}-leader`, groupColor(t, g.color), `★ ${G.leaderTag}`, G.leaderTip(g.name)));
    if (g.persona && g.persona !== "lider") {
      const p = o.snap?.personas?.find((x) => x.id === g.persona) ?? personaById(g.persona);
      out.push(pill(c, `${id}-persona`, c.text2, p?.title ?? g.persona, p ? G.personaTip(p.title, p.description) : g.persona));
    }
    if (g.temp) out.push(pill(c, `${id}-temp`, c.muted, G.tempTag, G.tempTip));
  }
  const agentTag = sessionAgentTag(t, s, Boolean(o.mixed));
  if (agentTag) out.push(agentTag);
  if (s.otherAccount) out.push(pill(c, `${id}-acct`, c.amber, T.otherAccountTag(s.otherAccount.name), null));
  return out;
}

/** A fatia da sessão num limite (o ShareChip do Electron): "5h ~3%", estimativa pelo livro-razão. */
function shareChip(c, id, kind, value) {
  if (value == null) return null;
  const text = value > 0 && value < 0.5 ? "<1%" : `~${Math.round(value)}%`;
  return h_flex().id(`${id}-share-${kind}`).gap(3).items_baseline().flex_none().tooltip(TX.share(kind, value.toFixed(1)))
    .child(div().text_size(10).font_bold().text_color(kind === "five" ? c.fiveLabel : c.weekLabel).child(kind === "five" ? "5h" : "7d"))
    .child(div().text_size(11).font_semibold().text_color(c.text2).child(text));
}

/** O cache de prompt, só quando importa (esfriando nos últimos 5 min, ou frio): o resto da coluna da lateral do Electron. */
function cacheChip(c, id, cache, now) {
  if (!cache?.warm) return null;
  const left = cache.expiresAt - now;
  if (left > 5 * 60_000) return null;
  const cold = left <= 0;
  const d = new Date(cache.expiresAt);
  const at = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return div().id(`${id}-cache`).flex_none().h(15).px(6).rounded(8).flex().items_center().border_1()
    .border_color(cold ? c.line2 : alpha(c.amber, 0.4)).text_size(10.5).text_color(cold ? c.faint : c.amber)
    .tooltip(cold ? TX.cacheCold : TX.cacheWarm(at))
    .child(cold ? T.cacheCold : T.cache(Math.ceil(left / 60000)));
}

/**
 * A linha de uma sessão, em duas linhas (o SessionRow do Electron, enxuto como o da coluna da lateral).
 * @param {object} t as cores do app (theme())
 * @param {object} s a sessão
 * @param {number} now
 * @param {{ c?: object, prefix?: string, snap?: object, actions?: object, tools?: boolean, groupChip?: boolean,
 *   wide?: boolean, mixed?: boolean, onGo?: (s, cx) => void, onAnswer?: (s, cx) => void }} [o]
 *   `prefix`: o começo dos ids ("session" no painel, "nsess" no notch); `tools`: o ⋯ (T2) e o valor do gatilho;
 *   `groupChip`: o grupo num chip (o notch); `wide`: há largura (a fatia de cada limite e as linhas mudadas);
 *   `onGo`: o clique na linha leva ao terminal; `onAnswer`: o "Responder" (desce o cartão).
 */
export function sessionRow(t, s, now, o = {}) {
  const c = o.c ?? palette(t);
  const id = `${o.prefix ?? "session"}-${s.id}`;
  const st = stateOf(s, now);
  const needs = asksYou(s);
  const name = sessionTitle(s);
  const since = s.since ? ago(s.since, now) : "";
  const fresh = !since || since === "agora" || since === "now";
  const queued = o.tools ? queueChip(G, s.queue) : null;
  const watch = o.tools ? watchChip(t, s, o.snap, o.actions) : null;
  const tokens = sessionTokens(t, s);
  const pct = s.ctx?.pct;
  const shells = s.shells != null && s.shells > 0 ? s.shells : 0;
  const lines = o.wide && (s.cost?.linesAdded || s.cost?.linesRemoved);
  const answer = Boolean(s.pending) && typeof o.onAnswer === "function";
  // (o .child do gpui-kit não aceita null: cada peça que pode faltar entra por um .when)
  const where = whereBits(c, s, id, name);
  const shares = o.wide ? [shareChip(c, id, "five", s.share?.five_hour), shareChip(c, id, "week", s.share?.seven_day)].filter(Boolean) : [];
  const cache = cacheChip(c, id, s.cache, now);

  // em cima: o nome (corta primeiro), as marcas, a pasta e o branch; à direita o Responder, o custo, o ⋯
  const ident = h_flex().gap(8).items_center().flex_1().min_w(0).overflow_hidden()
    .child(div().min_w(0).flex_shrink_1().truncate().text_size(12.5).font_semibold().text_color(c.text).child(name.title))
    .children(tags(t, c, s, id, o))
    .when(Boolean(where), (el) => el.child(where));
  const right = h_flex().gap(8).items_center().flex_none()
    .when(answer, (el) => el.child(div().id(`${id}-answer`).flex_none().h(20).px(9).rounded(7).flex().items_center()
      .bg(alpha(c.amber, 0.14)).border_1().border_color(alpha(c.amber, 0.4)).text_size(11).font_semibold().text_color(c.amber)
      .cursor_pointer().hover((e) => e.bg(alpha(c.amber, 0.24))).tooltip(TX.answerTip)
      .on_mouse_down("left", (_e, cx) => stop(cx))
      .on_click((_e, cx) => {
        stop(cx);
        o.onAnswer(s, cx);
      })
      .child(TX.answer)))
    .children(shares)
    .when(s.cost?.usd != null, (el) => el.child(div().flex_none().text_size(11.5).font_semibold().text_color(c.text2).child(fmtUsd(s.cost.usd))))
    .when(Boolean(tokens), (el) => el.child(tokens))
    // o ⋯ (T2): mensagem, comando, sessão nova aqui, copiar a última resposta, apelido
    .when(Boolean(o.tools), (el) => el.child(toolsButton(t, s, o.actions)));
  const top = h_flex().h(18).gap(8).items_center().min_w(0).child(ident).child(right);

  // embaixo: o que ela faz (e a fila, o gatilho), o modelo e o esforço, o modo, os comandos de fundo, o contexto
  const meta = h_flex().h(17).gap(9).items_center().min_w(0).overflow_hidden().whitespace_nowrap().text_size(11).text_color(c.muted)
    .child(div().flex_none().text_color(toneColor(c, st.tone)).child(st.text + (fresh ? "" : ` · ${since}`)))
    // S2: o diagnóstico do Maestro, discreto (só quando há)
    .when(Boolean(s.diagnosis?.text), (el) => el.child(diagChip(c, id, s.diagnosis)))
    // a fila do motor: "na fila: aviso do grupo …", e por que ainda espera
    .when(Boolean(queued), (el) => el.child(h_flex().id(`${id}-queue`).gap(3).items_center().min_w(0).flex_shrink_1().h(16).px(5).rounded(5).bg(alpha(c.ink, 0.06))
      .text_size(10.5).text_color(c.text2).tooltip(queued.tip)
      .child(div().flex_none().text_color(c.amber).child("ϟ"))
      .child(div().min_w(0).truncate().child(queued.text + (queued.why ? ` · ${queued.why}` : "")))))
    // o valor que o gatilho olha (T1): "ϟ Contexto 86%", âmbar quando já passou do limiar
    .when(Boolean(watch), (el) => el.child(watch))
    .when(Boolean(s.model), (el) => el.child(modelBits(t, c, s, id)))
    .when(Boolean(s.mode), (el) => el.child(modeChip(c, s.mode)))
    .when(shells > 0, (el) => el.child(div().id(`${id}-bg`).flex_none().h(15).px(5).rounded(8).flex().items_center().bg(alpha(c.teal, 0.12)).border_1().border_color(alpha(c.teal, 0.32))
      .text_size(10).font_semibold().text_color(c.teal).tooltip(TX.bgTip(shells)).child(T.bg(shells))))
    .when(pct != null, (el) => el.child(ctxBits(c, pct)))
    .when(Boolean(cache), (el) => el.child(cache))
    .when(Boolean(lines), (el) => el.child(h_flex().id(`${id}-lines`).flex_none().gap(4).tooltip(TX.lines)
      .child(div().text_color(c.lowGreen).child(`+${s.cost.linesAdded ?? 0}`))
      .child(div().text_color(c.dirty).child(`−${s.cost.linesRemoved ?? 0}`))))
    // S4: o 5h/7d da conta do agente (o AgentLimits do Electron)
    .children(sessionLimitChips(t, s));

  const tip = [name.full && name.full !== name.title ? name.full : null, s.cwd || null, typeof o.onGo === "function" ? TX.goTip : null].filter(Boolean).join("\n");
  const row = h_flex().id(id).items_start().gap(9).pl(9).pr(8).py(7).rounded(12)
    .when(needs, (el) => el.bg(alpha(c.amber, 0.06)))
    .hover((el) => el.bg(needs ? alpha(c.amber, 0.1) : alpha(c.ink, 0.045)))
    .when(Boolean(tip), (el) => el.tooltip(tip))
    .when(typeof o.onGo === "function", (el) => el.cursor_pointer().on_click((_e, cx) => o.onGo(s, cx)))
    .child(div().pt(1).child(stateMark(c, needs ? "waiting" : st.tone === "error" ? "error" : s.state === "busy" ? "busy" : "idle")))
    .child(v_flex().flex_1().min_w(0).gap(2).child(top).child(meta));
  return o.fade === false ? row : fadeIn(row, id);
}

// ── O que pede você ─────────────────────────────────────────────────────────────────────────────

// O cartão de resposta. Se ele quebrar, cai no resumo de uma linha da pendência (o bloco não pode sumir por causa dele).
function cardOf(t, c, s, snap, actions) {
  try {
    return pendingCard(t, s, snap, s.agent ? agentAnswer(actions) : actions);
  } catch (e) {
    console.log(`terminus: cartão de ${s.id} falhou: ${e?.message ?? e}`);
    return div().px(8).py(5).rounded(6).bg(alpha(c.amber, 0.12)).text_size(11.5).text_color(c.text).child(cut(pendingText(s.pending), 150));
  }
}

const cut = (s, n) => (s && s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s ?? "");

// A pergunta ou o pedido que está esperando você, numa linha.
function pendingText(p) {
  switch (p?.kind) {
    case "permission":
      return p.source === "screen" ? p.title || p.detail : [p.tool, p.detail].filter(Boolean).join(": ");
    case "plan":
      return p.title || p.plan;
    case "review":
      return p.answers?.map((a) => a.question).filter(Boolean).join(" · ");
    case "question":
      return p.questions?.[p.current ?? 0]?.question ?? p.question;
    default: // reply
      return p?.error ? p.error.text : p?.question || p?.text;
  }
}

/** Uma pergunta: o cabeçalho do cartão do notch (quem, o quê, há quanto tempo; a pasta e o branch) e o cartão. */
function askBlock(t, c, s, snap, now, actions, o) {
  const p = s.pending;
  const name = sessionTitle(s);
  const held = p.kind === "reply" ? p.held ?? null : null;
  const since = s.since && !(held && s.state === "busy") ? ago(s.since, now) : "";
  const fresh = !since || since === "agora" || since === "now";
  const id = `attn-${s.id}`;
  const head = v_flex().gap(3)
    .child(h_flex().gap(8).items_center().min_w(0).text_size(12.5).whitespace_nowrap()
      .child(stateMark(c, "waiting"))
      .child(div().min_w(0).flex_shrink_1().truncate().font_semibold().text_color(c.text).child(name.title))
      .child(div().flex_none().text_color(c.text2).child(TX.verbs[verbOf(p)]))
      .when(!fresh, (el) => el.child(div().min_w(0).truncate().text_size(11).text_color(c.muted).child(`· ${TX.waitingSince(since)}`)))
      .child(div().flex_1())
      .when(typeof o.onGo === "function", (el) => el.child(div().id(`${id}-go`).flex_none().size(22).rounded(7).flex().items_center().justify_center()
        .text_color(c.muted).cursor_pointer().hover((e) => e.bg(alpha(c.ink, 0.08)).text_color(c.text)).tooltip(TX.goTip)
        .on_click((_e, cx) => o.onGo(s, cx))
        .child(svg("mods/terminus/icons/notch-terminal.svg").size(12)))))
    .child(h_flex().pl(20).gap(8).items_center().min_w(0).overflow_hidden().text_size(11).whitespace_nowrap()
      .when(!name.fromDir && Boolean(s.dirName), (el) => el.child(div().flex_none().text_color(c.dir).child(s.dirName)))
      .when(Boolean(s.git?.branch), (el) => el.child(h_flex().flex_none().gap(3).items_center().text_color(c.git)
        .child(svg(BRANCH_ICON).size(9).text_color(c.git)).child(s.git.branch)))
      .when(name.full !== name.title && !name.nick, (el) => el.child(div().min_w(0).truncate().text_color(c.faint).child(name.full))));
  return fadeIn(v_flex().id(id).gap(10).px(12).pt(11).pb(12).rounded(14).bg(c.raise).border_1().border_color(alpha(c.amber, 0.3))
    .child(head)
    .child(cardOf(t, c, s, snap, actions)), id);
}

/**
 * O que pede você, no alto do painel (no Electron, o cartão que desce da barra): as perguntas na ordem da fila do
 * serviço (`svc.attention`), cada uma com o cabeçalho e o cartão de responder; depois o gatilho que espera o seu OK.
 * null quando nada pede você.
 * @param {{ answer?: Function, request?: Function, go?: (s, cx) => void }} [actions]
 */
export function attentionView(t, snap, now, actions) {
  if (!snap) return null;
  pruneCards(snap); // quem deixou de ter pendência larga o estado do cartão
  const c = palette(t);
  const cards = cardsOf(snap, currentService()?.attention ?? [], new Set());
  const tcard = panelTriggerCard(t, snap, now, actions);
  if (!cards.length && !tcard) return null;
  const n = cards.length + (tcard ? 1 : 0);
  const go = typeof actions?.go === "function" ? (s, cx) => actions.go(s, cx) : null;
  return v_flex().id("terminus-attention").gap(8).px(8)
    .child(blockHead(c, TX.needsYou, h_flex().h(16).px(6).rounded(8).items_center().bg(alpha(c.amber, 0.14)).text_size(10.5).font_bold().text_color(c.amber).child(String(n))))
    .children(cards.map((s) => askBlock(t, c, s, snap, now, actions, { onGo: go })))
    .when(Boolean(tcard), (el) => el.child(tcard));
}

/**
 * S4: o cartão de uma sessão do Codex, do OpenCode ou do Antigravity responde pela parte `agents` (o pedido
 * 'agents.answer': as teclas de cada um, ou o plugin do OpenCode), não pelo `answer` do Claude Code. Sem o `answer`
 * do painel, o cartão segue só de leitura, como antes.
 */
function agentAnswer(actions) {
  if (typeof actions?.answer !== "function") return actions;
  const ask = groupActions(actions).request;
  return { ...actions, answer: (sessionId, answer) => ask("agents.answer", { sessionId, answer }) };
}

// ── As sessões ──────────────────────────────────────────────────────────────────────────────────

/** "2 esperando · 3 trabalhando · 1 parada", nas cores do Electron (.count). */
export function countsLine(c, k) {
  const parts = [];
  if (k?.waiting > 0) parts.push(div().text_color(c.amber).child(T.counts.waiting(k.waiting)));
  if (k?.busy > 0) parts.push(div().text_color(c.text).child(T.counts.busy(k.busy)));
  if (k?.idle > 0) parts.push(div().text_color(c.muted).child(T.counts.idle(k.idle)));
  return parts.length ? h_flex().gap(10).items_center().text_size(11).font_medium().children(parts) : null;
}

/**
 * O bloco das sessões: o título com as contas e as linhas (quem pede você, quem trabalha, as paradas), nas caixas
 * dos grupos quando há grupos. As perguntas em si estão no bloco de cima (`attentionView`).
 * @param {object} t as cores (theme())
 * @param {object} snap o retrato
 * @param {number} now
 * @param {{ answer?: Function, request?: Function, openManager?: Function, go?: (s, cx) => void }} [actions]
 *   `go` leva ao terminal da sessão (o clique na linha); sem ele, a linha não é clicável.
 */
export function sessionsView(t, snap, now, actions) {
  const c = palette(t);
  const list = orderSessions(snap.sessions ?? []);
  pruneCards(snap);
  const box = v_flex().id("terminus-sessions").gap(1).px(4).flex_none()
    .child(div().px(4).child(blockHead(c, T.sessions, countsLine(c, snap.counts))));
  if (!list.length) {
    return box.child(v_flex().gap(4).items_center().px(12).py(22)
      .child(div().text_size(12.5).text_color(c.muted).child(T.noSessions))
      .child(div().text_size(11).text_color(c.faint).text_center().child(T.noSessionsHint)));
  }
  const acts = groupActions(actions);
  const go = typeof actions?.go === "function" ? (s, cx) => actions.go(s, cx) : null;
  const many = mixed(snap);
  // a linha de cada sessão, com o painel do ⋯ (T2) logo abaixo quando aberto
  const rowOf = (s) => {
    const out = [sessionRow(t, s, now, { c, prefix: "session", snap, actions: acts, tools: true, mixed: many, onGo: go })];
    const tools = sessionTools(t, { snap, session: s, now }, acts);
    if (tools) out.push(tools);
    return out;
  };
  // os grupos (G1): as sessões nas caixas deles (na ordem de cima), os fora do ar no lugar, depois as sem grupo
  let grouped = null;
  try {
    grouped = groupsView(t, { snap: { ...snap, sessions: list }, now, mode: currentService()?.mode ?? null, row: rowOf }, acts);
  } catch (e) {
    console.log(`terminus: os grupos falharam: ${e?.message ?? e}`);
  }
  if (grouped) return box.child(grouped);
  for (const s of list) box.children(rowOf(s));
  return box;
}

/**
 * As ações das caixas dos grupos: as que o painel der, senão as do serviço (3.5: qualquer tela pede
 * sem guardar `cx`). `selectGroup` marca o grupo que a tela de Grupos (G4) abre: `svc.groupsSelected`
 * e o evento `groups.select`.
 */
function groupActions(actions) {
  const svc = currentService();
  return {
    ...actions,
    request: actions?.request ?? ((op, payload) => (svc ? svc.request(op, payload) : Promise.resolve({ error: G.loading }))),
    openManager: actions?.openManager ?? ((tab) => svc?.openManager(tab)),
    selectGroup: actions?.selectGroup ?? ((groupId) => {
      if (!svc) return;
      svc.groupsSelected = groupId;
      svc.emit("groups.select", { groupId });
    }),
  };
}

export function totalsLine(snap) {
  const list = snap.sessions ?? [];
  if (!list.length) return null;
  const usd = list.reduce((n, s) => n + (s.cost?.usd ?? 0), 0);
  const add = list.reduce((n, s) => n + (s.cost?.linesAdded ?? 0), 0);
  const del = list.reduce((n, s) => n + (s.cost?.linesRemoved ?? 0), 0);
  return { text: T.sessionsTotal(list.length, fmtUsd(usd)), add, del };
}
