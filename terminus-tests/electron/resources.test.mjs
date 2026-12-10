// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/resources.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { procLabel, summarizeResources } from '../../defaults/mods/terminus/lib/resources.js';

// a máquina do dono em 06/10 (números de verdade, os processos resumidos)
const PROCS = [
  { pid: 12120, ppid: 42604, name: 'claude.exe', mb: 704, cmd: 'claude.exe --resume f0514533' },
  { pid: 51608, ppid: 12120, name: 'bash.exe', mb: 8, cmd: 'bash' },
  { pid: 13204, ppid: 51608, name: 'node.exe', mb: 69, cmd: 'node npx-cli.js next dev -p 3013' },
  { pid: 7484, ppid: 13204, name: 'node.exe', mb: 61, cmd: '"node" next\\dist\\bin\\next dev -p 3013' },
  { pid: 45736, ppid: 7484, name: 'node.exe', mb: 1382, cmd: 'node zpay\\node_modules\\next\\dist\\server\\lib\\start-server.js' },
  { pid: 41356, ppid: 12120, name: 'cmd.exe', mb: 3, cmd: 'cmd /c run.cmd' },
  { pid: 15372, ppid: 41356, name: 'node.exe', mb: 17, cmd: 'node "C:\\Users\\ana\\AppData\\Local\\Terminus\\relay\\mcp-server.cjs"' },
  { pid: 7428, ppid: 51904, name: 'claude.exe', mb: 450, cmd: 'claude.exe --resume 37bac4cd' },
  { pid: 900, ppid: 1, name: 'chrome.exe', mb: 3000 },
  { pid: 901, ppid: 900, name: 'chrome.exe', mb: 3900 },
];
const SESSIONS = [
  { id: 'f0514533', name: 'zpay-v3-console-features', pid: 12120, state: 'busy' },
  { id: '37bac4cd', name: 'Z-OS', pid: 7428, state: 'idle' },
];

test('o nome curto de cada processo pela linha de comando', () => {
  assert.equal(procLabel(PROCS[2]), 'next dev :3013');
  assert.equal(procLabel(PROCS[4]), 'next dev');
  assert.equal(procLabel({ name: 'node.exe', cmd: 'node provar-promocao.mjs' }), 'node provar-promocao.mjs');
  assert.equal(procLabel({ pid: 3, name: '' }), 'processo 3');
});

test('cada sessão com o que ela abriu; o correio dela e a própria sessão não se encerram', () => {
  const r = summarizeResources({ mem: { totalMB: 20172, freeMB: 1843, commitMB: 31130, commitLimitMB: 32460 }, disks: [{ name: 'C:', freeMB: 410, totalMB: 242900 }], procs: PROCS, sessions: SESSIONS });
  const z = r.sessions.find((s) => s.id === 'f0514533');
  assert.equal(z.selfMb, 704);
  assert.equal(z.mb, 704 + 8 + 69 + 61 + 1382 + 3 + 17);
  assert.deepEqual(z.heavy.map((h) => h.pid), [45736, 13204, 7484]);
  // o servidor do correio (17 MB e "mcp-server.cjs") nunca entra; a própria sessão também não
  assert.equal(r.killable.has(15372), false);
  assert.equal(r.killable.has(12120), false);
  assert.equal(r.killable.get(45736).session, 'zpay-v3-console-features');
  assert.equal(r.sessions.find((s) => s.id === '37bac4cd').mb, 450);
  assert.equal(r.apps[0].name, 'chrome.exe');
  assert.match(r.text, /Memória: 1,8 GB livres de 19,7 GB · compromissada 30,4 GB de 31,7 GB/);
  assert.match(r.text, /Disco: C: 0,4 GB livres/);
  assert.match(r.text, /- zpay-v3-console-features \(trabalhando\): 2,2 GB no total — next dev pid 45736 1,3 GB/);
});

test('o número do pai reusado depois de uma queda não faz uma sessão "mãe" das outras (06/10)', () => {
  const procs = [
    // a sessão nova pegou o número do VS Code antigo, que morreu
    { pid: 8960, ppid: 100, name: 'claude.exe', mb: 700, start: 5000 },
    // o processo do VS Code que segura os terminais nasceu antes dela (filho do 8960 de antes)
    { pid: 53444, ppid: 8960, name: 'Code.exe', mb: 300, start: 1000 },
    { pid: 16744, ppid: 53444, name: 'powershell.exe', mb: 65, start: 4000 },
    { pid: 7140, ppid: 16744, name: 'claude.exe', mb: 760, start: 4100 },
    // um servidor de verdade da sessão 8960, nascido depois dela
    { pid: 3000, ppid: 8960, name: 'node.exe', mb: 900, start: 6000, cmd: 'node next dev -p 3000' },
    // o dwm com o pai reusado também não entra
    { pid: 1844, ppid: 8960, name: 'dwm.exe', mb: 175, start: 10 },
  ];
  const r = summarizeResources({ mem: { totalMB: 1, freeMB: 1 }, disks: [], procs, sessions: [{ id: 'b', name: 'Berger líder', pid: 8960 }] });
  assert.equal(r.sessions[0].mb, 700 + 900);
  assert.deepEqual([...r.killable.keys()], [3000]);
  // uma sessão nunca é encerrável, nem um shell, mesmo sendo filhos de verdade
  const r2 = summarizeResources({ mem: { totalMB: 1, freeMB: 1 }, disks: [], procs: [{ pid: 1, ppid: 0, name: 'claude.exe', mb: 500, start: 1 }, { pid: 2, ppid: 1, name: 'bash.exe', mb: 80, start: 2 }, { pid: 3, ppid: 2, name: 'claude.exe', mb: 600, start: 3 }], sessions: [{ id: 'x', name: 'x', pid: 1 }] });
  assert.equal(r2.killable.size, 0);
});
