// Terminus · a conta dos gatilhos (pacote T1), sem desenho: roda no Node para os testes
// (terminus-tests/triggers-screen.test.mjs). É o que o TriggersScreen.tsx e o TriggerCard.tsx do Terminus em
// Electron (0.2.56) calculam — o rascunho do editor e o que ele salva, as opções de "Em quais sessões" e do
// "Exceto", a frase final e o "Já bate agora em X", a lista (os ligados em cima, os desligados recolhíveis, a
// busca sem acento), as barras de "Agora", a pergunta do cartão — do TypeScript para JavaScript, com a mesma
// lógica. Mais o que o app novo precisa em volta: a fila com quem pode cancelar (no espelho, só as ações deste
// Terminus), os itens da fila do que pede você (`svc.attention`, tipo 'trigger'), o valor que o gatilho olha na
// linha da sessão, as contas da barra e a lista com o que acabou de sair (para nada pular). Os avisos do app a
// partir dos eventos do motor ("Feito em X", "Não consegui em X") são da parte units/notices-core.js.
//
// As regras (o valor de cada métrica, quem está no alcance, a frase) são as do lib/automation.js, sem mudar.

import { METRICS, MODEL_NAMES, MODE_NAMES, effortsFor, describeTrigger, metricValue, fmtMetric, sessionsInScope, effortWouldRise } from "../lib/automation.js";
import { T as TEXTS } from "../texts/triggers.js";

/** A ordem das métricas no passo "Quando" (o `METRIC_ORDER` da tela). */
export const METRIC_ORDER = ["ctx", "five", "week", "pace_five", "pace_week", "cost", "waiting", "limit"];
/** O limiar que cada métrica sugere ao ser escolhida. */
export const DEFAULT_THRESHOLD = { ctx: 80, five: 90, week: 80, pace_five: 100, pace_week: 100, limit: 80, cost: 20, waiting: 10 };
export const ACTION_ORDER = ["notify", "text", "command", "model", "effort", "mode"];
export const MODEL_ORDER = ["opus", "fable", "sonnet", "haiku", "default"];
export const EFFORT_ORDER = ["low", "medium", "high", "xhigh", "max", "ultracode"];
export const MODE_ORDER = ["default", "acceptEdits", "plan", "auto"];
/** A lista ganha a busca a partir de tantos gatilhos; os desligados vêm abertos até tantos. */
export const SEARCH_FROM = 6;
export const OFF_OPEN_UP_TO = 4;

/** O rascunho vazio (o `blankDraft` da tela). `threshold` é texto: é o que a caixa mostra. */
export function blankDraft() {
  return {
    enabled: true,
    metric: "ctx",
    windowId: "",
    threshold: "80",
    scope: { kind: "all" },
    actionKind: "command",
    text: "",
    command: "/compact",
    model: "sonnet",
    modelEffort: "",
    effort: "high",
    mode: "plan",
    auto: true,
    except: [],
    onlyLower: true,
  };
}

/** Os exemplos de um clique (o `EXAMPLES` da tela): o id dá o rótulo em texts/triggers.js. */
export const EXAMPLES = [
  { id: "ctxCompact", draft: { metric: "ctx", threshold: "80", actionKind: "command", command: "/compact", auto: true } },
  { id: "fiveSonnet", draft: { metric: "five", threshold: "90", actionKind: "model", model: "sonnet", auto: false } },
  { id: "paceWeek", draft: { metric: "pace_week", threshold: "100", actionKind: "notify", auto: false } },
  { id: "waiting", draft: { metric: "waiting", threshold: "10", actionKind: "notify", auto: false } },
];

/** O rascunho de um exemplo. */
export const exampleDraft = (ex) => ({ ...blankDraft(), ...ex.draft });

/** O rascunho de um gatilho que já existe (Editar). */
export function fromTrigger(t) {
  const d = blankDraft();
  const a = t.action ?? { kind: "notify" };
  return {
    ...d,
    id: t.id,
    enabled: t.enabled,
    metric: t.metric,
    windowId: t.windowId ?? "",
    threshold: String(t.threshold),
    scope: t.scope ?? { kind: "all" },
    actionKind: a.kind,
    text: a.kind === "text" ? a.text : "",
    command: a.kind === "command" ? a.command : d.command,
    model: a.kind === "model" ? a.model : d.model,
    modelEffort: a.kind === "model" ? a.effort ?? "" : "",
    effort: a.kind === "effort" ? a.effort : d.effort,
    mode: a.kind === "mode" ? a.mode : d.mode,
    auto: t.auto,
    except: t.except ?? [],
    onlyLower: a.kind === "effort" ? !!a.onlyLower : d.onlyLower,
    createdAt: t.createdAt,
  };
}

