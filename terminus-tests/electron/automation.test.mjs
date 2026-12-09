// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/automation.test.mjs, c2601d8), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateTriggers,
  pruneFired,
  describeTrigger,
  normalizeTrigger,
  normalizeGroup,
  announcement,
  leaderCommand,
  farewell,
  mention,
  sessionsInScope,
  normalizeSessionAction,
  effortsFor,
} from '../../defaults/mods/terminus/lib/automation.js';

const NOW = Date.UTC(2026, 8, 24, 15, 0, 0);
const sess = (id, extra = {}) => ({ id, peer: id, name: `sessão ${id}`, state: 'idle', since: NOW - 60_000, feedAt: NOW - 5_000, ctx: { pct: 10 }, cost: { usd: 1 }, pending: null, ...extra });
const snap = (sessions, windows = [], stale = false) => ({ sessions, limits: { stale, windows } });
const five = (used, resetsAt = NOW + 3600e3) => ({ id: 'five_hour', label: '5h', used, resetsAt, rolled: false });
const trig = (extra) => ({ id: 't_abc123', enabled: true, metric: 'ctx', threshold: 80, scope: { kind: 'all' }, action: { kind: 'command', command: '/compact' }, auto: true, ...extra });

test('contexto: dispara ao chegar, não repete, rearma depois do /compact', () => {
  const t = trig();
  let r = evaluateTriggers({ triggers: [t], groups: [], snap: snap([sess('a', { ctx: { pct: 79 } })]), fired: {}, now: NOW });
  assert.equal(r.firings.length, 0);
  r = evaluateTriggers({ triggers: [t], groups: [], snap: snap([sess('a', { ctx: { pct: 82 } }), sess('b', { ctx: { pct: 50 } })]), fired: r.fired, now: NOW });
  assert.deepEqual(r.firings[0].hits.map((h) => h.sessionId), ['a']);
  // de novo, no mesmo nível: nada
  const again = evaluateTriggers({ triggers: [t], groups: [], snap: snap([sess('a', { ctx: { pct: 90 } })]), fired: r.fired, now: NOW });
  assert.equal(again.firings.length, 0);
  // caiu na borda (78%): ainda não rearma; caiu de verdade (20%): rearma
  const edge = evaluateTriggers({ triggers: [t], groups: [], snap: snap([sess('a', { ctx: { pct: 78 } })]), fired: again.fired, now: NOW });
  assert.equal(Object.keys(edge.fired).length, 1);
  const low = evaluateTriggers({ triggers: [t], groups: [], snap: snap([sess('a', { ctx: { pct: 20 } })]), fired: edge.fired, now: NOW });
  assert.equal(Object.keys(low.fired).length, 0);
  const back = evaluateTriggers({ triggers: [t], groups: [], snap: snap([sess('a', { ctx: { pct: 85 } })]), fired: low.fired, now: NOW });
  assert.equal(back.firings.length, 1);
});

test('limite da conta: uma vez por janela e por sessão; a janela nova rearma; leitura velha não decide', () => {
  const t = trig({ metric: 'five', threshold: 80, action: { kind: 'model', model: 'sonnet' } });
  const s = [sess('a'), sess('b')];
  const r = evaluateTriggers({ triggers: [t], groups: [], snap: snap(s, [five(81)]), fired: {}, now: NOW });
  assert.deepEqual(r.firings[0].hits.map((h) => h.sessionId), ['a', 'b']);
  // sessão aberta depois, na mesma janela: também recebe
  const late = evaluateTriggers({ triggers: [t], groups: [], snap: snap([...s, sess('c')], [five(85)]), fired: r.fired, now: NOW });
  assert.deepEqual(late.firings[0].hits.map((h) => h.sessionId), ['c']);
  // janela nova (outro reset): dispara de novo
  const next = evaluateTriggers({ triggers: [t], groups: [], snap: snap(s, [five(90, NOW + 5 * 3600e3)]), fired: late.fired, now: NOW });
  assert.equal(next.firings[0].hits.length, 2);
  const stale = evaluateTriggers({ triggers: [t], groups: [], snap: snap(s, [five(99)], true), fired: {}, now: NOW });
  assert.equal(stale.firings.length, 0);
});

