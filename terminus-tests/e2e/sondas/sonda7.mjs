// Sonda X0-7: `writeTextFile` funciona fora da casa do app e com 3 MB?
// Precisa do mod `sonda` (ação `write`, `read`, `stale`) com uma cópia à vista. A cópia grava; o script confere no disco.
// Variável SONDA7_FORA: uma pasta fora da prova e fora da casa do app (padrão: a pasta temporária do sistema).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { doCmd, readLog, clearLog, waitFor, out, sleep, PROVA } from './comum.mjs';

const fora = (process.env.SONDA7_FORA || path.join(os.tmpdir(), 'sonda7-fora')).replace(/\\/g, '/');
const dentro = `${PROVA}/sonda7-dentro`;
fs.rmSync(fora, { recursive: true, force: true });
fs.rmSync(dentro, { recursive: true, force: true });
fs.rmSync('C:/sonda-x0-fora', { recursive: true, force: true });
fs.mkdirSync(fora, { recursive: true }); // a pasta existe
const res = [];

async function act(o) {
  const before = readLog().filter((x) => x.ev === 'act').length;
  await doCmd('sonda.op ' + JSON.stringify({ ...o, only: 'panel' }));
  const l = await waitFor(() => { const a = readLog().filter((x) => x.ev === 'act'); return a.length > before ? a : null; }, 20_000, 300);
  return l ? l[l.length - 1] : { timeout: true };
}
const disk = (p) => { try { return fs.statSync(p).size; } catch { return null; } };

clearLog();
const MB = 1024 * 1024;
const casos = [
  ['pequeno, fora da casa do app (pasta existe)', `${fora}/pequeno.txt`, { chars: 100 }],
  ['pequeno, fora, pasta que NÃO existe', `${fora}/nova/sub/pequeno.txt`, { chars: 100 }],
  ['pequeno, dentro da prova mas fora da casa do app', `${dentro}/pequeno.txt`, { chars: 100 }],
  ['pequeno, FORA da pasta pessoal (C:/sonda-x0-fora)', 'C:/sonda-x0-fora/pequeno.txt', { chars: 100 }],
  ['exatamente 1 MiB (1048576 bytes)', `${fora}/1mib.txt`, { chars: MB }],
  ['1 MiB + 1 byte', `${fora}/1mib-mais1.txt`, { chars: MB + 1 }],
  ['3 MB ASCII', `${fora}/3mb.txt`, { chars: 3 * MB }],
  ['3 MB em bytes com acentos (ç = 2 bytes)', `${fora}/3mb-acentos.txt`, { chars: 1.5 * MB, char: 'ç' }],
  ['10 MB ASCII', `${fora}/10mb.txt`, { chars: 10 * MB }],
];
for (const [label, p, o] of casos) {
  const a = await act({ k: 'write', path: p, ...o });
  res.push({ label, path: p, mod: a, noDisco: disk(p) });
}
// ler de volta o de 3 MB com readTextFile (o limite é 1 MiB)
// um arquivo de 3 MB feito por fora (o node), para ler e regravar com as funções do mod
fs.writeFileSync(`${fora}/3mb-feito-por-fora.txt`, 'a'.repeat(3 * MB));
res.push({ label: 'readTextFile de um arquivo de 3 MB feito por fora', mod: await act({ k: 'read', path: `${fora}/3mb-feito-por-fora.txt` }) });
res.push({ label: 'regravar o de 3 MB (o expected vem do readTextFile)', mod: await act({ k: 'write', path: `${fora}/3mb-feito-por-fora.txt`, chars: 5 }), noDisco: disk(`${fora}/3mb-feito-por-fora.txt`) });
// o caminho de leitura que o desenho já usa para arquivos grandes: readTail (módulo `terminus`), até 32 MiB, só sob a pasta pessoal
res.push({ label: 'readTail 16 MB do arquivo de 3 MB feito por fora', mod: await act({ k: 'tail', path: `${fora}/3mb-feito-por-fora.txt`, bytes: 16 * MB }) });
// gravação condicionada: expected errado é recusado
res.push({ label: 'expected errado em arquivo pequeno', mod: await act({ k: 'stale', path: `${fora}/pequeno.txt` }), conteudoIntacto: fs.readFileSync(`${fora}/pequeno.txt`, 'utf8').length });
// leitura do fim pelo módulo `terminus`, se existir: fora desta sonda
out(res);
fs.rmSync(fora, { recursive: true, force: true });
fs.rmSync(dentro, { recursive: true, force: true });
fs.rmSync('C:/sonda-x0-fora', { recursive: true, force: true });
