// Terminus · a parte `automation` (pacote G1): o motor das automações — gatilhos, grupos, ligações, a
// fila de ações — ligado ao serviço único (service.js), e o `svc.groupOf`. É o que o main.mjs do
// Terminus em Electron faz com o automation-engine.mjs (createAutomation, o `rebuild`, o
// `setInterval(runJobs, 1500)` e o `znotch:auto`), sem mudar o motor: o lib/automation-engine.js é a
// cópia literal, e a leitura e a gravação dele passam pelo adaptador lib/automation-store.js.
//
// Um modo de cada vez (mode.js, seção 3.1 do desenho; decisão D1 do dono):
//
//   dono     (own-dir, adopted)   o motor de verdade sobre o automations.json das pastas do modo:
//                                  `evaluate` a cada retrato, `runJobs` a cada 1,5 s, `apply` dos
//                                  pedidos, `annotate` e `view` no retrato. Grava (só ele).
//   espelho  (electron-open, electron-back)  o Terminus (Electron) manda. Um motor SÓ DE LEITURA sobre
//                                  o automations.json dele, recriado quando o arquivo muda (fileInfo):
//                                  só `view` e `annotate`, NUNCA `evaluate`, `runJobs` nem `apply`, e
//                                  nada se grava nos arquivos dele. O que o dono clica numa sessão das
//                                  abas deste Terminus (o comando geral, a mensagem direta, o comando
//                                  de barra, modelo, esforço e modo; e o "avisar de novo" que o reabrir
//                                  do G6 pede, só a quem está nas abas) vai na hora, pelo executor, por uma
//                                  fila SÓ NA MEMÓRIA (outro motor, sobre um arquivo de mentira). O
//                                  resto (editar grupos e gatilhos) responde "quem manda agora é o
//                                  Terminus (Electron)". Resumir e ocultar um grupo valem só aqui.
//   parado   (parked)              o Electron fechado e este sem autoridade: mostra o último estado do
//                                  arquivo, e nada roda.
//
// A leitura e a gravação. O adaptador quer `readSync`; o mod só lê de forma assíncrona. Então a parte
// lê o arquivo (e o .bak) ANTES de criar o motor e serve o `readSync` dessa cópia; cada gravação do
// motor atualiza a cópia na hora e vai ao disco por `writeTextFile` condicionado ao texto que estava lá
// (um escritor só, numa fila). Cada motor recebe um caminho com marca (`@s<n>@<caminho>`): a marca diz
// de quem é a gravação, e um motor aposentado (o modo trocou, o arquivo foi recarregado) não grava mais
// nada. Na dúvida, não grava: o arquivo que não se lê não vira um vazio por cima; o ilegível é guardado
// em `.corrupt-<data>` antes de qualquer gravação; o que mudou fora deste Terminus é recarregado, nunca
// sobrescrito.
//
// O que a parte dá às outras (o contrato do G1):
//   svc.request(op, payload) → { ok: true, ...r } | { error }   para cada op do motor (OPS, abaixo), e
//                                `auto` ({ op, payload }), como o `znotch:auto` do Electron. Também pelo
//                                `terminus.op {"op": "group.save", "payload": {...}}` das provas.
//   svc.automation.apply(op, payload, snap?, now?)   o `apply` do motor do Electron, na hora (síncrono),
//                                para outra parte: devolve o resultado cru ({ id, announced }, { queued }…)
//                                e LANÇA com a frase do erro (inclusive a do modo: "quem manda agora é o
//                                Terminus (Electron)"). Dentro de um pedido do serviço, chame este, nunca
//                                `svc.request` (a fila dos pedidos é uma só: esperar um pedido de dentro
//                                de outro trava os dois).
//   svc.automation.mode          'owner' | 'mirror' | 'parked' | null (carregando)
//   svc.automation.data          os dados do motor que vale (triggers, groups, links, jobs, notices…); só ler
//   svc.automation.groups()      os grupos com as ligações (withLinks), como o correio do Electron os vê
//   svc.automation.view          a última `snap.automation`
//   svc.automation.events        os últimos avisos do motor ("Feito em X", "Não consegui em X", gatilhos)
//   svc.groups()                 os grupos de agora, na memória (com `linked`, as ligações), ou null
//                                enquanto o motor não carregou (o G2 cai então no arquivo, só lido)
//   svc.group(id)                o grupo pelo id, ou null
//   svc.groupOf(sessionId)       o grupo da sessão, ou null. Os dois devolvem o grupo como o motor o
//                                guarda — { id, name, color, members[], leader (o id da sessão que
//                                lidera, ou null), view?, linked? } — mais o desta sessão (só no
//                                groupOf): { isLeader, member, persona? ('lider' para quem lidera), temp? }.
//                                O notch lê a cor e a coroa (isLeader). Só ler: são os dados do motor.
//   svc.on('automation.events', (avisos) => …)   o `emit` do motor (a T1 vira aviso do app e som)
//   svc.on('automation.notify', ({ title, body }) => …)   o "só avisar" de um gatilho
//   no retrato: snap.automation = { triggers, groups, notices, jobs, mode, editable, readOnly } e, em
//   cada sessão, s.group e s.queue (o `annotate` do motor).
//   O que a parte lê das outras: svc.personas.custom() (G5), as personas do dono, se existir.

