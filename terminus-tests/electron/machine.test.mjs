// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/machine.test.mjs, c2601d8), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { alertItems, cpuPercent, machineAlerts, machineView, parseSwapusage, pushHistory, readMemory, uniqueDisks, MACHINE_HISTORY_KEEP } from '../../defaults/mods/terminus/lib/machine.js';

const KB = (gb) => gb * 1024 * 1024;

test('a memória no Windows: o "swap" do Electron é o compromisso (provado contra o CIM em 07/10)', () => {
  // os números de 07/10: 19,71 GB, 2,42 livres, compromisso 34,33 com 4,59 livres
  const m = readMemory({ total: KB(19.71), free: KB(2.42), swapTotal: KB(34.33), swapFree: KB(4.59) }, 'win32');
  assert.equal(Math.round(m.totalMB), Math.round(19.71 * 1024));
  assert.equal(Math.round(m.availMB), Math.round(2.42 * 1024));
  assert.equal(Math.round(m.commitLimitMB), Math.round(34.33 * 1024));
  assert.equal(Math.round(m.commitMB), Math.round((34.33 - 4.59) * 1024));
  assert.equal(m.swapTotalMB, null);
});

test('a memória no Mac soma o cache que se solta; no Linux vale o MemAvailable', () => {
  const mac = readMemory({ total: KB(16), free: KB(0.5), fileBacked: KB(3), purgeable: KB(0.5) }, 'darwin', { swapusage: 'total = 2048.00M  used = 1155.25M  free = 892.75M  (encrypted)' });
  assert.equal(Math.round(mac.availMB), 4 * 1024);
  assert.equal(Math.round(mac.swapTotalMB), 2048);
  assert.equal(Math.round(mac.swapUsedMB), 1155);
  const meminfo = 'MemTotal:       16303428 kB\nMemFree:          512000 kB\nMemAvailable:    6291456 kB\nSwapTotal:       2097148 kB\nSwapFree:        1048574 kB\n';
  const lin = readMemory({ total: 1, free: 1 }, 'linux', { meminfo });
  assert.equal(Math.round(lin.availMB), 6144);
  assert.equal(Math.round(lin.swapUsedMB), 1024);
  assert.equal(lin.commitMB, null);
  assert.equal(readMemory(null, 'win32'), null);
  assert.deepEqual(parseSwapusage('total = 1.00G  used = 512.00M  free = 512.00M'), { totalMB: 1024, usedMB: 512 });
  assert.equal(parseSwapusage(''), null);
});

test('a CPU entre duas leituras', () => {
  const t = (user, idle) => ({ times: { user, nice: 0, sys: 0, irq: 0, idle } });
  assert.equal(cpuPercent([t(100, 100), t(100, 100)], [t(150, 150), t(200, 100)]), 75);
  assert.equal(cpuPercent([t(1, 1)], [t(1, 1)]), null);
  assert.equal(cpuPercent(null, [t(1, 1)]), null);
});

test('o retrato: os níveis e a manchete com o pior primeiro (a máquina do dono em 07/10)', () => {
  const mem = readMemory({ total: KB(19.71), free: KB(2.42), swapTotal: KB(34.33), swapFree: KB(4.59) }, 'win32');
  const v = machineView({ mem, disks: [{ name: 'C:', freeMB: 2.74 * 1024, totalMB: 237 * 1024 }, { name: 'D:', freeMB: 400 * 1024, totalMB: 900 * 1024 }], cpu: 57, cpuAvg: 40, cores: 8, at: 1 });
  assert.equal(v.mem.level, 'ok'); // 12% livre
  assert.equal(v.commit.pct, 87);
  assert.equal(v.commit.level, 'ok');
  assert.equal(v.disks[0].level, 'crit');
  assert.equal(v.disks[1].level, 'ok');
  assert.equal(v.cpu.level, 'ok');
  assert.equal(v.worst, 'crit');
  assert.equal(v.headline, 'disco C: com 2,7 GB livres');
  // a queda de 06/10: compromisso 30,4 de 31,7 GB e o disco com 0,4 GB
  const fall = machineView({ mem: { totalMB: 20172, availMB: 1843, commitMB: 31130, commitLimitMB: 32460 }, disks: [{ name: 'C:', freeMB: 410, totalMB: 242900 }], cpu: 95, cpuAvg: 93, at: 1 });
  assert.equal(fall.commit.level, 'crit');
  assert.equal(fall.mem.level, 'warn');
  assert.equal(fall.cpu.level, 'warn');
  assert.match(fall.headline, /^compromisso em 96% · disco C: com 0,4 GB livres · memória com 1,8 GB livres · CPU em 93% há 2 min$/);
  // sem leitura nenhuma: nada inventado
  const none = machineView({ mem: null, disks: [], cpu: null, at: 1 });
  assert.equal(none.mem, null);
  assert.equal(none.worst, 'ok');
  assert.equal(none.headline, null);
});

test('os discos repetidos saem: o Google Drive (G:, J:) mostra o espaço do C: (a máquina do dono em 07/10)', () => {
  const C = { name: 'C:', freeMB: 2.73 * 1024, totalMB: 237.2 * 1024 };
  const G = { name: 'G:', freeMB: 2.59 * 1024, totalMB: 237.2 * 1024 };
  const J = { name: 'J:', freeMB: 2.59 * 1024, totalMB: 237.2 * 1024 };
  const D = { name: 'D:', freeMB: 400 * 1024, totalMB: 931 * 1024 };
  assert.deepEqual(uniqueDisks([C, G, J, D]).map((d) => d.name), ['C:', 'D:']);
  const v = machineView({ mem: null, disks: [C, G, J], cpu: null, at: 1 });
  assert.deepEqual(v.disks.map((d) => d.name), ['C:']);
  assert.equal(v.headline, 'disco C: com 2,7 GB livres');
});

test('o histórico: um ponto a cada 30 s, a última meia hora', () => {
  let h = [];
  for (let i = 0; i < 200; i++) h = pushHistory(h, { mem: i, commit: null, cpu: 1 }, i * 10_000);
  // 200 leituras a cada 10 s: um ponto a cada 30 s, só os últimos 60
  assert.equal(h.length, MACHINE_HISTORY_KEEP);
  assert.equal(h[1].at - h[0].at, 30_000);
  assert.equal(h[h.length - 1].mem, 198);
});

test('os avisos: um por episódio, só com duas leituras críticas seguidas, e o vaivém em volta do limite não repete', () => {
  const view = (freeGB) => machineView({ mem: null, disks: [{ name: 'C:', freeMB: freeGB * 1024, totalMB: 237 * 1024 }], cpu: null, at: 1 });
  let mem = {};
  const step = (freeGB) => {
    const r = machineAlerts(mem, alertItems(view(freeGB)));
    mem = r.next;
    return r.alerts.map((a) => a.title);
  };
  assert.deepEqual(step(2.5), []); // a primeira leitura crítica não avisa (pode ser um pico)
  assert.deepEqual(step(2.5), ['Disco C: quase cheio']);
  assert.deepEqual(step(2.4), []); // o mesmo episódio
  assert.deepEqual(step(5), []); // voltou só à atenção: o episódio continua
  assert.deepEqual(step(2.9), []);
  assert.deepEqual(step(2.9), []);
  assert.deepEqual(step(40), []); // normal: o episódio acaba
  assert.deepEqual(step(2), []);
  assert.deepEqual(step(2), ['Disco C: quase cheio']); // um episódio novo avisa de novo
});
