// Terminus: compara, nesta máquina, o retrato do motor novo (engine.js) com o
// do Terminus em Electron (o código dele, em ~/znotch), com os mesmos dados.
//   node terminus-tests/compare-electron.mjs
import { join } from 'node:path';
import { homedir } from 'node:os';
import { readFileSync } from 'node:fs';
import { createStore } from '../defaults/mods/terminus/engine.js';
import { nodeIo, isAlive } from './node-io.mjs';

const Z = 'file:///' + join(homedir(), 'znotch', 'src').replace(/\\/g, '/') + '/';
const { buildSnapshot, stampFeeds } = await import(Z + 'shared/snapshot.mjs');
const { readFeeds, readRegistry, readAccount, readAccountName } = await import(Z + 'main/local.mjs');
const { detectPending, readTail } = await import(Z + 'main/pending.mjs');

const h = homedir();
const paths = {
  feeds: join(process.env.LOCALAPPDATA, 'Terminus', 'feed'),
  assistant: join(process.env.LOCALAPPDATA, 'Terminus', 'assistant'),
  sessions: join(h, '.claude', 'sessions'),
  projects: join(h, '.claude', 'projects'),
  claudeJson: join(h, '.claude.json'),
  claudeSettings: join(h, '.claude', 'settings.json'),
  electronState: join(process.env.APPDATA, 'Terminus', 'state.json'),
  ledger: join(process.env.LOCALAPPDATA, 'Terminus', 'ledger.json'),
};
const now = Date.now();
const store = createStore(nodeIo(paths));
await store.tick(now - 5000); // o primeiro tique só começa a contar a espera de 3 s
const ours = await store.tick(now);

// O Electron, com o código dele.
const feeds = stampFeeds(readFeeds(paths.feeds, now), new Map());
const registry = readRegistry(paths.sessions, isAlive);
const state = JSON.parse(readFileSync(paths.electronState, 'utf8'));
const account = readAccount(paths.claudeJson);
const pending = {};
for (const r of registry.filter((r) => r.alive)) {
  const file = feeds.find((f) => f.payload.session_id === r.sessionId)?.payload?.transcript_path;
  const st = r.status === 'busy' || r.status === 'waiting' ? r.status : 'idle';
  const p = file ? detectPending(readTail(file), st) : null;
  if (p) pending[r.sessionId] = p;
}
const theirs = buildSnapshot({
  now, feeds, registry, oauth: state.oauth ?? null, anthropic: null,
  accountFallback: readAccountName(paths.claudeJson), accountId: account?.id ?? null,
  accountPhases: state.accountPhases ?? {}, pinnedId: null, previousFocusId: null, ledger: { buckets: JSON.parse(readFileSync(paths.ledger, 'utf8')).buckets, ready: true },
  pending, where: {}, modes: {}, history: state.limitHistory?.[account?.id ?? '-'] ?? null, extraSessions: [],
});
for (const s of theirs.sessions) if (state.nicknames?.[s.id]) s.name = state.nicknames[s.id];

const pick = (s) => ({ id: s.id, name: s.name, state: s.state, model: s.model?.label ?? s.model, effort: s.effort, ctx: s.ctx?.pct, cost: s.cost?.usd, pending: s.pending?.kind ?? null, account: s.otherAccount ?? null, share: s.share ?? null });
const win = (w) => ({ id: w.id, used: w.used, resetsAt: w.resetsAt, recent: w.recent?.rate ?? null });
let diffs = 0;
const a = theirs.sessions.map(pick), b = ours.sessions.map(pick);
if (JSON.stringify(a) !== JSON.stringify(b)) { diffs++; console.log('SESSÕES DIFERENTES\n Electron:', a, '\n novo:', b); }
const la = (theirs.limits?.windows ?? []).map(win), lb = (ours.limits?.windows ?? []).map(win);
if (JSON.stringify(la) !== JSON.stringify(lb)) { diffs++; console.log('LIMITES DIFERENTES\n Electron:', la, '\n novo:', lb); }
if (theirs.account !== ours.account) { diffs++; console.log('CONTA', theirs.account, ours.account); }
console.log(`${b.length} sessões, limites ${lb.map((w) => `${w.id} ${w.used}%`).join(', ')}, modos ${ours.sessions.map((s) => s.mode).join('/')}: ` + (diffs ? `${diffs} diferença(s)` : 'IGUAL ao Electron'));
process.exit(diffs ? 1 : 0);
