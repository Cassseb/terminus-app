// A prova do R1 no Windows, isolada (fora da CI: precisa do pacote do app e do núcleo nesta máquina).
//
//   node prova-r1.mjs monta    a pasta da prova: home (settings/shared da prova-x0), o mod r1prova, log, dados,
//                              trabalho e uma cópia do mcp-server.cjs do Electron (só lido) em mcp/
//   node prova-r1.mjs abre     o app da prova (HERDR_APP_HOME e HC_SESSION próprios, sem as variáveis CLAUDE*),
//                              e a aba do mod de teste
//   node prova-r1.mjs prova    as conferências; imprime um JSON com cada uma e se passou
//   node prova-r1.mjs fecha    fecha a janela e o núcleo da prova, e confere que nada sobrou
//
// O canal é só o da prova (\\.\pipe\terminus-relay-prova-r1). O do Electron (terminus-relay-<usuário>) nunca é
// aberto: só se confere, pela lista de pipes (sem conectar), que ele está lá antes e depois.
// Variáveis: PROVA (padrão ~/terminus-herdr/prova-r1), TERMINUS_EXE (padrão <prova>/app/terminus/terminus.exe),
// TM (padrão ~/terminus-herdr/prova3/core/tm.exe), ELECTRON_RELAY_SERVER (o mcp-server.cjs do Electron).
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const PROVA = (process.env.PROVA || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova-r1').replace(/\\/g, '/');
const EXE = process.env.TERMINUS_EXE || `${PROVA}/app/terminus/terminus.exe`;
const TM = process.env.TM || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova3/core/tm.exe';
const RELAY_SERVER = process.env.ELECTRON_RELAY_SERVER || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/znotch/src/relay/mcp-server.cjs';
const SESSION = 'prova-r1';
const CANAL = '\\\\.\\pipe\\terminus-relay-prova-r1';
const OCUPADO = '\\\\.\\pipe\\terminus-relay-prova-r1-ocupado';
const NINGUEM = '\\\\.\\pipe\\terminus-relay-prova-r1-ninguem';
// só para conferir que existe e que nunca é usado
const ELECTRON = `\\\\.\\pipe\\terminus-relay-${(os.userInfo().username || 'u').replace(/[^\w.-]/g, '_')}`;
const LOG = `${PROVA}/log/r1.log`;
const win = (p) => p.replace(/\//g, '\\');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o, null, 2));

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^claude/i.test(k)) delete env[k]; // CLAUDECODE, CLAUDE_CODE_*, CLAUDE_PID, CLAUDE_EFFORT…
  env.HERDR_APP_HOME = win(`${PROVA}/home`);
  env.HC_SESSION = SESSION;
  return { ...env, ...extra };
}

function run(file, args, { env = cleanEnv(), timeout = 60_000 } = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { env, timeout, windowsHide: true, maxBuffer: 32 << 20 }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) }));
  });
}
const terminus = (args) => run(EXE, args);
const tm = (args) => run(TM, args);

function readLog() {
  try {
    return fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

async function waitFor(fn, ms = 15_000, step = 150) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(step);
  }
}

let seq = 0;
/** Um comando ao mod de teste; volta a linha do log com o resultado. */
async function op(o, ms = 30_000) {
  const id = `${Date.now()}-${++seq}`;
  const r = await terminus(['do', `r1prova.op ${JSON.stringify({ ...o, id })}`]);
  if (r.code) return { error: `terminus do: ${r.code} ${r.stderr || r.stdout}` };
  return (await waitFor(() => readLog().find((x) => x.ev === 'act' && x.id === id), ms)) ?? { error: 'sem resposta no log' };
}

/** Um cliente como o mcp-server.cjs: uma linha de ida, uma de volta (ou o que aconteceu). */
function ask(address, payload, ms = 30_000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let buf = '';
    let done = false;
    const end = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      c.destroy();
      resolve({ ...r, ms: Date.now() - t0 });
    };
    const c = net.connect(address, () => c.write(payload));
    const timer = setTimeout(() => end({ timeout: true }), ms);
    c.setEncoding('utf8');
    c.on('data', (d) => {
      buf += d;
      const i = buf.indexOf('\n');
      if (i >= 0) end({ line: buf.slice(0, i) });
    });
    c.on('error', (e) => end({ error: e.code || e.message }));
    c.on('close', () => end({ closed: true, line: buf || null }));
  });
}

