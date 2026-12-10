// Terminus: o Maestro (pacote G7) — o miolo (units/maestro-core.js) com um `runWithInput` de mentira (nunca o `claude`
// de verdade): o argv e o ambiente do `claude -p` enxuto, uma chamada por vez, a rotação a 60 mil tokens, a conversa que
// sumiu, nada roda sem "Fazer", "Fazer todas", os lembretes, o vigia da chamada perdida, e a decisão D7 — no espelho e
// no parado o Maestro daqui não pergunta, não propõe, não lembra e não grava: só mostra o do Electron.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { tmpDir, fakeSvc, fakeIo, modes, pathsFor, sess, withAutomation, sha } from './g5-fakes.mjs';
import {
  createMaestro, claudeArgs, contextText, readyProposals, fitForDisk, normalizeData, serializeData, keepWhy, normalizeResources,
  projectSlug, ROLE, CHILD_ENV, ROTATE_TOKENS, TIMEOUT_MS, LOST_MS, HISTORY_MAX,
} from '../defaults/mods/terminus/units/maestro-core.js';
import { PROPOSAL_GUIDE } from '../defaults/mods/terminus/lib/assistant-acts.js';
import { T } from '../defaults/mods/terminus/texts/maestro.js';

// o Terminus em Electron na pasta pessoal de quem roda (TERMINUS_ELECTRON_SRC muda o lugar)
const ELECTRON = path.join(process.env.TERMINUS_ELECTRON_SRC || path.join(os.homedir(), 'znotch'), 'src', 'main', 'assistant.mjs');
// a caixa do prompt do Claude Code (as telas dos testes do Electron, actions.test.mjs)
const SEP = '─'.repeat(60);
const idle = (input) => ['  ▝▝ ▝▝    ~\\work', SEP, `❯ ${input}`, SEP, '  ⏵⏵ auto mode on (shift+tab to cycle)'];

/** O que o `claude -p --output-format json` devolve (o formato do Claude Code 2.1). */
const reply = (text, { tokens = 1200, session = 'sess-1', cost = 0.0123, ok = true } = {}) =>
  JSON.stringify({ type: 'result', subtype: ok ? 'success' : 'error_during_execution', is_error: !ok, result: text, total_cost_usd: cost, usage: { input_tokens: tokens, output_tokens: 40 }, session_id: session, duration_ms: 2100, modelUsage: { 'claude-sonnet': {} } });

/** Um runWithInput de mentira: anota cada chamada e responde pelo `answer(chamada, n)`. */
function fakeRun(answer = () => ({ code: 0, stdout: reply('Tudo certo.'), stderr: '' })) {
  const calls = [];
  let running = 0;
  let most = 0;
  const run = async (cmd, args, o) => {
    const c = { cmd, args, o };
    calls.push(c);
    running += 1;
    most = Math.max(most, running);
    try {
      return await answer(c, calls.length);
    } finally {
      running -= 1;
    }
  };
  return { run, calls, most: () => most };
}

/** Um Maestro numa casa de prova: o serviço de mentira, o io sobre o disco do Node e o motor de verdade. */
function world({ mode = 'owner', run = fakeRun().run, now = null, dir = tmpDir('terminus-g7-'), claude = 'C:/bin/claude.exe', sessions = null, deps = {} } = {}) {
  const paths = { ...pathsFor(dir), assistant: path.join(dir, 'assistant'), assistantFile: path.join(dir, 'assistant', 'assistant.json'), projects: path.join(dir, 'claude', 'projects') };
  const io = fakeIo(paths);
  const svc = fakeSvc({ mode: modes[mode](dir), io });
  const auto = withAutomation(svc, dir);
  const applied = [];
  const realApply = svc.automation.apply.bind(svc.automation);
  svc.automation.apply = (op, payload, snap, t) => {
    applied.push({ op, payload });
    return realApply(op, payload, snap, t);
  };
  const clock = { t: now ?? Date.parse('2026-12-09T14:00:00') };
  const notified = [];
  const maestro = createMaestro(svc, {
    now: () => clock.t,
    home: dir,
    runWithInput: run,
    findClaude: async () => claude,
    notify: (n) => notified.push(n),
    playSound: () => {},
    log: () => {},
    ...deps,
  });
  const list = sessions ?? [sess('a', { name: 'site', peer: 'site', cwd: dir }), sess('b', { name: 'api', peer: 'api', cwd: dir })];
  const publish = () => svc.publish(auto.snap(list, clock.t));
  publish();
  return { dir, paths, io, svc, auto, applied, clock, notified, maestro, publish, list };
}