/** Duplicar: o mesmo, sem a identidade. */
export const duplicateDraft = (t) => ({ ...fromTrigger(t), id: undefined, createdAt: undefined });

export function draftAction(d) {
  switch (d.actionKind) {
    case "text":
      return { kind: "text", text: d.text };
    case "command":
      return { kind: "command", command: d.command };
    case "model":
      return d.modelEffort ? { kind: "model", model: d.model, effort: d.modelEffort } : { kind: "model", model: d.model };
    case "effort":
      return d.onlyLower ? { kind: "effort", effort: d.effort, onlyLower: true } : { kind: "effort", effort: d.effort };
    case "mode":
      return { kind: "mode", mode: d.mode };
    default:
      return { kind: "notify" };
  }
}

/** O limiar da caixa: aceita vírgula. */
export const parseThreshold = (s) => Number(String(s ?? "").trim().replace(",", "."));

/** O que vai ao motor (`trigger.save`). */
export function toPayload(d) {
  return {
    id: d.id,
    enabled: d.enabled,
    metric: d.metric,
    windowId: d.metric === "limit" ? d.windowId : undefined,
    threshold: parseThreshold(d.threshold),
    scope: d.scope,
    except: d.except,
    action: draftAction(d),
    auto: d.actionKind === "notify" ? false : d.auto,
    createdAt: d.createdAt,
  };
}

/** O limiar é um número maior que zero (o botão de salvar só acende assim). */
export const validPayload = (p) => Number.isFinite(p.threshold) && p.threshold > 0;

/** Trocar a métrica: o limiar sugerido e, no "outro limite", a primeira janela extra. */
export function withMetric(d, metric, windows = []) {
  return { ...d, metric, threshold: String(DEFAULT_THRESHOLD[metric]), windowId: metric === "limit" ? extraWindows(windows)[0]?.id ?? "" : "" };
}

/** Trocar o modelo: o esforço escolhido sai se o modelo novo não o tiver. */
export function withModel(d, model) {
  return { ...d, model, modelEffort: d.modelEffort && !effortsFor(model).includes(d.modelEffort) ? "" : d.modelEffort };
}

/** As janelas que não são a de 5 h nem a da semana (o "Outro limite"). */
export const extraWindows = (windows) => (windows ?? []).filter((w) => w.id !== "five_hour" && w.id !== "seven_day");

/** As métricas que o passo "Quando" oferece: o "Outro limite" só com uma janela extra. */
export function metricOptions(windows, Tx = TEXTS) {
  const extra = extraWindows(windows).length > 0;
  return METRIC_ORDER.filter((k) => k !== "limit" || extra).map((k) => ({ value: k, label: Tx.metrics[k]?.short ?? METRICS[k].short, hint: Tx.metrics[k]?.hint ?? METRICS[k].hint }));
}

/** A unidade ao lado do limiar. */
export const unitOf = (metric, Tx = TEXTS) => Tx.unit[METRICS[metric]?.unit] ?? "%";

// ── Em quais sessões ─────────────────────────────────────────────────────────────────────────────
export const scopeKey = (scope) => (scope?.kind === "group" ? `g:${scope.groupId}` : scope?.kind === "session" ? `s:${scope.peer ?? scope.sessionId}` : "all");

export function scopeFromKey(key) {
  if (key === "all") return { kind: "all" };
  if (key.startsWith("g:")) return { kind: "group", groupId: key.slice(2) };
  return { kind: "session", peer: key.slice(2) };
}

/** As opções do passo 2: todas, cada grupo, cada sessão com @nome, e a escolhida que saiu do ar. */
export function scopeOptions(d, sessions, groups, Tx = TEXTS) {
  const key = scopeKey(d.scope);
  const out = [{ value: "all", label: Tx.scopeAll, hint: Tx.scopeAllHint }];
  for (const g of groups ?? []) out.push({ value: `g:${g.id}`, label: Tx.scopeGroup(g.name) });
  for (const s of sessions ?? []) if (s.peer) out.push({ value: `s:${s.peer}`, label: s.name, hint: Tx.scopeSessionHint(s.peer) });
  if (d.scope?.kind === "session" && !(sessions ?? []).some((s) => s.peer === d.scope.peer)) out.push({ value: key, label: Tx.scopeOffline(d.scope.peer) });
  return out;
}

