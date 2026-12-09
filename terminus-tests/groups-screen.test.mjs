// Terminus: a tela de Grupos (pacote G4) — a conta (view/groups-screen-calc.js: a lista com a busca, os membros em
// linhas, o que o modo deixa fazer, o rascunho do editor e o AVISO EXATO de cada terminal) e o desenho
// (view/groups-screen.js) com o `gpui-kit`, o `gpui-base` e o `herdr` de mentira: o teste lê os textos, clica e confere o
// pedido que cada clique faz, e que no espelho os botões de editar não têm clique. A foto no app é do G8.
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
      if (prop === 'transition') return (p, v) => { (node.props.motion ??= []).push(p); return proxy; };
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
export const InputState = { new: (o = {}) => { const s = { v: o.value ?? '', h: {}, value() { return s.v; }, release() {}, on(e, fn) { s.h[e] = fn; return true; }, focus() {} }; (globalThis.__g4inputs ??= []).push(s); return s; } };
export const Input = { new: () => el('input') };
export const TextareaState = { new: (o = {}) => { const s = { v: o.value ?? '', value() { return s.v; }, release() {}, on() { return true; }, focus() {} }; return s; } };
export const Textarea = { new: () => el('textarea') };
export const TextView = { markdown: (_id, text) => el('md').child(String(text)) };
`;
const HERDR = `
const h = () => globalThis.__g4herdr ?? {};
export const pickFolder = (...a) => h().pickFolder?.(...a);
export const run = (...a) => { (globalThis.__g4runs ??= []).push(a); };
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

const { groupsScreen, resetGroupsScreen } = await import('../defaults/mods/terminus/view/groups-screen.js');
const calc = await import('../defaults/mods/terminus/view/groups-screen-calc.js');
const { T, byLanguage } = await import('../defaults/mods/terminus/texts/groups-screen.js');
const { announcement, normalizeGroup, farewell, GROUP_COLORS } = await import('../defaults/mods/terminus/lib/automation.js');
const { decideMode } = await import('../defaults/mods/terminus/mode.js');

// ── os dados ──────────────────────────────────────────────────────────────────────────────────────
const sess = (id, extra = {}) => ({ id, name: `sessão ${id}`, peer: id, state: 'idle', pending: null, dirName: 'repo', cwd: `/w/${id}`, where: { terminal: `t-${id}` }, ...extra });

/** Um grupo como o `view` do motor o entrega. */
function group(id, name, memberIds, { leader = null, view, links = [], color = 'teal', sessions = [], personas = {}, temp = [] } = {}) {
  const members = memberIds.map((sid) => ({ sessionId: sid, peer: sid, handle: null, agent: null, title: `sessão ${sid}`, ...(personas[sid] ? { persona: personas[sid] } : {}), ...(temp.includes(sid) ? { temp: true } : {}) }));
  return {
    id, name, color, leader, members, links, createdAt: 1, updatedAt: 1,
    ...(view ? { view } : {}),
    roster: members.map((m) => {
      const s = sessions.find((x) => x.id === m.sessionId) ?? null;
      return { sessionId: m.sessionId, peer: m.peer, handle: null, agent: null, name: s?.name ?? m.title, online: Boolean(s), state: s?.state ?? null, leader: leader === m.sessionId };
    }),
  };
}

function world() {
  const sessions = [sess('a', { state: 'busy' }), sess('b', { pending: { kind: 'permission' } }), sess('c'), sess('x')];
  const g1 = group('g_1', 'Pagamentos', ['a', 'b', 'z'], { leader: 'a', sessions, links: [{ id: 'l_1', groupId: 'g_2', mode: 'leaders', name: 'Logística', color: 'blue' }], personas: { b: 'revisor' } });
  const g2 = group('g_2', 'Logística', ['c'], { sessions, color: 'blue', view: 'compact', links: [{ id: 'l_1', groupId: 'g_1', mode: 'leaders', name: 'Pagamentos', color: 'teal' }] });
  const jobs = [
    { id: 'j1', sessionId: 'a', label: 'Resumir (/compact)', reason: 'espera a sessão parar' },
    { id: 'j2', sessionId: 'c', label: 'Modelo Haiku', reason: null, electron: true },
  ];
  const snap = (mode) => ({
    sessions,
    personas: [{ id: 'revisor', title: 'Revisor', description: 'revisa' }, { id: 'lider', title: 'Líder', leader: true }],
    leaderRequests: [],
    automation: { mode, editable: mode === 'owner', readOnly: mode === 'owner' ? null : 'quem manda agora é o Terminus (Electron)', groups: [g1, g2], jobs, triggers: [], notices: [] },
  });
  return { sessions, g1, g2, snap };
}

// ── a conta ───────────────────────────────────────────────────────────────────────────────────────
test('o estado de um membro: fora do ar, pergunta, permissão, travado, trabalhando, parado', () => {
  const s = (x) => ({ state: 'idle', ...x });
  assert.deepEqual(calc.memberStatus(false, s()), { key: 'off', label: 'off' });
  assert.deepEqual(calc.memberStatus(true, null), { key: 'off', label: 'off' });
  assert.deepEqual(calc.memberStatus(true, s({ pending: { kind: 'question' } })), { key: 'ask', label: 'ask' });
  assert.deepEqual(calc.memberStatus(true, s({ pending: { kind: 'permission' } })), { key: 'ask', label: 'perm' });
  assert.deepEqual(calc.memberStatus(true, s({ state: 'waiting' })), { key: 'ask', label: 'ask' });
  assert.deepEqual(calc.memberStatus(true, s({ stuck: true })), { key: 'stuck', label: 'stuck' });
  assert.deepEqual(calc.memberStatus(true, s({ state: 'busy' })), { key: 'busy', label: 'busy' });
  assert.deepEqual(calc.memberStatus(true, s()), { key: 'idle', label: 'idle' });
});

