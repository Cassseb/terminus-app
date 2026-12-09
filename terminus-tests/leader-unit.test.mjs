// Terminus: a parte `leader` do pacote G5 (defaults/mods/terminus/units/leader-core.js): as ferramentas do líder
// pelo correio (terminus_persona, terminus_open, terminus_close), os pedidos que esperam o clique do dono, os
// limites (2 pedidos, 3 temporários, 8 terminais) e as recusas, a nota de contexto, "Levar ao líder", e o espelho,
// que mostra os pedidos do Electron sem gravar nada. O motor das automações é o de verdade (no lugar do G1).
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createLeader, draftWhyOf, helperKeepWhy, requestsView, toLeaderText, askOf, REQUEST_KEEP_MS } from '../defaults/mods/terminus/units/leader-core.js';
import { HELPER_LIMITS } from '../defaults/mods/terminus/lib/leader.js';
import { T } from '../defaults/mods/terminus/texts/members.js';
import { tmpDir, modes, pathsFor, fakeIo, fakeSvc, withAutomation, sess, sha, settle } from './g5-fakes.mjs';

const TASK = 'revise o diff do login (src/login.ts) e mande os achados ao líder, na ordem de gravidade';
const OPEN = { agente: 'claude', persona: 'revisor', tarefa: TASK, motivo: 'uma revisão independente antes do aval' };
const SUMMARY = 'revisou o login: 2 achados (src/login.ts:40 e :88), nada corrigido, falta o teste do token';
// a caixa do prompt do Claude Code (as telas dos testes do Electron, actions.test.mjs)
const SEP = '─'.repeat(60);
const idle = (input) => ['  ▝▝ ▝▝    ~\\work', SEP, `❯ ${input}`, SEP, '  ⏵⏵ auto mode on (shift+tab to cycle)'];
const EMPTY_BOX = idle('');

/** Um mundo: a casa de dados, o motor, o serviço, a parte do líder e o que ela pediu ao app. */
function world({ mode = 'owner', screen = async () => EMPTY_BOX, dir = tmpDir() } = {}) {
  const paths = pathsFor(dir);
  const io = fakeIo(paths, { term: { terminalOf: (s) => s?.where?.terminal ?? null, screen: async (a) => screen(a), type: async () => ({ ok: true }) } });
  const svc = fakeSvc({ mode: mode === 'owner' ? modes.owner(dir) : modes[mode](), io });
  const { eng, snap } = withAutomation(svc, dir);
  svc.personas = { custom: () => [] };
  const notes = [];
  const killed = [];
  const opened = [];
  svc.members = { newMember: async (o) => (opened.push(o), { ok: true, command: 'claude' }) };
  const leader = createLeader(svc, { now: () => Date.now(), notify: (n) => notes.push(n), kill: async (a) => (killed.push(a), { ok: true }) });
  return { dir, paths, io, svc, eng, snap, leader, notes, killed, opened };
}

/** O grupo "Equipe": o líder `lead`, o membro fixo `b`, e o ajudante temporário `h` quando `helper`. */
function group(w, { helper = false, extra = [] } = {}) {
  const members = [{ sessionId: 'lead', peer: 'lead' }, { sessionId: 'b', peer: 'b' }, ...(helper ? [{ sessionId: 'h', peer: 'ajudante', persona: 'revisor', temp: true }] : []), ...extra];
  const live = members.map((m) => sess(m.sessionId, { peer: m.peer, where: { terminal: `t-${m.sessionId}` } }));
  w.svc.snap = w.snap(live);
  const id = w.eng.apply('group.save', { name: 'Equipe', members, leader: 'lead', announce: false }, w.svc.snap, Date.now()).id;
  w.svc.publish(w.snap(live));
  return { id, live, me: (sid) => w.svc.snap.sessions.find((s) => s.id === sid) };
}

test('terminus_open: só o líder pede; os outros ouvem quem é o líder', async () => {
  const w = world();
  const g = group(w);
  const L = w.svc.leader;
  assert.match((await L.terminus_open(g.me('b'), OPEN)).error, /só o líder do grupo usa esta ferramenta: peça ao líder, @lead/);
  assert.deepEqual(await L.terminus_open(sess('fora'), OPEN), { error: 'esta sessão não está em nenhum grupo do Terminus' });
});

