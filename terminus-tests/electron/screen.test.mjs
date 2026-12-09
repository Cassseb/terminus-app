// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/screen.test.mjs), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { apiRetry, parseScreen, screenAnswerSteps } from '../../defaults/mods/terminus/lib/screen.js';

const SEP = '─'.repeat(60);

// Mesma forma da tela real de 24/09 (uma pergunta, com contexto e mensagens
// de outra sessão acima), com o texto trocado.
const UMA = [
  '  ⎿  Allowed by auto mode classifier',
  '● Os cartões ficam com 68 px de altura e nada sai da tela. Vejo as',
  '  fotos.',
  '  Read 2 files (ctrl+o to expand)',
  '● O protótipo confirma o layout, mas identifiquei dois ajustes. Como o design é decisão sua, vou perguntar antes de',
  '  escrever o diff.',
  '› Message from @outra-sessao: Apliquei a C1 e vou fazer o build. (ctrl+o to',
  'expand)',
  SEP,
  ' ☐ Cartão',
  '│ O cartão compacto das tabelas no celular — aprovo esse desenho?',
  '❯ 1. Aprovado assim (Recomendado)',
  '     2 linhas: quem + valor em cima; situação embaixo.',
  '  2. Aprovado, mas com 3 linhas',
  '     Uma linha a mais de contexto.',
  '  3. Quero ver outra opção',
  '     Paro o cartão e mostro alternativas.',
  '  4. Type something.',
  SEP,
  '  5. Chat about this',
  'Enter to select · ↑/↓ to navigate · Esc to cancel',
];

const DUAS = [
  '❯ Use a ferramenta AskUserQuestion com DUAS perguntas',
  SEP,
  '←  ☒ Cor  ☐ Fruta  ✔ Submit  →',
  'Qual fruta você prefere?',
  '❯ 1. Maçã',
  '     Uma fruta vermelha e doce',
  '  2. Banana',
  '     Uma fruta amarela e cremosa',
  '  3. Type something.',
  SEP,
  '  4. Chat about this',
  'Enter to select · Tab/Arrow keys to navigate · Esc to cancel',
];

const REVISAO = [
  '←  ☒ Cor  ☒ Fruta  ✔ Submit  →',
  'Review your answers',
  ' ● Qual cor você prefere?',
  '   → Azul',
  ' ● Qual fruta você prefere?',
  '   → Banana',
  'Ready to submit your answers?',
  '❯ 1. Submit answers',
  '  2. Cancel',
];

const PERMISSAO = [
  '❯ Use a ferramenta Write para criar o arquivo teste-perm.txt',
  '● Write(teste-perm.txt)',
  SEP,
  ' Create file',
  ' teste-perm.txt',
  '╌'.repeat(60),
  '  1 oi',
  '╌'.repeat(60),
  ' Do you want to create teste-perm.txt?',
  ' ❯ 1. Yes',
  '   2. Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session',
  '      (shift+tab)',
  '   3. No',
  ' Esc to cancel · Tab to amend',
];

test('pergunta de opções: texto, opções com descrição, Type something e o contexto', () => {
  const p = parseScreen(UMA);
  assert.equal(p.kind, 'question');
  assert.equal(p.question, 'O cartão compacto das tabelas no celular — aprovo esse desenho?');
  assert.deepEqual(p.options.map((o) => o.label), ['Aprovado assim (Recomendado)', 'Aprovado, mas com 3 linhas', 'Quero ver outra opção']);
  assert.equal(p.options[0].description, '2 linhas: quem + valor em cima; situação embaixo.');
  assert.equal(p.customIndex, 4);
  assert.deepEqual(p.tabs, [{ label: 'Cartão', done: false, submit: false }]);
  assert.equal(p.context, 'O protótipo confirma o layout, mas identifiquei dois ajustes. Como o design é decisão sua, vou perguntar antes de escrever o diff.');
});

test('várias perguntas: a tela mostra a atual; as abas dizem onde está', () => {
  const p = parseScreen(DUAS);
  assert.equal(p.question, 'Qual fruta você prefere?');
  assert.deepEqual(p.tabs.map((t) => [t.label, t.done, t.submit]), [['Cor', true, false], ['Fruta', false, false], ['Submit', false, true]]);
  assert.equal(p.customIndex, 3);
  assert.notEqual(p.key, parseScreen(UMA).key);
});

test('revisão: as respostas dadas e Submit/Cancel', () => {
  const p = parseScreen(REVISAO);
  assert.equal(p.kind, 'review');
  assert.deepEqual(p.answers, [{ question: 'Qual cor você prefere?', answer: 'Azul' }, { question: 'Qual fruta você prefere?', answer: 'Banana' }]);
  assert.deepEqual(p.options.map((o) => o.label), ['Submit answers', 'Cancel']);
});

