// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/actions.test.mjs), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { promptBox, boxIsEmpty, parseModelPicker, confirmOption, runAction, oneLine, needsIdle, ghostSuggestion } from '../../defaults/mods/terminus/lib/actions.js';

// Telas de verdade do Claude Code 2.1.281 (sondas de 24/09).
const SEP = '─'.repeat(120);
const FOOT = ['   Tech · work · Sonnet 5 xhigh ∴  ·  ctx 0/1.0M —%  ·  14:15                                        ◉ xhigh · /effort', '  ⏵⏵ auto mode on (shift+tab to cycle) · ← 3 agents'];
const idle = (input) => ['  ▝▝ ▝▝    ~\\work', SEP, `❯ ${input}`, SEP, ...FOOT];

const PICKER = [
  '❯ /model',
  SEP,
  '  Select model',
  '  Switch between Claude models. Your pick becomes the default for new sessions. For other/previous model names,',
  '  specify with --model.',
  '    1. Default (recommended)  Opus 5.5 with 1M context · Best for everyday, complex tasks',
  '    2. Opus (1M context)      Opus 5.5 with 1M context · Best for everyday, complex tasks',
  '    3. Fable                  Fable 5.1 · Most capable for your hardest and longest-running tasks',
  '  ❯ 4. Sonnet ✔               Sonnet 5 · Efficient for routine tasks',
  '    5. Haiku                  Haiku 4.5 · Fastest for quick answers',
  '  ◉ xHigh effort ←/→ to adjust',
  '  Enter to set as default · s to use this session only · Esc to cancel',
];

const CONFIRM = [
  '❯ /model',
  SEP,
  '  Switch model?',
  '  Your next response will be slower and use more tokens',
  '  This conversation is cached for the current model. Switching to Sonnet 5 means the full history gets re-read on your',
  '  next message.',
  '  ❯ 1. Yes, switch to Sonnet 5',
  '    2. No, go back',
];

test('a caixa do prompt: vazia, com rascunho, com a fila, e ausente', () => {
  const empty = promptBox(idle('Try "edit <filepath> to..."'));
  assert.equal(empty.text, 'Try "edit <filepath> to..."');
  assert.equal(empty.footer, true);
  assert.equal(boxIsEmpty(empty), true);
  assert.equal(boxIsEmpty(promptBox(idle(''))), true);
  assert.equal(boxIsEmpty(promptBox(idle('Press up to edit queued messages'))), true);
  const draft = promptBox(idle('abc'));
  assert.equal(draft.text, 'abc');
  assert.equal(boxIsEmpty(draft), false);
  // a borda de cima com o nome da sessão
  const named = ['● feito', '─'.repeat(100) + ' Orion líder ─', '❯', SEP, ...FOOT];
  assert.equal(promptBox(named).text, '');
  // o seletor, a confirmação e uma pergunta tomam o lugar da caixa
  assert.equal(promptBox(PICKER), null);
  assert.equal(promptBox(CONFIRM), null);
  assert.equal(promptBox(['   120 cento e vinte', '╌'.repeat(80), ' Do you want to create numeros.txt?', ' ❯ 1. Yes', '   3. No', ' Esc to cancel · Tab to amend']), null);
  // lista de sugestões aberta: a caixa está lá, o rodapé não
  const suggest = ['● feito', SEP, '❯ ola @orio', SEP, '  @"Orion líder"     message session · on this machine', '  @orion02           message session · on this machine'];
  assert.equal(promptBox(suggest).text, 'ola @orio');
  assert.equal(promptBox(suggest).footer, false);
});

test('a caixa no alto de uma janela de 40 linhas (a leitura de verdade traz as linhas em branco)', () => {
  // o que o ajudante devolveu na prova de 24/09: sessão nova, 30 linhas vazias embaixo
  const real = [
    ' ▐▛███▛█   Claude Code v2.1.281',
    '▝▜██████▀  Sonnet 5 with xhigh effort · Claude Team',
    '  ▝▝ ▝▝    ~\\work',
    '─'.repeat(109) + ' zn-acoes ─',
    '❯ Try "refactor <filepath>"',
    SEP,
    '   Tech · work · Sonnet 5 xhigh ∴  ·  ctx 0/1.0M —%',
    '  ⏵⏵ auto mode on (shift+tab to cycle) · ← 3 agents',
    ...Array(30).fill(''),
  ];
  const box = promptBox(real);
  assert.equal(box.text, 'Try "refactor <filepath>"');
  assert.equal(box.footer, true);
  assert.equal(boxIsEmpty(box), true);
});

