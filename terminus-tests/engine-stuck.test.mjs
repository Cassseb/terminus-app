// Terminus: o "pode ter travado" no motor (engine.js, pacote S2) — o `s.stuck` de cada sessão do retrato, pelo
// `stuckOf` do main.mjs do Electron (literal em lib/assistant-main.js): trabalhando sem nenhum movimento (o transcript,
// a statusline, a hora em que começou) há 20 min ou mais, nunca nos 2 primeiros minutos do Terminus nem sem o
// transcript lido. E o que o motor dá ao host das funções do assistente master (lib/assistant-host.js): o transcript de
// cada sessão e o fim dele já lido. Dados montados numa pasta temporária.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../defaults/mods/terminus/engine.js';
import { BOOT_AT } from '../defaults/mods/terminus/lib/assistant-main.js';
import { transcriptFor, transcripts, feedChanges } from '../defaults/mods/terminus/lib/assistant-host.js';
import { nodeIo } from './node-io.mjs';

const write = (file, value) => fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));

function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-stuck-'));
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
  return { root, p };
}

/** Uma sessão no registro, a statusline dela (de `fedAt`) e o transcript (escrito em `movedAt`, ou nenhum). */
function session(p, { pid, id, status, since, fedAt, movedAt = null }) {
  write(path.join(p.sessions, `${pid}.json`), { pid, sessionId: id, cwd: '/work/app', startedAt: 1, name: id, status, statusUpdatedAt: since, updatedAt: since });
  const transcript = path.join(p.projects, 'proj', `${id}.jsonl`);
  write(path.join(p.feeds, `${id}.json`), {
    v: 1,
    receivedAt: fedAt,
    payload: { session_id: id, transcript_path: transcript, cwd: '/work/app', model: { id: 'claude-haiku-5-5', display_name: 'Haiku 5.5' }, cost: { total_cost_usd: 0.1 } },
    computed: { dirName: 'app', model: { label: 'Haiku 5.5', family: 'haiku' } },
  });
  if (movedAt != null) {
    write(transcript, `${JSON.stringify({ type: 'assistant', timestamp: new Date(movedAt).toISOString(), message: { content: [{ type: 'text', text: `rodando a migração de ${id}` }] } })}\n`);
    const t = new Date(movedAt);
    fs.utimesSync(transcript, t, t);
  }
  return transcript;
}

const MIN = 60e3;

test('o motor põe `s.stuck` como o Electron: trabalhando e parada há 20 min ou mais; parada, fresca ou sem transcript, não', async () => {
  const { root, p } = world();
  // bem depois do começo do Terminus (os 2 primeiros minutos não contam)
  const now = Math.max(BOOT_AT, Date.now()) + 10 * MIN;
  const travada = session(p, { pid: 101, id: 'travada', status: 'busy', since: now - 60 * MIN, fedAt: now - 45 * MIN, movedAt: now - 40 * MIN });
  session(p, { pid: 102, id: 'andando', status: 'busy', since: now - 60 * MIN, fedAt: now - 45 * MIN, movedAt: now - MIN });
  session(p, { pid: 103, id: 'parada', status: 'idle', since: now - 60 * MIN, fedAt: now - 45 * MIN, movedAt: now - 40 * MIN });
  session(p, { pid: 104, id: 'sem-transcript', status: 'busy', since: now - 60 * MIN, fedAt: now - 45 * MIN });
  const store = createStore(nodeIo(p, { alive: () => true }));
  const snap = await store.tick(now);
  const by = Object.fromEntries(snap.sessions.map((s) => [s.id, s.stuck]));
  assert.deepEqual(by.travada, { since: now - 40 * MIN }, 'o último movimento foi o transcript, há 40 min');
  assert.equal(by.andando, null, 'o transcript mexeu há 1 min');
  assert.equal(by.parada, null, 'parada não trava');
  assert.equal(by['sem-transcript'], null, 'sem o transcript lido, não se sabe');
  // a statusline que mudou depois conta como movimento
  write(path.join(p.feeds, 'travada.json'), { ...JSON.parse(fs.readFileSync(path.join(p.feeds, 'travada.json'), 'utf8')), receivedAt: now - 5 * MIN, payload: { ...JSON.parse(fs.readFileSync(path.join(p.feeds, 'travada.json'), 'utf8')).payload, cost: { total_cost_usd: 0.2 } } });
  const later = await store.tick(now + 1000);
  assert.equal(later.sessions.find((s) => s.id === 'travada').stuck, null);
  // o host das funções do assistente master vê o que o motor leu
  assert.equal(transcriptFor('travada'), travada);
  const t = transcripts.get(travada);
  assert.equal(t.entries.length, 1);
  assert.equal(t.mtimeMs, now - 40 * MIN);
  assert.equal(feedChanges.get('travada').at, now - 5 * MIN);
  assert.equal(transcripts.get(path.join(p.projects, 'nada.jsonl')), undefined);
  fs.rmSync(root, { recursive: true, force: true });
});

test('nos 2 primeiros minutos do Terminus não há travada (o Electron também espera)', async () => {
  const { root, p } = world();
  const now = BOOT_AT + MIN;
  session(p, { pid: 101, id: 'travada', status: 'busy', since: now - 60 * MIN, fedAt: now - 45 * MIN, movedAt: now - 40 * MIN });
  const snap = await createStore(nodeIo(p, { alive: () => true })).tick(now);
  assert.equal(snap.sessions[0].stuck, null);
  fs.rmSync(root, { recursive: true, force: true });
});
