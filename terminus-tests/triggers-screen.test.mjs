// Terminus: os gatilhos (pacote T1) — a conta da tela (view/triggers-calc.js: a frase de cada combinação e o "já
// bate agora", IGUAIS às do Terminus em Electron; o rascunho e o que ele salva; a lista; as barras; a fila com quem
// cancela; os itens da atenção; o que sai sem pular), os avisos do app (units/notices-core.js: a leva do motor vira
// um aviso, o som e o item da atenção) e o desenho (view/triggers-screen.js, view/trigger-card.js, view/queue.js)
// com o `gpui-kit`, o `gpui-base`, o `herdr` e o `terminus` de mentira — este `child` lança com null/undefined/boolean,
// como o do app (herdr-shell `childId`) —: o teste clica e confere o pedido que cada clique faz, e que no espelho
// os botões de agir não existem. A foto no app e a prova com sessões reais são da prova4 (T4).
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
const state = (o = {}) => { const s = { v: o.value ?? '', h: {}, value() { return s.v; }, set_value(v) { s.v = v; }, on(e, fn) { s.h[e] = fn; return true; }, focus() {}, release() { s.released = true; }, set_auto_grow() {} }; (globalThis.__t1inputs ??= []).push(s); return s; };
export const InputState = { new: state };
export const TextareaState = { new: state };
export const Input = { new: () => el('input') };
export const Textarea = { new: () => el('textarea') };
`;
const HERDR = `
export const run = (...a) => { (globalThis.__t1runs ??= []).push(a); };
export const appHome = () => 'C:/Users/ana/.config/herdr-app';
export const pickFiles = async () => null;
export const notify = () => '';
export const playSound = () => null;
export const theme = () => ({});
export const settings = () => ({});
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

const C = await import('../defaults/mods/terminus/view/triggers-calc.js');
const { T, byLanguage } = await import('../defaults/mods/terminus/texts/triggers.js');
const { triggersScreen, resetTriggersScreen } = await import('../defaults/mods/terminus/view/triggers-screen.js');
const { triggerCard } = await import('../defaults/mods/terminus/view/trigger-card.js');
const { queueView } = await import('../defaults/mods/terminus/view/queue.js');
const { watchChip } = await import('../defaults/mods/terminus/view/trigger-watch.js');
const N = await import('../defaults/mods/terminus/units/notices-core.js');
const { createAutomation } = await import('../defaults/mods/terminus/lib/automation-engine.js');
const { setAutomationsIo } = await import('../defaults/mods/terminus/lib/automation-store.js');
const { describeTrigger, normalizeTrigger } = await import('../defaults/mods/terminus/lib/automation.js');
const { fixture, NOW } = await import('./fixtures/triggers-fixture.mjs');

// ── O que o Terminus em Electron diz para cada rascunho do fixture (gerado do automation.mjs dele, c2601d8) ──
const ELECTRON = [
  ['Quando o contexto da sessão chegar a 80% em qualquer sessão, rodar /compact — automático.', ['berger02', 'notas', 'codex-a']],
  ['Quando o contexto da sessão chegar a 80% em qualquer sessão, rodar /compact — pedindo confirmação.', ['berger02', 'notas', 'codex-a']],
  ['Quando o contexto da sessão chegar a 85% em as sessões do grupo “Pagamentos”, mandar “Salve o que aprendeu no MEMORIA.md” — automático.', ['berger02']],
  ['Quando o contexto da sessão chegar a 80% em qualquer sessão (exceto notas), só avisar.', ['berger02', 'codex-a']],
  ['Quando o contexto da sessão chegar a 40% em qualquer sessão, trocar o esforço para high, sem subir o esforço de quem já está abaixo — automático.', ['frzpayv3', 'codex-a']],
  ['Quando o contexto da sessão chegar a 40% em qualquer sessão, trocar o esforço para high — pedindo confirmação.', ['berger02', 'frzpayv3', 'notas', 'codex-a']],
  ['Quando o uso da sessão de 5h chegar a 90%, trocar o modelo para Sonnet — pedindo confirmação.', ['berger02', 'frzpayv3', 'notas', 'codex-a']],
  ['Quando o uso da sessão de 5h chegar a 90%, trocar o modelo para Opus com esforço max — automático.', ['berger02', 'frzpayv3', 'notas', 'codex-a']],
  ['Quando o uso da sessão de 5h chegar a 90%, só avisar.', ['a conta']],
  ['Quando o uso da semana chegar a 80% em a sessão “frzpayv3”, trocar o modo para plano — automático.', []],
  ['Quando a projeção da semana no reset chegar a 100%, só avisar.', []],
  ['Quando a projeção da sessão de 5h no reset chegar a 100%, trocar o modelo para Haiku — pedindo confirmação.', ['berger02', 'frzpayv3', 'notas', 'codex-a']],
  ['Quando o limite Fable 7d chegar a 80%, só avisar.', ['a conta']],
  ['Quando o limite Fable 7d chegar a 80%, trocar o modelo para Sonnet com esforço high — automático.', ['berger02', 'frzpayv3', 'notas', 'codex-a']],
  ['Quando o custo da sessão chegar a $20.00 em qualquer sessão, só avisar.', ['berger02']],
  ['Quando o custo da sessão chegar a $2.50 em a sessão “berger02”, rodar /clear — automático.', ['berger02']],
  ['Quando o tempo esperando você chegar a 10 min em qualquer sessão, só avisar.', ['frzpayv3']],
  ['Quando o tempo esperando você chegar a 10 min em a sessão @sumiu, mandar “continue” — pedindo confirmação.', []],
  ['Complete o limiar para ver a frase do gatilho.', []],
  ['Complete o limiar para ver a frase do gatilho.', []],
];

