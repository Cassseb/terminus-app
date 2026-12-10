// Terminus (S8): a parte `usage` — units/usage-core.js — numa casa de mentira (uma pasta temporária, com as pastas do
// Electron, a credencial do Claude Code fictícia e uma prova), com um serviço, um motor e uma Anthropic de mentira:
//  - no espelho (o Electron aberto) e parado, ela não faz nada: nenhuma consulta, nenhuma leitura da credencial,
//    nenhum arquivo novo ou mudado (o sha256 de cada arquivo da casa igual);
//  - no dono, consulta como o Electron (o mesmo pedido, no máximo uma por minuto, a statusline fresca cala, a espera
//    do 429 dobrando e gravada, o token vencido não sai, a troca de conta) e grava o state.json no formato dele, sem
//    perder o resto do arquivo nem o apelido gravado no meio;
//  - numa prova, uma consulta ao vivo, gravada; depois só a reprodução.
// As contas (lib/oauth.js) têm os testes do Electron em terminus-tests/electron/oauth.test.mjs; os dois do fetchUsage
// e os dois da troca de conta de lá estão aqui (com o `credential` e com nomes fictícios).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createUsage, withSample, withPhase, appFetch, userAgentFor, CHECK_EVERY_MS, HISTORY_SAVE_MS, REPLAY_NAME } from '../defaults/mods/terminus/units/usage-core.js';
import { fetchUsage, tokenTag, forAccountChange, credentialLagging, applyResult, shouldFetch, USAGE_URL } from '../defaults/mods/terminus/lib/oauth.js';
import { createPaths } from '../defaults/mods/terminus/paths.js';
import { decideMode } from '../defaults/mods/terminus/mode.js';
import { weekPhase } from '../defaults/mods/terminus/lib/snapshot.js';

const made = [];
after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const HOUR = 3600_000;
const TOKEN = 'tok-ficticio-de-teste';
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

/** O que o servidor de uso responde (o formato que o oauth.mjs fixa por teste). */
const usageBody = (five = 33, week = 70) => ({
  limits: [
    { kind: 'session', percent: five, resets_at: new Date(NOW + 2 * HOUR).toISOString() },
    { kind: 'weekly_all', percent: week, resets_at: new Date(NOW + 3 * 24 * HOUR).toISOString() },
  ],
});

/** Uma casa de mentira: as pastas do Electron com o state.json dele, a credencial e uma prova vazia. */
function home({ credential = { claudeAiOauth: { accessToken: TOKEN, expiresAt: NOW + 10 * HOUR } }, state = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-usage-'));
  made.push(root);
  const where = createPaths({ home: root });
  const electron = where.forMode(null);
  fs.mkdirSync(electron.stateDir, { recursive: true });
  fs.mkdirSync(electron.dataDir, { recursive: true });
  const st = state ?? {
    oauth: { status: 'ok', observedAt: NOW - HOUR, windows: [{ id: 'five_hour', label: '5h', used: 10, resetsAt: NOW + HOUR }], lastAttemptAt: NOW - HOUR, accountId: 'id-ana' },
    accountPhases: {},
    placement: { displayId: 7 },
    prefs: { machine: true },
    look: { layout: 'notch', theme: 'dark' },
    setup: { items: [] },
    limitHistory: {},
    quickReplies: ['Pode seguir.'],
    nicknames: { s1: { name: 'loja', at: NOW - HOUR } },
    resetNoticeKey: null,
  };
  fs.writeFileSync(electron.electronState, JSON.stringify(st, null, 2));
  fs.writeFileSync(electron.ledger, '{"v":1,"files":{},"buckets":{}}');
  fs.mkdirSync(path.dirname(electron.credentials), { recursive: true });
  if (credential) fs.writeFileSync(electron.credentials, JSON.stringify(credential));
  const prova = path.join(root, 'terminus-herdr', 'prova9');
  fs.mkdirSync(path.join(prova, 'dados'), { recursive: true });
  return { root, where, electron, prova, dataDir: path.join(prova, 'dados') };
}

/** O sha256 de cada arquivo da casa (para provar que nada mudou nem apareceu). */
function snapshotOf(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[path.relative(dir, p)] = sha(fs.readFileSync(p));
    }
  };
  walk(dir);
  return out;
}

