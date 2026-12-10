// Terminus · o miolo da parte `doctor` (pacote S5): o doutor do Terminus — as conferências do doctor.mjs do Terminus em
// Electron (0.2.56) sobre o que o app dá a um mod, a aba Instalação (o retrato `snap.setup`) e o que só o dono grava.
// Sem `herdr` aqui (os testes rodam no Node: terminus-tests/doctor-unit.test.mjs); o units/doctor.js liga ao app.
//
// O QUE É DO ELECTRON, SEM MUDAR: as contas puras (lib/doctor.js: o caminho de cada arquivo, o texto da linha do
// CLAUDE.md e do AGENTS.md, os ganchos no settings.json, o registro do correio, o bloco do config.toml, a skill de cada
// agente…), as skills que vêm com o mod (skills/, cópias byte a byte) e a ordem, os títulos e os estados de cada
// conferência. O QUE É NOSSO: rodar as conferências sobre o app (ler, gravar, rodar os programas), os lançadores que
// chamam o terminus-agent no lugar do Node (abaixo, `agent*`) e a política de cada modo.
//
// A POLÍTICA (decisões D1 e D2 do dono; mode.js diz o modo):
//   espelho (o Electron aberto), parado (fechado, antes da aposentadoria) e "o Electron voltou": SÓ CONFERE E MOSTRA.
//     Nada grava — nem no ~/.claude, ~/.codex, ~/.gemini, ~/.config/opencode, nem nas pastas do Electron. No espelho, a
//     lista que a aba mostra é a da última conferência do próprio Electron (o `setup` do state.json dele, igual à
//     Instalação dele), mais a linha do terminus-agent; a conferência daqui (só leitura) roda junto e vale quando ele
//     não deixou a dele.
//   dono na aposentadoria (adopted): regrava SÓ os arquivos da pasta de dados (os lançadores, para o terminus-agent, e
//     os textos dos ganchos); as entradas do settings.json, do ~/.claude.json, do config.toml e do ~/.gemini ficam como
//     estão (os caminhos são os mesmos do Electron: nada se registra de novo). O resto só se confere.
//   dono numa pasta própria (as provas, `dataDir` no config.json): grava só dentro dela; nos agentes, só quando a casa
//     do app é a casa falsa que o config.json declara (`fakeHome`, igual a `home()`): aí instala tudo, como o Electron.
//   Toda gravação passa por `put`, que confere a política e o lugar (dentro da pasta de dados, ou da casa falsa) antes
//   de chamar o app; o units/doctor.js ainda recusa qualquer gravação fora do dono.
//
// O CONTRATO COM O terminus-agent (crates/terminus-agent, S6a; a statusline e o agy na S6b):
//   achado em: config.json `agent` → a instalação (Windows: %LOCALAPPDATA%\Programs\terminus\terminus-agent.exe; Mac:
//   /Applications/Terminus.app/Contents/MacOS/terminus-agent) → ao lado do terminus que roda (processList);
//   `terminus-agent --version` → "terminus-agent X.Y.Z"; `--help` lista o que ele faz (mcp, hook role, hook stop,
//   statusline [--chain] e agy-feed — estes dois desde a S6b): o doutor só aponta um lançador para o que ele sabe fazer.
//   <dados>/relay/run.cmd|sh        → terminus-agent mcp
//   <dados>/hooks/terminus-hook-start|prompt.cmd|sh → o texto ao lado (type/cat) + terminus-agent hook role start|prompt
//   <dados>/hooks/terminus-hook-stop.cmd|sh          → terminus-agent hook stop
//   <dados>/statusline/run.cmd|sh   → terminus-agent statusline [--chain]   (só com `statusline` no --help)
//   <dados>/agy/run.cmd|sh          → terminus-agent agy-feed               (só com `agy-feed` no --help)
//   Os ganchos, a statusline e o agy põem TERMINUS_DATA_DIR na pasta de cima quando ninguém pôs (o lançador mora em
//   <dados>/<sub>/): numa prova, com a pasta própria, o terminus-agent lê e grava ali, e não na do Electron.
//
// O que a parte expõe:
//   no retrato   snap.setup = { mode ('owner' | 'mirror' | 'parked' | 'loading'), row, who ('app' | 'electron'),
//                source ('app' | 'electron'), running, installing, at, electronAt, ok, checks: [{ id, title, state,
//                detail, action }], fix: { data, agents }, canInstall, dataDir, error, version }
//   pedidos      'doctor.run'    {}                         → { ok, pending }   (confere já; o fim vem pelo retrato)
//                'doctor.action' { action: 'install-claude' } → { ok, pending } | { error }   (só no dono, na casa dele)
//                'doctor.state'  {}                         → o mesmo de snap.setup
//   svc.doctor = { run(), view(), state() }
import * as D from '../lib/doctor.js';
import { PLUGIN_MARK, PLUGIN_VERSION } from '../lib/doctor-marks.js';
import { path, settle, setPlatform, forgetFiles, forgetFile, knowFile } from '../lib/doctor-host.js';
import { T } from '../texts/doctor.js';

/** Confere sozinho a cada meia hora (o Electron também). */
export const RUN_EVERY_MS = 30 * 60_000;
/** A tarefa olha a cada tanto se há o que fazer (um pedido, o modo mudou, a meia hora passou). */
export const TICK_MS = 1000;
/** Os arquivos da skill de orquestração que vêm com o mod (skills/orquestracao/), na ordem do `orchestraFiles` dele. */
export const ORCHESTRA_FILES = ['references/modelos.md', 'references/roteamento.md', 'SKILL.md'];
/** Os estados de uma conferência (os do Electron). */
export const STATES = ['ok', 'fixed', 'warn', 'error', 'skip'];
/** A marca do que o doutor daqui grava (nos lançadores). */
export const AGENT_MARK = 'pelo terminus-agent';

const message = (e) => String(e?.message ?? e);
const short = (r) => String(r?.stderr || r?.stdout || r?.error || '').trim().slice(0, 120);
const unique = (list) => [...new Set(list)];

// ── a política ───────────────────────────────────────────────────────────────────────────────────

/** Dois caminhos são a mesma pasta (no Windows, sem diferença de maiúsculas e de barra). */
export function samePath(a, b, platform) {
  if (!a || !b) return false;
  const P = platform === 'win32' ? path.win32 : path.posix;
  const n = (p) => {
    const x = P.normalize(String(p)).replace(/[\\/]+$/, '');
    return platform === 'win32' ? x.toLowerCase() : x;
  };
  return n(a) === n(b);
}

/** `file` está dentro de `root` (ou é ela). */
export function inside(file, root, platform) {
  if (!file || !root) return false;
  const P = platform === 'win32' ? path.win32 : path.posix;
  const fold = (p) => (platform === 'win32' ? p.toLowerCase() : p);
  const f = fold(P.normalize(String(file)));
  const r = fold(P.normalize(String(root)).replace(/[\\/]+$/, ''));
  return f === r || f.startsWith(r + P.sep);
}

/**
 * O que o doutor pode arrumar no modo de agora (mode.js): `data` (a pasta de dados do Terminus: os lançadores, os
 * textos dos ganchos), `agents` (as pastas dos agentes e os registros pelos comandos deles). Ver "A POLÍTICA" acima.
 */
