// Terminus · o miolo da parte `reopen` (pacote G6): reabrir as sessões fechadas dos grupos.
//
// É o `reopenSession`, o `watchStartup` e o `announceWhenBack` do main.mjs do Terminus em Electron, no
// Herdr: a decisão D6 troca "onde abrir" (console, VS Code, Windows Terminal) por uma só saída, uma ABA
// do espaço do grupo (`tab.new {space, folder, argv, name, focus:false}`); a pasta e a tela de abertura
// seguem as dele (lib/reopen.js, trazido sem mudar: `cwdFromTranscript` e `startupStep`).
//
// Este arquivo não importa nada do app (`herdr`, `terminus`): fala só com o `svc` (units.js) e com as
// `deps` que o units/reopen.js liga ao app, para rodar no Node nos testes (terminus-tests/reopen-unit.test.mjs).
//
//   createReopen(svc, deps)
//     deps.now()                      relógio (ms)
//     deps.terminals()                os terminais do núcleo (`terminals()` do app: address, argv, labels, state…)
//     deps.spaces()                   os espaços (`spaces()` do app: id, name, named, machine…)
//     deps.shownSpace()               o espaço à vista (o último recurso), ou null
//     deps.openTab({ space, folder, argv, name })   `run('tab.new', { …, focus: false })`; lança se o app recusar
//     deps.agentRun(key)              Promise<string[] | null>: o `run` do `knownAgents()` ("claude", "codex --no-daemon")
//     deps.homeDir                    a pasta de casa (o app só deixa o mod ler dentro dela)
//
// O que o serviço dá (`svc`): handle, every, request, lane, sleep, emit, tickNow, log, snap, mode, io,
// executor, e o que o G1 acrescenta (`svc.groupOf(sessionId)`, opcional `svc.group(id)`).
//
// O contrato que isto expõe:
//   pedidos (svc.request / actions.request):
//     'reopen'        { sessionId, groupId?, name?, agent? }       → { ok } | { ok, already } | { error }
//     'reopen.all'    { groupId?, members?: [{ sessionId, name?, agent? }], sessionIds? }
//                     → { ok, queued, skipped, failed } | { error }   (os que já estão no ar ficam de fora)
//     'reopen.state'  —                                             → o estado (abaixo)
//   svc.reopen = { state(), version() }  e o evento svc.on('reopen', state)
//   estado: { version, items: [{ sessionId, groupId, batch, name, agent, phase, answered, note, error, address, … }],
//             batches: [{ id, groupId, ids, total }] }
//   fases:  queued → opening → starting → ready → back → done   |   failed
//
// Ninguém grava nos arquivos do Electron (D1): reabrir só abre uma aba, digita as respostas da subida pelo
// executor e pede o aviso do grupo; vale no dono e no espelho, não no parado (mode.executor).

import { cwdFromTranscript, startupStep } from '../lib/reopen.js';
import { openOrder, terminalLook } from '../lib/terminal-look.js';
import { announcement } from '../lib/automation.js';
import { codexPromptEmpty } from '../executor.js';
import { T } from '../texts/reopen.js';

/** Por quanto tempo o Terminus responde sozinho às telas do começo (o `watchStartup` do Electron: 90 s). */
export const STARTUP_MS = 90_000;
/** De quanto em quanto se lê a tela de uma sessão que subiu (o `sleep(900)` do Electron). */
export const WATCH_EVERY_MS = 900;
/** A espera entre as teclas de uma resposta da subida (a do Electron: `wait: 220`). */
export const KEY_WAIT_MS = 220;
/** Depois de responder uma tela, espera a próxima (a do Electron: 1500). */
export const AFTER_ANSWER_MS = 1500;
/** Quanto se espera a aba nova aparecer entre os terminais. */
export const TAB_WAIT_MS = 15_000;
const TAB_POLL_MS = 300;
/** O terminal pronto espera a sessão voltar ao retrato por até isto (o `announceWhenBack`: 2 min). */
export const BACK_MS = 120_000;
/** O que terminou fica à vista (para a tela contar o resultado) por tanto tempo. */
export const KEEP_MS = 5 * 60_000;
/** O que a tela vê mudar chega às cópias no máximo a cada tanto. */
const POKE_MS = 800;

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIVE = new Set(['queued', 'opening', 'starting', 'ready', 'back']);
const AGENTS = ['claude', 'codex'];

