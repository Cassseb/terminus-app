// Terminus: o motor do painel de sessões e limites. Lê o que o Terminus em
// Electron lê — os feeds da statusline, o registro ~/.claude/sessions, o fim
// dos transcripts e o state.json dele (a consulta de uso, o histórico dos
// limites, as fases por conta, os apelidos) — e monta o mesmo retrato com o
// mesmo código (./lib, trazido dele). Só lê: nada aqui grava em arquivo de
// outro programa.
//
// `io` é quem lê (io.js no app; um leitor de disco do Node nos testes):
//   paths { feeds, assistant, sessions, projects, claudeJson, claudeSettings, electronState, ledger }
//   join(...parts), readText(path), readTail(path, bytes), fileInfo(path),
//   listFiles(dir), listDir(dir), processes(pids), fetchJson(url), windows
//   term?: { terminalOf(session), screen(address) } — a aba de cada sessão no Terminus (term.js)
//   typed?: { keys(sessionId) } — o que o Terminus digitou em cada sessão (executor.js): vira interrupção,
//     não a sua resposta (o withoutNotchTyped do Electron). Sem ele, só vale a marca NOTCH_MARK.
//
// S4: as sessões do Codex, do OpenCode e do Antigravity chegam prontas pela parte `agents` (`setExtra`), como o
// `extraSessions` do Electron; o retrato ganha `agentAccounts` (os limites deles) e `codexStatus`.
//
// S8 (só no dono): a parte `usage` faz a consulta de uso, o histórico dos limites e as fases por conta, e os dá ao
// motor da memória dela (`setOwnState`), como o `rebuild` do Electron usa os dele — sem esperar a volta pelo
// state.json (os apelidos continuam vindo do arquivo). A parte `ledger` grava o ledger.json (`ownLedger`): aí a
// hora do arquivo é a nossa e não diz mais que o Electron está aberto; só um gravador de fora (`foreignWrite`) diz.
// A parte `usage` lê daqui os feeds (`feeds`, para o "a statusline está fresca") e a conta (`account`).

import { buildSnapshot, stampFeeds, windowsFromStatusline } from './lib/snapshot.js';
import { BUCKET_MS } from './lib/share.js';
import { WINDOW_MS } from './lib/pace.js';
import { registryFrom, pidReused } from './lib/local.js';
import { describeStatus } from './lib/anthropic.js';
import { detectPending, entriesFromTail, markTyped } from './lib/pending.js';
import { parseScreen } from './lib/screen.js';
import { mergePending, afterAnswer } from './lib/answer.js';
import { sha256 } from './lib/sha256.js';
// S2: o "pode ter travado" (o `stuckOf` do main.mjs do Electron, literal) e os transcripts que as funções do assistente
// master leem (o host delas): ver "S2" no fim do createStore
import { stuckOf } from './lib/assistant-main.js';
import { setHost as setAssistantHost } from './lib/assistant-host.js';

/** Quanto do fim do transcript se lê para a pendência (o mesmo do Electron). */
const TAIL_BYTES = 768 * 1024;
/** Se o modo não aparece no fim, uma leitura maior, uma vez. */
const MODE_BACK_BYTES = 8 << 20;
/** "Esperando você" só depois de 3 s seguidos (o Claude Code pisca o estado). */
const WAIT_CONFIRM_MS = 3000;
const ACCOUNT_EVERY_MS = 10_000;
const ELECTRON_EVERY_MS = 2000;
/** O livro-razão do Electron (o custo de cada sessão em fatias de 5 min): ele o grava a cada 15 s. */
const LEDGER_EVERY_MS = 15_000;
/** O Electron está aberto se gravou o livro-razão há menos disto (ele grava a cada 15 s). */
const ELECTRON_ALIVE_MS = 60_000;
const DEFAULT_MODE_EVERY_MS = 5 * 60_000;
/** status.claude.com: a cada 30 s; vale 2 min no normal, 55 s com incidente, nunca mais de 30 min. */
const STATUS_EVERY_MS = 30_000;
const STATUS_MAX_AGE_MS = 30 * 60_000;
const STATUS_URL = 'https://status.claude.com/api/v2/summary.json';
const MODE_MARK = '"type":"permission-mode","permissionMode":"';
const MODE_WORD = /^([A-Za-z]+)"/;

