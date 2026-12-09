// Terminus: a parte `machine` (pacote S1) no que é lógica — units/machine-core.js, com um serviço e um
// app de mentira: a amostra e o histórico, a CPU entre duas leituras, os discos sem repetir, o aviso de um
// episódio crítico (e quando o app NÃO avisa), o "O que pesa" com a linha de comando, o fechar (só o que uma
// sessão abriu), as preferências e os textos nas duas línguas. As contas (lib/machine.js e lib/resources.js)
// têm os testes do Electron, em terminus-tests/electron/.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMachine, alertText, cmdLineCommand, parseCmdLines, SAMPLE_MS, DETAIL_EVERY_MS, WANT_MS } from '../defaults/mods/terminus/units/machine-core.js';
import { byLanguage } from '../defaults/mods/terminus/texts/machine.js';

const GB = 1024 * 1024; // KB

/** A leitura do Rust no Windows: a memória em KB (o "swap" é o compromisso), a CPU somada, os discos. */
const raw = (o = {}) => ({
  platform: 'win32',
  info: { total: 32 * GB, free: 16 * GB, swapTotal: 40 * GB, swapFree: 24 * GB },
  meminfo: null,
  swapusage: null,
  cpus: [{ times: { user: 100, nice: 0, sys: 100, idle: 800, irq: 0 } }],
  cores: 12,
  disks: [{ name: 'C:', freeMB: 200 * 1024, totalMB: 500 * 1024 }],
  ...o,
});

function world({ now = 1_000_000_000_000, snap = { sessions: [], electronAlive: false }, mode = null, look = null } = {}) {
  const w = { now, snap, mode, events: [], handlers: new Map(), listeners: new Map(), tasks: [], ticks: 0, notes: [], sounds: [], logs: [], reads: 0, kills: [], cmdCalls: [] };
  w.queue = []; // as próximas leituras do Rust
  w.procs = [];
  w.svc = {
    log: (l) => w.logs.push(l),
    tickNow: () => {
      w.ticks += 1;
    },
    emit: (n, d) => w.events.push([n, d]),
    on: (n, f) => w.listeners.set(n, f),
    handle: (n, f) => w.handlers.set(n, f),
    every: (ms, fn, name) => w.tasks.push({ ms, fn, name }),
    get snap() {
      return w.snap;
    },
    get mode() {
      return w.mode;
    },
  };
  // a parte `look` (S7): as preferências `machine` e `machineAlerts` da aba Ajustes
  if (look) {
    w.looked = [];
    w.svc.look = { pref: (k) => look[k] !== false, set: async (k, v) => { look[k] = v; w.looked.push([k, v]); } };
  }
  w.deps = {
    now: () => w.now,
    host: {
      machine: async () => (w.queue.length ? w.queue.shift() : raw()),
      topProcesses: async () => {
        w.reads += 1;
        return w.procs;
      },
      killTree: async (pid) => {
        w.kills.push(pid);
        return w.killResult ?? { ok: true, killed: 1 };
      },
    },
    cmdLines: async (pids, platform) => {
      w.cmdCalls.push([pids, platform]);
      return new Map(pids.map((p) => [p, w.cmds?.[p] ?? '']));
    },
    notify: (n) => w.notes.push(n),
    playSound: (s) => w.sounds.push(s),
  };
  w.api = createMachine(w.svc, w.deps);
  w.sample = () => w.api.sample();
  w.step = async (ms = SAMPLE_MS) => {
    w.now += ms;
    return w.api.sample();
  };
  return w;
}

// ── a amostra ──────────────────────────────────────────────────────────────────────────────────
test('a parte se liga ao serviço: a amostra a cada 5 s, o "O que pesa" a cada 3 s e os pedidos', () => {
  const w = world();
  assert.deepEqual(w.tasks.map((t) => [t.ms, t.name]), [[5000, 'máquina: a amostra'], [3000, 'máquina: o que pesa']]);
  assert.deepEqual([...w.handlers.keys()].sort(), ['machine.detail', 'machine.kill', 'machine.prefs', 'machine.report', 'machine.view']);
  assert.equal(w.svc.machine, w.api);
  assert.equal(w.api.view, null, 'antes da 1ª amostra não há retrato');
});

