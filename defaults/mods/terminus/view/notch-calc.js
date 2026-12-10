// Terminus: a conta pura do notch (view/notch.js) — que cartão desce da barra, que avisos passam, em que
// fase o notch está e de que caixa o corpo precisa. É o que o App.tsx do Terminus em Electron decide
// (questionUp, rowNow, resting, useSteadyWidth, as larguras e os tempos), sem `herdr` nem gpui: roda no
// Node (terminus-tests/notch.test.mjs).
import { sessionEvents, thresholdAlerts } from "../lib/events.js";
import { resetNotice } from "../lib/notices.js";

/** A barra recolhida (o `--bar-h` do Electron) e os filetes côncavos. */
export const BAR_H = 40;
export const FILLET = 14;

// ── Os tempos do Electron (App.tsx, 28/09) ─────────────────────────────────────────────────────────
/** Abre com o ponteiro parado em cima tanto tempo… */
export const OPEN_DELAY_MS = 260;
/** …ou tanto, com um aviso na tela (o ponteiro quase sempre vem para o aviso). */
export const OPEN_DELAY_WITH_NOTICE_MS = 1100;
/** px por ms: acima disso o ponteiro está atravessando, não parando (tenta de novo a cada RETRY_MS). */
export const PASSING_SPEED = 0.45;
export const RETRY_MS = 110;
/** Aberto, fica pelo menos tanto tempo… */
export const MIN_OPEN_MS = 900;
/** …e fecha tanto tempo depois de o ponteiro sair. */
export const CLOSE_GRACE_MS = 320;
/** Cada aviso fica na barra tanto tempo (parado enquanto o ponteiro está em cima); a fila guarda 8. */
export const TOAST_MS = 5000;
export const TOAST_QUEUE = 8;
/** O que sai da fileira fica nela até a fileira fechar (o useLinger do Electron). */
export const ROW_EXIT_MS = 360;
/** A largura da barra cresce na hora e só encolhe depois de tanto tempo menor. */
export const SHRINK_AFTER_MS = 2500;
/** O cartão com o cursor na caixa fica, mesmo que a pergunta saia do retrato por um instante, até tanto. */
export const HOLD_MS = 120_000;

// ── As larguras e alturas (px lógicos) ─────────────────────────────────────────────────────────────
/** O painel aberto: o rodapé inteiro cabe sem quebrar linha. */
export const OPEN_MIN_W = 1100;
/** "O que mostrar" (Ajustes, `look.view`): só os limites ou só as sessões, o painel estreito (o VIEW_MIN_W do Electron). */
export const VIEW_MIN_W = { full: OPEN_MIN_W, limits: 440, sessions: 780 };
export const CARD_MIN_W = 880;
export const TOAST_MIN_W = 560;
/** A coluna da lateral aberta, a aba em repouso e o símbolo. */
export const SIDE_W = 404;
export const TAB_REST = { w: 58, h: 150 };
export const SYMBOL_REST = { w: 52, h: 40 };
/** O alto da coluna da lateral aberta. */
export const SIDE_HEAD_H = 56;
/** A sombra embaixo do corpo aberto (o `0 16px 36px -16px` do Electron) pede essa folga. */
export const SHADOW = 22;
/** Folga até a borda da tela. */
export const EDGE = 24;
/** O rodapé do painel. */
export const FOOT_H = 36;
/** Antes de medir: o painel e o cartão começam com isto. */
export const GUESS = { panel: 420, card: 220, toast: 38, attn: 200 };

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/**
 * As perguntas que descem como cartão: as sessões com pendência que não foram escondidas no ×, na ordem
 * da fila do que pede você (`svc.attention`, a do Electron), depois as que a fila ainda não tem.
 */
