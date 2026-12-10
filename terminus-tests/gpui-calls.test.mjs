// Terminus: nenhum método do gpui-kit que pede argumento é chamado vazio no mod. Nos testes do Node o gpui-kit é de
// mentira e aceita tudo; no app, `.flex_shrink()` (que no GPUI do Rust vale 1) chega ao Rust sem o número e a tela
// inteira deixa de desenhar ("This view could not be re-rendered … expected a number, got nil" — o painel compacto na
// prova do S1). Os métodos saem do api/gpui-kit.d.ts: os que só existem com argumento não podem aparecer como `.nome()`.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DTS = fs.readFileSync(path.join(APP, 'api', 'gpui-kit.d.ts'), 'utf8');
const MOD = path.join(APP, 'defaults', 'mods', 'terminus');

/** Os de estilo que o Rust converte em número (style.rs): as medidas e estes quatro, que levam `number`. */
const NUMBER_STYLES = new Set(['flex_grow', 'flex_shrink', 'opacity', 'font_weight']);
const LENGTHS = new Set(['Length', 'DefiniteLength', 'AbsoluteLength']);

function methods() {
  const withArg = new Set();
  const empty = new Set();
  for (const m of DTS.matchAll(/^ {4}([a-z_0-9]+)<Self extends Element>\(this: Self(?:, ([a-z_A-Z]+)(\??): ([A-Za-z]+))?/gm)) {
    if (!m[2] || m[3] === '?') empty.add(m[1]);
    else if (LENGTHS.has(m[4]) || (m[4] === 'number' && NUMBER_STYLES.has(m[1]))) withArg.add(m[1]);
  }
  return { withArg, empty };
}

function files(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

test('o gpui-kit.d.ts dá os métodos (com e sem argumento)', () => {
  const { withArg, empty } = methods();
  for (const name of ['w', 'h', 'flex_shrink', 'flex_grow', 'gap', 'rounded', 'opacity']) assert.ok(withArg.has(name), name);
  for (const name of ['flex_shrink_0', 'flex_shrink_1', 'w_full', 'rounded_full', 'flex_1']) assert.ok(empty.has(name), name);
});

test('mod terminus: nenhum método que pede argumento é chamado vazio (no app, a tela deixa de desenhar)', () => {
  const { withArg, empty } = methods();
  const bad = [];
  for (const file of files(MOD)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, i) => {
      for (const m of line.matchAll(/\.([a-z_0-9]+)\(\)/g)) {
        if (withArg.has(m[1]) && !empty.has(m[1])) bad.push(`${path.relative(APP, file)}:${i + 1} .${m[1]}()`);
      }
    });
  }
  assert.deepEqual(bad, []);
});