const draftOf = (partial) => ({ ...C.blankDraft(), ...partial });

// ── A conta ────────────────────────────────────────────────────────────────────────────────────────
test('a frase de cada combinação é a do Electron (com o "— automático." / "— pedindo confirmação." / ".")', () => {
  const { snap, groups, drafts } = fixture();
  assert.equal(drafts.length, ELECTRON.length);
  drafts.forEach((partial, i) => {
    const s = C.draftSentence(draftOf(partial), snap, groups, byLanguage.pt);
    assert.equal(s.text, ELECTRON[i][0], `rascunho ${i}`);
    assert.equal(s.valid, !ELECTRON[i][0].startsWith('Complete'), `rascunho ${i}`);
  });
});

test('"Já bate agora em X": as mesmas sessões do Electron, e a frase com "a conta" e o que acontece', () => {
  const { snap, groups, drafts } = fixture();
  drafts.forEach((partial, i) => {
    assert.deepEqual(C.hitsNow(C.toPayload(draftOf(partial)), snap, groups, NOW), ELECTRON[i][1], `rascunho ${i}`);
  });
  const P = byLanguage.pt;
  assert.equal(C.hitsLine(draftOf(drafts[0]), snap, groups, NOW, P), 'Já bate agora em berger02, notas, codex-a: a ação roda assim que você salvar.');
  assert.equal(C.hitsLine(draftOf(drafts[1]), snap, groups, NOW, P), 'Já bate agora em berger02, notas, codex-a: o aviso aparece assim que você salvar.');
  assert.equal(C.hitsLine(draftOf(drafts[8]), snap, groups, NOW, P), 'Já bate agora em a conta: o aviso sai assim que você salvar.');
  assert.equal(C.hitsLine(draftOf(drafts[9]), snap, groups, NOW, P), null);
  assert.match(C.hitsLine(draftOf(drafts[8]), snap, groups, NOW, byLanguage.en), /^Already hits now in the account: the notice goes out/);
});

test('o rascunho: exemplo, editar e duplicar voltam ao mesmo gatilho que o motor guarda', () => {
  const { snap, groups } = fixture();
  for (const ex of C.EXAMPLES) {
    const p = C.toPayload(C.exampleDraft(ex));
    const t = normalizeTrigger(p, NOW);
    const back = C.toPayload(C.fromTrigger(t));
    assert.deepEqual({ ...back, createdAt: undefined }, { ...p, id: t.id, createdAt: undefined, except: [] }, ex.id);
    assert.ok(byLanguage.pt.examples[ex.id] && byLanguage.en.examples[ex.id]);
  }
  const t = normalizeTrigger({ metric: 'ctx', threshold: 70, scope: { kind: 'group', groupId: 'g1' }, action: { kind: 'effort', effort: 'medium', onlyLower: true }, auto: true, except: ['s2'] }, NOW);
  const d = C.fromTrigger(t);
  assert.equal(d.actionKind, 'effort');
  assert.equal(d.onlyLower, true);
  assert.deepEqual(d.except, ['s2']);
  const dup = C.duplicateDraft(t);
  assert.equal(dup.id, undefined);
  assert.equal(dup.createdAt, undefined);
  // "Só avisar" nunca é automático; a vírgula vale no limiar; o "outro limite" leva a janela
  assert.equal(C.toPayload(draftOf({ actionKind: 'notify', auto: true })).auto, false);
  assert.equal(C.toPayload(draftOf({ metric: 'cost', threshold: '2,5' })).threshold, 2.5);
  assert.equal(C.toPayload(draftOf({ metric: 'ctx', windowId: 'x' })).windowId, undefined);
  assert.equal(C.withMetric(C.blankDraft(), 'limit', snap.limits.windows).windowId, 'fable_7d');
  assert.equal(C.withMetric(C.blankDraft(), 'waiting', snap.limits.windows).threshold, '10');
  // trocar de modelo tira o esforço que o modelo novo não tem
  assert.equal(C.withModel(draftOf({ model: 'opus', modelEffort: 'max' }), 'haiku').modelEffort, '');
  assert.equal(C.withModel(draftOf({ model: 'opus', modelEffort: 'max' }), 'sonnet').modelEffort, 'max');
  // a frase do rascunho é a do motor
  assert.equal(C.draftSentence(d, snap, groups, byLanguage.pt).text, `${describeTrigger(C.toPayload(d), { groups, sessions: snap.sessions, windows: snap.limits.windows })} — automático.`);
});

