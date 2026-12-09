// Terminus · a parte `agents` (pacote S4): o miolo — as sessões do Codex, do OpenCode e do Antigravity no retrato, os
// limites das contas deles, as respostas do cartão e a troca de modelo e de esforço do Antigravity. É o `scanAgents`,
// o `agentSessions`, o `answerAgent` (answerCodex, sendOpencodeReply, answerAgy) e o `switchAgyModel` do main.mjs do
// Terminus em Electron (0.2.56), sobre o app. Sem `herdr` nem `terminus` (units/agents.js liga ao app; os testes, a
// um de mentira). Os leitores, que só leem, estão em units/agents-read.js.
//
// O contrato com o resto do mod:
//   - o motor (engine.js): `setExtra((now) → { sessions, accounts, codexStatus })` a cada motor novo (evento 'engine');
//   - o executor (executor.js): `attach({ agyModel })` — o modelo e o esforço do Antigravity pelo settings.json dele;
//   - os pedidos: 'agents.answer' { sessionId, answer } (o cartão, por view/sessions.js), 'agents.lastText'
//     { sessionId } (a última resposta, para copiar) e 'agents.status' (o que a parte vê, para as provas);
//   - `svc.agents = { answer, lastText, view }`, para quem já está dentro de um pedido (a fila é uma só).
//
// Os modos (mode.js) e as decisões do dono:
//   - ler vale em todos os modos: os arquivos dos agentes e os do Electron só se leem (D1);
//   - responder e trocar o modelo são cliques do dono, na hora: valem em qualquer modo, e só na aba do Terminus, onde o
//     app digita (D1 no espelho; D3 (a) depois da aposentadoria: a sessão de fora só aparece) — o cartão dela mostra
//     "responda no terminal dela";
//   - o OpenCode responde pelo plugin do Terminus, que roda dentro dele: um `.req.json` na caixa de pedidos do plugin
//     (<dados do Terminus>/opencode/replies), que ele lê e responde pelo servidor local do próprio OpenCode. A caixa não
//     é estado do Electron: ele só lê o `.done.json` dos pedidos que ele mesmo fez, cada um com nome único. Por isso
//     a resposta vale no espelho e no dono, e para a sessão do OpenCode em qualquer terminal (não há o que digitar).
//     O pedido e a resposta que este app deixa ali, ele mesmo apaga (como o Electron).

import { AGENT_LABEL, agySession, agyAccounts, codexAccounts, codexSession, codexSteps, codexQuestionOpen, opencodeSession, opencodeRequest } from '../lib/agents/sessions.js';
import { agyPermissionFromScreen, agyPermissionSteps, formatAgyModelTarget } from '../lib/agents/agy.js';
import { codexPromptEmpty } from '../lib/relay-host.js';
import { describeCodexStatus, OPENAI_STATUS_URL } from '../lib/anthropic.js';
import { GIT_STATUS_ARGS, parseGitStatus } from '../lib/git.js';
import { SETTLE_MS } from '../lib/answer.js';
import { typeIntoAgy } from '../executor.js';
import { T } from '../texts/agents.js';
import { createCodexReader, createOpencodeReader, createAgyReader } from './agents-read.js';

/** A cada tanto, os agentes são relidos (o Electron relê quando os arquivos mudam; aqui, de tempos em tempos). */
export const SCAN_MS = 2500;
/** O git de cada pasta dos outros agentes (o do Claude vem da statusline): no máximo uma leitura a cada tanto. */
const GIT_EVERY_MS = 15_000;
/** O status do Codex (status.openai.com), só com o Codex conectado: a cada 30 s; dado com mais de 30 min não vale. */
const STATUS_EVERY_MS = 30_000;
const STATUS_MAX_AGE_MS = 30 * 60_000;
/** O modelo que o dono acabou de trocar no Antigravity aparece já, até a statusline dele alcançar. */
const AGY_SWITCH_HOLD_MS = 60_000;
/** Quanto o plugin do OpenCode tem para responder. */
const OPENCODE_TIMEOUT_MS = 8000;

