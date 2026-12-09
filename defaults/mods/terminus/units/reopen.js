// Terminus · a parte `reopen` (pacote G6): reabrir as sessões fechadas dos grupos, sempre numa aba do
// espaço do grupo (decisão D6). O miolo está em units/reopen-core.js (sem `herdr`, para rodar nos
// testes); aqui só se liga ao app: as abas e os espaços, o `tab.new` e o `run` do agente. O contrato das
// partes está em units.js; o do que esta parte expõe, no cabeçalho do reopen-core.js.
import { run, terminals, spaces, focused, knownAgents, home } from "herdr";
import { createReopen } from "./reopen-core.js";

export default {
  name: "reopen",
  pkg: "G6",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    createReopen(svc, {
      now: () => Date.now(),
      terminals: () => terminals(),
      spaces: () => spaces(),
      // o último recurso para o grupo todo fechado e sem espaço próprio: o que está à vista (nunca o de outra máquina)
      shownSpace: () => spaces().find((s) => s.active && !s.machine)?.id ?? (focused()?.space && !focused().space.includes("/") ? focused().space : null),
      // `focus: false`: a aba nasce no espaço pedido sem mudar o que o dono está vendo (sonda X0-5)
      openTab: ({ space, folder, argv, name }) => run("tab.new", { space, folder, argv, name, focus: false }),
      // o `run` do programs.json (o dono pode ter outro `claude`; o Codex roda com `--no-daemon`)
      agentRun: async (key) => {
        try {
          return (await knownAgents()).find((a) => a.key === key)?.run ?? null;
        } catch {
          return null;
        }
      },
      homeDir: home(),
    });
  },
};
