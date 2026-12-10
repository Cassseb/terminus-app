// A prova do G3 (o correio) no Windows, isolada — fora da CI; roda no G8, com o dono. Precisa do pacote do app com o
// G3 (os rascunhos `ci-windows`), do núcleo da prova e do Claude Code logado (as sessões são Haiku).
//
//   node prova-g3.mjs monta      a pasta da prova: a casa (settings/shared da prova-x0), casa/terminus/config.json (o
//                                dono: dataDir e stateDir próprios, relay = \\.\pipe\terminus-relay-prova-g3, test: true),
//                                mcp/ (a fixture mcp-server.cjs, cópia exata do Electron, e o mcp-terminus.json com
//                                TERMINUS_RELAY = o canal da prova), dados/, estado/, trabalho/, log/, e antes/ com o sha256
//                                do relay.json e do automations.json do Electron e do ~/.claude/settings.json
//   node prova-g3.mjs abre       o app da prova (HERDR_APP_HOME e HC_SESSION próprios, sem as variáveis CLAUDE*), a saída em
//                                log/app.log; espera no log "correio: ouvindo em \\.\pipe\terminus-relay-prova-g3"
//   node prova-g3.mjs canal      passo 1, sem agente: a fixture mcp-server.cjs, filha DESTE script, pede terminus_peers pelo
//                                canal da prova — sem sessão, volta "não reconheci de qual sessão" (o canal, o protocolo e a
//                                recusa); depois, com CLAUDE_CODE_SESSION_ID de A (depois do `sessoes`), volta o grupo
//   node prova-g3.mjs sessoes    passo 2: dois Haiku (A e B) em abas de um espaço da prova (`tab.new`), cada um com o
//                                --mcp-config da prova, --session-id e as 3 ferramentas do correio liberadas; o grupo dos
//                                dois por `terminus.op group.save` (sem anúncio: o anúncio é prova do G1)
//   node prova-g3.mjs conversa   pede a A (digitando no terminal dele) que chame terminus_peers e mande a B pelo
//                                terminus_send; confere na tela de B a linha "[Terminus · mensagem de @…", a resposta de
//                                B pelo terminus_send chegando a A, e o relay.json da prova com as duas "delivered"
//   node prova-g3.mjs espelho    passo 3: tira o config.json (o app vira espelho, com o Electron aberto) e espera no log
//                                "correio: espelho"; confere que nenhum "ouvindo em" veio depois e que o pipe do Electron
//                                continua lá (só se LISTA o pipe, sem conectar)
//   node prova-g3.mjs fecha      tm kill de cada terminal da prova, window.close, tm server stop; confere que nada sobrou,
//                                que o relay.json e o automations.json do Electron e o ~/.claude/settings.json estão com o
//                                mesmo sha256 de antes, e põe o config.json de volta (para a próxima rodada)
//
// O canal é SÓ o da prova. O do Electron (terminus-relay-<usuário>) nunca é aberto nem conectado aqui: só se confere,
// pela lista de pipes, que ele está lá antes e depois. A pergunta "o terminus_peers de uma sessão do dono continua
// respondido pelo Electron?" o dono faz à mão, numa sessão dele, com o espelho rodando.
//
// Variáveis: PROVA (padrão ~/terminus-herdr/prova-g3), TERMINUS_EXE (padrão <prova>/app/terminus/terminus.exe),
// TM (padrão ~/terminus-herdr/prova3/core/tm.exe), TERMINUS_E2E_CLAUDE (o claude.exe; padrão
// %USERPROFILE%/.local/bin/claude.exe), PROVA_X0 (de onde vêm o settings.json e o shared.json da casa).
//
// Custo: 2 sessões Haiku curtas; cada uma é fechada no `fecha`. Anote o custo de cada rodada (o `/cost` delas, ou a
// statusline) no relatório do G8.
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const PROVA = (process.env.PROVA || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova-g3').replace(/\\/g, '/');
const EXE = process.env.TERMINUS_EXE || `${PROVA}/app/terminus/terminus.exe`;
const TM = process.env.TM || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova3/core/tm.exe';
const PROVA_X0 = (process.env.PROVA_X0 || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova-x0').replace(/\\/g, '/');
const CLAUDE = process.env.TERMINUS_E2E_CLAUDE || `${process.env.USERPROFILE}/.local/bin/claude.exe`;
const FIXTURE = path.join(aqui, '..', '..', 'fixtures', 'mcp-server.cjs');
// o node de verdade (o do fnm é um atalho numa pasta temporária, que some com o shell)
const NODE = fs.realpathSync(process.execPath);
const SESSION = 'prova-g3';
const CANAL = '\\\\.\\pipe\\terminus-relay-prova-g3';
// só para conferir que existe e que nunca é usado
const ELECTRON = `\\\\.\\pipe\\terminus-relay-${(os.userInfo().username || 'u').replace(/[^\w.-]/g, '_')}`;
const ELECTRON_FILES = {
  relay: path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Terminus', 'relay.json'),
  automations: path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Terminus', 'automations.json'),
  settings: path.join(os.homedir(), '.claude', 'settings.json'),
};
const CONFIG = `${PROVA}/casa/terminus/config.json`;
const APPLOG = `${PROVA}/log/app.log`;
const STATE = `${PROVA}/antes/estado.json`;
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

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^claude/i.test(k)) delete env[k]; // CLAUDECODE, CLAUDE_CODE_*, CLAUDE_PID…
  env.HERDR_APP_HOME = win(`${PROVA}/casa`);
  env.HC_SESSION = SESSION;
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
const doJson = async (name, json) => {
  const r = await terminus(['do', name, JSON.stringify(json)]);
  try {
    return JSON.parse(r.stdout);
  } catch {
    return { error: r.stderr.trim() || r.stdout.trim() || `saída ${r.code}` };
  }
};

async function waitFor(fn, ms = 20_000, step = 250) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(step);
  }
}

