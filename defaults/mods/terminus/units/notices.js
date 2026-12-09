// Terminus · a parte `notices` (pacote T1): os avisos do motor viram aviso do app e som, e entram em `svc.attention`.
// O miolo (e o contrato) está em units/notices-core.js, sem `herdr`, para os testes; aqui só se liga ao app: o toast
// e o som. A notificação do sistema com a janela escondida é do notch (decisão D8): o item da atenção diz quando
// (`system: true`, o "Só avisar").
import { notify, playSound } from "herdr";
import { createNotices } from "./notices-core.js";

export default {
  name: "notices",
  pkg: "T1",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    createNotices(svc, {
      notify: (n) => notify(n),
      playSound: (s) => playSound(s),
    });
  },
};
