// Terminus: o registro das telas (seção 3.8 do desenho das fases 3, 4 e 6). O F1 cria de uma vez a
// lista inteira, apontando para esqueletos (view/<tela>.js); cada pacote depois só preenche o arquivo
// dele, sem mexer aqui.
//
// Toda tela é uma função pura (3.9): `(t, dados, ações, { compact, width })` → o elemento, ou null
// enquanto não há o que mostrar. Assim o painel, o gerenciador e o notch (inclusive a coluna lateral
// de 404 px) usam as mesmas.
//   t       theme()
//   dados   { snap, mode, attention, now }      (o retrato, o modo de mode.js, svc.attention)
//   ações   { request(op, payload), openManager(tab), close() }

import { groupsScreen } from './view/groups-screen.js';
import { triggersScreen } from './view/triggers-screen.js';
import { modelsScreen } from './view/models-screen.js';
import { maestroScreen } from './view/maestro-screen.js';
import { machineScreen } from './view/machine-screen.js';
import { setupScreen } from './view/setup-screen.js';
import { settingsScreen } from './view/settings-screen.js';
import { groupsView } from './view/groups.js';
import { organizeView } from './view/organize.js';
import { timelineView } from './view/timeline.js';
import { memberForm } from './view/member-form.js';
import { leaderRequests } from './view/leader-requests.js';
import { reopenView } from './view/reopen.js';
import { maestroBox } from './view/maestro-box.js';
import { triggerCard } from './view/trigger-card.js';
import { queueView } from './view/queue.js';
import { sessionTools } from './view/session-tools.js';
import { attachRow } from './view/attach.js';
import { machineCard } from './view/machine-card.js';
import { groupUpdate } from './view/group-update.js';
import { agentLimits } from './view/agent-limits.js';

/** As abas do gerenciador, na ordem (o título de cada uma está em texts/manager.js). */
export const SCREENS = [
  { id: 'groups', pkg: 'G4', view: groupsScreen },
  { id: 'triggers', pkg: 'T1', view: triggersScreen },
  { id: 'models', pkg: 'T2', view: modelsScreen },
  { id: 'maestro', pkg: 'S2', view: maestroScreen },
  { id: 'machine', pkg: 'S1', view: machineScreen },
  { id: 'setup', pkg: 'S5', view: setupScreen },
  { id: 'settings', pkg: 'S7', view: settingsScreen },
];

/** A aba pelo id (`terminus.manager-<id>`, `svc.openManager(id)`); sem ela, a primeira. */
export const screenById = (id) => SCREENS.find((s) => s.id === id) ?? SCREENS[0];

/** As peças que as telas usam: de que pacote é cada uma, e onde ela aparece. */
export const PIECES = [
  { id: 'groups', pkg: 'G1', where: ['panel', 'notch'], view: groupsView },
  { id: 'organize', pkg: 'G2', where: ['manager'], view: organizeView },
  { id: 'timeline', pkg: 'G3', where: ['manager'], view: timelineView },
  { id: 'member-form', pkg: 'G5', where: ['manager'], view: memberForm },
  { id: 'leader-requests', pkg: 'G5', where: ['panel', 'notch', 'manager'], view: leaderRequests },
  { id: 'reopen', pkg: 'G6', where: ['manager'], view: reopenView },
  { id: 'maestro-box', pkg: 'G7', where: ['panel', 'notch', 'manager'], view: maestroBox },
  { id: 'trigger-card', pkg: 'T1', where: ['panel', 'notch'], view: triggerCard },
  { id: 'queue', pkg: 'T1', where: ['panel', 'manager'], view: queueView },
  { id: 'session-tools', pkg: 'T2', where: ['panel', 'notch'], view: sessionTools },
  { id: 'attach', pkg: 'T3', where: ['panel', 'notch', 'manager'], view: attachRow },
  { id: 'machine-card', pkg: 'S1', where: ['panel', 'notch'], view: machineCard },
  { id: 'group-update', pkg: 'S3', where: ['panel', 'manager'], view: groupUpdate },
  { id: 'agent-limits', pkg: 'S4', where: ['panel', 'notch'], view: agentLimits },
];
