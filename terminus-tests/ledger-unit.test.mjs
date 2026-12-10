// Terminus (S8): a parte `ledger` — units/ledger-core.js — com um serviço e um Rust de mentira (o `ledgerPass` daqui
// grava um ledger.json no formato do Electron, como o de verdade):
//  - no espelho (o Electron aberto) e parado, ela nunca chama o Rust: o ledger.json do Electron fica com o mesmo
//    sha256, e o motor segue lendo a hora dele para saber se o Electron está aberto;
//  - no dono, uma passada a cada 15 s, com as pastas do modo (a da prova, ou a do Electron adotada); o motor sabe
//    que o arquivo é nosso; outro gravador (o Electron voltou) avisa o motor; deixando de ser o dono, o Rust esquece.
// A varredura em si (o Rust) tem os testes dela em src/terminus_ledger.rs (cargo test) e o exemplo comum com o
// Electron em terminus-tests/ledger-fixture.test.mjs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createLedger, PASS_EVERY_MS } from '../defaults/mods/terminus/units/ledger-core.js';
import { createPaths } from '../defaults/mods/terminus/paths.js';
import { decideMode } from '../defaults/mods/terminus/mode.js';

const made = [];
after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

function world({ mode = 'mirror', rust = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-ledger-'));
  made.push(root);
  const where = createPaths({ home: root });
  const electron = where.forMode(null);
  fs.mkdirSync(electron.dataDir, { recursive: true });
  fs.writeFileSync(electron.ledger, '{"v":1,"files":{},"buckets":{"s1":{"1796904000000":0.5}}}');
  const dataDir = path.join(root, 'terminus-herdr', 'prova9', 'dados');
  fs.mkdirSync(dataDir, { recursive: true });
  const w = { root, where, electron, dataDir, calls: [], forgets: 0, owned: [], foreign: [], ticks: 0, logs: [], tasks: [], handlers: new Map(), listeners: new Map(), next: null };
  w.setMode = (name) => {
    w.mode =
      name === 'mirror' ? decideMode({ config: null, electronOpen: true })
      : name === 'parked' ? decideMode({ config: null, electronOpen: false })
      : name === 'adopted' ? decideMode({ config: { authority: 'app' }, electronOpen: false })
      : decideMode({ config: { dataDir, test: true }, electronOpen: true });
    w.paths = where.forMode(w.mode);
    w.listeners.get('mode')?.(w.mode);
  };
  w.engine = { ownLedger: (on) => w.owned.push(on), foreignWrite: (at) => w.foreign.push(at) };
  w.svc = {
    log: (l) => w.logs.push(l),
    on: (n, f) => w.listeners.set(n, f),
    every: (ms, fn, name) => w.tasks.push({ ms, fn, name }),
    handle: (n, f) => w.handlers.set(n, f),
    tickNow: () => {
      w.ticks += 1;
    },
    get mode() {
      return w.mode;
    },
    get io() {
      return { paths: w.paths };
    },
    get engine() {
      return w.engine;
    },
  };
  w.setMode(mode);
  w.api = createLedger(w.svc, {
    now: () => 1_796_904_000_000,
    // o Rust de mentira: grava o ledger.json do modo no formato do Electron (ou responde o que o teste mandar)
    pass: rust
      ? async (projects, cacheFile) => {
          w.calls.push({ projects, cacheFile });
          if (w.next) return w.next;
          fs.writeFileSync(cacheFile, '{"v":1,"files":{},"buckets":{}}');
          const s = fs.statSync(cacheFile);
          return { ok: true, changed: true, rebuilt: false, files: 0, sessions: 0, read: 0, ms: 1, saved: { size: s.size, mtime: Math.floor(s.mtimeMs) } };
        }
      : null,
    forget: async () => {
      w.forgets += 1;
    },
  });
  w.task = () => w.tasks.find((t) => t.name === 'livro-razão');
  return w;
}

test('no espelho e parado, a parte nunca chama o Rust: o ledger.json do Electron fica igual', async () => {
  for (const mode of ['mirror', 'parked']) {
    const w = world({ mode });
    const before = sha(fs.readFileSync(w.electron.ledger));
    assert.equal(w.task().ms, PASS_EVERY_MS, 'o ritmo do worker do Electron: 15 s');
    for (let i = 0; i < 30; i++) await w.task().fn();
    assert.equal(w.calls.length, 0, `${mode}: nenhuma passada`);
    assert.equal(sha(fs.readFileSync(w.electron.ledger)), before, `${mode}: o ledger.json do Electron com o mesmo sha256`);
    assert.ok(!w.owned.includes(true), `${mode}: o motor segue lendo a hora do arquivo do Electron`);
    assert.deepEqual(fs.readdirSync(w.electron.dataDir), ['ledger.json'], `${mode}: nenhum arquivo novo`);
    assert.equal(w.api.status().owned, false);
  }
});

test('numa prova, uma passada a cada 15 s nas pastas da prova; o motor sabe que o ledger.json é nosso', async () => {
  const w = world({ mode: 'prova' });
  const electronBefore = sha(fs.readFileSync(w.electron.ledger));
  await w.task().fn();
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].cacheFile, path.join(w.dataDir, 'ledger.json'));
  assert.equal(w.calls[0].projects, w.paths.projects);
  assert.deepEqual(w.owned, [true], 'antes da primeira passada');
  assert.ok(w.ticks >= 1, 'gravou: o motor lê já');
  assert.equal(sha(fs.readFileSync(w.electron.ledger)), electronBefore, 'o do Electron intocado');
  assert.equal(w.api.status().counts.saves, 1);
});

