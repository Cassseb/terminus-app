// Terminus: as telas do pacote G5 desenhadas no Node — view/leader-requests.js (os pedidos do líder e o "Levar ao
// líder"), view/member-form.js (o membro novo) e o cartão (view/card.js) de um membro de grupo. O `gpui-kit`, o
// `gpui-base` e o `herdr` são de mentira (um gancho de carga do Node troca os módulos do app por estes): cada
// elemento guarda os filhos, o id e o on_click, e o teste lê os textos e clica. Confere o que aparece, o que cada
// clique pede ao serviço, e que no espelho não há botão. A foto no app é do G8.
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
      if (['id', 'tooltip', 'h', 'opacity', 'left'].includes(prop)) return (v) => { node.props[prop] = v; return proxy; };
      if (prop === 'transition') return (p) => { (node.props.motion = node.props.motion || []).push(p); return proxy; };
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
export const image = () => el('image');
export const InputState = { new: () => ({ value: () => '', release() {} }) };
export const Input = { new: () => el('input') };
export const TextView = { markdown: (_id, text) => el('md').child(String(text)) };
`;
const HERDR = `
const h = () => globalThis.__g5herdr ?? {};
export const pickFolder = (...a) => h().pickFolder(...a);
export const settings = () => ({});
export const theme = () => ({});
export const appHome = () => 'C:\\Users\\ana\\.config\\herdr-app';
export const pickFiles = () => Promise.resolve(null);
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

const { leaderRequests, toLeaderLine } = await import('../defaults/mods/terminus/view/leader-requests.js');
const { memberForm } = await import('../defaults/mods/terminus/view/member-form.js');
const { pendingCard } = await import('../defaults/mods/terminus/view/card.js');
const { T } = await import('../defaults/mods/terminus/texts/members.js');
const { PERSONAS } = await import('../defaults/mods/terminus/lib/personas.js');

const t = new Proxy({}, { get: (_o, k) => (typeof k === 'string' ? '#808080' : undefined) });
const node = (el) => el?.__node ?? null;
/** Os textos de um elemento, na ordem. */
function texts(el, out = []) {
  if (typeof el === 'string') out.push(el);
  else if (node(el)) for (const k of node(el).kids) texts(k, out);
  return out;
}
/** O elemento de um id. */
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
/** Clica e espera o pedido que o clique começou. */
async function click(el, id) {
  const n = byId(el, id);
  assert.ok(n, `não achei #${id}`);
  assert.equal(typeof n.on.on_click, 'function', `#${id} não tem clique`);
  const spawned = [];
  const cx = { notify() {}, spawn: (fn) => spawned.push(fn(cx)) };
  n.on.on_click({}, cx);
  await Promise.all(spawned);
}
const recorder = (answers = {}) => {
  const calls = [];
  return { calls, request: async (op, payload) => (calls.push({ op, payload }), answers[op] ?? { ok: true }) };
};

const REQ = { id: 'r1', groupId: 'g1', at: 1, from: 'lead', summary: 'Um ajudante temporário: Revisor de código (Claude Code)', task: 'revise o diff', reason: 'uma revisão antes do aval', temp: true, status: 'proposed' };
const OWNER = { mode: 'owner', editable: true, writes: true };
const MIRROR = { mode: 'mirror', editable: false, writes: false };

