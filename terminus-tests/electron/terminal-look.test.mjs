// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/terminal-look.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupOf, openOrder, terminalLook } from '../../defaults/mods/terminus/lib/terminal-look.js';

const G = { id: 'g_1', name: 'Berger', color: 'violet', leader: 's-lider', members: [{ sessionId: 's-lider' }, { sessionId: 's-api' }] };

test('a aba do terminal: só o nome da sessão, a cor do grupo e o ícone do papel (★ no líder)', () => {
  assert.deepEqual(terminalLook({ name: 'revisão', group: G, sessionId: 's-lider' }), { name: 'revisão', color: 'terminal.ansiMagenta', icon: 'star-full' });
  assert.deepEqual(terminalLook({ name: 'api', group: G, sessionId: 's-api' }), { name: 'api', color: 'terminal.ansiMagenta', icon: 'sparkle' });
  assert.deepEqual(terminalLook({ name: 'console', agent: 'codex', group: G, sessionId: 's-x' }), { name: 'console', color: 'terminal.ansiMagenta', icon: 'code' });
  // fora de grupo: só o nome, sem cor
  assert.deepEqual(terminalLook({ name: '  site  ' }), { name: 'site', color: null, icon: 'sparkle' });
  assert.equal(terminalLook({ name: '' }).name, 'Claude');
});

test('o grupo da sessão e a ordem de abrir: o líder primeiro, depois pelo nome', () => {
  assert.equal(groupOf([G], 's-api').id, 'g_1');
  assert.equal(groupOf([G], 'nada'), null);
  const order = openOrder([{ sessionId: 'b', name: 'zeta' }, { sessionId: 's-lider', name: 'revisão' }, { sessionId: 'c', name: 'Alfa' }], 's-lider');
  assert.deepEqual(order.map((m) => m.sessionId), ['s-lider', 'c', 'b']);
});
