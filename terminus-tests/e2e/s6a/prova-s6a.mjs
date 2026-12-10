// A prova da S6a no Windows, isolada (fora da CI: precisa do pacote da CI nesta máquina).
//
//   node prova-s6a.mjs baixa   o pacote do Windows do ramo (o rascunho ci-windows-<ramo>) em <prova>/app
//   node prova-s6a.mjs prova   as conferências; imprime um JSON com cada uma e se passou
//   node prova-s6a.mjs r1      o mesmo terminus-agent no canal do app novo (o R1), com a janela da prova
//                              do R1 aberta (terminus-tests/e2e/r1/prova-r1.mjs monta|abre … fecha)
//
// O que se prova: o terminus-agent.exe do pacote falando o protocolo do correio com o servidor
// de verdade do Terminus em Electron (o createRelayHost do relay-host.mjs, importado do znotch
// só para leitura) num canal só da prova (\\.\pipe\terminus-relay-prova-s6a), aberto do jeito que
// um agente o abre: o agente (um node falso) → cmd.exe /d /c <dados>/relay/run.cmd → terminus-agent mcp,
// sem CLAUDE_CODE_SESSION_ID (o Terminus acha a sessão subindo os pais). E os ganchos pelos
// lançadores que a S5 vai gravar: o do começo (o texto e o papel) e o do fim (o block e o stop.log).
//
// O canal do Electron (terminus-relay-<usuário>) nunca é aberto: só se confere, pela lista de pipes,
// que ele está lá antes e depois. Os arquivos do Electron e do ~/.claude só são lidos (o sha256).
// Variáveis: PROVA (padrão ~/terminus-herdr/prova-s6a), AGENT (padrão
// <prova>/app/terminus/terminus-agent.exe), ZNOTCH (padrão ~/znotch), RAMO (padrão s6).
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PROVA = (process.env.PROVA || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova-s6a').replace(/\\/g, '/');
const AGENT = process.env.AGENT || `${PROVA}/app/terminus/terminus-agent.exe`;
const ZNOTCH = process.env.ZNOTCH || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/znotch';
const RAMO = process.env.RAMO || 's6';
const CANAL = '\\\\.\\pipe\\terminus-relay-prova-s6a';
const NINGUEM = '\\\\.\\pipe\\terminus-relay-prova-s6a-ninguem';
const ELECTRON = `terminus-relay-${(os.userInfo().username || 'u').replace(/[^\w.-]/g, '_')}`;
const win = (p) => p.replace(/\//g, '\\');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(claude|terminus_|znotch_)/i.test(k)) delete env[k];
  return { ...env, ...extra };
}
function run(file, args, { env = cleanEnv(), timeout = 60_000, input, cwd } = {}) {
  return new Promise((resolve) => {
    const c = execFile(file, args, { env, timeout, cwd, windowsHide: true, maxBuffer: 32 << 20 }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) }));
    if (input != null) c.stdin.end(input);
  });
}
const sha = (f) => {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  } catch {
    return null;
  }
};

async function baixa() {
  fs.mkdirSync(`${PROVA}/pacote`, { recursive: true });
  const tag = `ci-windows-${RAMO}`;
  const r = await run('gh', ['release', 'download', tag, '-R', 'Cassseb/terminus-app', '-p', 'terminus-windows-x86_64.tar.gz', '-D', `${PROVA}/pacote`, '--clobber'], { env: process.env, timeout: 600_000 });
  if (r.code) throw new Error(`gh release download ${tag}: ${r.stderr}`);
  fs.rmSync(`${PROVA}/app`, { recursive: true, force: true });
  fs.mkdirSync(`${PROVA}/app`, { recursive: true });
  // caminhos relativos: o tar do Git lê "C:" como um host remoto
  const t = await run('tar', ['-xzf', 'pacote/terminus-windows-x86_64.tar.gz', '-C', 'app'], { env: process.env, cwd: PROVA });
  if (t.code) throw new Error(`tar: ${t.stderr}`);
  const notes = await run('gh', ['release', 'view', tag, '-R', 'Cassseb/terminus-app', '--json', 'name,targetCommitish'], { env: process.env });
  console.log(JSON.stringify({ baixado: `${PROVA}/app/terminus`, release: notes.stdout.trim(), agent: fs.existsSync(AGENT) }, null, 2));
}

