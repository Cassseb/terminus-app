// Sonda X0-4: o escopo de módulo é compartilhado entre o painel e uma janela do mesmo mod?
// Precisa do mod de teste `sonda` na casa da prova (prova-x0/home/mods/sonda) e de um painel dele aberto
// (tab.new {mod:"sonda", props:{surface:"panel"}}). Abre a janela (openOverlay window) e compara o `evalId`
// (um sorteio feito no TOPO do módulo) e o contador de cópias do módulo.
import { doCmd, readLog, clearLog, waitFor, out, sleep } from './comum.mjs';

clearLog();
// uma cópia de painel (aba só com o mod), depois a janela
const tab = await doCmd('tab.new', { name: 'sonda-painel', mod: 'sonda', props: { surface: 'panel' }, focus: true });
await sleep(1500);
const r = await doCmd('sonda.op ' + JSON.stringify({ k: 'open-window', only: 'panel' }));
await sleep(1500);
const log = await waitFor(() => { const l = readLog(); return l.filter((x) => x.ev === 'init').length >= 2 ? l : null; }, 8000);
const inits = (log ?? readLog()).filter((x) => x.ev === 'init');
out({ tab: tab.json, openWindow: r.json, inits: inits.map(({ copy, evalId, evalAt, copiesInModule }) => ({ copy, evalId, evalAt, copiesInModule })),
  compartilhado: inits.length >= 2 && new Set(inits.map((x) => x.evalId)).size === 1 && inits.at(-1).copiesInModule >= 2 });
