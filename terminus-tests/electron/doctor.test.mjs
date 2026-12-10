// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/doctor.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
// Terminus: só os testes do que é puro; o resto (o runDoctor numa casa de mentira) tem os testes do novo em terminus-tests/doctor-unit.test.mjs, sobre units/doctor-core.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyStatusline, commandScripts, ensureHooks, skillFor } from '../../defaults/mods/terminus/lib/doctor.js';

test('os arquivos que um comando de statusline roda', () => {
  assert.deepEqual(commandScripts('"C:\\node.exe" "C:\\Users\\a\\.claude\\statusline.js"', 'C:\\Users\\a'), ['C:\\Users\\a\\.claude\\statusline.js']);
  assert.deepEqual(commandScripts('bash ~/.claude/linha.sh', '/Users/a'), ['/Users/a/.claude/linha.sh']);
  assert.deepEqual(commandScripts('npx -y ccstatusline@latest', '/Users/a'), []);
});

test('classificar: nenhuma, a do ZNotch, a do ZNotch na frente de outra', () => {
  const ctx = { platform: 'win32', dataDir: 'C:\\Users\\a\\AppData\\Local\\ZNotch', home: 'C:\\Users\\a' };
  assert.equal(classifyStatusline({}, ctx), 'none');
  assert.equal(classifyStatusline({ statusLine: { command: '"C:/Users/a/AppData/Local/ZNotch/statusline/run.cmd"' } }, ctx), 'ours');
  assert.equal(classifyStatusline({ statusLine: { command: '"C:\\Users\\a\\AppData\\Local\\ZNotch\\statusline\\run.cmd" --chain' } }, ctx), 'ours-chain');
  assert.equal(classifyStatusline({ statusLine: { command: 'npx ccstatusline' } }, ctx), 'foreign');
});

test('ganchos: o do Terminus em outro caminho (a pasta mudou) é trocado, sem repetir', () => {
  const cmds = { start: '"/novo/terminus-hook-start.sh"', prompt: '"/novo/terminus-hook-prompt.sh"' };
  const old = { hooks: [{ type: 'command', command: '"/velho/terminus-hook-start.sh"' }] };
  const r = ensureHooks({ hooks: { SessionStart: [old, old] } }, cmds);
  assert.equal(r.changed, true);
  assert.deepEqual(r.settings.hooks.SessionStart, [{ hooks: [{ type: 'command', command: cmds.start }] }]);
  assert.equal(ensureHooks(r.settings, cmds).changed, false);
});

test('a skill de cada agente sai certa também com o arquivo em CRLF (o checkout do Windows)', () => {
  const src = '# x\r\n\r\n## A ferramenta AskUserQuestion\r\n\r\nTambém serve, e o Terminus a mostra.\r\n\r\n## Exemplos\r\n\r\nfim\r\n';
  assert.match(skillFor(src, 'codex'), /## A ferramenta request_user_input\r\n\r\nTambém serve \(no Codex, ela existe no modo Plano\),/);
  assert.match(skillFor(src.replace(/\r\n/g, '\n'), 'opencode'), /## A ferramenta question\n\nTambém serve,/);
  assert.equal(skillFor(src, 'agy'), '# x\r\n\r\n## Exemplos\r\n\r\nfim\r\n');
});