test('com a lista de comandos aberta embaixo (depois do /), a caixa ainda é achada', () => {
  const menu = Array.from({ length: 14 }, (_, i) => `  /cmd${i}           descrição do comando ${i}`);
  const lines = ['● ok', SEP, '❯ /', SEP, ...menu, ...Array(10).fill('')];
  assert.equal(promptBox(lines), null); // antes de digitar: algo aberto, não digita
  assert.equal(promptBox(lines, { menu: true }).text, '/'); // depois da primeira letra: é a lista
});

test('o seletor do /model', () => {
  const p = parseModelPicker(PICKER);
  assert.deepEqual(
    p.rows.map((r) => r.label),
    ['Default (recommended)', 'Opus (1M context)', 'Fable', 'Sonnet', 'Haiku'],
  );
  assert.equal(p.cursor, 3);
  assert.equal(p.current, 3);
  assert.equal(p.effort, 'xhigh');
  const haiku = parseModelPicker([...PICKER.slice(0, 8), '    4. Sonnet                 Sonnet 5 · Efficient', '  ❯ 5. Haiku ✔                Haiku 4.5 · Fastest', '  ○ Effort not supported for Haiku', PICKER.at(-1)]);
  assert.equal(haiku.cursor, 4);
  assert.equal(haiku.effortSupported, false);
  assert.equal(parseModelPicker(idle('')), null);
});

test('a confirmação da troca com o cache quente', () => {
  assert.deepEqual(confirmOption(CONFIRM), { n: 1, label: 'Yes, switch to Sonnet 5' });
  assert.equal(confirmOption(PICKER), null);
});

test('texto numa linha só; o que espera a sessão parar', () => {
  assert.equal(oneLine('a\n\nb   c\r\nd'), 'a b c d');
  assert.equal(needsIdle({ kind: 'text' }), false);
  assert.equal(needsIdle({ kind: 'command' }), true);
  // modelo, esforço e modo trocam na hora, com a sessão trabalhando (25/09)
  assert.equal(needsIdle({ kind: 'model' }), false);
  assert.equal(needsIdle({ kind: 'effort' }), false);
  assert.equal(needsIdle({ kind: 'mode' }), false);
});

// Um terminal de mentira que reage às teclas como o Claude Code: a caixa, o
// seletor do /model (com `s` e a confirmação do cache quente) e o ciclo de
// modos do shift+tab.
const EFFORTS = ['Low', 'Medium', 'High', 'xHigh', 'Max', 'Ultracode'];
const MODES = { default: '⏸ manual mode on', acceptEdits: '⏵⏵ accept edits on', plan: '⏸ plan mode on', auto: '⏵⏵ auto mode on' };
class FakeTerm {
  // ghost: a sugestão cinza que o Claude Code mostra na caixa vazia (nada a
  // apaga; o 1º caractere digitado a substitui); cursor: o terminal diz onde
  // está o cursor (o ajudante do Windows, a ponte do Mac) — sem ele, como na
  // extensão do VS Code
  constructor({ draft = '', mode = 'auto', cycle = ['default', 'acceptEdits', 'plan', 'auto'], model = 3, effort = 3, warm = false, ghost = '', cursor = true } = {}) {
    Object.assign(this, { input: draft, mode, cycle, model, effort, warm, ghost, withCursor: cursor, keys: [], view: 'prompt', cursor: 0, sent: [], saved: null, note: '', stash: null });
    this.models = ['Default (recommended)', 'Opus (1M context)', 'Fable', 'Sonnet', 'Haiku'];
  }
  lines() {
    if (this.view === 'picker') {
      const rows = this.models.map((m, i) => `  ${i === this.cursor ? '❯' : ' '} ${i + 1}. ${m}${i === this.model ? ' ✔' : ''}    detalhe`);
      const eff = this.cursor === 4 ? '  ○ Effort not supported for Haiku' : `  ◉ ${EFFORTS[this.pickEffort]} effort ←/→ to adjust`;
      return ['❯ /model', SEP, '  Select model', ...rows, eff, '  Enter to set as default · s to use this session only · Esc to cancel'];
    }
    if (this.view === 'confirm') return CONFIRM;
    const shown = this.input || this.ghost;
    const out = ['● ok', this.note, SEP, `❯ ${shown}`, SEP, `   Tech · work${this.stash != null ? '    › stashed' : ''}`, `  ${MODES[this.mode]} (shift+tab to cycle)`].filter((l) => l !== '');
    // o cursor no ponto de digitação: no começo da sugestão, no fim do que foi digitado
    if (this.withCursor) out.cursor = { x: 2 + [...this.input].length, y: out.findIndex((l) => l.startsWith('❯ ')) };
    return out;
  }
  pop() {
    if (this.stash != null) {
      this.input = this.stash;
      this.stash = null;
    }
  }
  apply() {
    this.model = this.cursor;
    this.effort = this.pickEffort;
    this.view = 'prompt';
    this.pop();
    this.note = `  ⎿  Set model to ${this.models[this.model]} for this session only`;
  }
  type(steps) {
    for (const s of steps) {
      this.keys.push(s.key ?? s.text);
      if (typeof s.text === 'string') {
        if (this.view === 'prompt') this.input += s.text;
        else if (this.view === 'picker' && s.text === 's') {
          if (this.warm && this.cursor !== this.model) this.view = 'confirm';
          else this.apply();
        } else if (this.view === 'confirm' && s.text === '1') this.apply();
        continue;
      }
      const k = s.key;
      if (this.view === 'prompt') {
        if (k === 'backspace') this.input = this.input.slice(0, -1);
        else if (k === 'ctrl-s') {
          if (this.input) {
            this.stash = this.input;
            this.input = '';
          } else this.pop();
        }
        else if (k === 'shifttab') this.mode = this.cycle[(this.cycle.indexOf(this.mode) + 1) % this.cycle.length];
        else if (k === 'enter') {
          if (this.input === '/model') {
            this.view = 'picker';
            this.cursor = this.model;
            this.pickEffort = this.effort;
          } else this.sent.push(this.input);
          this.input = '';
          this.ghost = '';
          if (this.view === 'prompt') this.pop();
        }
      } else if (this.view === 'picker') {
        if (k === 'down') this.cursor = Math.min(4, this.cursor + 1);
        if (k === 'up') this.cursor = Math.max(0, this.cursor - 1);
        if (k === 'right') this.pickEffort = (this.pickEffort + 1) % 6;
        if (k === 'left') this.pickEffort = (this.pickEffort + 5) % 6;
        if (k === 'enter') this.saved = this.cursor; // o que NÃO pode acontecer: gravar o padrão
        if (k === 'esc') {
          this.view = 'prompt';
          this.pop();
        }
      }
    }
    return { ok: true };
  }
  io() {
    return { readScreen: async () => this.lines(), type: async (steps) => this.type(steps), sleep: async () => {} };
  }
}

