// Terminus · a parte `ledger` (pacote S8): o livro-razão — o custo de cada sessão em fatias de 5 min —, SÓ NO DONO.
// O miolo (e o contrato) está em units/ledger-core.js, sem `terminus`, para os testes; aqui só se liga ao app: a
// passada em Rust (src/terminus_ledger.rs: `ledgerPass`, `ledgerForget`, pelo módulo `terminus`).
import * as terminus from "terminus";
import { createLedger } from "./ledger-core.js";

export default {
  name: "ledger",
  pkg: "S8",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    createLedger(svc, {
      // um app sem o Rust da S8 não tem as funções: a parte avisa uma vez e fica parada
      pass: typeof terminus.ledgerPass === "function" ? (root, cacheFile) => terminus.ledgerPass(root, cacheFile) : null,
      forget: typeof terminus.ledgerForget === "function" ? () => terminus.ledgerForget() : null,
    });
  },
};
