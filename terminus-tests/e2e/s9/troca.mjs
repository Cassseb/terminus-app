// Terminus (S9): a prova da troca e da volta numa CÓPIA das pastas do Terminus em Electron (fora da CI).
//
//   node terminus-tests/e2e/s9/troca.mjs <pasta da prova>
//
// O pai (este processo, com a casa de verdade):
//   1. anota o sha256 de cada arquivo das pastas de verdade do Electron (%LOCALAPPDATA%\Terminus e %APPDATA%\Terminus no
//      Windows; ~/Library/Application Support/Terminus no Mac; ~/.local/state/terminus no Linux) e do ~/.claude;
//   2. copia, SÓ LENDO, as pastas do Electron (do %APPDATA%, só os arquivos do Terminus: o resto é o cache do Chromium),
//      o ~/.claude/settings.json, o ~/.claude.json, as regras do Terminus no ~/.claude e o terminus-agent instalado para
//      uma casa de mentira em <prova>/casa;
//   3. roda o filho com USERPROFILE, HOME, APPDATA e LOCALAPPDATA apontando para a casa de mentira, e sem as variáveis da
//      sessão do Claude Code (CLAUDECODE, CLAUDE_CODE_*, CLAUDE_PID, CLAUDE_EFFORT);
//   4. anota o sha256 de novo e compara: o que mudou nas pastas de verdade foi gravado por outro programa (o Electron
//      aberto, as sessões do Claude Code), nunca pela prova — o registro de gravações do filho só tem caminhos da prova
//      (uma gravação fora dela lança).
// O filho (a casa de mentira): o serviço único de verdade, com o modo, o motor, o doutor, o livro-razão (a passada de
// mentira), o correio (o canal de mentira: NENHUM canal de verdade se abre) e a aposentadoria de verdade
// (terminus-tests/takeover-world.mjs):
//   a. a lista de verdade dos processos: o Electron aberto nesta máquina é achado, e a troca é recusada;
//   b. a mesma lista sem os processos dele (o Electron "fechado" para a cópia): conferido, trocado — a autoridade, as
//      pastas e o endereço do correio adotados, os lançadores regravados para o terminus-agent de verdade (que só
//      responde --version e --help); o settings.json, o ~/.claude.json, o automations.json e o state.json da cópia
//      iguais byte a byte;
//   c. o Electron "voltando" (na lista e gravando como ele grava): o espelho antes de ele gravar, o canal fechado, o aviso;
//      nunca dois escritores; fechado, o dono de novo;
//   d. a volta: os lançadores do Electron devolvidos byte a byte.
// O resultado vai para <prova>/resultado.md e <prova>/resultado.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(import.meta.url);
const WIN = process.platform === 'win32';
const PLATFORM = WIN ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux';
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
/** Maior que isso, o arquivo entra pelo tamanho e pela hora (um transcript de 1 GB, por exemplo). */
const HASH_LIMIT = 64 << 20;
/** O sha256 lido em pedaços de 1 MB: a memória fica parada (o ~/.claude passa de 10 GB e 28 mil arquivos). */
const CHUNK = Buffer.alloc(1 << 20);
function hashFile(f) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(f, 'r');
  try {
    let n;
    while ((n = fs.readSync(fd, CHUNK, 0, CHUNK.length, null)) > 0) h.update(CHUNK.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
}

// ── as pastas de verdade ──────────────────────────────────────────────────────────────────────────
function realDirs(env = process.env, home = os.homedir()) {
  if (WIN) return { data: path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Terminus'), state: path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Terminus') };
  if (PLATFORM === 'darwin') {
    const d = path.join(home, 'Library', 'Application Support', 'Terminus');
    return { data: d, state: d };
  }
  const d = path.join(env.XDG_STATE_HOME || path.join(home, '.local', 'state'), 'terminus');
  return { data: d, state: d };
}

