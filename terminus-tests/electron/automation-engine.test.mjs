// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/automation-engine.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
// Terminus: prelúdio de duas linhas: liga o io do adaptador automation-store.js ao node:fs (terminus-tests/automation-io-node.mjs). O resto é o original.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAutomation } from '../../defaults/mods/terminus/lib/automation-engine.js';
import { loadAutomations, setAutomationsIo } from '../../defaults/mods/terminus/lib/automation-store.js';
import { nodeAutomationsIo } from '../automation-io-node.mjs';

// Terminus (prelúdio): o io do adaptador lib/automation-store.js ligado ao node:fs, como o Electron grava.
setAutomationsIo(nodeAutomationsIo());

// as pastas de teste saem no fim: ficavam no %TEMP% a cada rodada (25/09, o disco encheu)
const made = [];
// na saída do processo (cada arquivo de teste roda no seu): o motor de gatilhos grava com atraso
process.on('exit', () => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const mkTmp = (prefix) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(d);
  return d;
};

const NOW = Date.now();
const sess = (id, extra = {}) => ({ id, pid: 1, peer: id, name: `sessão ${id}`, state: 'idle', since: NOW - 60_000, feedAt: NOW - 1000, ctx: { pct: 10 }, cost: { usd: 1 }, pending: null, ...extra });
const snap = (sessions) => ({ sessions, limits: { stale: false, windows: [] } });

function engine(runImpl) {
  const file = path.join(mkTmp('znotch-eng-'), 'automations.json');
  const events = [];
  const ran = [];
  const eng = createAutomation({
    file,
    log: () => {},
    run: async (s, action) => {
      ran.push({ id: s.id, action });
      return runImpl ? runImpl(s, action) : { ok: true };
    },
    emit: (e) => events.push(...e),
    changed: () => {},
  });
  return { eng, file, events, ran };
}

test('gatilho automático: dispara, vai para a fila, roda, e o disco lembra', async () => {
  const { eng, file, events, ran } = engine();
  eng.apply('trigger.save', { metric: 'ctx', threshold: 80, action: { kind: 'command', command: '/compact' }, auto: true }, snap([]), NOW);
  eng.evaluate(snap([sess('a', { ctx: { pct: 85 } })]), NOW);
  assert.equal(eng.view(snap([]), NOW).jobs.length, 1);
  assert.match(events[0].title, /Contexto chegou a 85% em sessão a/);
  await eng.runJobs(snap([sess('a', { ctx: { pct: 85 } })]));
  assert.deepEqual(ran.map((r) => r.action.command), ['/compact']);
  assert.equal(eng.view(snap([]), NOW).jobs.length, 0);
  assert.equal(events.at(-1).level, 'ok');
  // reiniciar o app: o gatilho e o disparo continuam lá, e nada repete
  const disk = loadAutomations(file);
  assert.equal(disk.triggers.length, 1);
  assert.equal(Object.keys(disk.fired).length, 1);
});

test('comando espera a sessão parar; pergunta aberta segura tudo', async () => {
  const { eng, ran } = engine();
  eng.apply('trigger.save', { metric: 'ctx', threshold: 50, action: { kind: 'command', command: '/compact' }, auto: true }, snap([]), NOW);
  eng.evaluate(snap([sess('a', { ctx: { pct: 60 }, state: 'busy' })]), NOW);
  await eng.runJobs(snap([sess('a', { ctx: { pct: 60 }, state: 'busy' })]));
  assert.equal(ran.length, 0);
  assert.match(eng.view(snap([]), NOW).jobs[0].reason, /terminar/);
  await eng.runJobs(snap([sess('a', { state: 'waiting' })]));
  assert.equal(ran.length, 0);
  await eng.runJobs(snap([sess('a')]));
  assert.equal(ran.length, 1);
});

test('rascunho no prompt: a ação volta para a fila e tenta depois', async () => {
  let n = 0;
  const { eng, ran } = engine(() => (++n === 1 ? { retry: true, reason: 'há um rascunho seu no prompt' } : { ok: true }));
  eng.apply('trigger.save', { metric: 'ctx', threshold: 50, action: { kind: 'text', text: 'salve o progresso' }, auto: true }, snap([]), NOW);
  eng.evaluate(snap([sess('a', { ctx: { pct: 60 } })]), NOW);
  await eng.runJobs(snap([sess('a')]));
  assert.equal(eng.view(snap([]), NOW).jobs[0].reason, 'há um rascunho seu no prompt');
  await eng.runJobs(snap([sess('a')])); // antes do intervalo: não tenta
  assert.equal(ran.length, 1);
});

