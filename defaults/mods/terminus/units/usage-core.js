// Terminus · a parte `usage` (pacote S8) no que é lógica, sem `herdr` (os testes ligam um mundo de mentira;
// units/usage.js liga o app): a consulta de uso da Anthropic, o histórico dos limites e as fases por conta — o que o
// Terminus em Electron faz por trás no main.mjs (`pollOauth`, `checkAccount`, `learnPhase`, `recordLimits`,
// `statuslineLimitsAt`, o `saveState`), trazido linha a linha, com as contas dele sem mudar (lib/oauth.js, cópia de
// src/main/oauth.mjs; `weekPhase` de lib/snapshot.js; `windowMs` e `addSample` de lib/pace.js).
//
// SÓ NO DONO (decisão D1). Com o Electron aberto (o espelho) ou parado, a parte não lê a credencial, não consulta a
// Anthropic e não grava nada: quem consulta e grava é ele, e o motor lê o state.json dele, como sempre. No dono:
//   - pasta própria (`dataDir` no config.json: as provas, a CI): o state.json da prova (`stateDir`). A consulta à
//     Anthropic é gravada e reproduzida: com o arquivo de reprodução (`usageReplay` no config, ou
//     <dataDir>/usage-replay.json), nenhuma vai ao ar; sem ele, UMA vai (a mesma do Electron) e fica gravada — o
//     status e a resposta, nunca a credencial. Com `usageLive: false`, nem essa uma. Assim a prova não consulta em
//     dobro com o Electron aberto ao lado;
//   - a aposentadoria (`authority: "app"` e o Electron fechado): o state.json do Electron, adotado no lugar (D2),
//     e a consulta ao vivo, no ritmo dele.
// Um escritor de cada vez: a gravação confere o modo de novo na hora (o Electron pode ter aberto no meio). E, antes de
// cada consulta e de cada gravação, a parte relê o state.json: se a hora da consulta lá não é a que ela leu ou gravou,
// outro programa consultou (o Electron voltou) — ela para, sem consultar nem gravar, e avisa o motor
// (`foreignWrite`: o Electron conta como aberto, e o modo desce para o espelho).
//
// O ritmo e o cuidado são os do Electron: a cada 10 s, a conta (`checkAccount`) e a consulta (`pollOauth`), que só
// sai quando o `shouldFetch` deixa — nunca mais de uma por minuto, nunca com a statusline de uma sessão trabalhando
// fresca (30 s), nunca durante a espera de um 429 (60 s dobrando até 900 s, gravada); o token vencido não sai da
// máquina; a credencial que ainda é a da conta de antes espera o /login terminar. A credencial é a do Claude Code
// (~/.claude/.credentials.json; no Mac, o Keychain pelo `security`), só lida — nunca renovada nem gravada, nunca no
// log, e só na memória durante a consulta.
//
// O que se grava, no formato do Electron: no state.json, as chaves `oauth`, `accountPhases` e `limitHistory` (o
// resto do arquivo — os apelidos, a aparência, a instalação do Electron — fica como está), com 2 espaços, como o
// `stateJson()` dele. A gravação junta as rajadas (250 ms, o `saveState` dele) e lê o arquivo antes de gravar: o
// apelido (view/session-tools.js) também grava ali, e nenhum perde o do outro (jsonfile.js recusa gravar por cima
// do que mudou fora).
//
//   svc.usage = { status(), refresh(), state() }
//   pedidos: usage.status · usage.refresh  (o "Atualizar agora" do Electron: consulta já, se a espera deixar)
//   no motor: engine.setOwnState(() → { oauth, accountPhases, limitHistory }) enquanto é o dono
import { fetchUsage, applyResult, shouldFetch, tokenTag, forAccountChange, credentialLagging, parseCredential, TIMEOUT_MS } from "../lib/oauth.js";
import { weekPhase } from "../lib/snapshot.js";
import { windowMs, addSample } from "../lib/pace.js";
import { createJsonFile } from "../jsonfile.js";

