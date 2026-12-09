// Terminus · a parte `machine` (pacote S1) no que é lógica, sem `herdr` nem `terminus` (os testes ligam
// um mundo de mentira; units/machine.js liga o app): a amostra a cada 5 s, a meia hora de histórico, os
// avisos de um episódio crítico, e "O que pesa" (cada sessão com o que abriu) com o fechar.
//
// As contas são as do Terminus em Electron, sem mudar (lib/machine.js e lib/resources.js, de
// src/shared/machine.mjs e resources.mjs): o Electron media a memória pelo `process.getSystemMemoryInfo()`
// e a CPU pelo `os.cpus()`; aqui quem mede é o Rust (src/terminus_machine.rs, `machine()`), no mesmo
// formato, sem abrir processo. O "O que pesa" lê os processos pelo `topProcesses()` do Rust (pai, memória,
// início) e só pede a linha de comando, ao sistema, dos que passam de 50 MB (é ela que dá o nome curto
// "next dev :3013" e que protege o servidor MCP da sessão).
//
// O que a parte dá ao resto (o serviço único; só ler):
//   svc.machine.view          a última amostra: { at, mem, commit, swap, disks, cpu, history, worst, headline }
//                             (o `machineView` do Electron), ou null antes da primeira (5 s)
//   svc.machine.prefs         { show, alerts } (o arquivo <pasta do app>/terminus/machine.json)
//   svc.machine.detail        o "O que pesa" da última leitura (ver detailView), ou null
//   svc.machine.want()        a tela diz que olha o "O que pesa": ele passa a ser lido a cada 30 s por 75 s
//   svc.machine.read()        lê o "O que pesa" já → a visão
//   svc.machine.resources()   (G7) lê agora: { text, killable: Map<pid, { pid, label, mb, sessionId, session }>, sessions, apps } — o
//                             `summarizeResources` do Electron; lança se não leu
//   svc.machine.killTree(pid) (G7) encerra com o que abriu: { ok, killed } | { error } (quem pede confere o `killable`)
//   svc.machine.report()      só o `text` de resources()
//   svc.machine.killable(pid) o processo que uma sessão abriu e que se pode encerrar, ou null
//   svc.machine.kill(pid)     encerra (com o que ele abriu): { ok, label, mb, session } | { error }
//   svc.on('machine', view)   cada amostra nova;  svc.on('machine.alert', { id, title, body })  um aviso
//   pedidos: machine.view · machine.detail { refresh? } · machine.report · machine.kill { pid } · machine.prefs { show?, alerts? }
//   no retrato: snap.machine (a view), snap.machinePrefs, snap.machineDetail
import { readMemory, cpuPercent, machineView, pushHistory, machineAlerts, alertItems, MACHINE_SAMPLE_MS, MACHINE_HISTORY_MS } from "../lib/machine.js";
import { summarizeResources } from "../lib/resources.js";
import { T } from "../texts/machine.js";

/** A amostra, a cada tanto (o do Electron). */
export const SAMPLE_MS = MACHINE_SAMPLE_MS;
/** O "O que pesa" se lê a cada tanto enquanto uma tela o olha. */
export const DETAIL_EVERY_MS = 30_000;
/** A tela que pediu continua valendo por tanto. */
export const WANT_MS = 75_000;
/** A média da CPU e a janela dela. */
export const CPU_WINDOW_MS = 120_000;
/** Só os que passam disto precisam da linha de comando (são os que o resumo mostra). */
export const HEAVY_MB = 50;
export const DEFAULT_PREFS = { show: true, alerts: true };

const message = (e) => String(e?.message ?? e);

/** O texto de cada aviso, na língua da tela (o machine.mjs só os tem em português). */
export function alertText(id, view, Tx = T) {
  const gb = Tx.gb;
  if (id === "mem" && view?.mem) return { title: Tx.alerts.mem.title, body: Tx.alerts.mem.body(view.mem, gb) };
  if (id === "commit" && view?.commit) return { title: Tx.alerts.commit.title(view.commit), body: Tx.alerts.commit.body(view.commit, gb) };
  if (id.startsWith("disk:")) {
    const d = (view?.disks ?? []).find((x) => `disk:${x.name}` === id);
    if (d) return { title: Tx.alerts.disk.title(d), body: Tx.alerts.disk.body(d, gb) };
  }
  return null;
}

