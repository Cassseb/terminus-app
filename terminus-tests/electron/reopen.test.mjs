// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/reopen.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cwdFromTranscript, reopenCommand } from '../../defaults/mods/terminus/lib/reopen.js';

const ID = 'c4f71044-c62a-4312-834a-3e89ecb5944c';

test('reabrir: a pasta é o último cwd do transcript', () => {
  const t = [JSON.stringify({ type: 'user', cwd: 'C:\\a' }), 'lixo', JSON.stringify({ type: 'assistant', cwd: 'C:\\Users\\p\\pagamentos-v2' }), JSON.stringify({ type: 'summary' })].join('\n');
  assert.equal(cwdFromTranscript(t), 'C:\\Users\\p\\pagamentos-v2');
  assert.equal(cwdFromTranscript(''), null);
});

test('reabrir no Windows: console novo na pasta, com o título, retomando a mesma sessão', () => {
  const c = reopenCommand('win32', { sessionId: ID, cwd: 'C:\\Users\\p\\meu app', title: 'pagamentos3 & "x"' });
  assert.equal(c.cmd, 'cmd.exe');
  assert.equal(c.verbatim, true);
  assert.equal(c.args[0], `/c start "pagamentos3  x" /d "C:\\Users\\p\\meu app" cmd.exe /k claude --resume ${ID}`);
});

test('reabrir no Windows Terminal: uma janela nova dele, na pasta, com o título', () => {
  const c = reopenCommand('win32', { sessionId: ID, cwd: 'C:\\Users\\p\\meu app', title: 'pagamentos3', where: 'wt' });
  assert.equal(c.args[0], `/c start "" wt.exe -w new --title "pagamentos3" -d "C:\\Users\\p\\meu app" cmd.exe /k claude --resume ${ID}`);
});

test('reabrir no Mac e no Linux: a pasta entre aspas e o resume', () => {
  const m = reopenCommand('darwin', { sessionId: ID, cwd: "/Users/p/it's", title: 't' });
  assert.equal(m.cmd, 'osascript');
  assert.match(m.args[1], /do script "cd '\/Users\/p\/it'\\\\''s' && claude --resume c4f71044/);
  const l = reopenCommand('linux', { sessionId: ID, cwd: '/home/p/x', title: 't' });
  assert.equal(l.cmd, 'x-terminal-emulator');
  assert.match(l.args[3], /^cd '\/home\/p\/x' && claude --resume c4f71044/);
});

test('reabrir: sessão que não é um id ou sem pasta não vira comando', () => {
  assert.equal(reopenCommand('win32', { sessionId: 'x & del', cwd: 'C:\\' }), null);
  assert.equal(reopenCommand('win32', { sessionId: ID, cwd: '' }), null);
});

test('reabrir: a pergunta das MCPs, com tudo marcado — desce até "Enable selected" e confirma', async () => {
  const { startupStep } = await import('../../defaults/mods/terminus/lib/reopen.js');
  const tela = ['  2 new MCP servers found in this project', '  Select any you wish to enable.', '  ❯ [✔] supabase-pg', '    [✔] salescube', '       Enable selected', ' Space to select · Esc to reject all'];
  assert.deepEqual(startupStep(tela), { kind: 'mcp', keys: ['down', 'down', 'enter'] });
});

test('reabrir: a pergunta das MCPs com uma desmarcada — marca ela antes (o caso de 29/09)', async () => {
  const { startupStep } = await import('../../defaults/mods/terminus/lib/reopen.js');
  const tela = ['  2 new MCP servers found in this project', '  ❯ [ ] supabase-pg', '    [✔] salescube', '       Enable selected'];
  assert.deepEqual(startupStep(tela), { kind: 'mcp', keys: ['enter', 'down', 'down', 'enter'] });
});

test('reabrir: confiar na pasta é sim; o prompt à vista é pronta; o resto, esperar', async () => {
  const { startupStep } = await import('../../defaults/mods/terminus/lib/reopen.js');
  assert.deepEqual(startupStep(['Do you trust the files in this folder?', '❯ 1. Yes, proceed', '  2. No, exit']), { kind: 'trust', keys: ['enter'] });
  // a tela do 2.1.284 (29/09): o cursor abre no "No, exit" — o Enter direto fecharia a sessão
  const quick = [
    ' Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open',
    ' Claude Code\'ll be able to read, edit, and execute files here.',
    ' ❯ No, exit',
    '   Yes, I trust this folder',
    ' Enter to confirm · Esc to cancel',
  ];
  assert.deepEqual(startupStep(quick), { kind: 'trust', keys: ['down', 'enter'] });
  assert.deepEqual(startupStep(['❯ ', '  ⏵⏵ auto mode on (shift+tab to cycle)']), { kind: 'ready' });
  assert.equal(startupStep(['PS C:\\x> claude --resume 1']), null);
});

test('nova sessão aqui: o mesmo terminal na mesma pasta, com um claude novo (sem --resume)', () => {
  const w = reopenCommand('win32', { sessionId: null, cwd: 'C:\\Users\\p\\meu app', title: 'meu app', fresh: true });
  assert.equal(w.args[0], '/c start "meu app" /d "C:\\Users\\p\\meu app" cmd.exe /k claude');
  const wt = reopenCommand('win32', { cwd: 'C:\\x', title: 'x', where: 'wt', fresh: true });
  assert.equal(wt.args[0], '/c start "" wt.exe -w new --title "x" -d "C:\\x" cmd.exe /k claude');
  const m = reopenCommand('darwin', { cwd: '/Users/p/x', title: 'x', fresh: true });
  assert.match(m.args[1], /do script "cd '\/Users\/p\/x' && claude"/);
  // sem pasta, nada
  assert.equal(reopenCommand('linux', { cwd: '', fresh: true }), null);
});

test('o membro novo (19/10): o comando do agente no lugar do claude, no console e no Windows Terminal', () => {
  const c = reopenCommand('win32', { cwd: 'C:\proj', title: 'Orion · Front-end', fresh: true, command: 'codex -m gpt-6.1-sol -c model_reasoning_effort=high' });
  assert.match(c.args[0], /cmd\.exe \/k codex -m gpt-6\.1-sol -c model_reasoning_effort=high$/);
  const wt = reopenCommand('win32', { cwd: 'C:\proj', title: 'x', where: 'wt', fresh: true, command: 'claude --model sonnet --effort high' });
  assert.match(wt.args[0], /cmd\.exe \/k claude --model sonnet --effort high$/);
  const mac = reopenCommand('darwin', { cwd: '/proj', title: 'x', fresh: true, command: 'agy' });
  assert.match(mac.args[1], /cd .*proj.* && agy/);
});