test('a 1ª amostra: memória, compromisso e disco; a CPU só na 2ª (precisa de duas leituras)', async () => {
  const w = world();
  const v = await w.sample();
  assert.equal(v.mem.usedPct, 50);
  assert.equal(v.mem.totalMB, 32768);
  assert.equal(v.commit.pct, 40, '16 GB de 40 comprometidos');
  assert.equal(v.commit.limitMB, 40960);
  assert.equal(v.disks.length, 1);
  assert.equal(v.disks[0].name, 'C:');
  assert.equal(v.disks[0].usedPct, 60);
  assert.equal(v.cpu, null);
  assert.equal(v.worst, 'ok');
  assert.equal(v.headline, null);
  // a 2ª: a CPU é o que passou entre as duas leituras: 500 ocupados de 1000
  w.queue.push(raw({ cpus: [{ times: { user: 400, nice: 0, sys: 300, idle: 1300, irq: 0 } }] }));
  const v2 = await w.step();
  assert.equal(v2.cpu.pct, 50, 'ocupado 500 de 1000 (o ocioso passou de 800 a 1300)');
});

test('a CPU: ocupado / total entre duas leituras, e a média só vale depois de quase 2 min', async () => {
  const w = world();
  let user = 0;
  let idle = 0;
  const feed = (busy) => {
    user += busy;
    idle += 100 - busy;
    return raw({ cpus: [{ times: { user, nice: 0, sys: 0, idle, irq: 0 } }] });
  };
  w.queue.push(feed(0));
  await w.sample();
  w.queue.push(feed(50));
  let v = await w.step();
  assert.equal(v.cpu.pct, 50);
  assert.equal(v.cpu.avgPct, null, 'sem 2 min de leituras não há média');
  for (let i = 0; i < 24; i++) {
    w.queue.push(feed(95));
    v = await w.step();
  }
  assert.equal(v.cpu.pct, 95);
  assert.ok(v.cpu.avgPct >= 90, `a média de 2 min passou de 90 (${v.cpu.avgPct})`);
  assert.equal(v.cpu.level, 'warn');
  assert.match(v.headline, /CPU/);
  assert.equal(v.cpu.cores, 12, 'os núcleos vêm da leitura, não do que o os.cpus() teria');
});

test('o histórico: um ponto a cada 30 s, a última meia hora', async () => {
  const w = world();
  await w.sample();
  for (let i = 0; i < 400; i++) await w.step();
  const h = w.api.view.history;
  assert.equal(h.length, 60, 'guarda 60 pontos (30 min)');
  assert.ok(h.every((p, i) => i === 0 || p.at - h[i - 1].at >= 30_000));
  assert.equal(h.at(-1).mem, 50);
  assert.equal(h.at(-1).commit, 40);
});

test('os discos sem repetir: o G: e o J: do Google Drive mostram o espaço do C:', async () => {
  const w = world();
  w.queue.push(raw({ disks: [
    { name: 'C:', freeMB: 200 * 1024, totalMB: 500 * 1024 },
    { name: 'G:', freeMB: 200 * 1024 + 30, totalMB: 500 * 1024 },
    { name: 'J:', freeMB: 200 * 1024 - 20, totalMB: 500 * 1024 },
    { name: 'D:', freeMB: 900 * 1024, totalMB: 1000 * 1024 },
  ] }));
  const v = await w.sample();
  assert.deepEqual(v.disks.map((d) => d.name), ['C:', 'D:']);
});

