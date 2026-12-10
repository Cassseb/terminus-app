// A prova do S1 (a máquina) no Windows, isolada — fora da CI; precisa do pacote do app com o S1 (os rascunhos
// `ci-windows-s1`) e do núcleo da prova. Não abre sessão de agente.
//
//   node prova-s1.mjs monta   a pasta da prova: a casa (settings/shared da prova-x0, o notch desligado), casa/terminus/config.json
//                             (o dono: dataDir e stateDir próprios, relay da prova, test: true), uma CÓPIA dos feeds da statusline,
//                             do state.json e do ledger.json do Electron (só lidos dele: sem eles as pastas próprias ficam vazias e
//                             o painel diz "Nenhuma leitura de limite"), o mod de teste s1prova, log/ e antes/ com o sha256 dos
//                             arquivos do Electron e do ~/.claude/settings.json
//   node prova-s1.mjs abre    o app da prova (HERDR_APP_HOME e HC_SESSION próprios, sem as variáveis CLAUDE*), a saída em
//                             log/app.log; a aba do painel do Terminus e a do mod de teste
//   node prova-s1.mjs prova   as conferências (os limites lidos das cópias e o tique que não trava, a medida contra o CIM do
//                             Windows, os processos contra o Get-Process, o fechar uma árvore aberta pela prova, o "O que pesa")
//                             e as fotos (`terminus shot`); imprime um JSON
//   node prova-s1.mjs fecha   fecha a janela e o núcleo da prova, confere que nada sobrou e que os arquivos do Electron
//                             e o ~/.claude/settings.json têm o mesmo sha256
//
// Variáveis: PROVA (padrão ~/terminus-herdr/prova-s1), TERMINUS_EXE (padrão <prova>/app/terminus/terminus.exe), TM (padrão
// ~/terminus-herdr/prova3/core/tm.exe), PROVA_X0 (de onde vêm o settings.json e o shared.json), SESSAO (a sessão do núcleo;
// padrão prova-s1 — use uma nova a cada rodada). ~ é a pasta pessoal de quem roda.
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const HOME = (process.env.USERPROFILE || process.env.HOME || os.homedir()).replace(/\\/g, '/');
const PROVA = (process.env.PROVA || `${HOME}/terminus-herdr/prova-s1`).replace(/\\/g, '/');
const EXE = process.env.TERMINUS_EXE || `${PROVA}/app/terminus/terminus.exe`;
const TM = process.env.TM || `${HOME}/terminus-herdr/prova3/core/tm.exe`;
const PROVA_X0 = (process.env.PROVA_X0 || `${HOME}/terminus-herdr/prova-x0`).replace(/\\/g, '/');
// a sessão do núcleo: uma nova por rodada (SESSAO). O núcleo guarda os espaços de cada sessão; repetida, a prova abre por
// cima das abas das rodadas anteriores, e os comandos do mod de teste vão para uma cópia que não está à vista
const SESSION = process.env.SESSAO || 'prova-s1';
const CANAL = '\\\\.\\pipe\\terminus-relay-prova-s1';
const ELECTRON = `\\\\.\\pipe\\terminus-relay-${(os.userInfo().username || 'u').replace(/[^\w.-]/g, '_')}`;
// as pastas do Terminus em Electron (lib/paths.js, dirsFor): só lidas
const ELECTRON_DATA = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Terminus');
const ELECTRON_STATE = path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Terminus');
const ELECTRON_FILES = {
  relay: path.join(ELECTRON_DATA, 'relay.json'),
  automations: path.join(ELECTRON_STATE, 'automations.json'),
  settings: path.join(os.homedir(), '.claude', 'settings.json'),
};
// o state.json do Electron: copiado na montagem (ele mesmo o regrava enquanto está aberto, então fica fora do "iguais")
const ELECTRON_STATE_FILE = path.join(ELECTRON_STATE, 'state.json');
const CONFIG = `${PROVA}/casa/terminus/config.json`;
const APPLOG = `${PROVA}/log/app.log`;
const MODLOG = `${PROVA}/log/s1.log`;
const MODCMD = `${PROVA}/log/s1-cmd.json`;
const STATE = `${PROVA}/antes/estado.json`;
const FOTOS = `${PROVA}/fotos`;
const win = (p) => p.replace(/\//g, '\\');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o, null, 2));
const sha = (f) => (fs.existsSync(f) ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : null);
const readJson = (f, d = null) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return d;
  }
};
const saveState = (patch) => fs.writeFileSync(STATE, JSON.stringify({ ...readJson(STATE, {}), ...patch }, null, 2));
const pipes = () => fs.readdirSync('\\\\.\\pipe\\');

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^claude/i.test(k)) delete env[k]; // CLAUDECODE, CLAUDE_CODE_*, CLAUDE_PID, CLAUDE_EFFORT…
  env.HERDR_APP_HOME = win(`${PROVA}/casa`);
  env.HC_SESSION = SESSION;
  // o núcleo da prova (a pasta do TM), não o que estiver no PATH (o instalado)
  env.HERDR_CORE_DIRS = win(path.dirname(TM));
  env.TERMINUS_DATA_DIR = win(`${PROVA}/dados`);
  return { ...env, ...extra };
}