const ask = async (w, text) => {
  const r = await w.svc.request('maestro.ask', { text });
  await w.maestro.idle();
  w.publish();
  return r;
};
const view = (w) => w.svc.snap.maestro;
const lastItem = (w) => view(w).history.at(-1);

// ── o argv e o papel ─────────────────────────────────────────────────────────────────────────────
test('o argv do claude -p enxuto: a ordem do Electron, o modelo, o esforço, a conversa e as pastas', () => {
  assert.deepEqual(claudeArgs({ model: 'sonnet', resumeId: 'abc', roleFile: 'R', addDirs: ['P', 'S'] }), [
    '-p', '--output-format', 'json', '--setting-sources', '', '--tools', 'Read', 'Grep', 'Glob', '--system-prompt-file', 'R', '--model', 'sonnet', '--resume', 'abc', '--add-dir', 'P', '--add-dir', 'S',
  ]);
  // o padrão não leva --model; o `bare` vai sem ferramenta nenhuma e sem pastas; o Haiku não tem esforço
  assert.deepEqual(claudeArgs({ model: 'default', roleFile: 'R' }), ['-p', '--output-format', 'json', '--setting-sources', '', '--tools', 'Read', 'Grep', 'Glob', '--system-prompt-file', 'R']);
  assert.deepEqual(claudeArgs({ model: 'haiku', effort: 'low', bare: true, roleFile: 'R', addDirs: ['P'] }), ['-p', '--output-format', 'json', '--setting-sources', '', '--tools', '', '--system-prompt-file', 'R', '--model', 'haiku']);
  assert.deepEqual(claudeArgs({ model: 'sonnet', effort: 'low', bare: true, roleFile: 'R' }).slice(-4), ['--model', 'sonnet', '--effort', 'low']);
});

test('o papel, as variáveis tiradas, os 60 mil tokens e os 150 s são os do Electron (quando ele está na máquina)', async (t) => {
  if (!fs.existsSync(ELECTRON)) return t.skip('o Terminus em Electron não está nesta máquina');
  const mod = await import(pathToFileURL(ELECTRON).href);
  assert.equal(ROLE, mod.ROLE);
  const src = fs.readFileSync(ELECTRON, 'utf8');
  const re = new RegExp(/const CHILD_ENV = \/(.*)\/;/.exec(src)[1]);
  for (const name of CHILD_ENV) assert.ok(re.test(name), name);
  // uma por alternativa do original, nem mais nem menos
  const alts = /CLAUDE_CODE_\(([^)]*)\)/.exec(src)[1].split('|').length + 1;
  assert.equal(CHILD_ENV.length, alts);
  assert.equal(ROTATE_TOKENS, Number(/const ROTATE_TOKENS = ([\d_]+)/.exec(src)[1].replace(/_/g, '')));
  assert.equal(TIMEOUT_MS, Number(/const TIMEOUT_MS = ([\d_]+)/.exec(src)[1].replace(/_/g, '')));
});

