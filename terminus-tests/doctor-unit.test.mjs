// Terminus (S5): o doutor (units/doctor-core.js) numa casa de mentira, numa pasta temporária, com os programas de mentira
// (o Claude Code, o Codex, o Antigravity e o terminus-agent respondem como os de verdade: o `mcp add` grava o que o
// de verdade grava). O que se prova:
//   - dono numa casa falsa (as provas): instala tudo — os lançadores chamam o terminus-agent, as regras e a skill, a
//     linha do CLAUDE.md, os ganchos, o correio nos três agentes —, guardando cópia do que é da pessoa; a segunda
//     conferência dá "certo" e não grava nada;
//   - espelho (o Terminus em Electron aberto) e parado: NADA grava — o sha256 de cada arquivo da pasta inteira é o mesmo
//     antes e depois, numa casa arrumada pelo Electron e numa casa vazia; nenhum programa roda a não ser os que só
//     respondem (--version, --help); a aba mostra a lista do Electron (o state.json dele) e a linha do terminus-agent;
//   - aposentadoria: só os lançadores da pasta de dados mudam (para o terminus-agent); o settings.json, o ~/.claude.json,
//     o CLAUDE.md, o config.toml e o ~/.gemini ficam iguais byte a byte, e nada se registra de novo;
//   - prova com a casa de verdade (sem `fakeHome`): só grava dentro da pasta de dados dela.
// A política e os lançadores também têm testes pequenos aqui. Roda nos dois sistemas (a casa é a do sistema que roda).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { decideMode } from '../defaults/mods/terminus/mode.js';
import * as D from '../defaults/mods/terminus/lib/doctor.js';
import { setPlatform } from '../defaults/mods/terminus/lib/doctor-host.js';
import {
  runDoctor, doctorPolicy, createDoctor, electronSetup, inside, samePath, launcherKind, agentCaps,
  agentMcpLauncher, agentRoleHook, agentStopHook, agentStatusline, agentAgyFeed, ORCHESTRA_FILES,
} from '../defaults/mods/terminus/units/doctor-core.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILLS = path.join(HERE, '..', 'defaults', 'mods', 'terminus', 'skills');
const PLATFORM = process.platform === 'win32' ? 'win32' : 'linux';
const W = PLATFORM === 'win32';
// o `path` das cópias é o do sistema que roda (o doutor também o fixa a cada conferência)
setPlatform(PLATFORM);

const made = [];
process.on('exit', () => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const mkTmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-doutor-'));
  made.push(d);
  return d;
};
const writeFile = (f, text) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
};
const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return {};
  }
};
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

/** O sha256 de cada arquivo da pasta (o retrato de antes e de depois). */
function shaTree(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else out[path.relative(dir, f)] = sha(f);
    }
  };
  walk(dir);
  return out;
}

const BUNDLE = {
  skill: fs.readFileSync(path.join(SKILLS, 'SKILL.md'), 'utf8'),
  rules: fs.readFileSync(path.join(SKILLS, 'TERMINUS.md'), 'utf8'),
  orchestra: ORCHESTRA_FILES.map((rel) => [rel, fs.readFileSync(path.join(SKILLS, 'orquestracao', ...rel.split('/')), 'utf8')]),
};

const USAGE_S6A = 'terminus-agent: o lado dos agentes do Terminus, sem Node\n\n  terminus-agent mcp\n  terminus-agent hook role start|prompt\n  terminus-agent hook stop\n  terminus-agent --version\n';
const USAGE_S6B = `${USAGE_S6A}  terminus-agent statusline [--chain]\n  terminus-agent agy-feed\n`;

/**
 * Uma máquina de mentira: a casa (com o Claude Code e a conta), as pastas do Terminus em Electron, o terminus-agent e,
 * se pedidos, o Codex (com uma pasta de travas), o Antigravity CLI e o OpenCode.
 */
