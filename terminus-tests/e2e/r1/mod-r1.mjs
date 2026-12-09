// Mod de teste da prova do R1 (o módulo `terminus` em Rust: o canal do correio, os processos, a entrada,
// o núcleo e os arquivos grandes). O prova-r1.mjs o copia para <prova>/home/mods/r1prova/main.js
// (troca __PROVA__ e __CANAL__). Este arquivo é .mjs só para morar em terminus-tests/e2e/r1.
//
// - No `init`: abre o canal da prova (NUNCA o do Electron) e responde a cada pedido com o eco, o pid de
//   quem conectou e o processTree dele. O pedido `r1_silencio` fica sem resposta (o prazo do Rust).
// - Por `terminus do 'r1prova.op {json}'`: as outras funções, uma a uma. Tudo vai para <prova>/log/r1.log.
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { relayOpen, relayNext, relayReply, relayClose, relayProbe, whoami, processTree, processList, runWithInput, coreCall, readRange, writeFileIf } from "terminus";
import { theme, nextCommand, readTextFile, writeTextFile } from "herdr";

const LOG = "__PROVA__/log/r1.log";
const CANAL = "__CANAL__";
let CHAIN = Promise.resolve();
let STARTED = false;

/** Uma linha no log, uma de cada vez (as duas tarefas escrevem). */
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

async function serveRelay(cx) {
  for (;;) {
    const item = await relayNext();
    if (!item) {
      await cx.sleep(200);
      continue;
    }
    let req = null;
    try { req = JSON.parse(item.line); } catch {}
    const op = req && req.op;
    if (op === "r1_silencio") {
      await log({ ev: "silencio", id: item.id, pid: item.pid });
      continue;
    }
    let tree = null;
    try { tree = item.pid ? await processTree([item.pid]) : null; } catch (e) { tree = { error: errorText(e) }; }
    const reply = { ok: true, text: `R1 respondeu a ${op}`, op, args: (req && req.args) || null, pid: item.pid, tree, len: item.line.length };
    const delivered = relayReply(item.id, JSON.stringify(reply));
    await log({ ev: "pedido", id: item.id, op, pid: item.pid, delivered, len: item.line.length });
  }
}

async function act(o) {
  const r = { ev: "act", k: o.k, id: o.id };
  try {
    if (o.k === "whoami") r.v = whoami();
    else if (o.k === "open") r.v = relayOpen(o.address || CANAL);
    else if (o.k === "close") r.v = relayClose();
    else if (o.k === "probe") r.v = await relayProbe(o.address || CANAL);
    else if (o.k === "tree") r.v = await processTree(o.pids);
    else if (o.k === "list") {
      const all = await processList();
      r.count = all.length;
      r.v = all.filter((p) => (o.pids || []).includes(p.pid));
    } else if (o.k === "run") r.v = await runWithInput(o.cmd, o.args || [], o.o || {});
    else if (o.k === "core") r.v = await coreCall(o.method, o.params);
    else if (o.k === "write") r.v = await writeFileIf(o.path, (o.char || "x").repeat(o.chars || 1), o.expected === undefined ? null : o.expected);
    else if (o.k === "range") {
      const v = await readRange(o.path, o.offset || 0, o.bytes);
      r.v = v && { next: v.next, size: v.size, chars: v.text.length, head: v.text.slice(0, 40) };
    }
  } catch (e) {
    r.error = errorText(e);
  }
  await log(r);
}

export default class R1Prova extends View {
  init(_props, cx) {
    if (STARTED) return; // uma cópia só serve
    STARTED = true;
    cx.spawn(async (cx) => {
      await log({ ev: "init", whoami: whoami() });
      const opened = relayOpen(CANAL);
      await log({ ev: "open", address: CANAL, r: opened });
      await serveRelay(cx);
    });
    cx.spawn(async () => {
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
    return v_flex().id("r1prova").size_full().bg(t.background).text_color(t.foreground).p(8)
      .child(div().child("prova do R1: o canal do correio em Rust"))
      .child(div().child(CANAL));
  }
}