export function doctorPolicy(mode, { home = null, fakeHome = null, platform = 'linux' } = {}) {
  if (!mode) return { fix: false, data: false, agents: false, who: 'electron', why: 'loading' };
  if (mode.mode !== 'owner') return { fix: false, data: false, agents: false, who: 'electron', why: mode.mode === 'parked' ? 'parked' : 'mirror' };
  if (mode.row === 'adopted') return { fix: true, data: true, agents: false, who: 'app', why: 'adopted' };
  const fake = Boolean(fakeHome) && samePath(fakeHome, home, platform);
  return { fix: true, data: true, agents: fake, who: 'app', why: fake ? 'fake-home' : 'own-dir' };
}

// ── os lançadores do terminus-agent (o contrato, no começo do arquivo) ─────────────────────────────

const WIN_DATA = 'if not defined TERMINUS_DATA_DIR if not defined ZNOTCH_DATA_DIR set "TERMINUS_DATA_DIR=%~dp0.."';
const SH_DATA = '[ -n "$TERMINUS_DATA_DIR$ZNOTCH_DATA_DIR" ] || { TERMINUS_DATA_DIR="$(cd "$(dirname "$0")/.." && pwd)"; export TERMINUS_DATA_DIR; }';
const exeCmd = (c) => `"${D.cmdPath(c.agent.path, c.env)}"`;
const exeSh = (c) => D.shq(c.agent.path);
const win = (c) => c.platform === 'win32';

/** O servidor do correio (MCP): <dados>/relay/run.cmd|sh. */
export function agentMcpLauncher(c) {
  if (win(c)) return ['@echo off', `rem Terminus: o servidor do correio entre as sessoes (MCP), ${AGENT_MARK}. O doutor do Terminus regrava este arquivo.`, `${exeCmd(c)} mcp`, 'exit /b %errorlevel%', ''].join('\r\n');
  return ['#!/bin/sh', `# Terminus: o servidor do correio entre as sessões (MCP), ${AGENT_MARK}. O doutor do Terminus regrava este arquivo.`, `exec ${exeSh(c)} mcp`, ''].join('\n');
}

/** O gancho do começo (start) ou de cada mensagem (prompt): o texto ao lado e o papel da sessão no grupo. */
export function agentRoleHook(c, id, mode) {
  if (win(c)) return ['@echo off', `rem Terminus: o que as sessoes do Claude Code precisam saber, e o papel de cada uma no grupo, ${AGENT_MARK}. O doutor do Terminus regrava este arquivo.`, WIN_DATA, `type "%~dp0${id}.md"`, `${exeCmd(c)} hook role ${mode}`, 'exit /b 0', ''].join('\r\n');
  return ['#!/bin/sh', `# Terminus: o que as sessões do Claude Code precisam saber, e o papel de cada uma no grupo, ${AGENT_MARK}. O doutor do Terminus regrava este arquivo.`, SH_DATA, `cat "$(dirname "$0")/${id}.md"`, `exec ${exeSh(c)} hook role ${mode}`, ''].join('\n');
}

/** O gancho do fim de cada resposta. */
export function agentStopHook(c) {
  if (win(c)) return ['@echo off', `rem Terminus: confere o fim de cada resposta, ${AGENT_MARK}. O doutor do Terminus regrava este arquivo.`, WIN_DATA, `${exeCmd(c)} hook stop`, 'exit /b 0', ''].join('\r\n');
  return ['#!/bin/sh', `# Terminus: confere o fim de cada resposta, ${AGENT_MARK}. O doutor do Terminus regrava este arquivo.`, SH_DATA, `exec ${exeSh(c)} hook stop`, ''].join('\n');
}

/** A statusline do Claude Code (o --chain passa adiante). */
export function agentStatusline(c) {
  if (win(c)) return ['@echo off', `rem Terminus: a statusline do Claude Code, ${AGENT_MARK}. O doutor do Terminus regrava este arquivo.`, WIN_DATA, `${exeCmd(c)} statusline %*`, 'exit /b %errorlevel%', ''].join('\r\n');
  return ['#!/bin/sh', `# Terminus: a statusline do Claude Code, ${AGENT_MARK}. O doutor do Terminus regrava este arquivo.`, SH_DATA, `exec ${exeSh(c)} statusline "$@"`, ''].join('\n');
}

/** A linha de status do Antigravity CLI (só grava o retrato da sessão). */
export function agentAgyFeed(c) {
  if (win(c)) return ['@echo off', `rem Terminus: a linha de status do Antigravity CLI, ${AGENT_MARK}. O doutor do Terminus regrava este arquivo.`, WIN_DATA, `${exeCmd(c)} agy-feed`, 'exit /b %errorlevel%', ''].join('\r\n');
  return ['#!/bin/sh', `# Terminus: a linha de status do Antigravity CLI, ${AGENT_MARK}. O doutor do Terminus regrava este arquivo.`, SH_DATA, `exec ${exeSh(c)} agy-feed`, ''].join('\n');
}

/** De quem é um lançador: 'missing', 'agent' (o do terminus-agent), 'electron' (pelo Node ou o Terminus como Node) ou 'other'. */
export function launcherKind(text) {
  if (text == null) return 'missing';
  if (/terminus-agent/i.test(text)) return 'agent';
  if (/ELECTRON_RUN_AS_NODE|\bnode\b/.test(text)) return 'electron';
  return 'other';
}

/** O que o `--help` do terminus-agent diz que ele sabe fazer. */
export function agentCaps(help) {
  const h = String(help ?? '');
  return { mcp: /\bmcp\b/.test(h), hook: /hook role/.test(h) && /hook stop/.test(h), statusline: /\bstatusline\b/.test(h), agyFeed: /\bagy-feed\b/.test(h) };
}

/** É o processo do app novo (o executável do terminus, ou o do Herdr num build de casa)? */
const appProcess = (p) => /^(terminus|herdr-app)(\.exe)?$/i.test(String(p?.name ?? '')) || /Terminus\.app[\\/]Contents[\\/]MacOS[\\/]Terminus$/.test(String(p?.exe ?? ''));

// ── a conferência ────────────────────────────────────────────────────────────────────────────────

/**
 * Roda todas as conferências. Com a política do dono, arruma o que ela deixa.
 * @param {any} ctx  o `ctx` do doctor.mjs: { platform, home, env, dataDir, stateDir, claudeDir, claudeJson, settingsFile,
 *                   relayAddress, systemBins?, config? }
 * @param {{ io: any, policy: any, bundle: { skill: string | null, rules: string | null, orchestra: [string, string][] }, now?: () => number, log?: (l: string) => void }} o
 *   io: { look(path) → { exists, text }, list(dir) → nomes | null, write(path, text, expected) → { ok } | { stale } | { error },
 *         chmod?(path), run(cmd, args, { timeout, env }) → { code, stdout, stderr, error? }, processes?() → [{ name, exe }] }
 * @returns {Promise<{ at: number, fix: boolean, checks: any[], ok: boolean, agent: any, wrote: string[] }>}
 */
