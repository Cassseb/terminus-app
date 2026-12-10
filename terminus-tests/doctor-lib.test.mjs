// Terminus (S5): o que as funções do doutor trazidas do Electron pedem do Node, sobre o app (lib/doctor-host.js) — o
// `path` com as mesmas respostas do `node:path` (win32 e posix), o retrato síncrono dos arquivos e o `settle` — e as
// cópias de lib/doctor.js rodando com ele (o que lê arquivo: o classifyStatusline, o findCodex). As skills que vêm com o
// mod são as do Electron (a trava byte a byte é a do lib-sources; aqui, a lista da orquestração).
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import nodePath from 'node:path';
import { fileURLToPath } from 'node:url';
import { path, setPlatform, exists, readText, knowFile, forgetFiles, forgetFile, settle } from '../defaults/mods/terminus/lib/doctor-host.js';
import * as D from '../defaults/mods/terminus/lib/doctor.js';
import { ORCHESTRA_FILES } from '../defaults/mods/terminus/units/doctor-core.js';

const HERE = nodePath.dirname(fileURLToPath(import.meta.url));
const MOD = nodePath.join(HERE, '..', 'defaults', 'mods', 'terminus');

test('o path das cópias responde como o node:path (win32 e posix), nos caminhos que o doutor monta', () => {
  const W = ['C:\\Users\\ana', 'C:\\Users\\ana\\', 'C:/Users/ana/x', 'C:\\', 'C:', 'C:foo', '\\\\srv\\share\\a\\b', '\\x\\y', 'a\\b\\..\\c', '..\\a', '.', '', 'C:\\a\\..\\..\\b', 'C:\\a\\.\\b\\', 'a/b/', 'C:\\Users\\ana\\AppData\\Local\\Terminus\\statusline\\run.cmd'];
  const P = ['/Users/ana', '/Users/ana/', '/', '', '.', 'a/b/../c', '../a', '/a/../../b', '/a/./b/', 'a//b', "/Users/o'neil/Library/Application Support/x"];
  const same = (kind, fn, args) => assert.equal(path[kind][fn](...args), nodePath[kind][fn](...args), `${kind}.${fn}(${JSON.stringify(args)})`);
  for (const p of W) for (const f of ['normalize', 'basename', 'dirname', 'isAbsolute']) same('win32', f, [p]);
  for (const p of P) for (const f of ['normalize', 'basename', 'dirname', 'isAbsolute']) same('posix', f, [p]);
  for (const a of [['C:\\Users\\ana', '.claude'], ['C:\\Users\\ana\\', 'AppData', 'Local'], ['C:\\a', '..', 'b'], ['C:\\Users\\ana', '.local', 'bin', 'claude.exe'], ['C:\\x', 'skills/terminus-perguntas/SKILL.md']]) same('win32', 'join', a);
  for (const a of [['/Users/ana', '.claude'], ['/Users/ana/', 'Library', 'Application Support'], ['/a', '..', 'b'], ['/', 'x']]) same('posix', 'join', a);
  for (const a of [['C:\\Users\\ana', 'C:\\Users\\ana\\.claude\\terminus\\TERMINUS.md'], ['C:\\Users\\ana', 'D:\\x\\y'], ['C:\\Users\\Ana', 'c:\\users\\ana\\x'], ['C:\\Users\\ana\\x', 'C:\\Users\\ana'], ['C:\\a\\b', 'C:\\a\\c\\d']]) same('win32', 'relative', a);
  for (const a of [['/Users/ana', '/Users/ana/.claude/terminus/TERMINUS.md'], ['/Users/ana', '/opt/x'], ['/a/b', '/a/c/d'], ['/a', '/a']]) same('posix', 'relative', a);
  for (const a of ['C:\\Users\\ana\\.terminus\\bin', 'C:/Users/ana/x/', 'C:\\a\\..\\b']) same('win32', 'resolve', [a]);
  for (const a of ['/Users/ana/.terminus/bin', '/a/b/', '/a/../b']) same('posix', 'resolve', [a]);
  assert.equal(path.win32.sep, '\\');
  assert.equal(path.win32.delimiter, ';');
  assert.equal(path.posix.delimiter, ':');
});

