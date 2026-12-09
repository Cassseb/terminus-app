// Terminus: a parte `members` do pacote G5 (defaults/mods/terminus/units/members-core.js), com o motor das
// automações de verdade e o app de mentira: o argv de cada agente, a aba no espaço do grupo, a entrada no grupo
// pelo uuid e pelo terminal que não existia antes, a desistência em 3 min, a tarefa do líder pelo correio, o
// espelho que não abre nada, e o que a prova pede a mais (o ambiente e o MCP dela, pelo coreCall do R1).
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMembers, memberArgv, findJoin, uuid, newTabId, recommend, choose, memberEfforts, memberModels, payloadOf, groupSpaceOf, labelOf, JOIN_TIMEOUT_MS } from '../defaults/mods/terminus/units/members-core.js';
import { PERSONAS } from '../defaults/mods/terminus/lib/personas.js';
import { T } from '../defaults/mods/terminus/texts/members.js';
import { tmpDir, modes, pathsFor, fakeIo, fakeSvc, withAutomation, sess } from './g5-fakes.mjs';

const KNOWN = [
  { key: 'claude', run: ['claude'], installed: true },
  { key: 'codex', run: ['codex', '--no-daemon'], installed: true },
  { key: 'antigravity', run: ['agy'], installed: true },
];

/** Um mundo: a casa de dados, o motor, o serviço, os terminais e o que o app recebeu. */
function world({ mode = 'owner', coreCall = null, config = null, terminals = [] } = {}) {
  const dir = tmpDir();
  const paths = pathsFor(dir);
  const svc = fakeSvc({ mode: mode === 'owner' ? modes.owner(dir) : modes[mode](), io: fakeIo(paths), config });
  const { eng, snap } = withAutomation(svc, dir);
  svc.personas = { all: () => PERSONAS, custom: () => [] };
  svc.groupSpace = (id) => (id ? 'sp-grupo' : null);
  const opened = [];
  const ran = [];
  const calls = [];
  const app = { terminals: [...terminals], spaces: [], t: 1_000_000 };
  const members = createMembers(svc, {
    now: () => app.t,
    random: () => 0.5,
    openTab: (o) => opened.push(o),
    run: (command, args) => ran.push({ command, args }),
    coreCall,
    terminals: () => app.terminals,
    spaces: () => app.spaces,
    knownAgents: async () => KNOWN,
    folderExists: async (p) => p !== '/sumiu',
  });
  return { dir, paths, svc, eng, snap, members, opened, ran, calls, app };
}

/** Um grupo com o líder `lead` (pasta /work) e o membro `b`. */
function group(w, extra = {}) {
  const s = w.snap([sess('lead', { cwd: '/work' }), sess('b', { cwd: '/work' })]);
  const r = w.eng.apply('group.save', { name: 'Equipe', members: [{ sessionId: 'lead', peer: 'lead' }, { sessionId: 'b', peer: 'b' }], leader: 'lead', announce: false, ...extra }, s, Date.now());
  w.svc.snap = s;
  return r.id;
}

test('memberArgv: o run do programs.json no lugar do agente; o Codex sempre com --no-daemon', () => {
  assert.deepEqual(memberArgv('claude', 'claude --session-id abc --model haiku --effort low', [{ key: 'claude', run: ['my-claude'] }]), ['my-claude', '--session-id', 'abc', '--model', 'haiku', '--effort', 'low']);
  assert.deepEqual(memberArgv('codex', 'codex -m gpt-6.1-sol -c model_reasoning_effort=high', KNOWN), ['codex', '--no-daemon', '-m', 'gpt-6.1-sol', '-c', 'model_reasoning_effort=high']);
  // sem o knownAgents (falhou), o nome do agente; e o Codex ganha o --no-daemon do mesmo jeito
  assert.deepEqual(memberArgv('codex', 'codex -m x', null), ['codex', '--no-daemon', '-m', 'x']);
  // o Antigravity é `antigravity` no programs.json
  assert.deepEqual(memberArgv('agy', 'agy', KNOWN), ['agy']);
  // o que a prova acrescenta vai no fim
  assert.deepEqual(memberArgv('claude', 'claude --session-id abc', KNOWN, ['--mcp-config', 'm.json']), ['claude', '--session-id', 'abc', '--mcp-config', 'm.json']);
});

