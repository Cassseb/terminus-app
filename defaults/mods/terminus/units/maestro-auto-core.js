// Terminus · o miolo da parte `maestro-auto` (pacote S2): o assistente master — as funções que o Maestro faz por trás,
// todas desligadas de saída (o dono no Electron, 01/10: "só faça as coisas se programado e solicitado, não faça por
// conta própria"):
//   - Diagnóstico na hora: a sessão caiu por erro da API, pode ter travado ou entrou em loop → o fim da conversa vai ao
//     modelo, e o porquê volta no aviso e na linha da sessão (`s.diagnosis`, 2 h);
//   - Conflito entre sessões: duas editando o mesmo arquivo na última meia hora (sem modelo);
//   - Triagem da pergunta grande, Revisor antes do aval (o `git diff HEAD`) e Permissão explicada: a nota no cartão
//     (`s.pending.assist`), sozinha com a função ligada, ou quando você pede no cartão ("Maestro · …"), mesmo desligada;
//   - "ou peça outra coisa ao Maestro…" no cartão (o `cardAsk`): avulso, sem a conversa guardada;
//   - Loop de erro: o mesmo erro três vezes, ou o mesmo arquivo editado 6 vezes em 15 min (sem modelo; o diagnóstico,
//     se ligado, vem junto).
// Os tetos (`canRun`: 85% da janela de 5 h para o que roda sozinho, US$ 2 por dia para tudo) e a medição (`metrics`)
// são os do svc.maestro (G7), por onde toda chamada passa, na mesma fila de uma por vez.
//
// As regras são as do main.mjs do Terminus em Electron (915b00b), LITERAIS, em lib/assistant-main.js (o recopiador
// terminus-tests/electron-sync.mjs, travado no lib/SOURCES.json): diagnoseSession, checkConflicts, noteCard, cardAsk,
// assistOnPending, checkLoops, assistantTick e stuckOf, com os prompts dele. O que elas leem do processo principal do
// Electron vem do lib/assistant-host.js, que esta parte liga. Daqui, refeito com as mesmas condições (está dentro de
// funções grandes do main.mjs, que fazem outras coisas): o que dispara cada uma (o `announce`: a pendência nova, o
// erro da API, a sessão que pode ter travado), a nota no cartão e o diagnóstico na linha (o `rebuild`), e o pedido do
// cartão (o `ipcMain.handle('znotch:assistant')`, op 'card').
//
// Decisões D1 e D7: com o Terminus (Electron) aberto o novo fica em espelho, e aqui NADA roda — nenhuma chamada ao
// modelo, nenhum `git`, nenhuma leitura de transcript, nenhum aviso, nenhuma gravação: o `assistant` do host é null e
// as tarefas voltam antes de ler. No espelho só se mostra o que o Electron gravou: o livro das chamadas do
// assistant.json dele (que o svc.maestro já lê) e os avisos de conflito e loop do log dele (`run.log`, só lido).
//
// Sem `herdr` aqui (os testes rodam no Node); o units/maestro-auto.js liga as `deps`:
//   deps.exec(cmd, args, { timeout, cwd? }) → { code, stdout, stderr }   o `exec` do app (o git do Revisor)
//   deps.notify({ title, body, level, action? })  o aviso do app      deps.playSound(kind)   o som
//   deps.now?(), deps.log?(linha)
//
// O que esta parte expõe:
//   no retrato   snap.maestroAuto = { mode, owner, live, source ('own' | 'electron'), reason, history, notices,
//                working, version }. `history`: o mais novo primeiro, até 30 — as chamadas do livro (kind 'call': at,
//                fn, label, model, costUsd, ok) e os avisos (kind 'event': at, fn, title, body, sessionId, source).
//                E, só no dono com o Maestro ligado, em cada sessão: `s.pending.assist` (o que o Maestro disse da
//                pergunta: summary, suggestion, risks, explain, risk, asked, answer, working, failed) e `s.diagnosis`.
//   atenção      svc.attend('maestro-auto', …) os avisos (kind 'notice'), por 60 s
//   pedidos      'maestro.card'           { sessionId, ask? }  → { ok } | { error }   ("Maestro · …" e a caixa do cartão)
//                'maestro-auto.dismiss'   { id } | { all }     → { ok }
//                'maestro-auto.status'                         → o diagnóstico da parte
//   svc.maestroAuto = { view(), idle(), watch(ctx), tick(ctx), forget() }

