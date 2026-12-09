// Terminus: a parte pura do cartão de resposta (defaults/mods/terminus/view/card-answer.js).
// Confere as respostas que o cartão monta contra o que lib/answer.js espera. Roda com:
//   node --test terminus-tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../defaults/mods/terminus/view/card-answer.js';
import { answerSteps } from '../defaults/mods/terminus/lib/pending.js';
import { screenAnswerSteps } from '../defaults/mods/terminus/lib/screen.js';

const opt = (n, label, letter) => ({ n, label, ...(letter ? { letter } : {}), detail: null });

test('replyLine: uma linha "1) … · 2) …" no número do Claude', () => {
  const qs = [{ n: 1 }, { n: 2 }, { n: 3 }];
  assert.equal(A.replyLine(qs, ['Sim', 'a) Verde', 'a) Um, c) Três']), '1) Sim · 2) a) Verde · 3) a) Um, c) Três');
  // pergunta sem resposta fica de fora; espaços sobrando saem
  assert.equal(A.replyLine(qs, ['  Sim  ', '', '']), '1) Sim');
  assert.equal(A.replyLine(qs, ['', ' ', '']), null);
  // sem número do Claude, vale a posição
  assert.equal(A.replyLine([{ n: null }, {}], ['x', 'y']), '1) x · 2) y');
  // o número do Claude não precisa ser a posição
  assert.equal(A.replyLine([{ n: 4 }, { n: 7 }], ['', 'b']), '7) b');
});

test('optionText: letra minúscula ou número, como o Claude escreveu', () => {
  assert.equal(A.optionText(opt(1, 'Verde', 'A')), 'a) Verde');
  assert.equal(A.optionText(opt(2, 'Azul')), '2. Azul');
});

test('múltipla escolha escrita: marcar acrescenta, desmarcar tira só a opção', () => {
  const options = [opt(1, 'Um', 'a'), opt(2, 'Dois', 'b'), opt(3, 'Três', 'c')];
  let ans = '';
  ans = A.toggleOption(options, ans, 0);
  assert.equal(ans, 'a) Um');
  ans = A.toggleOption(options, ans, 2);
  assert.equal(ans, 'a) Um, c) Três');
  assert.deepEqual([...A.marked(options, ans)], [0, 2]);
  assert.equal(A.toggleOption(options, ans, 0), 'c) Três');
  assert.equal(A.toggleOption(options, 'c) Três', 2), '');
  // o que se escreveu à mão fica
  assert.equal(A.toggleOption(options, 'talvez, a) Um', 0), 'talvez');
  assert.equal(A.markedLine(options, new Set([2, 0])), 'a) Um, c) Três');
});

test('sortedNumbers ordena como número (10 depois de 2)', () => {
  assert.deepEqual(A.sortedNumbers(new Set([10, 2, 1])), [1, 2, 10]);
  assert.deepEqual([...A.toggled(new Set([1]), 1)], []);
  assert.deepEqual([...A.toggled(new Set([1]), 3)], [1, 3]);
});

test('as respostas: os mesmos objetos do PendingCard.tsx', () => {
  assert.deepEqual(A.answerOption('k', 2), { key: 'k', option: 2 });
  assert.deepEqual(A.answerOptions('k', new Set([3, 1])), { key: 'k', options: [1, 3] });
  assert.deepEqual(A.answerText('k', 'oi'), { key: 'k', text: 'oi' });
  assert.deepEqual(A.answerOptionText('k', 3, 'mude'), { key: 'k', option: 3, text: 'mude' });
  assert.deepEqual(A.answerNav('k', -1), { key: 'k', nav: -1 });
  // o que não foi respondido vai como a opção 0
  assert.deepEqual(A.answerList('k', [{ option: 1 }, null, { text: 'x' }]), { key: 'k', answers: [{ option: 1 }, { option: 0 }, { text: 'x' }] });
});