test('mensagem: vai com Enter; com um rascunho seu, ele é guardado, a mensagem vai sozinha e ele volta (25/09)', async () => {
  const t = new FakeTerm();
  assert.deepEqual((await runAction({ action: { kind: 'text', text: 'salve o\nprogresso' }, io: t.io() })).ok, true);
  assert.deepEqual(t.sent, ['salve o progresso']);
  const d = new FakeTerm({ draft: 'meu rascunho' });
  const r = await runAction({ action: { kind: 'text', text: 'oi' }, io: d.io() });
  assert.equal(r.ok, true);
  assert.equal(r.draft, 'restored');
  assert.deepEqual(d.sent, ['oi']);
  assert.equal(d.input, 'meu rascunho');
  const dNonClaude = new FakeTerm({ draft: 'meu rascunho' });
  const ioNonClaude = { ...dNonClaude.io(), agent: 'codex' };
  const r2 = await runAction({ action: { kind: 'text', text: 'oi' }, io: ioNonClaude });
  // O agente não-Claude não recebe ctrl-s: o rascunho não é stashed nem apagado
  assert.equal(r2.retry, true);
  assert.equal(dNonClaude.stash, null);
  assert.equal(dNonClaude.input, 'meu rascunho');
});

test('trocar o modelo com um rascunho seu: troca pelo seletor e o rascunho volta', async () => {
  const d = new FakeTerm({ draft: 'pensando aqui' });
  const r = await runAction({ action: { kind: 'model', model: 'haiku' }, io: d.io() });
  assert.equal(r.ok, true);
  assert.equal(r.draft, 'restored');
  assert.equal(d.model, 4);
  assert.equal(d.saved, null, 'nunca Enter no seletor');
  assert.equal(d.input, 'pensando aqui');
});

test('mensagem que termina numa @menção leva um espaço (fecha a lista)', async () => {
  const t = new FakeTerm();
  await runAction({ action: { kind: 'text', text: 'fale com @orion02' }, io: t.io() });
  assert.deepEqual(t.sent, ['fale com @orion02 ']);
});