/**
 * O último modo de permissão do texto (a última linha `"type":"permission-mode","permissionMode":"<modo>"`). Procura de
 * trás para frente com `lastIndexOf`, a busca nativa: o mesmo resultado da regex global de antes, sem passar um laço de
 * regex por cada posição. No QuickJS do app, a regex global nos 8 MB de um transcript sem o modo passava dos 500 ms que
 * o app dá a uma tarefa: o tique era interrompido ("interrupted" no log) antes de guardar o que leu, o seguinte refazia
 * a mesma leitura, e o retrato não chegava nunca (o painel ficava em "Lendo as sessões…", os limites vazios).
 * @param {string} text
 */
export function lastMode(text) {
  if (typeof text !== 'string') return null;
  let at = text.length;
  while (at > 0) {
    const i = text.lastIndexOf(MODE_MARK, at - 1);
    if (i < 0) return null;
    const m = MODE_WORD.exec(text.slice(i + MODE_MARK.length, i + MODE_MARK.length + 40));
    if (m) return m[1];
    at = i;
  }
  return null;
}

const parse = (text) => {
  if (typeof text !== 'string') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const normPath = (p) => String(p ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
/** A pendência que some sem a sessão trabalhar fica até 2 s (o Electron: "a pendência piscou"). */
const MISSING_HOLD_MS = 2000;

// ── A trava do tique ─────────────────────────────────────────────────────────────────────────────
// lib/share.js (trazido do Electron, sem mudar) reparte cada limite pelas sessões varrendo o livro-razão
// INTEIRO — umas 300 sessões e 1.700 fatias de 5 min nos 8 dias que o Electron guarda — uma vez por
// janela e de novo a cada subida do limite no histórico (externalUse → localCostBetween). No V8 do
// Electron são ~18 ms; no QuickJS do app passava dos 500 ms que o app dá a uma tarefa: o tique era
// interrompido em share.js e o retrato ficava parado 30 s (até o serviço desistir dele). Sem mexer em
// lib/, o motor (1) lê do ledger.json só a parte `buckets` (ledgerBuckets); (2) entrega ao buildSnapshot
// o livro-razão enxuto (compactLedger), refeito só quando ele, as sessões abertas ou os cortes mudam; e
// (3) guarda a fatia de cada sessão, recalculada só quando o que ela usa muda (o tique, abaixo).

/** As sessões que não estão abertas, somadas numa só: a fatia delas nunca aparece, só entra no total. */
export const LEDGER_REST_ID = '\u0000outras';
const LEDGER_KEY = '"buckets":';

/**
 * Do ledger.json, só os `buckets`. O Electron grava `{ v, files, buckets }` (ledger.mjs, toJSON), e os
 * `files` (até onde cada transcript foi lido) são ~90% do arquivo: o fim dele, depois do último
 * `"buckets":`, é o objeto todo. Essa sequência não aparece dentro de um texto JSON (lá a aspa vem com
 * `\`), e um `buckets` que não seja a última chave de cima deixa chaves sobrando: o JSON.parse falha, e
 * aí vale o arquivo inteiro, como antes.
 * @param {string | null} text
 */
export function ledgerBuckets(text) {
  if (typeof text !== 'string') return null;
  const i = text.lastIndexOf(LEDGER_KEY);
  const j = text.lastIndexOf('}');
  if (i > 0 && j > i) {
    try {
      const b = JSON.parse(text.slice(i + LEDGER_KEY.length, j));
      if (b && typeof b === 'object' && !Array.isArray(b)) return b;
    } catch {
      // a forma não é a de sempre: o arquivo inteiro
    }
  }
  const b = parse(text)?.buckets;
  return b && typeof b === 'object' ? b : null;
}

const finite = (x) => typeof x === 'number' && Number.isFinite(x);
const asc = (a, b) => a - b;

/**
 * Os instantes com que lib/share.js compara a hora `t` de cada fatia: `t < x` (o reset de cada janela; o
 * fim de cada intervalo entre duas leituras do histórico, o `to` do localCostBetween) e
 * `t + BUCKET_MS > x` (o começo de cada janela, reset − duração; o começo de cada intervalo, o `from`).
 * Um superconjunto: toda janela que algum feed ou a consulta de uso traz (o buildSnapshot escolhe uma
 * delas, com o reset dela), com as duas durações, e toda leitura de todo histórico. null: um instante que
 * não é número (aí não se enxuga nada).
 * @param {{ feeds: any[], oauth?: any, history?: Record<string, { samples?: Array<[number, number]> }> | null }} input
 * @returns {{ before: number[], after: number[] } | null}
 */
export function ledgerCuts({ feeds, oauth = null, history = null }) {
  const before = new Set();
  const after = new Set();
  let ok = true;
  const window = (resetsAt) => {
    if (resetsAt == null) return;
    if (!finite(resetsAt)) {
      ok = false;
      return;
    }
    before.add(resetsAt);
    after.add(resetsAt - WINDOW_MS.five_hour);
    after.add(resetsAt - WINDOW_MS.seven_day);
  };
  for (const f of feeds ?? []) for (const w of windowsFromStatusline(f?.payload?.rate_limits)) window(w.resetsAt);
  for (const w of Array.isArray(oauth?.windows) ? oauth.windows : []) window(w?.resetsAt);
  for (const h of Object.values(history ?? {})) {
    if (!Array.isArray(h?.samples)) continue;
    for (const s of h.samples) {
      if (!finite(s?.[0])) {
        ok = false;
        continue;
      }
      before.add(s[0]);
      after.add(s[0]);
    }
  }
  return ok ? { before: [...before].sort(asc), after: [...after].sort(asc) } : null;
}

/**
 * O livro-razão enxuto, com a MESMA fatia para cada sessão de `keep` (a menos do arredondamento da soma):
 * - as sessões fora de `keep` viram uma só (LEDGER_REST_ID): o buildSnapshot só mostra a fatia das
 *   sessões abertas, e o total e o "alguma sessão daqui gastou?" do localCostBetween são somas de todas;
 * - as fatias de uma sessão que nenhum corte separa (dão o mesmo resultado em toda comparação de
 *   share.js: as contagens abaixo são as mesmas contas, `t < x` e `t + BUCKET_MS > x`) viram uma só,
 *   na hora da primeira delas, com a soma dos custos. Custo zero ou positivo: a soma é > 0 quando alguma
 *   parcela é, como lá.
 * null quando não dá para garantir isso (um custo negativo ou que não é número): vale o inteiro.
 * @param {Record<string, Record<string, number>>} buckets
 * @param {Set<string>} keep
 * @param {{ before: number[], after: number[] }} cuts
 */
export function compactLedger(buckets, keep, cuts) {
  if (!buckets || typeof buckets !== 'object' || !cuts) return null;
  const { before, after } = cuts;
  const nb = before.length;
  const na = after.length;
  /** destino → Map(classe → [chave, hora, soma]) */
  const classes = new Map();
  for (const sid of Object.keys(buckets)) {
    const b = buckets[sid];
    if (!b || typeof b !== 'object') return null;
    const target = keep.has(sid) ? sid : LEDGER_REST_ID;
    let m = classes.get(target);
    if (!m) classes.set(target, (m = new Map()));
    for (const k of Object.keys(b)) {
      const v = b[k];
      if (typeof v !== 'number' || !(v >= 0) || v === Infinity) return null;
      const t = Number(k);
      // uma hora que não é número não passa em comparação nenhuma: lá também não conta
      if (Number.isNaN(t)) continue;
      // quantos `x` não têm t < x (os de antes vêm primeiro)
      let lo = 0;
      let hi = nb;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (t < before[mid]) hi = mid;
        else lo = mid + 1;
      }
      const notBefore = lo;
      // quantos `x` têm t + BUCKET_MS > x
      lo = 0;
      hi = na;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (t + BUCKET_MS > after[mid]) lo = mid + 1;
        else hi = mid;
      }
      const id = notBefore * (na + 1) + lo;
      const c = m.get(id);
      if (!c) m.set(id, [k, t, v]);
      else {
        c[2] += v;
        if (t < c[1]) {
          c[0] = k;
          c[1] = t;
        }
      }
    }
  }
  const out = {};
  for (const [target, m] of classes) {
    const o = {};
    for (const [k, , v] of m.values()) o[k] = v;
    out[target] = o;
  }
  return out;
}