export function cardsOf(snap, attention = [], dismissed = new Set()) {
  const order = new Map();
  for (const x of attention ?? []) if (x?.kind === "question") order.set(x.sessionId ?? x.id, order.size);
  return (snap?.sessions ?? [])
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => s.pending && !dismissed.has(s.pending.key))
    .sort((a, b) => (order.get(a.s.id) ?? 1e6 + a.i) - (order.get(b.s.id) ?? 1e6 + b.i))
    .map(({ s }) => s);
}

/**
 * O cartão à vista é o de uma SESSÃO, não uma posição (o Electron, 28/09: "chega pergunta nova e ele joga na
 * frente"): o escolhido fica; a pergunta nova entra atrás. Se a pergunta dele sai do retrato com o cursor
 * na caixa (`holding`), ele fica até HOLD_MS (um texto grande se perdeu assim). `gone`: desde quando ele saiu.
 * @returns {{ card: object | null, index: number, gone: number | null }}
 */
export function pickCard({ cards, cardId, last = null, gone = null, holding = false, now }) {
  const i = cardId ? cards.findIndex((c) => c.id === cardId) : -1;
  if (i >= 0) return { card: cards[i], index: i, gone: null };
  if (cardId && last?.id === cardId && holding) {
    const since = gone ?? now;
    if (now - since < HOLD_MS) return { card: last, index: 0, gone: since };
  }
  return { card: cards[0] ?? null, index: 0, gone: null };
}

/** O seguinte (+1) ou o anterior (-1) no paginador "‹ 1 de N ›". */
export function stepCard(cards, cardId, by) {
  if (!cards.length) return null;
  const i = Math.max(0, cards.findIndex((c) => c.id === cardId));
  return cards[(i + by + cards.length) % cards.length].id;
}

/**
 * O que aconteceu entre dois retratos e vale um aviso: a sessão que terminou ou passou a esperar você (a que
 * tem pendência vira cartão, não aviso), a pergunta nova (o "flash" âmbar; e o cartão vai para a frente se não
 * havia outro) e o limite que cruzou 80% ou 100%. A primeira leitura não anuncia nada. Devolve a memória nova.
 */
export function eventsBetween(memory, snap, now) {
  if (!snap) return { events: [], memory };
  const sessions = snap.sessions ?? [];
  const ev = sessionEvents(memory?.sessions ?? null, sessions, now);
  const pendingIds = new Set(sessions.filter((s) => s.pending).map((s) => s.id));
  const events = ev.events.filter((e) => !pendingIds.has(e.sessionId));
  // o nome dos avisos é o da tela (sessionTitle): "a) Sim (recomendado) (Branch) terminou" não diz qual é
  const titles = new Map(sessions.map((s) => [s.id, sessionTitle(s).title]));
  for (const e of events) if (titles.has(e.sessionId)) e.name = titles.get(e.sessionId);
  const keys = new Set();
  for (const s of sessions) {
    const key = s.pending?.key;
    if (!key) continue;
    keys.add(key);
    if (memory?.pending && !memory.pending.has(key)) events.push({ kind: "pending", sessionId: s.id, name: titles.get(s.id), pendingKind: s.pending.kind, at: now });
  }
  let limits = memory?.limits ?? null;
  const tracked = (snap.limits?.windows ?? []).filter((w) => w.id === "five_hour" || w.id === "seven_day");
  // leitura antiga não decide cruzamento: o número pode ser de antes
  if (!snap.limits?.stale && tracked.length) {
    const t = thresholdAlerts(limits, tracked);
    limits = t.next;
    for (const a of t.alerts) events.push({ kind: "limit", id: a.id, level: a.level, used: a.used, at: now });
  }
  // a sessão que pode ter travado (20 min trabalhando sem movimento): um aviso por vez que ela para
  const stuck = new Set();
  for (const s of sessions) {
    if (!s.stuck?.since) continue;
    const k = `${s.id}|${s.stuck.since}`;
    stuck.add(k);
    if (memory?.stuck && !memory.stuck.has(k)) events.push({ kind: "stuck", sessionId: s.id, name: titles.get(s.id), since: s.stuck.since, at: now });
  }
  // dez minutos antes de a janela de 5 h reiniciar, com alguma sessão aberta (uma vez por reinício)
  let resetKey = memory?.resetKey ?? null;
  if (memory) {
    const n = resetNotice({ window: tracked.find((w) => w.id === "five_hour"), lastKey: resetKey, now, active: sessions.length > 0 });
    if (n) {
      resetKey = n.key;
      events.push({ kind: "reset", title: n.title, body: n.body, at: now });
    }
  }
  // o status do Claude piorou ou voltou
  const incident = snap.anthropic ?? (snap.claudeStatus?.state === "incident" ? snap.claudeStatus : null);
  const status = incident ? String(incident.text ?? incident.severity ?? "incident") : null;
  if (memory && status !== (memory.status ?? null)) events.push({ kind: "status", level: status ? (incident.severity === "warn" ? "warn" : "bad") : "ok", text: status, at: now });
  return { events, memory: { sessions: ev.next, pending: keys, limits, stuck, resetKey, status } };
}