import * as R from '../lib/assistant-main.js';
import * as H from '../lib/assistant-host.js';
import { FUNCTIONS } from '../lib/assistant.js';
import { entriesFromTail } from '../lib/pending.js';
import { SETTLE_MS } from '../lib/answer.js';
import { toastOf } from './notices-core.js';
import { T } from '../texts/maestro-screen.js';

/** O relógio do assistente (o `setInterval(assistantTick, 15_000)` do Electron): o conflito e o loop. */
export const TICK_MS = 15_000;
/** O `announce` do Electron roda a cada retrato; aqui, a cada tique do motor: a pergunta nova, o erro, a travada. */
export const WATCH_MS = 2000;
/** Quanto do fim de cada transcript se lê (o `readTailAsync` do Electron, o TAIL_BYTES do pending.mjs). */
export const TAIL_BYTES = 768 * 1024;
/** O fim do log do Electron que o espelho lê (os avisos de conflito e loop dele). */
export const LOG_TAIL_BYTES = 128 * 1024;
/** O diagnóstico fica na linha da sessão por tanto (o `rebuild` do Electron). */
export const DIAGNOSIS_MS = 2 * 3600e3;
/** Um aviso fica na fila do que pede você por tanto. */
export const NOTICE_KEEP_MS = 60_000;
/** Os avisos guardados (só na memória, como no Electron) e as linhas do histórico na aba. */
export const EVENTS_MAX = 50;
export const HISTORY_SHOWN = 30;
/** A tarefa que espera as chamadas e não terminou em tanto tempo sumiu (o `LOST_MS` do Maestro: 150 s + 30 s). */
const KEEPER_LOST_MS = 180_000;

const message = (e) => String(e?.message ?? e);
/** A pasta do projeto do Claude Code para a pasta da sessão (`C:\a\b` → `C--a-b`): o primeiro palpite do transcript. */
const projectSlug = (cwd) => String(cwd ?? '').replace(/[^A-Za-z0-9]/g, '-');
const KNOWN = new Set(FUNCTIONS.map((f) => f.id));

/** De que função é um aviso das funções copiadas (pelo título que o Electron dá). */
export function eventFn(title) {
  const s = String(title ?? '');
  if (/^Diagnóstico de /.test(s)) return 'diagnose';
  if (s === 'Duas sessões no mesmo arquivo') return 'conflict';
  if (/ pode estar em loop$/.test(s)) return 'loop';
  if (s === 'Lembrete') return 'remind';
  return null;
}

/**
 * Os avisos das funções sem modelo, lidos do log do Electron (o espelho): as linhas `<hora ISO> assistente: conflito ·
 * <corpo>` e `<hora ISO> assistente: loop · <nome> · <o quê>` que o checkConflicts e o checkLoops dele gravam.
 */
export function electronEvents(text) {
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z) assistente: (conflito|loop) · (.+)$/.exec(line);
    if (!m) continue;
    const at = Date.parse(m[1]);
    if (!Number.isFinite(at)) continue;
    if (m[2] === 'conflito') {
      out.push({ at, fn: 'conflict', title: 'Duas sessões no mesmo arquivo', body: m[3], sessionId: null, source: 'electron' });
      continue;
    }
    const i = m[3].indexOf(' · ');
    out.push({ at, fn: 'loop', title: `${i >= 0 ? m[3].slice(0, i) : m[3]} pode estar em loop`, body: i >= 0 ? m[3].slice(i + 3) : null, sessionId: null, source: 'electron' });
  }
  return out;
}

