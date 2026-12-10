// Terminus: os grupos nos espaços e nas abas (pacote G2): o cálculo puro (defaults/mods/terminus/decor.js) e a parte
// `units/decor.js` ligada a um `herdr` e um serviço de mentira. Roda com: node --test terminus-tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import {
  ansiOf,
  stable,
  computeDecor,
  planLabels,
  planOrganize,
  applyOrganize,
  allMoves,
  nextMove,
  whyBlocked,
  GROUP_LABEL,
  DECOR_KEY,
  EMPTY_DECOR,
} from '../defaults/mods/terminus/decor.js';

// ── O mundo de mentira ───────────────────────────────────────────────────────────────────────────────
const member = (sessionId, peer, extra = {}) => ({ sessionId, peer, handle: peer ? null : 'zn-c', agent: null, title: peer ?? 'zn c', ...extra });
const group = (id, name, color, leader, members) => ({ id, name, color, leader, members });
const tab = (id, name, named = true) => ({ id, name, named });
const space = (id, name, tabs, named = true) => ({ id, name, named, tabs });
/** `pairs`: [sessionId, terminal, tab] — a pane de cada terminal */
const paneOf = (terminal, tabId) => ({ pane: `p${terminal}`, terminal, tab: tabId });

/** O mundo da maioria dos casos: dois espaços, três sessões de um grupo, uma de fora. */
function scene() {
  const spaces = [space('spA', 'Time A', [tab('tbL', 'lider'), tab('tbB', 'b'), tab('tbX', 'outra')]), space('spB', 'Time B', [tab('tbC', 'c')])];
  const panes = [paneOf('t1', 'tbL'), paneOf('t2', 'tbB'), paneOf('t3', 'tbC'), paneOf('t4', 'tbX')];
  const where = { sL: 't1', sB: 't2', sC: 't3', sX: 't4' };
  const g = group('g_abc123', 'Time', 'teal', 'sL', [member('sL', 'lider'), member('sB', 'b'), member('sC', null)]);
  return { spaces, panes, where, g, terminalOf: (id) => where[id] ?? null };
}

// ── As cores ─────────────────────────────────────────────────────────────────────────────────────────
test('ansiOf: as seis cores do grupo viram as chaves ansiN do tema (as mesmas do spaces.js do Herdr)', () => {
  assert.deepEqual(
    ['teal', 'violet', 'amber', 'pink', 'blue', 'lime'].map(ansiOf),
    ['ansi6', 'ansi5', 'ansi3', 'ansi1', 'ansi4', 'ansi2'],
  );
  assert.equal(ansiOf('roxo'), null);
});

test('stable: a mesma coisa com as chaves em outra ordem dá o mesmo texto', () => {
  assert.equal(stable({ b: 1, a: { d: 2, c: [1, { z: 1, y: 2 }] } }), stable({ a: { c: [1, { y: 2, z: 1 }], d: 2 }, b: 1 }));
  assert.notEqual(stable({ a: 1 }), stable({ a: 2 }));
});

// ── O vínculo grupo↔espaço ───────────────────────────────────────────────────────────────────────────
test('o espaço do grupo é o do terminal do líder, mesmo com mais membros noutro', () => {
  const s = scene();
  // o líder em A; dois membros em B
  s.panes = [paneOf('t1', 'tbL'), paneOf('t2', 'tbC'), paneOf('t3', 'tbC')];
  s.spaces = [space('spA', 'Time A', [tab('tbL', 'lider')]), space('spB', 'Time B', [tab('tbC', 'c')])];
  const r = computeDecor({ groups: [s.g], terminalOf: s.terminalOf, panes: s.panes, spaces: s.spaces });
  assert.equal(r.groups.g_abc123.space, 'spA');
  assert.equal(r.groups.g_abc123.source, 'leader');
  assert.deepEqual(Object.keys(r.published.spaces), ['spA']);
});