/** As sessões do alcance que podem ficar de fora ("Exceto"): só aparece com duas ou mais. */
export function exceptCandidates(d, sessions, groups) {
  const list = sessionsInScope(d.scope, (sessions ?? []).filter((s) => !s.agent || s.agent === "agy"), groups ?? []);
  return list.length > 1 ? list : [];
}

export const toggleExcept = (d, id) => ({ ...d, except: d.except.includes(id) ? d.except.filter((x) => x !== id) : [...d.except, id] });

// ── A frase final e o "Já bate agora" ────────────────────────────────────────────────────────────
/** A frase do gatilho como vai ficar, com o "— automático." (null quando o limiar não vale). */
export function draftSentence(d, snap, groups, Tx = TEXTS) {
  const p = toPayload(d);
  if (!validPayload(p)) return { valid: false, text: Tx.completeThreshold, how: null };
  const how = d.actionKind === "notify" ? "notify" : d.auto ? "auto" : "ask";
  const text = describeTrigger(p, { groups: groups ?? [], sessions: snap?.sessions ?? [], windows: snap?.limits?.windows ?? [] });
  return { valid: true, text: `${text}${Tx.suffix[how]}`, how };
}

/** Onde ele já bate agora: salvar dispara nessas sessões (literal da tela). */
export function hitsNow(payload, snap, groups, now) {
  if (!validPayload(payload)) return [];
  const sessions = snap?.sessions ?? [];
  const m = METRICS[payload.metric];
  if (!m) return [];
  const covered = sessionsInScope(payload.scope, sessions, groups ?? []).filter((s) => !(payload.except ?? []).includes(s.id) && !effortWouldRise(payload.action, s));
  if (m.kind === "window") {
    const v = metricValue(payload, sessions[0] ?? {}, snap, now);
    return v && v.value >= payload.threshold ? (payload.action.kind === "notify" ? ["a conta"] : covered.map((s) => s.name)) : [];
  }
  return covered
    .filter((s) => {
      const v = metricValue(payload, s, snap, now);
      return v && v.value >= payload.threshold;
    })
    .map((s) => s.name);
}

/** O "Já bate agora em X: a ação roda assim que você salvar", ou null. */
export function hitsLine(d, snap, groups, now, Tx = TEXTS) {
  const p = toPayload(d);
  const names = hitsNow(p, snap, groups, now).map((n) => (n === "a conta" ? Tx.account : n));
  if (!names.length) return null;
  const what = d.actionKind === "notify" ? Tx.hitsWhat.notify : d.auto ? Tx.hitsWhat.auto : Tx.hitsWhat.ask;
  return Tx.hitsNow(names, what);
}

// ── A lista ──────────────────────────────────────────────────────────────────────────────────────
/** Sem acento e em minúsculas (a busca). */
export const fold = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** A ação em poucas palavras (o `actionShort` da tela). */
export function actionShort(a, Tx = TEXTS) {
  switch (a?.kind) {
    case "text":
      return Tx.short.text;
    case "command":
      return Tx.short.command(a.command);
    case "model":
      return Tx.short.model(Tx.models[a.model] ?? MODEL_NAMES[a.model] ?? a.model, a.effort);
    case "effort":
      return Tx.short.effort(a.effort);
    case "mode":
      return Tx.short.mode(Tx.modes[a.mode] ?? MODE_NAMES[a.mode] ?? a.mode);
    default:
      return Tx.short.notify;
  }
}

/** Como ele age: 'notify' (só avisa), 'auto' ou 'ask' (pede confirmação). */
export const howOf = (t) => (t.action?.kind === "notify" ? "notify" : t.auto ? "auto" : "ask");

/** A condição curta da linha: "Contexto ≥ 80%" (o número à parte, em negrito). */
export const condOf = (t, Tx = TEXTS) => ({ label: `${Tx.metrics[t.metric]?.short ?? METRICS[t.metric]?.short ?? t.metric} ≥`, value: fmtMetric(t.metric, t.threshold) });

/**
 * A coluna da esquerda: os ligados em cima, os desligados recolhíveis (abertos quando são poucos, ou na
 * busca), a busca sem acento pela frase e pela ação, e quantos esperam a sua confirmação.
 */
