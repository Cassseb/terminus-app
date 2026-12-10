// Terminus (S9): o mundo da aposentadoria para os testes e para a prova na cópia (terminus-tests/e2e/s9/troca.mjs) — o
// serviço único de verdade (service.js), o modo de verdade (mode.js), o motor de verdade (engine.js sobre o disco do
// Node) e as partes de verdade que gravam nas pastas do Electron — o doutor (S5), o livro-razão (S8, com a passada do
// Rust de mentira), o correio (G3, com o canal de mentira) e a aposentadoria (S9) —, num relógio virtual, com cópias de
// mentira. Toda gravação passa por aqui e fica num registro (`writes`: quem, o arquivo, a hora), para provar que nunca
// há dois escritores do mesmo arquivo; e nada grava fora da raiz (`root`): a gravação de fora lança.
//
//   electronHome({ root, platform })     uma casa com as pastas do Electron arrumadas pelo doutor DELE (os lançadores pelo
//                                        Node ou pelo electron.exe como Node, os ganchos, o settings.json, o correio)
//   createWorld({ root, platform, home, env, ... })  o serviço com as partes; `processes` é a lista do sistema (de
//                                        mentira, ou a de verdade na prova), `appHome` a casa do app (o config.json)
//   fakeElectron(world, { ... })         o Terminus em Electron abrindo: aparece na lista, escreve no run.log, o doutor
//                                        dele regrava os lançadores aos 4 s, grava o ledger.json a cada 15 s; e fecha
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createService, BEAT_MS } from '../defaults/mods/terminus/service.js';
import { decideMode, sameMode } from '../defaults/mods/terminus/mode.js';
import { createStore } from '../defaults/mods/terminus/engine.js';
import { createPaths } from '../defaults/mods/terminus/paths.js';
import * as D from '../defaults/mods/terminus/lib/doctor.js';
import { setPlatform } from '../defaults/mods/terminus/lib/doctor-host.js';
import { createDoctor, ORCHESTRA_FILES } from '../defaults/mods/terminus/units/doctor-core.js';
import { createLedger } from '../defaults/mods/terminus/units/ledger-core.js';
import { createRelay } from '../defaults/mods/terminus/units/relay-core.js';
import { createTakeover, launcherFiles } from '../defaults/mods/terminus/units/takeover-core.js';
import { nodeIo } from './node-io.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS = path.join(HERE, '..', 'defaults', 'mods', 'terminus', 'skills');
export const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

export const USAGE_S6B = 'terminus-agent: o lado dos agentes do Terminus, sem Node\n\n  terminus-agent mcp\n  terminus-agent hook role start|prompt\n  terminus-agent hook stop\n  terminus-agent statusline [--chain]\n  terminus-agent agy-feed\n  terminus-agent --version\n';

export const bundle = () => ({
  skill: fs.readFileSync(path.join(SKILLS, 'SKILL.md'), 'utf8'),
  rules: fs.readFileSync(path.join(SKILLS, 'TERMINUS.md'), 'utf8'),
  orchestra: ORCHESTRA_FILES.map((rel) => [rel, fs.readFileSync(path.join(SKILLS, 'orquestracao', ...rel.split('/')), 'utf8')]),
});

const writeFile = (f, text) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
};
const readOr = (f) => {
  try {
    return fs.readFileSync(f, 'utf8');
  } catch {
    return null;
  }
};
const infoOf = (f) => {
  try {
    const st = fs.statSync(f);
    return { size: st.size, mtime: Math.floor(st.mtimeMs) };
  } catch {
    return null;
  }
};

/** O sha256 de cada arquivo da pasta. */
export function shaTree(dir) {
  const out = {};
  const walk = (d) => {
    let list = [];
    try {
      list = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else out[path.relative(dir, f)] = sha(fs.readFileSync(f));
    }
  };
  walk(dir);
  return out;
}

/** As pastas e o ambiente de uma casa: a do Windows (AppData) ou a do Linux (~/.local/state/terminus). */
export function homeLayout(home, platform) {
  const env = platform === 'win32' ? { PATH: '', LOCALAPPDATA: path.join(home, 'AppData', 'Local'), APPDATA: path.join(home, 'AppData', 'Roaming') } : { PATH: '' };
  const electron = createPaths({ home, env }).electron;
  return { env, electron };
}

