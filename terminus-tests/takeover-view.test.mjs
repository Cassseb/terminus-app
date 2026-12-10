// Terminus (S9): o cartão "Aposentar o Terminus (Electron)" da aba Instalação (view/takeover-card.js) com o `gpui-kit` e o
// `gpui-base` de mentira — cada fase (conferindo, aberto, pronto, trocando, aposentado, o Electron de volta, a prova com
// pasta própria), a confirmação antes da troca e da volta, os pedidos e o erro —, o cartão dentro da aba, e a ligação ao
// app (units/takeover.js) com o `herdr` e o `terminus` de mentira: a lista dos processos, o `reg query` do Run (só lê),
// e que ela grava só o volta.json e o config.json da casa do app, condicionados ao que leu.
// A foto no app é da troca de verdade, com o dono olhando.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const GPUI = `
function check(c) {
  if (c === null || c === undefined || typeof c === 'boolean') throw new TypeError('child(value) expects an element, a string, or an entity (got ' + c + ')');
}
function el(kind) {
  const node = { kind, kids: [], props: {}, on: {} };
  const proxy = new Proxy(node, {
    get(_t, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop === '__node') return node;
      if (prop === 'child') return (c) => { check(c); node.kids.push(c); return proxy; };
      if (prop === 'children') return (cs) => { for (const c of cs) { check(c); node.kids.push(c); } return proxy; };
      if (prop === 'when') return (cond, fn) => (cond ? fn(proxy) : proxy);
      if (['id', 'tooltip', 'opacity', 'h', 'w', 'left', 'bg', 'text_color', 'spin'].includes(prop)) return (v) => { node.props[prop] = v; return proxy; };
      if (prop === 'transition' || prop === 'spring') return (p) => { (node.props.motion ??= []).push(p); return proxy; };
      if (prop.startsWith('on_')) return (...a) => { node.on[prop] = a[a.length - 1]; return proxy; };
      return () => proxy;
    },
  });
  return proxy;
}
export const div = () => el('div');
export const h_flex = () => el('h_flex');
export const v_flex = () => el('v_flex');
export const svg = (p) => { const e = el('svg'); e.__node.props.src = p; return e; };
`;
const HERDR = `
const W = () => globalThis.__tk;
export const home = () => W().home;
export const appHome = () => W().appHome;
export const readTextFile = async (p) => W().readTextFile(p);
export const writeTextFile = async (p, t, e) => W().writeTextFile(p, t, e);
export const notify = (n) => { W().notes.push(n); return 'n1'; };
export const updates = () => ({ app: { version: '0.3.0' } });
`;
const TERMINUS = `
const W = () => globalThis.__tk;
export const processList = async () => W().procs;
export const fileInfo = async (p) => W().fileInfo(p);
export const readTail = async (p, n) => W().readTail(p, n);
export const writeFileIf = async (p, t, e) => W().writeFileIf(p, t, e);
export const whoami = () => ({ user: 'ana', uid: null, tmpdir: 'C:\\\\T', relay: '\\\\\\\\.\\\\pipe\\\\terminus-relay-ana', env: { LOCALAPPDATA: 'C:\\\\Users\\\\ana\\\\AppData\\\\Local', APPDATA: 'C:\\\\Users\\\\ana\\\\AppData\\\\Roaming' } });
export const runWithInput = async (cmd, args, o) => { W().runs.push([cmd, args]); return W().run(cmd, args, o); };
`;
const FS = `export const readdir = async (d) => globalThis.__tk.readdir(d);`;
const MODS = { 'gpui-kit': GPUI, 'gpui-base': GPUI, herdr: HERDR, terminus: TERMINUS, 'fs/promises': FS };
const HOOKS = `
const mods = ${JSON.stringify(MODS)};
export async function resolve(specifier, context, next) {
  if (Object.prototype.hasOwnProperty.call(mods, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(mods[specifier]), shortCircuit: true };
  return next(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`);

const { takeoverCard, resetTakeoverCard, whenText, leadOf } = await import('../defaults/mods/terminus/view/takeover-card.js');
const { setupScreen } = await import('../defaults/mods/terminus/view/setup-screen.js');
const { byLanguage } = await import('../defaults/mods/terminus/texts/takeover.js');
const takeoverUnit = (await import('../defaults/mods/terminus/units/takeover.js')).default;
const { sha256 } = await import('../defaults/mods/terminus/lib/sha256.js');
const T = byLanguage.pt;

const THEME = new Proxy({ background: '#101014' }, { get: (t, k) => (k in t ? t[k] : k === 'accent_foreground' ? '#111111' : '#808080') });

function walk(n, fn) {
  const node = n?.__node;
  if (!node) return;
  fn(node);
  for (const k of node.kids) walk(k, fn);
}
function find(root, id) {
  let hit = null;
  walk(root, (n) => {
    if (!hit && n.props.id === id) hit = n;
  });
  return hit;
}
function texts(root) {
  const out = [];
  walk(root, (n) => n.kids.forEach((k) => typeof k === 'string' && out.push(k)));
  return out;
}
function fakeCx() {
  const tasks = [];
  const cx = {
    notified: 0,
    notify() {
      cx.notified += 1;
    },
    stop_propagation() {},
    spawn(fn) {
      const p = fn(cx);
      tasks.push(p);
      return p;
    },
    timer: { after() {}, every() {} },
    settle: async () => {
      for (let i = 0; i < 4; i++) await Promise.all(tasks.splice(0));
    },
  };
  return cx;
}
async function click(root, id) {
  const n = find(root, id);
  assert.ok(n, `não achei ${id}`);
  assert.ok(n.on.on_click, `${id} não tem clique`);
  const cx = fakeCx();
  n.on.on_click({}, cx);
  await cx.settle();
  return cx;
}
const request = (log, answers = {}) => async (op, payload) => {
  log.push([op, payload]);
  return answers[op] ?? { ok: true, pending: true };
};

const PRE = { at: 1, ok: true, items: [
  { id: 'electron', state: 'ok', detail: T.pre.electron.ok },
  { id: 'writes', state: 'ok', detail: T.pre.writes.ok },
  { id: 'agent', state: 'ok', detail: T.pre.agent.ok('0.1.0') },
  { id: 'channel', state: 'ok', detail: T.pre.channel.ok('\\\\.\\pipe\\terminus-relay-ana') },
  { id: 'data', state: 'ok', detail: T.pre.data.ok },
  { id: 'autostart', state: 'warn', detail: T.pre.autostart.on },
  { id: 'launchers', state: 'info', detail: T.pre.launchers.some(6) },
] };
const tkOf = (over = {}) => ({ phase: 'ready', row: 'parked', authority: false, retiredAt: null, returnedAt: null, back: null, electron: { open: false, count: 0, procs: [], at: 1, error: null, text: null }, pre: PRE, job: null, last: null, canRetire: true, canRestore: false, address: '\\\\.\\pipe\\terminus-relay-ana', ...over });

test('o cartão, pronto: a frase, as conferências (o aviso de abrir com o Windows), e a troca só depois da confirmação', async () => {
  resetTakeoverCard();
  const log = [];
  const actions = { request: request(log) };
  let el = takeoverCard(THEME, tkOf(), actions);
  const words = texts(el);
  assert.ok(words.includes(T.title));
  assert.ok(words.includes(T.lead.ready));
  assert.ok(words.includes(T.pre.autostart.on));
  assert.ok(find(el, 'takeover-pre-autostart'));
  // o botão abre a confirmação; nada é pedido ainda
  await click(el, 'takeover-retire');
  assert.deepEqual(log, []);
  el = takeoverCard(THEME, tkOf(), actions);
  assert.ok(texts(el).includes(T.confirm.retire));
  assert.equal(find(el, 'takeover-retire'), null, 'o botão dá lugar à confirmação');
  // cancelar fecha
  await click(el, 'takeover-no-retire');
  el = takeoverCard(THEME, tkOf(), actions);
  assert.equal(find(el, 'takeover-confirm-retire'), null);
  // confirmar pede a troca, com a confirmação
  await click(el, 'takeover-retire');
  el = takeoverCard(THEME, tkOf(), actions);
  await click(el, 'takeover-yes-retire');
  assert.deepEqual(log, [['takeover.retire', { confirm: true }]]);
  el = takeoverCard(THEME, tkOf({ phase: 'working', canRetire: false, job: { op: 'retire', steps: [{ id: 'pre', state: 'ok', detail: null }, { id: 'backup', state: 'running', detail: null }, { id: 'config', state: 'todo', detail: null }] } }), actions);
  assert.ok(texts(el).includes(T.steps.backup));
  assert.equal(find(el, 'takeover-working').props.opacity, 0.45, 'enquanto troca, o botão apagado');
  assert.equal(find(el, 'takeover-confirm-retire'), null);
  // "Conferir de novo"
  el = takeoverCard(THEME, tkOf(), actions);
  await click(el, 'takeover-recheck');
  assert.deepEqual(log.at(-1), ['takeover.check', {}]);
});

test('o cartão com o Electron aberto: a frase com os processos, o botão apagado; e o erro do pedido aparece', async () => {
  resetTakeoverCard();
  const tk = tkOf({ phase: 'open', canRetire: false, electron: { open: true, count: 6, procs: [], at: 1, error: null, text: 'electron.exe (6)' }, pre: { ...PRE, ok: false, items: [{ id: 'electron', state: 'block', detail: T.pre.electron.open('electron.exe (6)') }] } });
  const el = takeoverCard(THEME, tk, { request: request([]) });
  assert.ok(texts(el).includes(T.lead.open(6)));
  assert.ok(texts(el).includes(T.pre.electron.open('electron.exe (6)')));
  assert.equal(find(el, 'takeover-retire').props.opacity, 0.45);
  assert.equal(find(el, 'takeover-retire').on.on_click, undefined);
  // um pedido que falha
  const log = [];
  const el2 = takeoverCard(THEME, tkOf(), { request: request(log, { 'takeover.check': { error: 'deu ruim' } }) });
  await click(el2, 'takeover-recheck');
  assert.ok(texts(takeoverCard(THEME, tkOf(), { request: request(log) })).includes('deu ruim'));
});

test('aposentado: "dono desde…", e a volta só depois da confirmação; o Electron de volta: a frase do espelho', async () => {
  resetTakeoverCard();
  const log = [];
  const actions = { request: request(log) };
  const retired = tkOf({ phase: 'retired', row: 'adopted', authority: true, retiredAt: '2026-12-10T15:00:00.000Z', canRetire: false, canRestore: true, pre: null });
  let el = takeoverCard(THEME, retired, actions);
  assert.ok(texts(el).includes(T.lead.retired(whenText(retired.retiredAt))));
  assert.equal(find(el, 'takeover-retire'), null, 'aposentado, não há o que aposentar');
  await click(el, 'takeover-restore');
  el = takeoverCard(THEME, retired, actions);
  assert.ok(texts(el).includes(T.confirm.restore));
  await click(el, 'takeover-yes-restore');
  assert.deepEqual(log, [['takeover.restore', { confirm: true }]]);
  // o Electron abriu de novo
  const back = tkOf({ phase: 'back', row: 'electron-back', authority: true, back: { at: Date.now() - 120_000 }, canRetire: false, canRestore: true, pre: null });
  el = takeoverCard(THEME, back, actions);
  assert.match(texts(el).find((x) => x.startsWith('O Terminus (Electron) abriu de novo')) ?? '', /há 2 min/);
  assert.ok(find(el, 'takeover-restore'));
  // a volta terminou
  el = takeoverCard(THEME, tkOf({ returnedAt: new Date(Date.now() - 60_000).toISOString(), last: { op: 'restore', ok: true, at: 1, error: null, steps: [] } }), actions);
  assert.ok(find(el, 'takeover-restored'));
  // a troca que parou: os passos e o erro
  el = takeoverCard(THEME, tkOf({ phase: 'blocked', canRetire: false, last: { op: 'retire', ok: false, at: 1, error: T.err.electronOpen, steps: [{ id: 'pre', state: 'ok', detail: null }, { id: 'config', state: 'fail', detail: T.err.electronOpen }] } }), actions);
  assert.ok(find(el, 'takeover-last-config'));
  assert.ok(texts(el).includes(T.err.electronOpen));
});

test('numa prova com pasta própria, nada; carregando, a frase de conferir; o cartão entra na aba Instalação', () => {
  resetTakeoverCard();
  assert.equal(takeoverCard(THEME, tkOf({ phase: 'hidden' }), {}), null);
  assert.equal(takeoverCard(THEME, null, {}), null);
  assert.equal(leadOf({ phase: 'loading' }), T.lead.loading);
  const setup = { mode: 'parked', row: 'parked', who: 'electron', source: 'app', running: false, installing: false, at: 1, electronAt: null, ok: true, checks: [], fix: { data: false, agents: false }, canInstall: false, why: 'parked', dataDir: null, error: null, version: '0.3.0' };
  const el = setupScreen(THEME, { snap: { setup, takeover: tkOf() }, mode: null, attention: [], now: Date.now() }, {}, { width: 760 });
  assert.ok(find(el, 'takeover'), 'o cartão na aba Instalação');
  const without = setupScreen(THEME, { snap: { setup }, mode: null, attention: [], now: Date.now() }, {}, { width: 760 });
  assert.equal(find(without, 'takeover'), null);
});

test('a hora da troca: "10/12, 15:00" (a hora local)', () => {
  const iso = new Date(2026, 11, 10, 15, 0).toISOString();
  assert.equal(whenText(iso), '10/12, 15:00');
  assert.equal(whenText(null), '');
  assert.equal(whenText('lixo'), '');
});

test('a ligação ao app: a lista dos processos, o Run do Windows (só lido), e só o volta.json e o config.json da casa do app, condicionados', async () => {
  const LOCAL = 'C:\\Users\\ana\\AppData\\Local\\Terminus';
  const electronLauncher = '@echo off\r\nwhere node >nul 2>nul\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"C:\\Users\\ana\\znotch\\node_modules\\electron\\dist\\electron.exe" "x"\r\n';
  const files = new Map([[`${LOCAL}\\relay\\run.cmd`, electronLauncher]]);
  const W = (globalThis.__tk = {
    home: 'C:\\Users\\ana',
    appHome: 'C:\\Users\\ana\\.config\\terminus',
    notes: [],
    runs: [],
    writes: [],
    procs: [{ pid: 1, ppid: 0, name: 'terminus.exe', exe: 'C:\\Users\\ana\\AppData\\Local\\Programs\\terminus\\terminus.exe' }],
    run: async (cmd) => (cmd === 'reg.exe' ? { code: 0, stdout: '\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\r\n    ZNotch    REG_SZ    "C:\\Users\\ana\\znotch\\node_modules\\electron\\dist\\electron.exe" "C:\\Users\\ana\\znotch"\r\n', stderr: '' } : { code: 1, stdout: '', stderr: '' }),
    fileInfo: async (p) => {
      if (!p.startsWith('C:\\Users\\ana')) throw new Error(`${p} is outside the home folder`);
      return files.has(p) ? { size: files.get(p).length, mtime: 1 } : null;
    },
    readTail: async (p) => {
      if (!p.startsWith('C:\\Users\\ana')) throw new Error(`${p} is outside the home folder`);
      return files.get(p) ?? null;
    },
    readTextFile: async () => null,
    writeTextFile: async () => assert.fail('dentro da pasta pessoal, pelo writeFileIf'),
    writeFileIf: async (p, t, e) => {
      const cur = files.get(p) ?? null;
      W.writes.push([p, e]);
      if (e === null ? cur !== null : !cur || sha256(cur) !== e.sha256) return { stale: true };
      files.set(p, t);
      return { ok: true };
    },
    readdir: async (d) => (d === LOCAL ? ['relay'] : null),
  });
  const ops = new Map();
  const tasks = [];
  const svc = {
    mode: { mode: 'parked', row: 'parked', dirs: 'electron' },
    config: null,
    snap: { electronAlive: false },
    doctor: { state: () => ({ own: { agent: { path: 'x', version: '0.1.0', caps: { mcp: true, hook: true, statusline: true, agyFeed: true } } }, running: false, lastAt: 0, lastKey: null }) },
    log() {},
    tickNow() {},
    reloadConfig() {},
    every: (ms, fn) => tasks.push(fn),
    on() {},
    handle: (op, fn) => ops.set(op, fn),
  };
  takeoverUnit.start(svc);
  assert.equal(tasks.length, 1);
  await svc.takeover.tick();
  let v = svc.takeover.view();
  assert.equal(v.electron.open, false, 'o nosso terminus.exe sozinho não é o Electron');
  assert.equal(v.phase, 'ready', JSON.stringify(v.pre));
  assert.equal(v.address, '\\\\.\\pipe\\terminus-relay-ana');
  assert.equal(v.pre.items.find((x) => x.id === 'autostart').state, 'warn', 'o Electron abre com o Windows (o Run, só lido)');
  assert.deepEqual(W.runs.map((r) => r[0]), ['reg.exe']);
  assert.deepEqual(W.runs[0][1], ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run']);
  assert.deepEqual(W.writes, [], 'conferir não grava nada');
  // a troca: o volta.json e o config.json, na casa do app, e só se ainda são o que se leu
  assert.deepEqual(ops.get('takeover.retire')({ confirm: true }), { ok: true, pending: true });
  for (let i = 0; i < 3; i++) await svc.takeover.tick();
  const config = 'C:\\Users\\ana\\.config\\terminus\\terminus\\config.json';
  const backup = 'C:\\Users\\ana\\.config\\terminus\\terminus\\volta.json';
  assert.deepEqual(W.writes.map((w) => w[0]), [backup, config]);
  assert.deepEqual(W.writes.map((w) => w[1]), [null, null], 'os dois não existiam: só se continuam não existindo');
  const cfg = JSON.parse(files.get(config));
  assert.equal(cfg.authority, 'app');
  assert.deepEqual(JSON.parse(files.get(backup)).files.map((f) => f.path), [`${LOCAL}\\relay\\run.cmd`]);
  // o Electron abre: com a autoridade, a lista o pega e o motor o conta como aberto
  svc.config = cfg;
  let foreign = 0;
  svc.engine = { foreignWrite: () => (foreign += 1) };
  W.procs.push({ pid: 9, ppid: 1, name: 'electron.exe', exe: 'C:\\Users\\ana\\znotch\\node_modules\\electron\\dist\\electron.exe' });
  await svc.takeover.scan();
  assert.equal(foreign, 1);
  v = svc.takeover.view();
  assert.equal(v.electron.open, true);
});
