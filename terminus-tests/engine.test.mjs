// Terminus: o motor do painel (defaults/mods/terminus/engine.js), com dados
// montados numa pasta temporária. Roda com: node --test terminus-tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createStore, lastMode } from '../defaults/mods/terminus/engine.js';
import { nodeIo } from './node-io.mjs';

function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-engine-'));
  const p = {
    feeds: path.join(root, 'feed'),
    assistant: path.join(root, 'assistant'),
    sessions: path.join(root, 'claude', 'sessions'),
    projects: path.join(root, 'claude', 'projects'),
    claudeJson: path.join(root, 'claude.json'),
    claudeSettings: path.join(root, 'claude', 'settings.json'),
    electronState: path.join(root, 'state.json'),
  };
  for (const d of [p.feeds, p.sessions, path.join(p.projects, 'proj')]) fs.mkdirSync(d, { recursive: true });
  return { root, p };
}

const write = (file, value) => fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));

function session(p, { pid, id, status, name, cwd = '/work/app', statusUpdatedAt }) {
  write(path.join(p.sessions, `${pid}.json`), { pid, sessionId: id, cwd, startedAt: 1, name, status, statusUpdatedAt, updatedAt: statusUpdatedAt });
}

function feed(p, id, now, extra = {}) {
  write(path.join(p.feeds, `${id}.json`), {
    v: 1,
    receivedAt: now - 1000,
    payload: {
      session_id: id,
      transcript_path: path.join(p.projects, 'proj', `${id}.jsonl`),
      cwd: '/work/app',
      model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' },
      effort: { level: 'high' },
      context_window: { total_input_tokens: 50000, total_output_tokens: 10000, context_window_size: 200000, used_percentage: 30 },
      cost: { total_cost_usd: 1.25 },
      rate_limits: { five_hour: { used_percentage: 40, resets_at: Math.floor((now + 2 * 3600e3) / 1000) } },
      ...extra,
    },
    computed: { account: 'Pessoa', dirName: 'app', model: { label: 'Opus 5.5', family: 'opus' }, effort: 'high' },
  });
}

const askLine = (id) =>
  JSON.stringify({
    type: 'assistant',
    uuid: 'u1',
    timestamp: new Date().toISOString(),
    message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions: [{ question: 'Qual?', options: [{ label: 'A' }, { label: 'B' }] }] } }] },
  });

test('o retrato tem as sessões vivas, com modelo, contexto, custo, modo, apelido e limites', async () => {
  const { root, p } = world();
  const now = Date.now();
  session(p, { pid: 101, id: 'viva', status: 'idle', name: 'app', statusUpdatedAt: now - 60e3 });
  session(p, { pid: 202, id: 'morta', status: 'busy', name: 'velha', statusUpdatedAt: now - 60e3 });
  feed(p, 'viva', now);
  write(path.join(p.projects, 'proj', 'viva.jsonl'), '{"type":"permission-mode","permissionMode":"plan"}\n');
  // o formato que o Electron grava: { name, at }
  write(p.electronState, { nicknames: { viva: { name: 'Meu app', at: now } } });
  write(p.claudeJson, { oauthAccount: { accountUuid: 'uuid-1', displayName: 'Pessoa' } });
  const store = createStore(nodeIo(p, { alive: (pid) => pid === 101 }));
  const snap = await store.tick(now);
  assert.equal(snap.sessions.length, 1, 'a sessão de processo morto fica fora');
  const s = snap.sessions[0];
  assert.equal(s.name, 'Meu app', 'o apelido do Terminus vale');
  assert.equal(s.model.label, 'Opus 5.5');
  assert.equal(s.effort, 'high');
  assert.equal(s.ctx.pct, 30);
  assert.equal(s.cost.usd, 1.25);
  assert.equal(s.mode, 'plan', 'o modo vem do transcript');
  assert.equal(snap.limits.windows.find((w) => w.id === 'five_hour').used, 40);
  fs.rmSync(root, { recursive: true, force: true });
});

test('"esperando você" só depois de 3 s, e a pergunta aberta do transcript é a pendência', async () => {
  const { root, p } = world();
  const now = Date.now();
  session(p, { pid: 101, id: 'pergunta', status: 'waiting', name: 'app', statusUpdatedAt: now });
  feed(p, 'pergunta', now);
  write(path.join(p.projects, 'proj', 'pergunta.jsonl'), askLine('t1') + '\n');
  const store = createStore(nodeIo(p, { alive: () => true }));
  let snap = await store.tick(now);
  assert.equal(snap.sessions[0].state, 'busy', 'antes de 3 s ainda conta como trabalhando');
  snap = await store.tick(now + 3500);
  assert.equal(snap.sessions[0].state, 'waiting');
  assert.equal(snap.sessions[0].pending?.kind, 'question');
  fs.rmSync(root, { recursive: true, force: true });
});

