// Terminus · o miolo da parte `takeover` (pacote S9): aposentar o Terminus em Electron — e a volta. Sem `herdr` nem
// `terminus` aqui (os testes rodam no Node: terminus-tests/takeover-unit.test.mjs); o units/takeover.js liga ao app.
//
// A TROCA (o pedido `takeover.retire`, com a confirmação do dono; seção 3.1 e 3.2 do desenho, decisões D2 e D4):
//   1. conferir      o Electron fechado PELO PROCESSO (a lista do sistema, `processList`) e pelos arquivos (nada gravado
//                    no último minuto: `snap.electronAlive`), o terminus-agent achado pelo doutor (com o correio e os
//                    ganchos), o endereço do correio, as pastas dele e se ele abre sozinho com o sistema (só avisa);
//   2. guardar       os lançadores de agora (os do Electron: `<dados>/relay/run.cmd`, os três ganchos, a statusline, o
//                    agy, e os textos dos ganchos) em `<casa do app>/terminus/volta.json`, para a volta;
//   3. a autoridade  `authority: "app"` e `retiredAt` no config.json do app (gravado só se ainda é o que se leu);
//   4. o dono        espera o modo virar `adopted` (mode.js): as pastas e o endereço do correio do Electron, adotados
//                    no lugar — o canal (units/relay), o motor das automações, a consulta de uso e o livro-razão (S8)
//                    ligam sozinhos com o modo;
//   5. o doutor      espera a conferência do modo novo (a parte doctor, S5), que regrava SÓ os lançadores para o
//                    terminus-agent (as entradas do ~/.claude, do config.toml e do ~/.gemini ficam: nada se registra
//                    de novo);
//   6. conferir      cada lançador que existe chama o terminus-agent.
//
// SE O ELECTRON VOLTAR (enquanto `authority: "app"` vale): a cada 2 s a lista dos processos; e, adotadas as pastas, as
// gravações de fora num arquivo que agora é nosso — o run.log dele cresceu (só ele grava ali), um lançador que era do
// terminus-agent virou o dele (o doutor dele regrava 4 s depois de abrir). Qualquer um dos dois: `foreignWrite` no
// motor (S8) e um tique já — o modo desce para `electron-back` (o espelho: nada grava, o canal fecha na hora) antes de
// o Electron gravar qualquer coisa (o primeiro arquivo dele é o doutor, aos 4 s; a lista roda a cada 2 s). Um aviso
// do app diz que ele voltou; fechado ele de novo (um minuto sem sinal), este volta a ser o dono, com outro aviso.
//
// A VOLTA (o pedido `takeover.restore`, com a confirmação):
//   1. tirar a autoridade   o config.json sem `authority` (e com `returnedAt`): o modo desce para o parado (ou o
//                    espelho, se o Electron já abriu) — nenhuma parte nossa grava mais nada;
//   2. esperar o modo       sair do dono;
//   3. os lançadores        com o Electron ainda fechado (pela lista), cada lançador que é do terminus-agent volta a ser
//                    o do Electron, byte a byte o que a troca guardou (gravado só se ainda é o que se leu); o que já é
//                    dele fica. Sem a cópia (a troca foi em outra máquina), ficam os do terminus-agent — que funcionam
//                    com o Electron também (o mesmo protocolo, o mesmo endereço) — e o doutor dele os regrava 4 s
//                    depois de abrir, como sempre fez;
//   4. conferir.
//   Os dados (automations.json, relay.json, papeis/, personas/, state.json, ledger.json…) ficam onde estão, no formato
//   dele: o Electron os lê como deixou (D2: nada se migra, nem na ida nem na volta).
//
// UM ESCRITOR SÓ: esta parte grava só o config.json e o volta.json (os dois do app) e, na volta, só os lançadores
// guardados, com a autoridade já tirada e o Electron fechado; o resto grava pela regra de cada parte (só no dono).
//
// O que a parte expõe:
//   no retrato   snap.takeover = view() — { phase ('loading' | 'hidden' | 'open' | 'blocked' | 'ready' | 'working' |
//                'retired' | 'back'), row, authority, retiredAt, returnedAt, back, electron: { open, count, procs, at,
//                error }, pre: { at, ok, items: [{ id, state, detail }] }, job, last, canRetire, canRestore, address }
//   pedidos      'takeover.state' · 'takeover.check' (confere já) · 'takeover.retire' { confirm: true } ·
//                'takeover.restore' { confirm: true } → { ok, pending } | { error }
//   svc.takeover = { view, state, tick, scan }
import * as D from '../lib/doctor.js';
import { path } from '../lib/doctor-host.js';
import { sha256 } from '../lib/sha256.js';
import { parseConfig } from '../mode.js';
import { launcherKind } from './doctor-core.js';
import { T } from '../texts/takeover.js';

