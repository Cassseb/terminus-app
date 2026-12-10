// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/links.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_LINKS, linkNotice, linkedTargets, linksOf, normalizeLink, withLinks } from '../../defaults/mods/terminus/lib/links.js';
import { createRelayCore, deliveryText, reachable } from '../../defaults/mods/terminus/lib/relay.js';
import { roleCard, roleLine, roleOf } from '../../defaults/mods/terminus/lib/roles.js';

const newId = (p, now) => `${p}_${now.toString(36)}`;
const A = { id: 'g_a', name: 'Front', leader: 'a1', members: [{ sessionId: 'a1', peer: 'front-lider' }, { sessionId: 'a2', peer: 'front-membro' }] };
const B = { id: 'g_b', name: 'API', leader: 'b1', members: [{ sessionId: 'b1', peer: 'api-lider' }, { sessionId: 'b2', peer: 'api-membro' }] };
const C = { id: 'g_c', name: 'Solo', leader: null, members: [{ sessionId: 'c1', peer: 'solo' }] };
const S = ['a1', 'a2', 'b1', 'b2', 'c1'].map((id) => ({ id, peer: [...A.members, ...B.members, ...C.members].find((m) => m.sessionId === id).peer, name: id, state: 'idle' }));

test('a ligação: dois grupos diferentes; ligar de novo troca o modo; o limite de ligações', () => {
  const l = normalizeLink({ a: 'g_a', b: 'g_b' }, [A, B], [], 1000, newId);
  assert.deepEqual(l, { id: 'l_rs', a: 'g_a', b: 'g_b', mode: 'leaders', createdAt: 1000 });
  assert.deepEqual(normalizeLink({ a: 'g_b', b: 'g_a', mode: 'all' }, [A, B], [l], 2000, newId), { ...l, mode: 'all' });
  assert.throws(() => normalizeLink({ a: 'g_a', b: 'g_a' }, [A], [], 1, newId), /ele mesmo/);
  assert.throws(() => normalizeLink({ a: 'g_a', b: 'g_x' }, [A], [], 1, newId), /não existe/);
  const many = Array.from({ length: MAX_LINKS }, (_, i) => ({ id: `l${i}`, a: 'g_a', b: `g_${i}` }));
  assert.throws(() => normalizeLink({ a: 'g_a', b: 'g_b' }, [A, B], many, 1, newId), /já está ligado a 6 grupos/);
  assert.deepEqual(linksOf('g_b', [l]), [{ id: 'l_rs', groupId: 'g_a', mode: 'leaders' }]);
  // o correio só vê a ligação de grupos que existem
  assert.equal(withLinks([A, B], [{ id: 'l', a: 'g_a', b: 'g_z', mode: 'all' }])[0].linked, undefined);
});

test('quem alcança quem: só os líderes no modo padrão; todos no "all"; quem está sozinho lidera', () => {
  assert.deepEqual(linkedTargets('a1', A, B, 'leaders'), ['b1']);
  assert.deepEqual(linkedTargets('a2', A, B, 'leaders'), []);
  assert.deepEqual(linkedTargets('a2', A, B, 'all'), ['b1', 'b2']);
  assert.deepEqual(linkedTargets('c1', C, A, 'leaders'), ['a1']);
  assert.deepEqual(linkedTargets('a1', A, { ...B, leader: null }, 'leaders'), []);
});

test('o correio cruza a ligação: o líder alcança o líder de lá, o membro não; a mensagem diz de qual grupo veio', () => {
  const groups = withLinks([A, B], [{ id: 'l1', a: 'g_a', b: 'g_b', mode: 'leaders' }]);
  const reach = (id) => reachable(S.find((s) => s.id === id), S, groups).map((x) => `${x.handle}${x.linked ? '*' : ''}`);
  assert.deepEqual(reach('a1'), ['front-membro', 'api-lider*']);
  assert.deepEqual(reach('a2'), ['front-lider']);
  assert.deepEqual(reach('b1'), ['api-membro', 'front-lider*']);
  const core = createRelayCore({ store: null, newId: () => 'm1' });
  const r = core.send(S[0], '@api-lider', 'O contrato do /login mudou: o token vem em data.token.', S, groups, 5000);
  assert.equal(r.ok, true);
  const m = core.data.messages[0];
  assert.equal(m.groupId, 'g_b');
  assert.equal(m.fromGroupId, 'g_a');
  assert.match(deliveryText(m), /^\[Terminus · mensagem de @front-lider \(Claude Code\), do grupo ligado “Front”\] O contrato/);
  // a conversa aparece nos dois grupos
  assert.equal(core.timeline('g_a').length, 1);
  assert.equal(core.timeline('g_b').length, 1);
  // o membro de lá não é alcançável pelo líder daqui
  assert.match(core.send(S[0], '@api-membro', 'oi', S, groups, 30_000).error, /não há @api-membro/);
  const peers = core.peers(S[0], S, groups);
  assert.deepEqual(peers.peers.map((p) => [p.handle, p.group, p.linked]), [['front-membro', 'Front', false], ['api-lider', 'API', true]]);
  // no modo "all", o membro alcança todos de lá
  const all = withLinks([A, B], [{ id: 'l1', a: 'g_a', b: 'g_b', mode: 'all' }]);
  assert.deepEqual(reachable(S[1], S, all).map((x) => x.handle), ['front-lider', 'api-lider', 'api-membro']);
});

test('o papel conta a ligação: o líder fala com o líder de lá; o membro vai pelo próprio líder', () => {
  const linked = [{ name: 'API', mode: 'leaders', leader: 'api-lider', leaderAgent: 'Codex', leaderOnline: true }];
  const lead = roleOf(A, 'a1', { linked });
  assert.match(roleCard(lead), /O seu grupo está ligado ao grupo “API” \(só os líderes se falam\): fale direto com o líder de lá, @api-lider \(Codex\), pela terminus_send/);
  assert.match(roleLine(lead), /Ligado a “API”: o líder de lá é alcançável pela terminus_send\./);
  const mem = roleOf(A, 'a2', { linked });
  assert.match(roleCard(mem), /o que cruzar os dois grupos vai pelo seu líder, que fala com o de lá\./);
  assert.doesNotMatch(roleLine(mem), /Ligado/);
  const memAll = roleOf(A, 'a2', { linked: [{ ...linked[0], mode: 'all' }] });
  assert.match(roleCard(memAll), /você alcança os de lá pela terminus_send/);
  // sozinha no grupo e ligada: a linha de cada mensagem lembra
  assert.match(roleLine(roleOf(C, 'c1', { linked })), /^\[Terminus\] Ligado a “API”/);
});

test('o aviso da ligação aos líderes: o modo, o líder de lá e o fim', () => {
  assert.match(linkNotice('on', A, B, 'leaders', 'api-lider'), /^\[Terminus · grupos ligados\] O seu grupo “Front” está ligado a “API”, cujo líder é @api-lider: você e o líder de lá se falam direto/);
  assert.match(linkNotice('on', A, B, 'all', null), /todas as sessões dos dois grupos se alcançam/);
  assert.match(linkNotice('off', A, B), /não está mais ligado a “API”/);
  assert.ok(!linkNotice('on', A, B, 'all', null).includes('\n'));
});