test('limite: o mesmo reset com milissegundos de diferença é a mesma janela (28/09, o gatilho que disparou de novo ao reabrir)', () => {
  const t = trig({ metric: 'five', threshold: 90, action: { kind: 'effort', effort: 'high' }, auto: false });
  const s = [sess('a')];
  const reset = Date.UTC(2026, 8, 28, 16, 50, 0);
  // a statusline diz 16:50:00; a consulta de uso, 16:49:59,948
  const r = evaluateTriggers({ triggers: [t], groups: [], snap: snap(s, [five(90, reset)]), fired: {}, now: NOW });
  assert.equal(r.firings.length, 1);
  const again = evaluateTriggers({ triggers: [t], groups: [], snap: snap(s, [five(98, reset - 52)]), fired: r.fired, now: NOW });
  assert.equal(again.firings.length, 0, 'a mesma janela não dispara de novo');
  // a chave é o minuto redondo, o mesmo número que a statusline grava: as chaves antigas continuam valendo
  assert.ok(Object.keys(r.fired).every((k) => k.endsWith(`|${reset}`)));
});

test('sessão que segue noutra conta responde pelos limites daquela conta', () => {
  const t = trig({ metric: 'five', threshold: 80, action: { kind: 'model', model: 'sonnet' } });
  // a conta logada está em 3%; a sessão b ficou na conta velha, em 85%
  const velha = { name: 'Tech', windows: [five(85, NOW + 2 * 3600e3)] };
  const r = evaluateTriggers({ triggers: [t], groups: [], snap: snap([sess('a'), sess('b', { otherAccount: velha })], [five(3)]), fired: {}, now: NOW });
  assert.deepEqual(r.firings[0].hits.map((h) => h.sessionId), ['b']);
  assert.equal(r.firings[0].hits[0].value, 85);
});

test('só avisar sobre um limite da conta é UM aviso, não um por sessão', () => {
  const t = trig({ metric: 'week', threshold: 50, action: { kind: 'notify' }, auto: false });
  const w = { id: 'seven_day', label: '7d', used: 60, resetsAt: NOW + 86400e3, rolled: false };
  const r = evaluateTriggers({ triggers: [t], groups: [], snap: snap([sess('a'), sess('b')], [w]), fired: {}, now: NOW });
  assert.equal(r.firings[0].hits.length, 1);
  assert.equal(r.firings[0].hits[0].sessionId, null);
});

test('ritmo: a projeção no reset', () => {
  const t = trig({ metric: 'pace_five', threshold: 100, action: { kind: 'notify' } });
  // 60% usados com 2h passadas de 5h → projeta 150%
  const w = five(60, NOW + 3 * 3600e3);
  const r = evaluateTriggers({ triggers: [t], groups: [], snap: snap([sess('a')], [w]), fired: {}, now: NOW });
  assert.equal(r.firings.length, 1);
  assert.ok(r.firings[0].hits[0].value > 140);
});

test('esperando você: cada espera dispara uma vez', () => {
  const t = trig({ metric: 'waiting', threshold: 10, action: { kind: 'notify' } });
  const w1 = sess('a', { state: 'waiting', since: NOW - 11 * 60_000 });
  const r = evaluateTriggers({ triggers: [t], groups: [], snap: snap([w1]), fired: {}, now: NOW });
  assert.equal(r.firings.length, 1);
  assert.equal(evaluateTriggers({ triggers: [t], groups: [], snap: snap([w1]), fired: r.fired, now: NOW }).firings.length, 0);
  const w2 = sess('a', { state: 'waiting', since: NOW - 12 * 60_000 + 1 });
  assert.equal(evaluateTriggers({ triggers: [t], groups: [], snap: snap([w2]), fired: r.fired, now: NOW }).firings.length, 1);
});

test('feed velho não decide; gatilho desligado não dispara', () => {
  const old = sess('a', { ctx: { pct: 99 }, feedAt: NOW - 10 * 60_000 });
  assert.equal(evaluateTriggers({ triggers: [trig()], groups: [], snap: snap([old]), fired: {}, now: NOW }).firings.length, 0);
  const on = sess('a', { ctx: { pct: 99 } });
  assert.equal(evaluateTriggers({ triggers: [trig({ enabled: false })], groups: [], snap: snap([on]), fired: {}, now: NOW }).firings.length, 0);
});

test('escopo: todas, um grupo, uma sessão pelo nome', () => {
  const s = [sess('a'), sess('b'), sess('c')];
  const groups = [{ id: 'g_1', members: [{ sessionId: 'a', peer: 'a' }, { sessionId: 'c', peer: 'c' }] }];
  assert.equal(sessionsInScope({ kind: 'all' }, s, groups).length, 3);
  assert.deepEqual(sessionsInScope({ kind: 'group', groupId: 'g_1' }, s, groups).map((x) => x.id), ['a', 'c']);
  assert.deepEqual(sessionsInScope({ kind: 'session', peer: 'b' }, s, groups).map((x) => x.id), ['b']);
});

