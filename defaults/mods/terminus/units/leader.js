// Terminus · a parte `leader` (pacote G5): as ferramentas do líder (`terminus_persona`, `terminus_open`,
// `terminus_close`) e os pedidos dele. O miolo está em units/leader-core.js (sem `herdr`, para os testes), com o
// contrato no cabeçalho; aqui só se liga ao app: o aviso do pedido novo e o fechar da aba do ajudante.
import { run, notify } from "herdr";
import { createLeader } from "./leader-core.js";

export default {
  name: "leader",
  pkg: "G5",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    createLeader(svc, {
      // o toast do app; o aviso do sistema com a janela escondida fica com o notch (decisão D8)
      notify: ({ title, body }) => notify({ title, body, level: "warning" }),
      kill: async (address) => {
        try {
          run("terminal.kill", { terminal: address });
          return { ok: true };
        } catch (e) {
          return { error: String(e?.message ?? e) };
        }
      },
    });
  },
};