test('na aposentadoria, o ledger.json do Electron, adotado (D2)', async () => {
  const w = world({ mode: 'adopted' });
  await w.task().fn();
  assert.equal(w.calls[0].cacheFile, w.electron.ledger);
});

test('outro programa gravou o ledger.json (o Electron voltou): o motor fica sabendo e nada se grava por cima', async () => {
  const w = world({ mode: 'adopted' });
  w.next = { foreign: true, current: { size: 10, mtime: 5 } };
  await w.task().fn();
  assert.equal(w.foreign.length, 1, 'engine.foreignWrite: o Electron conta como aberto');
  assert.ok(w.logs.some((l) => /outro programa gravou o ledger\.json/.test(l)));
  assert.equal(w.api.status().counts.foreign, 1);
});

test('deixando de ser o dono, a parte para e o Rust esquece; voltando, liga de novo', async () => {
  const w = world({ mode: 'adopted' });
  await w.task().fn();
  w.setMode('mirror');
  await Promise.resolve();
  assert.equal(w.forgets, 1);
  assert.deepEqual(w.owned, [true, false]);
  for (let i = 0; i < 5; i++) await w.task().fn();
  assert.equal(w.calls.length, 1, 'nada no espelho');
  w.setMode('adopted');
  await w.task().fn();
  assert.equal(w.calls.length, 2);
  // um motor novo (outra pasta) recebe de novo
  w.listeners.get('engine')();
  assert.equal(w.owned[w.owned.length - 1], true);
});

test('um app sem o Rust da S8: avisa uma vez e fica parado', async () => {
  const w = world({ mode: 'prova', rust: false });
  for (let i = 0; i < 3; i++) await w.task().fn();
  assert.equal(w.logs.filter((l) => /não tem o ledgerPass/.test(l)).length, 1);
  assert.ok(!w.owned.includes(true));
});

test('o erro do Rust vira log, e a passada seguinte tenta de novo', async () => {
  const w = world({ mode: 'prova' });
  let fail = true;
  w.api = createLedger(w.svc, {
    pass: async () => {
      if (fail) throw new Error('disco cheio');
      return { ok: true, changed: false, saved: null };
    },
  });
  const task = w.tasks[w.tasks.length - 1];
  await task.fn();
  assert.ok(w.logs.some((l) => /disco cheio/.test(l)));
  fail = false;
  const r = await task.fn();
  assert.equal(r.ok, true);
});