test('o que o modo deixa fazer: o dono tudo; o espelho só ver, resumir, avisar de novo e o comando; o parado só ver', () => {
  const w = world();
  const owner = calc.perms(w.snap('owner'));
  assert.deepEqual([owner.edit, owner.announce, owner.view, owner.command, owner.note], [true, true, true, true, null]);
  const mirror = calc.perms(w.snap('mirror'));
  assert.deepEqual([mirror.edit, mirror.announce, mirror.view, mirror.command, mirror.note], [false, true, true, true, 'mirror']);
  const parked = calc.perms(w.snap('parked'));
  assert.deepEqual([parked.edit, parked.announce, parked.view, parked.command, parked.note], [false, false, true, false, 'parked']);
  assert.equal(calc.perms({ automation: null }).ready, false);
  // o Organizar mexe só nas abas: vale no espelho, e o executor parado o desliga
  assert.equal(mirror.organize, true);
  assert.equal(calc.perms(w.snap('mirror'), { executor: false }).organize, false);
});

test('a busca: o nome, os membros e o @ (com ou sem @, sem acento); sem busca, todos', () => {
  const w = world();
  const groups = [w.g1, w.g2];
  assert.equal(calc.filterGroups(groups, ''), groups);
  assert.deepEqual(calc.filterGroups(groups, 'pagam').map((g) => g.id), ['g_1']);
  assert.deepEqual(calc.filterGroups(groups, 'LOGISTICA').map((g) => g.id), ['g_2']);
  assert.deepEqual(calc.filterGroups(groups, 'sessão c').map((g) => g.id), ['g_2']);
  assert.deepEqual(calc.filterGroups(groups, '@z').map((g) => g.id), ['g_1']);
  assert.deepEqual(calc.filterGroups(groups, 'sessao a').map((g) => g.id), ['g_1']);
  assert.deepEqual(calc.filterGroups(groups, 'nada'), []);
  assert.equal(calc.stepGroup(groups, 'g_1', 1), 'g_2');
  assert.equal(calc.stepGroup(groups, 'g_2', 1), 'g_2', 'no fim, fica');
  assert.equal(calc.stepGroup(groups, 'zzz', 1), 'g_1', 'sem escolhido, o primeiro');
  assert.equal(calc.stepGroup([], 'g_1', 1), null);
});

test('a lista: quantos no ar, o líder, ⇄, resumido, a bolinha de cada membro, quem espera e a fila; e as sem grupo', () => {
  const w = world();
  const snap = w.snap('owner');
  const m = calc.listModel(snap, '');
  assert.equal(calc.listModel(snap, ''), m, 'guardada por retrato e busca');
  const [p, l] = m.all;
  assert.deepEqual([p.online, p.total, p.leader.name, p.waiting, p.jobs, p.links, p.view], [2, 3, 'sessão a', 1, 1, ['Logística'], null]);
  assert.deepEqual(p.dots.map((d) => [d.id, d.key, d.leader]), [['a', 'busy', true], ['b', 'ask', false], ['z', 'off', false]]);
  assert.deepEqual([l.online, l.leader, l.view, l.jobs], [1, null, 'compact', 1]);
  assert.deepEqual(m.loose.map((s) => s.id), ['x']);
  assert.deepEqual(calc.listModel(snap, 'logist').items.map((i) => i.id), ['g_2']);
  assert.notEqual(calc.listModel(snap, 'logist'), m);
  // a atualização do Maestro (S3): a bolinha por status
  const upd = { ...snap, automation: { ...snap.automation, groups: [{ ...w.g1, update: { objective: 'x', status: 'atenção' } }, w.g2] } };
  assert.equal(calc.listModel(upd, '').all[0].update, 'warn');
});

test('o grupo aberto: o líder primeiro, a persona fixa de quem lidera, fazer líder, a fila e as ligações', () => {
  const w = world();
  const snap = w.snap('owner');
  const d = calc.detailModel(snap, 'g_1');
  assert.equal(calc.detailModel(snap, 'g_1'), d);
  assert.deepEqual(d.rows.map((r) => r.m.sessionId), ['a', 'b', 'z']);
  assert.deepEqual(d.rows.map((r) => [r.fixedPersona, r.canLead, r.status.key]), [[true, false, 'busy'], [false, true, 'ask'], [false, true, 'off']]);
  assert.equal(d.rows[1].persona, 'revisor');
  assert.equal(d.rows[0].address, 't-a');
  assert.deepEqual(d.offline.map((m) => m.sessionId), ['z']);
  assert.deepEqual(d.jobs, [{ id: 'j1', label: 'Resumir (/compact)', reason: 'espera a sessão parar', who: 'sessão a', electron: false }]);
  assert.deepEqual(d.links.map((x) => [x.link.name, x.lead]), [['Logística', null]]);
  assert.deepEqual(d.free, [], 'o único outro grupo já está ligado');
  assert.deepEqual(d.others, ['sessão b', 'sessão z'].map((n, i) => d.rows[i + 1].m.name));
  const g2 = calc.detailModel(snap, 'g_2');
  assert.deepEqual(g2.jobs.map((j) => j.electron), [true], 'a fila do Electron não se cancela daqui');
  assert.equal(g2.rows[0].fixedPersona, true, 'sozinha, ela é a líder');
  assert.equal(calc.detailModel(snap, 'nao'), null);
});

