// Terminus: o adaptador lib/automation-store.js (o automation-store.mjs do Electron sem node:fs).
// Os testes do Electron já rodam contra ele (electron/automation-store.test.mjs); aqui o que é nosso:
// o io por parâmetro, o `rename` opcional, a gravação assíncrona e o erro de quem esqueceu de ligar o io.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY, loadAutomations, saveAutomations, setAutomationsIo } from '../defaults/mods/terminus/lib/automation-store.js';

/** Um disco de mentira, em memória: { arquivo: texto }. */
function memIo(files = {}, extra = {}) {
  const writes = [];
  const io = {
    readSync: (f) => (f in files ? files[f] : null),
    write: (f, t) => {
      writes.push(f);
      files[f] = t;
    },
    ...extra,
  };
  return { io, files, writes };
}

const data = (n) => ({ triggers: Array.from({ length: n }, (_, i) => ({ id: `t_${i}` })), groups: [], fired: {}, notices: [] });

test('sem o io ligado, ler e gravar dizem o que falta (em vez de um erro solto)', () => {
  setAutomationsIo(null);
  assert.throws(() => loadAutomations('a.json'), /setAutomationsIo/);
  assert.throws(() => saveAutomations('a.json', data(0)), /setAutomationsIo/);
});

test('arquivo que não existe: o EMPTY, uma cópia nova a cada leitura', () => {
  setAutomationsIo(memIo().io);
  const a = loadAutomations('a.json');
  assert.deepEqual(a, EMPTY);
  a.triggers.push({ id: 'x' });
  assert.deepEqual(loadAutomations('a.json').triggers, []);
  assert.deepEqual(EMPTY.triggers, []);
});

test('grava, relê, e a versão anterior boa vira o .bak (uma gravação igual não mexe no .bak)', () => {
  const { io, files, writes } = memIo();
  setAutomationsIo(io);
  saveAutomations('a.json', data(1));
  assert.equal(writes.includes('a.json.bak'), false);
  saveAutomations('a.json', data(2));
  assert.equal(JSON.parse(files['a.json.bak']).triggers.length, 1);
  const n = writes.length;
  saveAutomations('a.json', data(2));
  assert.equal(writes.length, n + 1, 'só o a.json de novo, sem .bak');
  assert.equal(loadAutomations('a.json').triggers.length, 2);
  // o formato é o do Electron: v 1 e os campos novos sempre presentes
  const d = JSON.parse(files['a.json']);
  assert.equal(d.v, 1);
  assert.deepEqual([d.jobs, d.lastFired, d.links], [[], {}, []]);
});

test('arquivo ilegível: guardado em .corrupt-<data> (com rename, ou copiando) e o .bak assume', () => {
  for (const withRename of [true, false]) {
    const files = { 'a.json': '{ isto não é json', 'a.json.bak': JSON.stringify({ v: 1, triggers: [{ id: 't_1' }], groups: [], fired: {}, notices: [] }) };
    const renames = [];
    const { io } = memIo(files, withRename ? { rename: (from, to) => (renames.push([from, to]), (files[to] = files[from]), delete files[from]) } : {});
    setAutomationsIo(io);
    const logs = [];
    const d = loadAutomations('a.json', (l) => logs.push(l));
    assert.equal(d.triggers.length, 1);
    assert.ok(Object.keys(files).some((k) => k.startsWith('a.json.corrupt-')), `rename=${withRename}`);
    assert.equal('a.json' in files, !withRename, 'com rename o arquivo sai do lugar; copiando, fica até a próxima gravação');
    assert.ok(logs.some((l) => /ilegível/.test(l)));
  }
});

test('formato desconhecido (v diferente de 1) também é ilegível; sem .bak, volta o EMPTY', () => {
  const { io } = memIo({ 'a.json': JSON.stringify({ v: 2, triggers: [1] }) });
  setAutomationsIo(io);
  assert.deepEqual(loadAutomations('a.json'), EMPTY);
});

test('os ligados que vêm tortos são filtrados, como no Electron', () => {
  const { io } = memIo({ 'a.json': JSON.stringify({ v: 1, links: [{ a: 'g1', b: 'g2' }, { a: 1 }, null] }) });
  setAutomationsIo(io);
  assert.deepEqual(loadAutomations('a.json').links, [{ a: 'g1', b: 'g2' }]);
});

test('write assíncrono: a promessa que falha vai para o onError, sem derrubar o motor', async () => {
  const errors = [];
  const { io } = memIo({}, { write: async () => Promise.reject(new Error('disco cheio')), onError: (e, f) => errors.push([e.message, f]) });
  setAutomationsIo(io);
  assert.doesNotThrow(() => saveAutomations('a.json', data(1)));
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(errors, [['disco cheio', 'a.json']]);
});

test('erro de leitura de verdade (não é "não existe"): vai ao log e cai no .bak', () => {
  const logs = [];
  const { io } = memIo({ 'a.json.bak': JSON.stringify({ v: 1, triggers: [{ id: 'b' }], groups: [], fired: {}, notices: [] }) }, {
    readSync: (f) => {
      if (f === 'a.json') throw new Error('EACCES');
      return f === 'a.json.bak' ? JSON.stringify({ v: 1, triggers: [{ id: 'b' }], groups: [], fired: {}, notices: [] }) : null;
    },
  });
  setAutomationsIo(io);
  assert.equal(loadAutomations('a.json', (l) => logs.push(l)).triggers[0].id, 'b');
  assert.ok(logs.some((l) => /não li/.test(l)));
});
