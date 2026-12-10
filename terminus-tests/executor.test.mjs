// Terminus: o executor (defaults/mods/terminus/executor.js) contra um terminal de mentira que reage às teclas
// como a caixa do Claude Code (com o stash do Ctrl+S) e a do Codex. Roda com: node --test terminus-tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createExecutor, createLane, createTyped, codexPromptEmpty } from '../defaults/mods/terminus/executor.js';
import { createStore } from '../defaults/mods/terminus/engine.js';
import { NOTCH_MARK, typedKey } from '../defaults/mods/terminus/lib/pending.js';
import { nodeIo } from './node-io.mjs';

const SEP = '─'.repeat(100);
const tick = () => new Promise((resolve) => setImmediate(resolve));

// A caixa do Claude Code: o texto, o rodapé do modo, o stash do Ctrl+S (guarda o rascunho e o devolve sozinho
// depois do envio) e a sugestão cinza da caixa vazia.
class FakeClaude {
  constructor({ draft = '', loseStash = false } = {}) {
    Object.assign(this, { input: draft, stash: null, sent: [], loseStash });
  }
  lines() {
    return ['● ok', SEP, `❯ ${this.input}`, SEP, `   Tech · work${this.stash != null ? '    › stashed' : ''}`, '  ⏵⏵ auto mode on (shift+tab to cycle)'];
  }
  type(steps) {
    for (const s of steps) {
      if (typeof s.text === 'string') {
        this.input += s.text;
        continue;
      }
      if (s.key === 'backspace') this.input = this.input.slice(0, -1);
      else if (s.key === 'ctrl-s') {
        if (this.input) {
          this.stash = this.input;
          this.input = '';
        } else if (this.stash != null) {
          this.input = this.stash;
          this.stash = null;
        }
      } else if (s.key === 'enter') {
        this.sent.push(this.input);
        this.input = '';
        if (this.loseStash) this.stash = null;
        else if (this.stash != null) {
          this.input = this.stash;
          this.stash = null;
        }
      }
    }
    return { ok: true };
  }
}

// A caixa do Codex: "›" com o texto, ou a frase de espera dele. `swallow`: quantos Enters ele engole
// (o Codex 0.160 segura o Enter logo depois de uma colagem comprida).
class FakeCodex {
  constructor({ draft = '', swallow = 0, bare = false } = {}) {
    Object.assign(this, { input: draft, swallow, sent: [], enters: 0, bare });
  }
  lines() {
    if (this.bare) return ['• nada de caixa aqui'];
    return ['• feito', '', `› ${this.input || 'Ask Codex to do anything'}`, '', '  gpt-5.5 high · 80% left'];
  }
  type(steps) {
    for (const s of steps) {
      if (typeof s.text === 'string') this.input += s.text;
      else if (s.key === 'enter') {
        this.enters++;
        if (this.swallow > 0) this.swallow--;
        else {
          this.sent.push(this.input);
          this.input = '';
        }
      }
    }
    return { ok: true };
  }
}

/** O term do executor (o contrato do term.js) sobre as caixas de mentira, por pid. */
function fakeTerm(boxes) {
  const events = [];
  return {
    events,
    terminalOf: (s) => (boxes[s.pid] ? `t${s.pid}` : null),
    screen: async (address) => {
      await tick();
      return boxes[address.slice(1)].lines();
    },
    type: async (address, steps) => {
      events.push(address);
      await tick();
      return boxes[address.slice(1)].type(steps);
    },
  };
}

function world(boxes, opts = {}) {
  const term = fakeTerm(boxes);
  const typed = createTyped();
  const lost = [];
  const logs = [];
  const executor = createExecutor({ lane: createLane(), term, typed, sleep: async () => {}, log: (l) => logs.push(l), onDraftLost: (s, text, stashed) => lost.push({ id: s.id, text, stashed }), ...opts });
  return { term, typed, lost, logs, executor };
}

const claude = (extra = {}) => ({ id: 's1', pid: 1, agent: undefined, state: 'idle', ...extra });
const codex = (extra = {}) => ({ id: 'c1', pid: 2, agent: 'codex', state: 'idle', ...extra });

test('Claude: a mensagem vai com Enter e a caixa vazia fica vazia', async () => {
  const box = new FakeClaude();
  const w = world({ 1: box });
  const r = await w.executor.run(claude(), { kind: 'text', text: 'salve o\nprogresso' });
  assert.equal(r.ok, true);
  assert.deepEqual(box.sent, ['salve o progresso']);
  assert.equal(box.input, '');
});

