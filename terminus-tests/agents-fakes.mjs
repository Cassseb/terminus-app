// Terminus: o que os testes do pacote S4 (agents-*.test.mjs) dividem — um `host` dos leitores sobre o disco do Node
// (com o `readRange` e o `readTail` do R1: o trecho cortado depois da última quebra de linha, o fim começando numa
// linha) e as linhas que o Codex grava (as mesmas dos testes do Electron, codex-cli 0.153.4).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ID = '01a0e878-262b-77d2-b91a-a60e845157c2';
export const ID2 = '02b1f989-373c-88e3-ca2b-b71f956268d3';

export const meta = (id = ID, at = '2026-09-28T14:43:03.340Z', cwd = '/Users/p/IA') => ({ timestamp: at, type: 'session_meta', payload: { id, timestamp: at, cwd, originator: 'codex-tui', cli_version: '0.153.4' } });
export const started = { timestamp: '2026-09-28T14:45:12.000Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't1', started_at: 1790606712, model_context_window: 258400 } };
export const ctx = { timestamp: '2026-09-28T14:45:13.000Z', type: 'turn_context', payload: { cwd: '/Users/p/IA', model: 'gpt-5.6-terra', approval_policy: 'never', effort: 'high' } };
export const tokens = {
  timestamp: '2026-09-28T14:52:14.156Z',
  type: 'event_msg',
  payload: {
    type: 'token_count',
    info: { last_token_usage: { input_tokens: 113690, output_tokens: 721, total_tokens: 114411 }, total_token_usage: { total_tokens: 96000 }, model_context_window: 258400 },
    rate_limits: { limit_id: 'codex', plan_type: 'plus', primary: { used_percent: 10.0, window_minutes: 300, resets_at: 1790624432 }, secondary: { used_percent: 2.0, window_minutes: 10080, resets_at: 1791211232 } },
  },
};
export const done = { timestamp: '2026-09-28T14:52:14.200Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1', completed_at: 1790607134, last_agent_message: 'Terminei a limpeza.\n\n**Perguntas para você:**\n1. Posso apagar os caches do Chrome?' } };
export const ask = {
  timestamp: '2026-09-28T15:00:00.000Z',
  type: 'response_item',
  payload: {
    type: 'function_call',
    name: 'request_user_input',
    call_id: 'call_1',
    arguments: JSON.stringify({ questions: [{ header: 'Cor', id: 'cor', question: 'Qual cor você prefere?', options: [{ label: 'Azul (Recommended)', description: 'a primeira' }, { label: 'Verde', description: 'a segunda' }] }] }),
  },
};
export const jsonl = (list) => list.map((e) => JSON.stringify(e)).join('\n') + '\n';

/** Uma pasta temporária, apagada no fim do teste. */
export function tmpdir(t, prefix = 'terminus-s4-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Grava `text` em `file` (criando as pastas) e põe a data de mudança em `mtime` (ms), se vier. */
export function put(file, text, mtime = null) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  if (mtime != null) fs.utimesSync(file, new Date(mtime), new Date(mtime));
  return file;
}

const info = (file) => {
  try {
    const st = fs.statSync(file);
    return st.isFile() ? { size: st.size, mtime: Math.floor(st.mtimeMs) } : null;
  } catch {
    return null;
  }
};

/**
 * O host dos leitores (units/agents-read.js) sobre o disco do Node. `procs`: { [pid]: { alive, start, ppid, exe } };
 * `exec(cmd, args, opts)`: o que o teste quiser (o lsof, o ajudante, o git); as chamadas ficam em `calls`.
 */
export function diskHost({ home, windows = false, platform = windows ? 'win32' : 'linux', procs = {}, exec = null } = {}) {
  const calls = [];
  return {
    calls,
    windows,
    platform,
    home,
    join: (...p) => path.join(...p),
    listDir: async (dir) => {
      try {
        return fs.readdirSync(dir);
      } catch {
        return null;
      }
    },
    listFiles: async (dir) => {
      try {
        return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => ({ name: e.name, ...info(path.join(dir, e.name)) }));
      } catch {
        return null;
      }
    },
    fileInfo: async (file) => info(file),
    readTail: async (file, bytes = 1 << 20) => {
      try {
        const buf = fs.readFileSync(file);
        const start = Math.max(0, buf.length - bytes);
        let text = buf.subarray(start).toString('utf8');
        if (start > 0) text = text.slice(text.indexOf('\n') + 1);
        return text;
      } catch {
        return null;
      }
    },
    readRange: async (file, offset, bytes = 1 << 20) => {
      try {
        const buf = fs.readFileSync(file);
        const piece = buf.subarray(offset, Math.min(buf.length, offset + bytes));
        const cut = piece.lastIndexOf(10);
        const take = cut >= 0 ? piece.subarray(0, cut + 1) : piece;
        return { text: take.toString('utf8'), next: offset + take.length, size: buf.length };
      } catch {
        return null;
      }
    },
    processTree: async (pids) => Object.fromEntries(pids.map((p) => [String(p), procs[p] ? { ppid: procs[p].ppid ?? null, exe: procs[p].exe ?? null, start: procs[p].start ?? null, alive: procs[p].alive !== false } : { ppid: null, exe: null, start: null, alive: false }])),
    processes: async (pids) => Object.fromEntries(pids.map((p) => [String(p), { alive: Boolean(procs[p]) && procs[p].alive !== false, start: procs[p]?.start ?? null }])),
    exec: async (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      if (!exec) return { code: 1, stdout: '', stderr: 'sem programa' };
      return exec(cmd, args, opts);
    },
  };
}

/** O FILETIME do Windows (100 ns desde 1601) de um instante em ms. */
export const filetime = (ms) => String((ms + 11644473600000) * 1e4);