import { createAutomation } from "../lib/automation-engine.js";
import { setAutomationsIo } from "../lib/automation-store.js";
import { groupOf as groupOfList } from "../lib/terminal-look.js";
import { withLinks } from "../lib/links.js";
import { READ_LIMIT, WRITE_LIMIT, byteLength, stamp } from "../jsonfile.js";
import { G } from "../texts/groups.js";

/** A fila roda a cada tanto (o setInterval do main.mjs). */
export const RUN_JOBS_MS = 1500;
/** O arquivo (e o modo) se confere a cada tanto. */
export const SYNC_MS = 1500;
/** O arquivo que não se leu (ou não se guardou) se tenta de novo depois de tanto. */
export const RETRY_LOAD_MS = 30_000;
const EVENTS_KEPT = 30;

/** As operações do motor (o `apply` do automation-engine), na ordem do Electron. */
export const OPS = [
  "trigger.save",
  "trigger.toggle",
  "trigger.delete",
  "group.save",
  "group.view",
  "link.save",
  "link.delete",
  "group.announce",
  "group.command",
  "group.delete",
  "notice.run",
  "notice.dismiss",
  "job.cancel",
  "session.message",
  "session.command",
  "session.action",
];

/** No espelho: o que o dono faz na hora, numa sessão das abas deste Terminus (3.1). */
export const MIRROR_OPS = new Set(["group.command", "group.announce", "session.message", "session.command", "session.action", "job.cancel"]);

/** O retrato só com as sessões do Claude Code (o que gatilhos e grupos enxergam). O `claudeOnly` do main.mjs, literal. */
export function claudeOnly(snap) {
  return snap.sessions.some((s) => s.agent) ? { ...snap, sessions: snap.sessions.filter((s) => !s.agent), focus: snap.focus?.agent ? null : snap.focus } : snap;
}

/** O texto é um automations.json que o adaptador aceita (o mesmo teste do `parse` dele). */
export function validAutomations(text) {
  try {
    const d = JSON.parse(text);
    return Boolean(d) && typeof d === "object" && d.v === 1;
  } catch {
    return false;
  }
}

const message = (e) => String(e?.message ?? e);
const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

// ── A entrada e a saída do adaptador, uma para o módulo ──────────────────────────────────────────
// O lib/automation-store.js tem um `io` só (o do módulo). Cada motor recebe um caminho com a marca
// do dono dele, `@s<n>@<caminho>`, e o roteador entrega a leitura e a gravação a esse dono; marca
// fechada (motor aposentado) lê nada e não grava.
const stores = new Map();
let storeSeq = 0;
const VPATH = /^@(s\d+)@([\s\S]*)$/;

const router = {
  readSync(file) {
    const m = VPATH.exec(String(file));
    const s = m ? stores.get(m[1]) : null;
    return s ? s.readSync(m[2]) : null;
  },
  write(file, text) {
    const m = VPATH.exec(String(file));
    const s = m ? stores.get(m[1]) : null;
    if (s) s.write(m[2], String(text));
  },
};

function openStore(impl) {
  const key = `s${++storeSeq}`;
  stores.set(key, impl);
  return { key, vpath: (path) => `@${key}@${path}`, close: () => stores.delete(key) };
}

/** As linhas do motor sem a marca do caminho. */
const untag = (line) => String(line).replace(/@s\d+@/g, "");

