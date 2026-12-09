// Terminus: a parte `automation` (defaults/mods/terminus/units/automation.js, pacote G1) — o motor das
// automações do Electron ligado ao serviço, nos três modos de mode.js. Com um serviço de mentira (os
// pedidos, os eventos e as tarefas na mão), um disco de mentira com a gravação condicionada do app
// (writeTextFile: só grava se o arquivo ainda for o esperado) e um executor de mentira que anota cada
// digitação e quantas andam ao mesmo tempo. No fim, a parte ligada ao serviço de verdade (service.js).
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createAutomationUnit, OPS, MIRROR_OPS, claudeOnly, validAutomations } from '../defaults/mods/terminus/units/automation.js';
import { decideMode, sameMode } from '../defaults/mods/terminus/mode.js';
import { createService, BEAT_MS } from '../defaults/mods/terminus/service.js';
import { announcement, leaderCommand, farewell } from '../defaults/mods/terminus/lib/automation.js';
import { byLanguage } from '../defaults/mods/terminus/texts/groups.js';

const G = byLanguage.pt;
const OWN = 'C:/prova/dados';
const OWN_FILE = `${OWN}/automations.json`;
const ELECTRON_FILE = 'C:/Users/dono/AppData/Roaming/Terminus/automations.json';
const NOW = Date.now();

const sha = (text) => createHash('sha256').update(String(text)).digest('hex');
const tick = () => new Promise((resolve) => setImmediate(resolve));

// ── O disco de mentira: o writeTextFile do app (gravação condicionada) ────────────────────────────
function memHost(files = {}) {
  const h = { files, writes: [], mtime: new Map(), clock: 1, failInfo: false };
  h.fileInfo = async (p) => {
    if (h.failInfo) throw new Error('acesso negado');
    return p in files ? { size: Buffer.byteLength(files[p]), mtime: h.mtime.get(p) ?? 1 } : null;
  };
  h.readTail = async (p) => (p in files ? files[p] : null);
  h.write = async (p, text, expected) => {
    const cur = p in files ? files[p] : null;
    if (cur !== expected) throw new Error('The file changed outside Herdr. Reload before saving; your draft is still here.');
    files[p] = text;
    h.mtime.set(p, ++h.clock);
    h.writes.push(p);
    return null;
  };
  /** Outro programa grava o arquivo. */
  h.touch = (p, text) => {
    files[p] = text;
    h.mtime.set(p, ++h.clock);
  };
  return h;
}

// ── O executor de mentira: cada digitação, e quantas ao mesmo tempo ───────────────────────────────
function fakeExecutor({ result = () => ({ ok: true }) } = {}) {
  const ex = { runs: [], active: 0, max: 0 };
  ex.run = async (s, action, job) => {
    ex.active += 1;
    ex.max = Math.max(ex.max, ex.active);
    ex.runs.push({ id: s.id, action, job });
    await tick();
    await tick();
    ex.active -= 1;
    return result(s, action, job);
  };
  return ex;
}

// ── O serviço de mentira: o contrato de units.js, na mão ───────────────────────────────────────────
function fakeSvc({ mode, file, host, executor = fakeExecutor() }) {
  const listeners = new Map();
  const ops = new Map();
  const tasks = [];
  const svc = {
    mode,
    io: { paths: { automations: file }, fileHost: host },
    executor,
    snap: null,
    logs: [],
    emitted: [],
    ticks: 0,
    log: (line) => svc.logs.push(line),
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return () => listeners.get(name).delete(fn);
    },
    emit(name, data) {
      svc.emitted.push([name, data]);
      for (const fn of listeners.get(name) ?? []) fn(data);
    },
    handle(name, fn) {
      ops.set(name, fn);
    },
    request: async (op, payload) => {
      const fn = ops.get(op);
      if (!fn) throw new Error(`pedido desconhecido: ${op}`);
      return fn(payload, {});
    },
    every(ms, fn, name) {
      tasks.push({ ms, fn, name });
    },
    tickNow() {
      svc.ticks += 1;
    },
  };
  svc.ops = ops;
  svc.tasks = tasks;
  /** Um retrato novo: as partes o veem antes das cópias (o `publish` do serviço). */
  svc.publish = (snap) => {
    svc.snap = snap;
    svc.emit('snapshot', snap);
    return snap;
  };
  return svc;
}