test('sem líder (ou com ele fechado) vale o espaço onde estão mais membros; empate: o do primeiro da lista', () => {
  const s = scene();
  const semLider = { ...s.g, leader: null };
  let r = computeDecor({ groups: [semLider], terminalOf: s.terminalOf, panes: s.panes, spaces: s.spaces });
  // lider e b em A, c em B → A
  assert.equal(r.groups.g_abc123.space, 'spA');
  assert.equal(r.groups.g_abc123.source, 'majority');
  // o líder fechado: ele não tem terminal
  r = computeDecor({ groups: [s.g], terminalOf: (id) => (id === 'sL' ? null : s.where[id]), panes: s.panes, spaces: s.spaces });
  assert.equal(r.groups.g_abc123.space, 'spA');
  assert.equal(r.groups.g_abc123.source, 'majority');
  // empate 1 a 1: o primeiro membro da lista (b, em A) decide
  const dois = { ...s.g, leader: null, members: [member('sB', 'b'), member('sC', null)] };
  r = computeDecor({ groups: [dois], terminalOf: s.terminalOf, panes: s.panes, spaces: s.spaces });
  assert.equal(r.groups.g_abc123.space, 'spA');
});

test('sem nenhum membro aberto: o rótulo terminus.group, o espaço que o serviço reservou, o espaço com o nome do grupo', () => {
  const s = scene();
  const nada = () => null;
  // o rótulo (a ajuda de vínculo)
  let r = computeDecor({ groups: [s.g], terminalOf: nada, terminals: [{ address: 't3', labels: { [GROUP_LABEL]: 'g_abc123' } }], panes: s.panes, spaces: s.spaces });
  assert.deepEqual([r.groups.g_abc123.space, r.groups.g_abc123.source], ['spB', 'label']);
  // o reservado
  r = computeDecor({ groups: [s.g], terminalOf: nada, panes: s.panes, spaces: s.spaces, reserved: { g_abc123: 'spB' } });
  assert.deepEqual([r.groups.g_abc123.space, r.groups.g_abc123.source], ['spB', 'reserved']);
  // o reservado de um espaço que já não existe não vale
  r = computeDecor({ groups: [s.g], terminalOf: nada, panes: s.panes, spaces: s.spaces, reserved: new Map([['g_abc123', 'spZ']]) });
  assert.equal(r.groups.g_abc123.space, null);
  // o nome
  const sp = [...s.spaces, space('spN', 'time', [tab('tbN', 'sh')])];
  r = computeDecor({ groups: [s.g], terminalOf: nada, panes: s.panes, spaces: sp });
  assert.deepEqual([r.groups.g_abc123.space, r.groups.g_abc123.source], ['spN', 'name']);
  // um espaço sem nome dado por alguém (o Herdr o chama pela pasta) não conta
  const unnamed = [...s.spaces, space('spN', 'time', [tab('tbN', 'sh')], false)];
  r = computeDecor({ groups: [s.g], terminalOf: nada, panes: s.panes, spaces: unnamed });
  assert.equal(r.groups.g_abc123.space, null);
});

test('dois grupos no mesmo espaço: fica com ele o de mais membros lá; no empate, o da frente', () => {
  const spaces = [space('spA', 'A', [tab('t1', 'x'), tab('t2', 'y'), tab('t3', 'z')])];
  const panes = [paneOf('a1', 't1'), paneOf('a2', 't2'), paneOf('a3', 't3')];
  const where = { s1: 'a1', s2: 'a2', s3: 'a3' };
  const terminalOf = (id) => where[id];
  const g1 = group('g_aaaaaa', 'Um', 'teal', 's1', [member('s1', 'um')]);
  const g2 = group('g_bbbbbb', 'Dois', 'pink', 's2', [member('s2', 'dois'), member('s3', 'tres')]);
  let r = computeDecor({ groups: [g1, g2], terminalOf, panes, spaces });
  assert.equal(r.published.spaces.spA.group, 'g_bbbbbb');
  assert.equal(r.groups.g_aaaaaa.space, null);
  assert.equal(r.groups.g_aaaaaa.lostTo, 'g_bbbbbb');
  // mas os terminais e as abas do perdedor continuam decorados
  assert.equal(r.published.terminals.a1.group, 'g_aaaaaa');
  assert.equal(r.published.tabs.t1.group, 'g_aaaaaa');
  // empate: o da frente
  const g3 = group('g_cccccc', 'Três', 'blue', 's3', [member('s3', 'tres')]);
  r = computeDecor({ groups: [g1, g3], terminalOf, panes, spaces });
  assert.equal(r.published.spaces.spA.group, 'g_aaaaaa');
});

