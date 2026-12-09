// Terminus: o miolo do pacote S4 (units/agents-core.js) com um serviço de mentira, um disco de verdade (pastas
// temporárias) e terminais de mentira que reagem às teclas como a caixa do Codex e a do Antigravity: as sessões no
// retrato (com a aba e o "responde por aqui"), as respostas (Codex, OpenCode pelo plugin, Antigravity), a troca de
// modelo do Antigravity, o motor (engine.js, setExtra) e o executor (executor.js, os ramos do Antigravity).
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createAgents, terminalForPid } from '../defaults/mods/terminus/units/agents-core.js';
import { createStore } from '../defaults/mods/terminus/engine.js';
import { createExecutor, createLane, createTyped } from '../defaults/mods/terminus/executor.js';
import { T } from '../defaults/mods/terminus/texts/agents.js';
import { nodeIo } from './node-io.mjs';
import { ID, meta, started, ctx, tokens, done, ask, jsonl, tmpdir, put, diskHost, filetime } from './agents-fakes.mjs';

const MIN = 60_000;
const RULE = '─'.repeat(120);

/** A caixa do Codex: "›" com o texto; o Enter manda (o primeiro pode ser engolido) e esvazia. */
class CodexBox {
  constructor() {
    Object.assign(this, { input: '', sent: [], keys: [] });
  }
  lines() {
    return ['• feito', '', `› ${this.input || 'Ask Codex to do anything'}`, '', '  gpt-5.6 high · 80% left'];
  }
  type(steps) {
    for (const s of steps) {
      if (typeof s.text === 'string') this.input += s.text;
      else if (s.key === 'enter') {
        this.keys.push('enter');
        if (this.input) this.sent.push(this.input);
        this.input = '';
      } else if (s.key) this.keys.push(s.key);
    }
  }
}

/** A caixa do Antigravity: entre duas réguas, com ">"; ou o pedido de permissão na tela. */
class AgyBox {
  constructor({ perm = null } = {}) {
    Object.assign(this, { input: '', sent: [], keys: [], perm });
  }
  lines() {
    if (this.perm) return this.perm;
    return ['Antigravity CLI 1.2.15', RULE, `>${this.input ? ` ${this.input}` : ''}`, RULE, '? for shortcuts'];
  }
  type(steps) {
    for (const s of steps) {
      if (typeof s.text === 'string') this.input += s.text;
      else if (s.key === 'enter') {
        this.keys.push('enter');
        if (this.input) this.sent.push(this.input);
        this.input = '';
        this.perm = null;
      } else if (s.key) this.keys.push(s.key);
    }
  }
}

const PERM = [
  '● Bash(Get-ChildItem -Path "C:\\Users\\ana\\site") (ctrl+o to',
  'expand)',
  'Requesting permission for:',
  '   Get-ChildItem -Path "C:\\Users\\ana\\site"',
  'Run this command?',
  '> 1. Yes, run command',
  '  2. Yes, and always allow in this conversation',
  '  3. Yes, and always allow (Persist to settings.json)',
  '  4. No, cancel',
  '  ↑/↓ Navigate · tab Amend · ctrl+g edit/expand command',
];

/** O term.js de mentira: cada endereço é uma caixa. */
function fakeTerm(boxes) {
  return {
    screen: async (address) => boxes[address]?.lines() ?? null,
    type: async (address, steps) => {
      if (!boxes[address]) return { error: 'não achei o terminal' };
      boxes[address].type(steps);
      return { ok: true };
    },
    terminalOf: () => null,
  };
}

/** O serviço de mentira, com o contrato de units.js que a parte usa. */
function fakeSvc({ dataDir, term }) {
  const handlers = new Map();
  const listeners = new Map();
  const logs = [];
  let chain = Promise.resolve();
  const svc = {
    logs,
    ticks: 0,
    snap: null,
    io: { paths: { dataDir }, term, fetchJson: async () => null },
    log: (l) => logs.push(l),
    sleep: (ms) => new Promise((res) => setTimeout(res, Math.min(ms, 3))),
    lane: (fn) => {
      const run = chain.then(() => fn({ sleep: svc.sleep }));
      chain = run.catch(() => null);
      return run;
    },
    every: () => () => {},
    handle: (name, fn) => handlers.set(name, fn),
    request: (op, payload) => Promise.resolve(handlers.get(op)(payload, {})),
    on: (name, fn) => (listeners.has(name) ? listeners.get(name).add(fn) : listeners.set(name, new Set([fn]))),
    emit: (name, data) => [...(listeners.get(name) ?? [])].forEach((fn) => fn(data)),
    tickNow: () => {
      svc.ticks += 1;
    },
    typed: createTyped(),
    engine: { setExtra(fn) { this.extra = fn; } },
    executor: { attach(h) { this.hooks = h; } },
  };
  return svc;
}