test('as respostas do cartão servem ao answerSteps e ao screenAnswerSteps', () => {
  // transcript: várias perguntas, uma por opção e uma em texto livre
  const pending = { kind: 'question', key: 'k', questions: [{ question: 'a?', multiSelect: false, options: [{ label: 'x' }, { label: 'y' }] }, { question: 'b?', multiSelect: false, options: [{ label: 'z' }] }] };
  const steps = answerSteps(pending, A.answerList('k', [{ option: 1 }, { text: 'outra' }]));
  assert.deepEqual(steps.map((s) => s.text ?? s.key), ['2', '2', 'outra', 'enter', 'enter']);
  // reply: o texto vai e o Enter
  assert.deepEqual(answerSteps({ kind: 'reply' }, A.answerText('k', '1) Sim · 2) a) x')).map((s) => s.text ?? s.key ?? 'wait'), ['1) Sim · 2) a) x', 'wait', 'enter']);
  // tela, múltipla escolha: marca o que difere, desce até o Submit e Enter
  const multi = { kind: 'question', source: 'screen', multiSelect: true, options: [{ checked: false }, { checked: true }, { checked: false }], cursor: 0, submitAt: 3, customIndex: null };
  const ms = screenAnswerSteps(multi, A.answerOptions('k', new Set([0, 1])));
  assert.deepEqual(ms.filter((s) => s.text).map((s) => s.text), ['1']);
  assert.equal(ms.at(-1).key, 'enter');
  // tela, "Outra resposta" e plano que pede texto
  const single = { kind: 'question', source: 'screen', multiSelect: false, options: [{ label: 'a' }], customIndex: 4 };
  assert.deepEqual(screenAnswerSteps(single, A.answerText('k', 'hum')).map((s) => s.text ?? s.key), ['4', 'hum', 'enter']);
  const plan = { kind: 'plan', source: 'screen', options: [{ label: 'Yes' }, { label: 'Tell Claude what to change', wantsText: true }] };
  assert.deepEqual(screenAnswerSteps(plan, A.answerOptionText('k', 1, 'mude')).map((s) => s.text ?? s.key), ['2', 'mude', 'enter']);
});

test('tailParas e splitDecision', () => {
  const t = 'um\n\ndois\n\ntrês';
  assert.deepEqual(A.tailParas(t, 100), { text: 'um\n\ndois\n\ntrês', trimmed: false });
  assert.deepEqual(A.tailParas(t, 6), { text: 'três', trimmed: true });
  assert.deepEqual(A.splitDecision('contexto\n\nPosso seguir?'), { question: 'Posso seguir?', context: 'contexto', trimmed: false });
});

test('replyQuestions: pendência antiga vira uma pergunta só', () => {
  const old = A.replyQuestions({ text: 'antes\n\nPosso seguir?', options: [], yesNo: true });
  assert.equal(old.legacy, true);
  assert.equal(old.qs.length, 1);
  assert.equal(old.qs[0].question, 'Posso seguir?');
  assert.equal(old.intro, 'antes');
  const novo = A.replyQuestions({ questions: [{ n: 1, question: 'a?', options: [] }, { n: 2, question: 'b?', options: [] }], intro: 'oi', outro: 'tchau' });
  assert.deepEqual([novo.legacy, novo.qs.length, novo.intro, novo.outro], [false, 2, 'oi', 'tchau']);
});

test('opção recomendada', () => {
  assert.equal(A.isRecommended('Verde (Recomendada)'), true);
  assert.equal(A.isRecommended('Verde (Recommended)'), true);
  assert.equal(A.isRecommended('Verde'), false);
  assert.equal(A.stripRecommended('Verde (Recomendado) '), 'Verde');
});

