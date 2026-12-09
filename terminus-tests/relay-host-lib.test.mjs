// Terminus: o que o Electron não testa nas funções puras do relay-host que vieram para lib/relay-host.js:
// o texto que cada ferramenta do correio devolve ao agente (toolText), que o G3 porta quase literal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toolText } from '../defaults/mods/terminus/lib/relay-host.js';

test('toolText terminus_peers: sem grupo, sem colega e com colegas (líder, grupo ligado, nome diferente)', () => {
  assert.match(toolText('terminus_peers', { me: 'a', groups: [], peers: [] }), /não está em nenhum grupo/);
  assert.match(toolText('terminus_peers', { me: 'a', groups: ['G'], peers: [] }), /No\(s\) grupo\(s\) G não há outra sessão/);
  const t = toolText('terminus_peers', {
    me: 'a',
    groups: ['G'],
    peers: [
      { handle: 'b', agent: 'claude', leader: true, state: 'idle', folder: 'C:\\x', name: 'Bê', group: 'G' },
      { handle: 'c', agent: 'codex', state: 'working', name: 'c', group: 'H', linked: true },
    ],
  });
  assert.match(t, /^Você é @a\./);
  assert.match(t, /- @b — claude \(líder\), idle, pasta C:\\x \(“Bê”\) · grupo G/);
  assert.match(t, /- @c — codex, working · do grupo ligado H/);
});

test('toolText terminus_inbox: vazia, e com mensagens separadas', () => {
  assert.equal(toolText('terminus_inbox', []), 'Nenhuma mensagem nova.');
  const t = toolText('terminus_inbox', [
    { from: 'b', agent: 'claude', group: 'G', at: '10:00', text: 'oi' },
    { from: 'c', agent: 'codex', group: 'G', at: '10:01', text: 'tchau' },
  ]);
  assert.match(t, /^De @b \(claude\), grupo G, 10:00:\noi\n\n— — —\n\nDe @c/);
});

test('toolText das outras ferramentas: o texto cru', () => {
  assert.equal(toolText('terminus_send', 'Enviado.'), 'Enviado.');
});
