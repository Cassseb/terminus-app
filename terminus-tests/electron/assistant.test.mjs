// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/assistant.test.mjs, c2601d8), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { canRun, editsIn, fileConflicts, FUNCTIONS, metrics, normalizeConfig, parseClaudeJson, parseReminder, spentToday } from '../../defaults/mods/terminus/lib/assistant.js';

const NOW = new Date(2026, 9, 1, 14, 0, 0).getTime();

test('a configuração começa nos padrões e só aceita valores conhecidos', () => {
  const c = normalizeConfig(null);
  assert.equal(c.enabled, true);
  assert.deepEqual(c.functions.ask, { on: true, model: 'sonnet', autonomy: null });
  assert.equal(c.functions.conflict.model, null);
  assert.equal(c.functions.compact.on, false);
  assert.equal(c.functions.permission.autonomy, 'observe');
  const d = normalizeConfig({ functions: { ask: { model: 'gpt', on: false }, permission: { autonomy: 'act' } }, caps: { fivePct: 500, usdPerDay: -3 } });
  assert.equal(d.functions.ask.model, 'sonnet');
  assert.equal(d.functions.ask.on, false);
  assert.equal(d.functions.permission.autonomy, 'act');
  assert.deepEqual(d.caps, { fivePct: 100, usdPerDay: 0 });
  assert.equal(FUNCTIONS.length, 18);
  // as Atualizações (05/10): desligadas até o dono ligar, no Haiku, sem ferramentas
  assert.deepEqual(c.functions.updates, { on: false, model: 'haiku', autonomy: null });
});

// a saída real do `claude -p --output-format json` (Claude Code 2.1.284, 01/10)
const REAL = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, duration_ms: 3321, result: 'AZUL\n\n[ ](terminus:pronto)', session_id: '9d9dc7ca-b918-42cb-8044-2b264ffe22d8', total_cost_usd: 0.0219957, usage: { input_tokens: 9, cache_creation_input_tokens: 9563, cache_read_input_tokens: 18307, output_tokens: 206 }, modelUsage: { 'claude-haiku-4-5-20251001': { costUSD: 0.0219957 } } });

test('a resposta do claude -p: o texto sem a marca, o custo, os tokens e a sessão', () => {
  const r = parseClaudeJson(REAL);
  assert.equal(r.ok, true);
  assert.equal(r.text, 'AZUL');
  assert.equal(r.costUsd, 0.0219957);
  assert.deepEqual(r.tokens, { input: 27879, output: 206 });
  assert.equal(r.sessionId, '9d9dc7ca-b918-42cb-8044-2b264ffe22d8');
  assert.deepEqual(r.models, ['claude-haiku-4-5-20251001']);
  // o login que falta (visto no --bare) e o que não é JSON
  const bad = parseClaudeJson(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login', total_cost_usd: 0 }));
  assert.equal(bad.ok, false);
  assert.match(bad.error, /Not logged in/);
  assert.equal(parseClaudeJson('Error: algo').ok, false);
});

test('os tetos: o limite do dia vale sempre; o da janela de 5 h só para o automático', () => {
  const config = normalizeConfig({ v: 2, functions: { diagnose: { on: true }, conflict: { on: true } }, caps: { fivePct: 85, usdPerDay: 1 } });
  const ledger = [{ fn: 'ask', at: NOW - 3600e3, costUsd: 0.4, ok: true }, { fn: 'ask', at: NOW - 30 * 3600e3, costUsd: 5, ok: true }];
  assert.equal(spentToday(ledger, NOW), 0.4);
  assert.deepEqual(canRun({ fn: 'diagnose', config, fiveUsed: 50, ledger, now: NOW }), { ok: true });
  assert.match(canRun({ fn: 'diagnose', config, fiveUsed: 90, ledger, now: NOW }).reason, /90%/);
  // o que você pede passa do teto da janela
  assert.deepEqual(canRun({ fn: 'ask', config, fiveUsed: 90, ledger, now: NOW, asked: true }), { ok: true });
  assert.match(canRun({ fn: 'ask', config, fiveUsed: 10, ledger: [...ledger, { fn: 'ask', at: NOW - 60e3, costUsd: 0.7 }], now: NOW, asked: true }).reason, /por dia/);
  // sem modelo, sem teto; desligada, não roda
  assert.deepEqual(canRun({ fn: 'conflict', config, fiveUsed: 99, ledger: [{ fn: 'ask', at: NOW, costUsd: 99 }], now: NOW }), { ok: true });
  assert.match(canRun({ fn: 'compact', config, fiveUsed: 0, ledger: [], now: NOW }).reason, /desligada/);
});

test('a medição por função', () => {
  const m = metrics([{ fn: 'ask', at: NOW - 60e3, costUsd: 0.03, ok: true, tokens: { input: 3000, output: 200 } }, { fn: 'ask', at: NOW - 3 * 24 * 3600e3, costUsd: 0.01, ok: false, tokens: { input: 100, output: 0 } }], NOW);
  assert.deepEqual(m.ask.today, { calls: 1, usd: 0.03 });
  assert.equal(m.ask.week.calls, 2);
  assert.equal(m.ask.week.tokens, 3300);
  assert.equal(m.ask.fails, 1);
  assert.ok(Math.abs(m.ask.avgUsd - 0.02) < 1e-9);
});

test('lembretes: às 15h, às 15:30, em 20 min, daqui a 2 h; a hora que passou é amanhã', () => {
  const at = (h, m = 0, plusDay = 0) => new Date(2026, 9, 1 + plusDay, h, m, 0).getTime();
  assert.deepEqual(parseReminder('me lembre de responder o Orion às 15h', NOW), { text: 'responder o Orion', at: at(15) });
  assert.deepEqual(parseReminder('Me lembre de ligar para o cliente às 15:30', NOW), { text: 'ligar para o cliente', at: at(15, 30) });
  assert.deepEqual(parseReminder('lembre de olhar o deploy em 20 min', NOW), { text: 'olhar o deploy', at: NOW + 20 * 60e3 });
  assert.deepEqual(parseReminder('me lembre de revisar daqui a 2 h', NOW), { text: 'revisar', at: NOW + 2 * 3600e3 });
  assert.deepEqual(parseReminder('me lembre de abrir o notch às 9h', NOW), { text: 'abrir o notch', at: at(9, 0, 1) });
  assert.equal(parseReminder('o que a sessão Orion está fazendo?', NOW), null);
});

test('conflito: duas sessões editando o mesmo arquivo (o caminho em qualquer grafia)', () => {
  const t = new Date(NOW - 10 * 60e3).toISOString();
  const edit = (file, name = 'Edit') => ({ type: 'assistant', timestamp: t, message: { content: [{ type: 'tool_use', name, input: { file_path: file } }] } });
  const a = editsIn([edit('C:\\proj\\src\\app.ts'), edit('C:\\proj\\README.md', 'Read')], NOW - 30 * 60e3);
  assert.deepEqual(a.map((e) => e.file), ['C:\\proj\\src\\app.ts']);
  const b = editsIn([edit('c:/proj/src/app.ts', 'Write')], NOW - 30 * 60e3);
  const c = editsIn([edit('C:\\outro\\x.ts')], NOW - 30 * 60e3);
  const r = fileConflicts([{ id: 'a', name: 'Orion', edits: a }, { id: 'b', name: 'orion02', edits: b }, { id: 'c', name: 'loja', edits: c }]);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].sessions.map((s) => s.name).sort(), ['Orion', 'orion02']);
  // o que é velho não conta
  assert.deepEqual(editsIn([edit('C:\\proj\\src\\app.ts')], NOW), []);
});