test('uuid e id de aba nos formatos que o Claude Code e o app aceitam', () => {
  assert.match(uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(newTabId(), /^tb[0-9a-f]{32}$/);
});

test('newMember: abre uma aba no espaço do grupo, na pasta do líder, com o modelo, o esforço e a persona', async () => {
  const w = world();
  const groupId = group(w);
  const r = await w.svc.request('member.new', { groupId, agent: 'claude', model: 'haiku', effort: 'low', persona: 'revisor' });
  assert.equal(r.ok, true, r.error);
  assert.equal(w.opened.length, 1);
  const o = w.opened[0];
  assert.equal(o.space, 'sp-grupo');
  assert.equal(o.folder, '/work');
  assert.equal(o.name, 'Equipe · Revisor de código');
  assert.equal(o.argv[0], 'claude');
  assert.equal(o.argv[1], '--session-id');
  assert.match(o.argv[2], /^[0-9a-f-]{36}$/);
  assert.deepEqual(o.argv.slice(3), ['--model', 'haiku', '--effort', 'low']);
  assert.equal(r.command, `claude --session-id ${o.argv[2]} --model haiku --effort low`);
  const [p] = await w.svc.request('member.pending');
  assert.equal(p.sessionId, o.argv[2]);
  assert.equal(p.persona, 'revisor');
});

test('newMember: a pasta escolhida vale; sem pasta aberta nem escolhida, ou com ela sumida, recusa', async () => {
  const w = world();
  const groupId = group(w);
  assert.equal((await w.svc.request('member.new', { groupId, cwd: '/outra' })).ok, true);
  assert.equal(w.opened[0].folder, '/outra');
  assert.deepEqual(await w.svc.request('member.new', { groupId, cwd: '/sumiu' }), { error: T.noFolder });
  w.svc.snap = w.snap([]); // ninguém do grupo aberto
  assert.deepEqual(await w.svc.request('member.new', { groupId }), { error: T.noFolder });
  assert.deepEqual(await w.svc.request('member.new', { groupId: 'g_naoexiste' }), { error: 'o grupo não existe mais' });
  // o memberCommand recusa o que não serve (o esforço que o Codex não tem)
  assert.deepEqual(await w.svc.request('member.new', { groupId, agent: 'codex', effort: 'ultracode', cwd: '/outra' }), { error: 'o Codex não tem o esforço ultracode' });
});

test('o membro entra no grupo quando a sessão do uuid aparece: com a persona, e todos recebem o aviso', async () => {
  const w = world();
  const groupId = group(w);
  await w.svc.request('member.new', { groupId, agent: 'claude', persona: 'revisor', temp: true });
  const id = w.opened[0].argv[2];
  // um retrato sem ela: nada muda
  w.svc.publish(w.snap([sess('lead'), sess('b')]));
  assert.equal(w.eng.data.groups[0].members.length, 2);
  w.svc.publish(w.snap([sess('lead'), sess('b'), sess(id, { cwd: '/work' })]));
  const g = w.eng.data.groups[0];
  assert.equal(g.members.length, 3);
  const m = g.members.find((x) => x.sessionId === id);
  assert.equal(m.persona, 'revisor');
  assert.equal(m.temp, true);
  // um aviso a cada membro (o grupo mudou) e a persona ao novo, pela fila do motor
  const jobs = w.eng.data.jobs;
  assert.equal(jobs.filter((j) => j.source?.what === 'announce').length, 3);
  assert.ok(jobs.some((j) => j.sessionId === id && j.source?.what === 'persona' && /Revisor de código/.test(j.action.text)));
  assert.deepEqual(await w.svc.request('member.pending'), []);
});

test('nos outros agentes, entra a sessão nova que roda num terminal que não existia antes', async () => {
  const w = world({ terminals: [{ address: 't1' }, { address: 't2' }] });
  const groupId = group(w);
  w.svc.snap.sessions.push(sess('velha', { agent: 'codex', cwd: '/work', where: { terminal: 't2' } }));
  w.svc.snap = w.snap(w.svc.snap.sessions);
  const r = await w.svc.request('member.new', { groupId, agent: 'codex', model: 'gpt-6.1-sol' });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(w.opened[0].argv, ['codex', '--no-daemon', '-m', 'gpt-6.1-sol']);
  // aparecem duas do Codex na mesma pasta: uma num terminal antigo, outra no novo (t9)
  w.app.terminals.push({ address: 't9' });
  w.svc.publish(w.snap([sess('lead'), sess('b'), sess('velha', { agent: 'codex', cwd: '/work', where: { terminal: 't2' } }), sess('cx2', { agent: 'codex', cwd: '/work', where: { terminal: 't1' } }), sess('cx9', { agent: 'codex', cwd: '/work', where: { terminal: 't9' } })]));
  const g = w.eng.data.groups[0];
  assert.ok(g.members.some((m) => m.sessionId === 'cx9'));
  assert.ok(!g.members.some((m) => m.sessionId === 'cx2' || m.sessionId === 'velha'));
});

test('findJoin: sem terminal novo, a da mesma pasta (o Electron); a que já está num grupo não conta', () => {
  const j = { agent: 'codex', cwd: '/work', known: new Set(['a']), before: new Set(['t1']) };
  const groups = [{ members: [{ sessionId: 'emgrupo' }] }];
  const list = [sess('a', { agent: 'codex' }), sess('emgrupo', { agent: 'codex' }), sess('claude1'), sess('ok', { agent: 'codex', cwd: 'C:\\Work\\' })];
  assert.equal(findJoin(j, list, groups, () => 't1')?.id, undefined);
  // `C:\Work\` e `c:/work` são a mesma pasta
  assert.equal(findJoin({ ...j, cwd: 'c:/work' }, list, groups, () => 't1')?.id, 'ok');
  assert.equal(findJoin({ sessionId: 'claude1' }, list, groups)?.id, 'claude1');
});

test('quem não aparece em 3 min sai da fila (e o log diz)', async () => {
  const w = world();
  const groupId = group(w);
  await w.svc.request('member.new', { groupId });
  w.app.t += JOIN_TIMEOUT_MS - 1000;
  w.svc.publish(w.snap([sess('lead'), sess('b')]));
  assert.equal((await w.svc.request('member.pending')).length, 1);
  w.app.t += 2000;
  w.svc.publish(w.snap([sess('lead'), sess('b')]));
  assert.deepEqual(await w.svc.request('member.pending'), []);
  assert.ok(w.svc.logs.some((l) => /não apareceu em 3 min/.test(l)));
});

test('o pedido do líder: a tarefa vai ao membro novo em nome dele, pelo correio (G3)', async () => {
  const w = world();
  const groupId = group(w);
  const sent = [];
  w.svc.relay = { sendAs: (me, to, text) => (sent.push({ me: me.id, to, text }), { ok: true }), timeline: () => [] };
  await w.svc.members.newMember({ groupId, agent: 'claude', persona: 'revisor', temp: true, task: 'revise o diff do login e mande os achados', from: 'lead' });
  const id = w.opened[0].argv[2];
  w.svc.publish(w.snap([sess('lead'), sess('b'), sess(id, { peer: 'ajudante-x' })]));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].me, 'lead');
  assert.equal(sent[0].to, 'ajudante-x');
  assert.match(sent[0].text, /^Você é um ajudante temporário: .*A sua tarefa: revise o diff do login/);
});