function machine({ codex = false, agy = false, opencode = false, usage = USAGE_S6B, agentInstalled = true } = {}) {
  const root = mkTmp();
  const home = path.join(root, 'casa');
  const env = W ? { PATH: '', LOCALAPPDATA: path.join(home, 'AppData', 'Local'), APPDATA: path.join(home, 'AppData', 'Roaming') } : { PATH: '' };
  const electron = W ? { data: path.join(env.LOCALAPPDATA, 'Terminus'), state: path.join(env.APPDATA, 'Terminus') } : { data: path.join(home, '.local', 'state', 'terminus'), state: path.join(home, '.local', 'state', 'terminus') };
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  writeFile(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { displayName: 'Ana', accountUuid: 'u-1' } }));
  const claude = path.join(home, '.local', 'bin', W ? 'claude.exe' : 'claude');
  writeFile(claude, 'binário');
  const agent = path.join(root, 'app', W ? 'terminus-agent.exe' : 'terminus-agent');
  if (agentInstalled) writeFile(agent, 'binário');
  let codexBin = null;
  if (codex) {
    codexBin = path.join(home, '.local', 'bin', W ? 'codex.exe' : 'codex');
    writeFile(codexBin, 'binário');
    fs.mkdirSync(path.join(home, '.codex', 'thread-writer-locks'), { recursive: true });
  }
  let agyBin = null;
  if (agy) {
    agyBin = W ? path.join(env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe') : path.join(home, '.local', 'bin', 'agy');
    writeFile(agyBin, 'binário');
    writeFile(path.join(home, '.gemini', 'antigravity-cli', 'settings.json'), JSON.stringify({ trustedWorkspaces: ['ana'] }, null, 2));
  }
  if (opencode) fs.mkdirSync(path.join(home, '.config', 'opencode'), { recursive: true });
  const runs = [];
  const writes = [];
  const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
  const io = {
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
      writes.push(f);
      let cur = null;
      try {
        cur = fs.readFileSync(f, 'utf8');
      } catch {}
      if (cur !== expected) return { stale: true };
      writeFile(f, text);
      return { ok: true };
    },
    chmod: async () => {},
    async run(cmd, args, opts = {}) {
      runs.push({ cmd, args, env: opts.env ?? null });
      if (cmd === agent && args[0] === '--version') return ok('terminus-agent 0.1.0\n');
      if (cmd === agent && args[0] === '--help') return ok(usage);
      if (cmd === claude && args[0] === '--version') return ok('2.1.341 (Claude Code)\n');
      if (cmd === claude && args[0] === 'mcp' && args[1] === 'add-json') {
        const file = path.join(home, '.claude.json');
        const j = readJson(file);
        j.mcpServers = { ...(j.mcpServers ?? {}), [args[4]]: JSON.parse(args[5]) };
        writeFile(file, JSON.stringify(j, null, 2));
        return ok();
      }
      if (cmd === claude && args[0] === 'mcp' && args[1] === 'remove') {
        const file = path.join(home, '.claude.json');
        const j = readJson(file);
        delete j.mcpServers?.[args[4]];
        writeFile(file, JSON.stringify(j, null, 2));
        return ok();
      }
      if (codexBin && cmd === codexBin && args[0] === 'mcp' && args[1] === 'add') {
        const at = args.indexOf('--');
        const relay = args[args.indexOf('--env') + 1].split('=').slice(1).join('=');
        const file = path.join(opts.env.CODEX_HOME, 'config.toml');
        let toml = '';
        try {
          toml = fs.readFileSync(file, 'utf8');
        } catch {}
        writeFile(file, `${toml}${toml ? '\n' : ''}[mcp_servers.${args[2]}]\ncommand = ${JSON.stringify(args[at + 1])}\nargs = ${JSON.stringify(args.slice(at + 2))}\n\n[mcp_servers.${args[2]}.env]\nTERMINUS_RELAY = ${JSON.stringify(relay)}\n`);
        return ok();
      }
      if (agyBin && cmd === agyBin && args[0] === 'mcp' && args[1] === 'add') {
        const at = args.indexOf('--');
        const envs = Object.fromEntries(args.filter((_, i) => args[i - 1] === '--env').map((kv) => [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)]));
        writeFile(path.join(home, '.gemini', 'config', 'mcp_config.json'), JSON.stringify({ mcpServers: { [args[at - 1]]: { args: args.slice(at + 2), command: args[at + 1], disabled: false, env: envs } } }, null, 2));
        return ok();
      }
      return { code: 1, stdout: '', stderr: 'não' };
    },
    processes: async () => [],
  };
  const relay = W ? '\\\\.\\pipe\\terminus-relay-prova' : path.join(root, 'relay-prova.sock');
  const electronRelay = W ? '\\\\.\\pipe\\terminus-relay-ana' : '/tmp/terminus-1000/relay.sock';
  /** O `ctx` do doutor para um modo de mode.js (o mesmo que o createDoctor monta). */
  const ctx = (mode, config = {}) => {
    const own = mode.dirs === 'own';
    const claudeDir = path.join(home, '.claude');
    return {
      platform: PLATFORM, home, env, systemBins: [],
      dataDir: own ? mode.dataDir : electron.data,
      stateDir: own ? mode.stateDir : electron.state,
      claudeDir, claudeJson: path.join(home, '.claude.json'), settingsFile: path.join(claudeDir, 'settings.json'),
      relayAddress: own ? mode.relay : electronRelay,
      config: { agent, ...config },
    };
  };
  return { root, home, env, electron, claude, agent, codexBin, agyBin, runs, writes, io, ctx, relay, electronRelay };
}

/** Os modos de mode.js. */
const modes = (m) => ({
  prova: decideMode({ config: { dataDir: path.join(m.root, 'dados'), relay: m.relay, test: true, fakeHome: m.home }, electronOpen: true }),
  provaReal: decideMode({ config: { dataDir: path.join(m.root, 'dados'), relay: m.relay, test: true }, electronOpen: true }),
  mirror: decideMode({ config: null, electronOpen: true }),
  parked: decideMode({ config: null, electronOpen: false }),
  adopted: decideMode({ config: { authority: 'app' }, electronOpen: false }),
});

async function doctor(m, mode, config) {
  const policy = doctorPolicy(mode, { home: m.home, fakeHome: config?.fakeHome ?? null, platform: PLATFORM });
  return runDoctor(m.ctx(mode, config), { io: m.io, policy, bundle: BUNDLE, now: () => 1_700_000_000_000 });
}
const byId = (r, id) => r.checks.find((c) => c.id === id);
const states = (r) => Object.fromEntries(r.checks.map((c) => [c.id, c.state]));

