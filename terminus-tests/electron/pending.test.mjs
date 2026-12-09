// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/pending.test.mjs), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPending, answerSteps, endsWithQuestion, lastAssistantText } from '../../defaults/mods/terminus/lib/pending.js';

const T = '2026-09-24T14:00:00.000Z';
const asst = (id, content) => ({ type: 'assistant', timestamp: T, message: { id, content } });
const user = (content, extra = {}) => ({ type: 'user', timestamp: T, message: { content }, ...extra });
const ask = (id, questions) => ({ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions } });
const Q1 = { question: 'Qual cor?', header: 'Cor', options: [{ label: 'Azul' }, { label: 'Verde' }, { label: 'Vermelho' }] };
const Q2 = { question: 'Qual fruta?', header: 'Fruta', options: [{ label: 'Maçã' }, { label: 'Banana' }] };

test('pergunta de opções sem resposta está pendente', () => {
  const p = detectPending([user('oi'), asst('m1', [{ type: 'thinking' }]), asst('m1', [ask('tu1', [Q1])])], 'waiting');
  assert.equal(p.kind, 'question');
  assert.equal(p.key, 'tu1');
  assert.deepEqual(p.questions[0].options.map((o) => o.label), ['Azul', 'Verde', 'Vermelho']);
});

test('pergunta já respondida não está pendente', () => {
  const e = [asst('m1', [ask('tu1', [Q1])]), user([{ type: 'tool_result', tool_use_id: 'tu1', content: 'ok' }]), asst('m2', [{ type: 'text', text: 'Verde.' }])];
  assert.equal(detectPending(e, 'idle'), null);
});

test('turno que termina em pergunta pede resposta; com markdown em volta também', () => {
  const p = detectPending([user('faça x'), asst('m1', [{ type: 'text', text: 'Fiz a primeira parte.\n\n**Posso seguir com a próxima etapa?**' }])], 'idle');
  assert.equal(p.kind, 'reply');
  assert.equal(p.question, '**Posso seguir com a próxima etapa?**');
  assert.equal(endsWithQuestion('Terminei.'), false);
  assert.equal(endsWithQuestion('Quer que eu siga? `sim`'), false);
});

test('se a pessoa já falou depois, nada está pendente', () => {
  const e = [asst('m1', [{ type: 'text', text: 'Posso seguir?' }]), user('sim')];
  assert.equal(detectPending(e, 'busy'), null);
  assert.equal(detectPending(e, 'idle'), null);
});

test('trabalhando: pergunta no texto não conta, ferramenta rodando não conta', () => {
  assert.equal(detectPending([asst('m1', [{ type: 'text', text: 'Será que funciona?' }])], 'busy'), null);
  const e = [asst('m1', [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'npm test' } }])];
  assert.equal(detectPending(e, 'busy'), null);
  const perm = detectPending(e, 'waiting');
  assert.equal(perm.kind, 'permission');
  assert.equal(perm.detail, 'npm test');
});

test('entradas de sistema gravadas como user não apagam a pendência', () => {
  const e = [asst('m1', [ask('tu1', [Q1])]), user('<system-reminder>x</system-reminder>'), user('Caveat', { isMeta: true })];
  assert.equal(detectPending(e, 'waiting').kind, 'question');
});

test('subagente não é a conversa principal', () => {
  const e = [asst('m1', [{ type: 'text', text: 'Posso seguir?' }]), { ...asst('s1', [{ type: 'text', text: 'feito' }]), isSidechain: true }];
  assert.equal(detectPending(e, 'idle').kind, 'reply');
});

test('teclas: uma pergunta é só o número', () => {
  const p = { kind: 'question', questions: [{ ...Q1, multiSelect: false, options: Q1.options }] };
  assert.deepEqual(answerSteps(p, { answers: [{ option: 1 }] }), [{ text: '2', wait: 900 }]);
});

test('teclas: duas perguntas terminam com Enter na revisão; resposta própria usa Type something', () => {
  const p = { kind: 'question', questions: [{ ...Q1, multiSelect: false }, { ...Q2, multiSelect: false }] };
  assert.deepEqual(answerSteps(p, { answers: [{ option: 0 }, { text: 'Uva\nroxa' }] }), [
    { text: '1', wait: 900 },
    { text: '3', wait: 700 },
    { text: 'Uva roxa', wait: 300 },
    { key: 'enter', wait: 900 },
    { key: 'enter', wait: 600 },
  ]);
});