function run(file, args, { env = cleanEnv(), timeout = 60_000, cwd } = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { env, timeout, windowsHide: true, maxBuffer: 32 << 20, cwd }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) }));
  });
}
const terminus = (args) => run(EXE, args);
const tm = (args) => run(TM, args);
const ps = (script) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);

async function waitFor(fn, ms = 20_000, step = 250) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(step);
  }
}

const appLines = () => {
  try {
    return fs.readFileSync(APPLOG, 'utf8').replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((l) => l.includes(' terminus: ')).map((l) => l.slice(l.indexOf(' terminus: ') + 11));
  } catch {
    return [];
  }
};
const appText = () => {
  try {
    return fs.readFileSync(APPLOG, 'utf8');
  } catch {
    return '';
  }
};
const modLog = () => {
  try {
    return fs.readFileSync(MODLOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};

/** Uma op do serviço (`terminus.op`, só com `test: true`); o resultado volta no log do app. */
async function op(name, payload = {}, ms = 30_000) {
  const before = appLines().length;
  const r = await terminus(['do', `terminus.op ${JSON.stringify({ op: name, payload })}`]);
  if (r.code) return { error: `terminus do: ${r.code} ${r.stderr || r.stdout}` };
  const line = await waitFor(() => appLines().slice(before).find((l) => l.startsWith(`terminus.op ${name}:`)), ms);
  if (!line) return { error: 'sem resposta no log do app' };
  const text = line.slice(`terminus.op ${name}:`.length).trim();
  if (text.startsWith('erro:')) return { error: text.slice(5).trim() };
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

let seq = 0;
/**
 * Uma função do Rust pelo mod de teste, com o tempo que levou. O pedido vai pelo arquivo que o mod lê a cada 300 ms (o
 * `nextCommand` da janela é um canal só, o do painel: ver mod-s1.mjs); a resposta, pelo log dele.
 */
async function rust(o, ms = 30_000) {
  const id = `${Date.now()}-${++seq}`;
  fs.writeFileSync(`${MODCMD}.tmp`, JSON.stringify({ ...o, id }));
  fs.renameSync(`${MODCMD}.tmp`, MODCMD);
  return (await waitFor(() => modLog().find((x) => x.ev === 'act' && x.id === id), ms)) ?? { error: 'sem resposta no log' };
}

async function processes() {
  const r = await ps("Get-CimInstance Win32_Process -Filter \"Name='terminus.exe' or Name='terminus-core.exe' or Name='tm.exe'\" | Select-Object ProcessId,ExecutablePath | ConvertTo-Json -Compress");
  try {
    const v = JSON.parse(r.stdout || '[]');
    return Array.isArray(v) ? v : [v];
  } catch {
    return [];
  }
}

// ── Os passos ─────────────────────────────────────────────────────────────────────────────────────────────

async function monta() {
  for (const d of ['casa/terminus', 'casa/mods/s1prova', 'log', 'dados', 'estado', 'trabalho', 'antes', 'fotos']) fs.mkdirSync(path.join(PROVA, d), { recursive: true });
  const minimo = { 'settings.json': { updates: 'off', language: 'pt-BR' }, 'shared.json': { layout: 'main', 'frame.welcomed': 'skipped' } };
  for (const f of ['settings.json', 'shared.json']) {
    const dst = path.join(PROVA, 'casa', f);
    const src = path.join(PROVA_X0, 'home', f);
    if (fs.existsSync(dst)) continue;
    if (fs.existsSync(src)) fs.copyFileSync(src, dst);
    else fs.writeFileSync(dst, `${JSON.stringify(minimo[f], null, 2)}\n`);
  }
  fs.writeFileSync(path.join(PROVA, 'casa/mods/s1prova/mod.json'), '{"place":"none"}\n');
  fs.writeFileSync(path.join(PROVA, 'casa/mods/s1prova/main.js'), fs.readFileSync(path.join(aqui, 'mod-s1.mjs'), 'utf8').replaceAll('__PROVA__', PROVA));
  // o notch desligado na prova: senão uma segunda notch desce na tela do dono com os cartões das sessões dele
  const shared = readJson(path.join(PROVA, 'casa', 'shared.json'), {});
  fs.writeFileSync(path.join(PROVA, 'casa', 'shared.json'), `${JSON.stringify({ ...shared, 'terminus.notch': 'off' }, null, 2)}\n`);
  const config = { dataDir: win(`${PROVA}/dados`), stateDir: win(`${PROVA}/estado`), relay: CANAL, test: true };
  fs.writeFileSync(CONFIG, `${JSON.stringify(config, null, 2)}\n`);
  const antes = Object.fromEntries(Object.entries(ELECTRON_FILES).map(([k, f]) => [k, sha(f)]));
  fs.writeFileSync(STATE, JSON.stringify({ antes, electronPipe: pipes().includes(path.basename(ELECTRON)) }, null, 2));
  fs.writeFileSync(MODLOG, '');
  fs.rmSync(MODCMD, { force: true });
  // Os limites: com dataDir e stateDir próprios o painel lê feed/, state.json e ledger.json próprios — vazios, o painel diz
  // "Nenhuma leitura de limite ainda" (a prova de 09/12). Aqui vai uma CÓPIA dos do Electron (só lidos, nunca gravados): os
  // feeds da statusline, o state.json (a consulta de uso e o histórico dos limites) e o ledger.json (o custo de cada sessão).
  // Antes da trava do tique (790f20b), o ledger inteiro fazia o tique passar dos 500 ms do QuickJS ("interrupted" no log) e o
  // retrato parava; a prova confere que agora não para.
  const copia = { feeds: 0, state: false, ledger: false };
  fs.mkdirSync(path.join(PROVA, 'dados', 'feed'), { recursive: true });
  for (const f of fs.existsSync(path.join(ELECTRON_DATA, 'feed')) ? fs.readdirSync(path.join(ELECTRON_DATA, 'feed')) : []) {
    if (!f.endsWith('.json')) continue;
    fs.copyFileSync(path.join(ELECTRON_DATA, 'feed', f), path.join(PROVA, 'dados', 'feed', f));
    copia.feeds += 1;
  }
  if (fs.existsSync(ELECTRON_STATE_FILE)) {
    fs.copyFileSync(ELECTRON_STATE_FILE, path.join(PROVA, 'estado', 'state.json'));
    copia.state = true;
  }
  if (fs.existsSync(path.join(ELECTRON_DATA, 'ledger.json'))) {
    fs.copyFileSync(path.join(ELECTRON_DATA, 'ledger.json'), path.join(PROVA, 'dados', 'ledger.json'));
    copia.ledger = true;
  }
  out({ montada: PROVA, config, antes, copia });
}

async function abre() {
  saveState({ processos: await processes() });
  fs.writeFileSync(APPLOG, '');
  const log = fs.openSync(APPLOG, 'a');
  const child = spawn(EXE, [], { env: cleanEnv(), detached: true, stdio: ['ignore', log, log], windowsHide: false });
  child.unref();
  const ls = await waitFor(async () => ((await terminus(['ls'])).code === 0 ? true : null), 30_000, 500);
  if (!ls) return out({ abriu: false, pid: child.pid });
  await sleep(1500);
  await terminus(['do', 'space.new', JSON.stringify({ name: 'prova-s1', folder: win(`${PROVA}/trabalho`) })]);
  await sleep(1500);
  // o painel fica à vista (o `terminus.op` só chega a uma cópia à vista); o mod de teste lê os pedidos de um arquivo
  const painel = await terminus(['do', 'tab.new', JSON.stringify({ name: 'terminus', mod: 'terminus', focus: true })]);
  const mod = await terminus(['do', 'tab.new', JSON.stringify({ name: 's1', mod: 's1prova', focus: true })]);
  const tabId = (r) => { try { return JSON.parse(r.stdout).tab; } catch { return null; } };
  saveState({ painelTab: tabId(painel), modTab: tabId(mod) });
  await sleep(1500);
  await terminus(['do', 'tab.select', JSON.stringify({ id: tabId(painel) })]);
  const modo = await waitFor(() => appLines().find((l) => l.startsWith('serviço: modo')), 30_000);
  const init = await waitFor(() => modLog().find((x) => x.ev === 'init'), 20_000);
  out({ abriu: true, pid: child.pid, mod: mod.stdout.trim() || mod.stderr.trim(), painel: painel.stdout.trim() || painel.stderr.trim(), modo, modInit: Boolean(init) });
}

const near = (a, b, tol) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= tol;

async function prova() {
  const checks = [];
  const check = (name, ok, info) => checks.push({ name, ok: Boolean(ok), info });
  const sistema = os.platform() === 'win32';

  // 0. os limites (lidos das cópias) e o tique que não trava
  await sleep(12_000); // duas amostras ao menos (a CPU precisa de duas); o motor já deu uns tiques
  const resumo = (await rust({ k: 'snap' })).v;
  const ids = (resumo?.windows ?? []).map((w) => w.id);
  check('os limites: o retrato tem a janela de 5 h e a da semana (lidas das cópias dos feeds e do state.json)', resumo?.snap && ids.includes('five_hour') && ids.includes('seven_day'), resumo);
  const st1 = await op('status');
  await sleep(6000);
  const st2 = await op('status');
  check('o tique não trava: o retrato anda (dois retratos novos em 6 s) e nenhum "interrupted" no log do app', st1?.snapshotAt && st2?.snapshotAt > st1.snapshotAt && Date.now() - st2.snapshotAt < 8000 && !appText().includes('interrupted'), { antes: st1?.snapshotAt, depois: st2?.snapshotAt, ha: st2?.snapshotAt ? Date.now() - st2.snapshotAt : null, interrupted: appText().includes('interrupted') });

  // 1. a medida do app contra o sistema (o CIM, a mesma fonte do Gerenciador de Tarefas), lado a lado
  const refScript = [
    "$o = Get-CimInstance Win32_OperatingSystem",
    "$d = Get-CimInstance Win32_LogicalDisk -Filter \"DeviceID='C:'\"",
    "$cs = 1..3 | ForEach-Object { Start-Sleep -Milliseconds 700; (Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor | Where-Object Name -eq '_Total').PercentProcessorTime }; $c = [pscustomobject]@{ PercentProcessorTime = [math]::Round(($cs | Measure-Object -Average).Average) }",
    "@{ totalMB = [math]::Round($o.TotalVisibleMemorySize/1KB); freeMB = [math]::Round($o.FreePhysicalMemory/1KB); commitMB = [math]::Round(($o.TotalVirtualMemorySize-$o.FreeVirtualMemory)/1KB); limitMB = [math]::Round($o.TotalVirtualMemorySize/1KB); diskFreeMB = [math]::Round($d.FreeSpace/1MB); diskTotalMB = [math]::Round($d.Size/1MB); cpu = $c.PercentProcessorTime; cores = (Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors } | ConvertTo-Json -Compress",
  ].join('; ');
  const ref = JSON.parse((await ps(refScript)).stdout || 'null');
  const view = await op('machine.view');
  const raw = (await rust({ k: 'machine' })).v;
  check('o app mediu (snap.machine existe e é de agora)', view && !view.error && view.at && Date.now() - view.at < 15_000, { at: view?.at, ha: view?.at ? Date.now() - view.at : null });
  const mem = view?.mem;
  check('memória: total e livre batem com o CIM', near(mem?.totalMB, ref.totalMB, 2) && near(mem?.availMB, ref.freeMB, 400), { app: mem, cim: { totalMB: ref.totalMB, freeMB: ref.freeMB } });
  const commit = view?.commit;
  check('compromisso: o usado e o limite batem com o CIM (o "Confirmado" do Gerenciador de Tarefas)', near(commit?.limitMB, ref.limitMB, 64) && near(commit?.usedMB, ref.commitMB, 600), { app: commit, cim: { commitMB: ref.commitMB, limitMB: ref.limitMB } });
  const disco = view?.disks?.find((d) => d.name === 'C:');
  check('disco C:: livre e total batem com o CIM', near(disco?.totalMB, ref.diskTotalMB, 2) && near(disco?.freeMB, ref.diskFreeMB, 200), { app: disco, cim: { free: ref.diskFreeMB, total: ref.diskTotalMB } });
  check('CPU: a leitura existe e está perto do contador do sistema (±35 pontos: são janelas diferentes)', view?.cpu && near(view.cpu.pct, Number(ref.cpu), 35) && view.cpu.cores === ref.cores, { app: view?.cpu, cim: { cpu: ref.cpu, cores: ref.cores } });
  check('os discos vêm sem repetir (nenhum par com o mesmo total e quase o mesmo livre)', (view?.disks ?? []).every((a, i, l) => l.every((b, j) => i === j || !(Math.abs(a.totalMB - b.totalMB) <= a.totalMB * 0.005 && Math.abs(a.freeMB - b.freeMB) <= Math.max(1024, a.freeMB * 0.05)))), view?.disks);
  check('o histórico começa (um ponto a cada 30 s)', Array.isArray(view?.history) && view.history.length >= 1, view?.history?.length);
  check('machine() sem abrir processo: a leitura toda em Rust leva poucos ms', typeof (await rust({ k: 'machine' })).ms === 'number' && (await rust({ k: 'machine' })).ms < 500, { ms: (await rust({ k: 'machine' })).ms });
  check('machine() crua: o formato do Electron (KB, os.cpus) para o lib/machine.js', raw?.platform === 'win32' && raw.info?.total > 1e6 && Array.isArray(raw.cpus) && raw.cpus.length === 1 && raw.cpus[0].times.idle > 0 && raw.cores === ref.cores, { platform: raw?.platform, info: raw?.info, cores: raw?.cores });

  // 2. os processos contra o Get-Process, e fechar uma árvore (cmd → ping)
  const filho = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'ping -n 300 127.0.0.1 >nul'], { stdio: 'ignore', windowsHide: true });
  await sleep(1500);
  const top = await rust({ k: 'top', n: 0 });
  const lista = top.v ?? [];
  const eu = lista.find((p) => p.pid === process.pid);
  const proc = (await ps(`Get-Process -Id ${process.pid} | Select-Object @{n='priv';e={[math]::Round($_.PrivateMemorySize64/1MB,1)}} | ConvertTo-Json -Compress`)).stdout;
  const priv = JSON.parse(proc || '{}').priv;
  check('topProcesses(0): todos os processos, do mais pesado para o mais leve', lista.length > 50 && lista.every((p, i) => i === 0 || lista[i - 1].mb >= p.mb), { count: lista.length, ms: top.ms });
  check('topProcesses: este node com o pai, a memória privada (≈ Get-Process) e o início', eu && eu.ppid === process.ppid && near(eu.mb, priv, 25) && near(eu.start, Date.now() - process.uptime() * 1000, 30_000), { eu, getProcessPrivateMB: priv });
  const cmd = lista.find((p) => p.pid === filho.pid);
  const ping = lista.find((p) => p.ppid === filho.pid && /ping/i.test(p.name));
  check('topProcesses: a árvore cmd → ping está lá, com o pai de cada um', cmd && ping && cmd.name.toLowerCase() === 'cmd.exe', { cmd, ping });
  const recusa = await rust({ k: 'kill', pid: 4 });
  check('killTree recusa o sistema (pid 4) e o próprio app', recusa.v?.error && recusa.v.error.includes('não se encerra'), recusa.v);
  const fecha = await rust({ k: 'kill', pid: filho.pid });
  await sleep(500);
  const vivos = (await ps(`Get-Process -Id ${filho.pid}${ping ? `,${ping.pid}` : ''} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id`)).stdout.trim();
  check('killTree fecha o processo e o que ele abriu (os dois somem do Get-Process)', fecha.v?.ok === true && fecha.v.killed >= 2 && vivos === '', { fecha: fecha.v, ms: fecha.ms, vivos });
  const denovo = await rust({ k: 'kill', pid: filho.pid });
  check('fechar o que já fechou: ok com 0', denovo.v?.ok === true && denovo.v.killed === 0, denovo.v);

  // 3. "O que pesa" pelo serviço (as sessões de verdade desta máquina, só lidas) e o fechar que se recusa
  const detalhe = await op('machine.detail', { refresh: true }, 60_000);
  check('"O que pesa": a leitura volta com as sessões e os programas (só lidas)', Array.isArray(detalhe?.sessions) && Array.isArray(detalhe?.apps) && detalhe.apps.length > 0 && detalhe.error == null, { sessoes: detalhe?.sessions?.map((s) => [s.name, s.mb, s.heavy?.length]), apps: detalhe?.apps?.slice(0, 4), erro: detalhe?.error });
  const recusado = await op('machine.kill', { pid: process.pid });
  check('o serviço recusa fechar o que não é de uma sessão (este node)', /não está mais aberto por uma sessão/.test(recusado?.error ?? recusado?.raw ?? JSON.stringify(recusado)), recusado);
  const relatorio = await op('machine.report');
  check('o texto para o Maestro: memória, disco e programas', /^Memória: /.test(relatorio?.text ?? '') && /Disco: C:/.test(relatorio.text) && /Os programas que mais pesam/.test(relatorio.text), relatorio?.text?.slice(0, 400));
  const prefs = await op('machine.prefs', {});
  check('as preferências são as da aba Ajustes (machine e machineAlerts, via svc.look)', prefs?.show === true && prefs?.alerts === true, prefs);
  check('nada de erro da parte no log do app', !appLines().some((l) => /máquina: (não medi|não li|este app não tem)/.test(l)), appLines().filter((l) => /máquina/.test(l)));

  // 4. as fotos: o painel (os limites, o bloco da máquina e as sessões) e a aba Máquina do gerenciador. O gráfico da aba
  // precisa de pontos (um a cada 30 s): antes, uns três.
  await waitFor(async () => (((await op('machine.view'))?.history?.length ?? 0) >= 3 ? true : null), 100_000, 5000);
  fs.mkdirSync(FOTOS, { recursive: true });
  const fotos = {};
  // a janela fica à vista só o tempo das fotos; o `fecha` vem em seguida
  await terminus(['do', 'tab.select', JSON.stringify({ id: readJson(STATE, {}).painelTab })]);
  await sleep(2500);
  fotos.painel = (await terminus(['shot', win(`${FOTOS}/1-painel.png`)])).stdout.trim();
  await terminus(['do', 'terminus.manager-machine']);
  await sleep(3500);
  fotos.gerenciador = (await terminus(['shot', win(`${FOTOS}/2-gerenciador-maquina.png`)])).stdout.trim();
  out({ passou: checks.filter((c) => c.ok).length, de: checks.length, falhou: checks.filter((c) => !c.ok).map((c) => c.name), checks, fotos });
}

async function fecha() {
  const estado = readJson(STATE, {});
  let vivos = [];
  try {
    vivos = JSON.parse((await tm(['ls'])).stdout).terminals.filter((t) => t.state !== 'finished').map((t) => t.address);
  } catch {}
  for (const t of vivos) await tm(['kill', t]);
  const janela = await terminus(['do', 'window.close']);
  await sleep(3000);
  const nucleo = await tm(['server', 'stop']);
  await sleep(2000);
  const agora = await processes();
  const deAntes = new Set((estado.processos ?? []).map((p) => p.ProcessId));
  const sobrou = agora.filter((p) => !deAntes.has(p.ProcessId));
  const iguais = Object.fromEntries(Object.entries(ELECTRON_FILES).map(([k, f]) => [k, sha(f) === estado.antes?.[k]]));
  out({ terminais: vivos, janela: janela.stdout.trim() || janela.stderr.trim(), nucleo: nucleo.stdout.trim() || nucleo.stderr.trim(), sobrou, iguais, electronPipe: pipes().includes(path.basename(ELECTRON)) });
}

const step = { monta, abre, prova, fecha }[process.argv[2]];
if (!step) {
  console.error('uso: node prova-s1.mjs monta|abre|prova|fecha');
  process.exit(2);
}
await step();
