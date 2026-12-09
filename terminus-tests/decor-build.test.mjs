// Terminus: as edições conferidas do G2 em scripts/terminus_build.rs (DECOR_EDITS, entre as marcas "G2 begin" e
// "G2 end"). O Rust só compila na CI; aqui o Node faz o mesmo que o build faz com elas: cada trecho a trocar tem de
// existir UMA vez no mod do Herdr (se o Herdr mexer ali, o teste falha como o build falharia), a troca tem de dar JavaScript
// válido nas duas línguas (en e pt-BR) e o que a edição usa (`shared`, o leitor `terminusDecor`) tem de existir no arquivo.
// Roda com: node --test terminus-tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUST = fs.readFileSync(path.join(APP, 'scripts', 'terminus_build.rs'), 'utf8').replace(/\r\n/g, '\n');

/** As edições do bloco do G2: [arquivo, de, para]. */
function decorEdits() {
  const begin = RUST.indexOf('// ── G2 begin');
  const end = RUST.indexOf('// ── G2 end');
  assert.ok(begin >= 0 && end > begin, 'as marcas "G2 begin" e "G2 end" não estão em terminus_build.rs');
  const block = RUST.slice(begin, end);
  const out = [];
  const re = /\(\s*"([^"]+)",\s*r##"([\s\S]*?)"##,\s*r##"([\s\S]*?)"##,\s*\)/g;
  for (let m; (m = re.exec(block)); ) out.push([m[1], m[2], m[3]]);
  return out;
}

const read = (rel) => fs.readFileSync(path.join(APP, rel), 'utf8').replace(/\r\n/g, '\n');

test('o bloco do G2 tem as 7 edições e o laço do build as aplica depois das do Herdr', () => {
  const edits = decorEdits();
  assert.equal(edits.length, 7);
  assert.deepEqual([...new Set(edits.map(([f]) => f))].sort(), ['defaults/mods/sheet-side/agents.js', 'defaults/mods/sheet-side/spaces.js', 'defaults/mods/sheet-tabs/main.js']);
  assert.match(RUST, /for \(target, from, to\) in EDITS\.iter\(\)\.chain\(DECOR_EDITS\.iter\(\)\)/);
  // a mesma checagem do build para cada trecho
  assert.match(RUST, /assert!\(edited\.contains\(from\)/);
});

test('cada trecho existe UMA vez no mod do Herdr, e nenhum sai de dentro de outra edição (as do build nem as do G2)', () => {
  const edits = decorEdits();
  const files = new Map();
  for (const [file, from, to] of edits) {
    const text = files.get(file) ?? read(file);
    const first = text.indexOf(from);
    assert.ok(first >= 0, `${file}: o trecho sumiu do Herdr; ajuste o bloco do G2:\n${from}`);
    assert.equal(text.indexOf(from, first + 1), -1, `${file}: o trecho aparece mais de uma vez:\n${from}`);
    files.set(file, text.replace(from, to));
  }
  // as edições do build (EDITS) que mexem nos mesmos arquivos têm âncoras próprias: continuam inteiras depois das do G2
  const tabs = files.get('defaults/mods/sheet-tabs/main.js');
  for (const anchor of ['const enabled = shared("workspace.panels") ?? ["files", "changes"];', 'const panelWidths = (enabled.includes("files") ? 64 : 0)']) {
    assert.ok(tabs.includes(anchor), `as edições do G2 comeram uma âncora do EDITS: ${anchor}`);
  }
});

for (const language of ['en', 'pt-BR']) {
  test(`o resultado é JavaScript válido em ${language}, com o leitor e o shared no lugar`, () => {
    const edits = decorEdits();
    const byFile = new Map();
    for (const [file, from, to] of edits) {
      const text = byFile.get(file) ?? read(file);
      byFile.set(file, text.replace(from, to));
    }
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-decor-'));
    try {
      for (const [file, text] of byFile) {
        const out = text.replaceAll('__TERMINUS_LANGUAGE__', language);
        assert.ok(!out.includes('__TERMINUS_LANGUAGE__'));
        // o leitor está definido uma vez, e o `shared` vem do herdr
        assert.equal(out.match(/const terminusDecor = /g)?.length, 1, `${file}: o leitor terminusDecor`);
        assert.match(out, /import \{[^}]*\bshared\b[^}]*\} from "herdr";/, `${file}: sem o shared`);
        // a língua: o texto dos tooltips
        assert.ok(out.includes(`"${language}" === "pt-BR"`), `${file}: a língua não entrou`);
        const f = path.join(tmp, `${path.basename(path.dirname(file))}-${path.basename(file)}.mjs`);
        fs.writeFileSync(f, out);
        const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
        assert.equal(r.status, 0, `${file} (${language}) não é JavaScript válido:\n${r.stderr}`);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
}

test('o que as edições desenham é o que o decor.js publica (as chaves do shared)', async () => {
  // as três edições leem shared("terminus.decor") por spaces, terminals e tabs
  const edits = decorEdits().map(([, , to]) => to).join('\n');
  const { DECOR_KEY, EMPTY_DECOR } = await import('../defaults/mods/terminus/decor.js');
  assert.equal(DECOR_KEY, 'terminus.decor');
  for (const key of Object.keys(EMPTY_DECOR)) assert.ok(edits.includes(`shared("${DECOR_KEY}")?.${key}`), `nenhuma edição lê ${key}`);
  // os campos que elas usam
  for (const field of ['.color', '.leader', '.handle', '.name']) assert.ok(edits.includes(`terminusDecor`) && edits.includes(field), field);
});
