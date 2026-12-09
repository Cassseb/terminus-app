// Terminus: a parte `reopen` (pacote G6) — reabrir as sessões fechadas dos grupos numa aba do espaço do grupo
// (defaults/mods/terminus/units/reopen-core.js e view/reopen-model.js), com as telas reais do Claude Code que os
// testes do Electron usam (a confiança na pasta do 2.1.284 e os servidores MCP novos). O app e o serviço são de
// mentira: um relógio virtual, os terminais e os espaços do app, o executor e o `group.announce` do G1.
// Roda com: node --test terminus-tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createReopen, cwdFromRollout, labelOf, resumeArgv, STARTUP_MS } from '../defaults/mods/terminus/units/reopen-core.js';
import { reopenModel, itemStatus } from '../defaults/mods/terminus/view/reopen-model.js';
import { announcement } from '../defaults/mods/terminus/lib/automation.js';
import { T } from '../defaults/mods/terminus/texts/reopen.js';
import { nodeIo } from './node-io.mjs';

const uuid = (n) => `c4f71044-c62a-4312-834a-${String(n).padStart(12, '0')}`;
const [L, A, B, C] = [uuid(1), uuid(2), uuid(3), uuid(4)];

// ── As telas reais (as dos testes do Electron: src/main/reopen.test.mjs) ───────────────────────────
const SHELL = ['PS C:\\Users\\p\\pagamentos> claude --resume c4f71044'];
const TRUST = [
  ' Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open',
  " Claude Code'll be able to read, edit, and execute files here.",
  ' ❯ No, exit',
  '   Yes, I trust this folder',
  ' Enter to confirm · Esc to cancel',
];
const MCP = ['  2 new MCP servers found in this project', '  Select any you wish to enable.', '  ❯ [✔] supabase-pg', '    [✔] salescube', '       Enable selected', ' Space to select · Esc to reject all'];
const READY = ['❯ ', '  ⏵⏵ auto mode on (shift+tab to cycle)'];
const CODEX_READY = ['  Codex', '', '  › '];
// a tela depois de cada confirmação, e as teclas que o Terminus tem de mandar (as do startupStep)
const FLOW = [
  { screen: TRUST, keys: ['down', 'enter'], kind: 'trust' },
  { screen: MCP, keys: ['down', 'down', 'enter'], kind: 'mcp' },
];

// ── O mundo de mentira ─────────────────────────────────────────────────────────────────────────────
function mkHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'reopen-'));
  const dirs = { claude: path.join(home, '.claude'), sessions: path.join(home, '.claude', 'sessions'), projects: path.join(home, '.claude', 'projects') };
  fs.mkdirSync(dirs.sessions, { recursive: true });
  fs.mkdirSync(path.join(dirs.projects, 'slug'), { recursive: true });
  const folder = (name) => {
    const dir = path.join(home, 'proj', name);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };
  const transcript = (id, cwd) => fs.writeFileSync(path.join(dirs.projects, 'slug', `${id}.jsonl`), [JSON.stringify({ type: 'user', cwd: path.join(home, 'antiga') }), JSON.stringify({ type: 'assistant', cwd })].join('\n'));
  const registry = (id, cwd) => fs.writeFileSync(path.join(dirs.sessions, `${id.slice(-4)}.json`), JSON.stringify({ pid: 99999, sessionId: id, cwd }));
  const rollout = (id, cwd) => {
    const dir = path.join(home, '.codex', 'sessions', '2026', '12', '09');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `rollout-2026-12-09T10-00-00-${id}.jsonl`), [JSON.stringify({ type: 'session_meta', payload: { id, cwd } }), JSON.stringify({ type: 'turn_context', payload: { cwd } })].join('\n'));
  };
  return { home, dirs, folder, transcript, registry, rollout, clean: () => fs.rmSync(home, { recursive: true, force: true }) };
}

