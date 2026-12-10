// Terminus: o assistente master (pacote S2) — o miolo (units/maestro-auto-core.js) sobre o Maestro de verdade (G7,
// units/maestro-core.js), com um `runWithInput` e um `exec` de mentira (nunca o `claude` nem o `git` de verdade) e o
// disco do Node numa pasta de prova:
//   - o espelho (D1, D7) e o parado: NADA roda — as chamadas contadas (modelo, git, leitura de transcript, aviso) dão
//     zero e todos os arquivos ficam iguais byte a byte; só se mostra o que o Electron gravou (o livro e o log dele);
//   - o dono: cada função desligada não roda sozinha, e o pedido do cartão roda mesmo assim; cada uma ligada dispara
//     no que o Electron dispara (a pergunta grande, o pedido de aval, a permissão, o erro da API, a travada, o loop, o
//     conflito), com os prompts dele (lib/assistant-main.js, literal);
//   - os tetos (85% da janela de 5 h para o que roda sozinho, US$ 2 por dia para tudo) e a medição.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir, fakeSvc, fakeIo, modes, pathsFor, sess, sha } from './g5-fakes.mjs';
import { createMaestro } from '../defaults/mods/terminus/units/maestro-core.js';
import { createMaestroAuto, electronEvents, historyRows, eventFn } from '../defaults/mods/terminus/units/maestro-auto-core.js';
import { normalizeConfig } from '../defaults/mods/terminus/lib/assistant.js';
import { JSON_ONLY } from '../defaults/mods/terminus/lib/assistant-main.js';
import { setHost, transcripts as hostTranscripts } from '../defaults/mods/terminus/lib/assistant-host.js';
import { entriesFromTail } from '../defaults/mods/terminus/lib/pending.js';
import { T, byLanguage } from '../defaults/mods/terminus/texts/maestro-screen.js';

const NOW = Date.parse('2026-12-09T14:00:00');
const iso = (ms) => new Date(ms).toISOString();

/** O que o `claude -p --output-format json` devolve. */
const reply = (text, { cost = 0.004, session = 'conv-1', ok = true } = {}) =>
  JSON.stringify({ type: 'result', subtype: ok ? 'success' : 'error_during_execution', is_error: !ok, result: text, total_cost_usd: cost, usage: { input_tokens: 3300, output_tokens: 60 }, session_id: session, duration_ms: 3100, modelUsage: { 'claude-haiku': {} } });

/** O executor de mentira: responde pelo que o pedido pede (o bloco JSON de cada função) e anota tudo. */
function fakeRun() {
  const calls = [];
  const run = async (cmd, args, o) => {
    calls.push({ cmd, args, o });
    const p = String(o?.input ?? '');
    if (p.includes('terminou com este texto para o usuário')) return { code: 0, stdout: reply('```json\n{"resumo": "Fez o deploy e pergunta se publica.", "sugestao": "1) Sim · 2) a)"}\n```'), stderr: '' };
    if (p.includes('pede o aval do usuário')) return { code: 0, stdout: reply('{"riscos": ["o .env entrou no commit"]}'), stderr: '' };
    if (p.includes('pede permissão para usar')) return { code: 0, stdout: reply('{"explica": "Apaga a pasta build.", "risco": "médio"}'), stderr: '' };
    if (p.includes('O usuário pede a você, sobre isso')) return { code: 0, stdout: reply('{"resposta": "O passo 2 sobe o site.", "sugestao": "Pode seguir só amanhã."}'), stderr: '' };
    return { code: 0, stdout: reply('A API ficou sobrecarregada: espere um minuto e mande "continue".'), stderr: '' };
  };
  return { run, calls };
}

/** O `exec` de mentira (o git do Revisor). */
function fakeExec({ stat = ' app.js | 3 ++-\n 1 file changed\n', diff = 'diff --git a/app.js b/app.js\n+const SEGREDO = 1;\n' } = {}) {
  const calls = [];
  const exec = async (cmd, args, o) => {
    calls.push({ cmd, args, o });
    return { code: 0, stdout: args.includes('--stat') ? stat : diff, stderr: '' };
  };
  return { exec, calls };
}

/**
 * O papel do motor (engine.js) no host das funções copiadas: o transcript de cada sessão e o fim dele já lido. Aqui,
 * do disco do Node na hora (no app, o motor lê o fim de cada transcript a cada tique, quando muda).
 */