/**
 * Os avisos que os Ajustes deixam passar (`look.prefs`, os nomes do Electron): `peek` (terminou / espera você),
 * `alerts` (80% e 100%), `resetNotice` (10 min antes do reset). A pergunta nova (o cartão) passa sempre.
 */
export function allowedEvents(events, prefs = {}) {
  const on = (k) => prefs?.[k] !== false;
  return (events ?? []).filter((e) =>
    e.kind === "finished" || e.kind === "waiting" ? on("peek") : e.kind === "limit" ? on("alerts") : e.kind === "reset" ? on("resetNotice") : true);
}

/** O tom do aviso (a cor do "flash" no anel): o primeiro evento manda, como no Electron. */
export function toneOf(events) {
  const first = events?.[0];
  if (!first) return null;
  if (first.kind === "pending" || first.kind === "waiting") return "waiting";
  if (first.kind === "limit" || first.kind === "stuck" || first.kind === "reset" || (first.kind === "status" && first.level !== "ok") || (first.kind === "notice" && first.level === "error")) return "limit";
  return "finished";
}

/**
 * A fase do notch: aberto, a fileira de baixo da barra (o cartão, o gatilho, o aviso) e o repouso.
 * Com um cartão (ou gatilho) na tela o painel não abre — nem com o mouse, nem com "Manter aberto" (o dono,
 * 24/09): ficam só a barra e o cartão.
 * @param {{ layout: string, hover: boolean, keepOpen: boolean, floatOpen: boolean, expanded: boolean,
 *   card: boolean, attn: boolean, toast: boolean }} o
 */
export function phaseOf(o) {
  const float = o.layout === "float";
  const symbol = o.layout === "symbol";
  const side = o.layout === "side";
  const questionUp = Boolean(o.card || o.attn);
  const open = !questionUp && (float ? Boolean(o.floatOpen) : symbol ? Boolean(o.expanded || o.keepOpen) : Boolean(o.hover || o.keepOpen));
  const row = o.card ? "card" : o.attn ? "attn" : o.toast && !open ? "toast" : null;
  // em repouso: nada aberto, nada descendo — só o símbolo, ou a aba da lateral
  const resting = (symbol || side) && !open && !row && !(symbol && o.hover);
  return { open, row, questionUp, resting, floatToast: open && Boolean(o.toast) };
}

/**
 * A largura da barra sem o vai e vem (o useSteadyWidth do Electron): em degraus de 16 px, cresce na hora e só
 * encolhe depois de SHRINK_AFTER_MS menor — nunca com o ponteiro em cima nem digitando. Trocar de fase vale
 * na hora. `st`: { width, phase, smallerSince } (muda no lugar). Devolve a largura de agora.
 */