/** O pai de um processo (como o parentOf do Terminus em Electron). */
async function parentOf(pid) {
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").ParentProcessId`], { timeout: 15_000 });
  const n = Number(r.stdout.trim());
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Um agente falso: um node que abre o servidor MCP como o Claude Code abre o do Terminus (cmd.exe /d /c <run.cmd>). */
function fakeAgent(launcher, relay) {
  const code = "const c=require('child_process').spawn('cmd.exe',['/d','/c',process.argv[1]],{stdio:'inherit',windowsHide:true});c.on('exit',(x)=>process.exit(x??0));";
  const p = spawn(process.execPath, ['-e', code, win(launcher)], { env: cleanEnv({ TERMINUS_RELAY: relay }), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let buf = '';
  const waiting = new Map();
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      let msg = null;
      try {
        msg = JSON.parse(line);
      } catch {}
      waiting.get(msg?.id)?.(msg);
      waiting.delete(msg?.id);
    }
  });
  let n = 0;
  const call = (method, params, ms = 60_000) =>
    new Promise((resolve) => {
      const id = ++n;
      const t = setTimeout(() => (waiting.delete(id), resolve({ error: 'sem resposta do servidor MCP' })), ms);
      waiting.set(id, (m) => (clearTimeout(t), resolve(m)));
      p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  const exited = new Promise((r) => p.once('exit', (c) => r(c)));
  return {
    pid: p.pid,
    call,
    tool: async (name, args = {}, ms) => {
      const r = await call('tools/call', { name, arguments: args }, ms);
      return { text: r?.result?.content?.[0]?.text ?? r?.error?.message ?? r?.error, isError: r?.result?.isError };
    },
    close: async () => {
      p.stdin.end();
      return Promise.race([exited, sleep(10_000).then(() => (p.kill(), 'não saiu'))]);
    },
  };
}

function pipes() {
  try {
    return fs.readdirSync('\\\\.\\pipe\\');
  } catch {
    return [];
  }
}

async function agentProcesses() {
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='terminus-agent.exe'\" | ForEach-Object { \"$($_.ProcessId) $($_.ExecutablePath)\" }"], { timeout: 30_000 });
  return r.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

async function prova() {
  if (!fs.existsSync(AGENT)) throw new Error(`não achei o terminus-agent em ${AGENT} (rode: node prova-s6a.mjs baixa)`);
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok: !!ok, ...(ok ? {} : { detail }) });

  // ---- antes: o que é do dono e do Electron, só lido ----
  const home = os.homedir();
  const appdata = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const watched = [path.join(home, '.claude', 'settings.json'), path.join(appdata, 'Terminus', 'automations.json'), path.join(local, 'Terminus', 'relay.json')];
  const mcpOfClaude = () => {
    try {
      return JSON.stringify(JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')).mcpServers ?? null);
    } catch {
      return null;
    }
  };
  const before = { files: Object.fromEntries(watched.map((f) => [f, sha(f)])), mcp: mcpOfClaude(), electronPipe: pipes().includes(ELECTRON), agents: await agentProcesses() };

  // ---- a pasta da prova: os lançadores como a S5 vai gravar ----
  const dados = `${PROVA}/dados`;
  fs.rmSync(dados, { recursive: true, force: true });
  fs.mkdirSync(`${dados}/relay`, { recursive: true });
  fs.mkdirSync(`${dados}/hooks`, { recursive: true });
  fs.mkdirSync(`${dados}/papeis`, { recursive: true });
  const exe = win(AGENT);
  const launcher = `${dados}/relay/run.cmd`;
  fs.writeFileSync(launcher, ['@echo off', 'rem Terminus: o servidor do correio entre as sessoes (MCP), pelo terminus-agent. Prova da S6a.', `"${exe}" mcp`, 'exit /b %errorlevel%', ''].join('\r\n'));
  fs.writeFileSync(`${dados}/hooks/terminus-hook-start.md`, '[Terminus] O texto do começo (o HOOK_START do doutor).\n');
  fs.writeFileSync(`${dados}/hooks/terminus-hook-start.cmd`, ['@echo off', 'rem Terminus: o texto do comeco e o papel da sessao. Prova da S6a.', 'type "%~dp0terminus-hook-start.md"', `"${exe}" hook role start`, 'exit /b 0', ''].join('\r\n'));
  fs.writeFileSync(`${dados}/hooks/terminus-hook-stop.cmd`, ['@echo off', 'rem Terminus: confere o fim de cada resposta. Prova da S6a.', `"${exe}" hook stop`, 'exit /b 0', ''].join('\r\n'));

  // ---- o servidor do correio do Electron, de verdade, no canal da prova ----
  const { createRelayHost } = await import(pathToFileURL(path.join(ZNOTCH, 'src', 'main', 'relay-host.mjs')).href);
  const lider = fakeAgent(launcher, CANAL);
  const membro = fakeAgent(launcher, CANAL);
  const sessions = [
    { id: 'prova-lider', pid: lider.pid, peer: 'prova-lider', name: 'Prova líder', state: 'idle', dirName: 'api' },
    { id: 'prova-membro', pid: membro.pid, peer: 'prova-membro', name: 'Prova membro', state: 'idle', dirName: 'front' },
  ];
  const groups = [{ id: 'g-prova', name: 'Prova S6a', leader: 'prova-lider', members: [{ sessionId: 'prova-lider' }, { sessionId: 'prova-membro' }] }];
  const delivered = [];
  const log = [];
  const leaderStub = {
    terminus_persona: async (me, args) => (me.id === 'prova-lider' ? { ok: true, text: `persona ${args.persona} dada a ${args.to}` } : { ok: false, error: 'só o líder do grupo dá persona' }),
    terminus_open: async (me, args) => ({ ok: true, text: `pedido de terminal ${args.agente}/${args.persona} no cartão` }),
    // fechar um terminal espera ele sair: mais que os 15 s das outras
    terminus_close: async (me, args) => (await sleep(17_000), { ok: true, text: `fechei ${args.to}, contexto salvo` }),
  };
  const host = createRelayHost({ dataDir: `${dados}/relay-host`, address: CANAL, sessions: () => sessions, groups: () => groups, deliver: async (s, text) => (delivered.push([s.id, text]), { ok: true }), parentOf, log: (l) => log.push(l), leader: leaderStub });
  host.start();
  await sleep(300);
  check('o canal da prova abriu (e o do Electron não foi tocado)', log.some((l) => l.includes(`ouvindo em ${CANAL}`)), log);

  try {
    const init = await lider.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'prova-s6a', version: '0' } });
    check('initialize: o servidor "terminus" do terminus-agent', init?.result?.serverInfo?.name === 'terminus' && init.result.protocolVersion === '2025-06-18' && /^O correio do Terminus/.test(init.result.instructions), init);
    const list = await lider.call('tools/list', {});
    check('tools/list: as 6 ferramentas', JSON.stringify(list?.result?.tools?.map((t) => t.name)) === JSON.stringify(['terminus_peers', 'terminus_send', 'terminus_inbox', 'terminus_persona', 'terminus_open', 'terminus_close']), list);

    const peers = await lider.tool('terminus_peers');
    check('terminus_peers: o Terminus achou a sessão pelos pais (agente → cmd → terminus-agent), sem o id do Claude', !peers.isError && /^Você é @prova-lider\./.test(peers.text) && /@prova-membro — Claude Code, livre, pasta front/.test(peers.text), peers);

    const sent = await lider.tool('terminus_send', { to: '@prova-membro', message: 'A migração 0042 entrou.\nPode rodar as provas — ação ✓' });
    check('terminus_send: na fila do Terminus', !sent.isError && /Mensagem para @prova-membro \(Claude Code\) na fila do Terminus/.test(sent.text), sent);

    const inbox = await membro.tool('terminus_inbox');
    check('terminus_inbox do membro (outro agente, outro processo): a mensagem do líder, com acento', !inbox.isError && /^De @prova-lider \(Claude Code\), grupo Prova S6a/.test(inbox.text) && inbox.text.includes('A migração 0042 entrou.\nPode rodar as provas — ação ✓'), inbox);

    const back = await membro.tool('terminus_send', { to: 'prova-lider', message: 'Recebido.' });
    await host.tick();
    check('a resposta do membro entregue ao líder pelo Terminus', !back.isError && delivered.some(([to, t]) => to === 'prova-lider' && t.startsWith('[Terminus · mensagem de @prova-membro (Claude Code), grupo “Prova S6a”] Recebido.')), { back, delivered });

    const refused = await membro.tool('terminus_persona', { to: '@prova-lider', persona: 'revisor' });
    check('terminus_persona do membro: recusada, com o motivo (isError)', refused.isError === true && refused.text === 'só o líder do grupo dá persona', refused);
    const persona = await lider.tool('terminus_persona', { to: '@prova-membro', persona: 'revisor' });
    check('terminus_persona do líder: feita', persona.isError === false && persona.text === 'persona revisor dada a @prova-membro', persona);
    const open = await lider.tool('terminus_open', { agente: 'claude', persona: 'revisor', tarefa: 'revisar', motivo: 'prova' });
    check('terminus_open: o pedido no cartão', open.isError === false && /pedido de terminal claude\/revisor/.test(open.text), open);

    const t0 = Date.now();
    const closed = await lider.tool('terminus_close', { to: '@prova-membro', resumo: 'fez a prova' }, 60_000);
    const took = Date.now() - t0;
    check('terminus_close: espera mais que 15 s (o Terminus levou 17 s) e volta feito', closed.isError === false && /fechei @prova-membro/.test(closed.text) && took > 16_000, { closed, took });

    const nobody = fakeAgent(launcher, NINGUEM);
    const off = await nobody.tool('terminus_peers');
    check('com o Terminus fechado: o aviso do Electron', off.isError === true && off.text === 'o Terminus não está aberto nesta máquina (abra o app para falar com as outras sessões)', off);
    check('o servidor MCP sai sozinho quando o agente fecha', (await nobody.close()) === 0);
  } finally {
    check('o servidor MCP do líder sai sozinho quando o agente fecha', (await lider.close()) === 0);
    check('o servidor MCP do membro sai sozinho quando o agente fecha', (await membro.close()) === 0);
    host.stop();
  }

  // ---- os ganchos pelos lançadores ----
  const hookEnv = cleanEnv({ TERMINUS_DATA_DIR: win(dados), CLAUDE_CODE_ENTRYPOINT: 'cli' });
  fs.writeFileSync(`${dados}/papeis/sess-prova.json`, JSON.stringify({ v: 1, role: 'member', group: 'Prova S6a', me: 'prova-membro', leader: 'prova-lider', leaderOnline: true, card: '[Terminus · o seu papel] Você é MEMBRO do grupo “Prova S6a”.', line: '[Terminus] Você é membro' }));
  const start = await run('cmd.exe', ['/d', '/c', win(`${dados}/hooks/terminus-hook-start.cmd`)], { env: hookEnv, input: JSON.stringify({ session_id: 'sess-prova', hook_event_name: 'SessionStart' }) });
  check('o gancho do começo: o texto e depois o papel', start.code === 0 && start.stdout.replace(/\r\n/g, '\n') === '[Terminus] O texto do começo (o HOOK_START do doutor).\n[Terminus · o seu papel] Você é MEMBRO do grupo “Prova S6a”.\n', start);
  const t = `${dados}/conversa.jsonl`;
  fs.writeFileSync(t, `${JSON.stringify({ type: 'user', message: { content: 'publique' } })}\n${JSON.stringify({ type: 'assistant', message: { id: 'a', content: [{ type: 'text', text: 'Terminei. Quer que eu publique?' }] } })}\n`);
  const stop = await run('cmd.exe', ['/d', '/c', win(`${dados}/hooks/terminus-hook-stop.cmd`)], { env: hookEnv, input: JSON.stringify({ session_id: 'sess-prova-123', transcript_path: win(t), stop_hook_active: false }) });
  let block = null;
  try {
    block = JSON.parse(stop.stdout);
  } catch {}
  check('o gancho do fim cobra a resposta que veio sem a marca', stop.code === 0 && block?.decision === 'block' && /fora do padrão do Terminus \(a última linha não é a marca do fim do Terminus\)/.test(block.reason), stop);
  const stopLog = fs.existsSync(`${dados}/hooks/stop.log`) ? fs.readFileSync(`${dados}/hooks/stop.log`, 'utf8') : '';
  check('o stop.log da prova: a linha com a hora e o começo do id', /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z sess-pro a última linha não é a marca do fim do Terminus\n$/.test(stopLog), stopLog);
  const again = await run('cmd.exe', ['/d', '/c', win(`${dados}/hooks/terminus-hook-stop.cmd`)], { env: hookEnv, input: JSON.stringify({ session_id: 'sess-prova-123', transcript_path: win(t), stop_hook_active: true }) });
  check('na segunda vez seguida (stop_hook_active) nada se cobra', again.code === 0 && again.stdout === '', again);

  // ---- depois: nada mudou no que é do dono, nada ficou rodando ----
  await sleep(500);
  const after = { files: Object.fromEntries(watched.map((f) => [f, sha(f)])), mcp: mcpOfClaude(), electronPipe: pipes().includes(ELECTRON), agents: await agentProcesses() };
  check('~/.claude/settings.json igual byte a byte', before.files[watched[0]] === after.files[watched[0]], { before: before.files[watched[0]], after: after.files[watched[0]] });
  check('o mcpServers do ~/.claude.json igual', before.mcp === after.mcp);
  const electronSame = watched.slice(1).every((f) => before.files[f] === after.files[f]);
  check('os arquivos do Electron (automations.json, relay.json) com o mesmo sha256', electronSame, { before: before.files, after: after.files });
  check('o canal do Electron estava lá antes e continua depois (nunca aberto pela prova)', before.electronPipe === after.electronPipe, { before: before.electronPipe, after: after.electronPipe });
  check('nenhum terminus-agent da prova ficou rodando', !after.agents.some((l) => l.toLowerCase().includes(win(PROVA).toLowerCase())), after.agents);
  check('o canal da prova fechou', !pipes().includes('terminus-relay-prova-s6a'));

  const ok = checks.filter((c) => c.ok).length;
  console.log(JSON.stringify({ agent: AGENT, canal: CANAL, ok, falhou: checks.length - ok, checks, log: log.filter((l) => !/ouvindo/.test(l)) }, null, 2));
  process.exit(ok === checks.length ? 0 : 1);
}

