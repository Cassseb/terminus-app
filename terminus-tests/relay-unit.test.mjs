// Terminus: a parte `relay` (pacote G3, o correio) no Node — units/relay-core.js com um canal de mentira no lugar do
// R1 (relayOpen/relayNext/relayReply/relayClose com as regras dele: uma linha de ida, uma de volta, o prazo, `busy`),
// o disco do Node no lugar do readTail/fileInfo/writeFileIf, e um executor de mentira. Confere:
//   - o protocolo de ponta a ponta com o servidor MCP de verdade (terminus-tests/fixtures/mcp-server.cjs, a cópia
//     exata do Electron) falando por um pipe/soquete de teste: initialize, tools/list, peers, send, inbox, a recusa;
//   - as regras do correio (lib/relay.js): fora do grupo, 15 s, repetida, 8 trocas, uma entrega por vez, `retry`, o
//     inbox dá por entregue, expira em 2 h, `ownerSpoke` (o evento 'answered');
//   - o espelho: o canal NUNCA abre, nada se grava, o relay.json do Electron (> 1 MiB) é lido para a conversa;
//   - o dono: o canal do config (o do Electron recusado), ocupado → 2 s, 4 s… 30 s, a gravação condicionada e a
//     junção quando o arquivo mudou fora daqui, o ilegível guardado de lado; a volta do Electron fecha o canal;
//   - os prazos: a resposta que chega tarde; o `leader` lido na hora; o serviço refeito passa os pedidos ao novo.
// A prova no app (dois Haiku pelo --mcp-config) é do G8: terminus-tests/e2e/relay/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createRelay, createRelayHost, createRelayFile, relayView, mergeStores, parseStore, makeParentOf, retryDelay,
  TICK_MS, MIRROR_MS, RETRY_MAX_MS, VIEW_LIMIT, VIEW_TEXT, KEEP,
} from '../defaults/mods/terminus/units/relay-core.js';
import { decideMode } from '../defaults/mods/terminus/mode.js';
import { MIN_GAP_MS, DUP_MS, MAX_RUN, QUEUE_TTL_MS, INLINE_MAX, deliveryText } from '../defaults/mods/terminus/lib/relay.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.join(HERE, 'fixtures', 'mcp-server.cjs');
/**
 * O sha256 do src/relay/mcp-server.cjs do Electron em c2601d8 (`git show c2601d8:src/relay/mcp-server.cjs`, com LF): a
 * fixture é cópia exata (as provas dependem disso). Conferido com as quebras de linha em LF, porque o checkout do
 * Windows (core.autocrlf) as troca por CRLF.
 */
const SERVER_SHA256 = '0532f22cae7f291e1d39a6b8b13b747fe7709aa1f30e044175e1c66854e94663';
const ELECTRON = '\\\\.\\pipe\\terminus-relay-ana';
const PROVA = '\\\\.\\pipe\\terminus-relay-prova-g3';

const made = [];
process.on('exit', () => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
function tmpDir() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-g3-'));
  made.push(d);
  return d;
}
const sha = (text) => createHash('sha256').update(text).digest('hex');
const fileSha = (f) => (fs.existsSync(f) ? sha(fs.readFileSync(f)) : null);
async function settle(n = 12) {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
}

// ── Os modos (mode.js) ─────────────────────────────────────────────────────────────────────────────────────
const modes = {
  owner: (dataDir, relay = PROVA) => decideMode({ config: { dataDir, relay, test: true }, electronOpen: true }),
  mirror: () => decideMode({ config: null, electronOpen: true }),
  parked: () => decideMode({ config: null, electronOpen: false }),
  adopted: () => decideMode({ config: { authority: 'app' }, electronOpen: false }),
  back: () => decideMode({ config: { authority: 'app' }, electronOpen: true }),
};

// ── O canal de mentira: as regras do R1 (src/terminus_relay.rs) ───────────────────────────────────────────
function fakeChannel({ busy = 0, error = null } = {}) {
  const queue = [];
  const waiters = [];
  const pending = new Map();
  let open = null;
  let seq = 0;
  const calls = { open: [], close: 0, replies: [] };
  const deps = {
    open(address) {
      calls.open.push(address);
      if (error) return { error };
      if (busy > 0) {
        busy -= 1;
        return { busy: true };
      }
      if (open && open !== address) return { error: `o correio já está aberto em ${open}: feche antes (relayClose)` };
      open = address;
      return { ok: true };
    },
    next() {
      if (!open) return Promise.resolve(null);
      if (queue.length) return Promise.resolve(queue.shift());
      return new Promise((resolve) => waiters.push(resolve));
    },
    reply(id, text) {
      calls.replies.push({ id, text });
      const p = pending.get(id);
      if (!p || p.late) return false;
      pending.delete(id);
      p.resolve(text);
      return true;
    },
    close() {
      calls.close += 1;
      open = null;
      for (const w of waiters.splice(0)) w(null);
      for (const [, p] of pending) p.resolve('{"error":"o correio do Terminus fechou"}');
      pending.clear();
      return null;
    },
  };
  return {
    deps,
    calls,
    get open() {
      return open;
    },
    /** Um pedido de um agente: a linha vai ao mod; volta a resposta (a linha). `pid`: o de quem conectou. */
    ask(obj, pid = null) {
      const id = ++seq;
      return new Promise((resolve) => {
        pending.set(id, { resolve, late: false });
        const item = { id, line: typeof obj === 'string' ? obj : JSON.stringify(obj), pid };
        const w = waiters.shift();
        if (w) w(item);
        else queue.push(item);
      });
    },
    /** Passou o prazo de um pedido (o R1 já respondeu "o Terminus não respondeu a tempo"). */
    expire(id) {
      const p = pending.get(id);
      if (p) {
        p.late = true;
        p.resolve('{"error":"o Terminus não respondeu a tempo"}');
      }
    },
    lastId: () => seq,
  };
}