/** Um mundo: a casa (com o Codex, a statusline do agy, o plugin do OpenCode), os processos e as abas. */
function world(t, { now = Date.now(), boxes = {}, terminals = [], rows = [], procs = {}, exec = null } = {}) {
  const home = tmpdir(t);
  const dataDir = path.join(home, 'dados');
  fs.mkdirSync(dataDir, { recursive: true });
  const read = diskHost({ home, windows: true, procs, exec });
  const svc = fakeSvc({ dataDir, term: fakeTerm(boxes) });
  const removed = [];
  const host = {
    read,
    now: () => now,
    random: () => 0.5,
    processList: async () => rows,
    terminals: () => terminals,
    writeFileIf: async (file, text, expected) => {
      const cur = (() => {
        try {
          const st = fs.statSync(file);
          return { size: st.size, mtime: Math.floor(st.mtimeMs) };
        } catch {
          return null;
        }
      })();
      const same = expected === null ? cur === null : cur && cur.size === expected.size && cur.mtime === expected.mtime;
      if (!same) return { stale: true, current: cur };
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      return { ok: true };
    },
    removeFile: async (file) => {
      removed.push(file);
      fs.rmSync(file, { force: true });
    },
  };
  const agents = createAgents(svc, host);
  const look = async (at = now) => {
    await agents.scan();
    const v = agents.view(at);
    svc.snap = { sessions: v.sessions };
    return v;
  };
  return { home, dataDir, svc, host, agents, removed, look, boxes };
}

