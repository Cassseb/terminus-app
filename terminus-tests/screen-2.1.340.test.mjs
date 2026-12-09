// Terminus: as telas do AskUserQuestion no Claude Code 2.1.340 (capturadas em 09/12 pelo `tm read`,
// só a parte da pergunta), que o parser do Electron ainda não lia: abas "Ask · …", "Type something
// else", a múltipla escolha com "Space to toggle" e a revisão na aba Submit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseScreen, screenAnswerSteps } from '../defaults/mods/terminus/lib/screen.js';

const SEP = '─'.repeat(120);

const UMA = [
  SEP,
  '  Ask · Cor',
  '  Qual cor você prefere?',
  '  ❯ 1. Azul',
  '       Escolher azul',
  '    2. Verde',
  '       Escolher verde',
  '    3. Vermelho',
  '       Escolher vermelho',
  '    4. Type something else',
  '  ↑/↓ to navigate · Enter to select · Esc to cancel',
];

const DUAS_1 = [
  SEP,
  '  Ask  Cor   Fruta   Submit',
  '  Qual cor você escolhe?',
  '  ❯ 1. Azul',
  '       Escolher a cor azul',
  '    2. Verde',
  '       Escolher a cor verde',
  '    3. Vermelho',
  '       Escolher a cor vermelha',
  '    4. Type something else',
  '  ↑/↓ to navigate · ←/→ to switch · Enter to select · Esc to cancel',
];

const DUAS_2 = [
  SEP,
  '  Ask  Cor ✔   Fruta   Submit',
  '  Qual fruta você escolhe?',
  '  ❯ 1. Maçã',
  '       Escolher a maçã',
  '    2. Banana',
  '       Escolher a banana',
  '    3. Type something else',
  '  ↑/↓ to navigate · ←/→ to switch · Enter to select · Esc to cancel',
];

const REVISAO = [
  SEP,
  '  Ask  Cor ✔   Fruta ✔   Submit',
  '  Cor:    Azul',
  '  Fruta:  Banana',
  '  ❯ 1. Submit answers',
  '    2. Cancel',
  '  ↑/↓ to navigate · ←/→ to switch · Enter to select · Esc to cancel',
];

const MULTI = [
  SEP,
  '  Ask · Frutas',
  '  Quais frutas você gosta? (pode marcar várias)',
  '  ❯ 1. [ ] Maçã',
  '           Maçã',
  '    2. [ ] Banana',
  '           Banana',
  '    3. [✔] Uva',
  '           Uva',
  '    4. [ ] Type something else',
  '       Submit',
  '  ↑/↓ to navigate · Space to toggle · Esc to cancel',
];

test('2.1.340, uma pergunta: o texto, as opções sem a livre, a aba e as teclas', () => {
  const p = parseScreen(UMA);
  assert.equal(p.kind, 'question');
  assert.equal(p.question, 'Qual cor você prefere?');
  assert.deepEqual(p.options.map((o) => o.label), ['Azul', 'Verde', 'Vermelho']);
  assert.equal(p.options[0].description, 'Escolher azul');
  assert.equal(p.customIndex, 4);
  assert.equal(p.multiSelect, false);
  assert.deepEqual(p.tabs, [{ label: 'Cor', done: false, submit: false }]);
  assert.deepEqual(screenAnswerSteps(p, { option: 1 }), [{ text: '2', wait: 900 }]);
  assert.deepEqual(screenAnswerSteps(p, { text: 'Rosa' }), [{ text: '4', wait: 700 }, { text: 'Rosa', wait: 300 }, { key: 'enter', wait: 900 }]);
});

test('2.1.340, duas perguntas: cada etapa é uma pergunta, e a aba respondida vem marcada', () => {
  const a = parseScreen(DUAS_1);
  assert.equal(a.question, 'Qual cor você escolhe?');
  assert.deepEqual(a.tabs.map((t) => [t.label, t.done, t.submit]), [['Cor', false, false], ['Fruta', false, false], ['Submit', false, true]]);
  const b = parseScreen(DUAS_2);
  assert.equal(b.question, 'Qual fruta você escolhe?');
  assert.deepEqual(b.options.map((o) => o.label), ['Maçã', 'Banana']);
  assert.equal(b.customIndex, 3);
  assert.equal(b.tabs[0].done, true);
  assert.notEqual(a.key, b.key, 'etapas diferentes, chaves diferentes');
});

test('2.1.340, a revisão na aba Submit: as respostas e "Submit answers" como a 1ª opção', () => {
  const r = parseScreen(REVISAO);
  assert.equal(r.kind, 'review');
  assert.deepEqual(r.answers, [{ question: 'Cor', answer: 'Azul' }, { question: 'Fruta', answer: 'Banana' }]);
  assert.deepEqual(r.options.map((o) => o.label), ['Submit answers', 'Cancel']);
  assert.deepEqual(screenAnswerSteps(r, { option: 0 }), [{ text: '1', wait: 900 }]);
});

test('2.1.340, múltipla escolha: as caixas, o cursor e o Submit; marca pelo número e desce até o Submit', () => {
  const p = parseScreen(MULTI);
  assert.equal(p.kind, 'question');
  assert.equal(p.multiSelect, true);
  assert.deepEqual(p.options.map((o) => [o.label, o.checked]), [['Maçã', false], ['Banana', false], ['Uva', true]]);
  assert.equal(p.customIndex, 4);
  assert.equal(p.cursor, 0);
  assert.equal(p.submitAt, 4);
  // quero Maçã e Uva: marca a 1 (a 3 já está), desce 4 (1→2→3→4→Submit) e Enter
  assert.deepEqual(screenAnswerSteps(p, { options: [0, 2] }), [
    { text: '1', wait: 500 },
    { key: 'down', wait: 200 },
    { key: 'down', wait: 200 },
    { key: 'down', wait: 200 },
    { key: 'down', wait: 200 },
    { key: 'enter', wait: 900 },
  ]);
});

// 2.1.341 (a tela real da prova do notch2, 09/12, pelo `tm read`): o rodapé em minúsculas.
const UMA_341 = [
  SEP,
  '  Ask · Cor do botão',
  '',
  '  Qual cor você prefere para o botão principal?',
  '  ❯ 1. Verde',
  '       Botão principal em verde.',
  '    2. Azul',
  '       Botão principal em azul.',
  '    3. Type something else',
  '',
  '  ↑/↓ to navigate · enter to select · esc to cancel',
];

test('2.1.341, o rodapé em minúsculas: a pergunta continua sendo lida', () => {
  const p = parseScreen(UMA_341);
  assert.equal(p?.kind, 'question');
  assert.equal(p.question, 'Qual cor você prefere para o botão principal?');
  assert.deepEqual(p.options.map((o) => o.label), ['Verde', 'Azul']);
  assert.equal(p.customIndex, 3);
});
