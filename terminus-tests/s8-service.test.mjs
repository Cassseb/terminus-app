// Terminus (S8): as partes `usage` e `ledger` ligadas ao serviço único de verdade (service.js), com o motor de verdade
// (engine.js sobre o disco do Node) numa casa de mentira e cópias de mentira num relógio virtual — o caminho inteiro,
// do config.json ao modo, ao motor e às partes:
//  - com o Electron aberto (sem config.json), minutos de serviço sem uma consulta à Anthropic, sem uma leitura da
//    credencial, sem uma passada do livro-razão, e a casa inteira com o mesmo sha256;
//  - a prova (dataDir no config.json): consulta uma vez (gravada), passa o livro-razão nas pastas da prova, grava o
//    state.json da prova; os arquivos do Electron, intocados;
//  - de volta ao espelho, as duas param e o Rust esquece.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createService, BEAT_MS } from '../defaults/mods/terminus/service.js';
import { decideMode, sameMode } from '../defaults/mods/terminus/mode.js';
import { createStore } from '../defaults/mods/terminus/engine.js';
import { createPaths } from '../defaults/mods/terminus/paths.js';
import { createUsage } from '../defaults/mods/terminus/units/usage-core.js';
import { createLedger } from '../defaults/mods/terminus/units/ledger-core.js';
import { nodeIo } from './node-io.mjs';

const made = [];
after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const HOUR = 3600e3;

// ── o relógio virtual e as cópias (o mesmo mundo de terminus-tests/service.test.mjs) ──
function world(start) {
  const w = { now: start, timers: [], seq: 0, errors: [], logs: [] };
  w.cx = (copy) => ({
    timer: {
      every: (ms, fn) => w.timers.push({ at: w.now + ms, every: ms, fn, copy, id: ++w.seq }),
      after: (ms, fn) => w.timers.push({ at: w.now + Math.max(0, ms), fn, copy, id: ++w.seq }),
    },
    spawn: (fn) => {
      if (copy.closed) return;
      Promise.resolve()
        .then(() => fn(w.cx(copy)))
        .catch((e) => w.errors.push(e));
    },
    notify: () => {},
    write_to_clipboard: () => {},
  });
  return w;
}

async function settle() {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
}

async function advance(w, ms) {
  const end = w.now + ms;
  for (;;) {
    await settle();
    const due = w.timers.filter((t) => !t.dead && !t.copy.closed && t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
    if (!due) break;
    w.now = Math.max(w.now, due.at);
    if (due.every) due.at += due.every;
    else due.dead = true;
    due.fn(w.cx(due.copy));
  }
  w.now = end;
  await settle();
}

function copyOf(w, svc) {
  const copy = { closed: false };
  const cx = w.cx(copy);
  copy.member = svc.join({ surface: 'panel' });
  copy.member.beat(cx);
  cx.timer.every(BEAT_MS, (cx) => copy.member.beat(cx));
  cx.spawn(async () => {
    for (;;) if (!(await copy.member.next())) return;
  });
  return copy;
}

function snapshotOf(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[path.relative(dir, p)] = sha(fs.readFileSync(p));
    }
  };
  walk(dir);
  return out;
}

