// Mod de teste da prova do S1 (a máquina em Rust: machine, topProcesses, killTree). O prova-s1.mjs o copia para
// <prova>/casa/mods/s1prova/main.js (troca __PROVA__). Este arquivo é .mjs só para morar em terminus-tests/e2e/s1.
// Por `terminus do 's1prova.op {json}'`: uma função por vez, com o tempo que ela levou; tudo vai para <prova>/log/s1.log.
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { machine, topProcesses, killTree } from "terminus";
import { theme, nextCommand, readTextFile, writeTextFile } from "herdr";

const LOG = "__PROVA__/log/s1.log";
let CHAIN = Promise.resolve();
let STARTED = false;

function log(obj) {
  const line = JSON.stringify({ t: Date.now(), ...obj }) + "\n";
  CHAIN = CHAIN.then(async () => {
    for (let i = 0; i < 20; i++) {
      try {
        const cur = await readTextFile(LOG);
        await writeTextFile(LOG, (cur ?? "") + line, cur);
        return;
      } catch {}
    }
  });
  return CHAIN;
}

const errorText = (e) => String((e && e.message) || e);

/**
 * O retrato do serviço do Terminus (o mesmo `globalThis` da janela: service.js o guarda em `__terminusService`), só
 * lido: os limites (as janelas, de onde vieram, de quando), quantas sessões e de quando é a amostra da máquina.
 */
function snapSummary() {
  const svc = globalThis.__terminusService;
  const snap = svc && !svc.retired ? svc.snap : null;
  if (!snap) return { snap: false };
  const l = snap.limits ?? {};
  return {
    snap: true,
    windows: (l.windows ?? []).map((w) => ({ id: w.id, label: w.label, used: w.used, resetsAt: w.resetsAt, rolled: Boolean(w.rolled) })),
    source: l.source ?? null,
    observedAt: l.observedAt ?? null,
    note: l.note ?? null,
    others: (l.others ?? []).length,
    sessions: (snap.sessions ?? []).length,
    machineAt: snap.machine?.at ?? null,
    machineWorst: snap.machine?.worst ?? null,
  };
}

async function act(o) {
  const r = { ev: "act", k: o.k, id: o.id };
  const t0 = Date.now();
  try {
    if (o.k === "machine") r.v = await machine();
    else if (o.k === "top") r.v = await topProcesses(o.n || 0);
    else if (o.k === "kill") r.v = await killTree(o.pid);
    else if (o.k === "ping") r.v = true;
    else if (o.k === "snap") r.v = snapSummary();
  } catch (e) {
    r.error = errorText(e);
  }
  r.ms = Date.now() - t0;
  await log(r);
}

export default class S1Prova extends View {
  init(_props, cx) {
    if (STARTED) return;
    STARTED = true;
    cx.spawn(async () => {
      await log({ ev: "init" });
      for (;;) {
        const c = await nextCommand();
        let o = null;
        try { o = JSON.parse(c.slice(c.indexOf("{"))); } catch (e) { await log({ ev: "cmd-error", error: errorText(e), head: c.slice(0, 60) }); }
        if (o && o.k) await act(o);
      }
    });
  }

  render() {
    const t = theme();
    return v_flex().id("s1prova").size_full().bg(t.background).text_color(t.foreground).p(8)
      .child(div().child("prova do S1: a máquina em Rust"));
  }
}