/** O arquivo inteiro: { text } (null: não existe) ou { error }. Nunca lê pela metade. */
async function readWhole(host, path) {
  let info;
  try {
    info = await host.fileInfo(path);
  } catch (e) {
    return { error: message(e) };
  }
  if (!info) return { text: null };
  if (info.size > READ_LIMIT) return { error: `passa de ${Math.round(READ_LIMIT / (1 << 20))} MB`, info };
  try {
    const text = await host.readTail(path, READ_LIMIT);
    return { text: text ?? null, info };
  } catch (e) {
    return { error: message(e) };
  }
}

/** A parte. `now` é trocável nos testes. */
export function createAutomationUnit({ now = () => Date.now() } = {}) {
  return {
    name: "automation",
    pkg: "G1",
    /** Liga a parte ao serviço (uma vez por versão do código). */
    start(svc) {
      return startAutomation(svc, { now });
    },
  };
}

export default createAutomationUnit();

function startAutomation(svc, { now }) {
  setAutomationsIo(router);
  const log = (line) => svc.log?.(untag(line));
  const say = (line) => log(`automações: ${line}`);
  const warned = new Set();
  const warnOnce = (key, line) => {
    if (warned.has(key)) return;
    warned.add(key);
    say(line);
  };

  /** O que está montado: `${want}|${caminho}` (null: nada). */
  let active = null;
  /** 'owner' | 'mirror' | 'parked' | null */
  let want = null;
  /** O motor que manda: { engine, store, path, writes, close } */
  let owner = null;
  /** O motor só de leitura sobre o arquivo do Electron: { engine, store, path, stamp } */
  let mirror = null;
  /** A fila só na memória do espelho: { engine, store } */
  let scratch = null;
  /** As ações da fila da memória que passam para o motor que manda, quando este vira dono. */
  let carry = [];
  let loading = false;
  let retryAt = 0;
  let reloadWanted = false;
  let jobsRunning = false;
  /** No espelho e parado: o resumir/ocultar de cada grupo, só aqui (o arquivo do Electron não muda). */
  const localViews = new Map();
  const events = [];
  let lastView = null;

  // ── O que o motor chama ────────────────────────────────────────────────────────────────────────
  const run = (session, action, job) => {
    const ex = svc.executor;
    if (!ex) return Promise.resolve({ retry: true, reason: "o executor ainda não está pronto" });
    return ex.run(session, action, job);
  };
  const emit = (list) => {
    events.push(...list);
    if (events.length > EVENTS_KEPT) events.splice(0, events.length - EVENTS_KEPT);
    svc.emit?.("automation.events", list);
  };
  const notify = (title, body) => svc.emit?.("automation.notify", { title, body });
  const changed = () => svc.tickNow?.();
  const personas = () => {
    try {
      const f = svc.personas?.custom ?? svc.customPersonas;
      const list = typeof f === "function" ? f.call(svc.personas) : f;
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };

  // ── Quem pode gravar ───────────────────────────────────────────────────────────────────────────
  /** Só o dono grava, e só dentro das pastas do modo de agora (o modo é relido a cada gravação). */
  function canWrite(path) {
    const m = svc.mode;
    if (!m || m.mode !== "owner" || m.writes !== true || m.engine !== true) return false;
    if (m.dirs === "own") return [m.stateDir, m.dataDir].filter(Boolean).some((base) => norm(path).startsWith(`${norm(base)}/`));
    return m.dirs === "electron";
  }

  // ── O dono ─────────────────────────────────────────────────────────────────────────────────────
  function makeOwner(path, host, { disk, seen, bak }) {
    const bakPath = `${path}.bak`;
    // o que o motor vê (o `readSync`) e o que está no disco (o `expected` da gravação condicionada)
    const cache = new Map([
      [path, seen],
      [bakPath, bak.text ?? null],
    ]);
    const onDisk = new Map([[path, disk]]);
    if (!bak.error) onDisk.set(bakPath, bak.text ?? null);
    const rec = { path, writes: 0, closed: false, engine: null, store: null };
    let chain = Promise.resolve();

    async function flush(p, text) {
      if (rec.closed || !canWrite(p)) return;
      const expected = onDisk.has(p) ? onDisk.get(p) : null;
      if (expected === text) return;
      try {
        await host.write(p, text, expected);
        onDisk.set(p, text);
        rec.writes += 1;
      } catch (e) {
        const why = message(e);
        say(`não gravei ${p}: ${why}`);
        if (p === path && /changed/i.test(why) && !rec.closed) {
          reloadWanted = true;
          say("o automations.json mudou fora deste Terminus: recarrego dele, sem gravar por cima");
        } else if (p !== path && /changed/i.test(why)) {
          // o .bak é só a rede de segurança: relê o que está lá, para a próxima gravação não falhar sempre
          const fresh = await readWhole(host, p);
          if (!fresh.error) onDisk.set(p, fresh.text);
        }
      }
    }

    rec.store = openStore({
      readSync: (p) => (cache.has(p) ? cache.get(p) : null),
      write: (p, text) => {
        if (rec.closed) return;
        if (!canWrite(p)) {
          warnOnce(`nowrite:${p}`, `não gravo ${p}: o modo agora é ${svc.mode?.row ?? "?"} (só o dono grava)`);
          return;
        }
        cache.set(p, text);
        chain = chain.then(() => flush(p, text)).catch((e) => say(`gravação: ${message(e)}`));
      },
    });
    rec.engine = createAutomation({ file: rec.store.vpath(path), log, run, emit, notify, changed, personas });
    rec.close = () => {
      rec.closed = true;
      rec.store.close();
    };
    /** Espera as gravações na fila (os testes). */
    rec.settled = () => chain;
    return rec;
  }

  async function loadOwner(path, host, key) {
    if (loading) return;
    loading = true;
    try {
      const main = await readWhole(host, path);
      if (active !== key) return;
      if (main.error) {
        retryAt = now() + RETRY_LOAD_MS;
        say(`não li ${path}: ${main.error} — o motor fica parado (nada se grava por cima); tento de novo em 30 s`);
        return;
      }
      if (main.text != null && byteLength(main.text) > WRITE_LIMIT) {
        retryAt = now() + RETRY_LOAD_MS;
        say(`${path} passa de 1 MiB, e o app só regrava até 1 MiB: o motor fica parado`);
        return;
      }
      const bak = await readWhole(host, `${path}.bak`);
      if (active !== key) return;
      let seen = main.text;
      if (main.text != null && !validAutomations(main.text)) {
        // o ilegível vai para o lado ANTES de qualquer gravação; sem a cópia, nada se grava por cima
        const aside = `${path}.corrupt-${stamp(now())}`;
        try {
          await host.write(aside, main.text, null);
        } catch (e) {
          retryAt = now() + RETRY_LOAD_MS;
          say(`${path} está ilegível e não consegui guardar uma cópia em ${aside} (${message(e)}): o motor fica parado`);
          return;
        }
        if (active !== key) return;
        say(`arquivo ilegível guardado em ${aside}`);
        seen = null; // o motor sobe do .bak (ou vazio), como o Electron
      }
      const prev = owner;
      if (prev) prev.close();
      owner = makeOwner(path, host, { disk: main.text, seen, bak });
      reloadWanted = false;
      retryAt = 0;
      if (carry.length) {
        for (const j of carry) if (!owner.engine.data.jobs.some((x) => x.id === j.id)) owner.engine.data.jobs.push(j);
        carry = [];
        owner.engine.flush();
      }
      const d = owner.engine.data;
      say(`motor ${prev ? "recarregado" : "ligado"} (dono): ${d.groups.length} grupo(s), ${d.triggers.length} gatilho(s), ${d.jobs.length} na fila — ${path}`);
      changed();
    } finally {
      loading = false;
    }
  }

  // ── O espelho e o parado ───────────────────────────────────────────────────────────────────────
  const refuse = () => Promise.resolve({ error: G.readOnly });

  async function refreshMirror(path, host, key) {
    let info;
    try {
      info = await host.fileInfo(path);
    } catch (e) {
      warnOnce(`mirror-info:${path}`, `espelho: não li ${path}: ${message(e)}`);
      return;
    }
    if (active !== key) return;
    const stampKey = info ? `${info.size}:${info.mtime}` : "none";
    if (mirror && mirror.stamp === stampKey) return;
    let text = null;
    if (info) {
      if (info.size > READ_LIMIT) {
        warnOnce(`mirror-big:${path}`, `espelho: ${path} passa de ${Math.round(READ_LIMIT / (1 << 20))} MB; fica o último estado lido`);
        return;
      }
      try {
        text = (await host.readTail(path, READ_LIMIT)) ?? null;
      } catch (e) {
        warnOnce(`mirror-read:${path}`, `espelho: não li ${path}: ${message(e)}`);
        return;
      }
    }
    let bak = null;
    if (text == null || !validAutomations(text)) {
      try {
        bak = (await host.readTail(`${path}.bak`, READ_LIMIT)) ?? null;
      } catch {
        bak = null;
      }
    }
    if (active !== key) return;
    const files = new Map([
      [path, text],
      [`${path}.bak`, bak],
    ]);
    // só leitura: a gravação (o .corrupt de um arquivo ilegível, por exemplo) não sai daqui
    const store = openStore({ readSync: (p) => files.get(p) ?? null, write: () => {} });
    const quiet = (line) => (/ilegível/.test(line) ? say("espelho: o automations.json do Terminus (Electron) está ilegível agora; mostro o .bak dele (nada foi mexido)") : log(`espelho: ${line}`));
    const engine = createAutomation({ file: store.vpath(path), log: quiet, run: refuse, emit: () => {}, notify: () => {}, changed: () => {}, personas });
    const first = !mirror;
    if (mirror) mirror.store.close();
    mirror = { engine, store, path, stamp: stampKey };
    if (scratch) linkScratch();
    if (first) say(`espelho: ${engine.data.groups.length} grupo(s) e ${engine.data.triggers.length} gatilho(s) do Terminus (Electron), só lidos — ${path}`);
    changed();
  }

  /** A fila só na memória (o espelho): outro motor, sobre um arquivo que não existe. */
  function makeScratch() {
    const files = new Map();
    const store = openStore({ readSync: (p) => files.get(p) ?? null, write: (p, text) => files.set(p, text) });
    const engine = createAutomation({ file: store.vpath("memoria/automations.json"), log, run, emit, notify, changed, personas });
    scratch = { engine, store };
    linkScratch();
    return scratch;
  }

  /** Os grupos e as ligações do Electron, na fila da memória (o comando geral acha o líder por eles). */
  function linkScratch() {
    if (!scratch || !mirror) return;
    scratch.engine.data.groups = mirror.engine.data.groups;
    scratch.engine.data.links = mirror.engine.data.links ?? [];
  }

  // ── O modo e o arquivo ─────────────────────────────────────────────────────────────────────────
  function switchTo(next, key) {
    const jobs = next === "owner" && scratch ? scratch.engine.data.jobs.slice() : [];
    if (scratch && next !== "owner" && next !== "mirror" && scratch.engine.data.jobs.length) say(`${scratch.engine.data.jobs.length} ação(ões) da fila da memória saíram (nada roda agora)`);
    if (owner) owner.close();
    if (mirror) mirror.store.close();
    if (scratch && next !== "mirror") scratch.store.close();
    owner = null;
    mirror = null;
    if (next !== "mirror") scratch = null;
    carry = jobs;
    reloadWanted = false;
    retryAt = 0;
    const had = active;
    active = key;
    want = next;
    if (had || next) say(`modo: ${next === "owner" ? "dono" : next === "mirror" ? "espelho (quem manda é o Terminus (Electron))" : next === "parked" ? "parado" : "nenhum"}`);
    changed();
  }

  async function sync() {
    const m = svc.mode;
    const io = svc.io;
    const path = io?.paths?.automations ?? null;
    const host = io?.fileHost ?? null;
    const next = !m || !path || !host ? null : m.mode === "owner" && m.engine === true && m.writes === true ? "owner" : m.mode === "mirror" ? "mirror" : "parked";
    const key = next ? `${next}|${path}` : null;
    if (key !== active) switchTo(next, key);
    if (!next) return;
    if (next === "owner") {
      // recarregar com a fila andando faria uma ação rodar duas vezes: espera ela
      if ((!owner || reloadWanted) && !jobsRunning && now() >= retryAt) await loadOwner(path, host, key);
      return;
    }
    await refreshMirror(path, host, key);
    if (next === "mirror" && !scratch && active === key) makeScratch();
  }

  async function runQueue() {
    const e = want === "owner" ? owner?.engine : want === "mirror" ? scratch?.engine : null;
    if (!e || !svc.snap) return;
    jobsRunning = true;
    try {
      await e.runJobs(svc.snap);
    } finally {
      jobsRunning = false;
    }
  }

  // ── O retrato ──────────────────────────────────────────────────────────────────────────────────
  function decorate(v, mode) {
    if (mode !== "owner") {
      for (const g of v.groups) {
        const lv = localViews.get(g.id);
        if (lv === "open") delete g.view;
        else if (lv) g.view = lv;
      }
    }
    return { ...v, mode, editable: mode === "owner", readOnly: mode === "owner" ? null : mode === "mirror" ? G.readOnly : G.parked };
  }

  /** O retrato chegou (antes de ir às cópias): os gatilhos (só o dono), o grupo e a fila de cada sessão. */
  function onSnapshot(snap) {
    if (!snap || !Array.isArray(snap.sessions)) return;
    const t = now();
    try {
      if (want === "owner" && owner) {
        // gatilhos e grupos agem só nas sessões do Claude Code; a fila vê todas
        owner.engine.evaluate(claudeOnly(snap), t);
        owner.engine.annotate(snap);
        snap.automation = decorate(owner.engine.view(snap, t), "owner");
      } else if ((want === "mirror" || want === "parked") && mirror) {
        const mine = want === "mirror" && scratch ? scratch.engine.view(snap, t).jobs.map((j) => ({ ...j, mine: true })) : [];
        mirror.engine.annotate(snap);
        for (const s of snap.sessions) {
          const extra = mine.filter((j) => j.sessionId === s.id).map((j) => ({ id: j.id, label: j.label, reason: j.reason, mine: true }));
          if (extra.length) s.queue = [...(s.queue ?? []), ...extra];
        }
        const v = mirror.engine.view(snap, t);
        v.jobs = [...v.jobs.map((j) => ({ ...j, electron: true })), ...mine];
        snap.automation = decorate(v, want);
      } else snap.automation = null;
    } catch (e) {
      say(`retrato: ${message(e)}`);
    }
    lastView = snap.automation ?? null;
  }

  // ── Os pedidos ─────────────────────────────────────────────────────────────────────────────────
  const sessionOf = (snap, id) => (snap?.sessions ?? []).find((s) => s.id === id) ?? null;
  const inTabs = (s) => Boolean(s?.where?.terminal);
  const names = (list) => (list.length <= 1 ? list.join("") : `${list.slice(0, -1).join(", ")} e ${list.at(-1)}`);

  /** No espelho, só nas sessões das abas deste Terminus: { payload } ou { error }. */
  function mirrorTargets(op, p, snap) {
    if (op === "group.command") {
      const g = mirror.engine.data.groups.find((x) => x.id === p.id);
      const s = g?.leader ? sessionOf(snap, g.leader) : null;
      if (s && !inTabs(s)) return { error: G.outsideTabs(s.name ?? s.id, false) };
      return { payload: p };
    }
    if (op === "group.announce") {
      // o aviso de novo (o reabrir do G6): só a quem está nas abas deste Terminus; o resto é do Electron
      return { payload: p, snap: { ...snap, sessions: (snap?.sessions ?? []).filter(inTabs) } };
    }
    if (op === "session.message" || op === "session.command") {
      const s = sessionOf(snap, p.sessionId);
      if (s && !inTabs(s)) return { error: G.outsideTabs(s.name ?? s.id, false) };
      return { payload: p };
    }
    if (op === "session.action") {
      const ids = Array.isArray(p.sessionIds) ? p.sessionIds : [];
      const out = ids.map((id) => sessionOf(snap, id)).filter((s) => s && !inTabs(s));
      const keep = ids.filter((id) => !out.some((s) => s.id === id));
      const label = names(out.map((s) => s.name ?? s.id));
      if (out.length && !keep.length) return { error: G.outsideTabs(label, out.length > 1) };
      return { payload: { ...p, sessionIds: keep }, outside: out.map((s) => s.name ?? s.id) };
    }
    return { payload: p };
  }

  function localView(p) {
    const ids = Array.isArray(p.ids) ? p.ids : [p.id];
    const list = mirror.engine.data.groups.filter((g) => ids.includes(g.id));
    if (!list.length) throw new Error("o grupo não existe mais");
    for (const g of list) localViews.set(g.id, p.view === "compact" || p.view === "hidden" ? p.view : "open");
    return {};
  }

  /**
   * Uma operação do motor, com a regra do modo: o `apply` do Electron (síncrono; lança com a frase do
   * erro; devolve o resultado cru). `snap` e `now` são opcionais (o retrato e a hora de agora).
   */
  function apply(op, payload, snapArg = null, tArg = null) {
    op = String(op ?? "");
    const p = payload && typeof payload === "object" ? payload : {};
    if (!OPS.includes(op)) throw new Error(G.unknownOp(op));
    const snap = snapArg ?? svc.snap;
    const t = Number.isFinite(tArg) ? tArg : now();
    const after = (r) => {
      log(`automações: ${op} ok`);
      changed();
      return r ?? {};
    };
    if (want === "owner") {
      if (!owner) throw new Error(G.loading);
      return after(owner.engine.apply(op, p, snap, t));
    }
    if (!want || !mirror) throw new Error(G.loading);
    if (op === "group.view") return after(localView(p));
    if (want === "parked") throw new Error(G.parked);
    if (!MIRROR_OPS.has(op)) throw new Error(G.readOnly);
    if (!scratch) throw new Error(G.loading);
    if (op === "job.cancel") {
      if (!scratch.engine.data.jobs.some((j) => j.id === p.id)) throw new Error(G.notMine);
      return after(scratch.engine.apply(op, p, snap, t));
    }
    const target = mirrorTargets(op, p, snap);
    if (target.error) throw new Error(target.error);
    const r = scratch.engine.apply(op, target.payload, target.snap ?? snap, t);
    return after(target.outside?.length ? { ...r, outside: target.outside } : r);
  }

  /** O pedido (o `znotch:auto` do Electron): { ok: true, ...resultado } ou { error }; nunca lança. */
  function request(op, payload) {
    try {
      return { ok: true, ...(apply(op, payload) ?? {}) };
    } catch (e) {
      return { error: message(e) };
    }
  }

  // ── O que as outras partes leem ────────────────────────────────────────────────────────────────
  const sourceData = () => (want === "owner" ? owner?.engine.data : want === "mirror" || want === "parked" ? mirror?.engine.data : null) ?? null;

  /** Os grupos de agora (com as ligações), ou null enquanto o motor não carregou. */
  function groups() {
    const d = sourceData();
    return d ? withLinks(d.groups, d.links ?? []) : null;
  }

  /** O grupo pelo id, como o motor o guarda (uma cópia rasa), ou null. */
  function group(id) {
    const g = (groups() ?? []).find((x) => x.id === id);
    return g ? { ...g } : null;
  }

  /** O grupo da sessão, como o motor o guarda, mais o desta sessão (a coroa, a persona). */
  function groupOf(sessionId) {
    const g = groupOfList(groups() ?? [], sessionId);
    if (!g) return null;
    const me = g.members.find((m) => m.sessionId === sessionId) ?? null;
    const isLeader = g.leader === sessionId;
    // quem lidera tem a persona de líder (o annotate do motor)
    const persona = isLeader || g.members.length === 1 ? "lider" : me?.persona ?? null;
    return { ...g, isLeader, member: me, ...(persona ? { persona } : {}), ...(me?.temp ? { temp: true } : {}) };
  }

  function status() {
    const d = sourceData();
    return {
      mode: want,
      ready: Boolean(want === "owner" ? owner : mirror),
      path: owner?.path ?? mirror?.path ?? null,
      groups: d?.groups.length ?? 0,
      triggers: d?.triggers.length ?? 0,
      jobs: (want === "owner" ? owner?.engine.data.jobs.length : scratch?.engine.data.jobs.length) ?? 0,
      writes: owner?.writes ?? 0,
      reloadWanted,
    };
  }

  const api = {
    get mode() {
      return want && (want === "owner" ? owner : mirror) ? want : null;
    },
    get data() {
      return sourceData();
    },
    groups: () => groups() ?? [],
    apply,
    get view() {
      return lastView;
    },
    get events() {
      return events.slice();
    },
    status,
    /** Grava agora o que o dono tem na memória (o `flush` do Electron, na saída). */
    flush: () => owner?.engine.flush(),
    /** Para os testes: uma volta do arquivo e uma da fila, e as gravações pendentes. */
    sync,
    runQueue,
    settled: () => owner?.settled() ?? Promise.resolve(),
  };

  svc.automation = api;
  svc.groups = groups;
  svc.group = group;
  svc.groupOf = groupOf;
  svc.on("snapshot", onSnapshot);
  for (const op of OPS) svc.handle(op, (p) => request(op, p));
  svc.handle("auto", (p) => request(p?.op, p?.payload));
  svc.handle("automation.status", () => status());
  svc.every(SYNC_MS, () => sync(), "automações: o arquivo");
  svc.every(RUN_JOBS_MS, () => runQueue(), "automações: a fila");
  return api;
}