/** O que o Terminus em Electron deixou na casa (a mesma conta do doctor.mjs, pelas cópias de lib/doctor.js). */
function electronInstalled(m, { codex = false, agy = false } = {}) {
  const eCtx = { platform: PLATFORM, home: m.home, env: m.env, dataDir: m.electron.data, claudeDir: path.join(m.home, '.claude'), relayAddress: m.electronRelay, exe: path.join(m.home, 'Programs', 'Terminus', W ? 'Terminus.exe' : 'Terminus') };
  const hp = D.hookPaths(eCtx);
  const ext = W ? 'cmd' : 'sh';
  writeFile(hp.start.text, D.HOOK_START);
  writeFile(hp.prompt.text, D.HOOK_PROMPT);
  writeFile(hp.start.run, D.roleHookScript(eCtx, D.HOOK_IDS.start, 'start'));
  writeFile(hp.prompt.run, D.roleHookScript(eCtx, D.HOOK_IDS.prompt, 'prompt'));
  writeFile(hp.stop.run, D.stopHookScript(eCtx));
  writeFile(path.join(m.electron.data, 'hooks', 'terminus-hook-role.cjs'), '// o papel\n');
  writeFile(path.join(m.electron.data, 'hooks', 'terminus-hook-stop.cjs'), '// o fim\n');
  writeFile(path.join(m.electron.data, 'statusline', `run.${ext}`), '@echo off\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n');
  writeFile(path.join(m.electron.data, 'statusline', 'statusline.js'), '// a statusline\n');
  writeFile(D.relayLauncherPath(eCtx), D.relayLauncher(eCtx));
  writeFile(D.relayServerPath(eCtx), '// o servidor\n');
  const settings = D.ensureHooks({ statusLine: { type: 'command', command: D.launcherCommand(eCtx, false), refreshInterval: 10 }, permissions: { allow: ['Bash(ls)', D.RELAY_ALLOW] } }, { start: `"${hp.start.run}"`, prompt: `"${hp.prompt.run}"`, stop: `"${hp.stop.run}"` }).settings;
  writeFile(path.join(m.home, '.claude', 'settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
  const sp = D.skillPaths({ claudeDir: path.join(m.home, '.claude'), appRoot: m.root });
  writeFile(sp.rules, BUNDLE.rules);
  writeFile(sp.inDir, BUNDLE.skill);
  writeFile(sp.file, BUNDLE.skill);
  for (const [rel, text] of BUNDLE.orchestra) writeFile(path.join(m.home, '.claude', 'skills', D.ORCHESTRA_NAME, ...rel.split('/')), text);
  writeFile(sp.claudeMd, `# meu CLAUDE.md\n\n${D.claudeMdLine(eCtx)}\n`);
  const j = readJson(path.join(m.home, '.claude.json'));
  j.mcpServers = { terminus: { type: 'stdio', ...D.relaySpec(eCtx) } };
  writeFile(path.join(m.home, '.claude.json'), JSON.stringify(j, null, 2));
  if (codex) {
    const spec = D.relaySpec(eCtx);
    writeFile(path.join(m.home, '.codex', 'config.toml'), `model = "gpt"\n\n[mcp_servers.terminus]\ndefault_tools_approval_mode = "approve"\ncommand = ${JSON.stringify(spec.command)}\nargs = ${JSON.stringify(spec.args)}\n\n[mcp_servers.terminus.env]\nTERMINUS_RELAY = ${JSON.stringify(spec.env.TERMINUS_RELAY)}\n`);
    const sk = path.join(m.home, '.codex', 'skills', D.SKILL_NAME, 'SKILL.md');
    writeFile(sk, D.skillFor(BUNDLE.skill, 'codex'));
    writeFile(path.join(m.home, '.codex', 'AGENTS.md'), `${D.agentsMdLine(eCtx, sk)}\n`);
    for (const [rel, text] of BUNDLE.orchestra) writeFile(path.join(m.home, '.codex', 'skills', D.ORCHESTRA_NAME, ...rel.split('/')), text);
  }
  if (agy) {
    writeFile(path.join(m.electron.data, 'agy', `run.${ext}`), D.agyLauncher(eCtx));
    writeFile(path.join(m.electron.data, 'agy', 'statusline.cjs'), '// o feed\n');
    writeFile(D.agySettingsFile(eCtx), JSON.stringify({ trustedWorkspaces: ['ana'], statusLine: { type: 'command', command: D.agyStatusCommand(eCtx), enabled: true }, permissions: { allow: [D.AGY_ALLOW] } }, null, 2));
    const plugin = D.agyPluginDir(eCtx);
    const sk = path.join(plugin, 'skills', D.SKILL_NAME, 'SKILL.md');
    writeFile(path.join(plugin, 'plugin.json'), `${JSON.stringify({ name: 'terminus' }, null, 2)}\n`);
    writeFile(path.join(plugin, 'rules', 'AGENTS.md'), `${D.agentsMdLine(eCtx, sk)}\n`);
    writeFile(sk, D.skillFor(BUNDLE.skill, 'agy'));
    for (const [rel, text] of BUNDLE.orchestra) writeFile(path.join(plugin, 'skills', D.ORCHESTRA_NAME, ...rel.split('/')), text);
    const spec = D.relaySpec(eCtx);
    writeFile(D.agyMcpFile(eCtx), JSON.stringify({ mcpServers: { terminus: { args: spec.args, command: spec.command, disabled: false, env: spec.env } } }, null, 2));
  }
  // a última conferência do Electron, no state.json dele (o que a Instalação dele mostra)
  writeFile(path.join(m.electron.state, 'state.json'), JSON.stringify({ prefs: {}, setup: { at: 1_699_999_000_000, fix: true, ok: true, reason: 'tick', ms: 900, checks: [
    { id: 'data', title: 'Pastas do Terminus', state: 'ok', detail: m.electron.data },
    { id: 'claude', title: 'Claude Code', state: 'ok', detail: 'versão 2.1.341' },
    { id: 'helper', title: 'Ajudante do Windows', state: 'ok', detail: 'lê a tela e digita em qualquer terminal' },
    { id: 'editors', title: 'Extensão dos editores', state: 'warn', detail: 'VS Code: sem a extensão' },
  ] } }, null, 2));
}

// ── a política e os lançadores ───────────────────────────────────────────────────────────────────

test('a política: o espelho e o parado só conferem; a aposentadoria só a pasta de dados; a prova grava nos agentes só na casa falsa', () => {
  const home = W ? 'C:\\Users\\ana' : '/home/ana';
  const p = (config, electronOpen, fakeHome = null) => doctorPolicy(decideMode({ config, electronOpen }), { home, fakeHome, platform: PLATFORM });
  assert.deepEqual(p(null, true), { fix: false, data: false, agents: false, who: 'electron', why: 'mirror' });
  assert.deepEqual(p(null, null), { fix: false, data: false, agents: false, who: 'electron', why: 'mirror' });
  assert.deepEqual(p(null, false), { fix: false, data: false, agents: false, who: 'electron', why: 'parked' });
  assert.deepEqual(p({ authority: 'app' }, true), { fix: false, data: false, agents: false, who: 'electron', why: 'mirror' });
  assert.deepEqual(p({ authority: 'app' }, false), { fix: true, data: true, agents: false, who: 'app', why: 'adopted' });
  assert.deepEqual(p({ dataDir: '/p/dados' }, true), { fix: true, data: true, agents: false, who: 'app', why: 'own-dir' });
  assert.deepEqual(p({ dataDir: '/p/dados' }, true, W ? 'c:/users/ANA/' : '/home/ana/'), { fix: true, data: true, agents: true, who: 'app', why: 'fake-home' });
  assert.equal(p({ dataDir: '/p/dados' }, true, W ? 'C:\\Users\\outra' : '/home/outra').agents, false);
  assert.deepEqual(doctorPolicy(null), { fix: false, data: false, agents: false, who: 'electron', why: 'loading' });
});

test('dentro de uma pasta, e a mesma pasta, como o sistema compara', () => {
  assert.ok(inside('C:\\Users\\Ana\\.claude\\x', 'c:/users/ana', 'win32'));
  assert.ok(!inside('C:\\Users\\Anabela\\x', 'C:\\Users\\Ana', 'win32'));
  assert.ok(inside('/home/ana/.claude', '/home/ana/', 'linux'));
  assert.ok(!inside('/home/ANA/.claude', '/home/ana', 'linux'));
  assert.ok(samePath('C:\\Users\\Ana\\', 'c:/users/ana', 'win32'));
  assert.ok(!samePath('/home/Ana', '/home/ana', 'linux'));
});

test('os lançadores do terminus-agent (o contrato): o .cmd em ASCII com %LOCALAPPDATA%, o .sh com aspas', () => {
  const local = 'C:\\Users\\joão\\AppData\\Local';
  const c = { platform: 'win32', env: { LOCALAPPDATA: local }, agent: { path: `${local}\\Programs\\terminus\\terminus-agent.exe` } };
  const exe = '"%LOCALAPPDATA%\\Programs\\terminus\\terminus-agent.exe"';
  assert.equal(agentMcpLauncher(c), ['@echo off', 'rem Terminus: o servidor do correio entre as sessoes (MCP), pelo terminus-agent. O doutor do Terminus regrava este arquivo.', `${exe} mcp`, 'exit /b %errorlevel%', ''].join('\r\n'));
  const start = agentRoleHook(c, 'terminus-hook-start', 'start');
  assert.ok(start.includes('type "%~dp0terminus-hook-start.md"\r\n'));
  assert.ok(start.includes(`${exe} hook role start\r\nexit /b 0`));
  assert.ok(start.includes('set "TERMINUS_DATA_DIR=%~dp0.."'));
  assert.ok(agentRoleHook(c, 'terminus-hook-prompt', 'prompt').includes(`${exe} hook role prompt`));
  assert.ok(agentStopHook(c).includes(`${exe} hook stop\r\nexit /b 0`));
  assert.ok(agentStatusline(c).includes(`${exe} statusline %*`));
  assert.ok(agentAgyFeed(c).includes(`${exe} agy-feed`));
  for (const text of [agentMcpLauncher(c), start, agentStopHook(c), agentStatusline(c), agentAgyFeed(c)]) assert.ok(/^[\x00-\x7f]*$/.test(text), `o .cmd fica em ASCII: ${text}`);
  const mac = { platform: 'darwin', env: {}, agent: { path: "/Users/o'neil/Applications/Terminus.app/Contents/MacOS/terminus-agent" } };
  assert.ok(agentMcpLauncher(mac).startsWith('#!/bin/sh\n'));
  assert.ok(agentMcpLauncher(mac).includes(`exec '/Users/o'\\''neil/Applications/Terminus.app/Contents/MacOS/terminus-agent' mcp`));
  assert.ok(agentRoleHook(mac, 'terminus-hook-start', 'start').includes('cat "$(dirname "$0")/terminus-hook-start.md"\nexec '));
  assert.ok(agentStatusline(mac).includes(' statusline "$@"'));
});

test('de quem é um lançador, e o que o terminus-agent sabe fazer pelo --help', () => {
  assert.equal(launcherKind(null), 'missing');
  assert.equal(launcherKind('"C:\\x\\terminus-agent.exe" mcp'), 'agent');
  assert.equal(launcherKind('set "ELECTRON_RUN_AS_NODE=1"'), 'electron');
  assert.equal(launcherKind('where node >nul'), 'electron');
  assert.equal(launcherKind('echo oi'), 'other');
  assert.deepEqual(agentCaps(USAGE_S6A), { mcp: true, hook: true, statusline: false, agyFeed: false });
  assert.deepEqual(agentCaps(USAGE_S6B), { mcp: true, hook: true, statusline: true, agyFeed: true });
});

test('o setup do state.json do Electron (a lista que a Instalação dele mostra)', () => {
  assert.equal(electronSetup(null), null);
  assert.equal(electronSetup('{'), null);
  assert.equal(electronSetup('{"prefs":{}}'), null);
  const s = electronSetup(JSON.stringify({ setup: { at: 5, ok: false, checks: [{ id: 'claude', title: 'Claude Code', state: 'error', detail: 'x', action: 'install-claude', extra: 1 }, { id: 'y', title: 'Y', state: 'estranho' }] } }));
  assert.deepEqual(s, { at: 5, ok: false, checks: [{ id: 'claude', title: 'Claude Code', state: 'error', detail: 'x', action: 'install-claude' }, { id: 'y', title: 'Y', state: 'warn', detail: '', action: null }] });
});

// ── o dono numa casa falsa: instala tudo, e a segunda conferência dá certo ────────────────────────

test('dono numa casa falsa: instala tudo (os lançadores no terminus-agent), guarda cópia do que é da pessoa; a segunda conferência dá certo e não grava nada', async () => {
  const m = machine({ codex: true, agy: true });
  // o que já era da pessoa: o settings.json (com a statusline dela e um gancho de outro programa) e o CLAUDE.md
  const settingsFile = path.join(m.home, '.claude', 'settings.json');
  writeFile(settingsFile, JSON.stringify({ theme: 'dark', statusLine: { type: 'command', command: 'npx ccstatusline' }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'outro.sh' }] }] } }, null, 2));
  writeFile(path.join(m.home, '.claude', 'CLAUDE.md'), '# minhas regras\n');
  writeFile(path.join(m.home, '.codex', 'config.toml'), 'model = "gpt"\n');
  const { prova } = modes(m);
  const config = { fakeHome: m.home };
  const r1 = await doctor(m, prova, config);
  assert.equal(r1.fix, true);
  assert.deepEqual(states(r1), { data: 'fixed', agent: 'ok', claude: 'ok', login: 'ok', statusline: 'fixed', skill: 'fixed', hooks: 'fixed', agents: 'fixed', relay: 'fixed', agy: 'fixed' }, JSON.stringify(r1.checks, null, 1));
  // toda gravação ficou na casa falsa ou na pasta de dados da prova
  const dados = prova.dataDir;
  for (const f of m.writes) assert.ok(inside(f, m.home, PLATFORM) || inside(f, dados, PLATFORM), f);
  // os lançadores chamam o terminus-agent
  const ext = W ? 'cmd' : 'sh';
  for (const f of [path.join(dados, 'relay', `run.${ext}`), path.join(dados, 'hooks', `terminus-hook-start.${ext}`), path.join(dados, 'hooks', `terminus-hook-prompt.${ext}`), path.join(dados, 'hooks', `terminus-hook-stop.${ext}`), path.join(dados, 'statusline', `run.${ext}`), path.join(dados, 'agy', `run.${ext}`)]) {
    assert.equal(launcherKind(fs.readFileSync(f, 'utf8')), 'agent', f);
  }
  assert.equal(fs.readFileSync(path.join(dados, 'hooks', 'terminus-hook-start.md'), 'utf8'), D.HOOK_START);
  // o settings.json: a statusline dela continua (o Terminus na frente), os ganchos dos dois, a liberação do correio
  const s = readJson(settingsFile);
  assert.equal(s.theme, 'dark');
  assert.equal(s.statusLine.command, `"${path.join(dados, 'statusline', `run.${ext}`)}" --chain`);
  assert.equal(readJson(path.join(dados, 'statusline', 'original.json')).command, 'npx ccstatusline');
  assert.deepEqual(s.hooks.Stop.map((g) => g.hooks[0].command), ['outro.sh', `"${path.join(dados, 'hooks', `terminus-hook-stop.${ext}`)}"`]);
  assert.ok(s.permissions.allow.includes('mcp__terminus'));
  const baks = fs.readdirSync(path.join(m.home, '.claude')).filter((n) => /^settings\.json\.terminus-\d{8}-\d{6}\.bak$/.test(n));
  assert.equal(baks.length, 1, 'uma cópia do settings.json de antes');
  // as regras e a skill, byte a byte as do Electron, e a linha do CLAUDE.md (com a cópia do de antes)
  assert.equal(fs.readFileSync(path.join(m.home, '.claude', 'terminus', 'TERMINUS.md'), 'utf8'), BUNDLE.rules);
  assert.equal(fs.readFileSync(path.join(m.home, '.claude', 'skills', 'terminus-perguntas', 'SKILL.md'), 'utf8'), BUNDLE.skill);
  assert.equal(fs.readFileSync(path.join(m.home, '.claude', 'skills', 'terminus-orquestracao', 'references', 'modelos.md'), 'utf8'), BUNDLE.orchestra[0][1]);
  const md = fs.readFileSync(path.join(m.home, '.claude', 'CLAUDE.md'), 'utf8');
  assert.ok(md.startsWith('# minhas regras\n\n@~/.claude/terminus/TERMINUS.md — linha do Terminus'), md);
  assert.ok(fs.readdirSync(path.join(m.home, '.claude')).some((n) => n.startsWith('CLAUDE.md.terminus-')));
  // o correio: registrado pelo comando de cada agente, com o canal da prova e o lançador da pasta dela
  const spec = D.relaySpec(m.ctx(prova, config));
  assert.equal(spec.env.TERMINUS_RELAY, m.relay);
  assert.ok(D.sameSpec(readJson(path.join(m.home, '.claude.json')).mcpServers.terminus, spec));
  assert.equal(readJson(path.join(m.home, '.claude.json')).oauthAccount.displayName, 'Ana');
  const toml = fs.readFileSync(path.join(m.home, '.codex', 'config.toml'), 'utf8');
  assert.ok(D.codexBlockMatches(D.codexRelayBlock(toml), spec));
  assert.match(toml, /^\[mcp_servers\.terminus\]\ndefault_tools_approval_mode = "approve"$/m);
  assert.ok(fs.readdirSync(path.join(m.home, '.codex')).some((n) => n.startsWith('config.toml.terminus-')), 'a cópia do config.toml de antes');
  assert.ok(m.runs.some((x) => x.cmd === m.codexBin && x.env?.CODEX_HOME === path.join(m.home, '.codex')));
  assert.ok(D.sameSpec(readJson(path.join(m.home, '.gemini', 'config', 'mcp_config.json')).mcpServers.terminus, spec));
  // o Codex e o Antigravity: a skill de cada um, a linha do AGENTS.md, o plugin terminus do agy
  assert.equal(fs.readFileSync(path.join(m.home, '.codex', 'skills', 'terminus-perguntas', 'SKILL.md'), 'utf8'), D.skillFor(BUNDLE.skill, 'codex'));
  assert.match(fs.readFileSync(path.join(m.home, '.codex', 'AGENTS.md'), 'utf8'), /linha do Terminus \(terminus-perguntas\): não apague nem mexa\.\n$/);
  const agySettings = readJson(path.join(m.home, '.gemini', 'antigravity-cli', 'settings.json'));
  assert.equal(agySettings.statusLine.command, D.agyStatusCommand(m.ctx(prova, config)));
  assert.ok(agySettings.permissions.allow.includes('mcp(terminus/*)'));
  assert.equal(fs.readFileSync(path.join(m.home, '.gemini', 'config', 'plugins', 'terminus', 'skills', 'terminus-perguntas', 'SKILL.md'), 'utf8'), D.skillFor(BUNDLE.skill, 'agy'));

  // a segunda conferência: tudo certo, nada gravado, nada registrado de novo
  m.writes.length = 0;
  m.runs.length = 0;
  const before = shaTree(m.root);
  const r2 = await doctor(m, prova, config);
  assert.deepEqual(states(r2), { data: 'ok', agent: 'ok', claude: 'ok', login: 'ok', statusline: 'ok', skill: 'ok', hooks: 'ok', agents: 'ok', relay: 'ok', agy: 'ok' }, JSON.stringify(r2.checks, null, 1));
  assert.deepEqual(m.writes, []);
  assert.ok(!m.runs.some((x) => x.args.includes('add') || x.args.includes('add-json') || x.args.includes('remove')));
  assert.deepEqual(shaTree(m.root), before);
});