const message = (e) => String(e?.message ?? e);
const json = (v) => {
  try {
    return JSON.stringify(v) ?? '';
  } catch {
    return '';
  }
};
const parse = (text) => {
  if (typeof text !== 'string' || !text.trim()) return null;
  try {
    return JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return null;
  }
};
const local = (t) => t && t.state !== 'finished' && typeof t.address === 'string' && !t.address.includes('/');

/**
 * A aba de um processo: o terminal com ele (aberto direto) ou com ele na frente; senão, o do pai, subindo até 8 vezes
 * (o codex.exe nasce de um node, que nasce do shell da aba). `parents`: pid → pai, do `processList`.
 */
export function terminalForPid(pid, terminals, parents) {
  let cur = Number(pid);
  for (let i = 0; i < 8 && Number.isInteger(cur) && cur > 0; i++) {
    const t = terminals.find((x) => x.pid === cur || x.foreground?.pid === cur);
    if (t) return t;
    cur = Number(parents?.get(cur));
  }
  return null;
}

/**
 * @param {any} svc o serviço (service.js)
 * @param {{
 *   read: object,                                        o host dos leitores (units/agents-read.js)
 *   processList: () => Promise<Array<{ pid: number, ppid: number, name: string, exe: string }>>,
 *   terminals: () => any[],
 *   writeFileIf: (path: string, text: string, expected: any) => Promise<any>,
 *   removeFile: (path: string) => Promise<any>,
 *   now?: () => number, random?: () => number,
 * }} host
 */
