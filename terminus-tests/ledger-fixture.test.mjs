// Terminus (S8): o livro-razão em Rust (src/terminus_ledger.rs) e as contas do Electron (lib/ledger.js, cópia do
// src/main/ledger.mjs) presos ao mesmo resultado.
//  - na CI e em qualquer máquina: o exemplo comum (terminus-tests/fixtures/ledger.json) é o que o gerador faz (ninguém
//    o mexeu à mão), e a tabela de preços, os 8 dias e a fatia de 5 min do Rust são os de lib/ (o teste do Rust,
//    `terminus_ledger_gives_what_the_electron_ledger_gives_on_the_shared_fixture`, compara a varredura com o esperado);
//  - onde o Electron existe (~/znotch, ou TERMINUS_ELECTRON_SRC): o esperado é o que a classe Ledger dele dá.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIXTURE, phases, electronSrc, electronExpected } from './ledger-fixture.mjs';
import { priceFor, KEEP_MS } from '../defaults/mods/terminus/lib/ledger.js';
import { BUCKET_MS } from '../defaults/mods/terminus/lib/share.js';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUST = fs.readFileSync(path.join(APP, 'src', 'terminus_ledger.rs'), 'utf8');
const LIB = fs.readFileSync(path.join(APP, 'defaults', 'mods', 'terminus', 'lib', 'ledger.js'), 'utf8');
const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));

/** A tabela do Rust: `(&["fable", "mythos"], Price { input: 10.0, output: 50.0, read: 0.25 }),` por linha. */
function rustPrices() {
  const rows = [...RUST.matchAll(/^\s*\(&\[([^\]]*)\], Price \{ input: ([\d.]+), output: ([\d.]+), read: ([\d.]+) \}\),$/gm)];
  const def = /pub const DEFAULT_PRICE: Price = Price \{ input: ([\d.]+), output: ([\d.]+), read: ([\d.]+) \};/.exec(RUST);
  return {
    rows: rows.map((m) => ({ names: [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]), price: { in: Number(m[2]), out: Number(m[3]), read: Number(m[4]) } })),
    def: def && { in: Number(def[1]), out: Number(def[2]), read: Number(def[3]) },
  };
}

/** A tabela de lib/ledger.js (a do Electron): `[/fable|mythos/, { in: 10, out: 50, read: 0.25 }],` por linha. */
function libPrices() {
  const rows = [...LIB.matchAll(/^\s*\[\/([^/]+)\/, \{ in: ([\d.]+), out: ([\d.]+), read: ([\d.]+) \}\],$/gm)];
  return rows.map((m) => ({ names: m[1].split('|'), price: { in: Number(m[2]), out: Number(m[3]), read: Number(m[4]) } }));
}

/** Uma conta de constante do Rust (`8.0 * 24.0 * 3600.0 * 1000.0`), feita aqui. */
function rustConst(name) {
  const m = new RegExp(`pub const ${name}: f64 = ([\\d. *]+);`).exec(RUST);
  assert.ok(m, `${name} não está no Rust`);
  return m[1].split('*').reduce((a, x) => a * Number(x.trim()), 1);
}

test('o exemplo comum (fixtures/ledger.json) é o que o gerador faz: os mesmos arquivos em cada passada', () => {
  const want = phases();
  assert.equal(fixture.phases.length, want.length);
  fixture.phases.forEach((p, i) => {
    assert.equal(p.now, want[i].now, `passada ${i}`);
    assert.deepEqual(p.files, want[i].files, `passada ${i}: os arquivos (rode node terminus-tests/ledger-fixture.mjs --write)`);
    assert.ok(p.expected?.buckets && p.expected?.files, `passada ${i}: sem o esperado`);
  });
  // o que o exemplo cobre: a mesma resposta em várias linhas, a que cresce, a linha pela metade, o subagente, os 200 ids
  const [one, two] = fixture.phases.map((p) => p.expected);
  assert.deepEqual(one.files['projects/-home-ana-loja/s1.jsonl'].recent, ['m1', 'm2', 'm3', 'm5']);
  assert.ok(one.files['projects/-home-ana-loja/s1.jsonl'].offset < one.files['projects/-home-ana-loja/s1.jsonl'].size, 'a linha pela metade fica para depois');
  assert.equal(two.files['projects/-home-ana-loja/s1.jsonl'].offset, two.files['projects/-home-ana-loja/s1.jsonl'].size);
  assert.deepEqual(two.files['projects/-home-ana-loja/s1.jsonl'].recent, ['m1', 'm2', 'm3', 'm5', 'm7', 'm8']);
  assert.equal(one.files['projects/-home-ana-loja/s6.jsonl'].recent.length, 200);
  assert.equal(one.files['projects/-home-ana-loja/s6.jsonl'].recent[0], 'r005');
  assert.ok(!('projects/-home-ana-blog/s3.jsonl' in one.files), 'o arquivo de mais de 8 dias nem entra');
  assert.ok(!('s3' in one.buckets) && 's2-real' in one.buckets && 's4' in one.buckets);
});

test('a tabela de preços do Rust é a do Electron (lib/ledger.js), na mesma ordem', () => {
  const rust = rustPrices();
  const lib = libPrices();
  assert.equal(lib.length, 6, 'a tabela de lib/ledger.js mudou de forma: ajuste este teste');
  assert.deepEqual(rust.rows, lib);
  // o preço padrão, pelo que o priceFor dá a um modelo que não está na tabela
  assert.deepEqual(rust.def, priceFor('modelo-que-nao-existe'));
  // e a escolha: a primeira que casa, em minúsculas
  const pick = (model) => {
    const m = String(model || '').toLowerCase();
    return rust.rows.find((r) => r.names.some((n) => m.includes(n)))?.price ?? rust.def;
  };
  for (const model of ['claude-fable-5-1', 'claude-mythos-1', 'claude-opus-5-5', 'Claude-Opus-5-5-20261201', 'claude-opus-4-1', 'claude-sonnet-5', 'claude-sonnet-4-5', 'claude-haiku-4-5', 'gpt-x', '', null]) {
    assert.deepEqual(pick(model), priceFor(model), String(model));
  }
});

test('os 8 dias e a fatia de 5 min do Rust são os do Electron', () => {
  assert.equal(rustConst('KEEP_MS'), KEEP_MS);
  assert.equal(rustConst('BUCKET_MS'), BUCKET_MS);
});

test('o esperado do exemplo é o que a classe Ledger do Electron dá', { skip: electronSrc() ? false : 'o Electron não está nesta máquina' }, async () => {
  const got = await electronExpected(electronSrc());
  assert.deepEqual(got, fixture.phases.map((p) => p.expected));
});
