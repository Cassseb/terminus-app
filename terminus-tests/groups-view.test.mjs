// Terminus: a caixa dos grupos no painel no que é puro (defaults/mods/terminus/view/groups-calc.js,
// pacote G1) — as sessões juntas por grupo (o líder primeiro, os fora do ar no lugar, as "Sem grupo"
// depois), a busca, o resumido e o oculto (as do Groups.tsx do Electron), a cor do grupo no tema, o
// cabeçalho, por que o comando geral não vai e o "na fila: …" — e os textos nas duas línguas.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupSections, panelSections, groupColorKey, groupColor, headerFacts, commandBlock, commandWhyText, queueChip, foldAll } from '../defaults/mods/terminus/view/groups-calc.js';
import { byLanguage } from '../defaults/mods/terminus/texts/groups.js';
import { GROUP_COLORS } from '../defaults/mods/terminus/lib/automation.js';

const { pt, en } = byLanguage;

const sess = (id, extra = {}) => ({ id, name: `sessão ${id}`, peer: id, state: 'idle', pending: null, dirName: 'repo', where: { terminal: `t-${id}` }, ...extra });
/** Um grupo como o `view` do motor o entrega (com o roster). */
function group(id, name, memberIds, { leader = null, view, links = [], color = 'teal', sessions = [] } = {}) {
  const members = memberIds.map((sid) => ({ sessionId: sid, peer: sid, handle: null }));
  return {
    id,
    name,
    color,
    leader,
    members,
    ...(view ? { view } : {}),
    links,
    roster: members.map((m) => {
      const s = sessions.find((x) => x.id === m.sessionId) ?? null;
      return { sessionId: m.sessionId, peer: m.peer, handle: null, agent: null, name: s?.name ?? m.peer, online: Boolean(s), state: s?.state ?? null, leader: leader === m.sessionId };
    }),
  };
}

test('as seções: cada grupo com as suas (o líder primeiro), os fora do ar à parte, e depois as sem grupo', () => {
  const sessions = [sess('a'), sess('b'), sess('c'), sess('x')];
  const g1 = group('g_1', 'Um', ['a', 'b', 'z'], { leader: 'b', sessions });
  const g2 = group('g_2', 'Dois', ['c'], { sessions });
  const secs = groupSections(sessions, [g1, g2]);
  assert.deepEqual(secs.map((s) => [s.group?.name ?? null, s.sessions.map((x) => x.id), s.offline.map((m) => m.sessionId)]), [
    ['Um', ['b', 'a'], ['z']],
    ['Dois', ['c'], []],
    [null, ['x'], []],
  ]);
  // sem grupo nenhum: a lista de sempre
  assert.deepEqual(groupSections(sessions, []), [{ group: null, sessions, offline: [] }]);
});

test('o painel: o oculto vai para o rodapé (com quantos esperam você) e o resumido mostra só quem espera você', () => {
  const sessions = [sess('a', { pending: { kind: 'question' } }), sess('b'), sess('c', { state: 'waiting' }), sess('d')];
  const open = group('g_1', 'Aberto', ['a', 'b'], { sessions });
  const compact = group('g_2', 'Resumido', ['b2', 'c', 'q'], { view: 'compact', sessions });
  const hidden = group('g_3', 'Oculto', ['d'], { view: 'hidden', sessions });
  const { shown, hidden: foot } = panelSections(groupSections(sessions, [open, compact, hidden]), '');
  assert.deepEqual(shown.map((s) => [s.group?.name ?? null, s.compact, s.sessions.map((x) => x.id), s.offline.length]), [
    ['Aberto', false, ['a', 'b'], 0],
    ['Resumido', true, ['c'], 0],
  ]);
  assert.deepEqual(foot.map((h) => [h.group.name, h.waiting]), [['Oculto', 0]]);
});

test('a busca: o nome do grupo (ou de um ligado) traz o grupo inteiro; senão só as sessões que batem; os ocultos entram marcados; sem acento', () => {
  const sessions = [sess('a', { name: 'Revisão' }), sess('b', { name: 'Front' }), sess('c', { name: 'API' })];
  const g1 = group('g_1', 'Pagamentos', ['a', 'b'], { sessions, links: [{ id: 'l_1', groupId: 'g_2', name: 'Logística', mode: 'leaders', color: 'blue' }] });
  const g2 = group('g_2', 'Logística', ['c', 'z'], { view: 'hidden', sessions });
  const secs = groupSections(sessions, [g1, g2]);
  const byName = panelSections(secs, 'pagam');
  assert.deepEqual(byName.shown.map((s) => [s.group.name, s.sessions.map((x) => x.id)]), [['Pagamentos', ['a', 'b']]]);
  const linked = panelSections(secs, 'logistica');
  assert.deepEqual(linked.shown.map((s) => [s.group.name, s.hiddenMatch]), [['Pagamentos', false], ['Logística', true]], 'o ligado traz o grupo; o oculto entra marcado');
  const one = panelSections(secs, 'revisao');
  assert.deepEqual(one.shown.map((s) => [s.group.name, s.sessions.map((x) => x.id)]), [['Pagamentos', ['a']]]);
  const off = panelSections(secs, 'z');
  assert.deepEqual(off.shown.map((s) => [s.group.name, s.offline.map((m) => m.sessionId)]), [['Logística', ['z']]]);
  assert.deepEqual(panelSections(secs, 'nada disso').shown, []);
  assert.equal(panelSections(secs, 'x').hidden.length, 0, 'com busca não há rodapé dos ocultos');
});