/** O disco do Node com as regras do app: o writeTextFile só grava se o arquivo ainda é o esperado (null cria). */
function diskHost(w) {
  return {
    readTail: async (p, bytes) => {
      try {
        const buf = fs.readFileSync(p);
        return buf.length <= bytes ? buf.toString('utf8') : buf.subarray(buf.length - bytes).toString('utf8');
      } catch {
        return null;
      }
    },
    fileInfo: async (p) => {
      try {
        const s = fs.statSync(p);
        return { size: s.size, mtime: Math.floor(s.mtimeMs) };
      } catch {
        return null;
      }
    },
    write: async (p, text, expected) => {
      w.writes.push(p);
      w.beforeWrite?.(p);
      const cur = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
      if (cur !== expected) throw new Error('The file changed outside Herdr. Reload before saving; your draft is still here.');
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, text);
      return null;
    },
  };
}

/**
 * O mundo: o serviço (o modo, o io do modo, o retrato, o motor) e o app (o disco, a Anthropic, o relógio). `responses`:
 * o que o servidor de uso responde, na ordem ({ status, body }); acabou, repete o último.
 */
function world(h, { mode = 'mirror', config = null, responses = [{ status: 200, body: usageBody() }], account = { id: 'id-ana', name: 'Ana' } } = {}) {
  const w = { now: NOW, writes: [], fetches: [], reads: [], logs: [], tasks: [], handlers: new Map(), listeners: new Map(), ticks: 0, owned: [], statusNow: 0, responses: [...responses] };
  w.account = account;
  w.foreignAt = [];
  w.feeds = [];
  w.snap = { sessions: [], limits: null };
  w.setMode = (name, cfg = config) => {
    w.config = cfg;
    w.mode =
      name === 'mirror' ? decideMode({ config: null, electronOpen: true })
      : name === 'parked' ? decideMode({ config: null, electronOpen: false })
      : name === 'adopted' ? decideMode({ config: { authority: 'app' }, electronOpen: false })
      : decideMode({ config: { dataDir: h.dataDir, test: true, ...(cfg ?? {}) }, electronOpen: true });
    w.paths = h.where.forMode(w.mode);
    w.listeners.get('mode')?.(w.mode);
  };
  w.engine = {
    setOwnState: (fn) => w.owned.push(fn),
    feeds: () => w.feeds,
    account: async () => w.account,
    statusNow: () => {
      w.statusNow += 1;
    },
    foreignWrite: (at) => w.foreignAt.push(at),
  };
  w.svc = {
    log: (l) => w.logs.push(l),
    on: (n, f) => w.listeners.set(n, f),
    emit: () => {},
    every: (ms, fn, name) => w.tasks.push({ ms, fn, name }),
    handle: (n, f) => w.handlers.set(n, f),
    tickNow: () => {
      w.ticks += 1;
    },
    sleep: async () => {},
    get mode() {
      return w.mode;
    },
    get config() {
      return w.config;
    },
    get io() {
      return { paths: w.paths, join: (...p) => h.where.join(...p) };
    },
    get snap() {
      return w.snap;
    },
    get engine() {
      return w.engine;
    },
  };
  w.setMode(mode, config);
  w.api = createUsage(w.svc, {
    now: () => w.now,
    readText: async (p) => {
      w.reads.push(p);
      try {
        return fs.readFileSync(p, 'utf8');
      } catch {
        return null;
      }
    },
    fileHost: diskHost(w),
    writeText: async (p, text) => diskHost(w).write(p, text, null),
    fetch: async (url, o) => {
      w.fetches.push({ url, headers: { ...o.headers } });
      w.beforeAnswer?.();
      const r = w.responses.length > 1 ? w.responses.shift() : w.responses[0];
      return { status: r.status, ok: r.status >= 200 && r.status < 300, json: async () => r.body ?? null };
    },
    run: async () => ({ code: 1, stdout: '' }),
    // o prazo de 15 s da consulta nunca vence aqui (o relógio do teste é o `now`)
    timer: () => new Promise(() => {}),
    platform: 'win32',
    userAgent: userAgentFor('win32', '0.1.21'),
  });
  w.task = () => w.tasks.find((t) => t.name === 'uso');
  /** Uma volta do `setInterval` de 10 s do Electron: o relógio anda, a conta e a consulta. */
  w.step = async (ms = CHECK_EVERY_MS) => {
    w.now += ms;
    await w.task().fn();
    await w.api.settle();
  };
  w.credentialReads = () => w.reads.filter((p) => p === h.electron.credentials || p.endsWith('.credentials.json')).length;
  w.state = () => JSON.parse(fs.readFileSync(w.paths.electronState, 'utf8'));
  w.lastOwned = () => w.owned[w.owned.length - 1];
  return w;
}

