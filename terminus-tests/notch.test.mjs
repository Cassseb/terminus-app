// Terminus: o notch (defaults/mods/terminus/view/notch.js e notch-calc.js). A conta pura — que cartão desce,
// que avisos passam, a fase, a caixa do corpo, a largura sem vai e vem — e um desenho de fumaça da página com o
// `gpui-kit`, o `herdr` e o `terminus` de mentira (um gancho de carga troca os módulos do app, como nos testes do
// G5): o cartão desce sozinho com a pergunta (a barra não a mostra), o painel não abre com ele na tela, o × o
// esconde e o chip "N pendentes" o traz de volta. A foto no app é da prova (notch-desenho.md, 7.6).
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const N = await import('../defaults/mods/terminus/view/notch-calc.js');

const session = (id, extra = {}) => ({ id, name: id, state: 'idle', since: 1000, dirName: id, cwd: `C:/w/${id}`, ...extra });
const question = (key) => ({ kind: 'reply', key, question: 'Verde ou azul?', text: 'Qual cor?', where: { canAnswer: true } });

test('cardsOf: as sessões com pergunta, na ordem da fila do serviço; as escondidas no × ficam de fora', () => {
  const snap = { sessions: [session('a', { pending: question('ka') }), session('b'), session('c', { pending: question('kc') })] };
  assert.deepEqual(N.cardsOf(snap, [], new Set()).map((s) => s.id), ['a', 'c']);
  const attention = [{ kind: 'question', id: 'c', sessionId: 'c' }, { kind: 'question', id: 'a', sessionId: 'a' }];
  assert.deepEqual(N.cardsOf(snap, attention, new Set()).map((s) => s.id), ['c', 'a']);
  assert.deepEqual(N.cardsOf(snap, attention, new Set(['kc'])).map((s) => s.id), ['a']);
});

test('pickCard: o escolhido fica; a nova entra atrás; com o cursor na caixa ele fica preso até 2 min', () => {
  const a = session('a', { pending: question('ka') });
  const c = session('c', { pending: question('kc') });
  assert.equal(N.pickCard({ cards: [a, c], cardId: 'c', now: 0 }).card.id, 'c');
  assert.equal(N.pickCard({ cards: [a, c], cardId: null, now: 0 }).card.id, 'a');
  // a pergunta de "c" sumiu do retrato por um instante: com o cursor na caixa, ele fica
  const held = N.pickCard({ cards: [a], cardId: 'c', last: c, holding: true, now: 10 });
  assert.equal(held.card.id, 'c');
  assert.equal(held.gone, 10);
  assert.equal(N.pickCard({ cards: [a], cardId: 'c', last: c, holding: true, gone: 10, now: 10 + N.HOLD_MS }).card.id, 'a');
  assert.equal(N.pickCard({ cards: [a], cardId: 'c', last: c, holding: false, now: 10 }).card.id, 'a');
  assert.equal(N.stepCard([a, c], 'a', 1), 'c');
  assert.equal(N.stepCard([a, c], 'a', -1), 'c');
});

test('eventsBetween: a primeira leitura não avisa; terminou, a pergunta nova e o limite que cruzou 80% avisam', () => {
  const limits = (used) => ({ windows: [{ id: 'five_hour', label: '5h', used }] });
  let r = N.eventsBetween(null, { sessions: [session('a', { state: 'busy', since: 10_000 })], limits: limits(50) }, 100);
  assert.deepEqual(r.events, []);
  r = N.eventsBetween(r.memory, { sessions: [session('a', { state: 'idle', since: 100_000 })], limits: limits(82) }, 100_000);
  assert.deepEqual(r.events.map((e) => e.kind).sort(), ['finished', 'limit']);
  assert.equal(r.events.find((e) => e.kind === 'finished').busyMs, 90_000);
  r = N.eventsBetween(r.memory, { sessions: [session('a', { state: 'busy', since: 0 })], limits: limits(82) }, 110_000);
  // terminou COM uma pergunta: vira cartão (e a onda), não aviso
  r = N.eventsBetween(r.memory, { sessions: [session('a', { state: 'idle', pending: question('k1') })], limits: limits(82) }, 120_000);
  assert.deepEqual(r.events.map((e) => e.kind), ['pending']);
  assert.equal(N.toneOf(r.events), 'waiting');
});