test('permissão: o pedido, a ferramenta e as opções', () => {
  const p = parseScreen(PERMISSAO);
  assert.equal(p.kind, 'permission');
  assert.equal(p.title, 'Do you want to create teste-perm.txt?');
  assert.equal(p.tool, 'Write');
  assert.equal(p.detail, 'teste-perm.txt');
  assert.deepEqual(p.options.map((o) => o.label), ['Yes', 'Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session', 'No']);
});

test('tela sem pergunta não é pendência', () => {
  assert.equal(parseScreen(['● Pronto.', SEP, '❯ ', SEP, '  Samuel · work · Haiku 4.5']), null);
  assert.equal(parseScreen([]), null);
});

test('teclas: número da opção; resposta própria pelo Type something', () => {
  const p = parseScreen(UMA);
  assert.deepEqual(screenAnswerSteps(p, { option: 2 }), [{ text: '3', wait: 900 }]);
  assert.deepEqual(screenAnswerSteps(p, { text: 'Quero 2 linhas\ncom e-mail' }), [{ text: '4', wait: 700 }, { text: 'Quero 2 linhas com e-mail', wait: 300 }, { key: 'enter', wait: 900 }]);
  assert.equal(screenAnswerSteps(parseScreen(PERMISSAO), { text: 'x' }), null);
  assert.deepEqual(screenAnswerSteps(parseScreen(PERMISSAO), { option: 0 }), [{ text: '1', wait: 900 }]);
});

// Telas reais de 24/09 (pseudoterminal, Claude Code 2.1.281)
const MULTI = [
  SEP,
  '←  ☒ Frutas  ✔ Submit  →',
  'Quais frutas você gosta?',
  '❯ 1. [✔] Maçã',
  '         Fruta vermelha ou verde, doce e crocante',
  '  2. [ ] Banana',
  '         Fruta amarela, macia e rica em potássio',
  '  3. [✔] Uva',
  '         Pequena fruta roxa ou verde, suculenta',
  '  4. [ ] Type something',
  '     Submit',
  SEP,
  '  5. Chat about this',
  'Enter to select · ↑/↓ to navigate · Esc to cancel',
];
const BASH = [
  '● Bash(echo znotch > eco-teste.txt)',
  '  ⎿  Waiting…',
  SEP,
  ' Bash command',
  '   echo znotch > eco-teste.txt',
  '   Executar comando echo para criar arquivo',
  ' Do you want to proceed?',
  ' ❯ 1. Yes',
  '   2. Yes, and always allow access to C:\work from this project',
  '   3. No',
  ' Esc to cancel · Tab to amend',
];
const PLANO = [
  '● Updated plan',
  '  ⎿  /plan to preview',
  SEP,
  ' Ready to code?',
  " Here is Claude's plan:",
  '╌'.repeat(60),
  ' Plano: Criar arquivo plano-teste.txt',
  ' Passo único',
  ' - Criar o arquivo plano-teste.txt com o conteúdo oi.',
  '╌'.repeat(60),
  SEP,
  ' Claude has written up a plan and is ready to execute. Would you like to proceed?',
  ' ❯ 1. Yes, auto-accept edits',
  '   2. Yes, manually approve edits',
  '   3. Tell Claude what to change',
  '      shift+tab to approve with this feedback',
  ' ctrl+g to edit in Notepad · ~\.claude\plans\plano.md',
];
const FETCH = [
  '● Fetch(https://example.com)',
  SEP,
  ' Fetch',
  '   url: https://example.com/',
  '   prompt: Retorne apenas o título da página HTML',
  '   Claude wants to fetch content from example.com',
  ' Do you want to allow Claude to fetch this content?',
  ' ❯ 1. Yes',
  "   2. Yes, and don't ask again for example.com",
  '   3. No, and tell Claude what to do differently (esc)',
];

test('múltipla escolha: marcadas, cursor e a linha Submit', () => {
  const p = parseScreen(MULTI);
  assert.equal(p.multiSelect, true);
  assert.deepEqual(p.options.map((o) => [o.label, o.checked]), [['Maçã', true], ['Banana', false], ['Uva', true]]);
  assert.equal(p.customIndex, 4);
  assert.equal(p.cursor, 0);
  assert.equal(p.submitAt, 4);
});

test('múltipla escolha: só alterna o que difere, desce até Submit e dá Enter', () => {
  const p = parseScreen(MULTI);
  // quero Banana e Uva: desmarca Maçã (1), marca Banana (2); Uva já está
  assert.deepEqual(screenAnswerSteps(p, { options: [1, 2] }), [
    { text: '1', wait: 500 },
    { text: '2', wait: 500 },
    { key: 'down', wait: 200 },
    { key: 'down', wait: 200 },
    { key: 'down', wait: 200 },
    { key: 'down', wait: 200 },
    { key: 'enter', wait: 900 },
  ]);
  assert.equal(screenAnswerSteps(p, { options: [] }), null);
});

test('Bash: o comando e as opções, sem precisar de rodapé', () => {
  const p = parseScreen(BASH);
  assert.equal(p.kind, 'permission');
  assert.equal(p.title, 'Do you want to proceed?');
  assert.equal(p.tool, 'Bash');
  assert.equal(p.detail, 'echo znotch > eco-teste.txt');
  assert.equal(p.options.length, 3);
});