test('terminus_open: o pedido vira cartão (24 h, no arquivo), avisa o dono e aparece no terminus_peers do líder', async () => {
  const w = world();
  const g = group(w);
  const r = await w.svc.leader.terminus_open(g.me('lead'), OPEN);
  assert.equal(r.ok, true, r.error);
  assert.match(r.text, /^Pedido feito ao dono: Um ajudante temporário: Revisor de código \(Claude Code\)/);
  const saved = JSON.parse(fs.readFileSync(w.paths.leaderRequests, 'utf8'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].status, 'proposed');
  assert.equal(saved[0].temp, true); // a persona de uso rápido nasce temporária
  assert.equal(saved[0].from, 'lead');
  assert.equal(w.notes.length, 1);
  assert.equal(w.notes[0].title, T.requestTitle('Equipe'));
  // o painel: no retrato e na fila do que pede você
  const s = w.svc.publish(w.snap(g.live));
  assert.equal(s.leaderRequests.length, 1);
  assert.equal(s.leaderRequests[0].from, 'lead');
  assert.equal(w.svc.attention.leader[0].kind, 'leader');
  assert.equal(w.svc.attention.leader[0].canAct, true);
  assert.match(w.svc.leader.status(g.me('lead')), /Os seus pedidos de terminal \(24 h\):\n- Um ajudante temporário: Revisor de código \(Claude Code\) — esperando o dono/);
  assert.equal(w.svc.leader.status(g.me('b')), null);
});

test('terminus_open: as recusas (persona, tarefa, motivo) e os limites 2 pedidos, 3 temporários e 8 terminais', async () => {
  const w = world();
  const g = group(w);
  const L = w.svc.leader;
  const lead = g.me('lead');
  assert.match((await L.terminus_open(lead, { ...OPEN, persona: 'lider' })).error, /o grupo já tem líder/);
  assert.match((await L.terminus_open(lead, { ...OPEN, persona: 'astronauta' })).error, /não há a persona astronauta/);
  assert.match((await L.terminus_open(lead, { ...OPEN, tarefa: 'curta' })).error, /^tarefa:/);
  assert.match((await L.terminus_open(lead, { ...OPEN, motivo: 'pq' })).error, /^motivo:/);
  // 2 pedidos esperando o dono: o terceiro espera
  assert.equal((await L.terminus_open(lead, OPEN)).ok, true);
  assert.equal((await L.terminus_open(lead, { ...OPEN, persona: 'testes' })).ok, true);
  assert.match((await L.terminus_open(lead, OPEN)).error, new RegExp(`já há ${HELPER_LIMITS.pending} pedidos esperando o dono`));
  // 3 ajudantes temporários abertos: não pede outro temporário
  const w2 = world();
  const g2 = group(w2, { extra: [1, 2, 3].map((i) => ({ sessionId: `h${i}`, peer: `h${i}`, temp: true })) });
  assert.match((await w2.svc.leader.terminus_open(g2.me('lead'), OPEN)).error, /já tem 3 ajudantes temporários abertos/);
  // 8 terminais no grupo: use os que estão lá
  const w3 = world();
  const g3 = group(w3, { extra: [1, 2, 3, 4, 5, 6].map((i) => ({ sessionId: `m${i}`, peer: `m${i}` })) });
  assert.match((await w3.svc.leader.terminus_open(g3.me('lead'), { ...OPEN, persona: 'testes' })).error, /o grupo já tem 8 terminais/);
});