test('perguntar: um claude -p com a pergunta pela entrada, sem as variáveis de sessão filha, e a resposta no histórico', async () => {
  const fake = fakeRun();
  const w = world({ run: fake.run });
  fs.mkdirSync(path.join(w.dir, 'claude', 'projects'), { recursive: true });
  const r = await w.svc.request('maestro.ask', { text: 'o que a sessão do site está fazendo?' });
  assert.deepEqual(r, { ok: true, pending: true });
  await w.maestro.idle();
  w.publish();
  assert.equal(fake.calls.length, 1);
  const c = fake.calls[0];
  assert.equal(c.cmd, 'C:/bin/claude.exe');
  assert.deepEqual(c.args, claudeArgs({ model: 'sonnet', roleFile: path.join(w.paths.assistant, 'papel.md'), addDirs: [w.paths.projects] }));
  assert.deepEqual(c.o.unset, CHILD_ENV);
  assert.deepEqual(c.o.env, {});
  assert.equal(c.o.cwd, w.paths.assistant);
  assert.equal(c.o.timeout, TIMEOUT_MS);
  assert.ok(c.o.input.startsWith('Agora: 09/12/2026, 14:00:00.'));
  assert.ok(c.o.input.includes('Sessões abertas:\n- @site — site (claude) · parada'));
  assert.ok(c.o.input.includes('Grupos:\n- nenhum'));
  assert.ok(c.o.input.includes('Recursos da máquina:\n(não consegui ler agora)'));
  assert.ok(c.o.input.includes(PROPOSAL_GUIDE));
  assert.ok(c.o.input.endsWith('Pergunta do usuário: o que a sessão do site está fazendo?'));
  // o papel por arquivo, igual ao do Electron
  assert.equal(fs.readFileSync(path.join(w.paths.assistant, 'papel.md'), 'utf8'), ROLE);
  const h = lastItem(w);
  assert.equal(h.q, 'o que a sessão do site está fazendo?');
  assert.equal(h.a, 'Tudo certo.');
  assert.equal(h.ok, true);
  assert.equal(h.model, 'sonnet');
  assert.equal(h.costUsd, 0.0123);
  // o arquivo no formato do Electron, com a conversa para o --resume e a medição
  const saved = JSON.parse(fs.readFileSync(w.paths.assistantFile, 'utf8'));
  assert.equal(saved.v, 1);
  assert.equal(saved.sessionId, 'sess-1');
  assert.equal(saved.ledger.length, 1);
  assert.equal(saved.ledger[0].fn, 'ask');
  assert.equal(view(w).metrics.ask.today.calls, 1);
  assert.equal(fs.readFileSync(w.paths.assistantFile, 'utf8'), serializeData(normalizeData(saved)));
});

test('uma chamada por vez: a segunda espera a primeira voltar', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const fake = fakeRun(async (_c, n) => {
    if (n === 1) await gate;
    return { code: 0, stdout: reply(`resposta ${n}`), stderr: '' };
  });
  const w = world({ run: fake.run });
  await w.maestro.ensure();
  const one = w.maestro.call({ fn: 'ask', prompt: 'um', asked: true, oneShot: true });
  const two = w.maestro.call({ fn: 'ask', prompt: 'dois', asked: true, oneShot: true });
  await new Promise((r) => setImmediate(r));
  assert.equal(fake.calls.length, 1, 'a segunda não começou');
  release();
  const [a, b] = await Promise.all([one, two]);
  assert.equal(a.text, 'resposta 1');
  assert.equal(b.text, 'resposta 2');
  assert.equal(fake.most(), 1);
  // e a caixa não aceita outra pergunta enquanto a primeira não volta
  let hold;
  const slow = new Promise((r) => (hold = r));
  const w2 = world({ run: fakeRun(async () => (await slow, { code: 0, stdout: reply('ok'), stderr: '' })).run });
  assert.deepEqual(await w2.svc.request('maestro.ask', { text: 'a' }), { ok: true, pending: true });
  assert.deepEqual(await w2.svc.request('maestro.ask', { text: 'b' }), { error: T.err.busy });
  w2.publish();
  assert.deepEqual(view(w2).asking.map((x) => x.q), ['a']);
  hold();
  await w2.maestro.idle();
});

test('a rotação: passou de 60 mil tokens de entrada, a conversa recomeça; abaixo, continua com --resume', async () => {
  const fake = fakeRun((_c, n) => ({ code: 0, stdout: reply('ok', { tokens: n === 1 ? 1000 : 70_000, session: `s${n}` }), stderr: '' }));
  const w = world({ run: fake.run });
  await ask(w, 'primeira');
  assert.equal(view(w).sessionId, 's1');
  w.clock.t += 1000;
  await ask(w, 'segunda');
  assert.deepEqual(fake.calls[1].args.slice(fake.calls[1].args.indexOf('--resume'), fake.calls[1].args.indexOf('--resume') + 2), ['--resume', 's1']);
  assert.equal(view(w).sessionId, null, 'passou de 60 mil: a próxima é conversa nova');
  w.clock.t += 1000;
  await ask(w, 'terceira');
  assert.ok(!fake.calls[2].args.includes('--resume'));
});

