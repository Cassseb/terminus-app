// Terminus · a parte `agents` (pacote S4): os leitores — o que o Codex, o OpenCode e o Antigravity gravam no disco, e
// quem está aberto. SÓ LÊ: nada aqui grava nas pastas dos agentes nem nas do Terminus em Electron (decisão D1). Sem
// `herdr` nem `terminus`: o `host` chega de fora (units/agents.js no app; um de mentira nos testes).
//
// De onde vem cada coisa (o mesmo do Electron 0.2.56: src/main/agents/*.mjs e o scanAgents/readAgy do main.mjs):
// - Codex: <CODEX_HOME>/sessions/AAAA/MM/DD/rollout-…-<id>.jsonl (o começo e o fim: lib/agents/codex.js) e o título no
//   session_index.jsonl. Quem está aberto é quem segura <CODEX_HOME>/thread-writer-locks/<id>.lock:
//     · no Mac e no Linux, o `lsof`, como o Electron;
//     · no Windows (o desenho, 4.5), os processos codex.exe (o `processList` do R1), a pasta da aba onde cada um roda e
//       a hora do session_meta contra o início do processo (`assignCodex`); com dúvida (um rollout que serve a dois
//       processos, ou um processo sem rollout), o `terminus-win.exe locks` do Electron, se ele estiver nesta máquina —
//       ele só pergunta ao Restart Manager quem segura cada trava, não muda nada.
// - OpenCode: <dados do Terminus>/opencode/feeds/<sessão>.json, que o plugin do Terminus grava dentro de cada OpenCode;
//   fica a sessão mais recente de cada processo vivo e as que trabalham ou esperam (pickOpencode). O arquivo velho de
//   processo morto o Electron apaga; aqui só se pula.
// - Antigravity: <dados do Terminus>/agy/feed/<conversa>.json (a statusline dele, agy-feed.cjs): o retrato mais novo de
//   cada processo vivo, e o fim da conversa (transcript_full.jsonl) para a última resposta.
//
//   host: {
//     windows, platform ('win32' | 'darwin' | 'linux'), home, codexHome? (o CODEX_HOME, quando se sabe), join(...partes),
//     listDir(dir) → nomes | null,  listFiles(dir) → [{ name, size, mtime }] | null,  fileInfo(path) → { size, mtime } | null,
//     readTail(path, bytes) → texto | null,  readRange(path, offset, bytes) → { text, next, size } | null,
//     processTree(pids) → { [pid]: { ppid, exe, start, alive } },  processes(pids) → { [pid]: { alive, start } },
//     exec(cmd, args, { timeout }) → { code, stdout, stderr },
//   }

import { parseRollout, parseJsonl, parseSessionIndex, parseWinLocks, addPatchLines } from '../lib/agents/codex.js';
import { pickOpencode } from '../lib/agents/opencode.js';
import { AGY_FEED_TTL_MS, agyLastTurn } from '../lib/agents/agy.js';

/** O fim do rollout (o estado) e o começo (a pasta): os mesmos do Electron (readRollout). */
const TAIL_BYTES = 512 * 1024;
const HEAD_BYTES = 64 * 1024;
const LOCK_DIR = 'thread-writer-locks';
const ID_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
/** As pastas do Codex (~/.codex, ~/.codex2…) mudam pouco: relidas a cada tanto. */
const HOMES_EVERY_MS = 60_000;
/** A folga entre o início do processo e a hora do session_meta (e o rollout escrito "depois" dele). */
export const CODEX_SLACK_MS = 10_000;
/** O ajudante do Electron, quando há dúvida: no máximo uma vez a cada tanto para o mesmo conjunto de processos. */
const HELPER_EVERY_MS = 15_000;
/** A pasta das travas guarda uma por sessão que já existiu: listada no máximo a cada tanto. */
const LOCKS_EVERY_MS = 10_000;
/** O session_index.jsonl pode crescer: os títulos recentes estão no fim. */
const INDEX_BYTES = 2 << 20;
/** As linhas dos patches: lidas aos pedaços, no máximo tanto por leitura (o rollout grande chega lá em algumas). */
const PATCH_CHUNK = 1 << 20;
const PATCH_BUDGET = 8 << 20;
/** O fim da conversa do Antigravity. */
const AGY_TAIL = 1 << 20;