test('a cor do grupo sai do tema, pela cor de terminal do terminal-look (3.7)', () => {
  assert.deepEqual(Object.fromEntries(GROUP_COLORS.map((c) => [c, groupColorKey(c)])), { teal: 'ansi6', violet: 'ansi5', amber: 'ansi3', pink: 'ansi1', blue: 'ansi4', lime: 'ansi2' });
  assert.equal(groupColorKey('roxo'), null);
  const t = { accent: '#acc', ansi6: '#0ff' };
  assert.equal(groupColor(t, 'teal'), '#0ff');
  assert.equal(groupColor(t, 'roxo'), '#acc');
});

test('o cabeçalho: no ar, o líder, e quantos esperam e trabalham', () => {
  const sessions = [sess('a', { state: 'busy' }), sess('b', { pending: { kind: 'plan' } })];
  const g = group('g_1', 'Um', ['a', 'b', 'c'], { leader: 'a', sessions });
  const f = headerFacts(g, sessions);
  assert.deepEqual({ leader: f.leader.sessionId, online: f.online, total: f.total, allOnline: f.allOnline, waiting: f.waiting, busy: f.busy }, { leader: 'a', online: 2, total: 3, allOnline: false, waiting: 1, busy: 1 });
  assert.equal(pt.online(f.online, f.total), '2 de 3 no ar');
  assert.equal(pt.sessions(1), '1 sessão');
  assert.equal(en.sessions(2), '2 sessions');
});

test('o comando geral diz por que não vai: sem líder, líder fora do ar, parado, e no espelho o líder fora das abas', () => {
  const sessions = [sess('a'), sess('b', { where: null })];
  const noLeader = group('g_1', 'Um', ['a'], { sessions });
  const offLeader = group('g_2', 'Dois', ['a', 'c'], { leader: 'c', sessions });
  const ok = group('g_3', 'Três', ['a', 'b'], { leader: 'a', sessions });
  const outside = group('g_4', 'Quatro', ['b'], { leader: 'b', sessions });
  assert.deepEqual(commandBlock(noLeader, { mode: 'owner', sessions }), { why: 'noLeader' });
  assert.deepEqual(commandBlock(offLeader, { mode: 'owner', sessions }), { why: 'leaderOffline', name: 'c' });
  assert.equal(commandBlock(ok, { mode: 'owner', sessions }), null);
  assert.equal(commandBlock(ok, { mode: 'mirror', sessions }), null, 'no espelho, o líder nas abas: vai');
  assert.deepEqual(commandBlock(outside, { mode: 'mirror', sessions }), { why: 'outside', name: 'sessão b' });
  assert.equal(commandBlock(outside, { mode: 'owner', sessions }), null, 'sendo o dono, o executor acha (ou diz)');
  assert.deepEqual(commandBlock(ok, { mode: 'parked', sessions }), { why: 'parked' });
  assert.deepEqual(commandBlock(ok, { mode: null, sessions }), { why: 'loading' });
  assert.match(commandWhyText(pt, { why: 'leaderOffline', name: 'zn-lider' }), /o líder \(zn-lider\) está fora do ar/);
  assert.match(commandWhyText(en, { why: 'noLeader' }), /no leader/);
  assert.equal(commandWhyText(pt, null), null);
});

test('o "na fila: …" da linha: uma ação, várias, o motivo da espera e a dica com todas', () => {
  assert.equal(queueChip(pt, []), null);
  assert.equal(queueChip(pt, undefined), null);
  assert.deepEqual(queueChip(pt, [{ label: '/compact', reason: 'espera a sessão terminar o que está fazendo' }]), {
    text: 'na fila: /compact',
    why: 'espera a sessão terminar o que está fazendo',
    tip: '/compact — espera a sessão terminar o que está fazendo',
  });
  const two = queueChip(pt, [{ label: 'aviso do grupo “X”', reason: null }, { label: '/compact', reason: 'x' }]);
  assert.equal(two.text, '2 ações na fila');
  assert.equal(two.why, null);
  assert.equal(two.tip, 'aviso do grupo “X”\n/compact — x');
  assert.equal(queueChip(en, [{ label: '/compact' }]).text, 'queued: /compact');
});

test('"Resumir todos" / "Abrir todos": só os grupos à vista, e o que o botão faz agora', () => {
  const a = { id: 'g_a' };
  const b = { id: 'g_b', view: 'compact' };
  const c = { id: 'g_c', view: 'hidden' };
  assert.deepEqual(foldAll([a, b, c]), { ids: ['g_a', 'g_b'], view: 'compact', anyOpen: true, any: true });
  assert.deepEqual(foldAll([b, c]), { ids: ['g_b'], view: 'open', anyOpen: false, any: true });
  assert.equal(foldAll([c]).any, false);
});

test('os textos: as mesmas chaves nas duas línguas, e as frases do Electron em português', () => {
  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(pt), keys(en));
  assert.deepEqual(keys(pt.commandWhy), keys(en.commandWhy));
  for (const k of keys(pt)) assert.equal(typeof pt[k], typeof en[k], k);
  assert.equal(pt.readOnly, 'quem manda agora é o Terminus (Electron)');
  assert.equal(pt.commandSent('zn-lider'), 'comando geral a caminho de zn-lider');
  assert.equal(pt.hiddenCount(1), '1 grupo oculto');
  assert.equal(pt.hiddenCount(3), '3 grupos ocultos');
  assert.equal(pt.search(4), 'Buscar entre 4 grupos e as sessões');
  assert.equal(pt.linkTip('B', 'leaders'), 'ligado ao grupo “B” — só os líderes se falam');
  assert.equal(pt.outsideTabs('x e y', true), 'x e y rodam fora das abas deste Terminus: quem manda nelas agora é o Terminus (Electron)');
});