test('a conversa guardada sumiu: recomeça uma, na mesma pergunta', async () => {
  const fake = fakeRun((c) => (c.args.includes('--resume') ? { code: 1, stdout: '', stderr: 'No conversation found with session ID: velha' } : { code: 0, stdout: reply('de novo', { session: 'nova' }), stderr: '' }));
  const w = world({ run: fake.run });
  fs.mkdirSync(w.paths.assistant, { recursive: true });
  fs.writeFileSync(w.paths.assistantFile, serializeData({ ...normalizeData(null), sessionId: 'velha' }));
  await ask(w, 'oi');
  assert.equal(fake.calls.length, 2);
  assert.ok(fake.calls[0].args.includes('velha'));
  assert.ok(!fake.calls[1].args.includes('--resume'));
  assert.equal(lastItem(w).a, 'de novo');
  assert.equal(view(w).sessionId, 'nova');
});

test('sem o Claude Code, o erro diz isso (não "não veio em JSON") e nada se chama', async () => {
  const fake = fakeRun();
  const w = world({ run: fake.run, claude: null });
  await ask(w, 'oi');
  assert.equal(fake.calls.length, 0);
  assert.equal(lastItem(w).ok, false);
  assert.equal(lastItem(w).error, T.err.noClaude);
});

// ── as propostas ──────────────────────────────────────────────────────────────────────────────────
const withActs = (text, acts) => `${text}\n\n\`\`\`acoes\n${JSON.stringify(acts)}\n\`\`\``;

test('nada roda sem "Fazer": a proposta espera o clique; o clique faz pelo motor e diz como foi', async () => {
  const fake = fakeRun(() => ({ code: 0, stdout: reply(withActs('Proponho mandar ao site.', [{ acao: 'mensagem', sessao: '@site', texto: 'pode publicar' }])), stderr: '' }));
  const w = world({ run: fake.run });
  await ask(w, 'mande ao site que pode publicar');
  const h = lastItem(w);
  assert.equal(h.a, 'Proponho mandar ao site.');
  assert.equal(h.proposals.length, 1);
  const p = h.proposals[0];
  assert.equal(p.status, 'proposed');
  assert.equal(p.summary, 'Mandar a “site”: “pode publicar”');
  assert.equal(w.applied.length, 0, 'nada foi feito antes do clique');
  assert.equal(view(w).waiting, 1);

  assert.deepEqual(await w.svc.request('maestro.proposal', { op: 'run', at: h.at, id: p.id }), { ok: true, running: true });
  await w.maestro.idle();
  w.publish();
  assert.deepEqual(w.applied, [{ op: 'session.message', payload: { sessionId: 'a', text: 'pode publicar' } }]);
  const done = lastItem(w).proposals[0];
  assert.equal(done.status, 'done');
  assert.equal(done.note, T.run.message);
  assert.equal(view(w).waiting, 0);
  // de novo: já foi feita
  assert.deepEqual(await w.svc.request('maestro.proposal', { op: 'run', at: h.at, id: p.id }), { error: T.err.already });
});

test('descartar e "Fazer todas": a descartada fica de fora; as outras vão uma por uma, na ordem', async () => {
  const acts = [
    { acao: 'mensagem', sessao: '@site', texto: 'um' },
    { acao: 'mensagem', sessao: '@api', texto: 'dois' },
    { acao: 'mensagem', sessao: '@site', texto: 'três' },
  ];
  const w = world({ run: fakeRun(() => ({ code: 0, stdout: reply(withActs('Proponho três.', acts)), stderr: '' })).run });
  await ask(w, 'faça as três');
  const h = lastItem(w);
  assert.deepEqual(await w.svc.request('maestro.proposal', { op: 'drop', at: h.at, id: h.proposals[1].id }), { ok: true });
  assert.deepEqual(await w.svc.request('maestro.proposals.run', { at: h.at }), { ok: true, running: true });
  await w.maestro.idle();
  w.publish();
  assert.deepEqual(w.applied.map((x) => x.payload.text), ['um', 'três']);
  assert.deepEqual(lastItem(w).proposals.map((p) => p.status), ['done', 'dropped', 'done']);
  assert.equal(view(w).doing, null);
});

