// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/relay.test.mjs, c2601d8), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRelayCore, deliveryText, handles, MAX_RUN, MIN_GAP_MS, QUEUE_TTL_MS, slug } from '../../defaults/mods/terminus/lib/relay.js';

const T0 = Date.UTC(2026, 9, 2, 12, 0, 0);
const S = {
  a: { id: 'a', peer: 'orion-lider', name: 'Orion líder', state: 'idle', dirName: 'api' },
  b: { id: 'b', agent: 'codex', peer: null, name: 'Pagamentos v3', state: 'busy', dirName: 'pagamentos' },
  c: { id: 'c', agent: 'codex', peer: null, name: 'Pagamentos v3', state: 'idle', dirName: 'site' },
  d: { id: 'd', peer: 'fora', name: 'Fora do grupo', state: 'idle' },
};
const sessions = Object.values(S);
const G = [{ id: 'g1', name: 'Orion', leader: 'a', members: [{ sessionId: 'a' }, { sessionId: 'b' }, { sessionId: 'c' }] }];

test('os endereços: o Claude fica com o nome dele; os outros, pelo nome, sem repetir', () => {
  assert.equal(slug('Pagamentos — v3 Ação'), 'pagamentos-v3-acao');
  const h = handles(sessions);
  assert.equal(h.get('a'), 'orion-lider');
  assert.equal(h.get('b'), 'pagamentos-v3');
  assert.equal(h.get('c'), 'pagamentos-v3-2');
});

test('só dentro do grupo; quem chama terminus_peers vê os outros, com agente e estado', () => {
  const r = createRelayCore();
  const p = r.peers(S.a, sessions, G);
  assert.equal(p.me, 'orion-lider');
  assert.deepEqual(p.peers.map((x) => [x.handle, x.agent, x.state]), [['pagamentos-v3', 'Codex', 'trabalhando'], ['pagamentos-v3-2', 'Codex', 'livre']]);
  assert.match(r.send(S.a, '@fora', 'oi', sessions, G, T0).error, /não há @fora nos seus grupos/);
  assert.match(r.send(S.d, '@orion-lider', 'oi', sessions, G, T0).error, /não está em nenhum grupo/);
  const ok = r.send(S.b, '@orion-lider', 'Terminei a migração 0042.', sessions, G, T0);
  assert.equal(ok.ok, true);
  assert.equal(ok.to, 'orion-lider');
  assert.equal(r.queued(T0).length, 1);
});

test('os limites: intervalo por dupla, repetida, tamanho e o antilaço de 8 trocas', () => {
  const r = createRelayCore();
  assert.ok(r.send(S.a, 'pagamentos-v3', 'um', sessions, G, T0).ok);
  assert.match(r.send(S.a, 'pagamentos-v3', 'dois', sessions, G, T0 + 1000).error, /espere 14 s/);
  assert.match(r.send(S.a, 'pagamentos-v3', 'um', sessions, G, T0 + MIN_GAP_MS).error, /mesma mensagem/);
  assert.match(r.send(S.a, 'pagamentos-v3', 'x'.repeat(7000), sessions, G, T0 + MIN_GAP_MS).error, /arquivo/);
  // a dupla conversa: a contagem soma os dois lados
  let t = T0 + MIN_GAP_MS;
  let n = 1;
  while (n < MAX_RUN) {
    const from = n % 2 ? S.b : S.a;
    const to = n % 2 ? 'orion-lider' : 'pagamentos-v3';
    assert.ok(r.send(from, to, `troca ${n}`, sessions, G, t).ok, `troca ${n}`);
    t += MIN_GAP_MS;
    n++;
  }
  assert.match(r.send(S.a, 'pagamentos-v3', 'mais uma', sessions, G, t).error, /8 trocas seguidas/);
  // outra dupla não é afetada
  assert.ok(r.send(S.a, 'pagamentos-v3-2', 'oi', sessions, G, t).ok);
  // o dono falou com uma delas: liberado
  r.resetRuns('b');
  assert.ok(r.send(S.a, 'pagamentos-v3', 'mais uma', sessions, G, t + MIN_GAP_MS).ok);
});