// ── O disco: o readTail, o fileInfo e o writeFileIf do R1, sobre o Node ───────────────────────────────────
function fakeDisk() {
  const writes = [];
  const reads = [];
  const read = (f) => {
    try {
      return fs.readFileSync(f, 'utf8');
    } catch {
      return null;
    }
  };
  const info = (f) => {
    try {
      const st = fs.statSync(f);
      return { size: st.size, mtime: Math.floor(st.mtimeMs) };
    } catch {
      return null;
    }
  };
  return {
    writes,
    reads,
    readTail: async (f, bytes) => {
      reads.push(f);
      const text = read(f);
      if (text == null) return null;
      return Buffer.byteLength(text) <= bytes ? text : '';
    },
    fileInfo: async (f) => info(f),
    writeFileIf: async (f, text, expected) => {
      const cur = info(f);
      const still = expected === null ? !cur : expected?.sha256 ? Boolean(cur) && sha(fs.readFileSync(f)) === expected.sha256 : Boolean(cur) && cur.size === expected.size && cur.mtime === expected.mtime;
      if (!still) return { stale: true, current: cur };
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(`${f}.tmp`, text);
      fs.renameSync(`${f}.tmp`, f);
      writes.push({ path: f, text });
      const st = info(f);
      return { ok: true, size: st.size, mtime: st.mtime, sha256: sha(text) };
    },
  };
}

// ── O serviço de mentira: o contrato de units.js ──────────────────────────────────────────────────────────
function fakeSvc({ mode = null, relayPath = null, sessions = [], groups = [] } = {}) {
  const listeners = new Map();
  const ops = new Map();
  const tasks = [];
  const svc = {
    mode,
    io: relayPath ? { paths: { relay: relayPath } } : null,
    snap: { sessions },
    logs: [],
    ticks: 0,
    delivered: [],
    deliverAnswer: () => ({ ok: true }),
    groupsList: groups,
    groups: () => svc.groupsList,
    executor: {
      deliver: async (s, text, m) => {
        svc.delivered.push({ to: s.id, text, id: m.id });
        return svc.deliverAnswer(s, text, m);
      },
    },
    leader: null,
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return () => listeners.get(name).delete(fn);
    },
    emit(name, data) {
      for (const fn of [...(listeners.get(name) ?? [])]) fn(data);
    },
    handle(name, fn) {
      ops.set(name, fn);
    },
    request(op, payload) {
      const fn = ops.get(op);
      return fn ? Promise.resolve().then(() => fn(payload, { svc })) : Promise.reject(new Error(`pedido desconhecido: ${op}`));
    },
    every(ms, fn, name) {
      tasks.push({ ms, fn, name });
      return () => {};
    },
    task: (name) => tasks.find((x) => x.name === name),
    tickNow() {
      svc.ticks += 1;
    },
    log(line) {
      svc.logs.push(line);
    },
    publish() {
      const snap = { sessions: svc.snap.sessions };
      svc.snap = snap;
      svc.emit('snapshot', snap);
      return snap;
    },
  };
  return svc;
}

/** Uma sessão do retrato (a forma do lib/snapshot.js). */
const sess = (id, extra = {}) => ({ id, pid: 100, peer: id, name: `sessão ${id}`, state: 'idle', pending: null, dirName: 'api', ...extra });
const GROUP = { id: 'g1', name: 'Orion', color: 'violet', leader: 'a', members: [{ sessionId: 'a' }, { sessionId: 'b' }] };
const OTHER = { id: 'g2', name: 'Loja', color: 'teal', leader: 'c', members: [{ sessionId: 'c' }] };

/** Uma parte ligada num modo, com o relógio na mão. */
function setup({ mode = 'owner', sessions = [sess('a', { pid: 4242 }), sess('b', { pid: 4343 }), sess('c', { pid: 4444 })], groups = [GROUP, OTHER], channel = fakeChannel(), disk = fakeDisk(), dir = tmpDir(), relay = PROVA, processTree = null } = {}) {
  const decision = typeof mode === 'string' ? modes[mode](dir, relay) : mode;
  const relayPath = path.join(dir, 'relay.json');
  const svc = fakeSvc({ mode: decision, relayPath, sessions, groups });
  const clock = { t: 1_765_000_000_000 };
  const api = createRelay(svc, {
    ...channel.deps,
    electronAddress: () => ELECTRON,
    processTree: processTree ?? (async () => ({})),
    readTail: disk.readTail,
    fileInfo: disk.fileInfo,
    writeFileIf: disk.writeFileIf,
    now: () => clock.t,
  });
  return { svc, api, channel, disk, clock, dir, relayPath };
}

const ask = (ch, op, args = {}, from = 'a', pid = null) => ch.ask({ v: 1, op, args, who: { claudeSession: from, ppid: 999 } }, pid).then((line) => JSON.parse(line));

// ── O protocolo de ponta a ponta ──────────────────────────────────────────────────────────────────────────

test('a fixture do servidor MCP é a cópia exata do mcp-server.cjs do Electron (c2601d8)', () => {
  assert.equal(sha(fs.readFileSync(SERVER, 'utf8').replace(/\r\n/g, '\n')), SERVER_SHA256);
});