test('o que se grava: persona sem reavisar, fazer líder, tirar (o líder que sai deixa o grupo sem líder), entrar', () => {
  const w = world();
  const g = w.g1;
  const p = calc.personaSave(g, 'b', 'testes');
  assert.equal(p.announce, false);
  assert.equal(p.members.find((m) => m.sessionId === 'b').persona, 'testes');
  assert.equal(p.members.find((m) => m.sessionId === 'a').persona, null);
  assert.equal(calc.personaSave(g, 'b', '').members.find((m) => m.sessionId === 'b').persona, null);
  const lead = calc.saveOf(g, { leader: 'b' });
  assert.deepEqual([lead.id, lead.name, lead.color, lead.leader, lead.announce, lead.createdAt], ['g_1', 'Pagamentos', 'teal', 'b', true, 1]);
  const out = calc.removeSave(g, 'a');
  assert.deepEqual(out.members.map((m) => m.sessionId), ['b', 'z']);
  assert.equal(out.leader, null);
  assert.equal(calc.removeSave(g, 'b').leader, 'a');
  // a sessão do Claude Code entra pelo nome dela; as outras ganham o endereço do nome
  const join = calc.joinSave(g, { id: 'n', name: 'Revisão Final', peer: null, agent: 'codex' }, 'revisor');
  const added = join.members.at(-1);
  assert.deepEqual([added.sessionId, added.peer, added.handle, added.agent, added.persona], ['n', null, 'revisao-final', 'codex', 'revisor']);
  assert.equal(calc.joinSave(g, { id: 'n', name: 'N', peer: 'n' }, '').members.at(-1).handle, null);
  // o `temp` do ajudante do líder segue ao salvar daqui
  const t = group('g_3', 'T', ['a', 'h'], { leader: 'a', temp: ['h'] });
  assert.equal(calc.membersOf(t).find((m) => m.sessionId === 'h').temp, true);
});

test('o editor: a cor, marcar e desmarcar (o líder que sai se vai), quem está em outro grupo, o endereço e o que salvar', () => {
  const w = world();
  const snap = w.snap('owner');
  assert.equal(calc.blankDraft([w.g1, w.g2]).color, GROUP_COLORS[2]);
  assert.deepEqual(calc.blankDraft([], ['x']).members, ['x']);
  let d = { ...calc.blankDraft([]), name: ' Novo ', members: ['x', 'c'], leader: 'c', personas: { x: 'revisor' } };
  assert.equal(calc.toggleMember(d, 'c').leader, null);
  assert.deepEqual(calc.toggleMember(d, 'c').members, ['x']);
  assert.equal(calc.toggleMember(d, 'x').leader, 'c');
  assert.deepEqual(calc.toggleMember({ ...d, members: [] }, 'x').members, ['x']);
  const { rows, existing } = calc.editorRows(snap, undefined);
  assert.equal(existing, null);
  assert.deepEqual(rows.map((r) => [r.sessionId, r.other]), [['a', 'Pagamentos'], ['b', 'Pagamentos'], ['c', 'Logística'], ['x', null]]);
  const edit = calc.editorRows(snap, 'g_1');
  assert.deepEqual(edit.rows.map((r) => [r.sessionId, r.online, r.other]), [['a', true, null], ['b', true, null], ['c', true, 'Logística'], ['x', true, null], ['z', false, null]]);
  assert.deepEqual(calc.orderedRows(edit.rows, { members: ['x', 'z'] }).map((r) => r.sessionId), ['x', 'z', 'a', 'b', 'c']);
  assert.equal(calc.editorRows(snap, 'g_1'), edit, 'guardada por retrato');
  assert.equal(calc.canSave(d), true);
  assert.equal(calc.canSave({ ...d, name: '  ' }), false);
  assert.equal(calc.canSave({ ...d, members: [] }), false);
  const payload = calc.draftPayload(d, rows, existing);
  assert.deepEqual(payload.members.map((m) => [m.sessionId, m.peer, m.handle, m.persona]), [['x', 'x', null, 'revisor'], ['c', 'c', null, null]]);
  assert.deepEqual([payload.id, payload.leader, payload.announce], [undefined, 'c', true]);
  // o editor de um grupo que já existe guarda o handle de quem não tem nome do Claude Code
  const codex = group('g_9', 'Mix', ['k'], {});
  codex.members[0] = { sessionId: 'k', peer: null, handle: 'revisor-2', agent: 'codex', title: 'K' };
  const s2 = { ...snap, sessions: [...snap.sessions, { id: 'k', name: 'K', peer: null, agent: 'codex', state: 'idle' }], automation: { ...snap.automation, groups: [codex] } };
  const e2 = calc.editorRows(s2, 'g_9');
  const dd = calc.draftFrom(codex);
  assert.equal(calc.draftMembers(dd, e2.rows, e2.existing)[0].handle, 'revisor-2');
  assert.equal(calc.peerLabel(e2.rows.find((r) => r.sessionId === 'k'), e2.existing), 'revisor-2');
});

