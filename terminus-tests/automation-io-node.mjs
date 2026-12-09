// Terminus: o `io` do adaptador lib/automation-store.js ligado ao disco do Node, só para os testes.
// Grava como o Electron grava (tmp + rename na mesma pasta), para os testes dele valerem igual.
import fs from 'node:fs';
import path from 'node:path';

/** @param {{ withRename?: boolean }} [o] withRename: dá o `rename` opcional ao io (senão o adaptador copia). */
export function nodeAutomationsIo({ withRename = false } = {}) {
  const io = {
    readSync(file) {
      try {
        return fs.readFileSync(file, 'utf8');
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
    },
    write(file, text) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, text);
      fs.renameSync(tmp, file);
    },
  };
  if (withRename) io.rename = (from, to) => fs.renameSync(from, to);
  return io;
}