test('o serviço inteiro: no espelho nada; na prova consulta uma vez e passa o livro-razão nas pastas dela; de volta, para', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-s8-'));
  made.push(root);
  const where = createPaths({ home: root });
  const electron = where.forMode(null);
  const now = Date.now();
  // os arquivos do Electron: o state.json, o ledger.json gravado agora (ele está aberto), a credencial fictícia
  fs.mkdirSync(electron.stateDir, { recursive: true });
  fs.mkdirSync(electron.dataDir, { recursive: true });
  fs.mkdirSync(electron.sessions, { recursive: true });
  fs.mkdirSync(electron.projects, { recursive: true });
  fs.writeFileSync(electron.electronState, JSON.stringify({ oauth: { status: 'ok', observedAt: now - HOUR, windows: [] }, look: { theme: 'dark' } }, null, 2));
  fs.writeFileSync(electron.ledger, '{"v":1,"files":{},"buckets":{}}');
  fs.writeFileSync(electron.credentials, JSON.stringify({ claudeAiOauth: { accessToken: 'tok-ficticio', expiresAt: now + 10 * HOUR } }));
  const dataDir = path.join(root, 'terminus-herdr', 'prova9', 'dados');
  fs.mkdirSync(dataDir, { recursive: true });

  const w = world(now);
  const counts = { fetch: 0, credential: 0, pass: 0, forget: 0 };
  let config = null;
  const svc = createService({
    now: () => w.now,
    log: (l) => w.logs.push(l),
    global: {},
    readConfig: async () => config,
    decideMode,
    sameMode,
    makeEngine: (mode) => {
      const io = nodeIo(where.forMode(mode), { alive: () => false });
      return { io, engine: createStore(io) };
    },
    units: [
      {
        name: 'usage',
        start: (s) =>
          createUsage(s, {
            readText: async (p) => {
              if (p.endsWith('.credentials.json')) counts.credential += 1;
              try {
                return fs.readFileSync(p, 'utf8');
              } catch {
                return null;
              }
            },
            fileHost: {
              readTail: async (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null),
              fileInfo: async (p) => (fs.existsSync(p) ? { size: fs.statSync(p).size, mtime: Math.floor(fs.statSync(p).mtimeMs) } : null),
              write: async (p, text, expected) => {
                const cur = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
                if (cur !== expected) throw new Error('The file changed outside Herdr');
                fs.mkdirSync(path.dirname(p), { recursive: true });
                fs.writeFileSync(p, text);
              },
            },
            writeText: async (p, text) => {
              if (fs.existsSync(p)) throw new Error('já existe');
              fs.writeFileSync(p, text);
            },
            fetch: async () => {
              counts.fetch += 1;
              return { status: 200, ok: true, json: async () => ({ limits: [{ kind: 'session', percent: 21, resets_at: new Date(now + 2 * HOUR).toISOString() }] }) };
            },
            timer: () => new Promise(() => {}),
            platform: 'win32',
          }),
      },
      {
        name: 'ledger',
        start: (s) =>
          createLedger(s, {
            pass: async (projects, cacheFile) => {
              counts.pass += 1;
              fs.writeFileSync(cacheFile, '{"v":1,"files":{},"buckets":{}}');
              const st = fs.statSync(cacheFile);
              return { ok: true, changed: true, saved: { size: st.size, mtime: Math.floor(st.mtimeMs) } };
            },
            forget: async () => {
              counts.forget += 1;
            },
          }),
      },
    ],
  });
  const before = snapshotOf(root);
  copyOf(w, svc);
  // o Electron aberto grava o ledger.json dele a cada 15 s (aqui, só a hora do arquivo, no relógio virtual)
  const electronCopy = { closed: false };
  const touch = () => fs.utimesSync(electron.ledger, w.now / 1000, w.now / 1000);
  touch();
  w.timers.push({ at: w.now + 15_000, every: 15_000, fn: touch, copy: electronCopy, id: ++w.seq });

  // 1) o Electron aberto, sem config.json: o espelho, por 5 minutos
  await advance(w, 5 * 60_000);
  assert.equal(svc.mode?.mode, 'mirror');
  assert.ok(svc.snap, 'o motor rodou (o painel mostra o que o Electron grava)');
  assert.deepEqual(counts, { fetch: 0, credential: 0, pass: 0, forget: 0 }, 'nenhuma consulta, nenhuma leitura da credencial, nenhuma passada');
  assert.deepEqual(snapshotOf(root), before, 'a casa inteira com o mesmo sha256');

  // 2) a prova: o config.json com a pasta dela (relido a cada 10 s)
  config = { dataDir, test: true };
  await advance(w, 30_000);
  assert.equal(svc.mode?.row, 'own-dir');
  assert.equal(counts.fetch, 1, 'uma consulta ao vivo');
  assert.ok(counts.pass >= 1, 'o livro-razão passa');
  assert.ok(fs.existsSync(path.join(dataDir, 'usage-replay.json')), 'a consulta gravada');
  assert.ok(fs.existsSync(path.join(dataDir, 'ledger.json')));
  const state = JSON.parse(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8'));
  assert.equal(state.oauth.status, 'ok');
  assert.deepEqual(state.oauth.windows.map((x) => x.used), [21]);
  await advance(w, 5 * 60_000);
  assert.equal(counts.fetch, 1, 'as seguintes, da gravação');
  assert.ok(counts.pass >= 20, 'uma passada a cada 15 s');
  assert.equal(svc.snap.electronAlive, false, 'o ledger.json da prova é nosso: não diz que o Electron está aberto');
  for (const f of [electron.electronState, electron.ledger, electron.credentials]) assert.equal(sha(fs.readFileSync(f)), before[path.relative(root, f)], `${path.basename(f)} do Electron intocado`);

  // 3) de volta ao espelho: as duas param
  config = null;
  const passes = counts.pass;
  await advance(w, 30_000);
  assert.equal(svc.mode?.mode, 'mirror');
  assert.ok(counts.forget >= 1, 'o Rust esquece');
  await advance(w, 3 * 60_000);
  assert.equal(counts.fetch, 1);
  assert.ok(counts.pass <= passes + 1, 'nenhuma passada no espelho');
  assert.deepEqual(w.errors, []);
});