test('o clique do dono: Recusar fecha o pedido; Abrir abre o membro novo com a tarefa em nome do líder', async () => {
  const w = world();
  const g = group(w);
  await w.svc.leader.terminus_open(g.me('lead'), OPEN);
  await w.svc.leader.terminus_open(g.me('lead'), { ...OPEN, persona: 'testes', temporario: false, modelo: 'sonnet', esforco: 'medium' });
  const [a, b] = JSON.parse(fs.readFileSync(w.paths.leaderRequests, 'utf8'));
  assert.deepEqual(await w.svc.request('leader.request', { op: 'drop', id: a.id }), { ok: true });
  assert.deepEqual(await w.svc.request('leader.request', { op: 'drop', id: a.id }), { error: 'este pedido já foi decidido' });
  assert.deepEqual(await w.svc.request('leader.request', { op: 'do', id: b.id }), { ok: true });
  assert.deepEqual(w.opened, [{ groupId: g.id, agent: 'claude', model: 'sonnet', effort: 'medium', persona: 'testes', temp: false, task: TASK, from: 'lead' }]);
  const saved = JSON.parse(fs.readFileSync(w.paths.leaderRequests, 'utf8'));
  assert.deepEqual(saved.map((x) => x.status), ['dropped', 'done']);
  assert.deepEqual(w.svc.publish(w.snap(g.live)).leaderRequests, []);
  assert.match(w.svc.leader.status(g.me('lead')), /recusado pelo dono[\s\S]*aberto/);
  // o membro novo que não abre: o pedido fica "não abriu", com o motivo
  await w.svc.leader.terminus_open(g.me('lead'), OPEN);
  w.svc.members.newMember = async () => ({ error: 'escolha a pasta do membro novo (a do líder não está aberta)' });
  const c = JSON.parse(fs.readFileSync(w.paths.leaderRequests, 'utf8')).at(-1);
  assert.deepEqual(await w.svc.request('leader.request', { op: 'do', id: c.id }), { error: 'escolha a pasta do membro novo (a do líder não está aberta)' });
  assert.equal(JSON.parse(fs.readFileSync(w.paths.leaderRequests, 'utf8')).at(-1).status, 'failed');
});

test('os pedidos guardados valem 24 h (lidos de novo ao abrir)', async () => {
  const dir = tmpDir();
  const now = Date.now();
  fs.writeFileSync(path.join(dir, 'pedidos-do-lider.json'), JSON.stringify([
    { id: 'r1', at: now - REQUEST_KEEP_MS - 1000, groupId: 'g', status: 'proposed', agent: 'claude', personaTitle: 'Revisor', temp: true },
    { id: 'r2', at: now - 1000, groupId: 'g', fromHandle: 'lead', status: 'proposed', agent: 'claude', personaTitle: 'Testes', temp: false, task: 'x', reason: 'y' },
  ]));
  const w = world({ dir });
  assert.deepEqual((await w.svc.request('leader.requests')).map((r) => r.id), ['r2']);
});

test('terminus_persona: dá e tira a persona na hora (ela vai digitada); o líder não troca a dele', async () => {
  const w = world();
  const g = group(w);
  const L = w.svc.leader;
  const r = await L.terminus_persona(g.me('lead'), { to: '@b', persona: 'testes' });
  assert.deepEqual(r, { ok: true, text: '@b agora é Testes e QA: a persona vai ao terminal dele agora.' });
  assert.equal(w.eng.data.groups[0].members.find((m) => m.sessionId === 'b').persona, 'testes');
  assert.ok(w.eng.data.jobs.some((j) => j.sessionId === 'b' && j.source?.what === 'persona' && /Testes e QA/.test(j.action.text)));
  // sem aviso do grupo (announce: false)
  assert.ok(!w.eng.data.jobs.some((j) => j.source?.what === 'announce'));
  assert.deepEqual(await L.terminus_persona(g.me('lead'), { to: 'b', persona: 'testes' }), { ok: true, text: '@b já está com a persona Testes e QA.' });
  assert.deepEqual(await L.terminus_persona(g.me('lead'), { to: 'b', persona: 'nenhuma' }), { ok: true, text: '@b ficou sem persona.' });
  assert.deepEqual(await L.terminus_persona(g.me('lead'), { to: 'lead', persona: 'testes' }), { error: 'a sua persona é a de líder: ela não troca' });
  assert.match((await L.terminus_persona(g.me('lead'), { to: 'b', persona: 'lider' })).error, /não há a persona lider/);
  assert.match((await L.terminus_persona(g.me('lead'), { to: 'zé', persona: 'testes' })).error, /não há @zé no grupo “Equipe”/);
});