export function steadyWidth(st, natural, phase, hold, now) {
  const wanted = natural == null ? null : Math.ceil(natural / 16) * 16;
  if (st.phase !== phase || st.width == null || wanted == null || wanted > st.width) {
    st.phase = phase;
    st.width = wanted;
    st.smallerSince = null;
    return st.width;
  }
  if (wanted >= st.width || hold) {
    st.smallerSince = null;
    return st.width;
  }
  if (st.smallerSince == null) st.smallerSince = now;
  if (now - st.smallerSince >= SHRINK_AFTER_MS) {
    st.width = wanted;
    st.smallerSince = null;
  }
  return st.width;
}

/**
 * A caixa do corpo (sem os filetes): a largura e a altura que o Rust põe na janela (`notchFit`), e as partes
 * de dentro. `heights`: o que se mediu do cartão, do gatilho, do aviso e do painel (null: ainda não).
 * @returns {{ width: number, height: number, body: number, inner: number, rowW: number, panelW: number,
 *   rowH: number, panelH: number, shadow: number }}
 */
export function boxOf({ layout, phase, barW, heights = {}, work, view = "full" }) {
  const ww = work?.width > 0 ? work.width : 1536;
  const wh = work?.height > 0 ? work.height : 816;
  const side = layout === "side";
  const maxW = side ? ww : Math.max(320, ww - 2 * EDGE - 2 * FILLET);
  // o painel: a altura útil menos a barra, a sombra e uma folga embaixo
  const maxPanel = Math.max(220, wh - (side ? SIDE_HEAD_H + 2 * FILLET + 24 : BAR_H + SHADOW + 24));
  // o cartão: até a altura útil menos 120 (no mínimo 300) — rola por dentro
  const maxRow = Math.max(300, wh - (side ? 2 * FILLET + SIDE_HEAD_H : BAR_H) - 120);
  const rowNatural = phase.row === "card" ? heights.card ?? GUESS.card : phase.row === "attn" ? heights.attn ?? GUESS.attn : phase.row === "toast" ? heights.toast ?? GUESS.toast : 0;
  const rowH = phase.row ? clamp(rowNatural, 1, maxRow) : 0;
  const panelH = phase.open ? clamp(heights.panel ?? GUESS.panel, 120, maxPanel) : 0;
  if (side) {
    if (phase.resting) return { width: TAB_REST.w, height: TAB_REST.h, body: TAB_REST.h, inner: TAB_REST.w, rowW: SIDE_W, panelW: SIDE_W, rowH: 0, panelH: 0, shadow: 0 };
    const body = Math.min(SIDE_HEAD_H + (phase.row ? rowH : panelH), wh - 2 * FILLET);
    return { width: Math.min(SIDE_W, maxW), height: body, body, inner: SIDE_W, rowW: SIDE_W, panelW: SIDE_W, rowH, panelH, shadow: 0 };
  }
  if (phase.resting) return { width: SYMBOL_REST.w, height: SYMBOL_REST.h, body: SYMBOL_REST.h, inner: SYMBOL_REST.w, rowW: CARD_MIN_W, panelW: OPEN_MIN_W, rowH: 0, panelH: 0, shadow: 0 };
  const bar = Math.max(barW ?? 400, 200);
  const rowMin = phase.row === "card" || phase.row === "attn" ? CARD_MIN_W : phase.row === "toast" ? TOAST_MIN_W : 0;
  const rowW = Math.min(Math.max(bar, rowMin || CARD_MIN_W), maxW);
  const panelW = Math.min(Math.max(bar, VIEW_MIN_W[view] ?? OPEN_MIN_W), maxW);
  const width = Math.min(phase.open ? panelW : phase.row ? Math.max(bar, rowMin) : bar, maxW);
  const body = BAR_H + (phase.row ? rowH : 0) + (phase.open ? panelH : 0);
  const shadow = phase.row || phase.open ? SHADOW : 0;
  return { width, height: Math.min(body + shadow, wh), body, inner: width, rowW, panelW, rowH, panelH, shadow };
}