test('as opções de "Quando" e de "Em quais sessões", e o "Exceto"', () => {
  const { snap, groups } = fixture();
  assert.deepEqual(C.metricOptions(snap.limits.windows, byLanguage.pt).map((o) => o.value), ['ctx', 'five', 'week', 'pace_five', 'pace_week', 'cost', 'waiting', 'limit']);
  assert.ok(!C.metricOptions(snap.limits.windows.slice(0, 2)).some((o) => o.value === 'limit'), 'sem janela extra, sem "Outro limite"');
  const opts = C.scopeOptions(draftOf({ scope: { kind: 'session', peer: 'sumiu' } }), snap.sessions, groups, byLanguage.pt);
  assert.deepEqual(opts.map((o) => o.value), ['all', 'g:g1', 's:berger02', 's:frzpayv3', 's:sumiu']);
  assert.equal(opts.at(-1).label, '@sumiu (fora do ar)');
  assert.deepEqual(C.scopeFromKey('g:g1'), { kind: 'group', groupId: 'g1' });
  assert.deepEqual(C.scopeFromKey('s:berger02'), { kind: 'session', peer: 'berger02' });
  assert.equal(C.scopeKey({ kind: 'session', peer: 'x' }), 's:x');
  // o Exceto: as do alcance (sem o Codex), só com duas ou mais
  assert.deepEqual(C.exceptCandidates(draftOf({}), snap.sessions, groups).map((s) => s.id), ['s1', 's2', 's3']);
  assert.deepEqual(C.exceptCandidates(draftOf({ scope: { kind: 'session', peer: 'berger02' } }), snap.sessions, groups), []);
  assert.deepEqual(C.toggleExcept(C.toggleExcept(draftOf({}), 's2'), 's2').except, []);
  assert.equal(C.unitOf('cost', byLanguage.pt), 'dólares');
  assert.equal(C.unitOf('waiting', byLanguage.en), 'minutes');
});

test('a lista: ligados em cima, desligados recolhíveis (abertos até 4, ou na busca), a busca sem acento', () => {
  const mk = (id, enabled, text, action = { kind: 'notify' }) => ({ id, enabled, text, action, metric: 'ctx', threshold: 80, live: [] });
  const triggers = [mk('a', true, 'Quando o contexto chegar a 80%'), mk('b', false, 'Quando a sessão esperar'), mk('c', true, 'Quando o custo…', { kind: 'command', command: '/compact' })];
  const notices = [{ id: 'n1', triggerId: 'a' }, { id: 'n2', triggerId: 'a' }];
  let m = C.listModel(triggers, notices, {}, byLanguage.pt);
  assert.deepEqual(m.order.map((t) => t.id), ['a', 'c', 'b']);
  assert.equal(m.showOff, true);
  assert.equal(m.waiting, 2);
  assert.equal(m.waitingBy.get('a'), 2);
  assert.equal(m.search, false);
  m = C.listModel(triggers, notices, { offOpen: false });
  assert.deepEqual(m.order.map((t) => t.id), ['a', 'c']);
  m = C.listModel(triggers, [], { query: 'SESSAO', offOpen: false });
  assert.deepEqual(m.order.map((t) => t.id), ['b'], 'a busca ignora acento e caixa, e abre os desligados');
  m = C.listModel(triggers, [], { query: 'roda /compact' });
  assert.deepEqual(m.found.map((t) => t.id), ['c'], 'a busca olha também o que ele faz');
  assert.equal(C.listModel(Array.from({ length: 6 }, (_, i) => mk(`t${i}`, true, 'x'))).search, true);
  assert.equal(C.listModel([], []).empty, true);
  assert.equal(C.listModel(triggers, [], { query: 'nada disso' }).noMatch, true);
  const off5 = C.listModel(Array.from({ length: 5 }, (_, i) => mk(`o${i}`, false, 'x')));
  assert.equal(off5.showOff, false, 'mais de 4 desligados: recolhidos');
  assert.equal(C.stepSelection(m.order, null, 1), 'c');
  const order = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(C.stepSelection(order, 'a', 1), 'b');
  assert.equal(C.stepSelection(order, 'c', 1), 'c');
  assert.equal(C.stepSelection(order, 'a', -1), 'a');
  assert.equal(C.currentOf(order, 'zz').id, 'a');
  assert.deepEqual(C.condOf({ metric: 'cost', threshold: 20 }, byLanguage.pt), { label: 'Custo ≥', value: '$20.00' });
  assert.equal(C.actionShort({ kind: 'model', model: 'sonnet', effort: 'high' }, byLanguage.pt), 'troca para Sonnet · high');
  assert.equal(C.actionShort({ kind: 'mode', mode: 'plan' }, byLanguage.pt), 'modo plano');
  assert.equal(C.howOf({ action: { kind: 'command' }, auto: false }), 'ask');
});

