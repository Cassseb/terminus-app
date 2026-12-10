// Terminus: as telas da máquina (pacote S1) desenhadas no Node, com o `gpui-kit` e o `gpui-base` de mentira (um
// gancho de carga troca os módulos do app, como em attach-view.test.mjs): cada elemento guarda o id, as medidas, o
// texto, o movimento (`transition`) e o clique, e o teste lê e clica. Confere: o cartão do painel (os recursos, a
// pílula do estado, a barra que só corre depois de medida, abrir a aba), a aba (o resumo, as células, o gráfico em
// segmentos, os avisos com o liga-desliga na hora, "O que pesa" com o fechar em dois cliques, "Ler agora", "Pedir
// ao Maestro") e as contas puras (machine-calc.js) nas duas línguas. O desenho de verdade fica para a prova.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const GPUI = `
function el(kind) {
  const node = { kind, kids: [], props: {}, on: {}, motion: [] };
  const proxy = new Proxy(node, {
    get(_t, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop === '__node') return node;
      // como o de verdade: child(null) e um booleano não são elemento (o app lança, ou escreve "false")
      if (prop === 'child') return (c) => { if (c === null || c === undefined || typeof c === 'boolean') throw new Error('child(' + c + ')'); node.kids.push(c); return proxy; };
      if (prop === 'children') return (cs) => { for (const c of cs) { if (c === null || c === undefined || typeof c === 'boolean') throw new Error('children([' + c + '])'); node.kids.push(c); } return proxy; };
      if (prop === 'when') return (cond, fn) => (cond ? fn(proxy) : proxy);
      if (prop === 'transition' || prop === 'spring') return (p) => { node.motion.push(p); return proxy; };
      if (prop === 'hover' || prop === 'active' || prop === 'focus') return () => proxy;
      if (prop.startsWith('on_')) return (...a) => { node.on[prop] = a[a.length - 1]; return proxy; };
      return (...a) => { node.props[prop] = a.length > 1 ? a : a[0]; return proxy; };
    },
  });
  return proxy;
}
export const div = () => el('div');
export const h_flex = () => el('h_flex');
export const v_flex = () => el('v_flex');
export const svg = (p) => { const e = el('svg'); e.__node.props.src = p; return e; };
export const InputState = {};
export const Input = {};
// o PathBuilder guarda os passos; window.paint_path devolve um elemento com o traço e a cor
function builder(o) {
  const b = {
    move_to: (x, y) => (o.ops.push(['M', x, y]), b),
    line_to: (x, y) => (o.ops.push(['L', x, y]), b),
    dash_array: (d) => ((o.dash = d), b),
    close: () => (o.ops.push(['Z']), b),
    build: () => ({ kind: o.kind, width: o.width, dash: o.dash ?? null, ops: [...o.ops] }),
  };
  return b;
}
export const PathBuilder = { stroke: (width) => builder({ kind: 'stroke', width, ops: [] }), fill: () => builder({ kind: 'fill', ops: [] }) };
globalThis.__paths = 0;
globalThis.window = { paint_path(path, color) { globalThis.__paths += 1; const e = el('path'); e.__node.props.path = path; e.__node.props.color = color; return e; } };
`;
// o herdr e o terminus de mentira: view/limits.js (o bloco da máquina no painel compacto) os importa
const HERDR = `
export const settings = () => ({ zoom: 1 });
export const theme = () => ({});
export const appHome = () => '';
export const terminals = () => [];
export const run = () => null;
export const shared = () => undefined;
export const setShared = () => null;
`;
const TERMINUS = `export const readTail = () => null;`;
const MODS = { 'gpui-kit': GPUI, 'gpui-base': GPUI, herdr: HERDR, terminus: TERMINUS };
const HOOKS = `
const mods = ${JSON.stringify(MODS)};
export async function resolve(specifier, context, next) {
  if (Object.prototype.hasOwnProperty.call(mods, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(mods[specifier]), shortCircuit: true };
  return next(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`);

const { machineCard } = await import('../defaults/mods/terminus/view/machine-card.js');
const screen = await import('../defaults/mods/terminus/view/machine-screen.js');
const { machineScreen } = screen;
const calc = await import('../defaults/mods/terminus/view/machine-calc.js');
const ui = await import('../defaults/mods/terminus/view/machine-ui.js');
const { byLanguage } = await import('../defaults/mods/terminus/texts/machine.js');
const { createMachine } = await import('../defaults/mods/terminus/units/machine-core.js');
const { limitsView, machineView } = await import('../defaults/mods/terminus/view/limits.js');

const { pt: P, en: E } = byLanguage;
const t = new Proxy({}, { get: (_o, k) => (typeof k === 'string' ? '#808080' : undefined) });
const node = (el) => el?.__node ?? (el && Array.isArray(el.kids) ? el : null);
function walk(el, fn) {
  const n = node(el);
  if (!n) return;
  fn(n);
  for (const k of n.kids) walk(k, fn);
}
const byId = (el, id) => {
  let found = null;
  walk(el, (n) => {
    if (n.props.id === id) found ??= n;
  });
  return found;
};
const ids = (el) => {
  const out = [];
  walk(el, (n) => n.props.id && out.push(n.props.id));
  return out;
};
const texts = (el) => {
  const out = [];
  const go = (e) => (typeof e === 'string' ? out.push(e) : node(e)?.kids.forEach(go));
  go(el);
  return out;
};
const has = (el, re) => texts(el).some((s) => re.test(s));
function fakeCx() {
  return { notified: 0, stopped: 0, notify() { this.notified += 1; }, stop_propagation() { this.stopped += 1; } };
}
const click = (n, cx = fakeCx()) => {
  n.on.on_click({}, cx);
  return cx;
};

const KB = 1024 * 1024;
const NOW = 1_700_000_000_000;

/** O retrato de uma máquina no Windows, pela mesma parte (sem o app). */
async function machineSnap({ info, disks, steps = 1, extra = {} } = {}) {
  let now = NOW;
  const listeners = new Map();
  const svc = { log() {}, tickNow() {}, emit() {}, on: (n, f) => listeners.set(n, f), handle() {}, every() {}, snap: { sessions: [], electronAlive: false }, mode: null };
  const api = createMachine(svc, {
    now: () => now,
    host: {
      machine: async () => ({
        platform: 'win32',
        info: info ?? { total: 32 * KB, free: 16 * KB, swapTotal: 40 * KB, swapFree: 24 * KB },
        cpus: [{ times: { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 } }],
        cores: 8,
        disks: disks ?? [{ name: 'C:', freeMB: 200 * 1024, totalMB: 500 * 1024 }],
      }),
    },
  });
  for (let i = 0; i < steps; i++) {
    await api.sample();
    now += 30_000;
  }
  const snap = { sessions: [], ...extra };
  listeners.get('snapshot')(snap);
  return snap;
}

const detail = (over = {}) => ({
  at: NOW - 20_000,
  reading: false,
  error: null,
  sessions: [
    { id: 's1', name: 'api', state: 'busy', mb: 1620, heavy: [{ pid: 101, label: 'next dev :3013', mb: 900 }] },
    { id: 's2', name: 'web', state: 'idle', mb: 410, heavy: [] },
  ],
  apps: [{ name: 'node', n: 3, mb: 1220 }, { name: 'chrome', n: 2, mb: 900 }],
  ...over,
});

// ── as contas ──────────────────────────────────────────────────────────────────────────────────
test('as células: memória, compromisso, discos, CPU, na ordem do Electron, com os textos nas duas línguas', async () => {
  const snap = await machineSnap({ steps: 2 });
  const pt = calc.cellsOf(snap.machine, P);
  assert.deepEqual(pt.map((c) => c.key), ['mem', 'commit', 'disk-C:']);
  assert.deepEqual(pt.map((c) => c.label), ['Memória', 'Compromisso', 'Disco C:']);
  assert.deepEqual(pt.map((c) => c.value), ['50%', '40%', '200 GB']);
  assert.match(pt[0].title, /16,0 GB livres de 32,0 GB/);
  assert.match(pt[1].title, /prometeu aos programas/);
  const en = calc.cellsOf(snap.machine, E);
  assert.deepEqual(en.map((c) => c.label), ['Memory', 'Commit', 'Disk C:']);
  assert.equal(en[2].value, '200 GB');
  assert.equal(calc.cellsOf(null, P).length, 0);
});

test('as notas: o pior nível primeiro, na língua da tela', async () => {
  const snap = await machineSnap({
    info: { total: 32 * KB, free: 1 * KB, swapTotal: 40 * KB, swapFree: 4 * KB }, // memória crítica, compromisso a 90%: atenção
    disks: [{ name: 'C:', freeMB: 8 * 1024, totalMB: 500 * 1024 }], // disco em atenção
  });
  assert.equal(snap.machine.worst, 'crit');
  assert.deepEqual(calc.notesOf(snap.machine, P), ['memória com 1,0 GB livres', 'compromisso em 90%', 'disco C: com 8,0 GB livres']);
  assert.deepEqual(calc.notesOf(snap.machine, E), ['memory with 1.0 GB free', 'commit at 90%', 'disk C: with 8.0 GB free']);
  assert.deepEqual(calc.notesOf((await machineSnap()).machine, P), []);
});

test('a linha: os pontos do Spark do Electron (x pela posição, 1 px de folga), os vazios de fora; em % na caixa que estica', () => {
  // 60 × 14 como o Spark: x = i/(n−1)·60, y = 14 − 1 − v/100·12
  assert.deepEqual(ui.tracePoints([0, 50, null, 100], 60, 14), [[0, 13], [20, 7], [60, 1]]);
  // sem largura (o gráfico da aba, que estica), x em % e sem folga
  assert.deepEqual(ui.tracePoints([10, 90], null, 100, 0), [['0%', 90], ['100%', 10]]);
  assert.equal(ui.tracePoints([5, null], 60, 14), null, 'um ponto só não faz linha');
  assert.equal(ui.tracePoints([], 60, 14), null);
  // o traço: um elemento só, do tamanho da caixa, refeito só quando os pontos mudam
  const before = globalThis.__paths;
  const a = node(ui.trace('t-line', [10, 20, 30], 60, 14, '#ff0000'));
  assert.equal(a.kind, 'path');
  assert.deepEqual([a.props.w, a.props.h, a.props.color], [60, 14, '#ff0000']);
  assert.equal(a.props.path.kind, 'stroke');
  assert.equal(a.props.path.width, 1.4);
  assert.deepEqual(a.props.path.ops.map((o) => o[0]), ['M', 'L', 'L']);
  const again = node(ui.trace('t-line', [10, 20, 30], 60, 14, '#ff0000'));
  assert.equal(again.props.path, a.props.path, 'os mesmos pontos, o mesmo traço guardado');
  assert.notEqual(node(ui.trace('t-line', [10, 20, 40], 60, 14, '#ff0000')).props.path, a.props.path, 'ponto novo, traço novo');
  assert.equal(globalThis.__paths - before, 3);
  assert.equal(ui.trace('t-none', [null, 4], 60, 14, '#ff0000'), null);
  assert.equal(calc.yOf(90, 150), 15);
  assert.equal(calc.yOf(150, 150), 0, 'acima de 100 prende em 100');
  assert.equal(calc.chartReady([{}]), false);
  assert.equal(calc.chartReady([{}, {}]), true);
  assert.equal(calc.chartSpanMin([{ at: 0 }, { at: 600_000 }]), 10);
  assert.deepEqual(calc.chartSeries([{ mem: 1, commit: null, cpu: null }]).map((s) => s.key), ['mem'], 'sem compromisso (Mac, Linux) a série some');
});

test('a grade: as colunas e a largura de cada célula, em px (a barra de dentro nasce com a largura certa)', () => {
  assert.deepEqual(calc.gridOf(760, 5), { inner: 732, cols: 4, cell: 175 });
  assert.equal(calc.gridOf(400, 5).cols, 2);
  assert.equal(calc.gridOf(300, 5).cols, 1);
  assert.equal(calc.gridOf(null, 3).cols, 3, 'sem a largura medida supõe 720');
  assert.equal(calc.gridOf(1600, 2).cols, 2, 'nunca mais colunas que células');
  assert.deepEqual(calc.barFractions([{ mb: 200 }, { mb: 100 }]), [1, 0.5]);
});

// ── o cartão do painel ─────────────────────────────────────────────────────────────────────────
test('sem retrato da máquina, ou com "Mostrar no painel" desligado, o cartão não existe', async () => {
  assert.equal(machineCard(t, { snap: { sessions: [] } }, null), null);
  assert.equal(machineCard(t, { snap: null }, null), null);
  const snap = await machineSnap();
  snap.machinePrefs = { show: false, alerts: true };
  assert.equal(machineCard(t, { snap }, null), null);
});

test('o cartão: o título, "em ordem", os recursos sempre à vista em duas colunas e a barra que só corre depois de medida', async () => {
  const snap = await machineSnap({ steps: 2 });
  const card = machineCard(t, { snap, now: NOW }, null);
  // nasce fechado (altura 0, sem opacidade) e cresce, pelo movimento nativo
  const wrap = byId(card, 'machine-card-reveal');
  assert.equal(wrap.props.h, 0);
  assert.equal(wrap.props.opacity, 0);
  assert.deepEqual(wrap.motion, ['height', 'opacity']);
  const all = texts(card);
  assert.ok(all.includes('Máquina'));
  assert.ok(all.includes('em ordem'));
  // a grade 2 × 2 do Electron fica FORA do "Mais": à vista com o cartão fechado
  const grid = byId(card, 'machine-metrics');
  assert.ok(grid, 'a grade');
  for (const label of ['Memória', 'Compromisso', 'Disco C:']) assert.ok(texts(grid).includes(label), label);
  assert.ok(all.includes('50%') && all.includes('40%') && all.includes('200 GB'));
  assert.ok(ids(grid).includes('machine-tile-mem') && ids(grid).includes('machine-tile-disk-C:'));
  assert.equal(node(grid).kids.length, 2, 'duas fileiras: memória e compromisso; o disco com a vaga ao lado');
  assert.ok(!ids(byId(card, 'machine-more-reveal')).includes('machine-tile-mem'), 'os recursos não dependem do "Mais"');
  assert.match(byId(card, 'machine-tile-mem').props.tooltip, /16,0 GB livres de 32,0 GB/);
  // a barra: sem medida a largura é 0; medida, vai a % do valor, correndo (transition de width)
  const fill = () => byId(machineCard(t, { snap, now: NOW }, null), 'machine-bar-mem-fill');
  assert.equal(fill().props.w, 0);
  assert.deepEqual(fill().motion, ['width']);
  assert.equal(fill().props.h, 3, 'a barrinha de 3 px');
  const cx = fakeCx();
  byId(card, 'machine-bar-mem').on.on_size_change({ width: 120, height: 3 }, cx);
  assert.equal(cx.notified, 1, 'a medida pede um quadro novo');
  assert.equal(fill().props.w, 60, '50% de 120 px');
  byId(card, 'machine-bar-mem').on.on_size_change({ width: 120.2, height: 3 }, cx);
  assert.equal(cx.notified, 1, 'a mesma medida não repinta');
  // o que ocupa pouco aparece mesmo assim: no mínimo 4% da barra, como o Electron
  const tiny = byId(machineCard(t, { snap: { ...snap, machine: { ...snap.machine, mem: { ...snap.machine.mem, usedPct: 0 } } }, now: NOW }, null), 'machine-bar-mem-fill');
  assert.equal(tiny.props.w, 4.8, '4% de 120 px');
  // em ordem, a barrinha é o verde fixo do Electron
  assert.equal(fill().props.bg, '#10b981');
});

test('o cartão com o estado crítico: a pílula traz a nota do pior nível, o alerta e a borda vermelha', async () => {
  const snap = await machineSnap({ info: { total: 32 * KB, free: 1 * KB, swapTotal: 40 * KB, swapFree: 24 * KB } });
  const card = machineCard(t, { snap, now: NOW }, null);
  assert.ok(texts(byId(card, 'machine-status')).includes('memória com 1,0 GB livres'));
  assert.ok(!texts(card).includes('em ordem'));
  const inner = byId(card, 'machine-card-inner');
  // o tema de mentira é claro (#808080): a paleta clara do Electron, o --high com 45%
  assert.equal(inner.props.border_color, '#d4303073', 'a borda no vermelho com 45%');
  assert.ok(walkSvg(byId(card, 'machine-status')).includes('mods/terminus/icons/alert.svg'), 'o ícone de alerta na pílula');
  assert.equal(byId(card, 'machine-status').props.text_color, '#d43030');
  assert.equal(byId(card, 'machine-bar-mem-fill').props.bg, '#d43030', 'a barrinha da memória no vermelho');
});

const walkSvg = (el) => {
  const out = [];
  walk(el, (n) => n.props.src && out.push(n.props.src));
  return out;
};

test('o botão ↗ do cartão abre a aba Máquina (pelas ações, ou pelo serviço)', async () => {
  const snap = await machineSnap();
  const opened = [];
  const card = machineCard(t, { snap, now: NOW }, { openManager: (tab) => opened.push(tab) });
  const cx = click(byId(card, 'machine-open'));
  assert.deepEqual(opened, ['machine']);
  assert.equal(cx.stopped, 1, 'o clique não chega ao que está embaixo');
  // sem ações e sem serviço, o clique não quebra
  click(byId(machineCard(t, { snap, now: NOW }, null), 'machine-open'));
});

test('o painel compacto: a máquina é um bloco dela (o título e o cartão), fora da coluna dos limites', async () => {
  const snap = await machineSnap();
  snap.limits = { windows: [], note: null };
  const block = machineView(t, snap, NOW);
  assert.equal(node(block).props.id, 'terminus-machine');
  assert.ok(texts(block).includes('MÁQUINA'));
  assert.ok(ids(block).includes('machine-card-reveal'));
  assert.ok(!ids(limitsView(t, snap, NOW)).includes('machine-card-reveal'), 'a coluna dos limites não repete o cartão');
  assert.equal(machineView(t, { limits: { windows: [], note: null } }, NOW), null, 'sem amostra não há bloco');
});

// ── a aba ──────────────────────────────────────────────────────────────────────────────────────
function draw(snap, { width = 760, request = () => Promise.resolve({ ok: true }), now = NOW, compact = false } = {}) {
  const calls = [];
  const actions = { request: (op, p) => (calls.push([op, p]), request(op, p)), openManager() {} };
  return { calls, el: machineScreen(t, { snap, mode: null, attention: [], now }, actions, { width, compact }), actions };
}

test('sem retrato, a aba diz que está medindo', async () => {
  assert.deepEqual(texts(draw(null).el), [P.measuring]);
  assert.deepEqual(texts(draw({ sessions: [] }).el), [P.measuring]);
});

test('a aba tudo em ordem: o resumo, as células, o gráfico e os avisos', async () => {
  const snap = await machineSnap({ steps: 4 });
  snap.machineDetail = detail();
  const { el } = draw(snap);
  const all = texts(el);
  assert.ok(all.includes('Tudo em ordem'));
  assert.ok(all.some((s) => /memória, compromisso, disco e CPU dentro do normal · medido/.test(s)));
  assert.ok(all.includes('MEMÓRIA') && all.includes('COMPROMISSO') && all.includes('DISCO C:'));
  assert.ok(all.includes(P.chartTitle) && all.includes(P.alertsTitle));
  assert.ok(all.includes('há 2 min'), 'os 4 pontos cobrem 90 s');
  assert.ok(all.includes('agora'));
  // o botão do Maestro não é o principal quando tudo está em ordem
  assert.ok(byId(el, 'mc-ask'));
  // a barra de cada célula já nasce na largura certa (a da célula menos o respiro), sem medir
  const cell = byId(el, 'mc-cell-mem');
  assert.equal(cell.props.w, 237, 'três células em três colunas');
  assert.equal(byId(el, 'mc-bar-mem-fill').props.w, 105.5, '50% de 237 − 26');
  assert.deepEqual(byId(el, 'mc-bar-mem-fill').motion, ['width']);
});

test('a aba com o pior nível: a manchete, as outras notas e o botão do Maestro em destaque', async () => {
  const snap = await machineSnap({ info: { total: 32 * KB, free: 1 * KB, swapTotal: 40 * KB, swapFree: 4 * KB } });
  const { el } = draw(snap);
  const all = texts(el);
  assert.ok(all.includes('memória com 1,0 GB livres'));
  assert.ok(all.some((s) => /^e mais: compromisso em 90% · medido/.test(s)));
  assert.ok(!all.includes('Tudo em ordem'));
  assert.ok(walkSvg(el).includes('mods/terminus/icons/alert.svg'));
});

test('o gráfico: uma linha inteira por série (a polyline do Electron, 1,8 px, x em %) e a linha de 90% tracejada', async () => {
  const snap = await machineSnap({ steps: 6 });
  const { el } = draw(snap);
  const chart = byId(el, 'mc-chart');
  assert.equal(chart.props.h, 150);
  // uma linha por série com valor (memória e compromisso; a CPU ainda não tem média), cada uma um traço só
  assert.deepEqual(ids(chart).filter((i) => i.startsWith('mc-line-')), ['mc-line-mem', 'mc-line-commit']);
  const mem = node(byId(el, 'mc-line-mem').kids[0]);
  assert.equal(mem.props.path.width, 1.8);
  assert.equal(mem.props.path.ops.length, 6, 'um ponto a cada 30 s');
  assert.equal(mem.props.path.ops[0][1], '0%');
  assert.equal(mem.props.path.ops[5][1], '100%');
  // a de 90%: tracejada, 4 e 4
  const warn = node(byId(el, 'mc-warn').kids[0]);
  assert.deepEqual(warn.props.path.dash, [4, 4]);
  // sem pontos suficientes: a frase de espera
  const one = await machineSnap({ steps: 1 });
  assert.ok(texts(draw(one).el).includes(P.chartWait));
  assert.equal(ids(draw(one).el).filter((i) => i.startsWith('mc-line-')).length, 0);
});

test('o liga-desliga muda na hora e pede ao serviço; se o pedido falha, volta', async () => {
  const snap = await machineSnap();
  snap.machinePrefs = { show: true, alerts: true };
  const first = draw(snap);
  const cx = fakeCx();
  const toggleOf = (el) => byId(el, 'mc-sw-alerts-toggle');
  assert.equal(toggleOf(first.el).props.bg, '#808080', 'ligado');
  byId(first.el, 'mc-sw-alerts').on.on_click({}, cx);
  assert.deepEqual(first.calls, [['machine.prefs', { alerts: false }]]);
  assert.equal(cx.notified >= 1, true);
  // antes do retrato chegar, a tela já mostra desligado
  const again = draw(snap);
  const knob = (el) => byId(el, 'mc-sw-alerts-toggle-knob').props.left;
  assert.equal(knob(again.el) < knob(first.el), true, 'o botão correu para o lado de desligado');
  // o retrato chegou igual ao que se pediu: a tela larga o palpite e segue o retrato
  snap.machinePrefs = { show: true, alerts: false };
  assert.equal(knob(draw(snap).el), knob(again.el));
  // um pedido que falha desfaz
  snap.machinePrefs = { show: true, alerts: true };
  const failing = draw(snap, { request: () => Promise.reject(new Error('x')) });
  byId(failing.el, 'mc-sw-show').on.on_click({}, cx);
  await new Promise((r) => setTimeout(r, 0));
  const after = draw(snap);
  assert.equal(byId(after.el, 'mc-sw-show-toggle-knob').props.left, byId(first.el, 'mc-sw-show-toggle-knob').props.left, 'voltou a ligado');
});

test('com o Electron aberto a aba diz que é ele quem avisa', async () => {
  const snap = await machineSnap();
  assert.ok(!texts(draw(snap).el).includes(P.alertsElectron));
  snap.electronAlive = true;
  assert.ok(texts(draw(snap).el).includes(P.alertsElectron));
});

test('"O que pesa": as sessões com o que abriram, os programas e a hora da leitura', async () => {
  const snap = await machineSnap();
  snap.machineDetail = detail();
  const { el } = draw(snap);
  const all = texts(el);
  assert.ok(all.includes('api') && all.includes('1,6 GB'));
  assert.ok(all.includes('next dev :3013') && all.includes('0,9 GB'));
  assert.ok(all.includes('node') && all.includes('×3') && all.includes('chrome'));
  assert.ok(all.some((s) => /^lido .* · atualiza sozinho a cada 30 s/.test(s)));
  assert.equal(byId(el, 'mc-s-s1-bar-fill').motion[0], 'width');
  // sem leitura ainda
  const none = draw(snap);
  snap.machineDetail = null;
  assert.ok(texts(draw(snap).el).includes(P.reading));
  assert.ok(none.calls.length === 0);
  // a 1ª olhada pede a leitura (uma vez, não a cada quadro)
  const first = draw(snap, { now: NOW + 1e6 });
  assert.deepEqual(first.calls[0], ['machine.detail', {}]);
  assert.equal(draw(snap, { now: NOW + 1e6 + 1000 }).calls.length, 0);
});

test('fechar: o 1º clique pede confirmação, o 2º encerra; o resultado aparece no aviso', async () => {
  const snap = await machineSnap();
  snap.machineDetail = detail();
  const result = { ok: true, label: 'next dev :3013', mb: 900, session: 'api' };
  let { el, calls } = draw(snap, { request: () => Promise.resolve(result) });
  const cx = fakeCx();
  assert.ok(texts(byId(el, 'mc-kill-101')).includes('Fechar'));
  click(byId(el, 'mc-kill-101'), cx);
  assert.deepEqual(calls, [], 'o 1º clique não encerra nada');
  ({ el, calls } = draw(snap, { request: () => Promise.resolve(result) }));
  assert.ok(texts(byId(el, 'mc-kill-101')).includes('Fechar mesmo?'));
  assert.match(byId(el, 'mc-kill-101').props.tooltip, /Clique de novo/);
  click(byId(el, 'mc-kill-101'), cx);
  assert.deepEqual(calls, [['machine.kill', { pid: 101 }]]);
  // fechando: o botão apagado, sem clique
  ({ el } = draw(snap));
  assert.ok(texts(byId(el, 'mc-kill-101')).includes('Fechando…'));
  assert.equal(byId(el, 'mc-kill-101').props.opacity, 0.5);
  await new Promise((r) => setTimeout(r, 0));
  ({ el } = draw(snap));
  assert.ok(texts(el).includes('encerrado: next dev :3013 (0,9 GB)'));
  assert.deepEqual(byId(el, 'mc-flash-reveal').motion, ['height', 'opacity']);
  assert.ok(texts(byId(el, 'mc-kill-101')).includes('Fechar'), 'o botão volta');
});

test('fechar: o erro do serviço aparece; e o "Fechar mesmo?" expira se ninguém clica', async () => {
  const snap = await machineSnap();
  snap.machineDetail = detail();
  const cx = fakeCx();
  let d = draw(snap, { request: () => Promise.resolve({ error: 'o processo 101 não fechou' }) });
  click(byId(d.el, 'mc-kill-101'), cx);
  d = draw(snap, { request: () => Promise.resolve({ error: 'o processo 101 não fechou' }) });
  click(byId(d.el, 'mc-kill-101'), cx);
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(texts(draw(snap).el).includes('não consegui encerrar: o processo 101 não fechou'));
  // expira
  click(byId(draw(snap).el, 'mc-kill-101'), cx);
  assert.ok(texts(byId(draw(snap).el, 'mc-kill-101')).includes('Fechar mesmo?'));
  const later = draw(snap, { now: Date.now() + screen.CONFIRM_MS + 100 });
  assert.ok(texts(byId(later.el, 'mc-kill-101')).includes('Fechar'), 'passou o prazo: volta ao primeiro clique');
});

test('"Ler agora" pede a leitura nova e o ícone gira enquanto lê', async () => {
  const snap = await machineSnap();
  snap.machineDetail = detail();
  let release;
  const slow = () => new Promise((r) => (release = r));
  let d = draw(snap, { request: slow });
  const cx = fakeCx();
  click(byId(d.el, 'mc-read'), cx);
  assert.deepEqual(d.calls, [['machine.detail', { refresh: true }]]);
  d = draw(snap);
  assert.ok(texts(byId(d.el, 'mc-read')).includes('Lendo…'));
  release({});
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(texts(byId(draw(snap).el, 'mc-read')).includes('Ler agora'));
});

test('"Pedir ao Maestro": sem o Maestro a tela diz; com ele, manda o pedido e diz onde ver', async () => {
  const snap = await machineSnap();
  snap.machineDetail = detail();
  const cx = fakeCx();
  let d = draw(snap, { request: () => Promise.reject(new Error('pedido desconhecido: maestro.ask')) });
  click(byId(d.el, 'mc-ask'), cx);
  assert.equal(d.calls[0][0], 'maestro.ask');
  assert.equal(d.calls[0][1].text, P.askText);
  assert.ok(texts(draw(snap).el).includes(P.asking));
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(texts(draw(snap).el).includes(P.noMaestro));
  d = draw(snap, { request: () => Promise.resolve({ ok: true }) });
  click(byId(d.el, 'mc-ask'), cx);
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(texts(draw(snap).el).includes(P.asked));
});

test('estreita, a aba empilha: um bloco de cada vez (o chão do gerenciador é 480 px)', async () => {
  const snap = await machineSnap({ steps: 3 });
  snap.machineDetail = detail();
  const wide = draw(snap, { width: 900 });
  const narrow = draw(snap, { width: 480 });
  assert.equal(byId(wide.el, 'mc-alerts').props.w, 323, 'larga: o cartão dos avisos tem a largura própria, ao lado do gráfico');
  assert.equal(byId(narrow.el, 'mc-alerts').props.w, undefined);
  assert.equal(byId(narrow.el, 'mc-cell-mem').props.w, 221, 'duas células por linha em 480');
  assert.equal(byId(draw(snap, { width: 900, compact: true }).el, 'mc-alerts').props.w, undefined, 'o notch (compact) também empilha');
  // sem a largura (ainda não medida), supõe 720
  assert.ok(byId(draw(snap, { width: null }).el, 'mc-cell-mem'));
});

test('as duas línguas têm as mesmas chaves (nada fica sem tradução)', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`])).sort();
  assert.deepEqual(keys(P), keys(E));
  assert.equal(E.gb(1536), '1.5 GB');
  assert.equal(P.gb(1536), '1,5 GB');
  assert.equal(P.gb(200 * 1024), '200 GB');
});

