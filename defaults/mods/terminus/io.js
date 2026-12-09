// Terminus: onde o motor (engine.js) lê, no app. Os caminhos vêm de paths.js: os do Terminus em Electron
// (paths.mjs dele, via lib/paths.js) — os feeds da statusline, o state.json — ou os próprios do app,
// conforme o modo (mode.js). Tudo é lido pelo módulo "terminus" (src/terminus_host.rs): o fim de um
// arquivo sem carregar o resto e sem o teto de 1 MB do readTextFile.
//
//   createIo({ mode?, typed? })  `mode`: o retrato de decideMode (mode.js); sem ele, as pastas do Electron,
//                              como as fases 1 e 2 sempre leram. `typed`: o que o executor digitou (executor.js),
//                              para o engine.js não tomar o texto do Terminus por resposta sua.

import { home, hc, terminals, terminalRows, writeTextFile } from 'herdr';
import { readTail, fileInfo, listFiles, processes } from 'terminus';
import * as fs from 'fs/promises';
import { createTerm } from './term.js';
import { createPaths } from './paths.js';

/** Um arquivo inteiro de até 16 MB (o ~/.claude.json passa de 1 MB). */
const WHOLE = 16 << 20;

export function createIo({ mode = null, typed = null } = {}) {
  const where = createPaths({ home: home() });
  return {
    windows: where.windows,
    join: where.join,
    paths: where.forMode(mode),
    /** As pastas e o canal, para quem precisa de mais que os arquivos (o serviço, o doutor). */
    where,
    typed,
    readText: (path) => readTail(path, WHOLE).catch(() => null),
    readTail: (path, bytes) => readTail(path, bytes).catch(() => null),
    fileInfo: (path) => fileInfo(path).catch(() => null),
    listFiles: (dir) => listFiles(dir).catch(() => null),
    listDir: async (dir) => {
      try {
        return await fs.readdir(dir);
      } catch {
        return null;
      }
    },
    processes: (pids) => processes(pids).catch(() => ({})),
    fetchJson: async (url) => {
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      return r.ok ? r.json() : null;
    },
    /** Para o jsonfile.js: as chamadas do app como são (o erro de verdade chega, sem virar "não existe"). */
    fileHost: { readTail, fileInfo, write: (path, text, expected) => writeTextFile(path, text, expected) },
    // O terminal de cada sessão (term.js): a aba onde ela roda, a tela e as teclas.
    term: createTerm({
      terminals,
      rows: viewRows,
      // `hc()` roda o núcleo deste app (o tm)
      tm: (args) => hc(args),
    }),
  };
}

/** As últimas linhas da tela pela própria aba (sem processo novo); null quando ela não está à vista. */
function viewRows(address, height) {
  const head = terminalRows(address, 0, 0);
  if (!head) return null;
  const n = Math.min(height, 128);
  const got = terminalRows(address, Math.max(0, head.total - n), n);
  // a célula vazia é um espaço na tela: sem ele, as colunas das opções se juntariam
  return got ? got.rows.map((row) => row.cells.map((c) => c.text || ' ').join('').replace(/\s+$/, '')) : null;
}
