// Terminus · a parte `updates` (pacote S3): o resumo dos grupos (Atualizações) — o Maestro lê cada grupo e diz o objetivo
// de agora, o status e o próximo passo de cada terminal, no cartão do grupo. O miolo, com o contrato, está em
// units/updates-core.js (sem `herdr`, para os testes); aqui só se liga o aviso do app. O Maestro (units/maestro.js)
// roda antes e faz o `claude -p`; com o Terminus (Electron) aberto ele fica desligado (D7) e esta parte não roda.
import { notify } from "herdr";
import { createUpdates } from "./updates-core.js";

export default {
  name: "updates",
  pkg: "S3",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    createUpdates(svc, {
      // o toast do app; o aviso do sistema com a janela escondida fica com o notch (decisão D8)
      notify: (n) => notify(n),
    });
  },
};
