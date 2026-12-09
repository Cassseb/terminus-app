// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/agents/agents.test.mjs, c2601d8), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
// Terminus: só os testes do que é puro (os leitores de disco, o plugin e o doutor ficam no Electron; os do novo estão em terminus-tests/agents-*.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWinLocks, parseRollout, codexWindows, parseJsonl, parseSessionIndex, patchLines, patchFailed, addPatchLines } from '../../defaults/mods/terminus/lib/agents/codex.js';
import { describeCodexStatus } from '../../defaults/mods/terminus/lib/anthropic.js';
import { pickOpencode } from '../../defaults/mods/terminus/lib/agents/opencode.js';
import { codexSession, opencodeSession, opencodeRequest, codexSteps, codexQuestionOpen, codexMode, codexCost } from '../../defaults/mods/terminus/lib/agents/sessions.js';

// Linhas no formato do codex-cli 0.153.4 (rollouts de 28/09/2026).
const ID = '01a0e878-262b-77d2-b91a-a60e845157c2';

const meta = { timestamp: '2026-09-28T14:43:03.340Z', type: 'session_meta', payload: { id: ID, timestamp: '2026-09-28T14:43:03.340Z', cwd: '/Users/p/IA', originator: 'codex-tui', cli_version: '0.153.4' } };

const started = { timestamp: '2026-09-28T14:45:12.000Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't1', started_at: 1790606712, model_context_window: 258400 } };

const ctx = { timestamp: '2026-09-28T14:45:13.000Z', type: 'turn_context', payload: { cwd: '/Users/p/IA', model: 'gpt-5.6-terra', approval_policy: 'never', effort: 'high' } };

const tokens = {
  timestamp: '2026-09-28T14:52:14.156Z',
  type: 'event_msg',
  payload: {
    type: 'token_count',
    info: { last_token_usage: { input_tokens: 113690, output_tokens: 721, total_tokens: 114411 }, model_context_window: 258400 },
    rate_limits: { limit_id: 'codex', primary: { used_percent: 10.0, window_minutes: 300, resets_at: 1790624432 }, secondary: { used_percent: 2.0, window_minutes: 10080, resets_at: 1791211232 } },
  },
};

const done = { timestamp: '2026-09-28T14:52:14.200Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1', completed_at: 1790607134, last_agent_message: 'Terminei a limpeza.\n\n**Perguntas para você:**\n1. Posso apagar os caches do Chrome?' } };

const ask = {
  timestamp: '2026-09-28T15:00:00.000Z',
  type: 'response_item',
  payload: {
    type: 'function_call',
    name: 'request_user_input',
    call_id: 'call_1',
    arguments: JSON.stringify({ questions: [{ header: 'Cor', id: 'cor', question: 'Qual cor você prefere?', options: [{ label: 'Azul (Recommended)', description: 'a primeira' }, { label: 'Verde', description: 'a segunda' }] }] }),
  },
};

const answered = { timestamp: '2026-09-28T15:00:05.000Z', type: 'response_item', payload: { type: 'function_call_output', call_id: 'call_1', output: '{"answers":{}}' } };

// O arquivo que o plugin grava (formato provado com o opencode 1.18.31).
const oc = {
  v: 1,
  id: 'ses_f174',
  pid: 45773,
  directory: '/Users/p/site',
  title: 'teste znotch',
  status: 'busy',
  since: 1000,
  model: { id: 'big-pickle', provider: 'opencode' },
  tokens: { input: 1200, output: 80, reasoning: 0, cacheRead: 300, cacheWrite: 0 },
  text: null,
  question: { id: 'que_1', questions: [{ question: 'Qual cor você prefere?', header: 'Cor', options: [{ label: 'Azul', description: 'a' }, { label: 'Verde', description: 'b' }] }], at: 2000 },
  permission: null,
  cost: 0.012,
  updatedAt: 2000,
};

// ─── o Codex com o que a linha do Claude Code mostra (28/09: "trazer mais
// informações, de preferência todas que o Claude traz") ───────────────────
const PATCH = ['*** Begin Patch', '*** Update File: src/a.ts', '@@', ' contexto', '-velho', '+novo', '+mais um', '*** Add File: src/b.ts', '+linha 1', '+linha 2', '*** End Patch'].join('\n');