/** O histórico da aba: as chamadas do livro e os avisos, o mais novo primeiro. */
export function historyRows({ ledger = [], events = [], max = HISTORY_SHOWN } = {}) {
  const calls = (ledger ?? []).slice(-max * 2).map((c) => ({
    kind: 'call',
    at: Number(c?.at),
    fn: KNOWN.has(c?.fn) ? c.fn : String(c?.fn ?? ''),
    label: c?.label ?? null,
    model: c?.model ?? null,
    costUsd: Number(c?.costUsd) || 0,
    ok: c?.ok !== false,
  }));
  const evs = (events ?? []).map((e) => ({ kind: 'event', at: Number(e?.at), fn: e?.fn ?? null, title: String(e?.title ?? ''), body: e?.body ?? null, sessionId: e?.sessionId ?? null, source: e?.source ?? 'own' }));
  return [...calls, ...evs].filter((x) => Number.isFinite(x.at)).sort((a, b) => b.at - a.at).slice(0, max);
}

export function createMaestroAuto(svc, deps = {}) {
  const now = deps.now ?? (() => Date.now());
  const log = (line) => (deps.log ?? ((l) => svc.log?.(l)))(`maestro-auto: ${line}`);
  const io = () => svc.io ?? null;
  const join = (...p) => (svc.io?.join ? svc.io.join(...p) : p.join('/'));
  const maestro = () => svc.maestro ?? null;
  const owner = () => svc.mode?.mode === 'owner' && svc.mode?.writes === true;
  /** O dono, com o assistant.json do Maestro lido: só assim alguma função olha. */
  const ready = () => owner() && maestro()?.ready?.() === true;
  const enabled = () => ready() && maestro().config()?.enabled === true;
  const why = () => {
    if (ready()) return null;
    if (owner()) return T.auto.loading;
    return svc.mode?.mode === 'mirror' ? T.auto.mirror : svc.mode ? T.auto.parked : T.auto.loading;
  };

  /** os avisos das funções daqui (só no dono), o mais novo no fim */
  let events = [];
  /** os do log do Electron (espelho e parado), e o tamanho e a data do log lido */
  let foreign = { key: null, events: [] };
  /** os avisos na fila do que pede você */
  let notices = [];
  let seq = 0;
  /** as chaves das pendências do retrato anterior (o `pendingSeen` do Electron; null: ainda não olhou) */
  let pendingSeen = null;
  /** as travadas já diagnosticadas (sessão|desde) */
  const stuckAnnounced = new Set();
  /** sessionId → até quando a pergunta respondida não dispara (o `answeredBySession` do Electron) */
  const answered = new Map();
  /** sessionId → caminho do transcript */
  const files = new Map();
  /** as chamadas e os `git` em andamento (o que a tarefa espera) */
  const inflight = new Set();
  let keeper = null;
  let version = 0;
  let memo = { key: '', rows: [] };

  function changed() {
    version += 1;
    try {
      svc.tickNow?.();
    } catch {
      // sem serviço: o próximo retrato traz
    }
  }

  function track(p) {
    const q = Promise.resolve(p);
    inflight.add(q);
    q.catch(() => null).then(() => inflight.delete(q));
    return p;
  }

  /** Espera tudo o que as funções começaram (a continuação de um `git` pode começar uma chamada). */
  async function drain() {
    for (;;) {
      if (inflight.size) {
        await Promise.all([...inflight].map((p) => p.catch(() => null)));
        continue;
      }
      for (let i = 0; i < 6; i++) await null;
      if (!inflight.size) return;
    }
  }

  /**
   * O que as funções começaram corre numa tarefa da anfitriã (o `cx` dela), sem segurar quem disparou. A tarefa que
   * sumiu com a cópia que a fazia (fechou no meio) não segura a próxima para sempre: passado o prazo de uma chamada
   * (150 s, mais folga), outra pode nascer.
   */
  function keepAlive(ctx) {
    if (!inflight.size || (keeper && now() - keeper.since < KEEPER_LOST_MS)) return;
    const mine = { since: now(), done: null };
    keeper = mine;
    const go = async () => {
      try {
        await drain();
      } catch (e) {
        log(message(e));
      } finally {
        if (keeper === mine) keeper = null;
      }
    };
    if (typeof ctx?.cx?.spawn === 'function') ctx.cx.spawn(async () => go());
    else mine.done = go();
  }

  // ── o que as funções copiadas leem (o lib/assistant-host.js) ───────────────────────────────────
  /** O `createAssistant` do Electron, sobre o svc.maestro (a fila, os tetos e a medição do G7). */
  const adapter = {
    get config() {
      return maestro().config();
    },
    call: (o) => track(maestro().call(o)),
    // os lembretes são da parte `maestro` (units/maestro-core.js), com a mesma regra
    dueReminders: () => [],
  };

  function feedsNow() {
    try {
      return svc.engine?.feeds?.() ?? [];
    } catch {
      return [];
    }
  }
  /** O transcript da sessão, síncrono: o da statusline, ou o que esta parte já achou. */
  function fileFor(id) {
    const fromFeed = feedsNow().find((f) => f?.payload?.session_id === id)?.payload?.transcript_path;
    return fromFeed || files.get(id) || null;
  }
  /** A hora do arquivo mais novo de uma pasta (os subagentes), ou null. */
  async function newestIn(dir) {
    const list = (await io()?.listFiles?.(dir)) ?? [];
    let m = null;
    for (const f of list) if (Number.isFinite(f?.mtime) && (m == null || f.mtime > m)) m = f.mtime;
    return m;
  }

  const hooks = {
    events: (list) => onEvents(list),
    rebuild: () => changed(),
    log: (line) => log(line),
    runCmd: (cmd, args, o = {}) => {
      if (typeof deps.exec !== 'function') return Promise.resolve({ code: -1, stdout: '', stderr: 'sem o exec' });
      return track(deps.exec(cmd, args, { timeout: o.timeout ?? 8000, ...(o.cwd ? { cwd: o.cwd } : {}) }));
    },
    transcriptFor: (id) => fileFor(id),
    subagents: (dir) => newestIn(dir),
    now: () => now(),
  };

  /** Liga o host ao momento: fora do dono, o `assistant` e o `snapshot` ficam null (nada roda). */
  function bind(snap) {
    const on = ready();
    H.setHost({ ...hooks, assistant: on ? adapter : null, snapshot: on ? snap ?? null : null });
  }

  // ── os avisos ──────────────────────────────────────────────────────────────────────────────────
  const publish = () => {
    try {
      svc.attend?.('maestro-auto', notices);
    } catch {
      // sem a fila: o aviso do app já foi
    }
  };

  /** O `win.webContents.send('znotch:events', …)` das funções: o aviso do app, o som, a fila e o histórico. */
  function onEvents(list) {
    if (!owner() || !list.length) return;
    const t = now();
    for (const e of list) {
      events = [...events, { at: Number(e?.at) || t, fn: eventFn(e?.title), title: String(e?.title ?? ''), body: e?.body ?? null, sessionId: e?.sessionId ?? null, level: e?.level ?? 'info', source: 'own' }].slice(-EVENTS_MAX);
    }
    const made = toastOf(list.map((e) => T.auto.event(e)), svc.snap, { id: `maestro-auto-${t.toString(36)}-${++seq}`, at: t });
    if (made) {
      try {
        deps.notify?.(made.toast);
        deps.playSound?.(made.sound);
      } catch (e) {
        log(`o aviso: ${message(e)}`);
      }
      notices = [...notices, made.item];
      publish();
    }
    changed();
  }

  function pruneNotices(t) {
    const kept = notices.filter((n) => t - n.at < NOTICE_KEEP_MS);
    if (kept.length === notices.length) return;
    notices = kept;
    publish();
  }

  // ── os transcripts (o `refreshTranscript` do Electron, pelo que o app dá) ─────────────────────
  async function findFile(s) {
    const known = fileFor(s.id);
    if (known) return known;
    const x = io();
    const projects = x?.paths?.projects;
    if (!projects) return null;
    const found = async (f) => {
      try {
        return (await x.fileInfo(f)) ? f : null;
      } catch {
        return null;
      }
    };
    let file = s.cwd ? await found(join(projects, projectSlug(s.cwd), `${s.id}.jsonl`)) : null;
    if (!file && typeof x.listDir === 'function') {
      for (const slug of ((await x.listDir(projects)) ?? []).slice(0, 400)) {
        file = await found(join(projects, slug, `${s.id}.jsonl`));
        if (file) break;
      }
    }
    if (file) files.set(s.id, file);
    return file;
  }

  /** O fim do transcript da sessão, relido só quando muda (um por vez: o QuickJS corta a conta longa). */
  async function readTranscript(s) {
    const x = io();
    if (!x || !ready()) return null;
    try {
      const file = await findFile(s);
      if (!file) return null;
      const info = await x.fileInfo(file);
      if (!info) return null;
      const c = H.transcripts.get(file);
      if (c && c.size === info.size && c.mtimeMs === info.mtime) {
        c.readAt = now();
        return c;
      }
      const text = await x.readTail(file, TAIL_BYTES);
      if (text == null) return null;
      const t = { size: info.size, mtimeMs: info.mtime, entries: entriesFromTail(text), readAt: now() };
      H.transcripts.set(file, t);
      return t;
    } catch (e) {
      log(`o transcript de ${s.name}: ${message(e)}`);
      return null;
    }
  }

  /** O que sobrou de sessão que fechou. */
  function prune(snap) {
    const ids = new Set((snap?.sessions ?? []).map((s) => s.id));
    for (const id of [...files.keys()]) if (!ids.has(id)) files.delete(id);
    const keep = new Set([...ids].map((id) => fileFor(id)).filter(Boolean));
    for (const f of [...H.transcripts.keys()]) if (!keep.has(f)) H.transcripts.delete(f);
  }

  /** O `feedChanges` do Electron: quando o custo ou o contexto de cada sessão mudou (o stampFeeds do motor). */
  function fillFeedChanges() {
    const alive = new Set();
    for (const f of feedsNow()) {
      const id = f?.payload?.session_id;
      if (!id || !Number.isFinite(f.changedAt)) continue;
      alive.add(id);
      H.feedChanges.set(id, { at: f.changedAt });
    }
    for (const id of [...H.feedChanges.keys()]) if (!alive.has(id)) H.feedChanges.delete(id);
  }

  // ── o que dispara (o `announce` do main.mjs) ──────────────────────────────────────────────────
  /** A cada tique do motor: a pergunta nova (o cartão), o erro da API e a sessão que pode ter travado. */
  async function watch(ctx) {
    const t = now();
    pruneNotices(t);
    if (!ready()) {
      pendingSeen = null;
      return;
    }
    const snap = svc.snap;
    if (!snap) return;
    bind(snap);
    const fns = maestro().config()?.functions ?? {};
    for (const [id, until] of [...answered]) if (t > until) answered.delete(id);
    const sessions = snap.sessions ?? [];
    const diag = [];
    // a pendência nova vira o que cada função ligada faz com ela; o erro da API, o diagnóstico
    const seen = new Set();
    for (const s of sessions) {
      const p = s.pending;
      if (!p?.key) continue;
      seen.add(p.key);
      if (pendingSeen && !pendingSeen.has(p.key) && String(p.key).startsWith('err:')) {
        if (fns.diagnose?.on) diag.push([s, p.key, `parou por um erro da API: ${R.shortText(p.error?.text ?? '', 200)}`]);
      }
      if (pendingSeen && !pendingSeen.has(p.key) && !answered.has(s.id)) R.assistOnPending(s, p);
    }
    pendingSeen = seen;
    // a sessão que pode ter travado: um diagnóstico por vez que ela para (29/09)
    const stuckNow = new Set();
    if (fns.diagnose?.on) {
      fillFeedChanges();
      for (const s of sessions) {
        if (s.agent) continue;
        const st = R.stuckOf(s, t);
        if (!st) continue;
        const k = `${s.id}|${st.since}`;
        stuckNow.add(k);
        if (stuckAnnounced.has(k)) continue;
        stuckAnnounced.add(k);
        const min = Math.round((t - st.since) / 60_000);
        diag.push([s, `stuck|${k}`, `está trabalhando há ${min} min sem nenhum movimento`]);
      }
    }
    for (const k of [...stuckAnnounced]) if (!stuckNow.has(k)) stuckAnnounced.delete(k);
    for (const [s, key, reason] of diag) {
      await readTranscript(s);
      bind(svc.snap ?? snap);
      track(R.diagnoseSession(s, key, reason));
    }
    keepAlive(ctx);
  }

  /** A cada 15 s (o `assistantTick`): o conflito e o loop, com os transcripts lidos antes. No espelho, o log do Electron. */
  async function tick(ctx) {
    pruneNotices(now());
    if (!ready()) {
      await readForeign();
      return;
    }
    if (!enabled()) return;
    const snap = svc.snap;
    if (!snap) return;
    const fns = maestro().config()?.functions ?? {};
    for (const s of snap.sessions ?? []) {
      if (s.agent) continue;
      if (fns.conflict?.on || ((fns.loop?.on || fns.diagnose?.on) && s.state === 'busy')) await readTranscript(s);
    }
    prune(svc.snap ?? snap);
    fillFeedChanges();
    bind(svc.snap ?? snap);
    R.assistantTick(now());
    keepAlive(ctx);
  }

  /** O espelho: os avisos de conflito e loop que o Electron gravou no log dele (só lido, quando muda). */
  async function readForeign() {
    const x = io();
    const file = x?.paths?.log;
    if (!x || !file || !svc.mode || owner()) return;
    try {
      const info = await x.fileInfo(file);
      const key = info ? `${info.size}|${info.mtime}` : 'none';
      if (key === foreign.key) return;
      const text = info ? await x.readTail(file, LOG_TAIL_BYTES) : null;
      foreign = { key, events: electronEvents(text).slice(-EVENTS_MAX) };
      changed();
    } catch (e) {
      log(`o log do Electron: ${message(e)}`);
    }
  }

  // ── o cartão e a linha da sessão (o `rebuild` do main.mjs) ─────────────────────────────────────
  function decorate(snap, t) {
    for (const s of snap.sessions ?? []) {
      if (s.pending?.key && !String(s.pending.key).startsWith('err:') && !s.agent) {
        const n = R.cardNotes.get(s.pending.key);
        const working = [...R.cardWorking].some((k) => k.endsWith(`|${s.pending.key}`));
        s.pending = {
          ...s.pending,
          assist: { summary: n?.summary ?? null, suggestion: n?.suggestion ?? null, risks: n?.risks ?? null, explain: n?.explain ?? null, risk: n?.risk ?? null, asked: n?.asked ?? null, answer: n?.answer ?? null, working, failed: n?.failed ?? null },
        };
      }
      const dg = R.diagnoses.get(s.id);
      s.diagnosis = dg && t - dg.at < DIAGNOSIS_MS ? { text: dg.text, at: dg.at } : null;
    }
  }

  // ── o pedido do cartão (o `znotch:assistant` 'card' do Electron) ───────────────────────────────
  async function cardOp(p, ctx) {
    if (!ready()) return { error: why() };
    const snap = svc.snap;
    bind(snap);
    const s = (snap?.sessions ?? []).find((x) => x.id === p?.sessionId);
    if (!s?.pending?.key) return { error: T.auto.gone };
    // a caixa: o que você escreveu, avulso, com o texto da sessão
    if (typeof p.ask === 'string' && p.ask.trim()) {
      track(R.cardAsk(s, s.pending, p.ask.trim()));
      keepAlive(ctx);
      return { ok: true };
    }
    // o botão: a função que cabe na pergunta, mesmo desligada (desligada quer dizer "não sozinho")
    R.cardNotes.delete(s.pending.key);
    R.assistOnPending(s, s.pending, true);
    keepAlive(ctx);
    return { ok: true };
  }

  // ── o retrato ──────────────────────────────────────────────────────────────────────────────────
  function view() {
    const mine = ready();
    const ledger = maestro()?.ledger?.() ?? [];
    const evs = mine ? events : owner() ? [] : foreign.events;
    const last = ledger.length ? ledger[ledger.length - 1] : null;
    const key = `${mine}|${ledger.length}|${last?.at ?? 0}|${evs.length}|${evs.length ? evs[evs.length - 1].at : 0}`;
    if (memo.key !== key) memo = { key, rows: historyRows({ ledger, events: evs }) };
    return {
      mode: svc.mode?.mode ?? 'loading',
      owner: owner(),
      live: enabled(),
      source: mine ? 'own' : 'electron',
      reason: why(),
      history: memo.rows,
      notices: notices.length,
      working: R.cardWorking.size + R.diagnosing.size,
      version,
    };
  }

  /** Esquece o que foi lido e anotado (o modo mudou, as pastas mudaram). */
  function forget() {
    R.cardNotes.clear();
    R.cardWorking.clear();
    R.diagnoses.clear();
    R.diagnosing.clear();
    R.conflictsAnnounced.clear();
    R.loopsAnnounced.clear();
    H.transcripts.clear();
    H.feedChanges.clear();
    H.subagentMoves.clear();
    files.clear();
    stuckAnnounced.clear();
    answered.clear();
    pendingSeen = null;
    events = [];
    foreign = { key: null, events: [] };
    if (notices.length) {
      notices = [];
      publish();
    }
    bind(null);
    changed();
  }

  // ── a ligação ──────────────────────────────────────────────────────────────────────────────────
  // as memórias das funções copiadas são do módulo (como no main.mjs): um serviço novo começa do zero
  forget();
  svc.on?.('snapshot', (snap) => {
    try {
      if (!snap || typeof snap !== 'object') return;
      if (enabled()) decorate(snap, now());
      snap.maestroAuto = view();
    } catch (e) {
      log(`o retrato: ${message(e)}`);
    }
  });
  svc.on?.('answered', (e) => {
    if (e?.sessionId) answered.set(e.sessionId, now() + SETTLE_MS);
  });
  // outro modo ou outras pastas: o que se leu e anotou era de lá
  svc.on?.('engine', () => forget());
  svc.on?.('mode', () => {
    if (!owner()) forget();
  });

  svc.handle?.('maestro.card', (p, ctx) => cardOp(p, ctx));
  svc.handle?.('maestro-auto.dismiss', (p) => {
    const before = notices.length;
    notices = p?.all ? [] : notices.filter((n) => n.id !== p?.id);
    if (notices.length !== before) publish();
    return { ok: true };
  });
  svc.handle?.('maestro-auto.status', () => ({
    mode: svc.mode?.mode ?? 'loading',
    owner: owner(),
    ready: ready(),
    enabled: enabled(),
    reason: why(),
    notes: R.cardNotes.size,
    working: R.cardWorking.size,
    diagnoses: R.diagnoses.size,
    transcripts: H.transcripts.size,
    events: events.length,
    foreign: foreign.events.length,
    inflight: inflight.size,
  }));
  svc.every?.(WATCH_MS, (ctx) => watch(ctx), 'maestro-auto: a pergunta nova, o erro e a travada');
  svc.every?.(TICK_MS, (ctx) => tick(ctx), 'maestro-auto: o conflito e o loop');

  const api = {
    view,
    watch,
    tick,
    forget,
    card: (p, ctx = null) => cardOp(p, ctx),
    /** Espera o que está em andamento (as chamadas, os `git`, a fila do Maestro): os testes. */
    idle: async () => {
      for (let i = 0; i < 20; i++) {
        await drain();
        if (keeper?.done) await keeper.done;
        await maestro()?.idle?.();
        if (!inflight.size) return;
      }
    },
  };
  svc.maestroAuto = api;
  return api;
}