/** Um cliente MCP mínimo, falando com o servidor de verdade por stdio (o do relay-host.test.mjs do Electron). */
function mcpClient(env) {
  const p = spawn(process.execPath, [SERVER], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '';
  const waiting = new Map();
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    }
  });
  let n = 0;
  return {
    call: (method, params) =>
      new Promise((resolve) => {
        const id = ++n;
        waiting.set(id, resolve);
        p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      }),
    notify: (method) => p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`),
    close: () => p.stdin.end(),
  };
}

/** O canal do R1 imitado por um pipe/soquete de verdade: cada conexão, uma linha de ida e uma de volta. */
function bridge(channel, address) {
  const server = net.createServer((c) => {
    let buf = '';
    c.setEncoding('utf8');
    c.on('data', (d) => {
      buf += d;
      const i = buf.indexOf('\n');
      if (i < 0) return;
      const line = buf.slice(0, i);
      buf = '';
      try {
        JSON.parse(line);
      } catch {
        c.end('{"error":"pedido ilegível"}\n');
        return;
      }
      channel.ask(line, null).then((reply) => c.end(`${reply}\n`));
    });
    c.on('error', () => {});
  });
  return new Promise((resolve) => server.listen(address, () => resolve(server)));
}

test('de ponta a ponta: o servidor MCP de uma sessão pede pelo canal, o dono responde, enfileira e entrega na outra', async () => {
  const sessions = [
    sess('sess-claude', { pid: 4242, peer: 'orion-lider', name: 'Orion líder', dirName: 'api' }),
    sess('sess-codex', { pid: 4343, agent: 'codex', peer: null, name: 'Pagamentos', dirName: 'pagamentos' }),
  ];
  const groups = [{ id: 'g1', name: 'Orion', leader: 'sess-claude', members: [{ sessionId: 'sess-claude' }, { sessionId: 'sess-codex' }] }];
  const r = setup({ sessions, groups });
  await r.api.sync();
  assert.deepEqual(r.channel.calls.open, [PROVA], 'abre o canal da prova, o do config.json');
  const dir = tmpDir();
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\terminus-relay-teste-g3-${process.pid}` : path.join(dir, 'relay.sock');
  const server = await bridge(r.channel, address);
  const c = mcpClient({ TERMINUS_RELAY: address, CLAUDE_CODE_SESSION_ID: 'sess-claude' });
  try {
    const init = await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teste', version: '0' } });
    assert.equal(init.result.serverInfo.name, 'terminus');
    c.notify('notifications/initialized');
    const list = await c.call('tools/list', {});
    assert.deepEqual(list.result.tools.map((t) => t.name), ['terminus_peers', 'terminus_send', 'terminus_inbox', 'terminus_persona', 'terminus_open', 'terminus_close']);
    const peers = await c.call('tools/call', { name: 'terminus_peers', arguments: {} });
    assert.equal(peers.result.isError, false, peers.result.content[0].text);
    assert.match(peers.result.content[0].text, /Você é @orion-lider/);
    assert.match(peers.result.content[0].text, /@pagamentos — Codex, livre, pasta pagamentos/);
    const sent = await c.call('tools/call', { name: 'terminus_send', arguments: { to: '@pagamentos', message: 'A migração 0042 entrou.\nPode rodar as provas.' } });
    assert.equal(sent.result.isError, false, sent.result.content[0].text);
    assert.match(sent.result.content[0].text, /para @pagamentos \(Codex\) na fila do Terminus — chega agora/);
    await settle();
    assert.equal(r.svc.delivered.length, 1, 'o send dispara a entrega');
    assert.equal(r.svc.delivered[0].to, 'sess-codex');
    assert.match(r.svc.delivered[0].text, /^\[Terminus · mensagem de @orion-lider \(Claude Code\), grupo “Orion”\] A migração 0042 entrou\. ⏎ Pode rodar as provas\./);
    // de quem não está no grupo: recusada, com o motivo
    const bad = await c.call('tools/call', { name: 'terminus_send', arguments: { to: '@ninguem', message: 'oi' } });
    assert.equal(bad.result.isError, true);
    assert.match(bad.result.content[0].text, /não há @ninguem/);
    // gravado no disco, no formato do Electron
    await r.api.flush();
    const disk = JSON.parse(fs.readFileSync(r.relayPath, 'utf8'));
    assert.equal(disk.messages[0].status, 'delivered');
    assert.equal(disk.messages[0].via, 'digitada');
    assert.ok(disk.runs && typeof disk.runs === 'object');
    assert.ok(r.svc.ticks >= 2, 'o retrato é pedido de novo quando algo muda');
  } finally {
    c.close();
    server.close();
  }
});

test('quem pediu: o pid de quem conectou (o R1) sobe pelo processTree; sem ele, o who do pedido', async () => {
  const tree = { 777: { ppid: 4343 }, 888: { ppid: 5000 }, 5000: { ppid: 4242 } };
  const r = setup({ processTree: async (pids) => Object.fromEntries(pids.map((p) => [String(p), tree[p] ?? { ppid: null }])) });
  await r.api.sync();
  // o pedido diz ser de "a" (o CLAUDE_CODE_SESSION_ID herdado), mas quem conectou é filho de "b"
  const viaPid = await r.channel.ask({ v: 1, op: 'terminus_peers', args: {}, who: { claudeSession: 'a', ppid: 1 } }, 777).then(JSON.parse);
  assert.match(viaPid.text, /^Você é @b\./);
  // dois níveis acima
  const deeper = await r.channel.ask({ v: 1, op: 'terminus_peers', args: {}, who: { ppid: 1 } }, 888).then(JSON.parse);
  assert.match(deeper.text, /^Você é @a\./);
  // sem o pid do sistema: o who.ppid, e o id do Claude Code de reserva
  const byWho = await ask(r.channel, 'terminus_peers', {}, 'b');
  assert.match(byWho.text, /^Você é @b\./);
  const unknown = await r.channel.ask({ v: 1, op: 'terminus_peers', args: {}, who: { ppid: 31337 } }).then(JSON.parse);
  assert.match(unknown.error, /não reconheci de qual sessão/);
  // o pai fica guardado: o mesmo pid não pergunta de novo
  let asked = 0;
  const parentOf = makeParentOf(async () => (asked++, { 9: { ppid: 3 } }));
  assert.equal(await parentOf(9), 3);
  assert.equal(await parentOf(9), 3);
  assert.equal(asked, 1);
});

