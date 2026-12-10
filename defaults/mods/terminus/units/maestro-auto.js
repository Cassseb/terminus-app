// Terminus · a parte `maestro-auto` (pacote S2): o assistente master — o diagnóstico, o conflito, a triagem, o revisor,
// o loop e a permissão explicada, todas desligadas de saída, com os tetos e a medição do Maestro (G7). O miolo, com o
// contrato, está em units/maestro-auto-core.js (sem `herdr`, para os testes); as regras são as do main.mjs do Electron,
// literais, em lib/assistant-main.js. Aqui só se liga ao app: o `exec` (o `git diff` do Revisor), o aviso e o som.
// Com o Terminus (Electron) aberto, nada daqui roda (decisões D1 e D7): só se mostra o que ele gravou.
import { exec, notify, playSound } from "herdr";
import { createMaestroAuto } from "./maestro-auto-core.js";

export default {
  name: "maestro-auto",
  pkg: "S2",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    createMaestroAuto(svc, {
      exec: (cmd, args, o) => exec(cmd, args, o),
      // o toast do app; o aviso do sistema com a janela escondida fica com o notch (decisão D8)
      notify: (n) => notify(n),
      playSound: (s) => playSound(s),
    });
  },
};