/** O Electron revê a conta e a consulta a cada tanto (o `setInterval` de 10 s do main.mjs). */
export const CHECK_EVERY_MS = 10_000;
/** As fases guardadas, das contas mais recentes (o `MAX_ACCOUNTS` do main.mjs). */
export const MAX_ACCOUNTS = 12;
/** O histórico mudado se grava no máximo a cada tanto (o `historySavedAt` do recordLimits). */
export const HISTORY_SAVE_MS = 120_000;
/** As gravações em rajada viram uma (o `saveState` do main.mjs). */
export const SAVE_DELAY_MS = 250;
/** Sem a consulta da conta logada, tenta de novo depois de tanto (o `checkAccount`). */
export const ACCOUNT_RETRY_MS = 60_000;
/** Uma janela que virou há mais de tanto sai do histórico. */
export const HISTORY_DROP_MS = 3600_000;
/** O nome do arquivo de reprodução da consulta, numa prova (na pasta `dataDir`). */
export const REPLAY_NAME = "usage-replay.json";

const message = (e) => String(e?.message ?? e);
const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** O nome do sistema no User-Agent (o do Electron: `znotch/<versão> (Windows)`). */
export function userAgentFor(platform, version) {
  const os = platform === "darwin" ? "macOS" : platform === "win32" ? "Windows" : "Linux";
  return `terminus-app/${version || "0"} (${os})`;
}

/**
 * O fetch do app no formato que o fetchUsage espera (`status`, `ok`, `json()`, `headers.get()`), com o prazo do
 * `signal` (o AbortSignal.timeout do lib/oauth-host.js): passou, falha com `name: 'TimeoutError'` ("sem resposta").
 * O fetch do app não dá os cabeçalhos da resposta: o `Retry-After` vale como ausente — o piso de 60 s dobrando, que é
 * o que o Electron aplica ao `Retry-After: 0` que o servidor manda (a dica dele só subiria o piso).
 */
export function appFetch(fetchFn, sleep) {
  return async (url, opts = {}) => {
    const ms = Number(opts.signal?.timeoutMs) > 0 ? Number(opts.signal.timeoutMs) : TIMEOUT_MS;
    let done = false;
    const req = Promise.resolve().then(() => fetchFn(url, { headers: opts.headers ?? {} }));
    req.catch(() => {});
    const timer = Promise.resolve(sleep(ms)).then(() => {
      if (done) return;
      const e = new Error("sem resposta");
      e.name = "TimeoutError";
      throw e;
    });
    let r;
    try {
      r = await Promise.race([req, timer]);
    } finally {
      done = true;
    }
    return { status: r.status, ok: Boolean(r.ok), headers: { get: () => null }, json: () => r.json() };
  };
}

/**
 * O histórico dos limites com a leitura de agora: o `recordLimits` do main.mjs, sem mexer no objeto de antes (o
 * motor compara o histórico por identidade para refazer a fatia de cada sessão: mudou, é outro objeto).
 * @returns {{ history: object, changed: boolean, dropped: Array<{ id: string, from: number, to: number }> }}
 */
export function withSample(limitHistory, key, limits, now) {
  const dropped = [];
  const at = limits?.observedAt;
  let history = limitHistory;
  let changed = false;
  if (at && !limits.stale) {
    const before = history[key] ?? {};
    let mine = before;
    for (const w of limits.windows ?? []) {
      if (w.rolled || !w.resetsAt || !windowMs(w)) continue;
      const r = addSample(mine[w.id], w, at);
      if (r.dropped != null) dropped.push({ id: w.id, from: r.dropped, to: w.used });
      if (!r.changed) continue;
      if (mine === before) mine = { ...before };
      mine[w.id] = r.h;
      changed = true;
    }
    if (changed) history = { ...history, [key]: mine };
  }
  // janelas que já viraram saem (de todas as contas)
  for (const acct of Object.keys(history)) {
    const old = Object.entries(history[acct] ?? {}).filter(([, h]) => h.resetsAt < now - HISTORY_DROP_MS);
    if (!old.length && Object.keys(history[acct] ?? {}).length) continue;
    const kept = { ...history[acct] };
    for (const [id] of old) delete kept[id];
    if (history === limitHistory) history = { ...history };
    if (Object.keys(kept).length) history[acct] = kept;
    else delete history[acct];
  }
  return { history, changed, dropped };
}

