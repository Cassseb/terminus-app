// Terminus: responder pelo número (shortcut.js) — a opção N da 1ª pergunta aberta que se responde aqui.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerByNumber } from '../defaults/mods/terminus/shortcut.js';

const aqui = { canAnswer: true, terminal: 't1' };

test('a 1ª pergunta que se responde aqui; a de fora do Terminus fica para o terminal dela', () => {
  const snap = {
    sessions: [
      { id: 'fora', where: { canAnswer: false }, pending: { key: 'k0', kind: 'question', source: 'screen', options: [{ label: 'A' }] } },
      { id: 'tela', where: aqui, pending: { key: 'k1', kind: 'question', source: 'screen', options: [{ label: 'Azul' }, { label: 'Verde' }] } },
    ],
  };
  assert.deepEqual(answerByNumber(snap, 2), { sessionId: 'tela', answer: { key: 'k1', option: 1 } });
  assert.equal(answerByNumber(snap, 3), null, 'não há a 3ª opção');
});

test('permissão da tela pelo número; a opção que pede texto, a múltipla escolha e várias perguntas, não', () => {
  const perm = { key: 'p', kind: 'permission', source: 'screen', options: [{ label: 'Yes' }, { label: 'No, and tell Claude what to do differently', wantsText: true }] };
  assert.deepEqual(answerByNumber({ sessions: [{ id: 's', where: aqui, pending: perm }] }, 1).answer, { key: 'p', option: 0 });
  assert.equal(answerByNumber({ sessions: [{ id: 's', where: aqui, pending: perm }] }, 2), null);
  const multi = { key: 'm', kind: 'question', source: 'screen', multiSelect: true, options: [{ label: 'A' }] };
  assert.equal(answerByNumber({ sessions: [{ id: 's', where: aqui, pending: multi }] }, 1), null);
  const duas = { key: 'r', kind: 'reply', questions: [{ question: 'a?', options: [] }, { question: 'b?', options: [] }] };
  assert.equal(answerByNumber({ sessions: [{ id: 's', where: aqui, pending: duas }] }, 1), null);
});

test('do transcript, uma pergunta só; o "Perguntas para você" de uma pergunta com opções vira a linha da resposta', () => {
  const q = { key: 'q', kind: 'question', source: 'transcript', questions: [{ question: 'Qual?', options: [{ label: 'A' }, { label: 'B' }] }] };
  assert.deepEqual(answerByNumber({ sessions: [{ id: 's', where: aqui, pending: q }] }, 2).answer, { key: 'q', answers: [{ option: 1 }] });
  const r = { key: 'r', kind: 'reply', questions: [{ question: 'Qual caminho?', options: [{ n: 1, label: 'Rapido' }, { n: 2, label: 'Completo' }] }] };
  assert.deepEqual(answerByNumber({ sessions: [{ id: 's', where: aqui, pending: r }] }, 2).answer, { key: 'r', text: '2. Completo' });
});
