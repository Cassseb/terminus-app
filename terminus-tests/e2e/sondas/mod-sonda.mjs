// Mod de teste das sondas X0 (4, 6, 7). O monta-prova.mjs o copia para <prova>/home/mods/sonda/main.js (troca __PROVA__).
// (Este arquivo é .mjs só para morar em terminus-tests/e2e/sondas; na prova ele é o main.js do mod.)
// Cada cópia anota no log o que vê; o resultado das ações também.
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { readTail, fileInfo } from "terminus";
import { theme, props, nextCommand, readTextFile, writeTextFile, openOverlay, closeOverlay, run, spaces, terminals } from "herdr";

const LOG = "__PROVA__/log/sonda.log";
// escopo de módulo: se o módulo é compartilhado, EVAL_ID é o mesmo em todas as cópias e COPIES sobe
const EVAL_ID = Math.random().toString(36).slice(2, 8);
const EVAL_AT = Date.now();
let COPIES = 0;
let LOG_CHAIN = Promise.resolve();

export function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}

async function appendLog(obj) {
  const line = JSON.stringify({ t: Date.now(), ...obj }) + "\n";
  for (let i = 0; i < 20; i++) {
    try {
      const cur = await readTextFile(LOG);
      await writeTextFile(LOG, (cur ?? "") + line, cur);
      return;
    } catch (e) {
      if (i === 19) return;
    }
  }
}

export default class Sonda extends View {
  init(_props, cx) {
    COPIES += 1;
    this.n = COPIES;
    this.surface = props()?.surface ?? "?";
    this.label = `${this.surface}#${this.n}`;
    this.received = 0;
    cx.spawn(async (cx) => {
      await appendLog({ ev: "init", copy: this.label, evalId: EVAL_ID, evalAt: EVAL_AT, copiesInModule: COPIES, props: props() });
      for (;;) {
        const c = await nextCommand();
        this.received += 1;
        const info = { ev: "cmd", copy: this.label, evalId: EVAL_ID, len: c.length, hash: fnv(c), head: c.slice(0, 60), tail: c.slice(-40) };
        let o = null;
        try { o = JSON.parse(c.slice(c.indexOf("{"))); } catch (e) { info.parseError = String(e); }
        info.parsed = o !== null;
        await appendLog(info);
        // só a cópia que atende (o="host") age; as outras só anotam o recebimento
        if (o && o.k && (o.only == null || o.only === this.surface)) {
          try {
            await this.act(o, cx);
          } catch (e) {
            await appendLog({ ev: "act-error", copy: this.label, k: o.k, error: String(e && e.message || e) });
          }
        }
        cx.notify();
      }
    });
  }

  async act(o, cx) {
    if (o.k === "open-window") {
      const id = openOverlay({ mod: "sonda", kind: "window", key: "sonda-win", props: { surface: "window" }, width: 320, height: 180 });
      await appendLog({ ev: "act", k: o.k, overlay: id });
    } else if (o.k === "write") {
      const text = (o.char ?? "a").repeat(o.chars ?? 10);
      const r = { ev: "act", k: "write", path: o.path, chars: text.length };
      try {
        const cur = await readTextFile(o.path);
        r.curNull = cur === null;
        await writeTextFile(o.path, text, cur);
        r.ok = true;
      } catch (e) {
        r.ok = false;
        r.error = String(e && e.message || e);
      }
      await appendLog(r);
    } else if (o.k === "read") {
      const r = { ev: "act", k: "read", path: o.path };
      try {
        const v = await readTextFile(o.path);
        r.len = v === null ? null : v.length;
      } catch (e) {
        r.error = String(e && e.message || e);
      }
      await appendLog(r);
    } else if (o.k === "tail") {
      const r = { ev: "act", k: "tail", path: o.path, bytes: o.bytes };
      try {
        const v = await readTail(o.path, o.bytes);
        r.len = v === null ? null : v.length;
        r.info = await fileInfo(o.path);
      } catch (e) {
        r.error = String(e && e.message || e);
      }
      await appendLog(r);
    } else if (o.k === "stale") {
      const r = { ev: "act", k: "stale", path: o.path };
      try {
        await writeTextFile(o.path, "x", "isto-nao-e-o-conteudo");
        r.ok = true;
      } catch (e) {
        r.ok = false;
        r.error = String(e && e.message || e);
      }
      await appendLog(r);
    } else if (o.k === "snapshot") {
      await appendLog({ ev: "act", k: "snapshot", spaces: JSON.stringify(spaces()).slice(0, 1500) });
    } else if (o.k === "run") {
      const r = run(o.name, o.args ?? {});
      await appendLog({ ev: "act", k: "run", name: o.name, r: r === undefined ? "undefined" : r });
    }
  }

  render(cx) {
    const t = theme();
    return v_flex().id("sonda").size_full().bg(t.background).text_color(t.foreground).p(8)
      .child(div().child(`sonda ${this.label}`))
      .child(div().child(`eval ${EVAL_ID} copias ${COPIES}`))
      .child(div().child(`recebidos ${this.received}`));
  }
}