test('responder: o que estava aberto mudou desde a proposta — não responde, e diz por quê', async () => {
  const pending = { kind: 'question', key: 'k1', question: 'Publico?', options: [{ label: 'Sim' }, { label: 'Não' }] };
  const list = [sess('a', { name: 'site', peer: 'site', state: 'waiting', pending })];
  const w = world({ sessions: list, run: fakeRun(() => ({ code: 0, stdout: reply(withActs('Proponho sim.', [{ acao: 'responder', sessao: '@site', opcao: 1 }])), stderr: '' })).run });
  const answered = [];
  w.svc.handle('answer', (p) => {
    answered.push(p);
    return { ok: true };
  });
  await ask(w, 'responda sim ao site');
  const h = lastItem(w);
  assert.equal(h.proposals[0].summary, 'Responder “site”: 1) Sim');
  assert.equal(h.proposals[0].pendingKey, 'k1');
  // a pergunta da sessão mudou
  list[0].pending = { ...pending, key: 'k2' };
  w.publish();
  await w.svc.request('maestro.proposal', { op: 'run', at: h.at, id: h.proposals[0].id });
  await w.maestro.idle();
  w.publish();
  assert.equal(answered.length, 0);
  assert.equal(lastItem(w).proposals[0].status, 'proposed');
  assert.equal(lastItem(w).proposals[0].error, T.run.changed);
  // a mesma pergunta de antes: responde pelo cartão (o pedido 'answer'), no formato dele
  list[0].pending = pending;
  w.publish();
  await w.svc.request('maestro.proposal', { op: 'run', at: h.at, id: h.proposals[0].id });
  await w.maestro.idle();
  assert.deepEqual(answered, [{ sessionId: 'a', answer: { key: 'k1', option: 0 } }]);
});

test('as propostas prontas: a sessão que não existe e o processo que nenhuma sessão abriu não valem', () => {
  const sessions = [sess('a', { name: 'site', peer: 'site' })];
  const handles = new Map([['a', 'site']]);
  const killable = new Map([[42, { pid: 42, label: 'next dev :3000', mb: 2048, session: 'site' }]]);
  const ready = readyProposals(
    [
      { acao: 'mensagem', args: { sessao: '@ninguem', texto: 'oi' } },
      { acao: 'encerrar', args: { pid: 7 } },
      { acao: 'encerrar', args: { pid: 42 } },
      { acao: 'responder', args: { sessao: '@site', texto: 'sim' } },
    ],
    { sessions, handles, killable, now: 1000 },
  );
  assert.equal(ready[0].status, 'invalid');
  assert.match(ready[0].error, /não achei a sessão/);
  assert.equal(ready[1].status, 'invalid');
  assert.equal(ready[1].error, T.run.notKillable);
  assert.equal(ready[2].status, 'proposed');
  assert.equal(ready[2].summary, T.run.kill('next dev :3000', 42, '2,0'.replace(',', T.decimal), 'site'));
  assert.equal(ready[3].status, 'invalid');
  assert.equal(ready[3].error, T.run.nothingOpen);
  assert.ok(ready.every((p, i) => p.id === `p${(1000).toString(36)}${i}`));
});

test('encerrar e fechar_sessao: pela S1 (só o que ela diz que uma sessão abriu) e pela regra do Organizar', async () => {
  const killed = [];
  const closed = [];
  const list = [sess('a', { name: 'site', peer: 'site', since: 0, where: { terminal: 't9' } }), sess('b', { name: 'api', peer: 'api', state: 'busy', where: { terminal: 't8' } })];
  const acts = [{ acao: 'encerrar', pid: 42 }, { acao: 'fechar_sessao', sessao: '@api' }, { acao: 'fechar_sessao', sessao: '@site' }];
  const w = world({ sessions: list, run: fakeRun(() => ({ code: 0, stdout: reply(withActs('Proponho liberar memória.', acts)), stderr: '' })).run, deps: { kill: async (a) => (closed.push(a), { ok: true }) } });
  w.svc.machine = {
    resources: async () => ({ text: 'Memória: 2,0 GB livres de 16,0 GB.', killable: [{ pid: 42, label: 'vite', mb: 900, sessionId: 'a', session: 'site' }] }),
    killTree: async (pid) => (killed.push(pid), { ok: true }),
  };
  // a tela da sessão parada: a caixa do prompt vazia
  w.io.term.screen = async () => idle('');
  await ask(w, 'libere memória');
  const h = lastItem(w);
  assert.ok(fs.existsSync(w.paths.assistantFile));
  assert.ok(w.svc.maestro.view().history.length);
  for (const p of h.proposals) await w.svc.request('maestro.proposal', { op: 'run', at: h.at, id: p.id });
  await w.maestro.idle();
  w.publish();
  const [kill, busy, close] = lastItem(w).proposals;
  assert.deepEqual(killed, [42]);
  assert.equal(kill.status, 'done');
  assert.equal(busy.status, 'proposed');
  assert.equal(busy.error, T.run.keep(T.keepWhy.busy));
  assert.equal(close.status, 'done', close.error ?? '');
  assert.deepEqual(closed, ['t9']);
});

