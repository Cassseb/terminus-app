// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/machine.mjs, c2601d8), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// A máquina no painel (07/10, o dono: "coloque em algum lugar também
// informações sobre os recursos do dispositivo (RAM, armazenamento e etc) para
// ver como está acontecendo, veja os mais importantes").
//
// Os mais importantes são os que já derrubaram as sessões: a queda de 06/10
// foi o compromisso de memória do Windows no teto (30,4 de 31,7 GB) e o disco
// C: com 0,4 GB. Então: a memória livre, o compromisso (no Windows), o disco e
// a CPU, com o histórico da última meia hora e um aviso quando algo fica
// crítico. Tudo medido de graça, sem abrir processo: o Electron já dá a
// memória (no Windows, o "swap" dele É o compromisso: ullTotalPageFile e
// ullAvailPageFile, provado contra o CIM em 07/10), o Node dá o disco
// (fs.statfs) e a CPU (os.cpus). O que cada sessão ocupa, que precisa listar
// os processos, fica para quando o dono abre "O que pesa" (resources.mjs).
// Aqui está a conta pura; quem mede é o main.mjs.

/** De quanto em quanto tempo se mede (a memória e a CPU mudam rápido). */
export const MACHINE_SAMPLE_MS = 5000;
/** O histórico: um ponto a cada 30 s, a última meia hora. */
export const MACHINE_HISTORY_MS = 30_000;
export const MACHINE_HISTORY_KEEP = 60;

const r1 = (n) => Math.round(n * 10) / 10;

/**
 * A memória, em MB, pelo que o Electron mede (process.getSystemMemoryInfo, em KB).
 * No Linux vale o /proc/meminfo (o "free" do Electron lá não conta o cache que se solta).
 * @param {any} info
 * @param {string} platform
 * @param {{ meminfo?: string | null, swapusage?: string | null }} [extra]
 */
export function readMemory(info, platform, extra = {}) {
  const mb = (kb) => (Number(kb) || 0) / 1024;
  if (platform === 'linux' && extra.meminfo) {
    const v = (k) => {
      const m = new RegExp(`^${k}:\\s+(\\d+)`, 'm').exec(extra.meminfo);
      return m ? Number(m[1]) : null;
    };
    const total = v('MemTotal');
    if (total) {
      const swapTotal = v('SwapTotal') ?? 0;
      return { totalMB: mb(total), availMB: mb(v('MemAvailable') ?? v('MemFree') ?? 0), commitMB: null, commitLimitMB: null, swapTotalMB: mb(swapTotal), swapUsedMB: mb(swapTotal - (v('SwapFree') ?? swapTotal)) };
    }
  }
  if (!info?.total) return null;
  const totalMB = mb(info.total);
  if (platform === 'win32') {
    const limit = Number(info.swapTotal) || 0;
    return { totalMB, availMB: mb(info.free), commitMB: limit ? mb(limit - (Number(info.swapFree) || 0)) : null, commitLimitMB: limit ? mb(limit) : null, swapTotalMB: null, swapUsedMB: null };
  }
  if (platform === 'darwin') {
    // o livre do Mac conta só as páginas vazias; o cache de arquivos e o purgável se soltam na hora (o "Arquivos em cache" do Monitor de Atividade)
    const avail = Math.min(totalMB, mb((Number(info.free) || 0) + (Number(info.fileBacked) || 0) + (Number(info.purgeable) || 0)));
    const swap = parseSwapusage(extra.swapusage);
    return { totalMB, availMB: avail, commitMB: null, commitLimitMB: null, swapTotalMB: swap?.totalMB ?? null, swapUsedMB: swap?.usedMB ?? null };
  }
  const swapTotal = Number(info.swapTotal) || 0;
  return { totalMB, availMB: mb(info.free), commitMB: null, commitLimitMB: null, swapTotalMB: swapTotal ? mb(swapTotal) : null, swapUsedMB: swapTotal ? mb(swapTotal - (Number(info.swapFree) || 0)) : null };
}

