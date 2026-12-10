// Terminus (S9): aposentar o Terminus em Electron — a parte `takeover` (units/takeover-core.js) sozinha e no serviço único
// de verdade, com o modo, o motor, o doutor (S5), o livro-razão (S8) e o correio (G3) de verdade, numa casa de mentira
// arrumada pelo doutor do Electron e num relógio virtual (terminus-tests/takeover-world.mjs). O que se prova:
//   - quem é o Electron na lista dos processos (o do código neste PC, o ZNotch antigo, o pacote, os ajudantes do Mac) e
//     quem NÃO é (o nosso Terminus.exe, que tem o mesmo nome; o electron.exe de outro app; o nosso reiniciando);
//   - a troca: conferida pelo processo, a autoridade gravada, as pastas e o endereço do correio adotados, os lançadores
//     regravados para o terminus-agent pelo doutor, os do Electron guardados; o settings.json, o ~/.claude.json, o
//     automations.json e o state.json iguais byte a byte;
//   - a volta: a autoridade tirada, o modo fora do dono, os lançadores do Electron devolvidos byte a byte, e mais nada
//     grava;
//   - o Electron voltando no meio: o modo desce para o espelho antes de ele gravar qualquer coisa, o canal fecha, o aviso
//     sai, NUNCA dois escritores do mesmo arquivo; fechado ele, este volta a ser o dono (outro aviso);
//   - a gravação alheia sem o processo (o run.log dele crescendo) também desce o modo;
//   - o Electron abrindo no meio da troca: a troca para, sem gravar o que faltava;
//   - o que impede a troca (o Electron aberto, gravando há pouco, o terminus-agent faltando, uma prova com pasta própria).
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  electronKind, findElectron, markerPaths, describeProcs, parseRunKey, commandExe, electronAutostart, linuxAutostartOn,
  launcherFiles, retiredConfig, returnedConfig, parseBackup, backupFrom, configText,
} from '../defaults/mods/terminus/units/takeover-core.js';
import { launcherKind } from '../defaults/mods/terminus/units/doctor-core.js';
import { byLanguage } from '../defaults/mods/terminus/texts/takeover.js';
import { electronHome, createWorld, fakeElectron, advance, ask, until, shaTree, sha } from './takeover-world.mjs';

const PLATFORM = process.platform === 'win32' ? 'win32' : 'linux';
const made = [];
after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const mkTmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-s9-'));
  made.push(d);
  return d;
};
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

// ── quem é o Electron ────────────────────────────────────────────────────────────────────────────

test('o Electron pela lista dos processos: o do código (este PC), o ZNotch antigo, o pacote, os ajudantes do Mac', async () => {
  assert.equal(electronKind({ exe: 'C:\\Users\\ana\\znotch\\node_modules\\electron\\dist\\electron.exe' }, 'win32'), 'source');
  assert.equal(electronKind({ name: 'ZNotch.exe', exe: 'C:\\Users\\ana\\AppData\\Local\\Programs\\ZNotch\\ZNotch.exe' }, 'win32'), 'old');
  assert.equal(electronKind({ exe: 'C:\\Users\\ana\\AppData\\Local\\Programs\\Terminus\\Terminus.exe' }, 'win32'), 'same-name');
  assert.equal(electronKind({ exe: 'C:\\Users\\ana\\outro-app\\node_modules\\electron\\dist\\electron.exe' }, 'win32'), null, 'o electron.exe de outro app');
  assert.equal(electronKind({ exe: 'C:\\Users\\ana\\terminus-herdr\\node_modules\\electron\\dist\\electron.exe' }, 'win32'), null, '"terminus-herdr" não é a pasta do Electron');
  assert.equal(electronKind({ exe: 'C:\\Program Files\\Microsoft VS Code\\Code.exe' }, 'win32'), null);
  assert.equal(electronKind({ exe: '/Applications/Terminus.app/Contents/Frameworks/Terminus Helper (Renderer).app/Contents/MacOS/Terminus Helper (Renderer)' }, 'darwin'), 'helper');
  assert.equal(electronKind({ exe: '/Applications/Terminus.app/Contents/Frameworks/Terminus Helper.app/Contents/MacOS/Terminus Helper' }, 'darwin'), 'helper');
  assert.equal(electronKind({ exe: '/Applications/ZNotch.app/Contents/MacOS/ZNotch' }, 'darwin'), 'old');
  assert.equal(electronKind({ exe: '/Users/ana/znotch/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron' }, 'darwin'), 'source');
  assert.equal(electronKind({ exe: '/Users/ana/znotch/node_modules/electron/dist/Electron.app/Contents/Frameworks/Electron Helper (GPU).app/Contents/MacOS/Electron Helper (GPU)' }, 'darwin'), 'source');
  assert.equal(electronKind({ exe: '/Applications/Terminus.app/Contents/MacOS/Terminus' }, 'darwin'), 'same-name');
  assert.equal(electronKind({ exe: '/opt/Terminus/terminus' }, 'linux'), 'packaged');
  assert.equal(electronKind({ exe: '/tmp/.mount_TerminusXyZ/terminus' }, 'linux'), 'packaged');
  assert.equal(electronKind({ exe: '/home/ana/.local/bin/terminus' }, 'linux'), 'same-name');
  assert.equal(electronKind({ exe: '/home/ana/znotch/node_modules/electron/dist/electron' }, 'linux'), 'source');
  assert.equal(electronKind({ exe: '/usr/bin/bash' }, 'linux'), null);
});

