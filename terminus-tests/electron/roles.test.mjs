// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/roles.test.mjs, c2601d8), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { roleOf, roleCard, roleLine, roleFile, MAESTRO, ORCHESTRA_SKILL } from '../../defaults/mods/terminus/lib/roles.js';

const G = {
  name: 'Orion',
  leader: 'a',
  members: [
    { sessionId: 'a', peer: 'orion-lider' },
    { sessionId: 'b', peer: 'front' },
    { sessionId: 'c', peer: null, handle: 'pagamentos', agent: 'codex' },
  ],
};

test('o líder: o orquestrador, o único que pergunta ao dono, com a skill e o Maestro acima', () => {
  const r = roleOf(G, 'a');
  assert.equal(r.role, 'leader');
  const card = roleCard(r);
  assert.match(card, /^\[Terminus · o seu papel\] Você \(@orion-lider\) é o LÍDER do grupo “Orion”: o responsável direto e o orquestrador de @front \(Claude Code\) e @pagamentos \(Codex\)\./);
  assert.match(card, /Só você pergunta ao dono e só de você vêm as decisões/);
  assert.ok(card.includes(`a skill ${ORCHESTRA_SKILL}`));
  assert.ok(card.includes(`o ${MAESTRO}, o líder da máquina`));
  assert.match(roleLine(r), /Você é o líder do grupo “Orion”: só você pergunta ao dono e decide/);
});

test('o membro: as dúvidas vão ao líder; sem o líder aberto, volta a perguntar ao dono', () => {
  const r = roleOf(G, 'b', { online: ['a', 'b', 'c'] });
  assert.equal(r.role, 'member');
  assert.equal(r.leader, 'orion-lider');
  assert.equal(r.leaderOnline, true);
  const card = roleCard(r);
  assert.match(card, /Você \(@front\) é MEMBRO do grupo “Orion”; o líder é @orion-lider \(Claude Code\)\./);
  assert.match(card, /Não pergunte ao dono: mande as dúvidas e os pedidos de decisão ao líder pela terminus_send/);
  assert.match(card, /se o próprio dono falar direto com você no terminal, responda a ele/);
  assert.match(card, /Os outros do grupo: @pagamentos \(Codex\)\./);
  assert.match(roleLine(r), /dúvidas e decisões vão ao líder @orion-lider pela terminus_send, não ao dono/);
  // o líder fechado: o membro pergunta ao dono normalmente, e a linha de cada mensagem não cobra
  const off = roleOf(G, 'b', { online: ['b', 'c'] });
  assert.equal(off.leaderOnline, false);
  assert.match(roleCard(off), /O líder está fechado agora: até ele voltar, pergunte ao dono normalmente/);
  assert.equal(roleLine(off), null);
  // sem líder
  const none = roleOf({ ...G, leader: null }, 'b');
  assert.equal(none.role, 'member');
  assert.match(roleCard(none), /que está sem líder/);
});

test('sozinha no grupo, fora de grupo e o modo economia', () => {
  const solo = roleOf({ name: 'Só eu', leader: 'a', members: [{ sessionId: 'a', peer: 'eu' }] }, 'a');
  assert.equal(solo.role, 'solo');
  assert.match(roleCard(solo), /é, por enquanto, a única sessão do grupo “Só eu” e o líder dele/);
  assert.equal(roleLine(solo), null);
  assert.equal(roleOf(G, 'z'), null);
  assert.equal(roleCard(null), null);
  const eco = roleOf(G, 'a', { economy: true });
  assert.match(roleCard(eco), /O MODO ECONOMIA está ligado/);
  assert.match(roleLine(eco), /Modo economia ligado\.$/);
  // o arquivo que os ganchos leem
  const f = roleFile(roleOf(G, 'b'));
  assert.deepEqual(Object.keys(f), ['v', 'role', 'group', 'me', 'leader', 'leaderOnline', 'economy', 'persona', 'temp', 'card', 'line']);
  assert.equal(f.role, 'member');
});
