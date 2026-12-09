// Terminus: o registro de todas as partes do serviço (seção 3.8 do desenho das fases 3, 4 e 6). O F1
// cria de uma vez a lista inteira, apontando para esqueletos (units/<parte>.js); cada pacote depois só
// preenche o arquivo dele, sem mexer aqui.
//
// Uma parte é `export default { name, pkg, start(svc) }`. O serviço chama `start(svc)` uma vez por
// versão do código, na ordem desta lista, quando a primeira cópia do mod abre. O `start` só liga: o
// trabalho (que chama o app e leva tempo) vai pelo que o serviço dá, e roda sempre na cópia anfitriã:
//
//   svc.on('snapshot' | 'mode' | 'attention' | 'answered' | 'host' | 'config' | 'engine' | 'op', fn)
//   svc.every(ms, async ({ cx, sleep, svc }) => …, nome)     uma tarefa periódica (uma por vez)
//   svc.handle(op, async (payload, { cx, sleep, svc, from }) => …)   um pedido que a parte atende
//   svc.request(op, payload) → Promise                       pedir a outra parte (ou ao serviço)
//   svc.lane(async ({ cx, sleep }) => …) → Promise            a digitação única (o executor já a usa)
//   svc.executor                                             o executor (executor.js): run, deliver
//   svc.attend(fonte, itens)                                 o que pede você (svc.attention)
//   svc.onCommand(nome, (resto, { from }) => …)              um `terminus.<nome>` (uma vez, por mais cópias à vista)
//   svc.snap, svc.mode, svc.config, svc.io, svc.typed, svc.sleep, svc.tell, svc.openManager, svc.log
//
// O modo (svc.mode, de mode.js) diz o que cada parte pode: no espelho nada grava nos arquivos do
// Electron e nada roda sozinho (decisão D1); a parte confere antes de agir.

import automation from './units/automation.js';
import decor from './units/decor.js';
import relay from './units/relay.js';
import members from './units/members.js';
import personas from './units/personas.js';
import roles from './units/roles.js';
import leader from './units/leader.js';
import reopen from './units/reopen.js';
import maestro from './units/maestro.js';
import notices from './units/notices.js';
import attachments from './units/attachments.js';
import machine from './units/machine.js';
import maestroAuto from './units/maestro-auto.js';
import updates from './units/updates.js';
import agents from './units/agents.js';
import doctor from './units/doctor.js';
import usage from './units/usage.js';
import ledger from './units/ledger.js';
import look from './units/look.js';
import takeover from './units/takeover.js';

/** As partes, na ordem em que ligam. */
export const UNITS = [
  automation,
  decor,
  relay,
  members,
  personas,
  roles,
  leader,
  reopen,
  maestro,
  notices,
  attachments,
  machine,
  maestroAuto,
  updates,
  agents,
  doctor,
  usage,
  ledger,
  look,
  takeover,
];
