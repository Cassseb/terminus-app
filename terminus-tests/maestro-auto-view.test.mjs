// Terminus: o que o assistente master (pacote S2) desenha — a nota do Maestro no cartão (view/card.js: o AssistNote e
// o AssistAsk do PendingCard.tsx do Electron) e, na aba Maestro (view/maestro-screen.js), a autonomia de cada função,
// quando ela roda e o Histórico. O `gpui-kit`, o `gpui-base`, o `herdr` e o `terminus` são de mentira (um gancho de
// carga troca os módulos do app): o teste lê os textos, clica e confere o pedido que cada clique faz. A foto no app fica
// para a prova.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const GPUI = `
function el(kind) {
  const node = { kind, kids: [], props: {}, on: {} };
  const proxy = new Proxy(node, {
    get(_t, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop === '__node') return node;
      if (prop === 'child') return (c) => { if (c === null || c === undefined) throw new Error('child(null)'); if (c !== false) node.kids.push(c); return proxy; };
      if (prop === 'children') return (cs) => { for (const c of cs || []) { if (c === null || c === undefined) throw new Error('children(null)'); if (c !== false) node.kids.push(c); } return proxy; };
      if (prop === 'when') return (cond, fn) => (cond ? fn(proxy) : proxy);
      if (['id', 'tooltip', 'opacity', 'max_h', 'h', 'w'].includes(prop)) return (v) => { node.props[prop] = v; return proxy; };
      if (prop === 'transition' || prop === 'spring' || prop === 'loop') return (p) => { (node.props.motion ??= []).push(prop + ':' + p); return proxy; };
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
function state(o = {}) {
  const s = { v: o.value ?? '', placeholder: o.placeholder ?? null, h: {}, value() { return s.v; }, set_value(v) { s.v = v; }, selected_range() { return { start: s.v.length, end: s.v.length }; }, set_auto_grow() {}, release() {}, on(e, fn) { s.h[e] = fn; return true; }, focus() {} };
  (globalThis.__made ??= []).push(s);
  return s;
}
export const InputState = { new: (o) => state(o) };
export const TextareaState = { new: (o) => state(o) };
export const Input = { new: () => el('input') };
export const Textarea = { new: () => el('textarea') };
export const TextView = { markdown: (_id, text) => el('md').child(String(text)) };
export const ScrollHandle = { new: () => ({ to: [], scroll_to_item(i) { this.to.push(i); } }) };
`;
const HERDR = `
export const appHome = () => '/casa/.config/herdr-app';
export const settings = () => ({});
export const theme = () => ({});
export const pickFiles = () => Promise.resolve([]);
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

const { pendingCard } = await import('../defaults/mods/terminus/view/card.js');
const { maestroScreen, resetMaestroScreen, historyLine, fnName } = await import('../defaults/mods/terminus/view/maestro-screen.js');
const { T: S } = await import('../defaults/mods/terminus/texts/maestro-screen.js');
const { T: B } = await import('../defaults/mods/terminus/texts/maestro.js');
const { normalizeConfig, metrics } = await import('../defaults/mods/terminus/lib/assistant.js');

// ── a árvore ─────────────────────────────────────────────────────────────────────────────────────
const t = new Proxy({}, { get: (_o, k) => (typeof k === 'string' ? '#808080' : undefined) });
const node = (x) => x?.__node ?? null;
function walk(x, fn) {
  const n = node(x);
  if (!n) return;
  fn(n);
  for (const k of n.kids) walk(k, fn);
}
function byId(root, id) {
  let hit = null;
  walk(root, (n) => {
    if (!hit && n.props.id === id) hit = n;
  });
  return hit;
}
function textOf(x) {
  const out = [];
  const go = (y) => {
    if (typeof y === 'string' || typeof y === 'number') return out.push(String(y));
    const n = node(y) ?? (y && Array.isArray(y.kids) ? y : null);
    if (n) for (const k of n.kids) go(k);
  };
  go(x);
  return out.join(' ');
}
const ids = (root) => {
  const out = [];
  walk(root, (n) => n.props.id && out.push(n.props.id));
  return out;
};
function fakeCx() {
  const cx = {
    jobs: [],
    notify() {},
    stop_propagation() {},
    spawn(fn) { const p = Promise.resolve(fn(cx)); cx.jobs.push(p); return p; },
    timer: { after: () => {} },
    settle: async () => { while (cx.jobs.length) await cx.jobs.shift(); },
  };
  return cx;
}
const click = (root, id, cx = fakeCx()) => {
  const n = byId(root, id);
  assert.ok(n, `não achei ${id}`);
  assert.ok(n.on.on_click, `${id} não tem clique`);
  n.on.on_click({}, cx);
  return cx;
};
function spy(result = { ok: true }) {
  const calls = [];
  const sent = [];
  return {
    calls,
    sent,
    actions: {
      request: async (op, payload) => (calls.push({ op, payload }), typeof result === 'function' ? result(op, payload) : result),
      answer: async (id, answer) => (sent.push([id, answer]), { ok: true }),
    },
  };
}

// ── o cartão ──────────────────────────────────────────────────────────────────────────────────────
const EMPTY = { summary: null, suggestion: null, risks: null, explain: null, risk: null, asked: null, answer: null, working: false, failed: null };
const reply = (key, extra = {}, assist = EMPTY) => ({ kind: 'reply', key, text: 'Fiz o deploy. Publico?', question: 'Publico?', questions: [{ question: 'Publico?', options: [] }], intro: '', outro: '', yesNo: false, ...(assist ? { assist } : {}), ...extra });
const session = (id, pending) => ({ id, name: id, state: 'waiting', where: { terminal: `t-${id}` }, pending });

test('o cartão sem a nota (o espelho, o Maestro desligado): nada do Maestro', () => {
  const s = session('c0', reply('k0', {}, null));
  const root = pendingCard(t, s, { sessions: [s] }, spy().actions);
  assert.ok(!ids(root).some((x) => x.startsWith('c-c0-assist')));
  assert.ok(!textOf(root).includes(S.card.triage));
});

test('o cartão com a nota vazia: só o pedido, com o botão que cabe na pergunta (triagem, revisor, permissão)', async () => {
  const s = session('c1', reply('k1'));
  const { calls, actions } = spy();
  let root = pendingCard(t, s, { sessions: [s] }, actions);
  assert.ok(textOf(byId(root, 'c-c1-assist-go')).includes(S.card.triage));
  assert.ok(textOf(byId(root, 'c-c1-assist-go')).includes(S.card.tag.toUpperCase()), 'a marca MAESTRO no botão');
  assert.equal(byId(root, 'c-c1-assist-go').props.tooltip, S.card.presetTip);
  assert.ok(textOf(byId(root, 'c-c1-f-assist')).includes(S.card.askOther));
  const cx = click(root, 'c-c1-assist-go');
  await cx.settle();
  assert.deepEqual(calls, [{ op: 'maestro.card', payload: { sessionId: 'c1' } }]);
  // depois do pedido, enquanto a nota não vem: "o Maestro está lendo…", pulsando, e a caixa apagada
  root = pendingCard(t, s, { sessions: [s] }, actions);
  assert.ok(textOf(byId(root, 'c-c1-assist-wait')).includes(S.card.working));
  assert.ok(byId(root, 'c-c1-assist-wait').props.motion.some((m) => m.startsWith('loop:')));
  assert.ok(!byId(root, 'c-c1-assist-go'));
  assert.equal(byId(root, 'c-c1-f-assist').props.opacity, 0.5);
  // o pedido de aval e a permissão
  const rel = session('c2', reply('k2', { text: 'Posso fazer o commit e o push?', question: 'Posso fazer o commit e o push?' }));
  assert.ok(textOf(pendingCard(t, rel, { sessions: [rel] }, actions)).includes(S.card.review));
  const perm = session('c3', { kind: 'permission', key: 'k3', source: 'transcript', tool: 'Bash', detail: 'rm -rf build', preview: [], options: [], assist: EMPTY });
  assert.ok(textOf(pendingCard(t, perm, { sessions: [perm] }, actions)).includes(S.card.permission));
});

test('o cartão com a nota: o resumo, a sugestão que vai com um clique, os riscos, a permissão com o selo e o seu pedido', async () => {
  const note = { ...EMPTY, summary: 'Fez o deploy e pergunta se publica.', suggestion: 'Sim, publique.', risks: ['o .env entrou no commit'], asked: 'quais os riscos?', answer: 'Confira o **.env**.' };
  const s = session('c4', reply('k4', {}, note));
  const { sent, actions } = spy();
  const root = pendingCard(t, s, { sessions: [s] }, actions);
  const box = byId(root, 'c-c4-assist');
  const text = textOf(box);
  for (const piece of [S.card.tag.toUpperCase(), note.summary, S.card.risksHead, 'o .env entrou no commit', S.card.asked('quais os riscos?'), 'Confira o **.env**.']) assert.ok(text.includes(piece), piece);
  assert.equal(box.props.max_h, 260, 'a nota rola por dentro');
  assert.ok(!byId(root, 'c-c4-assist-go'), 'com nota, sem o botão pronto');
  assert.ok(textOf(byId(root, 'c-c4-f-assist')).includes(S.card.askMore));
  const sugg = byId(root, 'c-c4-assist-sugg');
  assert.ok(textOf(sugg).includes('Sim, publique.'));
  assert.equal(sugg.props.tooltip, S.card.suggestionTip);
  const cx = click(root, 'c-c4-assist-sugg');
  await cx.settle();
  assert.deepEqual(sent, [['c4', { key: 'k4', text: 'Sim, publique.' }]]);
  // sem riscos: o revisor não viu nada
  const clean = session('c5', reply('k5', {}, { ...EMPTY, risks: [] }));
  assert.ok(textOf(pendingCard(t, clean, { sessions: [clean] }, actions)).includes(S.card.noRisk));
  // a permissão explicada, com o selo do risco
  const perm = session('c6', { kind: 'permission', key: 'k6', source: 'transcript', tool: 'Bash', detail: 'rm -rf build', preview: [], options: [], assist: { ...EMPTY, explain: 'Apaga a pasta build.', risk: 'médio' } });
  const pt = textOf(pendingCard(t, perm, { sessions: [perm] }, actions));
  assert.ok(pt.includes(S.card.risk('médio')) && pt.includes('Apaga a pasta build.'));
  // a sugestão não aparece fora da resposta escrita (a permissão se responde pelas opções)
  assert.ok(!byId(pendingCard(t, perm, { sessions: [perm] }, actions), 'c-c6-assist-sugg'));
});

test('a caixa "ou peça outra coisa ao Maestro…": nasce ao apontar, o Enter manda o pedido; com erro, o texto volta', async () => {
  globalThis.__made = [];
  const s = session('c7', reply('k7'));
  const { calls, actions } = spy((op, p) => (p.ask === 'de novo' ? { error: 'o assistente está desligado' } : { ok: true }));
  let root = pendingCard(t, s, { sessions: [s] }, actions);
  const cx = fakeCx();
  node(root).on.on_hover(true, cx);
  const input = globalThis.__made.find((x) => x.placeholder === S.card.askOther);
  assert.ok(input, 'a caixa do Maestro nasceu');
  input.v = 'explique o passo 2';
  input.h.change({}, cx);
  input.h.submit({}, cx);
  await cx.settle();
  assert.deepEqual(calls.at(-1), { op: 'maestro.card', payload: { sessionId: 'c7', ask: 'explique o passo 2' } });
  assert.equal(input.v, '', 'a caixa limpa depois de mandar');
  // um erro na hora: o texto volta para a caixa e o erro aparece
  const s2 = session('c8', reply('k8'));
  root = pendingCard(t, s2, { sessions: [s2] }, actions);
  const cx2 = fakeCx();
  node(root).on.on_hover(true, cx2);
  const input2 = globalThis.__made.filter((x) => x.placeholder === S.card.askOther).at(-1);
  input2.v = 'de novo';
  input2.h.change({}, cx2);
  input2.h.submit({}, cx2);
  await cx2.settle();
  assert.equal(input2.v, 'de novo');
  root = pendingCard(t, s2, { sessions: [s2] }, actions);
  assert.ok(textOf(byId(root, 'c-c8-assist-ask')).includes('o assistente está desligado'));
  // o que falhou no Maestro (o `failed` da nota) também aparece
  const failed = session('c9', reply('k9', {}, { ...EMPTY, failed: 'a janela de 5 h está em 90% (o teto automático é 85%)' }));
  assert.ok(textOf(pendingCard(t, failed, { sessions: [failed] }, actions)).includes('a janela de 5 h está em 90%'));
});

test('o cartão com o Maestro lendo (o retrato diz `working`): o "lendo…" no lugar do botão', () => {
  const s = session('c10', reply('k10', {}, { ...EMPTY, working: true }));
  const root = pendingCard(t, s, { sessions: [s] }, spy().actions);
  assert.ok(byId(root, 'c-c10-assist-wait'));
  assert.ok(!byId(root, 'c-c10-assist-go'));
});

// ── a aba Maestro: os ajustes do S2 ───────────────────────────────────────────────────────────────
const NOW = Date.parse('2026-12-09T15:00:00');
function maestro(over = {}) {
  return {
    mode: 'owner', source: 'own', live: true, owner: true, reason: null, loaded: true, error: null, enabled: true, busy: null, busySince: null,
    asking: [], config: normalizeConfig(null), metrics: metrics([], NOW), history: [], historyCount: 0, reminders: [], sessionId: null, waiting: 0, doing: null,
    canAsk: true, askOn: true, remindOn: true, version: 1, ...over,
  };
}
const ROWS = [
  { kind: 'event', at: NOW - 60e3, fn: 'conflict', title: 'Duas sessões no mesmo arquivo', body: 'app.js — site e api editaram nos últimos 30 min (/work/app.js)', sessionId: null, source: 'own' },
  { kind: 'call', at: NOW - 120e3, fn: 'triage', label: 'site', model: 'haiku', costUsd: 0.0042, ok: true },
  { kind: 'call', at: NOW - 26 * 3600e3, fn: 'diagnose', label: 'api', model: 'haiku', costUsd: 0.004, ok: false },
];
const snapOf = (m, auto = null) => ({ maestro: m, maestroAuto: auto, automation: { groups: [] }, limits: { windows: [] } });
const openSettings = (m, auto, actions) => {
  resetMaestroScreen();
  let root = maestroScreen(t, { snap: snapOf(m, auto), now: NOW }, actions, { width: 760 });
  click(root, 'ms-views-settings');
  root = maestroScreen(t, { snap: snapOf(m, auto), now: NOW }, actions, { width: 760 });
  return root;
};

test('os ajustes: a autonomia só nas funções que agem (a permissão), e quando cada uma roda', async () => {
  const { calls, actions } = spy();
  const m = maestro();
  const root = openSettings(m, { source: 'own', history: [] }, actions);
  const perm = byId(root, 'ms-fn-permission');
  assert.ok(textOf(perm).includes(S.autonomy));
  for (const v of ['observe', 'confirm', 'act']) assert.ok(byId(root, `ms-fn-permission-a-${v}`), v);
  assert.ok(textOf(perm).includes(S.autonomyLabels.observe));
  assert.ok(textOf(perm).includes(S.autonomyNote));
  assert.ok(!byId(root, 'ms-fn-diagnose-a-observe'), 'o diagnóstico não age: sem autonomia');
  assert.ok(textOf(byId(root, 'ms-fn-triage')).includes(S.autoCard));
  assert.ok(textOf(byId(root, 'ms-fn-review')).includes(S.autoCard));
  assert.ok(textOf(byId(root, 'ms-fn-diagnose')).includes(S.autoWatch));
  assert.ok(textOf(byId(root, 'ms-fn-conflict')).includes(S.autoWatch));
  assert.ok(!textOf(root).includes('chegam com o assistente master'), 'o "chegam depois" saiu');
  click(root, 'ms-fn-permission-a-confirm');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, [{ op: 'maestro.config', payload: { functions: { permission: { ...m.config.functions.permission, autonomy: 'confirm' } } } }]);
});

test('o histórico: as chamadas (função, sessão, modelo, custo, erro) e os avisos, o mais novo em cima', () => {
  const root = openSettings(maestro(), { source: 'own', history: ROWS }, spy().actions);
  const card = byId(root, 'ms-hist');
  assert.ok(textOf(card).includes(S.history));
  assert.ok(textOf(card).includes(S.historyHint));
  const first = textOf(byId(root, 'ms-hist-0'));
  assert.ok(first.includes('14:59') && first.includes(fnName('conflict')) && first.includes('Duas sessões no mesmo arquivo — app.js') && first.includes(S.historyEvent));
  const second = textOf(byId(root, 'ms-hist-1'));
  assert.ok(second.includes(fnName('triage')) && second.includes('site') && second.includes('Haiku') && second.includes('0042'));
  const third = textOf(byId(root, 'ms-hist-2'));
  assert.ok(third.includes(B.yesterday) && third.includes(S.historyFail));
});

test('o histórico no espelho: o do Electron, com a frase; vazio, a frase de vazio', () => {
  const mirror = maestro({ mode: 'mirror', source: 'electron', live: false, owner: false, canAsk: false, reason: B.why.mirror });
  let root = openSettings(mirror, { source: 'electron', history: ROWS }, spy().actions);
  assert.ok(textOf(byId(root, 'ms-hist')).includes(S.historyMirror));
  // a autonomia também só se lê
  assert.equal(byId(root, 'ms-fn-permission-a-confirm').on.on_click, undefined);
  root = openSettings(maestro(), { source: 'own', history: [] }, spy().actions);
  assert.ok(textOf(byId(root, 'ms-hist')).includes(S.historyEmpty));
  // sem a parte (um retrato antigo), a aba não quebra
  root = openSettings(maestro(), null, spy().actions);
  assert.ok(byId(root, 'ms-hist'));
});

test('uma linha do histórico: a hora de hoje, o dia e a hora de antes, o custo e o erro', () => {
  const l0 = historyLine(ROWS[0], NOW);
  assert.deepEqual([l0.when, l0.name, l0.right, l0.event], ['14:59', fnName('conflict'), S.historyEvent, true]);
  const l1 = historyLine(ROWS[1], NOW);
  assert.equal(l1.detail, 'site');
  assert.ok(l1.right.startsWith('Haiku · US$ 0'));
  const l2 = historyLine(ROWS[2], NOW);
  assert.ok(l2.when.startsWith(`${B.yesterday}, `));
  assert.equal(l2.bad, true);
  assert.equal(historyLine({ kind: 'call', at: NOW, fn: 'conflict', model: null, ok: true }, NOW).right, S.historyNoModel);
});