export const baseOf = (p) => String(p ?? '').split(/[\\/]/).filter(Boolean).pop() ?? '';
export const normPath = (p) => String(p ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const parse = (text) => {
  if (typeof text !== 'string' || !text.trim()) return null;
  try {
    return JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return null;
  }
};

/** O início de um processo (o `start` do R1) em ms desde 1970: o FILETIME do Windows ou os µs do Mac; null no Linux. */
export function startMs(start, platform) {
  const s = String(start ?? '');
  if (!/^\d+$/.test(s)) return null;
  if (platform === 'win32') return Math.round(Number(s) / 1e4 - 11644473600000);
  if (platform === 'darwin') return Math.round(Number(s) / 1000);
  return null;
}

/** É o Codex (o binário nativo que segura as travas)? */
export const isCodexProcess = (row) => /^codex(\.exe)?$/i.test(baseOf(row?.exe || row?.name));

/**
 * O `lsof -F pn +d <pasta>` → id da sessão → pid que segura a trava: a conta do parseLockHolders do Electron, sem o
 * `node:path` (o lsof só existe no Mac e no Linux, onde o separador é `/`).
 * @returns {Map<string, { pid: number, home: string }>}
 */
export function lockHoldersFromLsof(stdout) {
  const out = new Map();
  let pid = null;
  for (const line of String(stdout ?? '').split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid) {
      const file = line.slice(1);
      const parts = file.split('/');
      if (!file.endsWith('.lock') || parts.length < 3 || parts[parts.length - 2] !== LOCK_DIR) continue;
      const id = parts[parts.length - 1].slice(0, -'.lock'.length).match(ID_RE)?.[1];
      if (id && !out.has(id)) out.set(id, { pid, home: parts.slice(0, -2).join('/') });
    }
  }
  return out;
}

/**
 * Windows, sem o ajudante: de qual sessão é cada processo do Codex (o desenho, 4.5). Serve a um processo o rollout
 * escrito depois que ele nasceu e, quando a aba diz a pasta dele, só o da mesma pasta. Primeiro as sessões novas (o
 * rollout que nasceu depois do processo; do processo mais novo para o mais velho, cada um com o mais recente), depois
 * as retomadas (do mais velho para o mais novo). `ambiguous`: um rollout entregue servia a mais de um processo, ou um
 * processo ficou sem — aí vale o ajudante, se houver.
 * @param {Array<{ pid: number, startedAt: number | null, cwd: string | null }>} procs
 * @param {Array<{ id: string, home: string, startedAt: number | null, mtime: number, cwd: string | null }>} cands
 * @returns {{ holders: Map<string, { pid: number, home: string }>, ambiguous: boolean }}
 */
export function assignCodex(procs, cands, slack = CODEX_SLACK_MS) {
  const fits = (p, c) => (!p.cwd || !c.cwd || normPath(p.cwd) === normPath(c.cwd)) && (p.startedAt == null || c.mtime >= p.startedAt - slack);
  const fresh = (p, c) => p.startedAt != null && c.startedAt != null && c.startedAt >= p.startedAt - slack;
  const taken = new Set();
  const done = new Set();
  const holders = new Map();
  const best = (p, ok) => cands.filter((c) => !taken.has(c.id) && fits(p, c) && ok(c)).sort((a, b) => b.mtime - a.mtime)[0] ?? null;
  const give = (p, c) => {
    taken.add(c.id);
    done.add(p.pid);
    holders.set(c.id, { pid: p.pid, home: c.home });
  };
  const byStart = (dir) => [...procs].sort((a, b) => dir * ((a.startedAt ?? 0) - (b.startedAt ?? 0)) || a.pid - b.pid);
  for (const p of byStart(-1)) {
    const c = best(p, (x) => fresh(p, x));
    if (c) give(p, c);
  }
  for (const p of byStart(1)) {
    if (done.has(p.pid)) continue;
    const c = best(p, () => true);
    if (c) give(p, c);
  }
  const shared = cands.some((c) => holders.has(c.id) && procs.filter((p) => fits(p, c)).length > 1);
  return { holders, ambiguous: shared || procs.some((p) => !done.has(p.pid)) };
}

