// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/git.test.mjs, c2601d8), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGitStatus } from '../../defaults/mods/terminus/lib/git.js';

test('git: branch, sujo e ahead/behind, como a statusline do Claude Code', () => {
  const out = ['# branch.oid 3a2dd2e0000000000000000000000000000000ab', '# branch.head main', '# branch.upstream origin/main', '# branch.ab +2 -1', '1 .M N... 100644 100644 100644 aaa bbb src/x.ts', ''].join('\n');
  assert.deepEqual(parseGitStatus(out), { branch: 'main', dirty: true, ahead: 2, behind: 1 });
});

test('git: limpo, sem upstream, e com as quebras de linha do Windows', () => {
  assert.deepEqual(parseGitStatus('# branch.oid abc\r\n# branch.head feat/x\r\n'), { branch: 'feat/x', dirty: false, ahead: 0, behind: 0 });
});

test('git: HEAD destacado vira o hash curto; fora de repositório, nada', () => {
  assert.deepEqual(parseGitStatus('# branch.oid 1234567890abcdef\n# branch.head (detached)\n'), { branch: 'HEAD@1234567', dirty: false, ahead: 0, behind: 0 });
  assert.equal(parseGitStatus('# branch.oid (initial)\n# branch.head (detached)\n'), null);
  assert.equal(parseGitStatus(''), null);
});