/** As linhas do app que o mod escreveu (`terminus: …`), sem as cores do log. */
const appLines = () => {
  try {
    return fs.readFileSync(APPLOG, 'utf8').replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((l) => l.includes(' terminus: ')).map((l) => l.slice(l.indexOf(' terminus: ') + 11));
  } catch {
    return [];
  }
};

/** Uma op do serviço (`terminus.op`, só com `test: true`); o resultado volta no log do app. */
async function op(name, payload = {}, ms = 20_000) {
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

/** A tela de um terminal da prova. */
async function screen(address) {
  const r = await tm(['read', address, '--lines', '80']);
  return r.stdout;
}

/** Os pipes que existem agora (listar não conecta em nenhum). */
const pipes = () => fs.readdirSync('\\\\.\\pipe\\');

/** Os processos do app e do núcleo, com o caminho e a linha de comando. */
async function processes() {
  const r = await run('powershell.exe', ['-NoProfile', '-Command',
    "Get-CimInstance Win32_Process -Filter \"Name='terminus.exe' or Name='terminus-core.exe' or Name='tm.exe' or Name='claude.exe'\" | Select-Object ProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress"]);
  try {
    const v = JSON.parse(r.stdout || '[]');
    return Array.isArray(v) ? v : [v];
  } catch {
    return [];
  }
}

/** Um pedido pelo servidor MCP da fixture, filho deste script, falando com o canal da prova. */
function mcpCall(tool, args = {}, env = {}) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [FIXTURE], { env: { ...cleanEnv(), TERMINUS_RELAY: CANAL, ...env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let buf = '';
    const timer = setTimeout(() => (p.kill(), resolve({ error: 'sem resposta em 30 s' })), 30_000);
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      buf += d;
      const i = buf.indexOf('\n');
      if (i < 0) return;
      clearTimeout(timer);
      p.stdin.end();
      try {
        const m = JSON.parse(buf.slice(0, i));
        resolve({ text: m.result?.content?.[0]?.text ?? null, isError: m.result?.isError ?? null, pid: p.pid });
      } catch {
        resolve({ error: 'resposta ilegível', raw: buf });
      }
    });
    p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } })}\n`);
  });
}

// ── Os passos ─────────────────────────────────────────────────────────────────────────────────────────────

async function monta() {
  for (const d of ['casa/terminus', 'log', 'dados', 'estado', 'trabalho', 'mcp', 'antes']) fs.mkdirSync(path.join(PROVA, d), { recursive: true });
  // os da prova-x0 (o núcleo da prova, sem atualização, já recebido); sem ela, o mínimo
  const minimo = { 'settings.json': { updates: 'off', language: 'pt-BR' }, 'shared.json': { layout: 'main', 'frame.welcomed': 'skipped' } };
  for (const f of ['settings.json', 'shared.json']) {
    const dst = path.join(PROVA, 'casa', f);
    const src = path.join(PROVA_X0, 'home', f);
    if (fs.existsSync(dst)) continue;
    if (fs.existsSync(src)) fs.copyFileSync(src, dst);
    else fs.writeFileSync(dst, `${JSON.stringify(minimo[f], null, 2)}\n`);
  }
  fs.copyFileSync(FIXTURE, path.join(PROVA, 'mcp', 'mcp-server.cjs'));
  const mcpConfig = { mcpServers: { terminus: { type: 'stdio', command: NODE, args: [win(`${PROVA}/mcp/mcp-server.cjs`)], env: { TERMINUS_RELAY: CANAL } } } };
  fs.writeFileSync(path.join(PROVA, 'mcp', 'mcp-terminus.json'), `${JSON.stringify(mcpConfig, null, 2)}\n`);
  const config = { dataDir: win(`${PROVA}/dados`), stateDir: win(`${PROVA}/estado`), relay: CANAL, test: true, mcpConfig: win(`${PROVA}/mcp/mcp-terminus.json`) };
  fs.writeFileSync(CONFIG, `${JSON.stringify(config, null, 2)}\n`);
  const antes = Object.fromEntries(Object.entries(ELECTRON_FILES).map(([k, f]) => [k, sha(f)]));
  fs.writeFileSync(STATE, JSON.stringify({ antes, electronPipe: pipes().includes(path.basename(ELECTRON)) }, null, 2));
  out({ montada: PROVA, config, antes, electronPipe: pipes().includes(path.basename(ELECTRON)) });
}

async function abre() {
  saveState({ processos: await processes() });
  fs.writeFileSync(APPLOG, '');
  const log = fs.openSync(APPLOG, 'a');
  const child = spawn(EXE, [], { env: cleanEnv(), detached: true, stdio: ['ignore', log, log], windowsHide: false });
  child.unref();
  const ls = await waitFor(async () => ((await terminus(['ls'])).code === 0 ? true : null), 30_000, 500);
  if (!ls) return out({ abriu: false, pid: child.pid });
  const ouvindo = await waitFor(() => appLines().find((l) => l.startsWith(`correio: ouvindo em ${CANAL}`)), 30_000);
  const status = await op('relay.status');
  out({ abriu: true, pid: child.pid, ouvindo: Boolean(ouvindo), status, log: appLines().filter((l) => l.startsWith('correio:') || l.startsWith('serviço: modo')) });
}

async function canal() {
  const checks = [];
  const check = (name, ok, info) => checks.push({ name, ok: Boolean(ok), info });
  const semSessao = await mcpCall('terminus_peers');
  check('o canal da prova responde à fixture; sem sessão, a recusa do Electron', semSessao.isError === true && /não reconheci de qual sessão/.test(semSessao.text ?? ''), semSessao);
  const estado = readJson(STATE, {});
  if (estado.a) {
    const comSessao = await mcpCall('terminus_peers', {}, { CLAUDE_CODE_SESSION_ID: estado.a.sessionId });
    check('com o id da sessão A (a reserva do resolveSender): o grupo da prova', comSessao.isError === false && /Você é @/.test(comSessao.text ?? '') && /grupo prova-g3/.test(comSessao.text ?? ''), comSessao);
  }
  check('o pipe do Electron continua lá (só listado)', pipes().includes(path.basename(ELECTRON)) === Boolean(estado.electronPipe), { nome: path.basename(ELECTRON) });
  out({ passou: checks.filter((c) => c.ok).length, de: checks.length, checks });
}

/** Abre um Haiku numa aba do espaço da prova; devolve { sessionId, terminal }. */
async function haiku(space, name) {
  const sessionId = crypto.randomUUID();
  const argv = [CLAUDE, '--session-id', sessionId, '--model', 'haiku', '--mcp-config', win(`${PROVA}/mcp/mcp-terminus.json`),
    '--allowedTools', 'mcp__terminus__terminus_peers', 'mcp__terminus__terminus_send', 'mcp__terminus__terminus_inbox'];
  const made = await doJson('tab.new', { space, folder: win(`${PROVA}/trabalho`), argv, name, focus: false });
  const terminal = made.terminal ?? null;
  if (!terminal) return { sessionId, terminal: null, error: made.error ?? made };
  // a confiança na pasta nova: desce até o Yes (a primeira opção) e Enter
  const ready = await waitFor(async () => {
    const s = await screen(terminal);
    if (/trust (this|the files in this) folder|Do you trust/i.test(s)) {
      await tm(['keys', terminal, '--', 'enter']);
      return null;
    }
    return /\? for shortcuts|bypass permissions|>\s*$/m.test(s) ? s : null;
  }, 90_000, 1000);
  return { sessionId, terminal, ready: Boolean(ready) };
}

async function sessoes() {
  const space = await doJson('space.new', { name: 'prova-g3', folder: win(`${PROVA}/trabalho`), focus: false });
  if (!space.space) return out({ error: 'space.new', space });
  const a = await haiku(space.space, 'zn-a');
  const b = await haiku(space.space, 'zn-b');
  saveState({ space: space.space, shell: space.terminal ?? null, a, b });
  // as sessões aparecem no retrato pelo ~/.claude/sessions; o grupo só se salva com elas lá
  const grupo = await waitFor(async () => {
    const r = await op('group.save', { name: 'prova-g3', color: 'teal', leader: a.sessionId, members: [{ sessionId: a.sessionId }, { sessionId: b.sessionId }], announce: false });
    return r.ok ? r : null;
  }, 60_000, 3000);
  saveState({ group: grupo?.id ?? null });
  out({ space: space.space, a, b, grupo });
}

async function conversa() {
  const checks = [];
  const check = (name, ok, info) => checks.push({ name, ok: Boolean(ok), info });
  const { a, b } = readJson(STATE, {});
  if (!a?.terminal || !b?.terminal) return out({ error: 'rode o `sessoes` antes' });
  const pedido = 'Chame a ferramenta terminus_peers e, pela ferramenta terminus_send, mande ao outro membro do grupo a mensagem: "oi, aqui é o A da prova do correio. Responda pelo terminus_send só com a palavra pronto." Não faça mais nada.';
  await tm(['send', a.terminal, pedido]);
  const chegou = await waitFor(async () => {
    const s = await screen(b.terminal);
    return /\[Terminus · mensagem de @/.test(s) ? s : null;
  }, 180_000, 2000);
  check('B recebe na aba a linha "[Terminus · mensagem de @…" (digitada pelo executor da prova)', chegou, chegou?.split('\n').find((l) => l.includes('[Terminus')) ?? null);
  const voltou = await waitFor(async () => {
    const s = await screen(a.terminal);
    return /\[Terminus · mensagem de @/.test(s) ? s : null;
  }, 180_000, 2000);
  check('A recebe a resposta de B pelo terminus_send', voltou, voltou?.split('\n').find((l) => l.includes('[Terminus')) ?? null);
  const status = await op('relay.status');
  const relay = readJson(`${PROVA}/dados/relay.json`, { messages: [] });
  check('o relay.json da prova tem as duas, entregues e digitadas', relay.messages.length >= 2 && relay.messages.slice(0, 2).every((m) => m.status === 'delivered'), relay.messages.map((m) => ({ from: m.fromHandle, to: m.toHandle, status: m.status, via: m.via })));
  check('o canal da prova aberto, o arquivo gravado sem erro', status.channel?.state === 'open' && status.channel?.address === CANAL && !status.file?.error, status);
  const antes = readJson(STATE, {}).antes ?? {};
  check('o relay.json e o automations.json do Electron intocados', sha(ELECTRON_FILES.relay) === antes.relay && sha(ELECTRON_FILES.automations) === antes.automations, { relay: sha(ELECTRON_FILES.relay), automations: sha(ELECTRON_FILES.automations) });
  out({ passou: checks.filter((c) => c.ok).length, de: checks.length, checks, log: appLines().filter((l) => l.startsWith('correio:')).slice(-20) });
}

async function espelho() {
  const checks = [];
  const check = (name, ok, info) => checks.push({ name, ok: Boolean(ok), info });
  const guardado = `${CONFIG}.prova`;
  if (fs.existsSync(CONFIG)) fs.renameSync(CONFIG, guardado);
  const before = appLines().length;
  // o serviço relê o config.json a cada 10 s
  const virou = await waitFor(() => appLines().slice(before).find((l) => l.startsWith('correio: espelho')), 40_000, 500);
  check('sem o config.json o app vira espelho, e o correio diz isso', virou, virou);
  const fechou = appLines().slice(before).find((l) => /correio: canal fechado/.test(l));
  check('o canal da prova fecha na hora', fechou, fechou);
  await sleep(5000);
  const depois = appLines().slice(before);
  check('nenhum "ouvindo em" no espelho', !depois.some((l) => /correio: ouvindo em/.test(l)), depois.filter((l) => l.startsWith('correio:')));
  check('o canal da prova sumiu da lista de pipes', !pipes().includes(path.basename(CANAL)), null);
  check('o pipe do Electron continua lá (só listado, nunca conectado)', pipes().includes(path.basename(ELECTRON)) === Boolean(readJson(STATE, {}).electronPipe), { nome: path.basename(ELECTRON) });
  out({ passou: checks.filter((c) => c.ok).length, de: checks.length, checks, lembrete: 'o config.json da prova ficou em config.json.prova; o `fecha` o põe de volta' });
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
  if (fs.existsSync(`${CONFIG}.prova`)) fs.renameSync(`${CONFIG}.prova`, CONFIG);
  const agora = await processes();
  const deAntes = new Set((estado.processos ?? []).map((p) => p.ProcessId));
  const sobrou = agora.filter((p) => !deAntes.has(p.ProcessId));
  const iguais = Object.fromEntries(Object.entries(ELECTRON_FILES).map(([k, f]) => [k, sha(f) === estado.antes?.[k]]));
  out({ terminais: vivos, janela: janela.stdout.trim() || janela.stderr.trim(), nucleo: nucleo.stdout.trim() || nucleo.stderr.trim(), sobrou, iguais, electronPipe: pipes().includes(path.basename(ELECTRON)) });
}

const step = { monta, abre, canal, sessoes, conversa, espelho, fecha }[process.argv[2]];
if (!step) {
  console.error('uso: node prova-g3.mjs monta|abre|canal|sessoes|conversa|espelho|fecha');
  process.exit(2);
}
await step();