/** `sysctl -n vm.swapusage` do Mac: "total = 2048.00M  used = 1155.25M  free = 892.75M  (encrypted)". */
export function parseSwapusage(text) {
  const num = (k) => {
    const m = new RegExp(`${k}\\s*=\\s*([\\d.]+)([KMGT])`, 'i').exec(String(text ?? ''));
    if (!m) return null;
    const f = { K: 1 / 1024, M: 1, G: 1024, T: 1024 * 1024 }[m[2].toUpperCase()];
    return Number(m[1]) * f;
  };
  const totalMB = num('total');
  const usedMB = num('used');
  return totalMB == null || usedMB == null ? null : { totalMB, usedMB };
}

/** A CPU ocupada entre duas leituras de os.cpus(), em %. */
export function cpuPercent(before, after) {
  if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length || !after.length) return null;
  let idle = 0;
  let total = 0;
  after.forEach((c, i) => {
    const a = before[i]?.times;
    const b = c?.times;
    if (!a || !b) return;
    const d = (k) => Math.max(0, (b[k] ?? 0) - (a[k] ?? 0));
    idle += d('idle');
    total += d('user') + d('nice') + d('sys') + d('irq') + d('idle');
  });
  return total > 0 ? Math.max(0, Math.min(100, 100 * (1 - idle / total))) : null;
}

// Os níveis. "crit" é o que já derrubou sessões; "warn", o caminho até lá.
/** A memória livre: crítica abaixo de 5% (ou 400 MB), atenção abaixo de 10%. */
export function memLevel(m) {
  if (!m?.totalMB) return 'ok';
  const p = m.availMB / m.totalMB;
  return p < 0.05 || m.availMB < 400 ? 'crit' : p < 0.1 ? 'warn' : 'ok';
}
/** O compromisso do Windows: o VS Code caiu a 96%. Crítico a partir de 95%, atenção a partir de 88%. */
export function commitLevel(m) {
  if (!m?.commitLimitMB) return null;
  const p = m.commitMB / m.commitLimitMB;
  return p >= 0.95 ? 'crit' : p >= 0.88 ? 'warn' : 'ok';
}
/** O disco: em GB, não em %, porque o que falta para uma build, um Docker ou o próprio sistema é espaço de verdade. */
export function diskLevel(d) {
  if (!d?.totalMB) return 'ok';
  return d.freeMB < 3 * 1024 ? 'crit' : d.freeMB < 10 * 1024 ? 'warn' : 'ok';
}
/** A CPU só preocupa sustentada: a média dos últimos 2 min acima de 90%. */
export function cpuLevel(avg) {
  return avg != null && avg >= 90 ? 'warn' : 'ok';
}

/**
 * Os discos sem repetição (07/10: o G: e o J: do dono são o Google Drive, unidades
 * virtuais que mostram o espaço do disco onde ele guarda o cache — o mesmo C:).
 * O mesmo total e quase o mesmo livre é o mesmo disco: fica o primeiro (o do sistema).
 */
export function uniqueDisks(disks) {
  const out = [];
  for (const d of disks ?? []) {
    if (!d?.totalMB) continue;
    if (out.some((o) => Math.abs(o.totalMB - d.totalMB) <= o.totalMB * 0.005 && Math.abs(o.freeMB - d.freeMB) <= Math.max(1024, o.freeMB * 0.05))) continue;
    out.push(d);
  }
  return out;
}

const RANK = { ok: 0, warn: 1, crit: 2 };
const worse = (a, b) => ((RANK[b] ?? 0) > (RANK[a] ?? 0) ? b : a);
const gb = (mb) => `${r1(mb / 1024).toFixed(1).replace('.', ',')} GB`;

/**
 * O retrato da máquina para a tela.
 * @param {{ mem: ReturnType<typeof readMemory>, disks: Array<{ name: string, freeMB: number, totalMB: number }>, cpu: number | null, cpuAvg?: number | null, cores?: number, history?: Array<{ at: number, mem: number | null, commit: number | null, cpu: number | null }>, at: number }} x
 */