const sess = (id, extra = {}) => ({
  id,
  pid: 1,
  peer: id,
  name: `sessão ${id}`,
  state: 'idle',
  since: NOW - 60_000,
  feedAt: NOW - 1000,
  ctx: { pct: 10 },
  cost: { usd: 1 },
  pending: null,
  where: { terminal: `t-${id}`, canAnswer: true },
  ...extra,
});
const snapOf = (sessions) => ({ sessions, limits: { stale: false, windows: [] }, focus: null });
const ownerMode = () => decideMode({ config: { dataDir: OWN, test: true } });
const mirrorMode = () => decideMode({ config: null, electronOpen: true });
const parkedMode = () => decideMode({ config: null, electronOpen: false });

/** Liga a parte e espera o arquivo carregar. */
async function started({ mode = ownerMode(), file = OWN_FILE, files = {}, executor } = {}) {
  const host = memHost(files);
  const svc = fakeSvc({ mode, file, host, executor });
  const api = createAutomationUnit().start(svc);
  await api.sync();
  return { svc, api, host, ex: svc.executor };
}

/** Roda a fila até ela parar (cada volta é uma ação, como o setInterval de 1,5 s do Electron). */
async function drain(api, max = 20) {
  for (let i = 0; i < max; i++) {
    const before = api.status().jobs;
    await api.runQueue();
    await api.settled();
    if (!api.status().jobs || api.status().jobs === before) break;
  }
}

// ── O dono ───────────────────────────────────────────────────────────────────────────────────────
test('dono: o grupo salvo manda um anúncio a cada membro, um de cada vez, e o arquivo guarda o grupo', async () => {
  const { svc, api, host, ex } = await started();
  assert.equal(api.mode, 'owner');
  svc.publish(snapOf([sess('a'), sess('b'), sess('c')]));
  const r = await svc.request('group.save', { name: 'Time', color: 'violet', members: [{ sessionId: 'a' }, { sessionId: 'b' }, { sessionId: 'c' }], leader: 'a' });
  assert.equal(r.ok, true);
  assert.equal(r.announced, 3);
  assert.ok(svc.ticks > 0, 'o painel é avisado (um tique já)');
  // várias voltas ao mesmo tempo: o motor roda uma ação por vez
  await Promise.all([api.runQueue(), api.runQueue(), api.runQueue()]);
  await drain(api);
  const g = svc.group(r.id);
  assert.deepEqual(ex.runs.map((x) => x.id), ['a', 'b', 'c'], 'um anúncio por membro');
  assert.equal(ex.max, 1, 'nunca dois ao mesmo tempo');
  for (const run of ex.runs) {
    assert.equal(run.action.kind, 'text');
    assert.equal(run.action.text, announcement(g, run.id), 'o aviso exato do Electron');
    assert.equal(run.job.source.what, 'announce');
  }
  await api.settled();
  const disk = JSON.parse(host.files[OWN_FILE]);
  assert.equal(disk.v, 1);
  assert.equal(disk.groups[0].name, 'Time');
  assert.equal(disk.groups[0].leader, 'a');
  assert.deepEqual(disk.jobs, [], 'a fila vazia no disco depois de rodar');
  // "Feito em …" saiu para quem ouve (a T1)
  assert.ok(svc.emitted.some(([n, list]) => n === 'automation.events' && list.some((e) => e.level === 'ok')));
});

test('dono: o comando geral vai só ao líder, com o texto do Electron; sem líder ou com ele fora do ar, diz por quê', async () => {
  const { svc, api, ex } = await started();
  svc.publish(snapOf([sess('a'), sess('b'), sess('c', { name: 'zn c', peer: 'zn c' })]));
  const saved = await svc.request('group.save', { name: 'Time', members: [{ sessionId: 'a' }, { sessionId: 'b' }, { sessionId: 'c' }], leader: 'a', announce: false });
  assert.equal(saved.announced, 0);
  const r = await svc.request('group.command', { id: saved.id, text: 'revisem   o login' });
  assert.equal(r.ok, true);
  await drain(api);
  assert.equal(ex.runs.length, 1);
  assert.equal(ex.runs[0].id, 'a');
  const g = svc.group(saved.id);
  assert.equal(ex.runs[0].action.text, leaderCommand(g, 'revisem o login'));
  assert.match(ex.runs[0].action.text, /@b e @"zn c"/, 'os @ dos outros, com aspas quando há espaço');
  // sem líder
  const solo = await svc.request('group.save', { name: 'Sem chefe', members: [{ sessionId: 'x' }] });
  assert.match((await svc.request('group.command', { id: solo.id, text: 'oi' })).error, /não tem líder/);
  // líder fora do ar
  svc.publish(snapOf([sess('b'), sess('c')]));
  assert.match((await svc.request('group.command', { id: saved.id, text: 'oi' })).error, /fora do ar/);
});