test('o Antigravity troca de modelo depois de entrar (o `after` vira um session.action)', async () => {
  const w = world();
  const groupId = group(w);
  await w.svc.request('member.new', { groupId, agent: 'agy', model: 'flash', cwd: '/agy' });
  assert.deepEqual(w.opened[0].argv, ['agy']);
  w.svc.publish(w.snap([sess('lead'), sess('b'), sess('ag1', { agent: 'agy', cwd: '/agy' })]));
  assert.ok(w.eng.data.groups[0].members.some((m) => m.sessionId === 'ag1'));
  assert.ok(w.eng.data.jobs.some((j) => j.sessionId === 'ag1' && j.action.kind === 'model' && j.action.model === 'flash'));
});

test('no espelho e no parado nada abre: a edição de grupos é do Electron', async () => {
  for (const mode of ['mirror', 'parked']) {
    const w = world({ mode });
    const groupId = group(w);
    assert.deepEqual(await w.svc.request('member.new', { groupId }), { error: T.mirror });
    assert.equal(w.opened.length, 0);
  }
});

test('na prova: com o coreCall (R1), abre pelo terminal.run com o TERMINUS_DATA_DIR, os rótulos e o MCP dela', async () => {
  const calls = [];
  const w = world({ coreCall: async (method, params) => (calls.push({ method, params }), { address: 't7' }), config: { mcpConfig: 'C:/prova/mcp-terminus.json' } });
  const groupId = group(w);
  const r = await w.svc.request('member.new', { groupId, model: 'haiku' });
  assert.equal(r.ok, true, r.error);
  assert.equal(w.opened.length, 0);
  assert.equal(calls.length, 1);
  const { method, params } = calls[0];
  assert.equal(method, 'terminal.run');
  assert.deepEqual(params.env, { TERMINUS_DATA_DIR: w.dir });
  assert.equal(params.cwd, '/work');
  assert.equal(params.keep, true);
  assert.equal(params.labels['herdr.space'], 'sp-grupo');
  assert.match(params.labels['herdr.tab'], /^tb[0-9a-f]{32}$/);
  assert.deepEqual(params.argv.slice(-4), ['--model', 'haiku', '--mcp-config', 'C:/prova/mcp-terminus.json']);
  // a aba adotada nasce com um número: ganha o nome quando aparece
  w.svc.publish(w.snap([sess('lead'), sess('b')]));
  assert.equal(w.ran.length, 0);
  w.app.spaces = [{ id: 'sp-grupo', tabs: [{ id: params.labels['herdr.tab'] }] }];
  w.svc.publish(w.snap([sess('lead'), sess('b')]));
  assert.deepEqual(w.ran, [{ command: 'tab.rename', args: { id: params.labels['herdr.tab'], name: 'Equipe · membro' } }]);
});