test('os pedidos do líder: o pedido, o motivo, a tarefa a um clique; Abrir e Recusar vão ao serviço', async () => {
  const a = recorder();
  const data = { snap: { leaderRequests: [REQ, { ...REQ, id: 'r2', groupId: 'g2' }] }, mode: OWNER };
  let el = leaderRequests(t, data, a, { groupId: 'g1' });
  const words = texts(el).join(' | ');
  assert.match(words, /@lead pede/);
  assert.match(words, /Revisor de código/);
  assert.match(words, /uma revisão antes do aval/);
  // a tarefa fica no lugar, fechada (altura 0), e abre deslizando (altura e opacidade no GPUI)
  assert.equal(byId(el, 'lreq-r1-task').props.h, 0);
  assert.deepEqual(byId(el, 'lreq-r1-task').props.motion, ['height', 'opacity']);
  assert.ok(!byId(el, 'lreq-r2'), 'só os do grupo');
  await click(el, 'lreq-r1-more');
  const open = byId(leaderRequests(t, data, a, { groupId: 'g1' }), 'lreq-r1-task');
  assert.ok(open.props.h > 0 && open.props.h <= 140);
  assert.equal(open.props.opacity, 1);
  await click(el, 'lreq-r1-do');
  assert.deepEqual(a.calls, [{ op: 'leader.request', payload: { op: 'do', id: 'r1' } }]);
  el = leaderRequests(t, data, a, { groupId: 'g1' });
  await click(el, 'lreq-r1-drop');
  assert.deepEqual(a.calls.at(-1), { op: 'leader.request', payload: { op: 'drop', id: 'r1' } });
  // o erro do serviço aparece embaixo
  const b = recorder({ 'leader.request': { error: 'este pedido já foi decidido' } });
  await click(leaderRequests(t, data, b, { groupId: 'g1' }), 'lreq-r1-do');
  assert.ok(texts(leaderRequests(t, data, b, { groupId: 'g1' })).includes('este pedido já foi decidido'));
  assert.equal(leaderRequests(t, { snap: { leaderRequests: [] }, mode: OWNER }, a), null);
});

test('os pedidos do líder no espelho: sem botões, com quem decide', () => {
  const el = leaderRequests(t, { snap: { leaderRequests: [REQ] }, mode: MIRROR }, recorder());
  assert.ok(texts(el).includes(T.mirrorDecide));
  assert.ok(!byId(el, 'lreq-r1-do') && !byId(el, 'lreq-r1-drop'));
});

/** Um retrato com o grupo do G1: o líder `lead` e o membro `b`, que pergunta. */
function memberSnap(pending = { kind: 'reply', key: 'k1', question: 'Uso a tabela nova?', options: [], questions: [], intro: '', outro: '' }) {
  return {
    sessions: [
      { id: 'lead', name: 'Líder', state: 'idle', cwd: '/work', group: { id: 'g1', name: 'Equipe', leader: true } },
      { id: 'b', name: 'Bê', state: 'waiting', cwd: '/work', pending, group: { id: 'g1', name: 'Equipe', leader: false } },
    ],
    automation: { groups: [{ id: 'g1', name: 'Equipe', leader: 'lead', members: [{ sessionId: 'lead' }, { sessionId: 'b' }] }] },
    personas: PERSONAS.map(({ body: _, ...p }) => p),
  };
}

test('Levar ao líder: a linha no cartão do membro e o pedido leader.ask; nada para o líder nem na permissão', async () => {
  const snap = memberSnap();
  const a = recorder();
  const el = toLeaderLine(t, snap.sessions[1], snap, a);
  assert.deepEqual(texts(el).slice(0, 2), [T.memberOf('Equipe'), 'Líder']);
  await click(el, 'toleader-go-b');
  assert.deepEqual(a.calls, [{ op: 'leader.ask', payload: { sessionId: 'b' } }]);
  assert.ok(texts(toLeaderLine(t, snap.sessions[1], snap, a)).includes(T.toLeaderDone));
  assert.equal(toLeaderLine(t, { ...snap.sessions[0], pending: snap.sessions[1].pending }, snap, a), null);
  const perm = memberSnap({ kind: 'permission', key: 'p1', tool: 'Bash' });
  assert.equal(toLeaderLine(t, perm.sessions[1], perm, a), null);
  // o líder fora do ar
  assert.equal(toLeaderLine(t, snap.sessions[1], { ...snap, sessions: [snap.sessions[1]] }, a), null);
});