/** Um terminal que sobe como o Claude Code: o shell, a confiança na pasta, os MCP, o prompt. */
class FakeStartup {
  constructor(w, { id, hang = false, agent = 'claude', flow = FLOW }) {
    Object.assign(this, { w, id, hang, agent, flow, stage: 0, reads: 0, typed: [], bad: [] });
  }
  screen() {
    if (this.hang) return SHELL;
    if (this.stage === 0 && ++this.reads >= 2) this.stage = 1;
    if (this.agent === 'codex') {
      if (this.stage === 1 && !this.upped) {
        this.upped = true;
        this.w.up(this.id, 'codex');
      }
      return this.stage === 0 ? SHELL : CODEX_READY;
    }
    if (this.stage === 0) return SHELL;
    return this.stage > this.flow.length ? READY : this.flow[this.stage - 1].screen;
  }
  type(keys) {
    this.typed.push(keys);
    const want = this.flow[this.stage - 1];
    if (!want || JSON.stringify(want.keys) !== JSON.stringify(keys)) {
      this.bad.push(keys);
      return { error: `teclas que a tela não esperava: ${keys}` };
    }
    this.stage += 1;
    if (this.stage > this.flow.length) this.w.up(this.id, this.agent);
    return { ok: true };
  }
}

function world(over = {}) {
  const files = mkHome();
  const w = {
    files,
    now: 1_000_000,
    logs: [],
    tabs: [],
    announced: [],
    ran: [],
    lanes: 0,
    emitted: 0,
    ticks: 0,
    terms: [],
    startups: new Map(),
    sessions: [],
    spaces: [
      { id: 'spA', name: 'Primeiro', named: true, machine: null, active: false },
      { id: 'spB', name: 'Outro', named: true, machine: null, active: true },
    ],
    group: null,
    hang: new Set(),
    mode: over.mode === undefined ? { mode: 'owner', executor: true, reads: true, row: 'own-dir' } : over.mode,
    runs: over.runs ?? {},
    openError: null,
  };
  /** A sessão que subiu: entra no retrato, parada, com o pid novo. */
  w.up = (id, agent = 'claude') => w.sessions.push({ id, pid: 5000 + w.sessions.length, state: 'idle', cwd: '', name: id.slice(-1), ...(agent === 'claude' ? {} : { agent }) });
  const paths = { sessions: files.dirs.sessions, projects: files.dirs.projects };
  const io = nodeIo(paths);
  io.term = {
    terminalOf: (s) => w.terms.find((t) => t.pid === s.pid)?.address ?? null,
    screen: async (address) => w.startups.get(address)?.screen() ?? null,
    type: async (address, steps) => w.startups.get(address).type(steps.map((s) => s.key)),
  };
  const ops = new Map();
  const tasks = [];
  const svc = {
    handle: (name, fn) => ops.set(name, fn),
    every: (ms, fn, name) => tasks.push({ ms, fn, name }),
    request: async (op, payload) => {
      const fn = ops.get(op);
      if (!fn) throw new Error(`pedido desconhecido: ${op}`);
      return fn(payload, { svc, sleep: svc.sleep });
    },
    lane: async (fn) => {
      w.lanes += 1;
      return fn({ cx: {}, sleep: svc.sleep });
    },
    sleep: async (ms) => {
      w.now += ms;
    },
    emit: () => {
      w.emitted += 1;
    },
    tickNow: () => {
      w.ticks += 1;
    },
    log: (line) => w.logs.push(line),
    clock: { setTimeout: () => 1 },
    io,
    get snap() {
      return { sessions: w.sessions };
    },
    get mode() {
      return w.mode;
    },
    executor: { run: async (session, action, job) => (w.ran.push({ id: session.id, action, job }), { ok: true }) },
    groupOf: (sid) => (w.group?.members.some((m) => m.sessionId === sid) ? w.group : null),
  };
  const deps = {
    now: () => w.now,
    terminals: () => w.terms,
    spaces: () => w.spaces,
    shownSpace: () => 'spB',
    openTab: ({ space, folder, argv, name }) => {
      if (w.openError) throw new Error(w.openError);
      const id = argv.at(-1);
      const address = `t${w.terms.length + 10}`;
      w.tabs.push({ space, folder, argv, name });
      w.terms.push({ address, argv, state: 'running', labels: { 'herdr.space': space, 'herdr.tab': `tb${address}` } });
      w.startups.set(address, new FakeStartup(w, { id, hang: w.hang.has(id), agent: argv[0] === 'codex' ? 'codex' : 'claude' }));
    },
    agentRun: async (key) => w.runs[key] ?? null,
    homeDir: files.home,
  };
  w.svc = svc;
  w.core = createReopen(svc, deps);
  w.task = (part) => tasks.find((t) => t.name.includes(part)).fn({ cx: {}, sleep: svc.sleep, svc });
  /** Anda o serviço: uma aba por tique de abrir e uma leitura por tique da subida (a cada 0,9 s) até `until()`. */
  w.pump = async (until, max = 80) => {
    for (let i = 0; i < max; i++) {
      await w.task('abrir');
      await w.task('subida');
      w.now += 900;
      if (until()) return true;
    }
    return false;
  };
  w.item = (id) => w.svc.reopen.state().items.find((i) => i.sessionId === id);
  w.live = (sid, space = 'spA', agent = null) => {
    w.sessions.push({ id: sid, pid: 100 + w.sessions.length, state: 'idle', cwd: '', name: sid.slice(-1), ...(agent ? { agent } : {}) });
    w.terms.push({ address: `t${sid.slice(-1)}`, pid: w.sessions.at(-1).pid, state: 'running', labels: { 'herdr.space': space } });
  };
  w.setGroup = (members, leader, extra = {}) => {
    w.group = { id: 'g_pagamentos', name: 'Pagamentos', color: 'teal', members, leader, ...extra };
    w.svc.handle('group.announce', async ({ id }) => (w.announced.push(id), { announced: 2 }));
  };
  return w;
}

