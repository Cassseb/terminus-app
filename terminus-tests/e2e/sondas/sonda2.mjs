// Sonda X0-2: o ajudante Win32 do Electron (`terminus-win.exe screen <pid>` e `type <pid>`) alcança um terminal aberto
// pelo `tm` do núcleo da prova? Abre um `cmd` e um PowerShell pelo `tm run` da prova, lê a tela, digita e lê de novo;
// depois um processo NETO (um node dentro do cmd), que é o caso do `claude` aberto por um shell.
// O ajudante é SÓ lido e usado contra pids desta prova. Variável: TERMINUS_WIN (o caminho do ajudante).
import { tm, run, out, sleep } from './comum.mjs';

const WIN = process.env.TERMINUS_WIN || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/znotch/bin/terminus-win.exe';
const res = [];
const pidOf = async (t) => JSON.parse((await tm(['get', t, '--json'])).stdout);
const helper = async (args, input) => {
  const r = await run(WIN, args, { input, env: { ...process.env } });
  try { return JSON.parse(r.stdout.trim().split(/\r?\n/).pop()); } catch { return { raw: r.stdout.slice(0, 200), stderr: r.stderr.slice(0, 200) }; }
};
const nonEmpty = (s) => (s.lines ?? []).filter((l) => l.trim());

async function sobre(nome, argv, comando, esperado) {
  const o = await tm(['run', '--json', '--bg', '--keep', '--no-parent', '--name', nome, '--', ...argv]);
  const addr = JSON.parse(o.stdout).address;
  await sleep(2500);
  const rec = await pidOf(addr);
  const antes = await helper(['screen', String(rec.pid)]);
  const typed = await helper(['type', String(rec.pid)], `text:${comando}\nkey:enter\n`);
  await sleep(1500);
  const depois = await helper(['screen', String(rec.pid)]);
  const viaTm = (await tm(['read', addr])).stdout;
  res.push({
    terminal: addr, argv: argv.join(' '), pid: rec.pid, foregroundPid: rec.foreground?.pid,
    screenAntes: antes.error ?? `${nonEmpty(antes).length} linhas`, type: typed,
    screenDepois: depois.error ?? nonEmpty(depois).slice(-3),
    tmReadViuOTexto: viaTm.includes(esperado), ajudanteViuOTexto: nonEmpty(depois).some((l) => l.includes(esperado)),
  });
  return { addr, rec };
}

const cmd = await sobre('x0cmd2', ['cmd.exe'], 'echo SONDA2-OK-aç', 'SONDA2-OK-aç');
await sobre('x0ps', ['powershell.exe', '-NoLogo', '-NoExit'], "Write-Output ('SONDA2-' + 'PS-OK')", 'SONDA2-PS-OK');

// o neto: um node (o `claude` é o mesmo caso: filho do shell) dentro do cmd
await helper(['type', String(cmd.rec.pid)], 'text:node -e "setInterval(()=>{},1000)"\nkey:enter\n');
await sleep(2500);
const rec2 = await pidOf(cmd.addr);
const neto = rec2.foreground?.pid;
const pidNeto = neto && neto !== rec2.pid ? neto : null;
if (pidNeto) {
  const s = await helper(['screen', String(pidNeto)]);
  const t = await helper(['type', String(pidNeto)], 'key:ctrl-s\n');
  res.push({ label: 'pid do neto (o processo em primeiro plano do terminal, node)', foregroundPid: pidNeto, screen: s.error ?? `${nonEmpty(s).length} linhas`, typeCtrlS: t });
} else res.push({ label: 'neto', semNeto: true, foreground: rec2.foreground });
await tm(['kill', 'x0cmd2']); await tm(['kill', 'x0ps']);
out(res);