/** A tarefa olha a cada tanto se há o que fazer. */
export const TICK_MS = 1000;
/** A lista dos processos: a cada 2 s com a autoridade (ou uma troca andando), a cada 10 s no resto (só para a tela). */
export const SCAN_FAST_MS = 2000;
export const SCAN_SLOW_MS = 10_000;
/** Quanto se espera o modo mudar depois de gravar o config.json (ele é relido a cada 10 s). */
export const MODE_WAIT_MS = 30_000;
/** Quanto se espera a conferência do doutor no modo novo (ela roda o terminus-agent, o claude e o codex). */
export const DOCTOR_WAIT_MS = 120_000;
/** Sem a conferência começar sozinha em tanto tempo, a parte a pede. */
export const DOCTOR_NUDGE_MS = 5000;
/** Se o Electron abre com o sistema: conferido a cada tanto (roda um programa). */
export const AUTOSTART_EVERY_MS = 5 * 60_000;
/** O arquivo da volta, ao lado do config.json. */
export const BACKUP_NAME = 'volta.json';

const message = (e) => String(e?.message ?? e);

// ── o Electron pela lista dos processos ──────────────────────────────────────────────────────────

/** Uma pasta do caminho é a do Electron rodando do código (`~/znotch`; ou `terminus`, se a pasta mudar de nome). */
const electronHome = (segs) => segs.some((s) => /^(znotch|terminus)$/i.test(s));

/**
 * O que um processo é para o Terminus em Electron (os nomes do package.json e do electron-builder dele):
 *   'old'        o ZNotch de antes da troca do nome (ZNotch.exe, ZNotch.app, znotch);
 *   'source'     o Electron rodando do código (electron.exe / Electron.app / electron, com `znotch` no caminho);
 *   'helper'     um ajudante do Electron no Mac (Terminus Helper (Renderer).app…): só o Electron tem;
 *   'packaged'   o pacote do Linux (/opt/Terminus/terminus, o AppImage montado);
 *   'same-name'  o executável com o MESMO nome do nosso (Terminus.exe no Windows — o Windows não distingue maiúsculas —,
 *                Terminus.app no Mac, terminus no Linux): só vale como o Electron com mais prova (findElectron);
 *   null         outro programa.
 * @param {{ name?: string, exe?: string }} p
 * @param {'win32' | 'darwin' | 'linux'} platform
 */
export function electronKind(p, platform) {
  const exe = String(p?.exe || p?.name || '');
  const segs = exe.split(/[\\/]+/).filter(Boolean);
  const base = segs[segs.length - 1] || String(p?.name || '');
  const lower = base.toLowerCase();
  if (platform === 'win32') {
    if (lower === 'znotch.exe') return 'old';
    if (lower === 'electron.exe') return electronHome(segs) ? 'source' : null;
    if (lower === 'terminus.exe') return 'same-name';
    return null;
  }
  if (platform === 'darwin') {
    if (/\/(?:ZNotch|Terminus) Helper(?: \([^)/]*\))?\.app\/Contents\/MacOS\/[^/]+$/.test(exe)) return 'helper';
    if (/\/ZNotch\.app\/Contents\/MacOS\/ZNotch$/.test(exe)) return 'old';
    if (/\/Electron(?: Helper(?: \([^)/]*\))?)?\.app\/Contents\/MacOS\/[^/]+$/.test(exe)) return electronHome(segs) ? 'source' : null;
    if (/\/Terminus\.app\/Contents\/MacOS\/Terminus$/.test(exe)) return 'same-name';
    return null;
  }
  if (lower === 'znotch') return 'old';
  if (lower === 'electron') return electronHome(segs) ? 'source' : null;
  if (lower === 'terminus') return /\/\.mount_(?:Terminus|ZNotch)[^/]*\//.test(exe) || /^\/opt\/(?:Terminus|ZNotch)\//.test(exe) ? 'packaged' : 'same-name';
  return null;
}

/** As marcas do Electron ao lado de um executável (o pacote dele leva o app em `resources/app`; o nosso, não). */
export function markerPaths(exe, platform) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  const dir = P.dirname(String(exe));
  if (platform === 'darwin') return [P.join(dir, '..', 'Frameworks', 'Electron Framework.framework'), P.join(dir, '..', 'Resources', 'app.asar'), P.join(dir, '..', 'Resources', 'app', 'package.json')];
  return [P.join(dir, 'resources', 'app.asar'), P.join(dir, 'resources', 'app', 'package.json')];
}

/**
 * Os processos do Terminus em Electron na lista do sistema. Um executável com o nome do nosso só conta como o Electron
 * se (a) as marcas dele estão ao lado (`probe`, opcional) ou (b) ele é vários processos: o principal do Electron tem ao
 * menos dois filhos do mesmo executável (a GPU, a tela, a rede); o nosso é um processo só (reiniciando, um pai e UM filho).
 * @param {Array<{ pid: number, ppid?: number, name?: string, exe?: string }>} list
 * @param {{ platform: string, probe?: ((path: string) => Promise<boolean>) | null }} o
 * @returns {Promise<{ open: boolean, procs: Array<{ pid: number, ppid: number | null, exe: string, kind: string }> }>}
 */