test('Codex no Windows: quem segura a trava vem do ajudante (Restart Manager)', () => {
  const m = parseWinLocks({
    locks: [
      { file: `C:\\Users\\p\\.codex\\thread-writer-locks\\${ID}.lock`, pid: 50580 },
      // outro .lock que não é de sessão, outra pasta, pid inválido: fora
      { file: 'C:\\Users\\p\\.codex\\thread-writer-locks\\.coordination.lock', pid: 7 },
      { file: `C:\\Users\\p\\.codex\\outra\\${ID}.lock`, pid: 8 },
      { file: `C:\\Users\\p\\.codex\\thread-writer-locks\\${ID}.lock`, pid: 0 },
    ],
  });
  assert.equal(m.size, 1);
  assert.deepEqual(m.get(ID), { pid: 50580, home: 'C:\\Users\\p\\.codex' });
  assert.equal(parseWinLocks({ error: 'ajudante ausente' }).size, 0);
  assert.equal(parseWinLocks(null).size, 0);
});

test('Codex: trabalhando depois do task_started; parada depois do task_complete, com a última mensagem', () => {
  const busy = parseRollout([meta, started, ctx, tokens]);
  assert.equal(busy.state, 'busy');
  assert.equal(busy.model, 'gpt-5.6-terra');
  assert.equal(busy.effort, 'high');
  assert.equal(busy.cwd, '/Users/p/IA');
  assert.equal(Math.round(busy.ctx.pct), 44);
  const idle = parseRollout([meta, started, ctx, tokens, done]);
  assert.equal(idle.state, 'idle');
  assert.equal(idle.since, 1790607134000);
  assert.match(idle.lastAgentMessage, /Posso apagar/);
});

test('Codex: request_user_input sem resposta é pergunta esperando; respondida, some', () => {
  const r = parseRollout([meta, started, ask]);
  assert.equal(r.state, 'waiting');
  assert.equal(r.question.key, 'call_1');
  assert.deepEqual(r.question.questions[0].options.map((o) => o.label), ['Azul (Recommended)', 'Verde']);
  assert.equal(parseRollout([meta, started, ask, answered]).question, null);
});

test('Codex: os limites viram a janela de 5 h e a da semana', () => {
  assert.deepEqual(codexWindows(tokens.payload.rate_limits), [
    { id: 'five_hour', label: '5h', used: 10, resetsAt: 1790624432000 },
    { id: 'seven_day', label: '7d', used: 2, resetsAt: 1791211232000 },
  ]);
  assert.deepEqual(codexWindows({ primary: { used_percent: 9, window_minutes: 10080, resets_at: 1 }, secondary: null }).map((w) => w.id), ['seven_day']);
});

test('Codex: o JSONL cortado no meio perde só a primeira linha; o título é o último thread_name', () => {
  assert.equal(parseJsonl('{"a":1}\n{"b":2}\n', true).length, 1);
  const idx = parseSessionIndex(`{"id":"${ID}","thread_name":"primeiro"}\n{"id":"${ID}","thread_name":"Planeje o Padcut"}\n`);
  assert.equal(idx.get(ID), 'Planeje o Padcut');
});

test('Codex: a sessão no formato do notch, com os limites dela e a pergunta do fim do turno', () => {
  const now = 1790607200000;
  const s = codexSession({ id: ID, pid: 25858, cwd: '/Users/p/IA', title: 'Limpeza do Mac', info: parseRollout([meta, started, ctx, tokens, done]) }, now);
  assert.equal(s.agent, 'codex');
  assert.equal(s.name, 'Limpeza do Mac');
  assert.equal(s.dirName, 'IA');
  assert.equal(s.state, 'idle');
  assert.equal(s.model.label, 'gpt-5.6-terra');
  assert.equal(s.agentLimits.windows[0].used, 10);
  assert.equal(s.pending.kind, 'reply');
  assert.match(s.pending.questions[0].question, /Posso apagar/);
  // sessão recém-aberta, ainda sem rollout: ociosa, com o nome da pasta
  const fresh = codexSession({ id: 'x', pid: 1, cwd: '/Users/p/IA', title: null, info: null }, now);
  assert.equal(fresh.state, 'idle');
  assert.equal(fresh.name, 'IA');
  assert.equal(fresh.pending, null);
});

test('Codex: a janela cujo reset passou vale 0%', () => {
  const s = codexSession({ id: ID, pid: 1, cwd: '/x', title: null, info: parseRollout([meta, tokens]) }, 1790700000000);
  assert.deepEqual(
    s.agentLimits.windows.map((w) => [w.id, w.used, w.rolled]),
    [
      ['five_hour', 0, true],
      ['seven_day', 2, false],
    ],
  );
});