test('"Agora": uma barra por sessão até o limiar (a marca), a mais cheia primeiro, e quanto falta', () => {
  const tr = { metric: 'ctx', threshold: 80, live: [{ sessionId: 'a', name: 'A', value: 40, over: false }, { sessionId: 'b', name: 'B', value: 120, over: true }] };
  const [b, a] = C.liveBars(tr);
  assert.equal(b.sessionId, 'b');
  assert.equal(b.fill, 1);
  assert.equal(Math.round(b.mark * 1000) / 1000, Math.round((80 / 120) * 1000) / 1000);
  assert.equal(b.left, null);
  assert.equal(a.fill, 40 / 100);
  assert.equal(a.mark, 80 / 100);
  assert.equal(a.left, '40%');
  assert.equal(C.overCount(tr), 1);
  const acct = C.liveBars({ metric: 'five', threshold: 90, live: [{ sessionId: null, name: null, value: 92, over: true }] })[0];
  assert.equal(acct.name, null, 'a barra da conta não tem nome (a tela escreve "a conta")');
});

test('a fila: o dono cancela tudo; no espelho só as deste Terminus; parado, nada', () => {
  const sessions = [{ id: 's1', name: 'berger02' }];
  const jobs = [{ id: 'j1', sessionId: 's1', label: 'rodar /compact', reason: 'espera a sessão parar' }, { id: 'j2', sessionId: 'sx', label: 'x', electron: true }, { id: 'j3', sessionId: 's1', label: 'y', mine: true }];
  const owner = C.queueRows({ mode: 'owner', jobs }, sessions, {}, byLanguage.pt);
  assert.deepEqual(owner.map((r) => r.cancellable), [true, true, true]);
  assert.equal(owner[1].name, 'sessão fechada');
  const mirror = C.queueRows({ mode: 'mirror', jobs }, sessions);
  assert.deepEqual(mirror.map((r) => [r.cancellable, r.electron]), [[false, false], [false, true], [true, false]]);
  assert.deepEqual(C.queueRows({ mode: 'parked', jobs }, sessions).map((r) => r.cancellable), [false, false, false]);
  assert.deepEqual(C.queueRows({ mode: 'owner', jobs }, sessions, { sessionIds: ['s1'] }).map((r) => r.id), ['j1', 'j3']);
});

test('a atenção: os gatilhos a confirmar, com a pergunta; no espelho e no parado, só para ler e com o porquê', () => {
  const notices = [{ id: 'n1', triggerId: 't1', at: 5, title: 'Contexto chegou a 82%', text: 'Quando…', action: 'rodar /compact', sessions: [{ id: 's1', name: 'berger02', value: '82%', online: true }] },
    { id: 'n2', triggerId: 't2', at: 6, title: 'Sessão 5h chegou a 91%', text: '…', action: 'trocar o modelo para Sonnet', sessions: [{ id: 's1', name: 'a', value: '1', online: true }, { id: 's2', name: 'b', value: '2', online: false }] }];
  const own = C.attentionItems({ mode: 'owner', editable: true, notices }, byLanguage.pt);
  assert.deepEqual(own.map((x) => [x.kind, x.id, x.readOnly, x.why]), [['trigger', 'n1', false, null], ['trigger', 'n2', false, null]]);
  assert.equal(own[0].question, 'Rodar /compact em berger02?');
  assert.equal(own[1].question, 'Trocar o modelo para Sonnet nas 2 sessões?');
  assert.equal(own[0].sessionId, 's1');
  const mir = C.attentionItems({ mode: 'mirror', editable: false, notices }, byLanguage.pt);
  assert.ok(mir.every((x) => x.readOnly && x.why === byLanguage.pt.card.mirrorWhy));
  assert.equal(C.attentionItems({ mode: 'parked', editable: false, notices }, byLanguage.pt)[0].why, byLanguage.pt.parked);
  assert.deepEqual(C.attentionItems(null), []);
  assert.deepEqual(C.triggerCounts({ triggers: [{ enabled: true }, { enabled: false }], notices }), { enabled: 1, total: 2, waiting: 2 });
});