export function machineView({ mem, disks, cpu, cpuAvg = null, cores = 0, history = [], at }) {
  const out = { at, mem: null, commit: null, swap: null, disks: [], cpu: null, history, worst: 'ok', headline: null };
  const notes = [];
  if (mem?.totalMB) {
    const level = memLevel(mem);
    out.mem = { totalMB: Math.round(mem.totalMB), availMB: Math.round(mem.availMB), usedPct: Math.round(100 * (1 - mem.availMB / mem.totalMB)), level };
    out.worst = worse(out.worst, level);
    if (level !== 'ok') notes.push([level, `memória com ${gb(mem.availMB)} livres`]);
    const cl = commitLevel(mem);
    if (cl) {
      out.commit = { usedMB: Math.round(mem.commitMB), limitMB: Math.round(mem.commitLimitMB), pct: Math.round((100 * mem.commitMB) / mem.commitLimitMB), level: cl };
      out.worst = worse(out.worst, cl);
      if (cl !== 'ok') notes.push([cl, `compromisso em ${out.commit.pct}%`]);
    }
    if (mem.swapTotalMB) out.swap = { usedMB: Math.round(mem.swapUsedMB ?? 0), totalMB: Math.round(mem.swapTotalMB) };
  }
  for (const d of uniqueDisks(disks)) {
    const level = diskLevel(d);
    out.disks.push({ name: d.name, freeMB: Math.round(d.freeMB), totalMB: Math.round(d.totalMB), usedPct: Math.round(100 * (1 - d.freeMB / d.totalMB)), level });
    out.worst = worse(out.worst, level);
    if (level !== 'ok') notes.push([level, `disco ${d.name} com ${gb(d.freeMB)} livres`]);
  }
  if (cpu != null) {
    const level = cpuLevel(cpuAvg);
    out.cpu = { pct: Math.round(cpu), avgPct: cpuAvg == null ? null : Math.round(cpuAvg), cores, level };
    out.worst = worse(out.worst, level);
    if (level !== 'ok') notes.push([level, `CPU em ${Math.round(cpuAvg)}% há 2 min`]);
  }
  // a manchete: o pior primeiro
  notes.sort((a, b) => RANK[b[0]] - RANK[a[0]]);
  out.headline = notes.length ? notes.map((n) => n[1]).join(' · ') : null;
  return out;
}

/** Junta um ponto ao histórico, um a cada MACHINE_HISTORY_MS, e guarda a última meia hora. */
export function pushHistory(history, point, now) {
  const last = history[history.length - 1];
  if (last && now - last.at < MACHINE_HISTORY_MS) return history;
  return [...history, { ...point, at: now }].slice(-MACHINE_HISTORY_KEEP);
}

/**
 * Os avisos: um por episódio, quando um recurso fica crítico em duas leituras
 * seguidas (um pico de 5 s não avisa). O episódio só acaba quando ele volta ao
 * normal (não basta voltar a "atenção"), para não avisar de novo a cada vaivém
 * em volta do limite.
 * @param {Record<string, { crit: number, told: boolean }>} memory
 * @param {Array<{ id: string, level: string | null, title: string, body: string }>} items
 */
export function machineAlerts(memory, items) {
  const next = {};
  const alerts = [];
  for (const it of items) {
    if (!it.level) continue;
    const m = memory[it.id] ?? { crit: 0, told: false };
    const crit = it.level === 'crit' ? m.crit + 1 : 0;
    let told = it.level === 'ok' ? false : m.told;
    if (crit >= 2 && !told) {
      alerts.push({ id: it.id, title: it.title, body: it.body });
      told = true;
    }
    next[it.id] = { crit, told };
  }
  return { alerts, next };
}

/** O que avisar de cada recurso, a partir do retrato. */
export function alertItems(view) {
  const items = [];
  if (view.mem) items.push({ id: 'mem', level: view.mem.level, title: 'Memória quase no fim', body: `${gb(view.mem.availMB)} livres de ${gb(view.mem.totalMB)}: as sessões e o editor podem cair. Feche o que não usa ou veja "O que pesa" no painel.` });
  if (view.commit) items.push({ id: 'commit', level: view.commit.level, title: `Compromisso de memória em ${view.commit.pct}%`, body: `${gb(view.commit.usedMB)} de ${gb(view.commit.limitMB)}: no limite, o Windows derruba programas (foi o que fechou o VS Code em 06/10).` });
  for (const d of view.disks) items.push({ id: `disk:${d.name}`, level: d.level, title: `Disco ${d.name} quase cheio`, body: `${gb(d.freeMB)} livres: builds, o Docker e o próprio sistema podem falhar.` });
  return items;
}