test('phaseOf: com um cartão o painel não abre (nem com o mouse, nem "manter aberto"); a flutuante fica aberta', () => {
  assert.equal(N.phaseOf({ layout: 'top', hover: true, keepOpen: true, card: true }).open, false);
  assert.equal(N.phaseOf({ layout: 'top', hover: true, card: true }).row, 'card');
  assert.equal(N.phaseOf({ layout: 'top', hover: true }).open, true);
  // aberto, o aviso flutua por cima; fechado, desce na fileira
  assert.equal(N.phaseOf({ layout: 'top', hover: true, toast: true }).row, null);
  assert.equal(N.phaseOf({ layout: 'top', hover: true, toast: true }).floatToast, true);
  assert.equal(N.phaseOf({ layout: 'top', toast: true }).row, 'toast');
  assert.equal(N.phaseOf({ layout: 'float', floatOpen: true }).open, true);
  // o símbolo descansa; com o mouse mostra a barra, e só o botão (ou o clique) abre tudo
  assert.equal(N.phaseOf({ layout: 'symbol' }).resting, true);
  assert.equal(N.phaseOf({ layout: 'symbol', hover: true }).resting, false);
  assert.equal(N.phaseOf({ layout: 'symbol', hover: true }).open, false);
  assert.equal(N.phaseOf({ layout: 'symbol', expanded: true }).open, true);
  // a lateral descansa na aba; a pergunta a abre junto com o cartão
  assert.equal(N.phaseOf({ layout: 'side' }).resting, true);
  assert.equal(N.phaseOf({ layout: 'side', card: true }).resting, false);
});

test('boxOf: barra, cartão (≥ 880), painel (≥ 1100) e a lateral; a sombra embaixo só aberta', () => {
  const work = { width: 1536, height: 816 };
  const bar = N.boxOf({ layout: 'top', phase: N.phaseOf({ layout: 'top' }), barW: 640, work });
  assert.deepEqual([bar.width, bar.height, bar.shadow], [640, N.BAR_H, 0]);
  const card = N.boxOf({ layout: 'top', phase: N.phaseOf({ layout: 'top', card: true }), barW: 640, heights: { card: 300 }, work });
  assert.deepEqual([card.width, card.body, card.height], [N.CARD_MIN_W, N.BAR_H + 300, N.BAR_H + 300 + N.SHADOW]);
  const open = N.boxOf({ layout: 'top', phase: N.phaseOf({ layout: 'top', hover: true }), barW: 640, heights: { panel: 2000 }, work });
  assert.equal(open.width, N.OPEN_MIN_W);
  assert.ok(open.height <= work.height, 'o painel cabe na tela (rola por dentro)');
  const sym = N.boxOf({ layout: 'symbol', phase: N.phaseOf({ layout: 'symbol' }), barW: 640, work });
  assert.deepEqual([sym.width, sym.height], [N.SYMBOL_REST.w, N.SYMBOL_REST.h]);
  const tab = N.boxOf({ layout: 'side', phase: N.phaseOf({ layout: 'side' }), work });
  assert.deepEqual([tab.width, tab.height], [N.TAB_REST.w, N.TAB_REST.h]);
  const col = N.boxOf({ layout: 'side', phase: N.phaseOf({ layout: 'side', card: true }), heights: { card: 260 }, work });
  assert.deepEqual([col.width, col.body], [N.SIDE_W, N.SIDE_HEAD_H + 260]);
  // tela estreita: nunca mais largo que ela
  assert.ok(N.boxOf({ layout: 'top', phase: N.phaseOf({ layout: 'top', hover: true }), barW: 640, work: { width: 900, height: 700 } }).width <= 900);
});

test('steadyWidth: cresce na hora, encolhe só depois de 2,5 s menor (nunca com o ponteiro em cima); a fase troca na hora', () => {
  const st = { width: null, phase: '', smallerSince: null };
  assert.equal(N.steadyWidth(st, 601, 'p', false, 0), 608);
  assert.equal(N.steadyWidth(st, 700, 'p', false, 10), 704);
  assert.equal(N.steadyWidth(st, 500, 'p', false, 20), 704);
  assert.equal(N.steadyWidth(st, 500, 'p', true, 3000), 704, 'com o ponteiro em cima não encolhe');
  assert.equal(N.steadyWidth(st, 500, 'p', false, 3100), 704);
  assert.equal(N.steadyWidth(st, 500, 'p', false, 3100 + N.SHRINK_AFTER_MS), 512);
  assert.equal(N.steadyWidth(st, 300, 'q', false, 6000), 304, 'outra fase: na hora');
});