export async function findElectron(list, { platform, probe = null } = {}) {
  const rows = Array.isArray(list) ? list.filter((p) => p && Number.isFinite(Number(p.pid))) : [];
  const fold = (s) => (platform === 'win32' ? String(s ?? '').toLowerCase() : String(s ?? ''));
  const out = [];
  const same = new Map();
  for (const p of rows) {
    const kind = electronKind(p, platform);
    if (!kind) continue;
    const row = { pid: Number(p.pid), ppid: Number.isFinite(Number(p.ppid)) ? Number(p.ppid) : null, exe: String(p.exe || p.name || ''), kind };
    if (kind !== 'same-name') {
      out.push(row);
      continue;
    }
    const k = fold(row.exe);
    if (!same.has(k)) same.set(k, []);
    same.get(k).push(row);
  }
  for (const group of same.values()) {
    let electron = group.some((p) => group.filter((c) => c.ppid === p.pid).length >= 2);
    if (!electron && probe && /[\\/]/.test(group[0].exe)) {
      for (const m of markerPaths(group[0].exe, platform)) {
        let hit = false;
        try {
          hit = Boolean(await probe(m));
        } catch {
          hit = false;
        }
        if (hit) {
          electron = true;
          break;
        }
      }
    }
    if (electron) out.push(...group);
  }
  out.sort((a, b) => a.pid - b.pid);
  return { open: out.length > 0, procs: out };
}

/** Os processos em poucas palavras: "electron.exe (6)". */
export function describeProcs(procs, platform) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  const by = new Map();
  for (const p of procs ?? []) {
    const b = P.basename(String(p.exe || '')) || String(p.exe || '?');
    by.set(b, (by.get(b) ?? 0) + 1);
  }
  return [...by].slice(0, 3).map(([b, n]) => `${b} (${n})`).join(', ');
}

// ── abrir com o sistema ──────────────────────────────────────────────────────────────────────────

/** As linhas do `reg query HKCU\Software\Microsoft\Windows\CurrentVersion\Run`: [{ name, type, data }]. */
export function parseRunKey(text) {
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^ {4}(.+?) {4}(REG_\w+) {4}(.*)$/.exec(line);
    if (m) out.push({ name: m[1], type: m[2], data: m[3].trim() });
  }
  return out;
}

/** O programa de uma linha de comando (o primeiro trecho, com ou sem aspas). */
export function commandExe(cmd) {
  const s = String(cmd ?? '').trim();
  if (s.startsWith('"')) {
    const end = s.indexOf('"', 1);
    return end > 0 ? s.slice(1, end) : s.slice(1);
  }
  return s.split(/\s+/)[0] ?? '';
}

/** As entradas que abrem o Terminus em Electron (a mesma conta da lista dos processos, sobre o programa de cada uma). */
export async function electronAutostart(entries, { platform, probe = null } = {}) {
  const out = [];
  for (const e of entries ?? []) {
    const exe = commandExe(e.data);
    const kind = electronKind({ exe }, platform);
    if (!kind) continue;
    if (kind === 'same-name') {
      let marked = false;
      if (probe) for (const m of markerPaths(exe, platform)) if (await probe(m).catch(() => false)) marked = true;
      if (!marked) continue;
    }
    out.push({ name: e.name, exe });
  }
  return out;
}

/** O `.desktop` do início automático do Electron no Linux (~/.config/autostart/terminus.desktop, com a marca dele). */
export const linuxAutostartOn = (text) => typeof text === 'string' && text.includes('X-Terminus-Autostart=true') && !/X-GNOME-Autostart-enabled=false/.test(text);

// ── os lançadores e o config.json ────────────────────────────────────────────────────────────────

/**
 * Os arquivos da pasta de dados que o doutor regrava na aposentadoria (units/doctor-core.js), com os caminhos das
 * mesmas funções do Electron (lib/doctor.js): os lançadores e os dois textos dos ganchos.
 * @returns {Array<{ id: string, path: string, launcher: boolean }>}
 */
export function launcherFiles({ platform, dataDir }) {
  const ctx = { platform, dataDir };
  const P = D.P(ctx);
  const ext = platform === 'win32' ? 'cmd' : 'sh';
  const hp = D.hookPaths(ctx);
  return [
    { id: 'relay', path: D.relayLauncherPath(ctx), launcher: true },
    { id: 'hook-start', path: hp.start.run, launcher: true },
    { id: 'hook-prompt', path: hp.prompt.run, launcher: true },
    { id: 'hook-stop', path: hp.stop.run, launcher: true },
    { id: 'statusline', path: P.join(dataDir, 'statusline', `run.${ext}`), launcher: true },
    { id: 'agy', path: P.join(dataDir, 'agy', `run.${ext}`), launcher: true },
    { id: 'hook-start-text', path: hp.start.text, launcher: false, ours: D.HOOK_START },
    { id: 'hook-prompt-text', path: hp.prompt.text, launcher: false, ours: D.HOOK_PROMPT },
  ];
}

/** O config.json com a autoridade (a troca). */
export function retiredConfig(config, at) {
  const c = { ...(config && typeof config === 'object' ? config : {}) };
  c.authority = 'app';
  c.retiredAt = new Date(at).toISOString();
  delete c.returnedAt;
  return c;
}

