// A coluna das sessões, na ordem do retrato: o ponto de estado, o nome, o tempo, o custo, os
// chips (modelo, esforço, modo), o contexto, a pasta e o branch, e a pendência.
// Com grupos (G1), as sessões entram nas caixas deles (view/groups.js), o líder primeiro, e depois vêm
// as "Sem grupo"; a linha ganha a marca de líder, a persona, o "temporário", o @nome e o "na fila: …".
// Com os gatilhos (T1): o cartão do gatilho que pede confirmação no alto; na linha, o valor que o gatilho olha
// (âmbar quando passou; o clique abre o gatilho); o clique no modelo/esforço abre a aba Modelo com a sessão marcada.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { T } from "../texts.js";
import { G } from "../texts/groups.js";
import { fmtUsd, ctxTier, splitModelLabel } from "../lib/format.js";
import { personaById } from "../lib/personas.js";
import { currentService } from "../service.js";
import { tierColor, chip, stateDot, stateColor, bar, ago, span, section } from "./parts.js";
import { pendingCard, pruneCards } from "./card.js";
import { groupsView } from "./groups.js";
import { groupColor, queueChip } from "./groups-calc.js";
import { watchChip, openModels, modelTip, panelTriggerCard } from "./trigger-watch.js";
import { toolsButton, sessionTools } from "./session-tools.js";
// S4: o Codex, o OpenCode e o Antigravity — a etiqueta do agente, os tokens, o 5h/7d da conta e os limites dos outros agentes
import { agentLimits, sessionAgentTag, sessionTokens, sessionLimitChips } from "./agent-limits.js";
import { mixedAgents } from "./agents-calc.js";

/** S4: há mais de um agente na máquina (a etiqueta do Claude só aparece aí): uma conta por retrato. */
const mixedOf = new WeakMap();
const mixed = (snap) => {
  if (!snap) return false;
  if (!mixedOf.has(snap)) mixedOf.set(snap, mixedAgents(snap));
  return mixedOf.get(snap);
};

// O que a sessão está fazendo, em palavras (o Claude Code diz "input needed" por dentro; aqui vale o que a pessoa tem a fazer).
function stateText(s, now) {
  if (s.apiRetry) return { text: `${T.apiRetry}${s.apiRetry.status ? ` (${s.apiRetry.status})` : ""}`, color: "error" };
  if (s.pending) {
    const k = s.pending.kind;
    return { text: k === "reply" && s.pending.error ? T.pending.error : T.pending[k] ?? T.state.waiting, color: "waiting" };
  }
  if (s.stuck) return { text: T.stuck(span(s.stuck.since, now)), color: "error" };
  if (s.state === "waiting") return { text: s.waitingFor === "permission" ? T.state.permission : T.state.waiting, color: "waiting" };
  if (s.state === "idle" && (s.background || s.shells != null)) return { text: T.state.background, color: "idle" };
  return { text: T.state[s.state] ?? s.state, color: s.state };
}

const cut = (s, n) => (s && s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s ?? "");

// A pergunta ou o pedido que está esperando você, numa linha (o cartão de view/card.js mostra tudo).
function pendingText(p) {
  switch (p.kind) {
    case "permission":
      return p.source === "screen" ? p.title || p.detail : [p.tool, p.detail].filter(Boolean).join(": ");
    case "plan":
      return p.title || p.plan;
    case "review":
      return p.answers?.map((a) => a.question).filter(Boolean).join(" · ");
    case "question":
      return p.questions?.[p.current ?? 0]?.question ?? p.question;
    default: // reply
      return p.error ? p.error.text : p.question || p.text;
  }
}

function modeLabel(mode) {
  return T.mode[mode] ?? mode;
}

// O modelo e o esforço: um botão que abre a aba Modelo com a sessão marcada (o `model-btn` do Electron); nas
// sessões do Codex e do OpenCode, só o texto (o modelo delas não se troca por aqui).
function modelButton(t, s, kids) {
  const el = h_flex().id(`session-${s.id}-model`).gap(5).items_center().flex_none().rounded(4).children(kids);
  if (s.agent && s.agent !== "agy") return el;
  return el.cursor_pointer().tooltip(modelTip).hover((e) => e.bg(t.hover))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      openModels(s.id);
    });
}

