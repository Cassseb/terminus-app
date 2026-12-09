// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/leader.test.mjs, c2601d8), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HELPER_LIMITS, contextFileName, contextNote, ledGroup, parseOpenRequest, requestSummary, resumeHint } from '../../defaults/mods/terminus/lib/leader.js';

const G = { id: 'g_abc123', name: 'Orion', leader: 'a', members: [{ sessionId: 'a', peer: 'lider' }, { sessionId: 'b', peer: 'front' }] };
const TASK = 'Revisar o diff de src/api: bugs, riscos e simplificação; pronto quando mandar a lista por gravidade.';

test('quem lidera: o líder do grupo, ou a sessão sozinha nele; o membro não', () => {
  assert.equal(ledGroup([G], 'a'), G);
  assert.equal(ledGroup([G], 'b'), null);
  const solo = { ...G, leader: null, members: [{ sessionId: 'c' }] };
  assert.equal(ledGroup([G, solo], 'c'), solo);
  assert.equal(ledGroup([G], 'z'), null);
});

test('o pedido de um terminal novo: o agente, a persona, a tarefa e o motivo; a de uso rápido nasce temporária', () => {
  const r = parseOpenRequest({ agente: 'codex', persona: 'revisor', tarefa: TASK, motivo: 'uma segunda leitura antes do merge' }, { group: G });
  assert.deepEqual(r.request, { agent: 'codex', persona: 'revisor', personaTitle: 'Revisor de código', task: TASK, reason: 'uma segunda leitura antes do merge', temp: true, model: null, effort: null });
  assert.equal(requestSummary(r.request), 'Um ajudante temporário: Revisor de código (Codex)');
  // a de uso longo fica, a não ser que o líder diga temporário
  const front = parseOpenRequest({ agente: 'antigravity', persona: 'frontend', tarefa: TASK, motivo: 'a tela nova corre junto', modelo: 'argon', esforco: 'high' }, { group: G }).request;
  assert.equal(front.agent, 'agy');
  assert.equal(front.temp, false);
  assert.equal(requestSummary(front), 'Um membro novo: Front-end (Antigravity CLI · argon · high)');
  assert.equal(parseOpenRequest({ persona: 'frontend', tarefa: TASK, motivo: 'só esta tela', temporario: true }, { group: G }).request.temp, true);
});

test('o pedido recusado: sem persona, a do líder, tarefa curta, sem motivo, modelo estranho', () => {
  const base = { persona: 'testes', tarefa: TASK, motivo: 'as provas correm junto' };
  assert.match(parseOpenRequest({ ...base, agente: 'gpt' }, { group: G }).error, /agente/);
  assert.match(parseOpenRequest({ ...base, persona: '' }, { group: G }).error, /persona/);
  assert.match(parseOpenRequest({ ...base, persona: 'lider' }, { group: G }).error, /já tem líder/);
  assert.match(parseOpenRequest({ ...base, persona: 'astronauta' }, { group: G }).error, /não há a persona/);
  assert.match(parseOpenRequest({ ...base, tarefa: 'testar' }, { group: G }).error, /tarefa/);
  assert.match(parseOpenRequest({ ...base, motivo: '' }, { group: G }).error, /motivo/);
  assert.match(parseOpenRequest({ ...base, modelo: 'opus; rm -rf' }, { group: G }).error, /modelo/);
  // a persona do dono vale
  const mine = { id: 'mobile', title: 'Mobile', description: '', models: {}, body: 'o app', custom: true, quick: true };
  assert.equal(parseOpenRequest({ ...base, persona: 'mobile' }, { group: G, personas: [mine] }).request.temp, true);
});

test('a cautela: pedidos esperando, temporários abertos e o tamanho do grupo', () => {
  const base = { persona: 'revisor', tarefa: TASK, motivo: 'uma segunda leitura' };
  assert.match(parseOpenRequest(base, { group: G, pending: HELPER_LIMITS.pending }).error, /esperando o dono/);
  assert.match(parseOpenRequest(base, { group: G, helpers: HELPER_LIMITS.helpers }).error, /feche os que terminaram/);
  // um membro fixo não conta nos temporários
  assert.ok(parseOpenRequest({ ...base, persona: 'frontend' }, { group: G, helpers: HELPER_LIMITS.helpers }).request);
  const big = { ...G, members: Array.from({ length: HELPER_LIMITS.members }, (_, i) => ({ sessionId: `s${i}` })) };
  assert.match(parseOpenRequest(base, { group: big }).error, /use os que estão lá/);
});

test('a nota de contexto do ajudante que terminou: o resumo, as últimas mensagens e como reabrir', () => {
  const at = new Date(2026, 9, 19, 14, 5).getTime();
  const note = contextNote({ group: 'Orion', member: 'rev', persona: 'Revisor de código', agent: 'claude', sessionId: '0f0f0f0f-0000-4000-8000-000000000001', summary: 'Revisou src/api: 2 bugs.', by: 'lider', at, cwd: 'C:\\proj', messages: [{ to: 'lider', at: '14:00', text: 'Achei 2 bugs.' }] });
  assert.match(note, /^# Revisor de código — @rev \(grupo Orion\)\n/);
  assert.match(note, /Fechado em 2026-10-19 14:05 por @lider/);
  assert.match(note, /`claude --resume 0f0f0f0f-0000-4000-8000-000000000001`/);
  assert.match(note, /## O que ele fez\n\nRevisou src\/api: 2 bugs\./);
  assert.match(note, /### Para @lider \(14:00\)\n\nAchei 2 bugs\./);
  assert.equal(contextFileName({ at, persona: 'revisor', member: 'Rev Ü' }), '2026-10-19-1405-revisor-rev.md');
  assert.equal(resumeHint('codex', 'x1'), 'codex resume x1');
  assert.equal(resumeHint('agy', 'x1'), null);
  assert.equal(resumeHint('claude', null), null);
});