test('no Linux vale o /proc/meminfo e no Mac o swap vem como o `sysctl vm.swapusage`', async () => {
  const w = world();
  const meminfo = 'MemTotal:       16384000 kB\nMemFree:          100000 kB\nMemAvailable:    8192000 kB\nSwapTotal:       2048000 kB\nSwapFree:        1024000 kB\n';
  w.queue.push(raw({ platform: 'linux', info: { total: 16384000, free: 8192000, swapTotal: 2048000, swapFree: 1024000 }, meminfo }));
  const lin = await w.sample();
  assert.equal(lin.mem.usedPct, 50);
  assert.equal(lin.commit, null, 'só o Windows tem o compromisso');
  assert.equal(lin.swap.totalMB, 2000);
  assert.equal(lin.swap.usedMB, 1000);
  w.queue.push(raw({
    platform: 'darwin',
    info: { total: 16 * GB, free: 2 * GB, swapTotal: 0, swapFree: 0, fileBacked: 3 * GB, purgeable: 1 * GB },
    swapusage: 'total = 2048.00M  used = 1024.00M  free = 1024.00M',
    disks: [{ name: '/', freeMB: 100 * 1024, totalMB: 500 * 1024 }],
  }));
  const mac = await w.step();
  assert.equal(mac.mem.availMB, 6144, 'livre + cache de arquivos + purgável: 2 + 3 + 1 GB');
  assert.deepEqual(mac.swap, { usedMB: 1024, totalMB: 2048 });
  assert.equal(mac.disks[0].name, '/');
});

test('uma leitura que falha não derruba nada: loga uma vez e o retrato anterior fica', async () => {
  const w = world();
  await w.sample();
  const before = w.api.view;
  w.deps.host.machine = async () => {
    throw new Error('o sistema recusou');
  };
  assert.equal(await w.step(), null);
  assert.equal(await w.step(), null);
  assert.equal(w.api.view, before);
  assert.equal(w.logs.filter((l) => /não medi/.test(l)).length, 1, 'avisa no log uma vez só');
});

test('sem o módulo da máquina no app, a parte fica quieta (e diz uma vez)', async () => {
  const w = world();
  w.deps.host.machine = undefined;
  assert.equal(await w.sample(), null);
  assert.equal(await w.sample(), null);
  assert.equal(w.logs.filter((l) => /não tem a medida/.test(l)).length, 1);
});

test('o retrato: snap.machine, snap.machinePrefs e snap.machineDetail (nulo até a 1ª leitura)', async () => {
  const w = world();
  await w.sample();
  const snap = { sessions: [] };
  w.listeners.get('snapshot')(snap);
  assert.equal(snap.machine, w.api.view);
  assert.deepEqual(snap.machinePrefs, { show: true, alerts: true });
  assert.equal(snap.machineDetail, null);
  assert.equal(w.ticks, 0, 'não pede tique extra do motor: o retrato já sai a cada 2 s');
  assert.equal(w.handlers.get('machine.view')(), w.api.view);
});

// ── os avisos ──────────────────────────────────────────────────────────────────────────────────
const tight = () => raw({ info: { total: 32 * GB, free: 1 * GB, swapTotal: 40 * GB, swapFree: 24 * GB } });

test('o aviso: crítico em duas leituras seguidas, uma vez por episódio (e só volta depois de normal)', async () => {
  const w = world();
  w.queue.push(tight());
  await w.sample();
  assert.equal(w.notes.length, 0, 'um pico de 5 s não avisa');
  w.queue.push(tight());
  await w.step();
  assert.equal(w.notes.length, 1);
  assert.match(w.notes[0].title, /^Terminus · Memória quase no fim/);
  assert.match(w.notes[0].body, /livres de 32,0 GB/);
  assert.equal(w.notes[0].level, 'error');
  assert.deepEqual(w.sounds, ['blocked']);
  for (let i = 0; i < 5; i++) {
    w.queue.push(tight());
    await w.step();
  }
  assert.equal(w.notes.length, 1, 'o mesmo episódio não avisa de novo');
  // voltou ao normal: o episódio acabou; outro crítico avisa de novo
  w.queue.push(raw());
  await w.step();
  w.queue.push(tight());
  await w.step();
  w.queue.push(tight());
  await w.step();
  assert.equal(w.notes.length, 2);
  assert.deepEqual(w.events.filter((e) => e[0] === 'machine.alert').map((e) => e[1].id), ['mem', 'mem']);
});

