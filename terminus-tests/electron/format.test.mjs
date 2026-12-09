// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/format.test.mjs), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtReset, fmtTok, rateTier, ctxTier, splitModelLabel, fmtAgo, fmtRate, rateUnit } from '../../defaults/mods/terminus/lib/format.js';

const NOW = Date.UTC(2026, 8, 24, 13, 0, 0);

test('reset segue a statusline: dias+horas, horas+min, min, <1min, agora', () => {
  assert.deepEqual(fmtReset(NOW + (3 * 24 + 11) * 3600e3, NOW), { text: '3d 11h', warn: false });
  assert.deepEqual(fmtReset(NOW + (2 * 60 + 5) * 60e3, NOW), { text: '2h 05min', warn: false });
  assert.deepEqual(fmtReset(NOW + 54 * 60e3, NOW), { text: '54min', warn: false });
  assert.deepEqual(fmtReset(NOW + 30e3, NOW), { text: '<1min', warn: true });
  assert.deepEqual(fmtReset(NOW - 1, NOW), { text: 'agora', warn: true });
  assert.equal(fmtReset(null, NOW), null);
});

test('ritmo por hora na janela curta e por dia na semana', () => {
  const H = 3600e3;
  const D = 24 * H;
  assert.equal(fmtRate(17 / H, 'h'), '17%/h');
  assert.equal(fmtRate(5.1 / D, 'dia'), '5,1%/dia');
  assert.equal(fmtRate(0.01 / H, 'h'), '<0,1%/h');
  assert.equal(fmtRate(0, 'dia'), '0%/dia');
  assert.equal(fmtRate(null, 'h'), '—');
  assert.equal(rateUnit(5 * H), 'h');
  assert.equal(rateUnit(7 * D), 'dia');
});

test('tokens abreviados', () => {
  assert.equal(fmtTok(320780), '320.8k');
  assert.equal(fmtTok(1_000_000), '1M');
  assert.equal(fmtTok(1_250_000), '1.3M');
  assert.equal(fmtTok(999), '999');
  assert.equal(fmtTok(null), '—');
});

test('faixas nos mesmos cortes da statusline', () => {
  assert.equal(rateTier(59.9), 'low');
  assert.equal(rateTier(60), 'mid');
  assert.equal(rateTier(85), 'high');
  assert.equal(ctxTier(49), 'low');
  assert.equal(ctxTier(50), 'mid');
  assert.equal(ctxTier(80), 'high');
  assert.equal(ctxTier(null), 'none');
});

test('rótulo do modelo separa o tamanho do contexto', () => {
  assert.deepEqual(splitModelLabel('Opus 5.5 (1M context)'), { name: 'Opus 5.5', tag: '1M' });
  assert.deepEqual(splitModelLabel('Sonnet 5'), { name: 'Sonnet 5', tag: null });
  assert.deepEqual(splitModelLabel(null), { name: 'Claude', tag: null });
});

test('idade relativa', () => {
  assert.equal(fmtAgo(NOW - 10e3, NOW), 'agora');
  assert.equal(fmtAgo(NOW - 5 * 60e3, NOW), 'há 5 min');
  assert.equal(fmtAgo(NOW - 3 * 3600e3, NOW), 'há 3 h');
});