test('teclas: resposta livre é texto e Enter; múltipla escolha e resposta faltando recusam', () => {
  assert.deepEqual(answerSteps({ kind: 'reply' }, { text: 'sim, pode seguir' }), [{ text: 'sim, pode seguir' }, { wait: 250 }, { key: 'enter' }]);
  assert.equal(answerSteps({ kind: 'reply' }, { text: '  ' }), null);
  assert.equal(answerSteps({ kind: 'question', questions: [{ ...Q1, multiSelect: true }] }, { answers: [{ option: 0 }] }), null);
  assert.equal(answerSteps({ kind: 'question', questions: [{ ...Q1 }, { ...Q2 }] }, { answers: [{ option: 0 }] }), null);
});

import { findQuestion } from '../../defaults/mods/terminus/lib/pending.js';

test('pergunta fora da última linha: seguida de pouco texto', () => {
  const q = findQuestion('Terminei a parte 1.\n\nPosso seguir para a parte 2? Se preferir, reviso antes.');
  assert.equal(q.question, 'Posso seguir para a parte 2? Se preferir, reviso antes.');
  assert.equal(q.yesNo, true);
  assert.deepEqual(q.options, []);
});

test('sugestões numeradas depois da pergunta viram opções', () => {
  const q = findQuestion('Achei dois caminhos.\n\nQual você prefere?\n1. **Rápido** — só o backend, hoje\n2. **Completo**: backend e tela, amanhã\n3. Nenhum por enquanto');
  assert.equal(q.question, 'Qual você prefere?');
  assert.equal(q.yesNo, false);
  assert.deepEqual(q.options, [
    { n: 1, label: 'Rápido', detail: 'só o backend, hoje' },
    { n: 2, label: 'Completo', detail: 'backend e tela, amanhã' },
    { n: 3, label: 'Nenhum por enquanto', detail: null },
  ]);
});

test('lista antes da pergunta também vira opções', () => {
  const q = findQuestion('Próximos passos sugeridos:\n- Migrar o banco\n- Subir a tela nova\nPor qual começo?');
  assert.deepEqual(q.options.map((o) => o.label), ['Migrar o banco', 'Subir a tela nova']);
});

test('pergunta enterrada no meio de uma resposta longa não conta', () => {
  const longo = 'Será que o cache resolve? Testei e não.\n\n' + 'Detalhe da medição. '.repeat(30);
  assert.equal(findQuestion(longo), null);
});

test('interrogação em código ou endereço não é pergunta', () => {
  assert.equal(findQuestion('Feito.\n\n```js\nconst x = a ? b : c;\n```'), null);
  assert.equal(findQuestion('Veja em https://exemplo.com/busca?q=1 e `a ? b : c`.'), null);
});

test('resposta com opções vira pendência com as opções', () => {
  const p = detectPending([user('faça'), asst('m1', [{ type: 'text', text: 'Qual prefere?\n1. A\n2. B' }])], 'idle');
  assert.equal(p.kind, 'reply');
  assert.deepEqual(p.options.map((o) => o.label), ['A', 'B']);
});

import { findQuestions } from '../../defaults/mods/terminus/lib/pending.js';

// O caso do dono (24/09): duas perguntas numeradas, cada uma com a lista de
// explicação dela, e um parágrafo de fecho. Nada disso é "opção".
const DUAS = [
  'Sim, duas decisões são tuas. O resto está a andar entre as sessões.',
  '',
  '**1. Galeria a 320 px: 1 ou 2 colunas?**',
  '- Hoje, a 320 px a galeria tem 1 coluna, com o cartão de 248 px centrado.',
  '- O v2 usava 2 colunas também a 320 px.',
  '- Recomendo manter 1 coluna. 320 px é só o celular muito pequeno.',
  '',
  '**2. Correr a bateria completa de réguas da pagamentos3?**',
  '- Parou por falta de memória e só volta quando mandares.',
  '- A máquina continua apertada: 2,9 GB livres e 30,3 de 34,1 GB comprometidos.',
  '- Recomendo correr só depois de liberares memória.',
  '',
  'Para saberes, não precisas decidir já: nada disto está committado.',
].join('\n');

test('duas perguntas numeradas: as duas, cada uma com o contexto dela, sem opções inventadas', () => {
  const r = findQuestions(DUAS);
  assert.equal(r.questions.length, 2);
  assert.deepEqual(r.questions.map((q) => q.n), [1, 2]);
  assert.equal(r.questions[0].question, '**Galeria a 320 px: 1 ou 2 colunas?**');
  assert.match(r.questions[0].context, /^- Hoje, a 320 px/);
  assert.match(r.questions[1].context, /Recomendo correr só depois/);
  assert.deepEqual(r.questions[0].options, []);
  assert.deepEqual(r.questions[1].options, []);
  assert.equal(r.intro, 'Sim, duas decisões são tuas. O resto está a andar entre as sessões.');
  assert.equal(r.outro, 'Para saberes, não precisas decidir já: nada disto está committado.');
  const p = detectPending([user('e agora?'), asst('m9', [{ type: 'text', text: DUAS }])], 'idle');
  assert.equal(p.kind, 'reply');
  assert.equal(p.questions.length, 2);
  assert.deepEqual(p.options, []);
});