test('springOf: abrir e descer passam do ponto; fechar é seco', () => {
  assert.ok(N.springOf(true, false).damping < 1);
  assert.equal(N.springOf(false, false).damping, 1);
  assert.ok(N.springOf(false, false).response < N.springOf(true, false).response);
});

// ── O desenho de fumaça ─────────────────────────────────────────────────────────────────────────────
const GPUI = `
function el(kind) {
  const node = { kind, kids: [], props: {}, on: {}, motion: [] };
  const proxy = new Proxy(node, {
    get(_t, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop === '__node') return node;
      if (prop === 'child') return (c) => { if (c !== null && c !== undefined && c !== false) node.kids.push(c); return proxy; };
      if (prop === 'children') return (cs) => { for (const c of cs || []) if (c !== null && c !== undefined && c !== false) node.kids.push(c); return proxy; };
      if (prop === 'when') return (cond, fn) => (cond ? fn(proxy) : proxy);
      if (prop === 'transition' || prop === 'spring' || prop === 'loop') return (p, o) => { node.motion.push([prop, p, o]); return proxy; };
      if (prop.startsWith('on_')) return (...a) => { node.on[prop] = a[a.length - 1]; return proxy; };
      return (...a) => { node.props[prop] = a.length <= 1 ? a[0] : a; return proxy; };
    },
  });
  return proxy;
}
const chain = () => new Proxy({}, { get: (_t, p) => (p === 'then' ? undefined : p === 'build' ? () => ({}) : () => chain()) });
export const div = () => el('div');
export const h_flex = () => el('h_flex');
export const v_flex = () => el('v_flex');
export const svg = (p) => el('svg:' + p);
export const image = (p) => el('image:' + p);
export const PathBuilder = { fill: () => chain(), stroke: () => chain() };
export class View {}
export const InputState = { new: () => ({ value: () => '', release() {}, on() {}, focus() {} }) };
export const Input = { new: () => el('input') };
export const Textarea = { new: () => el('textarea') };
export const TextareaState = { new: () => ({ value: () => '', release() {}, on() {}, focus() {} }) };
export const TextView = { markdown: (_id, text) => el('md').child(String(text)) };
globalThis.window = globalThis.window || {};
globalThis.window.paint_path = () => el('path');
`;
const HERDR_NAMES = ['appHome', 'checking', 'closeOverlay', 'exec', 'focused', 'hc', 'home', 'knownAgents', 'nextCommand', 'notify', 'openOverlay', 'panes', 'pickFiles', 'pickFolder', 'playSound', 'props', 'readTextFile', 'run', 'setShared', 'settings', 'shared', 'spaces', 'terminalRows', 'terminals', 'theme', 'window', 'writeTextFile'];
const HERDR = `
const w = () => globalThis.__notchWorld;
${HERDR_NAMES.map((n) => `export const ${n} = (...a) => w().${n} ? w().${n}(...a) : null;`).join('\n')}
`;
const TERMINUS_NAMES = ['fileInfo', 'listFiles', 'notch', 'notchAction', 'notchFit', 'processes', 'readTail', 'relayOpen', 'relayNext', 'relayReply', 'relayClose', 'relayProbe', 'whoami', 'processTree', 'processList', 'runWithInput', 'coreCall', 'readRange', 'writeFileIf', 'pasteImage'];
const TERMINUS = `
const w = () => globalThis.__notchWorld;
${TERMINUS_NAMES.map((n) => `export const ${n} = (...a) => w().${n} ? w().${n}(...a) : null;`).join('\n')}
`;
const MODS = { 'gpui-kit': GPUI, 'gpui-base': GPUI, herdr: HERDR, terminus: TERMINUS };
const HOOKS = `
const mods = ${JSON.stringify(MODS)};
export async function resolve(specifier, context, next) {
  if (Object.prototype.hasOwnProperty.call(mods, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(mods[specifier]), shortCircuit: true };
  return next(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`);