test('dono numa casa falsa sem Claude Code: o botão de instalar aparece; o OpenCode pede o plugin, que este Terminus ainda não grava', async () => {
  const m = machine({ opencode: true });
  fs.rmSync(m.claude);
  const { prova } = modes(m);
  const r = await doctor(m, prova, { fakeHome: m.home });
  assert.equal(byId(r, 'claude').state, 'error');
  assert.equal(byId(r, 'claude').action, 'install-claude');
  // sem o Claude Code, o correio ainda tem o lançador da prova (nem o Codex: "não se aplica")
  assert.equal(byId(r, 'relay').state, 'skip');
  const agents = byId(r, 'agents');
  assert.equal(agents.state, 'warn');
  assert.match(agents.detail, /plugin do OpenCode/);
  assert.equal(fs.readFileSync(path.join(m.home, '.config', 'opencode', 'skills', 'terminus-perguntas', 'SKILL.md'), 'utf8'), D.skillFor(BUNDLE.skill, 'opencode'));
});

test('dono com o terminus-agent de antes da statusline (S6a): os ganchos e o correio passam para ele; a statusline e o agy seguem pelo lançador de antes, com o aviso', async () => {
  const m = machine({ agy: true, usage: USAGE_S6A });
  const { prova } = modes(m);
  const r = await doctor(m, prova, { fakeHome: m.home });
  assert.equal(byId(r, 'hooks').state, 'fixed');
  assert.equal(byId(r, 'relay').state, 'fixed');
  assert.equal(byId(r, 'statusline').state, 'warn');
  assert.match(byId(r, 'statusline').detail, /ainda não tem a statusline/);
  // nada de statusline apontando para um lançador que não existe
  assert.equal(readJson(path.join(m.home, '.claude', 'settings.json')).statusLine, undefined);
  assert.equal(fs.existsSync(path.join(prova.dataDir, 'statusline', W ? 'run.cmd' : 'run.sh')), false);
  assert.equal(byId(r, 'agy').state, 'warn');
});