test('o que sai da lista continua nela, fechando, no lugar onde estava, e depois sai', () => {
  const store = {};
  const k = (x) => x.id;
  let out = C.withGhosts(store, [{ id: 'a' }, { id: 'b' }, { id: 'c' }], k, 0, 260);
  assert.deepEqual(out.map((o) => [o.item.id, o.gone]), [['a', false], ['b', false], ['c', false]]);
  out = C.withGhosts(store, [{ id: 'a' }, { id: 'c' }], k, 100, 260);
  assert.deepEqual(out.map((o) => [o.item.id, o.gone]), [['a', false], ['b', true], ['c', false]]);
  out = C.withGhosts(store, [{ id: 'a' }, { id: 'c' }, { id: 'd' }], k, 200, 260);
  assert.deepEqual(out.map((o) => [o.item.id, o.gone]), [['a', false], ['b', true], ['c', false], ['d', false]]);
  out = C.withGhosts(store, [{ id: 'a' }, { id: 'c' }, { id: 'd' }], k, 400, 260);
  assert.deepEqual(out.map((o) => o.item.id), ['a', 'c', 'd'], 'passou o tempo: saiu de vez');
  out = C.withGhosts(store, [], k, 500, 260);
  assert.deepEqual(out.map((o) => [o.item.id, o.gone]), [['a', true], ['c', true], ['d', true]]);
  assert.deepEqual(C.withGhosts(store, [], k, 900, 260), []);
});

test('a linha da sessão: o valor que o gatilho olha, o que espera você antes', () => {
  const automation = {
    triggers: [
      { id: 't1', enabled: true, metric: 'ctx', text: 'Quando o contexto…', live: [{ sessionId: 's1', value: 86, over: true }] },
      { id: 't2', enabled: true, metric: 'cost', text: 'Quando o custo…', live: [{ sessionId: 's1', value: 31.5, over: true }] },
      { id: 't3', enabled: false, metric: 'ctx', text: 'x', live: [{ sessionId: 's1', value: 99, over: true }] },
    ],
    notices: [{ id: 'n', triggerId: 't2', sessions: [{ id: 's1' }] }],
  };
  const w = C.sessionWatch(automation, 's1', byLanguage.pt);
  assert.deepEqual([w.triggerId, w.label, w.waiting, w.more], ['t2', 'Custo $31.50', true, 1]);
  assert.equal(w.tip, 'Quando o custo… — clique para abrir o gatilho');
  assert.equal(C.sessionWatch(automation, 's9'), null);
});

// ── Os avisos do app (units/notices-core.js) ──────────────────────────────────────────────────────
test('uma leva do motor vira UM aviso do app (o primeiro, com os outros contados), o som e o clique no terminal', () => {
  const snap = { sessions: [{ id: 's1', name: 'berger02', where: { terminal: 't7' } }] };
  const r = N.toastOf([
    { kind: 'auto', level: 'ok', sessionId: 's1', title: 'Feito em berger02', body: 'rodar /compact', at: 1 },
    { kind: 'auto', level: 'error', sessionId: 's2', title: 'Não consegui em x', body: 'y', at: 1 },
  ], snap, { id: 'auto-1', at: 10 }, byLanguage.pt);
  assert.deepEqual(r.toast, { title: 'Feito em berger02', body: 'rodar /compact · e mais 1 aviso de gatilho', level: 'success', action: { name: 'pane.focus', args: { terminal: 't7' } } });
  assert.equal(r.sound, 'blocked', 'uma falha na leva: o som de "precisa de você"');
  assert.deepEqual([r.item.kind, r.item.id, r.item.level, r.item.terminal, r.item.count], ['notice', 'auto-1', 'ok', 't7', 2]);
  const ask = N.toastOf([{ level: 'ask', title: 'Contexto chegou a 82% em berger02', body: 'rodar /compact? Confirme no aviso.' }], snap);
  assert.equal(ask.toast.level, 'warning');
  assert.equal(ask.toast.action, undefined, 'sem sessão, o clique não vai a lugar nenhum');
  assert.equal(N.toastOf([{ level: 'info', title: 'x' }]).sound, 'done');
  assert.equal(N.toastOf([]), null);
});

