// Terminus: onde o motor (engine.js) lê, no app. Os caminhos são os do
// Terminus em Electron (paths.mjs dele): os feeds da statusline e o state.json.
// Tudo é lido pelo módulo "terminus" (src/terminus_host.rs): o fim de um
// arquivo sem carregar o resto e sem o teto de 1 MB do readTextFile.

import { home, hc, terminals, terminalRows } from 'herdr';
import { readTail, fileInfo, listFiles, processes } from 'terminus';
import * as fs from 'fs/promises';
import { createTerm } from './term.js';

/** Um arquivo inteiro de até 16 MB (o ~/.claude.json passa de 1 MB). */
const WHOLE = 16 << 20;

export function createIo() {
  const h = home();
  const windows = /^[A-Za-z]:[\\/]/.test(h) || h.startsWith('\\\\');
  const mac = !windows && h.startsWith('/Users/');
  const sep = windows ? '\\' : '/';
  const join = (...parts) => parts.join(sep);
  // Onde o Terminus em Electron guarda o que é dele (app.getPath('userData')) e os feeds.
  const data = windows ? join(h, 'AppData', 'Local', 'Terminus') : mac ? join(h, 'Library', 'Application Support', 'Terminus') : join(h, '.local', 'state', 'terminus');
  const config = windows ? join(h, 'AppData', 'Roaming', 'Terminus') : mac ? join(h, 'Library', 'Application Support', 'Terminus') : join(h, '.config', 'Terminus');
  return {
    windows,
    join,
    paths: {
      feeds: join(data, 'feed'),
      assistant: join(data, 'assistant'),
      sessions: join(h, '.claude', 'sessions'),
      projects: join(h, '.claude', 'projects'),
      claudeJson: join(h, '.claude.json'),
      claudeSettings: join(h, '.claude', 'settings.json'),
      electronState: join(config, 'state.json'),
      ledger: join(data, 'ledger.json'),
      // a skill das perguntas que o Terminus instala (o lembrete do formato só vale com ela)
      skill: join(h, '.claude', 'skills', 'terminus-perguntas', 'SKILL.md'),
    },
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