// ── O que se publica ─────────────────────────────────────────────────────────────────────────────────
test('o publicado: o espaço leva o nome e a cor; o terminal, ★ e o @nome; a aba, a cor e ★', () => {
  const s = scene();
  const { published } = computeDecor({ groups: [s.g], terminalOf: s.terminalOf, panes: s.panes, spaces: s.spaces });
  assert.deepEqual(published.spaces.spA, { group: 'g_abc123', name: 'Time', color: 'ansi6', colorName: 'teal' });
  assert.equal(published.spaces.spB, undefined);
  assert.deepEqual(published.terminals.t1, { group: 'g_abc123', name: 'Time', color: 'ansi6', colorName: 'teal', leader: true, handle: '@lider' });
  assert.equal(published.terminals.t2.leader, false);
  assert.equal(published.terminals.t2.handle, '@b');
  // o outro agente tem o endereço do Terminus (handle), e o nome com espaço vira @"…"
  assert.equal(published.terminals.t3.handle, '@zn-c');
  assert.equal(published.terminals.t4, undefined);
  assert.equal(published.tabs.tbL.leader, true);
  assert.equal(published.tabs.tbB.leader, false);
  assert.equal(published.tabs.tbC.group, 'g_abc123');
  assert.equal(published.tabs.tbX, undefined);
  const spaced = group('g_dddddd', 'D', 'lime', null, [member('sB', 'zn c')]);
  assert.equal(computeDecor({ groups: [spaced], terminalOf: s.terminalOf, panes: s.panes, spaces: s.spaces }).published.terminals.t2.handle, '@"zn c"');
});

test('sem grupos, o publicado é o vazio; um grupo de uma sessão só vale', () => {
  const s = scene();
  assert.deepEqual(computeDecor({ groups: [], terminalOf: s.terminalOf, panes: s.panes, spaces: s.spaces }).published, EMPTY_DECOR);
  const um = group('g_eeeeee', 'Sozinho', 'amber', null, [member('sB', 'b')]);
  const r = computeDecor({ groups: [um], terminalOf: s.terminalOf, panes: s.panes, spaces: s.spaces });
  assert.equal(r.published.spaces.spA.name, 'Sozinho');
});

// ── Os rótulos ───────────────────────────────────────────────────────────────────────────────────────
test('planLabels: põe o id do grupo no terminal dos membros; tira o de um grupo que não existe mais e o de quem saiu de todos', () => {
  const s = scene();
  const r = computeDecor({ groups: [s.g], terminalOf: s.terminalOf, panes: s.panes, spaces: s.spaces });
  const terminals = [
    { address: 't1', labels: {} },
    { address: 't2', labels: { [GROUP_LABEL]: 'g_abc123' } }, // já certo
    { address: 't3', labels: { [GROUP_LABEL]: 'g_outro0' } }, // grupo que não existe mais… mas t3 é membro: troca
    { address: 't4', labels: { [GROUP_LABEL]: 'g_abc123' } }, // sessão sX saiu de todos os grupos
    { address: 't5', labels: { [GROUP_LABEL]: 'g_abc123' } }, // terminal que ainda não se achou: fica
    { address: 't6', labels: { [GROUP_LABEL]: 'g_sumiu0' } }, // grupo que sumiu: tira
    { address: 'm/t1', labels: {} }, // de outra máquina: nada
  ];
  const sessions = [{ id: 'sL' }, { id: 'sB' }, { id: 'sC' }, { id: 'sX' }];
  const plan = planLabels({ groups: [s.g], byGroup: r.groups, terminals, sessions, terminalOf: s.terminalOf });
  assert.deepEqual(plan, [
    { address: 't1', value: 'g_abc123' },
    { address: 't3', value: 'g_abc123' },
    { address: 't4', value: '' },
    { address: 't6', value: '' },
  ]);
});