test('o pedido ilegível e a ferramenta desconhecida voltam com o erro, e a leitura do canal continua', async () => {
  const r = setup();
  await r.api.sync();
  // nos primeiros segundos (os grupos do G1 ainda carregando, ou sem retrato): "carregando", não "não reconheci"
  const groups = r.svc.groupsList;
  r.svc.groupsList = null;
  assert.match((await ask(r.channel, 'terminus_peers')).error, /ainda está carregando/);
  r.svc.groupsList = groups;
  const snap = r.svc.snap;
  r.svc.snap = null;
  assert.match((await ask(r.channel, 'terminus_peers')).error, /ainda está carregando/);
  r.svc.snap = snap;
  assert.deepEqual(JSON.parse(await r.channel.ask('não é json')), { error: 'pedido ilegível' });
  assert.match((await ask(r.channel, 'terminus_fly')).error, /ferramenta desconhecida: terminus_fly/);
  assert.match((await ask(r.channel, 'terminus_inbox')).text, /Nenhuma mensagem nova/);
});

// ── As regras do correio ──────────────────────────────────────────────────────────────────────────────────

test('as regras: fora do grupo, 15 s, repetida, 8 trocas sem o dono, e o "answered" zera a conta da dupla', async () => {
  const r = setup();
  await r.api.sync();
  r.svc.deliverAnswer = () => ({ retry: true, reason: 'ocupada' });
  // c está noutro grupo, sem ligação
  assert.match((await ask(r.channel, 'terminus_send', { to: '@c', message: 'oi' })).error, /não há @c nos seus grupos — dá para mandar a @b/);
  assert.equal((await ask(r.channel, 'terminus_send', { to: '@b', message: 'um' })).ok, true);
  assert.match((await ask(r.channel, 'terminus_send', { to: '@b', message: 'dois' })).error, /espere 15 s/);
  r.clock.t += MIN_GAP_MS;
  assert.match((await ask(r.channel, 'terminus_send', { to: '@b', message: 'um' })).error, /essa mesma mensagem já foi para @b há pouco/);
  r.clock.t += DUP_MS;
  // a dupla (a ↔ b) conta as trocas nas duas direções
  let sent = 1;
  for (let i = 0; sent < MAX_RUN; i++) {
    r.clock.t += MIN_GAP_MS;
    const from = i % 2 ? 'a' : 'b';
    assert.equal((await ask(r.channel, 'terminus_send', { to: from === 'a' ? '@b' : '@a', message: `troca ${i}` }, from)).ok, true);
    sent += 1;
  }
  r.clock.t += MIN_GAP_MS;
  assert.match((await ask(r.channel, 'terminus_send', { to: '@b', message: 'a nona' })).error, /já foram 8 trocas seguidas com @b sem o usuário no meio/);
  // o dono respondeu a "b" pelo cartão: a conta recomeça
  r.svc.emit('answered', { sessionId: 'b' });
  assert.equal((await ask(r.channel, 'terminus_send', { to: '@b', message: 'a nona' })).ok, true);
  // a mensagem longa demais
  r.clock.t += MIN_GAP_MS;
  assert.match((await ask(r.channel, 'terminus_send', { to: '@b', message: 'x'.repeat(6001) })).error, /o limite é 6000/);
});

test('a entrega: uma por vez, `retry` espera 5 s, 10 s…, o erro marca "não entregue", e expira em 2 h', async () => {
  const r = setup();
  await r.api.sync();
  r.svc.deliverAnswer = () => ({ retry: true, reason: 'esperando uma resposta do usuário' });
  await ask(r.channel, 'terminus_send', { to: '@b', message: 'primeira' });
  await settle();
  assert.deepEqual(r.svc.delivered.map((d) => d.to), ['b'], 'o send tenta já');
  r.clock.t += MIN_GAP_MS;
  // a de b para a: o tique do send tenta antes a primeira (passou o prazo dela), uma só
  await ask(r.channel, 'terminus_send', { to: '@a', message: 'de b' }, 'b');
  await settle();
  assert.deepEqual(r.svc.delivered.map((d) => d.to), ['b', 'b']);
  r.svc.delivered.length = 0;
  // a primeira espera 10 s agora; a de b vai no tique seguinte
  await r.api.tick();
  assert.deepEqual(r.svc.delivered.map((d) => d.to), ['a']);
  r.svc.delivered.length = 0;
  await r.api.tick();
  assert.deepEqual(r.svc.delivered, [], 'nada vai antes do prazo');
  r.clock.t += 5000;
  await r.api.tick();
  assert.deepEqual(r.svc.delivered.map((d) => d.to), ['a'], 'passados 5 s, a de b de novo');
  r.svc.delivered.length = 0;
  r.clock.t += 5000;
  await r.api.tick();
  assert.deepEqual(r.svc.delivered.map((d) => d.to), ['b'], 'passados 10 s, a primeira de novo');
  // agora entrega: uma por tique
  r.svc.deliverAnswer = () => ({ ok: true });
  r.clock.t += 60_000;
  r.svc.delivered.length = 0;
  await r.api.tick();
  assert.equal(r.svc.delivered.length, 1, 'uma por tique');
  await r.api.tick();
  assert.equal(r.svc.delivered.length, 2);
  const byText = (t) => r.api.timeline('g1').find((m) => m.text === t);
  assert.equal(byText('primeira').status, 'delivered');
  assert.equal(byText('de b').status, 'delivered');
  // o erro (sem como digitar) marca "não entregue"
  r.clock.t += MIN_GAP_MS;
  r.svc.deliverAnswer = () => ({ error: 'não achei a aba do Terminus da sessão' });
  await ask(r.channel, 'terminus_send', { to: '@b', message: 'sem aba' });
  await settle();
  assert.equal(byText('sem aba').status, 'failed');
  assert.equal(byText('sem aba').error, 'não achei a aba do Terminus da sessão');
  // e a que nunca pôde ir expira em 2 h
  r.svc.deliverAnswer = () => ({ retry: true });
  r.clock.t += MIN_GAP_MS;
  await ask(r.channel, 'terminus_send', { to: '@b', message: 'nunca' });
  await settle();
  r.clock.t += QUEUE_TTL_MS + 1;
  await r.api.tick();
  assert.equal(byText('nunca').status, 'expired');
  assert.match(byText('nunca').error, /2 h/);
});