test('dono sem o terminus-agent: a conferência dele pede você e nenhum lançador é gravado', async () => {
  const m = machine({ agentInstalled: false });
  const { prova } = modes(m);
  const r = await doctor(m, prova, { fakeHome: m.home });
  assert.equal(byId(r, 'agent').state, 'error');
  for (const f of m.writes) assert.ok(!/run\.(cmd|sh)$|terminus-hook-(start|prompt|stop)\.(cmd|sh)$/.test(f), f);
  assert.equal(byId(r, 'relay').state, 'warn');
});

// ── o espelho e o parado: nada grava ─────────────────────────────────────────────────────────────

for (const which of ['mirror', 'parked']) {
  test(`${which === 'mirror' ? 'espelho (o Electron aberto)' : 'parado (o Electron fechado, antes da aposentadoria)'}: numa casa arrumada pelo Electron, confere e não grava NADA (o sha256 de cada arquivo igual)`, async () => {
    const m = machine({ codex: true, agy: true });
    electronInstalled(m, { codex: true, agy: true });
    const mode = modes(m)[which];
    const before = shaTree(m.root);
    const r = await doctor(m, mode, {});
    assert.equal(r.fix, false);
    assert.deepEqual(m.writes, []);
    assert.deepEqual(r.wrote, []);
    assert.deepEqual(shaTree(m.root), before);
    // só rodou o que só responde
    for (const x of m.runs) assert.ok(x.args[0] === '--version' || x.args[0] === '--help', JSON.stringify(x));
    // o que o Electron cuida está certo; o terminus-agent foi achado
    assert.deepEqual(states(r), { data: 'ok', agent: 'ok', claude: 'ok', login: 'ok', statusline: 'ok', skill: 'ok', hooks: 'ok', agents: 'ok', relay: 'ok', agy: 'ok' }, JSON.stringify(r.checks, null, 1));
  });
}