test('registro de disparos: sai o de gatilho apagado e o de sessão fechada', () => {
  const fired = { 't_abc123|a|': NOW - 7200e3, 't_abc123|b|': NOW - 60e3, 't_gone00|a|': NOW, 't_abc123|*|1': NOW - 9 * 86400e3 };
  assert.deepEqual(Object.keys(pruneFired(fired, { triggers: [trig()], liveIds: ['b'], now: NOW })), ['t_abc123|b|']);
});

test('a frase do gatilho', () => {
  assert.equal(describeTrigger(trig()), 'Quando o contexto da sessão chegar a 80% em qualquer sessão, rodar /compact');
  assert.equal(
    describeTrigger(trig({ metric: 'five', threshold: 90, action: { kind: 'model', model: 'sonnet', effort: 'high' } })),
    'Quando o uso da sessão de 5h chegar a 90%, trocar o modelo para Sonnet com esforço high',
  );
  const g = [{ id: 'g_1', name: 'Orion' }];
  assert.equal(
    describeTrigger(trig({ metric: 'cost', threshold: 20, scope: { kind: 'group', groupId: 'g_1' }, action: { kind: 'text', text: 'salve o progresso' } }), { groups: g }),
    'Quando o custo da sessão chegar a $20.00 em as sessões do grupo “Orion”, mandar “salve o progresso”',
  );
});

test('validação do que vai para o disco', () => {
  const ok = normalizeTrigger({ metric: 'ctx', threshold: '75', action: { kind: 'command', command: ' /compact ' }, auto: true }, NOW);
  assert.match(ok.id, /^t_/);
  assert.equal(ok.threshold, 75);
  assert.equal(ok.action.command, '/compact');
  assert.equal(ok.auto, true);
  assert.equal(normalizeTrigger({ metric: 'ctx', threshold: 50, action: { kind: 'notify' }, auto: true }, NOW).auto, false);
  assert.throws(() => normalizeTrigger({ metric: 'ctx', threshold: 50, action: { kind: 'command', command: 'compact' } }, NOW), /começa com \//);
  assert.throws(() => normalizeTrigger({ metric: 'nada', threshold: 50, action: { kind: 'notify' } }, NOW), /o que o gatilho olha/);
  assert.throws(() => normalizeTrigger({ metric: 'ctx', threshold: -1, action: { kind: 'notify' } }, NOW), /maior que zero/);
  assert.throws(() => normalizeTrigger({ metric: 'ctx', threshold: 5, action: { kind: 'model', model: 'gpt' } }, NOW), /modelo/);
});

test('@ com aspas quando o nome tem espaço', () => {
  assert.equal(mention('orion02'), '@orion02');
  assert.equal(mention('Orion líder'), '@"Orion líder"');
  assert.equal(mention('pagamentos_v2'), '@pagamentos_v2');
});

const live = [sess('s1', { peer: 'Orion líder', name: 'Orion revisão' }), sess('s2', { peer: 'orion02' }), sess('s3', { peer: 'pagamentos3' })];

test('grupo: precisa de nome e de uma sessão ao menos; o líder tem de ser membro', () => {
  const g = normalizeGroup({ name: ' Orion ', members: [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 's2' }], leader: 's1', color: 'violet' }, NOW, live);
  assert.equal(g.name, 'Orion');
  assert.deepEqual(g.members.map((m) => m.peer), ['Orion líder', 'orion02']);
  assert.equal(g.leader, 's1');
  assert.equal(g.color, 'violet');
  // 01/10: com uma sessão só, também
  const solo = normalizeGroup({ name: 'Só eu', members: [{ sessionId: 's1' }], leader: 's1' }, NOW, live);
  assert.equal(solo.members.length, 1);
  assert.match(announcement(solo, 's1'), /agora é o grupo “Só eu”, por enquanto a única sessão dele e o líder dele/);
  assert.match(leaderCommand(solo, 'revise o código'), /revise o código — Você é o líder e, por enquanto, a única sessão do grupo/);
  assert.throws(() => normalizeGroup({ name: 'x', members: [] }, NOW, live), /ao menos uma sessão/);
  assert.throws(() => normalizeGroup({ name: '', members: [] }, NOW, live), /nome/);
  assert.equal(normalizeGroup({ name: 'x', members: [{ sessionId: 's1' }, { sessionId: 's3' }], leader: 's2' }, NOW, live).leader, null);
});