const fits = [];
const actions = [];
const world = {
  state: { supported: true, on: true, shown: true, layout: 'top', fillet: 14, bar: 40, hotkey: 'Ctrl+Alt+F9', screens: 1, pointer: false, active: false, work: { width: 1536, height: 816 } },
  notch: () => world.state,
  notchFit: (w, h) => fits.push([w, h]),
  notchAction: (a) => actions.push(a),
  theme: () => new Proxy({}, { get: (_o, k) => (k === 'background' ? '#1e1e1e' : typeof k === 'string' ? '#808080' : undefined) }),
  settings: () => ({ zoom: 1 }),
  shared: () => undefined,
  setShared: () => null,
  terminals: () => [],
  props: () => ({ notch: true }),
  nextCommand: () => new Promise(() => {}),
};
globalThis.__notchWorld = world;

const { notchSurface } = await import('../defaults/mods/terminus/view/notch.js');

const node = (el) => el?.__node ?? null;
function texts(el, out = []) {
  if (typeof el === 'string') out.push(el);
  else if (node(el)) for (const k of node(el).kids) texts(k, out);
  return out;
}
function find(el, pred) {
  const n = node(el);
  if (!n) return null;
  if (pred(n)) return n;
  for (const k of n.kids) {
    const hit = find(k, pred);
    if (hit) return hit;
  }
  return null;
}

/** Uma cópia com um serviço de mentira: o teste entrega retratos e lê o que a página pede. */
function mount() {
  const timers = [];
  const cx = { notify() {}, spawn() {}, timer: { every: (ms, fn) => timers.push({ ms, fn }), after: (ms, fn) => timers.push({ ms, fn, once: true }) }, stop_propagation() {} };
  let hooks = null;
  const requests = [];
  const svc = { attention: [], on() {}, openManager() {}, triggerCounts: () => ({ enabled: 0, total: 0, waiting: 0 }), io: { term: { terminalOf: () => 't7' } } };
  const member = { request: (op, payload) => (requests.push({ op, payload }), Promise.resolve({ ok: true })), command() {}, leave() {} };
  const self = notchSurface(cx, { notch: true }, {
    connect: (_cx, surface, h) => {
      assert.equal(surface, 'notch');
      hooks = h;
      return { svc, member };
    },
  });
  return { self, cx, svc, requests, timers, give: (snap) => hooks.onSnapshot(snap, cx), draw: () => self.render(cx) };
}

const snapWith = (sessions) => ({
  sessions,
  focus: sessions[0] ?? null,
  counts: { waiting: sessions.filter((s) => s.pending).length, busy: 0, idle: sessions.length },
  activity: sessions.some((s) => s.pending) ? 'waiting' : 'idle',
  limits: { windows: [{ id: 'five_hour', label: '5h', used: 23, resetsAt: Date.now() + 3600e3 }, { id: 'seven_day', label: '7d', used: 58, resetsAt: Date.now() + 86400e3 }] },
});

test('o notch: a barra sem pergunta; o cartão desce sozinho com ela; × esconde e o chip traz de volta', () => {
  const m = mount();
  m.give(snapWith([session('berger02', { git: { branch: 'main', dirty: true, ahead: 0, behind: 0 }, model: { label: 'Opus 4.1', family: 'opus' }, mode: 'auto' })]));
  let el = m.draw();
  let t = texts(el).join(' ');
  assert.match(t, /berger02/);
  assert.match(t, /23%/);
  assert.doesNotMatch(t, /Verde ou azul/, 'sem pergunta, nada de cartão');
  const last = () => fits[fits.length - 1];
  assert.equal(last()[1], 40, 'recolhida: só a barra');
  // chega a pergunta: o cartão desce, sem hover
  const asking = session('berger02', { state: 'waiting', pending: question('k1'), where: { canAnswer: true, host: 'Terminus', terminal: 't7' } });
  m.give(snapWith([asking]));
  el = m.draw();
  t = texts(el).join(' ');
  assert.match(t, /pergunta|asks/);
  assert.match(t, /Verde ou azul|Qual cor/);
  assert.ok(last()[0] >= N.CARD_MIN_W && last()[1] > 40, `a janela cresce para o cartão: ${last()}`);
  // o corpo anima com a mola nativa (a largura e a altura)
  const group = find(el, (n) => n.props.id === 'notch-group');
  assert.ok(group.motion.some(([k, p]) => k === 'spring' && p === 'height'));
  // com o cartão na tela, o ponteiro em cima não abre o painel
  const body = find(el, (n) => n.props.id === 'notch-body');
  body.on.on_hover(true, m.cx);
  for (const x of m.timers.filter((x) => x.once)) x.fn(m.cx);
  el = m.draw();
  assert.equal(find(el, (n) => n.props.id === 'notch-panel'), null, 'o painel não abre com o cartão');
  // × esconde: a barra fica com "1 pendente", e o clique nele traz o cartão de volta
  find(el, (n) => n.props.id === 'notch-card-x').on.on_click(null, m.cx);
  el = m.draw();
  t = texts(el).join(' ');
  assert.match(t, /1 pendente|1 pending/);
  assert.ok(actions.includes('release'), 'o clique no notch devolve o teclado');
  find(el, (n) => n.props.id === 'notch-pending').on.on_click(null, m.cx);
  el = m.draw();
  assert.match(texts(el).join(' '), /Qual cor|Verde ou azul/);
  // ir ao terminal: a janela principal na frente e o painel da sessão em foco
  find(el, (n) => n.props.id === 'notch-card-go').on.on_click(null, m.cx);
  assert.ok(actions.includes('focus-app'));
});

