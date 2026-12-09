// Terminus: os avisos de "terminou" e "espera você" (notices.js) só das sessões fora do Terminus,
// e só com o Terminus em Electron fechado (aberto, ele já avisa).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noticesBetween } from '../defaults/mods/terminus/notices.js';

const fora = { canAnswer: false };
const aqui = { canAnswer: true, terminal: 't1' };

test('fora do Terminus: avisa quando termina e quando pergunta, uma vez por pergunta', () => {
  const prev = { sessions: [{ id: 'a', name: 'app', state: 'busy', where: fora }, { id: 'b', name: 'site', state: 'busy', where: fora }] };
  const next = {
    sessions: [
      { id: 'a', name: 'app', state: 'idle', where: fora },
      { id: 'b', name: 'site', state: 'waiting', where: fora, pending: { key: 'k1', kind: 'question', questions: [{ question: 'Qual   caminho?' }] } },
    ],
  };
  assert.deepEqual(noticesBetween(prev, next), [
    { kind: 'done', id: 'a', name: 'app', text: null },
    { kind: 'asks', id: 'b', name: 'site', text: 'Qual caminho?' },
  ]);
  // a mesma pergunta no retrato seguinte não avisa de novo
  assert.deepEqual(noticesBetween(next, next), []);
});

test('quieto: sessão numa aba do Terminus (o app avisa), Electron aberto, sessão nova ou primeiro retrato', () => {
  const prev = { sessions: [{ id: 'a', state: 'busy', where: aqui }] };
  const next = { sessions: [{ id: 'a', state: 'idle', where: aqui }, { id: 'n', state: 'idle', where: fora }] };
  assert.deepEqual(noticesBetween(prev, next), []);
  const p2 = { sessions: [{ id: 'a', state: 'busy', where: fora }] };
  const n2 = { electronAlive: true, sessions: [{ id: 'a', state: 'idle', where: fora }] };
  assert.deepEqual(noticesBetween(p2, n2), []);
  assert.deepEqual(noticesBetween(null, n2), []);
});