test('v2 dos ajustes: o que roda sozinho volta desligado uma vez; o pedido no cartão passa mesmo desligado', () => {
  const auto = ['diagnose', 'conflict', 'triage', 'review', 'loop', 'permission'];
  const fresh = normalizeConfig(null);
  for (const id of auto) assert.equal(fresh.functions[id].on, false, id);
  assert.equal(fresh.functions.ask.on, true);
  assert.equal(fresh.functions.remind.on, true);
  // os ajustes antigos (sem v) gravaram tudo ligado: a v2 desliga uma vez
  const old = normalizeConfig({ functions: Object.fromEntries(auto.map((id) => [id, { on: true }])) });
  for (const id of auto) assert.equal(old.functions[id].on, false, id);
  assert.equal(old.v, 2);
  // depois disso, o que ele ligar fica ligado
  const mine = normalizeConfig({ v: 2, functions: { triage: { on: true } } });
  assert.equal(mine.functions.triage.on, true);
  const now = Date.now();
  assert.equal(canRun({ fn: 'triage', config: fresh, fiveUsed: 10, ledger: [], now }).ok, false);
  assert.equal(canRun({ fn: 'triage', config: fresh, fiveUsed: 10, ledger: [], now, asked: true }).ok, true);
});

test('as Atualizações por grupo: o ajuste dele vence o geral; o intervalo e o aviso gerais (05/10)', async () => {
  const { normalizeConfig: norm, groupUpdateRule } = await import('../../defaults/mods/terminus/lib/assistant.js');
  const c = norm({ functions: { updates: { on: false } }, updates: { every: 30, notify: true, groups: { g_abc1234: { mode: 'auto', notify: 'off' }, g_def5678: { mode: 'inherit', notify: 'inherit' }, ruim: { mode: 'auto' } } } });
  assert.deepEqual(c.updates, { every: 30, notify: true, groups: { g_abc1234: { mode: 'auto', notify: 'off' } } });
  // o geral desligado; o grupo pediu sozinho, sem aviso
  assert.deepEqual(groupUpdateRule(c, 'g_abc1234'), { mode: 'auto', notifyMode: 'off', auto: true, notify: false, everyMin: 30, generalAuto: false, generalNotify: true });
  // outro grupo segue o geral: desligado
  assert.equal(groupUpdateRule(c, 'g_outro99').auto, false);
  const on = norm({ ...c, functions: { updates: { on: true } } });
  assert.deepEqual(groupUpdateRule(on, 'g_outro99'), { mode: 'inherit', notifyMode: 'inherit', auto: true, notify: true, everyMin: 30, generalAuto: true, generalNotify: true });
  // intervalo fora da lista volta aos 15 min
  assert.equal(norm({ updates: { every: 7 } }).updates.every, 15);
});