export function createAgents(svc, host, { scanMs = SCAN_MS } = {}) {
  const now = host.now ?? (() => Date.now());
  const random = host.random ?? Math.random;
  const r = host.read;
  const join = (...p) => r.join(...p);
  const log = (line) => svc.log?.(`agentes: ${line}`);
  const readers = { codex: createCodexReader(r, { log }), opencode: createOpencodeReader(r), agy: createAgyReader(r) };

  let raw = { codex: [], codexLimits: [], opencode: [], agy: [], agyFeeds: [] };
  let rawKey = '';
  /** pid → pai, da última lista de processos */
  let parents = new Map();
  const gitByCwd = new Map();
  /** sessionId → { keys, until, typing }: a pergunta respondida não volta enquanto o arquivo não alcança */
  const answered = new Map();
  /** sessionId → { model, effort, until }: o modelo que o dono trocou no Antigravity */
  const agySwitched = new Map();
  let codexStatus = { askedAt: -Infinity, checkedAt: 0, value: null };
  const lastError = new Map();
  let scanning = null;
  let again = null;

  const terminalsNow = () => {
    try {
      return (host.terminals() ?? []).filter(local);
    } catch {
      return [];
    }
  };
  const sleep = (ms) => (svc.sleep ? svc.sleep(ms) : new Promise((res) => globalThis.setTimeout(res, ms)));
  const term = () => svc.io?.term ?? null;
  /** A aba da sessão agora (o retrato pode ter 2 s). */
  const addressOf = (s) => terminalForPid(s.pid, terminalsNow(), parents)?.address ?? s.where?.terminal ?? null;
  /** Um erro que se repete vai ao log uma vez só. */
  const once = (key, e) => {
    const m = message(e);
    if (lastError.get(key) !== m) log(`${key}: ${m}`);
    lastError.set(key, m);
  };

  // ── A leitura ──────────────────────────────────────────────────────────────────────────────────────
  async function scanOnce() {
    const io = svc.io;
    if (!io?.paths?.dataDir) return;
    const t = now();
    let rows = [];
    try {
      rows = (await host.processList()) ?? [];
    } catch (e) {
      once('processos', e);
    }
    if (rows.length) parents = new Map(rows.map((x) => [x.pid, x.ppid]));
    const list = terminalsNow();
    const cwdOf = (pid) => {
      const tm = terminalForPid(pid, list, parents);
      return tm ? tm.foreground?.cwd ?? tm.last_cwd ?? tm.cwd ?? null : null;
    };
    const data = io.paths.dataDir;
    let codex;
    try {
      codex = await readers.codex.read({ rows, cwdOf, now: t });
      lastError.delete('Codex');
    } catch (e) {
      once('Codex', e);
      codex = { sessions: raw.codex, limits: raw.codexLimits };
    }
    let opencode;
    try {
      opencode = await readers.opencode.read(join(data, 'opencode', 'feeds'), t);
    } catch (e) {
      once('OpenCode', e);
      opencode = raw.opencode;
    }
    let agy;
    try {
      agy = await readers.agy.read(join(data, 'agy', 'feed'), t);
    } catch (e) {
      once('Antigravity', e);
      agy = { sessions: raw.agy, feeds: raw.agyFeeds };
    }
    // pedindo permissão: o pedido e as opções como a tela dele mostra (só dá para ler a aba do Terminus)
    for (const x of agy.sessions) {
      if (!x.feed?.payload?.tool_confirmation_pending) continue;
      const tm = terminalForPid(x.pid, list, parents);
      if (!tm || !term()) continue;
      try {
        const lines = await term().screen(tm.address);
        x.perm = Array.isArray(lines) ? agyPermissionFromScreen(lines) : null;
      } catch {
        x.perm = null;
      }
    }
    const next = { codex: codex.sessions, codexLimits: codex.limits, opencode, agy: agy.sessions, agyFeeds: agy.feeds };
    await refreshGit([...next.codex.map((x) => x.cwd), ...next.opencode.map((o) => o.directory)].filter(Boolean), t);
    raw = next;
    refreshCodexStatus(t);
    const key = json(next);
    if (key !== rawKey) {
      rawKey = key;
      svc.tickNow?.();
    }
  }

  /** Uma leitura por vez; pedida no meio de outra, roda de novo logo depois (e a promessa é a dessa segunda). */
  function scan() {
    if (!scanning) {
      scanning = scanOnce()
        .catch((e) => once('leitura', e))
        .finally(() => {
          scanning = null;
        });
      return scanning;
    }
    if (!again) {
      again = scanning.then(() => {
        again = null;
        return scan();
      });
    }
    return again;
  }

  async function refreshGit(cwds, t) {
    for (const cwd of [...new Set(cwds)]) {
      let c = gitByCwd.get(cwd);
      if (c && t - c.at < GIT_EVERY_MS) continue;
      if (!c) gitByCwd.set(cwd, (c = { at: 0, git: null }));
      c.at = t;
      try {
        const out = await r.exec('git', GIT_STATUS_ARGS, { cwd, timeout: 3000 });
        c.git = out?.code === 0 ? parseGitStatus(out.stdout) : null;
      } catch {
        c.git = null;
      }
    }
    // a pasta que nenhuma sessão usa mais sai
    for (const d of [...gitByCwd.keys()]) if (!cwds.includes(d)) gitByCwd.delete(d);
  }
  const gitOf = (cwd) => (cwd ? gitByCwd.get(cwd)?.git ?? null : null);

  /** O status do Codex, só com ele conectado (uma sessão aberta ou os limites dele lidos). Em segundo plano. */
  function refreshCodexStatus(t) {
    if (!raw.codex.length && !raw.codexLimits.length) return;
    if (t - codexStatus.askedAt < STATUS_EVERY_MS || !svc.io?.fetchJson) return;
    codexStatus.askedAt = t;
    Promise.resolve()
      .then(() => svc.io.fetchJson(`${OPENAI_STATUS_URL}/api/v2/summary.json`))
      .then((summary) => {
        if (!summary) return;
        const value = describeCodexStatus(summary);
        const changed = json(value) !== json(codexStatus.value);
        codexStatus = { ...codexStatus, checkedAt: now(), value };
        if (changed) svc.tickNow?.();
      })
      .catch(() => {});
  }

  // ── O retrato ──────────────────────────────────────────────────────────────────────────────────────
  /** As sessões dos outros agentes no formato do retrato, os limites das contas deles e o status do Codex. */
  function view(t = now()) {
    const list = terminalsNow();
    const out = [
      ...raw.codex.map((x) => codexSession({ ...x, git: gitOf(x.cwd) }, t)),
      ...raw.opencode.map((o) => opencodeSession(o)),
      ...raw.agy.map((x) => agySession(x, t)),
    ];
    for (const s of out) {
      if (!s.git && s.cwd) s.git = gitOf(s.cwd);
      const tm = terminalForPid(s.pid, list, parents);
      // o OpenCode responde pelo plugin, de onde ele estiver — mas a caixa do plugin fica nas pastas do Electron:
      // no espelho (D1) quem responde é ele, e o novo não grava lá; o Codex e o Antigravity, só na aba do Terminus
      const opencodeHere = s.agent === 'opencode' && svc.mode?.writes === true;
      s.where = { terminal: tm?.address ?? null, canAnswer: opencodeHere || (s.agent !== 'opencode' && Boolean(tm)) };
      const a = answered.get(s.id);
      if (a && !a.typing && t > a.until) answered.delete(s.id);
      else if (a && s.pending && a.keys.includes(s.pending.key)) s.pending = null;
      const sw = agySwitched.get(s.id);
      if (sw && (t > sw.until || s.model?.label === sw.model.label)) agySwitched.delete(s.id);
      else if (sw) {
        s.model = sw.model;
        s.effort = sw.effort;
      }
    }
    for (const id of [...answered.keys()]) if (!out.some((s) => s.id === id)) answered.delete(id);
    const accounts = [
      ...codexAccounts(raw.codexLimits, t, raw.codex.map((x) => x.codexHome)),
      ...agyAccounts(raw.agyFeeds?.length ? raw.agyFeeds : raw.agy, t),
    ];
    const status = codexStatus.value && t - codexStatus.checkedAt < STATUS_MAX_AGE_MS ? codexStatus.value : null;
    return { sessions: out, accounts, codexStatus: status };
  }

  // ── As respostas ───────────────────────────────────────────────────────────────────────────────────
  /** O Codex 0.160 pode segurar o Enter de uma colagem comprida: confere na tela e aperta de novo (codexEnsureSent). */
  async function codexEnsureSent(address) {
    for (let i = 0; i < 3; i++) {
      await sleep(900);
      const empty = codexPromptEmpty(await term().screen(address));
      if (empty !== false) {
        if (i) log(`Codex: a resposta foi depois de ${i} Enter${i > 1 ? 's' : ''} a mais`);
        return;
      }
      await term().type(address, [{ key: 'enter' }], sleep);
    }
    log('Codex: a resposta ficou na caixa depois de 3 Enters a mais');
  }

  /** As teclas da resposta no terminal do Codex (codexSteps), na fila única de digitação. */
  function answerCodex(s, pending, answer) {
    const steps = codexSteps(pending, answer);
    if (!steps) return { error: T.err.codexSteps };
    return svc.lane(async () => {
      const address = addressOf(s);
      if (!address || !term()) return { error: T.err.outside(T.apps.codex) };
      // a resposta escrita vai na caixa do prompt: nunca por cima do que o dono está escrevendo nela
      if (pending.kind === 'reply' && codexPromptEmpty(await term().screen(address)) === false) return { error: T.err.codexDraft };
      const typed = await term().type(address, steps, sleep);
      if (!typed?.ok) return { error: typed?.error ?? T.err.typeFailed(T.apps.codex) };
      if (pending.kind === 'reply') await codexEnsureSent(address);
      // com várias perguntas, o Codex pode parar na revisão esperando o Enter de enviar todas
      if (pending.kind === 'question' && pending.questions.length > 1) {
        await sleep(700);
        if (codexQuestionOpen(await term().screen(address))) await term().type(address, [{ key: 'enter', wait: 600 }], sleep);
      }
      return { ok: true };
    });
  }

  /** O Antigravity: a permissão pelas setas e o Enter, conferindo que a tela mostra o MESMO pedido; o texto na caixa. */
  function answerAgy(s, pending, answer) {
    return svc.lane(async () => {
      const address = addressOf(s);
      if (!address || !term()) return { error: T.err.outside(T.apps.agy) };
      if (pending.kind === 'permission') {
        const lines = await term().screen(address);
        const perm = Array.isArray(lines) ? agyPermissionFromScreen(lines) : null;
        if (!perm || `agy:${s.id}:perm:${perm.sig}` !== pending.key) return { error: T.err.agyChanged };
        const steps = agyPermissionSteps(perm, answer?.option);
        if (!steps) return { error: T.err.agyOption };
        const typed = await term().type(address, steps, sleep);
        // a opção escolhida vai para o log (uma "liberar sempre" grava nos ajustes do agy)
        return typed?.ok ? { ok: true, chose: perm.options[answer.option].label.slice(0, 80) } : { error: typed?.error ?? T.err.typeFailed(T.apps.agy) };
      }
      if (pending.kind !== 'reply') return { error: T.err.agyKind };
      let text = String(answer?.text ?? '').replace(/[\r\n]+/g, ' ').trim();
      if (!text && Array.isArray(answer?.answers)) {
        text = answer.answers.map((a) => (typeof a === 'object' && a ? a.text ?? (a.option !== undefined ? pending.options?.[a.option]?.label ?? a.option : '') : String(a))).filter(Boolean).join(', ');
      }
      if (!text) return { error: T.err.empty };
      return typeIntoAgy(term(), address, text, { sleep, log, note: (x) => svc.typed?.note?.(s.id, x) });
    });
  }

  /** Apaga um arquivo que este app deixou (o pedido ao plugin, a resposta dele); sem sucesso, fica. */
  const remove = (path) => Promise.resolve().then(() => host.removeFile(path)).catch(() => null);

  /** O pedido ao plugin do OpenCode e a espera pelo resultado (o sendOpencodeReply do Electron). */
  async function sendOpencodeReply(dir, req, { timeoutMs = OPENCODE_TIMEOUT_MS } = {}) {
    const name = `${req.sessionID}--${now()}-${Math.floor(random() * 0xffffff).toString(16).padStart(6, '0')}`;
    const reqFile = join(dir, `${name}.req.json`);
    const doneFile = join(dir, `${name}.done.json`);
    try {
      const w = await host.writeFileIf(reqFile, JSON.stringify(req), null);
      if (!w?.ok) return { ok: false, error: T.err.opencodeRefused };
    } catch (e) {
      return { ok: false, error: message(e) };
    }
    for (let t = 0; t < timeoutMs; t += 250) {
      await sleep(250);
      const done = parse(await Promise.resolve().then(() => r.readTail(doneFile, 64 * 1024)).catch(() => null));
      if (done) {
        void remove(doneFile);
        return done;
      }
    }
    // ninguém pegou: o pedido sai (o OpenCode fechou ou está sem o plugin)
    const left = Boolean(await Promise.resolve().then(() => r.fileInfo(reqFile)).catch(() => null));
    if (left) await remove(reqFile);
    return { ok: false, error: left ? T.err.opencodeSilent : T.err.opencodeTaken };
  }

  async function answerOpencode(s, pending, answer) {
    // D1: com o Electron aberto, a caixa do plugin é dele — o novo não grava nas pastas do Electron
    if (svc.mode?.writes !== true) return { error: 'com o Terminus (Electron) aberto, quem responde o OpenCode é ele' };
    const req = opencodeRequest(pending, answer, s.id);
    if (!req) return { error: T.err.opencodeRequest };
    const got = await sendOpencodeReply(join(svc.io.paths.dataDir, 'opencode', 'replies'), req);
    return got?.ok ? { ok: true } : { error: got?.error ?? T.err.opencodeRefused };
  }

  /** A resposta do cartão a uma sessão do Codex, do OpenCode ou do Antigravity (o answerAgent do Electron). */
  async function answer(sessionId, ans) {
    if (!svc.io) return { error: T.err.loading };
    const s = (svc.snap?.sessions ?? []).find((x) => x.id === sessionId && x.agent);
    const pending = s?.pending;
    if (!pending) return { error: T.err.nothing };
    const keys = [pending.key];
    answered.set(s.id, { keys, until: Infinity, typing: true });
    let result;
    try {
      if (s.agent === 'opencode') result = await answerOpencode(s, pending, ans);
      else if (s.agent === 'codex') result = await answerCodex(s, pending, ans);
      else if (s.agent === 'agy') result = await answerAgy(s, pending, ans);
      else result = { error: T.err.unknown };
    } catch (e) {
      result = { error: message(e) };
    }
    log(`resposta a ${s.name} (${AGENT_LABEL[s.agent] ?? s.agent}, ${pending.kind}): ${json(result).slice(0, 300)}`);
    if (result?.ok) {
      answered.set(s.id, { keys, until: now() + SETTLE_MS, typing: false });
      svc.emit?.('answered', { sessionId: s.id });
    } else answered.delete(s.id);
    void scan();
    svc.tickNow?.();
    return result;
  }

  // ── O modelo do Antigravity ────────────────────────────────────────────────────────────────────────
  /**
   * O modelo e o esforço no settings.json do Antigravity CLI (ele observa o arquivo e troca a sessão na hora): o
   * switchAgyModel do Electron, com a gravação condicionada do R1 (se o arquivo mudou no meio, relê uma vez).
   */
  async function switchAgy(s, action) {
    const file = join(r.home, '.gemini', 'antigravity-cli', 'settings.json');
    for (let attempt = 0; attempt < 2; attempt++) {
      const info = await r.fileInfo(file);
      if (!info) return { error: T.err.agySettings };
      let cfg;
      try {
        cfg = JSON.parse(((await r.readTail(file, info.size + 1)) ?? '').replace(/^﻿/, ''));
      } catch (e) {
        return { error: T.err.agySwitch(message(e)) };
      }
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return { error: T.err.agySwitch('settings.json') };
      const target = formatAgyModelTarget(s?.model?.label || cfg.model, action);
      cfg.model = target.full;
      if (cfg.effort !== undefined) cfg.effort = target.effort;
      let w;
      try {
        w = await host.writeFileIf(file, JSON.stringify(cfg, null, 2), { size: info.size, mtime: info.mtime });
      } catch (e) {
        return { error: T.err.agySwitch(message(e)) };
      }
      if (w?.ok) {
        if (s?.id) agySwitched.set(s.id, { model: { label: target.label, family: target.family }, effort: target.effort, until: now() + AGY_SWITCH_HOLD_MS });
        log(`Antigravity: ${s?.name ?? '?'} → ${target.full}`);
        svc.tickNow?.();
        return { ok: true, model: target.full, effort: target.effort };
      }
      if (!w?.stale) break;
    }
    return { error: T.err.agyChangedFile };
  }

  // ── O resto ────────────────────────────────────────────────────────────────────────────────────────
  /** A última resposta do agente, para copiar (o copyLast do Electron). */
  function lastText(sessionId) {
    const s = (svc.snap?.sessions ?? []).find((x) => x.id === sessionId);
    let text = null;
    if (s?.agent === 'codex') text = raw.codex.find((x) => x.id === sessionId)?.info?.lastAgentMessage ?? null;
    else if (s?.agent === 'opencode') text = raw.opencode.find((o) => o.id === sessionId)?.text ?? null;
    else if (s?.agent === 'agy') text = raw.agy.find((x) => String(x.feed?.payload?.conversation_id || x.feed?.payload?.session_id) === sessionId)?.last?.text ?? null;
    if (!text && s?.pending && typeof s.pending.text === 'string') text = s.pending.text || null;
    return text ? { ok: true, text, chars: text.length } : { error: T.err.noAnswer };
  }

  function status() {
    const brief = (s) => ({ id: s.id, pid: s.pid, name: s.name, state: s.state, cwd: s.cwd, terminal: s.where?.terminal ?? null, pending: s.pending?.kind ?? null });
    const v = view();
    return {
      codex: v.sessions.filter((s) => s.agent === 'codex').map(brief),
      opencode: v.sessions.filter((s) => s.agent === 'opencode').map(brief),
      agy: v.sessions.filter((s) => s.agent === 'agy').map(brief),
      accounts: v.accounts.map((a) => ({ id: a.id, name: a.name, windows: a.windows.map((w) => `${w.label} ${Math.round(w.used)}%`) })),
      codexStatus: v.codexStatus,
    };
  }

  /** O motor e o executor de agora recebem o que a parte dá (cada motor novo, de novo). */
  function hook() {
    try {
      svc.engine?.setExtra?.((t) => view(t));
      svc.executor?.attach?.({ agyModel: (s, action) => switchAgy(s, action) });
    } catch (e) {
      log(`ligar ao motor: ${message(e)}`);
    }
  }

  svc.on?.('engine', hook);
  hook();
  svc.every?.(scanMs, () => scan(), 'agentes');
  svc.handle?.('agents.answer', (p) => answer(p?.sessionId, p?.answer));
  svc.handle?.('agents.lastText', (p) => lastText(p?.sessionId));
  svc.handle?.('agents.status', () => status());
  const api = { answer, lastText, view, scan, switchAgy, status };
  svc.agents = api;
  return api;
}