test('o compromisso a 95% e o disco com menos de 3 GB também avisam', async () => {
  const w = world();
  const bad = () => raw({ info: { total: 32 * GB, free: 16 * GB, swapTotal: 40 * GB, swapFree: 1 * GB }, disks: [{ name: 'C:', freeMB: 1024, totalMB: 500 * 1024 }] });
  w.queue.push(bad());
  await w.sample();
  w.queue.push(bad());
  await w.step();
  assert.deepEqual(w.events.filter((e) => e[0] === 'machine.alert').map((e) => e[1].id).sort(), ['commit', 'disk:C:']);
  assert.ok(w.notes.some((n) => /Compromisso de memória em 98%/.test(n.title)));
  assert.ok(w.notes.some((n) => /Disco C: quase cheio/.test(n.title)));
  assert.equal(w.api.view.worst, 'crit');
});

test('com o Terminus em Electron aberto, o app não avisa (é ele quem avisa); a tela mostra do mesmo jeito', async () => {
  const w = world({ snap: { sessions: [], electronAlive: true } });
  for (let i = 0; i < 3; i++) {
    w.queue.push(tight());
    await w.step();
  }
  assert.equal(w.notes.length, 0);
  assert.equal(w.events.filter((e) => e[0] === 'machine.alert').length, 1, 'mas o serviço sabe do episódio (o notch, o Maestro)');
  assert.equal(w.api.view.mem.level, 'crit');
});

test('em prova (`test: true`) o app avisa mesmo com o Electron aberto; sem o retrato ainda, não', async () => {
  const w = world({ snap: { sessions: [], electronAlive: true }, mode: { test: true } });
  w.queue.push(tight());
  await w.sample();
  w.queue.push(tight());
  await w.step();
  assert.equal(w.notes.length, 1);
  const none = world({ snap: null });
  none.queue.push(tight(), tight());
  await none.sample();
  await none.step();
  assert.equal(none.notes.length, 0, 'sem saber se o Electron está aberto, fica quieto');
});

test('"Avisar quando ficar crítico" (machineAlerts, da aba Ajustes) desligado: não sai aviso', async () => {
  const w = world({ look: { machineAlerts: false } });
  assert.equal(w.api.prefs.alerts, false);
  w.queue.push(tight(), tight());
  await w.sample();
  await w.step();
  assert.equal(w.notes.length, 0);
  assert.equal(w.events.filter((e) => e[0] === 'machine.alert').length, 1, 'o serviço sabe do episódio mesmo assim');
});

test('os avisos saem na língua da tela', () => {
  const view = { mem: { totalMB: 32768, availMB: 1024 }, commit: { pct: 97, usedMB: 39000, limitMB: 40960 }, disks: [{ name: 'C:', freeMB: 2048 }] };
  const { pt, en } = byLanguage;
  assert.equal(alertText('mem', view, pt).title, 'Memória quase no fim');
  assert.equal(alertText('mem', view, en).title, 'Memory almost out');
  assert.match(alertText('mem', view, en).body, /1\.0 GB free of 32\.0 GB/);
  assert.equal(alertText('commit', view, en).title, 'Memory commit at 97%');
  assert.equal(alertText('disk:C:', view, pt).title, 'Disco C: quase cheio');
  assert.equal(alertText('disk:Z:', view, pt), null);
});