function fakeSvc() {
  const listeners = new Map();
  const ops = new Map();
  const attended = new Map();
  return {
    snap: null,
    on(name, fn) {
      (listeners.get(name) ?? listeners.set(name, []).get(name)).push(fn);
    },
    emit(name, data) {
      for (const fn of listeners.get(name) ?? []) fn(data);
    },
    handle(name, fn) {
      ops.set(name, fn);
    },
    op: (name, p) => ops.get(name)(p),
    attend(source, items) {
      attended.set(source, items);
    },
    attended,
    log() {},
  };
}

test('a parte: o aviso e o som uma vez por leva, a atenção com os gatilhos e os passageiros, o "Só avisar" marcado', () => {
  const svc = fakeSvc();
  let now = 1000;
  const shown = [];
  const sounds = [];
  N.createNotices(svc, { notify: (n) => shown.push(n), playSound: (s) => sounds.push(s), now: () => now });
  svc.snap = { sessions: [], automation: { mode: 'owner', editable: true, triggers: [{ enabled: true }], notices: [{ id: 'n1', triggerId: 't1', at: 5, title: 'x', text: 'y', action: 'rodar /compact', sessions: [] }] } };
  svc.emit('snapshot', svc.snap);
  assert.deepEqual(svc.attended.get('triggers').map((x) => [x.kind, x.id]), [['trigger', 'n1']]);
  svc.emit('automation.notify', { title: 'Semana chegou a 80%', body: '…' });
  svc.emit('automation.events', [{ kind: 'auto', level: 'info', title: 'Semana chegou a 80%', body: 'Quando…', at: now }]);
  assert.equal(shown.length, 1);
  assert.deepEqual(sounds, ['done']);
  const items = svc.attended.get('automation-notices');
  assert.equal(items.length, 1);
  assert.equal(items[0].system, true, 'o "Só avisar": o notch pode dar a notificação do sistema (D8)');
  svc.emit('automation.events', [{ kind: 'auto', level: 'ok', title: 'Feito em a', body: 'b', at: now }]);
  assert.equal(svc.attended.get('automation-notices')[1].system, false);
  assert.deepEqual(svc.op('triggers.counts'), { enabled: 1, total: 1, waiting: 1 });
  assert.deepEqual(svc.triggerCounts(), { enabled: 1, total: 1, waiting: 1 });
  // fechar um; e o tempo leva os outros
  svc.op('toast.dismiss', { id: items[0].id });
  assert.equal(svc.attended.get('automation-notices').length, 1);
  now += N.NOTICE_KEEP_MS + 1;
  svc.emit('snapshot', svc.snap);
  assert.deepEqual(svc.attended.get('automation-notices'), []);
  // no máximo NOTICE_MAX
  for (let i = 0; i < N.NOTICE_MAX + 3; i++) svc.emit('automation.events', [{ level: 'info', title: `e${i}` }]);
  assert.equal(svc.toasts().length, N.NOTICE_MAX);
  assert.equal(svc.toasts().at(-1).title, `e${N.NOTICE_MAX + 2}`);
  svc.op('toast.dismiss', { all: true });
  assert.deepEqual(svc.toasts(), []);
});

// ── O desenho ──────────────────────────────────────────────────────────────────────────────────────
const node = (x) => x?.__node ?? null;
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
/** Um cx de mentira: o timer roda na hora, as tarefas ficam para esperar. */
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
    timer: { after: (_ms, fn) => fn(cx), every() {} },
    settle: () => Promise.all(tasks.splice(0)),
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
/** As medidas chegam (on_size_change): o que abre ganha a altura. */
function measure(root, height = 40) {
  const cx = fakeCx();
  walk(root, (n) => n.on.on_size_change?.({ width: 600, height }, cx));
}

const THEME = new Proxy({}, { get: (_t, k) => (k === 'accent_foreground' ? '#111111' : '#808080') });

/** O retrato com o motor de verdade (lib/automation-engine.js, o do Electron): gatilhos, um aviso e a fila. */
function engineSnap(mode = 'owner') {
  const files = new Map();
  setAutomationsIo({ readSync: (f) => files.get(f) ?? null, write: (f, text) => files.set(f, text) });
  const e = createAutomation({ file: 'mem/automations.json', log() {}, run: async () => ({ ok: true }), emit() {}, notify() {}, changed() {}, personas: () => [] });
  const { snap: base } = fixture();
  const snap = { ...base, sessions: base.sessions.map((s) => ({ ...s })), automation: null };
  const { id: t1 } = e.apply('trigger.save', { metric: 'ctx', threshold: 80, scope: { kind: 'all' }, action: { kind: 'command', command: '/compact' }, auto: false }, snap, NOW);
  e.apply('trigger.save', { metric: 'five', threshold: 90, scope: { kind: 'all' }, action: { kind: 'notify' }, enabled: false }, snap, NOW);
  e.data.notices.push({ id: 'n_1', triggerId: t1, hits: [{ sessionId: 's1', value: 86 }, { sessionId: 's3', value: 91 }], at: NOW - 60_000 });
  e.data.jobs.push({ id: 'j_1', createdAt: NOW, tries: 0, nextAt: NOW, reason: 'espera a sessão parar', lastSeen: NOW, sessionId: 's1', action: { kind: 'command', command: '/compact' }, source: { kind: 'trigger', triggerId: t1 } });
  const v = e.view(snap, NOW);
  if (mode !== 'owner') v.jobs = v.jobs.map((j) => ({ ...j, electron: true }));
  snap.automation = { ...v, mode, editable: mode === 'owner', readOnly: mode === 'owner' ? null : 'quem manda agora é o Terminus (Electron)' };
  return { snap, t1 };
}

