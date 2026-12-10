// Terminus · a parte `agents` (pacote S4): Codex, OpenCode e Antigravity — as sessões, as respostas e os limites deles.
// O miolo está em units/agents-core.js e os leitores em units/agents-read.js (sem `herdr` nem `terminus`, para os
// testes), com o contrato e os modos no cabeçalho; aqui só se liga ao app e ao módulo `terminus` do R1 (os processos
// e seus pais, os trechos de arquivo, a gravação condicionada).
import { home, terminals, exec } from "herdr";
import * as host from "terminus";
import * as fs from "fs/promises";
import { platformOf } from "../paths.js";
import { createAgents } from "./agents-core.js";

export default {
  name: "agents",
  pkg: "S4",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    const where = home();
    const platform = platformOf(where);
    const windows = platform === "win32";
    const sep = windows ? "\\" : "/";
    // o CODEX_HOME, se o R1 um dia o disser (hoje o `whoami` só traz as pastas do Claude e do Terminus): sem ele, ~/.codex*
    let codexHome = null;
    try {
      codexHome = typeof host.whoami === "function" ? host.whoami()?.env?.CODEX_HOME ?? null : null;
    } catch {
      codexHome = null;
    }
    createAgents(svc, {
      read: {
        windows,
        platform,
        home: where,
        codexHome,
        join: (...parts) => parts.join(sep),
        listDir: async (dir) => {
          try {
            return await fs.readdir(dir);
          } catch {
            return null;
          }
        },
        listFiles: (dir) => host.listFiles(dir).catch(() => null),
        fileInfo: (path) => host.fileInfo(path).catch(() => null),
        readTail: (path, bytes) => host.readTail(path, bytes).catch(() => null),
        readRange: (path, offset, bytes) => host.readRange(path, offset, bytes).catch(() => null),
        processTree: (pids) => host.processTree(pids).catch(() => ({})),
        processes: (pids) => host.processes(pids).catch(() => ({})),
        exec: (cmd, args, opts = {}) => exec(cmd, args, opts),
      },
      processList: () => host.processList(),
      terminals: () => terminals(),
      writeFileIf: (path, text, expected) => host.writeFileIf(path, text, expected),
      // só os arquivos que esta parte deixou (o pedido ao plugin do OpenCode e a resposta dele): o mod não apaga sozinho
      removeFile: (path) => (windows ? exec("cmd", ["/d", "/c", "del", "/f", "/q", path], { timeout: 5000 }) : exec("rm", ["-f", path], { timeout: 5000 })),
    });
  },
};
