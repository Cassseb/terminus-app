// Terminus · as contas das telas da máquina (pacote S1), sem `gpui-kit` nem `herdr` (testadas no Node):
// as células de cada recurso (o `buildMachineCells` do Machine.tsx do Electron, na língua da tela), as
// notas do pior nível, o gráfico da última meia hora em segmentos de px, as barras de "O que pesa" e a
// grade da aba. O retrato vem de `snap.machine` (lib/machine.js, o `machineView` do Electron).
import { T } from "../texts/machine.js";

const RANK = { ok: 0, warn: 1, crit: 2 };

/** A cor de cada nível, sobre as do tema: verde, âmbar (o do "já passou do limiar") e vermelho. */
export const levelColor = (t, level) => (level === "crit" ? t.ansi1 : level === "warn" ? t.ansi3 : t.ansi2);

/**
 * Um recurso por célula: o nome, o número, a barra, o nível, a dica e a linha de baixo.
 * @returns {Array<{ key: string, label: string, value: string, pct: number, level: string, title: string, detail: string }>}
 */
export function cellsOf(m, Tx = T) {
  if (!m) return [];
  const gb = Tx.gb;
  const cells = [];
  if (m.mem) cells.push({ key: "mem", label: Tx.mem, value: `${m.mem.usedPct}%`, pct: m.mem.usedPct, level: m.mem.level, detail: Tx.detail.mem(m.mem, gb), title: Tx.cells.mem(m.mem, gb) });
  if (m.commit) cells.push({ key: "commit", label: Tx.commit, value: `${m.commit.pct}%`, pct: m.commit.pct, level: m.commit.level, detail: Tx.detail.commit(m.commit, gb), title: Tx.cells.commit(m.commit, gb) });
  if (m.swap && m.swap.totalMB > 0) {
    const p = Math.round((100 * m.swap.usedMB) / m.swap.totalMB);
    cells.push({ key: "swap", label: Tx.swap, value: `${p}%`, pct: p, level: "ok", detail: Tx.detail.swap(m.swap, gb), title: Tx.cells.swap(m.swap, gb) });
  }
  for (const d of m.disks ?? []) {
    cells.push({ key: `disk-${d.name}`, label: Tx.disk(d.name), value: gb(d.freeMB), pct: d.usedPct, level: d.level, detail: Tx.detail.disk(d, gb), title: Tx.cells.disk(d, gb) });
  }
  if (m.cpu) cells.push({ key: "cpu", label: Tx.cpu, value: `${m.cpu.pct}%`, pct: m.cpu.pct, level: m.cpu.level, detail: Tx.detail.cpu(m.cpu), title: Tx.cells.cpu(m.cpu) });
  return cells;
}

/** As notas dos recursos fora do normal, a pior primeiro (a manchete do Electron, na língua da tela). */
export function notesOf(m, Tx = T) {
  if (!m) return [];
  const gb = Tx.gb;
  const notes = [];
  if (m.mem && m.mem.level !== "ok") notes.push([m.mem.level, Tx.notes.mem(m.mem, gb)]);
  if (m.commit && m.commit.level !== "ok") notes.push([m.commit.level, Tx.notes.commit(m.commit)]);
  for (const d of m.disks ?? []) if (d.level !== "ok") notes.push([d.level, Tx.notes.disk(d, gb)]);
  if (m.cpu && m.cpu.level !== "ok" && m.cpu.avgPct != null) notes.push([m.cpu.level, Tx.notes.cpu(m.cpu)]);
  // a ordem é estável: o mesmo nível mantém a de cima (memória, compromisso, discos, CPU)
  return notes.map((n, i) => ({ n, i })).sort((a, b) => RANK[b.n[0]] - RANK[a.n[0]] || a.i - b.i).map((x) => x.n[1]);
}

/** O pior nível do retrato. */
export const worstOf = (m) => (m?.worst === "crit" || m?.worst === "warn" ? m.worst : "ok");

// ── O gráfico da última meia hora ──────────────────────────────────────────────────────────────────
/** As séries do gráfico: a chave no histórico, o nome e a linha de atenção de cada uma. */
export const SERIES = [
  { key: "mem", label: (Tx) => Tx.mem, warn: 90 },
  { key: "commit", label: (Tx) => Tx.commit, warn: 88 },
  { key: "cpu", label: (Tx) => Tx.cpu, warn: 90 },
];

/** Um ponto a cada 30 s: o gráfico só existe com 2 pontos ou mais. */
export const chartReady = (history) => Array.isArray(history) && history.length >= 2;

/** Quantos minutos o gráfico cobre. */
export const chartSpanMin = (history) => (history?.length ? Math.round((history[history.length - 1].at - history[0].at) / 60_000) : 0);

/** As séries que têm algum valor no histórico. */
export const chartSeries = (history) => SERIES.filter((s) => (history ?? []).some((p) => p[s.key] != null));

/**
 * A linha de uma série em segmentos de px: um por ponto, indo do ponto anterior até o dele (uma coluna
 * é um pedaço vertical contínuo, sem buraco entre as colunas). `null` onde falta valor.
 * @param {Array<number | null | undefined>} values de 0 a 100
 * @param {number} H altura do gráfico em px
 * @returns {Array<{ top: number, h: number } | null>}
 */
export function lineSegments(values, H, thick = 2) {
  const y = (v) => H - (Math.max(0, Math.min(100, v)) / 100) * H;
  let prev = null;
  return values.map((v) => {
    if (v == null) {
      prev = null;
      return null;
    }
    const a = y(v);
    const b = prev == null ? a : y(prev);
    prev = v;
    const top = Math.max(0, Math.min(a, b) - thick / 2);
    const h = Math.min(H - top, Math.abs(a - b) + thick);
    return { top: Math.round(top * 10) / 10, h: Math.round(h * 10) / 10 };
  });
}

/** O y (px) de uma linha horizontal em v%. */
export const yOf = (v, H) => Math.round((H - (Math.max(0, Math.min(100, v)) / 100) * H) * 10) / 10;

// ── O que pesa ─────────────────────────────────────────────────────────────────────────────────────
/** A fração de cada item sobre o maior (0 a 1), para a barra. */
export function barFractions(items) {
  const max = Math.max(1, ...items.map((x) => x.mb));
  return items.map((x) => x.mb / max);
}

// ── A grade da aba ─────────────────────────────────────────────────────────────────────────────────
export const PAD = 14;
export const GAP = 10;
export const MIN_CELL = 170;
/** A partir daqui, o gráfico e os avisos (e as duas listas de baixo) ficam lado a lado. */
export const WIDE_FROM = 640;
/** A largura que se supõe até o gerenciador medir a dele. */
export const DEFAULT_WIDTH = 720;

/** As colunas das células e a largura de cada uma, em px, para a largura da aba. */
export function gridOf(width, count) {
  const inner = Math.max(240, (width ?? DEFAULT_WIDTH) - PAD * 2);
  const cols = Math.max(1, Math.min(Math.max(1, count), Math.floor((inner + GAP) / (MIN_CELL + GAP))));
  const cell = Math.floor((inner - GAP * (cols - 1)) / cols);
  return { inner, cols, cell };
}