test('o cartão de um membro mostra a linha do líder (e o resto do cartão segue igual)', () => {
  const snap = memberSnap({ kind: 'reply', key: 'k2', question: 'Sigo?', options: [], questions: [{ question: 'Sigo?', options: [] }], intro: '', outro: '', yesNo: true });
  const el = pendingCard(t, snap.sessions[1], snap, { answer: async () => ({ ok: true }) });
  assert.ok(byId(el, 'toleader-b'), 'a linha do líder está no cartão');
  const lead = pendingCard(t, { ...snap.sessions[0], pending: { ...snap.sessions[1].pending, key: 'k3' } }, snap, { answer: async () => ({ ok: true }) });
  assert.ok(!byId(lead, 'toleader-lead'));
});

test('o membro novo: a persona sugere o modelo e o esforço; Abrir manda o pedido member.new', async () => {
  const snap = memberSnap(null);
  globalThis.__g5herdr = { pickFolder: async () => '/escolhida' };
  const a = recorder({ 'member.new': { ok: true, command: 'claude --model opus' } });
  const data = { snap, mode: OWNER };
  let el = memberForm(t, data, a, { groupId: 'g1' });
  assert.ok(texts(el).some((x) => x === `${T.folderLeader}: /work`));
  // a descrição da persona e a frase do resultado ficam no lugar, fechadas (nada pula quando abrem)
  assert.equal(byId(el, 'mform-g1-persona-note').props.h, 0);
  assert.equal(byId(el, 'mform-g1-result').props.h, 0);
  assert.equal(byId(el, 'mform-g1-temp-knob').props.left, 3);
  await click(el, 'mform-g1-persona-revisor');
  await click(el, 'mform-g1-folder');
  el = memberForm(t, data, a, { groupId: 'g1' });
  assert.ok(texts(el).includes('/escolhida'));
  assert.ok(byId(el, 'mform-g1-persona-note').props.h > 0);
  assert.equal(byId(el, 'mform-g1-persona-revisor-on').props.opacity, 1);
  assert.equal(byId(el, 'mform-g1-persona-none-on').props.opacity, 0);
  assert.equal(byId(el, 'mform-g1-temp-knob').props.left, 15, 'a de uso rápido nasce temporária');
  await click(el, 'mform-g1-open');
  assert.deepEqual(a.calls, [{ op: 'member.new', payload: { groupId: 'g1', agent: 'claude', model: 'opus', effort: 'high', persona: 'revisor', cwd: '/escolhida', temp: true } }]);
  el = memberForm(t, data, a, { groupId: 'g1' });
  assert.ok(texts(el).includes(T.opened('claude --model opus')));
  assert.ok(byId(el, 'mform-g1-result').props.h > 0);
  // o Haiku não tem esforço
  await click(el, 'mform-g1-model-haiku');
  assert.ok(texts(memberForm(t, data, a, { groupId: 'g1' })).includes(T.noEffort('Haiku 5.5')));
  // Nova persona
  const b = recorder({ 'persona.new': { ok: true, file: '/dados/personas/minha-persona-1.md' } });
  await click(memberForm(t, data, b, { groupId: 'g1' }), 'mform-g1-persona-new');
  assert.deepEqual(b.calls, [{ op: 'persona.new', payload: {} }]);
  assert.ok(texts(memberForm(t, data, b, { groupId: 'g1' })).includes(T.personaCreated('/dados/personas/minha-persona-1.md')));
});

test('o membro novo no espelho: tudo apagado, com quem manda', () => {
  const el = memberForm(t, { snap: memberSnap(null), mode: MIRROR }, recorder(), { groupId: 'g9' });
  assert.ok(texts(el).includes(T.mirror));
  assert.equal(byId(el, 'mform-g9-open').on.on_click, undefined);
  assert.equal(byId(el, 'mform-g9-agent-codex').on.on_click, undefined);
  assert.equal(byId(el, 'mform-g9-persona-new').on.on_click, undefined);
  assert.equal(memberForm(t, { snap: null, mode: MIRROR }, recorder(), { groupId: 'g9' }), null);
});
