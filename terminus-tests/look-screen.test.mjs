// Terminus: a aba Ajustes e o seletor do painel (pacote S7) com o `gpui-kit`, o `gpui-base` e o `herdr` de mentira: o
// teste clica e confere o que cada clique grava no `terminus.look` (ou pede ao app), o que o realce faz de uma escolha
// para a outra, a edição das respostas prontas (clicar edita; Enter, sair do campo ou a lixeira salvam; Esc desfaz), as
// personas, exportar e importar — e que a tela não repete o que o Herdr já tem (a fonte, o idioma, o som dos agentes).
// A foto no app e a prova com o Terminus aberto são da prova.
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
      if (['id', 'tooltip', 'opacity', 'h', 'w', 'left'].includes(prop)) return (v) => { node.props[prop] = v; return proxy; };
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
export const image = (p) => { const e = el('image'); e.__node.props.src = p; return e; };
const state = (o = {}) => { const s = { v: o.value ?? '', h: {}, placeholder: o.placeholder, value() { return s.v; }, set_value(v) { s.v = v; }, on(e, fn) { s.h[e] = fn; return true; }, focus() { s.focused = true; }, release() { s.released = true; }, set_auto_grow() {} }; (globalThis.__lkinputs ??= []).push(s); return s; };
export const InputState = { new: state };
export const Input = { new: () => el('input') };
`;
const HERDR = `
const W = () => globalThis.__lk;
export const shared = (k) => W().shared[k];
export const setShared = (k, v) => { W().sets.push([k, v]); W().shared[k] = v; return null; };
export const run = (name, args) => { W().runs.push([name, args]); const z = W().settings; if (name === 'app.zoom_in') z.zoom = Math.round((z.zoom + 0.1) * 10) / 10; if (name === 'app.zoom_out') z.zoom = Math.round((z.zoom - 0.1) * 10) / 10; return null; };
export const settings = () => W().settings;
export const themes = () => W().themes;
export const updates = () => ({ app: { version: W().version } });
export const pickFolder = async () => W().picks.folder;
export const pickFiles = async () => W().picks.files;
export const theme = () => ({});
export const appHome = () => 'C:/Users/ana/.config/herdr-app';
`;
const MODS = { 'gpui-kit': GPUI, 'gpui-base': GPUI, herdr: HERDR, terminus: 'export {};' };
const HOOKS = `
const mods = ${JSON.stringify(MODS)};
export async function resolve(specifier, context, next) {
  if (Object.prototype.hasOwnProperty.call(mods, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(mods[specifier]), shortCircuit: true };
  return next(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`);

const L = await import('../defaults/mods/terminus/look.js');
const C = await import('../defaults/mods/terminus/view/settings-calc.js');
const { T, byLanguage } = await import('../defaults/mods/terminus/texts/look.js');
const { settingsScreen, resetSettingsScreen } = await import('../defaults/mods/terminus/view/settings-screen.js');
const { viewSwitch, settingsButton, markLeft, VIEW_ORDER, CELL } = await import('../defaults/mods/terminus/view/view-switch.js');
const fs = await import('node:fs');

const THEME = new Proxy({}, { get: (_t, k) => (k === 'accent_foreground' ? '#111111' : '#808080') });

/** O mundo do app de mentira: o shared, os comandos, o zoom e o tema de agora, os temas que existem, os seletores de arquivo. */
function world(over = {}) {
  globalThis.__lk = {
    shared: {},
    sets: [],
    runs: [],
    settings: { zoom: 1, theme: 'graphite' },
    themes: [
      { name: 'graphite', light: false, colors: { background: '#17191d', chrome: '#0f1012', accent: '#96b2d7', foreground: '#eeeeef' } },
      { name: 'terminus-black', light: false, colors: { background: '#000000', chrome: '#000000', accent: '#96b2d7', foreground: '#eeeeef' } },
      { name: 'terminus-glass', light: false, colors: { background: '#0b0d12', chrome: '#07090dc2', accent: '#96b2d7', foreground: '#eeeeef' } },
    ],
    picks: { folder: null, files: null },
    version: '0.1.0',
    ...over,
  };
  globalThis.__lkinputs = [];
  resetSettingsScreen();
  return globalThis.__lk;
}
const look = () => L.normalizeLook(globalThis.__lk.shared[L.LOOK_KEY]);

// ── ajudantes de árvore ──────────────────────────────────────────────────────────────────────────
const node = (x) => (x && typeof x === 'object' ? x.__node ?? (x.kids ? x : null) : null);
function walk(x, fn) {
  const n = node(x);
  if (!n) return;
  fn(n);
  for (const k of n.kids) walk(k, fn);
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
  const go = (x) => {
    if (typeof x === 'string' || typeof x === 'number') return out.push(String(x));
    const n = node(x);
    if (n) for (const k of n.kids) go(k);
  };
  go(root);
  return out.join(' | ');
}
function ids(root) {
  const out = [];
  walk(root, (n) => n.props.id && out.push(n.props.id));
  return out;
}
function fakeCx() {
  const tasks = [];
  const timers = [];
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
    timer: { after: (ms, fn) => timers.push({ ms, fn }), every() {} },
    fire() {
      for (const t of timers.splice(0)) t.fn(cx);
    },
    settle: async () => {
      for (let i = 0; i < 6; i++) await Promise.all(tasks.splice(0));
    },
  };
  return cx;
}
async function click(root, id, cx = fakeCx()) {
  const n = find(root, id);
  assert.ok(n, `não achei ${id}`);
  assert.ok(n.on.on_click, `${id} não tem clique`);
  n.on.on_click({}, cx);
  await cx.settle();
  return cx;
}
const hasClick = (root, id) => Boolean(find(root, id)?.on.on_click);
/** As medidas chegam (on_size_change): o que abre ganha a altura. */
function measure(root, height = 40) {
  const cx = fakeCx();
  walk(root, (n) => n.on.on_size_change?.({ width: 600, height }, cx));
}

const request = (log, answers = {}) => async (op, payload) => {
  log.push([op, payload]);
  const a = answers[op];
  return typeof a === 'function' ? a(payload) : a ?? { ok: true };
};
const PERSONAS = [
  { id: 'revisor', title: 'Revisor', description: 'Só lê e aponta', custom: false },
  { id: 'mobile', title: 'Mobile', description: '', custom: true },
];
const screen = (data = {}, actions = {}, opts = {}) => settingsScreen(THEME, { snap: { sessions: [], personas: PERSONAS }, mode: null, attention: [], now: Date.now(), ...data }, actions, opts);

// ── A tela inteira ───────────────────────────────────────────────────────────────────────────────
test('a aba Ajustes está no gerenciador e a tela desenha as seis seções, só com o que é do Terminus', () => {
  world();
  // o registro das telas (screens.js) aponta a aba Ajustes para esta tela
  const registry = fs.readFileSync(new URL('../defaults/mods/terminus/screens.js', import.meta.url), 'utf8');
  assert.match(registry, /import \{ settingsScreen \} from '\.\/view\/settings-screen\.js'/);
  assert.match(registry, /\{ id: 'settings', pkg: 'S7', view: settingsScreen \}/);
  const root = screen();
  const all = ids(root);
  for (const id of ['st', 'st-look', 'st-alerts', 'st-quick', 'st-personas', 'st-carry', 'st-about']) assert.ok(all.includes(id), id);
  const text = texts(root);
  for (const s of Object.values(T.sections)) assert.ok(text.includes(s), s);
  // não repete o que o Herdr já tem: sem escolha de fonte, de idioma, de tema claro nem de som dos agentes
  assert.equal(find(root, 'st-theme-light'), null);
  assert.ok(!all.some((id) => /font|language|idioma|sound-done|autostart/.test(id)));
  // o que o Electron tinha e o app não: Preto e Vidro, tamanho do texto, o que mostrar, o formato do notch
  for (const id of ['st-theme-black', 'st-theme-glass', 'st-scale', 'st-view', 'st-notch']) assert.ok(all.includes(id), id);
  // os seis avisos, na ordem do Electron
  assert.deepEqual(all.filter((id) => /^st-pref-[a-zA-Z]+$/.test(id)), L.PREF_KEYS.map((k) => `st-pref-${k}`));
  // as duas larguras (o rótulo ao lado, ou em cima do controle) montam
  assert.ok(find(screen({}, {}, { width: 420 }), 'st-row-scale'));
  assert.ok(find(screen({}, {}, { width: 900 }), 'st-row-scale'));
  assert.ok(find(screen({ snap: null }), 'st'), 'sem retrato, a tela ainda monta');
});

test('o realce das escolhas corre de uma para a outra (mola em `left`), e a escolhida não tem clique', async () => {
  world();
  let root = screen();
  const mark = (r) => find(r, 'st-view-mark');
  assert.equal(mark(root).props.left, 3);
  assert.ok(mark(root).props.motion.some((m) => m.duration === undefined || m), 'a mola está pedida');
  assert.equal(hasClick(root, 'st-view-full'), false);
  assert.equal(hasClick(root, 'st-view-limits'), true);
  await click(root, 'st-view-limits');
  assert.equal(look().view, 'limits');
  root = screen();
  assert.equal(mark(root).props.left, 3 + 112, 'o realce foi para a segunda escolha');
  assert.equal(hasClick(root, 'st-view-limits'), false);
  await click(root, 'st-view-sessions');
  assert.equal(look().view, 'sessions');
  assert.equal(mark(screen()).props.left, 3 + 2 * 112);
  // nenhum pedido ao app: o que mostrar é só do painel
  assert.deepEqual(globalThis.__lk.runs, []);
});

test('o tema: Preto e Vidro pedem o tema ao app e o anel acende na hora; sem o arquivo ainda, o cartão fica apagado', async () => {
  const w = world();
  let root = screen();
  assert.equal(find(root, 'st-theme-black').props.opacity, undefined, 'instalado: sem apagar');
  await click(root, 'st-theme-black');
  assert.deepEqual(w.runs, [['app.theme', { name: 'terminus-black' }]]);
  // o app ainda não mudou o `settings().theme`: a escolha já está à vista
  root = screen();
  const ring = (r, id) => find(r, id).kids.map(node).find((n) => n?.props?.opacity !== undefined && n.props.motion?.length);
  assert.equal(ring(root, 'st-theme-black').props.opacity, 1);
  assert.equal(ring(root, 'st-theme-glass').props.opacity, 0);
  // o app mostrou: vale o dele
  w.settings.theme = 'terminus-black';
  root = screen();
  assert.equal(ring(root, 'st-theme-black').props.opacity, 1);
  // Vidro: ainda não instalado na pasta de temas
  w.themes = w.themes.filter((x) => x.name !== 'terminus-glass');
  root = screen();
  assert.equal(hasClick(root, 'st-theme-glass'), false);
  assert.equal(find(root, 'st-theme-glass').props.tooltip, T.theme.missing);
  assert.equal(find(root, 'st-theme-glass').props.opacity, 0.5);
  // "Mais temas…" abre o que o Herdr tem
  await click(root, 'st-theme-more');
  assert.deepEqual(w.runs.at(-1), ['app.settings', { section: 'look' }]);
});

test('o tamanho do texto: cada passo vira zoom_in ou zoom_out do app, o realce não espera o app, e o zoom fora dos passos apaga o realce e diz', async () => {
  const w = world();
  const sm = (r) => find(r, 'st-scale-mark').props;
  let root = screen();
  assert.equal(sm(root).left, 3 + 1 * 84, 'o zoom 1 é o normal');
  await click(root, 'st-scale-larger');
  assert.deepEqual(w.runs.map((r) => r[0]), ['app.zoom_in', 'app.zoom_in', 'app.zoom_in']);
  assert.equal(w.settings.zoom, 1.3);
  assert.equal(look().zoomBase, 1);
  root = screen();
  assert.equal(sm(root).left, 3 + 3 * 84);
  assert.equal(sm(root).opacity, 1);
  await click(root, 'st-scale-normal');
  assert.equal(w.settings.zoom, 1);
  assert.equal(look().zoomBase, null);
  assert.equal(sm(screen()).left, 3 + 1 * 84);
  // a pessoa mexeu no zoom por fora (Ctrl +): sem realce e a frase de por quê
  await click(screen(), 'st-scale-large');
  screen(); // o app já mostra o Grande: a escolha que esperava caduca
  w.settings.zoom = 1.6;
  root = screen();
  assert.equal(sm(root).opacity, 0, 'nenhum tamanho é este');
  measure(root);
  assert.match(texts(screen()), /O zoom está em 160%, fora destes passos/);
});

test('o formato do notch vai por comando (terminus.notch-layout-*), sem tocar nos arquivos do notch; ocultar e desligar também', async () => {
  const w = world();
  let root = screen();
  assert.equal(find(root, 'st-notch-mark').props.left, 3, 'sem nada no shared, a barra no topo');
  await click(root, 'st-notch-symbol');
  assert.deepEqual(w.runs.at(-1), ['terminus.notch-layout-symbol', undefined]);
  // o notch ainda não gravou o jeito novo: a escolha fica à vista
  assert.equal(find(screen(), 'st-notch-mark').props.left, 3 + 104);
  // o notch gravou o jeito novo (o terminus.notch.layout do shared dele): vale o dele
  w.shared['terminus.notch.layout'] = 'symbol';
  assert.equal(find(screen(), 'st-notch-mark').props.left, 3 + 104);
  w.shared['terminus.notch.layout'] = 'side';
  assert.equal(find(screen(), 'st-notch-mark').props.left, 3 + 2 * 104);
  for (const [l, cmd] of [['top', 'terminus.notch-layout-top'], ['float', 'terminus.notch-layout-float']]) {
    await click(screen(), `st-notch-${l}`);
    assert.equal(w.runs.at(-1)[0], cmd);
  }
  await click(screen(), 'st-notch-hide');
  assert.equal(w.runs.at(-1)[0], 'terminus.notch-hide');
  await click(screen(), 'st-notch-off');
  assert.equal(w.runs.at(-1)[0], 'terminus.notch-off');
  // um valor estranho no shared vale a barra no topo
  w.shared['terminus.notch.layout'] = 'float';
  screen(); // o notch mostrou o Flutuante: a escolha que esperava caduca
  w.shared['terminus.notch.layout'] = 'diagonal';
  assert.equal(find(screen(), 'st-notch-mark').props.left, 3);
});

test('os avisos: cada interruptor grava o seu no terminus.look; sem o aviso de terminar, o som fica apagado e sem clique; os pares da dica vêm do Electron', async () => {
  const w = world();
  let root = screen();
  for (const k of L.PREF_KEYS) {
    assert.equal(find(root, `st-pref-${k}`).props.id, `st-pref-${k}`);
    assert.ok(hasClick(root, `st-pref-${k}`), k);
    assert.ok(texts(root).includes(T.alerts[k][0]), k);
  }
  await click(root, 'st-pref-alerts');
  assert.equal(look().prefs.alerts, false);
  await click(screen(), 'st-pref-alerts');
  assert.equal(look().prefs.alerts, true);
  await click(screen(), 'st-pref-peek');
  assert.equal(look().prefs.peek, false);
  root = screen();
  assert.equal(hasClick(root, 'st-pref-sound'), false, 'sem o aviso, o som não se liga');
  assert.equal(find(root, 'st-pref-sound-row').kids.map(node)[0].props.opacity, 0.5);
  // nada pediu ao app
  assert.deepEqual(w.runs, []);
  // o som dos agentes e as atualizações ficam com o Herdr: só o caminho até lá
  await click(root, 'st-alerts-herdr-link');
  assert.deepEqual(w.runs.at(-1), ['app.settings', { section: 'alerts' }]);
  await click(root, 'st-about-updates');
  assert.deepEqual(w.runs.at(-1), ['app.settings', { section: 'updates' }]);
  // com o Electron aberto, a tela diz que é ele quem avisa
  assert.equal(find(screen(), 'st-alerts-electron-in'), null);
  assert.ok(find(screen({ snap: { sessions: [], electronAlive: true } }), 'st-alerts-electron-in'));
});

// ── As respostas prontas ─────────────────────────────────────────────────────────────────────────
test('as respostas prontas: as do Electron de partida; clicar edita, Enter salva, sair do campo salva, em branco tira, Esc desfaz', async () => {
  const w = world();
  let root = screen();
  const rows = () => ids(root).filter((id) => /^st-qr-\d+-text$/.test(id));
  assert.deepEqual(rows(), ['st-qr-1-text', 'st-qr-2-text', 'st-qr-3-text']);
  const text = texts(root);
  for (const q of T.quick.defaults) assert.ok(text.includes(q), q);
  // clicar numa linha cria o campo (num evento, nunca no render) e ele já nasce com o texto
  await click(root, 'st-qr-2-text');
  const input = globalThis.__lkinputs.at(-1);
  assert.equal(input.v, T.quick.defaults[1]);
  assert.equal(input.focused, true);
  root = screen();
  assert.ok(find(root, 'st-qr-2-box'), 'a linha virou o campo');
  assert.equal(find(root, 'st-qr-2-text'), null);
  // digitar não grava; o Enter grava
  input.v = '  Revise   tudo antes.  ';
  input.h.change({}, fakeCx());
  assert.equal(w.shared[L.LOOK_KEY], undefined, 'só digitar não grava');
  input.h.submit({}, fakeCx());
  assert.deepEqual(look().quickReplies, [T.quick.defaults[0], 'Revise tudo antes.', T.quick.defaults[2]]);
  assert.equal(input.released, undefined, 'o campo só se libera num evento seguinte');
  root = screen();
  assert.match(texts(root), /Revise tudo antes\./);
  assert.equal(find(root, 'st-qr-2-box'), null);
  // sair do campo (blur) também grava
  await click(root, 'st-qr-1-text');
  const second = globalThis.__lkinputs.at(-1);
  assert.equal(input.released, true, 'o campo de antes foi liberado num evento');
  second.v = 'Pode seguir, sim.';
  second.h.change({}, fakeCx());
  second.h.blur({}, fakeCx());
  assert.equal(look().quickReplies[0], 'Pode seguir, sim.');
  // o blur depois do Enter não grava de novo (a linha já fechou)
  const writes = w.sets.length;
  second.h.blur({}, fakeCx());
  assert.equal(w.sets.length, writes);
  // clicar noutra linha com uma em edição fecha a de antes
  root = screen();
  await click(root, 'st-qr-1-text');
  const third = globalThis.__lkinputs.at(-1);
  third.v = 'Terceira troca.';
  third.h.change({}, fakeCx());
  root = screen();
  await click(root, 'st-qr-3-text');
  assert.equal(look().quickReplies[0], 'Terceira troca.', 'trocar de linha salva a que estava aberta');
  // em branco: a linha sai (continua desenhada, fechando, e some)
  const fourth = globalThis.__lkinputs.at(-1);
  fourth.v = '   ';
  fourth.h.change({}, fakeCx());
  fourth.h.submit({}, fakeCx());
  assert.deepEqual(look().quickReplies, ['Terceira troca.', 'Revise tudo antes.']);
  root = screen();
  const closing = find(root, 'st-qr-3-reveal');
  assert.ok(closing, 'a linha que sai continua na tela, fechando');
  assert.equal(closing.props.opacity, 0);
  assert.equal(closing.props.h, 0);
  // Esc desfaz a edição, sem gravar
  await click(root, 'st-qr-2-text');
  const fifth = globalThis.__lkinputs.at(-1);
  fifth.v = 'Não vale.';
  fifth.h.change({}, fakeCx());
  find(screen(), 'st-qr-2-box').on.on_key_down({ key: 'escape' }, fakeCx());
  assert.deepEqual(look().quickReplies, ['Terceira troca.', 'Revise tudo antes.']);
  assert.ok(find(screen(), 'st-qr-2-text'));
});

test('as respostas prontas: adicionar abre a linha nova já em edição, Esc a tira, a lixeira tira e grava, o limite de 12 apaga o Adicionar', async () => {
  const w = world();
  let root = screen();
  await click(root, 'st-qr-add');
  const input = globalThis.__lkinputs.at(-1);
  assert.equal(input.v, '');
  root = screen();
  assert.ok(find(root, 'st-qr-4-box'), 'a linha nova nasce em edição');
  // a linha nova nasce fechada e cresce quando a medida chega (nada pula)
  assert.equal(find(root, 'st-qr-4-reveal').props.h, 0);
  measure(root, 30);
  assert.equal(find(screen(), 'st-qr-4-reveal').props.h, 30);
  input.v = 'Rode os testes.';
  input.h.change({}, fakeCx());
  input.h.submit({}, fakeCx());
  assert.deepEqual(look().quickReplies, [...T.quick.defaults, 'Rode os testes.']);
  // adicionar e desistir (Esc): nada se grava e a linha vazia sai
  await click(screen(), 'st-qr-add');
  const writes = w.sets.length;
  find(screen(), 'st-qr-5-box').on.on_key_down({ key: 'escape' }, fakeCx());
  assert.equal(w.sets.length, writes);
  assert.equal(find(screen(), 'st-qr-5-reveal').props.opacity, 0);
  // a lixeira tira e grava
  await click(screen(), 'st-qr-1-x');
  assert.deepEqual(look().quickReplies, [T.quick.defaults[1], T.quick.defaults[2], 'Rode os testes.']);
  assert.equal(find(screen(), 'st-qr-1-reveal').props.h, 0, 'a linha tirada fecha pela altura');
  // o limite
  w.shared[L.LOOK_KEY] = L.normalizeLook({ quickReplies: Array.from({ length: L.QUICK_MAX }, (_, i) => `r${i}`) });
  resetSettingsScreen();
  root = screen();
  assert.equal(hasClick(root, 'st-qr-add'), false);
  assert.equal(find(root, 'st-qr-add').props.tooltip, T.quick.full(L.QUICK_MAX));
  // sem nenhuma, a tela diz o que o cartão faz
  w.shared[L.LOOK_KEY] = L.normalizeLook({ quickReplies: [] });
  resetSettingsScreen();
  measure(screen());
  assert.match(texts(screen()), /Nenhuma resposta pronta/);
});

test('as respostas prontas que mudam por fora (um import) refazem as linhas, mas não no meio de uma edição', async () => {
  const w = world();
  let root = screen();
  assert.ok(find(root, 'st-qr-1-text'));
  w.shared[L.LOOK_KEY] = L.normalizeLook({ quickReplies: ['Só esta.'] });
  root = screen();
  assert.match(texts(root), /Só esta\./);
  assert.equal(ids(root).filter((id) => /^st-qr-\d+-text$/.test(id)).length, 1);
  // no meio de uma edição, a lista de fora não tira o campo da pessoa
  await click(root, ids(root).find((id) => /^st-qr-\d+-text$/.test(id)));
  w.shared[L.LOOK_KEY] = L.normalizeLook({ quickReplies: ['Outra de fora.'] });
  root = screen();
  assert.ok(ids(root).some((id) => /^st-qr-\d+-box$/.test(id)));
});

// ── As personas ──────────────────────────────────────────────────────────────────────────────────
test('as personas: a lista do retrato, "sua" nas do dono; Nova persona e Abrir a pasta pedem à parte das personas e o resultado fica dito', async () => {
  world();
  const log = [];
  const actions = { request: request(log, { 'persona.new': { ok: true, file: 'x.md' }, 'persona.folder': { error: 'no espelho a pasta é do Electron' } }) };
  let root = screen({}, actions);
  assert.ok(find(root, 'st-persona-revisor'));
  assert.match(texts(find(root, 'st-persona-mobile')), /Mobile \| sem descrição \| sua/);
  assert.match(texts(find(root, 'st-persona-revisor')), /Só lê e aponta/);
  await click(root, 'st-persona-new', fakeCx());
  assert.deepEqual(log, [['persona.new', undefined]]);
  root = screen({}, actions);
  measure(root);
  assert.match(texts(screen({}, actions)), /criei uma persona nova pelo modelo/);
  await click(root, 'st-persona-folder');
  assert.deepEqual(log.at(-1), ['persona.folder', undefined]);
  measure(screen({}, actions));
  assert.match(texts(screen({}, actions)), /no espelho a pasta é do Electron/);
  // enquanto um pedido anda, os dois botões ficam apagados
  let release;
  const slow = { request: () => new Promise((r) => (release = r)) };
  const cx = fakeCx();
  find(screen({}, slow), 'st-persona-new').on.on_click({}, cx);
  assert.equal(hasClick(screen({}, slow), 'st-persona-new'), false);
  assert.equal(hasClick(screen({}, slow), 'st-persona-folder'), false);
  release({ ok: true });
  await cx.settle();
  assert.equal(hasClick(screen({}, slow), 'st-persona-new'), true);
  // sem persona no retrato (o motor ainda não carregou), a lista fica vazia sem erro
  assert.ok(find(screen({ snap: { sessions: [] } }), 'st-persona-list'));
});

// ── Levar a configuração ─────────────────────────────────────────────────────────────────────────
test('exportar: escolhe a pasta, pede ao serviço, diz o que saiu e onde; cancelar não faz nada; erro vira recado vermelho', async () => {
  const w = world();
  const log = [];
  const actions = { request: request(log, { 'look.export': { ok: true, path: 'C:/docs/terminus-config-2026-12-09.json', triggers: 3, groups: 2 } }) };
  // cancelou o seletor
  await click(screen({}, actions), 'st-export');
  assert.deepEqual(log, []);
  assert.equal(hasClick(screen({}, actions), 'st-export'), true, 'o botão volta');
  w.picks.folder = 'C:/docs';
  await click(screen({}, actions), 'st-export');
  assert.deepEqual(log, [['look.export', { folder: 'C:/docs' }]]);
  measure(screen({}, actions));
  assert.match(texts(screen({}, actions)), /exportada: 3 gatilho\(s\) e 2 grupo\(s\) em C:\/docs\/terminus-config-2026-12-09\.json/);
  const bad = { request: request([], { 'look.export': { error: 'não consegui gravar: disco cheio' } }) };
  await click(screen({}, bad), 'st-export');
  measure(screen({}, bad));
  assert.match(texts(screen({}, bad)), /disco cheio/);
});

test('importar: escolhe o arquivo, mostra a prévia com Importar e Cancelar, e só o Importar muda; o espelho diz que entra só o que é daqui', async () => {
  const w = world();
  const log = [];
  const preview = { ok: true, file: 'minha.json', app: '0.2.56', triggers: 2, groups: 1, backups: 'C:/casa/terminus/backups', mine: false };
  const actions = {
    request: request(log, {
      'look.import.preview': preview,
      'look.import.apply': { ok: true, triggers: 2, groups: 0, skipped: ['o grupo “A”: a sessão “B” já está num grupo daqui'], backup: 'C:/casa/terminus/backups/x.json' },
    }),
  };
  // sem escolher arquivo: nada
  await click(screen({}, actions), 'st-import');
  assert.deepEqual(log, []);
  w.picks.files = ['C:/docs/minha.json'];
  await click(screen({}, actions), 'st-import');
  assert.deepEqual(log, [['look.import.preview', { path: 'C:/docs/minha.json' }]]);
  let root = screen({}, actions);
  measure(root);
  root = screen({}, actions);
  assert.equal(find(root, 'st-importbox-reveal').props.opacity, 1, 'a prévia abriu');
  const ask = texts(find(root, 'st-import-ask'));
  assert.match(ask, /Importar minha\.json \(do Terminus 0\.2\.56\)\?/);
  assert.match(ask, /Entram 2 gatilho\(s\) e 1 grupo\(s\)/);
  assert.match(ask, /C:\/casa\/terminus\/backups/);
  // Cancelar: a prévia fecha, nada se aplica
  await click(root, 'st-import-cancel');
  assert.equal(find(screen({}, actions), 'st-importbox-reveal').props.opacity, 0);
  assert.equal(log.some((x) => x[0] === 'look.import.apply'), false);
  // de novo, e Importar: aplica, diz o que entrou e o que ficou de fora
  await click(screen({}, actions), 'st-import');
  await click(screen({}, actions), 'st-import-go');
  assert.deepEqual(log.at(-1), ['look.import.apply', { path: 'C:/docs/minha.json' }]);
  measure(screen({}, actions));
  const done = texts(screen({}, actions));
  assert.match(done, /importada: 2 gatilho\(s\) e 0 grupo\(s\) — ficaram de fora o grupo “A”: a sessão “B” já está num grupo daqui/);
  assert.equal(find(screen({}, actions), 'st-importbox-reveal').props.opacity, 0);
  // no espelho: a prévia diz que só as preferências, a aparência e as respostas entram
  const mirror = { request: request([], { 'look.import.preview': { ...preview, mine: true }, 'look.import.apply': { ok: true, triggers: 0, groups: 0, skipped: [], mine: true } }) };
  await click(screen({}, mirror), 'st-import');
  assert.match(texts(find(screen({}, mirror), 'st-import-ask')), /quem manda nos gatilhos e nos grupos é o Terminus \(Electron\)/);
  await click(screen({}, mirror), 'st-import-go');
  measure(screen({}, mirror));
  assert.match(texts(screen({}, mirror)), /importada: as preferências, a aparência e as respostas prontas/);
  // um arquivo que não presta vira recado vermelho
  const junk = { request: request([], { 'look.import.preview': { error: 'o arquivo não é uma configuração do Terminus' } }) };
  await click(screen({}, junk), 'st-import');
  measure(screen({}, junk));
  assert.match(texts(screen({}, junk)), /o arquivo não é uma configuração do Terminus/);
});

test('o sobre: nome, versão do app e os atalhos do keys.json', () => {
  world({ version: '0.4.2' });
  const text = texts(find(screen(), 'st-about'));
  assert.match(text, /Terminus 0\.4\.2 · Desenvolvido por: Samuel Casseb/);
  assert.match(text, /terminus\.answer-1/);
  assert.match(text, /terminus\.manager/);
});

// ── O seletor do painel ──────────────────────────────────────────────────────────────────────────
test('o seletor do painel: três ícones, o realce na escolha de agora, e só as outras têm clique', async () => {
  const picked = [];
  const sw = (view) => viewSwitch(THEME, view, (v) => picked.push(v));
  assert.deepEqual(VIEW_ORDER, L.VIEWS);
  for (const [i, v] of L.VIEWS.entries()) {
    const root = sw(v);
    assert.equal(find(root, 'terminus-view-mark').props.left, CELL.pad + i * (CELL.w + CELL.gap));
    assert.equal(markLeft(v), find(root, 'terminus-view-mark').props.left);
    for (const o of L.VIEWS) assert.equal(hasClick(root, `terminus-view-${o}`), o !== v, `${v}/${o}`);
  }
  assert.ok(find(sw('full'), 'terminus-view-mark').props.motion, 'o realce corre com mola');
  await click(sw('full'), 'terminus-view-sessions');
  await click(sw('sessions'), 'terminus-view-limits');
  assert.deepEqual(picked, ['sessions', 'limits']);
  assert.equal(find(sw('full'), 'terminus-view-limits').props.tooltip, T.switch.limits);
  // os ícones existem em cada pasta de mod
  for (const f of ['view-all', 'view-limits', 'view-sessions']) assert.ok(fs.existsSync(new URL(`../defaults/mods/terminus/icons/${f}.svg`, import.meta.url)), f);
  // o botão dos ajustes abre o gerenciador na aba
  const opened = [];
  await click(settingsButton(THEME, () => opened.push('settings')), 'terminus-open-settings');
  assert.deepEqual(opened, ['settings']);
});

// ── As contas puras da tela ──────────────────────────────────────────────────────────────────────
test('as contas da tela: as linhas das respostas, os cartões dos temas e o jeito do notch', () => {
  let n = 0;
  const seq = () => ++n;
  let rows = C.rowsOf(['A', 'B'], seq);
  assert.deepEqual(rows.map((r) => r.key), [1, 2]);
  rows = C.withText(rows, 2, '  Novo   texto ', 100);
  assert.deepEqual(C.listOf(rows), ['A', 'Novo texto']);
  rows = C.withText(rows, 1, '', 100);
  assert.equal(rows[0].gone, true);
  assert.deepEqual(C.liveTexts(rows), ['Novo texto']);
  assert.equal(C.purge(rows, 150, 260).length, 2);
  assert.equal(C.purge(rows, 400, 260).length, 1);
  rows = C.withoutRow(rows, 2, 200);
  assert.deepEqual(C.listOf(rows), []);
  assert.equal(C.canAdd(C.rowsOf(Array.from({ length: 12 }, (_, i) => `r${i}`), seq)), false);
  assert.equal(C.canAdd([]), true);
  assert.equal(C.sameList(['A'], ['A']), true);
  assert.equal(C.sameList(['A'], ['A', 'B']), false);
  // os cartões: com o tema na pasta, as cores dele; sem, as do arquivo que vai ser gravado
  const cards = C.themeCards([{ name: 'terminus-black', colors: { background: '#000000', chrome: '#010101', accent: '#123456', foreground: '#fefefe' } }], 'terminus-black');
  assert.deepEqual(cards.map((c) => [c.id, c.installed, c.on]), [['black', true, true], ['glass', false, false]]);
  assert.equal(cards[0].colors.chrome, '#010101');
  assert.equal(cards[1].colors.background, L.THEME_FILES['terminus-glass'].background);
  assert.equal(cards[1].colors.chrome, L.THEME_FILES['terminus-glass'].colors.chrome);
  assert.equal(C.themeCards(null, null).length, 2);
  assert.equal(C.notchLayoutNow('side'), 'side');
  assert.equal(C.notchLayoutNow('x'), 'top');
  assert.equal(C.notchLayoutNow(undefined), 'top');
  assert.equal(C.notchCommand('float'), 'terminus.notch-layout-float');
  assert.equal(C.zoomPercent(1.25), 125);
  assert.equal(C.exportName(Date.UTC(2026, 11, 9, 23, 59)), 'terminus-config-2026-12-09.json');
  // os textos
  assert.equal(byLanguage.en.sections.look, 'Look');
});