export function listModel(triggers, notices, { query = "", offOpen = null } = {}, Tx = TEXTS) {
  const all = triggers ?? [];
  const q = fold(String(query).trim());
  const found = q ? all.filter((t) => fold(`${t.text} ${actionShort(t.action, Tx)}`).includes(q)) : all;
  const on = found.filter((t) => t.enabled);
  const off = found.filter((t) => !t.enabled);
  const showOff = q ? true : offOpen ?? off.length <= OFF_OPEN_UP_TO;
  const waitingBy = new Map();
  for (const n of notices ?? []) waitingBy.set(n.triggerId, (waitingBy.get(n.triggerId) ?? 0) + 1);
  return {
    found,
    on,
    off,
    showOff,
    order: [...on, ...(showOff ? off : [])],
    waiting: (notices ?? []).length,
    waitingBy,
    search: all.length >= SEARCH_FROM,
    empty: all.length === 0,
    noMatch: all.length > 0 && found.length === 0,
  };
}

/** As setas: o próximo (ou o anterior) na ordem que a lista mostra. */
export function stepSelection(order, currentId, dir) {
  if (!order.length) return null;
  const i = order.findIndex((t) => t.id === currentId);
  return order[Math.max(0, Math.min(order.length - 1, i < 0 ? 0 : i + dir))]?.id ?? null;
}

/** O escolhido: o marcado, senão o primeiro. */
export const currentOf = (triggers, selected) => (triggers ?? []).find((t) => t.id === selected) ?? (triggers ?? [])[0] ?? null;

/** Quantas sessões do alcance já passaram do limiar (a bolinha da linha). */
export const overCount = (t) => (t.live ?? []).filter((l) => l.over).length;

// ── "Agora": uma barra por sessão até o limiar ───────────────────────────────────────────────────
/** As barras do escolhido, da mais cheia para a mais vazia: o preenchimento e a marca (0 a 1). */
export function liveBars(t) {
  const live = [...(t.live ?? [])].sort((a, b) => b.value - a.value);
  return live.map((l, i) => {
    const scale = Math.max(t.threshold * 1.25, l.value, 0.0001);
    return {
      key: l.sessionId ?? `i${i}`,
      sessionId: l.sessionId ?? null,
      name: l.name ?? null,
      over: Boolean(l.over),
      value: fmtMetric(t.metric, l.value),
      left: l.over ? null : fmtMetric(t.metric, t.threshold - l.value),
      fill: Math.min(1, l.value / scale),
      mark: Math.min(1, t.threshold / scale),
    };
  });
}

/** O "Esperando você" de um aviso: as sessões com o valor (e as fechadas). */
export const noticeWho = (n, Tx = TEXTS) => (n.sessions ?? []).map((x) => `${x.name} (${x.value})${x.online ? "" : Tx.closed}`).join(", ");

// ── O cartão do gatilho que pede confirmação ──────────────────────────────────────────────────────
/** "Rodar /compact em berger02?" (a pergunta do TriggerCard). */
export function noticeQuestion(n, Tx = TEXTS) {
  const list = n.sessions ?? [];
  const where = list.length === 1 ? Tx.card.whereOne(list[0].name) : list.length ? Tx.card.whereMany(list.length) : "";
  return Tx.card.question(String(n.action ?? ""), where);
}

/** O aviso que o cartão mostra: o pedido (`noticeId`), senão o da posição `index` (o pager dá a volta). */
export function pickNotice(notices, { noticeId = null, index = 0 } = {}) {
  const list = notices ?? [];
  if (!list.length) return null;
  if (noticeId) {
    const i = list.findIndex((n) => n.id === noticeId);
    if (i >= 0) return { notice: list[i], index: i, total: list.length };
  }
  const i = Math.min(Math.max(0, index), list.length - 1);
  return { notice: list[i], index: i, total: list.length };
}

/** O que o modo deixa fazer na tela (decisão D1): o dono edita; o espelho e o parado só leem. */
export function accessOf(automation) {
  if (!automation) return { editable: false, loading: true, mode: null };
  return { editable: automation.editable === true, loading: false, mode: automation.mode ?? null };
}

// ── A fila ───────────────────────────────────────────────────────────────────────────────────────
/**
 * As ações na fila, com a sessão e quem pode cancelar: o dono cancela todas; no espelho, só as deste Terminus
 * (`mine`), porque as do Electron (`electron`) são dele; parado, nenhuma. `sessionIds`: só as dessas sessões.
 */
export function queueRows(automation, sessions, { sessionIds = null } = {}, Tx = TEXTS) {
  const jobs = automation?.jobs ?? [];
  const mode = automation?.mode ?? null;
  const pick = sessionIds ? new Set(sessionIds) : null;
  return jobs
    .filter((j) => !pick || pick.has(j.sessionId))
    .map((j) => ({
      id: j.id,
      label: j.label,
      reason: j.reason ?? null,
      sessionId: j.sessionId,
      name: (sessions ?? []).find((s) => s.id === j.sessionId)?.name ?? Tx.closedSession,
      electron: Boolean(j.electron),
      cancellable: mode === "owner" ? true : mode === "mirror" ? Boolean(j.mine) : false,
    }));
}