/** As fases por conta com a desta conta: o `learnPhase` do main.mjs. null quando nada muda. */
export function withPhase(accountPhases, acct, windows, now) {
  const phase = weekPhase(windows.find((w) => w.id === "seven_day")?.resetsAt);
  if (phase == null) return null;
  const prev = accountPhases[acct.id];
  if (prev && prev.phase === phase && prev.name === acct.name) return null;
  const entries = Object.entries({ ...accountPhases, [acct.id]: { phase, name: acct.name ?? null, at: now } });
  entries.sort((a, b) => b[1].at - a[1].at);
  return Object.fromEntries(entries.slice(0, MAX_ACCOUNTS));
}

/**
 * @param {any} svc o serviço (units.js)
 * @param {{
 *   readText: (path: string) => Promise<string | null>,        a credencial e o arquivo de reprodução
 *   fileHost: { readTail: Function, fileInfo: Function, write: Function },  o state.json (jsonfile.js)
 *   writeText?: (path: string, text: string) => Promise<any>,   o arquivo de reprodução (cria)
 *   fetch: (url: string, o: { headers: object }) => Promise<{ status: number, ok: boolean, json(): Promise<any> }>,
 *   run?: (cmd: string, args: string[], o?: any) => Promise<{ code: number, stdout: string }>,  o `security` do Mac
 *   platform?: string, userAgent?: string,
 *   now?: () => number, sleep?: (ms: number) => Promise<void>,
 *   timer?: (ms: number) => Promise<void>,   o prazo da consulta (sem ele, o `sleep`)
 * }} deps
 */
