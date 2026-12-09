// Terminus: as telas do Maestro (pacote G7) — as contas (view/maestro-calc.js) e o desenho da caixa
// (view/maestro-box.js) e da aba Maestro (view/maestro-screen.js) com o `gpui-kit` e o `gpui-base` de mentira: o teste
// lê os textos, clica e confere o pedido que cada clique faz — e que no espelho (D7) não há caixa de escrever, nem
// "Fazer", nem ajuste com clique. A foto no app é da prova.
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
      if (prop === 'id' || prop === 'tooltip' || prop === 'opacity' || prop === 'max_h') return (v) => { node.props[prop] = v; return proxy; };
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
export const svg = () => el('svg');
const made = () => (globalThis.__g7made ??= []);
function state(o = {}) {
  const s = { v: o.value ?? '', h: {}, cursor: null, value() { return s.v; }, set_value(v) { s.v = v; }, selected_range() { const c = s.cursor ?? s.v.length; return { start: c, end: c }; }, set_auto_grow() {}, release() {}, on(e, fn) { s.h[e] = fn; return true; }, focus() {} };
  made().push(s);
  return s;
}
export const InputState = { new: (o) => state(o) };
export const TextareaState = { new: (o) => state(o) };
export const Input = { new: () => el('input') };
export const Textarea = { new: () => el('textarea') };
export const TextView = { markdown: (_id, text) => el('md').child(String(text)) };
export const ScrollHandle = { new: () => ({ to: [], scroll_to_item(i) { this.to.push(i); } }) };
`;
const MODS = { 'gpui-kit': GPUI, 'gpui-base': GPUI };
const HOOKS = `
const mods = ${JSON.stringify(MODS)};
export async function resolve(specifier, context, next) {
  if (Object.prototype.hasOwnProperty.call(mods, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(mods[specifier]), shortCircuit: true };
  return next(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`);

const calc = await import('../defaults/mods/terminus/view/maestro-calc.js');
const { maestroBox, resetMaestroBox, panelMaestroBox } = await import('../defaults/mods/terminus/view/maestro-box.js');
const { maestroScreen, resetMaestroScreen } = await import('../defaults/mods/terminus/view/maestro-screen.js');
const texts = await import('../defaults/mods/terminus/texts/maestro.js');
const screenTexts = await import('../defaults/mods/terminus/texts/maestro-screen.js');
const { normalizeConfig, metrics } = await import('../defaults/mods/terminus/lib/assistant.js');
const T = texts.T;
const S = screenTexts.T;

// ── o tema e a árvore ────────────────────────────────────────────────────────────────────────────
const t = new Proxy({}, { get: (_o, k) => (typeof k === 'string' ? '#808080' : undefined) });
const nodeOf = (x) => x?.__node ?? (x && typeof x === 'object' && Array.isArray(x.kids) ? x : null);
function walk(x, fn) {
  const n = nodeOf(x);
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
    const n = nodeOf(y);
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
const cx = () => ({ notify() {}, stop_propagation() {}, timer: { after() {} } });
const click = (root, id) => {
  const n = byId(root, id);
  assert.ok(n, `não achei ${id}`);
  assert.ok(n.on.on_click, `${id} não tem clique`);
  n.on.on_click({}, cx());
};
function spy(result = { ok: true }) {
  const calls = [];
  return { calls, actions: { request: async (op, payload) => (calls.push({ op, payload }), result), openManager: (tab) => calls.push({ open: tab }) } };
}

// ── o retrato do Maestro (o `view()` da parte) ───────────────────────────────────────────────────
const NOW = Date.parse('2026-12-09T15:00:00');
function maestro(over = {}) {
  const config = normalizeConfig(null);
  return {
    mode: 'owner', source: 'own', live: true, owner: true, reason: null, loaded: true, error: null, enabled: true, busy: null, busySince: null,
    asking: [], config, metrics: metrics([], NOW), history: [], historyCount: 0, reminders: [], sessionId: null, waiting: 0, doing: null,
    canAsk: true, askOn: true, remindOn: true, version: 1, ...over,
  };
}
const proposal = (id, status = 'proposed', extra = {}) => ({ id, acao: 'mensagem', args: { sessao: '@site', texto: 'siga' }, summary: `Mandar a “site”: “${id}”`, status, error: null, ...extra });
const item = (at, over = {}) => ({ q: `pergunta ${at}`, a: `resposta ${at}`, at, fn: 'ask', ok: true, costUsd: 0.0123, model: 'sonnet', durationMs: 12_400, ...over });

// ── as contas ─────────────────────────────────────────────────────────────────────────────────────
test('as contas: o dinheiro, a hora, o dia, a linha do modelo e a busca sem acento', () => {
  assert.equal(calc.usd(0.0042), `US$ 0${T.decimal}0042`);
  assert.equal(calc.usd(0.0123), `US$ 0${T.decimal}01`);
  assert.equal(calc.usd(1.5), `US$ 1${T.decimal}50`);
  assert.equal(calc.money(0.5), `US$ 0${T.decimal}500`);
  assert.equal(calc.dayLabel(NOW - 3600e3, NOW), T.today);
  assert.equal(calc.dayLabel(NOW - 24 * 3600e3, NOW), T.yesterday);
  assert.equal(calc.dayLabel(Date.parse('2026-12-07T10:00:00'), NOW), T.day(new Date(Date.parse('2026-12-07T10:00:00'))));
  assert.equal(calc.metaOf(item(NOW)), `Sonnet · US$ 0${T.decimal}01 · ${T.seconds(12)}`);
  assert.equal(calc.metaOf({ fn: 'remind', at: NOW }), T.metaRemind);
  const list = [item(1, { q: 'Publicação do site' }), item(2, { q: 'outra', a: 'a sessão está esperando' })];
  assert.deepEqual(calc.searchHistory(list, 'publicacao').map((h) => h.at), [1]);
  assert.deepEqual(calc.searchHistory(list, 'ESPERANDO').map((h) => h.at), [2]);
  const days = calc.historyDays([item(NOW - 48 * 3600e3), item(NOW - 60_000), item(NOW - 1000)], '', NOW);
  assert.deepEqual(days.map((d) => d.day), [T.today, calc.dayLabel(NOW - 48 * 3600e3, NOW)]);
  assert.deepEqual(days[0].items.map((h) => h.at), [NOW - 1000, NOW - 60_000], 'a mais nova primeiro');
});

test('o Enter do textarea: a quebra que ele pôs no cursor sai antes de mandar', () => {
  assert.equal(calc.withoutEnter('oi\n', 3), 'oi');
  assert.equal(calc.withoutEnter('o\ni', 2), 'oi');
  assert.equal(calc.withoutEnter('linha 1\nlinha 2\n'), 'linha 1\nlinha 2');
  assert.equal(calc.withoutEnter('sem quebra', 4), 'sem quebra');
});

test('o modo da caixa (D7): ao vivo, desligado, o do Electron só para ler, parado, carregando', () => {
  assert.equal(calc.boxModel(maestro()).state, 'live');
  assert.equal(calc.boxModel(maestro()).canAsk, true);
  const off = calc.boxModel(maestro({ enabled: false, live: false, canAsk: false, reason: T.why.off }));
  assert.deepEqual([off.state, off.canAsk, off.title], ['off', false, T.offTitle]);
  const mirror = calc.boxModel(maestro({ mode: 'mirror', source: 'electron', live: false, owner: false, canAsk: false, reason: T.why.mirror }));
  assert.deepEqual([mirror.state, mirror.canAsk, mirror.readOnly, mirror.title, mirror.reason], ['mirror', false, true, T.mirrorTitle, T.why.mirror]);
  assert.equal(calc.boxModel(maestro({ mode: 'parked', owner: false, reason: T.why.parked })).state, 'parked');
  assert.equal(calc.boxModel(maestro({ mode: 'loading', loaded: false })).state, 'loading');
  assert.equal(calc.boxModel(null).state, 'loading');
  assert.equal(calc.boxModel(maestro({ asking: [{ q: 'x', at: 1 }] })).thinking, true);
});

test('cada proposta na tela: o que se pode clicar e o que aconteceu', () => {
  assert.deepEqual(pick(calc.proposalRow(proposal('a'))), { canDo: true, canDrop: true, note: null, faded: false });
  assert.deepEqual(pick(calc.proposalRow(proposal('a'), { readOnly: true })), { canDo: false, canDrop: false, note: null, faded: false });
  assert.deepEqual(pick(calc.proposalRow(proposal('a', 'done', { note: 'na fila' }))), { canDo: false, canDrop: false, note: `${T.st.done}: na fila`, faded: true });
  assert.equal(calc.proposalRow(proposal('a', 'dropped')).struck, true);
  assert.equal(calc.proposalRow(proposal('a'), { clicked: true }).running, true);
  assert.equal(calc.proposalRow(proposal('a', 'invalid', { error: 'não achei' })).note, 'não achei');
  assert.equal(calc.proposalRow(proposal('a', 'proposed', { error: 'mudou' })).error, 'mudou');
  assert.deepEqual(calc.proposalsHead([proposal('a'), proposal('b')]), { text: T.proposedHead, all: true, allEnabled: true });
  assert.equal(calc.proposalsHead([proposal('a', 'done')]).text, T.proposedDone);
  assert.deepEqual(calc.proposalsHead([proposal('a'), proposal('b')], { readOnly: true }), { text: T.proposedMirror, all: false, allEnabled: true });
});
const pick = (r) => ({ canDo: r.canDo, canDrop: r.canDrop, note: r.note, faded: r.faded });

// ── a caixa ───────────────────────────────────────────────────────────────────────────────────────
test('a caixa ao vivo: o clique abre a caixa de verdade; o Enter manda a pergunta sem a quebra e limpa', async () => {
  resetMaestroBox();
  globalThis.__g7made = [];
  const { calls, actions } = spy({ ok: true, pending: true });
  let root = maestroBox(t, { maestro: maestro(), now: NOW }, actions, { id: 'mb-t1' });
  assert.ok(textOf(root).includes(T.placeholder));
  click(root, 'mb-t1-ask-fake');
  const s = globalThis.__g7made.at(-1);
  s.v = 'o que o site faz?\n';
  s.h.change({}, cx());
  s.h.submit({ shift: false }, cx());
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, [{ op: 'maestro.ask', payload: { text: 'o que o site faz?' } }]);
  assert.equal(s.v, '');
  // Shift+Enter quebra a linha e não manda
  s.v = 'linha\n';
  s.h.submit({ shift: true }, cx());
  assert.equal(calls.length, 1);
  // pensando: o anel e a frase, no lugar da resposta, com a pergunta em cima
  root = maestroBox(t, { maestro: maestro({ asking: [{ q: 'o que o site faz?', at: NOW }], busy: 'ask' }), now: NOW }, actions, { id: 'mb-t1' });
  assert.ok(textOf(root).includes(T.wait));
  assert.ok(textOf(root).includes('o que o site faz?'));
  assert.ok(byId(root, 'mb-t1-wait-text').props.motion.includes('loop:opacity'), 'o texto pulsa nativo');
});

test('o clique já mostra a pergunta e o "lendo as sessões…", antes do retrato chegar', () => {
  resetMaestroBox();
  globalThis.__g7made = [];
  const actions = { request: () => new Promise(() => {}) };
  let root = maestroBox(t, { maestro: maestro({ history: [item(NOW - 1000)], historyCount: 1 }), now: NOW }, actions, { id: 'mb-t7' });
  click(root, 'mb-t7-ask-fake');
  const s = globalThis.__g7made.at(-1);
  s.v = 'quem espera por mim?\n';
  s.h.submit({}, cx());
  root = maestroBox(t, { maestro: maestro({ history: [item(NOW - 1000)], historyCount: 1 }), now: NOW }, actions, { id: 'mb-t7' });
  const text = textOf(root);
  assert.ok(text.includes('quem espera por mim?') && text.includes(T.wait));
  assert.ok(text.includes(T.thinking), 'o botão diz "Pensando…"');
  assert.ok(text.includes(T.state.busy));
});

test('a caixa com erro na hora: o texto volta à caixa (a de mentira o mostra) e o erro aparece', async () => {
  resetMaestroBox();
  globalThis.__g7made = [];
  const { actions } = spy({ error: T.err.busy });
  let root = maestroBox(t, { maestro: maestro(), now: NOW }, actions, { id: 'mb-t2' });
  click(root, 'mb-t2-ask-fake');
  const s = globalThis.__g7made.at(-1);
  s.v = 'de novo';
  s.h.change({}, cx());
  click(maestroBox(t, { maestro: maestro(), now: NOW }, actions, { id: 'mb-t2' }), 'mb-t2-ask-go');
  await new Promise((r) => setImmediate(r));
  root = maestroBox(t, { maestro: maestro(), now: NOW }, actions, { id: 'mb-t2' });
  assert.ok(byId(root, 'mb-t2-ask-fake'), 'a caixa de mentira volta');
  assert.ok(textOf(byId(root, 'mb-t2-ask-fake')).includes('de novo'));
  assert.ok(textOf(byId(root, 'mb-t2-err-in')).includes(T.err.busy));
});

test('a resposta e as propostas: "Fazer", × e "Fazer todas" pedem ao serviço; a linha do modelo e do custo', async () => {
  resetMaestroBox();
  const { calls, actions } = spy({ ok: true, running: true });
  const h = item(NOW, { proposals: [proposal('p1'), proposal('p2')] });
  const m = maestro({ history: [item(NOW - 1000), h], historyCount: 2, waiting: 2 });
  const root = maestroBox(t, { maestro: m, now: NOW }, actions, { id: 'mb-t3' });
  const text = textOf(root);
  assert.ok(text.includes(h.q) && text.includes(h.a));
  assert.ok(text.includes(T.proposedHead));
  assert.ok(text.includes(calc.metaOf(h, { withTime: true })));
  assert.ok(byId(root, 'mb-t3-waiting'), 'a bolinha das propostas que esperam');
  click(root, `mb-t3-acts-${NOW}-p1-do`);
  click(root, `mb-t3-acts-${NOW}-p2-x`);
  click(root, `mb-t3-acts-${NOW}-all`);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, [
    { op: 'maestro.proposal', payload: { op: 'run', at: NOW, id: 'p1' } },
    { op: 'maestro.proposal', payload: { op: 'drop', at: NOW, id: 'p2' } },
    { op: 'maestro.proposals.run', payload: { at: NOW } },
  ]);
  // o × fecha a resposta (a próxima pergunta a traz de volta); "só a resposta" deixa só ela, maior
  click(root, 'mb-t3-pin');
  const pinned = maestroBox(t, { maestro: m, now: NOW }, actions, { id: 'mb-t3' });
  assert.ok(!byId(pinned, 'mb-t3-ask'), 'sem a caixa de escrever');
  assert.equal(byId(pinned, 'mb-t3-scroll').props.max_h, 420);
});

test('o histórico na caixa: por dia, a busca, abrir uma conversa e "Perguntar de novo"', () => {
  resetMaestroBox();
  globalThis.__g7made = [];
  const { actions } = spy();
  const m = maestro({ history: [item(NOW - 26 * 3600e3, { q: 'ontem eu perguntei' }), item(NOW - 5000, { q: 'hoje cedo' }), item(NOW)], historyCount: 3 });
  let root = maestroBox(t, { maestro: m, now: NOW }, actions, { id: 'mb-t4' });
  assert.ok(textOf(byId(root, 'mb-t4-hist')).includes(T.history(2)));
  click(root, 'mb-t4-hist');
  root = maestroBox(t, { maestro: m, now: NOW }, actions, { id: 'mb-t4' });
  const hist = textOf(byId(root, 'mb-t4-hist-in'));
  assert.ok(hist.includes(T.today) && hist.includes(T.yesterday));
  assert.ok(hist.includes(T.count(3, calc.usd(3 * 0.0123))));
  // o corpo de uma conversa fechada nem se desenha
  assert.ok(!byId(root, `mb-t4-hb-${NOW - 5000}-in`));
  click(root, `mb-t4-hq-${NOW - 5000}`);
  root = maestroBox(t, { maestro: m, now: NOW }, actions, { id: 'mb-t4' });
  assert.ok(byId(root, `mb-t4-hb-${NOW - 5000}-in`));
  click(root, `mb-t4-reuse-${NOW - 5000}`);
  root = maestroBox(t, { maestro: m, now: NOW }, actions, { id: 'mb-t4' });
  assert.ok(textOf(byId(root, 'mb-t4-ask-fake')).includes('hoje cedo'), 'a pergunta volta para a caixa');
});

test('D7 na caixa: o Maestro do Electron só para ler — a faixa do porquê, sem caixa de escrever, sem "Fazer"', () => {
  resetMaestroBox();
  const { actions } = spy();
  const m = maestro({ mode: 'mirror', source: 'electron', live: false, owner: false, canAsk: false, reason: T.why.mirror, history: [item(NOW, { proposals: [proposal('p1')] })], historyCount: 1, reminders: [{ id: 'r1', text: 'olhar o deploy', at: NOW + 3600e3 }] });
  const root = maestroBox(t, { maestro: m, now: NOW }, actions, { id: 'mb-t5' });
  const text = textOf(root);
  assert.ok(text.includes(T.mirrorTitle) && text.includes(T.why.mirror));
  assert.ok(text.includes(T.state.mirror));
  assert.ok(!byId(root, 'mb-t5-ask'), 'sem a caixa de escrever');
  assert.ok(text.includes(T.proposedMirror));
  assert.ok(!ids(root).some((x) => x.endsWith('-do') || x.endsWith('-all') || x.endsWith('-x')), 'nem Fazer, nem ×, nem Fazer todas');
  assert.ok(text.includes('olhar o deploy'));
  assert.ok(!byId(root, 'mb-rem-r1-x'), 'o lembrete do Electron não se tira daqui');
  // o painel usa a mesma caixa, com o id dele
  assert.ok(byId(panelMaestroBox(t, { maestro: m }, NOW, actions), 'mb-panel'));
  // sem o Maestro no retrato: nada
  assert.equal(maestroBox(t, { snap: {} }, actions), null);
});

test('desligado no dono: a faixa diz por quê e leva à aba Maestro', () => {
  resetMaestroBox();
  const { calls, actions } = spy();
  const m = maestro({ enabled: false, live: false, canAsk: false, reason: T.why.off });
  const root = maestroBox(t, { maestro: m, now: NOW }, actions, { id: 'mb-t6' });
  assert.ok(textOf(root).includes(T.why.off));
  assert.ok(!byId(root, 'mb-t6-ask'));
  click(root, 'mb-t6-why-go');
  assert.deepEqual(calls, [{ open: 'maestro' }]);
});

// ── a aba Maestro ─────────────────────────────────────────────────────────────────────────────────
const snapOf = (m, extra = {}) => ({ maestro: m, automation: { groups: [] }, limits: { windows: [{ id: 'five_hour', used: 80 }, { id: 'seven_day', used: 20 }] }, ...extra });

test('a aba: a conversa (a mais nova em cima), a lista à esquerda e o clique que leva a uma conversa', async () => {
  resetMaestroScreen();
  resetMaestroBox();
  globalThis.__g7made = [];
  const { calls, actions } = spy({ ok: true, pending: true });
  const m = maestro({ history: [item(NOW - 7200e3, { q: 'primeira' }), item(NOW, { q: 'segunda' })], historyCount: 2 });
  let root = maestroScreen(t, { snap: snapOf(m), now: NOW }, actions, { width: 760 });
  const text = textOf(root);
  assert.ok(text.includes(S.title));
  assert.ok(textOf(byId(root, 'ms-thread')).indexOf('segunda') < textOf(byId(root, 'ms-thread')).indexOf('primeira'), 'a mais nova em cima');
  assert.ok(byId(root, 'ms-list'), 'a lista à esquerda com 760 px');
  assert.ok(!byId(root, 'ms-side'), '"o que ele vê" vira uma vista abaixo de 1040 px');
  // os pedidos de sempre vão para a caixa; o Enter manda
  click(root, 'ms-quick-0');
  click(root, 'ms-ask-fake');
  const s = globalThis.__g7made.at(-1);
  assert.equal(s.v, S.quick[0].text);
  s.h.submit({}, cx());
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, [{ op: 'maestro.ask', payload: { text: S.quick[0].text } }]);
  // a conversa da lista: marcada
  click(root, `ms-item-${NOW - 7200e3}`);
  root = maestroScreen(t, { snap: snapOf(m), now: NOW }, actions, { width: 760 });
  assert.ok(byId(root, `ms-${NOW - 7200e3}`));
  assert.ok(byId(root, `ms-item-${NOW - 7200e3}`));
  // com largura, "o que ele vê" fica ao lado
  root = maestroScreen(t, { snap: snapOf(m), now: NOW }, actions, { width: 1100 });
  assert.ok(byId(root, 'ms-side'));
  assert.ok(textOf(byId(root, 'ms-sees-limits')).includes('80%'));
});

test('a aba no espelho (D7): a faixa, as conversas do Electron para ler, sem caixa, e os ajustes sem clique', () => {
  resetMaestroScreen();
  resetMaestroBox();
  const { calls, actions } = spy();
  const m = maestro({ mode: 'mirror', source: 'electron', live: false, owner: false, canAsk: false, reason: T.why.mirror, history: [item(NOW, { proposals: [proposal('p1')] })], historyCount: 1 });
  let root = maestroScreen(t, { snap: snapOf(m), now: NOW }, actions, { width: 760 });
  assert.ok(textOf(root).includes(T.why.mirror));
  assert.ok(!byId(root, 'ms-compose'), 'sem a caixa de escrever');
  assert.ok(textOf(root).includes(`resposta ${NOW}`));
  assert.ok(!ids(root).some((x) => x.endsWith('-do')));
  click(root, 'ms-views-settings');
  root = maestroScreen(t, { snap: snapOf(m), now: NOW }, actions, { width: 760 });
  assert.ok(textOf(root).includes(S.readOnly));
  assert.ok(!byId(root, 'ms-set-enabled').on.on_click, 'o liga-desliga sem clique');
  assert.ok(!byId(root, 'ms-fn-ask-on').on.on_click);
  assert.ok(!byId(root, 'ms-open').on.on_click);
  assert.deepEqual(calls, []);
});

test('os ajustes no dono: ligar e desligar, o modelo de cada função, o intervalo das Atualizações e a conversa num terminal', async () => {
  resetMaestroScreen();
  const { calls, actions } = spy();
  const m = maestro({ sessionId: 'sess-1' });
  let root = maestroScreen(t, { snap: snapOf(m), now: NOW }, actions, { width: 760 });
  click(root, 'ms-views-settings');
  root = maestroScreen(t, { snap: snapOf(m), now: NOW }, actions, { width: 760 });
  click(root, 'ms-set-enabled');
  click(root, 'ms-fn-diagnose-on');
  click(root, 'ms-fn-ask-m-haiku');
  click(root, 'ms-upd-every-30');
  click(root, 'ms-open');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls.map((c) => [c.op, c.payload]), [
    ['maestro.config', { enabled: false }],
    ['maestro.config', { functions: { diagnose: { ...m.config.functions.diagnose, on: true } } }],
    ['maestro.config', { functions: { ask: { ...m.config.functions.ask, model: 'haiku' } } }],
    ['maestro.config', { updates: { every: 30 } }],
    ['maestro.open', {}],
  ]);
  // o que vem depois, recolhido: abre no clique
  click(root, 'ms-soon-toggle');
  root = maestroScreen(t, { snap: snapOf(m), now: NOW }, actions, { width: 760 });
  assert.ok(textOf(byId(root, 'ms-soon-in')).includes('Guardião da compactação'));
});

test('os textos: pt e en têm as mesmas chaves', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${p}${k}.`) : [`${p}${k}`])).sort();
  assert.deepEqual(keys(texts.byLanguage.en), keys(texts.byLanguage.pt));
  assert.deepEqual(keys(screenTexts.byLanguage.en), keys(screenTexts.byLanguage.pt));
  assert.equal(screenTexts.byLanguage.en.quick.length, screenTexts.byLanguage.pt.quick.length);
});