test('o path do sistema segue o setPlatform (como o node:path de cada máquina)', () => {
  setPlatform('win32');
  assert.equal(path.join('C:\\Users\\ana', '.claude'), 'C:\\Users\\ana\\.claude');
  assert.equal(path.sep, '\\');
  setPlatform('darwin');
  assert.equal(path.join('/Users/ana', '.claude'), '/Users/ana/.claude');
  assert.equal(path.delimiter, ':');
  setPlatform('linux');
});

test('o retrato: fora dele, exists e readText respondem "não" e anotam; o settle lê e roda de novo até ninguém pedir mais', async () => {
  setPlatform('linux');
  forgetFiles();
  const disk = { '/c/a.txt': 'A', '/c/pasta': null };
  const loads = [];
  const load = async (f) => {
    loads.push(f);
    return f in disk ? { exists: true, text: disk[f] } : { exists: false, text: null };
  };
  // uma função síncrona que só pede o segundo arquivo depois de ler o primeiro (duas voltas)
  const r = await settle(() => {
    const a = readText('/c/a.txt');
    const b = a ? exists('/c/pasta') : false;
    const c = b ? readText('/c/nada') : 'x';
    return { a, b, c };
  }, load);
  assert.deepEqual(r, { a: 'A', b: true, c: null });
  assert.deepEqual(loads, ['/c/a.txt', '/c/pasta', '/c/nada']);
  // a pasta existe e não é um texto
  assert.equal(readText('/c/pasta'), null);
  // esquecer um só: a próxima leitura pede de novo
  forgetFile('/c/a.txt');
  assert.equal(readText('/c/a.txt'), null);
  knowFile('/c/a.txt', { exists: true, text: 'B' });
  assert.equal(readText('/c/a.txt'), 'B');
  forgetFiles();
});

test('no Windows o retrato não liga para maiúsculas nem para a barra', () => {
  setPlatform('win32');
  knowFile('C:\\Users\\Ana\\x.txt', { exists: true, text: 'oi' });
  assert.equal(readText('c:/users/ana/X.TXT'), 'oi');
  setPlatform('linux');
});

test('o classifyStatusline copiado lê o script da statusline pelo retrato: a que já publica para o Terminus', async () => {
  setPlatform('win32');
  const ctx = { platform: 'win32', dataDir: 'C:\\Users\\a\\AppData\\Local\\Terminus', home: 'C:\\Users\\a' };
  const settings = { statusLine: { command: 'node "C:\\Users\\a\\.claude\\minha.js"' } };
  const files = { 'C:\\Users\\a\\.claude\\minha.js': '// publica para o Terminus: grava o feed\n' };
  const load = async (f) => (f in files ? { exists: true, text: files[f] } : { exists: false, text: null });
  assert.equal(await settle(() => D.classifyStatusline(settings, ctx), load), 'aware');
  forgetFiles();
  assert.equal(await settle(() => D.classifyStatusline(settings, ctx), async () => ({ exists: true, text: 'console.log(1)' })), 'foreign');
  setPlatform('linux');
});

test('o findCodex copiado: o primeiro do PATH que existe, pulando o comando do Terminus (pelas primeiras linhas)', async () => {
  setPlatform('linux');
  forgetFiles();
  const ctx = { platform: 'linux', home: '/home/ana', env: { PATH: '/x/bin:/y/bin' }, systemBins: [] };
  const files = { '/x/bin/codex': `#!/bin/sh\n# ${D.CODEX_SHIM_MARK}, que deixa o\n`, '/y/bin/codex': 'binário' };
  const load = async (f) => (f in files ? { exists: true, text: files[f] } : { exists: false, text: null });
  assert.equal(await settle(() => D.findCodex(ctx), load), '/y/bin/codex');
  forgetFiles();
});