// ── A fila do que pede você (svc.attention) ───────────────────────────────────────────────────────
/**
 * Os gatilhos que esperam a sua confirmação, como itens da `svc.attention` (tipo 'trigger'). No espelho e no
 * parado são os do Electron, só para ler (`readOnly`, com o porquê): quem desenha (o painel, o notch) não oferece
 * Rodar agora / Ignorar neles.
 */
export function attentionItems(automation, Tx = TEXTS) {
  const notices = automation?.notices ?? [];
  const readOnly = automation?.editable !== true;
  return notices.map((n) => ({
    kind: "trigger",
    id: n.id,
    key: n.id,
    noticeId: n.id,
    triggerId: n.triggerId,
    at: n.at,
    title: n.title,
    text: n.text,
    action: n.action,
    question: noticeQuestion(n, Tx),
    sessions: (n.sessions ?? []).map((s) => ({ id: s.id, name: s.name, value: s.value, online: s.online })),
    sessionId: (n.sessions ?? [])[0]?.id ?? null,
    readOnly,
    why: readOnly ? (automation?.mode === "parked" ? Tx.parked : Tx.card.mirrorWhy) : null,
  }));
}

// ── A barra (o notch) ────────────────────────────────────────────────────────────────────────────
/** "Gatilhos N" da barra: quantos ligados, quantos ao todo e quantos esperam a sua confirmação. */
export function triggerCounts(automation) {
  const triggers = automation?.triggers ?? [];
  return { enabled: triggers.filter((t) => t.enabled).length, total: triggers.length, waiting: (automation?.notices ?? []).length };
}

// ── Entrar e sair sem pulo ───────────────────────────────────────────────────────────────────────
/**
 * A lista com o que acabou de sair ainda nela, fechando, por `ghostMs` (no lugar onde estava): quem desenha
 * fecha a altura dos `gone` (triggers-ui.js `reveal`), e o resto sobe junto, sem salto. `store` guarda a
 * última lista de quem desenha ({} na primeira vez). Devolve [{ item, gone }].
 */
export function withGhosts(store, items, keyOf, now, ghostMs = 260) {
  store.last ??= new Map();
  store.ghosts ??= new Map();
  store.order ??= [];
  const live = new Map((items ?? []).map((x) => [keyOf(x), x]));
  for (const [k, x] of store.last) if (!live.has(k) && !store.ghosts.has(k)) store.ghosts.set(k, { item: x, until: now + ghostMs, index: store.order.indexOf(k) });
  for (const [k, g] of [...store.ghosts]) if (live.has(k) || now >= g.until) store.ghosts.delete(k);
  store.last = live;
  const out = (items ?? []).map((x) => ({ item: x, gone: false }));
  const ghosts = [...store.ghosts.values()].sort((a, b) => a.index - b.index);
  for (const g of ghosts) out.splice(Math.min(Math.max(0, g.index), out.length), 0, { item: g.item, gone: true });
  store.order = out.map((o) => keyOf(o.item));
  return out;
}

// ── A linha da sessão no painel ──────────────────────────────────────────────────────────────────
/**
 * O gatilho que já passou do limiar nesta sessão (o valor que ele olha), para a linha dela: o primeiro ligado,
 * com o aviso esperando você antes. null quando nenhum passou.
 */
export function sessionWatch(automation, sessionId, Tx = TEXTS) {
  const triggers = automation?.triggers ?? [];
  const waiting = new Set((automation?.notices ?? []).filter((n) => (n.sessions ?? []).some((s) => s.id === sessionId)).map((n) => n.triggerId));
  const hits = triggers
    .filter((t) => t.enabled)
    .map((t) => ({ t, l: (t.live ?? []).find((x) => x.sessionId === sessionId && x.over) }))
    .filter((x) => x.l);
  if (!hits.length) return null;
  hits.sort((a, b) => Number(waiting.has(b.t.id)) - Number(waiting.has(a.t.id)));
  const { t, l } = hits[0];
  return { triggerId: t.id, label: `${Tx.metrics[t.metric]?.short ?? METRICS[t.metric]?.short ?? t.metric} ${fmtMetric(t.metric, l.value)}`, waiting: waiting.has(t.id), tip: Tx.rowTip(t.text ?? ""), more: hits.length - 1 };
}