test('o Terminus.exe com o nosso nome: o Electron só com as marcas dele ao lado ou com os filhos dele; o nosso (sozinho, ou reiniciando) não', async () => {
  const ours = 'C:\\Users\\ana\\AppData\\Local\\Programs\\terminus\\terminus.exe';
  // o nosso, sozinho
  assert.equal((await findElectron([{ pid: 10, ppid: 1, name: 'terminus.exe', exe: ours }], { platform: 'win32', probe: async () => false })).open, false);
  // o nosso reiniciando: um pai e UM filho do mesmo executável
  assert.equal((await findElectron([{ pid: 10, ppid: 1, exe: ours }, { pid: 11, ppid: 10, exe: ours }], { platform: 'win32', probe: async () => false })).open, false);
  // o Electron empacotado: o principal com a GPU, a tela e a rede (o mesmo executável), sem precisar das marcas
  const pkg = 'C:\\Users\\ana\\AppData\\Local\\Programs\\Terminus\\Terminus.exe';
  const multi = await findElectron([{ pid: 20, ppid: 1, exe: pkg }, { pid: 21, ppid: 20, exe: pkg }, { pid: 22, ppid: 20, exe: pkg }], { platform: 'win32' });
  assert.equal(multi.open, true);
  assert.deepEqual(multi.procs.map((p) => p.pid), [20, 21, 22]);
  // ou só o principal, com o app dele ao lado (resources\app\package.json)
  const asked = [];
  const marked = await findElectron([{ pid: 20, ppid: 1, exe: pkg }], { platform: 'win32', probe: async (p) => (asked.push(p), p.endsWith('package.json')) });
  assert.equal(marked.open, true);
  assert.deepEqual(asked, markerPaths(pkg, 'win32'));
  assert.deepEqual(markerPaths('/Applications/Terminus.app/Contents/MacOS/Terminus', 'darwin'), ['/Applications/Terminus.app/Contents/Frameworks/Electron Framework.framework', '/Applications/Terminus.app/Contents/Resources/app.asar', '/Applications/Terminus.app/Contents/Resources/app/package.json']);
  // a sonda que falha não vira Electron
  assert.equal((await findElectron([{ pid: 20, ppid: 1, exe: pkg }], { platform: 'win32', probe: async () => { throw new Error('fora da pasta pessoal'); } })).open, false);
  // o do código neste PC, com o nosso aberto ao lado
  const dev = 'C:\\Users\\ana\\znotch\\node_modules\\electron\\dist\\electron.exe';
  const both = await findElectron([{ pid: 10, ppid: 1, exe: ours }, { pid: 30, ppid: 5, exe: dev }, { pid: 31, ppid: 30, exe: dev }, { pid: 40, ppid: 1, name: 'System', exe: 'System' }], { platform: 'win32', probe: async () => false });
  assert.deepEqual(both.procs.map((p) => [p.pid, p.kind]), [[30, 'source'], [31, 'source']]);
  assert.equal(describeProcs(both.procs, 'win32'), 'electron.exe (2)');
  // no Windows o nome não liga para maiúsculas
  assert.equal((await findElectron([{ pid: 1, ppid: 0, exe: 'C:\\X\\ZNOTCH.EXE' }], { platform: 'win32' })).open, true);
  // lista ruim não quebra
  assert.equal((await findElectron(null, { platform: 'win32' })).open, false);
});

