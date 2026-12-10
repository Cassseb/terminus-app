// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/automation-store.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
// Terminus: roda os testes do automation-store do Electron contra o adaptador, com o io do node:fs (sem `rename`, para provar a cópia do arquivo ilegível). O resto é o original.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setAutomationsIo, loadAutomations, saveAutomations } from '../../defaults/mods/terminus/lib/automation-store.js';
import { nodeAutomationsIo } from '../automation-io-node.mjs';

// Terminus (prelúdio): o io do adaptador lib/automation-store.js ligado ao node:fs, como o Electron grava.
setAutomationsIo(nodeAutomationsIo());

// as pastas de teste saem no fim: ficavam no %TEMP% a cada rodada (25/09, o disco encheu)
const made = [];
// na saída do processo (cada arquivo de teste roda no seu): o motor de gatilhos grava com atraso
process.on('exit', () => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const mkTmp = (prefix) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(d);
  return d;
};

const tmpFile = () => path.join(mkTmp('znotch-auto-'), 'automations.json');

test('grava, relê e guarda a versão anterior no .bak', () => {
  const f = tmpFile();
  assert.deepEqual(loadAutomations(f).triggers, []);
  saveAutomations(f, { triggers: [{ id: 't_1' }], groups: [], fired: {}, notices: [] });
  saveAutomations(f, { triggers: [{ id: 't_1' }, { id: 't_2' }], groups: [], fired: {}, notices: [] });
  assert.equal(loadAutomations(f).triggers.length, 2);
  assert.equal(JSON.parse(fs.readFileSync(`${f}.bak`, 'utf8')).triggers.length, 1);
});

test('arquivo corrompido vai para o lado e o .bak assume; nada some calado', () => {
  const f = tmpFile();
  saveAutomations(f, { triggers: [{ id: 't_1' }], groups: [{ id: 'g_1' }], fired: {}, notices: [] });
  saveAutomations(f, { triggers: [{ id: 't_1' }, { id: 't_2' }], groups: [{ id: 'g_1' }], fired: {}, notices: [] });
  fs.writeFileSync(f, '{ isto não é json');
  const logs = [];
  const d = loadAutomations(f, (l) => logs.push(l));
  assert.equal(d.triggers.length, 1);
  assert.ok(fs.readdirSync(path.dirname(f)).some((n) => n.includes('.corrupt-')));
  assert.ok(logs.some((l) => /ilegível/.test(l)));
});