/** As linhas de comando: o programa e os argumentos que as dão (os pids de uma vez). */
export function cmdLineCommand(platform, pids) {
  const list = pids.filter((p) => Number.isInteger(p) && p > 0);
  if (platform === "win32") {
    const filter = list.map((p) => `ProcessId=${p}`).join(" or ");
    const script = `Get-CimInstance Win32_Process -Filter '${filter}' | ForEach-Object { $_.ProcessId.ToString() + '|' + ([string]$_.CommandLine -replace '[\\r\\n\\t]+', ' ') }`;
    return { cmd: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-Command", script] };
  }
  return { cmd: "ps", args: ["-o", "pid=,args=", "-p", list.join(",")] };
}

/** A saída dessas linhas: pid → comando (cortado em 220, como o Electron). */
export function parseCmdLines(platform, text) {
  const out = new Map();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const m = platform === "win32" ? /^(\d+)\|(.*)$/.exec(line) : /^\s*(\d+)\s+(.*)$/.exec(line);
    if (m) out.set(Number(m[1]), m[2].trim().slice(0, 220));
  }
  return out;
}

const keyOf = (p) => `${p.pid}:${p.start ?? ""}`;

/**
 * @param {any} svc o serviço (units.js)
 * @param {{
 *   host?: { machine?: Function, topProcesses?: Function, killTree?: Function },
 *   cmdLines?: (pids: number[], platform: string) => Promise<Map<number, string>>,
 *   notify?: (n: any) => void, playSound?: (s: string) => void,
 *   prefsFile?: { load(): Promise<any>, save(value: any): Promise<any> } | null,
 *   now?: () => number,
 * }} deps
 */