test('lista de explicação embaixo de uma pergunta de sim/não não vira botão', () => {
  const r = findQuestions('Rodo a migração agora?\n- Leva uns 5 minutos.\n- O banco fica travado nesse tempo.');
  assert.equal(r.questions.length, 1);
  assert.deepEqual(r.questions[0].options, []);
  assert.match(r.questions[0].context, /Leva uns 5 minutos/);
});

test('opções com letras, ou anunciadas com "Opções:", viram botões mesmo sem "qual"', () => {
  const a = findQuestions('Como sigo com o cache?\na) Limpo tudo agora\nb) Só o da sessão\nc) Deixo como está');
  assert.deepEqual(a.questions[0].options.map((o) => [o.letter, o.label]), [['A', 'Limpo tudo agora'], ['B', 'Só o da sessão'], ['C', 'Deixo como está']]);
  const b = findQuestions('Como sigo com o cache?\nOpções:\n- Limpar tudo\n- Só o da sessão');
  assert.deepEqual(b.questions[0].options.map((o) => o.label), ['Limpar tudo', 'Só o da sessão']);
});

// O "respondi e ele não mandou" de 24/09 (Memoria e vault, 18:56): o cartão
// antigo pegou só a 2ª pergunta e mostrou a 1ª COMO OPÇÃO — o clique mandou
// "1. Pode subir?" no lugar da resposta.
test('"Duas perguntas: 1. Pode subir? 2. Aplico logo…?" — as duas, sim/não, e nenhuma vira opção da outra', () => {
  const text = [
    '**Deploy, em dois passos separados**',
    '1. **As duas funções.** Confiro antes que o servidor não mudou desde a minha cópia.',
    '2. **A tela**, no release que gera o build.',
    '',
    '**Duas perguntas**',
    '1. Pode subir?',
    '2. Depois de subir, aplico logo a baixa pendente da `21f7faff`? É uma chamada ao modo novo do robô, só nessa fatura.',
  ].join('\n');
  const r = findQuestions(text);
  assert.equal(r.questions.length, 2);
  assert.deepEqual(r.questions.map((q) => [q.n, q.question.slice(0, 20), q.options.length, q.yesNo]), [
    [1, 'Pode subir?', 0, true],
    [2, 'Depois de subir, apl', 0, true],
  ]);
  const p = detectPending([user('sobe'), asst('m7', [{ type: 'text', text }])], 'idle');
  assert.deepEqual(p.options, []);
});

test('"qual…?" não ganha sim/não', () => {
  assert.equal(findQuestions('Qual arquivo eu aplico primeiro?').questions[0].yesNo, false);
});

test('a pergunta aberta não ganha sim/não, mesmo com "posso" no meio (28/09)', () => {
  // o print do dono: o Codex cumprimenta, e o cartão oferecia "Sim, pode seguir"
  assert.equal(findQuestions('Olá! Como posso ajudar?').questions[0].yesNo, false);
  assert.equal(findQuestions('O que posso fazer por você hoje?').questions[0].yesNo, false);
  assert.equal(findQuestions('Em que posso ajudar?').questions[0].yesNo, false);
  // a proposta continua com os dois botões, inclusive quando cita "como" depois
  assert.equal(findQuestions('Pronto. Posso seguir?').questions[0].yesNo, true);
  assert.equal(findQuestions('Quer que eu explique como funciona?').questions[0].yesNo, true);
});

test('perguntas em negrito em sequência, sem número, também vêm todas', () => {
  const r = findQuestions('Duas coisas:\n\n**Subo a versão hoje?**\nFalta só o teste de carga.\n\n**Aviso o cliente antes?**\nEle pediu para saber.');
  assert.equal(r.questions.length, 2);
  assert.equal(r.questions[0].question, '**Subo a versão hoje?**');
  assert.equal(r.questions[1].context, 'Ele pediu para saber.');
  assert.equal(r.questions[0].yesNo, true);
});