test('Claude: com um rascunho seu, ele é guardado, a mensagem vai sozinha e o rascunho volta igual', async () => {
  const box = new FakeClaude({ draft: 'meu rascunho' });
  const w = world({ 1: box });
  const r = await w.executor.run(claude(), { kind: 'text', text: 'oi' });
  assert.equal(r.ok, true);
  assert.equal(r.draft, 'restored');
  assert.deepEqual(box.sent, ['oi']);
  assert.equal(box.input, 'meu rascunho', 'o rascunho voltou à caixa, sem ser enviado');
  assert.deepEqual(w.lost, []);
});

test('Claude: o rascunho que não volta vai para o aviso (nunca se perde calado)', async () => {
  const box = new FakeClaude({ draft: 'texto importante', loseStash: true });
  const w = world({ 1: box });
  const r = await w.executor.run(claude(), { kind: 'text', text: 'oi' });
  assert.equal(r.draft, 'lost');
  assert.deepEqual(w.lost, [{ id: 's1', text: 'texto importante', stashed: false }]);
});

test('Claude: com uma pergunta aberta, a mensagem do gatilho vai marcada e é anotada; a sua mensagem direta, não', async () => {
  const box = new FakeClaude();
  const w = world({ 1: box });
  const open = claude({ pending: { kind: 'question', key: 'q1' } });
  assert.equal((await w.executor.run(open, { kind: 'text', text: 'avise o time' })).ok, true);
  assert.equal(box.sent[0], `${NOTCH_MARK} avise o time`);
  assert.ok(w.typed.keys('s1').has(typedKey(`${NOTCH_MARK} avise o time`)));
  // a sua mensagem: sem marca e sem anotação
  assert.equal((await w.executor.run(open, { kind: 'text', text: 'minha' }, { source: { kind: 'manual', what: 'message' } })).ok, true);
  assert.equal(box.sent[1], 'minha');
  assert.equal(w.typed.keys('s1').has('minha'), false);
  // sem pergunta aberta: sem marca, mas anotada (o texto do Terminus nunca é a sua resposta)
  assert.equal((await w.executor.run(claude(), { kind: 'text', text: 'sem pergunta' })).ok, true);
  assert.equal(box.sent[2], 'sem pergunta');
  assert.ok(w.typed.keys('s1').has('sem pergunta'));
  // já marcada: não marca de novo
  await w.executor.run(open, { kind: 'text', text: `${NOTCH_MARK} já vem` });
  assert.equal(box.sent[3], `${NOTCH_MARK} já vem`);
});

