// Terminus: o cartão de Atualizações do grupo (pacote S3) — a conta (view/group-update-calc.js: o status e o tom, o que
// o "quando" diz, as linhas por terminal, a engrenagem, o espelho e o parado) e o desenho (view/group-update.js) com o
// `gpui-kit`, o `gpui-base` e o `herdr` de mentira: o teste lê os textos, clica e confere o pedido que cada clique faz,
// e que no espelho não há botão nem engrenagem. A foto no app é da prova.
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
      if (prop === 'child') return (c) => { if (c !== null && c !== undefined && c !== false) node.kids.push(c); return proxy; };
      if (prop === 'children') return (cs) => { for (const c of cs || []) if (c !== null && c !== undefined && c !== false) node.kids.push(c); return proxy; };
      if (prop === 'when') return (cond, fn) => (cond ? fn(proxy) : proxy);
      if (prop === 'id' || prop === 'tooltip') return (v) => { node.props[prop] = v; return proxy; };
      if (prop === 'opacity') return (v) => { node.props.opacity = v; return proxy; };
      if (prop === 'h' || prop === 'bg') return (v) => { node.props[prop] = v; return proxy; };
      if (prop === 'transition') return (p) => { (node.props.motion ??= []).push(p); return proxy; };
      if (prop.startsWith('on_')) return (...a) => { node.on[prop] = a[a.length - 1]; return proxy; };
      return () => proxy;
    },
  });
  return proxy;
}
export const div = () => el('div');
export const h_flex = () => el('h_flex');
export const v_flex = () => el('v_flex');
export const svg = (path) => { const n = el('svg'); n.__node.props.path = path; return n; };
export const InputState = { new: () => ({ value() { return ''; }, release() {}, on() { return true; }, focus() {} }) };
export const Input = { new: () => el('input') };
export const TextareaState = { new: () => ({ value() { return ''; }, release() {}, on() { return true; }, focus() {} }) };
export const Textarea = { new: () => el('textarea') };
export const TextView = { markdown: (_id, text) => el('md').child(String(text)) };
`;
const HERDR = `
export const run = () => {};
export const settings = () => ({});
export const theme = () => ({});
`;
const MODS = { 'gpui-kit': GPUI, 'gpui-base': GPUI, herdr: HERDR };
const HOOKS = `
const mods = ${JSON.stringify(MODS)};
export async function resolve(specifier, context, next) {
  if (Object.prototype.hasOwnProperty.call(mods, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(mods[specifier]), shortCircuit: true };
  return next(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`);

const { groupUpdate, resetGroupUpdate, toneColor } = await import('../defaults/mods/terminus/view/group-update.js');
const { forgetReveal } = await import('../defaults/mods/terminus/view/triggers-ui.js');
const { groupsView } = await import('../defaults/mods/terminus/view/groups.js');
const calc = await import('../defaults/mods/terminus/view/group-update-calc.js');
const { T, byLanguage } = await import('../defaults/mods/terminus/texts/updates.js');
const { groupUpdateRule } = await import('../defaults/mods/terminus/lib/assistant.js');
const { normalizeConfig } = await import('../defaults/mods/terminus/lib/assistant.js');

const NOW = Date.parse('2026-12-10T10:30:00');
const MIN = 60_000;
const t = new Proxy({}, { get: (_o, k) => (typeof k === 'string' ? '#808080' : undefined) });
const node = (el) => el?.__node ?? (Array.isArray(el?.kids) ? el : null);
function texts(el, out = []) {
  if (typeof el === 'string') out.push(el);
  else if (node(el)) for (const k of node(el).kids) texts(k, out);
  return out;
}
function byId(el, id) {
  const n = node(el);
  if (!n) return null;
  if (n.props.id === id) return n;
  for (const k of n.kids) {
    const hit = byId(k, id);
    if (hit) return hit;
  }
  return null;
}
function ids(el, out = []) {
  const n = node(el);
  if (!n) return out;
  if (n.props.id) out.push(n.props.id);
  for (const k of n.kids) ids(k, out);
  return out;
}
const plain = (el) => texts(el).join(' | ');
const timers = [];
const cxFake = () => {
  const spawned = [];
  const cx = { notified: 0, notify() { cx.notified += 1; }, spawn: (fn) => spawned.push(fn(cx)), stop_propagation() {}, timer: { after: (ms, fn) => timers.push({ ms, fn: () => fn(cx) }) }, spawned };
  return cx;
};
async function click(el, id) {
  const n = byId(el, id);
  assert.ok(n, `não achei #${id}`);
  assert.equal(typeof n.on.on_click, 'function', `#${id} não tem clique`);
  const cx = cxFake();
  n.on.on_click({}, cx);
  await Promise.all(cx.spawned);
  return cx;
}
/** O estado do cartão e as alturas medidas de volta ao começo (o que abre e fecha nasce fechado). */
function fresh() {
  resetGroupUpdate();
  for (const g of ['g_aaaaaaa1', 'g_aaaaaaa1-c', 'g_bbbbbbb2', 'g_ccccccc3']) for (const r of ['gear-r', 'err', 'body', 'terms']) forgetReveal(`gu-${g}-${r}`);
}
/** O primeiro layout: cada peça que abre e fecha diz a altura do conteúdo (o `on_size_change` do reveal). */
function measure(el, height = 40) {
  const walk = (x) => {
    const n = node(x);
    if (!n) return;
    n.on.on_size_change?.({ width: 300, height }, cxFake());
    for (const k of n.kids) walk(k);
  };
  walk(el);
}
const recorder = (answers = {}) => {
  const calls = [];
  return { calls, request: async (op, payload) => (calls.push({ op, payload }), answers[op] ?? { ok: true }) };
};

// ── os dados ──────────────────────────────────────────────────────────────────────────────────────
const SESSIONS = { a: { objective: 'corrigir o login', now: 'rodando os testes', next: 'commit', blocker: '' }, b: { objective: 'publicar', now: 'esperando', next: 'deploy', blocker: 'seu aval' } };
const DATA = { objective: 'Publicar o login novo', status: 'atenção', summary: 'O front testa; a api espera você.', sessions: SESSIONS };
const config = (patch = {}) => normalizeConfig({ v: 2, enabled: true, functions: { updates: { on: false } }, updates: { every: 15, notify: false, groups: {} }, ...patch });

function group(update = {}, { id = 'g_aaaaaaa1', members = ['a', 'b'] } = {}) {
  return {
    id,
    name: 'Site',
    color: 'teal',
    leader: 'a',
    members: members.map((s) => ({ sessionId: s })),
    roster: members.map((s, i) => ({ sessionId: s, name: s === 'a' ? 'site' : 'api', online: true, leader: i === 0, state: 'busy' })),
    update: { mode: 'owner', live: true, why: null, rule: groupUpdateRule(config(), id), working: false, at: NOW - 4 * MIN, error: null, model: 'haiku', costUsd: 0.0123, ...DATA, ...update },
  };
}
const snapOf = (...groups) => ({ sessions: [{ id: 'a', name: 'site', state: 'busy' }, { id: 'b', name: 'api', state: 'idle' }], automation: { mode: 'owner', editable: true, groups } });
const card = (g, actions = recorder(), opts = {}) => groupUpdate(t, { snap: snapOf(g), mode: null, now: NOW, group: g }, actions, { groupId: g.id, ...opts });

// ── a conta ───────────────────────────────────────────────────────────────────────────────────────
test('sem o `update` no grupo o cartão não aparece', () => {
  assert.equal(calc.cardModel({ id: 'g_1', roster: [] }), null);
  assert.equal(calc.cardModel(null), null);
  assert.equal(card({ id: 'g_aaaaaaa1', name: 'x', members: [], roster: [] }), null);
});

test('o cartão do dono: o status e o tom, o objetivo, o resumo, o quando e o que cada terminal faz', () => {
  const m = calc.cardModel(group(), { now: NOW });
  assert.deepEqual([m.kind, m.hasData, m.tone, m.status, m.objective, m.summary], ['live', true, 'warn', 'Atenção', 'Publicar o login novo', 'O front testa; a api espera você.']);
  assert.equal(m.when, 'há 4 min · só no botão');
  assert.equal(m.canRun, true);
  assert.equal(m.runTip, T.runTip);
  assert.equal(m.meta, '10:26 · Haiku · US$ 0,0123');
  assert.deepEqual(m.terms.map((x) => [x.name, x.leader, x.objective, x.rows.map((r) => `${r.key}:${r.text}`)]), [
    ['site', true, 'corrigir o login', ['now:rodando os testes', 'next:commit']],
    ['api', false, 'publicar', ['now:esperando', 'next:deploy', 'block:seu aval']],
  ]);
  // o status de cada tom
  for (const [status, tone, label] of [['no rumo', 'ok', 'No rumo'], ['atenção', 'warn', 'Atenção'], ['parado', 'idle', 'Parado']]) {
    const x = calc.cardModel(group({ status }), { now: NOW });
    assert.deepEqual([x.tone, x.status], [tone, label]);
  }
  assert.notEqual(toneColor(t, 'ok'), undefined);
  assert.equal(toneColor({ ansi2: 'g', ansi1: 'r', muted: 'm', ansi6: 't' }, 'ok'), 'g');
  assert.equal(toneColor({ ansi2: 'g', ansi1: 'r', muted: 'm', ansi6: 't' }, 'warn'), 'r');
  assert.equal(toneColor({ ansi2: 'g', ansi1: 'r', muted: 'm', ansi6: 't' }, 'idle'), 'm');
  assert.equal(toneColor({ ansi2: 'g', ansi1: 'r', muted: 'm', ansi6: 't' }, 'brand'), 't');
});

test('o quando: lendo, ainda nenhuma, "agora", em horas, e a regra (sozinha, com aviso, só no botão)', () => {
  const auto = groupUpdateRule(config({ functions: { updates: { on: true } }, updates: { every: 30, notify: true, groups: {} } }), 'g_aaaaaaa1');
  assert.equal(calc.cardModel(group({ rule: auto, working: true }), { now: NOW }).when, 'lendo o grupo… · sozinha a cada 30 min, com aviso');
  assert.equal(calc.cardModel(group({ rule: auto, at: null, objective: undefined }), { now: NOW }).when, 'ainda nenhuma · sozinha a cada 30 min, com aviso');
  assert.equal(calc.cardModel(group({ at: NOW - 10_000 }), { now: NOW }).when, 'agora · só no botão');
  assert.equal(calc.cardModel(group({ at: NOW - 125 * MIN }), { now: NOW }).when, 'há 2 h · só no botão');
  const noNotify = groupUpdateRule(config({ functions: { updates: { on: true } } }), 'g_aaaaaaa1');
  assert.equal(calc.cardModel(group({ rule: noNotify }), { now: NOW }).when, 'há 4 min · sozinha a cada 15 min');
});

test('a engrenagem: o que o geral faz agora, o valor do grupo e as opções (o RuleRow do Electron)', () => {
  const rule = groupUpdateRule(config({ functions: { updates: { on: true } }, updates: { every: 10, notify: false, groups: { g_aaaaaaa1: { mode: 'manual', notify: 'on' } } } }), 'g_aaaaaaa1');
  const m = calc.cardModel(group({ rule }), { now: NOW });
  assert.deepEqual(m.gear.map((r) => [r.key, r.label, r.hint, r.value, r.options.map((o) => o.join('='))]), [
    ['mode', 'Atualizar sozinho', 'o geral: sim, a cada 10 min', 'manual', ['inherit=Como o geral', 'auto=Sim', 'manual=Só no botão']],
    ['notify', 'Avisar quando chegar uma nova', 'o geral: não', 'on', ['inherit=Como o geral', 'on=Sim', 'off=Não']],
  ]);
});

test('o espelho, o parado e o carregando: a frase de quem manda, a regra de lá, sem dados e sem botão', () => {
  const rule = groupUpdateRule(config({ functions: { updates: { on: true } }, updates: { every: 30, notify: true, groups: {} } }), 'g_aaaaaaa1');
  const mirror = calc.cardModel(group({ mode: 'mirror', live: false, why: 'x', rule }), { now: NOW });
  assert.deepEqual([mirror.kind, mirror.hasData, mirror.objective, mirror.canRun, mirror.gear, mirror.terms, mirror.when, mirror.error], ['mirror', false, null, false, [], [], '', null]);
  assert.equal(mirror.note, `${T.mirror} Lá, ela roda sozinha a cada 30 min, com aviso.`);
  assert.equal(calc.cardModel(group({ mode: 'mirror', live: false, rule: groupUpdateRule(config(), 'g_aaaaaaa1') })).note, `${T.mirror} Lá, ela só roda no botão.`);
  assert.equal(calc.cardModel(group({ mode: 'parked', live: false })).note, T.parked);
  assert.equal(calc.cardModel(group({ mode: 'loading', live: false })).note, T.loading);
  // o Maestro desligado no dono: o cartão é o de sempre, o botão apagado com o porquê
  const off = calc.cardModel(group({ live: false, why: 'o assistente está desligado' }), { now: NOW });
  assert.deepEqual([off.kind, off.canRun, off.runTip], ['live', false, 'o assistente está desligado']);
  // sem dados ainda (nunca leu): verde-água, sem pílula
  const fresh = calc.cardModel(group({ objective: undefined, summary: undefined, sessions: undefined, status: undefined, at: null }), { now: NOW });
  assert.deepEqual([fresh.hasData, fresh.tone, fresh.status, fresh.when], [false, 'brand', null, 'ainda nenhuma · só no botão']);
});

// ── o desenho ─────────────────────────────────────────────────────────────────────────────────────
const ID = 'gu-g_aaaaaaa1';

test('o cartão aberto no painel: título, status, quando, o objetivo e o resumo, e "Por terminal" fechado e sem desenhar', () => {
  fresh();
  const el = card(group(), recorder(), { compact: false });
  const s = plain(el);
  for (const part of ['ATUALIZAÇÃO', 'Atenção', 'há 4 min · só no botão', 'Atualizar', 'Publicar o login novo', 'O front testa; a api espera você.', '▸ Por terminal (2)']) assert.ok(s.includes(part), part);
  const idsOf = ids(el);
  for (const id of [`${ID}-gear`, `${ID}-run`, `${ID}-toggle`, `${ID}-body-reveal`, `${ID}-terms-reveal`, `${ID}-gear-r-reveal`, `${ID}-err-reveal`]) assert.ok(idsOf.includes(id), id);
  // o que abre e fecha nasce fechado (altura 0, transparente) e anima pelo gpui; o corpo nasce na altura dele
  for (const part of ['terms', 'gear-r', 'err']) assert.deepEqual([byId(el, `${ID}-${part}-reveal`).props.h, byId(el, `${ID}-${part}-reveal`).props.opacity], [0, 0], part);
  assert.equal(byId(el, `${ID}-body-reveal`).props.h, undefined);
  assert.ok(byId(el, `${ID}-body-reveal`).props.motion === undefined);
  // "Por terminal" fechado não desenha as sessões
  assert.ok(!s.includes('rodando os testes') && !s.includes('seu aval'));
  // a engrenagem e o botão se movem só em opacidade e altura (nativo)
  assert.deepEqual(byId(el, `${ID}-run`).props.motion, ['opacity']);
});

test('a coluna estreita (compact): sem título, o quando embaixo; ids próprios', () => {
  fresh();
  const el = card(group(), recorder(), { compact: true });
  const s = plain(el);
  assert.ok(!s.includes('ATUALIZAÇÃO'));
  assert.ok(s.includes('há 4 min · só no botão') && s.includes('Atenção') && s.includes('Atualizar'));
  assert.ok(ids(el).includes('gu-g_aaaaaaa1-c-run'));
  assert.ok(!ids(el).includes('gu-g_aaaaaaa1-run'));
});

test('depois do primeiro layout o corpo e o que abriu aparecem (altura medida e opacidade 1)', async () => {
  fresh();
  const g = group();
  let el = card(g);
  await click(el, `${ID}-toggle`);
  el = card(g);
  assert.deepEqual([byId(el, `${ID}-terms-reveal`).props.h, byId(el, `${ID}-terms-reveal`).props.opacity], [0, 0], 'aberto, esperando medir');
  measure(el, 90);
  el = card(g);
  assert.deepEqual([byId(el, `${ID}-terms-reveal`).props.h, byId(el, `${ID}-terms-reveal`).props.opacity], [90, 1]);
  assert.deepEqual([byId(el, `${ID}-body-reveal`).props.h, byId(el, `${ID}-body-reveal`).props.opacity], [90, 1]);
  // a que continua fechada segue em 0 (a engrenagem)
  assert.deepEqual([byId(el, `${ID}-gear-r-reveal`).props.h, byId(el, `${ID}-gear-r-reveal`).props.opacity], [0, 0]);
});

test('"Atualizar" pede a de agora ao serviço, e o erro que volta fica no cartão por um tempo', async () => {
  fresh();
  const rec = recorder({ 'updates.run': { error: 'a janela de 5 h está em 97%' } });
  const g = group();
  let el = card(g, rec);
  const cx = await click(el, `${ID}-run`);
  assert.deepEqual(rec.calls, [{ op: 'updates.run', payload: { groupId: 'g_aaaaaaa1' } }]);
  el = card(g, rec);
  assert.ok(plain(el).includes('a janela de 5 h está em 97%'));
  measure(el, 16);
  el = card(g, rec);
  assert.deepEqual([byId(el, `${ID}-err-reveal`).props.h, byId(el, `${ID}-err-reveal`).props.opacity], [16, 1]);
  // some sozinho: a altura fecha e a última frase fica até acabar a animação
  assert.equal(timers.at(-1).ms, 4000);
  timers.at(-1).fn();
  el = card(g, rec);
  assert.deepEqual([byId(el, `${ID}-err-reveal`).props.h, byId(el, `${ID}-err-reveal`).props.opacity], [0, 0]);
  assert.ok(plain(el).includes('a janela de 5 h está em 97%'));
  assert.ok(cx.notified >= 1);
});

test('lendo: o botão diz "Lendo…" e fica apagado, sem clique', () => {
  fresh();
  const el = card(group({ working: true }));
  const run = byId(el, `${ID}-run`);
  assert.equal(run.props.opacity, 0.6);
  assert.deepEqual(texts(run), ['Lendo…']);
  assert.equal(run.on.on_click, undefined);
  assert.ok(plain(el).includes('lendo o grupo… · só no botão'));
  // o Maestro desligado: apagado, com o porquê na dica
  const off = byId(card(group({ live: false, why: 'o assistente está desligado' })), `${ID}-run`);
  assert.equal(off.props.opacity, 0.6);
  assert.equal(off.props.tooltip, 'o assistente está desligado');
  assert.equal(off.on.on_click, undefined);
});

test('o clique em "Atualizar" apaga o botão na hora, sem esperar o retrato, e não pede duas vezes', async () => {
  fresh();
  let release;
  const rec = { calls: [], request: (op, payload) => (rec.calls.push({ op, payload }), new Promise((r) => (release = r))) };
  const g = group();
  const el = card(g, rec);
  const n = byId(el, `${ID}-run`);
  const cx = cxFake();
  n.on.on_click({}, cx);
  n.on.on_click({}, cxFake());
  assert.equal(rec.calls.length, 1);
  const busy = card(g, rec);
  assert.equal(byId(busy, `${ID}-run`).props.opacity, 0.6);
  assert.deepEqual(texts(byId(busy, `${ID}-run`)), ['Lendo…']);
  release({ ok: true, pending: true });
  await Promise.all(cx.spawned);
  assert.equal(byId(card(g, rec), `${ID}-run`).props.opacity, 1);
});

test('o erro guardado (a resposta fora do formato) aparece no cartão sem o clique de ninguém', () => {
  fresh();
  const el = card(group({ error: T.err.badFormat }));
  assert.ok(plain(el).includes(T.err.badFormat));
});

test('"Por terminal" abre e mostra cada sessão com Agora, Depois e Trava; fechando, o conteúdo some depois da animação', async () => {
  fresh();
  const g = group();
  let el = card(g);
  await click(el, `${ID}-toggle`);
  el = card(g);
  assert.ok(plain(el).includes('▾ Por terminal (2)'));
  const s = plain(el);
  for (const part of ['site', 'corrigir o login', 'AGORA', 'rodando os testes', 'DEPOIS', 'commit', 'api', 'TRAVA', 'seu aval', '10:26 · Haiku · US$ 0,0123']) assert.ok(s.includes(part), part);
  assert.ok(ids(el).includes(`${ID}-t-a`) && ids(el).includes(`${ID}-t-b`));
  // fechar: ainda desenhado enquanto a altura desce, e um novo desenho agendado para tirá-lo
  const before = timers.length;
  await click(el, `${ID}-toggle`);
  assert.equal(timers.length, before + 1);
  el = card(g);
  assert.ok(plain(el).includes('▸ Por terminal (2)'));
  assert.ok(plain(el).includes('rodando os testes'), 'o conteúdo fica até a animação acabar');
  const later = Date.now;
  Date.now = () => later() + 1000;
  try {
    el = card(g);
  } finally {
    Date.now = later;
  }
  assert.ok(!plain(el).includes('rodando os testes'), 'depois da animação nem se desenha');
});

test('a engrenagem: cada opção pede o ajuste do grupo; a que já vale não faz nada; a escolha aparece na hora; a que falha volta', async () => {
  fresh();
  const rec = recorder();
  const g = group();
  let el = card(g, rec);
  await click(el, `${ID}-gear`);
  el = card(g, rec);
  const s = plain(el);
  for (const part of ['Atualizar sozinho', 'o geral: não', 'Como o geral', 'Sim', 'Só no botão', 'Avisar quando chegar uma nova', 'Não', T.rule.note]) assert.ok(s.includes(part), part);
  measure(el, 120);
  el = card(g, rec);
  assert.deepEqual([byId(el, `${ID}-gear-r-reveal`).props.h, byId(el, `${ID}-gear-r-reveal`).props.opacity], [120, 1]);
  // o que já vale ("Como o geral"): nada, e é o que está marcado
  assert.ok(byId(el, `${ID}-gear-in-mode-inherit`).props.bg);
  assert.equal(byId(el, `${ID}-gear-in-mode-auto`).props.bg, undefined);
  byId(el, `${ID}-gear-in-mode-inherit`).on.on_click({}, cxFake());
  assert.deepEqual(rec.calls, []);
  await click(el, `${ID}-gear-in-mode-auto`);
  await click(el, `${ID}-gear-in-notify-off`);
  assert.deepEqual(rec.calls, [
    { op: 'updates.group', payload: { groupId: 'g_aaaaaaa1', mode: 'auto' } },
    { op: 'updates.group', payload: { groupId: 'g_aaaaaaa1', notify: 'off' } },
  ]);
  // a escolha já aparece marcada, antes de o retrato voltar
  el = card(g, rec);
  assert.ok(byId(el, `${ID}-gear-in-mode-auto`).props.bg);
  assert.equal(byId(el, `${ID}-gear-in-mode-inherit`).props.bg, undefined);
  // o retrato chegou com o valor novo: a escolha guardada se solta
  const rule = groupUpdateRule(config({ updates: { every: 15, notify: false, groups: { g_aaaaaaa1: { mode: 'auto', notify: 'off' } } } }), 'g_aaaaaaa1');
  el = card(group({ rule }), rec);
  assert.ok(byId(el, `${ID}-gear-in-mode-auto`).props.bg);
  // com o pedido que falha, a escolha volta ao que o retrato diz e o erro aparece
  const bad = recorder({ 'updates.group': { error: T.err.mirrorConfig } });
  fresh();
  el = card(g, bad);
  await click(el, `${ID}-gear`);
  el = card(g, bad);
  await click(el, `${ID}-gear-in-mode-manual`);
  el = card(g, bad);
  assert.ok(plain(el).includes(T.err.mirrorConfig));
  assert.equal(byId(el, `${ID}-gear-in-mode-manual`).props.bg, undefined);
  assert.ok(byId(el, `${ID}-gear-in-mode-inherit`).props.bg);
});

test('o espelho: a frase e a regra de lá; sem botão, sem engrenagem, sem "Por terminal"', () => {
  fresh();
  const rule = groupUpdateRule(config({ functions: { updates: { on: true } }, updates: { every: 30, notify: false, groups: {} } }), 'g_aaaaaaa1');
  const el = card(group({ mode: 'mirror', live: false, why: 'espelho', rule, objective: undefined }), recorder(), { compact: false });
  const s = plain(el);
  assert.ok(s.includes(T.mirror) && s.includes('Lá, ela roda sozinha a cada 30 min.'));
  assert.ok(s.includes('ATUALIZAÇÃO'));
  assert.ok(!s.includes('Atualizar') && !s.includes('Por terminal'));
  assert.ok(!ids(el).some((i) => /-run$|-gear$|-toggle$/.test(i)));
  // o parado diz o dele; na coluna estreita (com título no cartão de fora) só a frase
  assert.ok(plain(card(group({ mode: 'parked', live: false }), recorder(), { compact: false })).includes(T.parked));
  const narrow = plain(card(group({ mode: 'parked', live: false }), recorder(), { compact: true }));
  assert.equal(narrow, T.parked);
});

test('o painel: a Atualização fecha a caixa do grupo aberto com alguém no ar; resumido e sem ninguém no ar, não', () => {
  fresh();
  const open = group();
  const compact = { ...group({}, { id: 'g_bbbbbbb2' }), view: 'compact' };
  const empty = { ...group({}, { id: 'g_ccccccc3', members: ['z'] }), roster: [{ sessionId: 'z', name: 'z', online: false, leader: false }] };
  const snap = { sessions: [{ id: 'a', name: 'site', state: 'busy', where: {} }, { id: 'b', name: 'api', state: 'idle', where: {} }], automation: { mode: 'owner', groups: [open, compact, empty] } };
  const el = groupsView(t, { snap, now: NOW, mode: null }, recorder());
  const idsOf = ids(el);
  assert.ok(idsOf.includes('gu-g_aaaaaaa1-run'));
  assert.ok(!idsOf.some((i) => i.startsWith('gu-g_bbbbbbb2') || i.startsWith('gu-g_ccccccc3')));
});

test('os textos: as duas línguas têm as mesmas chaves e as frases do Electron', () => {
  const { pt, en } = byLanguage;
  const shape = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'object' ? shape(v) : typeof v]));
  assert.deepEqual(shape(en), shape(pt));
  assert.deepEqual([pt.title, pt.run, pt.running, pt.working, pt.none, pt.manual], ['Atualização', 'Atualizar', 'Lendo…', 'lendo o grupo…', 'ainda nenhuma', 'só no botão']);
  assert.equal(pt.byTerminal(3), 'Por terminal (3)');
  assert.equal(pt.rule.general(true, 15), 'o geral: sim, a cada 15 min');
  assert.equal(pt.rule.generalNotify(false), 'o geral: não');
  assert.equal(pt.meta('15:04', 'Haiku', '0,0123'), '15:04 · Haiku · US$ 0,0123');
  assert.equal(pt.meta('15:04', null, ''), '15:04');
});