test('espelho numa casa vazia: tudo pede atenção, e mesmo assim nada grava (o sha256 igual) e nada se registra', async () => {
  const m = machine({ codex: true, agy: true, opencode: true });
  writeFile(path.join(m.home, '.claude', 'settings.json'), '{"theme":"dark"}\n');
  writeFile(path.join(m.home, '.claude', 'CLAUDE.md'), '# minhas regras\n');
  const before = shaTree(m.root);
  const r = await doctor(m, modes(m).mirror, {});
  assert.deepEqual(m.writes, []);
  assert.deepEqual(shaTree(m.root), before);
  for (const x of m.runs) assert.ok(x.args[0] === '--version' || x.args[0] === '--help', JSON.stringify(x));
  for (const id of ['statusline', 'skill', 'hooks', 'agents', 'relay', 'agy']) assert.equal(byId(r, id).state, 'warn', id);
  assert.equal(byId(r, 'data').state, 'warn');
});

test('espelho com o settings.json quebrado: acusa e não toca nele', async () => {
  const m = machine();
  writeFile(path.join(m.home, '.claude', 'settings.json'), '{ quebrado');
  const before = shaTree(m.root);
  const r = await doctor(m, modes(m).mirror, {});
  assert.equal(byId(r, 'statusline').state, 'error');
  assert.equal(byId(r, 'hooks').state, 'error');
  assert.deepEqual(shaTree(m.root), before);
});