test('o inbox dá por entregue o que leu, e a mensagem grande chega só pelo aviso', async () => {
  const r = setup();
  await r.api.sync();
  r.svc.deliverAnswer = () => ({ retry: true });
  const long = 'palavra '.repeat(Math.ceil((INLINE_MAX + 50) / 8)).trim();
  await ask(r.channel, 'terminus_send', { to: '@b', message: long });
  await settle();
  assert.match(r.svc.delivered[0].text, /Uma mensagem de \d+ caracteres: leia com a ferramenta terminus_inbox/);
  const inbox = await ask(r.channel, 'terminus_inbox', {}, 'b');
  assert.match(inbox.text, /^De @a \(Claude Code\), grupo Orion, /);
  const m = r.api.timeline('g1')[0];
  assert.equal(m.status, 'delivered');
  assert.equal(m.via, 'inbox');
  // lida: não digita mais, e o inbox seguinte vem vazio
  r.svc.delivered.length = 0;
  r.clock.t += 60_000;
  await r.api.tick();
  assert.equal(r.svc.delivered.length, 0);
  assert.equal((await ask(r.channel, 'terminus_inbox', {}, 'b')).text, 'Nenhuma mensagem nova.');
});

test('o grupo ligado: a mensagem cruza e aparece nas duas conversas, com ⇄ o nome do outro grupo', async () => {
  const g1 = { ...GROUP, linked: [{ groupId: 'g2', mode: 'leaders' }] };
  const g2 = { ...OTHER, linked: [{ groupId: 'g1', mode: 'leaders' }] };
  const r = setup({ groups: [g1, g2] });
  await r.api.sync();
  const sent = await ask(r.channel, 'terminus_send', { to: '@c', message: 'do Orion para a Loja' });
  assert.equal(sent.ok, true, sent.error);
  const view = r.svc.publish().relay;
  assert.equal(view.byGroup.g1[0].cross, 'Loja');
  assert.equal(view.byGroup.g2[0].cross, 'Orion');
  assert.equal(view.byGroup.g1[0].from, 'a');
  assert.equal(view.byGroup.g1[0].to, 'c');
});

test('o retrato: as últimas 40 de cada grupo, o texto até 600, o modo, o canal e o aviso; refeito só quando muda', async () => {
  const messages = Array.from({ length: 45 }, (_, i) => ({ id: `m${i}`, at: i, from: 'a', to: 'b', fromHandle: 'a', toHandle: 'b', fromAgent: 'claude', toAgent: 'claude', groupId: 'g1', groupName: 'Orion', text: 'y'.repeat(700), status: 'queued', error: null }));
  const v = relayView([GROUP, OTHER], (id, n) => messages.filter((m) => m.groupId === id).slice(-n));
  assert.equal(v.byGroup.g1.length, VIEW_LIMIT);
  assert.equal(v.byGroup.g1[0].id, 'm5');
  assert.equal(v.byGroup.g1[0].text.length, VIEW_TEXT);
  assert.equal(v.byGroup.g2, undefined, 'grupo sem conversa não entra');
  const r = setup();
  await r.api.sync();
  const a = r.svc.publish().relay;
  assert.equal(a.mode, 'owner');
  assert.equal(a.channel, 'open');
  assert.equal(a.note, null);
  assert.equal(r.svc.publish().relay, a, 'nada mudou: o mesmo objeto');
  await ask(r.channel, 'terminus_send', { to: '@b', message: 'nova' });
  const b = r.svc.publish().relay;
  assert.notEqual(b, a);
  assert.equal(b.byGroup.g1.length, 1);
});

// ── O espelho e o parado ──────────────────────────────────────────────────────────────────────────────────

test('o espelho: o canal NUNCA abre, nada se grava, e o relay.json do Electron (> 1 MiB) é lido para a conversa', async () => {
  const dir = tmpDir();
  const file = path.join(dir, 'relay.json');
  const messages = Array.from({ length: 300 }, (_, i) => ({ id: `e${i}`, at: 1000 + i, from: 'a', to: 'b', fromHandle: 'a', toHandle: 'b', fromAgent: 'claude', toAgent: 'codex', groupId: 'g1', groupName: 'Orion', text: `${i} ${'z'.repeat(5000)}`, status: i % 2 ? 'delivered' : 'queued', deliveredAt: null, readAt: null, error: null }));
  fs.writeFileSync(file, JSON.stringify({ messages, runs: {} }));
  assert.ok(fs.statSync(file).size > 1 << 20, 'o arquivo do Electron passa de 1 MiB');
  const r = setup({ mode: 'mirror', dir });
  await r.api.sync();
  await r.api.sync();
  assert.deepEqual(r.channel.calls.open, [], 'no espelho o relayOpen nunca é chamado');
  assert.equal(r.disk.writes.length, 0);
  const view = r.svc.publish().relay;
  assert.equal(view.mode, 'mirror');
  assert.equal(view.byGroup.g1.length, VIEW_LIMIT);
  assert.equal(view.byGroup.g1.at(-1).id, 'e299');
  assert.equal(view.byGroup.g1.at(-1).toAgent, 'codex');
  // as ferramentas e o sendAs são do Electron
  assert.match(r.api.sendAs(sess('a'), 'b', 'oi').error, /Terminus \(Electron\)/);
  assert.match((await r.api.request({ op: 'terminus_peers', who: { claudeSession: 'a' } })).error, /Terminus \(Electron\)/);
  assert.match((await r.svc.request('relay.request', { op: 'terminus_peers' })).error, /test/);
  // o timeline (o G5 lê para a nota de contexto) vem do Electron
  assert.equal(r.api.timeline('g1', 200).length, 200);
  // só relê quando o arquivo muda
  const reads = r.disk.reads.length;
  r.clock.t += MIRROR_MS;
  await r.api.sync();
  assert.equal(r.disk.reads.length, reads, 'o mesmo tamanho e a mesma hora: não lê de novo');
  messages.push({ ...messages[0], id: 'e300', at: 5000, text: 'nova do Electron' });
  fs.writeFileSync(file, JSON.stringify({ messages, runs: {} }));
  r.clock.t += MIRROR_MS;
  await r.api.sync();
  assert.equal(r.svc.publish().relay.byGroup.g1.at(-1).text, 'nova do Electron');
  // a entrega nunca roda no espelho
  await r.svc.task('correio: a entrega').fn({});
  assert.equal(r.svc.delivered.length, 0);
  // o arquivo do Electron fica byte a byte como ele o deixou
  const electronSha = fileSha(file);
  r.clock.t += MIRROR_MS;
  await r.api.sync();
  r.svc.emit('answered', { sessionId: 'a' });
  assert.equal(r.disk.writes.length, 0);
  assert.equal(fileSha(file), electronSha);
});