test('busca web sem rodapé; "tell Claude" pede texto', () => {
  const p = parseScreen(FETCH);
  assert.equal(p.kind, 'permission');
  assert.equal(p.tool, 'Fetch');
  assert.equal(p.options[2].wantsText, true);
  assert.deepEqual(screenAnswerSteps(p, { option: 2, text: 'Use a outra fonte' }), [{ text: '3', wait: 900 }, { text: 'Use a outra fonte', wait: 300 }, { key: 'enter', wait: 900 }]);
  assert.equal(screenAnswerSteps(p, { option: 2 }), null);
  assert.deepEqual(screenAnswerSteps(p, { option: 0 }), [{ text: '1', wait: 900 }]);
});

test('plano: o texto do plano e as três escolhas', () => {
  const p = parseScreen(PLANO);
  assert.equal(p.kind, 'plan');
  assert.equal(p.plan, 'Plano: Criar arquivo plano-teste.txt\nPasso único\n- Criar o arquivo plano-teste.txt com o conteúdo oi.');
  assert.deepEqual(p.options.map((o) => [o.label, o.wantsText]), [['Yes, auto-accept edits', false], ['Yes, manually approve edits', false], ['Tell Claude what to change', true]]);
});

test('o modo sai do rodapé do prompt', async () => {
  const { screenMode } = await import('../../defaults/mods/terminus/lib/screen.js');
  const foot = (l) => ['● feito', '─'.repeat(40), '❯', '─'.repeat(40), '   Tech · projects · Opus 5.5 xhigh', l, '', ''];
  assert.equal(screenMode(foot('  ⏵⏵ auto mode on (shift+tab to cycle) · ← 3 agents')), 'auto');
  assert.equal(screenMode(foot('  ⏸ plan mode on (shift+tab to cycle)')), 'plan');
  assert.equal(screenMode(foot('  ⏵⏵ accept edits on (shift+tab to cycle)')), 'acceptEdits');
  assert.equal(screenMode(foot('  ⏸ manual mode on (shift+tab to cycle)')), 'default');
  assert.equal(screenMode(foot('  ⏵⏵ bypass permissions on (shift+tab to cycle)')), 'bypassPermissions');
  // sem rodapé (uma pergunta na tela), ou o texto no meio da conversa: nada
  assert.equal(screenMode(['● o rodapé diz ⏸ plan mode on', 'a', 'b', 'c', 'd', 'Enter to select · ↑/↓ to navigate']), null);
});

// A tela real (Claude Code 2.1.282, 25/09) depois de responder a 1ª de duas e
// voltar com ←: a escolhida vem marcada com "✔" depois do rótulo.
const VOLTOU = [
  '❯ Use a ferramenta AskUserQuestion UMA vez, com DUAS perguntas',
  SEP,
  '←  ☒ Cor  ☐ Fruta  ✔ Submit  →',
  'Qual cor você prefere?',
  '❯ 1. Azul',
  '     A cor do céu e do oceano',
  '  2. Verde ✔',
  '     A cor da natureza e das plantas',
  '  3. Vermelho',
  '     A cor do fogo e da paixão',
  '  4. Type something.',
  SEP,
  '  5. Chat about this',
  'Enter to select · Tab/Arrow keys to navigate · Esc to cancel',
];

test('voltando a uma pergunta respondida: a escolhida é reconhecida, sem o ✔ no rótulo', () => {
  const p = parseScreen(VOLTOU);
  assert.equal(p.kind, 'question');
  assert.equal(p.question, 'Qual cor você prefere?');
  assert.equal(p.chosen, 1);
  assert.deepEqual(p.options.map((o) => o.label), ['Azul', 'Verde', 'Vermelho']);
  assert.deepEqual(p.tabs.map((t) => [t.label, t.done]), [['Cor', true], ['Fruta', false], ['Submit', false]]);
  // pergunta nova, sem resposta: nada escolhido
  assert.equal(parseScreen(DUAS).chosen, null);
});

test('o Claude Code tentando de novo por erro da API: a tentativa e o código, da linha da tela', () => {
  const r = apiRetry(['⏺ Lendo os arquivos…', '  ⎿  API Error (529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}) · Retrying in 7 seconds… (attempt 4/10)', '', '✻ Thinking…']);
  assert.deepEqual({ attempt: r?.attempt, of: r?.of, status: r?.status }, { attempt: 4, of: 10, status: 529 });
  assert.match(r?.text ?? '', /^API Error \(529/);
  assert.equal(apiRetry(['  ⎿  API Error: Request timed out · Retrying in 2 seconds… (attempt 1/10)'])?.attempt, 1);
  // sem a linha, ou uma frase qualquer com "retrying", nada
  assert.equal(apiRetry(['⏺ Tudo certo.', '> ']), null);
  assert.equal(apiRetry(['o script diz: Retrying in 5 seconds']), null);
});