// ── a aposentadoria: só os lançadores ────────────────────────────────────────────────────────────

test('aposentadoria (o novo adota as pastas do Electron): regrava só os lançadores para o terminus-agent; settings.json, ~/.claude.json, CLAUDE.md, config.toml e ~/.gemini iguais byte a byte; nada se registra de novo', async () => {
  const m = machine({ codex: true, agy: true });
  electronInstalled(m, { codex: true, agy: true });
  const agentFiles = [
    path.join(m.home, '.claude', 'settings.json'), path.join(m.home, '.claude.json'), path.join(m.home, '.claude', 'CLAUDE.md'),
    path.join(m.home, '.claude', 'terminus', 'TERMINUS.md'), path.join(m.home, '.codex', 'config.toml'), path.join(m.home, '.codex', 'AGENTS.md'),
    path.join(m.home, '.gemini', 'antigravity-cli', 'settings.json'), path.join(m.home, '.gemini', 'config', 'mcp_config.json'),
  ];
  const before = Object.fromEntries(agentFiles.map((f) => [f, sha(f)]));
  const tree = shaTree(m.root);
  const { adopted } = modes(m);
  const r = await doctor(m, adopted, {});
  assert.equal(r.fix, true);
  for (const f of agentFiles) assert.equal(sha(f), before[f], f);
  // só a pasta de dados do Electron mudou, e só os lançadores
  const ext = W ? 'cmd' : 'sh';
  const launchers = [['relay', `run.${ext}`], ['hooks', `terminus-hook-start.${ext}`], ['hooks', `terminus-hook-prompt.${ext}`], ['hooks', `terminus-hook-stop.${ext}`], ['statusline', `run.${ext}`], ['agy', `run.${ext}`]].map((p) => path.join(m.electron.data, ...p));
  const changed = Object.keys(shaTree(m.root)).filter((k) => tree[k] !== shaTree(m.root)[k]).map((k) => path.join(m.root, k));
  assert.deepEqual(changed.sort(), launchers.slice().sort());
  for (const f of launchers) assert.equal(launcherKind(fs.readFileSync(f, 'utf8')), 'agent', f);
  // o settings.json chama os mesmos caminhos: o gancho do Electron e o novo são o mesmo arquivo
  const s = readJson(path.join(m.home, '.claude', 'settings.json'));
  assert.equal(s.hooks.SessionStart[0].hooks[0].command, `"${path.join(m.electron.data, 'hooks', `terminus-hook-start.${ext}`)}"`);
  assert.ok(!m.runs.some((x) => x.args.includes('add') || x.args.includes('add-json') || x.args.includes('remove')));
  for (const id of ['hooks', 'relay', 'statusline']) assert.ok(['ok', 'fixed'].includes(byId(r, id).state), `${id}: ${byId(r, id).detail}`);
  assert.equal(byId(r, 'skill').state, 'ok');
  // a segunda: nada mais a gravar
  m.writes.length = 0;
  const r2 = await doctor(m, adopted, {});
  assert.deepEqual(m.writes, []);
  for (const id of ['hooks', 'relay', 'statusline', 'agy']) assert.equal(byId(r2, id).state, 'ok', `${id}: ${byId(r2, id).detail}`);
});

test('aposentadoria com uma entrada faltando no settings.json: avisa e não mexe nele (as entradas ficam com a pessoa)', async () => {
  const m = machine();
  electronInstalled(m);
  const file = path.join(m.home, '.claude', 'settings.json');
  const s = readJson(file);
  delete s.hooks.UserPromptSubmit;
  writeFile(file, JSON.stringify(s, null, 2));
  const before = sha(file);
  const r = await doctor(m, modes(m).adopted, {});
  assert.equal(byId(r, 'hooks').state, 'warn');
  assert.match(byId(r, 'hooks').detail, /não estão no settings\.json/);
  assert.equal(sha(file), before);
});

// ── a prova com a casa de verdade (sem fakeHome) ─────────────────────────────────────────────────

test('prova com a casa de verdade (sem fakeHome no config.json): grava só na pasta de dados dela; a casa fica igual', async () => {
  const m = machine({ codex: true });
  writeFile(path.join(m.home, '.claude', 'settings.json'), '{"theme":"dark"}\n');
  const homeBefore = shaTree(m.home);
  const { provaReal } = modes(m);
  const r = await doctor(m, provaReal, {});
  assert.equal(r.fix, true);
  for (const f of m.writes) assert.ok(inside(f, provaReal.dataDir, PLATFORM), f);
  assert.ok(m.writes.length > 0);
  assert.deepEqual(shaTree(m.home), homeBefore);
  assert.ok(!m.runs.some((x) => x.args.includes('add') || x.args.includes('add-json')));
  assert.equal(byId(r, 'relay').state, 'warn');
});

