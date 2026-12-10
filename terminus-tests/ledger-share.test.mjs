// Terminus: a trava do tique. O motor (engine.js) entrega ao buildSnapshot (lib/, sem mudar) o livro-razão
// enxuto e guarda a fatia de cada sessão; aqui se confere que a fatia é a MESMA da conta com o livro-razão
// inteiro (a menos do arredondamento da soma), em mundos sorteados com os casos de borda das comparações
// de lib/share.js, e que só a parte `buckets` do ledger.json é lida quando a forma é a de sempre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSnapshot } from '../defaults/mods/terminus/lib/snapshot.js';
import { BUCKET_MS } from '../defaults/mods/terminus/lib/share.js';
import { WINDOW_MS } from '../defaults/mods/terminus/lib/pace.js';
import { createStore, compactLedger, ledgerCuts, ledgerBuckets, LEDGER_REST_ID } from '../defaults/mods/terminus/engine.js';
import { nodeIo } from './node-io.mjs';

/** Um gerador pequeno e repetível (os mundos são os mesmos a cada rodada). */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const NOW = 1_796_900_000_000 - (1_796_900_000_000 % BUCKET_MS);

/** Um mundo: sessões abertas e fechadas, duas contas, o histórico das duas janelas, fatias nas bordas. */
function world(seed) {
  const r = rng(seed);
  const reset5 = NOW + Math.floor(r() * 4) * 3600e3 + 20 * 60e3;
  const reset7 = NOW + Math.floor(1 + r() * 5) * 24 * 3600e3;
  const otherReset7 = reset7 + 2 * 24 * 3600e3 + 7 * 3600e3;
  const live = Array.from({ length: 2 + Math.floor(r() * 5) }, (_, i) => `viva-${i}`);
  const dead = Array.from({ length: 20 + Math.floor(r() * 60) }, (_, i) => `fechada-${i}`);
  const otherLive = r() < 0.5 ? ['outra-conta'] : [];
  // o histórico: leituras a cada 2–12 min nas últimas ~26 h, ora subindo, ora paradas
  const history = {};
  for (const [id, resetsAt, span] of [
    ['five_hour', reset5, Math.min(5 * 3600e3 - (reset5 - NOW), 4 * 3600e3)],
    ['seven_day', reset7, 26 * 3600e3],
  ]) {
    const samples = [];
    let t = NOW - span;
    let used = Math.floor(r() * 20);
    while (t < NOW) {
      samples.push([Math.round(t), used]);
      if (r() < 0.4) used += 1 + Math.floor(r() * 3);
      t += (2 + r() * 10) * 60e3;
    }
    history[id] = { resetsAt, samples };
  }
  const sampleTimes = Object.values(history).flatMap((h) => h.samples.map((s) => s[0]));
  // as fatias: espalhadas nos 8 dias, e nas bordas exatas das comparações (t = reset, t + 5 min = começo,
  // t = uma leitura, t + 5 min = uma leitura), com custo zero às vezes e uma chave que não é número
  const edges = [reset5, reset7, reset5 - WINDOW_MS.five_hour - BUCKET_MS, reset7 - WINDOW_MS.seven_day - BUCKET_MS, ...sampleTimes.flatMap((x) => [x, x - BUCKET_MS])];
  const buckets = {};
  for (const sid of [...live, ...dead, ...otherLive]) {
    const b = {};
    const n = 1 + Math.floor(r() * 25);
    for (let i = 0; i < n; i++) {
      const t = r() < 0.3 ? edges[Math.floor(r() * edges.length)] : NOW - Math.floor(r() * 8 * 288) * BUCKET_MS;
      b[String(t)] = (b[String(t)] ?? 0) + (r() < 0.1 ? 0 : Math.round(r() * 1e6) / 1e4);
    }
    if (r() < 0.05) b['não-é-hora'] = 1;
    buckets[sid] = b;
  }
  // os feeds: as janelas desta conta e, para a sessão da outra conta, a semana dela
  const feed = (sid, rl) => ({ receivedAt: NOW - 30e3, changedAt: NOW - 30e3, changeSeen: true, payload: { session_id: sid, cwd: '/w', rate_limits: rl } });
  const mineRl = { five_hour: { used_percentage: 40, resets_at: reset5 / 1000 }, seven_day: { used_percentage: 61, resets_at: reset7 / 1000 } };
  const feeds = [...live.map((sid) => feed(sid, mineRl)), ...otherLive.map((sid) => feed(sid, { five_hour: { used_percentage: 12, resets_at: (reset5 + 3600e3) / 1000 }, seven_day: { used_percentage: 33, resets_at: otherReset7 / 1000 } }))];
  const registry = [...live, ...otherLive].map((sid, i) => ({ pid: 100 + i, sessionId: sid, status: 'idle', alive: true, startedAt: 1 }));
  const oauth = { observedAt: NOW - 60e3, status: 'ok', accountId: 'conta-a', windows: [{ id: 'five_hour', label: '5h', used: 40, resetsAt: reset5 }, { id: 'seven_day', label: '7d', used: 61, resetsAt: reset7 }] };
  return {
    input: {
      now: NOW,
      feeds,
      registry,
      oauth,
      accountId: 'conta-a',
      accountPhases: { 'conta-a': { phase: reset7 % (7 * 24 * 3600e3) }, 'conta-b': { phase: otherReset7 % (7 * 24 * 3600e3), name: 'B' } },
      history,
      ledger: { buckets, ready: true },
      extraSessions: [],
    },
    keep: new Set(registry.map((x) => x.sessionId)),
  };
}