test('o aviso exato: cada terminal recebe o texto do Electron, com o @"nome com espaço", sem cumprimentar', () => {
  const w = world();
  const sessions = [{ id: 'l', name: 'zn-lider', peer: 'zn-lider', state: 'idle' }, { id: 'b', name: 'zn-b', peer: 'zn-b', state: 'idle' }, { id: 'c', name: 'zn c', peer: 'zn c', state: 'idle' }];
  const snap = { ...w.snap('owner'), sessions, automation: { ...w.snap('owner').automation, groups: [] } };
  const d = { ...calc.blankDraft([]), name: 'Equipe', members: ['l', 'b', 'c'], leader: 'l' };
  const n = calc.noticeSample(d, snap, T, 1000);
  assert.equal(n.error, null);
  assert.deepEqual(n.announces.map((a) => [a.sessionId, a.who, a.leader]), [['l', '@zn-lider', true], ['b', '@zn-b', false], ['c', '@"zn c"', false]]);
  // o texto é o `announcement` do Electron sobre o grupo que o motor grava
  const g = normalizeGroup({ name: 'Equipe', color: d.color, members: d.members.map((id) => ({ sessionId: id })), leader: 'l' }, 1000, sessions);
  for (const a of n.announces) assert.equal(a.text, announcement(g, a.sessionId));
  const lead = n.announces[0].text;
  assert.match(lead, /LÍDER do grupo “Equipe”/);
  assert.match(lead, /@"zn c"/);
  assert.match(n.announces[2].text, /responda apenas “ok, grupo Equipe”/);
  assert.match(n.announces[2].text, /O líder, @zn-lider,/);
  assert.equal(n.announces.every((a) => !/\n/.test(a.text)), true, 'uma linha só: o Enter no meio enviaria');
  assert.equal(calc.noticeSample(d, snap, T, 1000), n, 'guardado');
  // sem nome, o aviso usa o nome de reserva; sem sessão, nada; com a caixa desligada, ninguém recebe
  assert.match(calc.noticeSample({ ...d, name: '' }, snap, T, 1000).announces[0].text, new RegExp(T.fallbackName));
  assert.deepEqual(calc.noticeSample({ ...d, members: [], leader: null }, snap, T).announces, []);
  const off = calc.noticeSample({ ...d, announce: false }, snap, T, 1000);
  assert.deepEqual([off.off, off.announces.length], [true, 0]);
});

test('o aviso ao editar: só reavisa se o nome, as sessões ou o líder mudaram; quem sai recebe o adeus; a persona vai à parte', () => {
  const w = world();
  const snap = w.snap('owner');
  const base = calc.draftFrom(w.g1);
  const same = calc.noticeSample(base, snap, T, 1000);
  assert.deepEqual([same.unchanged, same.announces.length, same.farewells.length, same.personas], [true, 0, 0, 0]);
  // a persona mudou: ninguém é reavisado, mas a persona vai por mensagem própria
  const pers = calc.noticeSample({ ...base, personas: { ...base.personas, b: 'testes' } }, snap, T, 1000);
  assert.deepEqual([pers.unchanged, pers.personas], [true, 1]);
  // o líder mudou: todos recebem de novo
  const lead = calc.noticeSample({ ...base, leader: 'b' }, snap, T, 1000);
  assert.deepEqual(lead.announces.map((a) => [a.sessionId, a.leader]), [['a', false], ['b', true], ['z', false]]);
  // um membro saiu: ele recebe o adeus do Electron, e os outros o aviso novo
  const out = calc.noticeSample({ ...base, members: ['a', 'b'] }, snap, T, 1000);
  assert.deepEqual(out.farewells.map((f) => f.sessionId), ['z']);
  assert.equal(out.farewells[0].text, farewell(w.g1, 'z'));
  assert.deepEqual(out.announces.map((a) => a.sessionId), ['a', 'b']);
  // o nome mudou
  assert.equal(calc.noticeSample({ ...base, name: 'Outro' }, snap, T, 1000).announces.length, 3);
  // com a caixa desligada, o adeus ainda vai (o motor manda sempre)
  const quiet = calc.noticeSample({ ...base, members: ['a', 'b'], announce: false }, snap, T, 1000);
  assert.deepEqual([quiet.off, quiet.announces.length, quiet.farewells.length], [true, 0, 1]);
  // um grupo que já tem outra sessão em outro grupo: o motor recusa, e o aviso não mostra nada
  assert.equal(calc.talkShown(Array.from({ length: 50 }, (_x, i) => i), false).length, 6);
  assert.equal(calc.talkShown(Array.from({ length: 50 }, (_x, i) => i), true).length, 40);
});

test('os textos: as duas línguas têm as mesmas chaves e funções', () => {
  const { pt, en } = byLanguage;
  const shape = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'object' ? shape(v) : typeof v]));
  assert.deepEqual(shape(en), shape(pt));
  assert.equal(pt.createWith(1), 'criar um grupo com ela');
  assert.equal(pt.createWith(3), 'criar um grupo com as 3');
  assert.equal(pt.onlineOf(2, 3), '2/3 no ar');
  assert.equal(pt.mirrorOff, 'quem manda agora é o Terminus (Electron)'.replace(/^q/, 'q'));
});

