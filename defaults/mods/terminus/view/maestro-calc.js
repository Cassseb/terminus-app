// Terminus · as contas das telas do Maestro (pacote G7): a caixa do painel (view/maestro-box.js) e a aba Maestro do
// gerenciador (view/maestro-screen.js) só desenham; o que mostrar sai daqui, sem `gpui-kit` (os testes rodam no Node).
//
// Lê o `snap.maestro` da parte `maestro` (units/maestro-core.js: o `view()` dela). No espelho e no parado ele traz o
// Maestro do Terminus (Electron), só para ler: a caixa vira a leitura das conversas dele, com a frase do porquê
// (decisão D7), e as propostas aparecem sem "Fazer".
import { T } from "../texts/maestro.js";

const two = (n) => String(n).padStart(2, "0");

/** "US$ 0,0123" (abaixo de 1 centavo, 4 casas): o `usd` do Assistant.tsx. */
export function usd(v) {
  const n = Number(v) || 0;
  return `US$ ${(n < 0.01 ? n.toFixed(4) : n.toFixed(2)).replace(".", T.decimal)}`;
}
/** "US$ 0,123" (abaixo de 1 dólar, 3 casas): o `money` dos ajustes do Maestro. */
export function money(v) {
  const n = Number(v) || 0;
  return `US$ ${n.toFixed(n < 1 ? 3 : 2).replace(".", T.decimal)}`;
}
export const hhmm = (at) => {
  const d = new Date(at);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};

/** "Hoje", "Ontem" ou "segunda-feira, 07/12". */
export function dayLabel(at, now = Date.now()) {
  const d = new Date(at);
  const today = new Date(now);
  const y = new Date(now);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return T.today;
  if (d.toDateString() === y.toDateString()) return T.yesterday;
  return T.day(d);
}

export const modelName = (m) => T.models[m ?? ""] ?? m ?? "";

/** A linha de baixo de uma conversa: "Sonnet · US$ 0,0123 · 12 s", ou "lembrete, sem modelo". */
export function metaOf(h, { withTime = false } = {}) {
  const what = h.fn === "remind" ? T.metaRemind : [modelName(h.model), usd(h.costUsd), h.durationMs ? T.seconds(Math.round(h.durationMs / 1000)) : null].filter(Boolean).join(" · ");
  return withTime ? `${hhmm(h.at)} · ${what}` : what;
}

/** Sem acento e em minúsculas (a busca). */
export const fold = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** As conversas que têm o texto (na pergunta ou na resposta). */
export function searchHistory(items, query) {
  const q = fold(String(query ?? "").trim());
  if (!q) return items ?? [];
  return (items ?? []).filter((h) => fold(`${h.q} ${h.a ?? ""}`).includes(q));
}

/** As conversas por dia, a mais nova primeiro: [{ day, items }]. */
export function historyDays(items, query = "", now = Date.now()) {
  const days = [];
  for (const h of searchHistory(items, query).slice().reverse()) {
    const day = dayLabel(h.at, now);
    if (days[days.length - 1]?.day !== day) days.push({ day, items: [] });
    days[days.length - 1].items.push(h);
  }
  return days;
}

/** Quantas propostas esperam o clique e quantas foram feitas. */
export function proposalCounts(h) {
  const list = h?.proposals ?? [];
  return { waiting: list.filter((p) => p.status === "proposed").length, done: list.filter((p) => p.status === "done").length };
}

/** O gasto das conversas (a soma do custo). */
export const spentOf = (items) => (items ?? []).reduce((s, h) => s + (Number(h.costUsd) || 0), 0);

/**
 * O que a caixa mostra, pelo modo (D7):
 *   state   'live' (pergunta), 'off' (desligado no dono), 'mirror' (o do Electron, só ler), 'parked', 'loading'
 *   title   o título da faixa do porquê (null: sem faixa)
 *   reason  a frase
 *   canAsk  a caixa de escrever aparece
 *   readOnly  as propostas aparecem sem "Fazer"
 */