/** O Codex com o rollout de uma pasta, aberto na aba t1 (o codex.exe 500, filho do shell 50). */
function codexWorld(t, events, { inTab = true, boxes = { t1: new CodexBox() } } = {}) {
  const now = Date.now();
  const w = world(t, {
    now,
    boxes,
    rows: [
      { pid: 500, ppid: 50, name: 'codex.exe', exe: 'C:\\npm\\codex.exe' },
      { pid: 50, ppid: 1, name: 'pwsh.exe', exe: 'C:\\pwsh.exe' },
    ],
    procs: { 500: { start: filetime(now - 10 * MIN) } },
    terminals: inTab ? [{ address: 't1', state: 'live', pid: 50, foreground: { pid: 500, cwd: 'C:\\work\\a' } }] : [],
  });
  const ch = path.join(w.home, '.codex');
  const d = new Date(now);
  const day = path.join(ch, 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
  put(path.join(ch, 'thread-writer-locks', `${ID}.lock`), '', now - 9 * MIN);
  put(path.join(day, `rollout-x-${ID}.jsonl`), jsonl([meta(ID, new Date(now - 9 * MIN).toISOString(), 'C:\\work\\a'), ...events]), now - MIN);
  return { ...w, now };
}

test('a aba de um processo: o terminal dele, com ele na frente, ou o de um pai (o codex.exe nasce de um node)', () => {
  const list = [{ address: 't1', pid: 10, foreground: { pid: 11 } }, { address: 't2', pid: 20 }];
  const parents = new Map([[12, 11], [13, 12], [30, 1]]);
  assert.equal(terminalForPid(11, list, parents)?.address, 't1');
  assert.equal(terminalForPid(13, list, parents)?.address, 't1', 'sobe pelos pais');
  assert.equal(terminalForPid(20, list, parents)?.address, 't2');
  assert.equal(terminalForPid(30, list, parents), null);
});

test('o Codex no retrato: a pergunta, a aba, os limites da conta, o status; responder digita o número e a pergunta some', async (t) => {
  const w = codexWorld(t, [started, ctx, tokens, ask]);
  const v = await w.look();
  const s = v.sessions.find((x) => x.id === ID);
  assert.equal(s.agent, 'codex');
  assert.equal(s.state, 'waiting');
  assert.equal(s.pending.kind, 'question');
  assert.deepEqual(s.where, { terminal: 't1', canAnswer: true });
  assert.equal(v.accounts.length, 1);
  assert.equal(v.accounts[0].agent, 'codex');
  assert.equal(v.accounts[0].plan, 'plus');
  assert.equal(w.svc.engine.extra(w.now).sessions[0].id, ID, 'o motor recebe as sessões pelo setExtra');
  assert.equal(typeof w.svc.executor.hooks.agyModel, 'function', 'o executor recebe o modelo do Antigravity');
  const r = await w.svc.request('agents.answer', { sessionId: ID, answer: { key: 'call_1', answers: [{ option: 1 }] } });
  assert.deepEqual(r, { ok: true });
  assert.equal(w.boxes.t1.input, '2', 'o número da opção (Verde)');
  assert.equal(w.agents.view(w.now).sessions[0].pending, null, 'respondida: não volta enquanto o arquivo não alcança');
  assert.ok(w.svc.logs.some((l) => /resposta a .*Codex, question/.test(l)));
});

test('o Codex: a resposta escrita vai na caixa e o Enter; com rascunho do dono, não digita; fora da aba, só aparece', async (t) => {
  const w = codexWorld(t, [started, ctx, tokens, done]);
  await w.look();
  const s = w.svc.snap.sessions[0];
  assert.equal(s.pending.kind, 'reply');
  w.boxes.t1.input = 'revise o login antes';
  const draft = await w.agents.answer(ID, { key: s.pending.key, text: 'Pode apagar' });
  assert.equal(draft.error, T.err.codexDraft);
  assert.equal(w.boxes.t1.input, 'revise o login antes', 'o rascunho ficou como estava');
  w.boxes.t1.input = '';
  const ok = await w.agents.answer(ID, { key: s.pending.key, text: 'Pode apagar' });
  assert.deepEqual(ok, { ok: true });
  assert.deepEqual(w.boxes.t1.sent, ['Pode apagar']);
  // fora das abas do Terminus: o cartão só mostra (canAnswer false), e responder diz por quê
  const out = codexWorld(t, [started, ctx, tokens, done], { inTab: false });
  await out.look();
  assert.deepEqual(out.svc.snap.sessions[0].where, { terminal: null, canAnswer: false });
  assert.equal((await out.agents.answer(ID, { text: 'oi' })).error, T.err.outside('Codex'));
});

test('o OpenCode responde pelo plugin: o pedido na caixa dele, a resposta lida e apagada; sem plugin, o pedido sai', async (t) => {
  const now = Date.now();
  const w = world(t, { now, procs: { 45773: {} } });
  const feeds = path.join(w.dataDir, 'opencode', 'feeds');
  const replies = path.join(w.dataDir, 'opencode', 'replies');
  put(path.join(feeds, 'ses_f174.json'), JSON.stringify({ v: 2, id: 'ses_f174', pid: 45773, directory: '/Users/p/site', title: 'teste', status: 'busy', updatedAt: now, question: { id: 'que_1', questions: [{ question: 'Qual cor?', options: [{ label: 'Azul' }, { label: 'Verde' }] }], at: now } }));
  // no espelho (D1) a caixa do plugin é do Electron: o novo não responde nem grava lá
  w.svc.mode = { mode: 'mirror', writes: false };
  let v = await w.look();
  let s = v.sessions.find((x) => x.agent === 'opencode');
  assert.deepEqual(s.where, { terminal: null, canAnswer: false }, 'no espelho quem responde o OpenCode é o Electron');
  const mirror = await w.agents.answer('ses_f174', { key: 'que_1', answers: [{ option: 1 }] });
  assert.match(String(mirror.error), /Electron/);
  assert.equal(fs.existsSync(replies) ? fs.readdirSync(replies).length : 0, 0, 'nada gravado na caixa no espelho');
  // no dono, responde pelo plugin, de onde ele estiver
  w.svc.mode = { mode: 'owner', writes: true };
  v = await w.look();
  s = v.sessions.find((x) => x.agent === 'opencode');
  assert.equal(s.state, 'waiting');
  assert.deepEqual(s.where, { terminal: null, canAnswer: true }, 'fora das abas também: não há o que digitar');
  // o "plugin": pega o pedido, apaga e grava o resultado ao lado
  const seen = [];
  const plugin = setInterval(() => {
    for (const n of (fs.existsSync(replies) ? fs.readdirSync(replies) : []).filter((x) => x.endsWith('.req.json'))) {
      seen.push(JSON.parse(fs.readFileSync(path.join(replies, n), 'utf8')));
      fs.unlinkSync(path.join(replies, n));
      fs.writeFileSync(path.join(replies, n.replace('.req.json', '.done.json')), JSON.stringify({ ok: true }));
    }
  }, 2);
  const r = await w.agents.answer('ses_f174', { key: 'que_1', answers: [{ option: 1 }] });
  clearInterval(plugin);
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(seen, [{ kind: 'question', sessionID: 'ses_f174', requestID: 'que_1', answers: [['Verde']] }]);
  await new Promise((res) => setTimeout(res, 10));
  assert.deepEqual(fs.readdirSync(replies), [], 'a resposta do plugin foi apagada');
  // ninguém pega: o pedido sai e o erro diz por quê
  w.svc.snap = { sessions: [{ ...s, pending: { ...s.pending, key: 'que_2' } }] };
  const silent = await w.agents.answer('ses_f174', { answers: [{ option: 0 }] });
  assert.equal(silent.error, T.err.opencodeSilent);
  assert.deepEqual(fs.readdirSync(replies), []);
});

test('o Antigravity: a permissão pela tela (as setas e o Enter, conferindo o mesmo pedido) e a resposta escrita', async (t) => {
  const now = Date.now();
  const conv = 'f7875943-c460-46d6-8429-254bd37dbf43';
  const boxes = { t2: new AgyBox({ perm: PERM }) };
  const w = world(t, { now, boxes, procs: { 4242: {} }, rows: [{ pid: 4242, ppid: 40, name: 'agy.exe', exe: 'C:\\agy.exe' }], terminals: [{ address: 't2', state: 'live', pid: 40, foreground: { pid: 4242 } }] });
  const feed = (payload) => put(path.join(w.dataDir, 'agy', 'feed', `${conv}.json`), JSON.stringify({ receivedAt: now - 1000, agyPid: 4242, payload: { conversation_id: conv, cwd: 'C:\\site', model: { id: 'gemini-3.8-flash', display_name: 'Gemini 3.8 Flash' }, ...payload } }));
  feed({ agent_state: 'tool_use', tool_confirmation_pending: true });
  let s = (await w.look()).sessions[0];
  assert.equal(s.agent, 'agy');
  assert.equal(s.pending.kind, 'permission');
  assert.equal(s.pending.options.length, 4);
  assert.equal(s.pending.tool, 'Bash');
  // a tela mudou para outro pedido: não digita
  boxes.t2.perm = PERM.map((l) => l.replace('site', 'outra'));
  assert.equal((await w.agents.answer(conv, { key: s.pending.key, option: 3 })).error, T.err.agyChanged);
  assert.deepEqual(boxes.t2.keys, []);
  boxes.t2.perm = PERM;
  const r = await w.agents.answer(conv, { key: s.pending.key, option: 3 });
  assert.equal(r.ok, true);
  assert.equal(r.chose, 'No, cancel');
  assert.deepEqual(boxes.t2.keys, ['down', 'down', 'down', 'enter']);
  // parado, com a pergunta do fim do turno: a resposta vai na caixa
  const logs = path.join(w.home, '.gemini', 'antigravity-cli', 'brain', conv, '.system_generated', 'logs');
  put(path.join(logs, 'transcript_full.jsonl'), JSON.stringify({ step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', created_at: '2026-10-02T18:20:50Z', content: 'Pronto.\n\n**Perguntas para você:**\n1. Posso publicar?' }));
  feed({ agent_state: 'idle' });
  s = (await w.look(now + 5000)).sessions[0];
  assert.equal(s.pending.kind, 'reply');
  const reply = await w.agents.answer(conv, { key: s.pending.key, text: 'Sim, pode' });
  assert.deepEqual(reply, { ok: true });
  assert.deepEqual(boxes.t2.sent, ['Sim, pode']);
  assert.equal(w.agents.lastText(conv).text.startsWith('Pronto.'), true);
});

test('o modelo do Antigravity: o settings.json dele muda (gravação condicionada) e o retrato mostra já o novo', async (t) => {
  const now = Date.now();
  const conv = '20ac8000-bb56-402d-b299-8eb388f7ad1e';
  const w = world(t, { now, procs: { 4242: {} } });
  const settings = put(path.join(w.home, '.gemini', 'antigravity-cli', 'settings.json'), JSON.stringify({ model: 'Gemini 3.8 Flash (Medium)', effort: 'medium', theme: 'dark' }, null, 2));
  put(path.join(w.dataDir, 'agy', 'feed', `${conv}.json`), JSON.stringify({ receivedAt: now - 1000, agyPid: 4242, payload: { conversation_id: conv, cwd: 'C:\\site', agent_state: 'idle', model: { id: 'gemini-3.8-flash', display_name: 'Gemini 3.8 Flash' } } }));
  const s = (await w.look()).sessions[0];
  const r = await w.svc.executor.hooks.agyModel(s, { kind: 'model', model: 'fable', effort: 'high' });
  assert.deepEqual(r, { ok: true, model: 'Gemini 4 Argon (High)', effort: 'high' });
  assert.deepEqual(JSON.parse(fs.readFileSync(settings, 'utf8')), { model: 'Gemini 4 Argon (High)', effort: 'high', theme: 'dark' });
  const after = w.agents.view(now).sessions[0];
  assert.equal(after.model.label, 'Gemini 4 Argon');
  assert.equal(after.effort, 'high');
  // sem o arquivo: o erro do Electron
  fs.rmSync(settings);
  assert.equal((await w.agents.switchAgy(s, { kind: 'effort', effort: 'low' })).error, T.err.agySettings);
});

test('o motor: as sessões dos outros agentes entram no retrato, com os limites das contas e o status do Codex', async (t) => {
  const root = tmpdir(t);
  const p = {
    feeds: path.join(root, 'feed'),
    assistant: path.join(root, 'assistant'),
    sessions: path.join(root, 'claude', 'sessions'),
    projects: path.join(root, 'claude', 'projects'),
    claudeJson: path.join(root, 'claude.json'),
    claudeSettings: path.join(root, 'claude', 'settings.json'),
    electronState: path.join(root, 'state.json'),
  };
  for (const d of [p.feeds, p.sessions, p.projects]) fs.mkdirSync(d, { recursive: true });
  const store = createStore(nodeIo(p));
  const before = await store.tick(Date.now());
  assert.deepEqual(before.agentAccounts, []);
  const codex = { id: ID, pid: 1, agent: 'codex', name: 'Limpeza', state: 'waiting', since: 1, cwd: '/x', dirName: 'x', pending: { kind: 'question', key: 'k', questions: [] }, where: { terminal: 't1', canAnswer: true } };
  const acct = { id: 'codex:/h/.codex', agent: 'codex', name: 'Codex', plan: 'plus', observedAt: 1, windows: [{ id: 'five_hour', label: '5h', used: 10, resetsAt: null }] };
  store.setExtra(() => ({ sessions: [codex], accounts: [acct], codexStatus: { text: 'Codex CLI: lentidão', severity: 'warn' } }));
  const snap = await store.tick(Date.now());
  assert.equal(snap.sessions.length, 1);
  assert.equal(snap.sessions[0].agent, 'codex');
  assert.equal(snap.counts.waiting, 1);
  assert.deepEqual(snap.agentAccounts, [acct]);
  assert.equal(snap.codexStatus.severity, 'warn');
  // uma parte que quebra não derruba o retrato
  store.setExtra(() => {
    throw new Error('quebrou');
  });
  assert.equal((await store.tick(Date.now())).sessions.length, 0);
});

test('o executor: o texto ao Antigravity com a caixa vazia e o Enter; rascunho, trabalhando ou fora da aba, espera', async () => {
  const box = new AgyBox();
  const typed = createTyped();
  const ex = createExecutor({ lane: createLane(), term: fakeTerm({ t2: box }), typed, sleep: async () => {} });
  const agy = (o = {}) => ({ id: 'a1', pid: 4242, agent: 'agy', state: 'idle', where: { terminal: 't2', canAnswer: true }, ...o });
  assert.deepEqual(await ex.deliver(agy(), 'recado do grupo'), { ok: true });
  assert.deepEqual(box.sent, ['recado do grupo']);
  assert.ok(typed.keys('a1').has('recado do grupo'));
  assert.deepEqual(await ex.run(agy(), { kind: 'text', text: 'aviso' }), { ok: true });
  box.input = 'meu rascunho';
  const draft = await ex.deliver(agy(), 'oi');
  assert.equal(draft.retry, true);
  assert.match(draft.reason, /rascunho/);
  assert.equal(box.input, 'meu rascunho');
  assert.equal((await ex.deliver(agy({ state: 'busy' }), 'oi')).retry, true);
  assert.equal((await ex.deliver(agy({ pending: { kind: 'permission' } }), 'oi')).retry, true);
  const outside = agy({ where: { terminal: null, canAnswer: false } });
  assert.equal((await ex.deliver(outside, 'oi')).retry, true);
  assert.match((await ex.run(outside, { kind: 'text', text: 'oi' })).error, /fora do Terminus/);
  // o modelo: pela parte agents (attach); sem ela, espera; fora da aba, erra
  assert.equal((await ex.run(agy(), { kind: 'model', model: 'fable' })).retry, true);
  const asked = [];
  ex.attach({ agyModel: async (s, action) => (asked.push([s.id, action.kind]), { ok: true }) });
  assert.deepEqual(await ex.run(agy(), { kind: 'effort', effort: 'high' }), { ok: true });
  assert.deepEqual(asked, [['a1', 'effort']]);
  assert.match((await ex.run(outside, { kind: 'model', model: 'haiku' })).error, /fora do Terminus/);
  assert.deepEqual(asked.length, 1);
});