// ── o desenho ─────────────────────────────────────────────────────────────────────────────────────
const t = new Proxy({}, { get: (_o, k) => (typeof k === 'string' ? '#808080' : undefined) });
const node = (el) => el?.__node ?? null;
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
const timers = [];
const cxFake = () => {
  const spawned = [];
  const cx = { notify() {}, spawn: (fn) => spawned.push(fn(cx)), stop_propagation() {}, timer: { after: (ms, fn) => timers.push({ ms, fn: () => fn(cx) }) }, spawned };
  return cx;
};
async function click(el, id) {
  const n = byId(el, id);
  assert.ok(n, `não achei #${id}`);
  assert.equal(typeof n.on.on_click, 'function', `#${id} não tem clique`);
  const cx = cxFake();
  n.on.on_click({}, cx);
  await Promise.all(cx.spawned);
}
const recorder = (answers = {}) => {
  const calls = [];
  return { calls, request: async (op, payload) => (calls.push({ op, payload }), answers[op] ?? { ok: true }) };
};
const OWNER = decideMode({ config: { dataDir: '/x', test: true }, electronOpen: true });
const MIRROR = decideMode({ config: null, electronOpen: true });
const fresh = () => resetGroupsScreen();
const screen = (snap, appMode, actions, opts = {}) => groupsScreen(t, { snap, mode: appMode, now: 1_000_000, attention: [] }, actions, { width: 1100, ...opts });
const plain = (el) => texts(el).join(' | ');

test('o dono: a lista, o grupo aberto e o que cada clique pede ao serviço', async () => {
  fresh();
  const w = world();
  const snap = w.snap('owner');
  const a = recorder();
  let el = screen(snap, OWNER, a);
  const words = plain(el);
  assert.match(words, /Pagamentos/);
  assert.match(words, /Logística/);
  assert.match(words, new RegExp(T.onlineOf(2, 3)));
  assert.match(words, new RegExp(T.members(3)));
  assert.match(words, /Comando geral/);
  assert.match(words, /SEM GRUPO/);
  assert.ok(!words.includes(T.mirrorBanner));
  // o grupo aberto é o primeiro; as linhas dos membros e as ações de cada um
  for (const id of ['gm-g_1-a-row', 'gm-g_1-b-row', 'gm-g_1-z-row']) assert.ok(byId(el, id), id);
  assert.ok(byId(el, 'gm-g_1-a-persona-fixed'), 'o líder tem a persona de líder');
  assert.ok(!byId(el, 'gm-g_1-a-lead-btn'), 'o líder não vira líder de novo');
  assert.ok(byId(el, 'gm-g_1-b-lead-btn'));
  assert.ok(byId(el, 'gm-g_1-a-go') && !byId(el, 'gm-g_1-z-go'), 'o fora do ar não tem Terminal');
  assert.match(words, /fora do ar/);
  assert.match(words, /pede permissão/);
  assert.match(words, /trabalhando/);
  assert.match(words, /Revisor/);
  // fazer líder
  await click(el, 'gm-g_1-b-lead-btn');
  assert.equal(a.calls.at(-1).op, 'group.save');
  assert.equal(a.calls.at(-1).payload.leader, 'b');
  assert.equal(a.calls.at(-1).payload.announce, true);
  // tirar um membro: pede confirmação e depois o group.save sem ele
  await click(el, 'gm-g_1-z-out');
  el = screen(snap, OWNER, a);
  assert.ok(texts(el).includes(T.removeAsk('sessão z')));
  await click(el, 'gm-g_1-z-out-yes');
  assert.deepEqual(a.calls.at(-1).payload.members.map((m) => m.sessionId), ['a', 'b']);
  // a persona: abre as opções e escolhe
  await click(el, 'gm-g_1-b-persona');
  el = screen(snap, OWNER, a);
  await click(el, 'gm-g_1-b-pp-none');
  assert.equal(a.calls.at(-1).payload.announce, false);
  assert.equal(a.calls.at(-1).payload.members.find((m) => m.sessionId === 'b').persona, null);
  // avisar de novo e o como aparece no painel
  await click(el, 'gd-announce-g_1');
  assert.deepEqual(a.calls.at(-1), { op: 'group.announce', payload: { id: 'g_1' } });
  await click(el, 'gd-view-g_1-hidden');
  assert.deepEqual(a.calls.at(-1), { op: 'group.view', payload: { id: 'g_1', view: 'hidden' } });
  assert.equal(byId(el, 'gd-view-g_1-open').on.on_click, undefined, 'o que já vale não tem clique');
  // desfazer: avisando ou não
  await click(el, 'gd-del-g_1');
  el = screen(snap, OWNER, a);
  await click(el, 'gd-del-quiet-g_1');
  assert.deepEqual(a.calls.at(-1), { op: 'group.delete', payload: { id: 'g_1', notify: false } });
  await click(el, 'gd-del-yes-g_1');
  assert.deepEqual(a.calls.at(-1), { op: 'group.delete', payload: { id: 'g_1', notify: true } });
});

