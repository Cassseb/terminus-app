// Terminus (S8): o motor (engine.js) no dono — o estado próprio da parte `usage` (a consulta de uso, as fases e o
// histórico da memória dela, como o `rebuild` do Electron) e o ledger.json nosso, cuja hora não diz mais que o
// Electron está aberto (só um gravador de fora diz) —, e o que ele dá à parte `usage` (os feeds, a conta).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createStore } from '../defaults/mods/terminus/engine.js';
import { nodeIo } from './node-io.mjs';

const made = [];
after(() => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const write = (file, value) => fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
const HOUR = 3600e3;

function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-engine-s8-'));
  made.push(root);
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
  return { root, p };
}

const oauthWith = (used, now) => ({ status: 'ok', observedAt: now - 1000, windows: [{ id: 'five_hour', label: '5h', used, resetsAt: now + 2 * HOUR }, { id: 'seven_day', label: '7d', used: 50, resetsAt: now + 3 * 24 * HOUR }] });

test('o ledger.json gravado há pouco diz que o Electron está aberto; sendo nosso, só um gravador de fora diz', async () => {
  const { p } = world();
  const now = Date.now();
  write(p.ledger, '{"v":1,"files":{},"buckets":{}}');
  const store = createStore(nodeIo(p));
  assert.equal((await store.tick(now)).electronAlive, true, 'o espelho: a hora do arquivo do Electron');
  store.ownLedger(true);
  assert.equal((await store.tick(now + 1000)).electronAlive, false, 'o dono: a hora é a nossa');
  store.foreignWrite(now + 1500);
  assert.equal((await store.tick(now + 2000)).electronAlive, true, 'outro programa gravou por cima: o Electron voltou');
  assert.equal((await store.tick(now + 1500 + 61_000)).electronAlive, false, 'e passa depois de 60 s sem outro aviso');
  // o aviso vale os 60 s mesmo depois de a parte soltar o arquivo (o modo desce para o espelho e fica lá)
  store.foreignWrite(now + 70_000);
  store.ownLedger(false);
  assert.equal((await store.tick(now + 80_000)).electronAlive, true);
  // passado o aviso, de volta à hora do arquivo do Electron (relida a cada 15 s): velha, ele está fechado
  assert.equal((await store.tick(now + 70_000 + 61_000)).electronAlive, false);
});

test('no dono, a consulta de uso, as fases e o histórico vêm da memória da parte `usage`; os apelidos, do arquivo', async () => {
  const { p } = world();
  const now = Date.now();
  write(p.claudeJson, { oauthAccount: { accountUuid: 'uuid-ana', displayName: 'Ana' } });
  const id = createHash('sha256').update('uuid-ana').digest('hex').slice(0, 16);
  write(p.electronState, { oauth: oauthWith(10, now), nicknames: { s1: { name: 'loja', at: now } } });
  const store = createStore(nodeIo(p));
  let snap = await store.tick(now);
  assert.equal(snap.limits.windows.find((w) => w.id === 'five_hour').used, 10, 'sem o estado próprio: o do arquivo');
  const history = { [id]: { five_hour: { resetsAt: now + 2 * HOUR, samples: [[now - 2 * HOUR, 20], [now - HOUR, 60]] } } };
  store.setOwnState(() => ({ oauth: oauthWith(77, now), accountPhases: {}, limitHistory: history }));
  snap = await store.tick(now + 2000);
  const five = snap.limits.windows.find((w) => w.id === 'five_hour');
  assert.equal(five.used, 77, 'o da memória');
  assert.ok(five.recent, 'o ritmo de agora, do histórico da memória');
  store.setOwnState(null);
  snap = await store.tick(now + 4000);
  assert.equal(snap.limits.windows.find((w) => w.id === 'five_hour').used, 10, 'desligado: o arquivo de novo');
});

test('o motor dá à parte `usage` os feeds do último tique e a conta logada (relida já, se o arquivo mudou)', async () => {
  const { p } = world();
  const now = Date.now();
  write(path.join(p.feeds, 's1.json'), { v: 1, receivedAt: now - 1000, payload: { session_id: 's1', rate_limits: { five_hour: { used_percentage: 5, resets_at: Math.floor((now + HOUR) / 1000) } } } });
  write(p.claudeJson, { oauthAccount: { accountUuid: 'uuid-ana', displayName: 'Ana' } });
  const store = createStore(nodeIo(p));
  await store.tick(now);
  assert.equal(store.feeds().length, 1);
  assert.equal(store.feeds()[0].payload.session_id, 's1');
  const a = await store.account();
  assert.equal(a.name, 'Ana');
  assert.equal(a.id, createHash('sha256').update('uuid-ana').digest('hex').slice(0, 16));
  // o /login trocou a conta: relida na hora pedida, sem esperar os 10 s
  await new Promise((r) => setTimeout(r, 20));
  write(p.claudeJson, { oauthAccount: { accountUuid: 'uuid-bia', displayName: 'Bia' } });
  assert.equal((await store.account(true)).name, 'Bia');
  store.statusNow();
});