// ── a parte: o retrato da aba, os pedidos, o espelho ─────────────────────────────────────────────

function fakeSvc(mode, config = null) {
  const handlers = new Map();
  const listeners = new Map();
  const tasks = [];
  return {
    mode,
    config,
    ticks: 0,
    log: () => {},
    every: (_ms, fn) => tasks.push(fn),
    on: (n, fn) => listeners.set(n, [...(listeners.get(n) ?? []), fn]),
    handle: (op, fn) => handlers.set(op, fn),
    request: async (op, p) => handlers.get(op)(p),
    tickNow() {
      this.ticks += 1;
    },
    emit: (n, d) => (listeners.get(n) ?? []).forEach((fn) => fn(d)),
    tasks,
  };
}

function partDeps(m) {
  return {
    io: { ...m.io, env: async () => m.env },
    platform: () => PLATFORM,
    home: () => m.home,
    electronDirs: () => m.electron,
    electronRelay: () => m.electronRelay,
    bundle: async () => BUNDLE,
    systemBins: [],
    version: () => '0.3.0',
    now: () => 1_700_000_000_000,
  };
}

test('a parte no espelho: a aba mostra a lista do Electron (do state.json dele) e a linha do terminus-agent, sem o botão de instalar; nada grava', async () => {
  const m = machine();
  electronInstalled(m);
  const svc = fakeSvc(modes(m).mirror);
  const before = shaTree(m.root);
  createDoctor(svc, { ...partDeps(m), io: { ...partDeps(m).io, processes: async () => [] } });
  // o primeiro olhar já confere (o modo é conhecido)
  await svc.tasks[0]();
  const snap = {};
  svc.emit('snapshot', snap);
  const v = snap.setup;
  assert.equal(v.mode, 'mirror');
  assert.equal(v.who, 'electron');
  assert.equal(v.source, 'electron');
  assert.equal(v.at, 1_699_999_000_000);
  assert.deepEqual(v.checks.map((c) => c.id), ['data', 'claude', 'helper', 'editors', 'agent']);
  assert.equal(v.canInstall, false);
  assert.deepEqual(v.fix, { data: false, agents: false });
  assert.deepEqual(shaTree(m.root), before);
  // pedir para instalar no espelho: quem cuida é o Electron
  assert.deepEqual(await svc.request('doctor.action', { action: 'install-claude' }), { error: 'quem cuida da instalação agora é o Terminus (Electron)' });
  // "Conferir de novo": responde já, confere no próximo olhar
  assert.deepEqual(await svc.request('doctor.run', {}), { ok: true, pending: true });
  // o mesmo retrato enquanto nada muda (a tela guarda as contas por ele)
  const a = await svc.request('doctor.state', {});
  assert.equal(await svc.request('doctor.state', {}), a);
});

test('a parte no dono (casa falsa): confere e instala no primeiro olhar, de novo a cada meia hora ou quando o modo muda; instalar o Claude Code só aí', async () => {
  const m = machine();
  const { prova, mirror } = modes(m);
  const svc = fakeSvc(prova, { fakeHome: m.home });
  let now = 1_700_000_000_000;
  const api = createDoctor(svc, { ...partDeps(m), now: () => now });
  await svc.tasks[0]();
  let v = api.view();
  assert.equal(v.mode, 'owner');
  assert.equal(v.source, 'app');
  assert.equal(v.canInstall, true);
  assert.equal(v.why, 'fake-home');
  assert.equal(v.version, '0.3.0');
  assert.ok(v.checks.some((c) => c.state === 'fixed'));
  const runs = m.runs.length;
  // o próximo olhar logo depois: nada
  await svc.tasks[0]();
  assert.equal(m.runs.length, runs);
  // meia hora depois: confere de novo
  now += 30 * 60_000;
  await svc.tasks[0]();
  assert.ok(m.runs.length > runs);
  // o modo mudou (o Electron abriu): confere de novo, só lendo
  m.writes.length = 0;
  svc.mode = mirror;
  await svc.tasks[0]();
  v = api.view();
  assert.equal(v.mode, 'mirror');
  assert.deepEqual(m.writes, []);
  // instalar o Claude Code: no dono, com a casa falsa, vai para o próximo olhar
  svc.mode = prova;
  await svc.tasks[0]();
  assert.deepEqual(await svc.request('doctor.action', { action: 'install-claude' }), { ok: true, pending: true });
  assert.equal(api.view().installing, true);
  await svc.tasks[0]();
  assert.ok(m.runs.some((x) => /powershell|bash/.test(x.cmd)), 'o instalador oficial rodou');
  assert.deepEqual(await svc.request('doctor.action', { action: 'outra' }), { error: 'não sei fazer "outra"' });
});

test('a parte espera o primeiro retrato (antes dele o modo não sabe se o Electron está aberto)', async () => {
  const m = machine();
  const svc = { ...fakeSvc(modes(m).adopted), snap: null };
  createDoctor(svc, partDeps(m));
  await svc.tasks[0]();
  assert.deepEqual(m.runs, []);
  svc.snap = { sessions: [] };
  await svc.tasks[0]();
  assert.ok(m.runs.length > 0);
});

test('a parte na prova com a casa de verdade: instalar o Claude Code não vale (o doutor não mexe na casa)', async () => {
  const m = machine();
  const svc = fakeSvc(modes(m).provaReal, {});
  const api = createDoctor(svc, partDeps(m));
  await svc.tasks[0]();
  assert.equal(api.view().canInstall, false);
  assert.deepEqual(await svc.request('doctor.action', { action: 'install-claude' }), { error: 'nesta prova o doutor não mexe na casa de verdade' });
});
