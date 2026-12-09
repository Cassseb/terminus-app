// Terminus · a conta das telas do pacote S4 (Codex, OpenCode e Antigravity), sem desenho: roda no Node para os
// testes. A etiqueta de cada agente, os limites das contas deles (os cartões de view/agent-limits.js), os chips da
// linha da sessão (os tokens no lugar do dólar, o 5h/7d da conta) e os limites que a barra do notch mostra para a
// sessão em foco (`barLimits`). É o agents.ts e o AgentLimits/LimitCard do Panel.tsx do Terminus em Electron (0.2.56).
import { T as TB } from "../texts.js";
import { T } from "../texts/agents.js";
import { fmtReset, resetAt, ago, rateTier } from "../fmt.js";
import { fmtTok } from "../lib/format.js";

export const AGENTS = ["claude", "codex", "opencode", "agy"];

export const agentOf = (s) => s?.agent || "claude";

/**
 * A cor de cada agente pelo tema: a mesma da tela de Grupos (o crachá dela, view/groups-screen.js), para o agente ter
 * uma cor só no app inteiro.
 */
export const AGENT_TONE = { claude: "ansi5", codex: "ansi2", opencode: "ansi3", agy: "ansi4" };
export const agentColor = (t, agent) => t?.[AGENT_TONE[agent] ?? "muted"] ?? t?.muted;

/**
 * Há mais de um agente na máquina (sessões de agentes diferentes, ou os limites de outro agente ao lado dos do
 * Claude)? Só aí a etiqueta do Claude aparece: com um agente só, ela não diria nada (o mixedAgents do agents.ts).
 */
export function mixedAgents(snap) {
  const seen = new Set((snap?.sessions ?? []).map(agentOf));
  if (snap?.agentAccounts?.length) {
    for (const a of snap.agentAccounts) seen.add(a.agent);
    seen.add("claude");
  }
  return seen.size > 1;
}

/** A etiqueta da linha: { agent, label, tip }, ou null (o Claude Code numa máquina só dele). */
export function agentTag(s, mixed) {
  const agent = agentOf(s);
  if (agent === "claude" && !mixed) return null;
  return { agent, label: T.names[agent] ?? agent, tip: T.tagTip[agent] ?? T.apps[agent] ?? agent };
}

const pctOf = (w) => Math.max(0, Math.min(100, Number(w?.used) || 0));

/** O título de uma janela, como a coluna dos limites (view/limits.js): Sessão 5h, Semana 7d, Só o Argon 7d, Mês 30d. */
export function windowTitle(w) {
  if (TB.windows?.[w.id]) return [TB.windows[w.id], w.id === "five_hour" ? "5h" : "7d"];
  if (w.label?.startsWith("7d ")) return [TB.only(w.label.slice(3)), "7d"];
  if (String(w.id ?? "").startsWith("codex_")) return [w.label === "30d" ? TB.month : TB.window, w.label];
  return [w.label ?? "?", ""];
}

/** Uma janela de limite de outro agente, pronta para desenhar. */
export function windowRow(w, now) {
  const [title, tag] = windowTitle(w);
  const pct = pctOf(w);
  const reset = w.rolled ? null : fmtReset(w.resetsAt, now);
  const at = w.resetsAt && !w.rolled ? resetAt(w.resetsAt, now) : null;
  const exhausted = !w.rolled && pct >= 100;
  const resets = reset && w.resetsAt ? TB.resetsIn(reset.text, at) : w.rolled ? TB.rolled : "";
  return {
    id: w.id,
    title,
    tag,
    pct,
    shown: Math.round(pct),
    tier: rateTier(pct),
    rolled: Boolean(w.rolled),
    exhausted,
    reset: exhausted ? [TB.exhausted, resets].filter(Boolean).join(" · ") : resets,
    free: TB.free(Math.max(0, 100 - Math.round(pct))),
    tip: T.windowTip(`${title}${tag ? ` ${tag}` : ""}`, Math.round(pct), at),
  };
}