export function createMachine(svc, deps = {}) {
  const now = deps.now ?? (() => Date.now());
  const log = svc.log ?? (() => {});
  const host = deps.host ?? {};
  const st = { prev: null, cpuWin: [], history: [], view: null, mem: null, alertMem: {}, failed: false, platform: null, prefs: { ...DEFAULT_PREFS } };
  /** A última leitura do "O que pesa": { at, data (o summarizeResources) } ou null; ou o erro. */
  let detail = null;
  let detailError = null;
  let reading = null;
  let wantUntil = 0;
  /** A tela voltou depois de um tempo: lê já, sem esperar os 30 s. */
  let forceRead = false;
  let hostMissing = false;
  /** pid:início → a linha de comando. */
  let cmds = new Map();

  // ── As preferências ────────────────────────────────────────────────────────────────────────────
  async function loadPrefs() {
    if (!deps.prefsFile) return;
    try {
      const r = await deps.prefsFile.load();
      const v = r?.ok ? r.value : null;
      if (v && typeof v === "object") st.prefs = { show: v.show !== false, alerts: v.alerts !== false };
    } catch (e) {
      log(`máquina: as preferências não se leram (${message(e)})`);
    }
  }

  async function setPrefs(p = {}) {
    const next = { ...st.prefs };
    if (typeof p.show === "boolean") next.show = p.show;
    if (typeof p.alerts === "boolean") next.alerts = p.alerts;
    st.prefs = next;
    if (deps.prefsFile) {
      const r = await deps.prefsFile.save(next).catch((e) => ({ error: message(e) }));
      if (r?.error) log(`máquina: as preferências não se guardaram (${r.error})`);
    }
    return { ...next };
  }

  // ── A amostra ──────────────────────────────────────────────────────────────────────────────────
  /** O app avisa quando o Terminus em Electron não está (é ele quem avisa); em teste, sempre. */
  function canAlert() {
    if (!st.prefs.alerts) return false;
    if (svc.mode?.test === true) return true;
    return Boolean(svc.snap) && !svc.snap.electronAlive;
  }

  function raise(a0, view) {
    const a = { ...a0, ...(alertText(a0.id, view) ?? {}) };
    log(`alerta: ${a.title} (${a.body})`);
    svc.emit?.("machine.alert", a);
    if (!canAlert()) return;
    try {
      deps.notify?.({ title: `Terminus · ${a.title}`, body: a.body, level: "error" });
      deps.playSound?.("blocked");
    } catch (e) {
      log(`máquina: o aviso não saiu (${message(e)})`);
    }
  }

  async function sample() {
    if (typeof host.machine !== "function") {
      if (!hostMissing) log("máquina: este app não tem a medida da máquina (src/terminus_machine.rs)");
      hostMissing = true;
      return null;
    }
    const t = now();
    let raw;
    try {
      raw = await host.machine();
    } catch (e) {
      if (!st.failed) log(`máquina: não medi (${message(e)})`);
      st.failed = true;
      return null;
    }
    st.platform = raw?.platform ?? st.platform;
    const cpus = Array.isArray(raw?.cpus) ? raw.cpus : [];
    const cpu = cpuPercent(st.prev, cpus);
    st.prev = cpus;
    if (cpu != null) st.cpuWin = [...st.cpuWin, { at: t, v: cpu }].filter((x) => t - x.at <= CPU_WINDOW_MS);
    const avgOf = (ms) => {
      const xs = st.cpuWin.filter((x) => t - x.at <= ms);
      return xs.length ? xs.reduce((a, x) => a + x.v, 0) / xs.length : null;
    };
    // a média de 2 min só vale com quase 2 min de leituras
    const cpuAvg = st.cpuWin.length && t - st.cpuWin[0].at >= 100_000 ? avgOf(CPU_WINDOW_MS) : null;
    const mem = readMemory(raw?.info, raw?.platform, { meminfo: raw?.meminfo ?? null, swapusage: raw?.swapusage ?? null });
    const disks = Array.isArray(raw?.disks) ? raw.disks : [];
    const avg30 = avgOf(MACHINE_HISTORY_MS);
    st.history = pushHistory(
      st.history,
      {
        mem: mem?.totalMB ? Math.round(100 * (1 - mem.availMB / mem.totalMB)) : null,
        commit: mem?.commitLimitMB ? Math.round((100 * mem.commitMB) / mem.commitLimitMB) : null,
        cpu: avg30 == null ? null : Math.round(avg30),
      },
      t,
    );
    st.mem = mem;
    st.view = machineView({ mem, disks, cpu, cpuAvg, cores: raw?.cores ?? cpus.length, history: st.history, at: t });
    st.failed = false;
    // o aviso: um por episódio crítico, em duas leituras seguidas (machine.mjs)
    const { alerts, next } = machineAlerts(st.alertMem, alertItems(st.view));
    st.alertMem = next;
    for (const a of alerts) raise(a, st.view);
    svc.emit?.("machine", st.view);
    return st.view;
  }

  // ── O que pesa ─────────────────────────────────────────────────────────────────────────────────
  async function fillCmds(procs) {
    const heavy = procs.filter((p) => p.mb >= HEAVY_MB).slice(0, 150);
    const need = heavy.filter((p) => !cmds.has(keyOf(p)));
    if (need.length && deps.cmdLines) {
      const got = await deps.cmdLines(need.map((p) => p.pid), st.platform);
      for (const p of need) cmds.set(keyOf(p), got.get(p.pid) ?? "");
    }
    // o que não roda mais sai da memória
    const live = new Set(procs.map(keyOf));
    if (cmds.size > 400) for (const k of [...cmds.keys()]) if (!live.has(k)) cmds.delete(k);
    return (p) => cmds.get(keyOf(p)) ?? "";
  }

  async function readNow() {
    if (typeof host.topProcesses !== "function") throw new Error("o app não lê os processos");
    const procs = await host.topProcesses(0);
    if (!Array.isArray(procs)) throw new Error("a lista de processos veio errada");
    const cmdOf = await fillCmds(procs);
    const mem = st.mem;
    const sessions = (svc.snap?.sessions ?? []).map((s) => ({ id: s.id, name: s.name, pid: s.pid ?? null, state: s.state ?? null }));
    const data = summarizeResources({
      mem: { totalMB: mem?.totalMB ?? 0, freeMB: mem?.availMB ?? 0, commitMB: mem?.commitMB ?? null, commitLimitMB: mem?.commitLimitMB ?? null },
      disks: st.view?.disks ?? [],
      procs: procs.map((p) => ({ ...p, cmd: cmdOf(p) })),
      sessions,
    });
    detail = { at: now(), data };
    detailError = null;
    return detail;
  }

  /** Uma leitura por vez: quem pede no meio dela espera a mesma. */
  function read() {
    if (reading) return reading;
    forceRead = false;
    const mine = (reading = (async () => {
      try {
        await readNow();
      } catch (e) {
        detailError = message(e);
        log(`máquina: não li os processos (${detailError})`);
      } finally {
        if (reading === mine) reading = null;
      }
      return detailView();
    })());
    return mine;
  }

  /** O que a tela mostra do "O que pesa": as 6 sessões que mais ocupam e os 8 programas (sem o `.exe`). */
  function detailView() {
    const d = detail?.data;
    return {
      at: detail?.at ?? null,
      reading: Boolean(reading),
      error: detailError,
      sessions: d
        ? d.sessions
            .filter((s) => s.mb > 0)
            .sort((a, b) => b.mb - a.mb)
            .slice(0, 6)
            .map((s) => ({ id: s.id, name: s.name, state: s.state, mb: s.mb, heavy: s.heavy.map((h) => ({ pid: h.pid, label: h.label, mb: h.mb })) }))
        : [],
      apps: d ? d.apps.slice(0, 8).map((a) => ({ name: a.name.replace(/\.exe$/i, ""), n: a.n, mb: a.mb })) : [],
    };
  }

  function want() {
    const t = now();
    const cold = t >= wantUntil;
    wantUntil = t + WANT_MS;
    // a primeira olhada depois de um tempo lê já (na próxima volta da tarefa)
    if (cold) forceRead = true;
  }

  async function tickDetail() {
    const t = now();
    if (t >= wantUntil || reading) return;
    if (detail && !forceRead && t - detail.at < DETAIL_EVERY_MS && !detailError) return;
    await read();
  }

  async function kill(pidArg) {
    const pid = Number(pidArg);
    if (!Number.isInteger(pid) || pid <= 0) return { error: "pid inválido" };
    if (typeof host.killTree !== "function") return { error: "o app não encerra processos" };
    // lido de novo na hora do clique: o processo tem de continuar sendo de uma sessão
    await read();
    const k = detail?.data?.killable.get(pid);
    if (!k) return { error: T.notKillable };
    let r;
    try {
      r = await host.killTree(pid);
    } catch (e) {
      return { error: message(e) };
    }
    if (r?.error) return { error: r.error };
    log(`máquina: encerrei ${k.label} (pid ${k.pid}, ${k.mb} MB) da sessão ${k.session}`);
    await read();
    return { ok: true, label: k.label, mb: k.mb, session: k.session };
  }

  /**
   * O contrato do Maestro (G7): os recursos lidos agora, no formato do `summarizeResources` do Electron — `text` (vai ao
   * pedido) e `killable` (Map pid → { pid, label, mb, sessionId, session }: só se propõe encerrar o que está aí); com as
   * `sessions` e os `apps` de brinde. Lança se os processos não se leram (o Maestro então diz "não consegui ler agora").
   */
  async function resources() {
    await read();
    if (!detail || detailError) throw new Error(detailError ?? "não li os processos");
    return { text: detail.data.text, killable: detail.data.killable, sessions: detail.data.sessions, apps: detail.data.apps };
  }

  /** Encerra o processo e o que ele abriu (o Rust recusa o sistema e o próprio app): { ok } | { error }. Quem confere se pode é quem chama (o Maestro, com o `killable`; a tela, por `kill`). */
  async function killTree(pidArg) {
    const pid = Number(pidArg);
    if (!Number.isInteger(pid) || pid <= 0) return { error: "pid inválido" };
    if (typeof host.killTree !== "function") return { error: "o app não encerra processos" };
    try {
      const r = await host.killTree(pid);
      if (r?.error) return { error: r.error };
      detail = null; // o que se leu já não vale
      return { ok: true, killed: r?.killed ?? 0 };
    } catch (e) {
      return { error: message(e) };
    }
  }

  const killable = (pid) => detail?.data?.killable.get(Number(pid)) ?? null;

  async function report() {
    if (!detail || now() - detail.at > 60_000) await read();
    return detail?.data?.text ?? null;
  }

  // ── O retrato e os pedidos ─────────────────────────────────────────────────────────────────────
  function onSnapshot(snap) {
    if (!snap) return;
    snap.machine = st.view;
    snap.machinePrefs = { ...st.prefs };
    snap.machineDetail = detail || detailError || reading ? detailView() : null;
  }

  svc.on?.("snapshot", onSnapshot);
  svc.handle?.("machine.view", () => st.view);
  svc.handle?.("machine.detail", async (p) => {
    if (p?.refresh || !detail || now() - detail.at > DETAIL_EVERY_MS) return read();
    return detailView();
  });
  svc.handle?.("machine.report", async () => ({ text: await report() }));
  svc.handle?.("machine.kill", (p) => kill(p?.pid));
  svc.handle?.("machine.prefs", (p) => setPrefs(p));
  svc.every?.(SAMPLE_MS, () => sample(), "máquina: a amostra");
  svc.every?.(3000, () => tickDetail(), "máquina: o que pesa");
  void loadPrefs();

  const api = {
    get view() {
      return st.view;
    },
    get prefs() {
      return { ...st.prefs };
    },
    get detail() {
      return detail || detailError || reading ? detailView() : null;
    },
    want,
    read,
    resources,
    killTree,
    report,
    kill,
    killable,
    sample,
    setPrefs,
  };
  svc.machine = api;
  return api;
}