// ── O Organizar ──────────────────────────────────────────────────────────────────────────────────────
const SEP = '─'.repeat(100);
const claudeScreen = (draft = '') => ['● ok', SEP, `❯ ${draft}`, SEP, '   Tech · work', '  ⏵⏵ auto mode on (shift+tab to cycle)'];

test('whyBlocked: parada, sem pergunta e com a caixa vazia; senão, por quê', () => {
  assert.equal(whyBlocked({ state: 'idle' }, claudeScreen()), null);
  assert.equal(whyBlocked({ state: 'busy' }, claudeScreen()), 'busy');
  assert.equal(whyBlocked({ state: 'waiting' }, claudeScreen()), 'waiting');
  assert.equal(whyBlocked({ state: 'idle', pending: { key: 'x' } }, claudeScreen()), 'waiting');
  assert.equal(whyBlocked({ state: 'idle' }, claudeScreen('meu rascunho')), 'draft');
  assert.equal(whyBlocked({ state: 'idle' }, null), 'noscreen');
  assert.equal(whyBlocked({ state: 'idle' }, ['nada de caixa aqui']), 'noscreen');
  // os outros agentes: o Codex tem a caixa dele; os demais só ganham o nome
  assert.equal(whyBlocked({ state: 'idle', agent: 'codex' }, ['› ']), null);
  assert.equal(whyBlocked({ state: 'idle', agent: 'codex' }, ['› meu rascunho']), 'draft');
  assert.equal(whyBlocked({ state: 'idle', agent: 'agy' }, null), null);
});

test('nextMove e allMoves: o grupo vai para a frente, na ordem dele; as outras abas seguem como estão', () => {
  assert.equal(nextMove(['a', 'b', 'c'], ['a', 'b']), null);
  assert.deepEqual(nextMove(['x', 'b', 'a'], ['a', 'b']), { id: 'a', index: 1 });
  assert.deepEqual(allMoves(['x', 'y', 'b', 'a'], ['a', 'b']), [
    { id: 'a', index: 1 },
    { id: 'b', index: 2 },
  ]);
  // uma aba do grupo que não está neste espaço não conta
  assert.deepEqual(allMoves(['x', 'a'], ['z', 'a']), [{ id: 'a', index: 1 }]);
  assert.deepEqual(allMoves(['a', 'b', 'x'], ['a', 'b']), []);
});

function organizeScene({ blocked = {} } = {}) {
  const s = scene();
  // o líder está atrás: a aba "b" e a "outra" vêm antes; os nomes das abas não são os das sessões
  s.spaces = [space('spA', 'Time A', [tab('tbX', 'outra'), tab('tbB', 'zzz'), tab('tbL', 'lider')]), space('spB', 'Time B', [tab('tbC', 'c')])];
  const sessions = [
    { id: 'sL', name: 'lider', state: 'idle' },
    { id: 'sB', name: 'bruno', state: 'idle' },
    { id: 'sC', name: 'zn c', state: 'idle' },
    { id: 'sX', name: 'outra', state: 'idle' },
  ];
  return { ...s, sessions, blocked };
}

test('planOrganize: o nome da aba vira o da sessão e o líder vai para a frente do espaço', () => {
  const o = organizeScene();
  const r = planOrganize({ groups: [o.g], sessions: o.sessions, terminalOf: o.terminalOf, panes: o.panes, spaces: o.spaces });
  assert.equal(r.ok, true);
  const by = Object.fromEntries(r.plan.map((p) => [p.sessionId, p]));
  assert.deepEqual([by.sL.action, by.sL.from, by.sL.to, by.sL.leader], ['ok', 'lider', 'lider', true]);
  assert.deepEqual([by.sB.action, by.sB.from, by.sB.to], ['rename', 'zzz', 'bruno']);
  assert.deepEqual([by.sC.action, by.sC.from, by.sC.to], ['rename', 'c', 'zn c']);
  // a ordem: no espaço A o grupo (líder, depois b) vai para a frente; no B só há uma aba
  const a = r.order.find((x) => x.space === 'spA');
  assert.deepEqual(a.tabs, ['tbL', 'tbB']);
  assert.equal(a.moves, 2);
  assert.equal(a.why, null);
  assert.equal(r.order.find((x) => x.space === 'spB').moves, 0);
  // a ordem dos itens do plano é a do grupo: o líder primeiro, depois pelo nome
  assert.deepEqual(r.plan.map((p) => p.sessionId), ['sL', 'sB', 'sC']);
});