test('abrir com o sistema: as entradas do Run que abrem o Electron (o do código e o pacote), e o .desktop dele no Linux', async () => {
  const reg = [
    '',
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
    '    OneDrive    REG_SZ    "C:\\Users\\ana\\AppData\\Local\\Microsoft\\OneDrive\\OneDrive.exe" /background',
    '    ZNotch    REG_SZ    "C:\\Users\\ana\\znotch\\node_modules\\electron\\dist\\electron.exe" "C:\\Users\\ana\\znotch"',
    '    terminus    REG_SZ    C:\\Users\\ana\\AppData\\Local\\Programs\\terminus\\terminus.exe',
    '',
  ].join('\r\n');
  const entries = parseRunKey(reg);
  assert.deepEqual(entries.map((e) => e.name), ['OneDrive', 'ZNotch', 'terminus']);
  assert.equal(commandExe(entries[1].data), 'C:\\Users\\ana\\znotch\\node_modules\\electron\\dist\\electron.exe');
  assert.equal(commandExe('C:\\a\\b.exe --x'), 'C:\\a\\b.exe');
  const found = await electronAutostart(entries, { platform: 'win32', probe: async () => false });
  assert.deepEqual(found.map((e) => e.name), ['ZNotch'], 'o nosso terminus.exe (sem as marcas do Electron) não conta');
  assert.equal(linuxAutostartOn('[Desktop Entry]\nExec=/opt/Terminus/terminus\nX-GNOME-Autostart-enabled=true\nX-Terminus-Autostart=true\n'), true);
  assert.equal(linuxAutostartOn('[Desktop Entry]\nExec=/x\n'), false);
  assert.equal(linuxAutostartOn(null), false);
});

test('os lançadores que o doutor regrava, o config.json da troca e da volta, e o volta.json', () => {
  const win = launcherFiles({ platform: 'win32', dataDir: 'C:\\Users\\ana\\AppData\\Local\\Terminus' });
  assert.deepEqual(win.filter((f) => f.launcher).map((f) => f.path), [
    'C:\\Users\\ana\\AppData\\Local\\Terminus\\relay\\run.cmd',
    'C:\\Users\\ana\\AppData\\Local\\Terminus\\hooks\\terminus-hook-start.cmd',
    'C:\\Users\\ana\\AppData\\Local\\Terminus\\hooks\\terminus-hook-prompt.cmd',
    'C:\\Users\\ana\\AppData\\Local\\Terminus\\hooks\\terminus-hook-stop.cmd',
    'C:\\Users\\ana\\AppData\\Local\\Terminus\\statusline\\run.cmd',
    'C:\\Users\\ana\\AppData\\Local\\Terminus\\agy\\run.cmd',
  ]);
  assert.equal(launcherFiles({ platform: 'darwin', dataDir: '/Users/ana/Library/Application Support/Terminus' })[0].path, '/Users/ana/Library/Application Support/Terminus/relay/run.sh');
  const cfg = { maestro: { on: false }, agent: 'C:\\x\\terminus-agent.exe', returnedAt: 'antes' };
  const at = Date.UTC(2026, 11, 10, 15, 0, 0);
  const r = retiredConfig(cfg, at);
  assert.deepEqual(r, { maestro: { on: false }, agent: 'C:\\x\\terminus-agent.exe', authority: 'app', retiredAt: '2026-12-10T15:00:00.000Z' });
  assert.deepEqual(returnedConfig(r, at + 1000), { maestro: { on: false }, agent: 'C:\\x\\terminus-agent.exe', returnedAt: '2026-12-10T15:00:01.000Z' });
  assert.equal(configText({ a: 1 }), '{\n  "a": 1\n}\n');
  assert.ok(cfg.authority === undefined, 'o objeto de antes fica como estava');
  // o volta.json: os lançadores de agora quando são os do Electron; senão, a cópia anterior
  const electronText = '@echo off\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"x\\electron.exe" "y"\r\n';
  const agentText = '@echo off\r\n"x\\terminus-agent.exe" mcp\r\n';
  const files = [{ id: 'relay', path: 'r', launcher: true }, { id: 'hook-start-text', path: 't', launcher: false }];
  const b1 = backupFrom([{ ...files[0], text: electronText }, { ...files[1], text: 'texto' }], null, { at, platform: 'win32', dataDir: 'd' });
  assert.deepEqual(b1.files.map((f) => [f.path, f.text]), [['r', electronText], ['t', 'texto']]);
  const b2 = backupFrom([{ ...files[0], text: agentText }, { ...files[1], text: 'outro' }], b1, { at, platform: 'win32', dataDir: 'd' });
  assert.deepEqual(b2.files.map((f) => [f.path, f.text]), [['r', electronText], ['t', 'texto']], 'depois de uma volta em que o Electron nem abriu, fica a cópia de antes');
  assert.equal(parseBackup(JSON.stringify(b1)).files.length, 2);
  const tampered = JSON.parse(JSON.stringify(b1));
  tampered.files[0].text += 'x';
  assert.equal(parseBackup(JSON.stringify(tampered)).files.length, 1, 'uma cópia que não bate com o sha256 não volta');
  assert.equal(parseBackup('não é json'), null);
});

