// Terminus: o que os testes do pacote G5 (membros novos, personas, papéis e o líder) dividem — um `svc` de mentira
// com o contrato de units.js, o `io` do app (io.js) sobre o disco do Node com o `writeTextFile` condicionado, o
// motor das automações de verdade (lib/automation-engine.js, no lugar do G1) e os modos de mode.js.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { decideMode } from '../defaults/mods/terminus/mode.js';
import { createAutomation } from '../defaults/mods/terminus/lib/automation-engine.js';
import { setAutomationsIo } from '../defaults/mods/terminus/lib/automation-store.js';
import { nodeAutomationsIo } from './automation-io-node.mjs';

setAutomationsIo(nodeAutomationsIo());

const made = [];
process.on('exit', () => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

/** Uma pasta nova no %TEMP%, apagada no fim do processo. */
export function tmpDir(prefix = 'terminus-g5-') {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(d);
  return d;
}

export const sha = (file) => (fs.existsSync(file) ? createHash('sha256').update(fs.readFileSync(file)).digest('hex') : null);

/** Os modos: o dono de uma prova (dataDir próprio), o espelho (Electron aberto) e o parado. */
export const modes = {
  owner: (dataDir) => decideMode({ config: { dataDir, test: true }, electronOpen: true }),
  mirror: () => decideMode({ config: null, electronOpen: true }),
  parked: () => decideMode({ config: null, electronOpen: false }),
};

/** As pastas de uma casa de dados (as mesmas chaves de paths.js). */
export function pathsFor(dir) {
  const j = (...p) => path.join(dir, ...p);
  return { dataDir: dir, roles: j('papeis'), personas: j('personas'), contexts: j('contextos'), leaderRequests: j('pedidos-do-lider.json'), automations: j('automations.json'), relay: j('relay.json') };
}

/**
 * O `io` do app (io.js) sobre o disco do Node. `fileHost.write` imita o writeTextFile: só grava se o arquivo
 * ainda for o `expected` (null: não existe), e cria as pastas.
 */
export function fakeIo(paths, { term = null } = {}) {
  const read = (f) => {
    try {
      return fs.readFileSync(f, 'utf8');
    } catch {
      return null;
    }
  };
  const info = (f) => {
    try {
      const st = fs.statSync(f);
      return { size: st.size, mtime: Math.floor(st.mtimeMs) };
    } catch {
      return null;
    }
  };
  const writes = [];
  const write = async (f, text, expected) => {
    if (read(f) !== expected) throw new Error('The file changed outside the app');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
    writes.push({ path: f, text });
    return null;
  };
  return {
    windows: false,
    join: (...p) => path.join(...p),
    paths,
    writes,
    readText: async (f) => read(f),
    readTail: async (f) => read(f),
    fileInfo: async (f) => info(f),
    listFiles: async (dir) => {
      try {
        return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => ({ name: d.name, ...info(path.join(dir, d.name)) }));
      } catch {
        return null;
      }
    },
    fileHost: { readTail: async (f) => read(f), fileInfo: async (f) => info(f), write },
    term: term ?? {
      terminalOf: (s) => s?.where?.terminal ?? null,
      screen: async () => null,
      type: async () => ({ ok: true }),
    },
  };
}

/**
 * Um serviço de mentira com o contrato de units.js: eventos, pedidos (rodam na hora), tarefas (rodadas à mão com
 * `runTasks`), a atenção por fonte, o retrato (`publish` dispara o 'snapshot').
 */
export function fakeSvc({ mode = null, io = null, snap = null, config = null } = {}) {
  const listeners = new Map();
  const ops = new Map();
  const tasks = [];
  const svc = {
    mode,
    io,
    snap,
    config,
    logs: [],
    attention: {},
    ticks: 0,
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return () => listeners.get(name).delete(fn);
    },
    emit(name, data) {
      for (const fn of [...(listeners.get(name) ?? [])]) fn(data);
    },
    handle(name, fn) {
      ops.set(name, fn);
    },
    request(op, payload) {
      const fn = ops.get(op);
      return fn ? Promise.resolve().then(() => fn(payload, { svc })) : Promise.reject(new Error(`pedido desconhecido: ${op}`));
    },
    every(ms, fn, name) {
      tasks.push({ ms, fn, name });
      return () => {};
    },
    async runTasks() {
      for (const t of tasks) await t.fn({ svc, sleep: async () => {} });
    },
    attend(source, items) {
      svc.attention[source] = items;
    },
    tickNow() {
      svc.ticks += 1;
    },
    log(line) {
      svc.logs.push(line);
    },
    /** Um retrato novo: o 'snapshot', como o serviço o entrega às partes. */
    publish(s) {
      svc.snap = s;
      svc.emit('snapshot', s);
      return s;
    },
  };
  return svc;
}

/**
 * O motor das automações de verdade no lugar do G1: `svc.automation` e, a cada `snap(…)`, o `snap.automation`
 * (view) e o `s.group` (annotate), como o main.mjs do Electron faz no `rebuild`.
 */
export function withAutomation(svc, dir, { run = async () => ({ ok: true }) } = {}) {
  const ran = [];
  const eng = createAutomation({
    file: path.join(dir, 'automations.json'),
    log: () => {},
    run: async (s, action) => {
      ran.push({ id: s.id, action });
      return run(s, action);
    },
    emit: () => {},
    changed: () => {},
    personas: () => svc.personas?.custom?.() ?? [],
  });
  svc.automation = eng;
  /** Um retrato com o que o G1 põe nele. */
  const snap = (sessions, now = Date.now()) => {
    const s = { sessions, limits: { stale: false, windows: [] } };
    eng.annotate(s);
    s.automation = eng.view(s, now);
    return s;
  };
  return { eng, ran, snap };
}

/** Uma sessão do retrato. */
export const sess = (id, extra = {}) => ({ id, pid: 100, peer: id, name: `sessão ${id}`, state: 'idle', since: 0, cwd: '/work', pending: null, ...extra });

/** Espera as promessas em andamento. */
export async function settle(n = 8) {
  for (let i = 0; i < n; i++) await new Promise((resolve) => setImmediate(resolve));
}
