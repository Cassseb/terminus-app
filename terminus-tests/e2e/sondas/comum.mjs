// Ajudantes das sondas X0 (fora da CI: precisam de uma prova isolada aberta, ver sondas.md).
// Variáveis: TERMINUS_EXE (o app), TM (o tm), PROVA (a pasta da prova, ex. C:/…/prova-x0).
// O ambiente dos processos filhos sai sem as variáveis da sessão do Claude Code que roda a sonda.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const PROVA = (process.env.PROVA || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova-x0').replace(/\\/g, '/');
export const TERMINUS_EXE = process.env.TERMINUS_EXE || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova3/app/terminus/terminus.exe';
export const TM = process.env.TM || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova3/core/tm.exe';
export const LOG = `${PROVA}/log`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^claude/i.test(k)) delete env[k]; // CLAUDE*, e a `claude` do Windows
  env.HERDR_APP_HOME = env.HERDR_APP_HOME || `${PROVA}/home`.replace(/\//g, '\\');
  env.HC_SESSION = env.HC_SESSION || 'prova-x0';
  env.TERMINUS_DATA_DIR = env.TERMINUS_DATA_DIR || `${PROVA}/dados`.replace(/\//g, '\\');
  return { ...env, ...extra };
}

export function run(file, args, { input, env, timeout = 60_000, cwd } = {}) {
  return new Promise((resolve) => {
    let p;
    try {
      p = execFile(file, args, { env: env ?? cleanEnv(), timeout, windowsHide: true, maxBuffer: 32 << 20, cwd }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr || (err && typeof err.code === 'string' ? err.code : '')) }),
    );
    } catch (e) {
      return resolve({ code: 1, stdout: '', stderr: String(e.code || e.message) });
    }
    if (input != null) p.stdin.end(input);
  });
}
export const terminus = (args, o) => run(TERMINUS_EXE, args, o);
export const tm = (args, o) => run(TM, args, o);
export const doCmd = async (name, json) => {
  const r = await terminus(['do', name, ...(json === undefined ? [] : [typeof json === 'string' ? json : JSON.stringify(json)])]);
  let v = null;
  try { v = JSON.parse(r.stdout); } catch {}
  return { ...r, json: v };
};

export function readLog(name = 'sonda.log') {
  try {
    return fs.readFileSync(path.join(LOG, name), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return { raw: l }; } });
  } catch { return []; }
}
export function clearLog(name = 'sonda.log') { try { fs.writeFileSync(path.join(LOG, name), ''); } catch {} }
export async function waitFor(fn, ms = 10_000, step = 250) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(step);
  }
}
// o mesmo FNV-1a do mod de teste (prova-x0/home/mods/sonda/main.js)
export function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16);
}
export const out = (o) => console.log(JSON.stringify(o, null, 2));