/** O config.json sem a autoridade (a volta). */
export function returnedConfig(config, at) {
  const c = { ...(config && typeof config === 'object' ? config : {}) };
  delete c.authority;
  delete c.retiredAt;
  c.returnedAt = new Date(at).toISOString();
  return c;
}

export const configText = (c) => `${JSON.stringify(c, null, 2)}\n`;

/** O volta.json lido: { v, at, platform, dataDir, files: [{ id, path, text, sha256 }] } ou null. */
export function parseBackup(text) {
  const c = parseConfig(text);
  if (!c || !Array.isArray(c.files)) return null;
  const files = c.files.filter((f) => f && typeof f.path === 'string' && typeof f.text === 'string' && f.sha256 === sha256(f.text));
  return { ...c, files };
}

/**
 * O volta.json da troca: os lançadores de agora quando eles são os do Electron; senão, os da cópia anterior (uma troca
 * depois de uma volta em que o Electron nem abriu: os de agora ainda são os do terminus-agent).
 * @param {Array<{ id: string, path: string, launcher: boolean, text: string | null }>} now  o que há agora em cada arquivo
 */
export function backupFrom(now, previous, { at, platform, dataDir }) {
  const fresh = now.some((f) => f.launcher && launcherKind(f.text) === 'electron');
  const prev = new Map((previous?.files ?? []).map((f) => [f.path, f]));
  const files = [];
  for (const f of now) {
    const take = fresh && f.text != null && (!f.launcher || launcherKind(f.text) === 'electron');
    if (take) files.push({ id: f.id, path: f.path, text: f.text, sha256: sha256(f.text) });
    else if (prev.has(f.path)) files.push(prev.get(f.path));
  }
  return { v: 1, at: new Date(at).toISOString(), platform, dataDir, files };
}

// ── a parte ──────────────────────────────────────────────────────────────────────────────────────

const RETIRE = ['pre', 'backup', 'config', 'mode', 'doctor', 'verify'];
const RESTORE = ['pre', 'unconfig', 'unmode', 'launchers', 'verify'];

/**
 * @param {any} svc  o serviço (service.js)
 * @param {{
 *   platform(): string,
 *   electronDirs(): { data: string, state: string },
 *   channel(): { address: string | null, error?: string },       o canal do Electron (o da aposentadoria)
 *   configFile(): string, backupFile(): string,
 *   processes(): Promise<Array<{ pid, ppid, name, exe }>>,
 *   probe?(path): Promise<boolean>,
 *   autostart?(): Promise<{ on: boolean, entries?: any[] } | null>,   null: não sei (o Mac)
 *   readFile(path): Promise<string | null>, fileInfo(path): Promise<{ size, mtime } | null>, listDir(dir): Promise<string[] | null>,
 *   writeFile(path, text, expected): Promise<{ ok } | { stale } | { error }>,   só se o arquivo ainda é `expected` (null: não existe)
 *   notify?(n), now?(), log?(line),
 * }} deps
 */