/** O raio dos cantos de baixo: 18 recolhida, 20 com o cartão, 26 aberta, 16 no símbolo (o Electron). */
export function radiusOf(layout, phase) {
  if (phase.resting) return 16;
  if (phase.open) return layout === "side" ? 22 : 26;
  if (phase.row) return 20;
  return 18;
}

/**
 * A mola de cada fase (gpui `.spring`): abrir e descer passam um pouco do ponto e voltam (o
 * `cubic-bezier(0.2, 0.9, 0.22, 1.02)` do Electron em 0,46 s; o cartão em 0,42 s); fechar é seco e rápido
 * (0,28 s, sem passar do ponto). A mesma mola sempre (a troca de mola por transição recomeçaria do zero),
 * só a resposta e o amortecimento mudam — e a mola leva a velocidade quando o alvo muda no meio.
 */
export function springOf(growing, row) {
  if (!growing) return { response: 330, damping: 1 };
  return row ? { response: 420, damping: 0.8 } : { response: 460, damping: 0.78 };
}

// ── O nome da sessão na tela ──────────────────────────────────────────────────────────────────────
// O Electron dá o nome assim: o apelido seu → o nome da sessão (o título que o Claude Code dá pela primeira
// mensagem) → a pasta (snapshot.mjs; main.mjs, markSessions), e mostra a pasta e o branch ao lado, na mesma
// linha. Ele não mexe no título. O dono (09/12): o título que vem de uma RESPOSTA confunde — "a) Sim
// (recomendado) (Branch)". Então, só na tela (lib/ e o retrato ficam como o Electron os faz): sai o "(Branch)" /
// "(Branch 2)" que o Claude Code põe na conversa ramificada, e o título que é a resposta de um cartão ("a) …",
// "1) …", "… (recomendado)") dá lugar à pasta. O título inteiro fica na dica (`full`).
const BRANCH_MARK = /\s*\(Branch(?:\s+\d+)?\)\s*$/i;
const ANSWER_LIKE = /^\s*(?:\(?[a-z]\)|\d{1,2}\))\s|\((?:recomendad[oa]|recommended)\)/i;

/**
 * @param {{ name?: string, baseName?: string | null, dirName?: string } | null} s
 * @returns {{ title: string, full: string, nick: boolean, fromDir: boolean }} `fromDir`: o título já é a pasta
 *   (a linha não a repete ao lado)
 */
export function sessionTitle(s) {
  const full = String(s?.name ?? "");
  const dir = String(s?.dirName ?? "");
  // o apelido que você deu (engine.js guarda o nome de antes em baseName): vale como está
  if (s?.baseName) return { title: full, full: `${full} — ${s.baseName}`, nick: true, fromDir: false };
  const clean = full.replace(BRANCH_MARK, "").trim();
  if (!clean || ANSWER_LIKE.test(clean)) return { title: dir || clean || full, full, nick: false, fromDir: Boolean(dir) };
  return { title: clean, full, nick: false, fromDir: clean === dir };
}

/** A sessão pede você: uma pendência (pergunta, permissão…) ou o "esperando você" do Claude Code. */
export const asksYou = (s) => Boolean(s?.pending) || s?.state === "waiting";
const rankOf = (s) => (asksYou(s) ? 0 : s.state === "busy" ? 1 : 2);

/**
 * As sessões na ordem do Electron: quem pede você, quem trabalha, as paradas; entre iguais, a ordem do retrato
 * (estável: a lista não se embaralha a cada turno).
 */
export function orderSessions(list) {
  return (list ?? []).map((s, i) => ({ s, i })).sort((a, b) => rankOf(a.s) - rankOf(b.s) || a.i - b.i).map((x) => x.s);
}

/** O nome do agente da pendência, para os verbos do cabeçalho do cartão. */
export function verbOf(p) {
  if (!p) return "decision";
  if (p.kind === "permission") return "permission";
  if (p.kind === "plan") return "plan";
  if (p.kind === "reply") return p.error ? "error" : "asks";
  if (p.kind === "review") return "review";
  return "decision";
}