test('o notch: com o ponteiro parado em cima da barra o painel abre (260 ms) e fecha ao sair', () => {
  const m = mount();
  m.give(snapWith([session('a')]));
  let el = m.draw();
  m.timers.length = 0;
  find(el, (n) => n.props.id === 'notch-body').on.on_hover(true, m.cx);
  const open = m.timers.find((x) => x.once);
  assert.equal(open.ms, N.OPEN_DELAY_MS);
  open.fn(m.cx);
  el = m.draw();
  assert.ok(find(el, (n) => n.props.id === 'notch-panel'), 'abriu');
  assert.ok(fits[fits.length - 1][0] >= N.OPEN_MIN_W, 'o painel largo do Electron');
  m.timers.length = 0;
  find(el, (n) => n.props.id === 'notch-body').on.on_hover(false, m.cx);
  const close = m.timers.find((x) => x.once);
  assert.ok(close.ms >= N.CLOSE_GRACE_MS);
  close.fn(m.cx);
  m.draw();
  assert.equal(fits[fits.length - 1][1], 40, 'fechou: a caixa volta à barra (a janela encolhe depois, no Rust)');
});

test('o notch: "terminou" desce como aviso e o clique vai ao terminal', () => {
  const m = mount();
  m.give(snapWith([session('a', { state: 'busy', since: 0 })]));
  m.draw();
  m.give(snapWith([session('a', { state: 'idle', since: 200_000 })]));
  const el = m.draw();
  assert.match(texts(el).join(' '), /a terminou|a finished/);
  find(el, (n) => n.props.id === 'notch-toast').on.on_click(null, m.cx);
  assert.ok(actions.filter((a) => a === 'focus-app').length >= 1);
});

test('eventsBetween: a sessão que pode ter travado e o status do Claude que piorou e voltou avisam uma vez', () => {
  let r = N.eventsBetween(null, { sessions: [session('a', { state: 'busy' })] }, 0);
  r = N.eventsBetween(r.memory, { sessions: [session('a', { state: 'busy', stuck: { since: 1 } })] }, 1_300_000);
  assert.deepEqual(r.events.map((e) => e.kind), ['stuck']);
  r = N.eventsBetween(r.memory, { sessions: [session('a', { state: 'busy', stuck: { since: 1 } })] }, 1_310_000);
  assert.deepEqual(r.events, [], 'a mesma parada não avisa de novo');
  r = N.eventsBetween(r.memory, { sessions: [], anthropic: { text: 'Elevated errors', severity: 'bad' } }, 1_320_000);
  assert.deepEqual(r.events.map((e) => [e.kind, e.level]), [['status', 'bad']]);
  r = N.eventsBetween(r.memory, { sessions: [] }, 1_330_000);
  assert.deepEqual(r.events.map((e) => [e.kind, e.level]), [['status', 'ok']]);
});

