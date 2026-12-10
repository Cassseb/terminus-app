// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/oauth.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
// Terminus: só os testes do que é puro e sem dados de pessoas: os dois do fetchUsage leem a credencial do disco pelo readToken (fs), que no mod é assíncrono e chega pelo `credential`; os dois da troca de conta trazem nomes de pessoas nos dados. Os equivalentes (com o `credential` e com nomes fictícios) estão em terminus-tests/usage-unit.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseUsageResponse, backoffSeconds, applyResult, shouldFetch } from '../../defaults/mods/terminus/lib/oauth.js';

const NOW = Date.UTC(2026, 8, 24, 13, 0, 0);

test('limits[] vira janelas; sessão primeiro, semanal depois', () => {
  const w = parseUsageResponse({
    limits: [
      { kind: 'weekly_all', percent: 70, resets_at: '2026-09-28T03:00:00Z' },
      { kind: 'session', percent: 33.5, resets_at: '2026-09-24T15:00:00.123Z' },
      { kind: 'weekly_scoped', percent: 12, resets_at: '2026-09-28T03:00:00Z', scope: { model: { display_name: 'Fable' } } },
    ],
  });
  assert.deepEqual(w.map((x) => [x.id, x.label, x.used]), [
    ['five_hour', '5h', 33.5],
    ['seven_day', '7d', 70],
    ['weekly_scoped', '7d Fable', 12],
  ]);
  assert.equal(w[0].resetsAt, Date.parse('2026-09-24T15:00:00.123Z'));
});

test('a sessão que saiu de limits no reset volta pelo campo nomeado', () => {
  const w = parseUsageResponse({
    limits: [{ kind: 'weekly_all', percent: 70, resets_at: '2026-09-28T03:00:00Z' }],
    five_hour: { utilization: 0, resets_at: '2026-09-24T18:00:00Z' },
    seven_day: { utilization: 70, resets_at: '2026-09-28T03:00:00Z' },
  });
  assert.deepEqual(w.map((x) => [x.id, x.used]), [['five_hour', 0], ['seven_day', 70]]);
});

test('janela sem reset em limits[] é descartada; percentual ausente também', () => {
  assert.deepEqual(parseUsageResponse({ limits: [{ kind: 'session', percent: 5 }, { kind: 'weekly_all', resets_at: '2026-09-28T03:00:00Z' }] }), []);
  assert.deepEqual(parseUsageResponse(null), []);
});

test('back-off: 60 s dobrando até 15 min; Retry-After só sobe o piso', () => {
  assert.equal(backoffSeconds(1, 0), 60);
  assert.equal(backoffSeconds(2, 0), 120);
  assert.equal(backoffSeconds(5, 0), 900);
  assert.equal(backoffSeconds(9, 0), 900);
  assert.equal(backoffSeconds(1, 300), 300);
  assert.equal(backoffSeconds(1, 3600), 900);
});

test('429 grava o prazo; o sucesso seguinte zera a sequência', () => {
  let s = applyResult({}, { kind: 'rateLimited', retryAfter: 0 }, NOW);
  assert.equal(s.backoffUntil, NOW + 60_000);
  s = applyResult(s, { kind: 'rateLimited', retryAfter: 0 }, NOW);
  assert.equal(s.backoffUntil, NOW + 120_000);
  s = applyResult(s, { kind: 'ok', windows: [{ id: 'five_hour' }] }, NOW);
  assert.equal(s.consecutive429, 0);
  assert.equal(s.backoffUntil, null);
  assert.equal(s.observedAt, NOW);
});

test('falha de rede mantém a leitura boa; falta de login a apaga', () => {
  const ok = applyResult({}, { kind: 'ok', windows: [{ id: 'five_hour' }] }, NOW);
  const rede = applyResult(ok, { kind: 'error', message: 'sem conexão' }, NOW + 1);
  assert.equal(rede.windows.length, 1);
  assert.equal(rede.observedAt, NOW);
  const login = applyResult(ok, { kind: 'needsAuth' }, NOW + 1);
  assert.equal(login.windows.length, 0);
  assert.equal(login.observedAt, null);
});

test('não consulta com statusline fresca, nem durante o back-off', () => {
  assert.equal(shouldFetch({}, { now: NOW, statuslineAt: NOW - 10_000 }), false);
  assert.equal(shouldFetch({}, { now: NOW, statuslineAt: NOW - 45_000 }), true);
  assert.equal(shouldFetch({ backoffUntil: NOW + 30_000 }, { now: NOW, statuslineAt: null, force: true }), false);
  // prazo vencendo em 15 ms conta como vencido
  assert.equal(shouldFetch({ backoffUntil: NOW + 15 }, { now: NOW, statuslineAt: null }), true);
  // nunca mais de uma consulta por minuto
  assert.equal(shouldFetch({ lastAttemptAt: NOW - 30_000 }, { now: NOW, statuslineAt: null }), false);
  assert.equal(shouldFetch({ lastAttemptAt: NOW - 60_000 }, { now: NOW, statuslineAt: null }), true);
  assert.equal(shouldFetch({ lastAttemptAt: NOW - 30_000 }, { now: NOW, statuslineAt: null, force: true }), true);
});