function chips(t, s) {
  const out = [];
  const model = [];
  if (s.model) {
    const { name, tag } = splitModelLabel(s.model.label);
    model.push(chip(name, t.foreground, t));
    if (tag) model.push(chip(tag, t.dim, t));
  }
  if (s.effort) model.push(chip(s.effort, t.muted, t));
  if (model.length) out.push(modelButton(t, s, model));
  if (s.thinking) out.push(chip("∴", t.muted, t));
  if (s.fast) out.push(chip("↯", t.ansi3, t));
  if (s.mode) out.push(chip(modeLabel(s.mode), s.mode === "bypassPermissions" ? t.ansi1 : t.muted, t));
  if (s.shells != null && s.shells > 0) out.push(chip(T.bg(s.shells), t.muted, t));
  if (s.cache?.warm) {
    const left = s.cache.expiresAt - Date.now();
    out.push(left <= 0 ? chip(T.cacheCold, t.dim, t) : chip(T.cache(Math.ceil(left / 60000)), Math.ceil(left / 60000) <= 5 ? t.ansi3 : t.dim, t));
  }
  if (s.otherAccount) out.push(chip(T.otherAccountTag(s.otherAccount.name), t.blocked, t));
  // A fatia desta sessão no limite (estimativa do livro-razão): a de 5 h, senão a da semana.
  const share = s.share?.five_hour ?? null;
  const shareWeek = s.share?.seven_day ?? null;
  if (share != null && share >= 0.5) out.push(chip(T.share5h(Math.round(share)), t.muted, t));
  else if (shareWeek != null && shareWeek >= 0.5) out.push(chip(T.shareWeek(Math.round(shareWeek)), t.muted, t));
  return out;
}

function gitBits(t, git) {
  if (!git) return null;
  return h_flex().gap(4).items_center().flex_none().min_w(0).text_size(11.5).text_color(t.dim)
    .child(svg("mods/workspace-chrome/git-branch.svg").size(11).flex_none())
    .child(div().min_w(0).max_w(120).truncate().child(git.branch))
    .when(git.dirty, (el) => el.child(div().text_color(t.ansi3).child("✱")))
    .when(git.ahead > 0, (el) => el.child(div().child(`↑${git.ahead}`)))
    .when(git.behind > 0, (el) => el.child(div().child(`↓${git.behind}`)));
}

// A marca do grupo depois do nome: ★ líder, a persona (a do líder já está na coroa), "temporário".
function groupTags(t, s, snap) {
  const g = s.group;
  if (!g) return [];
  const out = [];
  if (g.leader) out.push(h_flex().id(`session-${s.id}-leader`).gap(3).items_center().flex_none().px(5).py(1).rounded(4).bg(groupColor(t, g.color) + "22")
    .text_size(10).text_color(groupColor(t, g.color)).tooltip(G.leaderTip(g.name)).child(`★ ${G.leaderTag}`));
  if (g.persona && g.persona !== "lider") {
    const p = snap?.personas?.find((x) => x.id === g.persona) ?? personaById(g.persona);
    out.push(div().id(`session-${s.id}-persona`).flex_none().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted)
      .tooltip(p ? G.personaTip(p.title, p.description) : g.persona).child(p?.title ?? g.persona));
  }
  if (g.temp) out.push(div().id(`session-${s.id}-temp`).flex_none().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.dim)
    .tooltip(G.tempTip).child(G.tempTag));
  return out;
}

function row(t, s, now, snap, actions) {
  const st = stateText(s, now);
  const stColor = st.color === "error" ? t.ansi1 : stateColor(t, st.color);
  const since = s.since ? ago(s.since, now) : "";
  const pct = s.ctx?.pct;
  const tier = ctxTier(pct);
  const waiting = s.state === "waiting" || Boolean(s.pending);
  const queued = queueChip(G, s.queue);
  const watch = watchChip(t, s, snap);
  // S4: a etiqueta do agente (a do Claude só com outro agente na máquina) e, sem o dólar, os tokens (o Codex)
  const agentTag = sessionAgentTag(t, s, mixed(snap));
  const tokens = sessionTokens(t, s);
  return v_flex().id(`session-${s.id}`).gap(5).px(10).py(8).rounded(8)
    .when(waiting, (el) => el.bg(t.blocked + "14"))
    .hover((el) => el.bg(t.hover))
    .tooltip(s.cwd ?? "")
    .child(h_flex().gap(8).items_center()
      .child(stateDot(t, waiting ? "waiting" : s.state))
      .child(div().flex_1().min_w(0).truncate().font_medium().text_color(s.state === "idle" && !waiting ? t.muted : t.foreground).child(s.name))
      .children(groupTags(t, s, snap))
      .when(Boolean(agentTag), (el) => el.child(agentTag))
      .when(s.cost?.usd != null, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.muted).child(fmtUsd(s.cost.usd))))
      .when(Boolean(tokens), (el) => el.child(tokens))
      // o ⋯ (T2): mensagem, comando, sessão nova aqui, copiar a última resposta, apelido
      .child(toolsButton(t, s, actions)))
    .child(h_flex().gap(6).pl(16).text_size(11.5).text_color(stColor).min_w(0)
      .child(div().min_w(0).truncate().child(st.text + (since && since !== "agora" && since !== "now" ? ` · ${since}` : "")))
      // a fila do motor: "na fila: aviso do grupo …", e por que ainda espera
      .when(Boolean(queued), (el) => el.child(h_flex().id(`session-${s.id}-queue`).gap(3).items_center().min_w(0).flex_shrink().px(5).rounded(4).bg(t.raised)
        .text_size(10.5).text_color(t.muted).tooltip(queued.tip)
        .child(div().flex_none().text_color(t.ansi3).child("ϟ"))
        .child(div().min_w(0).truncate().child(queued.text + (queued.why ? ` · ${queued.why}` : "")))))
      // o valor que o gatilho olha (T1): "ϟ Contexto 86%", âmbar quando já passou do limiar
      .when(Boolean(watch), (el) => el.child(watch)))
    // S4: depois dos chips, o 5h/7d da conta do agente (o AgentLimits do Electron)
    .child(h_flex().pl(16).gap(5).flex_wrap().items_center().children([...chips(t, s), ...sessionLimitChips(t, s)]))
    .child(h_flex().pl(16).gap(10).items_center().min_w(0)
      .when(pct != null, (el) => el.child(h_flex().gap(6).items_center().flex_none()
        .child(div().w(56).child(bar(t, pct, tierColor(t, tier), 3)))
        .child(div().text_size(11.5).text_color(tierColor(t, tier)).child(`${Math.round(pct)}%`))))
      // o @nome pelo qual as outras sessões do grupo falam com esta
      .when(Boolean(s.group && s.peer), (el) => el.child(div().id(`session-${s.id}-peer`).flex_none().max_w(120).truncate().text_size(11.5).text_color(t.muted).tooltip(G.peerTip).child(`@${s.peer}`)))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(s.dirName ?? ""))
      .when(Boolean(s.git), (el) => el.child(gitBits(t, s.git))));
}