test('planOrganize: o nome da aba é o da tela — sem o "(Branch)", a pasta no lugar do título que é resposta, o apelido', () => {
  const o = organizeScene();
  // o dono (09/12): "a) Sim (recomendado) (Branch)" como nome de aba não diz qual sessão é
  const sessions = [
    { id: 'sL', name: 'a) Sim (recomendado) (Branch)', dirName: 'terminus-herdr', state: 'idle' },
    { id: 'sB', name: 'como está a CI do app? (Branch 2)', dirName: 'app', state: 'idle' },
    { id: 'sC', name: 'Orion — agenda', baseName: 'orion02', dirName: 'orion', state: 'idle' },
    { id: 'sX', name: 'outra', state: 'idle' },
  ];
  const r = planOrganize({ groups: [o.g], sessions, terminalOf: o.terminalOf, panes: o.panes, spaces: o.spaces });
  const by = Object.fromEntries(r.plan.map((p) => [p.sessionId, p]));
  assert.deepEqual([by.sL.to, by.sL.name], ['terminus-herdr', 'terminus-herdr']);
  assert.equal(by.sB.to, 'como está a CI do app?');
  assert.equal(by.sC.to, 'Orion — agenda', 'o apelido vale como está');
});

test('planOrganize: sessão ocupada, fechada ou fora das abas fica como está, e a ordem do espaço dela não se mexe', () => {
  const o = organizeScene({ blocked: { sB: 'waiting' } });
  let r = planOrganize({ groups: [o.g], sessions: o.sessions, terminalOf: o.terminalOf, panes: o.panes, spaces: o.spaces, blocked: o.blocked });
  const by = Object.fromEntries(r.plan.map((p) => [p.sessionId, p]));
  assert.deepEqual([by.sB.action, by.sB.why], ['skip', 'waiting']);
  assert.deepEqual([r.order.find((x) => x.space === 'spA').moves, r.order.find((x) => x.space === 'spA').why], [0, 'waiting']);
  // fechada (fora do retrato) e fora das abas
  r = planOrganize({
    groups: [o.g],
    sessions: o.sessions.filter((s) => s.id !== 'sC'),
    terminalOf: (id) => (id === 'sB' ? null : o.where[id]),
    panes: o.panes,
    spaces: o.spaces,
  });
  const by2 = Object.fromEntries(r.plan.map((p) => [p.sessionId, p]));
  assert.deepEqual([by2.sC.action, by2.sC.why], ['skip', 'closed']);
  assert.deepEqual([by2.sB.action, by2.sB.why], ['skip', 'outside']);
  // aba com mais de um terminal: não renomeia, mas a ordem segue
  const split = [...o.panes, paneOf('t9', 'tbB')];
  r = planOrganize({ groups: [o.g], sessions: o.sessions, terminalOf: o.terminalOf, panes: split, spaces: o.spaces });
  assert.deepEqual([r.plan.find((p) => p.sessionId === 'sB').action, r.plan.find((p) => p.sessionId === 'sB').why], ['skip', 'multi']);
  assert.equal(r.order.find((x) => x.space === 'spA').why, null);
  // o grupo que sumiu
  assert.deepEqual(planOrganize({ groups: [o.g], groupId: 'g_nao', sessions: [], panes: [], spaces: [] }), { error: 'group-gone' });
});