export async function runDoctor(ctx, { io, policy, bundle, now = () => Date.now(), log = () => {} }) {
  setPlatform(ctx.platform);
  forgetFiles();
  const looks = new Map();
  const key = (f) => (ctx.platform === 'win32' ? String(f).replace(/\//g, '\\').toLowerCase() : String(f));
  const wrote = [];
  const c = {
    ...ctx,
    io,
    policy,
    bundle,
    now,
    log,
    agent: null,
    backedUp: new Set(),
    /** O que se sabe de um arquivo agora: { exists, text } (lido uma vez por conferência; as gravações atualizam). */
    async look(f) {
      const k = key(f);
      if (!looks.has(k)) {
        let l;
        try {
          l = await io.look(f);
        } catch {
          l = { exists: false, text: null };
        }
        looks.set(k, { exists: Boolean(l?.exists), text: typeof l?.text === 'string' ? l.text : null });
        knowFile(f, looks.get(k));
      }
      return looks.get(k);
    },
    read: async (f) => (await c.look(f)).text,
    probe: async (f) => (await c.look(f)).exists,
    /** Esquece um arquivo (um programa de fora o gravou: o `claude mcp add-json`, o `codex mcp add`). */
    forget(f) {
      looks.delete(key(f));
      forgetFile(f);
    },
    /** Uma função copiada do doctor.mjs que lê arquivos de forma síncrona (lib/doctor-host.js). */
    sync: (fn) => settle(fn, (f) => c.look(f)),
    /**
     * Grava, se a política deixa e o lugar é dela: `cls` 'data' (dentro da pasta de dados) ou 'agents' (dentro da casa).
     * `expected`: o texto de antes (null: não existe); sem ele, o de agora. → { ok, wrote } | { ok, unchanged } | { error }.
     */
    async put(cls, f, text, { expected, exec = false } = {}) {
      if (!policy[cls]) throw new Error(`o doutor não grava ${cls} neste modo (${policy.why})`);
      const roots = cls === 'data' ? [ctx.dataDir, ctx.stateDir].filter(Boolean) : [ctx.home];
      if (!roots.some((r) => inside(f, r, ctx.platform))) throw new Error(`${f} fica fora de ${roots.join(' e ')}`);
      const have = expected !== undefined ? expected : await c.read(f);
      if (have === text) return { ok: true, unchanged: true };
      let r;
      try {
        r = await io.write(f, text, have ?? null);
      } catch (e) {
        r = { error: message(e) };
      }
      if (r?.stale) return { error: T.err.changed, stale: true };
      if (!r?.ok) return { error: r?.error ?? 'falhou' };
      looks.set(key(f), { exists: true, text });
      knowFile(f, { exists: true, text });
      wrote.push(f);
      if (exec && ctx.platform !== 'win32' && io.chmod) {
        try {
          await io.chmod(f);
        } catch (e) {
          log(`doutor: chmod ${f}: ${message(e)}`);
        }
      }
      return { ok: true, wrote: true };
    },
    /** A cópia ao lado (`<arquivo>.terminus-<data>.bak`), uma por arquivo e por conferência. */
    async backup(cls, f, raw) {
      if (raw == null || c.backedUp.has(f)) return;
      c.backedUp.add(f);
      await c.put(cls, `${f}.terminus-${D.stamp()}.bak`, raw, { expected: null });
    },
    /** O settings.json (o do Claude Code ou o do agy) com a cópia antes da primeira mexida. */
    async writeSettings(f, raw, next) {
      await c.backup('agents', f, raw);
      return c.put('agents', f, `${JSON.stringify(next, null, 2)}\n`, { expected: raw ?? null });
    },
    run: async (cmd, args, opts = {}) => {
      try {
        return await io.run(cmd, args, opts);
      } catch (e) {
        return { code: 1, stdout: '', stderr: '', error: message(e) };
      }
    },
  };
  let claudeBin;
  c.findClaude = async () => (claudeBin !== undefined ? claudeBin : (claudeBin = await findClaude(c)));
  let homes;
  c.codexHomes = async () => homes ?? (homes = await codexHomes(c));

  const dataBefore = await c.probe(ctx.dataDir);
  const steps = [checkAgent, checkClaude, checkLogin, checkStatusline, checkSkill, checkHooks, checkAgents, checkRelay, checkAgy];
  const checks = [];
  for (const step of steps) {
    try {
      const r = await step(c);
      if (r) checks.push(r);
    } catch (e) {
      log(`doutor: ${step.name}: ${message(e)}`);
      // o `erro` do Electron, com o nome da conferência (cada linha da aba tem um id só dela)
      checks.push({ id: `erro-${step.name.replace(/^check/, '').toLowerCase()}`, title: T.titles.error, state: 'error', detail: message(e) });
    }
  }
  // as pastas por último (as gravações acima as criam), mas na frente da lista, como no Electron
  checks.unshift(await checkData(c, dataBefore));
  return { at: now(), fix: policy.fix, checks: checks.map(clean), ok: !checks.some((x) => x.state === 'error'), agent: c.agent, wrote };
}

/** Só o que a tela usa (o `setupView` do Electron). */
function clean(x) {
  return { id: String(x.id), title: String(x.title), state: STATES.includes(x.state) ? x.state : 'warn', detail: String(x.detail ?? ''), action: x.action ?? null };
}

// ── cada conferência ─────────────────────────────────────────────────────────────────────────────

async function checkData(c, before) {
  const title = T.titles.data;
  if (before) return { id: 'data', title, state: 'ok', detail: c.dataDir };
  c.forget(c.dataDir);
  if (await c.probe(c.dataDir)) return { id: 'data', title, state: 'fixed', detail: T.data.made(c.dataDir) };
  return { id: 'data', title, state: 'warn', detail: T.data.missing(c.dataDir) };
}

/** O terminus-agent: onde está, a versão e o que ele sabe fazer (o contrato, no começo do arquivo). */
async function findAgent(c) {
  const exe = win(c) ? 'terminus-agent.exe' : 'terminus-agent';
  const cands = [];
  if (typeof c.config?.agent === 'string' && c.config.agent.trim()) cands.push(c.config.agent.trim());
  if (win(c)) cands.push(path.join(c.env.LOCALAPPDATA || path.join(c.home, 'AppData', 'Local'), 'Programs', 'terminus', exe));
  else if (c.platform === 'darwin') cands.push('/Applications/Terminus.app/Contents/MacOS/terminus-agent', path.join(c.home, 'Applications', 'Terminus.app', 'Contents', 'MacOS', 'terminus-agent'));
  else cands.push(path.join(c.home, '.local', 'bin', exe), path.join(c.home, '.local', 'share', 'terminus', exe));
  let procs = [];
  try {
    procs = (await c.io.processes?.()) ?? [];
  } catch {
    procs = [];
  }
  for (const p of procs) if (appProcess(p) && p.exe && path.isAbsolute(p.exe)) cands.push(path.join(path.dirname(p.exe), exe));
  for (const cand of unique(cands)) {
    if (!(await c.probe(cand))) continue;
    const v = await c.run(cand, ['--version'], { timeout: 10_000 });
    const m = /^terminus-agent (\d+\.\d+\.\d+)/.exec(String(v.stdout ?? '').trim());
    if (!m) continue;
    const h = await c.run(cand, ['--help'], { timeout: 10_000 });
    return { path: cand, version: m[1], caps: agentCaps(`${h.stdout ?? ''}\n${h.stderr ?? ''}`) };
  }
  return null;
}

async function checkAgent(c) {
  const title = T.titles.agent;
  c.agent = await findAgent(c);
  if (!c.agent) return { id: 'agent', title, state: c.policy.fix ? 'error' : 'warn', detail: c.policy.fix ? T.agent.missing : T.agent.missingMirror };
  const caps = Object.entries(c.agent.caps).filter(([, on]) => on).map(([k]) => T.agent.caps[k]);
  return { id: 'agent', title, state: 'ok', detail: T.agent.ok(c.agent.version, c.agent.path, caps) };
}

/** O Claude Code: o `findClaude` do Electron (os mesmos lugares), lendo pelo app; o comando do Terminus não conta. */
async function findClaude(c) {
  for (const cand of D.claudeCandidates(c)) {
    const l = await c.look(cand);
    // não existe, ou é uma pasta
    if (!l.exists || l.text == null) continue;
    if (!win(c) && l.text.slice(0, 600).includes(D.SHIM_MARK)) continue;
    return cand;
  }
  return null;
}

async function checkClaude(c) {
  const bin = await c.findClaude();
  if (!bin) return { id: 'claude', title: T.titles.claude, state: 'error', detail: T.claude.missing, action: 'install-claude' };
  const r = await c.run(bin, ['--version'], { timeout: 15_000 });
  const version = /(\d+\.\d+\.\d+)/.exec(String(r.stdout ?? ''))?.[1] ?? null;
  return { id: 'claude', title: T.titles.claude, state: 'ok', detail: T.claude.ok(version, bin) };
}

async function checkLogin(c) {
  let a = null;
  try {
    a = JSON.parse(String(await c.read(c.claudeJson)).replace(/^﻿/, ''))?.oauthAccount ?? null;
  } catch {}
  if (!a) return { id: 'login', title: T.titles.login, state: 'warn', detail: T.login.none };
  const name = a.displayName || a.fullName || T.login.account;
  let cred = await c.probe(path.join(c.claudeDir, '.credentials.json'));
  if (!cred && c.platform === 'darwin') cred = (await c.run('security', ['find-generic-password', '-s', 'Claude Code-credentials'], { timeout: 5000 })).code === 0;
  return { id: 'login', title: T.titles.login, state: 'ok', detail: cred ? T.login.cred(name) : T.login.noCred(name) };
}

async function checkStatusline(c) {
  const title = T.titles.statusline;
  const P = D.P(c);
  const dir = P.join(c.dataDir, 'statusline');
  const launcher = P.join(dir, win(c) ? 'run.cmd' : 'run.sh');
  const notes = [];
  let launcherWarn = null;
  // o lançador: o do terminus-agent, quando ele já tem a statusline; senão, o de antes fica
  const want = c.agent?.caps.statusline ? agentStatusline(c) : null;
  if (c.policy.data && want) {
    const r = await c.put('data', launcher, want, { exec: true });
    if (r.wrote) notes.push(T.statusline.launcherMoved);
    else if (r.error) launcherWarn = T.err.write(r.error);
  } else if (c.policy.data && launcherKind(await c.read(launcher)) !== 'agent') launcherWarn = T.statusline.noAgent;
  const { settings, raw } = await c.sync(() => D.readSettings(c.settingsFile));
  if (!settings) return { id: 'statusline', title, state: 'error', detail: T.badJson(path.basename(c.settingsFile)) };
  const kind = await c.sync(() => D.classifyStatusline(settings, c));
  const sl = settings.statusLine;
  if (kind === 'aware') return { id: 'statusline', title, state: 'ok', detail: T.statusline.aware };
  if (kind === 'ours' || kind === 'ours-chain') {
    const originalOk = kind === 'ours' || (await c.probe(P.join(dir, 'original.json')));
    if (!originalOk) {
      if (!c.policy.agents) return { id: 'statusline', title, state: 'warn', detail: T.statusline.originalGone };
      const r = await c.writeSettings(c.settingsFile, raw, { ...settings, statusLine: { ...sl, command: D.launcherCommand(c, false) } });
      return r.error ? { id: 'statusline', title, state: 'warn', detail: T.err.write(r.error) } : { id: 'statusline', title, state: 'fixed', detail: T.statusline.originalGoneFixed };
    }
    if (c.policy.agents && !(Number(sl.refreshInterval) > 0)) {
      const r = await c.writeSettings(c.settingsFile, raw, { ...settings, statusLine: { ...sl, refreshInterval: 10 } });
      return r.error ? { id: 'statusline', title, state: 'warn', detail: T.err.write(r.error) } : { id: 'statusline', title, state: 'fixed', detail: T.statusline.refreshOn };
    }
    // a statusline do settings.json chama o lançador desta pasta (a mesma conta do classifyStatusline): ele tem de estar lá
    const norm = (s) => (win(c) ? String(s).replace(/\//g, '\\').toLowerCase() : String(s));
    if (norm(sl.command).includes(norm(dir)) && !(await c.probe(launcher))) return { id: 'statusline', title, state: 'warn', detail: T.statusline.launcherGone };
    const what = kind === 'ours' ? T.statusline.ours : T.statusline.oursChain;
    return { id: 'statusline', title, state: launcherWarn ? 'warn' : notes.length ? 'fixed' : 'ok', detail: [what, ...notes, launcherWarn].filter(Boolean).join(' · ') };
  }
  if (!c.policy.agents) return { id: 'statusline', title, state: 'warn', detail: kind === 'none' ? T.statusline.none : T.statusline.foreign };
  // sem o lançador do terminus-agent não há o que instalar
  if (!want) return { id: 'statusline', title, state: 'warn', detail: `${kind === 'none' ? T.statusline.none : T.statusline.foreign} · ${T.statusline.noAgent}` };
  if (kind === 'none') {
    const r = await c.writeSettings(c.settingsFile, raw, { ...settings, statusLine: { type: 'command', command: D.launcherCommand(c, false), refreshInterval: 10 } });
    return r.error ? { id: 'statusline', title, state: 'warn', detail: T.err.write(r.error) } : { id: 'statusline', title, state: 'fixed', detail: T.statusline.installed };
  }
  // a de antes continua: o Terminus fica na frente dela
  const saved = await c.put('data', P.join(dir, 'original.json'), JSON.stringify({ command: sl.command, refreshInterval: sl.refreshInterval ?? null, savedAt: new Date(c.now()).toISOString() }, null, 2));
  if (saved.error) return { id: 'statusline', title, state: 'warn', detail: T.err.write(saved.error) };
  const r = await c.writeSettings(c.settingsFile, raw, { ...settings, statusLine: { ...sl, type: 'command', command: D.launcherCommand(c, true), refreshInterval: Number(sl.refreshInterval) > 0 ? sl.refreshInterval : 10 } });
  return r.error ? { id: 'statusline', title, state: 'warn', detail: T.err.write(r.error) } : { id: 'statusline', title, state: 'fixed', detail: T.statusline.chained };
}

/**
 * Um arquivo que o Terminus mantém está como deve? `strict` (o dono instalando): igual ao que vem com este app. Fora
 * disso (o espelho, a aposentadoria nas pastas dos agentes): existe e, se o nosso tem a marca da versão, o de lá também
 * (o Electron pode ter outra versão das regras: quem cuida é ele).
 */
function fresh(have, text, strict) {
  if (strict) return have === text;
  if (have == null) return false;
  return !D.isOurs(text) || D.isOurs(have);
}

async function checkSkill(c) {
  const title = T.titles.skill;
  const p = D.skillPaths(c);
  const { skill, rules, orchestra = [] } = c.bundle ?? {};
  if (skill == null || rules == null) return { id: 'skill', title, state: 'error', detail: T.skill.bundle };
  const strict = c.policy.agents;
  const want = [[p.rules, rules], [p.inDir, skill], [p.file, skill], ...orchestra.map(([rel, text]) => [path.join(c.claudeDir, 'skills', D.ORCHESTRA_NAME, ...rel.split('/')), text])];
  const stale = [];
  for (const [f, text] of want) if (!fresh(await c.read(f), text, strict)) stale.push([f, text]);
  let missing = 0;
  for (const [f] of stale) if ((await c.read(f)) == null) missing++;
  const oldLeft = [];
  for (const f of p.old) if (D.isOurs(await c.read(f))) oldLeft.push(f);
  const mdHave = await c.read(p.claudeMd);
  const md = D.ensureClaudeMdLine(mdHave, D.claudeMdLine(c));
  if (!stale.length && !md.changed && !oldLeft.length) return { id: 'skill', title, state: 'ok', detail: T.skill.ok(p.dir) };
  if (!c.policy.agents) return { id: 'skill', title, state: 'warn', detail: md.changed ? T.skill.noLine : stale.length ? T.skill.missing(p.dir) : T.skill.oldLeft };
  const failed = [];
  for (const [f, text] of stale) {
    const have = await c.read(f);
    // um arquivo que não é do Terminus (sem a marca da versão) fica guardado ao lado
    if (have != null && !D.isOurs(have)) await c.backup('agents', f, have);
    const r = await c.put('agents', f, text);
    if (r.error) failed.push(r.error);
  }
  if (md.changed) {
    // o CLAUDE.md é da pessoa: antes da primeira mexida do Terminus nele, uma cópia ao lado
    if (mdHave && mdHave.trim() && !D.LINE_MARKS.some((m) => mdHave.includes(m)) && !mdHave.includes(D.OLD_BEGIN)) await c.backup('agents', p.claudeMd, mdHave);
    const r = await c.put('agents', p.claudeMd, md.content, { expected: mdHave ?? null });
    if (r.error) failed.push(r.error);
  }
  if (failed.length) return { id: 'skill', title, state: 'warn', detail: T.err.write(failed[0]) };
  const done = [];
  if (stale.length) done.push(missing ? T.skill.installed(D.SKILL_NAME) : T.skill.back);
  if (md.changed) done.push(mdHave?.includes(D.LINE_MARK) ? T.skill.lineBack : mdHave && D.LINE_MARKS.some((m) => mdHave.includes(m)) ? T.skill.lineNow : T.skill.linePut);
  // o mod não apaga arquivos: as regras com o nome antigo ficam, com o aviso
  if (oldLeft.length) done.push(T.skill.oldManual);
  return { id: 'skill', title, state: oldLeft.length ? 'warn' : 'fixed', detail: `${done.join(T.skill.and)} ${T.skill.tail}` };
}

async function checkHooks(c) {
  const title = T.titles.hooks;
  const hp = D.hookPaths(c);
  const texts = [[hp.start.text, D.HOOK_START], [hp.prompt.text, D.HOOK_PROMPT]];
  const launchers = c.agent?.caps.hook
    ? [[hp.start.run, agentRoleHook(c, D.HOOK_IDS.start, 'start')], [hp.prompt.run, agentRoleHook(c, D.HOOK_IDS.prompt, 'prompt')], [hp.stop.run, agentStopHook(c)]]
    : [];
  const { settings, raw } = await c.sync(() => D.readSettings(c.settingsFile));
  if (!settings) return { id: 'hooks', title, state: 'error', detail: T.badJson(path.basename(c.settingsFile)) };
  const want = D.ensureHooks(settings, { start: `"${hp.start.run}"`, prompt: `"${hp.prompt.run}"`, stop: `"${hp.stop.run}"` });
  const runs = [hp.start.run, hp.prompt.run, hp.stop.run];
  if (!c.policy.data) {
    // só confere: os arquivos estão lá (o texto e o lançador são do Electron) e o settings.json chama os três
    let gone = false;
    for (const f of [hp.start.text, hp.prompt.text, ...runs]) if (!(await c.probe(f))) gone = true;
    if (!gone && !want.changed) return { id: 'hooks', title, state: 'ok', detail: T.hooks.ok };
    return { id: 'hooks', title, state: 'warn', detail: T.hooks.missing };
  }
  const done = [];
  const warns = [];
  let textsDone = false;
  for (const [f, text] of texts) {
    const r = await c.put('data', f, text);
    if (r.wrote) textsDone = true;
    if (r.error) warns.push(T.err.write(r.error));
  }
  let moved = false;
  for (const [f, text] of launchers) {
    const r = await c.put('data', f, text, { exec: true });
    if (r.wrote) moved = true;
    if (r.error) warns.push(T.err.write(r.error));
  }
  if (!launchers.length) {
    let ready = true;
    for (const f of runs) if (launcherKind(await c.read(f)) === 'missing') ready = false;
    warns.push(ready ? T.hooks.noAgent : T.hooks.missing);
  }
  if (moved) done.push(T.hooks.launchers);
  else if (textsDone) done.push(T.hooks.files);
  if (want.changed) {
    if (!c.policy.agents) warns.push(T.hooks.entriesMissing);
    else {
      const r = await c.writeSettings(c.settingsFile, raw, want.settings);
      if (r.error) warns.push(T.err.write(r.error));
      else done.unshift(T.hooks.entries);
    }
  }
  if (warns.length) return { id: 'hooks', title, state: 'warn', detail: [...done, ...warns].join(' · ') };
  if (done.length) return { id: 'hooks', title, state: 'fixed', detail: `${done.join(' · ')} — ${T.hooks.tail}` };
  return { id: 'hooks', title, state: 'ok', detail: T.hooks.ok };
}

/** As pastas do Codex (CODEX_HOME e ~/.codex*) com as travas dele: o `codexHomes` do Electron, lendo pelo app. */
async function codexHomes(c) {
  const out = [];
  const add = async (d) => {
    if (d && !out.includes(d) && (await c.probe(path.join(d, 'thread-writer-locks')))) out.push(d);
  };
  await add(c.env.CODEX_HOME);
  let names = [];
  try {
    names = (await c.io.list(c.home)) ?? [];
  } catch {}
  for (const n of names.filter((x) => /^\.codex[\w-]*$/.test(x)).sort()) await add(path.join(c.home, n));
  return out;
}

/** O plugin do OpenCode é o do Terminus (a marca, a versão e a pasta de dados de agora)? */
function pluginFresh(text, c, strict) {
  if (text == null || !text.includes(PLUGIN_MARK)) return false;
  if (!strict) return true;
  return text.includes(`versão ${PLUGIN_VERSION}`) && text.includes(`const DIR = ${JSON.stringify(path.join(c.dataDir, 'opencode'))};`);
}

async function checkAgents(c) {
  const title = T.titles.agents;
  const codex = await c.sync(() => D.findCodex(c));
  const oc = await c.sync(() => D.opencodePaths(c));
  const hasOpencode = Boolean(oc.bin) || (await c.probe(oc.config));
  if (!codex && !hasOpencode) return { id: 'agents', title, state: 'skip', detail: T.agents.none };
  const skill = c.bundle?.skill ?? null;
  const strict = c.policy.agents;
  const homes = codex ? await c.codexHomes() : [];
  // o que a 0.2.31 e as de antes instalaram com o nome antigo (a skill e o plugin)
  const old = [...homes.map((h) => path.join(h, 'skills', D.OLD_SKILL_NAME, 'SKILL.md')), ...(hasOpencode ? oc.old : [])];
  const oldLeft = [];
  for (const f of old) if (D.isOurs(await c.read(f))) oldLeft.push(f);
  // D3: sem o comando `codex` da ponte; ficam a skill, a linha do AGENTS.md e a orquestração
  const want = [];
  if (codex && skill) {
    for (const h of homes) {
      const sk = path.join(h, 'skills', D.SKILL_NAME, 'SKILL.md');
      want.push([sk, D.skillFor(skill, 'codex'), T.agents.skillIn(path.basename(h))]);
      const md = path.join(h, 'AGENTS.md');
      want.push([md, D.ensureAgentsMdLine(await c.read(md), D.agentsMdLine(c, sk)).content, T.agents.lineIn(path.basename(h)), 'line']);
      for (const [rel, text] of c.bundle.orchestra ?? []) want.push([path.join(h, 'skills', D.ORCHESTRA_NAME, ...rel.split('/')), text, T.agents.orchestraIn(D.ORCHESTRA_NAME, path.basename(h))]);
    }
  }
  let pluginBad = false;
  if (hasOpencode) {
    pluginBad = !pluginFresh(await c.read(oc.plugin), c, strict);
    if (skill) {
      want.push([oc.skill, D.skillFor(skill, 'opencode'), T.agents.skillOc]);
      const md = path.join(oc.config, 'AGENTS.md');
      want.push([md, D.ensureAgentsMdLine(await c.read(md), D.agentsMdLine(c, oc.skill)).content, T.agents.lineOc, 'line']);
    }
  }
  const who = [codex && 'Codex', hasOpencode && 'OpenCode'].filter(Boolean).join(T.agents.and);
  const stale = [];
  for (const w of want) {
    const have = await c.read(w[0]);
    if (w[3] === 'line' ? have !== w[1] : !fresh(have, w[1], strict)) stale.push(w);
  }
  if (!stale.length && !oldLeft.length && !pluginBad) return { id: 'agents', title, state: 'ok', detail: T.agents.ok(who) };
  const labels = unique([...stale.map((x) => x[2]), ...(pluginBad ? [T.agents.plugin] : [])]).join(', ');
  if (!c.policy.agents) return { id: 'agents', title, state: 'warn', detail: labels ? T.agents.missing(labels) : T.agents.oldLeft };
  const failed = [];
  for (const [f, text] of stale) {
    const have = await c.read(f);
    // um arquivo que não é do Terminus fica guardado ao lado (o AGENTS.md é da pessoa: a cópia antes da primeira mexida)
    if (have != null && have.trim() && !D.isOurs(have) && !have.includes(PLUGIN_MARK) && !have.includes(D.CODEX_SHIM_MARK) && !D.AGENTS_MARKS.some((m) => have.includes(m))) await c.backup('agents', f, have);
    const r = await c.put('agents', f, text);
    if (r.error) failed.push(r.error);
  }
  const parts = [];
  if (stale.length && !failed.length) parts.push(T.agents.installed(unique(stale.map((x) => x[2])).join(', ')));
  if (failed.length) parts.push(T.err.write(failed[0]));
  if (pluginBad) parts.push(T.agents.pluginNeeded);
  if (oldLeft.length) parts.push(T.agents.oldManual);
  const state = failed.length || pluginBad || oldLeft.length ? 'warn' : 'fixed';
  return { id: 'agents', title, state, detail: `${parts.join(' · ')}${state === 'fixed' ? ` · ${T.agents.tail(who)}` : ''}` };
}

async function checkRelay(c) {
  if (!c.relayAddress) return null;
  const title = T.titles.relay;
  const spec = D.relaySpec(c);
  const done = [];
  const wrong = [];
  // o lançador do servidor: o do terminus-agent (no dono); no espelho, o do Electron tem de estar lá
  const launcherFile = D.relayLauncherPath(c);
  if (c.policy.data && c.agent?.caps.mcp) {
    const r = await c.put('data', launcherFile, agentMcpLauncher(c), { exec: true });
    if (r.wrote) done.push(T.relay.serverNoAgent);
    if (r.error) wrong.push(`${T.relay.server} (${r.error})`);
  } else if (c.policy.data) wrong.push(T.relay.serverNoAgent);
  else if (!(await c.probe(launcherFile))) wrong.push(T.relay.server);
  // o Claude Code: escopo do usuário (vale em todos os projetos), pelo comando dele
  const claude = await c.findClaude();
  if (claude) {
    let have = null;
    try {
      have = JSON.parse(String(await c.read(c.claudeJson)).replace(/^﻿/, ''))?.mcpServers?.[D.RELAY_NAME] ?? null;
    } catch {}
    if (!D.sameSpec(have, spec)) {
      if (!c.policy.agents) wrong.push(T.relay.inClaude);
      else {
        if (have) await c.run(claude, ['mcp', 'remove', '-s', 'user', D.RELAY_NAME], { timeout: 30_000 });
        const r = await c.run(claude, ['mcp', 'add-json', '-s', 'user', D.RELAY_NAME, JSON.stringify({ type: 'stdio', ...spec })], { timeout: 30_000 });
        c.forget(c.claudeJson);
        if (r.code === 0) done.push(T.relay.inClaude);
        else wrong.push(`${T.relay.inClaude} (${short(r) || T.relay.exit(r.code)})`);
      }
    }
    const { settings, raw } = await c.sync(() => D.readSettings(c.settingsFile));
    const allow = settings?.permissions?.allow;
    if (settings && !(Array.isArray(allow) && allow.includes(D.RELAY_ALLOW))) {
      if (!c.policy.agents) wrong.push(T.relay.allowClaude);
      else {
        const next = { ...settings, permissions: { ...(settings.permissions ?? {}), allow: [...(Array.isArray(allow) ? allow : []), D.RELAY_ALLOW] } };
        const r = await c.writeSettings(c.settingsFile, raw, next);
        if (r.error) wrong.push(`${T.relay.allowClaude} (${r.error})`);
        else done.push(T.relay.allowClaude);
      }
    }
  }
  // o Codex: em cada pasta dele (CODEX_HOME), pelo `codex mcp add`
  const codex = await c.sync(() => D.findCodex(c));
  if (codex) {
    for (const h of await c.codexHomes()) {
      const base = path.basename(h);
      const file = path.join(h, 'config.toml');
      const toml = await c.read(file);
      const block = D.codexRelayBlock(toml);
      if (D.codexBlockMatches(block, spec)) {
        const ap = D.withCodexApproval(toml);
        if (!ap.changed) continue;
        if (!c.policy.agents) {
          wrong.push(T.relay.allowCodex(base));
          continue;
        }
        // uma cópia ao lado antes, se o Terminus ainda não tinha guardado nenhuma
        const names = (await c.io.list(h)) ?? [];
        if (!names.some((n) => n.startsWith('config.toml.terminus-'))) await c.backup('agents', file, toml);
        const r = await c.put('agents', file, ap.content, { expected: toml });
        if (r.error) wrong.push(`${T.relay.allowCodex(base)} (${r.error})`);
        else done.push(T.relay.allowCodex(base));
        continue;
      }
      if (!c.policy.agents) {
        wrong.push(T.relay.inCodex(base));
        continue;
      }
      // o config.toml é da pessoa: a cópia ao lado antes da primeira mexida do Terminus nele
      if (toml != null && toml.trim() && !block) await c.backup('agents', file, toml);
      const env = { CODEX_HOME: h };
      if (block) await c.run(codex, ['mcp', 'remove', D.RELAY_NAME], { timeout: 30_000, env });
      const r = await c.run(codex, ['mcp', 'add', D.RELAY_NAME, '--env', `TERMINUS_RELAY=${spec.env.TERMINUS_RELAY}`, '--', spec.command, ...spec.args], { timeout: 30_000, env });
      c.forget(file);
      if (r.code === 0) {
        done.push(T.relay.inCodex(base));
        // e a aprovação no bloco que o codex mcp add acabou de escrever
        const now = await c.read(file);
        const ap = D.withCodexApproval(now);
        if (ap.changed) await c.put('agents', file, ap.content, { expected: now });
      } else wrong.push(`${T.relay.inCodex(base)} (${short(r) || T.relay.exit(r.code)})`);
    }
  }
  if (!claude && !codex) return { id: 'relay', title, state: 'skip', detail: T.relay.none };
  if (wrong.length) return { id: 'relay', title, state: 'warn', detail: T.relay.missing(wrong.length, wrong.join(', ')) };
  if (done.length) return { id: 'relay', title, state: 'fixed', detail: T.relay.installed(done.join(', ')) };
  return { id: 'relay', title, state: 'ok', detail: T.relay.ok };
}

async function checkAgy(c) {
  const agy = await c.sync(() => D.findAgy(c));
  if (!agy) return null;
  const title = T.titles.agy;
  const strict = c.policy.agents;
  const done = [];
  const wrong = [];
  const keep = [];
  // a linha de status: o lançador (o do terminus-agent, quando ele já a tem)
  const launcher = D.P(c).join(c.dataDir, 'agy', win(c) ? 'run.cmd' : 'run.sh');
  if (c.policy.data && c.agent?.caps.agyFeed) {
    const r = await c.put('data', launcher, agentAgyFeed(c), { exec: true });
    if (r.wrote) done.push(T.agy.feedMoved);
    if (r.error) wrong.push(`${T.agy.script} (${r.error})`);
  } else if (launcherKind(await c.read(launcher)) === 'missing') wrong.push(T.agy.script);
  else if (c.policy.data && launcherKind(await c.read(launcher)) !== 'agent') keep.push(T.agy.noAgent);
  const sf = D.agySettingsFile(c);
  const { settings, raw } = await c.sync(() => D.readSettings(sf));
  if (!settings) wrong.push(T.agy.badJson);
  else {
    // só o que importa: o agy regrava o arquivo e tira o que vale zero
    const want = { type: 'command', command: D.agyStatusCommand(c), enabled: true };
    const have = settings.statusLine;
    const ours = !have || /[\\/]agy[\\/]run\.(cmd|sh)"?$/.test(String(have.command ?? ''));
    let next = settings;
    if (!ours) keep.push(T.agy.foreignLine);
    else if (!have || have.stack_with_default || Object.entries(want).some(([k, v]) => have[k] !== v)) {
      const { stack_with_default: _, ...rest } = have ?? {};
      next = { ...next, statusLine: { ...rest, ...want } };
    }
    const allow = settings.permissions?.allow;
    if (!(Array.isArray(allow) && allow.includes(D.AGY_ALLOW))) next = { ...next, permissions: { ...(settings.permissions ?? {}), allow: [...(Array.isArray(allow) ? allow : []), D.AGY_ALLOW] } };
    if (next !== settings) {
      if (!c.policy.agents) wrong.push(T.agy.lineAndAllow);
      else {
        const r = await c.writeSettings(sf, raw, next);
        if (r.error) wrong.push(`${T.agy.lineAndAllow} (${r.error})`);
        else done.push(T.agy.lineAndAllow);
      }
    }
  }
  // as regras e a skill das perguntas: um plugin do Terminus, pasta só dele
  const skill = c.bundle?.skill ?? null;
  if (skill) {
    const plugin = D.agyPluginDir(c);
    const sk = path.join(plugin, 'skills', D.SKILL_NAME, 'SKILL.md');
    const files = [
      [path.join(plugin, 'plugin.json'), `${JSON.stringify({ name: 'terminus' }, null, 2)}\n`],
      [path.join(plugin, 'rules', 'AGENTS.md'), `${D.agentsMdLine(c, sk)}\n`],
      [sk, D.skillFor(skill, 'agy')],
      ...(c.bundle.orchestra ?? []).map(([rel, text]) => [path.join(plugin, 'skills', D.ORCHESTRA_NAME, ...rel.split('/')), text]),
    ];
    let stale = false;
    for (const [f, text] of files) if (!fresh(await c.read(f), text, strict || f.endsWith('AGENTS.md'))) stale = true;
    if (stale) {
      if (!c.policy.agents) wrong.push(T.agy.rules);
      else {
        let failed = null;
        for (const [f, text] of files) {
          const r = await c.put('agents', f, text);
          if (r.error) failed = r.error;
        }
        if (failed) wrong.push(`${T.agy.rules} (${failed})`);
        else done.push(T.agy.rules);
      }
    }
  }
  // o servidor do correio (o mesmo lançador do Claude Code e do Codex)
  if (c.relayAddress) {
    const spec = D.relaySpec(c);
    let have = null;
    try {
      have = JSON.parse(String(await c.read(D.agyMcpFile(c))).replace(/^﻿/, ''))?.mcpServers?.[D.RELAY_NAME] ?? null;
    } catch {}
    if (!D.sameSpec(have, spec)) {
      if (!c.policy.agents) wrong.push(T.agy.relay);
      else {
        const r = await c.run(agy, ['mcp', 'add', '--env', `TERMINUS_RELAY=${spec.env.TERMINUS_RELAY}`, D.RELAY_NAME, '--', spec.command, ...spec.args], { timeout: 30_000 });
        c.forget(D.agyMcpFile(c));
        if (r.code === 0) done.push(T.agy.relay);
        else wrong.push(`${T.agy.relay} (${short(r) || T.relay.exit(r.code)})`);
      }
    }
  }
  const tail = keep.length ? ` · ${keep.join(' · ')}` : '';
  if (wrong.length) return { id: 'agy', title, state: 'warn', detail: T.agy.missing(wrong.length, wrong.join(', '), tail) };
  if (done.length) return { id: 'agy', title, state: keep.length ? 'warn' : 'fixed', detail: T.agy.installed(done.join(', '), tail) };
  return { id: 'agy', title, state: keep.length ? 'warn' : 'ok', detail: keep.length ? keep.join(' · ') : T.agy.ok };
}

// ── a última conferência do Electron (o espelho mostra a dele) ───────────────────────────────────

/** O `setup` do state.json do Terminus em Electron (o que a Instalação dele mostra), ou null. */
export function electronSetup(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  let s;
  try {
    s = JSON.parse(text.replace(/^﻿/, ''))?.setup;
  } catch {
    return null;
  }
  if (!s || !Array.isArray(s.checks)) return null;
  return { at: Number.isFinite(s.at) ? s.at : null, ok: typeof s.ok === 'boolean' ? s.ok : null, checks: s.checks.filter((x) => x && x.id != null).map(clean) };
}

// ── a parte ──────────────────────────────────────────────────────────────────────────────────────

/**
 * @param {any} svc  o serviço (service.js)
 * @param {{
 *   io: any,                                   o mesmo de runDoctor, mais env() → Promise<as variáveis da máquina>
 *   platform(): string, home(): string,
 *   electronDirs(env): { data: string, state: string },   as pastas do Terminus em Electron
 *   electronRelay(env): string | null,         o endereço do correio dele
 *   bundle(): Promise<{ skill, rules, orchestra }>,        as skills que vêm com o mod
 *   version?(): string | null, systemBins?: string[], now?(): number, log?(line): void,
 * }} deps
 */
export function createDoctor(svc, deps) {
  const now = deps.now ?? (() => Date.now());
  const log = (line) => (deps.log ?? ((l) => svc.log?.(l)))(`doutor: ${line}`);
  const state = { running: null, installing: false, installWanted: false, own: null, electron: null, wanted: true, lastAt: -Infinity, lastKey: null, error: null, version: 0, ctx: null };
  let cached = null;
  let cachedKey = '';

  const modeKey = (m) => (m ? `${m.row}|${m.dataDir ?? ''}|${m.stateDir ?? ''}|${m.relay ?? ''}` : '-');
  function touch() {
    state.version += 1;
    svc.tickNow?.();
  }

  /** O `ctx` do doctor.mjs para o modo de agora. */
  async function context(mode, config) {
    const platform = deps.platform();
    const home = deps.home();
    let env = {};
    try {
      env = (await deps.io.env?.()) ?? {};
    } catch (e) {
      log(`as variáveis da máquina: ${message(e)}`);
    }
    setPlatform(platform);
    const electron = deps.electronDirs(env);
    const own = mode?.dirs === 'own' && mode.dataDir;
    const dataDir = own ? mode.dataDir : electron.data;
    const stateDir = own ? mode.stateDir || mode.dataDir : electron.state;
    const claudeDir = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
    const claudeJson = env.CLAUDE_CONFIG_DIR ? path.join(claudeDir, '.claude.json') : path.join(home, '.claude.json');
    // o correio: o da prova (o `relay` do config), ou o endereço do Electron (o mesmo depois da aposentadoria)
    const relayAddress = own ? mode.relay ?? null : deps.electronRelay(env);
    const ctx = { platform, home, env, dataDir, stateDir, claudeDir, claudeJson, settingsFile: path.join(claudeDir, 'settings.json'), relayAddress, config: config ?? null };
    if (deps.systemBins) ctx.systemBins = deps.systemBins;
    return { ctx, electron, policy: doctorPolicy(mode, { home, fakeHome: config?.fakeHome ?? null, platform }) };
  }

  async function run() {
    const mode = svc.mode;
    if (!mode || state.running) return null;
    state.wanted = false;
    state.lastKey = modeKey(mode);
    state.running = { since: now() };
    state.error = null;
    touch();
    try {
      const { ctx, electron, policy } = await context(mode, svc.config);
      state.ctx = { dataDir: ctx.dataDir, platform: ctx.platform };
      const bundle = await deps.bundle();
      // o io que grava só existe para o dono; no resto, nem o caminho de gravar chega ao doutor
      const io = policy.fix ? deps.io : { ...deps.io, write: async () => ({ error: T.err.electronCares }), chmod: null };
      const result = await runDoctor(ctx, { io, policy, bundle, now, log });
      state.own = { ...result, policy };
      if (result.wrote.length) log(`gravou ${result.wrote.length} arquivo(s): ${result.wrote.join(', ')}`);
      // a última conferência do próprio Electron (a do state.json dele), para o espelho mostrar a dele
      if (mode.mode !== 'owner') {
        let text = null;
        try {
          text = (await deps.io.look(path.join(electron.state, 'state.json')))?.text ?? null;
        } catch {}
        state.electron = electronSetup(text);
      } else state.electron = null;
      log(`${policy.why}: ${result.checks.map((x) => `${x.id}=${x.state}`).join(' ')}`);
      return result;
    } catch (e) {
      state.error = message(e);
      log(message(e));
      return null;
    } finally {
      state.lastAt = now();
      state.running = null;
      touch();
    }
  }

  async function install() {
    state.installWanted = false;
    const policy = state.own?.policy;
    if (!policy?.agents || state.installing) return;
    state.installing = true;
    touch();
    try {
      const { cmd, args } = D.claudeInstaller(deps.platform());
      const r = await deps.io.run(cmd, args, { timeout: 600_000 });
      if (r?.code !== 0) state.error = T.err.installFailed(short(r) || T.relay.exit(r?.code));
    } catch (e) {
      state.error = T.err.installFailed(message(e));
    } finally {
      state.installing = false;
      state.wanted = true;
      touch();
    }
  }

  async function tick() {
    if (!svc.mode || state.running || state.installing) return;
    // antes do primeiro retrato o modo ainda não sabe se o Electron está aberto (vale como aberto): a aposentadoria e o
    // parado só se decidem depois dele, e a primeira conferência espera por ele (senão seriam duas ao abrir)
    if ('snap' in svc && svc.snap == null) return;
    if (state.installWanted) return install();
    if (modeKey(svc.mode) !== state.lastKey) state.wanted = true;
    if (!state.wanted && now() - state.lastAt < RUN_EVERY_MS) return;
    await run();
  }

  /** O retrato da aba (snap.setup); o mesmo objeto enquanto nada muda (a tela guarda as contas por ele). */
  function view() {
    const mode = svc.mode ?? null;
    const m = mode ? mode.mode : 'loading';
    const k = `${state.version}|${modeKey(mode)}|${m}`;
    if (cached && k === cachedKey) return cached;
    const policy = state.own?.policy ?? doctorPolicy(mode, { platform: deps.platform?.() ?? 'linux' });
    const own = state.own?.checks ?? [];
    const fromElectron = m !== 'owner' && m !== 'parked' && state.electron?.checks?.length > 0;
    // no espelho: a lista do Electron (a Instalação dele), mais a linha do terminus-agent daqui
    let checks = fromElectron ? [...state.electron.checks, ...own.filter((x) => x.id === 'agent' && !state.electron.checks.some((y) => y.id === 'agent'))] : own;
    // o botão de instalar só onde o doutor daqui pode instalar
    if (!policy.agents) checks = checks.map((x) => (x.action ? { ...x, action: null } : x));
    cached = {
      mode: m,
      row: mode?.row ?? null,
      who: m === 'owner' ? 'app' : 'electron',
      source: fromElectron ? 'electron' : 'app',
      running: Boolean(state.running),
      installing: state.installing || state.installWanted,
      at: fromElectron ? state.electron.at : state.own?.at ?? null,
      electronAt: state.electron?.at ?? null,
      ok: checks.length ? !checks.some((x) => x.state === 'error') : null,
      checks,
      fix: { data: Boolean(policy.data), agents: Boolean(policy.agents) },
      canInstall: Boolean(policy.agents),
      why: policy.why ?? null,
      dataDir: state.ctx?.dataDir ?? null,
      error: state.error,
      version: deps.version?.() ?? null,
    };
    cachedKey = k;
    return cached;
  }

  svc.every?.(TICK_MS, tick, 'doutor');
  svc.on?.('mode', () => {
    state.wanted = true;
  });
  svc.on?.('snapshot', (snap) => {
    if (snap && typeof snap === 'object') snap.setup = view();
  });
  svc.handle?.('doctor.run', () => {
    state.wanted = true;
    touch();
    return { ok: true, pending: true };
  });
  svc.handle?.('doctor.state', () => view());
  svc.handle?.('doctor.action', (p = {}) => {
    const action = String(p?.action ?? '');
    if (action !== 'install-claude') return { error: T.err.unknownAction(action) };
    const mode = svc.mode;
    if (!mode) return { error: T.err.loading };
    if (mode.mode !== 'owner') return { error: T.err.electronCares };
    if (!state.own?.policy?.agents) return { error: T.err.notHere };
    state.installWanted = true;
    touch();
    return { ok: true, pending: true };
  });
  const api = { run, view, state: () => state, tick };
  svc.doctor = api;
  return api;
}