test('dono: tirar um membro manda o adeus a ele e o aviso de novo aos que ficam', async () => {
  const { svc, api, ex } = await started();
  svc.publish(snapOf([sess('a'), sess('b'), sess('c')]));
  const saved = await svc.request('group.save', { name: 'Time', members: [{ sessionId: 'a' }, { sessionId: 'b' }, { sessionId: 'c' }], leader: 'a', announce: false });
  const before = svc.group(saved.id);
  const r = await svc.request('group.save', { id: saved.id, name: 'Time', members: [{ sessionId: 'a' }, { sessionId: 'b' }], leader: 'a' });
  assert.equal(r.announced, 2);
  await drain(api);
  const toC = ex.runs.filter((x) => x.id === 'c');
  assert.equal(toC.length, 1);
  assert.equal(toC[0].action.text, farewell(before, 'c'));
  assert.deepEqual(ex.runs.filter((x) => x.id !== 'c').map((x) => x.id).sort(), ['a', 'b']);
});

test('dono: os gatilhos avaliam a cada retrato (só no Claude Code) e o retrato leva o grupo e a fila de cada sessão', async () => {
  const { svc, api } = await started();
  svc.publish(snapOf([sess('a')]));
  await svc.request('trigger.save', { metric: 'ctx', threshold: 50, action: { kind: 'text', text: 'salve o progresso' }, auto: true });
  await svc.request('group.save', { name: 'Time', members: [{ sessionId: 'a' }, { sessionId: 'b' }], leader: 'a', announce: false });
  const snap = svc.publish(snapOf([sess('a', { ctx: { pct: 80 } }), sess('x', { agent: 'codex', ctx: { pct: 99 } })]));
  assert.equal(snap.automation.mode, 'owner');
  assert.equal(snap.automation.editable, true);
  assert.equal(snap.automation.readOnly, null);
  assert.equal(snap.automation.groups.length, 1);
  assert.equal(snap.automation.groups[0].roster.find((m) => m.sessionId === 'b').online, false, 'quem está fora do ar continua na lista');
  const a = snap.sessions.find((s) => s.id === 'a');
  assert.deepEqual({ id: a.group.id.startsWith('g_'), leader: a.group.leader, persona: a.group.persona }, { id: true, leader: true, persona: 'lider' });
  assert.equal(a.queue.length, 1, 'o gatilho disparou e a ação está na fila da sessão');
  assert.match(a.queue[0].label, /salve o progresso/);
  assert.equal(snap.sessions.find((s) => s.id === 'x').queue.length, 0, 'o Codex não entra nos gatilhos');
  assert.equal(api.status().jobs, 1);
});

test('dono: o pedido `auto` (o znotch:auto do Electron), a operação desconhecida e as ops registradas', async () => {
  const { svc } = await started();
  for (const op of OPS) assert.ok(svc.ops.has(op), op);
  assert.ok(svc.ops.has('auto'));
  svc.publish(snapOf([sess('a')]));
  const r = await svc.request('auto', { op: 'group.save', payload: { name: 'Um', members: [{ sessionId: 'a' }] } });
  assert.equal(r.ok, true);
  assert.equal((await svc.request('auto', { op: 'nada.disso' })).error, G.unknownOp('nada.disso'));
  // para outra parte (o G5): o `apply` do Electron — lança com a frase, devolve o resultado cru
  assert.throws(() => svc.automation.apply('nada.disso', {}), { message: G.unknownOp('nada.disso') });
  assert.throws(() => svc.automation.apply('group.save', { name: '', members: [] }), /nome/);
  const raw = svc.automation.apply('group.save', { name: 'Dois', members: [{ sessionId: 'a2' }] }, svc.snap, Date.now());
  assert.equal(raw.ok, undefined, 'cru, sem o ok do pedido');
  assert.match(raw.id, /^g_/);
});