export function boxModel(m) {
  if (!m) return { state: "loading", title: null, reason: T.why.loading, canAsk: false, readOnly: true, thinking: false, last: null, total: 0, placeholder: T.placeholder };
  const history = m.history ?? [];
  const last = history[history.length - 1] ?? null;
  const thinking = (m.asking?.length ?? 0) > 0 || m.busy === "ask";
  const base = { last, total: history.length, thinking, asking: m.asking?.[0] ?? null };
  const placeholder = m.askOn ? T.placeholder : T.placeholderRemind;
  if (m.mode === "mirror") return { ...base, state: "mirror", title: T.mirrorTitle, reason: m.reason ?? T.why.mirror, canAsk: false, readOnly: true, placeholder };
  if (m.mode === "parked") return { ...base, state: "parked", title: T.parkedTitle, reason: m.reason ?? T.why.parked, canAsk: false, readOnly: true, placeholder };
  if (m.mode !== "owner" || !m.loaded) return { ...base, state: "loading", title: null, reason: T.why.loading, canAsk: false, readOnly: true, placeholder };
  if (!m.enabled || !(m.askOn || m.remindOn)) return { ...base, state: "off", title: T.offTitle, reason: T.why.off, canAsk: false, readOnly: false, placeholder };
  return { ...base, state: "live", title: null, reason: null, canAsk: true, readOnly: false, placeholder };
}

/**
 * Uma proposta na tela: a frase, a nota do que aconteceu, o tom e o que se pode clicar.
 * `clicked`: o "Fazer" já foi clicado e o retrato ainda não disse (o botão vira "Fazendo…").
 */
export function proposalRow(p, { readOnly = false, doing = false, clicked = false } = {}) {
  const running = p.status === "running" || clicked;
  const note =
    p.status === "done" ? `${T.st.done}${p.note ? `: ${p.note}` : ""}`
      : p.status === "dropped" ? T.st.dropped
        : p.status === "invalid" ? (p.error ? p.error : T.st.invalid)
          : running ? T.st.running
            : null;
  const error = p.error && p.status !== "done" && p.status !== "invalid" ? p.error : null;
  return {
    id: p.id,
    text: p.summary ?? p.acao,
    note,
    error,
    faded: p.status === "done" || p.status === "dropped" || p.status === "invalid",
    struck: p.status === "dropped",
    canDo: !readOnly && p.status === "proposed" && !clicked && !doing,
    canDrop: !readOnly && p.status === "proposed" && !clicked && !doing,
    running,
    open: p.status === "proposed",
  };
}

/** O cabeçalho das propostas e se cabe "Fazer todas". */
export function proposalsHead(list, { readOnly = false, doing = false } = {}) {
  const open = (list ?? []).filter((p) => p.status === "proposed");
  return {
    text: readOnly ? T.proposedMirror : open.length ? T.proposedHead : T.proposedDone,
    all: !readOnly && open.length > 1,
    allEnabled: !doing,
  };
}

/** O que sobra do rascunho depois do Enter: o Enter do textarea já pôs a quebra no cursor; ela sai. */
export function withoutEnter(value, cursor) {
  const v = String(value ?? "");
  const at = Number.isFinite(cursor) ? Math.max(0, Math.min(v.length, cursor)) : v.length;
  if (at > 0 && v[at - 1] === "\n") return v.slice(0, at - 1) + v.slice(at);
  if (v.endsWith("\n")) return v.slice(0, -1);
  return v;
}

/** Os lembretes para a fileira: "⏰ 15:00 · texto", com "(passou)". */
export function reminderChips(list, now = Date.now()) {
  return (list ?? []).map((r) => ({ id: r.id, label: `${hhmm(r.at)}${r.at < now ? T.passed : ""} · ${r.text}`, at: r.at }));
}

/** O gasto de hoje e da semana, somando as funções (o `metrics` do lib/assistant.js). */
export function spendOf(metrics) {
  const list = Object.values(metrics ?? {});
  return {
    today: list.reduce((s, m) => s + (m?.today?.usd ?? 0), 0),
    week: list.reduce((s, m) => s + (m?.week?.usd ?? 0), 0),
    calls: list.reduce((s, m) => s + (m?.today?.calls ?? 0), 0),
  };
}