/**
 * O canal do app novo (o R1): com a janela da prova do R1 aberta pelo terminus-tests/e2e/r1/prova-r1.mjs
 * (monta, abre; PROVA=<PROVA_R1>, TERMINUS_EXE = o terminus.exe do mesmo pacote), o terminus-agent pede
 * terminus_peers no canal dela e o mod de teste do R1 responde. Depois, `prova-r1.mjs fecha`.
 */
async function r1() {
  const PROVA_R1 = (process.env.PROVA_R1 || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova-s6a-r1').replace(/\\/g, '/');
  const CANAL_R1 = '\\\\.\\pipe\\terminus-relay-prova-r1';
  const LOG = `${PROVA_R1}/log/r1.log`;
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok: !!ok, ...(ok ? {} : { detail }) });
  const p = spawn(AGENT, ['mcp'], { env: cleanEnv({ TERMINUS_RELAY: CANAL_R1 }), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let out = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => (out += d));
  p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'terminus_peers', arguments: { acento: 'ação' } } })}\n`);
  for (let i = 0; i < 200 && !out.includes('\n'); i++) await sleep(100);
  p.stdin.end();
  let r = null;
  try {
    r = JSON.parse(out.split('\n')[0]);
  } catch {}
  check('o terminus-agent fala com o canal do app novo (R1): terminus_peers', r?.result?.content?.[0]?.text === 'R1 respondeu a terminus_peers' && r.result.isError === false, out);
  await sleep(1000);
  let pedido = null;
  try {
    pedido = fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.ev === 'pedido' && x.op === 'terminus_peers').at(-1);
  } catch {}
  check('o app novo viu o pedido vir do terminus-agent (o pid dito pelo sistema)', pedido?.pid === p.pid, { pedido, agent: p.pid });
  const ok = checks.filter((c) => c.ok).length;
  console.log(JSON.stringify({ agent: AGENT, canal: CANAL_R1, ok, falhou: checks.length - ok, checks }, null, 2));
  process.exit(ok === checks.length ? 0 : 1);
}

const cmd = process.argv[2];
if (cmd === 'baixa') await baixa();
else if (cmd === 'prova') await prova();
else if (cmd === 'r1') await r1();
else {
  console.error('uso: node prova-s6a.mjs baixa|prova|r1');
  process.exit(2);
}