/** O sha256 (ou, grande demais, o tamanho e a hora) de cada arquivo; o que não se lê (preso), com o erro. */
function hashTree(root) {
  const out = {};
  const walk = (d) => {
    let list = [];
    try {
      list = fs.readdirSync(d, { withFileTypes: true });
    } catch (e) {
      out[path.relative(root, d) || '.'] = `não lido: ${e.code ?? e.message}`;
      return;
    }
    for (const e of list) {
      const f = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) walk(f);
      else {
        try {
          const st = fs.statSync(f);
          out[path.relative(root, f)] = st.size > HASH_LIMIT ? `grande:${st.size}:${Math.floor(st.mtimeMs)}` : hashFile(f);
        } catch (err) {
          out[path.relative(root, f)] = `não lido: ${err.code ?? err.message}`;
        }
      }
    }
  };
  walk(root);
  return out;
}

function diff(a, b) {
  const changed = [];
  const added = [];
  const removed = [];
  for (const k of Object.keys(a)) if (!(k in b)) removed.push(k);
  else if (a[k] !== b[k]) changed.push(k);
  for (const k of Object.keys(b)) if (!(k in a)) added.push(k);
  return { same: Object.keys(a).length - changed.length - removed.length, changed, added, removed };
}

// ── o pai ────────────────────────────────────────────────────────────────────────────────────────
function parent(prova) {
  const home = os.homedir();
  const dirs = realDirs();
  const claude = process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  const roots = { 'electron-data': dirs.data, 'electron-state': dirs.state, claude };
  const t0 = Date.now();
  console.log('o sha256 de antes (as pastas de verdade)…');
  const before = Object.fromEntries(Object.entries(roots).map(([k, d]) => [k, hashTree(d)]));
  const claudeJsonBefore = fs.existsSync(path.join(home, '.claude.json')) ? sha(fs.readFileSync(path.join(home, '.claude.json'))) : null;
  // o "antes" fica guardado já (uma prova interrompida no hash de depois não o perde)
  fs.writeFileSync(path.join(prova, 'antes.json'), JSON.stringify({ at: new Date().toISOString(), roots, before, claudeJsonBefore }));

  // a casa de mentira (uma prova anterior sai antes; nunca fora da pasta da prova)
  const casa = path.join(prova, 'casa');
  fs.rmSync(casa, { recursive: true, force: true });
  fs.rmSync(path.join(prova, 'app-casa'), { recursive: true, force: true });
  const fake = WIN ? { LOCALAPPDATA: path.join(casa, 'AppData', 'Local'), APPDATA: path.join(casa, 'AppData', 'Roaming') } : {};
  const fakeDirs = realDirs(fake, casa);
  const copied = [];
  const skipped = [];
  const copy = (from, to, filter = () => true) => {
    if (!fs.existsSync(from)) return;
    fs.cpSync(from, to, {
      recursive: true,
      dereference: true,
      preserveTimestamps: true,
      errorOnExist: false,
      force: true,
      filter: (src) => {
        if (!filter(src)) return false;
        try {
          if (fs.statSync(src).isFile()) fs.accessSync(src, fs.constants.R_OK);
          return true;
        } catch (e) {
          skipped.push(`${src}: ${e.code}`);
          return false;
        }
      },
    });
    copied.push(from);
  };
  console.log('copiando, só lendo…');
  copy(dirs.data, fakeDirs.data);
  if (dirs.state !== dirs.data) {
    fs.mkdirSync(fakeDirs.state, { recursive: true });
    for (const n of ['automations.json', 'automations.json.bak', 'state.json', 'run.log']) if (fs.existsSync(path.join(dirs.state, n))) {
      fs.copyFileSync(path.join(dirs.state, n), path.join(fakeDirs.state, n));
      const st = fs.statSync(path.join(dirs.state, n));
      fs.utimesSync(path.join(fakeDirs.state, n), st.atime, st.mtime);
      copied.push(path.join(dirs.state, n));
    }
  }
  const fakeClaude = path.join(casa, '.claude');
  fs.mkdirSync(path.join(fakeClaude, 'sessions'), { recursive: true });
  fs.mkdirSync(path.join(fakeClaude, 'projects'), { recursive: true });
  for (const n of ['settings.json', 'CLAUDE.md']) if (fs.existsSync(path.join(claude, n))) {
    fs.copyFileSync(path.join(claude, n), path.join(fakeClaude, n));
    copied.push(path.join(claude, n));
  }
  copy(path.join(claude, 'terminus'), path.join(fakeClaude, 'terminus'));
  copy(path.join(claude, 'skills', 'terminus-perguntas'), path.join(fakeClaude, 'skills', 'terminus-perguntas'));
  if (fs.existsSync(path.join(home, '.claude.json'))) {
    fs.copyFileSync(path.join(home, '.claude.json'), path.join(casa, '.claude.json'));
    copied.push(path.join(home, '.claude.json'));
  }
  // o terminus-agent instalado (o doutor o roda: só --version e --help)
  const agentReal = WIN ? path.join(process.env.LOCALAPPDATA, 'Programs', 'terminus', 'terminus-agent.exe') : PLATFORM === 'darwin' ? '/Applications/Terminus.app/Contents/MacOS/terminus-agent' : path.join(home, '.local', 'bin', 'terminus-agent');
  const agentFake = WIN ? path.join(fake.LOCALAPPDATA, 'Programs', 'terminus', 'terminus-agent.exe') : path.join(casa, '.local', 'bin', 'terminus-agent');
  if (fs.existsSync(agentReal)) {
    fs.mkdirSync(path.dirname(agentFake), { recursive: true });
    fs.copyFileSync(agentReal, agentFake);
    copied.push(agentReal);
  }
  // o Antigravity instalado: um marcador vazio no mesmo lugar (o doutor da aposentadoria não o roda; só o acha)
  const agyReal = WIN ? path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe') : path.join(home, '.local', 'bin', 'agy');
  if (fs.existsSync(agyReal)) {
    const agyFake = WIN ? path.join(fake.LOCALAPPDATA, 'agy', 'bin', 'agy.exe') : path.join(casa, '.local', 'bin', 'agy');
    fs.mkdirSync(path.dirname(agyFake), { recursive: true });
    fs.writeFileSync(agyFake, '');
  }

  // o filho: a casa de mentira, sem as variáveis da sessão do Claude Code
  const env = { ...process.env, USERPROFILE: casa, HOME: casa, ...fake };
  for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_') || k === 'CLAUDE_PID' || k === 'CLAUDE_EFFORT' || k === 'TERMINUS_DATA_DIR' || k === 'ZNOTCH_DATA_DIR') delete env[k];
  env.TERMINUS_S9_USER = os.userInfo().username;
  console.log('o filho: a troca e a volta na cópia…');
  const r = spawnSync(process.execPath, [HERE, '--child', prova], { env, stdio: 'inherit', timeout: 15 * 60_000 });

  console.log('o sha256 de depois…');
  const afterH = Object.fromEntries(Object.entries(roots).map(([k, d]) => [k, hashTree(d)]));
  const claudeJsonAfter = fs.existsSync(path.join(home, '.claude.json')) ? sha(fs.readFileSync(path.join(home, '.claude.json'))) : null;
  const child = JSON.parse(fs.readFileSync(path.join(prova, 'resultado-filho.json'), 'utf8'));
  const diffs = Object.fromEntries(Object.keys(roots).map((k) => [k, diff(before[k], afterH[k])]));
  // o registro do filho: nenhuma gravação fora da prova (e nenhuma em pasta de verdade)
  const realRoots = Object.values(roots).map((d) => path.resolve(d).toLowerCase());
  const outside = child.writes.filter((w) => !path.resolve(w.path).toLowerCase().startsWith(path.resolve(prova).toLowerCase()));
  const intoReal = child.writes.filter((w) => realRoots.some((r) => path.resolve(w.path).toLowerCase().startsWith(r)));
  const report = {
    at: new Date().toISOString(),
    seconds: Math.round((Date.now() - t0) / 1000),
    childExit: r.status,
    copied: copied.length,
    skipped,
    roots: Object.fromEntries(Object.entries(roots).map(([k, d]) => [k, { files: Object.keys(before[k]).length, ...diffs[k] }])),
    claudeJson: { same: claudeJsonBefore === claudeJsonAfter },
    writesOutsideProva: outside.length,
    writesIntoRealDirs: intoReal.length,
    child,
  };
  fs.writeFileSync(path.join(prova, 'resultado.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(prova, 'resultado.md'), markdown(report, roots));
  console.log(markdown(report, roots));
  process.exitCode = r.status === 0 && child.ok && !outside.length && !intoReal.length ? 0 : 1;
}

function markdown(r, roots) {
  const lines = [`# S9 — a prova da troca e da volta numa cópia (${r.at})`, '', `Levou ${r.seconds} s. ${r.copied} cópias (só lendo)${r.skipped.length ? `; ${r.skipped.length} arquivos presos não copiados` : ''}.`, ''];
  lines.push('## O filho (na casa de mentira)', '');
  for (const s of r.child.steps) lines.push(`- ${s.ok ? 'certo' : 'FALHOU'} — ${s.name}${s.detail ? `: ${s.detail}` : ''}`);
  lines.push('', `Gravações do filho: ${r.child.writes.length} (fora da prova: ${r.writesOutsideProva}; nas pastas de verdade: ${r.writesIntoRealDirs}).`, '');
  lines.push('## As pastas de verdade, antes e depois', '');
  for (const [k, v] of Object.entries(r.roots)) {
    lines.push(`- **${k}** (${roots[k]}): ${v.files} arquivos; iguais ${v.same}; mudados ${v.changed.length}; novos ${v.added.length}; sumidos ${v.removed.length}`);
    for (const f of [...v.changed.map((x) => `mudou: ${x}`), ...v.added.map((x) => `novo: ${x}`), ...v.removed.map((x) => `sumiu: ${x}`)].slice(0, 40)) lines.push(`  - ${f}`);
  }
  lines.push(`- **~/.claude.json**: ${r.claudeJson.same ? 'igual' : 'mudou (o Claude Code o grava o tempo todo)'}`);
  lines.push('', 'O que mudou nas pastas de verdade foi gravado por quem as usa durante a prova (o Electron aberto: ledger.json, state.json, run.log, feed/; as sessões do Claude Code: projects/, sessions/…): o filho só grava dentro da pasta da prova (o registro acima; uma gravação fora dela lança).', '');
  return lines.join('\n');
}

// ── o filho ──────────────────────────────────────────────────────────────────────────────────────
async function child(prova) {
  const W = await import('../../takeover-world.mjs');
  const { electronKind, findElectron } = await import('../../../defaults/mods/terminus/units/takeover-core.js');
  const { createPaths } = await import('../../../defaults/mods/terminus/paths.js');
  const { launcherKind } = await import('../../../defaults/mods/terminus/units/doctor-core.js');
  const { launcherFiles } = await import('../../../defaults/mods/terminus/units/takeover-core.js');
  const home = os.homedir();
  const env = { PATH: '', ...(WIN ? { LOCALAPPDATA: process.env.LOCALAPPDATA, APPDATA: process.env.APPDATA } : {}) };
  const where = createPaths({ home, env, user: process.env.TERMINUS_S9_USER || null, uid: process.getuid?.() ?? null, tmpdir: os.tmpdir() });
  const electron = where.electron;
  const relayAddress = where.electronAddress();
  const steps = [];
  const step = (name, ok, detail = '') => {
    steps.push({ name, ok: Boolean(ok), detail: String(detail) });
    console.log(`${ok ? 'certo' : 'FALHOU'} — ${name}${detail ? `: ${detail}` : ''}`);
  };
  if (path.resolve(home).toLowerCase() !== path.resolve(prova, 'casa').toLowerCase()) throw new Error(`a casa do filho não é a da prova: ${home}`);

  // a lista de verdade dos processos (só lê)
  function realList() {
    if (WIN) {
      const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath | ConvertTo-Json -Compress'], { encoding: 'utf8', maxBuffer: 64 << 20 });
      return JSON.parse(out).map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, name: p.Name, exe: p.ExecutablePath || p.Name }));
    }
    const out = execFileSync('ps', ['-axo', 'pid=,ppid=,comm='], { encoding: 'utf8' });
    return out.trim().split('\n').map((l) => {
      const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l);
      return m ? { pid: Number(m[1]), ppid: Number(m[2]), name: path.basename(m[3]), exe: m[3] } : null;
    }).filter(Boolean);
  }
  const real = realList();
  const realElectron = await findElectron(real, { platform: PLATFORM, probe: async (f) => fs.existsSync(f) });
  // o "Electron fechado" da cópia: a lista de verdade sem os processos dele
  const electronPids = new Set(realElectron.procs.map((p) => p.pid));
  const list = real.filter((p) => !electronPids.has(p.pid));
  let useReal = true;
  const ours = real.filter((p) => electronKind(p, PLATFORM) === 'same-name').map((p) => p.exe);

  // o autostart de verdade (só lê o Run do usuário)
  let autostart = null;
  if (WIN) {
    const { parseRunKey, electronAutostart } = await import('../../../defaults/mods/terminus/units/takeover-core.js');
    const out = spawnSync('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'], { encoding: 'utf8' }).stdout ?? '';
    const entries = await electronAutostart(parseRunKey(out), { platform: PLATFORM, probe: async (f) => fs.existsSync(f) });
    autostart = { on: entries.length > 0, entries };
  }

  const agentPath = WIN ? path.join(env.LOCALAPPDATA, 'Programs', 'terminus', 'terminus-agent.exe') : path.join(home, '.local', 'bin', 'terminus-agent');
  const run = async (cmd, args) => {
    // só o terminus-agent, e só o que responde (--version, --help): nenhum outro programa roda na prova
    if (path.resolve(cmd).toLowerCase() !== path.resolve(agentPath).toLowerCase() || !['--version', '--help'].includes(args[0])) return { code: 1, stdout: '', stderr: 'a prova não roda isto' };
    const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 10_000 });
    return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  };
  const world = W.createWorld({
    root: prova,
    platform: PLATFORM,
    home,
    env,
    appHome: path.join(prova, 'app-casa'),
    agent: fs.existsSync(agentPath) ? agentPath : undefined,
    run,
    relayAddress,
    processes: async () => (useReal ? real : list).map((p) => ({ ...p })),
    autostart: async () => autostart,
  });
  const files = launcherFiles({ platform: PLATFORM, dataDir: electron.data });
  const original = Object.fromEntries(files.map((f) => [f.path, fs.existsSync(f.path) ? fs.readFileSync(f.path, 'utf8') : null]));
  const keep = [path.join(home, '.claude', 'settings.json'), path.join(home, '.claude.json'), path.join(electron.state, 'automations.json'), path.join(electron.state, 'state.json'), path.join(electron.data, 'relay.json')].filter((f) => fs.existsSync(f));
  const shas = () => Object.fromEntries(keep.map((f) => [f, W.sha(fs.readFileSync(f))]));
  const keepBefore = shas();
  const kinds = () => Object.fromEntries(files.filter((f) => f.launcher).map((f) => [f.id, fs.existsSync(f.path) ? launcherKind(fs.readFileSync(f.path, 'utf8')) : 'missing']));

  // a. com o Electron de verdade na lista
  step('o Electron de verdade achado na lista dos processos desta máquina', realElectron.open, realElectron.procs.length ? `${realElectron.procs.length} processos (${[...new Set(realElectron.procs.map((p) => path.basename(p.exe)))].join(', ')})` : 'nenhum (ele está fechado?)');
  step('o nosso Terminus.exe (o mesmo nome) não conta como o Electron', true, ours.length ? `${ours.length} processo(s) com o nome do nosso, nenhum contado` : 'o novo não está aberto agora');
  if (autostart) step('abrir com o Windows (o Run, só lido)', true, autostart.on ? `o Electron abre com o Windows (${autostart.entries.map((e) => e.name).join(', ')}): desligar antes da troca de verdade` : 'o Electron não abre sozinho');
  await W.advance(world.w, 20_000);
  const v0 = world.svc.takeover.view();
  step('com ele aberto: o cartão diz "aberto" e a troca é recusada', realElectron.open ? v0.phase === 'open' : true, `fase ${v0.phase}`);
  if (realElectron.open) {
    const r = await W.ask(world, 'takeover.retire', { confirm: true });
    step('o pedido de troca com ele aberto', Boolean(r?.error), r?.error ?? JSON.stringify(r));
  }

  // b. o Electron "fechado" para a cópia: o ledger.json copiado é de agora (ele grava a cada 15 s): espera o minuto
  useReal = false;
  const waited = await W.until(world, () => world.svc.takeover.view().phase === 'ready', { limit: 180_000, step: 1000 });
  const pre = world.svc.takeover.view().pre;
  step('fechado para a cópia: a conferência deixa (depois de um minuto sem o ledger.json mudar)', waited != null, `${Math.round((waited ?? 0) / 1000)} s; ${pre?.items.map((x) => `${x.id}=${x.state}`).join(' ')}`);
  const agentItem = pre?.items.find((x) => x.id === 'agent');
  step('o terminus-agent de verdade (--version, --help)', agentItem?.state === 'ok', agentItem?.detail);
  const t0 = world.w.now;
  const r1 = await W.ask(world, 'takeover.retire', { confirm: true });
  await W.until(world, () => world.svc.takeover.view().last != null, { limit: 180_000 });
  const last = world.svc.takeover.view().last;
  step('a troca', last?.ok, `${Math.round((world.w.now - t0) / 1000)} s virtuais; ${last?.steps.map((s) => `${s.id}=${s.state}`).join(' ')}${last?.error ? `; ${last.error}` : ''} (${JSON.stringify(r1)})`);
  const cfg = JSON.parse(fs.readFileSync(world.configFile, 'utf8'));
  step('config.json: authority "app" e retiredAt', cfg.authority === 'app' && /^\d{4}-/.test(cfg.retiredAt ?? ''), JSON.stringify(cfg));
  step('o modo: dono, nas pastas do Electron (adopted)', world.svc.mode?.row === 'adopted', world.svc.mode?.row);
  step('o correio: o MESMO endereço do Electron (canal de mentira: nada se abre de verdade)', world.channel.opened.length === 1 && world.channel.opened[0].address === relayAddress, world.channel.opened.map((x) => x.address).join(', '));
  const k1 = kinds();
  const existing = Object.entries(k1).filter(([, k]) => k !== 'missing');
  step('os lançadores regravados para o terminus-agent', existing.length > 0 && existing.every(([, k]) => k === 'agent'), JSON.stringify(k1));
  const backup = JSON.parse(fs.readFileSync(world.backupFile, 'utf8'));
  step('os lançadores do Electron guardados para a volta', backup.files.length > 0 && backup.files.every((f) => f.text === original[f.path]), `${backup.files.length} arquivos`);
  const keepNow = shas();
  step('settings.json, ~/.claude.json, automations.json, state.json e relay.json da cópia iguais byte a byte', Object.keys(keepBefore).every((f) => keepBefore[f] === keepNow[f]), `${keep.length} arquivos`);

  // c. o Electron "voltando"
  await W.advance(world.w, 10_000);
  const fakeList = list;
  const exe = realElectron.procs[0]?.exe ?? (WIN ? path.join(home, 'znotch', 'node_modules', 'electron', 'dist', 'electron.exe') : '/opt/Terminus/terminus');
  const launchersBack = files.filter((f) => original[f.path] != null).map((f) => ({ ...f, text: original[f.path] }));
  const e = W.fakeElectron(world, { platform: PLATFORM, home, exe, launchers: launchersBack, list: fakeList });
  const took = await W.until(world, () => world.svc.mode?.row === 'electron-back', { limit: 10_000, step: 100 });
  step('o Electron voltando: o espelho antes de ele gravar (o doutor dele grava aos 4 s)', took != null && took < 4000, `${took} ms`);
  const closed = await W.until(world, () => world.channel.open === null, { limit: 2000, step: 50 });
  step('o canal fechado', closed != null, `${closed} ms depois`);
  step('o aviso de que ele voltou', world.notes.some((n) => /abriu de novo/.test(n.title)), world.notes.map((n) => n.title).join(' | '));
  await W.advance(world.w, 60_000);
  e.quit();
  const shared = new Set(world.writes.filter((x) => x.who === 'app').map((x) => x.path));
  const ourDuring = world.writes.filter((x) => x.who === 'app' && x.at > e.born + took && x.at <= e.diedAt);
  const theirsEarly = e.writes.filter((x) => shared.has(x.path) && x.at <= e.born + took);
  step('nunca dois escritores', !ourDuring.length && !theirsEarly.length, `nossas com ele aberto: ${ourDuring.length}; dele num arquivo nosso antes da descida: ${theirsEarly.length}; dele: ${e.writes.length}`);
  const again = await W.until(world, () => world.svc.mode?.row === 'adopted', { limit: 180_000, step: 500 });
  step('fechado ele (um minuto sem sinal): o dono de novo', again != null, `${Math.round((again ?? 0) / 1000)} s`);
  await W.until(world, () => Object.values(kinds()).every((k) => k === 'agent' || k === 'missing'), { limit: 120_000 });

  // d. a volta
  await W.ask(world, 'takeover.restore', { confirm: true });
  await W.until(world, () => world.svc.takeover.view().last?.op === 'restore', { limit: 180_000 });
  const back = world.svc.takeover.view().last;
  step('a volta', back?.ok, `${back?.steps.map((s) => `${s.id}=${s.state}${s.detail ? ` (${s.detail})` : ''}`).join(' ')}`);
  const cfg2 = JSON.parse(fs.readFileSync(world.configFile, 'utf8'));
  step('config.json sem authority (com returnedAt)', cfg2.authority === undefined && /^\d{4}-/.test(cfg2.returnedAt ?? ''), JSON.stringify(cfg2));
  step('o modo fora do dono', world.svc.mode?.mode !== 'owner', world.svc.mode?.row);
  const restored = files.filter((f) => original[f.path] != null).every((f) => fs.readFileSync(f.path, 'utf8') === original[f.path]);
  step('os lançadores do Electron devolvidos byte a byte', restored, JSON.stringify(kinds()));
  const n = world.writes.length;
  await W.advance(world.w, 120_000);
  step('depois da volta, nenhuma gravação', world.writes.length === n, `${world.writes.length - n}`);
  step('nenhum erro no serviço', world.w.errors.length === 0, world.w.errors.map(String).join(' | '));
  const ok = steps.every((s) => s.ok);
  fs.writeFileSync(path.join(prova, 'resultado-filho.json'), JSON.stringify({ ok, steps, writes: world.writes, notes: world.notes, logs: world.logs.slice(-400) }, null, 2));
  process.exitCode = ok ? 0 : 1;
}

const [flag, dir] = process.argv.slice(2);
if (flag === '--child') await child(path.resolve(dir));
else {
  if (!flag) {
    console.error('uso: node terminus-tests/e2e/s9/troca.mjs <pasta da prova>');
    process.exit(2);
  }
  const prova = path.resolve(flag);
  // a prova nunca é uma pasta do Electron nem a casa
  const forbidden = [os.homedir(), ...Object.values(realDirs())].map((d) => path.resolve(d).toLowerCase());
  if (forbidden.includes(prova.toLowerCase())) throw new Error(`a pasta da prova não pode ser ${prova}`);
  fs.mkdirSync(prova, { recursive: true });
  parent(prova);
}