test('os grupos ligados: o outro lado, o modo (Só os líderes / Todos), desligar e ligar', async () => {
  fresh();
  const w = world();
  const snap = w.snap('owner');
  const a = recorder();
  let el = screen(snap, OWNER, a);
  assert.ok(texts(el).includes(T.modeLeaders) && texts(el).includes(T.modeAll));
  await click(el, 'gl-mode-l_1-all');
  assert.deepEqual(a.calls.at(-1), { op: 'link.save', payload: { a: 'g_1', b: 'g_2', mode: 'all' } });
  await click(el, 'gl-off-l_1');
  assert.deepEqual(a.calls.at(-1), { op: 'link.delete', payload: { id: 'l_1' } });
  // abrir o outro grupo pelo nome dele (o grupo seguinte vem na tela de verdade)
  await click(el, 'gl-name-l_1');
  el = screen(snap, OWNER, a);
  assert.ok(byId(el, 'gd-g_2'));
  // com três grupos, o terceiro se liga: escolhe, o modo e Ligar
  const g3 = group('g_3', 'Suporte', ['x'], { sessions: w.sessions, color: 'amber' });
  const snap3 = { ...snap, automation: { ...snap.automation, groups: [w.g1, w.g2, g3] } };
  await click(screen(snap3, OWNER, a), 'gl-name-l_1'); // volta ao grupo 1? não: g_2 está aberto; abre o 1 pela lista
  await click(screen(snap3, OWNER, a), 'gs-item-g_1');
  let e3 = screen(snap3, OWNER, a);
  await click(e3, 'gl-add-g_1');
  e3 = screen(snap3, OWNER, a);
  assert.ok(byId(e3, 'gl-pick-g_3'));
  assert.ok(!byId(e3, 'gl-pick-g_2'), 'o já ligado não aparece');
  assert.equal(byId(e3, 'gl-go-g_1').on.on_click, undefined, 'sem escolher, Ligar fica apagado');
  await click(e3, 'gl-pick-g_3');
  e3 = screen(snap3, OWNER, a);
  await click(e3, 'gl-new-mode-g_1-all');
  e3 = screen(snap3, OWNER, a);
  await click(e3, 'gl-go-g_1');
  assert.deepEqual(a.calls.at(-1), { op: 'link.save', payload: { a: 'g_1', b: 'g_3', mode: 'all' } });
});

test('o comando geral: o texto vai ao líder; sem líder, a frase; no espelho com o líder fora das abas, o motivo', async () => {
  fresh();
  const w = world();
  const a = recorder();
  let el = screen(w.snap('owner'), OWNER, a);
  assert.ok(byId(el, 'gd-cmd-box-g_1'), 'a caixa (de mentira até o clique)');
  assert.ok(texts(el).includes(T.commandHint('sessão a')));
  // o segundo grupo não tem líder: a frase no lugar da caixa
  await click(el, 'gs-item-g_2');
  el = screen(w.snap('owner'), OWNER, a);
  assert.ok(texts(el).includes(T.commandNoLeader));
  assert.ok(!byId(el, 'gd-cmd-box-g_2'));
  // espelho: o líder roda fora das abas deste Terminus
  const mir = w.snap('mirror');
  const outside = { ...mir, sessions: mir.sessions.map((s) => (s.id === 'a' ? { ...s, where: null } : s)) };
  await click(el, 'gs-item-g_1');
  el = screen(outside, MIRROR, a);
  assert.ok(texts(el).some((x) => /roda fora das abas/.test(x)));
  assert.ok(!byId(el, 'gd-cmd-box-g_1'));
});

test('no espelho: o aviso do porquê, sem criar, editar, adicionar, ligar, persona, líder, tirar ou desfazer; com resumir, avisar e o comando', async () => {
  fresh();
  const w = world();
  const snap = w.snap('mirror');
  const a = recorder();
  const el = screen(snap, MIRROR, a);
  assert.ok(texts(el).includes(T.mirrorBanner));
  const dead = ['gs-new', 'gd-edit-g_1', 'gd-del-g_1', 'gd-add-btn-g_1', 'gl-add-g_1', 'gm-g_1-b-persona', 'gm-g_1-b-lead-btn', 'gm-g_1-z-out', 'gl-off-l_1', 'gl-mode-l_1-all'];
  for (const id of dead) {
    const n = byId(el, id);
    assert.ok(n, `#${id} aparece`);
    assert.equal(n.on.on_click, undefined, `#${id} não tem clique no espelho`);
  }
  // o que vale: resumir/ocultar (só aqui), avisar de novo, ir ao terminal
  await click(el, 'gd-view-g_1-compact');
  assert.deepEqual(a.calls.at(-1), { op: 'group.view', payload: { id: 'g_1', view: 'compact' } });
  await click(el, 'gd-announce-g_1');
  assert.equal(a.calls.at(-1).op, 'group.announce');
  assert.equal(typeof byId(el, 'gm-g_1-a-go').on.on_click, 'function');
  // a fila do Electron não se cancela daqui; a da memória sim
  await click(el, 'gs-item-g_2');
  const el2 = screen(snap, MIRROR, a);
  assert.equal(byId(el2, 'gd-job-x-j2').on.on_click, undefined);
  assert.ok(byId(el2, 'gd-job-x-j2').props.tooltip.includes('Electron'));
  // parado: nem avisar de novo
  const parked = screen(w.snap('parked'), decideMode({ config: null, electronOpen: false }), a);
  assert.ok(texts(parked).includes(T.parkedBanner));
  assert.equal(byId(parked, 'gd-announce-g_2').on.on_click, undefined);
  assert.ok(byId(parked, 'gd-view-g_2-open'), 'ver continua');
});