test('pedir confirmação: vira aviso; Rodar põe na fila; Ignorar some', async () => {
  const { eng } = engine();
  eng.apply('trigger.save', { metric: 'cost', threshold: 5, action: { kind: 'model', model: 'sonnet' }, auto: false }, snap([]), NOW);
  const s = snap([sess('a', { cost: { usd: 7 } }), sess('b', { cost: { usd: 9 } })]);
  eng.evaluate(s, NOW);
  const v = eng.view(s, NOW);
  assert.equal(v.jobs.length, 0);
  assert.equal(v.notices.length, 1);
  assert.equal(v.notices[0].sessions.length, 2);
  assert.equal(eng.apply('notice.run', { id: v.notices[0].id }, s, NOW).queued, 2);
  assert.equal(eng.view(s, NOW).notices.length, 0);
  assert.equal(eng.view(s, NOW).jobs.length, 2);
});

test('grupo: todos avisados com o texto de cada um; comando geral vai ao líder; desfazer despede', async () => {
  const { eng, ran } = engine();
  const s = snap([sess('s1', { peer: 'Orion líder' }), sess('s2', { peer: 'orion02' }), sess('s3', { peer: 'pagamentos3' })]);
  const { id, announced } = eng.apply('group.save', { name: 'Orion', members: [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 's3' }], leader: 's1' }, s, NOW);
  assert.equal(announced, 3);
  for (let i = 0; i < 3; i++) await eng.runJobs(s);
  assert.deepEqual(ran.map((r) => r.id), ['s1', 's2', 's3']);
  assert.match(ran[0].action.text, /LÍDER do grupo “Orion”, com @orion02 e @pagamentos3/);
  assert.match(ran[1].action.text, /Você \(@orion02\) agora faz parte do grupo “Orion”/);
  eng.annotate(s);
  // quem lidera tem a persona de líder (19/10)
  assert.deepEqual(s.sessions[0].group, { id, name: 'Orion', color: 'teal', leader: true, persona: 'lider' });
  eng.apply('group.command', { id, text: 'revisem a cobrança' }, s, NOW);
  await eng.runJobs(s);
  assert.equal(ran.at(-1).id, 's1');
  assert.match(ran.at(-1).action.text, /^\[Terminus · comando geral do grupo “Orion”\] revisem a cobrança/);
  // salvar sem mudar nada não reavisa ninguém
  assert.equal(eng.apply('group.save', { id, name: 'Orion', members: [{ sessionId: 's1' }, { sessionId: 's2' }, { sessionId: 's3' }], leader: 's1' }, s, NOW).announced, 0);
  eng.apply('group.delete', { id, notify: true }, s, NOW);
  assert.equal(eng.view(s, NOW).groups.length, 0);
  assert.equal(eng.view(s, NOW).jobs.length, 3);
  assert.throws(() => eng.apply('group.command', { id, text: 'x' }, s, NOW), /não existe/);
});

test('comando geral sem líder, ou com o líder fora do ar, é recusado com o motivo', () => {
  const { eng } = engine();
  const s = snap([sess('s1'), sess('s2')]);
  const { id } = eng.apply('group.save', { name: 'G', members: [{ sessionId: 's1' }, { sessionId: 's2' }], announce: false }, s, NOW);
  assert.throws(() => eng.apply('group.command', { id, text: 'x' }, s, NOW), /não tem líder/);
  eng.apply('group.save', { id, name: 'G', members: [{ sessionId: 's1' }, { sessionId: 's2' }], leader: 's2', announce: false }, s, NOW);
  assert.throws(() => eng.apply('group.command', { id, text: 'x' }, snap([sess('s1')]), NOW), /fora do ar/);
});

