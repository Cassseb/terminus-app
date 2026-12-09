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

import { buildSnapshot, stampFeeds } from './lib/snapshot.js';
import { registryFrom, pidReused } from './lib/local.js';
import { describeStatus } from './lib/anthropic.js';
import { detectPending, entriesFromTail, markTyped } from './lib/pending.js';
import { parseScreen } from './lib/screen.js';
import { mergePending, afterAnswer } from './lib/answer.js';
import { sha256 } from './lib/sha256.js';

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
const MODE_RE = /"type":"permission-mode","permissionMode":"([A-Za-z]+)"/g;

const lastMode = (text) => {
  let m;
  let last = null;
  MODE_RE.lastIndex = 0;
  while ((m = MODE_RE.exec(text))) last = m[1];
  return last;
};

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
        let mode = lastMode(text) ?? t?.mode ?? null;
        if (!mode && !t) mode = lastMode((await io.readTail(file, MODE_BACK_BYTES)) ?? '');
        t = { size: info.size, mtime: info.mtime, entries: entriesFromTail(text), mode };
        tails.set(file, t);
        stateBy.delete(r.sessionId);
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
      const buckets = parse(await io.readText(io.paths.ledger))?.buckets;
      if (buckets && typeof buckets === 'object') ledger = { at: now, mtime: info.mtime, value: { buckets, ready: true } };
    }
    return ledger.value;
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
    const snap = buildSnapshot({
      now,
      feeds,
      registry: sessions,
      oauth: state?.oauth ?? null,
      anthropic: status.value && now - status.checkedAt < STATUS_MAX_AGE_MS ? status.value : null,
      accountFallback: acct.name,
      accountId: acct.id,
      accountPhases: state?.accountPhases ?? {},
      pinnedId: null,
      previousFocusId,
      ledger: book,
      pending: Object.fromEntries(shownBy),
      where,
      modes,
      history: state?.limitHistory?.[acct.id ?? '-'] ?? null,
      extraSessions: others?.sessions ?? [],
    });
    // S4: os limites das contas dos outros agentes (o Codex e o Antigravity; o OpenCode não diz os dele) e o status do Codex
    snap.agentAccounts = others?.accounts ?? [];
    snap.codexStatus = others?.codexStatus ?? null;
    // com o Terminus em Electron aberto, ele avisa das sessões de fora (notices.js fica quieto)
    snap.electronAlive = ledgerWrittenAt != null && now - ledgerWrittenAt < ELECTRON_ALIVE_MS;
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
    previousFocusId = snap.focus?.id ?? null;
    return snap;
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
  };
}