test('o editor: abre pelo Novo grupo, mostra os passos e o aviso exato, e salva pelo group.save', async () => {
  fresh();
  const w = world();
  const snap = w.snap('owner');
  const a = recorder({ 'group.save': { ok: true, id: 'g_novo', announced: 1 } });
  let el = screen(snap, OWNER, a);
  await click(el, 'gs-new');
  el = screen(snap, OWNER, a);
  const words = plain(el);
  for (const s of [T.editorNew, T.step1, T.step2, T.step3, T.pickHint, T.announceNew]) assert.match(words, new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  // as sessões livres e as de outro grupo (apagadas, sem clique)
  assert.equal(typeof byId(el, 'ed-x-check').on.on_click, 'function');
  assert.equal(byId(el, 'ed-a-check').on.on_click, undefined);
  assert.ok(texts(el).includes(T.inOther('Pagamentos')));
  // salvar está apagado sem nome e sem sessão
  assert.equal(byId(el, 'ed-save').on.on_click, undefined);
  await click(el, 'ed-x-check');
  el = screen(snap, OWNER, a);
  assert.ok(byId(el, 'ed-x-leader') && byId(el, 'ed-x-persona'));
  await click(el, 'ed-x-leader');
  // o nome vem da caixa de texto: o teste escreve nela e dispara o `change`
  const box = globalThis.__g4inputs.at(-1);
  box.v = 'Equipe nova';
  box.h.change({}, cxFake());
  el = screen(snap, OWNER, a);
  assert.equal(typeof byId(el, 'ed-save').on.on_click, 'function', 'com nome e sessão, Salvar vale');
  // o aviso exato: abre e mostra o texto do líder sozinho no grupo
  await click(el, 'ed-show-text');
  el = screen(snap, OWNER, a);
  assert.match(plain(el), /agora é o grupo|LÍDER|única sessão/);
  assert.match(plain(el), /ok, grupo/);
  assert.match(plain(el), /grupo “Equipe nova”/);
  // Criar e avisar: o pedido leva o nome, a cor, a sessão, o líder e o aviso; o grupo novo é esperado e escolhido
  await click(el, 'ed-save');
  const call = a.calls.at(-1);
  assert.equal(call.op, 'group.save');
  assert.deepEqual([call.payload.id, call.payload.name, call.payload.color, call.payload.leader, call.payload.announce], [undefined, 'Equipe nova', GROUP_COLORS[2], 'x', true]);
  assert.deepEqual(call.payload.members.map((m) => m.sessionId), ['x']);
  el = screen(snap, OWNER, a);
  assert.ok(texts(el).includes(T.waiting), 'até o retrato trazer o grupo novo');
  const withNew = { ...snap, automation: { ...snap.automation, groups: [...snap.automation.groups, group('g_novo', 'Equipe nova', ['x'], { leader: 'x', sessions: w.sessions })] } };
  assert.ok(byId(screen(withNew, OWNER, a), 'gd-g_novo'));
  // cancelar volta ao grupo
  await click(screen(withNew, OWNER, a), 'gs-new');
  await click(screen(withNew, OWNER, a), 'ed-cancel');
  assert.ok(byId(screen(withNew, OWNER, a), 'gd-g_novo'));
});

test('editar: o grupo abre com os dados dele, Salvar vai ao group.save com o id e o aviso, e o erro do motor aparece', async () => {
  fresh();
  const w = world();
  const snap = w.snap('owner');
  const a = recorder({ 'group.save': { error: 'já está no grupo “Logística”' } });
  let el = screen(snap, OWNER, a);
  await click(el, 'gs-item-g_1');
  el = screen(snap, OWNER, a);
  await click(el, 'gd-edit-g_1');
  el = screen(snap, OWNER, a);
  assert.ok(texts(el).includes(T.editorEdit('Pagamentos')));
  assert.ok(texts(el).includes(T.announceEdit));
  assert.equal(typeof byId(el, 'ed-save').on.on_click, 'function');
  await click(el, 'ed-b-leader');
  el = screen(snap, OWNER, a);
  await click(el, 'ed-save');
  const call = a.calls.at(-1);
  assert.equal(call.op, 'group.save');
  assert.deepEqual([call.payload.id, call.payload.name, call.payload.leader, call.payload.announce, call.payload.createdAt], ['g_1', 'Pagamentos', 'b', true, 1]);
  assert.deepEqual(call.payload.members.map((m) => m.sessionId), ['a', 'b', 'z']);
  el = screen(snap, OWNER, a);
  assert.ok(texts(el).includes('já está no grupo “Logística”'), 'o erro do motor, como ele o disse');
  assert.ok(byId(el, 'ed-root'), 'o editor continua aberto');
});

test('as peças dos outros pacotes: o Reabrir, o formulário de membro, os pedidos do líder e o Organizar chegam à tela', async () => {
  fresh();
  const w = world();
  const snap = { ...w.snap('owner'), leaderRequests: [{ id: 'r1', groupId: 'g_1', at: 1, from: 'a', summary: 'Um ajudante temporário: Revisor', task: 'revise o diff', reason: 'antes do aval', temp: true, status: 'proposed' }] };
  const a = recorder({ 'decor.organize': { plan: [{ sessionId: 'a', name: 'sessão a', action: 'rename', from: 'x', to: 'sessão a', leader: true }], order: [] } });
  let el = screen(snap, OWNER, a);
  // G6: o membro fora do ar e o cabeçalho
  assert.ok(byId(el, 'reopen-member-z'), 'Reabrir do membro fora do ar');
  assert.ok(byId(el, 'reopen-group-g_1'), 'Reabrir as fechadas (N)');
  assert.ok(!byId(el, 'reopen-member-a'));
  await click(el, 'reopen-member-z');
  assert.equal(a.calls.at(-1).op, 'reopen');
  // G5: os pedidos do líder
  assert.ok(byId(el, 'lreq-r1'));
  await click(el, 'lreq-r1-do');
  assert.deepEqual(a.calls.at(-1), { op: 'leader.request', payload: { op: 'do', id: 'r1' } });
  // G5: o membro novo, dentro do Adicionar
  await click(el, 'gd-add-btn-g_1');
  el = screen(snap, OWNER, a);
  assert.ok(byId(el, 'mform-g_1-root'));
  await click(el, 'mform-g_1-open');
  assert.equal(a.calls.at(-1).op, 'member.new');
  assert.equal(a.calls.at(-1).payload.groupId, 'g_1');
  // o membro abriu: o painel do Adicionar fecha (onDone); abre de novo na outra aba
  el = screen(snap, OWNER, a);
  assert.ok(!byId(el, 'mform-g_1-root'));
  await click(el, 'gd-add-btn-g_1');
  el = screen(snap, OWNER, a);
  await click(el, 'gd-tab-open');
  el = screen(snap, OWNER, a);
  assert.ok(byId(el, 'gd-open-x'), 'a sessão aberta sem grupo');
  await click(el, 'gd-open-add-x');
  const join = a.calls.at(-1);
  assert.equal(join.op, 'group.save');
  assert.deepEqual(join.payload.members.map((m) => m.sessionId), ['a', 'b', 'z', 'x']);
  // G2: o Organizar mostra a prévia e depois faz
  await click(el, 'gd-org-g_1');
  assert.deepEqual(a.calls.at(-1), { op: 'decor.organize', payload: { group: 'g_1', dryRun: true } });
  el = screen(snap, OWNER, a);
  assert.ok(byId(el, 'org-go'), 'a prévia do G2');
  await byId(el, 'org-go').on.on_click({}, cxFake());
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(a.calls.at(-1), { op: 'decor.organize', payload: { group: 'g_1' } });
});

test('a conversa: a lista do Electron enquanto o G3 não traz a peça, com o ⇄ do grupo ligado e o estado', () => {
  fresh();
  const w = world();
  const snap = w.snap('owner');
  assert.ok(texts(screen(snap, OWNER, recorder())).includes(T.talkEmpty));
  const msgs = [
    { id: 'm1', from: 'a', to: 'b', at: 999_000, text: 'divida isso', status: 'delivered', cross: null },
    { id: 'm2', from: 'a', to: 'c', at: 999_500, text: 'oi lá', status: 'failed', cross: 'Logística', error: 'fila cheia' },
  ];
  const el = screen({ ...snap, relay: { byGroup: { g_1: msgs } } }, OWNER, recorder());
  const words = plain(el);
  assert.match(words, /@a/);
  assert.match(words, /→ @b/);
  assert.match(words, /divida isso/);
  assert.match(words, /⇄ Logística/);
  assert.match(words, /entregue/);
  assert.match(words, /não entregue/);
  assert.equal(byId(el, 'gd-talk-st-m2').props.tooltip, 'fila cheia');
});

test('o tamanho: a lista vai para cima abaixo de 620 px e a coluna lateral desce abaixo de 1000; nada muda de id entre os desenhos', () => {
  fresh();
  const w = world();
  const snap = w.snap('owner');
  const wide = screen(snap, OWNER, recorder(), { width: 1200 });
  const narrow = screen(snap, OWNER, recorder(), { width: 560 });
  const mid = screen(snap, OWNER, recorder(), { width: 800 });
  // os mesmos pedaços em qualquer largura
  for (const id of ['gs-list', 'gd-head-g_1', 'gd-cmd-g_1', 'gd-members-g_1', 'gl-card-g_1', 'gd-jobs-g_1', 'gm-g_1-a-row']) {
    for (const [n, el] of [['wide', wide], ['mid', mid], ['narrow', narrow]]) assert.ok(byId(el, id), `${id} em ${n}`);
  }
  // sem mudar o retrato, o desenho tem os mesmos ids (as listas não se refazem à toa)
  assert.deepEqual(ids(screen(snap, OWNER, recorder(), { width: 1200 })), ids(wide));
  // sem retrato ou sem automações: a frase de carregando, não um erro
  assert.deepEqual(texts(groupsScreen(t, { snap: null }, null)), [T.loading]);
  assert.deepEqual(texts(groupsScreen(t, { snap: { sessions: [], automation: null } }, null)), [T.loading]);
});

test('sem grupo: a boas-vindas, e criar o primeiro grupo abre o editor; sem sessão, apagado', async () => {
  fresh();
  const w = world();
  const empty = { ...w.snap('owner'), automation: { ...w.snap('owner').automation, groups: [], jobs: [] } };
  const a = recorder();
  let el = screen(empty, OWNER, a);
  assert.ok(texts(el).includes(T.welcomeTitle));
  assert.ok(texts(el).includes(T.emptyList));
  await click(el, 'gs-welcome-new');
  el = screen(empty, OWNER, a);
  assert.ok(texts(el).includes(T.editorNew));
  // com as sem grupo marcadas: "criar um grupo com as 4"
  await click(el, 'ed-cancel');
  el = screen(empty, OWNER, a);
  assert.ok(texts(el).includes(T.createWith(4)));
  const none = { ...empty, sessions: [] };
  const off = screen(none, OWNER, a);
  assert.equal(byId(off, 'gs-new').on.on_click, undefined, 'sem sessão aberta, não há o que juntar');
  assert.equal(byId(off, 'gs-welcome-new').on.on_click, undefined);
});