// ── o espelho: nada ──────────────────────────────────────────────────────────────────────────────

test('no espelho (o Electron aberto) e parado, a parte não consulta, não lê a credencial e não grava nada', async () => {
  for (const mode of ['mirror', 'parked']) {
    const h = home();
    const before = snapshotOf(h.root);
    const w = world(h, { mode });
    assert.equal(w.task().ms, CHECK_EVERY_MS, 'o ritmo do Electron: a cada 10 s');
    for (let i = 0; i < 40; i++) {
      await w.step();
      // o retrato chega com limites a cada volta, e o histórico não se mexe
      w.listeners.get('snapshot')({ sessions: [], limits: { observedAt: w.now - 1000, stale: false, windows: [{ id: 'five_hour', used: i, resetsAt: NOW + 4 * HOUR, rolled: false }] } });
    }
    const r = await w.handlers.get('usage.refresh')();
    assert.ok(r.error, 'o "Atualizar agora" é do Electron');
    assert.equal(w.fetches.length, 0, `${mode}: nenhuma consulta à Anthropic`);
    assert.equal(w.credentialReads(), 0, `${mode}: a credencial nem é lida`);
    assert.equal(w.writes.length, 0, `${mode}: nada gravado`);
    assert.deepEqual(snapshotOf(h.root), before, `${mode}: os arquivos da casa com o mesmo sha256, e nenhum novo`);
    assert.ok(!w.owned.some((fn) => typeof fn === 'function'), `${mode}: o motor segue lendo o state.json do Electron`);
    assert.equal(w.api.status().active, false);
  }
});

test('o Electron abre no meio da consulta: nada se aplica nem se grava, e a parte para', async () => {
  const h = home();
  const w = world(h, { mode: 'adopted' });
  const before = fs.readFileSync(h.electron.electronState, 'utf8');
  w.beforeAnswer = () => w.setMode('mirror');
  await w.step();
  assert.equal(w.fetches.length, 1);
  assert.equal(fs.readFileSync(h.electron.electronState, 'utf8'), before, 'o state.json do Electron como estava');
  assert.equal(w.api.status().active, false);
  assert.equal(w.lastOwned(), null, 'o motor volta a ler o arquivo do Electron');
  for (let i = 0; i < 20; i++) await w.step();
  assert.equal(w.fetches.length, 1, 'e não consulta mais');
});

test('na aposentadoria, o Electron volta e consulta: a parte vê no state.json, para sem consultar nem gravar por cima, e avisa o motor', async () => {
  const h = home();
  const w = world(h, { mode: 'adopted' });
  await w.step();
  assert.equal(w.fetches.length, 1);
  // o Electron abriu de novo: carregou o state.json, consultou e gravou o dele
  const theirs = w.state();
  theirs.oauth = { ...theirs.oauth, lastAttemptAt: w.now + 30_000, windows: [{ id: 'five_hour', label: '5h', used: 55, resetsAt: NOW + HOUR }] };
  fs.writeFileSync(h.electron.electronState, JSON.stringify(theirs, null, 2));
  const written = fs.readFileSync(h.electron.electronState, 'utf8');
  for (let i = 0; i < 6; i++) await w.step();
  assert.equal(w.fetches.length, 1, 'nunca em dobro: a consulta seguinte não sai');
  assert.equal(fs.readFileSync(h.electron.electronState, 'utf8'), written, 'o state.json do Electron como ele gravou');
  assert.equal(w.foreignAt.length, 1, 'o motor fica sabendo (o Electron conta como aberto)');
  assert.equal(w.api.status().active, false);
  assert.ok(w.logs.some((l) => /outro programa consultou e gravou o state\.json/.test(l)));
  // o modo continua dono por um instante (o motor ainda não publicou): a parte espera um minuto antes de ligar de novo
  assert.equal(w.api.status().counts.foreign, 1);
});

// ── o dono ───────────────────────────────────────────────────────────────────────────────────────