test('o contrato dos grupos: svc.groups(), svc.group(id) e svc.groupOf(sessionId) (o G2, o G6 e o notch)', async () => {
  const svc = fakeSvc({ mode: ownerMode(), file: OWN_FILE, host: memHost() });
  const api = createAutomationUnit().start(svc);
  assert.equal(svc.groups(), null, 'antes de carregar não há grupos (o G2 cai no arquivo)');
  assert.equal(svc.groupOf('a'), null);
  await api.sync();
  assert.deepEqual(svc.groups(), []);
  svc.publish(snapOf([sess('a'), sess('b')]));
  const one = await svc.request('group.save', { name: 'Um', color: 'pink', members: [{ sessionId: 'a', persona: 'revisor' }, { sessionId: 'b', temp: true }], leader: 'a', announce: false });
  const two = await svc.request('group.save', { name: 'Dois', members: [{ sessionId: 'c' }], announce: false });
  await svc.request('link.save', { a: one.id, b: two.id, mode: 'leaders' });
  const list = svc.groups();
  assert.deepEqual(list.map((g) => g.name), ['Um', 'Dois']);
  assert.deepEqual(list[0].linked, [{ id: list[0].linked[0].id, groupId: two.id, mode: 'leaders' }], 'com as ligações');
  const g = svc.group(one.id);
  assert.equal(g.leader, 'a', 'leader é o id da sessão, como o motor guarda');
  assert.deepEqual(g.members.map((m) => m.sessionId), ['a', 'b']);
  assert.equal(svc.group('g_naoexiste'), null);
  const ofA = svc.groupOf('a');
  assert.equal(ofA.id, one.id);
  assert.equal(ofA.color, 'pink');
  assert.equal(ofA.leader, 'a');
  assert.equal(ofA.isLeader, true);
  assert.equal(ofA.persona, 'lider');
  const ofB = svc.groupOf('b');
  assert.equal(ofB.isLeader, false);
  assert.equal(ofB.temp, true);
  assert.equal(ofB.member.sessionId, 'b');
  assert.equal(svc.groupOf('ninguém'), null);
  assert.equal(api.groups().length, 2);
});

test('dono: a persona do dono (svc.personas.custom(), do G5) vai digitada ao membro que entra com ela', async () => {
  const { svc, api, ex } = await started();
  svc.personas = { custom: () => [{ id: 'minha', title: 'Minha persona', description: 'do dono', models: {}, body: 'faça assim' }] };
  svc.publish(snapOf([sess('a'), sess('b')]));
  await svc.request('group.save', { name: 'Time', members: [{ sessionId: 'a' }, { sessionId: 'b', persona: 'minha' }], leader: 'a', announce: false });
  await drain(api);
  assert.equal(ex.runs.length, 1);
  assert.equal(ex.runs[0].id, 'b');
  assert.match(ex.runs[0].action.text, /^\[Terminus · a sua persona\] Minha persona — do dono\./);
});

test('dono: o arquivo que mudou fora deste Terminus é recarregado, nunca sobrescrito', async () => {
  const { svc, api, host } = await started();
  svc.publish(snapOf([sess('a')]));
  await svc.request('group.save', { name: 'Meu', members: [{ sessionId: 'a' }], announce: false });
  await api.settled();
  const outside = JSON.stringify({ v: 1, triggers: [], groups: [{ id: 'g_deforaaa', name: 'De fora', color: 'teal', members: [{ sessionId: 'z', peer: 'z' }], leader: null, createdAt: 1, updatedAt: 1 }], fired: {}, notices: [], jobs: [], lastFired: {}, links: [] }, null, 2);
  host.touch(OWN_FILE, outside);
  const r = await svc.request('group.save', { name: 'Outro', members: [{ sessionId: 'b' }], announce: false });
  assert.equal(r.ok, true, 'na memória deu certo…');
  await api.settled();
  assert.equal(host.files[OWN_FILE], outside, '…mas o disco não foi sobrescrito');
  assert.equal(api.status().reloadWanted, true);
  await api.sync();
  assert.deepEqual(svc.groups().map((g) => g.name), ['De fora'], 'o motor recarregou do disco');
  assert.ok(svc.logs.some((l) => /mudou fora deste Terminus/.test(l)));
});

