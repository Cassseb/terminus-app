// Terminus · a conta da aba Modelo (pacote T2), sem desenho (roda no Node para os testes): quem entra na lista,
// quem se pode marcar, as seções por grupo, a busca, o que cada atalho marca, a escolha do modelo e do esforço
// (o que o modelo não tem, o que fica de fora do lote), a frase do que vai acontecer e o texto da resposta.
// É a conta do ModelsScreen.tsx do Terminus em Electron (0.2.56), de TypeScript para JavaScript, com a mesma
// lógica (as ordens, as chaves, quem o Haiku deixa de fora, o que o Antigravity chama de Fable e de Haiku).
//
// O que NÃO muda daqui: o motor (lib/automation-engine.js `session.action`) é quem valida, enfileira e diz
// quem ficou de fora; esta conta só prevê o mesmo para a tela mostrar antes de aplicar.
import { effortsFor, EFFORT_NAMES, MODEL_NAMES } from "../lib/automation.js";
import { splitModelLabel } from "../lib/format.js";

export const CLAUDE_ORDER = ["opus", "sonnet", "haiku", "fable", "default"];
export const AGY_ORDER = ["argon", "flash", "sonnet", "opus"];
export const MIXED_ORDER = ["opus", "sonnet", "haiku", "fable"];
export const EFFORT_ORDER = ["low", "medium", "high", "xhigh", "max", "ultracode"];
export const AGY_EFFORT_ORDER = ["low", "medium", "high", "xhigh", "max"];
/** As barrinhas do medidor de esforço (1 a 5; o ultracode é o max com workflows). */
export const EFFORT_LEVEL = { low: 1, medium: 2, high: 3, xhigh: 4, max: 5, ultracode: 5 };
/** Na tela cabem tantas sessões no resumo do que vai trocar; o resto vira "+N". */
export const TARGETS_SHOWN = 8;
/** A busca aparece a partir de tantas sessões (o `sessions.length > 8` do Electron). */
export const SEARCH_FROM = 8;

/**
 * As cores no tema (as variáveis --opus, --sonnet… e --e-low… do Electron, no `theme()`): o nome da cor do tema.
 * A família do modelo e o nível do esforço.
 */
export const MODEL_TONE = { opus: "ansi5", fable: "ansi13", sonnet: "ansi6", haiku: "ansi2", default: "ansi5", argon: "ansi13", flash: "ansi2" };
export const EFFORT_TONE = { low: "muted", medium: "ansi4", high: "ansi3", xhigh: "ansi1", max: "ansi13", ultracode: "accent" };

/** A cor do tema pelo nome (`ansi5`, `muted`…), com a cor do texto de reserva. */
export const toneOf = (t, key) => (key && t?.[key]) || t?.foreground;

/** O que o modelo é, para a cor: a família da sessão, ou a que o rótulo diz. null: não sei. */
export function familyOf(s) {
  const f = String(s?.model?.family ?? "").toLowerCase();
  if (MODEL_TONE[f]) return f;
  const label = String(s?.model?.label ?? "").toLowerCase();
  for (const k of ["opus", "sonnet", "haiku", "fable", "argon", "flash"]) if (label.includes(k)) return k;
  return null;
}

/** O modelo e o esforço da linha: { name, tag, family, effort }; null sem modelo. */
export function rowModel(s) {
  if (!s?.model) return null;
  const { name, tag } = splitModelLabel(s.model.label);
  return { name, tag, family: familyOf(s), effort: s.effort ?? null };
}

// ── Quem entra e quem se marca ──────────────────────────────────────────────────────────────────
/** Trocar o modelo e o esforço é do Claude Code e do Antigravity; o Codex e o OpenCode ficam de lado, ditos. */
export function splitSessions(all = []) {
  const list = all.filter((s) => !s.agent || s.agent === "agy");
  const others = all.filter((s) => s.agent && s.agent !== "agy");
  return { list, others };
}

/** O modo do motor ('owner' | 'mirror' | 'parked'), ou null enquanto ele não carregou. */
export const modeOf = (automation) => automation?.mode ?? null;

/**
 * Por que a sessão não se marca (null: pode). O executor só digita nas abas deste Terminus (executor.js): a que roda
 * fora delas, no espelho ou não, ficaria com a ação falhando; no parado nada roda.
 * @returns {null | 'loading' | 'parked' | 'outside'}
 */
export function pickReason(s, mode) {
  if (!mode) return "loading";
  if (mode === "parked") return "parked";
  return s?.where?.terminal ? null : "outside";
}

export const pickable = (s, mode) => pickReason(s, mode) == null;

