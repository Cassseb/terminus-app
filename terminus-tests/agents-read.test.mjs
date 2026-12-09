// Terminus: os leitores do pacote S4 (units/agents-read.js) contra um disco de verdade (pastas temporárias) — o Codex
// pelo lsof (Mac e Linux) e pela conta da hora e da pasta (Windows), com o ajudante do Electron só quando há dúvida; o
// OpenCode pelo arquivo do plugin; o Antigravity pela statusline e pela conversa. Nada aqui toca as pastas do dono.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  startMs,
  isCodexProcess,
  lockHoldersFromLsof,
  assignCodex,
  helperCandidates,
  agyTranscriptPaths,
  createCodexReader,
  createOpencodeReader,
  createAgyReader,
} from '../defaults/mods/terminus/units/agents-read.js';
import { ID, ID2, meta, started, ctx, tokens, done, jsonl, tmpdir, put, diskHost, filetime } from './agents-fakes.mjs';

const MIN = 60_000;

test('o início do processo vira ms: o FILETIME do Windows e os µs do Mac; no Linux, não se sabe', () => {
  const at = Date.UTC(2026, 10, 25, 20, 31, 23);
  assert.equal(startMs(filetime(at), 'win32'), at);
  assert.equal(startMs(String(at * 1000), 'darwin'), at);
  assert.equal(startMs('123456', 'linux'), null);
  assert.equal(startMs(null, 'win32'), null);
  assert.equal(startMs('x', 'win32'), null);
});

test('o processo do Codex é o binário codex (o node que o abre não conta)', () => {
  assert.equal(isCodexProcess({ exe: 'C:\\Users\\a\\AppData\\Roaming\\npm\\node_modules\\@openai\\codex\\vendor\\x86_64-pc-windows-msvc\\codex\\codex.exe' }), true);
  assert.equal(isCodexProcess({ name: 'codex' }), true);
  assert.equal(isCodexProcess({ exe: 'C:\\Program Files\\nodejs\\node.exe' }), false);
  assert.equal(isCodexProcess({ exe: 'C:\\x\\codex-command-runner.exe' }), false);
});

test('Mac e Linux: quem segura a trava pelo lsof (a mesma conta do parseLockHolders do Electron)', () => {
  const out = ['p25858', 'f44', `n/Users/p/.codex2/thread-writer-locks/${ID}.lock`, 'p999', 'f3', 'n/Users/p/.codex2/thread-writer-locks/.coordination.lock', ''].join('\n');
  const m = lockHoldersFromLsof(out);
  assert.equal(m.size, 1);
  assert.deepEqual(m.get(ID), { pid: 25858, home: '/Users/p/.codex2' });
  assert.equal(lockHoldersFromLsof('').size, 0);
});

test('Windows: cada Codex fica com o rollout que nasceu depois dele, na pasta da aba; o mais novo primeiro', () => {
  const t0 = Date.UTC(2026, 10, 25, 12);
  const procs = [
    { pid: 10, startedAt: t0, cwd: 'C:\\a' },
    { pid: 20, startedAt: t0 + 5 * MIN, cwd: 'C:\\b' },
  ];
  const cands = [
    { id: 'A', home: 'h', startedAt: t0 + 1000, mtime: t0 + 9 * MIN, cwd: 'C:/a' },
    { id: 'B', home: 'h', startedAt: t0 + 5 * MIN + 2000, mtime: t0 + 8 * MIN, cwd: 'c:\\b\\' },
    // uma sessão velha, parada antes de os dois abrirem: de ninguém
    { id: 'old', home: 'h', startedAt: t0 - 60 * MIN, mtime: t0 - 30 * MIN, cwd: 'C:\\a' },
  ];
  const r = assignCodex(procs, cands);
  assert.deepEqual(r.holders.get('A'), { pid: 10, home: 'h' });
  assert.deepEqual(r.holders.get('B'), { pid: 20, home: 'h' });
  assert.equal(r.holders.has('old'), false);
  assert.equal(r.ambiguous, false, 'pastas diferentes: sem dúvida');
});

