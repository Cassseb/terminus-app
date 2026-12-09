// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/answer.test.mjs), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { answerPending, DRAFT_ERROR } from '../../defaults/mods/terminus/lib/answer.js';
import { runAction, keepDraft, retypableDraft, promptBox } from '../../defaults/mods/terminus/lib/actions.js';

// A tela do Claude Code parado no fim do turno (sonda de 24/09), com o que
// está escrito na caixa do prompt.
const SEP = '─'.repeat(120);
const FOOT = ['   Tech · work · Sonnet 5 xhigh ∴  ·  ctx 0/1.0M —%  ·  14:15', '  ⏵⏵ auto mode on (shift+tab to cycle)'];
const EMPTY = 'Try "refactor <filepath>"';
const screen = (rows, stashed = false) => ['● Pode subir?', SEP, ...rows.map((r, i) => (i ? `  ${r}` : `❯ ${r}`)), SEP, FOOT[0] + (stashed ? '    › stashed' : ''), FOOT[1]];

const REPLY = { kind: 'reply', key: 'r-1', questions: [{ question: 'Pode subir?' }] };

/**
 * Um terminal de mentira com cursor: texto entra no cursor, as setas andam,
 * backspace apaga antes do cursor, Enter manda a caixa. `dialogAfterSend`
 * simula uma pergunta que toma o lugar da caixa logo depois de enviar.
 */
function fakeTerminal(initial = '', { cursor = null, rows = null, dialogAfterSend = false, noStash = false } = {}) {
  let text = initial;
  let stash = null;
  let stashRows = null;
  let pos = cursor ?? [...text].length;
  let dialog = false;
  const sent = [];
  const lost = [];
  const chars = () => [...text];
  const io = {
    readScreen: async () => (dialog ? ['● Bash(ls)', SEP, ' Do you want to proceed?', ' ❯ 1. Yes', '   2. No'] : screen(rows ?? [text || EMPTY], stash != null)),
    type: async (steps) => {
      for (const s of steps) {
        const c = chars();
        if (typeof s.text === 'string') {
          const add = [...s.text];
          text = [...c.slice(0, pos), ...add, ...c.slice(pos)].join('');
          pos += add.length;
        } else if (s.key === 'right') pos = Math.min(c.length, pos + 1);
        else if (s.key === 'left') pos = Math.max(0, pos - 1);
        else if (s.key === 'backspace') {
          if (pos > 0) {
            text = [...c.slice(0, pos - 1), ...c.slice(pos)].join('');
            pos -= 1;
          }
        } else if (s.key === 'ctrl-s' && !noStash) {
          // como o Claude Code: com texto, guarda; com a caixa vazia, devolve
          if (text || rows) {
            stash = text;
            stashRows = rows;
            text = '';
            rows = null;
            pos = 0;
          } else if (stash != null) {
            text = stash;
            rows = stashRows;
            stash = null;
            pos = [...text].length;
          }
        } else if (s.key === 'enter') {
          sent.push(text);
          text = '';
          pos = 0;
          if (dialogAfterSend) dialog = true;
          // e depois do envio devolve o que estava guardado
          else if (stash != null) {
            text = stash;
            rows = stashRows;
            stash = null;
            pos = [...text].length;
          }
        }
      }
      return { ok: true };
    },
    sleep: async () => {},
    draftLost: (t) => lost.push(t),
  };
  return { io, sent, lost, box: () => (rows ? rows.join('\n') : text), stashed: () => stash };
}

// O io da resposta: a tela crua vai em readLines; readScreen é a tela já lida como pendência.
const answerIo = (t) => ({ ...t.io, readLines: t.io.readScreen, readScreen: async () => ({ ok: true, pending: null }), readTranscript: () => (t.sent.length ? null : REPLY) });

test('resposta de fim de turno com a caixa vazia: vai e é enviada', async () => {
  const t = fakeTerminal('');
  const r = await answerPending({ pending: REPLY, answer: { key: 'r-1', text: 'Sim, pode' }, io: answerIo(t), confirmMs: 50 });
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(t.sent, ['Sim, pode']);
});

test('com um rascunho seu (cursor no meio): a resposta vai SOZINHA e o rascunho volta igual, sem enviar', async () => {
  const t = fakeTerminal('estou escrevendo uma coisa é', { cursor: 5 });
  const r = await answerPending({ pending: REPLY, answer: { key: 'r-1', text: 'Sim, pode' }, io: answerIo(t), confirmMs: 50 });
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(t.sent, ['Sim, pode'], 'só a resposta foi enviada');
  assert.equal(t.box(), 'estou escrevendo uma coisa é', 'o rascunho voltou para a caixa');
  assert.deepEqual(t.lost, []);
});

test('rascunho de várias linhas (ou com algo colado): o stash do Claude Code guarda e devolve inteiro', async () => {
  const t = fakeTerminal('linha um', { rows: ['linha um', 'linha dois'] });
  const r = await answerPending({ pending: REPLY, answer: { key: 'r-1', text: 'Sim' }, io: answerIo(t), confirmMs: 50 });
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(t.sent, ['Sim']);
  assert.equal(t.box(), 'linha um\nlinha dois');
});

