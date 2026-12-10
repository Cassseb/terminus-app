// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/assistant-card.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { asksForRelease, isBigQuestion, loopIn, parseJsonBlock } from '../../defaults/mods/terminus/lib/assistant.js';

const NOW = Date.UTC(2026, 9, 1, 15, 0, 0);
const T = (min) => new Date(NOW - min * 60e3).toISOString();

test('o bloco JSON da resposta: com cerca, solto no texto, ou nada', () => {
  assert.deepEqual(parseJsonBlock('Aqui:\n```json\n{"resumo":"ok","sugestao":"Sim"}\n```'), { resumo: 'ok', sugestao: 'Sim' });
  assert.deepEqual(parseJsonBlock('texto {"riscos":["a"]} fim'), { riscos: ['a'] });
  assert.equal(parseJsonBlock('sem json'), null);
  assert.equal(parseJsonBlock('[1,2]'), null);
});

test('o aval de commit ou publicação, e a pergunta grande', () => {
  assert.ok(asksForRelease('Posso fazer o commit e publicar?'));
  assert.ok(asksForRelease('Subo o deploy agora?'));
  assert.equal(asksForRelease('Qual cor você prefere?'), false);
  assert.ok(isBigQuestion({ kind: 'reply', text: 'x', questions: [{}, {}] }));
  assert.ok(isBigQuestion({ kind: 'reply', text: 'x'.repeat(1300), questions: [{}] }));
  assert.equal(isBigQuestion({ kind: 'reply', text: 'Posso seguir?', questions: [{}] }), false);
  assert.equal(isBigQuestion({ kind: 'permission' }), false);
});

test('o loop de erro: o mesmo erro três vezes seguidas; o mesmo arquivo editado em círculo', () => {
  const fail = (txt, min) => ({ type: 'user', timestamp: T(min), message: { content: [{ type: 'tool_result', is_error: true, content: txt }] } });
  const okr = (min) => ({ type: 'user', timestamp: T(min), message: { content: [{ type: 'tool_result', content: 'tudo certo' }] } });
  const e = [okr(9), fail('Error: Cannot find module ./x (linha 12)', 8), fail('Error: Cannot find module ./x (linha 13)', 6), fail('Error: Cannot find module ./x (linha 14)', 4)];
  assert.equal(loopIn(e, NOW)?.kind, 'error');
  // erros diferentes, ou um sucesso no meio, não são loop
  assert.equal(loopIn([fail('Error: a', 8), fail('Error: b', 6), fail('Error: a', 4)], NOW), null);
  assert.equal(loopIn([fail('Error: a', 8), okr(6), fail('Error: a', 4)], NOW), null);
  const edit = (min) => ({ type: 'assistant', timestamp: T(min), message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: 'C:\\p\\app.ts' } }] } });
  assert.deepEqual(loopIn([1, 2, 3, 4, 5, 6].map((m) => edit(m)), NOW), { kind: 'edits', file: 'C:\\p\\app.ts', count: 6 });
  assert.equal(loopIn([1, 2, 3].map((m) => edit(m)), NOW), null);
});
