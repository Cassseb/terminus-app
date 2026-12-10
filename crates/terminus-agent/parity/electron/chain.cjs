#!/usr/bin/env node
// A statusline de quem já tinha uma: o Terminus fica NA FRENTE dela. Recebe do
// Claude Code o JSON da sessão (stdin), grava o feed do Terminus e entrega o
// mesmo JSON à statusline de antes, cuja saída passa intacta. O comando de
// antes está em original.json, ao lado deste arquivo (o doutor do Terminus
// guarda e, se o Terminus sair, devolve).
// Qualquer falha do lado do Terminus é engolida: a statusline de antes não
// pode depender dele.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');

// A mesma conta de src/main/paths.mjs. Até a 0.2.32 a pasta se chamava
// ZNotch: a nova vence, e a antiga (ou o atalho dela) vale enquanto a nova não existir.
function dataDir() {
  const one = process.env.TERMINUS_DATA_DIR || process.env.ZNOTCH_DATA_DIR;
  if (one) return one;
  const fs = require('fs');
  const base =
    process.platform === 'win32'
      ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
      : process.platform === 'darwin'
        ? path.join(os.homedir(), 'Library', 'Application Support')
        : process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  const [now, before] = process.platform === 'linux' ? ['terminus', 'znotch'] : ['Terminus', 'ZNotch'];
  const fresh = path.join(base, now);
  return fs.existsSync(fresh) || !fs.existsSync(path.join(base, before)) ? fresh : path.join(base, before);
}

// O Claude Code roda a statusline pelo Git Bash no Windows (bash -c, visto em
// 25/09) e pelo shell da pessoa no Mac: a de antes roda do mesmo jeito.
function shellFor(command) {
  if (process.platform !== 'win32') return { file: process.env.SHELL || '/bin/sh', args: ['-c', command] };
  const candidates = [
    process.env.CLAUDE_CODE_GIT_BASH_PATH,
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'bash.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Git', 'bin', 'bash.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Git', 'bin', 'bash.exe'),
  ].filter(Boolean);
  const bash = /%\w+%/.test(command) ? null : candidates.find((c) => fs.existsSync(c));
  if (bash) return { file: bash, args: ['-c', command] };
  return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `"${command}"`], verbatim: true };
}

function account() {
  try {
    const base = process.env.CLAUDE_CONFIG_DIR || os.homedir();
    const a = JSON.parse(fs.readFileSync(path.join(base, '.claude.json'), 'utf8'))?.oauthAccount;
    return (a && (a.displayName || a.fullName)) || null;
  } catch {
    return null;
  }
}

function model(m) {
  const id = (m && m.id) || '';
  const disp = (m && m.display_name) || '';
  const lower = `${id} ${disp}`.toLowerCase();
  const label = disp || id || 'Claude';
  const family = lower.includes('opus') ? 'opus' : lower.includes('haiku') ? 'haiku' : lower.includes('fable') ? 'fable' : lower.includes('sonnet') ? 'sonnet' : 'other';
  return { label, family };
}

function git(cwd) {
  return new Promise((resolve) => {
    if (!cwd) return resolve(null);
    execFile('git', ['--no-optional-locks', 'status', '--porcelain=v2', '--branch', '--untracked-files=normal'], { cwd, timeout: 400, windowsHide: true }, (err, out) => {
      if (err || !out) return resolve(null);
      let branch = null;
      let oid = null;
      let ahead = 0;
      let behind = 0;
      let dirty = false;
      for (const line of String(out).split('\n')) {
        if (line.startsWith('# branch.head ')) branch = line.slice(14).trim();
        else if (line.startsWith('# branch.oid ')) oid = line.slice(13).trim();
        else if (line.startsWith('# branch.ab ')) {
          const m = line.match(/\+(\d+)\s+-(\d+)/);
          if (m) {
            ahead = Number(m[1]);
            behind = Number(m[2]);
          }
        } else if (line && !line.startsWith('#')) dirty = true;
      }
      if (!branch || branch === '(detached)') branch = oid && oid !== '(initial)' ? `HEAD@${oid.slice(0, 7)}` : null;
      resolve(branch ? { branch, dirty, ahead, behind } : null);
    });
  });
}

async function publish(raw) {
  try {
    const data = JSON.parse(raw.replace(/^\uFEFF/, ''));
    const sid = data?.session_id;
    if (!sid || !/^[\w-]+$/.test(sid)) return;
    const cwd = data?.workspace?.current_dir || data?.cwd || '';
    const computed = {
      account: account(),
      dirName: cwd.split(/[\\/]/).filter(Boolean).pop() || '~',
      git: await git(cwd),
      model: model(data?.model),
      effort: data?.effort?.level ? String(data.effort.level).toLowerCase() : null,
    };
    const dir = path.join(dataDir(), 'feed');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${sid}.json`);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, receivedAt: Date.now(), payload: data, computed, via: 'chain' }));
    fs.renameSync(tmp, file);
  } catch {}
}

function original() {
  try {
    const o = JSON.parse(fs.readFileSync(path.join(__dirname, 'original.json'), 'utf8'));
    return typeof o.command === 'string' && o.command.trim() ? o.command : null;
  } catch {
    return null;
  }
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', async () => {
  // Chamado por si mesmo (a "de antes" apontando para o Terminus de novo): só o
  // feed, senão cada render abriria outro sem parar.
  const command = process.env.TERMINUS_CHAIN || process.env.ZNOTCH_CHAIN ? null : original();
  const feed = publish(raw);
  if (!command) {
    await feed;
    return;
  }
  const sh = shellFor(command);
  const env = { ...process.env, TERMINUS_CHAIN: '1', ZNOTCH_CHAIN: '1' };
  // a statusline de antes é um programa comum: não herda o modo "Electron como Node"
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(sh.file, sh.args, { stdio: ['pipe', 'inherit', 'inherit'], env, windowsHide: true, windowsVerbatimArguments: !!sh.verbatim });
  child.on('error', () => {});
  child.stdin.on('error', () => {});
  child.stdin.end(raw);
  const code = await new Promise((r) => child.on('close', (c) => r(c ?? 0)));
  await feed;
  process.exitCode = code;
});
