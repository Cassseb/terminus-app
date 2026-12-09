// Terminus · a parte `members` (pacote G5): abrir membro novo numa aba do espaço do grupo e juntá-lo ao grupo
// quando ele aparece. O miolo está em units/members-core.js (sem `herdr`, para os testes), com as portas do G5
// para o G1, o G2, o G3 e o R1 no cabeçalho; aqui só se liga ao app.
import { run, terminals, spaces, knownAgents } from "herdr";
import * as host from "terminus";
import { createMembers } from "./members-core.js";

export default {
  name: "members",
  pkg: "G5",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    createMembers(svc, {
      // `focus: false`: a aba nasce no espaço do grupo sem mudar o que o dono está vendo (sonda X0-5)
      openTab: ({ space, folder, argv, name }) => run("tab.new", { ...(space ? { space } : {}), folder, argv, name, focus: false }),
      run: (command, args) => run(command, args),
      // o do R1 (`coreCall` no módulo `terminus`), quando ele chegar: abrir com o ambiente da prova
      coreCall: typeof host.coreCall === "function" ? (method, params) => host.coreCall(method, params) : null,
      terminals: () => terminals(),
      spaces: () => spaces(),
      knownAgents: () => knownAgents(),
      // a pasta existe? null quando não dá para saber (o módulo só olha dentro da pasta pessoal)
      folderExists: async (path) => {
        try {
          return Boolean(await host.fileInfo(path));
        } catch {
          return null;
        }
      },
    });
  },
};