test('modelo e esforço pela aba Modelo: um pedido por sessão, o novo substitui o velho; troca na hora, mesmo trabalhando, e espera só a pergunta aberta', async () => {
  const { eng, ran } = engine();
  const s = snap([sess('a'), sess('b'), sess('c', { state: 'busy' }), sess('d', { state: 'waiting' })]);
  const r = eng.apply('session.action', { sessionIds: ['a', 'b', 'c', 'd', 'fechada'], action: { kind: 'model', model: 'sonnet', effort: 'high' } }, s, NOW);
  assert.equal(r.queued, 4);
  // pediu de novo para a mesma sessão antes de rodar: fica só o último
  eng.apply('session.action', { sessionIds: ['a'], action: { kind: 'model', model: 'haiku' } }, s, NOW);
  assert.deepEqual(eng.view(s, NOW).jobs.filter((j) => j.sessionId === 'a').map((j) => j.label), ['trocar o modelo para Haiku']);
  for (let k = 0; k < 5; k++) await eng.runJobs(s);
  // c está trabalhando e troca assim mesmo (25/09: "não precisa esperar a sessão
  // terminar, só enviar"); d está com uma pergunta aberta para você: espera
  assert.deepEqual(ran.map((x) => x.id).sort(), ['a', 'b', 'c']);
  assert.match(eng.view(s, NOW).jobs.find((j) => j.sessionId === 'd').reason, /esperando uma resposta sua/);
  assert.deepEqual(ran.find((x) => x.id === 'b').action, { kind: 'model', model: 'sonnet', effort: 'high' });
  assert.throws(() => eng.apply('session.action', { sessionIds: [], action: { kind: 'effort', effort: 'max' } }, s, NOW), /ao menos uma sessão/);
  assert.throws(() => eng.apply('session.action', { sessionIds: ['a'], action: { kind: 'model', model: 'gpt' } }, s, NOW), /escolha o modelo/);
  assert.throws(() => eng.apply('session.action', { sessionIds: ['a'], action: { kind: 'text', text: 'oi' } }, s, NOW), /modelo ou o esforço/);
});

test('só o esforço: a sessão em Haiku (sem esforço) fica de fora e a resposta diz qual', () => {
  const { eng } = engine();
  const s = snap([sess('a', { model: { label: 'Opus 5.5', family: 'opus' } }), sess('h', { name: 'rápida', model: { label: 'Haiku 4.5', family: 'haiku' } })]);
  const r = eng.apply('session.action', { sessionIds: ['a', 'h'], action: { kind: 'effort', effort: 'high' } }, s, NOW);
  assert.equal(r.queued, 1);
  assert.deepEqual(r.skipped, ['rápida']);
  assert.throws(() => eng.apply('session.action', { sessionIds: ['h'], action: { kind: 'effort', effort: 'high' } }, s, NOW), /nenhuma das sessões/);
});

test('mensagem direta: vai pela fila, marcada como sua, e espera a pergunta aberta', async () => {
  const ran2 = [];
  const file = path.join(mkTmp('znotch-eng-'), 'automations.json');
  const eng = createAutomation({ file, log: () => {}, run: async (s, action, job) => (ran2.push({ id: s.id, action, source: job?.source }), { ok: true }), emit: () => {}, changed: () => {} });
  const s = snap([sess('a', { state: 'busy' }), sess('w', { state: 'waiting' }), sess('x', { agent: 'codex' }), sess('o', { agent: 'opencode' })]);
  eng.apply('session.message', { sessionId: 'a', text: '  revise o teste antes  ' }, s, NOW);
  eng.apply('session.message', { sessionId: 'w', text: 'oi' }, s, NOW);
  assert.match(eng.view(s, NOW).jobs[0].label, /^sua mensagem “revise o teste antes”$/);
  for (let k = 0; k < 3; k++) await eng.runJobs(s);
  // trabalhando, a mensagem vai (entra na fila do Claude Code); com pergunta aberta, espera
  assert.deepEqual(ran2, [{ id: 'a', action: { kind: 'text', text: 'revise o teste antes' }, source: { kind: 'manual', what: 'message' } }]);
  assert.match(eng.view(s, NOW).jobs.find((j) => j.sessionId === 'w').reason, /esperando uma resposta sua/);
  assert.throws(() => eng.apply('session.message', { sessionId: 'a', text: '   ' }, s, NOW), /escreva a mensagem/);
  // o Codex recebe (02/10, pelo correio); o OpenCode ainda não
  assert.doesNotThrow(() => eng.apply('session.message', { sessionId: 'x', text: 'oi do dono' }, s, NOW));
  assert.throws(() => eng.apply('session.message', { sessionId: 'o', text: 'oi' }, s, NOW), /Claude Code, do Codex e do Antigravity/);
  assert.throws(() => eng.apply('session.message', { sessionId: 'fechada', text: 'oi' }, s, NOW), /não está mais aberta/);
});