test('a sessão parada há pouco, com rascunho ou de outro agente não se fecha', async () => {
  const now = 100_000;
  assert.equal(await keepWhy({ agent: 'codex' }, { now }), T.keepWhy.agent);
  assert.equal(await keepWhy({ state: 'idle', since: now - 5000 }, { now }), T.keepWhy.fresh);
  assert.equal(await keepWhy({ state: 'idle', since: 0 }, { now, screen: async () => idle('oi') }), 'com texto na caixa');
  assert.equal(await keepWhy({ state: 'idle', since: 0 }, { now, screen: async () => idle('') }), null);
  assert.equal(normalizeResources({ text: 'x', killable: { 5: { pid: 5 } } }).killable.get(5).pid, 5);
});

// ── os lembretes e o vigia ───────────────────────────────────────────────────────────────────────
test('o lembrete não chama modelo; na hora, vira o aviso do app e entra na fila do que pede você', async () => {
  const fake = fakeRun();
  const w = world({ run: fake.run });
  const r = await w.svc.request('maestro.ask', { text: 'me lembre de responder o site em 20 min' });
  assert.equal(r.ok, true);
  assert.match(r.answer, /^Combinado: às 14:20 eu te lembro de responder o site\.$/);
  assert.equal(fake.calls.length, 0);
  w.publish();
  assert.equal(view(w).reminders.length, 1);
  assert.equal(lastItem(w).fn, 'remind');
  w.clock.t += 21 * 60_000;
  await w.svc.runTasks();
  assert.deepEqual(w.notified, [{ title: T.reminderTitle, body: 'responder o site', level: 'warning' }]);
  assert.equal(w.svc.attention.maestro.length, 1);
  assert.equal(w.svc.attention.maestro[0].kind, 'notice');
  assert.equal(w.svc.attention.maestro[0].system, true);
  w.publish();
  assert.equal(view(w).reminders.length, 0);
  // o lembrete proposto pelo Maestro: só no clique
  await w.svc.request('maestro.notice.dismiss', { all: true });
  assert.deepEqual(w.svc.attention.maestro, []);
});

test('o vigia: a chamada que não volta (a cópia fechou) solta a fila e diz "pergunte de novo"', async () => {
  const fake = fakeRun((_c, n) => (n === 1 ? new Promise(() => {}) : { code: 0, stdout: reply('voltou'), stderr: '' }));
  const w = world({ run: fake.run });
  await w.svc.request('maestro.ask', { text: 'presa' });
  await new Promise((r) => setImmediate(r));
  w.publish();
  assert.equal(view(w).busy, 'ask');
  w.clock.t += LOST_MS + 1000;
  await w.svc.runTasks();
  w.publish();
  assert.equal(view(w).busy, null);
  assert.deepEqual(view(w).asking, []);
  assert.equal(lastItem(w).error, T.err.lost);
  // a fila andou: a próxima pergunta roda
  const r = await w.svc.request('maestro.ask', { text: 'de novo' });
  assert.deepEqual(r, { ok: true, pending: true });
  await new Promise((r2) => setTimeout(r2, 10));
  w.publish();
  assert.equal(lastItem(w).a, 'voltou');
});