test('o espelho: arquivo ilegível ou que falta não quebra a conversa — fica o último que se leu, com o aviso', async () => {
  const dir = tmpDir();
  const file = path.join(dir, 'relay.json');
  const r = setup({ mode: 'mirror', dir });
  await r.api.sync();
  assert.deepEqual(r.svc.publish().relay.byGroup, {});
  fs.writeFileSync(file, JSON.stringify({ messages: [{ id: 'e1', at: 1, fromHandle: 'a', toHandle: 'b', groupId: 'g1', groupName: 'Orion', text: 'oi', status: 'queued' }], runs: {} }));
  r.clock.t += MIRROR_MS;
  await r.api.sync();
  assert.equal(r.svc.publish().relay.byGroup.g1.length, 1);
  fs.writeFileSync(file, '{"messages": [');
  r.clock.t += MIRROR_MS;
  await r.api.sync();
  const v = r.svc.publish().relay;
  assert.equal(v.byGroup.g1.length, 1, 'fica o último que se leu');
  assert.equal(v.note.kind, 'read');
  assert.equal(r.disk.writes.length, 0, 'nem o ilegível o espelho mexe');
});

test('o parado (Electron fechado, sem autoridade): mostra o último estado e nada roda', async () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, 'relay.json'), JSON.stringify({ messages: [{ id: 'e1', at: 1, fromHandle: 'a', toHandle: 'b', groupId: 'g1', groupName: 'Orion', text: 'oi', status: 'queued' }], runs: {} }));
  const r = setup({ mode: 'parked', dir });
  await r.api.sync();
  assert.equal(r.api.mode, 'parked');
  assert.deepEqual(r.channel.calls.open, []);
  assert.equal(r.svc.publish().relay.byGroup.g1[0].status, 'queued');
  await r.svc.task('correio: a entrega').fn({});
  assert.equal(r.svc.delivered.length, 0);
});

// ── O dono: o canal e o arquivo ───────────────────────────────────────────────────────────────────────────

test('o dono numa prova: o canal é o do config.json; o endereço do Electron é recusado e nunca aberto', async () => {
  const ok = setup();
  await ok.api.sync();
  assert.deepEqual(ok.channel.calls.open, [PROVA]);
  assert.equal(ok.api.status().channel.state, 'open');
  // a prova mal configurada com o canal do Electron (até com outra caixa de letra)
  const bad = setup({ relay: ELECTRON.toUpperCase() });
  await bad.api.sync();
  await bad.api.sync();
  assert.deepEqual(bad.channel.calls.open, [], 'o canal do Electron nunca é aberto daqui');
  assert.match(bad.api.status().channel.error, /canal do Terminus \(Electron\)/);
  assert.equal(bad.svc.publish().relay.note.kind, 'channel');
  // sem `relay` no config: sem canal, e o porquê
  const none = setup({ relay: null });
  await none.api.sync();
  assert.deepEqual(none.channel.calls.open, []);
  assert.match(none.api.status().channel.error, /não tem o `relay`/);
});

test('o dono na aposentadoria (adopted): o canal é o endereço do Electron (D2: nada se registra de novo)', async () => {
  const r = setup({ mode: 'adopted' });
  await r.api.sync();
  assert.deepEqual(r.channel.calls.open, [ELECTRON]);
});

test('ocupado: tenta de novo em 2 s, 4 s, 6 s… até 30 s, sem nunca tomar o nome; abre quando soltam', async () => {
  const channel = fakeChannel({ busy: 3 });
  const r = setup({ channel });
  await r.api.sync();
  assert.equal(r.api.status().channel.state, 'busy');
  await r.api.sync();
  assert.equal(channel.calls.open.length, 1, 'antes dos 2 s, não tenta');
  r.clock.t += 2000;
  await r.api.sync();
  assert.equal(channel.calls.open.length, 2);
  r.clock.t += 3999;
  await r.api.sync();
  assert.equal(channel.calls.open.length, 2, 'a segunda espera 4 s');
  r.clock.t += 1;
  await r.api.sync();
  r.clock.t += 6000;
  await r.api.sync();
  assert.equal(r.api.status().channel.state, 'open');
  assert.ok(r.svc.logs.some((l) => /ouvindo em .* \(na tentativa 4\)/.test(l)), r.svc.logs.join('\n'));
  assert.equal(r.svc.logs.filter((l) => /ocupado/.test(l)).length, 1, 'um aviso só no log');
  assert.deepEqual([1, 2, 3, 15, 16, 40].map(retryDelay), [2000, 4000, 6000, 30_000, RETRY_MAX_MS, RETRY_MAX_MS]);
  // e responde
  assert.equal((await ask(channel, 'terminus_inbox')).ok, true);
});