test('Codex: as teclas das respostas (provadas no codex-cli 0.153.4)', () => {
  const two = { kind: 'question', questions: [{ options: [{ label: 'Maçã' }, { label: 'Uva' }] }, { options: [{ label: 'Água' }, { label: 'Suco' }] }] };
  assert.deepEqual(codexSteps(two, { answers: [{ option: 0 }, { text: 'Café sem açúcar' }] }), [
    { text: '1', wait: 900 },
    { key: 'down', wait: 120 },
    { key: 'down', wait: 120 },
    { key: 'tab', wait: 500 },
    { text: 'Café sem açúcar', wait: 300 },
    { key: 'enter', wait: 900 },
  ]);
  assert.equal(codexSteps(two, { answers: [{ option: 0 }] }), null);
  assert.deepEqual(codexSteps({ kind: 'reply' }, { text: 'Sim,\npode' }), [{ text: 'Sim, pode' }, { wait: 900 }, { key: 'enter' }]);
  assert.equal(codexSteps({ kind: 'question', questions: [{ multiSelect: true, options: [] }] }, { answers: [{ options: [0] }] }), null);
  assert.equal(codexQuestionOpen(['  Question 2/2', '  tab to add notes | enter to submit all | esc']), true);
  assert.equal(codexQuestionOpen(['› Ask Codex to do anything']), false);
});

test('OpenCode: a pergunta vira cartão, e a resposta vira o pedido do plugin', () => {
  const s = opencodeSession(oc);
  assert.equal(s.agent, 'opencode');
  assert.equal(s.state, 'waiting');
  assert.equal(s.name, 'teste znotch');
  assert.equal(s.cost.usd, 0.012);
  assert.equal(s.pending.kind, 'question');
  assert.deepEqual(opencodeRequest(s.pending, { answers: [{ option: 1 }] }, oc.id), { kind: 'question', sessionID: 'ses_f174', requestID: 'que_1', answers: [['Verde']] });
  assert.deepEqual(opencodeRequest(s.pending, { answers: [{ text: 'Roxo' }] }, oc.id).answers, [['Roxo']]);
  assert.equal(opencodeRequest(s.pending, { answers: [] }, oc.id), null);
});

test('OpenCode: permissão com três botões; texto final com pergunta vira resposta livre', () => {
  const perm = opencodeSession({ ...oc, question: null, permission: { id: 'per_1', permission: 'bash', patterns: ['rm -rf dist'], at: 3 } });
  assert.equal(perm.pending.kind, 'permission');
  assert.deepEqual(perm.pending.options.map((o) => o.label), ['Permitir uma vez', 'Sempre permitir', 'Negar']);
  assert.deepEqual(opencodeRequest(perm.pending, { key: 'per_1', option: 2 }, oc.id), { kind: 'permission', sessionID: 'ses_f174', requestID: 'per_1', reply: 'reject' });
  const idle = opencodeSession({ ...oc, status: 'idle', question: null, text: 'FEITO. Posso encerrar?', textAt: 5, title: 'New session - 2026-09-28' });
  assert.equal(idle.state, 'idle');
  assert.equal(idle.name, 'site');
  assert.equal(idle.pending.kind, 'reply');
  assert.deepEqual(opencodeRequest(idle.pending, { text: 'Pode.' }, oc.id), { kind: 'reply', sessionID: 'ses_f174', text: 'Pode.' });
});

test('OpenCode: por processo, a sessão mais recente e as que trabalham ou esperam', () => {
  const now = 10_000_000;
  const all = [
    { id: 'a', pid: 1, status: 'idle', updatedAt: now - 3_600_000 },
    { id: 'b', pid: 1, status: 'idle', updatedAt: now - 60_000 },
    { id: 'c', pid: 1, status: 'busy', updatedAt: now - 7_200_000 },
    { id: 'd', pid: 2, status: 'idle', updatedAt: now - 9_000_000 },
  ];
  assert.deepEqual(pickOpencode(all, now).map((o) => o.id).sort(), ['b', 'c', 'd']);
});

test('Codex: as linhas de um apply_patch (as marcas *** não contam)', () => {
  assert.deepEqual(patchLines(PATCH), { added: 4, removed: 1 });
  assert.deepEqual(patchLines(''), { added: 0, removed: 0 });
});