/** O executável do Electron rodando do código, como o deste PC (o `electron.exe` em ~/znotch). */
export const electronExe = (home, platform) =>
  platform === 'win32' ? path.join(home, 'znotch', 'node_modules', 'electron', 'dist', 'electron.exe') : path.join(home, 'znotch', 'node_modules', 'electron', 'dist', 'electron');

/** O lançador da statusline do Electron (o `launcherScript` dele, como está nesta máquina). */
function electronStatusline(ctx) {
  if (ctx.platform === 'win32') {
    const exe = ctx.exe;
    const dir = path.join(ctx.dataDir, 'statusline');
    return ['@echo off', 'rem Terminus (antes ZNotch): a statusline do Claude Code. O doutor do Terminus regrava este arquivo.', `set "ZN_SCRIPT=${dir}\\statusline.js"`, `if /i "%~1"=="--chain" set "ZN_SCRIPT=${dir}\\chain.cjs"`, `if not exist "${exe}" goto node`, 'set "ELECTRON_RUN_AS_NODE=1"', `"${exe}" "%ZN_SCRIPT%"`, 'exit /b %errorlevel%', ':node', 'node "%ZN_SCRIPT%"', ''].join('\r\n');
  }
  return ['#!/bin/sh', '# Terminus: a statusline do Claude Code. O doutor do Terminus regrava este arquivo.', `S="$(dirname "$0")/statusline.js"`, 'if command -v node > /dev/null 2>&1; then exec node "$S" "$@"; fi', `ELECTRON_RUN_AS_NODE=1 exec ${D.shq(ctx.exe)} "$S" "$@"`, ''].join('\n');
}

/** Os textos que o doutor do Electron grava em cada lançador (o que a volta tem de devolver byte a byte). */
export function electronLaunchers({ platform, dataDir, env, exe }) {
  const ctx = { platform, dataDir, env, exe };
  const by = {
    relay: D.relayLauncher(ctx),
    'hook-start': D.roleHookScript(ctx, 'terminus-hook-start', 'start'),
    'hook-prompt': D.roleHookScript(ctx, 'terminus-hook-prompt', 'prompt'),
    'hook-stop': D.stopHookScript(ctx),
    statusline: electronStatusline(ctx),
    agy: D.agyLauncher(ctx),
    'hook-start-text': D.HOOK_START,
    'hook-prompt-text': D.HOOK_PROMPT,
  };
  return launcherFiles({ platform, dataDir }).map((f) => ({ ...f, text: by[f.id] }));
}

/**
 * Uma casa com as pastas do Electron arrumadas pelo doutor dele: os lançadores, os scripts ao lado, os ganchos e a
 * statusline no settings.json, o correio no ~/.claude.json, um automations.json, um state.json, um run.log, um
 * ledger.json antigo (o Electron fechado há horas). Devolve os caminhos e o que cada lançador tem.
 */