const members = (...ids) => ids.map((sessionId, i) => ({ sessionId, peer: ['lider', 'alfa', 'beta', 'gama'][i], title: ['Líder', 'Alfa', 'Beta', 'Gama'][i], agent: null }));

// ── Uma sessão ─────────────────────────────────────────────────────────────────────────────────────
test('reabrir uma sessão: a aba cai no espaço do líder, na pasta do transcript, com o --resume e o nome da sessão', async () => {
  const w = world();
  try {
    const dir = w.files.folder('pagamentos');
    w.files.transcript(A, dir);
    w.setGroup(members(L, A), L);
    w.live(L, 'spA');
    const r = await w.svc.request('reopen', { sessionId: A, name: 'Alfa' });
    assert.deepEqual(r, { ok: true });
    assert.equal(w.item(A).phase, 'queued');
    await w.task('abrir');
    assert.deepEqual(w.tabs, [{ space: 'spA', folder: dir, argv: ['claude', '--resume', A], name: 'Alfa' }]);
    assert.equal(w.item(A).phase, 'starting');
    assert.match(w.logs.join('\n'), /o do líder/);
  } finally {
    w.files.clean();
  }
});

test('a subida: responde à confiança na pasta e aos MCP, pela digitação única, e avisa o grupo uma vez quando volta', async () => {
  const w = world();
  try {
    w.files.transcript(A, w.files.folder('pagamentos'));
    w.setGroup(members(L, A), L);
    w.live(L, 'spA');
    await w.svc.request('reopen', { sessionId: A, name: 'Alfa' });
    assert.ok(await w.pump(() => w.item(A).phase === 'done'), `parou em ${w.item(A).phase}: ${w.item(A).error}`);
    const startup = [...w.startups.values()][0];
    // as teclas do startupStep: sobe até "Yes" e confirma; desce até "Enable selected" e confirma (nunca o Enter direto)
    assert.deepEqual(startup.typed, [['down', 'enter'], ['down', 'down', 'enter']]);
    assert.equal(startup.bad.length, 0);
    assert.equal(w.lanes, 2, 'cada resposta vai pela digitação única');
    assert.deepEqual(w.item(A).answered, ['trust', 'mcp']);
    assert.deepEqual(w.announced, ['g_pagamentos'], 'o grupo é anunciado de novo uma vez');
    assert.match(itemStatus(w.item(A)).text, /reaberta \(respondi os servidores MCP ligados, confiar na pasta\)|reaberta \(respondi confiar na pasta, os servidores MCP ligados\)/);
  } finally {
    w.files.clean();
  }
});

test('a pasta: a do registro, senão a do último cwd do transcript', async () => {
  const w = world();
  try {
    const fromRegistry = w.files.folder('do-registro');
    const fromTranscript = w.files.folder('do-transcript');
    w.files.transcript(A, fromTranscript);
    w.files.registry(A, fromRegistry);
    w.files.transcript(B, fromTranscript);
    w.setGroup(members(L, A, B), L);
    w.live(L);
    await w.svc.request('reopen', { sessionId: A });
    await w.svc.request('reopen', { sessionId: B });
    await w.task('abrir');
    await w.task('abrir');
    assert.equal(w.tabs.find((t) => t.argv.includes(A)).folder, fromRegistry);
    assert.equal(w.tabs.find((t) => t.argv.includes(B)).folder, fromTranscript);
  } finally {
    w.files.clean();
  }
});