test('Claude Code sem o stash: uma linha se apaga e redigita; várias linhas não se toca', async () => {
  const a = fakeTerminal('uma linha só', { noStash: true, cursor: 3 });
  assert.deepEqual(await answerPending({ pending: REPLY, answer: { key: 'r-1', text: 'Sim' }, io: answerIo(a), confirmMs: 50 }), { ok: true });
  assert.deepEqual(a.sent, ['Sim']);
  assert.equal(a.box(), 'uma linha só');
  const b = fakeTerminal('linha um', { rows: ['linha um', 'linha dois'], noStash: true });
  const r = await answerPending({ pending: REPLY, answer: { key: 'r-1', text: 'Sim' }, io: answerIo(b), confirmMs: 50 });
  assert.equal(r.error, DRAFT_ERROR);
  assert.deepEqual(b.sent, []);
});

test('rascunho com imagem colada: não dá para redigitar — não mexe', async () => {
  assert.equal(retypableDraft(promptBox(screen(['olha isto [Image #1] e isto']))), null);
  assert.equal(retypableDraft(promptBox(screen(['[Pasted text #1 +40 lines] resume']))), null);
  assert.equal(retypableDraft(promptBox(screen(['só texto, com acento é']))), 'só texto, com acento é');
});

test('gatilho que manda mensagem com rascunho: manda e devolve o rascunho', async () => {
  const t = fakeTerminal('meu rascunho');
  const r = await runAction({ action: { kind: 'text', text: 'Salve o que aprendeu no MEMORIA.md' }, io: t.io });
  assert.equal(r.ok, true);
  assert.equal(r.draft, 'restored');
  assert.deepEqual(t.sent, ['Salve o que aprendeu no MEMORIA.md']);
  assert.equal(t.box(), 'meu rascunho');
});

test('se a caixa não volta (uma pergunta abriu logo depois): o rascunho fica no stash e vai também para a área de transferência', async () => {
  const t = fakeTerminal('meu rascunho', { dialogAfterSend: true });
  const r = await runAction({ action: { kind: 'text', text: 'rode ls' }, io: t.io });
  assert.equal(r.ok, true);
  assert.notEqual(r.draft, 'restored');
  assert.deepEqual(t.lost, ['meu rascunho']);
});

test('a ação que não chega a enviar nada: o Ctrl+S na caixa vazia devolve o rascunho', async () => {
  const t = fakeTerminal('meu rascunho');
  const r = await keepDraft(t.io, async () => ({ retry: true, reason: 'qualquer' }));
  assert.equal(r.draft, 'restored');
  assert.equal(t.box(), 'meu rascunho');
  assert.equal(t.stashed(), null);
});

test('sem rascunho, nada muda no caminho da ação', async () => {
  const t = fakeTerminal('');
  const r = await keepDraft(t.io, async () => ({ ok: true, x: 1 }));
  assert.deepEqual(r, { ok: true, x: 1 });
});

test('sem como ler a tela (Mac pela extensão do VS Code): a resposta digita como antes', async () => {
  const t = fakeTerminal('');
  const io = { ...answerIo(t), readLines: null };
  const r = await answerPending({ pending: REPLY, answer: { key: 'r-1', text: 'Sim' }, io, confirmMs: 50 });
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(t.sent, ['Sim']);
});

test('sequência de perguntas: voltar e seguir mandam ← e → ao terminal, sem responder nada (25/09)', async () => {
  const typed = [];
  let key = 's-q2';
  const io = {
    readScreen: async () => ({ ok: true, pending: { kind: 'question', source: 'screen', key } }),
    type: async (steps) => {
      typed.push(...steps.map((s) => s.key ?? s.text));
      key = 's-q1';
      return { ok: true };
    },
    readTranscript: () => null,
    sleep: async () => {},
  };
  const pending = { kind: 'question', source: 'screen', key: 's-q2', options: [{ label: 'Maçã' }], tabs: [] };
  assert.deepEqual(await answerPending({ pending, answer: { key: 's-q2', nav: -1 }, io }), { ok: true });
  assert.deepEqual(typed, ['left']);
  // da revisão, voltar duas etapas
  typed.length = 0;
  key = 's-rev';
  const review = { kind: 'review', source: 'screen', key: 's-rev', answers: [], options: [] };
  assert.deepEqual(await answerPending({ pending: review, answer: { key: 's-rev', nav: -2 }, io }), { ok: true });
  assert.deepEqual(typed, ['left', 'left']);
  // numa pergunta solta (sem sequência) não há para onde ir
  const r = await answerPending({ pending: { kind: 'reply', key: 'm-1' }, answer: { key: 'm-1', nav: 1 }, io });
  assert.match(r.error, /não há outras perguntas/);
});
