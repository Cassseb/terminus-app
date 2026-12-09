// Terminus: a parte `roles` do pacote G5 (defaults/mods/terminus/units/roles-core.js): o `writeRoles` do Electron
// sobre o disco do Node. O papel de cada membro em `<dados>/papeis/<sid>.json` (o mesmo texto de lib/roles.js, que
// o gancho do Claude Code imprime), só o que mudou, os órfãos fora (na abertura e de quem saiu), e nada no espelho.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRoles, wantedRoles, roleName, TOMBSTONE } from '../defaults/mods/terminus/units/roles-core.js';
import { roleOf, roleFile } from '../defaults/mods/terminus/lib/roles.js';
import { tmpDir, modes, pathsFor, fakeIo, fakeSvc, withAutomation, sess, sha } from './g5-fakes.mjs';

/** Um mundo com o motor (G1 de verdade), o serviço e a parte dos papéis. */
function world({ mode = 'owner', remove } = {}) {
  const dir = tmpDir();
  const paths = pathsFor(dir);
  const io = fakeIo(paths);
  const svc = fakeSvc({ mode: mode === 'owner' ? modes.owner(dir) : modes[mode](), io });
  const { eng, snap } = withAutomation(svc, dir);
  svc.personas = { custom: () => [] };
  const removed = [];
  const roles = createRoles(svc, {
    remove:
      remove ??
      (async (file) => {
        removed.push(path.basename(file));
        fs.rmSync(file, { force: true });
      }),
  });
  const save = (g) => eng.apply('group.save', { announce: false, ...g }, svc.snap ?? snap([]), Date.now());
  return { dir, paths, io, svc, eng, snap, roles, removed, save };
}

const roleText = (w, id) => {
  const f = path.join(w.paths.roles, roleName(id));
  return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
};

test('wantedRoles: o mesmo texto do Electron (roleFile de roleOf) para cada membro, com a persona e o líder no ar', () => {
  const w = world();
  w.svc.snap = w.snap([sess('lead'), sess('b')]);
  w.save({ name: 'Equipe', members: [{ sessionId: 'lead', peer: 'lead' }, { sessionId: 'b', peer: 'b', persona: 'revisor' }], leader: 'lead' });
  const s = w.snap([sess('lead'), sess('b')]);
  const want = wantedRoles(s, []);
  assert.deepEqual([...want.keys()].sort(), ['b', 'lead']);
  const g = s.automation.groups[0];
  const online = new Set(['lead', 'b']);
  assert.equal(want.get('b'), JSON.stringify(roleFile(roleOf(g, 'b', { online, personas: [], linked: [] }))));
  const b = JSON.parse(want.get('b'));
  assert.equal(b.v, 1);
  assert.equal(b.role, 'member');
  assert.equal(b.persona, 'revisor');
  assert.equal(b.leaderOnline, true);
  assert.match(b.card, /MEMBRO do grupo “Equipe”/);
  assert.match(b.card, /Revisor de código/);
  const lead = JSON.parse(want.get('lead'));
  assert.equal(lead.role, 'leader');
  assert.equal(lead.persona, 'lider');
  // o líder fechado: o membro volta a perguntar ao dono
  assert.equal(JSON.parse(wantedRoles(w.snap([sess('b')]), []).get('b')).leaderOnline, false);
});

test('wantedRoles: os grupos ligados entram no papel (o líder de lá, se está no ar)', () => {
  const w = world();
  w.svc.snap = w.snap([sess('a1'), sess('a2'), sess('b1')]);
  const ga = w.save({ name: 'A', members: [{ sessionId: 'a1', peer: 'a1' }, { sessionId: 'a2', peer: 'a2' }], leader: 'a1' }).id;
  const gb = w.save({ name: 'B', members: [{ sessionId: 'b1', peer: 'b1' }], leader: 'b1' }).id;
  w.eng.apply('link.save', { a: ga, b: gb, mode: 'leaders' }, w.svc.snap, Date.now());
  const lead = JSON.parse(wantedRoles(w.snap([sess('a1'), sess('a2'), sess('b1')]), []).get('a1'));
  assert.match(lead.card, /ligado ao grupo “B”/);
  assert.match(lead.card, /@b1/);
});