const message = (e) => String(e?.message ?? e);
const norm = (p) => String(p ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** O valor de um rótulo do núcleo (`labels` vem como objeto, ou como lista de "k=v"). */
export function labelOf(t, key) {
  const l = t?.labels;
  if (!l) return null;
  if (Array.isArray(l)) {
    const e = l.find((x) => String(x).startsWith(`${key}=`));
    return e ? String(e).slice(key.length + 1) : null;
  }
  return typeof l === 'object' && l[key] != null ? String(l[key]) : null;
}

/** Um terminal desta máquina, ainda vivo (os de outras máquinas têm `máquina/` no endereço). */
const isLocal = (t) => t && typeof t.address === 'string' && !t.address.includes('/') && t.state !== 'finished';

/** A pasta de um rollout do Codex: o último `cwd` (o `turn_context` e o `session_meta` o trazem em `payload`). */
export function cwdFromRollout(text) {
  let cwd = null;
  for (const line of String(text).split('\n')) {
    if (!line.includes('"cwd"')) continue;
    const e = parse(line);
    const c = e?.payload?.cwd ?? e?.cwd;
    if (typeof c === 'string' && c) cwd = c;
  }
  return cwd;
}

/**
 * O argv que reabre a sessão: o `run` do agente (o do programs.json) mais o jeito de retomar.
 * Claude Code: `claude --resume <id>`. Codex: `codex --no-daemon resume <id>`.
 */
export function resumeArgv(agent, id, run = null) {
  if (agent === 'codex') return [...(run?.length ? run : ['codex', '--no-daemon']), 'resume', id];
  return [...(run?.length ? run : ['claude']), '--resume', id];
}

export function createReopen(svc, deps) {
  const now = deps.now ?? (() => Date.now());
  const log = (line) => svc.log?.(`reabrir: ${line}`);

  /** sessionId → o trabalho de reabrir essa sessão (a última vez). */
  const jobs = new Map();
  /** batch id → { id, groupId, ids, total, announced, announcing } */
  const batches = new Map();
  /** A fila de abrir as abas, uma por vez, na ordem. */
  const queue = [];
  let seq = 0;
  let version = 0;
  let pokeAt = -Infinity;
  let pokeTimer = null;

  // ── O estado que as telas leem ─────────────────────────────────────────────────────────────────
  const pub = (j) => ({
    sessionId: j.sessionId,
    groupId: j.groupId,
    batch: j.batch,
    name: j.name,
    agent: j.agent,
    phase: j.phase,
    answered: [...j.answered],
    note: j.note ?? null,
    error: j.error ?? null,
    address: j.address ?? null,
    folder: j.folder ?? null,
    space: j.space ?? null,
    at: j.at,
    startedAt: j.startedAt ?? null,
  });

  function state() {
    return {
      version,
      items: [...jobs.values()].map(pub),
      batches: [...batches.values()].map((b) => ({ id: b.id, groupId: b.groupId, ids: [...b.ids], total: b.total })),
    };
  }

  /** Algo mudou: as telas precisam redesenhar (um tique já, no máximo a cada POKE_MS). */
  function touch() {
    version += 1;
    try {
      svc.emit?.('reopen', state());
    } catch (e) {
      log(`evento: ${message(e)}`);
    }
    const t = now();
    if (t - pokeAt >= POKE_MS) {
      pokeAt = t;
      svc.tickNow?.();
    } else if (pokeTimer == null && svc.clock?.setTimeout) {
      pokeTimer = svc.clock.setTimeout(() => {
        pokeTimer = null;
        pokeAt = now();
        svc.tickNow?.();
      }, POKE_MS - (t - pokeAt));
    }
  }

  function set(j, patch) {
    Object.assign(j, patch, { at: now() });
    touch();
  }

  const fail = (j, error) => {
    log(`${j.name}: ${error}`);
    set(j, { phase: 'failed', error });
  };

  // ── O que o app e o retrato dizem ──────────────────────────────────────────────────────────────
  const sessionOf = (id) => (svc.snap?.sessions ?? []).find((s) => s.id === id) ?? null;
  const terminals = () => {
    try {
      return (deps.terminals?.() ?? []).filter(isLocal);
    } catch {
      return [];
    }
  };
  const spaces = () => {
    try {
      return (deps.spaces?.() ?? []).filter((s) => s && !s.machine);
    } catch {
      return [];
    }
  };

  /** Quem vale para agir agora: o dono ou o espelho; o parado não faz nada (mode.js). */
  function gate() {
    const m = svc.mode;
    if (!m) return T.err.loading;
    if (m.executor === false) return T.err.parked;
    if (!svc.io) return T.err.noEngine;
    return null;
  }

  // ── De que grupo, e em que espaço ──────────────────────────────────────────────────────────────
  function groupFor(sessionId, groupId) {
    try {
      const byId = groupId && typeof svc.group === 'function' ? svc.group(groupId) : null;
      return byId ?? (typeof svc.groupOf === 'function' ? svc.groupOf(sessionId) : null) ?? null;
    } catch (e) {
      log(`grupo: ${message(e)}`);
      return null;
    }
  }

  /** O espaço mais comum entre os terminais dados (os ids de espaço que existem). */
  function commonSpace(list, known) {
    const count = new Map();
    for (const t of list) {
      const id = labelOf(t, 'herdr.space');
      if (id && known.has(id)) count.set(id, (count.get(id) ?? 0) + 1);
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }

  /**
   * O espaço do grupo (3.7): o do terminal do líder; sem ele, o da maioria dos membros no ar; para o
   * grupo todo fechado, o dos terminais com o rótulo `terminus.group`, o espaço com o nome do grupo e,
   * por último, o espaço à vista.
   */
  function spaceFor(group) {
    const all = terminals();
    const known = new Set(spaces().map((s) => s.id));
    const addressOf = (sid) => {
      const s = sessionOf(sid);
      return s ? svc.io?.term?.terminalOf?.(s) ?? null : null;
    };
    const mine = (group?.members ?? []).map((m) => all.find((t) => t.address === addressOf(m.sessionId))).filter(Boolean);
    const leader = group?.leader ? all.find((t) => t.address === addressOf(group.leader)) : null;
    const byLeader = leader ? commonSpace([leader], known) : null;
    if (byLeader) return { id: byLeader, why: 'o do líder' };
    const byMembers = commonSpace(mine, known);
    if (byMembers) return { id: byMembers, why: 'o da maioria dos membros' };
    if (group?.id) {
      const bound = commonSpace(
        all.filter((t) => labelOf(t, 'terminus.group') === group.id),
        known,
      );
      if (bound) return { id: bound, why: 'o do rótulo terminus.group' };
    }
    if (group?.name) {
      const named = spaces().find((s) => s.named && s.name === group.name);
      if (named) return { id: named.id, why: 'o espaço com o nome do grupo' };
    }
    const shown = deps.shownSpace?.() ?? null;
    return shown && known.has(shown) ? { id: shown, why: 'o espaço à vista' } : null;
  }

  // ── A pasta da sessão ──────────────────────────────────────────────────────────────────────────
  /** A pasta que o registro (~/.claude/sessions) guarda para a sessão, mesmo de um processo que já se foi. */
  async function registryCwd(id) {
    const io = svc.io;
    const dir = io.paths?.sessions;
    if (!dir) return null;
    for (const f of (await io.listFiles(dir)) ?? []) {
      if (!f.name.endsWith('.json')) continue;
      const o = parse(await io.readText(io.join(dir, f.name)));
      if (o?.sessionId === id && typeof o.cwd === 'string' && o.cwd) return o.cwd;
    }
    return null;
  }

  /** O transcript do Claude Code (projects/<pasta>/<id>.jsonl) e a pasta do último `cwd` dele. */
  async function transcriptOf(id) {
    const io = svc.io;
    for (const slug of (await io.listDir(io.paths.projects)) ?? []) {
      const file = io.join(io.paths.projects, slug, `${id}.jsonl`);
      if (!(await io.fileInfo(file))) continue;
      const text = await io.readTail(file, 512 * 1024);
      if (text == null) return { found: true, cwd: null, error: T.err.transcript('vazio') };
      return { found: true, cwd: cwdFromTranscript(text) };
    }
    return { found: false, cwd: null };
  }

  /** O rollout do Codex (sessions/AAAA/MM/DD/rollout-…-<id>.jsonl), do dia mais novo para o mais antigo. */
  async function rolloutCwd(id) {
    const io = svc.io;
    const root = io.join(deps.homeDir, '.codex', 'sessions');
    const desc = (names) => [...(names ?? [])].sort().reverse();
    let budget = 500;
    for (const y of desc(await io.listDir(root))) {
      for (const m of desc(await io.listDir(io.join(root, y)))) {
        for (const d of desc(await io.listDir(io.join(root, y, m)))) {
          if (budget-- <= 0) return { found: false, cwd: null };
          const dir = io.join(root, y, m, d);
          const hit = ((await io.listFiles(dir)) ?? []).find((f) => f.name.endsWith(`${id}.jsonl`));
          if (!hit) continue;
          const text = await io.readTail(io.join(dir, hit.name), 1 << 20);
          return { found: true, cwd: text ? cwdFromRollout(text) : null };
        }
      }
    }
    return { found: false, cwd: null };
  }

  /** A pasta existe? O app só deixa o mod ler dentro da pasta de casa: fora dela, não dá para saber (true). */
  async function folderExists(cwd) {
    if (await svc.io.fileInfo(cwd)) return true;
    const home = norm(deps.homeDir);
    return !(home && (norm(cwd) === home || norm(cwd).startsWith(`${home}/`)));
  }

  // ── Preparar uma sessão: tudo o que pode dar errado antes de abrir a aba ───────────────────────
  /**
   * @returns {Promise<{ job } | { error: string, job?: object }>}
   */
  async function prepare({ sessionId, groupId = null, name = null, agent = null, batch }) {
    const id = String(sessionId ?? '');
    const group = groupFor(id, groupId);
    const member = group?.members?.find((m) => m.sessionId === id) ?? null;
    const kind = agent ?? member?.agent ?? sessionOf(id)?.agent ?? 'claude';
    const display = String(name ?? member?.title ?? member?.peer ?? member?.handle ?? id.slice(0, 8)).trim() || id.slice(0, 8);
    const job = { sessionId: id, groupId: group?.id ?? groupId ?? null, batch, name: display, agent: kind, phase: 'queued', answered: [], at: now() };
    const refuse = (error) => {
      Object.assign(job, { phase: 'failed', error, at: now() });
      jobs.set(id, job);
      touch();
      log(`${display}: ${error}`);
      return { error, job };
    };
    const live = jobs.get(id);
    if (live && ACTIVE.has(live.phase)) return { error: null, already: true, job: live };
    if (sessionOf(id)) return refuse(T.err.online);
    if (!AGENTS.includes(kind)) return refuse(T.err.unsupported(kind));
    if (!ID_RE.test(id)) return refuse(T.err.badId);
    try {
      let found;
      let cwd = null;
      if (kind === 'codex') {
        ({ found, cwd } = await rolloutCwd(id));
        if (!found) return refuse(T.err.noRollout);
      } else {
        const tr = await transcriptOf(id);
        if (tr.error) return refuse(tr.error);
        if (!tr.found) return refuse(T.err.noTranscript);
        // a pasta: a do registro; senão a do transcript (o main.mjs do Electron só tinha esta)
        cwd = (await registryCwd(id)) ?? tr.cwd;
      }
      if (!cwd) return refuse(T.err.noCwd);
      if (!(await folderExists(cwd))) return refuse(T.err.noFolder(cwd));
      const space = spaceFor(group);
      if (!space) return refuse(T.err.noSpace);
      let run = null;
      try {
        run = (await deps.agentRun?.(kind)) ?? null;
      } catch {}
      // a cara padrão do terminal: o nome da sessão (terminal-look.js, do Electron)
      const look = terminalLook({ name: display, agent: kind === 'claude' ? null : kind, group, sessionId: id });
      Object.assign(job, { folder: cwd, space: space.id, spaceWhy: space.why, argv: resumeArgv(kind, id, run), tabName: look.name });
      jobs.set(id, job);
      touch();
      return { job };
    } catch (e) {
      return refuse(T.err.transcript(message(e)));
    }
  }

  // ── Abrir as abas, uma por vez ─────────────────────────────────────────────────────────────────
  function enqueue(job) {
    queue.push(job);
  }

  /** O terminal novo: o que não existia antes, no espaço certo; com o `--resume <id>` no argv, ele é o certo. */
  function newTerminal(before, job) {
    const fresh = terminals().filter((t) => !before.has(t.address) && (labelOf(t, 'herdr.space') ?? job.space) === job.space);
    const byArgv = fresh.find((t) => Array.isArray(t.argv) && t.argv.includes(job.sessionId));
    return byArgv ?? (fresh.length === 1 ? fresh[0] : null);
  }

  async function openOne(job) {
    const blocked = gate();
    if (blocked) return fail(job, blocked);
    if (sessionOf(job.sessionId)) return fail(job, T.err.online);
    set(job, { phase: 'opening' });
    const before = new Set(terminals().map((t) => t.address));
    try {
      deps.openTab({ space: job.space, folder: job.folder, argv: job.argv, name: job.tabName });
    } catch (e) {
      return fail(job, T.err.openFailed(message(e)));
    }
    const t0 = now();
    for (;;) {
      const t = newTerminal(before, job);
      if (t) {
        log(`${job.name}: aba aberta em ${job.space} (${job.spaceWhy}), terminal ${t.address}, pasta ${job.folder}`);
        return set(job, { phase: 'starting', address: t.address, startedAt: now() });
      }
      if (now() - t0 >= TAB_WAIT_MS) return fail(job, T.err.noTab);
      await svc.sleep(TAB_POLL_MS);
    }
  }

  /** Uma aba por tique: cada tique é curto, e as respostas da subida das anteriores seguem no outro laço. */
  async function openLoop() {
    const job = queue.shift();
    if (!job || job.phase !== 'queued') return;
    await openOne(job);
  }

  // ── A subida: responder às telas do começo, até 90 s (o watchStartup do Electron) ──────────────
  const what = (j) => j.answered.map((k) => T.answered[k] ?? k).join(', ');

  async function watchOne(j) {
    const t = now();
    const s = sessionOf(j.sessionId);
    // a aba sumiu (fechada à mão) e a sessão não voltou: acabou
    if (!s && !terminals().some((x) => x.address === j.address)) return fail(j, T.err.tabClosed);
    if (j.phase === 'starting') {
      const known = await startupStepOf(j);
      // sem uma tela que se reconheça, mas com a sessão no retrato, parada: o prompt já está de pé
      if (j.phase === 'starting' && !known && s?.state === 'idle') set(j, { phase: 'ready', readyAt: t });
      if (j.phase === 'starting' && t - j.startedAt >= STARTUP_MS) fail(j, T.err.noPrompt(Math.round(STARTUP_MS / 1000), what(j)));
      return;
    }
    if (j.phase === 'ready') {
      // o processo novo, parado: voltou (o `announceWhenBack` do Electron)
      if (s?.pid && s.state === 'idle') return set(j, { phase: 'back' });
      if (t - j.readyAt >= BACK_MS) fail(j, T.err.noBack);
    }
  }

  /** Lê a tela e responde a uma pergunta do começo; o prompt à vista deixa a sessão pronta. */
  async function startupStepOf(j) {
    const lines = await svc.io.term.screen(j.address);
    if (!Array.isArray(lines)) return false;
    if (j.agent === 'codex') {
      if (codexPromptEmpty(lines) === null) return false;
      set(j, { phase: 'ready', readyAt: now() });
      return true;
    }
    const step = startupStep(lines);
    if (!step) return false;
    if (step.kind === 'ready') {
      log(`${j.name}: reaberta e pronta${j.answered.length ? ` (respondi: ${what(j)})` : ''}`);
      set(j, { phase: 'ready', readyAt: now() });
      return true;
    }
    // as teclas vão pela digitação única (a mesma das respostas e do executor), uma resposta por vez
    const typed = await svc.lane(({ sleep }) => svc.io.term.type(j.address, step.keys.map((key) => ({ key, wait: KEY_WAIT_MS })), sleep));
    if (!typed?.ok) {
      fail(j, T.err.typing(typed?.error ?? '?'));
      return true;
    }
    j.answered.push(step.kind);
    touch();
    await svc.sleep(AFTER_ANSWER_MS);
    return true;
  }

  // ── Avisar o grupo de quem voltou (o `announceWhenBack`) ───────────────────────────────────────
  /**
   * O Claude Code dá um @nome novo a cada `--resume`: o grupo é anunciado de novo quando os reabertos
   * voltarem, para as sessões saberem como se chamar. Pelo pedido `group.announce` do G1; sem ele,
   * direto pelo executor (o aviso exato de `announcement`, um por vez, só a quem está no ar).
   */
  async function announce(batch) {
    batch.announcing = true;
    const group = groupFor(batch.ids[0], batch.groupId);
    if (!group?.id) return log('sem grupo conhecido: nada a anunciar');
    try {
      // o G1 resolve com { error } em vez de rejeitar: só o "não conheço este pedido" cai no plano B
      const r = await svc.request('group.announce', { id: group.id });
      if (!r?.error) {
        log(`grupo ${group.name ?? group.id} anunciado de novo a ${r?.announced ?? '?'} sessão(ões)`);
        return;
      }
      if (!/desconhecido|unknown/i.test(String(r.error))) return log(`não anunciei o grupo: ${r.error}`);
    } catch (e) {
      if (!/desconhecido|unknown/i.test(message(e))) return log(`não anunciei o grupo: ${message(e)}`);
    }
    let n = 0;
    for (const m of group.members ?? []) {
      const s = sessionOf(m.sessionId);
      const text = s ? announcement(group, m.sessionId) : null;
      if (!text || !svc.executor) continue;
      const r = await svc.executor.run(s, { kind: 'text', text }, { source: { kind: 'group', groupId: group.id, what: 'announce' } });
      if (r?.ok) n += 1;
      else log(`aviso a ${m.title ?? m.peer ?? m.sessionId}: ${r?.error ?? r?.reason ?? 'não foi'}`);
    }
    log(`grupo ${group.name ?? group.id} anunciado de novo a ${n} sessão(ões) (os @nomes novos)`);
  }

  async function watchLoop() {
    const t = now();
    for (const j of [...jobs.values()]) {
      if (j.phase === 'starting' || j.phase === 'ready') {
        try {
          await watchOne(j);
        } catch (e) {
          fail(j, T.err.typing(message(e)));
        }
      }
    }
    // um lote termina quando todos voltaram ou falharam; aí o grupo é avisado uma vez só
    for (const b of batches.values()) {
      if (b.announced) continue;
      const mine = b.ids.map((id) => jobs.get(id)).filter((j) => j?.batch === b.id);
      if (!mine.length || mine.some((j) => j.phase === 'queued' || j.phase === 'opening' || j.phase === 'starting' || j.phase === 'ready')) continue;
      b.announced = true;
      const back = mine.filter((j) => j.phase === 'back');
      if (back.length) {
        try {
          await announce(b);
        } catch (e) {
          log(`aviso do grupo: ${message(e)}`);
        }
      }
      for (const j of back) set(j, { phase: 'done', note: j.answered.length ? what(j) : null });
    }
    // o que terminou há muito sai
    for (const [id, j] of jobs) if (!ACTIVE.has(j.phase) && t - j.at > KEEP_MS) jobs.delete(id);
    for (const [id, b] of batches) if (b.announced && !b.ids.some((x) => jobs.get(x)?.batch === id)) batches.delete(id);
  }

  // ── Os pedidos ─────────────────────────────────────────────────────────────────────────────────
  function newBatch(groupId, total) {
    const b = { id: `b${++seq}`, groupId, ids: [], total, announced: false, announcing: false };
    batches.set(b.id, b);
    return b;
  }

  async function reopenOp(p = {}) {
    const blocked = gate();
    if (blocked) return { error: blocked };
    const b = newBatch(p.groupId ?? null, 1);
    const r = await prepare({ ...p, batch: b.id });
    if (r.already) {
      batches.delete(b.id);
      return { ok: true, already: true };
    }
    b.ids.push(String(p.sessionId));
    if (r.error) {
      b.announced = true;
      return { error: r.error };
    }
    enqueue(r.job);
    touch();
    return { ok: true };
  }

  async function reopenAllOp(p = {}) {
    const blocked = gate();
    if (blocked) return { error: blocked };
    // as sessões: as que a tela mandou, senão as fechadas do grupo (se o G1 der o grupo por id)
    let group = null;
    try {
      group = p.groupId && typeof svc.group === 'function' ? svc.group(p.groupId) : null;
    } catch {}
    const given = Array.isArray(p.members)
      ? p.members.map((m) => ({ sessionId: String(m?.sessionId ?? ''), name: m?.name ?? null, agent: m?.agent ?? null }))
      : Array.isArray(p.sessionIds)
        ? p.sessionIds.map((sid) => ({ sessionId: String(sid), name: null, agent: null }))
        : (group?.members ?? []).map((m) => ({ sessionId: m.sessionId, name: null, agent: null }));
    if (!given.length) return { error: p.groupId && !group && typeof svc.group === 'function' ? T.err.noGroup : T.err.nothing };
    const grp = group ?? groupFor(given[0].sessionId, p.groupId);
    const leader = grp?.leader ?? null;
    const members = given.map((g) => {
      const m = grp?.members?.find((x) => x.sessionId === g.sessionId);
      return { sessionId: g.sessionId, agent: g.agent, name: g.name ?? m?.title ?? m?.peer ?? m?.handle ?? g.sessionId.slice(0, 8) };
    });
    // o líder primeiro, depois pelo nome: as abas ficam na ordem do grupo (`openOrder`, do Electron)
    const ordered = openOrder(members, leader);
    const todo = ordered.filter((m) => !sessionOf(m.sessionId));
    const skipped = ordered.filter((m) => sessionOf(m.sessionId)).map((m) => m.sessionId);
    if (!todo.length) return { error: T.err.nothing };
    const b = newBatch(grp?.id ?? p.groupId ?? null, todo.length);
    let queued = 0;
    for (const m of todo) {
      const r = await prepare({ sessionId: m.sessionId, groupId: b.groupId, name: m.name, agent: m.agent, batch: b.id });
      b.ids.push(m.sessionId);
      if (r.already) continue;
      if (!r.error) {
        enqueue(r.job);
        queued += 1;
      }
    }
    if (!queued) b.announced = true;
    touch();
    return { ok: true, queued, skipped, failed: todo.length - queued };
  }

  // ── Ligar ao serviço ───────────────────────────────────────────────────────────────────────────
  svc.handle('reopen', reopenOp);
  svc.handle('reopen.all', reopenAllOp);
  svc.handle('reopen.state', () => state());
  svc.every(300, openLoop, 'reabrir: abrir as abas');
  svc.every(WATCH_EVERY_MS, watchLoop, 'reabrir: a subida');
  svc.reopen = { state, version: () => version };

  return { state, jobs, batches, reopenOp, reopenAllOp, openLoop, watchLoop };
}