test('dono: o arquivo ilegível é guardado em .corrupt-<data> antes de tudo, e o motor sobe do .bak', async () => {
  const bak = JSON.stringify({ v: 1, triggers: [], groups: [{ id: 'g_dobakkk', name: 'Do bak', color: 'lime', members: [{ sessionId: 'a', peer: 'a' }], leader: 'a', createdAt: 1, updatedAt: 1 }], fired: {}, notices: [] });
  const { svc, host, api } = await started({ files: { [OWN_FILE]: '{ isto não é json', [`${OWN_FILE}.bak`]: bak } });
  const aside = Object.keys(host.files).find((p) => p.startsWith(`${OWN_FILE}.corrupt-`));
  assert.ok(aside, 'a cópia do ilegível');
  assert.equal(host.files[aside], '{ isto não é json');
  assert.deepEqual(svc.groups().map((g) => g.name), ['Do bak']);
  svc.publish(snapOf([sess('a')]));
  await svc.request('group.view', { id: 'g_dobakkk', view: 'compact' });
  await api.settled();
  assert.equal(JSON.parse(host.files[OWN_FILE]).groups[0].view, 'compact', 'o arquivo bom volta no lugar');
});

test('dono: o arquivo que não se lê não vira um vazio por cima — o motor fica parado', async () => {
  const host = memHost({ [OWN_FILE]: JSON.stringify({ v: 1, groups: [], triggers: [] }) });
  host.failInfo = true;
  const svc = fakeSvc({ mode: ownerMode(), file: OWN_FILE, host });
  const api = createAutomationUnit().start(svc);
  await api.sync();
  assert.equal(api.mode, null);
  assert.equal((await svc.request('group.save', { name: 'x', members: [{ sessionId: 'a' }] })).error, G.loading);
  assert.throws(() => svc.automation.apply('group.save', { name: 'x', members: [{ sessionId: 'a' }] }), { message: G.loading });
  assert.deepEqual(host.writes, []);
  assert.ok(svc.logs.some((l) => /fica parado/.test(l)));
});

test('dono → espelho (o Electron voltou): a gravação para na hora, antes mesmo de o motor trocar', async () => {
  const { svc, api, host } = await started();
  svc.publish(snapOf([sess('a')]));
  await svc.request('group.save', { name: 'Antes', members: [{ sessionId: 'a' }], announce: false });
  await api.settled();
  const n = host.writes.length;
  svc.mode = decideMode({ config: { authority: 'app' }, electronOpen: true });
  assert.equal(svc.mode.mode, 'mirror');
  // o motor ainda é o do dono, mas o modo já não deixa gravar
  svc.automation.apply('group.save', { id: svc.groups()[0].id, name: 'Depois', members: [{ sessionId: 'a' }], announce: false });
  await api.settled();
  assert.equal(host.writes.length, n, 'nenhuma gravação depois do modo trocar');
  assert.ok(svc.logs.some((l) => /só o dono grava/.test(l)));
});

// ── O espelho ────────────────────────────────────────────────────────────────────────────────────
function electronFile() {
  return JSON.stringify(
    {
      v: 1,
      // um gatilho que bateria agora (contexto ≥ 1%), automático
      triggers: [{ id: 't_eletron1', metric: 'ctx', threshold: 1, scope: { kind: 'all' }, action: { kind: 'text', text: 'do gatilho' }, auto: true, enabled: true, createdAt: 1, updatedAt: 1 }],
      groups: [
        { id: 'g_eletron1', name: 'Do Electron', color: 'amber', members: [{ sessionId: 'a', peer: 'a' }, { sessionId: 'b', peer: 'b' }, { sessionId: 'f', peer: 'f' }], leader: 'a', view: 'compact', createdAt: 1, updatedAt: 1 },
        { id: 'g_eletron2', name: 'De fora', color: 'blue', members: [{ sessionId: 'f', peer: 'f' }], leader: 'f', createdAt: 1, updatedAt: 1 },
      ],
      fired: {},
      notices: [{ id: 'n_eletron1', triggerId: 't_eletron1', hits: [{ sessionId: 'a', value: 50 }], at: NOW }],
      // a fila DO ELECTRON: nunca roda aqui
      jobs: [{ id: 'j_eletron1', createdAt: NOW, tries: 0, nextAt: 0, reason: null, lastSeen: NOW, sessionId: 'b', action: { kind: 'text', text: 'da fila do Electron' }, source: { kind: 'group', groupId: 'g_eletron1', what: 'announce' } }],
      lastFired: {},
      links: [],
    },
    null,
    2,
  );
}