/** Uma conta de outro agente (snap.agentAccounts): o nome, o plano, de quando é a leitura e as janelas. */
export function accountCard(a, now) {
  return {
    id: a.id,
    agent: a.agent,
    name: a.name,
    plan: a.plan ?? null,
    fresh: a.observedAt ? T.fresh(ago(a.observedAt, now), T.source[a.agent] ?? a.agent) : null,
    rows: (a.windows ?? []).map((w) => windowRow(w, now)),
  };
}

/**
 * O bloco dos outros agentes na coluna dos limites: um cartão por conta (o Codex de cada perfil, o Antigravity de cada
 * conta), o aviso do OpenCode (que não diz os limites dele) e o status do Codex com problema. null: nada a mostrar.
 */
export function agentLimitsModel(snap, now) {
  const accounts = (snap?.agentAccounts ?? []).map((a) => accountCard(a, now));
  const opencode = (snap?.sessions ?? []).some((s) => s.agent === "opencode");
  const status = snap?.codexStatus ?? null;
  if (!accounts.length && !opencode && !status) return null;
  return { accounts, opencodeNote: opencode ? T.opencodeNote : null, status };
}

/** Na linha de uma sessão de outro agente: os tokens no lugar do dólar e o 5h/7d da conta dela (o AgentLimits). */
export function agentFigures(s, now = Date.now()) {
  if (!s?.agent) return null;
  const app = T.apps[s.agent] ?? s.agent;
  const tokens = s.cost?.usd == null && s.cost?.tokens != null ? { text: T.tokens(fmtTok(s.cost.tokens)), tip: T.tokensTip(s.cost.tokens.toLocaleString(), app) } : null;
  const ws = s.agentLimits?.windows ?? [];
  const main = ws.filter((w) => w.id === "five_hour" || w.id === "seven_day");
  const chips = (main.length ? main : ws.slice(0, 2)).map((w) => {
    const pct = Math.round(pctOf(w));
    const at = w.resetsAt && !w.rolled ? resetAt(w.resetsAt, now) : null;
    return { id: w.id, label: w.label, pct, text: `${w.label} ${pct}%`, tier: rateTier(pct), tip: T.chipTip(w.label, s.agentLimits.name, pct, at) };
  });
  return { tokens, chips };
}

/**
 * Os limites que a barra (o notch, fase 5) mostra: os do agente da sessão em foco. Com uma sessão do Codex na barra,
 * o 5h/7d são os do Codex; com uma do OpenCode, que não informa limites, nenhum número (nada inventado). Sem sessão,
 * ou numa do Claude, os do Claude (o barLimits do agents.ts).
 * @returns {{ agent: string, account: string | null, five: any, week: any, stale: boolean, note: string | null }}
 */
export function barLimits(snap) {
  const agent = agentOf(snap?.focus);
  // a de 5 h por fora do anel, a longa por dentro; o Codex free só tem uma de 30 dias, que fica no lugar da longa
  const pick = (ws, loose = false) => {
    const five = ws?.find((w) => w.id === "five_hour") ?? null;
    return { five, week: ws?.find((w) => w.id === "seven_day") ?? (loose ? ws?.find((w) => w !== five) : null) ?? null };
  };
  if (!snap || agent === "claude") {
    return { agent: "claude", account: snap?.account ?? null, ...pick(snap?.limits?.windows), stale: Boolean(snap?.limits?.stale), note: snap?.limits?.note ?? null };
  }
  if (agent === "codex" || agent === "agy") {
    const ws = snap.focus?.agentLimits?.windows;
    const acct = snap.agentAccounts?.find((a) => a.agent === agent);
    const has = agent === "agy" ? ws?.length : ws;
    return { agent, account: snap.focus?.agentLimits?.name ?? acct?.name ?? T.names[agent], ...pick(ws ?? acct?.windows, true), stale: false, note: has || acct ? null : T.noBarLimits[agent] };
  }
  return { agent, account: T.names.opencode, five: null, week: null, stale: false, note: T.noBarLimits.opencode };
}