export function createUsage(svc, deps) {
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? svc.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const log = (line) => svc.log?.(`uso: ${line}`);
  const platform = deps.platform ?? "linux";
  const userAgent = deps.userAgent ?? userAgentFor(platform, null);
  const live = appFetch(deps.fetch, deps.timer ?? sleep);

  // o estado do dono, na memória (o oauthState, accountPhases, limitHistory e account do main.mjs)
  let active = false;
  let where = null; // as pastas do modo em que se carregou (a troca de pasta recarrega)
  let file = null;
  let oauthState = {};
  let accountPhases = {};
  let limitHistory = {};
  let account = null;
  let historySavedAt = 0;
  let inFlight = false;
  let lagLoggedFor = null;
  let loading = null;
  let saving = null;
  let saveAgain = false;
  let liveSpent = false;
  /** A hora da última consulta que o state.json tem, como se leu ou gravou daqui: outra é de outro programa. */
  let knownOauthAt = null;
  /** Outro programa consultou (o Electron voltou): a parte espera tanto antes de ligar de novo. */
  let suspendedUntil = 0;
  const counts = { checks: 0, fetches: 0, live: 0, replayed: 0, saves: 0, credentialReads: 0, foreign: 0 };
  let last = null; // o último resultado: { kind, at }

  const owner = () => svc.mode?.mode === "owner" && svc.mode?.writes !== false;
  const placeOf = (m, io) => (m && io?.paths ? `${m.row}|${io.paths.electronState}` : null);
  const ownState = () => ({ oauth: oauthState, accountPhases, limitHistory });

  /** O motor de agora recebe (ou perde) o estado próprio, a cada motor novo. */
  function hook() {
    try {
      svc.engine?.setOwnState?.(active ? ownState : null);
    } catch (e) {
      log(`ligar ao motor: ${message(e)}`);
    }
  }

  function deactivate(why) {
    if (!active && !loading) return;
    active = false;
    loading = null;
    where = null;
    file = null;
    oauthState = {};
    accountPhases = {};
    limitHistory = {};
    account = null;
    liveSpent = false;
    hook();
    if (why) log(why);
  }

  /** O loadState do Electron: o oauth, as fases e o histórico do state.json do modo (o do Electron, adotado, ou o da prova). */
  async function load(place) {
    const io = svc.io;
    const path = io?.paths?.electronState;
    if (!path || !deps.fileHost) return;
    const f = createJsonFile({ path, host: deps.fileHost, empty: () => ({}), log: (l) => log(l) });
    const r = await f.load();
    if (!owner() || placeOf(svc.mode, svc.io) !== place) return; // o modo mudou enquanto lia
    const v = r.ok && isObject(r.value) ? r.value : {};
    if (!r.ok) log(`o state.json não se lê (${r.error ?? "?"}): consulto, mas não gravo por cima`);
    file = f;
    oauthState = isObject(v.oauth) ? v.oauth : {};
    accountPhases = isObject(v.accountPhases) ? v.accountPhases : {};
    limitHistory = isObject(v.limitHistory) ? v.limitHistory : {};
    knownOauthAt = oauthAt(v);
    account = null;
    historySavedAt = 0;
    where = place;
    active = true;
    hook();
    log(`dono: consulta de uso e histórico ligados (${svc.mode?.row})`);
  }

  const oauthAt = (v) => (isObject(v?.oauth) && v.oauth.lastAttemptAt != null ? v.oauth.lastAttemptAt : null);

  /**
   * Outro programa consultou e gravou o state.json (a hora da consulta lá não é a que se leu nem a que se gravou
   * daqui): o Electron voltou. Para já — nem consulta nem grava —, avisa o motor (o Electron conta como aberto, e o
   * modo desce para o espelho) e espera um minuto antes de poder ligar de novo.
   */
  function foreign() {
    counts.foreign += 1;
    log("outro programa consultou e gravou o state.json (o Terminus em Electron voltou?): paro, sem gravar por cima");
    try {
      svc.engine?.foreignWrite?.(now());
    } catch {
      // o motor some com a troca de modo
    }
    suspendedUntil = now() + ACCOUNT_RETRY_MS;
    deactivate(null);
  }

  /** O state.json de agora diz que outro programa consultou? (lê o arquivo; sem ele, não) */
  async function someoneElsePolled() {
    if (!file) return false;
    const r = await file.load();
    return Boolean(r.ok && oauthAt(r.value) !== knownOauthAt);
  }

  /** Liga quando o serviço é o dono, desliga quando deixa de ser; a troca de pasta recarrega. */
  async function ensure() {
    if (owner() && now() < suspendedUntil) return false;
    if (!owner()) {
      deactivate(active ? "o Terminus em Electron é o dono: consulta e gravação desligadas" : null);
      return false;
    }
    const place = placeOf(svc.mode, svc.io);
    if (!place) return false;
    if (active && where === place) return true;
    if (active) deactivate(null);
    if (!loading) {
      const mine = (loading = load(place).catch((e) => log(`carregar: ${message(e)}`)));
      await mine;
      if (loading === mine) loading = null;
    } else await loading;
    return active && where === place;
  }

  // ── A credencial (o readCredential do oauth.mjs, sobre o que o app dá) ─────────────────────────────
  /** { token, expiresAt } | null. Só na memória de quem chamou; nunca no log nem em arquivo. */
  async function readCredential() {
    counts.credentialReads += 1;
    const path = svc.io?.paths?.credentials;
    const text = path ? await deps.readText(path).catch(() => null) : null;
    const fromFile = text != null ? parseCredential(text) : null;
    if (fromFile || platform !== "darwin" || !deps.run) return fromFile;
    const r = await deps.run("security", ["find-generic-password", "-s", "Claude Code-credentials", "-w"], { timeout: 5000 }).catch(() => null);
    return r?.code === 0 ? parseCredential(String(r.stdout ?? "").trim()) : null;
  }

  // ── A consulta, ao vivo ou reproduzida (numa prova) ─────────────────────────────────────────────────
  function replayFile() {
    const m = svc.mode;
    const c = svc.config;
    const custom = typeof c?.usageReplay === "string" && c.usageReplay.trim() ? c.usageReplay.trim() : null;
    if (custom) return custom;
    const dir = m?.dataDir;
    return dir && svc.io?.join ? svc.io.join(dir, REPLAY_NAME) : null;
  }

  async function fetchImpl(url, opts) {
    counts.fetches += 1;
    if (svc.mode?.row !== "own-dir") {
      counts.live += 1;
      return live(url, opts);
    }
    // numa prova: reproduz o que ficou gravado; sem gravação, uma ao vivo (gravada)
    const path = replayFile();
    const text = path ? await deps.readText(path).catch(() => null) : null;
    if (text != null) {
      const rec = JSON.parse(text);
      counts.replayed += 1;
      const status = Number(rec?.status) || 0;
      return { status, ok: status >= 200 && status < 300, headers: { get: () => null }, json: async () => rec?.body ?? null };
    }
    if (svc.config?.usageLive === false || liveSpent || !path) throw new Error("nesta prova a consulta de uso não vai ao ar");
    liveSpent = true;
    counts.live += 1;
    const r = await live(url, opts);
    let body = null;
    try {
      body = await r.json();
    } catch {
      body = null;
    }
    // o status e a resposta (os limites), nunca a credencial
    if (deps.writeText) {
      try {
        await deps.writeText(path, `${JSON.stringify({ v: 1, at: now(), status: r.status, body }, null, 2)}\n`);
      } catch (e) {
        log(`gravar a reprodução: ${message(e)}`);
      }
    }
    log(`prova: a consulta de uso foi ao ar uma vez (HTTP ${r.status}) e ficou gravada em ${path}`);
    return { ...r, json: async () => body };
  }

  /** A hora do número mais novo que a statusline de uma sessão TRABALHANDO trouxe (o `statuslineLimitsAt`). */
  function statuslineLimitsAt() {
    const working = new Set((svc.snap?.sessions ?? []).filter((x) => x.state === "busy").map((x) => x.id));
    let at = null;
    for (const f of svc.engine?.feeds?.() ?? []) {
      if (!working.has(f.payload?.session_id)) continue;
      const rl = f.payload?.rate_limits;
      if ((rl?.five_hour || rl?.seven_day) && (!at || f.receivedAt > at)) at = f.receivedAt;
    }
    return at;
  }

  const readAccount = async () => {
    try {
      return (await svc.engine?.account?.(true)) ?? null;
    } catch {
      return null;
    }
  };

  /** O `checkAccount` do main.mjs; diz se a conta logada pede uma consulta já. */
  function checkAccount(a) {
    counts.checks += 1;
    if ((a?.id ?? null) !== (account?.id ?? null)) {
      if (account) log(`conta: ${account.name ?? "?"} → ${a?.name ?? "nenhuma"}`);
      if (a?.id && oauthState.accountId !== a.id) oauthState = forAccountChange(oauthState);
      account = a;
    } else if (a && a.name !== account?.name) account = a;
    return Boolean(account?.id && oauthState.accountId !== account.id && now() - (oauthState.lastAttemptAt || 0) >= ACCOUNT_RETRY_MS);
  }

  /** O `pollOauth` do main.mjs. */
  async function pollOauth(force = false) {
    const t = now();
    if (!active || inFlight || !shouldFetch(oauthState, { now: t, statuslineAt: statuslineLimitsAt(), force })) return null;
    inFlight = true;
    let result = null;
    try {
      // a conta lida antes da consulta: a resposta é da credencial dela
      const acct = await readAccount();
      const cred = await readCredential();
      const tag = cred ? tokenTag(cred.token) : null;
      if (credentialLagging(oauthState, { accountId: acct?.id ?? null, tag })) {
        if (lagLoggedFor !== acct?.id) log("a credencial ainda é a da conta anterior; espera o /login terminar");
        lagLoggedFor = acct?.id ?? null;
        return null;
      }
      if (!active || !owner()) return null;
      // logo antes de ir ao ar: se outro programa consultou desde a última leitura, ele é o dono (nunca em dobro)
      if (await someoneElsePolled()) {
        foreign();
        return null;
      }
      if (!active || !owner()) return null;
      result = await fetchUsage({ credentialsFile: svc.io?.paths?.credentials ?? "", now: t, userAgent, credential: async () => cred, fetchImpl });
      // o Electron abriu enquanto a consulta ia: a leitura é dele agora (nada se aplica nem se grava)
      if (!active || !owner()) return null;
      const next = applyResult(oauthState, result, now());
      oauthState = result.kind === "ok" ? { ...next, accountId: acct?.id ?? null, tokenTag: tag } : next;
      if (result.kind === "ok" && acct?.id) {
        const phases = withPhase(accountPhases, acct, result.windows, now());
        if (phases) accountPhases = phases;
      }
      if (result.kind !== "ok") log(`${result.kind}${result.message ? ` (${result.message})` : ""}`);
      // o servidor de uso fora (HTTP 5xx): o status do Claude diz se é incidente — olhar já
      if (result.kind === "error" && /HTTP 5\d\d/.test(result.message ?? "")) svc.engine?.statusNow?.();
      last = { kind: result.kind, at: now() };
      saveState();
    } finally {
      inFlight = false;
    }
    svc.tickNow?.();
    return result;
  }

  // ── O histórico ─────────────────────────────────────────────────────────────────────────────────────
  function recordLimits(snap) {
    if (!active || !snap?.limits) return;
    const t = now();
    const key = account?.id ?? "-";
    const r = withSample(limitHistory, key, snap.limits, t);
    for (const d of r.dropped) log(`limite ${d.id} redefinido: ${d.from}% → ${d.to}% na mesma janela`);
    limitHistory = r.history;
    if (r.changed && t - historySavedAt > HISTORY_SAVE_MS) {
      historySavedAt = t;
      saveState();
    }
  }

  // ── A gravação (o saveState do main.mjs, sem o 2º escritor perder nada) ───────────────────────────
  function saveState() {
    if (saving) {
      saveAgain = true;
      return saving;
    }
    saving = (async () => {
      try {
        await sleep(SAVE_DELAY_MS);
        let stale = 0;
        do {
          saveAgain = false;
          const r = await flush();
          // o apelido gravou no meio (o arquivo mudou fora): lê de novo e grava (até 3 vezes seguidas)
          if (r?.stale && ++stale < 3) saveAgain = true;
        } while (saveAgain);
      } catch (e) {
        log(`gravar: ${message(e)}`);
      } finally {
        saving = null;
      }
    })();
    return saving;
  }

  async function flush() {
    if (!active || !owner() || !file) return null;
    const r = await file.load();
    if (!r.ok) {
      log(`o state.json não se lê (${r.error ?? "?"}): não gravo por cima`);
      return null;
    }
    const base = isObject(r.value) ? r.value : {};
    // outro programa consultou e gravou: não se grava por cima
    if (oauthAt(base) !== knownOauthAt) {
      foreign();
      return null;
    }
    const next = { ...base, oauth: oauthState, accountPhases, limitHistory };
    // de novo, logo antes de gravar: o Electron pode ter aberto no meio
    if (!active || !owner()) return null;
    const w = await file.save(next);
    if (w?.error) {
      if (!w.stale) log(`gravar: ${w.error}`);
      return w;
    }
    knownOauthAt = oauthAt(next);
    if (!w?.unchanged) counts.saves += 1;
    return w;
  }

  // ── O que a parte dá ──────────────────────────────────────────────────────────────────────────────
  function status() {
    return {
      active,
      mode: svc.mode?.row ?? null,
      file: file?.path ?? null,
      account: account ? { id: account.id, name: account.name } : null,
      oauth: { status: oauthState.status ?? null, message: oauthState.message ?? null, observedAt: oauthState.observedAt ?? null, lastAttemptAt: oauthState.lastAttemptAt ?? null, backoffUntil: oauthState.backoffUntil ?? null, consecutive429: oauthState.consecutive429 ?? 0, windows: (oauthState.windows ?? []).map((w) => `${w.label} ${w.used}%`) },
      phases: Object.keys(accountPhases).length,
      suspendedUntil: suspendedUntil > now() ? suspendedUntil : null,
      history: Object.fromEntries(Object.entries(limitHistory).map(([k, v]) => [k, Object.keys(v ?? {})])),
      last,
      counts: { ...counts },
    };
  }

  async function tick() {
    if (!(await ensure())) return;
    const force = checkAccount(await readAccount());
    await pollOauth(force);
  }

  async function refresh() {
    if (!(await ensure())) return { error: "só o dono consulta (com o Electron aberto, quem consulta é ele)" };
    const r = await pollOauth(true);
    return { ok: true, result: r?.kind ?? null, status: status().oauth };
  }

  svc.on?.("mode", () => {
    ensure().catch((e) => log(message(e)));
  });
  svc.on?.("engine", () => {
    hook();
    ensure().catch((e) => log(message(e)));
  });
  svc.on?.("snapshot", (snap) => recordLimits(snap));
  svc.every?.(CHECK_EVERY_MS, () => tick(), "uso");
  svc.handle?.("usage.status", () => status());
  svc.handle?.("usage.refresh", () => refresh());
  // `settle`: espera a gravação que estiver pendente (os testes)
  const api = { status, refresh, tick, ensure, pollOauth, recordLimits, settle: () => saving ?? Promise.resolve(null), state: ownState };
  svc.usage = api;
  return api;
}