test('applyOrganize: renomeia as abas livres e move até a ordem certa, relendo os espaços a cada passo', async () => {
  const o = organizeScene();
  const planned = planOrganize({ groups: [o.g], sessions: o.sessions, terminalOf: o.terminalOf, panes: o.panes, spaces: o.spaces });
  const spaces = JSON.parse(JSON.stringify(o.spaces));
  const calls = [];
  const host = {
    run(name, args) {
      calls.push([name, args]);
      if (name === 'tab.rename') for (const s of spaces) for (const tb of s.tabs) if (tb.id === args.id) Object.assign(tb, { name: args.name, named: true });
      if (name === 'tab.move') {
        const s = spaces.find((x) => x.tabs.some((tb) => tb.id === args.id));
        const i = s.tabs.findIndex((tb) => tb.id === args.id);
        s.tabs.splice(args.index - 1, 0, s.tabs.splice(i, 1)[0]);
      }
    },
    spaces: () => spaces,
    sleep: async () => {},
  };
  const done = await applyOrganize(planned, host);
  assert.deepEqual(done, { renamed: 2, moved: 2 });
  assert.deepEqual(calls.filter(([n]) => n === 'tab.rename').map(([, a]) => [a.id, a.name]), [['tbB', 'bruno'], ['tbC', 'zn c']]);
  assert.deepEqual(spaces[0].tabs.map((tb) => tb.id), ['tbL', 'tbB', 'tbX']);
  // de novo: nada a fazer
  const again = planOrganize({ groups: [o.g], sessions: o.sessions, terminalOf: o.terminalOf, panes: o.panes, spaces });
  assert.equal(again.plan.every((p) => p.action === 'ok'), true);
  assert.deepEqual(await applyOrganize(again, host), { renamed: 0, moved: 0 });
});

// ── A parte (units/decor.js) com um herdr e um serviço de mentira ────────────────────────────────────
register('./fixtures/herdr-loader.mjs', import.meta.url);
const { world, reset } = await import('./fixtures/herdr-stub.mjs');
const unit = (await import('../defaults/mods/terminus/units/decor.js')).default;

/** O serviço de mentira: só o que a parte usa. */
function fakeSvc({ mode = { mode: 'owner', writes: true, editable: true }, groups = null, sessions = [], where = {} } = {}) {
  const tasks = [];
  const ops = new Map();
  const events = [];
  const svc = {
    mode,
    groups,
    snap: { sessions },
    io: {
      paths: { automations: '/x/automations.json' },
      fileInfo: async () => null,
      readText: async () => null,
      term: { terminalOf: (s) => where[s.id] ?? null, screen: async () => claudeScreen() },
    },
    every: (ms, fn, name) => tasks.push({ ms, fn, name }),
    handle: (op, fn) => ops.set(op, fn),
    emit: (name, data) => events.push([name, data]),
    events,
    tick: () => tasks[0].fn({ svc }),
    op: (name, payload) => ops.get(name)(payload, { svc, sleep: async () => {} }),
  };
  unit.start(svc);
  return svc;
}

function ownerWorld() {
  reset();
  const s = scene();
  world.spaces = s.spaces;
  world.panes = s.panes;
  world.terminals = [{ address: 't1', labels: {} }, { address: 't2', labels: {} }, { address: 't3', labels: {} }, { address: 't4', labels: {} }];
  const sessions = [
    { id: 'sL', name: 'lider', state: 'idle', where: { terminal: 't1' } },
    { id: 'sB', name: 'b', state: 'idle', where: { terminal: 't2' } },
    { id: 'sC', name: 'zn c', state: 'idle', where: { terminal: 't3' } },
    { id: 'sX', name: 'outra', state: 'idle', where: { terminal: 't4' } },
  ];
  return { ...s, sessions };
}

test('a parte: só publica o terminus.decor quando ele muda', async () => {
  const w = ownerWorld();
  const svc = fakeSvc({ groups: [w.g], sessions: w.sessions });
  await svc.tick();
  assert.equal(world.sets.length, 1);
  assert.equal(world.sets[0][0], DECOR_KEY);
  assert.equal(world.sets[0][1].spaces.spA.name, 'Time');
  assert.equal(svc.events.filter(([n]) => n === 'decor').length, 1);
  assert.equal(svc.groupSpace('g_abc123'), 'spA');
  // nada mudou: nenhuma gravação
  await svc.tick();
  await svc.tick();
  assert.equal(world.sets.length, 1);
  // a sessão b trocou de aba: grava de novo, uma vez
  world.panes = world.panes.map((p) => (p.terminal === 't2' ? { ...p, tab: 'tbX' } : p));
  await svc.tick();
  assert.equal(world.sets.length, 2);
  assert.equal(world.sets[1][1].tabs.tbX.group, 'g_abc123');
  await svc.tick();
  assert.equal(world.sets.length, 2);
  // o grupo desfeito: o publicado volta ao vazio
  svc.groups = [];
  await svc.tick();
  assert.deepEqual(world.sets.at(-1)[1], EMPTY_DECOR);
});