test('pergunta de opções leva o que o Claude disse antes dela no turno (o contexto que a tela corta)', () => {
  const ask = { type: 'tool_use', id: 'tu-ctx', name: 'AskUserQuestion', input: { questions: [{ question: 'Qual caminho?', options: [{ label: 'A' }, { label: 'B' }] }] } };
  const e = [
    user('analise'),
    asst('m1', [{ type: 'text', text: 'Olhei os dois fluxos de cobrança e medi o tempo de cada um.' }]),
    asst('m2', [{ type: 'text', text: 'O A é mais rápido, mas o B cobre o cartão salvo pelo link.' }, ask]),
  ];
  const p = detectPending(e, 'waiting');
  assert.equal(p.kind, 'question');
  assert.match(p.context, /Olhei os dois fluxos[\s\S]*cobre o cartão salvo/);
  // a fala da pessoa corta: o que veio antes dela não é deste turno
  const e2 = [asst('m0', [{ type: 'text', text: 'resposta velha' }]), user('outra coisa'), asst('m2', [ask])];
  assert.equal(detectPending(e2, 'waiting').context, null);
});

// A mensagem do Claude de 25/09: a pergunta 1 é um item numerado de 487 letras,
// com o "?" no meio e uma frase depois — ela sumia do cartão.
test('item numerado longo com o "?" no meio continua sendo pergunta', () => {
  const longo = `1. **O \`settings.json\` foi regravado às 14:20, durante um dos meus testes.** ${'O padrão de esforço do Opus 5.5 está em medium, e no backup de 24/09 era xhigh. '.repeat(4)}Foi você que mudou? Se não, volto só essa chave para \`xhigh\`. Daqui em diante, guardo uma cópia inteira antes de cada teste.`;
  const text = ['**Preciso de três respostas suas:**', longo, '2. **Ultracode no Sonnet:** quer escondê-la mesmo assim?', '3. **A 0.2.7** está pronta. Posso fazer o commit?'].join('\n');
  const r = findQuestions(text);
  assert.ok(longo.length > 400);
  assert.deepEqual(r.questions.map((q) => q.n), [1, 2, 3]);
});

// 29/09: a sessão que parou por um erro da API vira um cartão com o motivo
const apiError = (id, text, extra = {}) => ({ type: 'assistant', timestamp: T, isApiErrorMessage: true, error: 'server_error', uuid: `u-${id}`, message: { id, model: '<synthetic>', content: [{ type: 'text', text }] }, ...extra });

test('erro da API no fim da conversa, com a sessão parada, é pendência de resposta com o erro', () => {
  const e = [user('faça x'), asst('m1', [{ type: 'text', text: 'Começando.' }]), apiError('e1', 'API Error: 529 Overloaded.', { apiErrorStatus: 529 })];
  const p = detectPending(e, 'idle');
  assert.equal(p.kind, 'reply');
  assert.equal(p.key, 'err:e1');
  assert.deepEqual(p.error, { code: 'server_error', status: 529, text: 'API Error: 529 Overloaded.' });
  assert.deepEqual(p.questions, []);
  // trabalhando (o Claude Code tentando de novo), não
  assert.equal(detectPending(e, 'busy'), null);
  // responder é digitar no prompt, como qualquer resposta de texto
  assert.deepEqual(answerSteps(p, { text: 'Continue de onde parou.' }), [{ text: 'Continue de onde parou.' }, { wait: 250 }, { key: 'enter' }]);
});

test('erro da API velho não volta: a pessoa, um comando ou a retomada falou depois', () => {
  const err = apiError('e1', 'Prompt is too long', { error: 'invalid_request', apiErrorStatus: 400 });
  assert.equal(detectPending([user('oi'), err, user('continue')], 'idle'), null);
  // o /compact fica gravado como comando: não é a pessoa falando, mas o erro passou
  assert.equal(detectPending([user('oi'), err, user('<command-name>/compact</command-name>')], 'idle'), null);
  assert.equal(detectPending([user('oi'), err, user('seguindo', { isCompactSummary: true })], 'idle'), null);
});

test('copiar o que o agente disse: o texto da última resposta com texto, inteiro', () => {
  const e = [
    user('faça x'),
    asst('m1', [{ type: 'text', text: 'Resposta velha.' }]),
    user('e agora?'),
    asst('m2', [{ type: 'thinking' }]),
    asst('m2', [{ type: 'text', text: 'Primeiro parágrafo.' }]),
    asst('m2', [{ type: 'text', text: 'Segundo parágrafo.' }]),
    // a resposta que terminou só numa ferramenta, e o erro da API, não contam
    asst('m3', [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }]),
    apiError('e9', 'API Error: No response from API'),
  ];
  assert.equal(lastAssistantText(e), 'Primeiro parágrafo.\n\nSegundo parágrafo.');
  assert.equal(lastAssistantText([user('oi')]), null);
});
