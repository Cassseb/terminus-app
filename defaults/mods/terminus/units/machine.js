// Terminus · a parte `machine` (pacote S1): a máquina — a amostra a cada 5 s, meia hora de histórico, os avisos
// do episódio crítico e o "O que pesa" com o fechar. O miolo (e o contrato: svc.machine, os pedidos e o que vai
// no retrato) está em units/machine-core.js, sem `herdr`; aqui só se liga ao app: a medida e os processos em Rust
// (src/terminus_machine.rs, pelo módulo `terminus`), a linha de comando (`exec`), o aviso e o som, e o arquivo
// das preferências (<pasta do app>/terminus/machine.json, nosso: vale em qualquer modo).
//
// Roda nos três modos: medir a máquina não toca nos arquivos do Electron. Com o Electron aberto, quem AVISA é
// ele (a parte só mede e mostra); sozinho (ou em prova, com `test: true`), avisa o app.
import { exec, notify, playSound, home, appHome, writeTextFile } from "herdr";
import * as terminus from "terminus";
import { createJsonFile } from "../jsonfile.js";
import { platformOf } from "../paths.js";
import { createMachine, cmdLineCommand, parseCmdLines } from "./machine-core.js";

/** O nome do arquivo das preferências, na pasta do app novo. */
export function prefsPath(homeDir = home(), appDir = appHome()) {
  const sep = platformOf(homeDir) === "win32" ? "\\" : "/";
  return [appDir, "terminus", "machine.json"].join(sep);
}

export default {
  name: "machine",
  pkg: "S1",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    const prefsFile = createJsonFile({
      path: prefsPath(),
      host: { readTail: terminus.readTail, fileInfo: terminus.fileInfo, write: (path, text, expected) => writeTextFile(path, text, expected) },
      empty: () => null,
      log: svc.log ?? (() => {}),
    });
    createMachine(svc, {
      host: { machine: terminus.machine, topProcesses: terminus.topProcesses, killTree: terminus.killTree },
      cmdLines: async (pids, platform) => {
        if (!pids.length) return new Map();
        const { cmd, args } = cmdLineCommand(platform, pids);
        const r = await exec(cmd, args, { timeout: 20_000 });
        return parseCmdLines(platform, r?.stdout);
      },
      notify: (n) => notify(n),
      playSound: (s) => playSound(s),
      prefsFile,
    });
  },
};
