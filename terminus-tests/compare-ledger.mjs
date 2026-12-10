#!/usr/bin/env node
// Terminus (S8): compara, nesta máquina, o ledger.json que o Rust do app novo gravou (numa prova, no `dataDir`) com o
// do Terminus em Electron, lendo os mesmos transcripts. Fora da CI (a prova do S8):
//
//   node terminus-tests/compare-ledger.mjs <ledger.json da prova> [<ledger.json do Electron>]
//
// Sem o segundo, o do Electron nas pastas dele (%LOCALAPPDATA%\Terminus no Windows). Os dois correm ao mesmo tempo e
// leem arquivos que crescem: só se comparam as fatias assentadas (mais velhas que 10 min) e, nos arquivos lidos até
// o mesmo tamanho, até onde cada um foi lido. Diz IGUAL (sai com 0) ou lista as diferenças (sai com 1).
import fs from 'node:fs';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { createPaths } from '../defaults/mods/terminus/paths.js';

const SETTLED_MS = 10 * 60_000;
const TOLERANCE = 1e-9;

function read(file) {
  const o = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (o?.v !== 1) throw new Error(`${file}: não é um ledger.json (v: 1)`);
  return { files: o.files ?? {}, buckets: o.buckets ?? {} };
}

export function compareLedgers(ours, theirs, now = Date.now()) {
  const diffs = [];
  const cut = now - SETTLED_MS;
  const sessions = new Set([...Object.keys(ours.buckets), ...Object.keys(theirs.buckets)]);
  let compared = 0;
  for (const sid of sessions) {
    const a = ours.buckets[sid] ?? {};
    const b = theirs.buckets[sid] ?? {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(Number(k) < cut)) continue;
      compared += 1;
      const x = a[k];
      const y = b[k];
      if (x == null || y == null) diffs.push(`${sid} ${new Date(Number(k)).toISOString()}: ${x == null ? 'só no Electron' : 'só no novo'} (${x ?? y})`);
      else if (Math.abs(x - y) > TOLERANCE * Math.max(1, Math.abs(y))) diffs.push(`${sid} ${new Date(Number(k)).toISOString()}: novo ${x}, Electron ${y}`);
    }
  }
  let files = 0;
  for (const [k, f] of Object.entries(ours.files)) {
    const g = theirs.files[k];
    if (!g || g.size !== f.size) continue;
    files += 1;
    if (g.offset !== f.offset) diffs.push(`${k}: lido até ${f.offset} no novo, ${g.offset} no Electron`);
  }
  const keysOurs = Object.keys(ours.files).length;
  const common = Object.keys(ours.files).filter((k) => k in theirs.files).length;
  if (keysOurs && !common) diffs.push('nenhum arquivo em comum: as chaves (os caminhos) não são escritas do mesmo jeito');
  return { diffs, compared, files, common };
}

function main() {
  const [oursFile, theirsArg] = process.argv.slice(2);
  if (!oursFile) {
    console.error('uso: node terminus-tests/compare-ledger.mjs <ledger.json da prova> [<ledger.json do Electron>]');
    process.exit(2);
  }
  const theirsFile = theirsArg || createPaths({ home: os.homedir(), env: process.env }).forMode(null).ledger;
  const r = compareLedgers(read(oursFile), read(theirsFile));
  console.log(`${r.compared} fatias assentadas comparadas, ${r.common} arquivos em comum (${r.files} lidos até o mesmo tamanho)`);
  if (!r.diffs.length) {
    console.log('IGUAL ao Electron');
    return;
  }
  for (const d of r.diffs.slice(0, 50)) console.log(`- ${d}`);
  if (r.diffs.length > 50) console.log(`… e mais ${r.diffs.length - 50}`);
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