test('no dono (aposentadoria): o pedido do Electron, e o state.json dele com o oauth e as fases, sem perder o resto', async () => {
  const h = home();
  const original = JSON.parse(fs.readFileSync(h.electron.electronState, 'utf8'));
  const w = world(h, { mode: 'adopted', account: { id: 'id-bia', name: 'Bia' } });
  await w.step();
  assert.equal(w.fetches.length, 1);
  const { url, headers } = w.fetches[0];
  assert.equal(url, USAGE_URL);
  assert.deepEqual(Object.keys(headers).sort(), ['Accept', 'Authorization', 'User-Agent', 'anthropic-beta']);
  assert.equal(headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(headers['anthropic-beta'], 'oauth-2025-04-20');
  assert.equal(headers['User-Agent'], 'terminus-app/0.1.21 (Windows)');
  // o state.json do Electron: o oauth e as fases novos; o resto igual, na mesma ordem, com 2 espaços
  const text = fs.readFileSync(h.electron.electronState, 'utf8');
  assert.ok(text.startsWith('{\n  "oauth": {'), 'o formato do stateJson() do Electron');
  const st = JSON.parse(text);
  assert.deepEqual(Object.keys(st), Object.keys(original));
  for (const k of ['placement', 'prefs', 'look', 'setup', 'quickReplies', 'nicknames', 'resetNoticeKey']) assert.deepEqual(st[k], original[k], k);
  assert.equal(st.oauth.status, 'ok');
  assert.equal(st.oauth.accountId, 'id-bia');
  assert.equal(st.oauth.tokenTag, tokenTag(TOKEN));
  assert.ok(!text.includes(TOKEN), 'o token nunca vai para o arquivo');
  assert.deepEqual(st.oauth.windows.map((x) => [x.id, x.used]), [['five_hour', 33], ['seven_day', 70]]);
  assert.equal(st.accountPhases['id-bia'].phase, weekPhase(NOW + 3 * 24 * HOUR));
  assert.equal(st.accountPhases['id-bia'].name, 'Bia');
  // o motor recebe o estado da memória (o rebuild do Electron), e o relê a cada retrato
  const own = w.lastOwned()();
  assert.equal(own.oauth.status, 'ok');
  assert.ok(w.ticks >= 1);
  // nunca mais de uma por minuto
  for (let i = 0; i < 5; i++) await w.step();
  assert.equal(w.fetches.length, 1, 'a 2ª só depois de um minuto');
  await w.step();
  assert.equal(w.fetches.length, 2);
});

test('429: espera 60 s, depois 120 s (dobrando até 15 min), e a espera fica gravada; o sucesso zera', async () => {
  const h = home();
  const w = world(h, { mode: 'adopted', responses: [{ status: 429 }, { status: 429 }, { status: 200, body: usageBody(40) }] });
  await w.step(0);
  assert.equal(w.fetches.length, 1);
  let st = w.state().oauth;
  assert.equal(st.status, 'rateLimited');
  assert.equal(st.consecutive429, 1);
  assert.equal(st.backoffUntil, NOW + 60_000);
  for (let i = 0; i < 5; i++) await w.step();
  assert.equal(w.fetches.length, 1, 'dentro da espera, nada');
  await w.step();
  assert.equal(w.fetches.length, 2);
  st = w.state().oauth;
  assert.equal(st.consecutive429, 2);
  assert.equal(st.backoffUntil, w.now + 120_000);
  for (let i = 0; i < 11; i++) await w.step();
  assert.equal(w.fetches.length, 2);
  await w.step();
  assert.equal(w.fetches.length, 3);
  st = w.state().oauth;
  assert.equal(st.status, 'ok');
  assert.equal(st.consecutive429, 0);
  assert.equal(st.backoffUntil, null);
});

test('o token vencido não sai da máquina; sem credencial pede login; 401 é login, 403 é recusa (o fetchUsage com o `credential`)', async () => {
  const h = home({ credential: { claudeAiOauth: { accessToken: TOKEN, expiresAt: NOW - 1 } } });
  const w = world(h, { mode: 'adopted' });
  await w.step();
  assert.equal(w.fetches.length, 0, 'o token vencido não é enviado');
  assert.equal(w.state().oauth.status, 'expired');
  const h2 = home({ credential: null });
  const w2 = world(h2, { mode: 'adopted' });
  await w2.step();
  assert.equal(w2.fetches.length, 0);
  assert.equal(w2.state().oauth.status, 'needsAuth');
  // as respostas, pelo fetchUsage que a parte usa (o mesmo pedido, a credencial entregue)
  const cred = async () => ({ token: 'x', expiresAt: NOW + HOUR });
  const resp = (status) => async () => ({ status, ok: false, headers: { get: () => '0' }, json: async () => null });
  assert.deepEqual(await fetchUsage({ now: NOW, userAgent: 't', credential: cred, fetchImpl: resp(429) }), { kind: 'rateLimited', retryAfter: 0 });
  assert.equal((await fetchUsage({ now: NOW, userAgent: 't', credential: cred, fetchImpl: resp(401) })).kind, 'needsAuth');
  assert.equal((await fetchUsage({ now: NOW, userAgent: 't', credential: cred, fetchImpl: resp(403) })).kind, 'accessDenied');
  assert.match((await fetchUsage({ now: NOW, userAgent: 't', credential: cred, fetchImpl: resp(503) })).message, /HTTP 503/);
});

test('o servidor de uso fora (5xx): vale a leitura de antes, e o status do Claude é olhado já', async () => {
  const h = home();
  const w = world(h, { mode: 'adopted', responses: [{ status: 503 }] });
  await w.step();
  const st = w.state().oauth;
  assert.equal(st.status, 'error');
  assert.equal(st.windows.length, 1, 'a leitura boa de antes fica');
  assert.equal(w.statusNow, 1);
});

test('a statusline de uma sessão trabalhando, fresca (30 s), cala a consulta; parada, não', async () => {
  const h = home();
  const w = world(h, { mode: 'adopted' });
  w.snap = { sessions: [{ id: 's1', state: 'busy' }] };
  w.feeds = [{ receivedAt: NOW + CHECK_EVERY_MS - 5000, payload: { session_id: 's1', rate_limits: { five_hour: { used_percentage: 10 } } } }];
  await w.step();
  assert.equal(w.fetches.length, 0);
  // a mesma sessão parada: o número dela é velho, a consulta roda
  w.snap = { sessions: [{ id: 's1', state: 'idle' }] };
  await w.step();
  assert.equal(w.fetches.length, 1);
});

test('troca de conta: a espera da conta de antes não prende a nova; a credencial ainda da conta de antes espera o /login', async () => {
  // as contas e os tokens são fictícios
  const h = home({ state: { oauth: {}, accountPhases: {}, limitHistory: {} } });
  const w = world(h, { mode: 'adopted', account: { id: 'id-ana', name: 'Ana' }, responses: [{ status: 429 }, { status: 200, body: usageBody(5, 20) }] });
  await w.step();
  assert.equal(w.state().oauth.status, 'rateLimited');
  // a troca: o ~/.claude.json já é da Bia, mas a credencial ainda é a da Ana — e a última leitura boa era da Ana
  w.api.state().oauth.accountId = 'id-ana';
  w.api.state().oauth.tokenTag = tokenTag(TOKEN);
  w.account = { id: 'id-bia', name: 'Bia' };
  await w.step();
  assert.equal(w.fetches.length, 1, 'com a credencial da conta de antes, não consulta');
  assert.ok(w.logs.some((l) => /conta: Ana → Bia/.test(l)));
  assert.ok(w.logs.some((l) => /credencial ainda é a da conta anterior/.test(l)));
  // o /login termina: a credencial nova; a espera do 429 (da conta de antes) não prende, nem o minuto entre consultas
  fs.writeFileSync(h.electron.credentials, JSON.stringify({ claudeAiOauth: { accessToken: 'tok-ficticio-da-bia', expiresAt: NOW + 10 * HOUR } }));
  await w.step(1000);
  assert.equal(w.fetches.length, 2);
  assert.equal(w.state().oauth.accountId, 'id-bia');
  assert.equal(w.state().oauth.tokenTag, tokenTag('tok-ficticio-da-bia'));
  // as regras puras, como nos testes do Electron
  const velha = applyResult({ accountId: 'ana' }, { kind: 'rateLimited', retryAfter: 300 }, NOW);
  assert.equal(shouldFetch(velha, { now: NOW + 60e3, statuslineAt: null, force: true }), false);
  assert.equal(shouldFetch(forAccountChange(velha), { now: NOW + 1e3, statuslineAt: null }), true);
  const tag = tokenTag('token-da-ana');
  assert.equal(tag.length, 12);
  assert.ok(!tag.includes('token'), 'a marca não revela o token');
  assert.equal(credentialLagging({ accountId: 'ana', tokenTag: tag }, { accountId: 'bia', tag }), true);
  assert.equal(credentialLagging({ accountId: 'ana', tokenTag: tag }, { accountId: 'bia', tag: tokenTag('token-da-bia') }), false);
  assert.equal(credentialLagging({ accountId: 'ana' }, { accountId: 'bia', tag }), false);
});

test('a marca da credencial (tokenTag) é a do Electron: o sha256 do token, 12 letras', () => {
  assert.equal(tokenTag(TOKEN), sha(TOKEN).slice(0, 12));
  assert.equal(tokenTag('çã€'), sha('çã€').slice(0, 12));
});

test('o histórico dos limites: uma leitura quando o número muda, por conta, gravado no máximo a cada 2 min; a janela que virou sai', async () => {
  const h = home({ state: { oauth: {}, accountPhases: {}, limitHistory: { 'id-velha': { five_hour: { resetsAt: NOW - 2 * HOUR, samples: [[NOW - 3 * HOUR, 50]] } } } } });
  const w = world(h, { mode: 'adopted' });
  await w.step();
  const limits = (used, at) => ({ observedAt: at, stale: false, windows: [{ id: 'five_hour', used, resetsAt: NOW + 4 * HOUR, rolled: false }, { id: 'seven_day', used: 70, resetsAt: NOW + 3 * 24 * HOUR, rolled: false }] });
  const first = w.api.state().limitHistory;
  w.listeners.get('snapshot')({ limits: limits(30, w.now) });
  const second = w.api.state().limitHistory;
  assert.notEqual(second, first, 'o histórico mudado é outro objeto (o motor refaz a fatia de cada sessão)');
  assert.deepEqual(second['id-ana'].five_hour.samples, [[w.now, 30]]);
  assert.ok(!('id-velha' in second), 'a janela que virou há mais de 1 h sai');
  await w.api.settle();
  assert.deepEqual(w.state().limitHistory['id-ana'].five_hour.samples, [[w.now, 30]]);
  // o mesmo número: nada; outro número logo depois: na memória, mas o arquivo espera os 2 min
  w.now += 30_000;
  w.listeners.get('snapshot')({ limits: limits(30, w.now) });
  assert.equal(w.api.state().limitHistory, second);
  w.now += 30_000;
  w.listeners.get('snapshot')({ limits: limits(31, w.now) });
  await w.api.settle();
  assert.equal(w.api.state().limitHistory['id-ana'].five_hour.samples.length, 2);
  assert.equal(w.state().limitHistory['id-ana'].five_hour.samples.length, 1);
  w.now += HISTORY_SAVE_MS;
  w.listeners.get('snapshot')({ limits: limits(32, w.now) });
  await w.api.settle();
  assert.equal(w.state().limitHistory['id-ana'].five_hour.samples.length, 3);
  // leitura velha (stale) não entra
  w.listeners.get('snapshot')({ limits: { ...limits(90, w.now), stale: true } });
  assert.equal(w.api.state().limitHistory['id-ana'].five_hour.samples.length, 3);
});

test('as contas puras do histórico e das fases (withSample, withPhase)', () => {
  const lim = (used, at, resetsAt = NOW + HOUR) => ({ observedAt: at, stale: false, windows: [{ id: 'five_hour', used, resetsAt, rolled: false }] });
  const a = withSample({}, 'k', lim(10, NOW), NOW);
  assert.equal(a.changed, true);
  // o limite redefinido no meio da janela (caiu 3 pontos ou mais)
  const b = withSample(a.history, 'k', lim(2, NOW + 60_000), NOW + 60_000);
  assert.deepEqual(b.dropped, [{ id: 'five_hour', from: 10, to: 2 }]);
  assert.equal(b.history.k.five_hour.restartedAt, NOW + 60_000);
  // fases: a conta nova entra, as 12 mais recentes ficam
  let phases = {};
  for (let i = 0; i < 14; i++) phases = withPhase(phases, { id: `c${i}`, name: `Conta ${i}` }, [{ id: 'seven_day', resetsAt: NOW + i * HOUR }], NOW + i) ?? phases;
  assert.equal(Object.keys(phases).length, 12);
  assert.ok(!('c0' in phases) && 'c13' in phases);
  assert.equal(withPhase(phases, { id: 'c13', name: 'Conta 13' }, [{ id: 'seven_day', resetsAt: NOW + 13 * HOUR }], NOW + 99), null, 'nada muda: null');
});

test('o apelido gravado no meio (outro escritor do state.json) não se perde: a parte lê de novo e grava', async () => {
  const h = home();
  const w = world(h, { mode: 'adopted' });
  let once = true;
  w.beforeWrite = (p) => {
    if (!once || !p.endsWith('state.json')) return;
    once = false;
    // o ⋯ da sessão grava um apelido entre a leitura e a gravação da parte
    const st = JSON.parse(fs.readFileSync(p, 'utf8'));
    st.nicknames.s2 = { name: 'api', at: NOW };
    fs.writeFileSync(p, JSON.stringify(st, null, 2));
  };
  await w.step();
  const st = w.state();
  assert.equal(st.oauth.status, 'ok');
  assert.deepEqual(st.nicknames.s2, { name: 'api', at: NOW });
  assert.deepEqual(st.nicknames.s1, { name: 'loja', at: NOW - HOUR });
});

// ── a prova ──────────────────────────────────────────────────────────────────────────────────────

test('numa prova (pasta própria): o state.json da prova, uma consulta ao vivo gravada, depois só a reprodução', async () => {
  const h = home();
  const electronBefore = sha(fs.readFileSync(h.electron.electronState));
  const w = world(h, { mode: 'prova', responses: [{ status: 200, body: usageBody(12, 34) }, { status: 200, body: usageBody(99, 99) }] });
  assert.equal(w.paths.electronState, path.join(h.dataDir, 'state.json'));
  await w.step();
  assert.equal(w.fetches.length, 1, 'uma ao vivo');
  const replay = path.join(h.dataDir, REPLAY_NAME);
  const rec = fs.readFileSync(replay, 'utf8');
  assert.ok(!rec.includes(TOKEN), 'a gravação não tem a credencial');
  assert.equal(JSON.parse(rec).status, 200);
  assert.deepEqual(w.state().oauth.windows.map((x) => x.used), [12, 34]);
  // as seguintes: da gravação, nunca ao ar
  for (let i = 0; i < 20; i++) await w.step();
  assert.equal(w.fetches.length, 1);
  assert.ok(w.api.status().counts.replayed >= 2);
  assert.deepEqual(w.state().oauth.windows.map((x) => x.used), [12, 34]);
  assert.equal(sha(fs.readFileSync(h.electron.electronState)), electronBefore, 'o state.json do Electron intocado');
});

test('numa prova com `usageLive: false`: nem a uma ao vivo; com a gravação de outra prova (`usageReplay`), só ela', async () => {
  const h = home();
  const w = world(h, { mode: 'prova', config: { usageLive: false } });
  await w.step();
  assert.equal(w.fetches.length, 0);
  assert.equal(w.state().oauth.status, 'error');
  const other = path.join(h.prova, 'gravada.json');
  fs.writeFileSync(other, JSON.stringify({ v: 1, status: 200, body: usageBody(1, 2) }));
  const h2 = { ...h };
  const w2 = world(h2, { mode: 'prova', config: { usageReplay: other } });
  w2.now += 2 * 60_000;
  await w2.step();
  assert.equal(w2.fetches.length, 0);
  assert.deepEqual(w2.state().oauth.windows.map((x) => x.used), [1, 2]);
});

test('o fetch do app no formato do fetchUsage: o prazo do AbortSignal vira "sem resposta"; sem cabeçalhos, o Retry-After é nulo', async () => {
  let release;
  const sleeps = [];
  const f = appFetch(() => new Promise((r) => (release = r)), (ms) => {
    sleeps.push(ms);
    return Promise.resolve();
  });
  const r = await fetchUsage({ now: NOW, userAgent: 't', credential: async () => ({ token: 'x', expiresAt: null }), fetchImpl: f });
  assert.deepEqual(r, { kind: 'error', message: 'sem resposta' });
  assert.deepEqual(sleeps, [15_000], 'os 15 s do Electron');
  release({ status: 200, ok: true, json: async () => ({}) });
  const g = appFetch(async () => ({ status: 429, ok: false, json: async () => null }), () => new Promise(() => {}));
  assert.deepEqual(await fetchUsage({ now: NOW, userAgent: 't', credential: async () => ({ token: 'x', expiresAt: null }), fetchImpl: g }), { kind: 'rateLimited', retryAfter: null });
});