test('a tela no dono: a lista, o escolhido, Rodar agora e Dispensar, o liga-desliga, a fila com cancelar', async () => {
  resetTriggersScreen();
  const { snap, t1 } = engineSnap('owner');
  const calls = [];
  const actions = { request: async (op, payload) => (calls.push([op, payload]), { ok: true }), openManager() {} };
  const draw = () => triggersScreen(THEME, { snap, now: NOW }, actions, { width: 1100 });
  let root = draw();
  measure(root);
  root = draw();
  const all = texts(root);
  assert.match(all, /1 gatilho espera/);
  assert.match(all, /Contexto ≥/);
  assert.match(all, /Esperando você/);
  assert.match(all, /berger02 \(86%\), notas \(91%\)/);
  assert.match(all, /Na fila/);
  assert.ok(find(root, `ts-item-${t1}`), 'a linha do gatilho');
  await click(root, `ts-notice-n_1-run`);
  assert.deepEqual(calls.at(-1), ['notice.run', { id: 'n_1' }]);
  root = draw();
  measure(root);
  await click(root, `ts-item-${t1}-tg`);
  assert.deepEqual(calls.at(-1), ['trigger.toggle', { id: t1, enabled: false }]);
  await click(root, 'ts-queue-j_1-cancel');
  assert.deepEqual(calls.at(-1), ['job.cancel', { id: 'j_1' }]);
  await click(root, 'ts-delete');
  root = draw();
  await click(root, 'ts-delete-yes');
  assert.deepEqual(calls.at(-1), ['trigger.delete', { id: t1 }]);
});

test('o editor em passos: o exemplo preenche, o "Já bate agora" aparece, e Criar manda o gatilho ao motor', async () => {
  resetTriggersScreen();
  const { snap } = engineSnap('owner');
  const calls = [];
  const actions = { request: async (op, payload) => (calls.push([op, payload]), { ok: true, id: 't_novo123' }), openManager() {} };
  const draw = () => triggersScreen(THEME, { snap, now: NOW }, actions, { width: 1100 });
  let root = draw();
  await click(root, 'ts-new');
  root = draw();
  measure(root);
  root = draw();
  let all = texts(root);
  assert.match(all, /Quando \| .*Em quais sessões \| .*Fazer \| .*Como/);
  assert.match(all, /Quando o contexto da sessão chegar a 80% em qualquer sessão, rodar \/compact — automático\./);
  assert.match(all, /Já bate agora em berger02, notas, codex-a: a ação roda assim que você salvar\./);
  // a mensagem: a caixa com os anexos (o molde da T3)
  await click(root, 'ts-action-text');
  root = draw();
  assert.ok(find(root, 'ts-text-att-clip'), 'o clipe dos anexos ao lado da mensagem');
  assert.ok(find(root, 'ts-text-att-attach'), 'a fileira dos anexos embaixo');
  const box = globalThis.__t1inputs.at(-1); // a caixa da mensagem (a última que nasceu no editor)
  box.v = 'Salve o que aprendeu';
  box.h.change({}, fakeCx());
  // só avisar: o passo "Como" fecha
  await click(root, 'ts-action-notify');
  root = draw();
  assert.equal(find(root, 'ts-step-how-reveal').props.h, 0, 'o passo "Como" fecha pela altura');
  await click(root, 'ts-action-text');
  root = draw();
  await click(root, 'ts-how-ask');
  root = draw();
  all = texts(root);
  assert.match(all, /mandar “Salve o que aprendeu” — pedindo confirmação\./);
  await click(root, 'ts-save');
  const [op, payload] = calls.at(-1);
  assert.equal(op, 'trigger.save');
  assert.deepEqual([payload.metric, payload.threshold, payload.action, payload.auto], ['ctx', 80, { kind: 'text', text: 'Salve o que aprendeu' }, false]);
  root = draw();
  assert.ok(!find(root, 'ts-save'), 'salvou: o editor fecha');
});

