// Terminus: o relógio do painel. A cada 2 s o motor (engine.js) relê o que
// mudou e entrega o retrato novo à tela. Um tique só por vez: se um demora, o
// próximo espera.

import { createStore } from './engine.js';
import { createIo } from './io.js';

const TICK_MS = 2000;

/** Liga o motor; `onSnapshot(snap, cx)` recebe cada retrato. */
export function start(cx, onSnapshot) {
  const store = createStore(createIo());
  let busy = false;
  const run = (cx) => {
    if (busy) return;
    busy = true;
    cx.spawn(async (cx) => {
      try {
        onSnapshot(await store.tick(Date.now()), cx);
      } catch (e) {
        console.log(`terminus: ${e?.message ?? e}`);
      } finally {
        busy = false;
      }
    });
  };
  run(cx);
  cx.timer.every(TICK_MS, (cx) => run(cx));
}