/** Os pipes que existem agora (listar não conecta em nenhum). */
const pipes = () => fs.readdirSync('\\\\.\\pipe\\');

/** Os processos do app e do núcleo, com o caminho e a linha de comando. */
async function processes() {
  const r = await run('powershell.exe', ['-NoProfile', '-Command',
    "Get-CimInstance Win32_Process -Filter \"Name='terminus.exe' or Name='terminus-core.exe' or Name='tm.exe'\" | Select-Object ProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress"]);
  try {
    const v = JSON.parse(r.stdout || '[]');
    return Array.isArray(v) ? v : [v];
  } catch {
    return [];
  }
}

async function monta() {
  for (const d of ['home/mods/r1prova', 'log', 'dados', 'trabalho', 'mcp', 'antes']) fs.mkdirSync(path.join(PROVA, d), { recursive: true });
  for (const f of ['settings.json', 'shared.json']) {
    const dst = path.join(PROVA, 'home', f);
    if (!fs.existsSync(dst)) fs.copyFileSync(path.join(PROVA, '..', 'prova-x0', 'home', f), dst);
  }
  fs.writeFileSync(path.join(PROVA, 'home/mods/r1prova/mod.json'), '{"place":"none"}\n');
  const mod = fs.readFileSync(path.join(aqui, 'mod-r1.mjs'), 'utf8').replaceAll('__PROVA__', PROVA).replaceAll('__CANAL__', CANAL.replace(/\\/g, '\\\\'));
  fs.writeFileSync(path.join(PROVA, 'home/mods/r1prova/main.js'), mod);
  fs.copyFileSync(RELAY_SERVER, path.join(PROVA, 'mcp/mcp-server.cjs'));
  fs.writeFileSync(LOG, '');
  out({ montada: PROVA });
}

