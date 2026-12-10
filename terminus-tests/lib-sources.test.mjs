// Terminus: a trava dos módulos trazidos do Electron (lib/SOURCES.json).
//  - na CI e em qualquer máquina: cada cópia (lib/, terminus-tests/electron/ e os arquivos que vão como
//    estão, `assets`: as skills da S5) é exatamente a que o
//    SOURCES.json registra; ninguém mexe nela à mão (o caminho é electron-sync.mjs --write);
//  - nenhum módulo de lib/ importa node:*, fs, path… (o QuickJS do app não tem Node);
//  - todo import relativo de lib/ aponta para um arquivo que existe;
//  - onde o Electron existe (~/znotch, ou TERMINUS_ELECTRON_SRC): o sha256 de cada original
//    bate com o do SOURCES.json, e a cópia é o que o recopiador faz do original. Se o Electron mudou, o
//    teste AVISA (diagnóstico "o Electron mudou…", com o que rodar); com TERMINUS_ELECTRON_STRICT=1
//    o aviso vira falha.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  LIB_DIR,
  buildCopy,
  electronRoot,
  entries,
  functionText,
  readManifest,
  readOriginal,
  sha256,
} from './electron-sync.mjs';

const manifest = readManifest();
const root = electronRoot(manifest);
const strict = process.env.TERMINUS_ELECTRON_STRICT === '1';
const all = entries(manifest);

test('o SOURCES.json tem o commit e uma entrada para cada módulo e teste trazido', () => {
  assert.match(manifest.electron.commit, /^[0-9a-f]{7,40}$/);
  for (const [, name, e] of all) {
    assert.ok(e.from && /^src\//.test(e.from), `${name}: sem origem`);
    assert.match(e.originalSha256, /^[0-9a-f]{64}$/, `${name}: sem o sha256 do original`);
    assert.match(e.copySha256, /^[0-9a-f]{64}$/, `${name}: sem o sha256 da cópia`);
  }
});

for (const [group, name, e, file] of all) {
  test(`${group} ${name}: a cópia é a que o SOURCES.json registra (ninguém mexeu à mão)`, () => {
    assert.ok(fs.existsSync(file), `${file} não existe`);
    assert.equal(sha256(fs.readFileSync(file, 'utf8')), e.copySha256, `${name} foi mexida: recopie com electron-sync.mjs --write (ou, no adaptador, ajuste e rode --ack-adapter)`);
  });
}

test('lib/: nenhum módulo importa Node (o QuickJS do app não tem node:*, fs, path…)', () => {
  const bad = [];
  for (const f of fs.readdirSync(LIB_DIR).filter((n) => n.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(LIB_DIR, f), 'utf8');
    for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"]([^'"]+)['"]/g)) {
      if (!m[1].startsWith('./')) bad.push(`${f}: ${m[1]}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('os módulos trazidos (L1) não usam process, require nem fs no código', () => {
  const bad = [];
  for (const [group, name, e] of all) {
    if (group !== 'lib') continue;
    // o adaptador só cita process.pid / fs em comentário; os de função copiam só as puras
    const code = fs
      .readFileSync(path.join(LIB_DIR, name), 'utf8')
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .join('\n');
    if (/\b(process\.|require\(|node:|fs\.)/.test(code)) bad.push(name);
  }
  assert.deepEqual(bad, []);
});

test('lib/: todo import relativo aponta para um arquivo que existe', () => {
  const missing = [];
  for (const f of fs.readdirSync(LIB_DIR).filter((n) => n.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(LIB_DIR, f), 'utf8');
    for (const m of text.matchAll(/from\s+'(\.\/[^']+)'/g)) {
      if (!fs.existsSync(path.join(LIB_DIR, m[1]))) missing.push(`${f} -> ${m[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('os testes do Electron importam as cópias de lib/ (nunca o Electron)', () => {
  const bad = [];
  for (const [group, name, , file] of all) {
    if (group !== 'teste') continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*)'(\.[^']+)'/g)) {
      const target = path.resolve(path.dirname(file), m[1]);
      if (!fs.existsSync(target)) bad.push(`${name} -> ${m[1]}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('o Electron: o sha256 de cada original bate com o SOURCES.json (avisa quando ele mudar)', { skip: root ? false : 'o Electron não está nesta máquina' }, (t) => {
  const changed = [];
  for (const [group, name, e] of all) {
    const orig = readOriginal(root, e.from);
    if (orig == null) {
      changed.push(`${group} ${name}: ${e.from} sumiu do Electron`);
      continue;
    }
    if (sha256(orig) !== e.originalSha256) changed.push(`${group} ${name}: ${e.from} mudou`);
    // das funções copiadas, o texto de cada uma
    if (e.kind === 'functions') {
      for (const fn of e.functions) {
        const ft = functionText(orig, fn);
        if (ft == null) changed.push(`${group} ${name}: a função ${fn} sumiu`);
        else if (sha256(ft) !== e.functionSha256?.[fn]) changed.push(`${group} ${name}: a função ${fn} mudou`);
      }
    }
  }
  if (changed.length) {
    const msg = `o Electron mudou depois de ${manifest.electron.commit}:\n  - ${changed.join('\n  - ')}\nRode: node terminus-tests/electron-sync.mjs  (lista)  e  --write  (recopia)`;
    if (strict) assert.fail(msg);
    t.diagnostic(msg);
    console.warn(`AVISO (lib-sources): ${msg}`);
  }
});

test('o Electron: a cópia é o que o recopiador faz do original (só os imports e o cabeçalho mudam)', { skip: root ? false : 'o Electron não está nesta máquina' }, (t) => {
  for (const [group, name, e, file] of all) {
    if (e.kind === 'adapter') continue;
    const orig = readOriginal(root, e.from);
    // o original mudou: o teste acima já avisou; aqui não há o que comparar
    if (orig == null || sha256(orig) !== e.originalSha256) {
      t.diagnostic(`${name}: original mudou, comparação pulada`);
      continue;
    }
    const expected = buildCopy(group, e, orig, manifest);
    assert.equal(sha256(fs.readFileSync(file, 'utf8')), sha256(expected), `${name}: a cópia não é o que o electron-sync.mjs gera do original`);
  }
});
