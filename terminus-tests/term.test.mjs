// Terminus: o terminal da sessão (term.js) contra um núcleo de mentira: achar a aba, ler a tela e
// transformar os passos do Electron em chamadas ao `tm keys`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTerm, plan, textKeys, keyName } from '../defaults/mods/terminus/term.js';

test('um texto vira teclas: espaço por nome, maiúscula com shift, acento e sinal como são', () => {
  assert.deepEqual(textKeys('Olá, é?'), ['shift+o', 'l', 'á', ',', 'space', 'é', '?']);
  assert.deepEqual(textKeys('1) Sim · 2) a)'), ['1', ')', 'space', 'shift+s', 'i', 'm', 'space', '·', 'space', '2', ')', 'space', 'a', ')']);
  assert.deepEqual(textKeys('a\nb'), ['a', 'b']);
  assert.equal(keyName('ctrl-s'), 'ctrl+s');
  assert.equal(keyName('shifttab'), 'shift+tab');
  assert.equal(keyName('enter'), 'enter');
});

test('os passos juntam as teclas seguidas, e cada espera separa', () => {
  assert.deepEqual(plan([{ text: '2', wait: 700 }, { text: 'ok' , wait: 300 }, { key: 'enter', wait: 900 }]), [
    { keys: ['2'] },
    { wait: 700 },
    { keys: ['o', 'k'] },
    { wait: 300 },
    { keys: ['enter'] },
    { wait: 900 },
  ]);
  // a resposta de fim de turno: o texto, uma pausa, Enter
  assert.deepEqual(plan([{ text: 'sim' }, { wait: 250 }, { key: 'enter' }]), [{ keys: ['s', 'i', 'm'] }, { wait: 250 }, { keys: ['enter'] }]);
  // devolver o rascunho: apagar e redigitar sem esperas no meio
  assert.deepEqual(plan([{ key: 'right' }, { key: 'backspace' }, { key: 'ctrl-s' }]), [{ keys: ['right', 'backspace', 'ctrl+s'] }]);
});

function fakeHost(terms, { view = null, read = null } = {}) {
  const calls = [];
  return {
    calls,
    host: {
      terminals: () => terms,
      rows: (address) => (view ? view[address] ?? null : null),
      tm: async (args) => {
        calls.push(args);
        if (args[0] === 'read') return read ? { code: 0, stdout: JSON.stringify({ text: read, complete: true }), stderr: '' } : { code: 1, stdout: '', stderr: 'no' };
        if (args[0] === 'keys') return args.includes('ç?') ? { code: 2, stdout: '', stderr: 'error: unknown key "ç?"' } : { code: 0, stdout: '{}', stderr: '' };
        return { code: 1, stdout: '', stderr: '' };
      },
    },
  };
}

test('a aba da sessão: pelo pid do terminal, pelo programa da frente ou, na falta, pela pasta', () => {
  const terms = [
    { address: 't1', state: 'live', pid: 100, foreground: { pid: 100, cwd: 'C:\\a' }, program: { key: 'shell' } },
    { address: 't2', state: 'live', pid: 200, foreground: { pid: 4321, cwd: 'C:\\proj' }, program: { key: 'claude' } },
    { address: 't3', state: 'finished', pid: 555, program: { key: 'claude' } },
    { address: 'pc/t4', state: 'live', pid: 777, program: { key: 'claude' } },
    { address: 't5', state: 'live', pid: 300, foreground: { pid: 300, cwd: '/home/x/site' }, program: { key: 'claude' } },
  ];
  const term = createTerm(fakeHost(terms).host);
  assert.equal(term.terminalOf({ pid: 100 }), 't1');
  assert.equal(term.terminalOf({ pid: 4321 }), 't2', 'claude aberto num shell: o programa da frente');
  assert.equal(term.terminalOf({ pid: 555 }), null, 'terminal que acabou não conta');
  assert.equal(term.terminalOf({ pid: 777 }), null, 'terminal de outra máquina não é desta sessão');
  assert.equal(term.terminalOf({ pid: 9, cwd: '/home/x/site/' }), 't5', 'na falta do pid, o único claude na pasta');
  assert.equal(term.terminalOf({ pid: 9, cwd: '/outra' }), null);
});

test('a tela vem da aba à vista; sem ela, do núcleo', async () => {
  const terms = [{ address: 't1', state: 'live', pid: 1, rows: 3 }, { address: 't2', state: 'live', pid: 2, rows: 3 }];
  const { host, calls } = fakeHost(terms, { view: { t1: ['a', '❯ 1. Sim', ''] }, read: 'linha um   \n❯ 2. Não' });
  const term = createTerm(host);
  assert.deepEqual(await term.screen('t1'), ['a', '❯ 1. Sim', '']);
  assert.equal(calls.length, 0, 'a aba à vista não chama o núcleo');
  assert.deepEqual(await term.screen('t2'), ['linha um', '❯ 2. Não']);
  assert.deepEqual(calls[0], ['read', 't2', '--json']);
  assert.equal(await term.screen('t9'), null);
});

test('digitar: as teclas vão ao núcleo depois de --, e o erro dele volta para o cartão', async () => {
  const { host, calls } = fakeHost([{ address: 't1', state: 'live', pid: 1 }]);
  const term = createTerm(host);
  const waits = [];
  const sleep = async (ms) => waits.push(ms);
  assert.deepEqual(await term.type('t1', [{ text: '3', wait: 900 }, { text: 'Ok', wait: 300 }, { key: 'enter' }], sleep), { ok: true });
  assert.deepEqual(calls, [
    ['keys', 't1', '--', '3'],
    ['keys', 't1', '--', 'shift+o', 'k'],
    ['keys', 't1', '--', 'enter'],
  ]);
  assert.deepEqual(waits, [900, 300]);
  const bad = await term.type('t1', [{ key: 'ç?' }], sleep);
  assert.match(bad.error, /não consegui digitar no terminal: error: unknown key/);
});