test('no espelho: só para ler — sem Novo, Editar, liga-desliga, Rodar agora; o banner diz por quê; a fila do Electron diz de quem é', () => {
  resetTriggersScreen();
  const { snap, t1 } = engineSnap('mirror');
  const root = triggersScreen(THEME, { snap, now: NOW }, { request: async () => ({ ok: true }) }, { width: 1100 });
  const all = texts(root);
  assert.match(all, new RegExp(byLanguage.pt.mirror.slice(0, 40).replace(/[()]/g, '.')));
  for (const id of ['ts-new', 'ts-edit', 'ts-duplicate', 'ts-delete', 'ts-notice-n_1-run', 'ts-notice-n_1-dismiss', 'ts-queue-j_1-cancel']) assert.equal(find(root, id), null, id);
  assert.equal(find(root, `ts-item-${t1}-tg`).on.on_click, undefined, 'o liga-desliga não clica');
  assert.ok(find(root, 'ts-queue-j_1-whose'), 'a ação da fila do Electron diz de quem é');
  assert.match(all, /só para ler/);
});

test('o cartão do gatilho: a pergunta, as sessões, Rodar agora / Ignorar; no espelho, só a frase de quem decide', async () => {
  const { snap } = engineSnap('owner');
  const calls = [];
  const actions = { request: async (op, p) => (calls.push([op, p]), { ok: true }), openManager: (tab) => calls.push(['open', tab]) };
  const draw = (s = snap, now = NOW) => triggerCard(THEME, { snap: s, now }, actions, { id: 'tc' });
  let el = draw();
  measure(el);
  el = draw();
  const all = texts(el);
  assert.match(all, /Contexto chegou a 86%/);
  assert.match(all, /Rodar \/compact nas 2 sessões\?/);
  assert.match(all, /berger02 \| 86%/);
  await click(el, 'tc-n_1-run');
  assert.deepEqual(calls.at(-1), ['notice.run', { id: 'n_1' }]);
  // rodou: sai na hora (fecha a altura), e depois o cartão some
  el = draw();
  assert.equal(find(el, 'tc-box-reveal').props.h, 0);
  const gone = { ...snap, automation: { ...snap.automation, notices: [] } };
  assert.ok(draw(gone, NOW + 10), 'fechando, ainda desenhado');
  assert.equal(draw(gone, NOW + 10_000), null, 'depois, nada');
  // o espelho
  const { snap: m } = engineSnap('mirror');
  el = triggerCard(THEME, { snap: m, now: NOW }, actions, { id: 'tm' });
  assert.equal(find(el, 'tm-n_1-run'), null);
  assert.equal(find(el, 'tm-n_1-x'), null);
  assert.match(texts(el), new RegExp(byLanguage.pt.card.mirrorWhy.slice(0, 20).replace(/[()]/g, '.')));
  await click(el, 'tm-n_1-open');
  assert.deepEqual(calls.at(-1), ['open', 'triggers']);
});

test('a fila sozinha (o painel, a caixa do grupo): null vazia; a linha que sai fecha a altura', async () => {
  const { snap } = engineSnap('owner');
  const actions = { request: async () => ({ ok: true }) };
  let el = queueView(THEME, { snap, now: NOW }, actions, { id: 'q' });
  measure(el);
  el = queueView(THEME, { snap, now: NOW }, actions, { id: 'q' });
  assert.match(texts(el), /rodar \/compact → \| berger02/);
  const empty = { ...snap, automation: { ...snap.automation, jobs: [] } };
  el = queueView(THEME, { snap: empty, now: NOW + 1 }, actions, { id: 'q' });
  assert.ok(el, 'a que saiu ainda fecha');
  assert.equal(find(el, 'q-j_1-reveal').props.h, 0);
  assert.equal(queueView(THEME, { snap: empty, now: NOW + 5000 }, actions, { id: 'q' }), null);
  assert.equal(queueView(THEME, { snap: { sessions: [] } }, actions, { id: 'q2' }), null);
});

test('a linha da sessão ganha o valor que o gatilho olha, e o clique vai ao gatilho', () => {
  const { snap } = engineSnap('owner');
  const s = snap.sessions[0];
  const chip = watchChip(THEME, s, snap);
  assert.ok(chip);
  assert.match(texts(chip), /Contexto 86%/);
  assert.equal(watchChip(THEME, { id: 'zz' }, snap), null);
});

test('os textos: pt e en têm as mesmas chaves', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`])).sort();
  assert.deepEqual(keys(byLanguage.en), keys(byLanguage.pt));
  assert.equal(T, byLanguage.pt);
});