test('a sequência de perguntas da tela: etapa ativa e respostas lembradas', () => {
  const seq = A.newSeq();
  const tabs = [{ label: 'Cor', done: false, submit: false }, { label: 'Fruta', done: false, submit: false }, { label: 'Submit', done: false, submit: true }];
  const p1 = { question: 'Qual a sua cor favorita?', tabs, options: [{ label: 'Verde' }], chosen: null };
  const a = A.screenStep(p1, seq);
  assert.equal(a.active, 0);
  assert.equal(a.qtabs.length, 2);
  assert.equal(a.allDone, false);
  // a etapa seguinte: a cor já foi respondida
  const p2 = { question: 'Qual a sua fruta favorita?', tabs: [{ ...tabs[0], done: true }, tabs[1], tabs[2]], options: [{ label: 'Uva' }], chosen: null };
  assert.equal(A.screenStep(p2, seq).active, 1);
  // voltando (←) à primeira, com a escolhida marcada: lembra a resposta
  const back = { ...p1, tabs: [{ ...tabs[0], done: true }, { ...tabs[1], done: true }, tabs[2]], chosen: 0 };
  const b = A.screenStep(back, seq);
  assert.equal(b.active, 0);
  assert.equal(b.allDone, true);
  assert.equal(A.recall(seq, 'Qual a sua cor favorita?'), 'Verde');
  // a mesma pergunta com markdown ou cortada
  assert.equal(A.recall(seq, '**Qual** a sua cor favorita? e mais'), 'Verde');
});

test('a revisão ensina a sequência', () => {
  const seq = A.newSeq();
  A.learnReview({ answers: [{ question: 'Primeira pergunta aqui?', answer: 'sim' }, { question: 'Segunda pergunta aqui?', answer: null }] }, seq);
  assert.deepEqual(seq.q, { 0: 'Primeira pergunta aqui?', 1: 'Segunda pergunta aqui?' });
  assert.equal(A.recall(seq, 'Primeira pergunta aqui?'), 'sim');
  assert.equal(A.recall(seq, 'Segunda pergunta aqui?'), undefined);
});

test('rótulos de permissão, plano e pedido', () => {
  assert.deepEqual(A.permLabelKey('Yes'), ['yes', undefined]);
  assert.deepEqual(A.permLabelKey("Yes, and don't ask again for npm test:*"), ['yesDontAsk', 'npm test:*']);
  assert.deepEqual(A.permLabelKey('No'), ['no', undefined]);
  assert.equal(A.permLabelKey('Qualquer coisa'), null);
  assert.equal(A.planLabelKey('Yes, auto-accept edits'), 'autoAccept');
  assert.equal(A.planLabelKey('Yes, manually approve edits'), 'manual');
  assert.equal(A.planLabelKey('Yes'), 'yes');
  assert.equal(A.planLabelKey('No, keep planning'), null);
  assert.deepEqual(A.permTitleKey('Do you want to proceed?'), ['run', undefined]);
  assert.deepEqual(A.permTitleKey('Do you want to create a.txt?'), ['create', 'a.txt']);
  assert.deepEqual(A.permTitleKey('Do you want to make this edit to b.js?'), ['edit', 'b.js']);
  assert.equal(A.permTitleKey('Outro pedido'), null);
});

test('o erro da API: o motivo e o que dá para fazer', () => {
  const rate = A.describeApiError({ code: 'rate_limit', status: 429, text: "You've hit your weekly limit · resets Sep 28, 2am (America/Fortaleza)" });
  assert.deepEqual(rate, { kind: 'rateWeek', when: { time: '02:00', date: '28/09' }, action: 'retry' });
  assert.deepEqual(A.describeApiError({ status: 429, text: 'session limit · resets 9:10pm' }).when, { time: '21:10', date: null });
  assert.equal(A.describeApiError({ text: 'Please run /login' }).action, null);
  assert.equal(A.describeApiError({ text: 'Prompt is too long' }).action, 'compact');
  assert.equal(A.describeApiError({ status: 529 }).kind, 'overloaded');
  assert.equal(A.describeApiError({ text: 'algo estranho' }).kind, 'generic');
});
