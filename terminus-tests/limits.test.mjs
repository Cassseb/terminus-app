// Terminus: a tela dos limites no que é puro — a conta do medidor de ritmo, a média e o pico
// (que vêm do histórico do Electron pelo retrato) e as datas e o ritmo em inglês (fmt.js).
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gaugeModel, GAUGE_W } from '../defaults/mods/terminus/view/gauge-calc.js';
import { byLanguage } from '../defaults/mods/terminus/fmt.js';
import { effectivePace } from '../defaults/mods/terminus/lib/pace.js';
import { createStore } from '../defaults/mods/terminus/engine.js';
import { nodeIo } from './node-io.mjs';

const HOUR = 3600e3;
const DAY = 24 * HOUR;
const { pt, en } = byLanguage;

// ── o medidor ────────────────────────────────────────────────────────────────────────────
const NOW = 1_700_000_000_000;
// semana com 2 dias passados (de 7): 40% usado, 5 dias para o reset
const week = (over = {}) => ({ id: 'seven_day', label: '7d', used: 40, resetsAt: NOW + 5 * DAY, ...over });

test('medidor: a média da janela é o ritmo quando não há leituras recentes (sem traço de média)', () => {
  const w = week();
  const m = gaugeModel(w, effectivePace(w, NOW));
  const avg = 40 / (2 * DAY); // % por ms desde o começo da janela
  const need = 60 / (5 * DAY); // o que cabe até o reset
  assert.equal(m.recent, false);
  assert.ok(Math.abs(m.rate - avg) < 1e-12);
  assert.ok(Math.abs(m.needed - need) < 1e-12);
  assert.ok(Math.abs(m.ratio - avg / need) < 1e-9, 'razão = ritmo / cabe');
  assert.equal(m.over, true, '20%/dia gasta contra 12%/dia que cabe');
  assert.ok(Math.abs(m.dot - Math.min(avg / need, 2) / 2) < 1e-9);
  assert.equal(m.tick, null, 'sem ritmo de agora não há traço da média');
  assert.equal(m.avgRate, null);
  assert.equal(m.unit, 'dia');
  assert.equal(m.burst, null);
});

test('medidor: com o ritmo de agora, o ponto é ele e o traço é a média da janela', () => {
  const recent = { rate: 3 / DAY, spanMs: 24 * HOUR }; // 3%/dia nas últimas 24 h
  const w = week({ recent });
  const m = gaugeModel(w, effectivePace(w, NOW));
  const need = 60 / (5 * DAY);
  assert.equal(m.recent, true);
  assert.equal(m.rate, 3 / DAY);
  assert.equal(m.over, false, '3%/dia cabe nos 12%/dia');
  assert.ok(Math.abs(m.dot - 3 / DAY / need / 2) < 1e-9, 'razão 0,25 → um oitavo da faixa');
  assert.ok(m.tick > m.dot, 'a média (20%/dia) está à frente do ponto');
  assert.ok(Math.abs(m.avgRate - 40 / (2 * DAY)) < 1e-12);
  assert.equal(m.spanMs, 24 * HOUR);
  // o ponto em px dentro do medidor de 60 px
  assert.ok(m.dot * GAUGE_W < GAUGE_W / 2, 'abaixo da divisa: a metade verde');
});

test('medidor: passar do dobro encosta na ponta; a divisa é razão 1', () => {
  const w = week({ recent: { rate: 100 / DAY, spanMs: 24 * HOUR } });
  const m = gaugeModel(w, effectivePace(w, NOW));
  assert.equal(m.dot, 1);
  assert.equal(m.over, true);
  // exatamente o que cabe: no meio, e ainda não "passa"
  const need = 60 / (5 * DAY);
  const exact = gaugeModel(week({ recent: { rate: need, spanMs: 24 * HOUR } }), effectivePace(week({ recent: { rate: need, spanMs: 24 * HOUR } }), NOW));
  assert.ok(Math.abs(exact.dot - 0.5) < 1e-9);
  assert.equal(exact.over, false);
});