test('a parte: não regrava o que o shared já tem (o app reabriu com a mesma decoração)', async () => {
  const w = ownerWorld();
  const first = computeDecor({ groups: [w.g], terminalOf: w.terminalOf, terminals: world.terminals, panes: w.panes, spaces: w.spaces }).published;
  world.sharedValues[DECOR_KEY] = JSON.parse(JSON.stringify(first));
  const svc = fakeSvc({ groups: [w.g], sessions: w.sessions });
  await svc.tick();
  assert.equal(world.sets.length, 0);
});

test('a parte: no dono põe o rótulo terminus.group uma vez; no espelho, só a decoração (nenhum tm label)', async () => {
  let w = ownerWorld();
  let svc = fakeSvc({ groups: [w.g], sessions: w.sessions });
  await svc.tick();
  assert.deepEqual(world.hcs, [
    ['label', 't1', `${GROUP_LABEL}=g_abc123`],
    ['label', 't2', `${GROUP_LABEL}=g_abc123`],
    ['label', 't3', `${GROUP_LABEL}=g_abc123`],
  ]);
  // o núcleo aceitou: os terminais voltam com o rótulo e nada mais se pede
  for (const t of world.terminals) if (t.address !== 't4') t.labels[GROUP_LABEL] = 'g_abc123';
  world.hcs.length = 0;
  await svc.tick();
  assert.deepEqual(world.hcs, []);

  // o espelho
  w = ownerWorld();
  svc = fakeSvc({ mode: { mode: 'mirror', writes: false, editable: false }, groups: [w.g], sessions: w.sessions });
  await svc.tick();
  assert.deepEqual(world.hcs, []);
  assert.equal(world.sets.length, 1);
});

test('a parte: um rótulo que falhou não é repetido a cada olhada', async () => {
  const w = ownerWorld();
  world.hcCode = 1;
  const svc = fakeSvc({ groups: [w.g], sessions: w.sessions });
  await svc.tick();
  const first = world.hcs.length;
  assert.equal(first, 3);
  await svc.tick();
  assert.equal(world.hcs.length, first);
});

test('a parte: sem svc.groups lê o automations.json (só lê) e vale o que o fileInfo disser', async () => {
  const w = ownerWorld();
  const svc = fakeSvc({ groups: undefined, sessions: w.sessions });
  let reads = 0;
  let version = 1;
  svc.io.fileInfo = async () => ({ size: 10, mtime: version });
  svc.io.readText = async () => {
    reads += 1;
    return JSON.stringify({ v: 1, groups: version === 1 ? [w.g] : [] });
  };
  await svc.tick();
  assert.equal(world.sets.length, 1);
  await svc.tick();
  assert.equal(reads, 1); // o mesmo arquivo: não relê
  version = 2;
  await svc.tick();
  assert.equal(reads, 2);
  assert.deepEqual(world.sets.at(-1)[1], EMPTY_DECOR);
  // arquivo ilegível: fica o que se leu antes
  version = 3;
  svc.io.readText = async () => '{ não é json';
  await svc.tick();
  assert.deepEqual(world.sets.at(-1)[1], EMPTY_DECOR);
});