test('"Mais" abre a tendência de cada recurso e as sessões que pesam, "Menos" recolhe (a altura corre)', async () => {
  const snap = await machineSnap({ steps: 4 });
  const closed = machineCard(t, { snap, now: NOW }, null);
  assert.equal(byId(closed, 'machine-bar').props.min_h, 24);
  assert.ok(texts(byId(closed, 'machine-bar')).includes('Máquina') && texts(byId(closed, 'machine-bar')).includes('em ordem') && texts(byId(closed, 'machine-bar')).includes('Mais'));
  const more = byId(closed, 'machine-more-reveal');
  assert.equal(more.props.h, 0, 'fechado: a altura é 0 (não empurra as sessões)');
  assert.equal(more.props.opacity, 0);
  assert.deepEqual(more.motion, ['height', 'opacity']);
  // o conteúdo mede a altura dele; aberto, a caixa vai a ela
  const cx = fakeCx();
  byId(closed, 'machine-more-inner').on.on_size_change({ width: 300, height: 180 }, cx);
  click(byId(closed, 'machine-more'), cx);
  const open = machineCard(t, { snap, now: NOW }, null);
  assert.ok(texts(byId(open, 'machine-bar')).includes('Menos'));
  assert.equal(byId(open, 'machine-more-reveal').props.h, 180);
  assert.equal(byId(open, 'machine-more-reveal').props.opacity, 1);
  // a tendência: uma linha por recurso (como o Electron), o traço só onde há histórico (a CPU ainda não tem média)
  assert.deepEqual(ids(open).filter((i) => /^machine-trend-/.test(i)), ['machine-trend-mem', 'machine-trend-commit', 'machine-trend-disk-C:']);
  const spark = byId(open, 'machine-spark-box-mem');
  assert.equal(spark.props.w, 60);
  assert.equal(spark.kids.length, 1, 'um traço só');
  assert.equal(node(spark.kids[0]).props.path.ops.length, 4, 'um ponto a cada 30 s');
  assert.equal(byId(open, 'machine-spark-box-disk-C:').kids.length, 0, 'o disco não tem histórico');
  // sem a leitura de "O que pesa", diz que lê; com ela, as sessões que mais pesam, o atalho e de quando é
  assert.ok(texts(open).includes(P.reading));
  snap.machineDetail = detail();
  const withDetail = machineCard(t, { snap, now: NOW }, { openManager: (tab) => (globalThis.__opened = tab) });
  assert.ok(texts(withDetail).includes('Sessões mais pesadas') && texts(withDetail).includes('api') && texts(withDetail).includes('next dev :3013 (0,9 GB)'));
  assert.ok(texts(withDetail).includes('Painel completo de processos (2 sessões · 2 apps)'));
  assert.ok(texts(withDetail).includes('lido agora'), 'de quando é a leitura');
  click(byId(withDetail, 'machine-full'));
  assert.equal(globalThis.__opened, 'machine');
  click(byId(withDetail, 'machine-more'));
  assert.ok(texts(byId(machineCard(t, { snap, now: NOW }, null), 'machine-bar')).includes('Mais'), 'recolheu');
});