test('espelho: nunca grava (o arquivo do Electron com o mesmo sha256) e nunca roda a fila nem os gatilhos dele', async () => {
  const text = electronFile();
  const before = sha(text);
  const { svc, api, host, ex } = await started({ mode: mirrorMode(), file: ELECTRON_FILE, files: { [ELECTRON_FILE]: text } });
  assert.equal(api.mode, 'mirror');
  // muitos retratos e muitas voltas da fila, com o gatilho batendo e a sessão da fila dele pronta
  for (let i = 0; i < 5; i++) {
    svc.publish(snapOf([sess('a', { ctx: { pct: 90 } }), sess('b', { ctx: { pct: 90 } }), sess('f', { where: null, ctx: { pct: 90 } })]));
    await api.sync();
    await api.runQueue();
  }
  await api.settled();
  assert.deepEqual(host.writes, [], 'nada gravado');
  assert.equal(sha(host.files[ELECTRON_FILE]), before, 'o automations.json do Electron igual, byte a byte');
  assert.equal(Object.keys(host.files).length, 1, 'nem .bak, nem .corrupt');
  assert.deepEqual(ex.runs, [], 'nem a fila nem os gatilhos do Electron rodaram');
  // mas mostra: os grupos, as cores, o líder e os @ dele, e a fila dele em cada sessão
  const snap = svc.snap;
  assert.equal(snap.automation.mode, 'mirror');
  assert.equal(snap.automation.editable, false);
  assert.equal(snap.automation.readOnly, G.readOnly);
  assert.deepEqual(snap.automation.groups.map((g) => [g.name, g.color, g.leader]), [['Do Electron', 'amber', 'a'], ['De fora', 'blue', 'f']]);
  assert.equal(snap.sessions.find((s) => s.id === 'a').group.leader, true);
  assert.deepEqual(snap.sessions.find((s) => s.id === 'b').queue.map((q) => q.id), ['j_eletron1']);
  assert.equal(snap.automation.jobs[0].electron, true);
  assert.equal(snap.automation.notices.length, 1, 'o aviso dele aparece, só para ler');
});

test('espelho: editar grupos e gatilhos responde "quem manda agora é o Terminus (Electron)"; resumir vale só aqui', async () => {
  const text = electronFile();
  const { svc, api, host } = await started({ mode: mirrorMode(), file: ELECTRON_FILE, files: { [ELECTRON_FILE]: text } });
  svc.publish(snapOf([sess('a'), sess('b')]));
  for (const op of OPS.filter((o) => !MIRROR_OPS.has(o) && o !== 'group.view')) {
    assert.equal((await svc.request(op, { id: 'g_eletron1', name: 'x', members: [{ sessionId: 'a' }] })).error, G.readOnly, op);
  }
  assert.equal((await svc.request('job.cancel', { id: 'j_eletron1' })).error, G.notMine);
  // aberto/resumido/oculto: só neste painel
  assert.equal((await svc.request('group.view', { id: 'g_eletron1', view: 'open' })).ok, true);
  assert.equal((await svc.request('group.view', { ids: ['g_eletron2'], view: 'hidden' })).ok, true);
  const snap = svc.publish(snapOf([sess('a'), sess('b')]));
  assert.deepEqual(snap.automation.groups.map((g) => g.view ?? 'open'), ['open', 'hidden']);
  await api.settled();
  assert.deepEqual(host.writes, []);
  assert.equal(host.files[ELECTRON_FILE], text);
});