test('a volta do Electron (electron-back): o canal fecha na hora e o correio passa a só ler', async () => {
  const r = setup({ mode: 'adopted' });
  await r.api.sync();
  await ask(r.channel, 'terminus_send', { to: '@b', message: 'antes da volta' });
  await r.api.flush();
  r.svc.mode = modes.back();
  await r.api.sync();
  assert.equal(r.channel.open, null, 'o relayClose foi chamado');
  assert.ok(r.channel.calls.close >= 1);
  assert.equal(r.api.mode, 'mirror');
  assert.match(r.api.sendAs(sess('a'), 'b', 'oi').error, /Terminus \(Electron\)/);
  // a conversa continua à vista, agora lida do arquivo
  await r.api.sync();
  assert.equal(r.svc.publish().relay.byGroup.g1[0].text, 'antes da volta');
  assert.ok(r.svc.logs.some((l) => /canal fechado \(o modo não é mais o dono\)/.test(l)), r.svc.logs.join('\n'));
});

test('o relay.json do dono: gravado condicionado; mudou fora daqui → lê, junta e grava; o ilegível vai para .corrupt', async () => {
  const dir = tmpDir();
  const file = path.join(dir, 'relay.json');
  const theirs = { id: 'x1', at: 1_765_000_000_000 - 1000, from: 'b', to: 'a', fromHandle: 'b', toHandle: 'a', fromAgent: 'claude', toAgent: 'claude', groupId: 'g1', groupName: 'Orion', text: 'de outro escritor', status: 'queued', readAt: null };
  fs.writeFileSync(file, JSON.stringify({ messages: [theirs], runs: {} }));
  const r = setup({ dir });
  await r.api.sync();
  assert.equal(r.api.timeline('g1')[0].text, 'de outro escritor', 'o dono começa do arquivo');
  r.svc.deliverAnswer = () => ({ retry: true });
  await ask(r.channel, 'terminus_send', { to: '@b', message: 'daqui' });
  await r.api.flush();
  // outro escritor (não devia haver: a rede) marca a dele como entregue e põe uma nova
  const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
  disk.messages[0] = { ...disk.messages[0], status: 'delivered', via: 'inbox', readAt: 9 };
  disk.messages.push({ ...theirs, id: 'x2', at: r.clock.t + 1, text: 'outra de fora' });
  fs.writeFileSync(file, JSON.stringify(disk));
  r.clock.t += MIN_GAP_MS;
  await ask(r.channel, 'terminus_send', { to: '@b', message: 'depois' });
  await r.api.flush();
  const merged = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(merged.messages.map((m) => m.text), ['de outro escritor', 'daqui', 'outra de fora', 'depois']);
  assert.equal(merged.messages[0].status, 'delivered', 'o estado mais adiantado vence');
  assert.ok(r.svc.logs.some((l) => /mudou fora daqui: juntei 1 mensagem/.test(l)), r.svc.logs.join('\n'));
  // ilegível: guardado ao lado antes de qualquer gravação por cima
  const dir2 = tmpDir();
  fs.writeFileSync(path.join(dir2, 'relay.json'), '{"messages": [ quebrado');
  const r2 = setup({ dir: dir2 });
  await r2.api.sync();
  const aside = fs.readdirSync(dir2).find((f) => f.startsWith('relay.json.corrupt-'));
  assert.ok(aside, fs.readdirSync(dir2).join(', '));
  assert.equal(fs.readFileSync(path.join(dir2, aside), 'utf8'), '{"messages": [ quebrado');
  await ask(r2.channel, 'terminus_send', { to: '@b', message: 'recomeço' });
  await r2.api.flush();
  assert.equal(parseStore(fs.readFileSync(path.join(dir2, 'relay.json'), 'utf8')).messages[0].text, 'recomeço');
});

test('o arquivo: grande demais não se lê nem se grava por cima, e o canal só abre depois de ler', async () => {
  const host = { fileInfo: async () => ({ size: 17 << 20, mtime: 1 }), readTail: async () => '', writeFileIf: async () => assert.fail('não grava') };
  const f = createRelayFile({ path: '/x/relay.json', host });
  const r = await f.load();
  assert.equal(r.ok, false);
  assert.match(r.error, /passa de 16 MB/);
  const channel = fakeChannel();
  const s = setup({ channel, disk: { ...fakeDisk(), fileInfo: host.fileInfo, readTail: host.readTail } });
  await s.api.sync();
  assert.deepEqual(channel.calls.open, [], 'sem o arquivo lido, o canal não abre');
  assert.equal(s.svc.publish().relay.note.kind, 'read');
});

test('mergeStores: entram as que faltam, na ordem; a mesma fica com o estado mais adiantado; as duplas, a mais recente', () => {
  const ours = { messages: [{ id: 'a', at: 1, status: 'queued' }, { id: 'c', at: 3, status: 'delivered', readAt: null }], runs: { 'x|y': { count: 2, lastAt: 10 } } };
  const added = mergeStores(ours, { messages: [{ id: 'b', at: 2, status: 'queued' }, { id: 'a', at: 1, status: 'delivered', via: 'inbox' }, { id: 'c', at: 3, status: 'queued', readAt: 7 }], runs: { 'x|y': { count: 1, lastAt: 5 }, 'p|q': { count: 1, lastAt: 1 } } });
  assert.equal(added, 1);
  assert.deepEqual(ours.messages.map((m) => [m.id, m.status]), [['a', 'delivered'], ['b', 'queued'], ['c', 'delivered']]);
  assert.equal(ours.messages[2].readAt, 7);
  assert.deepEqual(ours.runs['x|y'], { count: 2, lastAt: 10 });
  assert.ok(ours.runs['p|q']);
  const big = { messages: Array.from({ length: KEEP }, (_, i) => ({ id: `o${i}`, at: i, status: 'queued' })), runs: {} };
  mergeStores(big, { messages: [{ id: 'novo', at: 99_999, status: 'queued' }] });
  assert.equal(big.messages.length, KEEP);
  assert.equal(big.messages.at(-1).id, 'novo');
});

// ── Os prazos, o líder e o serviço refeito ────────────────────────────────────────────────────────────────