function fakeEngineHost(paths, list) {
  const fileOf = (id) => {
    const s = list.find((x) => x.id === id);
    const f = s ? path.join(paths.projects, slug(s.cwd), `${id}.jsonl`) : null;
    return f && fs.existsSync(f) ? f : null;
  };
  setHost({
    transcriptFor: fileOf,
    transcript: (file) => {
      try {
        const st = fs.statSync(file);
        return { size: st.size, mtimeMs: Math.floor(st.mtimeMs), entries: entriesFromTail(fs.readFileSync(file, 'utf8')) };
      } catch {
        return null;
      }
    },
    feedChange: () => null,
    subagents: async () => null,
  });
}

/** O io do app sobre o disco, contando cada leitura (para provar que a parte não lê transcript nenhum). */
function countingIo(paths) {
  const io = fakeIo(paths);
  const reads = [];
  const wrap = (name) => {
    const f = io[name];
    io[name] = async (p, ...rest) => {
      reads.push({ op: name, path: String(p) });
      return f(p, ...rest);
    };
  };
  for (const name of ['readTail', 'readText', 'fileInfo', 'listFiles']) wrap(name);
  io.listDir = async (d) => {
    reads.push({ op: 'listDir', path: String(d) });
    try {
      return fs.readdirSync(d);
    } catch {
      return null;
    }
  };
  io.reads = reads;
  return io;
}

/** Os arquivos de uma pasta e o sha256 de cada um. */
function shaAll(dir) {
  const out = {};
  const go = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) go(p);
      else out[path.relative(dir, p)] = sha(p);
    }
  };
  go(dir);
  return out;
}

const slug = (cwd) => String(cwd).replace(/[^A-Za-z0-9]/g, '-');
const edit = (file, at) => ({ type: 'assistant', timestamp: iso(at), message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: file } }] } });
const failed = (text, at) => ({ type: 'user', timestamp: iso(at), message: { content: [{ type: 'tool_result', is_error: true, content: text }] } });
const said = (text, at) => ({ type: 'assistant', timestamp: iso(at), message: { content: [{ type: 'text', text }] } });

/**
 * Um mundo de prova: o assistant.json (o do dono, ou o do Electron no espelho) com os ajustes, os transcripts, o log do
 * Electron, o Maestro de verdade e a parte.
 */