/** Onde está o `terminus-win.exe` do Electron, pelo processo dele que roda agora (do código ou instalado); null sem ele. */
export function helperCandidates(rows, join) {
  const out = [];
  for (const r of rows ?? []) {
    const exe = String(r?.exe ?? '');
    const low = exe.toLowerCase();
    if (/[\\/]electron\.exe$/.test(low) && low.includes('znotch')) {
      const root = exe.split(/[\\/]node_modules[\\/]/i)[0];
      if (root && root !== exe) out.push(join(root, 'bin', 'terminus-win.exe'));
    } else if (/[\\/]terminus\.exe$/.test(low) && /[\\/]programs[\\/]terminus[\\/]/.test(low)) {
      out.push(join(exe.replace(/[\\/][^\\/]+$/, ''), 'resources', 'bin', 'terminus-win.exe'));
    }
  }
  return [...new Set(out)];
}

// ── Codex ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * O leitor do Codex, com o que não muda guardado entre uma leitura e outra (as pastas, onde fica cada rollout, o
 * rollout já interpretado pela data e o tamanho, os títulos, as linhas dos patches lidas só do que cresceu).
 *   read({ rows, cwdOf, now }) → { sessions: [{ id, pid, codexHome, file, title, cwd, info }], limits: [{ home, rateLimits, at }] }
 *     rows   os processos da máquina (processList), já lidos nesta volta
 *     cwdOf  (pid) → a pasta da aba onde o processo roda, ou null (fora das abas)
 */
