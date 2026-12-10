// Mod de teste da prova do S1 (a máquina em Rust: machine, topProcesses, killTree). O prova-s1.mjs o copia para
// <prova>/casa/mods/s1prova/main.js (troca __PROVA__). Este arquivo é .mjs só para morar em terminus-tests/e2e/s1.
// O pedido chega por um arquivo, <prova>/log/s1-cmd.json ({ k, id, ... }), lido a cada 300 ms: uma função por vez, com o
// tempo que ela levou; tudo vai para <prova>/log/s1.log. NÃO pelo `nextCommand`: na janela do app ele é um canal só para
// todos os mods (o do primeiro que importou o `herdr`, aqui o painel do Terminus) — o laço deste mod roubava os
// `terminus.op` do painel, e os `s1prova.op` iam para um canal que ninguém lia (a prova de 09/12).
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { machine, topProcesses, killTree } from "terminus";
import { theme, readTextFile, writeTextFile } from "herdr";

const LOG = "__PROVA__/log/s1.log";
const CMD = "__PROVA__/log/s1-cmd.json";
let CHAIN = Promise.resolve();
let COPIES = 0;
/** O último pedido atendido e se há um em curso (no módulo: duas cópias vivas não atendem o mesmo pedido duas vezes). */
let lastId = null;
let busy = false;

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
    else if (o.k === "dump") {
      // o retrato inteiro num arquivo da prova (para desenhar as vistas no Node com os dados de verdade)
      const svc = globalThis.__terminusService;
      await writeTextFile("__PROVA__/log/snap.json", JSON.stringify(svc && !svc.retired ? svc.snap : null), null);
      r.v = true;
    }
  } catch (e) {
    r.error = errorText(e);
  }
  r.ms = Date.now() - t0;
  await log(r);
}

export default class S1Prova extends View {
  init(_props, cx) {
    // cada cópia olha o arquivo (o app refaz a cópia quando o layout muda); o pedido é atendido uma vez só
    const copy = ++COPIES;
    cx.spawn(async () => {
      await log({ ev: "init", copy });
    });
    cx.timer.every(300, (cx) => {
      if (busy) return;
      busy = true;
      cx.spawn(async () => {
        try {
          const text = await readTextFile(CMD);
          let o = null;
          try {
            o = text ? JSON.parse(text) : null;
          } catch {
            o = null; // meio escrito: na próxima volta
          }
          if (o && o.k && o.id && o.id !== lastId) {
            lastId = o.id;
            await act(o);
          }
        } catch (e) {
          await log({ ev: "cmd-error", error: errorText(e), copy });
        } finally {
          busy = false;
        }
      });
    });
  }

  render() {
    const t = theme();
    return v_flex().id("s1prova").size_full().bg(t.background).text_color(t.foreground).p(8)
      .child(div().child("prova do S1: a máquina em Rust"));
  }
}