// ── D7: o espelho e o parado ─────────────────────────────────────────────────────────────────────
function electronFile(dir) {
  const file = path.join(dir, 'assistant', 'assistant.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const data = {
    ...normalizeData(null),
    sessionId: 'do-electron',
    history: [
      { q: 'o que o site faz?', a: 'Publicando.', at: 1000, fn: 'ask', ok: true, costUsd: 0.01, model: 'sonnet' },
      { q: 'mande seguir', a: 'Proponho.', at: 2000, fn: 'ask', ok: true, costUsd: 0.02, model: 'sonnet', proposals: [{ id: 'p1', acao: 'mensagem', args: { sessao: '@site', texto: 'siga' }, summary: 'Mandar a “site”: “siga”', status: 'proposed', error: null }] },
    ],
    reminders: [{ id: 'r1', text: 'olhar o deploy', at: 5000, createdAt: 900 }],
  };
  fs.writeFileSync(file, serializeData(data));
  return file;
}

for (const mode of ['mirror', 'parked']) {
  test(`D7 no ${mode === 'mirror' ? 'espelho' : 'parado'}: mostra o Maestro do Electron só para ler — não pergunta, não faz, não lembra, não grava`, async () => {
    const fake = fakeRun();
    const dir = tmpDir('terminus-g7-electron-');
    const file = electronFile(dir);
    const before = sha(file);
    const w = world({ mode, dir, run: fake.run });
    await w.svc.runTasks();
    w.publish();
    const v = view(w);
    assert.equal(v.mode, mode);
    assert.equal(v.source, 'electron');
    assert.equal(v.live, false);
    assert.equal(v.canAsk, false);
    assert.equal(v.reason, mode === 'mirror' ? T.why.mirror : T.why.parked);
    assert.deepEqual(v.history.map((h) => h.q), ['o que o site faz?', 'mande seguir']);
    assert.equal(v.reminders.length, 1);

    assert.deepEqual(await w.svc.request('maestro.ask', { text: 'oi' }), { error: v.reason });
    assert.deepEqual(await w.svc.request('maestro.ask', { text: 'me lembre de x em 5 min' }), { error: v.reason });
    assert.deepEqual(await w.svc.request('maestro.proposal', { op: 'run', at: 2000, id: 'p1' }), { error: T.err.mirrorDo });
    assert.deepEqual(await w.svc.request('maestro.proposal', { op: 'drop', at: 2000, id: 'p1' }), { error: T.err.mirrorDo });
    assert.deepEqual(await w.svc.request('maestro.config', { enabled: false }), { error: T.err.mirrorConfig });
    assert.ok((await w.svc.request('maestro.reminder.delete', { id: 'r1' })).error);
    assert.ok((await w.svc.request('maestro.open', {})).error);
    const called = await w.maestro.call({ fn: 'ask', prompt: 'x', asked: true });
    assert.equal(called.skipped, true);
    // o lembrete do Electron venceu: quem avisa é ele
    w.clock.t = Date.parse('2026-12-10T00:00:00');
    await w.svc.runTasks();
    assert.deepEqual(w.notified, []);
    assert.equal(fake.calls.length, 0, 'nenhum claude -p');
    assert.equal(w.applied.length, 0);
    assert.equal(sha(file), before, 'o assistant.json do Electron fica intocado');
    assert.ok(!fs.existsSync(path.join(dir, 'assistant', 'papel.md')));

    // o Electron gravou de novo: o espelho relê
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    d.history.push({ q: 'nova lá', a: 'ok', at: 3000, fn: 'ask', ok: true, costUsd: 0 });
    fs.writeFileSync(file, JSON.stringify(d, null, 2) + '\n');
    await w.svc.runTasks();
    w.publish();
    assert.equal(lastItem(w).q, 'nova lá');
  });
}

test('o Electron voltou no meio (o dono virou espelho): a resposta que chega não entra nem se grava', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const w = world({ run: fakeRun(async () => (await gate, { code: 0, stdout: reply('tarde'), stderr: '' })).run });
  await w.svc.request('maestro.ask', { text: 'lenta' });
  await new Promise((r) => setImmediate(r));
  const saved = fs.existsSync(w.paths.assistantFile) ? fs.readFileSync(w.paths.assistantFile, 'utf8') : null;
  w.svc.mode = modes.mirror(w.dir);
  release();
  await w.maestro.idle();
  w.publish();
  assert.ok(!view(w).history.some((h) => h.a === 'tarde'));
  assert.equal(fs.existsSync(w.paths.assistantFile) ? fs.readFileSync(w.paths.assistantFile, 'utf8') : null, saved);
});