test('o que não abre diz por quê, e nada é aberto', async () => {
  const w = world();
  try {
    const gone = path.join(w.files.home, 'sumiu');
    w.files.transcript(A, gone);
    w.files.transcript(B, w.files.folder('b'));
    w.setGroup([...members(L, A, B), { sessionId: uuid(9), peer: null, handle: 'agy-1', title: 'Agy', agent: 'agy' }], L);
    w.live(L);
    // a sessão já no ar
    assert.deepEqual(await w.svc.request('reopen', { sessionId: L }), { error: T.err.online });
    // a pasta sumiu (dentro da pasta de casa: o app deixa conferir)
    assert.deepEqual(await w.svc.request('reopen', { sessionId: A }), { error: T.err.noFolder(gone) });
    // sem conversa
    assert.deepEqual(await w.svc.request('reopen', { sessionId: uuid(7) }), { error: T.err.noTranscript });
    // o Antigravity não retoma
    assert.deepEqual(await w.svc.request('reopen', { sessionId: uuid(9) }), { error: T.err.unsupported('agy') });
    // o id que não é um id
    assert.deepEqual(await w.svc.request('reopen', { sessionId: 'x & del' }), { error: T.err.badId });
    assert.equal(w.tabs.length, 0);
    assert.equal(w.item(A).phase, 'failed');
    assert.equal(w.item(A).error, T.err.noFolder(gone));
    // o app recusar a aba: falha, com o motivo
    w.openError = 'sem espaço';
    await w.svc.request('reopen', { sessionId: B });
    await w.task('abrir');
    assert.equal(w.item(B).phase, 'failed');
    assert.equal(w.item(B).error, T.err.openFailed('sem espaço'));
  } finally {
    w.files.clean();
  }
});

test('o modo parado não abre nada; o espelho abre (D6: reabrir não grava nos arquivos do Electron)', async () => {
  const parked = world({ mode: { mode: 'parked', executor: false, row: 'parked' } });
  const mirror = world({ mode: { mode: 'mirror', executor: true, writes: false, row: 'electron-open' } });
  const loading = world({ mode: null });
  try {
    for (const w of [parked, mirror, loading]) {
      w.files.transcript(A, w.files.folder('a'));
      w.setGroup(members(L, A), L);
      w.live(L);
    }
    assert.deepEqual(await parked.svc.request('reopen', { sessionId: A }), { error: T.err.parked });
    assert.deepEqual(await loading.svc.request('reopen', { sessionId: A }), { error: T.err.loading });
    assert.deepEqual(await mirror.svc.request('reopen', { sessionId: A }), { ok: true });
    await mirror.task('abrir');
    assert.equal(mirror.tabs.length, 1);
    assert.equal(parked.tabs.length + loading.tabs.length, 0);
    // o mod só tem como ler os arquivos do Electron: o io que a parte recebe não tem como gravar
    assert.equal('write' in mirror.svc.io, false);
  } finally {
    for (const w of [parked, mirror, loading]) w.files.clean();
  }
});

test('a mesma sessão não abre duas vezes enquanto a primeira anda', async () => {
  const w = world();
  try {
    w.files.transcript(A, w.files.folder('a'));
    w.setGroup(members(L, A), L);
    w.live(L);
    assert.deepEqual(await w.svc.request('reopen', { sessionId: A }), { ok: true });
    assert.deepEqual(await w.svc.request('reopen', { sessionId: A }), { ok: true, already: true });
    await w.task('abrir');
    await w.task('abrir');
    assert.equal(w.tabs.length, 1);
    assert.deepEqual(await w.svc.request('reopen', { sessionId: A }), { ok: true, already: true });
  } finally {
    w.files.clean();
  }
});