test('no dono: grava o papel de cada membro, só o que mudou, e tira o de quem saiu', async () => {
  const w = world();
  w.svc.snap = w.snap([sess('lead'), sess('b')]);
  const id = w.save({ name: 'Equipe', members: [{ sessionId: 'lead', peer: 'lead' }, { sessionId: 'b', peer: 'b' }], leader: 'lead' }).id;
  w.svc.publish(w.snap([sess('lead'), sess('b')]));
  await w.svc.runTasks();
  assert.equal(JSON.parse(roleText(w, 'b')).role, 'member');
  assert.equal(JSON.parse(roleText(w, 'lead')).role, 'leader');
  const n = w.io.writes.length;
  // o mesmo retrato: nada se grava de novo
  w.svc.publish(w.snap([sess('lead'), sess('b')]));
  await w.svc.runTasks();
  assert.equal(w.io.writes.length, n);
  // a persona do membro muda: só o arquivo dele
  w.save({ id, name: 'Equipe', members: [{ sessionId: 'lead', peer: 'lead' }, { sessionId: 'b', peer: 'b', persona: 'testes' }], leader: 'lead' });
  w.svc.publish(w.snap([sess('lead'), sess('b')]));
  await w.svc.runTasks();
  assert.deepEqual(w.io.writes.slice(n).map((x) => path.basename(x.path)), ['b.json']);
  assert.equal(JSON.parse(roleText(w, 'b')).persona, 'testes');
  // b sai do grupo: o papel dele sai; o líder fica sozinho
  w.save({ id, name: 'Equipe', members: [{ sessionId: 'lead', peer: 'lead' }], leader: 'lead' });
  w.svc.publish(w.snap([sess('lead'), sess('b')]));
  await w.svc.runTasks();
  assert.equal(roleText(w, 'b'), null);
  assert.ok(w.removed.includes('b.json'));
  assert.equal(JSON.parse(roleText(w, 'lead')).role, 'solo');
});

test('na abertura: os papéis de grupos que não existem mais saem; o de quem está no grupo é refeito', async () => {
  const w = world();
  fs.mkdirSync(w.paths.roles, { recursive: true });
  fs.writeFileSync(path.join(w.paths.roles, 'orfao.json'), '{"v":1,"card":"velho"}');
  fs.writeFileSync(path.join(w.paths.roles, 'b.json'), '{"v":1,"card":"velho"}');
  w.svc.snap = w.snap([sess('lead'), sess('b')]);
  w.save({ name: 'Equipe', members: [{ sessionId: 'lead', peer: 'lead' }, { sessionId: 'b', peer: 'b' }], leader: 'lead' });
  w.svc.publish(w.snap([sess('lead'), sess('b')]));
  await w.svc.runTasks();
  assert.deepEqual(fs.readdirSync(w.paths.roles).sort(), ['b.json', 'lead.json']);
  assert.equal(JSON.parse(roleText(w, 'b')).role, 'member');
});

test('sem conseguir apagar, o papel fica vazio ({"v":0}): o gancho não imprime nada', async () => {
  const w = world({ remove: async () => {} }); // o `del` que sai com 0 sem apagar
  w.svc.snap = w.snap([sess('lead'), sess('b')]);
  const id = w.save({ name: 'Equipe', members: [{ sessionId: 'lead', peer: 'lead' }, { sessionId: 'b', peer: 'b' }], leader: 'lead' }).id;
  w.svc.publish(w.snap([sess('lead'), sess('b')]));
  await w.svc.runTasks();
  w.save({ id, name: 'Equipe', members: [{ sessionId: 'lead', peer: 'lead' }], leader: 'lead' });
  w.svc.publish(w.snap([sess('lead'), sess('b')]));
  await w.svc.runTasks();
  assert.equal(roleText(w, 'b'), TOMBSTONE);
});

test('no espelho (o Electron grava os papéis dele) e no parado, nada se grava', async () => {
  for (const mode of ['mirror', 'parked']) {
    const w = world({ mode });
    fs.mkdirSync(w.paths.roles, { recursive: true });
    const orphan = path.join(w.paths.roles, 'orfao.json');
    fs.writeFileSync(orphan, '{"v":1}');
    const before = sha(orphan);
    w.svc.snap = w.snap([sess('lead'), sess('b')]);
    w.save({ name: 'Equipe', members: [{ sessionId: 'lead', peer: 'lead' }, { sessionId: 'b', peer: 'b' }], leader: 'lead' });
    w.svc.publish(w.snap([sess('lead'), sess('b')]));
    await w.svc.runTasks();
    assert.deepEqual(fs.readdirSync(w.paths.roles), ['orfao.json']);
    assert.equal(sha(orphan), before);
    assert.equal(w.io.writes.length, 0);
    assert.deepEqual(w.removed, []);
  }
});

test('sem os grupos do G1 no retrato (o motor ainda lendo), nada se apaga', async () => {
  const w = world();
  fs.mkdirSync(w.paths.roles, { recursive: true });
  fs.writeFileSync(path.join(w.paths.roles, 'b.json'), '{"v":1,"card":"de antes"}');
  w.svc.publish({ sessions: [sess('b')] });
  await w.svc.runTasks();
  assert.deepEqual(fs.readdirSync(w.paths.roles), ['b.json']);
  assert.deepEqual(w.removed, []);
});

test('o nome do arquivo é o do gancho: só letras, números e hífen', () => {
  assert.equal(roleName('ab-12_c/../x'), 'ab-12_cx.json');
});