export function createTakeover(svc, deps) {
  const now = deps.now ?? (() => Date.now());
  const log = (line) => (deps.log ?? ((l) => svc.log?.(l)))(`aposentadoria: ${line}`);
  const platform = () => deps.platform();
  const st = {
    scan: { at: null, open: null, procs: [], count: 0, error: null },
    pre: null,
    auto: { at: -Infinity, value: undefined },
    job: null,
    last: null,
    back: null,
    seen: null,
    watch: { log: undefined, launchers: new Map() },
    wantCheck: false,
    version: 0,
    writes: [],
  };
  let cached = null;
  let cachedKey = '';
  let prevRow = null;

  const touch = () => {
    st.version += 1;
    svc.tickNow?.();
  };
  const authority = () => svc.config?.authority === 'app';
  const ownDir = () => svc.mode?.dirs === 'own' || (typeof svc.config?.dataDir === 'string' && svc.config.dataDir.trim() !== '');
  const files = () => launcherFiles({ platform: platform(), dataDir: deps.electronDirs().data });

  function notify(n, level) {
    try {
      deps.notify?.({ title: n.title, body: n.body, level });
    } catch (e) {
      log(`aviso: ${message(e)}`);
    }
  }

  /** O Electron voltou: o motor o conta como aberto (60 s) e o modo desce já, no próximo tique. */
  function electronBack(why, t = now()) {
    svc.engine?.foreignWrite?.(t);
    svc.tickNow?.();
    if (!st.seen || t - st.seen.at > 60_000) log(`o Terminus (Electron) voltou (${why}): este Terminus desce para o espelho`);
    st.seen = { at: t, why };
    // o modo já tinha descido sem a prova dele (o ledger.json recente): agora há, e o aviso sai
    if (svc.mode?.row === 'electron-back' && !st.back) markBack();
  }

  /** Há prova de que o Electron está aberto: o processo dele, ou uma gravação dele vista há pouco. */
  const evidence = () => st.scan.open === true || Boolean(st.seen && now() - st.seen.at < 70_000);

  function markBack() {
    st.back = { at: now(), why: st.seen?.why ?? (st.scan.open ? 'processo' : null) };
    notify(T.notify.back, 'warning');
    st.version += 1;
  }

  /** Grava um arquivo que a parte pode gravar agora (`allowed`), só se ele ainda é `expected`. */
  async function put(file, text, expected, allowed) {
    if (!allowed.includes(file)) throw new Error(`a aposentadoria não grava ${file}`);
    let r;
    try {
      r = await deps.writeFile(file, text, expected ?? null);
    } catch (e) {
      r = { error: message(e) };
    }
    st.writes.push({ at: now(), path: file, ok: Boolean(r?.ok) });
    if (st.writes.length > 50) st.writes.shift();
    return r?.ok ? { ok: true } : r?.stale ? { stale: true } : { error: r?.error ?? 'falhou' };
  }

  // ── a lista dos processos ──────────────────────────────────────────────────────────────────────
  async function scan() {
    let list = null;
    let error = null;
    try {
      list = await deps.processes();
    } catch (e) {
      error = message(e);
    }
    const t = now();
    if (!Array.isArray(list)) {
      st.scan = { ...st.scan, at: t, error: error ?? 'sem a lista' };
      st.version += 1;
      return st.scan;
    }
    const r = await findElectron(list, { platform: platform(), probe: deps.probe ?? null });
    const was = st.scan.open;
    st.scan = { at: t, open: r.open, procs: r.procs.slice(0, 12), count: r.procs.length, error: null };
    if (r.open && authority()) electronBack('processo');
    if (was !== r.open) {
      if (was != null || r.open) log(r.open ? `o Terminus (Electron) está aberto: ${describeProcs(r.procs, platform())}` : 'o Terminus (Electron) está fechado');
      st.version += 1;
    }
    return st.scan;
  }

  // ── as gravações de fora, com as pastas adotadas ───────────────────────────────────────────────
  async function watchWrites() {
    if (!authority()) {
      st.watch = { log: undefined, launchers: new Map() };
      return;
    }
    const dirs = deps.electronDirs();
    const P = platform() === 'win32' ? path.win32 : path.posix;
    const info = await deps.fileInfo(P.join(dirs.state, 'run.log')).catch(() => null);
    const w = st.watch;
    const sig = info ? `${info.size}:${info.mtime}` : '-';
    if (w.log === undefined) w.log = sig;
    else if (sig !== w.log) {
      // só o Electron grava o run.log dele (este Terminus não escreve ali)
      if (info) electronBack('o run.log dele');
      w.log = sig;
    }
    for (const f of files().filter((x) => x.launcher)) {
      const i = await deps.fileInfo(f.path).catch(() => null);
      const prev = w.launchers.get(f.path);
      const s = i ? `${i.size}:${i.mtime}` : '-';
      if (prev && prev.sig === s) continue;
      const kind = i ? launcherKind(await deps.readFile(f.path).catch(() => null)) : 'missing';
      // o lançador que o nosso doutor deixou no terminus-agent virou o do Electron: o doutor dele rodou
      if (prev?.kind === 'agent' && kind === 'electron') electronBack('o doutor dele regravou um lançador');
      w.launchers.set(f.path, { sig: s, kind });
    }
  }

  // ── a conferência antes da troca ───────────────────────────────────────────────────────────────
  async function autostart(force = false) {
    if (!deps.autostart) return null;
    if (!force && now() - st.auto.at < AUTOSTART_EVERY_MS && st.auto.value !== undefined) return st.auto.value;
    let v = null;
    try {
      v = await deps.autostart();
    } catch {
      v = null;
    }
    st.auto = { at: now(), value: v };
    return v;
  }

  async function preflight(force = false) {
    const items = [];
    const s = st.scan;
    if (s.open) items.push({ id: 'electron', state: 'block', detail: T.pre.electron.open(describeProcs(s.procs, platform())) });
    else if (s.open == null) items.push({ id: 'electron', state: 'block', detail: T.pre.electron.unknown(s.error ?? T.lead.loading) });
    else items.push({ id: 'electron', state: 'ok', detail: T.pre.electron.ok });
    const alive = svc.snap ? Boolean(svc.snap.electronAlive) : null;
    items.push({ id: 'writes', state: alive === false ? 'ok' : 'block', detail: alive === false ? T.pre.writes.ok : T.pre.writes.recent });
    const doctor = svc.doctor?.state?.() ?? null;
    const agent = doctor?.own?.agent ?? null;
    if (!doctor?.own) items.push({ id: 'agent', state: 'block', detail: T.pre.agent.pending });
    else if (!agent) items.push({ id: 'agent', state: 'block', detail: T.pre.agent.missing });
    else if (!agent.caps?.mcp || !agent.caps?.hook) items.push({ id: 'agent', state: 'block', detail: T.pre.agent.old(agent.version) });
    else {
      const lack = ['statusline', 'agyFeed'].filter((k) => !agent.caps[k]).map((k) => T.pre.agent.caps[k]);
      items.push({ id: 'agent', state: lack.length ? 'warn' : 'ok', detail: lack.length ? T.pre.agent.partial(agent.version, lack.join(T.pre.agent.and)) : T.pre.agent.ok(agent.version) });
    }
    let ch = null;
    try {
      ch = deps.channel();
    } catch (e) {
      ch = { address: null, error: message(e) };
    }
    if (ch?.error) items.push({ id: 'channel', state: 'block', detail: ch.error });
    else if (!ch?.address) items.push({ id: 'channel', state: 'block', detail: T.pre.channel.missing });
    else items.push({ id: 'channel', state: 'ok', detail: T.pre.channel.ok(ch.address) });
    const data = await deps.listDir(deps.electronDirs().data).catch(() => null);
    items.push({ id: 'data', state: data ? 'ok' : 'warn', detail: data ? T.pre.data.ok : T.pre.data.missing });
    const auto = await autostart(force);
    if (auto == null) items.push({ id: 'autostart', state: 'info', detail: T.pre.autostart.unknown });
    else items.push({ id: 'autostart', state: auto.on ? 'warn' : 'ok', detail: auto.on ? (platform() === 'linux' ? T.pre.autostart.onLinux : T.pre.autostart.on) : T.pre.autostart.ok });
    let electronLaunchers = 0;
    for (const f of files().filter((x) => x.launcher)) if (launcherKind(await deps.readFile(f.path).catch(() => null)) === 'electron') electronLaunchers += 1;
    items.push({ id: 'launchers', state: 'info', detail: electronLaunchers ? T.pre.launchers.some(electronLaunchers) : T.pre.launchers.none });
    st.pre = { at: now(), ok: !items.some((x) => x.state === 'block'), items };
    st.version += 1;
    return st.pre;
  }

  // ── a troca e a volta, passo a passo (um passo por vez na tarefa: nada demora) ─────────────────
  function newJob(op) {
    const ids = op === 'retire' ? RETIRE : RESTORE;
    const t = now();
    return { op, ids, i: 0, startedAt: t, stepAt: t, steps: ids.map((id) => ({ id, state: 'todo', detail: null })), modeAt: null, nudged: false, retiredAt: null };
  }

  function finish(job, ok, error = null) {
    st.last = { op: job.op, ok, error, at: now(), steps: job.steps.map((x) => ({ ...x })) };
    st.job = null;
    log(`${job.op === 'retire' ? 'a troca' : 'a volta'} ${ok ? 'terminou' : `parou: ${error}`} (${job.steps.map((x) => `${x.id}=${x.state}`).join(' ')})`);
    if (ok) notify(job.op === 'retire' ? T.notify.retired : T.notify.restored, 'success');
    touch();
  }

  const doneStep = (detail = null, state = 'ok') => ({ next: true, detail, state });
  const failStep = (error) => ({ fail: error });

  const STEPS = {
    retire: {
      async pre() {
        await scan();
        const pre = await preflight(true);
        if (!pre.ok) return failStep(`${T.err.blocked}: ${pre.items.filter((x) => x.state === 'block').map((x) => x.detail).join(' · ')}`);
        return doneStep();
      },
      async backup() {
        const list = files();
        const nowFiles = [];
        for (const f of list) nowFiles.push({ ...f, text: await deps.readFile(f.path).catch(() => null) });
        const file = deps.backupFile();
        const raw = await deps.readFile(file).catch(() => null);
        const next = backupFrom(nowFiles, parseBackup(raw), { at: now(), platform: platform(), dataDir: deps.electronDirs().data });
        if (!next.files.length) return doneStep(T.pre.launchers.none, 'warn');
        const r = await put(file, `${JSON.stringify(next, null, 2)}\n`, raw, [file]);
        if (!r.ok) return failStep(r.stale ? T.err.changed : T.err.write(r.error));
        return doneStep(T.stepDetail.backedUp(next.files.length));
      },
      async config(job) {
        const s = await scan();
        if (s.open) return failStep(T.err.electronOpen);
        if (svc.snap?.electronAlive) return failStep(T.pre.writes.recent);
        const file = deps.configFile();
        const raw = await deps.readFile(file).catch(() => null);
        const cfg = parseConfig(raw) ?? {};
        if (typeof cfg.dataDir === 'string' && cfg.dataDir.trim()) return failStep(T.err.ownDir);
        if (cfg.authority === 'app') {
          job.retiredAt = cfg.retiredAt ?? null;
          return doneStep(T.stepDetail.written);
        }
        const next = retiredConfig(cfg, now());
        const r = await put(file, configText(next), raw, [file]);
        if (!r.ok) return failStep(r.stale ? T.err.changed : T.err.write(r.error));
        job.retiredAt = next.retiredAt;
        svc.reloadConfig?.();
        log(`config.json: authority "app", retiredAt ${next.retiredAt}`);
        return doneStep(T.stepDetail.written);
      },
      async mode(job) {
        const m = svc.mode;
        if (m?.row === 'adopted') {
          job.modeAt = now();
          return doneStep(T.stepDetail.adopted);
        }
        if (st.scan.open || (m?.row === 'electron-back' && m.notice)) return failStep(T.err.midway);
        if (now() - job.stepAt > MODE_WAIT_MS) return failStep(T.err.timeout);
        return { wait: true };
      },
      async doctor(job) {
        if (svc.mode?.row !== 'adopted') return failStep(T.err.midway);
        const d = svc.doctor?.state?.();
        if (!d) return doneStep(null, 'skip');
        if (!d.running && Number(d.lastAt) >= job.modeAt && String(d.lastKey ?? '').startsWith('adopted|')) return doneStep(null, d.error ? 'warn' : 'ok');
        if (!d.running && !job.nudged && now() - job.stepAt > DOCTOR_NUDGE_MS) {
          job.nudged = true;
          Promise.resolve(svc.request?.('doctor.run', {})).catch(() => {});
        }
        if (now() - job.stepAt > DOCTOR_WAIT_MS) return doneStep(T.err.doctorTimeout, 'warn');
        return { wait: true };
      },
      async verify() {
        const kinds = [];
        for (const f of files().filter((x) => x.launcher)) kinds.push([f.id, launcherKind(await deps.readFile(f.path).catch(() => null))]);
        const agent = kinds.filter((k) => k[1] === 'agent').length;
        const left = kinds.filter((k) => k[1] === 'electron').map((k) => k[0]);
        return doneStep(left.length ? T.stepDetail.notAgent(left.join(', ')) : T.stepDetail.agent(agent), left.length ? 'warn' : 'ok');
      },
    },
    restore: {
      async pre() {
        if (!authority()) return failStep(T.err.notRetired);
        await scan();
        return doneStep();
      },
      async unconfig() {
        const file = deps.configFile();
        const raw = await deps.readFile(file).catch(() => null);
        const cfg = parseConfig(raw) ?? {};
        if (cfg.authority !== 'app') return doneStep(T.stepDetail.written);
        const next = returnedConfig(cfg, now());
        const r = await put(file, configText(next), raw, [file]);
        if (!r.ok) return failStep(r.stale ? T.err.changed : T.err.write(r.error));
        svc.reloadConfig?.();
        log(`config.json: sem authority (returnedAt ${next.returnedAt})`);
        return doneStep(T.stepDetail.written);
      },
      async unmode(job) {
        const m = svc.mode;
        if (m && m.mode !== 'owner' && !authority()) return doneStep(T.stepDetail.parked);
        if (now() - job.stepAt > MODE_WAIT_MS) return failStep(T.err.timeout);
        return { wait: true };
      },
      async launchers() {
        // a autoridade já saiu e nenhuma parte nossa grava; com o Electron aberto, o doutor dele cuida
        if (svc.mode?.mode === 'owner' || authority()) return failStep(T.err.timeout);
        const s = await scan();
        if (s.open || s.open == null) return doneStep(T.stepDetail.electronHas, 'skip');
        const backup = parseBackup(await deps.readFile(deps.backupFile()).catch(() => null));
        if (!backup?.files.length) return doneStep(T.stepDetail.noBackup, 'warn');
        const known = new Map(files().map((f) => [f.path, f]));
        let restored = 0;
        let already = 0;
        const failed = [];
        for (const b of backup.files) {
          const f = known.get(b.path);
          // só os arquivos que a troca guardou E que são os da pasta de dados de agora
          if (!f) continue;
          const cur = await deps.readFile(b.path).catch(() => null);
          if (cur === b.text) {
            already += 1;
            continue;
          }
          // só o que é nosso volta: o lançador do terminus-agent, o texto do gancho que o nosso doutor grava
          const ours = f.launcher ? launcherKind(cur) === 'agent' : cur === f.ours;
          if (!ours) continue;
          const r = await put(b.path, b.text, cur, [b.path]);
          if (r.ok) restored += 1;
          else failed.push(r.stale ? T.err.changed : T.err.write(r.error));
        }
        if (failed.length) return doneStep(failed[0], 'warn');
        return doneStep(restored ? T.stepDetail.restored(restored) : T.stepDetail.already);
      },
      async verify() {
        const left = [];
        for (const f of files().filter((x) => x.launcher)) if (launcherKind(await deps.readFile(f.path).catch(() => null)) === 'agent') left.push(f.id);
        return doneStep(left.length ? T.stepDetail.notAgent(left.join(', ')) : null, left.length && st.scan.open === false ? 'warn' : 'ok');
      },
    },
  };

  async function step() {
    const job = st.job;
    if (!job) return;
    const id = job.ids[job.i];
    const row = job.steps[job.i];
    row.state = 'running';
    let r;
    try {
      r = await STEPS[job.op][id](job);
    } catch (e) {
      r = failStep(message(e));
    }
    if (st.job !== job) return;
    if (r?.wait) {
      row.detail = T.stepDetail.waiting;
      st.version += 1;
      return;
    }
    if (r?.fail) {
      row.state = 'fail';
      row.detail = r.fail;
      return finish(job, false, r.fail);
    }
    row.state = r?.state ?? 'ok';
    row.detail = r?.detail ?? null;
    job.i += 1;
    job.stepAt = now();
    st.version += 1;
    if (job.i >= job.ids.length) return finish(job, true);
    svc.tickNow?.();
  }

  // ── a tarefa ───────────────────────────────────────────────────────────────────────────────────
  async function tick() {
    const t = now();
    const fast = authority() || Boolean(st.job) || st.wantCheck;
    if (st.scan.at == null || t - st.scan.at >= (fast ? SCAN_FAST_MS : SCAN_SLOW_MS) || st.wantCheck) {
      await scan();
      if (!authority() && !st.job && !ownDir() && svc.mode) await preflight(st.wantCheck);
      st.wantCheck = false;
    }
    await watchWrites();
    if (st.job) await step();
  }

  // ── o que a tela mostra ────────────────────────────────────────────────────────────────────────
  function view() {
    const m = svc.mode ?? null;
    const cfg = svc.config ?? null;
    const k = `${st.version}|${m?.row ?? '-'}|${cfg?.authority ?? ''}|${cfg?.retiredAt ?? ''}|${cfg?.returnedAt ?? ''}|${cfg?.dataDir ?? ''}`;
    if (cached && k === cachedKey) return cached;
    const auth = cfg?.authority === 'app';
    let phase;
    if (!m) phase = 'loading';
    else if (ownDir()) phase = 'hidden';
    else if (st.job) phase = 'working';
    else if (auth) phase = m.row === 'adopted' ? 'retired' : 'back';
    else if (st.scan.open) phase = 'open';
    else if (st.scan.open == null || !st.pre) phase = 'loading';
    else phase = st.pre.ok ? 'ready' : 'blocked';
    let address = null;
    try {
      address = deps.channel()?.address ?? null;
    } catch {}
    cached = {
      phase,
      row: m?.row ?? null,
      authority: auth,
      retiredAt: typeof cfg?.retiredAt === 'string' ? cfg.retiredAt : null,
      returnedAt: typeof cfg?.returnedAt === 'string' ? cfg.returnedAt : null,
      back: st.back ? { ...st.back } : null,
      electron: { open: st.scan.open, count: st.scan.count, procs: st.scan.procs.map((p) => ({ pid: p.pid, exe: p.exe, kind: p.kind })), at: st.scan.at, error: st.scan.error, text: st.scan.open ? describeProcs(st.scan.procs, platform()) : null },
      pre: st.pre ? { at: st.pre.at, ok: st.pre.ok, items: st.pre.items.map((x) => ({ ...x })) } : null,
      job: st.job ? { op: st.job.op, steps: st.job.steps.map((x) => ({ ...x })) } : null,
      last: st.last ? { ...st.last, steps: st.last.steps.map((x) => ({ ...x })) } : null,
      canRetire: phase === 'ready',
      canRestore: auth && !st.job,
      address,
    };
    cachedKey = k;
    return cached;
  }

  // ── os pedidos ─────────────────────────────────────────────────────────────────────────────────
  function start(op, p) {
    if (p?.confirm !== true) return { error: T.err.confirm };
    if (st.job) return { error: T.err.busy };
    if (!svc.mode) return { error: T.err.loading };
    if (ownDir()) return { error: T.err.ownDir };
    if (op === 'retire') {
      if (authority()) return { error: T.err.already };
      if (st.scan.open) return { error: T.err.electronOpen };
    } else if (!authority()) return { error: T.err.notRetired };
    st.job = newJob(op);
    st.last = null;
    log(op === 'retire' ? 'a troca começou (o dono confirmou)' : 'a volta começou (o dono confirmou)');
    touch();
    return { ok: true, pending: true };
  }

  svc.every?.(TICK_MS, tick, 'aposentadoria');
  svc.on?.('mode', (m) => {
    const row = m?.row ?? null;
    if (row === 'electron-back' && m?.notice === 'electron-back' && !st.back) {
      // sem a prova dele (o processo, uma gravação dele), o espelho é só a espera do minuto do ledger.json — o deste
      // Terminus, se ele acabou de reabrir: nada de aviso (o modo volta ao dono sozinho)
      if (evidence()) markBack();
      else log('o ledger.json foi gravado há menos de 1 minuto e o Electron não está na lista: espero o minuto para voltar a ser o dono');
    } else if (row === 'adopted' && st.back) {
      st.back = null;
      notify(T.notify.again, 'info');
    }
    if (row !== 'adopted' && row !== 'electron-back') st.back = null;
    if (row !== prevRow) st.watch = { log: undefined, launchers: new Map() };
    prevRow = row;
    st.version += 1;
  });
  svc.on?.('snapshot', (snap) => {
    if (snap && typeof snap === 'object') snap.takeover = view();
  });
  svc.handle?.('takeover.state', () => view());
  svc.handle?.('takeover.check', () => {
    st.wantCheck = true;
    touch();
    return { ok: true, pending: true };
  });
  svc.handle?.('takeover.retire', (p) => start('retire', p));
  svc.handle?.('takeover.restore', (p) => start('restore', p));
  const api = { view, state: () => st, tick, scan, preflight };
  svc.takeover = api;
  return api;
}