async function world({ mode = 'owner', on = [], caps = null, ledger = [], sessions = null, transcripts = {}, electronLog = null, clock = NOW, sessionId = null, stat, diff, five = null } = {}) {
  const dir = tmpDir('terminus-s2-');
  const paths = {
    ...pathsFor(dir),
    assistant: path.join(dir, 'assistant'),
    assistantFile: path.join(dir, 'assistant', 'assistant.json'),
    projects: path.join(dir, 'claude', 'projects'),
    log: path.join(dir, 'estado', 'run.log'),
  };
  const functions = Object.fromEntries(on.map((id) => [id, { on: true }]));
  const config = normalizeConfig({ v: 2, functions, ...(caps ? { caps } : {}) });
  fs.mkdirSync(paths.assistant, { recursive: true });
  fs.writeFileSync(paths.assistantFile, JSON.stringify({ v: 1, config, sessionId, ledger, history: [], reminders: [] }, null, 2));
  const list = sessions ?? [
    sess('site', { name: 'site', cwd: '/work/site', state: 'busy', since: clock - 3600e3, where: { terminal: 't-site' } }),
    sess('api', { name: 'api', cwd: '/work/api', state: 'idle', where: { terminal: 't-api' } }),
  ];
  for (const [id, entries] of Object.entries(transcripts)) {
    const s = list.find((x) => x.id === id);
    const f = path.join(paths.projects, slug(s.cwd), `${id}.jsonl`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  }
  if (electronLog != null) {
    fs.mkdirSync(path.dirname(paths.log), { recursive: true });
    fs.writeFileSync(paths.log, electronLog);
  }
  const io = countingIo(paths);
  const svc = fakeSvc({ mode: modes[mode](dir), io });
  svc.engine = { feeds: () => [] };
  fakeEngineHost(paths, list);
  const t = { now: clock };
  const fake = fakeRun();
  const git = fakeExec({ stat, diff });
  const notified = [];
  const sounds = [];
  const maestro = createMaestro(svc, { now: () => t.now, home: dir, runWithInput: fake.run, findClaude: async () => 'C:/bin/claude.exe', notify: () => {}, playSound: () => {}, log: () => {} });
  const auto = createMaestroAuto(svc, { now: () => t.now, exec: git.exec, notify: (n) => notified.push(n), playSound: (s) => sounds.push(s), log: () => {} });
  const windows = five == null ? [] : [{ id: 'five_hour', used: five, resetsAt: clock + 3600e3 }];
  const publish = (next = list) => svc.publish({ sessions: next.map((s) => ({ ...s })), limits: { stale: false, windows } });
  publish();
  await maestro.ensure();
  publish();
  return { dir, paths, io, svc, t, fake, git, notified, sounds, maestro, auto, publish, list };
}

/** Um passo do relógio: o retrato, as duas tarefas e o que elas começaram. */
async function step(w, next) {
  w.publish(next);
  await w.auto.watch();
  await w.auto.tick();
  await w.auto.idle();
  w.publish(next);
}

const big = (key = 'r1') => ({ kind: 'reply', key, text: `Fiz o deploy.\n${'detalhe '.repeat(200)}\nPublico?`, question: 'Publico?', questions: [{ question: 'Publico?', options: [] }] });
const release = (key = 'r2') => ({ kind: 'reply', key, text: 'Terminei. Posso fazer o commit e o push?', question: 'Posso fazer o commit e o push?', questions: [{ question: 'Posso fazer o commit e o push?', options: [] }] });
const small = (key = 'r3') => ({ kind: 'reply', key, text: 'Sigo?', question: 'Sigo?', questions: [{ question: 'Sigo?', options: [] }] });
const permission = (key = 'p1') => ({ kind: 'permission', key, tool: 'Bash', detail: 'rm -rf build', preview: ['Bash command', '', 'rm -rf build'] });
const apiError = (key = 'err:1') => ({ kind: 'reply', key, text: 'API Error: 529 overloaded', error: { text: 'API Error: 529 Overloaded' } });

const withPending = (w, map) => w.list.map((s) => (map[s.id] !== undefined ? { ...s, pending: map[s.id], state: map[s.id] ? 'waiting' : s.state } : s));
const sessOf = (w, id) => w.svc.snap.sessions.find((s) => s.id === id);
const inputs = (w) => w.fake.calls.map((c) => c.o.input);
const fnOfCall = (c) => c.args[c.args.indexOf('--model') + 1] ?? 'default';

// o que o Electron grava: as chamadas do assistente dele e os avisos sem modelo no log
const ELECTRON_LEDGER = [
  { fn: 'diagnose', at: NOW - 3600e3, model: 'haiku', ok: true, costUsd: 0.004, tokens: { input: 3300, output: 60 }, durationMs: 3000, label: 'site' },
  { fn: 'triage', at: NOW - 1800e3, model: 'haiku', ok: true, costUsd: 0.005, tokens: { input: 3400, output: 80 }, durationMs: 3200, label: 'api' },
];
const ELECTRON_LOG = [
  `${iso(NOW - 1200e3)} correio: ouvindo`,
  `${iso(NOW - 900e3)} assistente: conflito · app.js — site e api editaram nos últimos 30 min (/work/app.js)`,
  `${iso(NOW - 600e3)} assistente: loop · site · o mesmo erro 3 vezes seguidas`,
  `${iso(NOW - 300e3)} assistente: diagnose (site) · haiku · ok · US$ 0.0040 · 3300+60 tokens`,
].join('\n');
// os transcripts de duas sessões que mexem no mesmo arquivo, e uma que erra três vezes igual
const CONFLICT = {
  site: [edit('/work/app.js', NOW - 20 * 60e3), said('feito', NOW - 19 * 60e3)],
  api: [edit('/work/app.js', NOW - 10 * 60e3)],
};
const LOOP = { site: [failed('Error: cannot find module x', NOW - 6e4), failed('Error: cannot find module x', NOW - 5e4), failed('Error: cannot find module x', NOW - 4e4)] };

// ── o espelho e o parado: nada roda ─────────────────────────────────────────────────────────────────
for (const mode of ['mirror', 'parked']) {
  test(`${mode === 'mirror' ? 'o espelho (Electron aberto)' : 'o parado'}: com todas as funções ligadas no Electron, nada roda, nada se lê dos transcripts, nada se grava`, async () => {
    const all = ['diagnose', 'conflict', 'triage', 'review', 'loop', 'permission'];
    const w = await world({ mode, on: all, ledger: ELECTRON_LEDGER, transcripts: { site: [...CONFLICT.site, ...LOOP.site], api: CONFLICT.api }, electronLog: ELECTRON_LOG, five: 10 });
    const before = shaAll(w.dir);
    // tudo o que no dono dispararia: a pergunta grande, o aval, a permissão, o erro da API, o conflito, o loop
    await step(w);
    await step(w, withPending(w, { site: big(), api: permission() }));
    await step(w, withPending(w, { site: release(), api: apiError() }));
    await w.svc.runTasks();
    for (let i = 0; i < 3; i++) await step(w, withPending(w, { site: big('r9'), api: null }));
    // o cartão também não chama
    const a = await w.svc.request('maestro.card', { sessionId: 'site' });
    const b = await w.svc.request('maestro.card', { sessionId: 'site', ask: 'quais os riscos?' });
    assert.equal(a.error, mode === 'mirror' ? T.auto.mirror : T.auto.parked);
    assert.equal(b.error, a.error);
    await w.auto.idle();
    // as contas: zero chamadas ao modelo, zero git, zero leitura de transcript, zero aviso, zero gravação
    assert.equal(w.fake.calls.length, 0, 'nenhum claude -p');
    assert.equal(w.git.calls.length, 0, 'nenhum git');
    assert.deepEqual(w.io.reads.filter((r) => r.path.startsWith(w.paths.projects)), [], 'a parte não lê transcript');
    // os transcripts estão à mão (o motor os lê para o painel em qualquer modo), e mesmo assim nada roda
    assert.ok(hostTranscripts.get(path.join(w.paths.projects, slug('/work/site'), 'site.jsonl'))?.entries.length > 0);
    assert.equal(w.notified.length, 0, 'nenhum aviso');
    assert.equal(w.sounds.length, 0, 'nenhum som');
    assert.deepEqual(w.svc.attention['maestro-auto'] ?? [], []);
    assert.deepEqual(w.io.writes, [], 'nada gravado pelo io');
    assert.deepEqual(shaAll(w.dir), before, 'todos os arquivos iguais byte a byte');
    // o cartão e a linha da sessão sem nada do Maestro daqui
    for (const s of w.svc.snap.sessions) {
      assert.equal(s.pending?.assist, undefined, `${s.id}: sem nota no cartão`);
      assert.equal(s.diagnosis, undefined, `${s.id}: sem diagnóstico`);
    }
    // só se mostra o que o Electron gravou: as chamadas do assistant.json dele e os avisos do log dele
    const v = w.svc.snap.maestroAuto;
    assert.equal(v.source, 'electron');
    assert.equal(v.owner, false);
    assert.equal(v.live, false);
    assert.equal(v.reason, mode === 'mirror' ? T.auto.mirror : T.auto.parked);
    assert.deepEqual(v.history.map((h) => `${h.kind}:${h.fn}`), ['event:loop', 'event:conflict', 'call:triage', 'call:diagnose']);
    assert.equal(v.history.find((h) => h.fn === 'loop').title, 'site pode estar em loop');
    assert.equal(v.history.find((h) => h.fn === 'triage').label, 'api');
    // o log se lê só quando muda
    const logReads = w.io.reads.filter((r) => r.path === w.paths.log && r.op === 'readTail').length;
    assert.equal(logReads, 1);
  });
}

// ── o dono: desligadas, só o pedido do cartão roda ─────────────────────────────────────────────────
test('o dono com tudo desligado (o padrão): nada roda sozinho; o botão do cartão roda a triagem mesmo assim, no Haiku, com o prompt do Electron', async () => {
  const w = await world({ transcripts: { site: [...CONFLICT.site, ...LOOP.site], api: CONFLICT.api } });
  await step(w);
  await step(w, withPending(w, { site: big(), api: permission() }));
  await step(w, withPending(w, { site: release(), api: apiError() }));
  assert.equal(w.fake.calls.length, 0);
  assert.equal(w.git.calls.length, 0);
  assert.equal(w.notified.length, 0);
  assert.deepEqual(w.io.reads.filter((r) => r.path.startsWith(w.paths.projects)), [], 'sem função ligada, nenhum transcript lido');
  // a nota existe vazia: o cartão oferece o pedido
  assert.deepEqual(sessOf(w, 'site').pending.assist, { summary: null, suggestion: null, risks: null, explain: null, risk: null, asked: null, answer: null, working: false, failed: null });
  // o pedido do cartão: a pergunta grande (não é de aval) vira triagem
  const next = withPending(w, { site: big('r7'), api: null });
  await step(w, next);
  const r = await w.svc.request('maestro.card', { sessionId: 'site' });
  assert.deepEqual(r, { ok: true });
  await w.auto.idle();
  w.publish(next);
  assert.equal(w.fake.calls.length, 1);
  const c = w.fake.calls[0];
  assert.equal(fnOfCall(c), 'haiku');
  assert.ok(c.o.input.startsWith('A sessão "site" (pasta /work/site) terminou com este texto para o usuário:\n---\n'));
  assert.ok(c.o.input.includes(`${JSON_ONLY} {"resumo": "...", "sugestao": "..."}`));
  assert.ok(!c.args.includes('--resume'), 'avulso: sem a conversa guardada');
  const a = sessOf(w, 'site').pending.assist;
  assert.equal(a.summary, 'Fez o deploy e pergunta se publica.');
  assert.equal(a.suggestion, '1) Sim · 2) a)');
  assert.equal(a.working, false);
  // a chamada foi medida, com a função e a sessão
  const last = w.maestro.ledger().at(-1);
  assert.deepEqual([last.fn, last.label, last.model, last.ok], ['triage', 'site', 'haiku', true]);
});

test('o pedido do cartão: a pergunta de aval vai ao Revisor (com o git diff) e a permissão vai à explicação, mesmo desligados', async () => {
  const w = await world();
  const next = withPending(w, { site: release(), api: permission() });
  await step(w, next);
  await w.svc.request('maestro.card', { sessionId: 'site' });
  await w.svc.request('maestro.card', { sessionId: 'api' });
  await w.auto.idle();
  w.publish(next);
  assert.deepEqual(w.git.calls.map((c) => c.args.join(' ')), ['-C /work/site diff HEAD --stat', '-C /work/site diff HEAD']);
  assert.equal(w.git.calls[0].o.timeout, 8000);
  const review = inputs(w).find((p) => p.includes('pede o aval do usuário'));
  assert.ok(review.includes('O que mudou na pasta /work/site (git diff HEAD):\n app.js | 3 ++-'));
  assert.ok(review.includes('+const SEGREDO = 1;'));
  assert.deepEqual(sessOf(w, 'site').pending.assist.risks, ['o .env entrou no commit']);
  const perm = sessOf(w, 'api').pending.assist;
  assert.deepEqual([perm.explain, perm.risk], ['Apaga a pasta build.', 'médio']);
  // o revisor vai no Sonnet (o padrão do Electron); a permissão no Haiku
  const models = w.fake.calls.map((c) => [c.o.input.includes('pede o aval') ? 'review' : 'permission', fnOfCall(c)]);
  assert.deepEqual(models.sort(), [['permission', 'haiku'], ['review', 'sonnet']]);
});

test('o pedido de aval sem nada mudado: nem chama o modelo, e o cartão diz que o revisor não viu risco', async () => {
  const w = await world({ stat: '', diff: '' });
  const next = withPending(w, { site: release() });
  await step(w, next);
  await w.svc.request('maestro.card', { sessionId: 'site' });
  await w.auto.idle();
  w.publish(next);
  assert.equal(w.fake.calls.length, 0);
  assert.deepEqual(sessOf(w, 'site').pending.assist.risks, []);
});

test('"ou peça outra coisa ao Maestro…": avulso (sem --resume, mesmo com a conversa guardada), a resposta e a sugestão no cartão', async () => {
  const w = await world({ sessionId: 'conversa-guardada' });
  const next = withPending(w, { site: small() });
  await step(w, next);
  const r = await w.svc.request('maestro.card', { sessionId: 'site', ask: 'explique o passo 2' });
  assert.deepEqual(r, { ok: true });
  await w.auto.idle();
  w.publish(next);
  assert.equal(w.fake.calls.length, 1);
  const c = w.fake.calls[0];
  assert.ok(!c.args.includes('--resume'));
  assert.equal(fnOfCall(c), 'sonnet', 'o modelo do "Fale com o Maestro"');
  assert.ok(c.o.input.includes('O usuário pede a você, sobre isso: "explique o passo 2"'));
  const a = sessOf(w, 'site').pending.assist;
  assert.deepEqual([a.asked, a.answer, a.suggestion], ['explique o passo 2', 'O passo 2 sobe o site.', 'Pode seguir só amanhã.']);
  // a conversa do dono com o Maestro fica intacta
  assert.equal(w.maestro.view().sessionId, 'conversa-guardada');
  // a pergunta que já não está aberta
  const gone = await w.svc.request('maestro.card', { sessionId: 'api', ask: 'oi' });
  assert.equal(gone.error, T.auto.gone);
});

// ── o dono: ligadas, cada uma no que o Electron dispara ────────────────────────────────────────────
test('triagem ligada: só a pergunta nova e grande, uma vez (a primeira olhada não dispara nas que já estavam abertas)', async () => {
  const w = await world({ on: ['triage'] });
  // já aberta quando o Terminus olhou pela primeira vez: não dispara
  await step(w, withPending(w, { site: big('antes') }));
  assert.equal(w.fake.calls.length, 0);
  await step(w, withPending(w, { site: big('r1') }));
  assert.equal(w.fake.calls.length, 1);
  await step(w, withPending(w, { site: big('r1') }));
  assert.equal(w.fake.calls.length, 1, 'a mesma pergunta não roda de novo');
  await step(w, withPending(w, { site: small('r2') }));
  assert.equal(w.fake.calls.length, 1, 'a pergunta curta não vai à triagem');
  // a pergunta que você acabou de responder não dispara a próxima etapa
  w.svc.emit('answered', { sessionId: 'site' });
  await step(w, withPending(w, { site: big('r3') }));
  assert.equal(w.fake.calls.length, 1);
  w.t.now += 16_000;
  await step(w, withPending(w, { site: big('r4') }));
  assert.equal(w.fake.calls.length, 2);
});

test('permissão e revisor ligados: disparam sozinhos na permissão e no pedido de aval', async () => {
  const w = await world({ on: ['permission', 'review'] });
  await step(w);
  await step(w, withPending(w, { site: release(), api: permission() }));
  assert.equal(w.fake.calls.length, 2);
  assert.equal(w.git.calls.length, 2);
  assert.ok(sessOf(w, 'api').pending.assist.explain);
  assert.ok(sessOf(w, 'site').pending.assist.risks.length);
});

test('conflito ligado: duas sessões no mesmo arquivo em 30 min — um aviso só, sem modelo', async () => {
  const w = await world({ on: ['conflict'], transcripts: CONFLICT });
  await step(w);
  assert.equal(w.fake.calls.length, 0, 'sem modelo');
  assert.equal(w.notified.length, 1);
  assert.equal(w.notified[0].title, 'Duas sessões no mesmo arquivo');
  assert.equal(w.notified[0].body, 'app.js — site e api editaram nos últimos 30 min (/work/app.js)');
  assert.equal(w.notified[0].level, 'error');
  assert.deepEqual(w.notified[0].action, { name: 'pane.focus', args: { terminal: 't-api' } }, 'o clique vai à sessão que mexeu por último');
  assert.equal(w.sounds[0], 'blocked');
  const att = w.svc.attention['maestro-auto'];
  assert.equal(att.length, 1);
  assert.equal(att[0].kind, 'notice');
  // de novo: o mesmo conflito não avisa outra vez; a edição mais velha que meia hora sai
  await step(w);
  assert.equal(w.notified.length, 1);
  assert.deepEqual(w.svc.snap.maestroAuto.history.map((h) => `${h.kind}:${h.fn}`), ['event:conflict']);
  // o aviso sai da fila em 60 s
  w.t.now += 61_000;
  await step(w);
  assert.deepEqual(w.svc.attention['maestro-auto'], []);
});

test('loop ligado: o mesmo erro três vezes numa sessão trabalhando — o aviso, e o diagnóstico só se ele também estiver ligado', async () => {
  const alone = await world({ on: ['loop'], transcripts: LOOP });
  await step(alone);
  assert.equal(alone.notified.length, 1);
  assert.equal(alone.notified[0].title, 'site pode estar em loop');
  assert.equal(alone.notified[0].body, 'o mesmo erro 3 vezes seguidas');
  assert.equal(alone.fake.calls.length, 0, 'sem o diagnóstico ligado, sem modelo');

  const both = await world({ on: ['loop', 'diagnose'], transcripts: LOOP });
  await step(both);
  assert.equal(both.fake.calls.length, 1);
  const p = both.fake.calls[0].o.input;
  assert.ok(p.startsWith('A sessão "site" (pasta /work/site) pode estar em loop: o mesmo erro 3 vezes seguidas (Error: cannot find module x).'));
  assert.ok(p.includes('O fim da conversa dela (o mais recente embaixo):\nusuário/ferramenta: [resultado: Error: cannot find module x]'));
  assert.ok(p.endsWith('Em até 3 linhas: o motivo mais provável e o que o usuário deve fazer.'));
  assert.equal(fnOfCall(both.fake.calls[0]), 'haiku');
  assert.deepEqual(both.notified.map((n) => n.title), ['site pode estar em loop', 'Diagnóstico de site']);
  assert.equal(sessOf(both, 'site').diagnosis.text, 'A API ficou sobrecarregada: espere um minuto e mande "continue".');
  // o diagnóstico sai da linha depois de 2 h (a hora dele é a do Date.now(), como no Electron)
  both.t.now = sessOf(both, 'site').diagnosis.at + 2 * 3600e3 + 1000;
  both.publish();
  assert.equal(sessOf(both, 'site').diagnosis, null);
});

test('diagnóstico ligado: o erro da API novo vai ao modelo com o fim da conversa', async () => {
  const w = await world({ on: ['diagnose'], transcripts: { api: [said('vou rodar os testes', NOW - 6e4)] } });
  await step(w);
  await step(w, withPending(w, { api: apiError('err:2') }));
  assert.equal(w.fake.calls.length, 1);
  const p = w.fake.calls[0].o.input;
  assert.ok(p.startsWith('A sessão "api" (pasta /work/api) parou por um erro da API: API Error: 529 Overloaded.'));
  assert.ok(p.includes('Claude: vou rodar os testes'));
  assert.ok(p.includes(`O transcript inteiro está em ${path.join(w.paths.projects, slug('/work/api'), 'api.jsonl')}`));
  // o cartão do erro não ganha a nota do Maestro (o do erro tem o dele)
  assert.equal(sessOf(w, 'api').pending.assist, undefined);
  assert.ok(sessOf(w, 'api').diagnosis.text);
});

test('diagnóstico ligado: a sessão que pode ter travado (o `s.stuck` que o motor põe no retrato) — um diagnóstico por parada', async () => {
  const stuck = { since: NOW - 40 * 60e3 };
  const busy = (extra = {}) => [sess('site', { name: 'site', cwd: '/work/site', state: 'busy', since: NOW - 3600e3, where: { terminal: 't-site' }, ...extra })];
  const w = await world({ on: ['diagnose'], sessions: busy(), transcripts: { site: [said('rodando a migração', NOW - 3600e3)] } });
  await step(w);
  assert.equal(w.fake.calls.length, 0, 'sem a travada no retrato, nada');
  await step(w, busy({ stuck }));
  assert.equal(w.fake.calls.length, 1);
  const p = w.fake.calls[0].o.input;
  assert.ok(p.startsWith('A sessão "site" (pasta /work/site) está trabalhando há 40 min sem nenhum movimento.'));
  assert.ok(p.includes('Claude: rodando a migração'), 'o fim da conversa vem do que o motor leu');
  await step(w, busy({ stuck }));
  assert.equal(w.fake.calls.length, 1, 'a mesma parada não diagnostica de novo');
  // voltou a andar e parou outra vez: outra parada, outro diagnóstico
  await step(w, busy());
  await step(w, busy({ stuck: { since: NOW - 25 * 60e3 } }));
  assert.equal(w.fake.calls.length, 2);

  // como no Electron: a parada que já estava avisada quando o diagnóstico foi ligado não se diagnostica depois
  const late = await world({ sessions: busy({ stuck }) });
  await step(late, busy({ stuck }));
  await late.maestro.setConfig({ functions: { diagnose: { on: true } } });
  await step(late, busy({ stuck }));
  assert.equal(late.fake.calls.length, 0);
});

// ── os tetos e a medição ──────────────────────────────────────────────────────────────────────────
test('os tetos: acima de 85% da janela de 5 h o automático não roda (o pedido roda); passado o limite do dia, nem o pedido', async () => {
  const w = await world({ on: ['triage'], five: 90 });
  await step(w);
  await step(w, withPending(w, { site: big('r1') }));
  assert.equal(w.fake.calls.length, 0, 'a janela de 5 h passou do teto: o automático espera');
  await w.svc.request('maestro.card', { sessionId: 'site' });
  await w.auto.idle();
  assert.equal(w.fake.calls.length, 1, 'o que você pede passa do teto da janela');

  const spent = [{ fn: 'ask', at: NOW - 60e3, model: 'sonnet', ok: true, costUsd: 2.1, tokens: null, durationMs: 1, label: 'x' }];
  const day = await world({ on: ['triage'], ledger: spent });
  const next = withPending(day, { site: big('r1') });
  await step(day);
  await step(day, next);
  await day.svc.request('maestro.card', { sessionId: 'site' });
  await day.auto.idle();
  day.publish(next);
  assert.equal(day.fake.calls.length, 0, 'o limite do dia vale para tudo');
  assert.equal(sessOf(day, 'site').pending.assist.failed, 'o limite de US$ 2.00 por dia já foi gasto (US$ 2.10)');
  // o teto 0 = sem limite
  const free = await world({ on: ['triage'], ledger: spent, caps: { usdPerDay: 0 } });
  await step(free);
  await step(free, withPending(free, { site: big('r1') }));
  assert.equal(free.fake.calls.length, 1);
});

test('a medição: cada chamada no livro (função, sessão, modelo, custo), o gasto de hoje por função e o histórico da aba', async () => {
  const w = await world({ on: ['triage', 'permission', 'conflict'], transcripts: CONFLICT });
  await step(w);
  await step(w, withPending(w, { site: big('r1'), api: permission('p1') }));
  const m = w.maestro.view().metrics;
  assert.equal(m.triage.today.calls, 1);
  assert.equal(m.permission.today.calls, 1);
  assert.ok(Math.abs(m.triage.today.usd - 0.004) < 1e-9);
  assert.equal(m.diagnose.today.calls, 0);
  const h = w.svc.snap.maestroAuto.history;
  assert.deepEqual(h.map((x) => `${x.kind}:${x.fn}`).sort(), ['call:permission', 'call:triage', 'event:conflict']);
  const call = h.find((x) => x.fn === 'triage');
  assert.deepEqual([call.label, call.model, call.costUsd, call.ok], ['site', 'haiku', 0.004, true]);
  assert.equal(w.svc.snap.maestroAuto.source, 'own');
  assert.equal(w.svc.snap.maestroAuto.live, true);
  // o arquivo do dono guardou o livro (o mesmo formato do Electron)
  const saved = JSON.parse(fs.readFileSync(w.paths.assistantFile, 'utf8'));
  assert.deepEqual(saved.ledger.map((c) => c.fn).sort(), ['permission', 'triage']);
});

test('o Maestro desligado no dono: as funções ligadas não rodam e o cartão não ganha a nota', async () => {
  const w = await world({ on: ['triage', 'conflict'], transcripts: CONFLICT });
  await w.maestro.setConfig({ enabled: false });
  await step(w);
  await step(w, withPending(w, { site: big('r1') }));
  assert.equal(w.fake.calls.length, 0);
  assert.equal(w.notified.length, 0);
  assert.equal(sessOf(w, 'site').pending.assist, undefined);
  assert.equal(w.svc.snap.maestroAuto.live, false);
});

test('o dono que vira espelho (o Electron voltou): as notas somem e nada mais roda', async () => {
  const w = await world({ on: ['triage'] });
  await step(w);
  await step(w, withPending(w, { site: big('r1') }));
  assert.ok(sessOf(w, 'site').pending.assist.summary);
  w.svc.mode = modes.mirror(w.dir);
  w.svc.emit('mode', w.svc.mode);
  const calls = w.fake.calls.length;
  await step(w, withPending(w, { site: big('r2') }));
  assert.equal(w.fake.calls.length, calls);
  assert.equal(sessOf(w, 'site').pending.assist, undefined);
  assert.equal(w.svc.snap.maestroAuto.source, 'electron');
});

// ── as contas puras ───────────────────────────────────────────────────────────────────────────────
test('o log do Electron: só os avisos de conflito e de loop do assistente, com a hora', () => {
  const ev = electronEvents(ELECTRON_LOG + '\nlixo\n2026-12-09T13:00:00.000Z assistente: lembrete · beber água');
  assert.deepEqual(ev.map((e) => [e.fn, e.title, e.body]), [
    ['conflict', 'Duas sessões no mesmo arquivo', 'app.js — site e api editaram nos últimos 30 min (/work/app.js)'],
    ['loop', 'site pode estar em loop', 'o mesmo erro 3 vezes seguidas'],
  ]);
  assert.equal(ev[0].at, NOW - 900e3);
  assert.equal(ev[0].source, 'electron');
});

test('o histórico: as chamadas e os avisos juntos, o mais novo primeiro, até 30', () => {
  const ledger = Array.from({ length: 40 }, (_, i) => ({ fn: 'triage', at: i * 1000, model: 'haiku', ok: i % 2 === 0, costUsd: 0.001, label: `s${i}` }));
  const rows = historyRows({ ledger, events: [{ at: 39_500, fn: 'conflict', title: 'Duas sessões no mesmo arquivo', body: 'x' }] });
  assert.equal(rows.length, 30);
  assert.deepEqual(rows.slice(0, 3).map((r) => r.at), [39_500, 39_000, 38_000]);
  assert.equal(rows[0].kind, 'event');
  assert.equal(rows[1].ok, false);
  assert.equal(eventFn('Diagnóstico de site'), 'diagnose');
  assert.equal(eventFn('x pode estar em loop'), 'loop');
  assert.equal(eventFn('outro'), null);
});

test('os avisos em inglês: os títulos e os corpos das funções do Electron traduzidos', () => {
  const en = byLanguage.en.auto.event;
  assert.deepEqual(en({ title: 'Duas sessões no mesmo arquivo', body: 'app.js — site, web e api editaram nos últimos 30 min (/work/app.js)' }), { title: 'Two sessions on the same file', body: 'app.js — site, web and api edited in the last 30 min (/work/app.js)' });
  assert.deepEqual(en({ title: 'site pode estar em loop', body: 'o mesmo erro 3 vezes seguidas' }), { title: 'site may be in a loop', body: 'the same error 3 times in a row' });
  assert.deepEqual(en({ title: 'site pode estar em loop', body: 'app.js editado 7 vezes em 15 min' }), { title: 'site may be in a loop', body: 'app.js edited 7 times in 15 min' });
  assert.equal(en({ title: 'Diagnóstico de site', body: 'x' }).title, 'Diagnosis of site');
  // em português fica como o Electron escreve
  const pt = byLanguage.pt.auto.event;
  assert.deepEqual(pt({ title: 'Diagnóstico de site', body: 'x' }), { title: 'Diagnóstico de site', body: 'x' });
  assert.equal(byLanguage.en.card.risk('alto'), 'high risk');
  assert.equal(byLanguage.pt.card.risk('alto'), 'risco alto');
});