test('na prova sem o coreCall: abre pelo tab.new, sem o ambiente, e o log avisa uma vez', async () => {
  const w = world();
  const groupId = group(w);
  await w.svc.request('member.new', { groupId });
  await w.svc.request('member.new', { groupId });
  assert.equal(w.opened.length, 2);
  assert.equal(w.svc.logs.filter((l) => /sem o coreCall/.test(l)).length, 1);
});

test('o espaço do grupo: o do G2; sem ele, o do terminal do líder pelo rótulo herdr.space', () => {
  const svc = fakeSvc({ snap: { sessions: [sess('lead', { where: { terminal: 't1' } }), sess('b', { where: { terminal: 't2' } })] } });
  const g = { id: 'g1', leader: 'lead', members: [{ sessionId: 'lead' }, { sessionId: 'b' }] };
  const terms = [{ address: 't1', labels: { 'herdr.space': 'spA' } }, { address: 't2', labels: ['herdr.space=spB'] }];
  assert.equal(groupSpaceOf(svc, g, terms), 'spA');
  assert.equal(groupSpaceOf(svc, { ...g, leader: null }, terms), 'spA');
  svc.groupSpace = () => 'spG';
  assert.equal(groupSpaceOf(svc, g, terms), 'spG');
  assert.equal(labelOf(terms[1], 'herdr.space'), 'spB');
});

test('o formulário: a persona sugere o modelo e o esforço; o Haiku não tem esforço; a rápida nasce temporária', () => {
  const revisor = PERSONAS.find((p) => p.id === 'revisor');
  const docs = PERSONAS.find((p) => p.id === 'docs');
  assert.deepEqual(recommend('claude', revisor), { model: 'opus', effort: 'high' });
  assert.deepEqual(recommend('claude', docs), { model: 'haiku', effort: '' });
  assert.deepEqual(recommend('codex', revisor), { model: 'gpt-6.1-sol', effort: 'high' });
  assert.deepEqual(memberEfforts('claude', 'haiku'), []);
  assert.ok(memberEfforts('codex', 'default').includes('ultra'));
  assert.ok(!memberEfforts('claude', 'opus').includes('ultra'));
  assert.equal(memberModels('agy')[1][0], 'argon');
  const st = { agent: 'claude', persona: '', model: 'default', effort: '', temp: false, tempTouched: false };
  choose(st, { persona: 'revisor' }, PERSONAS);
  assert.deepEqual([st.model, st.effort, st.temp], ['opus', 'high', true]);
  st.tempTouched = true;
  st.temp = false;
  choose(st, { agent: 'codex' }, PERSONAS);
  assert.deepEqual([st.agent, st.model, st.temp], ['codex', 'gpt-6.1-sol', false]);
  assert.deepEqual(payloadOf('g1', st), { groupId: 'g1', agent: 'codex', model: 'gpt-6.1-sol', effort: 'high', persona: 'revisor', cwd: null, temp: false });
});