/** O que a fatia de cada sessão usa, além do livro-razão e do histórico: as janelas e quem está em cada conta. */
function shareKey(snap) {
  const ws = (list) => (list ?? []).map((w) => `${w.id}:${w.used}:${w.resetsAt}:${w.rolled}`).join(',');
  const others = (snap.limits?.others ?? []).map((o) => `${o.sessionIds.join('+')}=${ws(o.windows)}`).join(';');
  const ids = (snap.sessions ?? []).filter((s) => !s.agent).map((s) => s.id).join('+');
  return `${ws(snap.limits?.windows)}|${others}|${ids}`;
}

export function createStore(io) {
  /** nome do arquivo de feed → { size, mtime, feed } */
  const feedFiles = new Map();
  /** a assinatura de cada feed e quando mudou (stampFeeds) */
  const feedChanges = new Map();
  /** nome do arquivo do registro → { size, mtime, entry } */
  const registryFiles = new Map();
  const waitingSeen = new Map();
  /** sessionId → caminho do transcript */
  const transcripts = new Map();
  /** caminho → { size, mtime, entries, mode } */
  const tails = new Map();
  /** sessionId → a pendência pelo transcript */
  const pendingBy = new Map();
  /** sessionId → a pendência que o cartão mostra (transcript + tela, depois da resposta) */
  let shownBy = new Map();
  /** sessionId → desde quando a pendência sumiu sem a sessão trabalhar */
  const missingSince = new Map();
  /** sessionId → { keys, until, typing }: a pergunta respondida (afterAnswer) */
  const answeredBy = new Map();
  /** sessionId → { pid, cwd } da sessão viva, para achar a aba dela */
  const sessionInfo = new Map();
  const stateBy = new Map();
  const modeBy = new Map();
  let electron = { at: -Infinity, mtime: null, state: null };
  let ledger = { at: -Infinity, mtime: null, value: null };
  /** Quando o Electron gravou o livro-razão pela última vez (o arquivo, lido ou não). */
  let ledgerWrittenAt = null;
  let account = { at: -Infinity, mtime: null, id: null, name: null };
  let defaultMode = { at: -Infinity, value: null };
  let status = { askedAt: -Infinity, checkedAt: 0, value: null };
  let previousFocusId = null;
  /**
   * S4: as sessões do Codex, do OpenCode e do Antigravity e os limites das contas deles, prontos (a parte `agents`,
   * units/agents-core.js, liga com `setExtra`): `(now) → { sessions, accounts, codexStatus }`, síncrono, do que ela
   * já leu. Sem ela, só o Claude Code, como antes.
   */
  let extra = null;
  const extraNow = (now) => {
    if (!extra) return null;
    try {
      return extra(now);
    } catch {
      return null;
    }
  };
  /**
   * S8: no dono, o estado próprio da parte `usage` (units/usage-core.js): `() → { oauth, accountPhases, limitHistory }`,
   * da memória dela. Sem ele (o espelho), tudo do state.json, como antes.
   */
  let own = null;
  const ownNow = () => {
    if (!own) return null;
    try {
      return own() ?? null;
    } catch {
      return null;
    }
  };
  /** S8: o ledger.json é nosso (a parte `ledger` o grava); `foreignAt`: quando outro programa gravou num arquivo nosso. */
  let ledgerOwned = false;
  let foreignAt = null;
  /** Os feeds do último tique (a parte `usage` vê se a statusline de uma sessão trabalhando está fresca). */
  let lastFeeds = [];

  async function readFeeds() {
    const list = (await io.listFiles(io.paths.feeds)) ?? [];
    const names = new Set();
    for (const f of list) {
      if (!f.name.endsWith('.json')) continue;
      names.add(f.name);
      const had = feedFiles.get(f.name);
      if (had && had.size === f.size && had.mtime === f.mtime) continue;
      const o = parse(await io.readText(io.join(io.paths.feeds, f.name)));
      const ok = o && typeof o.receivedAt === 'number' && o.payload?.session_id;
      feedFiles.set(f.name, { size: f.size, mtime: f.mtime, feed: ok ? o : null });
    }
    for (const name of [...feedFiles.keys()]) if (!names.has(name)) feedFiles.delete(name);
    return [...feedFiles.values()].map((x) => x.feed).filter(Boolean);
  }

  async function readRegistry() {
    const list = (await io.listFiles(io.paths.sessions)) ?? [];
    const names = new Set();
    for (const f of list) {
      if (!f.name.endsWith('.json')) continue;
      names.add(f.name);
      const had = registryFiles.get(f.name);
      if (had && had.size === f.size && had.mtime === f.mtime) continue;
      const o = parse(await io.readText(io.join(io.paths.sessions, f.name)));
      const ok = o && typeof o.pid === 'number' && o.sessionId;
      registryFiles.set(f.name, { size: f.size, mtime: f.mtime, entry: ok ? o : null });
    }
    for (const name of [...registryFiles.keys()]) if (!names.has(name)) registryFiles.delete(name);
    return [...registryFiles.values()].map((x) => x.entry).filter(Boolean);
  }

  /** Quem está vivo, e se o pid não virou outro programa (no Windows, pela hora em que nasceu). */
  async function sessionsOf(raw, now) {
    const procs = raw.length ? (await io.processes(raw.map((o) => o.pid))) ?? {} : {};
    const assistant = normPath(io.paths.assistant);
    const live = new Set();
    const out = registryFrom(raw, (pid, o) => {
      const p = procs[String(pid)];
      if (!p?.alive) return false;
      return !pidReused(o, p.start != null || io.windows ? { start: p.start } : {});
    })
      .filter((r) => normPath(r.cwd) !== assistant)
      .map((r) => {
        if (r.status !== 'waiting') return r;
        live.add(r.sessionId);
        if (!waitingSeen.has(r.sessionId)) waitingSeen.set(r.sessionId, now);
        const since = Math.min(waitingSeen.get(r.sessionId), r.statusUpdatedAt || now);
        return now - since >= WAIT_CONFIRM_MS ? r : { ...r, status: 'busy', waitingFor: undefined };
      });
    for (const id of [...waitingSeen.keys()]) if (!live.has(id)) waitingSeen.delete(id);
    return out;
  }

  async function transcriptFor(sessionId, feeds) {
    const fromFeed = feeds.find((f) => f.payload?.session_id === sessionId)?.payload?.transcript_path;
    if (fromFeed) return fromFeed;
    if (transcripts.has(sessionId)) return transcripts.get(sessionId);
    for (const slug of (await io.listDir(io.paths.projects)) ?? []) {
      const file = io.join(io.paths.projects, slug, `${sessionId}.jsonl`);
      if (await io.fileInfo(file)) {
        transcripts.set(sessionId, file);
        return file;
      }
    }
    return null;
  }

  /** O que o Terminus digitou (por um gatilho, um grupo, o correio) não é você respondendo: markTyped, como no Electron. */
  const withoutNotchTyped = (entries, sessionId) => markTyped(entries, io.typed?.keys(sessionId) ?? new Set());

  /** A pendência e o modo de cada sessão viva, relidos só quando o transcript ou o estado mudam. */
  async function refreshTranscripts(sessions, feeds) {
    const seen = new Set();
    for (const r of sessions) {
      if (!r.alive || !r.sessionId) continue;
      seen.add(r.sessionId);
      const state = r.status === 'busy' || r.status === 'waiting' ? r.status : 'idle';
      const file = await transcriptFor(r.sessionId, feeds);
      if (!file) continue;
      const info = await io.fileInfo(file);
      if (!info) continue;
      let t = tails.get(file);
      if (!t || t.size !== info.size || t.mtime !== info.mtime) {
        const text = (await io.readTail(file, TAIL_BYTES)) ?? '';
        const first = !t;
        t = { size: info.size, mtime: info.mtime, entries: entriesFromTail(text), mode: lastMode(text) ?? t?.mode ?? null };
        // guardado antes da leitura grande: se ela for interrompida, o tique seguinte não a refaz (nem trava nela)
        tails.set(file, t);
        stateBy.delete(r.sessionId);
        if (!t.mode && first) t.mode = lastMode((await io.readTail(file, MODE_BACK_BYTES)) ?? '');
      }
      if (t.mode) modeBy.set(r.sessionId, t.mode);
      if (stateBy.get(r.sessionId) !== state) {
        stateBy.set(r.sessionId, state);
        const pending = detectPending(withoutNotchTyped(t.entries, r.sessionId), state);
        if (pending) pendingBy.set(r.sessionId, pending);
        else pendingBy.delete(r.sessionId);
      }
    }
    for (const map of [pendingBy, stateBy, modeBy]) for (const id of [...map.keys()]) if (!seen.has(id)) map.delete(id);
    for (const file of [...tails.keys()]) if (![...transcripts.values()].includes(file) && !feeds.some((f) => f.payload?.transcript_path === file)) tails.delete(file);
  }

  /** O state.json do Terminus em Electron: a consulta de uso, o histórico, as fases por conta e os apelidos. */
  async function readElectron(now) {
    if (now - electron.at < ELECTRON_EVERY_MS) return electron.state;
    electron.at = now;
    const info = await io.fileInfo(io.paths.electronState);
    if (!info) return (electron.state = null);
    if (info.mtime !== electron.mtime) {
      const state = parse(await io.readText(io.paths.electronState));
      if (state) electron = { at: now, mtime: info.mtime, state };
    }
    return electron.state;
  }

  /** O livro-razão do Electron (ledger.json): a fatia de cada sessão em cada limite. */
  async function readLedger(now) {
    if (!io.paths.ledger || now - ledger.at < LEDGER_EVERY_MS) return ledger.value;
    ledger.at = now;
    const info = await io.fileInfo(io.paths.ledger);
    if (!info) return (ledger.value = null);
    ledgerWrittenAt = info.mtime;
    if (info.mtime !== ledger.mtime) {
      const buckets = ledgerBuckets(await io.readText(io.paths.ledger));
      if (buckets) ledger = { at: now, mtime: info.mtime, value: { buckets, ready: true } };
    }
    return ledger.value;
  }

  /** O livro-razão enxuto da última vez, e para o quê (o livro-razão, as sessões abertas, os cortes). */
  let compact = { source: null, keep: '', cuts: null, value: null };
  /** As fatias da última conta: sessão → { five_hour, seven_day }, e o que as decidiu. */
  let shares = { book: null, history: null, key: '', bySession: null };

  const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  /** O livro-razão enxuto para este tique (refeito só quando algo que o muda mudou); sem enxugar, o inteiro. */
  function compactFor(book, sessions, input) {
    if (!book?.ready) return book;
    const ids = [...new Set(sessions.filter((r) => r.alive && r.sessionId).map((r) => r.sessionId))].sort();
    const keep = ids.join('\n');
    const cuts = ledgerCuts(input);
    if (!cuts) return book;
    const same = compact.source === book && compact.keep === keep && compact.cuts && sameList(compact.cuts.before, cuts.before) && sameList(compact.cuts.after, cuts.after);
    if (!same) {
      const buckets = compactLedger(book.buckets, new Set(ids), cuts);
      compact = { source: book, keep, cuts, value: buckets ? { buckets, ready: true } : book };
    }
    return compact.value;
  }

  /**
   * O retrato, com a fatia de cada sessão pelo buildSnapshot (lib/, sem mudar) sobre o livro-razão enxuto,
   * e só quando o que ela usa mudou: senão, o retrato sem o livro-razão (barato) e as fatias de antes.
   */
  function snapshotWithShares(input, sessions) {
    const book = compactFor(input.ledger, sessions, input);
    if (!book?.ready) return buildSnapshot({ ...input, ledger: book ?? null });
    const bare = buildSnapshot({ ...input, ledger: null });
    const key = shareKey(bare);
    if (shares.book === book && shares.history === input.history && shares.key === key && shares.bySession) {
      for (const s of bare.sessions) if (!s.agent) s.share = shares.bySession.has(s.id) ? { ...shares.bySession.get(s.id) } : null;
      return bare;
    }
    const snap = buildSnapshot({ ...input, ledger: book });
    const bySession = new Map();
    for (const s of snap.sessions) if (!s.agent && s.share) bySession.set(s.id, { ...s.share });
    shares = { book, history: input.history, key, bySession };
    return snap;
  }

  /** A conta logada (~/.claude.json): o id como o Electron calcula, e o nome (nunca o e-mail). */
  async function readAccount(now) {
    if (now - account.at < ACCOUNT_EVERY_MS) return account;
    account.at = now;
    const info = await io.fileInfo(io.paths.claudeJson);
    if (!info || info.mtime === account.mtime) return account;
    const a = parse(await io.readText(io.paths.claudeJson))?.oauthAccount;
    const key = a?.accountUuid || a?.emailAddress || null;
    account = { at: now, mtime: info.mtime, id: key ? sha256(key).slice(0, 16) : null, name: a?.displayName || a?.fullName || null };
    return account;
  }

  async function readDefaultMode(now) {
    if (now - defaultMode.at < DEFAULT_MODE_EVERY_MS) return defaultMode.value;
    const m = parse(await io.readText(io.paths.claudeSettings))?.permissions?.defaultMode;
    defaultMode = { at: now, value: typeof m === 'string' ? m : null };
    return defaultMode.value;
  }

  /** O status do Claude: pedido em segundo plano, sem segurar o retrato. */
  function refreshStatus(now) {
    if (now - status.askedAt < STATUS_EVERY_MS) return;
    status.askedAt = now;
    Promise.resolve()
      .then(() => io.fetchJson(STATUS_URL))
      .then((summary) => {
        if (summary) status = { ...status, checkedAt: Date.now(), value: describeStatus(summary) };
      })
      .catch(() => {});
  }

  /**
   * O que o cartão mostra: a pendência do transcript e, esperando você, a da tela da aba (que diz
   * o que está sendo perguntado AGORA) — a mesma conta do Electron (main.mjs, rebuild).
   */
  async function refreshShown(sessions, now) {
    const where = {};
    const next = new Map();
    sessionInfo.clear();
    for (const r of sessions) {
      if (!r.alive || !r.sessionId) continue;
      const id = r.sessionId;
      sessionInfo.set(id, { pid: r.pid, cwd: r.cwd });
      const address = io.term ? io.term.terminalOf(r) : null;
      where[id] = { terminal: address, canAnswer: Boolean(address) };
      const state = r.status === 'busy' || r.status === 'waiting' ? r.status : 'idle';
      let result = pendingBy.get(id) ?? null;
      if (state === 'busy' && !result?.held) result = null;
      const wantsScreen = state !== 'busy' && (state === 'waiting' || result?.kind === 'reply');
      let onScreen = null;
      if (wantsScreen && address) {
        const lines = await io.term.screen(address);
        onScreen = Array.isArray(lines) ? parseScreen(lines) : null;
        if (onScreen) result = mergePending(onScreen, result);
      }
      const answered = answeredBy.get(id) ?? null;
      if (answered && !answered.typing && now >= answered.until) answeredBy.delete(id);
      else if (answered) result = afterAnswer({ previous: shownBy.get(id) ?? null, result, onScreen, answered, now });
      if (result) {
        missingSince.delete(id);
        next.set(id, { ...result, waitingFor: r.waitingFor ?? null });
      } else {
        const prev = shownBy.get(id);
        const since = missingSince.get(id) ?? now;
        if (prev && state !== 'busy' && !answered && now - since < MISSING_HOLD_MS) {
          missingSince.set(id, since);
          next.set(id, prev);
        } else missingSince.delete(id);
      }
    }
    for (const id of [...answeredBy.keys()]) if (!sessionInfo.has(id)) answeredBy.delete(id);
    for (const id of [...missingSince.keys()]) if (!sessionInfo.has(id)) missingSince.delete(id);
    shownBy = next;
    return where;
  }

  async function tick(now = Date.now()) {
    const feedsRaw = await readFeeds();
    const feeds = stampFeeds(feedsRaw, feedChanges);
    lastFeeds = feeds;
    const sessions = await sessionsOf(await readRegistry(), now);
    await refreshTranscripts(sessions, feeds);
    const where = await refreshShown(sessions, now);
    const state = await readElectron(now);
    const acct = await readAccount(now);
    const fallbackMode = await readDefaultMode(now);
    const book = await readLedger(now);
    refreshStatus(now);
    const modes = Object.fromEntries(modeBy);
    if (fallbackMode) for (const r of sessions) if (r.alive && r.sessionId && !modes[r.sessionId]) modes[r.sessionId] = fallbackMode;
    const others = extraNow(now);
    // S8: no dono, a consulta de uso, as fases e o histórico da memória da parte `usage` (o Electron usa os dele)
    const mine = ownNow();
    const snap = snapshotWithShares({
      now,
      feeds,
      registry: sessions,
      oauth: mine ? mine.oauth ?? null : state?.oauth ?? null,
      anthropic: status.value && now - status.checkedAt < STATUS_MAX_AGE_MS ? status.value : null,
      accountFallback: acct.name,
      accountId: acct.id,
      accountPhases: (mine ? mine.accountPhases : state?.accountPhases) ?? {},
      pinnedId: null,
      previousFocusId,
      ledger: book,
      pending: Object.fromEntries(shownBy),
      where,
      modes,
      history: (mine ? mine.limitHistory : state?.limitHistory)?.[acct.id ?? '-'] ?? null,
      extraSessions: others?.sessions ?? [],
    }, sessions);
    // S4: os limites das contas dos outros agentes (o Codex e o Antigravity; o OpenCode não diz os dele) e o status do Codex
    snap.agentAccounts = others?.accounts ?? [];
    snap.codexStatus = others?.codexStatus ?? null;
    // com o Terminus em Electron aberto, ele avisa das sessões de fora (notices.js fica quieto). S8: com o ledger.json
    // nosso (a parte `ledger` grava), a hora dele é a nossa e não conta; conta outro programa gravando por cima de um
    // arquivo nosso (o ledger.json, o oauth do state.json), por 60 s.
    snap.electronAlive =
      (foreignAt != null && now - foreignAt < ELECTRON_ALIVE_MS) || (!ledgerOwned && ledgerWrittenAt != null && now - ledgerWrittenAt < ELECTRON_ALIVE_MS);
    const nicknames = state?.nicknames ?? {};
    // o Electron grava { name, at } (main.mjs, setNickname); texto solto também vale. O nome de antes fica em baseName.
    for (const s of snap.sessions ?? []) {
      const nick = nicknames[s.id];
      const name = typeof nick === 'string' ? nick : nick?.name;
      if (typeof name === 'string' && name) {
        s.baseName = s.name;
        s.name = name;
      }
    }
    markStuck(snap, now);
    previousFocusId = snap.focus?.id ?? null;
    return snap;
  }

  // ── S2: a sessão que pode ter travado, e os transcripts para o assistente master ─────────────────
  // O `rebuild` do Electron põe em cada sessão `s.stuck = s.agent ? null : stuckOf(s, now)`: trabalhando sem nenhum
  // movimento (o transcript, a statusline, os subagentes) há 20 min ou mais. O `stuckOf` é o dele, literal
  // (lib/assistant-main.js); o que ele e as outras funções copiadas leem do processo principal do Electron — o
  // `transcriptFor`, o `transcripts` com o fim já lido, o `feedChanges` e a hora dos subagentes — vem deste motor pelo
  // lib/assistant-host.js, como lá vem do main.mjs. Só leitura da memória daqui (a dos subagentes, pelo io).
  const assistantFile = (id) => lastFeeds.find((f) => f.payload?.session_id === id)?.payload?.transcript_path || transcripts.get(id) || null;
  setAssistantHost({
    transcriptFor: assistantFile,
    transcript: (file) => {
      const t = tails.get(file);
      return t ? { size: t.size, mtimeMs: t.mtime, entries: t.entries } : null;
    },
    feedChange: (id) => feedChanges.get(id) ?? null,
    subagents: async (dir) => {
      let m = null;
      for (const f of (await io.listFiles(dir)) ?? []) if (Number.isFinite(f?.mtime) && (m == null || f.mtime > m)) m = f.mtime;
      return m;
    },
  });
  function markStuck(snap, now) {
    for (const s of snap.sessions ?? []) s.stuck = s.agent ? null : stuckOf(s, now);
  }

  return {
    tick,
    /** A pendência que o cartão mostra agora (a que a resposta tem de casar). */
    shown: (id) => shownBy.get(id) ?? null,
    /** A pendência pelo transcript (síncrona: a conferência do answerPending a lê assim). */
    transcriptPending: (id) => pendingBy.get(id) ?? null,
    /** O pid e a pasta da sessão viva. */
    session: (id) => sessionInfo.get(id) ?? null,
    /** Marca a pergunta respondida (typing: digitando ainda); null tira a marca. */
    answered: (id, mark) => (mark ? answeredBy.set(id, mark) : answeredBy.delete(id)),
    /** S4: liga (ou desliga, com null) as sessões dos outros agentes (ver `extra` acima). */
    setExtra: (fn) => {
      extra = typeof fn === 'function' ? fn : null;
    },
    /** S8: liga (ou desliga, com null) o estado próprio do dono (ver `own` acima). */
    setOwnState: (fn) => {
      own = typeof fn === 'function' ? fn : null;
    },
    /** S8: o ledger.json passa a ser nosso (true: a parte `ledger` grava) ou volta a ser só lido (false). */
    ownLedger: (on) => {
      ledgerOwned = Boolean(on);
    },
    /**
     * S8: outro programa gravou num arquivo que é nosso (o ledger.json, pela parte `ledger`; o oauth do state.json, pela
     * parte `usage`): o Electron voltou. Ele conta como aberto por 60 s (o modo desce para o espelho), mesmo depois de as
     * partes soltarem os arquivos.
     */
    foreignWrite: (at = Date.now()) => {
      foreignAt = at;
    },
    /** S8: os feeds do último tique (com a hora em que cada número mudou, o stampFeeds). */
    feeds: () => lastFeeds,
    /**
     * S8: a conta logada (~/.claude.json): { id, name } ou null. `fresh`: relê já, sem esperar os 10 s (só se o
     * arquivo mudou) — o Electron lê a conta logo antes de cada consulta de uso.
     */
    account: async (fresh = false) => {
      if (fresh) account.at = -Infinity;
      const a = await readAccount(Date.now());
      return a.id || a.name ? { id: a.id, name: a.name } : null;
    },
    /** S8: o status do Claude no próximo tique (o servidor de uso respondeu 5xx: é incidente?). */
    statusNow: () => {
      status.askedAt = -Infinity;
    },
  };
}