test('o aviso de cada terminal: numa linha, com @ dos outros, e sem cumprimentar', () => {
  const g = normalizeGroup({ name: 'Orion', members: [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 's3' }], leader: 's1' }, NOW, live);
  const m = announcement(g, 's2');
  assert.ok(!m.includes('\n'));
  assert.match(m, /Você \(@orion02\) agora faz parte do grupo “Orion”, junto com @"Orion líder" \(líder\) e @pagamentos3\./);
  assert.match(m, /O líder, @"Orion líder", recebe os comandos gerais/);
  assert.match(m, /Não mande mensagem agora só para cumprimentar; responda apenas “ok, grupo Orion”/);
  const l = announcement(g, 's1');
  assert.match(l, /agora é o LÍDER do grupo “Orion”, com @orion02 e @pagamentos3\./);
  assert.match(l, /Quando eu mandar um “comando geral”, divida o trabalho/);
  const noLeader = announcement({ ...g, leader: null }, 's2');
  // o nome da sessão tem 'líder'; o papel, não
  assert.ok(!/\(líder\)|O líder|LÍDER|comando geral/.test(noLeader));
});

test('comando geral vai ao líder com os outros citados; sem líder, não há comando', () => {
  const g = normalizeGroup({ name: 'Orion', members: [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 's3' }], leader: 's1' }, NOW, live);
  assert.equal(
    leaderCommand(g, 'revisem\no fluxo de cobrança'),
    '[Terminus · comando geral do grupo “Orion”] revisem o fluxo de cobrança — Você é o líder: divida isso entre você, @orion02 e @pagamentos3 (mande a cada um a parte dele pelo SendMessage ou pelo terminus_send), acompanhe e me traga o resultado junto.',
  );
  assert.equal(leaderCommand({ ...g, leader: null }, 'x'), null);
  assert.equal(leaderCommand(g, '   '), null);
  assert.match(farewell(g, 's2'), /foi desfeito/);
});

test('cada modelo com os esforços que o seletor do /model mostra', () => {
  // Claude Code 2.1.282, 24/09: Sonnet 5 aceita ultracode (aplicado numa sessão de teste); o Haiku não tem esforço
  assert.deepEqual(effortsFor('sonnet'), ['low', 'medium', 'high', 'xhigh', 'max', 'ultracode']);
  assert.deepEqual(effortsFor('haiku'), []);
  assert.deepEqual(normalizeSessionAction({ kind: 'model', model: 'sonnet', effort: 'ultracode' }), { kind: 'model', model: 'sonnet', effort: 'ultracode' });
  assert.throws(() => normalizeSessionAction({ kind: 'model', model: 'haiku', effort: 'high' }), /Haiku não tem ajuste de esforço/);
  assert.deepEqual(normalizeSessionAction({ kind: 'model', model: 'haiku' }), { kind: 'model', model: 'haiku' });
  // a mesma regra vale para o gatilho que troca o modelo
  assert.throws(() => normalizeTrigger({ metric: 'ctx', threshold: 80, scope: { kind: 'all' }, action: { kind: 'model', model: 'haiku', effort: 'max' }, auto: true }, NOW), /Haiku/);
});

// 29/09: "no gatilho precisa de um exceto" — e o esforço que não pode subir
test('gatilho com "exceto" e com "não subir o esforço"', async () => {
  const { evaluateTriggers, normalizeTrigger, describeTrigger } = await import('../../defaults/mods/terminus/lib/automation.js');
  const NOW2 = Date.UTC(2026, 8, 29, 15, 0, 0);
  const t = normalizeTrigger({ metric: 'ctx', threshold: 50, scope: { kind: 'all' }, action: { kind: 'effort', effort: 'high', onlyLower: true }, except: ['s-fora'], auto: true }, NOW2);
  assert.deepEqual(t.except, ['s-fora']);
  assert.equal(t.action.onlyLower, true);
  const ses = (id, effort) => ({ id, name: id, peer: id, state: 'idle', effort, ctx: { pct: 90 }, cost: { usd: 1 } });
  const snap = { sessions: [ses('s-xhigh', 'xhigh'), ses('s-medium', 'medium'), ses('s-high', 'high'), ses('s-fora', 'max')], limits: { windows: [] } };
  const r = evaluateTriggers({ triggers: [t], groups: [], snap, fired: {}, now: NOW2 });
  // só a de xhigh desce; a de medium e a de high ficam (não sobem), e a de fora fica de fora
  assert.deepEqual(r.firings[0].hits.map((h) => h.sessionId), ['s-xhigh']);
  assert.match(describeTrigger(t, { sessions: snap.sessions }), /\(exceto s-fora\), trocar o esforço para high, sem subir o esforço de quem já está abaixo/);
});