test('comando de barra numa sessão (a proposta do assistente confirmada): pela fila, só no Claude Code', async () => {
  const ran2 = [];
  const file = path.join(mkTmp('znotch-eng-'), 'automations.json');
  const eng = createAutomation({ file, log: () => {}, run: async (s, action, job) => (ran2.push({ id: s.id, action, source: job?.source }), { ok: true }), emit: () => {}, changed: () => {} });
  const s = snap([sess('a'), sess('x', { agent: 'codex' })]);
  eng.apply('session.command', { sessionId: 'a', command: ' /compact ' }, s, NOW);
  assert.equal(eng.view(s, NOW).jobs[0].label, 'seu comando /compact');
  await eng.runJobs(s);
  assert.deepEqual(ran2, [{ id: 'a', action: { kind: 'command', command: '/compact' }, source: { kind: 'manual', what: 'command' } }]);
  assert.throws(() => eng.apply('session.command', { sessionId: 'a', command: 'compact' }, s, NOW), /começa com \//);
  assert.throws(() => eng.apply('session.command', { sessionId: 'x', command: '/compact' }, s, NOW), /só às sessões do Claude Code/);
});

test('importar a configuração troca os gatilhos e os grupos de uma vez e grava', () => {
  const { eng, file } = engine();
  eng.replaceConfig({ triggers: [{ id: 't_x000000', metric: 'ctx', threshold: 80, scope: { kind: 'all' }, action: { kind: 'notify' }, enabled: true, auto: false, createdAt: NOW, updatedAt: NOW }], groups: [] });
  assert.equal(eng.data.triggers.length, 1);
  assert.equal(loadAutomations(file).triggers[0].id, 't_x000000');
});

test('um aviso por gatilho: a sessão que bate depois entra no aviso que espera, sem outro aviso; e o de sessões fechadas sai', async () => {
  const { eng, events } = engine();
  eng.apply('trigger.save', { metric: 'ctx', threshold: 50, scope: { kind: 'all' }, action: { kind: 'effort', effort: 'high' }, auto: false }, snap([]), NOW);
  eng.evaluate(snap([sess('a', { ctx: { pct: 90 } })]), NOW);
  eng.evaluate(snap([sess('a', { ctx: { pct: 90 } }), sess('b', { ctx: { pct: 91 } })]), NOW + 60_000);
  const v = eng.view(snap([sess('a'), sess('b')]), NOW + 60_000);
  assert.equal(v.notices.length, 1);
  assert.deepEqual(v.notices[0].sessions.map((x) => x.id), ['a', 'b']);
  assert.equal(events.filter((e) => e.level === 'ask').length, 1);
  // as duas fecharam: 3 min depois, o aviso sai (rodá-lo daria erro)
  eng.evaluate(snap([]), NOW + 2 * 60_000);
  eng.evaluate(snap([]), NOW + 6 * 60_000);
  assert.equal(eng.view(snap([]), NOW + 6 * 60_000).notices.length, 0);
});

// 19/10, Fase 2: a persona de cada membro
test('a persona do membro: guardada no grupo, digitada no terminal quando muda, e no retrato da sessão', () => {
  const file = path.join(mkTmp('znotch-eng-'), 'automations.json');
  const custom = [{ id: 'minha', title: 'Minha', description: '', models: {}, body: 'Faça só o que é meu.', custom: true }];
  const eng = createAutomation({ file, log: () => {}, run: async () => ({ ok: true }), emit: () => {}, changed: () => {}, personas: () => custom });
  const s = snap([sess('a'), sess('b'), sess('c', { agent: 'codex', peer: null })]);
  const { id } = eng.apply('group.save', { name: 'Orion', leader: 'a', members: [{ sessionId: 'a' }, { sessionId: 'b', persona: 'frontend' }, { sessionId: 'c' }], announce: false }, s, NOW);
  // quem entra já com persona recebe a dela
  const persona = (sid) => eng.data.jobs.filter((j) => j.sessionId === sid && j.source?.what === 'persona');
  assert.equal(persona('b').length, 1);
  assert.match(persona('b')[0].action.text, /^\[Terminus · a sua persona\] Front-end — /);
  assert.ok(!persona('b')[0].action.text.includes('\n'));
  assert.equal(persona('a').length, 0);
  // trocar a persona de um membro: só ele recebe; persona inválida não entra
  eng.apply('group.save', { id, name: 'Orion', leader: 'a', members: [{ sessionId: 'a' }, { sessionId: 'b', persona: 'frontend' }, { sessionId: 'c', persona: 'minha' }] }, s, NOW);
  assert.equal(persona('b').length, 1);
  assert.match(persona('c')[0].action.text, /Minha.*Faça só o que é meu\./);
  assert.equal(eng.data.groups[0].members.find((m) => m.sessionId === 'c').persona, 'minha');
  eng.apply('group.save', { id, name: 'Orion', leader: 'a', members: [{ sessionId: 'a', persona: '../x' }, { sessionId: 'b' }, { sessionId: 'c', persona: 'minha' }] }, s, NOW);
  assert.equal(eng.data.groups[0].members.find((m) => m.sessionId === 'a').persona, undefined);
  // tirar a persona avisa
  assert.match(persona('b').at(-1).action.text, /não tem mais uma persona/);
  eng.annotate(s);
  assert.equal(s.sessions.find((x) => x.id === 'c').group.persona, 'minha');
  assert.equal(s.sessions.find((x) => x.id === 'b').group.persona ?? null, null);
});

test('grupos ligados: o aviso vai aos dois líderes; trocar o modo reavisa; desligar avisa; apagar um grupo desfaz a ligação', async () => {
  const { eng, file, ran } = engine();
  const s = snap([sess('a1'), sess('a2'), sess('b1'), sess('b2')]);
  const A = eng.apply('group.save', { name: 'Front', members: [{ sessionId: 'a1' }, { sessionId: 'a2' }], leader: 'a1', announce: false }, s, NOW).id;
  const B = eng.apply('group.save', { name: 'API', members: [{ sessionId: 'b1' }, { sessionId: 'b2' }], leader: 'b1', announce: false }, s, NOW).id;
  const { id } = eng.apply('link.save', { a: A, b: B }, s, NOW);
  for (let i = 0; i < 2; i++) await eng.runJobs(s);
  assert.deepEqual(ran.map((r) => r.id), ['a1', 'b1']);
  assert.match(ran[0].action.text, /O seu grupo “Front” está ligado a “API”, cujo líder é @b1/);
  const v = eng.view(s, NOW).groups;
  assert.deepEqual(v.find((g) => g.id === A).links, [{ id, groupId: B, mode: 'leaders', name: 'API', color: 'teal' }]);
  // ligar de novo, igual: nada muda e ninguém é reavisado
  assert.equal(eng.apply('link.save', { a: B, b: A }, s, NOW).id, id);
  assert.equal(eng.view(s, NOW).jobs.length, 0);
  eng.apply('link.save', { a: B, b: A, mode: 'all' }, s, NOW);
  assert.equal(loadAutomations(file).links[0].mode, 'all');
  assert.equal(eng.view(s, NOW).jobs.length, 2);
  for (let i = 0; i < 2; i++) await eng.runJobs(s);
  eng.apply('link.delete', { id }, s, NOW);
  await eng.runJobs(s);
  assert.match(ran.at(-1).action.text, /não está mais ligado/);
  assert.deepEqual(loadAutomations(file).links, []);
  eng.apply('link.save', { a: A, b: B }, s, NOW);
  eng.apply('group.delete', { id: B }, s, NOW);
  assert.deepEqual(eng.view(s, NOW).groups[0].links, []);
  assert.deepEqual(loadAutomations(file).links, []);
});

test('o grupo resumido ou oculto no painel: um ou vários de uma vez, e editar o grupo não desfaz', () => {
  const { eng, file } = engine();
  const s = snap([sess('a1'), sess('b1')]);
  const A = eng.apply('group.save', { name: 'Front', members: [{ sessionId: 'a1' }], announce: false }, s, NOW).id;
  const B = eng.apply('group.save', { name: 'API', members: [{ sessionId: 'b1' }], announce: false }, s, NOW).id;
  eng.apply('group.view', { id: A, view: 'hidden' }, s, NOW);
  // editar pela tela (sem o campo) mantém oculto
  eng.apply('group.save', { id: A, name: 'Front 2', members: [{ sessionId: 'a1' }], announce: false }, s, NOW);
  assert.equal(loadAutomations(file).groups.find((g) => g.id === A).view, 'hidden');
  eng.apply('group.view', { ids: [A, B], view: 'compact' }, s, NOW);
  assert.deepEqual(eng.view(s, NOW).groups.map((g) => g.view), ['compact', 'compact']);
  eng.apply('group.view', { ids: [A, B], view: 'open' }, s, NOW);
  assert.deepEqual(loadAutomations(file).groups.map((g) => g.view), [undefined, undefined]);
  assert.throws(() => eng.apply('group.view', { id: 'g_nao', view: 'hidden' }, s, NOW), /não existe/);
});