test('Claude: o comando precisa da barra, e o modelo anota o /model que o seletor digita', async () => {
  const box = new FakeClaude();
  const w = world({ 1: box });
  assert.match((await w.executor.run(claude(), { kind: 'command', command: 'compact' })).error, /começar com \//);
  assert.equal((await w.executor.run(claude(), { kind: 'command', command: '/compact' })).ok, true);
  assert.deepEqual(box.sent, ['/compact']);
  assert.ok(w.typed.keys('s1').has('/compact'));
  const r = await w.executor.run(claude(), { kind: 'model', model: 'inexistente' });
  assert.match(r.error, /modelo desconhecido/);
  assert.ok(w.typed.keys('s1').has('/model'));
});

test('uma digitação por vez: duas sessões nunca se intercalam tecla a tecla', async () => {
  const a = new FakeClaude({ draft: 'rascunho A' });
  const b = new FakeClaude();
  const w = world({ 1: a, 2: b });
  const [ra, rb] = await Promise.all([w.executor.run(claude(), { kind: 'text', text: 'para A' }), w.executor.run(claude({ id: 's2', pid: 2 }), { kind: 'text', text: 'para B' })]);
  assert.equal(ra.ok && rb.ok, true);
  const lastA = w.term.events.lastIndexOf('t1');
  const firstB = w.term.events.indexOf('t2');
  assert.ok(lastA < firstB, `A termina antes de B começar: ${w.term.events.join(',')}`);
});

test('sessão fora das abas: o correio espera (retry) e a ação erra', async () => {
  const w = world({});
  const viaMail = await w.executor.deliver(claude(), 'oi');
  assert.equal(viaMail.retry, true);
  assert.match(viaMail.reason, /não achei o terminal/);
  const action = await w.executor.run(claude(), { kind: 'text', text: 'oi' });
  assert.equal(action.retry, undefined);
  assert.match(action.error, /fora do Terminus/);
  // e nada foi anotado (nada foi digitado)
  assert.equal(w.typed.keys('s1').size, 0);
  // o mesmo no Codex
  assert.equal((await w.executor.deliver(codex(), 'oi')).retry, true);
  assert.match((await w.executor.run(codex(), { kind: 'text', text: 'oi' })).error, /fora do Terminus/);
});

test('correio no Claude: esperando uma resposta sua, espera; senão vai pela mesma estrada', async () => {
  const box = new FakeClaude();
  const w = world({ 1: box });
  assert.equal((await w.executor.deliver(claude({ state: 'waiting' }), 'oi')).retry, true);
  assert.equal(box.sent.length, 0);
  const r = await w.executor.deliver(claude({ pending: { kind: 'reply' } }), 'recado', { id: 'm1' });
  assert.equal(r.ok, true);
  assert.equal(box.sent[0], `${NOTCH_MARK} recado`, 'com uma pergunta aberta, o recado vai marcado');
});

test('Codex: com a caixa cheia, espera (retry) e não digita nada', async () => {
  const box = new FakeCodex({ draft: 'revise o login antes' });
  const w = world({ 2: box });
  const r = await w.executor.deliver(codex(), 'oi');
  assert.equal(r.retry, true);
  assert.match(r.reason, /rascunho/);
  assert.equal(box.input, 'revise o login antes');
  assert.equal(box.enters, 0);
  assert.equal(w.term.events.length, 0, 'nem uma tecla');
  assert.equal(w.typed.keys('c1').size, 0);
});

test('Codex: com a caixa vazia, texto e Enter; um Enter engolido é apertado de novo', async () => {
  const box = new FakeCodex({ swallow: 1 });
  const w = world({ 2: box });
  const r = await w.executor.deliver(codex(), 'um recado comprido');
  assert.equal(r.ok, true);
  assert.deepEqual(box.sent, ['um recado comprido']);
  assert.equal(box.enters, 2, 'o primeiro Enter foi engolido, o segundo enviou');
  assert.ok(w.typed.keys('c1').has('um recado comprido'));
  assert.ok(w.logs.some((l) => /depois de 1 Enter/.test(l)));
});

test('Codex: trabalhando, esperando pergunta ou sem caixa à vista, espera', async () => {
  const box = new FakeCodex();
  const w = world({ 2: box });
  assert.equal((await w.executor.deliver(codex({ state: 'busy' }), 'oi')).retry, true);
  assert.equal((await w.executor.deliver(codex({ pending: { kind: 'question' } }), 'oi')).retry, true);
  assert.equal((await w.executor.deliver(codex({ pending: { kind: 'permission' } }), 'oi')).retry, true);
  box.bare = true;
  const r = await w.executor.deliver(codex(), 'oi');
  assert.equal(r.retry, true);
  assert.match(r.reason, /não achei a caixa/);
  assert.equal(box.sent.length, 0);
});

test('Codex: a ação de texto com uma pergunta aberta (reply) vai marcada', async () => {
  const box = new FakeCodex();
  const w = world({ 2: box });
  const r = await w.executor.run(codex({ pending: { kind: 'reply' } }), { kind: 'text', text: 'aviso do grupo' });
  assert.equal(r.ok, true);
  assert.equal(box.sent[0], `${NOTCH_MARK} aviso do grupo`);
  // modelo, esforço e comando não existem no Codex
  assert.match((await w.executor.run(codex(), { kind: 'model', model: 'haiku' })).error, /só nas sessões do Claude Code e do Antigravity \(esta é do Codex\)/);
});

test('Antigravity sem a caixa dele à vista e sem a parte agents ligada: espera (retry); outros agentes: ação erra, correio espera', async () => {
  const w = world({ 3: new FakeClaude() });
  const agy = { id: 'a1', pid: 3, agent: 'agy', state: 'idle' };
  assert.equal((await w.executor.deliver(agy, 'oi')).retry, true);
  assert.equal((await w.executor.run(agy, { kind: 'text', text: 'oi' })).retry, true);
  assert.equal((await w.executor.run(agy, { kind: 'effort', effort: 'high' })).retry, true);
  const open = { id: 'o1', pid: 4, agent: 'opencode', state: 'idle' };
  assert.match((await w.executor.run(open, { kind: 'text', text: 'oi' })).error, /esta é do OpenCode/);
  const mail = await w.executor.deliver(open, 'oi');
  assert.equal(mail.retry, true);
  assert.match(mail.reason, /terminus_inbox/);
  assert.equal(w.term.events.length, 0);
});

test('codexPromptEmpty (cópia local do Electron): vazia, com texto e sem caixa', () => {
  assert.equal(codexPromptEmpty(['• feito', '', '› Ask Codex to do anything', '', '  gpt-5.5 high · 80% left']), true);
  assert.equal(codexPromptEmpty(['› Ask a follow-up question']), true);
  assert.equal(codexPromptEmpty(['›']), true);
  assert.equal(codexPromptEmpty(['› revise o login antes', '  gpt-5.5']), false);
  assert.equal(codexPromptEmpty(['nada de caixa aqui']), null);
});

test('createTyped: guarda por sessão, esquece depois de 6 h e fica nas últimas 30', () => {
  let t = 1000;
  const typed = createTyped({ now: () => t });
  typed.note('a', 'um   texto\ncom espaços');
  typed.note('a', '');
  assert.deepEqual([...typed.keys('a')], ['um texto com espaços']);
  assert.equal(typed.keys('b').size, 0);
  t += 6 * 3600e3 + 1;
  assert.equal(typed.keys('a').size, 0);
  for (let i = 0; i < 40; i++) typed.note('c', `n${i}`);
  assert.equal(typed.keys('c').size, 30);
  assert.equal(typed.keys('c').has('n39'), true);
  assert.equal(typed.keys('c').has('n9'), false);
});

// O texto do Terminus não pode desfazer a pergunta que espera você: o engine aplica o markTyped com o que o
// executor anotou (o withoutNotchTyped do Electron).
test('engine: o que o executor digitou vira interrupção, e a pergunta que esperava você continua aberta', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-executor-'));
  try {
    const p = {
      feeds: path.join(root, 'feed'),
      assistant: path.join(root, 'assistant'),
      sessions: path.join(root, 'sessions'),
      projects: path.join(root, 'projects'),
      claudeJson: path.join(root, 'claude.json'),
      claudeSettings: path.join(root, 'settings.json'),
      electronState: path.join(root, 'state.json'),
    };
    for (const d of [p.feeds, p.sessions, path.join(p.projects, 'proj')]) fs.mkdirSync(d, { recursive: true });
    const now = Date.now();
    fs.writeFileSync(path.join(p.sessions, '101.json'), JSON.stringify({ pid: 101, sessionId: 'sess', cwd: '/work/app', startedAt: 1, name: 'app', status: 'idle', statusUpdatedAt: now - 60e3, updatedAt: now - 60e3 }));
    const ask = { type: 'assistant', uuid: 'u1', timestamp: new Date(now).toISOString(), message: { id: 'm1', role: 'assistant', content: [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [{ question: 'Qual?', options: [{ label: 'A' }, { label: 'B' }] }] } }] } };
    const user = (text) => ({ type: 'user', uuid: `u-${text.length}`, timestamp: new Date(now + 1).toISOString(), message: { role: 'user', content: text } });
    const transcript = (entries) => fs.writeFileSync(path.join(p.projects, 'proj', 'sess.jsonl'), entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
    const pendingOf = async (typed, entries) => {
      transcript(entries);
      const io = nodeIo(p, { alive: () => true });
      io.typed = typed;
      const store = createStore(io);
      await store.tick(now);
      return store.transcriptPending('sess');
    };
    const typed = createTyped();
    // sem nota nenhuma, a fala de "user" depois da pergunta é você respondendo: a pergunta se fecha
    assert.equal(await pendingOf(null, [ask, user('avise o time')]), null);
    // o executor anotou o que digitou: é interrupção, e a pergunta continua
    typed.note('sess', 'avise o time');
    assert.equal((await pendingOf(typed, [ask, user('avise o time')]))?.kind, 'question');
    // com a marca na frente, vale mesmo sem nota (depois de reiniciar o app)
    assert.equal((await pendingOf(null, [ask, user(`${NOTCH_MARK} outro aviso`)]))?.kind, 'question');
    // e uma fala sua, que ninguém anotou, continua fechando a pergunta
    assert.equal(await pendingOf(typed, [ask, user('agora sou eu')]), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