export function createCodexReader(host, { log = () => {}, slack = CODEX_SLACK_MS } = {}) {
  const join = (...p) => host.join(...p);
  let homes = { at: -Infinity, list: [] };
  const rolloutOf = new Map(); // id → caminho
  const parsed = new Map(); // caminho → { size, mtime, info }
  const heads = new Map(); // caminho → { id, cwd, startedAt } (o começo não muda)
  const linesOf = new Map(); // caminho → { offset, acc }
  const titlesOf = new Map(); // pasta → { mtime, size, map }
  const limitsOf = new Map(); // caminho → { mtime, size, got }
  let helper = { key: '', at: -Infinity, holders: null, path: undefined, pathAt: -Infinity };

  async function codexHomes(now) {
    if (now - homes.at < HOMES_EVERY_MS) return homes.list;
    const names = ((await host.listDir(host.home)) ?? []).filter((n) => /^\.codex[\w-]*$/.test(n)).sort();
    const list = [];
    // a do CODEX_HOME primeiro (quando o app a conhece: o `whoami` do R1), depois as ~/.codex* com travas
    for (const h of [host.codexHome, ...names.map((n) => join(host.home, n))].filter(Boolean)) {
      if (!list.includes(h) && (await host.listFiles(join(h, LOCK_DIR)))) list.push(h);
    }
    homes = { at: now, list };
    return list;
  }

  /** As pastas e arquivos de uma pasta, do mais novo para o mais velho (os nomes levam a data). */
  const newest = async (dir) => ((await host.listDir(dir)) ?? []).slice().sort().reverse();

  async function findRollout(home, id) {
    const known = rolloutOf.get(id);
    if (known && (await host.fileInfo(known))) return known;
    const root = join(home, 'sessions');
    for (const y of await newest(root)) {
      for (const m of await newest(join(root, y))) {
        for (const d of await newest(join(root, y, m))) {
          const hit = (await newest(join(root, y, m, d))).find((n) => n.endsWith('.jsonl') && n.includes(id));
          if (hit) {
            const f = join(root, y, m, d, hit);
            rolloutOf.set(id, f);
            return f;
          }
        }
      }
    }
    return null;
  }

  /** Os rollouts mais novos de uma pasta do Codex, até `max` (pelo nome, que leva a data e a hora). */
  async function newestRollouts(home, max) {
    const root = join(home, 'sessions');
    const out = [];
    for (const y of await newest(root)) {
      for (const m of await newest(join(root, y))) {
        for (const d of await newest(join(root, y, m))) {
          for (const n of await newest(join(root, y, m, d))) {
            if (!n.endsWith('.jsonl')) continue;
            out.push(join(root, y, m, d, n));
            if (out.length >= max) return out;
          }
        }
      }
    }
    return out;
  }

  /**
   * Os rollouts escritos desde `since`, dos dias a partir de `sinceDay` ("AAAA/MM/DD"), do mais novo para o mais
   * velho, até `max`: uma listagem por pasta de dia, que já traz a data e o tamanho de cada arquivo.
   */
  async function recentRollouts(home, since, sinceDay, max = 40) {
    const root = join(home, 'sessions');
    const out = [];
    for (const y of await newest(root)) {
      for (const m of await newest(join(root, y))) {
        for (const d of await newest(join(root, y, m))) {
          if (`${y}/${m}/${d}` < sinceDay) return out;
          const files = ((await host.listFiles(join(root, y, m, d))) ?? []).filter((f) => f.name.endsWith('.jsonl') && f.mtime >= since);
          for (const f of files.sort((a, b) => b.mtime - a.mtime)) {
            out.push({ file: join(root, y, m, d, f.name), mtime: f.mtime, size: f.size });
            if (out.length >= max) return out;
          }
        }
      }
    }
    return out;
  }

  /** O começo do rollout (o session_meta): o id, a pasta e a hora em que a sessão nasceu. */
  async function headOf(file) {
    if (heads.has(file)) return heads.get(file);
    const r = await host.readRange(file, 0, HEAD_BYTES);
    const meta = parseJsonl(r?.text ?? '', false).find((e) => e?.type === 'session_meta');
    const p = meta?.payload ?? {};
    const id = String(p.id ?? p.session_id ?? baseOf(file).match(ID_RE)?.[1] ?? '');
    const head = { id: id || null, cwd: p.cwd ?? null, startedAt: Date.parse(p.timestamp ?? meta?.timestamp) || null };
    if (heads.size > 500) heads.clear();
    heads.set(file, head);
    return head;
  }

  /** O começo (session_meta, turn_context) e o fim do rollout — o meio não muda o que o painel mostra. */
  async function readRollout(file, info) {
    if (info.size <= HEAD_BYTES + TAIL_BYTES) return parseJsonl((await host.readTail(file, info.size + 1)) ?? '', false);
    const head = await host.readRange(file, 0, HEAD_BYTES);
    const tail = await host.readTail(file, TAIL_BYTES);
    return [...parseJsonl(head?.text ?? '', false).filter((e) => e?.type === 'session_meta' || e?.type === 'turn_context'), ...parseJsonl(tail ?? '', false)];
  }

  /** As linhas dos patches que entraram, do arquivo inteiro, lendo só o que cresceu (no máximo PATCH_BUDGET por vez). */
  async function patchTotals(file, size) {
    let c = linesOf.get(file);
    if (!c || size < c.offset) c = { offset: 0, acc: { added: 0, removed: 0, open: new Map() } };
    let budget = PATCH_BUDGET;
    while (c.offset < size && budget > 0) {
      const r = await host.readRange(file, c.offset, PATCH_CHUNK);
      if (!r || r.next <= c.offset) break;
      budget -= r.next - c.offset;
      c.offset = r.next;
      const lines = r.text.split('\n').filter((l) => l.includes('apply_patch') || l.includes('_output'));
      if (lines.length) addPatchLines(parseJsonl(lines.join('\n'), false), c.acc);
    }
    linesOf.set(file, c);
    return { added: c.acc.added, removed: c.acc.removed };
  }

  async function titles(list) {
    const out = new Map();
    for (const h of list) {
      const f = join(h, 'session_index.jsonl');
      const info = await host.fileInfo(f);
      if (!info) continue;
      let c = titlesOf.get(h);
      if (!c || c.mtime !== info.mtime || c.size !== info.size) {
        c = { mtime: info.mtime, size: info.size, map: parseSessionIndex((await host.readTail(f, INDEX_BYTES)) ?? '') };
        titlesOf.set(h, c);
      }
      for (const [k, v] of c.map) out.set(k, v);
    }
    return out;
  }

  /** Os limites da conta de cada pasta: o último token_count com rate_limits dos rollouts mais novos. */
  async function limits(list) {
    const out = [];
    for (const h of list) {
      for (const f of await newestRollouts(h, 5)) {
        const info = await host.fileInfo(f);
        if (!info) continue;
        const c = limitsOf.get(f);
        let got = c && c.mtime === info.mtime && c.size === info.size ? c.got : undefined;
        if (got === undefined) {
          const i = parseRollout(parseJsonl((await host.readTail(f, TAIL_BYTES)) ?? '', false));
          got = i.rateLimits ? { rateLimits: i.rateLimits, at: i.rateLimitsAt ?? info.mtime } : null;
          if (limitsOf.size > 100) limitsOf.clear();
          limitsOf.set(f, { mtime: info.mtime, size: info.size, got });
        }
        if (got) {
          out.push({ home: h, ...got });
          break;
        }
      }
    }
    return out;
  }

  /** As travas de uma pasta (uma por sessão que já existiu: a lista cresce), relidas a cada tanto. */
  const locksOf = new Map(); // pasta → { at, list }
  async function locks(home, now) {
    const c = locksOf.get(home);
    if (c && now - c.at < LOCKS_EVERY_MS) return c.list;
    const list = (await host.listFiles(join(home, LOCK_DIR))) ?? [];
    locksOf.set(home, { at: now, list });
    return list;
  }

  /** Mac e Linux: quem segura cada trava, pelo lsof (o Electron faz igual). */
  async function lsofHolders(list) {
    const args = ['-F', 'pn'];
    for (const h of list) args.push('+d', join(h, LOCK_DIR));
    const r = await host.exec('lsof', args, { timeout: 4000 });
    return lockHoldersFromLsof(r?.stdout ?? '');
  }

  /** O ajudante do Electron (Windows), se ele estiver nesta máquina: o caminho, achado pelo processo dele. */
  async function helperPath(rows, now) {
    if (helper.path !== undefined && now - helper.pathAt < HOMES_EVERY_MS) return helper.path;
    let found = null;
    for (const p of helperCandidates(rows, join)) {
      if (await host.fileInfo(p)) {
        found = p;
        break;
      }
    }
    helper = { ...helper, path: found, pathAt: now };
    return found;
  }

  /** Windows: os processos do Codex e os rollouts que podem ser deles; com dúvida, o ajudante decide. */
  async function windowsHolders(list, rows, cwdOf, now) {
    const codex = rows.filter(isCodexProcess);
    if (!codex.length) return new Map();
    const tree = (await host.processTree(codex.map((r) => r.pid))) ?? {};
    const procs = codex
      .filter((r) => tree[String(r.pid)]?.alive !== false)
      .map((r) => ({ pid: r.pid, startedAt: startMs(tree[String(r.pid)]?.start, host.platform), cwd: cwdOf(r.pid) }));
    if (!procs.length) return new Map();
    const since = Math.min(...procs.map((p) => p.startedAt ?? now)) - slack;
    const day = new Date(since - 24 * 3600e3);
    const sinceDay = `${day.getFullYear()}/${String(day.getMonth() + 1).padStart(2, '0')}/${String(day.getDate()).padStart(2, '0')}`;
    const cands = new Map();
    const consider = async (home, file, known = null) => {
      if (!file) return;
      const info = known ?? (await host.fileInfo(file));
      if (!info || info.mtime < since) return;
      const head = await headOf(file);
      if (!head.id || cands.has(head.id)) return;
      rolloutOf.set(head.id, file);
      cands.set(head.id, { id: head.id, home, startedAt: head.startedAt, mtime: info.mtime, cwd: head.cwd, file });
    };
    for (const h of list) {
      // as sessões novas: os rollouts dos dias de agora (uma listagem por dia, com a data de cada arquivo); as
      // retomadas: a trava tocada depois que o Codex abriu
      for (const f of await recentRollouts(h, since, sinceDay)) await consider(h, f.file, f);
      for (const l of await locks(h, now)) {
        const id = l.name.endsWith('.lock') ? l.name.slice(0, -5).match(ID_RE)?.[1] : null;
        if (id && !cands.has(id) && l.mtime >= since) await consider(h, await findRollout(h, id));
      }
    }
    const { holders, ambiguous } = assignCodex(procs, [...cands.values()], slack);
    if (!ambiguous) return holders;
    const exe = await helperPath(rows, now);
    if (!exe) return holders;
    const key = procs.map((p) => p.pid).sort((a, b) => a - b).join(',');
    if (helper.key === key && helper.holders && now - helper.at < HELPER_EVERY_MS) return helper.holders;
    try {
      const r = await host.exec(exe, ['locks', ...list.map((h) => join(h, LOCK_DIR))], { timeout: 8000 });
      const got = parseWinLocks(parse(r?.stdout));
      helper = { ...helper, key, at: now, holders: got };
      return got;
    } catch (e) {
      log(`Codex: o ajudante não respondeu (${String(e?.message ?? e)}); fica a conta pela hora e pela pasta`);
      helper = { ...helper, key, at: now, holders };
      return holders;
    }
  }

  async function read({ rows = [], cwdOf = () => null, now = Date.now() } = {}) {
    const list = await codexHomes(now);
    if (!list.length) return { sessions: [], limits: [] };
    // nenhum Codex rodando: nada aberto, e os limites só valem para as contas com sessão aberta (codexAccounts)
    if (rows.length && !rows.some(isCodexProcess)) return { sessions: [], limits: [] };
    const holders = host.windows ? await windowsHolders(list, rows, cwdOf, now) : await lsofHolders(list);
    if (!holders.size) return { sessions: [], limits: [] };
    const names = await titles(list);
    const out = [];
    for (const [id, { pid, home }] of holders) {
      const file = await findRollout(home, id);
      let info = null;
      if (file) {
        try {
          const st = await host.fileInfo(file);
          const c = parsed.get(file);
          if (st && c && c.mtime === st.mtime && c.size === st.size) info = c.info;
          else if (st) {
            info = { ...parseRollout(await readRollout(file, st)), lines: await patchTotals(file, st.size) };
            parsed.set(file, { mtime: st.mtime, size: st.size, info });
          }
        } catch (e) {
          log(`Codex: ${String(e?.message ?? e)}`);
        }
      }
      out.push({ id, pid, codexHome: home, file, title: names.get(id) ?? null, cwd: info?.cwd ?? cwdOf(pid) ?? null, info });
    }
    // o que fechou sai dos caches
    const live = new Set(out.map((x) => x.file).filter(Boolean));
    for (const f of [...parsed.keys()]) if (!live.has(f)) parsed.delete(f);
    for (const f of [...linesOf.keys()]) if (!live.has(f)) linesOf.delete(f);
    // os limites de todas as pastas (o nome "Codex 2" depende de quantas há); quais aparecem, o codexAccounts decide
    return { sessions: out, limits: await limits(list) };
  }

  return { read };
}