test('o painel e o notch: cada um com o seu aberto/fechado e as suas medidas (o mesmo contexto, sem repintar um pelo outro)', async () => {
  const snap = await machineSnap({ steps: 2 });
  const panel = machineCard(t, { snap, now: NOW }, null, { where: 'panel' });
  const notch = machineCard(t, { snap, now: NOW }, null, { where: 'notch' });
  assert.ok(byId(panel, 'machine-card-reveal') && byId(notch, 'machine-card-notch-reveal'), 'os ids do notch levam o nome dele');
  assert.ok(byId(notch, 'machine-bar-mem-notch'));
  click(byId(notch, 'machine-more-notch'));
  assert.ok(texts(byId(machineCard(t, { snap, now: NOW }, null, { where: 'notch' }), 'machine-bar-notch')).includes('Menos'), 'o notch abriu');
  assert.ok(texts(byId(machineCard(t, { snap, now: NOW }, null, { where: 'panel' }), 'machine-bar')).includes('Mais'), 'o painel continua fechado');
  click(byId(machineCard(t, { snap, now: NOW }, null, { where: 'notch' }), 'machine-more-notch'));
  // a medida de um não vale para o outro
  const cx = fakeCx();
  byId(panel, 'machine-bar-mem').on.on_size_change({ width: 200, height: 3 }, cx);
  assert.equal(byId(machineCard(t, { snap, now: NOW }, null, { where: 'notch' }), 'machine-bar-mem-notch-fill').props.w, 0);
  // sem o título: o bloco do painel compacto já o diz
  const bare = machineCard(t, { snap, now: NOW }, null, { titled: false });
  assert.ok(!texts(byId(bare, 'machine-bar')).includes('Máquina'));
  assert.ok(texts(byId(bare, 'machine-bar')).includes('em ordem'));
});