test('espelho: o comando geral e a mensagem direta vão na hora, pela fila da memória, só nas sessões das abas', async () => {
  const text = electronFile();
  const { svc, api, host, ex } = await started({ mode: mirrorMode(), file: ELECTRON_FILE, files: { [ELECTRON_FILE]: text } });
  svc.publish(snapOf([sess('a'), sess('b'), sess('f', { where: null })]));
  await api.sync();
  const r = await svc.request('group.command', { id: 'g_eletron1', text: 'dividam isto' });
  assert.equal(r.ok, true);
  const m = await svc.request('session.message', { sessionId: 'b', text: 'pode seguir' });
  assert.equal(m.ok, true);
  // na linha da sessão: a fila do Electron e a nossa
  const snap = svc.publish(snapOf([sess('a'), sess('b'), sess('f', { where: null })]));
  assert.ok(snap.sessions.find((s) => s.id === 'a').queue.some((q) => q.mine));
  await drain(api);
  assert.deepEqual(ex.runs.map((x) => [x.id, x.job.source.what]), [['a', 'command'], ['b', 'message']]);
  assert.match(ex.runs[0].action.text, /comando geral do grupo “Do Electron”/);
  assert.ok(!ex.runs.some((x) => x.action.text === 'da fila do Electron'));
  // o líder (ou a sessão) fora das abas deste Terminus: quem manda é o Electron
  assert.equal((await svc.request('group.command', { id: 'g_eletron2', text: 'oi' })).error, G.outsideTabs('sessão f', false));
  assert.equal((await svc.request('session.message', { sessionId: 'f', text: 'oi' })).error, G.outsideTabs('sessão f', false));
  const act = await svc.request('session.action', { sessionIds: ['a', 'f'], action: { kind: 'effort', effort: 'high' } });
  assert.equal(act.ok, true);
  assert.deepEqual(act.outside, ['sessão f']);
  // o "avisar de novo" (o reabrir do G6): só a quem está nas abas
  const ann = await svc.request('group.announce', { id: 'g_eletron1' });
  assert.equal(ann.announced, 2, 'a e b, não f');
  await api.settled();
  assert.deepEqual(host.writes, []);
  assert.equal(host.files[ELECTRON_FILE], text);
});

test('espelho: o arquivo do Electron mudou (fileInfo) e o motor só de leitura é recriado', async () => {
  const text = electronFile();
  const { svc, api, host } = await started({ mode: mirrorMode(), file: ELECTRON_FILE, files: { [ELECTRON_FILE]: text } });
  assert.deepEqual(svc.groups().map((g) => g.name), ['Do Electron', 'De fora']);
  const next = JSON.parse(text);
  next.groups[0].name = 'Renomeado no Electron';
  host.touch(ELECTRON_FILE, JSON.stringify(next));
  await api.sync();
  assert.deepEqual(svc.groups().map((g) => g.name), ['Renomeado no Electron', 'De fora']);
  // ilegível no Electron: mostra o .bak dele, sem mexer em nada
  host.touch(ELECTRON_FILE, '{ meio arquivo');
  host.files[`${ELECTRON_FILE}.bak`] = text;
  const writes = host.writes.length;
  await api.sync();
  assert.deepEqual(svc.groups().map((g) => g.name), ['Do Electron', 'De fora']);
  assert.equal(host.writes.length, writes);
  assert.ok(!Object.keys(host.files).some((p) => p.includes('.corrupt-')));
});

test('parado (o Electron fechado, sem autoridade): mostra o último estado, e nada roda nem grava', async () => {
  const text = electronFile();
  const { svc, api, host, ex } = await started({ mode: parkedMode(), file: ELECTRON_FILE, files: { [ELECTRON_FILE]: text } });
  assert.equal(api.mode, 'parked');
  const snap = svc.publish(snapOf([sess('a', { ctx: { pct: 90 } }), sess('b')]));
  assert.equal(snap.automation.mode, 'parked');
  assert.equal(snap.automation.readOnly, G.parked);
  assert.equal((await svc.request('group.command', { id: 'g_eletron1', text: 'oi' })).error, G.parked);
  assert.equal((await svc.request('session.message', { sessionId: 'a', text: 'oi' })).error, G.parked);
  await api.runQueue();
  assert.deepEqual(ex.runs, []);
  assert.deepEqual(host.writes, []);
});

test('espelho → dono (a aposentadoria): o que estava na fila da memória passa ao motor que manda', async () => {
  const text = electronFile();
  const { svc, api, host, ex } = await started({ mode: mirrorMode(), file: ELECTRON_FILE, files: { [ELECTRON_FILE]: text } });
  svc.publish(snapOf([sess('a', { state: 'waiting' }), sess('b')]));
  assert.equal((await svc.request('session.message', { sessionId: 'a', text: 'quando puder' })).ok, true);
  await api.runQueue();
  assert.equal(ex.runs.length, 0, 'esperando a resposta do dono');
  svc.mode = decideMode({ config: { authority: 'app' }, electronOpen: false });
  assert.equal(svc.mode.row, 'adopted');
  await api.sync();
  assert.equal(api.mode, 'owner');
  await api.settled();
  const disk = JSON.parse(host.files[ELECTRON_FILE]);
  assert.ok(disk.jobs.some((j) => j.action.text === 'quando puder'), 'a ação continua, agora no arquivo');
  svc.publish(snapOf([sess('a'), sess('b')]));
  await drain(api);
  assert.ok(ex.runs.some((x) => x.id === 'a' && x.action.text === 'quando puder'));
});