test('90 s sem ver o prompt: falha com o que foi respondido, e o grupo não é avisado', async () => {
  const w = world();
  try {
    w.files.transcript(A, w.files.folder('a'));
    w.setGroup(members(L, A), L);
    w.live(L);
    w.hang.add(A);
    await w.svc.request('reopen', { sessionId: A });
    assert.ok(await w.pump(() => w.item(A).phase === 'failed', 200));
    assert.equal(w.item(A).error, T.err.noPrompt(STARTUP_MS / 1000, ''));
    assert.ok(w.now - 1_000_000 >= STARTUP_MS);
    assert.deepEqual(w.announced, []);
    // tentar de novo (o botão vira "Tentar de novo") abre outra aba
    assert.equal(reopenModel({ member: { sessionId: A, name: 'Alfa', online: false }, state: w.svc.reopen.state() }).label, T.retry);
    w.hang.delete(A);
    assert.deepEqual(await w.svc.request('reopen', { sessionId: A }), { ok: true });
    await w.task('abrir');
    assert.equal(w.tabs.length, 2);
  } finally {
    w.files.clean();
  }
});

test('a aba fechada à mão antes de a sessão subir acaba o trabalho', async () => {
  const w = world();
  try {
    w.files.transcript(A, w.files.folder('a'));
    w.setGroup(members(L, A), L);
    w.live(L);
    w.hang.add(A);
    await w.svc.request('reopen', { sessionId: A });
    await w.task('abrir');
    w.terms.pop();
    await w.task('subida');
    assert.equal(w.item(A).phase, 'failed');
    assert.equal(w.item(A).error, T.err.tabClosed);
  } finally {
    w.files.clean();
  }
});

// ── Todas ──────────────────────────────────────────────────────────────────────────────────────────
test('reabrir todas: o líder primeiro, depois pelo nome, uma aba por vez; os que já estão no ar ficam de fora; um aviso só', async () => {
  const w = world();
  try {
    for (const id of [L, A, B, C]) w.files.transcript(id, w.files.folder('p'));
    w.setGroup(members(L, A, B, C), L);
    w.live(C, 'spA');
    const r = await w.svc.request('reopen.all', {
      groupId: 'g_pagamentos',
      members: [
        { sessionId: B, name: 'Beta' },
        { sessionId: C, name: 'Gama' },
        { sessionId: A, name: 'Alfa' },
        { sessionId: L, name: 'Zeta líder' },
      ],
    });
    assert.deepEqual(r, { ok: true, queued: 3, skipped: [C], failed: 0 });
    await w.task('abrir');
    assert.equal(w.tabs.length, 1, 'uma aba por tique');
    await w.task('abrir');
    await w.task('abrir');
    assert.deepEqual(
      w.tabs.map((t) => t.argv.at(-1)),
      [L, A, B],
      'o líder primeiro, depois Alfa e Beta pelo nome',
    );
    // o estado já fala do lote
    assert.equal(w.svc.reopen.state().batches.length, 1);
    assert.equal(reopenModel({ group: { id: 'g_pagamentos', name: 'Pagamentos', roster: [{ sessionId: L, online: false, name: 'L' }, { sessionId: A, online: false, name: 'A' }, { sessionId: B, online: false, name: 'B' }] }, state: w.svc.reopen.state() }).busy, true);
    assert.ok(await w.pump(() => [L, A, B].every((id) => w.item(id).phase === 'done'), 300), JSON.stringify(w.svc.reopen.state().items.map((i) => [i.name, i.phase, i.error])));
    assert.deepEqual(w.announced, ['g_pagamentos'], 'o grupo é anunciado uma vez, depois de todos voltarem');
    assert.equal(w.tabs.every((t) => t.space === 'spA'), true);
  } finally {
    w.files.clean();
  }
});

test('reabrir todas: quem não abre não impede os outros, e o aviso vai só se alguém voltou', async () => {
  const w = world();
  try {
    w.files.transcript(A, w.files.folder('a'));
    w.setGroup(members(L, A, B), L);
    const r = await w.svc.request('reopen.all', { groupId: 'g_pagamentos', members: [{ sessionId: A, name: 'Alfa' }, { sessionId: B, name: 'Beta' }] });
    assert.deepEqual(r, { ok: true, queued: 1, skipped: [], failed: 1 });
    assert.equal(w.item(B).error, T.err.noTranscript);
    assert.ok(await w.pump(() => w.item(A).phase === 'done', 300));
    assert.equal(w.announced.length, 1);
    // ninguém abriu: nada a avisar
    const none = world();
    try {
      none.setGroup(members(L, A), L);
      assert.equal((await none.svc.request('reopen.all', { groupId: 'g_pagamentos', members: [{ sessionId: A }] })).queued, 0);
      await none.pump(() => false, 5);
      assert.deepEqual(none.announced, []);
      assert.deepEqual(await none.svc.request('reopen.all', { groupId: 'g_pagamentos', members: [] }), { error: T.err.nothing });
    } finally {
      none.files.clean();
    }
  } finally {
    w.files.clean();
  }
});

