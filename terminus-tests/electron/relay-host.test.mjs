// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/relay-host.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
// Terminus: só os testes das funções puras (codexPromptEmpty e resolveSender): os outros sobem o canal de verdade (node:net) e o mcp-server.cjs, e ficam no Electron. A parte do canal será do R1 (Rust) e do G3.
import test from 'node:test';
import assert from 'node:assert/strict';
import { codexPromptEmpty, resolveSender } from '../../defaults/mods/terminus/lib/relay-host.js';

test('a caixa do Codex: vazia, com a frase de espera, ou com um rascunho seu', () => {
  assert.equal(codexPromptEmpty(['• feito', '', '› Ask Codex to do anything', '', '  gpt-5.5 high · 80% left']), true);
  assert.equal(codexPromptEmpty(['› Ask a follow-up question']), true);
  assert.equal(codexPromptEmpty(['›']), true);
  assert.equal(codexPromptEmpty(['› revise o login antes', '  gpt-5.5']), false);
  assert.equal(codexPromptEmpty(['nada de caixa aqui']), null);
});

test('quem pediu: o processo pai subindo uns níveis; o id do Claude Code só como reserva', async () => {
  const sessions = [{ id: 'cl', pid: 10 }, { id: 'cx', pid: 20, agent: 'codex' }];
  const parents = { 31: 30, 30: 20 };
  assert.equal((await resolveSender({ claudeSession: 'cl', ppid: 999 }, sessions, async () => null)).id, 'cl');
  // um Codex aberto de dentro do Claude herda o id dele: vale o processo pai
  assert.equal((await resolveSender({ claudeSession: 'cl', ppid: 20 }, sessions, async () => null)).id, 'cx');
  // o id do Claude nunca aponta para uma sessão de outro agente
  assert.equal(await resolveSender({ claudeSession: 'cx', ppid: 999 }, sessions, async () => null), null);
  assert.equal((await resolveSender({ ppid: 20 }, sessions, async () => null)).id, 'cx');
  assert.equal((await resolveSender({ ppid: 31 }, sessions, async (p) => parents[p] ?? null)).id, 'cx');
  assert.equal(await resolveSender({ ppid: 77 }, sessions, async () => null), null);
});

test('a caixa do Codex com as linhas em branco do fim do console (janela mais alta que o Codex)', () => {
  const lines = ['› [Terminus · mensagem de @x] texto comprido', '  continua', '  GPT-5.6-Luna low · ~', '  ? for shortcuts', ...Array(20).fill('')];
  assert.equal(codexPromptEmpty(lines), false);
  assert.equal(codexPromptEmpty(['› Ask Codex to do anything', '  ? for shortcuts', ...Array(20).fill('   ')]), true);
});