test('as peças puras: claudeOnly (o do main.mjs) e o teste do arquivo', () => {
  const snap = { sessions: [{ id: 'a' }, { id: 'b', agent: 'codex' }], focus: { id: 'b', agent: 'codex' } };
  assert.deepEqual(claudeOnly(snap), { sessions: [{ id: 'a' }], focus: null });
  const plain = { sessions: [{ id: 'a' }], focus: { id: 'a' } };
  assert.equal(claudeOnly(plain), plain);
  assert.equal(validAutomations('{"v":1}'), true);
  assert.equal(validAutomations('{"v":2}'), false);
  assert.equal(validAutomations('{ nada'), false);
});

// ── Ligada ao serviço de verdade ─────────────────────────────────────────────────────────────────
test('no serviço de verdade: o retrato sai já com os grupos, as tarefas rodam na anfitriã e o pedido chega pela cópia', async () => {
  const host = memHost();
  const ex = fakeExecutor();
  const timers = [];
  let clock = 1_000_000;
  const cx = {
    timer: {
      every: (ms, fn) => timers.push({ at: clock + ms, every: ms, fn }),
      after: (ms, fn) => timers.push({ at: clock + Math.max(0, ms), fn }),
    },
    spawn: (fn) => {
      Promise.resolve().then(() => fn(cx)).catch(() => {});
    },
    notify: () => {},
    write_to_clipboard: () => {},
  };
  const advance = async (ms) => {
    const end = clock + ms;
    for (;;) {
      for (let i = 0; i < 8; i++) await tick();
      const due = timers.filter((x) => !x.dead && x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      clock = Math.max(clock, due.at);
      if (due.every) due.at += due.every;
      else due.dead = true;
      due.fn(cx);
    }
    clock = end;
    for (let i = 0; i < 8; i++) await tick();
  };
  const sessions = [sess('a'), sess('b')];
  const svc = createService({
    now: () => clock,
    log: () => {},
    global: {},
    readConfig: async () => ({ dataDir: OWN, test: true }),
    decideMode,
    sameMode,
    makeEngine: (mode) => ({
      engine: { tick: async () => snapOf(sessions.map((s) => ({ ...s }))) },
      io: { paths: { automations: mode.dirs === 'own' ? OWN_FILE : ELECTRON_FILE }, fileHost: host },
    }),
    makeExecutor: () => ex,
    // o motor do Electron lê o Date.now() por dentro (a fila, o prazo de 2 h): a parte fica no relógio de verdade
    units: [createAutomationUnit()],
  });
  const member = svc.join({ surface: 'panel' });
  const got = [];
  member.beat(cx);
  cx.timer.every(BEAT_MS, (cx) => member.beat(cx));
  cx.spawn(async () => {
    for (;;) {
      const d = await member.next();
      if (!d) return;
      if (d.snap) got.push(d.snap);
    }
  });
  await advance(6000);
  assert.equal(svc.automation.mode, 'owner');
  const r = await Promise.race([member.request('group.save', { name: 'Ao vivo', members: [{ sessionId: 'a' }, { sessionId: 'b' }], leader: 'a' }, cx), advance(3000).then(() => ({ timeout: true }))]);
  assert.equal(r.ok, true, JSON.stringify(r));
  await advance(8000);
  assert.deepEqual(ex.runs.map((x) => x.id), ['a', 'b'], 'os anúncios, pela fila da anfitriã');
  const last = got.at(-1);
  assert.equal(last.automation.groups[0].name, 'Ao vivo', 'a cópia recebe o retrato já anotado');
  assert.equal(last.sessions.find((s) => s.id === 'a').group.leader, true);
  assert.equal(JSON.parse(host.files[OWN_FILE]).groups[0].name, 'Ao vivo');
  member.leave();
});