// ── O aviso de volta ───────────────────────────────────────────────────────────────────────────────
test('sem o pedido group.announce do G1, o aviso vai pelo executor: o aviso exato de cada um que está no ar', async () => {
  const w = world();
  try {
    w.files.transcript(A, w.files.folder('a'));
    w.setGroup(members(L, A), L);
    w.svc.handle('group.announce', async () => {
      throw new Error('pedido desconhecido: group.announce');
    });
    w.live(L);
    await w.svc.request('reopen', { sessionId: A });
    assert.ok(await w.pump(() => w.item(A).phase === 'done', 300));
    assert.deepEqual(w.ran.map((r) => r.id).sort(), [L, A].sort());
    for (const r of w.ran) {
      assert.equal(r.action.kind, 'text');
      assert.equal(r.action.text, announcement(w.group, r.id));
      assert.deepEqual(r.job, { source: { kind: 'group', groupId: 'g_pagamentos', what: 'announce' } });
    }
  } finally {
    w.files.clean();
  }
});

// ── O espaço ───────────────────────────────────────────────────────────────────────────────────────
/** Abre a sessão A num mundo novo, preparado por `setup`, e diz em que espaço a aba caiu (ou o erro). */
async function spaceOfTab(setup) {
  const w = world();
  try {
    w.files.transcript(A, w.files.folder('a'));
    w.setGroup(members(L, A, B), L);
    setup(w);
    const r = await w.svc.request('reopen', { sessionId: A });
    if (r.error) return r.error;
    await w.task('abrir');
    return w.tabs[0].space;
  } finally {
    w.files.clean();
  }
}

test('o espaço do grupo: o do líder; a maioria dos membros; o rótulo; o nome do grupo; o que está à vista', async () => {
  const x = { sessionId: uuid(5), peer: 'x', title: 'X' };
  const y = { sessionId: uuid(6), peer: 'y', title: 'Y' };
  // o do líder, mesmo com mais membros em outro espaço
  assert.equal(
    await spaceOfTab((w) => {
      w.setGroup([...members(L, A, B), x, y], L);
      w.live(L, 'spA');
      w.live(B, 'spB');
      w.live(x.sessionId, 'spB');
    }),
    'spA',
  );
  // o líder fora do ar: o da maioria dos membros no ar
  assert.equal(
    await spaceOfTab((w) => {
      w.spaces.push({ id: 'spC', name: 'Terceiro', named: true, machine: null, active: false });
      w.setGroup([...members(L, A, B), x, y], L);
      w.live(B, 'spC');
      w.live(x.sessionId, 'spC');
      w.live(y.sessionId, 'spA');
    }),
    'spC',
  );
  // o grupo todo fechado: o terminal que ainda leva o rótulo terminus.group
  assert.equal(await spaceOfTab((w) => w.terms.push({ address: 'tx', state: 'running', labels: { 'herdr.space': 'spA', 'terminus.group': 'g_pagamentos' } })), 'spA');
  // o espaço com o nome do grupo (o que o G2 cria para um grupo novo)
  assert.equal(await spaceOfTab((w) => w.spaces.push({ id: 'spC', name: 'Pagamentos', named: true, machine: null, active: false })), 'spC');
  // sem nada disso: o espaço à vista; o de outra máquina nunca vale
  assert.equal(await spaceOfTab(() => {}), 'spB');
  assert.equal(await spaceOfTab((w) => w.spaces.push({ id: 'spR', name: 'Pagamentos', named: true, machine: 'vps', active: false })), 'spB');
  // sem espaço nenhum: um erro claro
  assert.equal(await spaceOfTab((w) => (w.spaces.length = 0)), T.err.noSpace);
});