test('Windows: a sessão retomada (nasceu antes do processo, escrita depois) e a dúvida sem a pasta', () => {
  const t0 = Date.UTC(2026, 10, 25, 12);
  // retomada: o rollout é de ontem, mas foi escrito depois que o Codex abriu
  const resumed = assignCodex([{ pid: 7, startedAt: t0, cwd: 'C:\\a' }], [{ id: 'R', home: 'h', startedAt: t0 - 24 * 60 * MIN, mtime: t0 + MIN, cwd: 'C:\\a' }]);
  assert.equal(resumed.holders.get('R')?.pid, 7);
  assert.equal(resumed.ambiguous, false);
  // dois Codex fora das abas (sem pasta): o rollout novo serve aos dois — dúvida (vale o ajudante, se houver)
  const blind = assignCodex(
    [
      { pid: 1, startedAt: t0, cwd: null },
      { pid: 2, startedAt: t0 + MIN, cwd: null },
    ],
    [
      { id: 'X', home: 'h', startedAt: t0 + 2000, mtime: t0 + 3 * MIN, cwd: 'C:\\x' },
      { id: 'Y', home: 'h', startedAt: t0 + MIN + 2000, mtime: t0 + 2 * MIN, cwd: 'C:\\y' },
    ],
  );
  assert.equal(blind.holders.get('Y')?.pid, 2, 'o mais novo fica com o que nasceu depois dele');
  assert.equal(blind.holders.get('X')?.pid, 1);
  assert.equal(blind.ambiguous, true);
  // um Codex sem rollout nenhum: dúvida também
  assert.equal(assignCodex([{ pid: 3, startedAt: t0, cwd: 'C:\\z' }], []).ambiguous, true);
});

test('o ajudante do Electron: pelo processo dele (do código ou instalado)', () => {
  const join = (...p) => path.win32.join(...p);
  const rows = [
    { pid: 1, exe: 'C:\\Users\\ana\\znotch\\node_modules\\electron\\dist\\electron.exe' },
    { pid: 2, exe: 'C:\\Users\\ana\\AppData\\Local\\Programs\\Terminus\\Terminus.exe' },
    { pid: 3, exe: 'C:\\Program Files\\Other\\electron.exe' },
  ];
  assert.deepEqual(helperCandidates(rows, join), [
    'C:\\Users\\ana\\znotch\\bin\\terminus-win.exe',
    'C:\\Users\\ana\\AppData\\Local\\Programs\\Terminus\\resources\\bin\\terminus-win.exe',
  ]);
  assert.deepEqual(helperCandidates([], join), []);
});

test('a conversa do agy: o caminho que ele manda (o _full primeiro) e, de reserva, o da pasta do CLI', () => {
  const join = (...p) => path.win32.join(...p);
  const home = 'C:\\Users\\ana';
  const tp = 'C:\\Users\\ana\\.gemini\\antigravity\\brain\\f7875943-c460-46d6-8429-254bd37dbf43\\.system_generated\\logs\\transcript.jsonl';
  const full = tp.replace(/transcript\.jsonl$/, 'transcript_full.jsonl');
  const got = agyTranscriptPaths({ conversation_id: 'f7875943-c460-46d6-8429-254bd37dbf43', transcript_path: tp }, home, join);
  assert.deepEqual(got.slice(0, 4), [full, tp, full.replace('\\antigravity\\brain\\', '\\antigravity-cli\\brain\\'), tp.replace('\\antigravity\\brain\\', '\\antigravity-cli\\brain\\')]);
  assert.deepEqual(agyTranscriptPaths({ conversation_id: 'f7875943-c460-46d6-8429-254bd37dbf43' }, home, join), [
    join(home, '.gemini', 'antigravity-cli', 'brain', 'f7875943-c460-46d6-8429-254bd37dbf43', '.system_generated', 'logs', 'transcript_full.jsonl'),
    join(home, '.gemini', 'antigravity-cli', 'brain', 'f7875943-c460-46d6-8429-254bd37dbf43', '.system_generated', 'logs', 'transcript.jsonl'),
  ]);
  assert.deepEqual(agyTranscriptPaths({}, home, join), []);
});