test('comando: precisa da barra', async () => {
  const t = new FakeTerm();
  assert.equal((await runAction({ action: { kind: 'command', command: '/compact foque no backend' }, io: t.io() })).ok, true);
  assert.deepEqual(t.sent, ['/compact foque no backend']);
  assert.match((await runAction({ action: { kind: 'command', command: 'compact' }, io: t.io() })).error, /começar com \//);
});

test('modelo: pelo seletor com s, nunca Enter (não grava o padrão)', async () => {
  const t = new FakeTerm();
  const r = await runAction({ action: { kind: 'model', model: 'haiku' }, io: t.io() });
  assert.equal(r.ok, true);
  assert.equal(t.model, 4);
  assert.equal(t.saved, null);
  const up = new FakeTerm();
  await runAction({ action: { kind: 'model', model: 'fable', effort: 'max' }, io: up.io() });
  assert.equal(up.model, 2);
  assert.equal(EFFORTS[up.effort], 'Max');
  assert.equal(up.saved, null);
});

test('modelo com o cache quente: confirma a troca', async () => {
  const t = new FakeTerm({ warm: true });
  const r = await runAction({ action: { kind: 'model', model: 'opus' }, io: t.io() });
  assert.equal(r.ok, true);
  assert.equal(r.confirmed, true);
  assert.equal(t.model, 1);
});

test('esforço: as setas pelo caminho mais curto, no modelo da sessão', async () => {
  const t = new FakeTerm({ effort: 3 });
  assert.equal((await runAction({ action: { kind: 'effort', effort: 'low' }, io: t.io() })).ok, true);
  assert.equal(EFFORTS[t.effort], 'Low');
  assert.equal(t.model, 3);
  const h = new FakeTerm({ model: 4 });
  assert.match((await runAction({ action: { kind: 'effort', effort: 'high' }, io: h.io() })).error, /não tem nível de esforço/);
  assert.equal(h.view, 'prompt');
});

test('modo: shift+tab até o rodapé mostrar; o que não existe dá a volta e avisa', async () => {
  const t = new FakeTerm({ mode: 'auto' });
  assert.equal((await runAction({ action: { kind: 'mode', mode: 'plan' }, io: t.io() })).ok, true);
  assert.equal(t.mode, 'plan');
  const h = new FakeTerm({ mode: 'default', cycle: ['default', 'acceptEdits', 'plan'] });
  const r = await runAction({ action: { kind: 'mode', mode: 'auto' }, io: h.io() });
  assert.match(r.error, /não está disponível/);
  assert.equal(h.mode, 'default');
});

test('com uma pergunta aberta, nada é digitado', async () => {
  let typed = 0;
  const io = { readScreen: async () => CONFIRM, type: async () => ((typed += 1), { ok: true }), sleep: async () => {} };
  for (const action of [{ kind: 'text', text: 'oi' }, { kind: 'model', model: 'haiku' }, { kind: 'mode', mode: 'plan' }]) {
    const r = await runAction({ action, io });
    assert.equal(r.retry, true, action.kind);
  }
  assert.equal(typed, 0);
});

test('a sugestão cinza do Claude Code não é rascunho: a resposta vai direto (25/09, "não tem rascunho")', async () => {
  const t = new FakeTerm({ ghost: 'atualize só o texto do PDF' });
  assert.equal(ghostSuggestion(t.lines()), 'atualize só o texto do PDF');
  const r = await runAction({ action: { kind: 'text', text: 'sim' }, io: t.io() });
  assert.equal(r.ok, true);
  assert.deepEqual(t.sent, ['sim']);
  // nada de Ctrl+S nem de apagar: a 1ª letra substituiu a sugestão
  assert.ok(!t.keys.includes('ctrl-s') && !t.keys.includes('backspace'), t.keys.join(','));
});

test('um rascunho de verdade tem o cursor no fim: não é tomado por sugestão', () => {
  const t = new FakeTerm({ draft: 'texto meu' });
  assert.equal(ghostSuggestion(t.lines()), null);
  // caixa vazia e sem cursor para dizer: nada
  assert.equal(ghostSuggestion(new FakeTerm().lines()), null);
  assert.equal(ghostSuggestion(new FakeTerm({ ghost: 'x', cursor: false }).lines()), null);
});

test('sem o cursor (extensão do VS Code): a sugestão que nem o Ctrl+S nem o apagar tiram também não trava a resposta', async () => {
  const t = new FakeTerm({ ghost: 'atualize só o texto do PDF', cursor: false });
  const r = await runAction({ action: { kind: 'text', text: 'sim' }, io: t.io() });
  assert.equal(r.ok, true);
  assert.deepEqual(t.sent, ['sim']);
  assert.equal(r.draft, 'none');
});