test('o relaySpec e o lançador do correio do Electron saem iguais aos dele (o espelho e a aposentadoria conferem por eles)', () => {
  const ctx = { platform: 'win32', dataDir: 'C:\\Users\\ana\\AppData\\Local\\Terminus', relayAddress: '\\\\.\\pipe\\terminus-relay-ana', env: { LOCALAPPDATA: 'C:\\Users\\ana\\AppData\\Local' }, exe: 'C:\\Users\\ana\\AppData\\Local\\Programs\\Terminus\\Terminus.exe' };
  assert.deepEqual(D.relaySpec(ctx), { command: 'cmd.exe', args: ['/d', '/c', 'C:\\Users\\ana\\AppData\\Local\\Terminus\\relay\\run.cmd'], env: { TERMINUS_RELAY: '\\\\.\\pipe\\terminus-relay-ana' } });
  const l = D.relayLauncher(ctx);
  assert.ok(l.includes('node "%LOCALAPPDATA%\\Terminus\\relay\\mcp-server.cjs"'), l);
  assert.ok(l.includes('ELECTRON_RUN_AS_NODE'));
  const mac = { platform: 'darwin', dataDir: '/Users/ana/Library/Application Support/Terminus', relayAddress: '/tmp/terminus-501/relay.sock', env: {} };
  assert.deepEqual(D.relaySpec(mac), { command: '/bin/sh', args: ['/Users/ana/Library/Application Support/Terminus/relay/run.sh'], env: { TERMINUS_RELAY: '/tmp/terminus-501/relay.sock' } });
});

test('a linha do CLAUDE.md e a do AGENTS.md: ~ quando a pasta fica em casa (o path do sistema)', () => {
  setPlatform('win32');
  const ctx = { platform: 'win32', home: 'C:\\Users\\ana', claudeDir: 'C:\\Users\\ana\\.claude' };
  assert.match(D.claudeMdLine(ctx), /^@~\/\.claude\/terminus\/TERMINUS\.md — linha do Terminus: não apague nem mexa\./);
  assert.match(D.agentsMdLine(ctx, 'C:\\Users\\ana\\.codex\\skills\\terminus-perguntas\\SKILL.md'), /\(~\/\.codex\/skills\/terminus-perguntas\/SKILL\.md\)/);
  setPlatform('darwin');
  assert.match(D.claudeMdLine({ platform: 'darwin', home: '/Users/ana', claudeDir: '/opt/claude' }), /^@\/opt\/claude\/terminus\/TERMINUS\.md/);
  setPlatform('linux');
});

test('as skills que vêm com o mod: a orquestração tem os arquivos que o doutor lista, e as do Claude estão lá', () => {
  const dir = nodePath.join(MOD, 'skills', 'orquestracao');
  const found = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(nodePath.join(d, e.name), [...rel, e.name]);
      else if (e.name.endsWith('.md')) found.push([...rel, e.name].join('/'));
    }
  };
  walk(dir, []);
  // a ordem do orchestraFiles do Electron (localeCompare)
  assert.deepEqual(found.sort((a, b) => a.localeCompare(b)), ORCHESTRA_FILES);
  for (const f of ['SKILL.md', 'TERMINUS.md']) assert.ok(fs.statSync(nodePath.join(MOD, 'skills', f)).size > 100, f);
  // as marcas de versão que o doutor usa para dizer "é do Terminus"
  assert.ok(D.isOurs(fs.readFileSync(nodePath.join(MOD, 'skills', 'SKILL.md'), 'utf8')));
  assert.ok(D.isOurs(fs.readFileSync(nodePath.join(MOD, 'skills', 'TERMINUS.md'), 'utf8')));
});