test('terminus_close: só o temporário parado; grava a nota de contexto, tira do grupo sem o adeus e fecha a aba', async () => {
  const w = world();
  const g = group(w, { helper: true });
  const L = w.svc.leader;
  const lead = g.me('lead');
  assert.match((await L.terminus_close(lead, { to: 'b', resumo: SUMMARY })).error, /é um membro fixo do grupo/);
  assert.match((await L.terminus_close(lead, { to: 'ajudante', resumo: 'pouco' })).error, /^resumo:/);
  assert.deepEqual(await L.terminus_close(lead, { to: 'lead', resumo: SUMMARY }), { error: 'o líder não se fecha por aqui' });
  // trabalhando: espera
  w.svc.publish(w.snap(g.live.map((s) => (s.id === 'h' ? { ...s, state: 'busy' } : s))));
  assert.deepEqual(await L.terminus_close(lead, { to: 'ajudante', resumo: SUMMARY }), { error: '@ajudante está trabalhando: feche quando ele parar' });
  w.svc.publish(w.snap(g.live));
  w.svc.relay = { sendAs: () => ({ ok: true }), timeline: () => [{ from: 'h', toHandle: 'lead', at: Date.now(), text: 'achei 2 problemas' }, { from: 'b', toHandle: 'lead', at: Date.now(), text: 'não é dele' }] };
  const r = await L.terminus_close(lead, { to: '@ajudante', resumo: SUMMARY });
  assert.equal(r.ok, true, r.error);
  assert.match(r.text, /^@ajudante saiu do grupo e o terminal foi fechado\. O contexto ficou em /);
  const dir = path.join(w.paths.contexts, 'equipe');
  const [file] = fs.readdirSync(dir);
  assert.match(file, /^\d{4}-\d{2}-\d{2}-\d{4}-revisor-ajudante\.md$/);
  const note = fs.readFileSync(path.join(dir, file), 'utf8');
  assert.match(note, /^# Revisor de código — @ajudante \(grupo Equipe\)/);
  assert.match(note, new RegExp(SUMMARY.replace(/[()]/g, '\\$&')));
  assert.match(note, /claude --resume h/);
  assert.match(note, /achei 2 problemas/);
  assert.doesNotMatch(note, /não é dele/);
  assert.ok(!w.eng.data.groups[0].members.some((m) => m.sessionId === 'h'));
  assert.ok(!w.eng.data.jobs.some((j) => j.sessionId === 'h'), 'sem o adeus e sem fila para ele');
  assert.deepEqual(w.killed, ['t-h']);
});

test('terminus_close: com texto na caixa do ajudante, não fecha', async () => {
  const w = world({ screen: async () => idle('rascunho do dono') });
  const g = group(w, { helper: true });
  assert.deepEqual(await w.svc.leader.terminus_close(g.me('lead'), { to: 'ajudante', resumo: SUMMARY }), { error: '@ajudante está com texto na caixa: feche quando ele parar' });
  assert.deepEqual(w.killed, []);
});

test('draftWhyOf e helperKeepWhy: o que segura o fechamento (as regras do Electron)', async () => {
  assert.equal(draftWhyOf(null), 'não li a tela dela');
  assert.equal(draftWhyOf([...EMPTY_BOX, '  2 background tasks']), 'com tarefa em segundo plano');
  assert.equal(draftWhyOf(['sem caixa nenhuma']), 'a caixa do prompt não está à vista');
  assert.equal(draftWhyOf(EMPTY_BOX), null);
  const now = 1_000_000;
  assert.equal(await helperKeepWhy({ state: 'waiting' }, { now }), 'esperando o dono');
  assert.equal(await helperKeepWhy({ state: 'idle', shells: 2 }, { now }), 'com shells em segundo plano');
  assert.equal(await helperKeepWhy({ state: 'idle', since: now - 1000 }, { now }), 'acabou de parar (tente de novo em alguns segundos)');
  assert.equal(await helperKeepWhy({ state: 'idle', agent: 'codex' }, { now }), null);
  assert.equal(await helperKeepWhy({ state: 'idle' }, { now, screen: async () => EMPTY_BOX }), null);
});

test('Levar ao líder: a pergunta do membro vai ao líder pela fila (session.message) e sai da atenção', async () => {
  const w = world();
  const g = group(w);
  const pending = { kind: 'reply', key: 'k1', question: 'Uso a tabela nova ou a antiga?', text: 'longo…' };
  const live = g.live.map((s) => (s.id === 'b' ? { ...s, pending } : s));
  const s = w.svc.publish(w.snap(live));
  assert.deepEqual(w.svc.attention['to-leader'].map((x) => [x.kind, x.sessionId, x.leaderId]), [['to-leader', 'b', 'lead']]);
  assert.deepEqual(await w.svc.request('leader.ask', { sessionId: 'b' }), { ok: true });
  const job = w.eng.data.jobs.find((j) => j.sessionId === 'lead');
  assert.equal(job.action.text, toLeaderText(s.sessions.find((x) => x.id === 'b'), s.automation.groups[0], pending));
  assert.match(job.action.text, /^\[Terminus · pergunta de um membro\] sessão b, do grupo “Equipe”, perguntou ao dono: «Uso a tabela nova ou a antiga\?»/);
  assert.deepEqual(w.svc.attention['to-leader'], []);
  // o líder não pergunta a si mesmo; sem líder no ar, não cabe
  assert.deepEqual(await w.svc.request('leader.ask', { sessionId: 'lead' }), { error: 'a pergunta não está mais aberta' });
  w.svc.publish(w.snap(live.filter((x) => x.id !== 'lead')));
  assert.deepEqual(await w.svc.request('leader.ask', { sessionId: 'b' }), { error: 'o líder do grupo não está no ar' });
  // no AskUserQuestion (sem `question` nem `text`), as perguntas dele
  assert.equal(askOf({ kind: 'question', questions: [{ question: 'A?' }, { question: 'B?' }] }), 'A? / B?');
});

test('no espelho: os pedidos do Electron aparecem (lidos de novo quando mudam), sem botão, e nada se grava', async () => {
  const dir = tmpDir();
  const file = path.join(dir, 'pedidos-do-lider.json');
  const now = Date.now();
  const one = { id: 'r1', at: now - 1000, groupId: 'g', groupName: 'Equipe', fromHandle: 'lead', status: 'proposed', agent: 'claude', personaTitle: 'Revisor', temp: true, task: 'x', reason: 'y' };
  fs.writeFileSync(file, JSON.stringify([one]));
  const w = world({ mode: 'mirror', dir });
  const before = sha(file);
  await w.svc.runTasks();
  let s = w.svc.publish(w.snap([]));
  assert.deepEqual(s.leaderRequests.map((r) => r.id), ['r1']);
  assert.equal(w.svc.attention.leader[0].canAct, false);
  // o Electron grava outro: aparece na próxima olhada
  fs.writeFileSync(file, JSON.stringify([one, { ...one, id: 'r2' }]));
  await w.svc.runTasks();
  s = w.svc.publish(w.snap([]));
  assert.deepEqual(s.leaderRequests.map((r) => r.id), ['r1', 'r2']);
  const after = sha(file);
  // o clique e as ferramentas: quem manda é o Electron
  assert.deepEqual(await w.svc.request('leader.request', { op: 'do', id: 'r1' }), { error: T.mirrorDecide });
  assert.deepEqual(await w.svc.leader.terminus_open(sess('lead'), OPEN), { error: T.mirror });
  assert.equal(sha(file), after);
  assert.notEqual(before, after);
  assert.equal(w.io.writes.length, 0);
  assert.ok(!fs.readdirSync(dir).some((n) => n !== 'pedidos-do-lider.json' && n !== 'automations.json'));
});

test('leader.tool: a prova chama a ferramenta sem o correio, só com test: true', async () => {
  const w = world();
  const g = group(w);
  const r = await w.svc.request('leader.tool', { tool: 'terminus_open', from: 'lead', args: OPEN });
  assert.equal(r.ok, true, r.error);
  w.svc.mode = { ...w.svc.mode, test: false };
  assert.match((await w.svc.request('leader.tool', { tool: 'terminus_open', from: 'lead', args: OPEN })).error, /só nas provas/);
  assert.equal(g.id.startsWith('g_'), true);
  await settle();
});

test('requestsView: só os que esperam o clique, com a frase do cartão', () => {
  const v = requestsView([
    { id: 'a', status: 'proposed', groupId: 'g', at: 1, fromHandle: 'lead', agent: 'codex', personaTitle: 'Testes', model: 'gpt-6.1-sol', temp: false, task: 't', reason: 'r' },
    { id: 'b', status: 'done', groupId: 'g', at: 2, fromHandle: 'lead', agent: 'claude', personaTitle: 'Revisor', temp: true },
  ]);
  assert.deepEqual(v, [{ id: 'a', groupId: 'g', at: 1, from: 'lead', summary: 'Um membro novo: Testes (Codex · gpt-6.1-sol)', task: 't', reason: 'r', temp: false, status: 'proposed' }]);
});