// ── O Codex ────────────────────────────────────────────────────────────────────────────────────────
test('o Codex: a pasta do rollout e o argv `codex --no-daemon resume <id>`; pronto com a caixa "›" à vista', async () => {
  const w = world({ runs: { codex: ['codex', '--no-daemon'] } });
  try {
    const dir = w.files.folder('codex');
    w.files.rollout(A, dir);
    w.setGroup([{ sessionId: L, peer: 'lider', title: 'Líder' }, { sessionId: A, peer: null, handle: 'codex-1', title: 'Codex', agent: 'codex' }], L);
    w.live(L);
    assert.deepEqual(await w.svc.request('reopen', { sessionId: A }), { ok: true });
    await w.task('abrir');
    assert.deepEqual(w.tabs[0], { space: 'spA', folder: dir, argv: ['codex', '--no-daemon', 'resume', A], name: 'Codex' });
    assert.ok(await w.pump(() => w.item(A).phase === 'done', 300), w.item(A).error);
    assert.deepEqual(w.announced, ['g_pagamentos']);
    // um rollout que não existe
    assert.deepEqual(await w.svc.request('reopen', { sessionId: uuid(8), agent: 'codex' }), { error: T.err.noRollout });
  } finally {
    w.files.clean();
  }
});

// ── Funções pequenas ───────────────────────────────────────────────────────────────────────────────
test('rótulos do núcleo, o argv de retomar e a pasta de um rollout do Codex', () => {
  assert.equal(labelOf({ labels: { 'herdr.space': 'sp1' } }, 'herdr.space'), 'sp1');
  assert.equal(labelOf({ labels: ['a=b', 'herdr.space=sp2'] }, 'herdr.space'), 'sp2');
  assert.equal(labelOf({}, 'herdr.space'), null);
  assert.deepEqual(resumeArgv('claude', A), ['claude', '--resume', A]);
  assert.deepEqual(resumeArgv('claude', A, ['meu-claude']), ['meu-claude', '--resume', A]);
  assert.deepEqual(resumeArgv('codex', A), ['codex', '--no-daemon', 'resume', A]);
  assert.equal(cwdFromRollout([JSON.stringify({ type: 'session_meta', payload: { cwd: 'C:\\a' } }), 'lixo', JSON.stringify({ type: 'turn_context', payload: { cwd: 'C:\\b' } })].join('\n')), 'C:\\b');
  assert.equal(cwdFromRollout(''), null);
});

test('o estado avisa as telas a cada mudança, com um tique no máximo a cada 0,8 s', async () => {
  const w = world();
  try {
    w.files.transcript(A, w.files.folder('a'));
    w.setGroup(members(L, A), L);
    w.live(L);
    const v0 = w.svc.reopen.version();
    await w.svc.request('reopen', { sessionId: A });
    await w.task('abrir');
    assert.ok(w.svc.reopen.version() > v0);
    assert.ok(w.emitted >= 2);
    assert.equal(w.ticks, 1, 'as duas mudanças seguidas pedem um tique só');
    assert.equal((await w.svc.request('reopen.state')).items.length, 1);
  } finally {
    w.files.clean();
  }
});

// ── A tela (o modelo) ──────────────────────────────────────────────────────────────────────────────
test('o modelo da tela: o botão de um membro fora do ar, o de "todas" e o das fechadas', () => {
  const off = { sessionId: A, name: 'Alfa', agent: null, online: false };
  const on = { sessionId: L, name: 'Líder', online: true, leader: true };
  assert.equal(reopenModel({ member: on }), null, 'quem está no ar não tem o botão');
  const one = reopenModel({ member: off, group: { id: 'g1' } });
  assert.deepEqual(
    { label: one.label, busy: one.busy, disabled: one.disabled, request: one.request },
    { label: 'Reabrir', busy: false, disabled: false, request: { op: 'reopen', payload: { sessionId: A, groupId: 'g1', name: 'Alfa', agent: null } } },
  );
  assert.equal(one.status.text, T.offline);
  const all = reopenModel({ group: { id: 'g1', roster: [off, { ...off, sessionId: B, name: 'Beta' }] } });
  assert.equal(all.label, 'Reabrir todas (2)');
  assert.deepEqual(all.request.payload.members.map((m) => m.sessionId), [A, B]);
  const some = reopenModel({ group: { id: 'g1', roster: [off, on] } });
  assert.equal(some.label, 'Reabrir as fechadas (1)');
  assert.equal(reopenModel({ group: { id: 'g1', roster: [on] } }), null, 'sem fechadas, sem botão');
  // o Antigravity não retoma: o botão fica desligado, dizendo por quê; e não entra na conta de "todas"
  const agy = { sessionId: B, name: 'Agy', agent: 'agy', online: false };
  assert.equal(reopenModel({ member: agy }).disabled, true);
  assert.equal(reopenModel({ member: agy }).why, T.err.unsupported('agy'));
  assert.equal(reopenModel({ group: { id: 'g1', roster: [on, agy] } }), null);
  // o modo parado desliga o botão
  assert.equal(reopenModel({ member: off, mode: { executor: false } }).why, T.err.parked);
  assert.equal(reopenModel({ member: off, mode: { executor: true } }).disabled, false);
});

