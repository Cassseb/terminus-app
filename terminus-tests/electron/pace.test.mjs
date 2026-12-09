// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/pace.test.mjs), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pace } from '../../defaults/mods/terminus/lib/pace.js';
import { sessionEvents, thresholdAlerts } from '../../defaults/mods/terminus/lib/events.js';

const NOW = Date.UTC(2026, 8, 24, 13, 0, 0);
const H = 3600e3;

test('metade da janela passada com 30% usados: dentro do ritmo', () => {
  const p = pace({ id: 'five_hour', used: 30, resetsAt: NOW + 2.5 * H }, NOW);
  assert.equal(p.status, 'ok');
  assert.equal(Math.round(p.expected), 50);
  assert.equal(Math.round(p.projected), 60);
  assert.equal(p.exhaustsAt, null);
});

test('no ritmo atual esgota antes do reset: diz quando', () => {
  // 1 h passada, 40% usados → 10 min por 4% → os 60% restantes em 1 h 30
  const p = pace({ id: 'five_hour', used: 40, resetsAt: NOW + 4 * H }, NOW);
  assert.equal(p.status, 'over');
  assert.equal(p.exhaustsAt, NOW + 1.5 * H);
});

test('semanal um pouco abaixo do esperado fica no ritmo; um pouco acima esgota', () => {
  // 5 de 7 dias passados → esperado 71,4%
  const ok = pace({ id: 'seven_day', used: 70, resetsAt: NOW + 2 * 24 * H }, NOW);
  assert.equal(ok.status, 'ok');
  assert.equal(Math.round(ok.projected), 98);
  const over = pace({ id: 'seven_day', used: 72, resetsAt: NOW + 2 * 24 * H }, NOW);
  assert.equal(over.status, 'over');
  assert.ok(over.exhaustsAt > NOW && over.exhaustsAt < NOW + 2 * 24 * H);
});

test('começo da janela não projeta, janela virada nem sem reset', () => {
  assert.equal(pace({ id: 'five_hour', used: 3, resetsAt: NOW + 5 * H - 4 * 60e3 }, NOW).status, 'ok');
  assert.equal(pace({ id: 'five_hour', used: 0, resetsAt: null, rolled: true }, NOW), null);
  // janela de duração desconhecida não tem ritmo
  assert.equal(pace({ id: 'monthly', label: 'mês', used: 10, resetsAt: NOW + H }, NOW), null);
});

test('o ritmo em número: o gasto por hora e o que cabe até o reset', () => {
  // 2 h passadas com 30% usados → 15%/h; faltam 70% em 3 h → cabem 23,3%/h
  const p = pace({ id: 'five_hour', used: 30, resetsAt: NOW + 3 * H }, NOW);
  assert.equal(p.durMs, 5 * H);
  assert.equal(Math.round(p.rate * H), 15);
  assert.equal(Math.round(p.needed * H * 10) / 10, 23.3);
  assert.ok(p.rate < p.needed);
});

test('gasto acima do que cabe: o ritmo passa do necessário e esgota antes', () => {
  // a semana de 24/09: 83% em 3 d 16 h; faltam 17% em 3 d 8 h
  const D = 24 * H;
  const p = pace({ id: 'seven_day', used: 83, resetsAt: NOW + 3 * D + 8 * H }, NOW);
  assert.equal(p.status, 'over');
  assert.equal(Math.round(p.rate * D * 10) / 10, 22.6);
  assert.equal(Math.round(p.needed * D * 10) / 10, 5.1);
});

test('cedo na janela ainda não há ritmo, mas o que cabe já se sabe', () => {
  const p = pace({ id: 'five_hour', used: 3, resetsAt: NOW + 5 * H - 4 * 60e3 }, NOW);
  assert.equal(p.rate, null);
  assert.ok(p.needed > 0);
});

test('semanal extra (por modelo) também tem ritmo, de 7 dias', () => {
  const p = pace({ id: 'weekly_scoped', label: '7d Fable', used: 23, resetsAt: NOW + 3 * 24 * H }, NOW);
  assert.equal(p.durMs, 7 * 24 * H);
  assert.equal(p.status, 'ok');
  assert.equal(pace({ id: 'weekly_opus', label: '7d Opus', used: 10, resetsAt: NOW + H }, NOW).durMs, 7 * 24 * H);
});

test('limite batido: esgotado agora', () => {
  const p = pace({ id: 'five_hour', used: 100, resetsAt: NOW + H }, NOW);
  assert.equal(p.status, 'over');
  assert.equal(p.exhaustsAt, NOW);
});

const s = (id, state, since, extra = {}) => ({ id, name: `s${id}`, state, since, ...extra });

test('a primeira leitura não anuncia nada', () => {
  const r = sessionEvents(null, [s('a', 'idle', 1)], NOW);
  assert.deepEqual(r.events, []);
  assert.equal(r.next.get('a').state, 'idle');
});

test('sair de trabalhando anuncia: terminou ou espera você', () => {
  const prev = new Map([['a', { state: 'busy', since: NOW - 60e3 }], ['b', { state: 'busy', since: NOW - 120e3 }]]);
  const r = sessionEvents(prev, [s('a', 'idle', NOW), s('b', 'waiting', NOW, { waitingFor: 'input needed' })], NOW);
  assert.deepEqual(r.events.map((e) => [e.sessionId, e.kind, e.busyMs]), [['a', 'finished', 60e3], ['b', 'waiting', 120e3]]);
  assert.equal(r.events[1].waitingFor, 'input needed');
});

test('esperando → ocioso e sessão que some não anunciam', () => {
  const prev = new Map([['a', { state: 'waiting', since: 1 }], ['b', { state: 'busy', since: 1 }]]);
  assert.deepEqual(sessionEvents(prev, [s('a', 'idle', NOW)], NOW).events, []);
});

test('80% e 100% avisam uma vez por cruzamento', () => {
  const w = (used, extra = {}) => [{ id: 'five_hour', label: '5h', used, ...extra }];
  let r = thresholdAlerts(null, w(85));
  assert.deepEqual(r.alerts, []);
  r = thresholdAlerts(r.next, w(90));
  assert.deepEqual(r.alerts, []);
  r = thresholdAlerts(r.next, w(100));
  assert.deepEqual(r.alerts.map((a) => a.level), [100]);
  r = thresholdAlerts(r.next, w(0, { rolled: true }));
  r = thresholdAlerts(r.next, w(81));
  assert.deepEqual(r.alerts.map((a) => a.level), [80]);
});
