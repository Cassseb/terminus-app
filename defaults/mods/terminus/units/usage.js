// Terminus · a parte `usage` (pacote S8): a consulta de uso da Anthropic, o histórico dos limites e as fases por
// conta, no state.json do modo — SÓ NO DONO (a prova com pasta própria, ou a aposentadoria). O miolo (e o contrato)
// está em units/usage-core.js, sem `herdr`, para os testes; aqui só se liga ao app:
//
//   ler       a credencial do Claude Code e o arquivo de reprodução da prova: `readTail` do módulo terminus (na pasta
//             pessoal; o arquivo da credencial é pequeno)
//   state.json  pelo jsonfile.js sobre `readTail`/`fileInfo` e o `writeTextFile` do app (só grava se o arquivo ainda
//             é o que se leu), como o apelido (view/session-tools.js)
//   consultar o `fetch` do app (o mesmo pedido do Electron: Authorization, anthropic-beta, User-Agent)
//   no Mac    o `security find-generic-password` pelo `exec` (o Keychain, como o Electron), só se o arquivo não tem
import { exec, home, updates, writeTextFile } from "herdr";
import { readTail, fileInfo } from "terminus";
import { createUsage, userAgentFor } from "./usage-core.js";
import { platformOf } from "../paths.js";

/** O arquivo da credencial e o da reprodução são pequenos: até 1 MB. */
const SMALL = 1 << 20;

export default {
  name: "usage",
  pkg: "S8",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    const platform = platformOf(home());
    let version = null;
    try {
      version = String(updates()?.app?.version ?? "") || null;
    } catch {
      version = null;
    }
    createUsage(svc, {
      readText: (path) => readTail(path, SMALL),
      fileHost: { readTail, fileInfo, write: (path, text, expected) => writeTextFile(path, text, expected) },
      writeText: (path, text) => writeTextFile(path, text, null),
      fetch: (url, o) => fetch(url, o),
      run: (cmd, args, o) => exec(cmd, args, o),
      platform,
      userAgent: userAgentFor(platform, version),
    });
  },
};