test('desligado no dono: a caixa diz por quê; os ajustes ligam de novo e ficam no arquivo', async () => {
  const w = world();
  assert.deepEqual(await w.svc.request('maestro.config', { enabled: false }), { ok: true });
  w.publish();
  assert.equal(view(w).reason, T.why.off);
  assert.deepEqual(await w.svc.request('maestro.ask', { text: 'oi' }), { error: T.why.off });
  await w.svc.request('maestro.config', { enabled: true, functions: { ask: { on: true, model: 'haiku' } }, caps: { usdPerDay: 5 } });
  w.publish();
  assert.equal(view(w).config.functions.ask.model, 'haiku');
  assert.equal(view(w).config.caps.usdPerDay, 5);
  assert.equal(JSON.parse(fs.readFileSync(w.paths.assistantFile, 'utf8')).config.functions.ask.model, 'haiku');
});

// ── as contas ─────────────────────────────────────────────────────────────────────────────────────
test('o retrato em texto: a linha de cada sessão, a pergunta aberta e a última fala', () => {
  const snap = {
    limits: { windows: [{ id: 'five_hour', used: 41.6, resetsAt: Date.parse('2026-12-09T17:00:00') }, { id: 'seven_day', used: 12 }] },
    sessions: [
      { id: 's1', name: 'site', cwd: 'C:/w/site', state: 'busy', since: Date.parse('2026-12-09T13:50:00'), git: { branch: 'main' }, model: { label: 'Opus 4.7' }, ctx: { pct: 33.4 }, group: { name: 'Web', leader: true }, pending: null },
      { id: 's2', name: 'cx', agent: 'codex', cwd: 'C:/w/cx', state: 'waiting', pending: { kind: 'reply', key: 'k', text: 'Sigo?', questions: [] } },
    ],
  };
  const text = contextText({ snap, now: Date.parse('2026-12-09T14:00:00'), handles: new Map([['s1', 'site']]), transcripts: new Map([['s1', { file: 'C:/p/s1.jsonl', last: 'Terminei o build.' }], ['s2', { file: 'nao', last: null }]]) });
  assert.equal(text, [
    'Agora: 09/12/2026, 14:00:00.',
    'Limite de 5 h: 42%, reinicia qua., 17:00.',
    'Limite da semana: 12%.',
    '',
    'Sessões abertas:',
    '- @site — site (claude) · trabalhando há 10 min · pasta C:/w/site · ramo main · Opus 4.7 · contexto 33% · grupo Web (líder) · transcript: C:/p/s1.jsonl',
    '  última fala: Terminei o build.',
    '- @cx — cx (codex) · esperando o usuário  · pasta C:/w/cx',
    '  aberto para o usuário: fim do turno, esperando a resposta escrita: Sigo?',
  ].join('\n'));
  assert.equal(projectSlug('C:\\Users\\ana\\znotch'), 'C--Users-ana-znotch');
});

test('a última fala vem do transcript da sessão, achado pela pasta do projeto', async () => {
  const fake = fakeRun();
  const w = world({ run: fake.run });
  const slug = projectSlug(w.dir);
  const file = path.join(w.paths.projects, slug, 'a.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Publiquei a página.' }] } })}\n`);
  await ask(w, 'o que o site fez?');
  assert.ok(fake.calls[0].o.input.includes(`transcript: ${file}`));
  assert.ok(fake.calls[0].o.input.includes('  última fala: Publiquei a página.'));
});

test('o arquivo cabe no writeTextFile (1 MiB): sai primeiro o livro, depois o histórico mais velho', () => {
  const big = 'x'.repeat(4000);
  const data = { ...normalizeData(null), ledger: Array.from({ length: 2000 }, (_, i) => ({ fn: 'ask', at: i, label: big.slice(0, 300) })), history: Array.from({ length: HISTORY_MAX }, (_, i) => ({ q: 'q', a: big, at: i, fn: 'ask', ok: true })) };
  const fitted = fitForDisk(data);
  assert.ok(Buffer.byteLength(serializeData(fitted)) <= 1 << 20);
  assert.equal(fitted.history.at(-1).at, HISTORY_MAX - 1, 'a mais nova fica');
  assert.ok(fitted.ledger.length < 2000);
});