export function electronHome({ root, platform, ledgerAgoMs = 3 * 3600e3, now = Date.now() }) {
  const home = path.join(root, 'casa');
  const { env, electron } = homeLayout(home, platform);
  const exe = electronExe(home, platform);
  writeFile(exe, 'binário do electron');
  const launchers = electronLaunchers({ platform, dataDir: electron.data, env, exe });
  for (const f of launchers) writeFile(f.path, f.text);
  for (const rel of ['relay/mcp-server.cjs', 'hooks/terminus-hook-role.cjs', 'hooks/terminus-hook-stop.cjs', 'statusline/statusline.js', 'statusline/chain.cjs', 'agy/statusline.cjs']) writeFile(path.join(electron.data, ...rel.split('/')), `// ${rel} do Electron\n`);
  const claudeDir = path.join(home, '.claude');
  const hp = D.hookPaths({ platform, dataDir: electron.data });
  const settings = D.ensureHooks({ statusLine: { type: 'command', command: D.launcherCommand({ platform, dataDir: electron.data }, false), refreshInterval: 10 }, permissions: { allow: [D.RELAY_ALLOW] } }, { start: `"${hp.start.run}"`, prompt: `"${hp.prompt.run}"`, stop: `"${hp.stop.run}"` }).settings;
  writeFile(path.join(claudeDir, 'settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
  const relayAddress = platform === 'win32' ? '\\\\.\\pipe\\terminus-relay-ana' : '/tmp/terminus-1000/relay.sock';
  const spec = D.relaySpec({ platform, dataDir: electron.data, relayAddress });
  writeFile(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { displayName: 'Ana', accountUuid: 'u-1' }, mcpServers: { terminus: { type: 'stdio', ...spec } } }, null, 2));
  writeFile(path.join(electron.state, 'automations.json'), JSON.stringify({ version: 1, triggers: [], groups: [] }, null, 2));
  writeFile(path.join(electron.state, 'state.json'), JSON.stringify({ look: { theme: 'dark' } }, null, 2));
  writeFile(path.join(electron.state, 'run.log'), '[antes] correio: ouvindo\n[antes] saindo\n');
  writeFile(path.join(electron.data, 'ledger.json'), '{"v":1,"files":{},"buckets":{}}');
  fs.mkdirSync(path.join(electron.data, 'feed'), { recursive: true });
  fs.mkdirSync(path.join(claudeDir, 'sessions'), { recursive: true });
  fs.mkdirSync(path.join(claudeDir, 'projects'), { recursive: true });
  const t = (now - ledgerAgoMs) / 1000;
  for (const f of [path.join(electron.data, 'ledger.json'), path.join(electron.state, 'run.log'), path.join(electron.state, 'state.json')]) fs.utimesSync(f, t, t);
  return { home, env, electron, exe, launchers, relayAddress, claudeDir };
}

// ── o relógio virtual e as cópias (o mesmo de terminus-tests/service.test.mjs) ───────────────────

