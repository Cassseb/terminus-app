// Terminus · a parte `ledger` (pacote S8) no que é lógica, sem `terminus` (os testes ligam um Rust de mentira;
// units/ledger.js liga o app): o livro-razão — o custo de cada sessão em fatias de 5 min, dos transcripts do Claude
// Code —, que o Terminus em Electron monta numa thread (src/main/ledger-worker.mjs) e grava no ledger.json.
//
// SÓ NO DONO (decisão D1). Com o Electron aberto, quem lê os transcripts e grava o ledger.json é ele, e o motor só
// lê o arquivo dele (engine.js, como sempre). No dono, a cada 15 s (o `EVERY_MS` do worker), uma passada do Rust
// (src/terminus_ledger.rs, `ledgerPass`): a primeira lê tudo o que é dos últimos 8 dias (1,4 GB nesta máquina: em
// QuickJS não cabe, o app dá 500 ms a cada continuação; em Rust, segundos numa thread), as outras só o que cresceu;
// mudou, grava o ledger.json no formato do Electron (`{ v: 1, files, buckets }`) na pasta do modo — a da prova, ou a
// do Electron adotada na aposentadoria (D2) — e o motor o lê dali, como lia o dele.
//
// Um escritor só: o Rust só grava se o arquivo ainda é o que ele leu ou gravou. Outro programa gravou por cima (o
// Electron voltou): o Rust não grava, esquece o que tinha (`foreign`), e a parte avisa o motor (`foreignWrite`), que
// passa a dizer que o Electron está aberto — o modo desce para o espelho. Deixando de ser o dono, a parte para e o
// Rust esquece (`ledgerForget`); voltando, ele relê o arquivo de quem gravou por último.
//
//   svc.ledger = { status(), pass() }
//   pedidos: ledger.status · ledger.pass (uma passada já)
//   no motor: engine.ownLedger(true | false), engine.foreignWrite(at)

/** Uma passada a cada tanto (o worker do Electron: 15 s menos o tempo da passada, no mínimo 1 s). */
export const PASS_EVERY_MS = 15_000;

const message = (e) => String(e?.message ?? e);

/**
 * @param {any} svc o serviço (units.js)
 * @param {{
 *   pass?: (root: string, cacheFile: string, o?: { now?: number }) => Promise<any>,   o `ledgerPass` do Rust
 *   forget?: () => Promise<any>,                                                    o `ledgerForget` do Rust
 *   now?: () => number,
 * }} deps
 */
export function createLedger(svc, deps = {}) {
  const now = deps.now ?? (() => Date.now());
  const log = (line) => svc.log?.(`livro-razão: ${line}`);
  let owned = false;
  let running = null;
  let last = null;
  let hostMissing = false;
  const counts = { passes: 0, changed: 0, saves: 0, foreign: 0, busy: 0, errors: 0 };

  const owner = () => svc.mode?.mode === "owner" && svc.mode?.writes !== false;

  /** O motor de agora sabe se o ledger.json é nosso (a cada motor novo). */
  function hook() {
    try {
      svc.engine?.ownLedger?.(owned);
    } catch (e) {
      log(`ligar ao motor: ${message(e)}`);
    }
  }

  async function release() {
    if (!owned) return;
    owned = false;
    hook();
    try {
      await deps.forget?.();
    } catch (e) {
      log(`esquecer: ${message(e)}`);
    }
  }

  /** Uma passada (só no dono). */
  async function pass() {
    if (!owner()) {
      await release();
      return { skipped: "mirror" };
    }
    const paths = svc.io?.paths;
    if (!paths?.projects || !paths?.ledger) return { skipped: "paths" };
    if (!deps.pass) {
      if (!hostMissing) log("o app não tem o ledgerPass (o Rust da S8): sem livro-razão no dono");
      hostMissing = true;
      return { skipped: "host" };
    }
    if (running) return running;
    if (!owned) {
      owned = true;
      hook();
      log(`dono: o livro-razão é daqui (${paths.ledger})`);
    }
    running = (async () => {
      counts.passes += 1;
      let r;
      try {
        r = await deps.pass(paths.projects, paths.ledger);
      } catch (e) {
        counts.errors += 1;
        log(message(e));
        last = { at: now(), error: message(e) };
        return { error: message(e) };
      }
      last = { at: now(), ...r };
      if (r?.busy) counts.busy += 1;
      if (r?.foreign) {
        counts.foreign += 1;
        log("outro programa gravou o ledger.json (o Terminus em Electron voltou?): não gravo por cima");
        try {
          svc.engine?.foreignWrite?.(now());
        } catch {
          // o motor some com a troca de modo
        }
        svc.tickNow?.();
        return r;
      }
      if (r?.changed) counts.changed += 1;
      if (r?.saved) {
        counts.saves += 1;
        svc.tickNow?.();
      }
      if (r?.rebuilt) log("o ledger.json não era destes transcripts (outros caminhos): refeito do zero");
      return r;
    })();
    try {
      return await running;
    } finally {
      running = null;
    }
  }

  function status() {
    return { owned, mode: svc.mode?.row ?? null, file: svc.io?.paths?.ledger ?? null, last, counts: { ...counts } };
  }

  svc.on?.("mode", () => {
    if (!owner()) release();
  });
  svc.on?.("engine", () => hook());
  svc.every?.(PASS_EVERY_MS, () => pass(), "livro-razão");
  svc.handle?.("ledger.status", () => status());
  svc.handle?.("ledger.pass", () => pass());
  const api = { status, pass, release };
  svc.ledger = api;
  return api;
}