// O cartão de resposta, logo abaixo da linha da sessão. Se o cartão quebrar, cai no resumo de uma
// linha da pendência (a coluna das sessões não pode sumir por causa dele).
function pendingBox(t, s, snap, actions) {
  const wrap = (el) => div().px(10).pb(4).child(el);
  try {
    return wrap(pendingCard(t, s, snap, s.agent ? agentAnswer(actions) : actions));
  } catch (e) {
    console.log(`terminus: cartão de ${s.id} falhou: ${e?.message ?? e}`);
    return wrap(div().ml(16).px(8).py(5).rounded(6).bg(t.blocked + "1f").text_size(11.5).text_color(t.foreground).child(cut(pendingText(s.pending), 150)));
  }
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

function counts(t, c) {
  const parts = [];
  if (c?.waiting > 0) parts.push(div().text_color(t.blocked).child(T.counts.waiting(c.waiting)));
  if (c?.busy > 0) parts.push(div().text_color(t.working).child(T.counts.busy(c.busy)));
  if (c?.idle > 0) parts.push(div().text_color(t.dim).child(T.counts.idle(c.idle)));
  return parts.length ? h_flex().gap(8).text_size(11).children(parts) : null;
}

/**
 * @param {object} t as cores (theme())
 * @param {object} snap o retrato
 * @param {number} now
 * @param {{ answer?: (sessionId: string, answer: object) => Promise<{ ok?: boolean, error?: string }> }} [actions]
 *   `answer` digita a resposta no terminal da sessão; sem ele os cartões só mostram a pergunta.
 */
export function sessionsView(t, snap, now, actions) {
  const list = snap.sessions ?? [];
  pruneCards(snap); // quem deixou de ter pendência larga o estado do cartão
  const box = v_flex().gap(2).px(4).pb(6).flex_none();
  // S4: os limites do Codex e do Antigravity, logo embaixo dos do Claude (a coluna dos limites, view/limits.js, é da
  // S1 nesta rodada: quando ela voltar, esta peça pode ir para lá numa linha). Se quebrar, as sessões seguem.
  try {
    const others = agentLimits(t, { snap, now }, actions);
    if (others) box.child(div().px(4).pb(10).child(others));
  } catch (e) {
    console.log(`terminus: os limites dos outros agentes falharam: ${e?.message ?? e}`);
  }
  box.child(div().px(4).child(section(t, T.sessions, counts(t, snap.counts))));
  // o gatilho que pede confirmação (T1), no alto: Rodar agora / Ignorar (no espelho, só para ler)
  const tcard = panelTriggerCard(t, snap, now, actions);
  if (tcard) box.child(tcard);
  if (!list.length) {
    box.child(v_flex().gap(4).items_center().px(12).py(24)
      .child(div().text_size(13).text_color(t.muted).child(T.noSessions))
      .child(div().text_size(11.5).text_color(t.dim).text_center().child(T.noSessionsHint)));
  }
  // a linha de cada sessão, com o cartão de resposta logo abaixo
  const rowOf = (s) => {
    const out = [row(t, s, now, snap, actions)];
    // o painel do ⋯ (T2), logo abaixo da linha; fechado, não há nada
    const tools = sessionTools(t, { snap, session: s, now }, groupActions(actions));
    if (tools) out.push(tools);
    if (s.pending) out.push(pendingBox(t, s, snap, actions));
    return out;
  };
  // os grupos (G1): as sessões nas caixas deles, os fora do ar no lugar, depois as sem grupo
  let grouped = null;
  try {
    grouped = groupsView(t, { snap, now, mode: currentService()?.mode ?? null, row: rowOf }, groupActions(actions));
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
