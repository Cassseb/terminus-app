// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/recent.test.mjs), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recentRate, effectivePace, externalUse, WINDOW_MS, burstRate } from '../../defaults/mods/terminus/lib/pace.js';
import { shareOfWindow, localCostBetween, BUCKET_MS } from '../../defaults/mods/terminus/lib/share.js';

const NOW = Date.UTC(2026, 8, 25, 15, 0, 0);
const MIN = 60e3;
const H = 3600e3;
const perHour = (r) => Math.round(r * H * 10) / 10;

test('ritmo de agora na janela de 5 h: quanto o % subiu na última hora', () => {
  // 10% até 1 h atrás, 30% agora: 20%/h agora (a média da janela seria bem menor)
  const s = [
    [NOW - 3 * H, 2],
    [NOW - 90 * MIN, 8],
    [NOW - 60 * MIN, 10],
    [NOW - 30 * MIN, 20],
    [NOW, 30],
  ];
  const r = recentRate(s, WINDOW_MS.five_hour);
  assert.equal(r.spanMs, H);
  assert.equal(perHour(r.rate), 20);
});

test('pouca leitura ainda: sem ritmo de agora (15 min na de 5 h, um dia inteiro na semana)', () => {
  assert.equal(recentRate([[NOW - 10 * MIN, 5], [NOW, 9]], WINDOW_MS.five_hour), null);
  // 25/09: 35% → 51% em 3,6 h de pico viravam "108%/dia"; a semana pede 24 h de leituras
  assert.equal(recentRate([[NOW - 3.6 * H, 35], [NOW, 51]], WINDOW_MS.seven_day), null);
  assert.equal(recentRate([[NOW - 12 * H, 5], [NOW, 9]], WINDOW_MS.seven_day), null);
  assert.ok(recentRate([[NOW - 23.5 * H, 5], [NOW, 9]], WINDOW_MS.seven_day));
  assert.equal(recentRate([[NOW, 9]], WINDOW_MS.five_hour), null);
  assert.equal(recentRate(null, WINDOW_MS.five_hour), null);
});

test('na semana, as últimas 24 h', () => {
  const s = [
    [NOW - 48 * H, 10],
    [NOW - 24 * H, 20],
    [NOW - 12 * H, 26],
    [NOW, 32],
  ];
  const r = recentRate(s, WINDOW_MS.seven_day);
  assert.equal(r.spanMs, 24 * H);
  assert.equal(Math.round(r.rate * 24 * H), 12); // 12%/dia
});

test('o ritmo que vale: o de agora avisa que acaba antes do reset mesmo com a média tranquila', () => {
  // 5 h: 30% usados, reset em 2 h (passaram 3 h: média 10%/h, projeta 50%)
  const w = { id: 'five_hour', used: 30, resetsAt: NOW + 2 * H };
  const avg = effectivePace(w, NOW);
  assert.equal(avg.basis, 'average');
  assert.equal(Math.round(avg.projected), 50);
  // mas na última hora subiu 40%/h (outro computador, o site…): 30 + 40×2 = 110 → acaba antes
  const now = effectivePace({ ...w, recent: { rate: 40 / H, spanMs: H } }, NOW);
  assert.equal(now.basis, 'recent');
  assert.equal(now.status, 'over');
  assert.equal(Math.round((now.exhaustsAt - NOW) / MIN), 105); // 70% a 40%/h
  assert.equal(Math.round(now.avgRate * H), 10);
  // parado agora: a projeção fica onde está
  const still = effectivePace({ ...w, recent: { rate: 0, spanMs: H } }, NOW);
  assert.equal(still.status, 'ok');
  assert.equal(still.projected, 30);
});

test('o uso de fora daqui: o que subiu sem nenhuma sessão daqui gastando', () => {
  const s = [
    [NOW - 60 * MIN, 10],
    [NOW - 40 * MIN, 15], // sessões daqui trabalhando (custo nesse trecho)
    [NOW - 20 * MIN, 25], // ninguém daqui: +10 de fora
    [NOW, 27], // ninguém daqui: +2 de fora
  ];
  const localCost = (from, to) => (from < NOW - 40 * MIN ? 1 : 0);
  assert.equal(externalUse(s, localCost), 12);
});

test('a fatia de cada sessão não leva o que outro computador gastou', () => {
  const resetsAt = NOW + 2 * H; // janela de 5 h começou 3 h atrás
  const slot = (t) => Math.floor(t / BUCKET_MS) * BUCKET_MS;
  // duas sessões daqui gastaram na 1ª hora; depois só "fora"
  const buckets = {
    a: { [slot(NOW - 170 * MIN)]: 3 },
    b: { [slot(NOW - 160 * MIN)]: 1 },
  };
  const w = { used: 40, resetsAt };
  const samples = [
    [NOW - 175 * MIN, 0],
    [NOW - 150 * MIN, 20], // as daqui: +20
    [NOW - 60 * MIN, 30], // de fora: +10
    [NOW, 40], // de fora: +10
  ];
  assert.ok(localCostBetween(buckets, NOW - 175 * MIN, NOW - 150 * MIN) > 0);
  // sem as leituras: as sessões daqui levam os 40 inteiros (o de antes)
  const old = shareOfWindow(buckets, w, 5 * H);
  assert.equal(old.get('a') + old.get('b'), 40);
  // com as leituras: só os 20 que eram delas, na proporção do custo (3:1)
  const fair = shareOfWindow(buckets, w, 5 * H, samples);
  assert.equal(fair.get('a'), 15);
  assert.equal(fair.get('b'), 5);
});

test('o pico das últimas horas aparece à parte, em pontos por hora', () => {
  // o caso de 25/09: 16 pontos em 3,6 h = 4,4 pontos/h
  const b = burstRate([[NOW - 3.6 * H, 35], [NOW - 2 * H, 43], [NOW, 51]]);
  assert.equal(b.spanMs, 3.6 * H);
  assert.equal(Math.round(b.rate * H * 10) / 10, 4.4);
  // com um dia de leituras, o pico olha só as últimas 6 h
  const d = burstRate([[NOW - 20 * H, 10], [NOW - 6 * H, 30], [NOW, 36]]);
  assert.equal(d.spanMs, 6 * H);
  // pouca leitura: nada
  assert.equal(burstRate([[NOW - 10 * MIN, 5], [NOW, 9]]), null);
});