// ── OpenCode ──────────────────────────────────────────────────────────────────────────────────────────

/** Os arquivos do plugin, só dos processos vivos (o readOpencodeFeeds do Electron, sem apagar nada). */
export function createOpencodeReader(host) {
  const files = new Map(); // nome → { size, mtime, o }
  async function read(dir, now = Date.now()) {
    const list = (await host.listFiles(dir)) ?? [];
    const names = new Set();
    for (const f of list) {
      if (!f.name.endsWith('.json')) continue;
      names.add(f.name);
      const had = files.get(f.name);
      if (had && had.size === f.size && had.mtime === f.mtime) continue;
      const o = parse(await host.readTail(host.join(dir, f.name), f.size + 1));
      files.set(f.name, { size: f.size, mtime: f.mtime, o: o?.id && typeof o.pid === 'number' ? o : null });
    }
    for (const n of [...files.keys()]) if (!names.has(n)) files.delete(n);
    const all = [...files.values()].map((x) => x.o).filter(Boolean);
    if (!all.length) return [];
    const procs = (await host.processes([...new Set(all.map((o) => o.pid))])) ?? {};
    return pickOpencode(all.filter((o) => procs[String(o.pid)]?.alive), now);
  }
  return { read };
}

// ── Antigravity ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Onde procurar a conversa: o caminho que a statusline manda (o _full primeiro, que não corta as perguntas do fim) e,
 * de reserva, a pasta do CLI. É o agyTranscriptPaths do Electron, com o `join` do sistema no lugar do `node:path`.
 */