test('os textos da aposentadoria: pt e en com as mesmas chaves', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}:${typeof v}`])).sort();
  assert.deepEqual(keys(byLanguage.en), keys(byLanguage.pt));
});

// ── o serviço inteiro ────────────────────────────────────────────────────────────────────────────

/** Uma máquina: a casa arrumada pelo Electron (fechado há horas) e o serviço com as partes. */
function machine(extra = {}) {
  const root = mkTmp();
  const start = Date.now();
  const house = electronHome({ root, platform: PLATFORM, now: start });
  // o Antigravity instalado (o doutor regrava o lançador dele também)
  const agy = PLATFORM === 'win32' ? path.join(house.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe') : path.join(house.home, '.local', 'bin', 'agy');
  fs.mkdirSync(path.dirname(agy), { recursive: true });
  fs.writeFileSync(agy, 'binário');
  const list = [];
  const appHome = path.join(root, 'app-casa');
  const world = createWorld({ root, platform: PLATFORM, home: house.home, env: house.env, appHome, start, processes: async () => list.map((p) => ({ ...p })), relayAddress: house.relayAddress, ...extra });
  return { root, house, list, world, appHome };
}

/** O que não pode mudar na troca nem na volta: as entradas dos agentes e os dados do Electron. */
const keep = (m) => [path.join(m.house.claudeDir, 'settings.json'), path.join(m.house.home, '.claude.json'), path.join(m.house.electron.state, 'automations.json'), path.join(m.house.electron.state, 'state.json')];
const shas = (files) => Object.fromEntries(files.map((f) => [f, sha(fs.readFileSync(f))]));
const kinds = (m) => Object.fromEntries(m.house.launchers.filter((f) => f.launcher).map((f) => [f.id, launcherKind(fs.readFileSync(f.path, 'utf8'))]));

async function toReady(m) {
  const { world } = m;
  await advance(world.w, 20_000);
  assert.equal(world.svc.mode?.row, 'parked', 'o Electron fechado, sem a autoridade: parado');
  await until(world, () => world.svc.takeover.view().phase === 'ready', { limit: 30_000 });
  assert.equal(world.svc.takeover.view().phase, 'ready', JSON.stringify(world.svc.takeover.view().pre));
}

async function retire(m) {
  const { world } = m;
  const r = await ask(world, 'takeover.retire', { confirm: true });
  assert.deepEqual(r, { ok: true, pending: true });
  const took = await until(world, () => world.svc.takeover.view().last != null, { limit: 120_000 });
  assert.ok(took != null, 'a troca terminou');
  const last = world.svc.takeover.view().last;
  assert.equal(last.ok, true, JSON.stringify(last));
  return last;
}

test('a troca e a volta, numa casa arrumada pelo Electron: o dono adota as pastas e o correio dele; a volta devolve os lançadores byte a byte', async () => {
  const m = machine();
  const { world, house } = m;
  const before = shas(keep(m));
  const original = Object.fromEntries(house.launchers.map((f) => [f.path, f.text]));
  await toReady(m);
  assert.deepEqual(world.writes, [], 'parado: nada grava');
  assert.deepEqual(world.channel.opened, [], 'parado: o canal não abre');
  // sem a confirmação, nada
  assert.deepEqual(await ask(world, 'takeover.retire', {}), { error: byLanguage.pt.err.confirm });

  // ── a troca ──
  const t0 = world.w.now;
  const last = await retire(m);
  assert.deepEqual(last.steps.map((s) => s.id), ['pre', 'backup', 'config', 'mode', 'doctor', 'verify']);
  assert.ok(last.steps.every((s) => s.state === 'ok'), JSON.stringify(last.steps));
  const cfg = readJson(world.configFile);
  assert.equal(cfg.authority, 'app');
  assert.match(cfg.retiredAt, /^\d{4}-\d\d-\d\dT/);
  assert.equal(world.svc.mode.row, 'adopted');
  assert.ok(world.w.now - t0 < 20_000, `a troca levou ${world.w.now - t0} ms`);
  // o correio: o MESMO endereço do Electron (nada se registra de novo)
  assert.deepEqual(world.channel.opened.map((x) => x.address), [house.relayAddress]);
  // os lançadores: os seis agora chamam o terminus-agent
  assert.deepEqual(Object.values(kinds(m)), Array(6).fill('agent'), JSON.stringify(kinds(m)));
  // a cópia da volta: os seis lançadores e os dois textos, como o Electron os deixou
  const backup = readJson(world.backupFile);
  assert.deepEqual(Object.fromEntries(backup.files.map((f) => [f.path, f.text])), original);
  // o resto, igual byte a byte
  assert.deepEqual(shas(keep(m)), before, 'settings.json, ~/.claude.json, automations.json e state.json iguais');
  // quem gravou o quê: o config.json e o volta.json (a parte), os lançadores (o doutor), o ledger.json (o livro-razão)
  const written = new Set(world.writes.map((x) => x.path));
  for (const f of written) assert.ok(f === path.resolve(world.configFile) || f === path.resolve(world.backupFile) || f.startsWith(path.resolve(house.electron.data)), `gravou ${f}`);
  assert.ok(world.notes.some((n) => n.title === byLanguage.pt.notify.retired.title));
  assert.equal(world.svc.takeover.view().phase, 'retired');
  assert.equal(world.svc.takeover.view().canRestore, true);
  // um segundo pedido de troca é recusado
  assert.deepEqual(await ask(world, 'takeover.retire', { confirm: true }), { error: byLanguage.pt.err.already });

  // ── a volta ──
  const r = await ask(world, 'takeover.restore', { confirm: true });
  assert.deepEqual(r, { ok: true, pending: true });
  await until(world, () => world.svc.takeover.view().last?.op === 'restore', { limit: 60_000 });
  const back = world.svc.takeover.view().last;
  assert.equal(back.ok, true, JSON.stringify(back));
  const cfg2 = readJson(world.configFile);
  assert.equal(cfg2.authority, undefined);
  assert.equal(cfg2.retiredAt, undefined);
  assert.match(cfg2.returnedAt, /^\d{4}-/);
  assert.equal(world.svc.mode.mode, 'parked');
  assert.equal(world.channel.open, null, 'o canal fechou');
  for (const f of house.launchers) assert.equal(fs.readFileSync(f.path, 'utf8'), f.text, `${f.id} devolvido byte a byte`);
  assert.deepEqual(shas(keep(m)), before);
  assert.ok(world.notes.some((n) => n.title === byLanguage.pt.notify.restored.title));
  // e mais nada grava (a casa inteira parada por 3 min)
  const quiet = shaTree(m.root);
  const n = world.writes.length;
  await advance(world.w, 3 * 60_000);
  assert.equal(world.writes.length, n, 'depois da volta, nenhuma gravação');
  assert.deepEqual(shaTree(m.root), quiet);
  assert.deepEqual(world.w.errors, []);
});

test('o Electron voltando no meio: o modo desce para o espelho antes de ele gravar, o canal fecha, o aviso sai; nunca dois escritores; fechado ele, este volta a ser o dono', async () => {
  const m = machine();
  const { world, house, list } = m;
  await toReady(m);
  await retire(m);
  await advance(world.w, 20_000);
  assert.equal(world.svc.mode.row, 'adopted');

  // o Electron abre
  const e = fakeElectron(world, { platform: PLATFORM, home: house.home, exe: house.exe, launchers: house.launchers, list });
  const took = await until(world, () => world.svc.mode?.row === 'electron-back', { limit: 10_000, step: 100 });
  assert.ok(took != null && took <= 3000, `o modo desceu em ${took} ms (o doutor dele grava aos 4 s)`);
  assert.equal(world.svc.mode.mode, 'mirror');
  // o correio confere o modo a cada 500 ms: o canal fecha em menos de 1 s (o Electron tenta de novo até abrir o dele)
  const closed = await until(world, () => world.channel.open === null, { limit: 2000, step: 50 });
  assert.ok(closed != null && closed <= 1000, `o canal fechou em ${closed} ms depois da descida`);
  assert.ok(world.channel.closed >= 1);
  assert.ok(e.born + took + closed < e.born + 4000, 'tudo antes do primeiro arquivo dele');
  assert.ok(world.notes.some((n) => n.title === byLanguage.pt.notify.back.title), 'o aviso de que ele voltou');
  assert.equal(world.svc.takeover.view().phase, 'back');
  // ele fica aberto 90 s, gravando os lançadores (aos 4 s) e o ledger.json (a cada 15 s)
  await advance(world.w, 90_000 - (world.w.now - e.born));
  e.quit();
  assert.ok(e.writes.length >= 6, 'o Electron gravou');
  // nunca dois escritores: com ele aberto, nada nosso grava depois da descida; e ele só grava depois dela
  const down = e.born + took;
  const ours = world.writes.filter((x) => x.who === 'app' && x.at > down && x.at <= e.diedAt);
  assert.deepEqual(ours, [], 'nenhuma gravação nossa com o Electron aberto');
  // nos arquivos que os dois gravam (os lançadores, o ledger.json), ele só grava depois de este descer; o run.log é só dele
  const shared = new Set(world.writes.filter((x) => x.who === 'app').map((x) => x.path));
  const theirs = e.writes.filter((x) => shared.has(x.path));
  assert.ok(theirs.length >= 6, 'ele regravou os lançadores');
  assert.ok(theirs.every((x) => x.at > down), 'o Electron só grava num arquivo nosso depois de este descer');
  for (const f of new Set(e.writes.map((x) => x.path))) {
    const byUs = world.writes.filter((x) => x.who === 'app' && x.path === f);
    assert.ok(byUs.every((x) => x.at < e.born + took || x.at > e.diedAt), `${f}: dois escritores`);
  }
  // fechado ele, um minuto sem sinal: este volta a ser o dono, com outro aviso, e o doutor regrava os lançadores
  const again = await until(world, () => world.svc.mode?.row === 'adopted', { limit: 120_000, step: 500 });
  assert.ok(again != null && again >= 55_000, `voltou ao dono em ${again} ms`);
  assert.ok(world.notes.some((n) => n.title === byLanguage.pt.notify.again.title));
  await until(world, () => Object.values(kinds(m)).every((k) => k === 'agent'), { limit: 60_000 });
  assert.deepEqual(Object.values(kinds(m)), Array(6).fill('agent'));
  assert.deepEqual(world.channel.opened.map((x) => x.address), [house.relayAddress, house.relayAddress], 'o mesmo endereço de novo');
  assert.deepEqual(world.w.errors, []);
});

test('a gravação alheia sem o processo à vista (o run.log dele crescendo): o modo desce do mesmo jeito', async () => {
  const m = machine();
  const { world, house } = m;
  await toReady(m);
  await retire(m);
  await advance(world.w, 10_000);
  assert.equal(world.svc.mode.row, 'adopted');
  // um Electron que a lista não mostra (de outro usuário, por exemplo) escrevendo no run.log dele
  const logFile = path.join(house.electron.state, 'run.log');
  fs.appendFileSync(logFile, '[electron] abrindo\n');
  const took = await until(world, () => world.svc.mode?.row === 'electron-back', { limit: 10_000, step: 100 });
  assert.ok(took != null && took <= 3000, `desceu em ${took} ms`);
  assert.ok(world.logs.some((l) => /run\.log dele/.test(l)), world.logs.slice(-5).join('\n'));
});

test('o Electron abrindo no meio da troca: a troca para; antes da autoridade, nada dela fica gravado no config.json', async () => {
  const m = machine();
  const { world, house, list } = m;
  await toReady(m);
  // o Electron abre assim que a troca chega no passo da autoridade
  let opened = false;
  const r = await ask(world, 'takeover.retire', { confirm: true });
  assert.equal(r.ok, true);
  await until(
    world,
    () => {
      const job = world.svc.takeover.state().job;
      if (!opened && job && job.ids[job.i] === 'config') {
        opened = true;
        list.push({ pid: 900, ppid: 1, name: path.basename(house.exe), exe: house.exe });
      }
      return world.svc.takeover.view().last != null;
    },
    { limit: 60_000, step: 50 },
  );
  const last = world.svc.takeover.view().last;
  assert.equal(opened, true);
  assert.equal(last.ok, false);
  assert.equal(last.error, byLanguage.pt.err.electronOpen);
  assert.equal(fs.existsSync(world.configFile), false, 'sem a autoridade');
  assert.notEqual(world.svc.mode.mode, 'owner');
  assert.equal(world.svc.takeover.view().phase, 'open');
});

test('o Electron abrindo depois da autoridade gravada, antes de virar o dono: a troca para no espelho (a autoridade fica, e a volta segue valendo)', async () => {
  const m = machine();
  const { world, house, list } = m;
  await toReady(m);
  let opened = false;
  await ask(world, 'takeover.retire', { confirm: true });
  await until(
    world,
    () => {
      const job = world.svc.takeover.state().job;
      if (!opened && job && job.ids[job.i] === 'mode') {
        opened = true;
        list.push({ pid: 900, ppid: 1, name: path.basename(house.exe), exe: house.exe });
      }
      return world.svc.takeover.view().last != null;
    },
    { limit: 60_000, step: 50 },
  );
  const last = world.svc.takeover.view().last;
  assert.equal(opened, true);
  // ou o modo nem chegou ao dono (a parte viu o processo primeiro), ou chegou e desceu: nos dois casos, espelho
  if (!last.ok) assert.equal(last.error, byLanguage.pt.err.midway);
  await advance(world.w, 5000);
  assert.equal(world.svc.mode.row, 'electron-back');
  assert.equal(readJson(world.configFile).authority, 'app');
  assert.equal(world.svc.takeover.view().canRestore, true);
  // a volta com o Electron aberto: tira a autoridade e deixa os lançadores para o doutor dele
  await ask(world, 'takeover.restore', { confirm: true });
  await until(world, () => world.svc.takeover.view().last?.op === 'restore', { limit: 60_000 });
  const back = world.svc.takeover.view().last;
  assert.equal(back.ok, true, JSON.stringify(back));
  assert.equal(back.steps.find((s) => s.id === 'launchers').state, 'skip');
  assert.equal(readJson(world.configFile).authority, undefined);
  assert.equal(world.svc.mode.row, 'electron-open');
});

test('o que impede a troca: o Electron aberto, gravando há pouco, o terminus-agent faltando, uma prova com pasta própria', async () => {
  // aberto
  {
    const m = machine();
    m.list.push({ pid: 900, ppid: 1, name: path.basename(m.house.exe), exe: m.house.exe });
    await advance(m.world.w, 30_000);
    const v = m.world.svc.takeover.view();
    assert.equal(v.phase, 'open');
    assert.equal(v.canRetire, false);
    assert.equal(v.electron.text, `${path.basename(m.house.exe)} (1)`);
    assert.deepEqual(await ask(m.world, 'takeover.retire', { confirm: true }), { error: byLanguage.pt.err.electronOpen });
    assert.notEqual(m.world.svc.mode.mode, 'owner', 'sem a autoridade: espelho ou parado, nunca o dono');
  }
  // fechou há pouco (o ledger.json dele de 10 s atrás)
  {
    const m = machine();
    const f = path.join(m.house.electron.data, 'ledger.json');
    fs.utimesSync(f, (m.world.w.now - 10_000) / 1000, (m.world.w.now - 10_000) / 1000);
    await advance(m.world.w, 15_000);
    const v = m.world.svc.takeover.view();
    assert.equal(v.phase, 'blocked', JSON.stringify(v.pre));
    assert.equal(v.pre.items.find((x) => x.id === 'writes').state, 'block');
  }
  // sem o terminus-agent
  {
    const m = machine({ run: async () => ({ code: 1, stdout: '', stderr: 'não' }) });
    await advance(m.world.w, 30_000);
    const v = m.world.svc.takeover.view();
    assert.equal(v.phase, 'blocked');
    assert.equal(v.pre.items.find((x) => x.id === 'agent').detail, byLanguage.pt.pre.agent.missing);
    // pedir mesmo assim: a conferência do primeiro passo para a troca
    const r = await ask(m.world, 'takeover.retire', { confirm: true });
    assert.equal(r.ok, true);
    await until(m.world, () => m.world.svc.takeover.view().last != null, { limit: 30_000 });
    assert.equal(m.world.svc.takeover.view().last.ok, false);
    assert.equal(fs.existsSync(m.world.configFile), false);
  }
  // uma prova com pasta própria: o cartão some e o pedido é recusado
  {
    const m = machine();
    fs.mkdirSync(path.dirname(m.world.configFile), { recursive: true });
    fs.writeFileSync(m.world.configFile, JSON.stringify({ dataDir: path.join(m.root, 'dados'), relay: PLATFORM === 'win32' ? '\\\\.\\pipe\\terminus-relay-prova-s9' : path.join(m.root, 'r.sock'), test: true }));
    await advance(m.world.w, 30_000);
    assert.equal(m.world.svc.mode.row, 'own-dir');
    assert.equal(m.world.svc.takeover.view().phase, 'hidden');
    assert.deepEqual(await ask(m.world, 'takeover.retire', { confirm: true }), { error: byLanguage.pt.err.ownDir });
  }
  // a volta sem estar aposentado
  {
    const m = machine();
    await advance(m.world.w, 20_000);
    assert.deepEqual(await ask(m.world, 'takeover.restore', { confirm: true }), { error: byLanguage.pt.err.notRetired });
  }
});

test('o Electron abre com o sistema: a troca avisa (não impede)', async () => {
  const m = machine({ autostart: async () => ({ on: true, entries: [{ name: 'ZNotch' }] }) });
  await advance(m.world.w, 30_000);
  const v = m.world.svc.takeover.view();
  assert.equal(v.phase, 'ready');
  const item = v.pre.items.find((x) => x.id === 'autostart');
  assert.equal(item.state, 'warn');
  assert.equal(item.detail, PLATFORM === 'linux' ? byLanguage.pt.pre.autostart.onLinux : byLanguage.pt.pre.autostart.on);
});

test('aposentado e reaberto logo depois (o ledger.json nosso de 10 s atrás, sem o Electron na lista): espera o minuto calado, sem o aviso de que ele voltou', async () => {
  const m = machine();
  const { world, house } = m;
  // o config.json de uma aposentadoria de antes, e o ledger.json gravado por este Terminus antes de fechar
  fs.mkdirSync(path.dirname(world.configFile), { recursive: true });
  fs.writeFileSync(world.configFile, JSON.stringify({ authority: 'app', retiredAt: '2026-12-10T10:00:00.000Z' }, null, 2));
  const ledger = path.join(house.electron.data, 'ledger.json');
  fs.utimesSync(ledger, (world.w.now - 10_000) / 1000, (world.w.now - 10_000) / 1000);
  await advance(world.w, 5000);
  assert.equal(world.svc.mode.row, 'electron-back', 'o minuto do ledger.json');
  assert.equal(world.svc.takeover.view().phase, 'back');
  assert.equal(world.svc.takeover.view().back, null);
  const owner = await until(world, () => world.svc.mode?.row === 'adopted', { limit: 120_000, step: 500 });
  assert.ok(owner != null && owner <= 60_000, `dono de novo em ${owner} ms`);
  assert.deepEqual(world.notes, [], 'nenhum aviso: o Electron nem abriu');
  assert.ok(world.logs.some((l) => /espero o minuto/.test(l)));
});