async function abre() {
  const antes = { processos: await processes(), electronPipe: pipes().includes(path.basename(ELECTRON)) };
  fs.writeFileSync(path.join(PROVA, 'antes/abre.json'), JSON.stringify(antes, null, 2));
  // TERMINUS_R1_TIRAR: uma variável que o app tem, para o runWithInput tirar
  const child = spawn(EXE, [], { env: cleanEnv({ TERMINUS_R1_TIRAR: 'sim' }), detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  const ls = await waitFor(async () => ((await terminus(['ls'])).code === 0 ? true : null), 30_000, 500);
  if (!ls) return out({ abriu: false, pid: child.pid });
  await sleep(1500);
  // a casa nova não tem espaço: um, com o shell na pasta de trabalho (o `fecha` encerra o terminal dele)
  await terminus(['do', 'space.new', JSON.stringify({ name: 'prova-r1', folder: win(`${PROVA}/trabalho`) })]);
  await sleep(1500);
  const tab = await terminus(['do', 'tab.new', JSON.stringify({ name: 'r1', mod: 'r1prova', focus: true })]);
  const init = await waitFor(() => readLog().find((x) => x.ev === 'open'), 20_000);
  out({ abriu: true, pid: child.pid, tab: tab.stdout.trim() || tab.stderr.trim(), open: init, electronPipeAntes: antes.electronPipe });
}

async function prova() {
  const checks = [];
  const check = (name, ok, info) => checks.push({ name, ok: !!ok, info });
  const electronAntes = pipes().includes(path.basename(ELECTRON));

  // quem roda: o mesmo nome do canal do Electron, pela conta dele, sem abrir o canal
  const me = await op({ k: 'whoami' });
  check('whoami: o usuário e o endereço do Electron pela mesma conta', me.v?.user === os.userInfo().username && me.v?.relay === ELECTRON && me.v?.uid === null, me.v);

  // o canal aberto pelo mod
  const opened = readLog().find((x) => x.ev === 'open');
  check('relayOpen no canal da prova', opened?.r?.ok === true && opened.address === CANAL, opened);

  // ida e volta direta, como o mcp-server.cjs
  const who = { claudeSession: null, ppid: process.ppid, pid: process.pid, cwd: process.cwd() };
  const eco = await ask(CANAL, `${JSON.stringify({ v: 1, op: 'r1_eco', args: { x: 1, acento: 'ação' }, who })}\n`);
  let v = null;
  try { v = JSON.parse(eco.line); } catch {}
  const node = v?.tree?.[String(process.pid)];
  check('ida e volta: a resposta do mod chega à conexão', v?.ok === true && v.op === 'r1_eco' && v.args?.acento === 'ação', { ms: eco.ms, reply: eco.line?.slice(0, 300) });
  check('o pid de quem conectou, dito pelo sistema', v?.pid === process.pid, { pid: v?.pid, eu: process.pid });
  check('processTree de quem conectou: o pai e o node.exe', node?.alive === true && node.ppid === process.ppid && /node\.exe$/i.test(node.exe ?? '') && /^\d+$/.test(node.start ?? ''), node);

  // o cliente de verdade: uma cópia do mcp-server.cjs do Electron, com TERMINUS_RELAY = o canal da prova
  const mcp = spawn(process.execPath, [win(`${PROVA}/mcp/mcp-server.cjs`)], { env: { ...cleanEnv(), TERMINUS_RELAY: CANAL }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let mcpOut = '';
  mcp.stdout.setEncoding('utf8');
  mcp.stdout.on('data', (d) => (mcpOut += d));
  mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'terminus_peers', arguments: {} } })}\n`);
  const mcpLine = await waitFor(() => mcpOut.includes('\n') && mcpOut.split('\n')[0], 20_000);
  mcp.stdin.end();
  let mv = null;
  try { mv = JSON.parse(mcpLine); } catch {}
  const pedido = readLog().filter((x) => x.ev === 'pedido' && x.op === 'terminus_peers').at(-1);
  check('o mcp-server.cjs do Electron fala com o canal (terminus_peers)', mv?.result?.content?.[0]?.text === 'R1 respondeu a terminus_peers' && mv.result.isError === false, mv);
  check('o pedido do mcp-server veio com o pid dele (o filho deste script)', pedido?.pid === mcp.pid, { pedido: pedido?.pid, mcp: mcp.pid });

  // JSON ilegível: o erro volta sem chegar ao mod
  const ruim = await ask(CANAL, 'isto não é json\n');
  check('linha ilegível: {"error":"pedido ilegível"}', ruim.line === '{"error":"pedido ilegível"}', ruim);

  // linha grande demais: fecha sem resposta, como o Electron
  const grande = await ask(CANAL, `${'x'.repeat(70 * 1024)}\n`);
  check('linha de 70 KB: a conexão fecha sem resposta', !grande.line && (grande.closed || grande.error), grande);
  const quase = await ask(CANAL, `${JSON.stringify({ op: 'r1_grande', args: { pad: 'y'.repeat(60 * 1024) } })}\n`);
  let qv = null;
  try { qv = JSON.parse(quase.line); } catch {}
  check('linha de 60 KB passa', qv?.ok === true && qv.len > 60 * 1024, { len: qv?.len, ms: quase.ms });

  // sem resposta do mod: o erro do prazo em 15 s
  const mudo = await ask(CANAL, `${JSON.stringify({ op: 'r1_silencio' })}\n`, 30_000);
  check('sem resposta: {"error":"o Terminus não respondeu a tempo"} em ~15 s', mudo.line === '{"error":"o Terminus não respondeu a tempo"}' && mudo.ms >= 14_500 && mudo.ms < 20_000, mudo);

  // ocupado: um servidor do Node (como o do Electron) num nome; o app recebe busy e não o toma
  const node2 = net.createServer((c) => c.end('{"de":"node"}\n'));
  await new Promise((r) => node2.listen(OCUPADO, r));
  const fechou = await op({ k: 'close' });
  const ocupado = await op({ k: 'open', address: OCUPADO });
  const doNode = await ask(OCUPADO, '{}\n');
  const reaberto = await op({ k: 'open' });
  const deNovo = await op({ k: 'open' });
  node2.close();
  check('o nome de um servidor do Node: busy, e ele continua dele', fechou.v === null && ocupado.v?.busy === true && doNode.line === '{"de":"node"}', { ocupado: ocupado.v, doNode: doNode.line });
  check('reaberto no canal da prova (e de novo: ok)', reaberto.v?.ok === true && deNovo.v?.ok === true, { reaberto: reaberto.v, deNovo: deNovo.v });
  // e o Node não toma o nosso
  const tomar = await new Promise((r) => {
    const s = net.createServer();
    s.on('error', (e) => r(e.code));
    s.listen(CANAL, () => (s.close(), r('ouviu')));
  });
  check('o Node não toma o canal do app (EADDRINUSE)', tomar === 'EADDRINUSE', tomar);
  const eco2 = await ask(CANAL, `${JSON.stringify({ op: 'r1_eco2' })}\n`);
  check('o canal reaberto responde', /R1 respondeu a r1_eco2/.test(eco2.line ?? ''), eco2.line?.slice(0, 120));

  // relayProbe
  const sim = await op({ k: 'probe' });
  const nao = await op({ k: 'probe', address: NINGUEM });
  check('relayProbe: o canal da prova atende; um nome sem ninguém, não', sim.v === true && nao.v === false, { sim: sim.v, nao: nao.v });

  // processList
  const lista = await op({ k: 'list', pids: [process.pid] });
  const eu = lista.v?.[0];
  check('processList: este node, com o pai e o caminho', lista.count > 30 && eu?.ppid === process.ppid && /node\.exe$/i.test(eu?.exe ?? ''), { count: lista.count, eu });

  // runWithInput: a entrada, uma variável posta e as do app tiradas por prefixo
  const cmd = `${process.env.SystemRoot}\\System32\\cmd.exe`;
  const com = await op({ k: 'run', cmd, args: ['/d', '/c', 'set TERMINUS_R1 & sort'], o: { input: 'zeta\nalfa\n', env: { TERMINUS_R1_POSTO: 'ok' } } });
  const sem = await op({ k: 'run', cmd, args: ['/d', '/c', 'set TERMINUS_R1 & sort'], o: { input: 'zeta\nalfa\n', env: { TERMINUS_R1_POSTO: 'ok' }, unset: ['TERMINUS_R1_*'] } });
  const so = (r) => (r.v?.stdout ?? '').replace(/\r\n/g, '\n');
  check('runWithInput: a entrada volta (sort) e a variável posta chega', /alfa\nzeta/.test(so(com)) && /TERMINUS_R1_POSTO=ok/.test(so(com)) && /TERMINUS_R1_TIRAR=sim/.test(so(com)), so(com));
  check('runWithInput: unset TERMINUS_R1_* tira a do app e deixa a posta', /alfa\nzeta/.test(so(sem)) && /TERMINUS_R1_POSTO=ok/.test(so(sem)) && !/TERMINUS_R1_TIRAR/.test(so(sem)), so(sem));
  const prazo = await op({ k: 'run', cmd, args: ['/d', '/c', 'ping -n 20 127.0.0.1 >nul'], o: { timeout: 800 } });
  check('runWithInput: o prazo para o programa', /foi parado/.test(prazo.error ?? ''), prazo.error);

  // coreCall: o núcleo da prova, e o terminal.run com env (o que a linha de comando não tem)
  const status = await op({ k: 'core', method: 'server.status', params: {} });
  check('coreCall server.status', status.v && typeof status.v === 'object' && !status.error, status.v ?? status.error);
  const corrido = await op({ k: 'core', method: 'terminal.run', params: { argv: ['cmd.exe', '/d', '/c', 'echo R1=%TERMINUS_R1_ENV% & ping -n 6 127.0.0.1 >nul'], cwd: win(`${PROVA}/trabalho`), env: { TERMINUS_R1_ENV: 'chegou' }, keep: true, labels: {} } });
  const addr = corrido.v?.address;
  await sleep(1500);
  const lido = addr ? await op({ k: 'core', method: 'terminal.read', params: { terminal: addr } }) : null;
  const tela = JSON.stringify(lido?.v ?? '');
  check('coreCall terminal.run com env: o terminal vê a variável', !!addr && /R1=chegou/.test(tela), { addr, tela: tela.slice(0, 200) });
  if (addr) {
    await op({ k: 'core', method: 'terminal.kill', params: { terminal: addr } });
    await sleep(500);
    await op({ k: 'core', method: 'terminal.rm', params: { terminal: addr } });
  }
  const errado = await op({ k: 'core', method: 'nao.existe', params: {} });
  check('coreCall de um método que não existe: o erro do núcleo vira exceção', !!errado.error && !errado.v, errado.error);

  // writeFileIf de 3 MB, como o relay.json do Electron, e o readRange dele
  const alvo = win(`${PROVA}/dados/sub/relay.json`);
  fs.rmSync(path.dirname(alvo), { recursive: true, force: true });
  const criar = await op({ k: 'write', path: alvo, chars: 3 << 20, expected: null });
  const deNovoNull = await op({ k: 'write', path: alvo, chars: 10, expected: null });
  const condicao = { size: criar.v?.size, mtime: criar.v?.mtime };
  const trocar = await op({ k: 'write', path: alvo, chars: (3 << 20) + 1, char: 'y', expected: condicao });
  const velha = await op({ k: 'write', path: alvo, chars: 5, expected: condicao });
  const disco = fs.readFileSync(alvo);
  const hash = crypto.createHash('sha256').update(disco).digest('hex');
  const porHash = await op({ k: 'write', path: alvo, chars: 7, char: 'z', expected: { sha256: hash } });
  check('writeFileIf: cria 3 MB (com as pastas que faltam)', criar.v?.ok === true && criar.v.size === 3 << 20, criar.v ?? criar.error);
  check('writeFileIf: null com o arquivo lá = stale', deNovoNull.v?.stale === true, deNovoNull.v);
  check('writeFileIf: {size, mtime} certos grava; velhos = stale', trocar.v?.ok === true && velha.v?.stale === true && disco.length === (3 << 20) + 1 && trocar.v.sha256 === hash, { trocar: trocar.v, velha: velha.v });
  check('writeFileIf: {sha256} certo grava', porHash.v?.ok === true && fs.readFileSync(alvo, 'utf8') === 'zzzzzzz', porHash.v);
  check('writeFileIf: nenhum temporário sobrou', fs.readdirSync(path.dirname(alvo)).length === 1, fs.readdirSync(path.dirname(alvo)));
  fs.writeFileSync(alvo, 'linha 1\nlinha 2\nmeia');
  const trecho = await op({ k: 'range', path: alvo, offset: 0, bytes: 1 << 20 });
  check('readRange: corta na última quebra de linha', trecho.v?.next === 16 && trecho.v.size === 20 && trecho.v.chars === 16, trecho.v);
  const fora = await op({ k: 'write', path: 'C:\\terminus-r1-fora.json', chars: 1, expected: null });
  check('writeFileIf fora da pasta pessoal: recusado', !!fora.error && !fs.existsSync('C:\\terminus-r1-fora.json'), fora.error);

  // fechado, ninguém atende
  await op({ k: 'close' });
  const depois = await ask(CANAL, '{}\n', 5_000);
  check('relayClose: o canal some (ENOENT)', depois.error === 'ENOENT', depois);

  // o Electron: o canal dele estava lá antes e continua (nunca conectado aqui)
  const electronDepois = pipes().includes(path.basename(ELECTRON));
  check('o canal do Electron continua lá, sem ser tocado', electronAntes === electronDepois, { antes: electronAntes, depois: electronDepois, nome: path.basename(ELECTRON) });

  const passou = checks.filter((c) => c.ok).length;
  out({ passou, de: checks.length, falhou: checks.filter((c) => !c.ok).map((c) => c.name), checks });
}

async function fecha() {
  const antes = JSON.parse(fs.readFileSync(path.join(PROVA, 'antes/abre.json'), 'utf8'));
  // os terminais da sessão da prova (só dela: HC_SESSION=prova-r1)
  let vivos = [];
  try { vivos = JSON.parse((await tm(['ls'])).stdout).terminals.filter((t) => t.state !== 'finished').map((t) => t.address); } catch {}
  for (const t of vivos) await tm(['kill', t]);
  const janela = await terminus(['do', 'window.close']);
  await sleep(3000);
  const nucleo = await tm(['server', 'stop']);
  await sleep(2000);
  const agora = await processes();
  const deAntes = new Set(antes.processos.map((p) => p.ProcessId));
  const sobrou = agora.filter((p) => !deAntes.has(p.ProcessId));
  out({ terminais: vivos, janela: janela.stdout.trim() || janela.stderr.trim(), nucleo: nucleo.stdout.trim() || nucleo.stderr.trim(), sobrou, electronPipe: pipes().includes(path.basename(ELECTRON)), antes: antes.processos.length, agora: agora.length });
}

const step = { monta, abre, prova, fecha }[process.argv[2]];
if (!step) {
  console.error('uso: node prova-r1.mjs monta|abre|prova|fecha');
  process.exit(2);
}
await step();