test('decor.ensureSpace: devolve o espaço do grupo; sem ele cria um (sem trocar o que está à vista) e o reserva', async () => {
  const w = ownerWorld();
  const svc = fakeSvc({ groups: [w.g, group('g_novo00', 'Novo', 'violet', null, [member('sNovo', 'novo')])], sessions: w.sessions });
  assert.deepEqual(await svc.op('decor.ensureSpace', { group: 'g_abc123' }), { space: 'spA', created: false });
  assert.equal(world.runs.length, 0);
  world.onRun = (name, args) => {
    if (name === 'space.new') world.spaces = [...world.spaces, space('spNew', args.name, [tab('tbNew', 'sh')])];
  };
  const r = await svc.op('decor.ensureSpace', { group: 'g_novo00' });
  assert.deepEqual(r, { space: 'spNew', created: true });
  assert.deepEqual(world.runs, [{ name: 'space.new', args: { name: 'Novo', focus: false } }]);
  // reservado: o espaço do grupo é o novo, e uma segunda chamada não cria outro
  assert.equal(svc.groupSpace('g_novo00'), 'spNew');
  assert.deepEqual(await svc.op('decor.ensureSpace', { group: 'g_novo00' }), { space: 'spNew', created: false });
  assert.equal(world.runs.length, 1);
  assert.equal(world.sets.at(-1)[1].spaces.spNew.name, 'Novo');
  // grupo que não existe; e o espelho nunca cria espaço
  assert.deepEqual(await svc.op('decor.ensureSpace', { group: 'g_nada00' }), { error: 'group-gone' });
  const mirror = fakeSvc({ mode: { mode: 'mirror', writes: false, editable: false }, groups: [group('g_novo00', 'Novo', 'violet', null, [member('sNovo', 'novo')])], sessions: [] });
  world.runs.length = 0;
  world.spaces = [];
  assert.deepEqual(await mirror.op('decor.ensureSpace', { group: 'g_novo00' }), { error: 'mirror' });
  assert.equal(world.runs.length, 0);
});

test('decor.organize: a prévia lê a tela e não mexe; o pedido de verdade renomeia e move', async () => {
  const o = organizeScene();
  reset();
  world.spaces = o.spaces;
  world.panes = o.panes;
  world.terminals = [];
  const sessions = o.sessions.map((s) => ({ ...s, where: { terminal: o.where[s.id] } }));
  const svc = fakeSvc({ groups: [o.g], sessions });
  const prev = await svc.op('decor.organize', { group: 'g_abc123', dryRun: true });
  assert.equal(prev.ok, true);
  assert.equal(world.runs.length, 0);
  assert.deepEqual(prev.plan.map((p) => p.action), ['ok', 'rename', 'rename']);
  world.onRun = (name, args) => {
    const all = world.spaces.flatMap((s) => s.tabs);
    if (name === 'tab.rename') Object.assign(all.find((tb) => tb.id === args.id), { name: args.name, named: true });
    if (name === 'tab.move') {
      const s = world.spaces.find((x) => x.tabs.some((tb) => tb.id === args.id));
      const i = s.tabs.findIndex((tb) => tb.id === args.id);
      s.tabs.splice(args.index - 1, 0, s.tabs.splice(i, 1)[0]);
    }
  };
  const done = await svc.op('decor.organize', { group: 'g_abc123' });
  assert.deepEqual([done.ok, done.renamed, done.moved], [true, 2, 2]);
  assert.deepEqual(world.spaces[0].tabs.map((tb) => tb.id), ['tbL', 'tbB', 'tbX']);
  assert.equal(world.spaces[0].tabs[1].name, 'bruno');
  // com uma sessão escrevendo na caixa, ela fica como está
  world.spaces = o.spaces.map((s) => JSON.parse(JSON.stringify(s)));
  world.runs.length = 0;
  svc.io.term.screen = async (a) => (a === 't2' ? claudeScreen('rascunho') : claudeScreen());
  const kept = await svc.op('decor.organize', { group: 'g_abc123', dryRun: true });
  assert.deepEqual([kept.plan.find((p) => p.sessionId === 'sB').action, kept.plan.find((p) => p.sessionId === 'sB').why], ['skip', 'draft']);
  assert.equal(kept.order.find((x) => x.space === 'spA').why, 'draft');
  assert.deepEqual(await svc.op('decor.organize', { group: 'g_nao00', dryRun: true }), { error: 'group-gone' });
});