/** As sessões por grupo (na ordem dos grupos); as sem grupo no fim. */
export function sectionsOf(list, groups, T) {
  const inGroup = new Set();
  const out = [];
  for (const g of groups ?? []) {
    const mine = list.filter((s) => (g.members ?? []).some((m) => m.sessionId === s.id));
    for (const s of mine) inGroup.add(s.id);
    if (mine.length) out.push({ id: g.id, name: g.name, color: g.color ?? null, list: mine });
  }
  const rest = list.filter((s) => !inGroup.has(s.id));
  if (rest.length) out.push({ id: "_", name: groups?.length ? T.noGroup : T.theSessions, color: null, list: rest });
  return out;
}

const fold = (text) => String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** A busca (sem acento, sem maiúsculas) acha a sessão pelo nome, pela pasta ou pelo modelo. */
export function matches(s, q) {
  const needle = fold(q).trim();
  return !needle || fold(`${s.name} ${s.dirName ?? ""} ${s.model?.label ?? ""}`).includes(needle);
}

export const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

/** As marcadas que ainda estão abertas e se podem marcar, na ordem da lista. */
export function chosenOf(list, picked, mode) {
  return list.filter((s) => picked.has(s.id) && pickable(s, mode));
}

/** Marca ou desmarca uma sessão: o conjunto novo. */
export function toggled(picked, id) {
  const next = new Set(picked);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** O estado da caixa do grupo: { ids (as que se marcam), all, some }. */
export function sectionState(sec, picked, mode) {
  const ids = sec.list.filter((s) => pickable(s, mode)).map((s) => s.id);
  const on = ids.filter((id) => picked.has(id)).length;
  return { ids, all: ids.length > 0 && on === ids.length, some: on > 0 && on < ids.length };
}

/** Marcar o grupo inteiro, ou desmarcá-lo se já estava inteiro. */
export function pickedBySection(picked, ids, allOn) {
  const next = new Set(picked);
  for (const id of ids) {
    if (allOn) next.delete(id);
    else next.add(id);
  }
  return next;
}

/**
 * Os atalhos de marcar: Todas, uma por grupo (e Só Claude / Só Antigravity quando há dos dois). Cada um com
 * as sessões que marca e se está ligado (é exatamente o que está marcado).
 */
export function shortcutsOf(list, sections, picked, mode, T) {
  const ids = (xs) => xs.filter((s) => pickable(s, mode)).map((s) => s.id);
  const chosen = chosenOf(list, picked, mode).map((s) => s.id);
  const on = (xs) => xs.length > 0 && sameSet(chosen, xs);
  const all = ids(list);
  const out = [{ id: "all", label: T.all, count: all.length, ids: all, on: on(all), kind: "all" }];
  if (list.some((s) => !s.agent) && list.some((s) => s.agent === "agy")) {
    const claude = ids(list.filter((s) => !s.agent));
    const agy = ids(list.filter((s) => s.agent === "agy"));
    out.push({ id: "claude", label: T.onlyClaude, count: claude.length, ids: claude, on: on(claude), kind: "agent" });
    out.push({ id: "agy", label: T.onlyAgy, count: agy.length, ids: agy, on: on(agy), kind: "agent" });
  }
  for (const sec of sections) {
    if (sec.id === "_") continue;
    const gids = ids(sec.list);
    out.push({ id: `g:${sec.id}`, label: sec.name, color: sec.color, count: gids.length, ids: gids, on: on(gids), kind: "group", tip: T.groupTip(sec.name, gids.length) });
  }
  return out;
}

// ── O modelo e o esforço ────────────────────────────────────────────────────────────────────────
/**
 * Tudo o que a tela mostra de uma escolha (modelo + esforço) para as sessões marcadas:
 *   action        o que o motor recebe (`session.action`), ou null
 *   target        a chave do modelo que vale (no Antigravity, o Fable é o Argon e o Haiku é o Flash)
 *   kind          'agy' | 'claude' | 'mixed' (o conjunto marcado)
 *   models        as opções do modelo: { value, label, hint, tone?, family? }
 *   efforts       as opções do esforço: { value, label, hint, disabled, level, ultra, tone? }
 *   modelName     o nome do modelo escolhido
 *   noEffort      o modelo escolhido não tem ajuste de esforço
 *   skippedNow    só o esforço: quem fica de fora por ter um modelo sem aquele esforço
 *   model, effort a escolha que vale (a que o conjunto marcado não oferece volta a "keep")
 *   preset        o atalho que bate com a escolha, ou null
 */
export function planOf(chosen, model, effort, T) {
  const n = chosen.length;
  const isAgyOnly = n > 0 && chosen.every((s) => s.agent === "agy");
  const isClaudeOnly = n > 0 && chosen.every((s) => !s.agent);
  const hasAgy = chosen.some((s) => s.agent === "agy");
  const kind = isAgyOnly ? "agy" : isClaudeOnly ? "claude" : "mixed";
  const order = isAgyOnly ? AGY_ORDER : isClaudeOnly ? CLAUDE_ORDER : MIXED_ORDER;
  // o que o conjunto marcado não oferece volta a "manter" (o Argon num conjunto com Claude Code, por exemplo);
  // no Antigravity o Fable e o Haiku (dos atalhos) valem como Argon e Flash
  if (model !== "keep" && !order.includes(model) && !(isAgyOnly && (model === "fable" || model === "haiku"))) model = "keep";
  let target = model;
  if (isAgyOnly && model === "fable") target = "argon";
  if (isAgyOnly && model === "haiku") target = "flash";
  const pool = model !== "keep" ? effortsFor(target, isAgyOnly ? "agy" : "claude") : null;
  // o esforço que o modelo (ou o Antigravity) não tem também volta a "manter"
  if (effort !== "keep" && ((pool && !pool.includes(effort)) || (isAgyOnly && effort === "ultracode"))) effort = "keep";
  const action = model !== "keep" ? { kind: "model", model: target, ...(effort !== "keep" ? { effort } : {}) } : effort !== "keep" ? { kind: "effort", effort } : null;
  const labels = T.labels[kind];
  const hints = T.hints[kind];
  const modelName = labels[target] ?? MODEL_NAMES[target] ?? target;
  const lacking = (k) => chosen.filter((s) => !effortsFor(s.model?.family ?? "other", s.agent).includes(k));
  const models = [
    { value: "keep", label: T.keep, hint: T.keepModelHint },
    ...order.map((k) => ({ value: k, label: labels[k] ?? k, hint: hints[k] ?? null, tone: MODEL_TONE[k] ?? null })),
  ];
  const efforts = [
    { value: "keep", label: T.keep, hint: T.keepEffortHint, level: 0, ultra: false, disabled: false },
    ...(isAgyOnly ? AGY_EFFORT_ORDER : EFFORT_ORDER).map((k) => {
      const off = (!!pool && !pool.includes(k)) || (isAgyOnly && k === "ultracode");
      const out = pool ? (hasAgy && k === "ultracode" ? chosen.filter((s) => s.agent === "agy") : []) : lacking(k);
      return {
        value: k,
        label: EFFORT_NAMES[k] ?? k,
        level: EFFORT_LEVEL[k] ?? 1,
        ultra: k === "ultracode",
        tone: EFFORT_TONE[k] ?? null,
        disabled: off,
        hint: off ? (pool && pool.length === 0 ? T.noEffortModel(modelName) : T.noEffortLevel(modelName, k)) : out.length ? T.leftOut(out.map((s) => s.name).join(", ")) : T.effortNote[k] ?? null,
      };
    }),
  ];
  const skippedNow = model === "keep" && effort !== "keep" ? lacking(effort) : [];
  return {
    n,
    model,
    effort,
    action,
    target,
    kind,
    isAgyOnly,
    hasAgy,
    labels,
    hints,
    models,
    efforts,
    modelName,
    noEffort: !!pool && pool.length === 0,
    skippedNow,
    preset: T.presetList.find((p) => p.model === model && p.effort === effort)?.id ?? null,
  };
}

/**
 * A frase do que vai acontecer: { kind: 'pick' | 'action' | 'model' | 'effort', parts }, as partes em texto ou
 * { tone: 'model' | 'effort', text, key } (a tela pinta cada uma na cor do modelo ou do nível).
 */
export function sentenceOf(plan, T) {
  if (!plan.n) return { kind: "pick", parts: [T.pickFirst] };
  if (!plan.action) return { kind: "action", parts: [T.pickAction] };
  const where = T.where(plan.n);
  const e = plan.effort !== "keep" ? { tone: "effort", text: plan.effort, key: plan.effort } : null;
  if (plan.model !== "keep") return { kind: "model", parts: T.sentenceModel({ tone: "model", text: plan.modelName, key: plan.target }, e, where) };
  return { kind: "effort", parts: T.sentenceEffort(e, where) };
}

/** O resumo de quem vai receber: os primeiros nomes e o "+N". */
export function targetsOf(chosen, T) {
  return { names: chosen.slice(0, TARGETS_SHOWN).map((s) => s.name), more: chosen.length > TARGETS_SHOWN ? T.more(chosen.length - TARGETS_SHOWN) : null };
}

/** O que a tela diz quando o motor aceitou: { queued, skipped, outside } → a frase. */
export function doneText(r, T) {
  const queued = Number(r?.queued ?? 0);
  const out = (Array.isArray(r?.skipped) ? r.skipped : []).filter(Boolean);
  const outside = (Array.isArray(r?.outside) ? r.outside : []).filter(Boolean);
  return `${T.done(queued, out)}${outside.length ? ` ${T.doneOutside(outside)}` : ""}`;
}