export function agyTranscriptPaths(payload, home, join) {
  const out = [];
  const tp = payload?.transcript_path ? String(payload.transcript_path) : null;
  if (tp) {
    const tpFull = tp.replace(/transcript\.jsonl$/, 'transcript_full.jsonl');
    if (tpFull !== tp) out.push(tpFull);
    out.push(tp);
    const cli = tp.replace(/([\\/]\.gemini[\\/])antigravity([\\/]brain[\\/])/, '$1antigravity-cli$2');
    if (cli !== tp) {
      const cliFull = cli.replace(/transcript\.jsonl$/, 'transcript_full.jsonl');
      if (cliFull !== cli) out.push(cliFull);
      out.push(cli);
    }
  }
  const id = String(payload?.conversation_id ?? '');
  if (home && /^[\w-]{8,80}$/.test(id)) {
    out.push(join(home, '.gemini', 'antigravity-cli', 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl'));
    out.push(join(home, '.gemini', 'antigravity-cli', 'brain', id, '.system_generated', 'logs', 'transcript.jsonl'));
  }
  return [...new Set(out)];
}

/**
 * As sessões do Antigravity: o retrato mais novo de cada processo vivo (um /clear abre outra conversa no mesmo
 * processo) e o fim da conversa dele. `read(dir, now)` → { sessions: [{ feed, pid, last }], feeds } — o pedido de
 * permissão da tela (`perm`) quem acrescenta é a parte, que sabe a aba.
 */
export function createAgyReader(host) {
  const files = new Map(); // nome → { size, mtime, f }
  const lastOf = new Map(); // caminho da conversa → { size, mtime, last }
  async function lastTurn(payload) {
    for (const tp of agyTranscriptPaths(payload, host.home, host.join)) {
      const info = await host.fileInfo(tp);
      if (!info) continue;
      const c = lastOf.get(tp);
      if (c && c.size === info.size && c.mtime === info.mtime) return c.last;
      const last = agyLastTurn((await host.readTail(tp, AGY_TAIL)) ?? '');
      if (lastOf.size > 50) lastOf.clear();
      lastOf.set(tp, { size: info.size, mtime: info.mtime, last });
      return last;
    }
    return null;
  }
  async function read(dir, now = Date.now()) {
    const list = (await host.listFiles(dir)) ?? [];
    const names = new Set();
    for (const x of list) {
      if (!x.name.endsWith('.json')) continue;
      names.add(x.name);
      const had = files.get(x.name);
      if (had && had.size === x.size && had.mtime === x.mtime) continue;
      const f = parse(await host.readTail(host.join(dir, x.name), x.size + 1));
      files.set(x.name, { size: x.size, mtime: x.mtime, f: f?.payload ? f : null });
    }
    for (const n of [...files.keys()]) if (!names.has(n)) files.delete(n);
    const feeds = [...files.values()].map((x) => x.f).filter((f) => f && now - Number(f.receivedAt) <= AGY_FEED_TTL_MS);
    const pids = [...new Set(feeds.map((f) => Number(f.agyPid)).filter((p) => Number.isInteger(p) && p > 0))];
    const procs = pids.length ? (await host.processes(pids)) ?? {} : {};
    const byPid = new Map();
    for (const f of feeds) {
      const pid = Number(f.agyPid);
      if (!pid || !procs[String(pid)]?.alive) continue;
      const have = byPid.get(pid);
      if (!have || f.receivedAt > have.receivedAt) byPid.set(pid, f);
    }
    const sessions = [];
    for (const [pid, feed] of byPid) sessions.push({ feed, pid, last: await lastTurn(feed.payload) });
    return { sessions, feeds };
  }
  return { read };
}