test('medidor: cedo na janela não há ritmo (rate null) e o ponto some; janela reiniciada ou sem ritmo dá null', () => {
  const early = { id: 'five_hour', label: '5h', used: 3, resetsAt: NOW + 4.9 * HOUR }; // 6 min passados (< 15 min)
  const m = gaugeModel(early, effectivePace(early, NOW));
  assert.equal(m.rate, null);
  assert.equal(m.dot, null);
  assert.equal(m.over, false);
  assert.equal(m.unit, 'h');
  assert.ok(m.needed > 0, 'o que cabe existe mesmo assim');
  assert.equal(gaugeModel(week(), null), null);
  assert.equal(effectivePace(week({ rolled: true }), NOW), null);
});

test('medidor: o pico da semana vem de w.burst e só aparece com ritmo > 0', () => {
  const burst = { rate: 4.5 / HOUR, spanMs: 3.6 * HOUR, at: NOW };
  const m = gaugeModel(week({ burst }), effectivePace(week(), NOW));
  assert.deepEqual(m.burst, { rate: 4.5 / HOUR, spanMs: 3.6 * HOUR });
  assert.equal(gaugeModel(week({ burst: { rate: 0, spanMs: HOUR } }), effectivePace(week(), NOW)).burst, null);
});

// ── a média e o pico vêm do histórico do Electron (state.json → limitHistory → retrato) ───
test('o histórico dos limites do Electron entra no retrato como recent (ritmo de agora) e burst (pico)', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-limits-'));
  const p = {
    feeds: path.join(root, 'feed'),
    assistant: path.join(root, 'assistant'),
    sessions: path.join(root, 'claude', 'sessions'),
    projects: path.join(root, 'claude', 'projects'),
    claudeJson: path.join(root, 'claude.json'),
    claudeSettings: path.join(root, 'claude', 'settings.json'),
    electronState: path.join(root, 'state.json'),
  };
  for (const d of [p.feeds, p.sessions, path.join(p.projects, 'proj')]) fs.mkdirSync(d, { recursive: true });
  const now = Date.now();
  const resetsAt = Math.floor((now + 5 * DAY) / 1000) * 1000;
  fs.writeFileSync(path.join(p.sessions, '1.json'), JSON.stringify({ pid: 1, sessionId: 's', cwd: '/work/app', startedAt: 1, name: 'app', status: 'idle', statusUpdatedAt: now - 60e3, updatedAt: now - 60e3 }));
  fs.writeFileSync(path.join(p.feeds, 's.json'), JSON.stringify({
    v: 1,
    receivedAt: now - 1000,
    payload: {
      session_id: 's',
      transcript_path: path.join(p.projects, 'proj', 's.jsonl'),
      cwd: '/work/app',
      model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' },
      context_window: { total_input_tokens: 1, total_output_tokens: 1, context_window_size: 200000, used_percentage: 1 },
      cost: { total_cost_usd: 1 },
      rate_limits: { seven_day: { used_percentage: 40, resets_at: resetsAt / 1000 } },
    },
    computed: { account: 'Pessoa', dirName: 'app', model: { label: 'Opus 5.5', family: 'opus' } },
  }));
  fs.writeFileSync(p.claudeJson, JSON.stringify({ oauthAccount: { accountUuid: 'uuid-hist', displayName: 'Pessoa' } }));
  const id = createHash('sha256').update('uuid-hist').digest('hex').slice(0, 16);
  // uma leitura por hora nas últimas 25 h: de 30% a 40%, e nas últimas 4 h mais rápido
  const samples = [];
  for (let h = 25; h >= 0; h--) samples.push([now - h * HOUR, h > 4 ? 30 + (25 - h) * 0.2 : 36 + (4 - h) * 1]);
  samples[samples.length - 1][1] = 40;
  fs.writeFileSync(p.electronState, JSON.stringify({ limitHistory: { [id]: { seven_day: { resetsAt, samples } } } }));
  const snap = await createStore(nodeIo(p, { alive: () => true })).tick(now);
  const w = snap.limits.windows.find((x) => x.id === 'seven_day');
  assert.equal(w.used, 40);
  assert.ok(w.recent && w.recent.rate >= 0 && w.recent.spanMs >= 23 * HOUR, 'o ritmo de agora, com um dia de leituras');
  assert.ok(w.burst && w.burst.rate > 0 && w.burst.spanMs <= 6 * HOUR, 'o pico das últimas horas (só a semana)');
  const m = gaugeModel(w, effectivePace(w, now));
  assert.equal(m.recent, true);
  assert.ok(m.avgRate > 0 && m.tick != null, 'a média da janela vira o traço');
  assert.ok(m.burst && m.burst.rate > 0);
  fs.rmSync(root, { recursive: true, force: true });
});