/** Uma pasta do Codex de mentira com dois rollouts (um de cada pasta) e as travas. */
function codexHome(t, now) {
  const home = tmpdir(t);
  const ch = path.join(home, '.codex');
  // o dia de hoje (a pasta que a conta pela hora percorre); a trava do primeiro é velha (só o dia o acha), a do segundo, nova
  const d = new Date(now);
  const day = path.join(ch, 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
  put(path.join(ch, 'thread-writer-locks', `${ID}.lock`), '', now - 48 * 60 * MIN);
  put(path.join(ch, 'thread-writer-locks', `${ID2}.lock`), '', now - 4 * MIN);
  put(path.join(day, `rollout-2026-11-25T12-00-00-${ID}.jsonl`), jsonl([meta(ID, new Date(now - 9 * MIN).toISOString(), 'C:\\work\\a'), started, ctx, tokens, done]), now - MIN);
  put(path.join(day, `rollout-2026-11-25T12-05-00-${ID2}.jsonl`), jsonl([meta(ID2, new Date(now - 4 * MIN).toISOString(), 'C:\\work\\b'), started]), now - 2 * MIN);
  put(path.join(ch, 'session_index.jsonl'), `${JSON.stringify({ id: ID, thread_name: 'Limpeza' })}\n`);
  return { home, ch };
}

test('Windows: o leitor acha os Codex abertos pelos processos, a pasta da aba e a hora; lê o título, o estado e os limites', async (t) => {
  const now = Date.now();
  const { home, ch } = codexHome(t, now);
  const procs = { 500: { start: filetime(now - 10 * MIN) }, 600: { start: filetime(now - 5 * MIN) } };
  const host = diskHost({ home, windows: true, procs });
  const reader = createCodexReader(host);
  const rows = [
    { pid: 500, ppid: 50, name: 'codex.exe', exe: 'C:\\npm\\codex.exe' },
    { pid: 600, ppid: 60, name: 'codex.exe', exe: 'C:\\npm\\codex.exe' },
    { pid: 50, ppid: 1, name: 'pwsh.exe', exe: 'C:\\pwsh.exe' },
  ];
  const cwdOf = (pid) => ({ 500: 'C:\\work\\a', 600: 'C:\\work\\b' })[pid] ?? null;
  const r = await reader.read({ rows, cwdOf, now });
  const byId = new Map(r.sessions.map((s) => [s.id, s]));
  assert.equal(byId.get(ID)?.pid, 500);
  assert.equal(byId.get(ID2)?.pid, 600);
  assert.equal(byId.get(ID).title, 'Limpeza');
  assert.equal(byId.get(ID).codexHome, ch);
  assert.equal(byId.get(ID).info.state, 'idle');
  assert.match(byId.get(ID).info.lastAgentMessage, /Posso apagar/);
  assert.equal(byId.get(ID2).info.state, 'busy');
  assert.equal(r.limits.length, 1);
  assert.equal(r.limits[0].home, ch);
  assert.equal(r.limits[0].rateLimits.plan_type, 'plus');
  assert.equal(host.calls.length, 0, 'sem dúvida, o ajudante nem é chamado');
  // sem nenhum Codex rodando: nada aberto, e nada se lê
  assert.deepEqual(await reader.read({ rows: [{ pid: 50, ppid: 1, name: 'pwsh.exe', exe: 'C:\\pwsh.exe' }], cwdOf, now }), { sessions: [], limits: [] });
});

test('Windows: com dúvida, vale o ajudante do Electron (se ele estiver na máquina), uma vez a cada tanto', async (t) => {
  const now = Date.now();
  const { home, ch } = codexHome(t, now);
  const helper = put(path.join(home, 'znotch', 'bin', 'terminus-win.exe'), 'exe');
  const procs = { 500: { start: filetime(now - 10 * MIN) }, 600: { start: filetime(now - 5 * MIN) } };
  const host = diskHost({
    home,
    windows: true,
    procs,
    exec: async (cmd, args) => {
      assert.equal(cmd, helper);
      assert.equal(args[0], 'locks');
      // o ajudante diz o contrário da conta pela hora: é ele que vale
      return { code: 0, stdout: JSON.stringify({ locks: [{ file: path.join(ch, 'thread-writer-locks', `${ID}.lock`), pid: 600 }, { file: path.join(ch, 'thread-writer-locks', `${ID2}.lock`), pid: 500 }] }) };
    },
  });
  const reader = createCodexReader(host);
  const rows = [
    { pid: 500, ppid: 50, name: 'codex.exe', exe: 'C:\\npm\\codex.exe' },
    { pid: 600, ppid: 60, name: 'codex.exe', exe: 'C:\\npm\\codex.exe' },
    { pid: 70, ppid: 1, name: 'electron.exe', exe: path.join(home, 'znotch', 'node_modules', 'electron', 'dist', 'electron.exe') },
  ];
  // fora das abas: sem a pasta, os dois rollouts servem aos dois
  const r = await reader.read({ rows, cwdOf: () => null, now });
  assert.equal(r.sessions.find((s) => s.id === ID)?.pid, 600);
  assert.equal(r.sessions.find((s) => s.id === ID2)?.pid, 500);
  await reader.read({ rows, cwdOf: () => null, now: now + 1000 });
  assert.equal(host.calls.length, 1, 'a resposta do ajudante vale por um tempo');
});

test('Mac e Linux: o leitor pergunta ao lsof quem segura as travas (como o Electron)', async (t) => {
  const now = Date.now();
  const { home, ch } = codexHome(t, now);
  const host = diskHost({
    home,
    exec: async (cmd, args) => {
      assert.equal(cmd, 'lsof');
      assert.deepEqual(args, ['-F', 'pn', '+d', path.join(ch, 'thread-writer-locks')]);
      return { code: 0, stdout: ['p777', `n${path.join(ch, 'thread-writer-locks', `${ID}.lock`).split(path.sep).join('/')}`, ''].join('\n') };
    },
  });
  const r = await createCodexReader(host).read({ rows: [{ pid: 777, ppid: 1, name: 'codex', exe: '/usr/local/bin/codex' }], now });
  assert.equal(r.sessions.length, 1);
  assert.equal(r.sessions[0].id, ID);
  assert.equal(r.sessions[0].pid, 777);
  assert.equal(r.sessions[0].info.model, 'gpt-5.6-terra');
});

test('Codex: o rollout grande lê o começo (a pasta) e o fim (o estado), e as linhas dos patches só do que cresceu', async (t) => {
  const now = Date.now();
  const home = tmpdir(t);
  const ch = path.join(home, '.codex');
  put(path.join(ch, 'thread-writer-locks', `${ID}.lock`), '');
  const PATCH = ['*** Begin Patch', '*** Update File: src/a.ts', '@@', '-velho', '+novo', '+mais um', '*** End Patch'].join('\n');
  const call = (id) => ({ type: 'response_item', payload: { type: 'custom_tool_call', name: 'apply_patch', call_id: id, input: PATCH } });
  const out = (id) => ({ type: 'response_item', payload: { type: 'custom_tool_call_output', call_id: id, output: 'Success.' } });
  const filler = { type: 'response_item', payload: { type: 'message', content: [{ type: 'output_text', text: 'x'.repeat(4000) }] } };
  const file = put(path.join(ch, 'sessions', '2026', '11', '25', `rollout-x-${ID}.jsonl`), jsonl([meta(ID, '2026-11-25T12:00:00Z', '/Users/p/IA'), started, call('a'), out('a'), ...Array.from({ length: 200 }, () => filler), done]));
  const host = diskHost({ home, exec: async () => ({ code: 0, stdout: `p5\nn${path.join(ch, 'thread-writer-locks', `${ID}.lock`).split(path.sep).join('/')}\n` }) });
  const reader = createCodexReader(host);
  let r = await reader.read({ now });
  assert.equal(r.sessions[0].cwd, '/Users/p/IA', 'a pasta vem do começo do arquivo');
  assert.equal(r.sessions[0].info.state, 'idle', 'o estado vem do fim');
  assert.deepEqual(r.sessions[0].info.lines, { added: 2, removed: 1 });
  const fs = await import('node:fs');
  fs.appendFileSync(file, jsonl([call('b'), out('b')]));
  r = await reader.read({ now: now + 1000 });
  assert.deepEqual(r.sessions[0].info.lines, { added: 4, removed: 2 });
});

test('OpenCode: só os arquivos de processos vivos entram; por processo, a mais recente e as que trabalham', async (t) => {
  const dir = tmpdir(t);
  const now = 10_000_000;
  const oc = (id, pid, status, updatedAt) => JSON.stringify({ v: 2, id, pid, directory: '/site', title: id, status, updatedAt });
  put(path.join(dir, 'a.json'), oc('a', 11, 'idle', now - 3_600_000));
  put(path.join(dir, 'b.json'), oc('b', 11, 'idle', now - 60_000));
  put(path.join(dir, 'c.json'), oc('c', 11, 'busy', now - 7_200_000));
  put(path.join(dir, 'd.json'), oc('d', 22, 'idle', now));
  put(path.join(dir, 'e.json'), '{cortado');
  const host = diskHost({ procs: { 11: {} } });
  const got = await createOpencodeReader(host).read(dir, now);
  assert.deepEqual(got.map((o) => o.id).sort(), ['b', 'c'], 'o 22 está morto; o a ficou para trás');
});

test('Antigravity: o retrato mais novo de cada processo vivo, dentro do prazo, e a última resposta da conversa', async (t) => {
  const home = tmpdir(t);
  const feeds = path.join(home, 'dados', 'agy', 'feed');
  const now = Date.now();
  const conv = 'f7875943-c460-46d6-8429-254bd37dbf43';
  const logs = path.join(home, '.gemini', 'antigravity-cli', 'brain', conv, '.system_generated', 'logs');
  put(path.join(logs, 'transcript_full.jsonl'), [
    JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at: '2026-10-02T18:20:49Z', content: 'oi' }),
    JSON.stringify({ step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', created_at: '2026-10-02T18:20:50Z', content: 'Pronto. Posso publicar?' }),
  ].join('\n'));
  const feed = (id, pid, receivedAt) => JSON.stringify({ receivedAt, agyPid: pid, payload: { conversation_id: id, cwd: 'C:\\site', agent_state: 'idle' } });
  put(path.join(feeds, `${conv}.json`), feed(conv, 4242, now - 5000));
  put(path.join(feeds, 'velha.json'), feed('velha-0000-conversa', 4242, now - 60_000));
  put(path.join(feeds, 'morta.json'), feed('morta-0000-conversa', 9999, now));
  put(path.join(feeds, 'antiga.json'), feed('antiga-000-conversa', 4343, now - 13 * 3600e3));
  put(path.join(feeds, `${conv}.pid`), '4242');
  const host = diskHost({ home, procs: { 4242: {}, 4343: {} } });
  const r = await createAgyReader(host).read(feeds, now);
  assert.equal(r.sessions.length, 1);
  assert.equal(r.sessions[0].pid, 4242);
  assert.equal(r.sessions[0].feed.payload.conversation_id, conv);
  assert.equal(r.sessions[0].last.text, 'Pronto. Posso publicar?');
  assert.equal(r.feeds.length, 3, 'o de mais de 12 h não vale');
});