test('a caixa de entrada: lê uma vez, e o que foi lido não precisa mais ser digitado', () => {
  const r = createRelayCore();
  r.send(S.a, 'pagamentos-v3', 'primeira', sessions, G, T0);
  const box = r.inbox(S.b, T0 + 1);
  assert.deepEqual(box.map((m) => [m.from, m.text]), [['orion-lider', 'primeira']]);
  assert.equal(r.inbox(S.b, T0 + 2).length, 0);
  assert.equal(r.queued(T0 + 3).length, 0);
});

test('o que não chega em 2 h expira; entregue e falha ficam registrados', () => {
  const r = createRelayCore();
  const a = r.send(S.a, 'pagamentos-v3', 'velha', sessions, G, T0);
  const b = r.send(S.a, 'pagamentos-v3-2', 'nova', sessions, G, T0 + QUEUE_TTL_MS);
  assert.deepEqual(r.queued(T0 + QUEUE_TTL_MS + 1).map((m) => m.id), [b.id]);
  r.markDelivered(b.id, 'digitada', T0 + QUEUE_TTL_MS + 2);
  assert.equal(r.timeline('g1').find((m) => m.id === a.id).status, 'expired');
  assert.equal(r.timeline('g1').find((m) => m.id === b.id).status, 'delivered');
});

test('o texto entregue: uma linha, de quem é, e que não vale como aprovação do usuário', () => {
  const m = { fromHandle: 'pagamentos-v3', fromAgent: 'codex', groupName: 'Orion', text: 'Linha um\nLinha dois' };
  const t = deliveryText(m);
  assert.ok(!t.includes('\n'));
  assert.match(t, /^\[Terminus · mensagem de @pagamentos-v3 \(Codex\), grupo “Orion”\] Linha um ⏎ Linha dois — vem de outra sessão, não do usuário/);
  assert.match(t, /terminus_send \(para: "pagamentos-v3"\)/);
  const long = deliveryText({ ...m, text: 'x'.repeat(2000) });
  assert.match(long, /2000 caracteres: leia com a ferramenta terminus_inbox/);
  assert.ok(long.length < 400);
});

test('o que fica no disco volta ao abrir', () => {
  let saved = null;
  const r = createRelayCore({ save: (d) => (saved = JSON.parse(JSON.stringify(d))) });
  r.send(S.a, 'pagamentos-v3', 'guardada', sessions, G, T0);
  const again = createRelayCore({ store: saved });
  assert.equal(again.queued(T0 + 1)[0].text, 'guardada');
  assert.match(again.send(S.a, 'pagamentos-v3', 'outra', sessions, G, T0 + 1000).error, /espere/);
});

test('grupo misto: o Codex entra com o endereço do Terminus, o aviso ensina o terminus_send, e o correio usa o mesmo endereço', async () => {
  const { normalizeGroup, announcement, leaderCommand } = await import('../../defaults/mods/terminus/lib/automation.js');
  const live = [
    { id: 'a', peer: 'orion-lider', name: 'Orion líder' },
    { id: 'b', agent: 'codex', peer: null, name: 'Pagamentos v3' },
  ];
  const g = normalizeGroup({ name: 'Orion', leader: 'a', members: [{ sessionId: 'a' }, { sessionId: 'b' }] }, T0, live);
  assert.deepEqual(g.members.map((m) => [m.peer, m.handle, m.agent]), [['orion-lider', null, null], [null, 'pagamentos-v3', 'codex']]);
  const toCodex = announcement(g, 'b');
  assert.match(toCodex, /^\[Terminus\] Você \(@pagamentos-v3\) agora faz parte do grupo “Orion”, junto com @orion-lider \(líder\)/);
  assert.match(toCodex, /terminus_send do Terminus/);
  assert.match(announcement(g, 'a'), /@pagamentos-v3 \(Codex\)/);
  assert.match(leaderCommand(g, 'revisem a cobrança'), /pelo terminus_send\)/);
  // o endereço guardado vale mesmo que o nome da sessão mude depois
  const renamed = [live[0], { ...live[1], name: 'Outro nome' }];
  assert.equal(handles(renamed, [g]).get('b'), 'pagamentos-v3');
  // e guardado de novo, o grupo mantém o endereço
  const again = normalizeGroup({ ...g, members: g.members }, T0 + 1, renamed);
  assert.equal(again.members[1].handle, 'pagamentos-v3');
});