// ── as preferências ────────────────────────────────────────────────────────────────────────────
test('as preferências são as da aba Ajustes (svc.look): o retrato as leva e a tela as muda por machine.prefs', async () => {
  const look = { machine: false, machineAlerts: true };
  const w = world({ look });
  assert.deepEqual(w.api.prefs, { show: false, alerts: true });
  const snap = { sessions: [] };
  w.listeners.get('snapshot')(snap);
  assert.deepEqual(snap.machinePrefs, { show: false, alerts: true });
  const r = await w.handlers.get('machine.prefs')({ alerts: false, show: 'sim', outra: 1 });
  assert.deepEqual(r, { show: false, alerts: false });
  assert.deepEqual(w.looked, [['machineAlerts', false]], 'só os booleanos, e pelo svc.look.set');
  look.machine = true; // mudou na aba Ajustes: vale na hora
  assert.equal(w.api.prefs.show, true);
});

test('sem a parte look (testes) as preferências ficam na memória, ligadas', async () => {
  const w = world();
  assert.deepEqual(w.api.prefs, { show: true, alerts: true });
  await w.handlers.get('machine.prefs')({ show: false });
  assert.deepEqual(w.api.prefs, { show: false, alerts: true });
});

// ── a linha de comando ─────────────────────────────────────────────────────────────────────────
test('a linha de comando: PowerShell no Windows (pid|comando) e `ps` no Mac e no Linux', () => {
  const win = cmdLineCommand('win32', [10, 20, 0, 'x']);
  assert.equal(win.cmd, 'powershell.exe');
  assert.deepEqual(win.args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command']);
  assert.match(win.args[3], /Win32_Process -Filter 'ProcessId=10 or ProcessId=20'/);
  assert.ok(!win.args[3].includes('"'), 'sem aspas duplas: a linha de comando do Windows não as perde');
  assert.deepEqual(cmdLineCommand('darwin', [5, 7]), { cmd: 'ps', args: ['-o', 'pid=,args=', '-p', '5,7'] });
  const m = parseCmdLines('win32', '10|node C:\\p\\next dev -p 3013\r\n20|\r\nlixo\r\n');
  assert.equal(m.get(10), 'node C:\\p\\next dev -p 3013');
  assert.equal(m.get(20), '');
  const u = parseCmdLines('linux', '  5 /usr/bin/node server.js\n 77 sleep 60\n');
  assert.equal(u.get(5), '/usr/bin/node server.js');
  assert.equal(u.get(77), 'sleep 60');
  assert.equal(parseCmdLines('win32', 'x|'.repeat(200).length ? `1|${'a'.repeat(500)}` : '').get(1).length, 220, 'cortada em 220, como o Electron');
});

// ── o que pesa e o fechar ──────────────────────────────────────────────────────────────────────
function withProcesses(w) {
  w.snap = { sessions: [{ id: 's1', name: 'api', pid: 100, state: 'busy' }, { id: 's2', name: 'web', pid: 200, state: 'idle' }], electronAlive: false };
  w.procs = [
    { pid: 100, ppid: 1, name: 'claude.exe', mb: 400, start: 1000 },
    { pid: 101, ppid: 100, name: 'node.exe', mb: 900, start: 1100 }, // o servidor de desenvolvimento
    { pid: 102, ppid: 100, name: 'node.exe', mb: 300, start: 1200 }, // o MCP da sessão: nunca
    { pid: 103, ppid: 101, name: 'node.exe', mb: 20, start: 1300 },
    { pid: 200, ppid: 1, name: 'claude.exe', mb: 350, start: 1000 },
    { pid: 201, ppid: 200, name: 'bash.exe', mb: 60, start: 1100 }, // um shell: nunca
    { pid: 500, ppid: 4, name: 'chrome.exe', mb: 700, start: 900 },
    { pid: 501, ppid: 500, name: 'chrome.exe', mb: 200, start: 950 },
  ];
  w.cmds = { 100: 'claude', 101: 'node C:\\app\\node_modules\\next\\dist\\bin\\next dev -p 3013', 102: 'node C:\\x\\mcp-server.cjs', 200: 'claude', 201: 'bash', 500: 'chrome', 501: 'chrome' };
}

test('"O que pesa": cada sessão com o que abriu, o MCP e o shell protegidos, só os de 50 MB pedem a linha de comando', async () => {
  const w = world();
  withProcesses(w);
  await w.sample();
  const d = await w.api.read();
  assert.equal(d.error, null);
  assert.deepEqual(d.sessions.map((s) => [s.name, s.mb]), [['api', 1620], ['web', 410]], 'a memória da sessão soma tudo o que ela abriu');
  const api = d.sessions[0];
  assert.deepEqual(api.heavy, [{ pid: 101, label: 'next dev :3013', mb: 900 }], 'o servidor sim; o MCP, não');
  assert.deepEqual(d.sessions[1].heavy, [], 'o shell não se propõe');
  assert.equal(d.apps[0].name, 'node', 'os programas, sem o .exe, do que mais pesa');
  assert.equal(d.apps[0].n, 3);
  // os de menos de 50 MB (103) não pediram a linha de comando
  assert.deepEqual(w.cmdCalls[0][0].sort((a, b) => a - b), [100, 101, 102, 200, 201, 500, 501]);
  assert.equal(w.cmdCalls[0][1], 'win32');
  // a segunda leitura não pergunta de novo o que já sabe
  await w.api.read();
  assert.equal(w.cmdCalls.length, 1, 'a linha de comando de quem já se leu fica guardada');
  const snap = { sessions: [] };
  w.listeners.get('snapshot')(snap);
  assert.equal(snap.machineDetail.sessions.length, 2);
});

test('o texto para o Maestro tem a memória, o disco, os programas e cada sessão com o que abriu', async () => {
  const w = world();
  withProcesses(w);
  await w.sample();
  const text = await w.api.report();
  assert.match(text, /^Memória: /);
  assert.match(text, /compromissada 16,0 GB de 40,0 GB/);
  assert.match(text, /- api \(trabalhando\): 1,6 GB no total — next dev :3013 pid 101 0,9 GB/);
  assert.match(text, /- web \(parada\)/);
  assert.deepEqual(await w.handlers.get('machine.report')(), { text });
});

test('fechar: só o que uma sessão abriu; lê de novo na hora; o serviço recusa o resto', async () => {
  const w = world();
  withProcesses(w);
  await w.sample();
  assert.deepEqual(await w.api.kill(102), { error: 'esse processo não está mais aberto por uma sessão' }, 'o MCP da sessão');
  assert.deepEqual(await w.api.kill(100), { error: 'esse processo não está mais aberto por uma sessão' }, 'a própria sessão');
  assert.deepEqual(await w.api.kill(500), { error: 'esse processo não está mais aberto por uma sessão' }, 'um programa de fora');
  assert.deepEqual(await w.api.kill('abc'), { error: 'pid inválido' });
  assert.deepEqual(w.kills, [], 'nada foi encerrado');
  assert.equal(w.api.killable(101).label, 'next dev :3013');
  const readsBefore = w.reads;
  w.killResult = { ok: true, killed: 2 };
  const r = await w.handlers.get('machine.kill')({ pid: 101 });
  assert.deepEqual(r, { ok: true, label: 'next dev :3013', mb: 900, session: 'api' });
  assert.deepEqual(w.kills, [101]);
  assert.ok(w.reads >= readsBefore + 2, 'lê antes (para conferir) e depois (para mostrar)');
});

test('fechar: o erro do sistema chega à tela, e o processo que sumiu entre o clique e a leitura não se encerra', async () => {
  const w = world();
  withProcesses(w);
  await w.sample();
  w.killResult = { error: 'o processo 101 não fechou' };
  assert.deepEqual(await w.api.kill(101), { error: 'o processo 101 não fechou' });
  w.deps.host.killTree = async () => {
    throw new Error('acesso negado');
  };
  assert.deepEqual(await w.api.kill(101), { error: 'acesso negado' });
  // o servidor já saiu: a leitura de agora não o traz
  w.procs = w.procs.filter((p) => p.pid !== 101);
  const before = w.kills.length;
  assert.equal((await w.api.kill(101)).error, 'esse processo não está mais aberto por uma sessão');
  assert.equal(w.kills.length, before);
});

test('uma leitura dos processos que falha vira o erro da tela, sem derrubar a amostra', async () => {
  const w = world();
  await w.sample();
  w.deps.host.topProcesses = async () => {
    throw new Error('sem permissão');
  };
  const d = await w.api.read();
  assert.equal(d.error, 'sem permissão');
  assert.deepEqual(d.sessions, []);
  const snap = { sessions: [] };
  w.listeners.get('snapshot')(snap);
  assert.equal(snap.machineDetail.error, 'sem permissão', 'a tela diz que não leu');
  assert.ok(w.api.view, 'a amostra segue');
});

test('uma leitura por vez: quem pede no meio dela espera a mesma', async () => {
  const w = world();
  withProcesses(w);
  await w.sample();
  const a = w.api.read();
  const b = w.api.read();
  assert.equal(a, b);
  await a;
  assert.equal(w.reads, 1);
});

test('a tela que olha pede a leitura: a cada 30 s por 75 s, e a primeira olhada depois de um tempo lê já', async () => {
  const w = world();
  withProcesses(w);
  await w.sample();
  const tick = w.tasks.find((t) => t.name === 'máquina: o que pesa').fn;
  await tick();
  assert.equal(w.reads, 0, 'ninguém olha: não lê');
  w.api.want();
  await tick();
  assert.equal(w.reads, 1, 'olhou: lê na próxima volta');
  w.now += 10_000;
  await tick();
  assert.equal(w.reads, 1, 'dentro dos 30 s não lê de novo');
  w.api.want();
  w.now += DETAIL_EVERY_MS;
  await tick();
  assert.equal(w.reads, 2, 'passados os 30 s, lê');
  w.now += WANT_MS + 1000; // a tela fechou há tempo
  await tick();
  assert.equal(w.reads, 2, 'ninguém olha mais: para de ler');
  w.api.want(); // voltou
  await tick();
  assert.equal(w.reads, 3, 'a primeira olhada depois de um tempo lê já, sem esperar os 30 s');
});

test('o pedido machine.detail: lê se não há leitura recente, ou quando se pede o "Ler agora"', async () => {
  const w = world();
  withProcesses(w);
  await w.sample();
  const ask = w.handlers.get('machine.detail');
  await ask({});
  assert.equal(w.reads, 1);
  await ask({});
  assert.equal(w.reads, 1, 'recente: devolve a que tem');
  await ask({ refresh: true });
  assert.equal(w.reads, 2);
});

test('o contrato do Maestro (G7): resources() lê agora e devolve { text, killable } no formato do Electron; killTree encerra', async () => {
  const w = world();
  withProcesses(w);
  await w.sample();
  const r = await w.api.resources();
  assert.match(r.text, /^Memória: /);
  assert.ok(r.killable instanceof Map);
  assert.deepEqual([...r.killable.keys()], [101]);
  assert.deepEqual(r.killable.get(101), { pid: 101, label: 'next dev :3013', mb: 900, sessionId: 's1', session: 'api' });
  assert.equal(r.sessions.length, 2);
  assert.ok(Array.isArray(r.apps));
  const reads = w.reads;
  await w.api.resources();
  assert.equal(w.reads, reads + 1, 'lê de novo a cada pedido (o Maestro guarda 60 s por conta dele)');
  assert.deepEqual(await w.api.killTree(101), { ok: true, killed: 1 });
  assert.deepEqual(w.kills, [101]);
  w.killResult = { error: 'o processo 101 não fechou' };
  assert.deepEqual(await w.api.killTree(101), { error: 'o processo 101 não fechou' });
  assert.deepEqual(await w.api.killTree('x'), { error: 'pid inválido' });
  // os processos não se leram: resources() lança (o Maestro diz "não consegui ler agora")
  w.deps.host.topProcesses = async () => {
    throw new Error('sem permissão');
  };
  await assert.rejects(() => w.api.resources(), /sem permissão/);
});