test('o modelo da tela: o andamento de um lote e o resultado', () => {
  const roster = [
    { sessionId: L, name: 'Líder', online: false },
    { sessionId: A, name: 'Alfa', online: false },
    { sessionId: B, name: 'Beta', online: false },
  ];
  const item = (sessionId, phase, extra = {}) => ({ sessionId, groupId: 'g1', batch: 'b1', name: sessionId === L ? 'Líder' : sessionId === A ? 'Alfa' : 'Beta', phase, answered: [], at: 10, ...extra });
  const mid = reopenModel({ group: { id: 'g1', roster }, state: { items: [item(L, 'starting'), item(A, 'opening'), item(B, 'queued')] } });
  assert.equal(mid.busy, true);
  assert.equal(mid.label, T.reopenAllBusy(2, 3));
  assert.equal(mid.status.text, T.progress(2, 3, 'Alfa'));
  const waiting = reopenModel({ group: { id: 'g1', roster }, state: { items: [item(L, 'starting'), item(A, 'ready'), item(B, 'back')] } });
  assert.equal(waiting.label, T.reopenAllBusy(3, 3));
  assert.equal(waiting.status.text, T.phase.starting);
  // um membro já no ar ainda conta enquanto o lote anda
  const rejoined = [{ ...roster[0], online: true }, roster[1], roster[2]];
  assert.equal(reopenModel({ group: { id: 'g1', roster: rejoined }, state: { items: [item(L, 'ready'), item(A, 'queued'), item(B, 'queued')] } }).busy, true);
  // o resultado: todos voltaram, ou algum falhou
  const ok = reopenModel({ group: { id: 'g1', roster }, state: { items: [item(L, 'done'), item(A, 'done'), item(B, 'done')] } });
  assert.deepEqual({ text: ok.status.text, ok: ok.status.ok }, { text: T.allDone(3, 0), ok: true });
  const bad = reopenModel({ group: { id: 'g1', roster }, state: { items: [item(L, 'done'), item(A, 'failed', { error: 'sem conversa' }), item(B, 'done')] } });
  assert.equal(bad.status.bad, true);
  assert.match(bad.status.text, /2 de 3 reabertas; 1 não abriram: Alfa, sem conversa/);
  // as frases de cada fase de um membro
  assert.equal(itemStatus(item(A, 'starting', { answered: ['trust'] })).text, T.phase.startingAnswered('confiar na pasta'));
  assert.equal(itemStatus(item(A, 'failed', { error: 'x' })).bad, true);
  assert.equal(itemStatus(null), null);
});

// ── O contrato com o serviço ───────────────────────────────────────────────────────────────────────
test('o que a parte usa do serviço existe no serviço de verdade, e ela se liga como as outras partes', async () => {
  const { createService } = await import('../defaults/mods/terminus/service.js');
  const files = mkHome();
  try {
    const started = [];
    const unit = { name: 'reopen', start: (svc) => started.push(createReopen(svc, { terminals: () => [], spaces: () => [], homeDir: files.home })) };
    const real = createService({ units: [unit] });
    assert.equal(started.length, 1);
    for (const k of ['handle', 'every', 'request', 'lane', 'sleep', 'emit', 'tickNow', 'log']) assert.equal(typeof real[k], 'function', k);
    assert.equal(typeof real.clock.setTimeout, 'function');
    assert.equal(typeof real.reopen.state, 'function');
  } finally {
    files.clean();
  }
});
