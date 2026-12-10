// Terminus: o recopiador (terminus-tests/electron-sync.mjs) grava cada cópia com o fim de linha que ela já tinha. No
// checkout do Windows (core.autocrlf) as cópias têm CRLF; regravá-las em LF as marcava todas como mudadas sem mudar
// nada (a S2 viu 53 arquivos assim). CRLF fica CRLF, LF fica LF, o arquivo novo nasce com \n, o que é igual nem é
// tocado, e o sha256 (do texto com \n) é o mesmo nos dois.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withEolOf, writeKeepingEol, sha256 } from './electron-sync.mjs';

test('o texto com o fim de linha do arquivo que já existe', () => {
  assert.equal(withEolOf('a\r\nb\r\n', 'x\ny\n'), 'x\r\ny\r\n');
  assert.equal(withEolOf('a\nb\n', 'x\r\ny\n'), 'x\ny\n');
  assert.equal(withEolOf(null, 'x\r\ny\n'), 'x\ny\n', 'arquivo novo: \\n');
  assert.equal(withEolOf('sem quebra', 'x\ny'), 'x\ny');
  assert.equal(sha256(withEolOf('a\r\n', 'x\ny\n')), sha256('x\ny\n'), 'o sha256 não depende do fim de linha');
});

test('gravar mantém CRLF e LF, cria o novo com \\n e não toca no que é igual', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-eol-'));
  try {
    const crlf = path.join(dir, 'crlf.js');
    const lf = path.join(dir, 'lf.js');
    const fresh = path.join(dir, 'novo', 'novo.js');
    fs.writeFileSync(crlf, '// velho\r\nconst a = 1;\r\n');
    fs.writeFileSync(lf, '// velho\nconst a = 1;\n');
    writeKeepingEol(crlf, '// novo\nconst a = 2;\n');
    writeKeepingEol(lf, '// novo\nconst a = 2;\n');
    writeKeepingEol(fresh, '// novo\nconst a = 2;\n');
    assert.equal(fs.readFileSync(crlf, 'utf8'), '// novo\r\nconst a = 2;\r\n');
    assert.equal(fs.readFileSync(lf, 'utf8'), '// novo\nconst a = 2;\n');
    assert.equal(fs.readFileSync(fresh, 'utf8'), '// novo\nconst a = 2;\n');
    // o mesmo conteúdo (só o fim de linha diferente no que chega): o arquivo nem é regravado
    const old = new Date(Date.now() - 3600e3);
    fs.utimesSync(crlf, old, old);
    writeKeepingEol(crlf, '// novo\nconst a = 2;\n');
    assert.equal(Math.floor(fs.statSync(crlf).mtimeMs / 1000), Math.floor(old.getTime() / 1000), 'igual: não tocado');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