// ── pt e en ──────────────────────────────────────────────────────────────────────────────
const at = (day, h, min = 0) => new Date(2026, 8, day, h, min).getTime(); // 2026-09-<day>, hora local

test('português: o que o Electron mostra (a lib por trás)', () => {
  const now = at(25, 12);
  assert.equal(pt.fmtReset(now + 2 * DAY + 6 * HOUR, now).text, '2d 06h');
  assert.equal(pt.fmtReset(now - 1, now).text, 'agora');
  assert.equal(pt.fmtRate(5.1 / DAY, 'dia'), '5,1%/dia');
  assert.equal(pt.fmtRate(17 / HOUR, 'h'), '17%/h');
  assert.equal(pt.resetAt(at(25, 20), now), '20:00');
  assert.equal(pt.resetAt(at(27, 20), now), 'dom 20:00'); // 27/09/2026 é domingo
  assert.equal(pt.when(at(25, 16, 10), now), 'às 16:10');
  assert.equal(pt.ago(now - 5 * 60e3, now), 'há 5 min');
  assert.equal(pt.spanText(25 * 60e3), 'nos últimos 25 min');
  assert.equal(pt.spanText(HOUR), 'na última hora');
  assert.equal(pt.spanText(24 * HOUR), 'nas últimas 24 h');
  assert.equal(pt.spanShort(3.6 * HOUR), 'últimas 4 h');
  assert.equal(pt.perHour(4.5 / HOUR), '4,5');
  assert.equal(pt.perHour(12 / HOUR), '12');
});

test('inglês: contagem, ritmo e datas sem português', () => {
  const now = at(25, 12);
  assert.equal(en.fmtReset(now + 2 * DAY + 6 * HOUR, now).text, '2d 06h');
  assert.equal(en.fmtReset(now + 54 * 60e3, now).text, '54min');
  assert.equal(en.fmtReset(now - 1, now).text, 'now');
  assert.equal(en.fmtReset(null, now), null);
  assert.equal(en.fmtRate(5.1 / DAY, 'dia'), '5.1%/day');
  assert.equal(en.fmtRate(17 / HOUR, 'h'), '17%/h');
  assert.equal(en.fmtRate(0.01 / DAY, 'dia'), '<0.1%/day');
  assert.equal(en.fmtRate(0, 'h'), '0%/h');
  assert.equal(en.fmtRate(null, 'h'), '—');
  assert.equal(en.fmtRate(12 / DAY, 'dia'), '12%/day');
  assert.equal(en.resetAt(at(25, 20), now), '20:00');
  assert.equal(en.resetAt(at(27, 20), now), 'Sun 20:00');
  assert.equal(en.resetAt(at(10 + 25, 0), now) /* 35/09 = 05/10 */, '10/05 00:00');
  assert.equal(en.when(at(25, 16, 10), now), 'at 16:10');
  assert.equal(en.when(at(27, 0), now), 'Sun at 00:00');
  assert.equal(en.when(at(40, 9), now), '10/10 at 09:00');
  assert.equal(en.ago(0, now), '');
  assert.equal(en.ago(now - 10e3, now), 'now');
  assert.equal(en.ago(now - 5 * 60e3, now), '5 min ago');
  assert.equal(en.ago(now - 2 * HOUR, now), '2 h ago');
  assert.equal(en.ago(now - 3 * DAY, now), '3 d ago');
  assert.equal(en.spanText(25 * 60e3), 'in the last 25 min');
  assert.equal(en.spanText(HOUR), 'in the last hour');
  assert.equal(en.spanText(24 * HOUR), 'in the last 24 h');
  assert.equal(en.spanShort(3.6 * HOUR), 'last 4 h');
  assert.equal(en.perHour(4.5 / HOUR), '4.5');
  assert.equal(en.perHour(12 / HOUR), '12');
  // nada em português escapa: nenhuma saída leva "dia", "agora", "às", "há", "ritmo"
  const all = [en.fmtRate(5.1 / DAY, 'dia'), en.fmtReset(now - 1, now).text, en.when(at(27, 0), now), en.ago(now - 5 * 60e3, now), en.spanText(HOUR)].join(' ');
  assert.doesNotMatch(all, /dia|agora|às|há|ritmo|últim|sex|sáb|qui|qua|ter|seg|dom/);
});
