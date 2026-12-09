// Terminus · a parte `relay` (pacote G3): o correio entre as sessões — o canal (só no dono), o `relay.json` e a
// entrega pelo executor. O miolo está em units/relay-core.js (sem `herdr` nem `terminus`, para os testes), com o
// contrato e os modos no cabeçalho; aqui só se liga ao módulo `terminus` do R1 (Rust: o canal, os processos e os
// arquivos grandes).
//
// No espelho (o Terminus em Electron aberto) o canal NUNCA abre daqui: o `relayOpen` só é chamado no dono, e numa
// prova o endereço do Electron é recusado antes (o `whoami().relay` diz qual é).
import * as host from "terminus";
import { createRelay } from "./relay-core.js";

/** O canal do Electron (a conta do `relayAddress` dele, feita pelo R1): o usuário não muda, então uma vez basta. */
let electron;
function electronAddress() {
  if (electron === undefined) {
    try {
      electron = typeof host.whoami === "function" ? host.whoami()?.relay ?? null : null;
    } catch {
      electron = null;
    }
  }
  return electron;
}

export default {
  name: "relay",
  pkg: "G3",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    createRelay(svc, {
      open: (address) => host.relayOpen(address),
      next: () => host.relayNext(),
      reply: (id, text) => host.relayReply(id, text),
      close: () => host.relayClose(),
      electronAddress,
      processTree: (pids) => host.processTree(pids),
      readTail: (path, bytes) => host.readTail(path, bytes),
      fileInfo: (path) => host.fileInfo(path),
      writeFileIf: (path, text, expected) => host.writeFileIf(path, text, expected),
    });
  },
};