test('o id da conta é o mesmo do Terminus em Electron: sha256(uuid) com 16 dígitos', async () => {
  const { root, p } = world();
  const now = Date.now();
  write(p.claudeJson, { oauthAccount: { accountUuid: 'f6a1-uuid', displayName: 'Pessoa' } });
  const id = createHash('sha256').update('f6a1-uuid').digest('hex').slice(0, 16);
  // A fase da semana guardada para essa conta ancora os limites nela.
  write(p.electronState, { accountPhases: { [id]: { phase: 0, name: 'Pessoa' } } });
  session(p, { pid: 101, id: 's', status: 'idle', name: 'app', statusUpdatedAt: now - 60e3 });
  feed(p, 's', now);
  const store = createStore(nodeIo(p, { alive: () => true }));
  const snap = await store.tick(now);
  assert.equal(snap.account, 'Pessoa');
  fs.rmSync(root, { recursive: true, force: true });
});

test('na aba do Terminus: a pergunta da tela vira a pendência, e a resposta não a traz de volta', async () => {
  const { root, p } = world();
  const now = Date.now();
  session(p, { pid: 101, id: 'perm', status: 'waiting', name: 'app', statusUpdatedAt: now - 10e3 });
  session(p, { pid: 202, id: 'fora', status: 'waiting', name: 'outra', statusUpdatedAt: now - 10e3 });
  feed(p, 'perm', now);
  feed(p, 'fora', now);
  const sep = '─'.repeat(60);
  // a permissão de escrever um arquivo, como o Claude Code a desenha (screen.test do Electron)
  let screen = [
    '● Write(teste-perm.txt)',
    sep,
    ' Create file',
    ' teste-perm.txt',
    ' Do you want to create teste-perm.txt?',
    ' ❯ 1. Yes',
    '   2. Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session',
    '   3. No',
    ' Esc to cancel · Tab to amend',
  ];
  const io = nodeIo(p, { alive: () => true });
  io.term = {
    terminalOf: (s) => (s.pid === 101 ? 't7' : null),
    screen: async (address) => (address === 't7' ? screen : null),
  };
  const store = createStore(io);
  let snap = await store.tick(now);
  const s = snap.sessions.find((x) => x.id === 'perm');
  assert.equal(s.pending?.kind, 'permission');
  assert.equal(s.pending?.source, 'screen');
  assert.deepEqual(s.where, { terminal: 't7', canAnswer: true });
  assert.deepEqual(snap.sessions.find((x) => x.id === 'fora').where, { terminal: null, canAnswer: false }, 'fora do Terminus não se responde por aqui');
  assert.equal(store.shown('perm')?.key, s.pending.key);
  // respondida: a tela já não mostra a pergunta, e ela não volta
  store.answered('perm', { keys: [s.pending.key], until: now + 15e3, typing: false });
  screen = ['❯ ', sep];
  snap = await store.tick(now + 2000);
  assert.equal(snap.sessions.find((x) => x.id === 'perm').pending, null);
  fs.rmSync(root, { recursive: true, force: true });
});

test('lastMode: o mesmo da regex global de antes (o último modo válido), pela busca nativa de trás para frente', () => {
  const RE = /"type":"permission-mode","permissionMode":"([A-Za-z]+)"/g;
  const regex = (text) => {
    let m;
    let last = null;
    RE.lastIndex = 0;
    while ((m = RE.exec(text))) last = m[1];
    return last;
  };
  const line = (mode) => `{"type":"permission-mode","permissionMode":"${mode}","sessionId":"x"}`;
  const filler = (n) => `{"type":"assistant","message":{"content":[{"type":"text","text":"${'a'.repeat(n)}"}]}}`;
  const cases = [
    '',
    filler(50),
    line('plan'),
    [line('plan'), filler(30), line('acceptEdits'), filler(10)].join('\n'),
    [line('default'), filler(30), '{"type":"permission-mode","permissionMode":"9x"}'].join('\n'), // o último inválido: vale o anterior
    [line('auto'), '{"type":"permission-mode","permissionMode":"'].join('\n'), // cortado no fim
    [filler(10), line('bypassPermissions')].join('\n'),
    `"type":"permission-mode","permissionMode":"plan""type":"permission-mode","permissionMode":"auto"`,
  ];
  for (const text of cases) assert.equal(lastMode(text), regex(text), JSON.stringify(text.slice(-80)));
  assert.equal(lastMode(null), null);
  // um transcript grande sem o modo: rápido e sem achar nada
  const big = filler(1 << 20);
  const t0 = performance.now();
  assert.equal(lastMode(big), null);
  assert.ok(performance.now() - t0 < 200);
});