test('Codex: só conta o patch que entrou; a saída pode vir num pedaço depois', () => {
  const call = (id, input) => ({ type: 'response_item', payload: { type: 'custom_tool_call', name: 'apply_patch', call_id: id, input } });
  const out = (id, output) => ({ type: 'response_item', payload: { type: 'custom_tool_call_output', call_id: id, output } });
  const acc = { added: 0, removed: 0, open: new Map() };
  addPatchLines([call('c1', PATCH), call('c2', PATCH)], acc);
  assert.equal(acc.added, 0);
  addPatchLines([out('c1', 'Exit code: 0\nSuccess. Updated the following files:\nM src/a.ts'), out('c2', 'apply_patch verification failed: Failed to find expected lines in src/a.ts')], acc);
  assert.deepEqual([acc.added, acc.removed, acc.open.size], [4, 1, 0]);
  assert.equal(patchFailed('Success.'), false);
  assert.equal(patchFailed('error: patch rejected'), true);
});

test('Codex: o rollout diz o modo, o sandbox, os tokens da sessão e o último evento', () => {
  const tc = { timestamp: '2026-09-28T14:45:13.000Z', type: 'turn_context', payload: { cwd: '/Users/p/IA', model: 'gpt-5.6-luna', approval_policy: 'on-request', sandbox_policy: { type: 'workspace-write' }, collaboration_mode: { mode: 'default' }, effort: 'medium' } };
  const tk = { timestamp: '2026-09-28T15:10:00.000Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 15038 }, last_token_usage: { total_tokens: 15038 }, model_context_window: 258400 } } };
  const r = parseRollout([meta, started, tc, tk]);
  assert.equal(r.sandbox, 'workspace-write');
  assert.equal(r.collab, 'default');
  assert.equal(r.tokens, 15038);
  assert.equal(r.lastAt, Date.parse('2026-09-28T15:10:00.000Z'));
  // o modo plano chega também pelo task_started
  const plan = parseRollout([meta, { ...started, payload: { ...started.payload, collaboration_mode_kind: 'plan' } }]);
  assert.equal(plan.collab, 'plan');
});

test('Codex: o modo no idioma do chip (plano, auto, só leitura, manual, permissão total)', () => {
  assert.equal(codexMode({ collab: 'plan', sandbox: 'workspace-write' }), 'plan');
  assert.equal(codexMode({ collab: 'default', sandbox: 'workspace-write', approval: 'on-request' }), 'auto');
  assert.equal(codexMode({ sandbox: 'read-only' }), 'readOnly');
  assert.equal(codexMode({ sandbox: 'danger-full-access', approval: 'never' }), 'bypassPermissions');
  assert.equal(codexMode({ sandbox: 'workspace-write', approval: 'untrusted' }), 'default');
  assert.equal(codexMode(null), null);
});

test('Codex: no lugar do dólar, os tokens; a duração da abertura ao último evento; as linhas dos patches', () => {
  const c = codexCost({ startedAt: 1_000_000, lastAt: 1_000_000 + 5_400_000, tokens: 96_000, lines: { added: 12, removed: 3 } });
  assert.deepEqual(c, { usd: null, durationMs: 5_400_000, linesAdded: 12, linesRemoved: 3, tokens: 96_000 });
  assert.equal(codexCost({ startedAt: null, lastAt: null, tokens: 0, lines: null }), null);
  const s = codexSession({ id: ID, pid: 9, cwd: '/Users/p/IA', title: 't', git: { branch: 'main', dirty: false, ahead: 0, behind: 0 }, info: { ...parseRollout([meta, started, ctx]), lines: { added: 1, removed: 0 } } }, Date.now());
  assert.equal(s.git.branch, 'main');
  assert.equal(s.cost.linesAdded, 1);
});

test('status do Codex: só as partes do Codex em status.openai.com', () => {
  const comp = (name, status) => ({ name, status });
  assert.equal(describeCodexStatus({ status: { indicator: 'minor' }, components: [comp('Codex Web', 'operational'), comp('Images', 'major_outage')] }), null);
  assert.deepEqual(describeCodexStatus({ components: [comp('Codex API', 'degraded_performance'), comp('CLI', 'partial_outage'), comp('Login', 'major_outage')] }), { text: 'Codex API, CLI: falha parcial', severity: 'bad' });
});