export function clockWorld(start) {
  const w = { now: start, timers: [], seq: 0, errors: [] };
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

async function settle(rounds = 30) {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** O relógio anda `ms`, rodando o que vence (as batidas das cópias, as acordadas da anfitriã, os eventos de fora). */
export async function advance(w, ms, { step = null } = {}) {
  const end = w.now + ms;
  for (;;) {
    await settle();
    const due = w.timers.filter((t) => !t.dead && !t.copy.closed && t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
    if (!due) break;
    w.now = Math.max(w.now, due.at);
    if (due.every) due.at += due.every;
    else due.dead = true;
    await due.fn(w.cx(due.copy));
    if (step) await step(w.now);
  }
  w.now = end;
  await settle();
}

/** Uma cópia do mod (o painel) no serviço. */
export function copyOf(w, svc, surface = 'panel') {
  const copy = { closed: false };
  const cx = w.cx(copy);
  copy.member = svc.join({ surface });
  copy.member.beat(cx);
  cx.timer.every(BEAT_MS, (cx) => copy.member.beat(cx));
  cx.spawn(async () => {
    for (;;) if (!(await copy.member.next())) return;
  });
  return copy;
}

/** Um evento de fora no relógio virtual (o Electron gravando, por exemplo). */
export function at(w, when, fn, every = 0) {
  w.timers.push({ at: when, every: every || undefined, fn, copy: { closed: false }, id: ++w.seq });
}

// ── o mundo ──────────────────────────────────────────────────────────────────────────────────────

/**
 * @param {{
 *   root: string, platform: string, home: string, env: Record<string, string>, appHome: string,
 *   processes: () => Promise<any[]>,               a lista do sistema
 *   agent?: string,                                o caminho do terminus-agent (o doutor o roda: --version, --help)
 *   run?: (cmd, args, o) => Promise<any>,          rodar um programa (sem ele, o terminus-agent e o claude de mentira)
 *   relayAddress?: string, start?: number, now?: number, log?: (line) => void,
 *   autostart?: () => Promise<any>,
 * }} o
 */
export function createWorld(o) {
  const { root, platform, home, env, appHome } = o;
  setPlatform(platform);
  const w = clockWorld(o.start ?? Date.now());
  const writes = [];
  const notes = [];
  const logs = [];
  const channel = { opened: [], closed: 0, open: null };
  const inRoot = (f) => {
    const r = path.resolve(root).toLowerCase();
    const x = path.resolve(f).toLowerCase();
    return x === r || x.startsWith(r + path.sep);
  };
  /** Toda gravação do app passa aqui: dentro da raiz, e registrada. */
  const record = (who, f) => {
    if (!inRoot(f)) throw new Error(`gravação fora da raiz da prova: ${f}`);
    writes.push({ who, path: path.resolve(f), at: w.now });
  };
  const where = createPaths({ home, env });
  const electron = where.electron;
  const configFile = where.configFile(appHome);
  const relayAddress = o.relayAddress ?? (platform === 'win32' ? '\\\\.\\pipe\\terminus-relay-ana' : '/tmp/terminus-1000/relay.sock');
  // o terminus-agent onde a instalação o põe (o doutor o procura ali: %LOCALAPPDATA%\Programs\terminus, ~/.local/bin)
  const agent = o.agent ?? (platform === 'win32' ? path.join(env.LOCALAPPDATA, 'Programs', 'terminus', 'terminus-agent.exe') : path.join(home, '.local', 'bin', 'terminus-agent'));
  if (!o.agent && !fs.existsSync(agent)) writeFile(agent, 'binário');
  const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
  const run =
    o.run ??
    (async (cmd, args) => {
      if (cmd === agent && args[0] === '--version') return ok('terminus-agent 0.1.0\n');
      if (cmd === agent && args[0] === '--help') return ok(USAGE_S6B);
      return { code: 1, stdout: '', stderr: 'não' };
    });

  /** O writeFileIf do R1 sobre o Node (só se o arquivo ainda é o esperado; temporário trocado no lugar). */
  const writeFileIf = (who) => async (f, text, expected) => {
    const cur = infoOf(f);
    const still = expected === null ? !cur : expected?.sha256 ? Boolean(cur) && sha(fs.readFileSync(f)) === expected.sha256 : Boolean(cur) && cur.size === expected.size && cur.mtime === expected.mtime;
    if (!still) return { stale: true, current: cur };
    record(who, f);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(`${f}.tmp`, text);
    fs.renameSync(`${f}.tmp`, f);
    const st = infoOf(f);
    return { ok: true, size: st.size, mtime: st.mtime, sha256: sha(text) };
  };
  const writeApp = writeFileIf('app');

  const svc = createService({
    now: () => w.now,
    log: (l) => {
      logs.push(`[${new Date(w.now).toISOString().slice(11, 19)}] ${l}`);
      o.log?.(l);
    },
    global: {},
    readConfig: async () => {
      const t = readOr(configFile);
      return t == null ? null : JSON.parse(t.replace(/^﻿/, ''));
    },
    decideMode,
    sameMode,
    makeEngine: (mode) => {
      const io = nodeIo(where.forMode(mode), { alive: () => false });
      io.where = where;
      return { io, engine: createStore(io) };
    },
    units: [
      {
        name: 'relay',
        start: (s) =>
          createRelay(s, {
            open: (address) => {
              channel.opened.push({ address, at: w.now });
              channel.open = address;
              return { ok: true };
            },
            next: () => new Promise(() => {}),
            reply: () => true,
            close: () => {
              if (channel.open) channel.closed += 1;
              channel.open = null;
            },
            electronAddress: () => relayAddress,
            processTree: async () => ({}),
            readTail: async (f) => readOr(f),
            fileInfo: async (f) => infoOf(f),
            writeFileIf: writeApp,
            now: () => w.now,
          }),
      },
      {
        name: 'doctor',
        start: (s) =>
          createDoctor(s, {
            io: {
              async look(f) {
                try {
                  const st = fs.statSync(f);
                  return st.isDirectory() ? { exists: true, text: null } : { exists: true, text: fs.readFileSync(f, 'utf8') };
                } catch {
                  return { exists: false, text: null };
                }
              },
              async list(d) {
                try {
                  return fs.readdirSync(d);
                } catch {
                  return null;
                }
              },
              async write(f, text, expected) {
                if (s.mode?.mode !== 'owner') return { error: 'o doutor só grava com o Terminus no dono' };
                const r = await writeApp(f, text, expected == null ? null : { sha256: sha(expected) });
                return r.ok ? { ok: true } : r.stale ? { stale: true } : { error: 'falhou' };
              },
              chmod: async () => {},
              run,
              env: async () => env,
              processes: async () => [],
            },
            platform: () => platform,
            home: () => home,
            electronDirs: () => electron,
            electronRelay: () => relayAddress,
            bundle: async () => bundle(),
            version: () => '0.1.21',
            systemBins: [],
            now: () => w.now,
          }),
      },
      {
        name: 'ledger',
        start: (s) =>
          createLedger(s, {
            pass: async (_projects, cacheFile) => {
              record('app', cacheFile);
              fs.writeFileSync(cacheFile, '{"v":1,"files":{},"buckets":{}}');
              return { ok: true, changed: true, saved: infoOf(cacheFile) };
            },
            forget: async () => {},
            now: () => w.now,
          }),
      },
      {
        name: 'takeover',
        start: (s) =>
          createTakeover(s, {
            platform: () => platform,
            electronDirs: () => electron,
            channel: () => ({ channel: 'electron', address: relayAddress }),
            configFile: () => configFile,
            backupFile: () => path.join(path.dirname(configFile), 'volta.json'),
            processes: o.processes,
            probe: async (f) => fs.existsSync(f),
            autostart: o.autostart ?? (async () => ({ on: false, entries: [] })),
            readFile: async (f) => readOr(f),
            fileInfo: async (f) => infoOf(f),
            listDir: async (d) => {
              try {
                return fs.readdirSync(d);
              } catch {
                return null;
              }
            },
            writeFile: async (f, text, expected) => {
              const r = await writeApp(f, text, expected == null ? null : { sha256: sha(expected) });
              return r.ok ? { ok: true } : r.stale ? { stale: true } : { error: 'falhou' };
            },
            notify: (n) => notes.push({ ...n, at: w.now }),
            now: () => w.now,
          }),
      },
    ],
  });
  const copy = copyOf(w, svc);
  return { w, svc, copy, writes, notes, logs, channel, where, electron, configFile, backupFile: path.join(path.dirname(configFile), 'volta.json'), relayAddress, record, readOr };
}

/** O que o pedido devolve, andando o relógio enquanto a anfitriã o atende. */
export async function ask(world, op, payload) {
  let out;
  let done = false;
  world.svc.request(op, payload).then(
    (r) => {
      out = r;
      done = true;
    },
    (e) => {
      out = { error: String(e?.message ?? e) };
      done = true;
    },
  );
  for (let i = 0; i < 40 && !done; i++) await advance(world.w, 100);
  return out;
}

/** Anda até `cond()` valer (ou o prazo acabar); devolve quanto tempo levou. */
export async function until(world, cond, { limit = 60_000, step = 250 } = {}) {
  const t0 = world.w.now;
  while (!cond() && world.w.now - t0 < limit) await advance(world.w, step);
  return cond() ? world.w.now - t0 : null;
}

/**
 * O Terminus em Electron abrindo agora: aparece na lista dos processos (o principal e três filhos), escreve no run.log
 * logo, o doutor dele regrava os lançadores aos 4 s (o `setTimeout(doctor, 4000)` do main.mjs), o ledger.json a cada
 * 15 s; `quit()` fecha (uma última linha no run.log). Cada gravação dele entra no registro como 'electron'.
 */
export function fakeElectron(world, { platform, home, exe, launchers, list }) {
  const { w } = world;
  const born = w.now;
  const procs = [{ pid: 7000, ppid: 1, name: path.basename(exe), exe }, ...[1, 2, 3].map((i) => ({ pid: 7000 + i, ppid: 7000, name: path.basename(exe), exe }))];
  list.push(...procs);
  const e = { born, alive: true, writes: [] };
  const write = (f, text, append = false) => {
    if (!e.alive) return;
    world.record('electron', f);
    e.writes.push({ path: path.resolve(f), at: w.now });
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (append) fs.appendFileSync(f, text);
    else fs.writeFileSync(f, text);
    fs.utimesSync(f, w.now / 1000, w.now / 1000);
  };
  const logFile = path.join(world.electron.state, 'run.log');
  at(w, born + 300, () => write(logFile, '[electron] abrindo\n', true));
  at(w, born + 4000, () => {
    for (const f of launchers) write(f.path, f.text);
  });
  at(w, born + 15_000, () => write(path.join(world.electron.data, 'ledger.json'), '{"v":1,"files":{},"buckets":{"x":{}}}'), 15_000);
  e.quit = () => {
    write(logFile, '[electron] saindo\n', true);
    e.alive = false;
    e.diedAt = w.now;
    for (const p of procs) {
      const i = list.indexOf(p);
      if (i >= 0) list.splice(i, 1);
    }
  };
  return e;
}