test('o painel do notch: as sessões enxutas — quem pede você primeiro, depois quem trabalha; "Responder" desce o cartão', () => {
  const m = mount();
  const asking = session('pede', { state: 'waiting', pending: question('kp') });
  m.give(snapWith([session('parada'), session('trabalha', { state: 'busy' }), asking]));
  let el = m.draw();
  // escondida no ×: o painel pode abrir
  find(el, (n) => n.props.id === 'notch-card-x').on.on_click(null, m.cx);
  el = m.draw();
  m.timers.length = 0;
  find(el, (n) => n.props.id === 'notch-body').on.on_hover(true, m.cx);
  m.timers.find((x) => x.once).fn(m.cx);
  el = m.draw();
  const panel = find(el, (n) => n.props.id === 'notch-panel');
  assert.ok(panel, 'abriu');
  const ids = [];
  (function walk(n) {
    if (!n) return;
    if (typeof n.props.id === 'string' && /^nsess-[^-]+$/.test(n.props.id)) ids.push(n.props.id);
    for (const k of n.kids) walk(node(k));
  })(panel);
  assert.deepEqual(ids, ['nsess-pede', 'nsess-trabalha', 'nsess-parada']);
  find(el, (n) => n.props.id === 'nsess-pede-answer').on.on_click(null, m.cx);
  el = m.draw();
  assert.equal(find(el, (n) => n.props.id === 'notch-panel'), null, 'o painel fecha');
  assert.match(texts(el).join(' '), /Qual cor|Verde ou azul/, 'e o cartão desce');
});

test('o painel do notch: a máquina no bloco dela, depois dos limites, com o estado à parte do painel da janela', () => {
  const m = mount();
  const snap = snapWith([session('parada')]);
  snap.machine = {
    at: Date.now(),
    worst: 'warn',
    headline: 'compromisso em 92%',
    mem: { usedPct: 62, availMB: 12288, totalMB: 32768, level: 'ok' },
    commit: { pct: 92, usedMB: 36800, limitMB: 40000, level: 'warn' },
    swap: null,
    disks: [{ name: 'C:', freeMB: 204800, totalMB: 512000, usedPct: 60, level: 'ok' }],
    cpu: null,
    history: [],
  };
  m.give(snap);
  let el = m.draw();
  m.timers.length = 0;
  find(el, (n) => n.props.id === 'notch-body').on.on_hover(true, m.cx);
  m.timers.find((x) => x.once).fn(m.cx);
  el = m.draw();
  const column = find(el, (n) => n.props.id === 'notch-limits-in');
  assert.ok(column, 'o painel abriu, com a coluna dos limites');
  // o bloco é o último da coluna dos limites (depois das fichas)
  const block = node(column.kids[column.kids.length - 1]);
  assert.equal(block?.props.id, 'terminus-machine', 'a máquina na coluna dos limites, como o MachineBlock do Electron');
  const inBlock = (id) => find(column.kids[column.kids.length - 1], (n) => n.props.id === id);
  assert.ok(inBlock('machine-card-notch-reveal'), 'o cartão do notch, com os ids dele');
  assert.ok(inBlock('machine-tile-commit-notch'), 'os recursos à vista');
  assert.ok(texts(column.kids[column.kids.length - 1]).includes('compromisso em 92%'), 'a pílula com a nota do que aperta');
  // sem amostra (ou "Mostrar no painel" desligado), o bloco some
  m.give({ ...snap, machine: null });
  assert.equal(find(m.draw(), (n) => n.props.id === 'terminus-machine'), null);
});

test('o notch na lateral (404 px): o cartão desce da aba, e o cabeçalho põe as ferramentas embaixo (nada se sobrepõe)', () => {
  world.state = { ...world.state, layout: 'side' };
  try {
    const m = mount();
    m.give(snapWith([session('uma-sessao-com-um-nome-bem-comprido', { state: 'waiting', pending: question('kl'), where: { canAnswer: true, terminal: 't3' } })]));
    const el = m.draw();
    const last = fits[fits.length - 1];
    assert.equal(last[0], N.SIDE_W, 'a coluna da lateral');
    assert.ok(last[1] > N.SIDE_HEAD_H, 'com o cartão');
    const go = find(el, (n) => n.props.id === 'notch-card-go');
    assert.ok(go, 'ir ao terminal');
    assert.doesNotMatch(texts({ __node: go }).join(' '), /Ir ao terminal|Go to terminal/, 'estreito: só o ícone');
  } finally {
    world.state = { ...world.state, layout: 'top' };
  }
});