function sharesOf(snap) {
  return Object.fromEntries(snap.sessions.map((s) => [s.id, s.share]));
}

function assertSameShares(a, b, label) {
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), `${label}: as mesmas sessões`);
  for (const id of Object.keys(a)) {
    for (const k of ['five_hour', 'seven_day']) {
      const x = a[id]?.[k];
      const y = b[id]?.[k];
      assert.equal(x == null, y == null, `${label}: ${id} ${k} existe nos dois`);
      if (x != null) assert.ok(Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x)), `${label}: ${id} ${k}: ${x} ≠ ${y}`);
    }
  }
}

test('o livro-razão enxuto dá a mesma fatia de cada sessão que o inteiro (200 mundos sorteados, com as bordas)', () => {
  let someShare = 0;
  let someOther = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const { input, keep } = world(seed);
    const full = buildSnapshot(input);
    const buckets = compactLedger(input.ledger.buckets, keep, ledgerCuts(input));
    assert.ok(buckets, `mundo ${seed}: enxugou`);
    const small = buildSnapshot({ ...input, ledger: { buckets, ready: true } });
    assertSameShares(sharesOf(full), sharesOf(small), `mundo ${seed}`);
    assert.deepEqual(small.limits, full.limits, `mundo ${seed}: os limites não mudam`);
    if (full.sessions.some((s) => s.share?.seven_day > 0)) someShare += 1;
    if (full.limits.others.length) someOther += 1;
  }
  assert.ok(someShare > 150, 'os mundos têm fatias de verdade');
  assert.ok(someOther > 50, 'e outra conta em muitos deles');
});

test('enxuto: as fechadas viram uma só, e as fatias que nenhum corte separa, uma só', () => {
  const { input, keep } = world(7);
  const buckets = compactLedger(input.ledger.buckets, keep, ledgerCuts(input));
  const sids = Object.keys(buckets);
  assert.ok(sids.includes(LEDGER_REST_ID));
  assert.equal(sids.length, keep.size + 1, 'as abertas e uma para as fechadas');
  const count = (bk) => Object.values(bk).reduce((n, b) => n + Object.keys(b).length, 0);
  assert.ok(count(buckets) < count(input.ledger.buckets) / 2, `${count(buckets)} fatias de ${count(input.ledger.buckets)}`);
});

test('enxuto: um custo negativo ou que não é número, um instante que não é número → não enxuga (vale o inteiro)', () => {
  const { input, keep } = world(3);
  const cuts = ledgerCuts(input);
  assert.equal(compactLedger({ a: { [NOW]: -1 } }, keep, cuts), null);
  assert.equal(compactLedger({ a: { [NOW]: '2' } }, keep, cuts), null);
  assert.equal(compactLedger({ a: { [NOW]: NaN } }, keep, cuts), null);
  assert.equal(compactLedger({ a: null }, keep, cuts), null);
  assert.equal(ledgerCuts({ ...input, history: { five_hour: { samples: [['x', 1]] } } }), null);
  assert.equal(ledgerCuts({ ...input, oauth: { windows: [{ id: 'five_hour', resetsAt: 'amanhã' }] } }), null);
});

test('ledgerBuckets: só os buckets na forma do Electron; qualquer outra, o arquivo inteiro', () => {
  const buckets = { s1: { [NOW]: 1.5 }, s2: { [NOW - BUCKET_MS]: 0.25 } };
  const files = { 'C:\\x\\"buckets":\\a.jsonl': { offset: 1, size: 2, mtimeMs: 3, recent: { m: 1 } } };
  assert.deepEqual(ledgerBuckets(JSON.stringify({ v: 1, files, buckets })), buckets);
  assert.deepEqual(ledgerBuckets(JSON.stringify({ v: 1, files, buckets }, null, 2)), buckets, 'com espaços');
  assert.deepEqual(ledgerBuckets(JSON.stringify({ v: 1, buckets, files })), buckets, 'buckets antes: o inteiro');
  assert.deepEqual(ledgerBuckets(JSON.stringify({ v: 1, buckets, files: { a: { buckets: { x: 1 } } } })), buckets, 'um buckets de dentro não engana');
  assert.equal(ledgerBuckets('{"v":1,"files":{}'), null, 'cortado');
  assert.equal(ledgerBuckets(null), null);
  assert.equal(ledgerBuckets(JSON.stringify({ v: 1 })), null);
});

