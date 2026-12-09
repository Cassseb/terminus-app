// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/limit-reset.test.mjs), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshot, stampFeeds } from '../../defaults/mods/terminus/lib/snapshot.js';
import { addSample, pace } from '../../defaults/mods/terminus/lib/pace.js';

// 25/09, conta Samuel Casseb: o limite da semana foi redefinido no meio da
// janela (93% → 1%, o mesmo reset de seg 02:00). A consulta de uso dizia 2%,
// todas as sessões abertas 1%, e o notch seguia em 93% — o número de uma
// sessão fechada às 00:01, porque na mesma janela vencia "a maior de todas".
const NOW = Date.UTC(2026, 8, 25, 18, 24, 0);
const MIN = 60e3;
const H = 3600e3;
const RESET = NOW + 55 * H; // seg 02:00
const rl = (week, five = 8) => ({
  rate_limits: { five_hour: { used_percentage: five, resets_at: (NOW + 4 * H) / 1000 }, seven_day: { used_percentage: week, resets_at: RESET / 1000 } },
});
const feed = (id, receivedAt, extra, stamp) => ({ receivedAt, payload: { session_id: id, session_name: id, ...extra }, ...stamp });
const alive = (id, status, statusUpdatedAt) => ({ pid: id.length, sessionId: id, status, statusUpdatedAt, alive: true });
const week = (s) => s.limits.windows.find((w) => w.id === 'seven_day');

test('limite redefinido: a sessão fechada com 93% não prende o número', () => {
  const fechada = feed('fechada', NOW - 18 * H, rl(93, 28), { changedAt: NOW - 18 * H, changeSeen: false });
  const ativas = ['a', 'b', 'c'].map((id, i) => feed(id, NOW - i * 1000, rl(1), { changedAt: NOW - 20e3, changeSeen: true }));
  const oauth = { observedAt: NOW - MIN, status: 'ok', windows: [{ id: 'seven_day', label: '7d', used: 2, resetsAt: RESET - 1000 }] };
  const s = buildSnapshot({ now: NOW, feeds: [fechada, ...ativas], registry: ['a', 'b', 'c'].map((id) => alive(id, 'busy', NOW - H)), oauth });
  // a consulta e as sessões são do mesmo momento: entre elas vence a maior
  assert.equal(week(s).used, 2);
  const semConsulta = buildSnapshot({ now: NOW, feeds: [fechada, ...ativas], registry: ['a', 'b', 'c'].map((id) => alive(id, 'busy', NOW - H)) });
  assert.equal(week(semConsulta).used, 1);
});

test('limite redefinido: a sessão aberta e parada desde antes não prende o número', () => {
  // parada desde 14:50 regravando o 93% a cada 10 s, e o notch acabou de abrir (mudança não vista)
  const parada = feed('parada', NOW - 5e3, rl(93), {});
  const ativa = feed('ativa', NOW, rl(1), { changedAt: NOW - 30e3, changeSeen: true });
  const s = buildSnapshot({ now: NOW, feeds: [parada, ativa], registry: [alive('parada', 'idle', NOW - 3.5 * H), alive('ativa', 'busy', NOW - H)] });
  assert.equal(week(s).used, 1);
});

test('comando longo: o número velho de quem trabalha não derruba o novo de outra', () => {
  // B roda um build desde 14:50 com o número daquela hora (55); A respondeu às 15:00 com 58 e parou
  const a = feed('a', NOW, rl(58), { changedAt: NOW - 24 * MIN, changeSeen: true });
  const b = feed('b', NOW, rl(55), { changedAt: NOW - 34 * MIN, changeSeen: true });
  const s = buildSnapshot({ now: NOW, feeds: [a, b], registry: [alive('a', 'idle', NOW - 23 * MIN), alive('b', 'busy', NOW - 34 * MIN)] });
  assert.equal(week(s).used, 58);
});

test('sem leitura certa nenhuma, vence a maior (como antes)', () => {
  const s = buildSnapshot({ now: NOW, feeds: [feed('a', NOW, rl(20)), feed('b', NOW - 8e3, rl(46))], registry: [] });
  assert.equal(week(s).used, 46);
});

test('stampFeeds: a hora do número é a da última mudança, não a da regravação', () => {
  const memo = new Map();
  const t0 = NOW - 10 * MIN;
  let [f] = stampFeeds([feed('a', t0, { ...rl(40), cost: { total_cost_usd: 1 } })], memo);
  assert.equal(f.changedAt, t0);
  assert.equal(f.changeSeen, false, 'a primeira vez só diz "no máximo desta hora"');
  // regravada 10 s depois sem nada novo: continua sendo o número de t0
  [f] = stampFeeds([feed('a', t0 + 10e3, { ...rl(40), cost: { total_cost_usd: 1 } })], memo);
  assert.equal(f.changedAt, t0);
  // uma resposta nova (custo subiu, o % não): o número é de agora
  [f] = stampFeeds([feed('a', t0 + 20e3, { ...rl(40), cost: { total_cost_usd: 1.2 } })], memo);
  assert.equal(f.changedAt, t0 + 20e3);
  assert.equal(f.changeSeen, true);
  // a sessão que sumiu sai da memória
  stampFeeds([], memo);
  assert.equal(memo.size, 0);
});

test('histórico: a queda na mesma janela recomeça as leituras e marca a hora', () => {
  let h;
  for (const [t, u] of [[0, 90], [5, 92], [10, 93]]) h = addSample(h, { used: u, resetsAt: RESET }, NOW - H + t * MIN).h;
  assert.equal(h.samples.length, 3);
  // 1 ponto a menos é arredondamento entre as fontes, não redefinição
  let r = addSample(h, { used: 92, resetsAt: RESET }, NOW - 40 * MIN);
  assert.equal(r.dropped, null);
  assert.equal(r.h.samples.length, 4);
  r = addSample(r.h, { used: 2, resetsAt: RESET }, NOW - 30 * MIN);
  assert.equal(r.dropped, 92);
  assert.deepEqual(r.h.samples, [[NOW - 30 * MIN, 2]]);
  assert.equal(r.h.restartedAt, NOW - 30 * MIN);
  // a hora do recomeço segue com as leituras seguintes
  r = addSample(r.h, { used: 3, resetsAt: RESET }, NOW - 20 * MIN);
  assert.equal(r.h.restartedAt, NOW - 30 * MIN);
  assert.equal(r.h.samples.length, 2);
  // janela nova (outro reset) começa limpa, sem recomeço
  r = addSample(r.h, { used: 0, resetsAt: RESET + 7 * 24 * H }, NOW);
  assert.equal(r.h.restartedAt, undefined);
  assert.equal(r.dropped, null);
});

test('ritmo depois da redefinição conta dali, não do começo da semana', () => {
  const w = { id: 'seven_day', label: '7d', used: 26, resetsAt: RESET, rolled: false };
  // pela semana: 26% em 4,7 dias, uns 5,5%/dia — "no ritmo"
  const semana = pace(w, NOW);
  assert.ok(semana.rate * 86400e3 < 6);
  assert.equal(semana.status, 'ok');
  // redefinido há 13 h: 26% em 13 h são 2%/h, e em 55 h a semana acaba antes do reset
  const desde = pace({ ...w, since: NOW - 13 * H }, NOW);
  assert.ok(Math.abs(desde.rate * H - 2) < 1e-9);
  assert.equal(desde.status, 'over');
  // há menos de 12 h: cedo para medir, sem inventar ritmo
  assert.equal(pace({ ...w, used: 2, since: NOW - H }, NOW).rate, null);
});
