// Terminus (S5): a aba Instalação (view/setup-screen.js, view/setup-calc.js) com o `gpui-kit` e o `gpui-base` de mentira
// — as áreas e a ordem do Electron, as contagens, o tom e a frase do cabeçalho, o filtro "Só o que pede atenção" (as
// linhas fecham pela altura, sem sumir da árvore), "Conferir de novo" (o pedido e o ícone girando), o botão de instalar
// só onde o doutor daqui instala, o aviso do espelho —, os textos (pt e en com as mesmas chaves) e a ligação ao app
// (units/doctor.js) com o `herdr` e o `terminus` de mentira: o que ela lê, e que ela recusa gravar fora do dono.
// A foto no app, lado a lado com a Instalação do Electron, é da prova.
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
const W = () => globalThis.__dr;
export const home = () => W().home;
export const appHome = () => W().appHome;
export const readTextFile = async (p) => W().readTextFile(p);
export const updates = () => ({ app: { version: '0.3.0' } });
`;
const TERMINUS = `
const W = () => globalThis.__dr;
export const readTail = async (p, n) => W().readTail(p, n);
export const fileInfo = async (p) => W().fileInfo(p);
export const writeFileIf = async (p, t, e) => { W().writes.push([p, t, e]); return { ok: true }; };
export const whoami = () => ({ user: 'ana', uid: null, tmpdir: '/tmp', relay: 'R', env: { LOCALAPPDATA: 'L' } });
export const processList = async () => [];
export const runWithInput = async (cmd, args, o) => { W().runs.push([cmd, args, o]); return { code: 0, stdout: W().envText ?? '', stderr: '' }; };
`;
const FS = `export const readdir = async (d) => globalThis.__dr.readdir(d);`;
const MODS = { 'gpui-kit': GPUI, 'gpui-base': GPUI, herdr: HERDR, terminus: TERMINUS, 'fs/promises': FS };
const HOOKS = `
const mods = ${JSON.stringify(MODS)};
export async function resolve(specifier, context, next) {
  if (Object.prototype.hasOwnProperty.call(mods, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(mods[specifier]), shortCircuit: true };
  return next(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`);

const { setupScreen, resetSetupScreen } = await import('../defaults/mods/terminus/view/setup-screen.js');
const C = await import('../defaults/mods/terminus/view/setup-calc.js');
const { byLanguage } = await import('../defaults/mods/terminus/texts/doctor.js');
const doctorUnit = (await import('../defaults/mods/terminus/units/doctor.js')).default;
const { parseEnv, appIo } = await import('../defaults/mods/terminus/units/doctor.js');
const { sha256 } = await import('../defaults/mods/terminus/lib/sha256.js');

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

const CHECKS = [
  { id: 'data', title: 'Pastas do Terminus', state: 'ok', detail: 'C:\\dados', action: null },
  { id: 'agent', title: 'O lado dos agentes (terminus-agent)', state: 'ok', detail: 'terminus-agent 0.1.0', action: null },
  { id: 'claude', title: 'Claude Code', state: 'error', detail: 'não achei o Claude Code', action: 'install-claude' },
  { id: 'login', title: 'Conta do Claude', state: 'warn', detail: 'ninguém logado', action: null },
  { id: 'statusline', title: 'Statusline', state: 'fixed', detail: 'instalei', action: null },
  { id: 'agents', title: 'Codex e OpenCode', state: 'skip', detail: 'nenhum dos dois', action: null },
  { id: 'agy', title: 'Antigravity CLI', state: 'ok', detail: 'certo', action: null },
];
const setupOf = (over = {}) => ({ mode: 'owner', row: 'own-dir', who: 'app', source: 'app', running: false, installing: false, at: Date.now() - 120_000, electronAt: null, ok: false, checks: CHECKS, fix: { data: true, agents: true }, canInstall: true, why: 'fake-home', dataDir: 'C:\\prova\\dados', error: null, version: '0.3.0', ...over });
const screen = (setup, actions = {}, width = 760) => setupScreen(THEME, { snap: { setup }, mode: null, attention: [], now: Date.now() }, actions, { width });
const request = (log, answers = {}) => async (op, payload) => {
  log.push([op, payload]);
  return answers[op] ?? { ok: true, pending: true };
};

// ── as contas ────────────────────────────────────────────────────────────────────────────────────

test('as áreas do Electron: Claude Code, Codex e OpenCode, Antigravity, Editores, Sistema e o Terminus', () => {
  assert.equal(C.areaOf('statusline'), 'claude');
  assert.equal(C.areaOf('relay'), 'claude');
  assert.equal(C.areaOf('agents'), 'codex');
  assert.equal(C.areaOf('agy'), 'agy');
  assert.equal(C.areaOf('editors'), 'editors');
  assert.equal(C.areaOf('data'), 'sys');
  assert.equal(C.areaOf('agent'), 'sys');
  assert.equal(C.areaOf('erro-relay'), 'sys');
});

test('o modelo: contagens, tom, a frase, o que pede você primeiro, e o filtro (a área sem nada que pede você sai)', () => {
  const m = C.setupModel(setupOf());
  assert.deepEqual(m.count, { ok: 3, fixed: 1, warn: 1, error: 1, skip: 1 });
  assert.equal(m.needs, 2);
  assert.equal(m.tone, 'bad');
  assert.equal(m.headline, 'bad');
  assert.deepEqual(m.areas.map((a) => a.key), ['claude', 'codex', 'agy', 'sys']);
  assert.deepEqual(m.areas[0].all.map((c) => c.id), ['claude', 'login', 'statusline']);
  assert.equal(m.areas[0].worst, 'error');
  const f = C.setupModel(setupOf(), { onlyNeeds: true });
  assert.deepEqual(f.areas.map((a) => a.key), ['claude']);
  assert.deepEqual([...f.areas[0].shown], ['claude', 'login']);
  // guardado enquanto o retrato for o mesmo
  const s = setupOf();
  assert.equal(C.setupModel(s), C.setupModel(s));
  assert.equal(C.setupModel({ checks: [], running: true }).headline, 'checking');
  assert.equal(C.setupModel({ checks: [{ id: 'a', state: 'ok' }] }).headline, 'good');
  assert.equal(C.setupModel({ checks: [{ id: 'a', state: 'warn' }] }).tone, 'warn');
});

test('a grade das áreas: as colunas pela largura (minmax 330 px, 12 px entre elas)', () => {
  assert.equal(C.columnsFor(728), 2);
  assert.equal(C.columnsFor(600), 1);
  assert.equal(C.columnsFor(1100), 3);
  assert.equal(C.columnsFor(0), 2);
  assert.deepEqual(C.gridRows([1, 2, 3], 2), [[1, 2], [3]]);
});

// ── a tela ───────────────────────────────────────────────────────────────────────────────────────

test('a tela no dono: o cabeçalho com a frase, as contagens, as áreas com as linhas na ordem, o botão de instalar e o rodapé', () => {
  resetSetupScreen();
  const root = screen(setupOf());
  const all = texts(root);
  assert.ok(all.includes('Falta uma coisa para o Terminus funcionar por inteiro'));
  assert.ok(find(root, 'setup-count-ok') && find(root, 'setup-count-fixed') && find(root, 'setup-count-need'));
  assert.ok(find(root, 'setup-area-claude') && find(root, 'setup-area-sys'));
  assert.ok(find(root, 'setup-row-claude-reveal') && find(root, 'setup-row-login-reveal'));
  assert.ok(all.includes('PRECISA DE VOCÊ') && all.includes('ATENÇÃO') && all.includes('ARRUMADO AGORA') && all.includes('NÃO SE APLICA'));
  assert.ok(find(root, 'setup-install'), 'o botão de instalar o Claude Code');
  assert.ok(all.some((t) => t.includes('Terminus 0.3.0') && t.includes('Desenvolvido por')));
  // a prova com a casa falsa não tem aviso; o tom do cabeçalho acende a camada vermelha
  assert.equal(find(root, 'setup-who'), null);
  assert.equal(find(root, 'setup-head-bad').props.opacity, 1);
  assert.equal(find(root, 'setup-head-good').props.opacity, 0);
});

test('o filtro "Só o que pede atenção": as outras linhas fecham pela altura (continuam na árvore), e volta', async () => {
  resetSetupScreen();
  let root = screen(setupOf());
  await click(root, 'setup-filter-needs');
  root = screen(setupOf());
  // a área do Claude fica, com a statusline fechando; as outras áreas saem
  assert.ok(find(root, 'setup-row-statusline-reveal'), 'a linha continua desenhada');
  assert.equal(find(root, 'setup-row-statusline-reveal').props.h, 0);
  assert.equal(find(root, 'setup-area-sys'), null);
  await click(root, 'setup-filter-all');
  root = screen(setupOf());
  assert.ok(find(root, 'setup-area-sys'));
  // sem nada que pede você, o filtro fica apagado
  resetSetupScreen();
  root = screen(setupOf({ checks: CHECKS.filter((c) => c.state === 'ok') }));
  assert.equal(find(root, 'setup-filter-needs').on.on_click, undefined);
});

test('"Conferir de novo" pede ao doutor e o ícone gira enquanto confere; o erro do pedido aparece', async () => {
  resetSetupScreen();
  const log = [];
  let root = screen(setupOf(), { request: request(log) });
  await click(root, 'setup-recheck');
  assert.deepEqual(log, [['doctor.run', {}]]);
  root = screen(setupOf(), { request: request(log) });
  assert.ok(texts(root).includes('Conferindo…'));
  // conferindo (o retrato diz): sem clique
  resetSetupScreen();
  root = screen(setupOf({ running: true }));
  assert.equal(find(root, 'setup-recheck').on.on_click, undefined);
  resetSetupScreen();
  root = screen(setupOf(), { request: request([], { 'doctor.run': { error: 'deu ruim' } }) });
  await click(root, 'setup-recheck');
  root = screen(setupOf());
  assert.ok(texts(root).includes('deu ruim'));
});

test('instalar o Claude Code: só onde o doutor daqui instala; o pedido vai com a ação', async () => {
  resetSetupScreen();
  const log = [];
  const root = screen(setupOf(), { request: request(log) });
  await click(root, 'setup-install');
  assert.deepEqual(log, [['doctor.action', { action: 'install-claude' }]]);
  resetSetupScreen();
  const off = screen(setupOf({ canInstall: false, checks: CHECKS.map((c) => ({ ...c, action: null })) }));
  assert.equal(find(off, 'setup-install'), null);
  resetSetupScreen();
  const busy = screen(setupOf({ installing: true }));
  assert.ok(texts(busy).includes('instalando o Claude Code…'));
  assert.equal(find(busy, 'setup-install').on.on_click, undefined);
});

test('no espelho: o aviso "quem cuida agora é o Terminus (Electron)", e a hora da conferência dele', () => {
  resetSetupScreen();
  const root = screen(setupOf({ mode: 'mirror', row: 'electron-open', who: 'electron', source: 'electron', canInstall: false, fix: { data: false, agents: false }, why: 'mirror' }));
  assert.ok(find(root, 'setup-who'));
  const all = texts(root);
  assert.ok(all.includes('Quem cuida agora é o Terminus (Electron)'));
  assert.ok(all.some((t) => t.includes('pelo Terminus (Electron)')));
  assert.ok(all.some((t) => /nada é gravado no ~\/\.claude/.test(t)));
  assert.equal(find(root, 'setup-install'), null);
});

test('antes da primeira conferência: "Conferindo…" e nenhuma área', () => {
  resetSetupScreen();
  const root = screen({ mode: 'loading', checks: [], running: true });
  assert.ok(texts(root).includes('Conferindo a instalação…'));
  assert.ok(find(root, 'setup-empty'));
  assert.equal(find(root, 'setup-areas'), null);
  resetSetupScreen();
  const none = screen(null);
  assert.ok(texts(none).includes('Ainda não conferido: clique em “Conferir de novo”.'));
});

test('numa janela estreita, uma coluna; larga, duas, com o lugar da que falta guardado', () => {
  resetSetupScreen();
  const narrow = screen(setupOf(), {}, 500);
  assert.ok(find(narrow, 'setup-areas-3'), 'quatro linhas de uma área');
  resetSetupScreen();
  const wide = screen(setupOf(), {}, 760);
  assert.ok(find(wide, 'setup-areas-1'));
  assert.equal(find(wide, 'setup-areas-2'), null);
});

test('os textos: pt e en com as mesmas chaves (e as funções nos mesmos lugares)', () => {
  const shape = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'function' ? 'fn' : v && typeof v === 'object' ? shape(v) : typeof v]));
  assert.deepEqual(shape(byLanguage.en), shape(byLanguage.pt));
});

// ── a ligação ao app (units/doctor.js) ───────────────────────────────────────────────────────────

test('a ligação ao app: lê pela pasta pessoal (o binário grande existe sem ser lido; fora dela, pelo readTextFile) e nunca grava fora do dono', async () => {
  const BIG = 32 << 20;
  globalThis.__dr = {
    home: 'C:\\Users\\ana',
    appHome: 'C:\\Users\\ana\\.config\\herdr-app',
    writes: [],
    runs: [],
    envText: 'Path=C:\\bin;C:\\x\r\nCODEX_HOME=C:\\Users\\ana\\.codex\r\nLOCALAPPDATA=C:\\Users\\jo\u00c6o\\AppData\\Local\r\n',
    fileInfo: async (p) => {
      if (!p.startsWith('C:\\Users\\ana')) throw new Error(`${p} is outside the home folder`);
      if (p.endsWith('claude.exe')) return { size: BIG, mtime: 1 };
      if (p.endsWith('settings.json')) return { size: 10, mtime: 1 };
      return null;
    },
    readTail: async () => '{"a":1}',
    readTextFile: async (p) => {
      if (p.endsWith('node.exe')) throw new Error('Text file exceeds 1 MiB');
      if (p.endsWith('pasta')) throw new Error('Not a regular file');
      return null;
    },
    readdir: async () => ['.codex'],
  };
  const svc = { mode: { mode: 'mirror' }, config: null, log() {}, every() {}, on() {}, handle() {}, tickNow() {} };
  doctorUnit.start(svc);
  assert.equal(typeof svc.doctor.run, 'function');
  const io = appIo(svc, 'win32');
  assert.deepEqual(await io.look('C:\\Users\\ana\\.local\\bin\\claude.exe'), { exists: true, text: '' });
  assert.deepEqual(await io.look('C:\\Users\\ana\\.claude\\settings.json'), { exists: true, text: '{"a":1}' });
  assert.deepEqual(await io.look('C:\\Users\\ana\\nada.txt'), { exists: false, text: null });
  assert.deepEqual(await io.look('C:\\Program Files\\nodejs\\node.exe'), { exists: true, text: '' });
  assert.deepEqual(await io.look('D:\\pasta'), { exists: true, text: null });
  assert.deepEqual(await io.look('D:\\nada'), { exists: false, text: null });
  // fora do dono, nada chega ao writeFileIf (nem o chmod)
  assert.ok((await io.write('C:\\Users\\ana\\x.txt', 'novo', null)).error);
  await io.chmod('C:\\Users\\ana\\x.sh');
  assert.deepEqual(globalThis.__dr.writes, []);
  assert.deepEqual(globalThis.__dr.runs, []);
  // no dono, grava só se o arquivo ainda é o que se leu (o sha256 do texto de antes)
  svc.mode = { mode: 'owner' };
  assert.deepEqual(await io.write('C:\\Users\\ana\\x.txt', 'novo', 'antes'), { ok: true });
  assert.deepEqual(await io.write('C:\\Users\\ana\\y.txt', 'novo', null), { ok: true });
  assert.deepEqual(globalThis.__dr.writes, [['C:\\Users\\ana\\x.txt', 'novo', { sha256: sha256('antes') }], ['C:\\Users\\ana\\y.txt', 'novo', null]]);
  // as variáveis da máquina: as de pasta do whoami e as do `set`
  const env = await io.env();
  assert.equal(env.LOCALAPPDATA, 'L');
  assert.equal(env.Path, 'C:\\bin;C:\\x');
  // as funções do Electron leem env.PATH (no Node o process.env do Windows não liga para maiúsculas)
  assert.equal(env.PATH, 'C:\\bin;C:\\x');
  assert.equal(env.CODEX_HOME, 'C:\\Users\\ana\\.codex');
  assert.deepEqual(globalThis.__dr.runs[0].slice(0, 2), ['cmd.exe', ['/d', '/c', 'set']]);
  assert.deepEqual(parseEnv('A=1\r\nPATH=C:\\a;C:\\b\nlixo\n=x\n'), { A: '1', PATH: 'C:\\a;C:\\b' });
  assert.deepEqual(parseEnv('Path=x\nComSpec=c\n', 'win32'), { Path: 'x', ComSpec: 'c', PATH: 'x', COMSPEC: 'c' });
  assert.deepEqual(parseEnv('Path=x\n', 'linux'), { Path: 'x' });
});