test('o tique: a fatia é a da conta inteira, guardada enquanto nada muda, refeita quando o livro-razão muda', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-ledger-'));
  const p = {
    feeds: path.join(root, 'feed'),
    assistant: path.join(root, 'assistant'),
    sessions: path.join(root, 'claude', 'sessions'),
    projects: path.join(root, 'claude', 'projects'),
    claudeJson: path.join(root, 'claude.json'),
    claudeSettings: path.join(root, 'claude', 'settings.json'),
    electronState: path.join(root, 'state.json'),
    ledger: path.join(root, 'ledger.json'),
  };
  for (const d of [p.feeds, p.sessions, p.projects]) fs.mkdirSync(d, { recursive: true });
  const now = Date.now();
  const reset5 = now + 2 * 3600e3;
  const reset7 = now + 3 * 24 * 3600e3;
  const ids = ['a', 'b'];
  ids.forEach((id, i) => {
    fs.writeFileSync(path.join(p.sessions, `${200 + i}.json`), JSON.stringify({ pid: 200 + i, sessionId: id, cwd: '/w', startedAt: 1, status: 'idle', statusUpdatedAt: now - 60e3 }));
    fs.writeFileSync(path.join(p.feeds, `${id}.json`), JSON.stringify({ receivedAt: now - 1000, payload: { session_id: id, cwd: '/w', rate_limits: { five_hour: { used_percentage: 30, resets_at: reset5 / 1000 }, seven_day: { used_percentage: 50, resets_at: reset7 / 1000 } } } }));
  });
  const slot = (ms) => now - ms - ((now - ms) % BUCKET_MS);
  const samples = [[now - 3 * 3600e3, 20], [now - 2 * 3600e3, 25], [now - 3600e3, 25], [now - 600e3, 30]];
  fs.writeFileSync(p.claudeJson, JSON.stringify({ oauthAccount: { accountUuid: 'u', displayName: 'P' } }));
  const store = createStore(nodeIo(p, { alive: (pid) => pid === 200 || pid === 201 }));
  await store.tick(now);
  // o state.json com o histórico desta conta (o id é o do motor: sha256 do uuid)
  const { sha256 } = await import('../defaults/mods/terminus/lib/sha256.js');
  const accountId = sha256('u').slice(0, 16);
  fs.writeFileSync(p.electronState, JSON.stringify({ limitHistory: { [accountId]: { seven_day: { resetsAt: reset7, samples }, five_hour: { resetsAt: reset5, samples } } } }));
  const ledgerOf = (extra) => ({ v: 1, files: { f: { offset: 1 } }, buckets: { a: { [slot(2.5 * 3600e3)]: 2, [slot(30 * 60e3)]: 1 }, b: { [slot(90 * 60e3)]: 3 }, velha: { [slot(4 * 3600e3)]: 5, [slot(26 * 3600e3)]: 1 }, ...extra } });
  fs.writeFileSync(p.ledger, JSON.stringify(ledgerOf({})));
  const fullShares = (book, state) =>
    sharesOf(
      buildSnapshot({
        now,
        feeds: ids.map((id) => ({ ...JSON.parse(fs.readFileSync(path.join(p.feeds, `${id}.json`), 'utf8')) })),
        registry: ids.map((id, i) => ({ pid: 200 + i, sessionId: id, cwd: '/w', startedAt: 1, status: 'idle', statusUpdatedAt: now - 60e3, alive: true })),
        accountId,
        accountPhases: {},
        ledger: { buckets: book.buckets, ready: true },
        history: state.limitHistory[accountId],
      }),
    );
  const t1 = now + 20_000;
  const s1 = await store.tick(t1);
  const want1 = fullShares(ledgerOf({}), JSON.parse(fs.readFileSync(p.electronState, 'utf8')));
  assertSameShares(sharesOf(s1), want1, 'primeiro');
  assert.ok(s1.sessions.every((s) => s.share && s.share.five_hour > 0), 'as duas sessões gastaram na janela de 5 h');
  // nada mudou: a mesma fatia (guardada)
  const s2 = await store.tick(t1 + 2000);
  assertSameShares(sharesOf(s2), want1, 'guardada');
  // o livro-razão muda (outra gravação do Electron): a fatia é refeita
  fs.writeFileSync(p.ledger, JSON.stringify(ledgerOf({ b: { [slot(90 * 60e3)]: 3, [slot(20 * 60e3)]: 40 } })));
  fs.utimesSync(p.ledger, new Date(), new Date(Date.now() + 5000));
  const s3 = await store.tick(t1 + 20_000);
  const want3 = fullShares(ledgerOf({ b: { [slot(90 * 60e3)]: 3, [slot(20 * 60e3)]: 40 } }), JSON.parse(fs.readFileSync(p.electronState, 'utf8')));
  assertSameShares(sharesOf(s3), want3, 'refeita');
  assert.ok(s3.sessions.find((s) => s.id === 'b').share.five_hour > s1.sessions.find((s) => s.id === 'b').share.five_hour, 'b gastou mais');
});