test('os prazos: a resposta que chega depois dos 15 s do R1 vai para o log, e o canal segue atendendo', async () => {
  const r = setup();
  let release;
  r.svc.leader = { terminus_close: () => new Promise((resolve) => (release = resolve)) };
  await r.api.sync();
  const slow = ask(r.channel, 'terminus_close', { to: '@b', resumo: 'feito' });
  await settle();
  const id = r.channel.lastId();
  r.channel.expire(id);
  assert.match((await slow).error, /não respondeu a tempo/);
  // enquanto o líder fecha o ajudante, os outros pedidos não esperam por ele
  assert.equal((await ask(r.channel, 'terminus_inbox', {}, 'b')).ok, true);
  release({ ok: true, text: 'fechado' });
  await settle();
  assert.ok(r.svc.logs.some((l) => /a resposta a terminus_close chegou tarde/.test(l)), r.svc.logs.join('\n'));
});

test('as ferramentas do líder: lidas na hora do pedido (a parte `leader` liga depois); o ok pede retrato novo', async () => {
  const r = setup();
  await r.api.sync();
  assert.match((await ask(r.channel, 'terminus_persona', { to: '@b', persona: 'testes' })).error, /não está disponível/);
  const seen = [];
  r.svc.leader = {
    status: (me) => (me.id === 'a' ? 'Pedidos seus esperando o dono: 1.' : null),
    terminus_persona: async (me, args) => (seen.push([me.id, args]), { ok: true, text: 'feito' }),
    terminus_open: async () => ({ error: 'só o líder' }),
  };
  const ticks = r.svc.ticks;
  assert.deepEqual(await ask(r.channel, 'terminus_persona', { to: '@b', persona: 'testes' }), { ok: true, text: 'feito' });
  assert.deepEqual(seen, [['a', { to: '@b', persona: 'testes' }]]);
  assert.ok(r.svc.ticks > ticks);
  assert.deepEqual(await ask(r.channel, 'terminus_open', {}, 'b'), { error: 'só o líder' });
  assert.match((await ask(r.channel, 'terminus_peers')).text, /\n\nPedidos seus esperando o dono: 1\.$/);
  assert.doesNotMatch((await ask(r.channel, 'terminus_peers', {}, 'b')).text, /Pedidos/);
  // a tarefa do líder ao ajudante (o G5), em nome dele, entregue já
  const sent = r.api.sendAs(sess('a', { pid: 4242 }), 'b', 'A sua tarefa: revisar o login.');
  assert.equal(sent.ok, true);
  await settle();
  assert.equal(r.api.timeline('g1').at(-1).fromHandle, 'a');
  assert.equal(r.svc.delivered.at(-1).to, 'b');
});

test('o serviço refeito (o código do mod foi salvo): o que ainda chega ao velho vai ao novo; o velho não lê mais', async () => {
  const r = setup();
  await r.api.sync();
  const forwarded = [];
  r.svc.emit('retired', { relay: { request: async (req) => (forwarded.push(req.op), { ok: true, text: 'do novo' }) } });
  // o item que a leitura velha já pegou (ou pega) é atendido pelo serviço novo
  assert.deepEqual(await ask(r.channel, 'terminus_peers'), { ok: true, text: 'do novo' });
  assert.deepEqual(forwarded, ['terminus_peers']);
  // e o velho não faz mais nada
  await r.api.sync();
  await r.svc.task('correio: a entrega').fn({});
  assert.equal(r.svc.delivered.length, 0);
});

test('a leitura do canal: uma por anfitriã; o canal fechado por fora reabre na volta seguinte', async () => {
  const r = setup();
  await r.api.sync();
  assert.equal(r.api.status().channel.reading, true);
  r.channel.deps.close();
  await settle();
  assert.equal(r.api.status().channel.reading, false);
  await r.api.sync();
  assert.equal(r.api.status().channel.state, 'open');
  assert.equal(r.channel.calls.open.length, 2);
  assert.equal((await ask(r.channel, 'terminus_inbox')).ok, true);
});

test('os pedidos de teste (só com test: true): relay.send e relay.request; o status', async () => {
  const r = setup();
  await r.api.sync();
  const sent = await r.svc.request('relay.send', { from: 'a', to: '@b', text: 'pelo terminus.op' });
  assert.equal(sent.ok, true);
  const peers = await r.svc.request('relay.request', { op: 'terminus_peers', who: { claudeSession: 'b' } });
  assert.match(peers.text, /^Você é @b\./);
  const st = await r.svc.request('relay.status');
  assert.equal(st.mode, 'owner');
  assert.equal(st.messages, 1);
  assert.equal(st.channel.address, PROVA);
  const tl = await r.svc.request('relay.timeline', { groupId: 'g1' });
  assert.equal(tl[0].text, 'pelo terminus.op');
  // a entrega periódica roda a cada TICK_MS (o setInterval do Electron)
  assert.equal(r.svc.task('correio: a entrega').ms, TICK_MS);
});

test('createRelayHost puro: o texto da entrega é o deliveryText do Electron, e o "chega" diz o estado da sessão', async () => {
  const sessions = [sess('a', { pid: 1 }), sess('b', { pid: 2, state: 'busy' })];
  const delivered = [];
  const h = createRelayHost({ sessions: () => sessions, groups: () => [GROUP], deliver: async (s, text) => (delivered.push(text), { retry: true }), now: () => 1000 });
  const who = (id) => ({ claudeSession: id, ppid: 999 });
  const r = await h.request({ op: 'terminus_send', args: { to: 'b', message: 'oi' }, who: who('a') });
  assert.match(r.text, /ela está trabalhando: chega assim que puder receber/);
  await settle();
  assert.equal(delivered[0], deliveryText(h.core.data.messages[0]));
  sessions[1].state = 'waiting';
  const r2 = await createRelayHost({ sessions: () => sessions, groups: () => [GROUP], deliver: async () => ({ ok: true }) }).request({ op: 'terminus_send', args: { to: 'b', message: 'oi' }, who: who('a') });
  assert.match(r2.text, /ela espera o usuário: chega quando ele responder/);
});
