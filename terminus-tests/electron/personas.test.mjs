// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/personas.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PERSONAS, allPersonas, memberCommand, memberPersonas, parsePersona, personaById, personaCard, personaMessage, PERSONA_TEMPLATE } from '../../defaults/mods/terminus/lib/personas.js';
import { roleCard, roleFile, roleLine, roleOf } from '../../defaults/mods/terminus/lib/roles.js';

test('as personas do Terminus: a do líder e oito de membro, cada uma com título, descrição, corpo e o recomendado por agente', () => {
  assert.deepEqual(PERSONAS.map((p) => p.id), ['lider', 'frontend', 'backend', 'seguranca', 'testes', 'revisor', 'docs', 'devops', 'dados']);
  assert.deepEqual(memberPersonas().map((p) => p.id), ['frontend', 'backend', 'seguranca', 'testes', 'revisor', 'docs', 'devops', 'dados']);
  // as de uso rápido nascem temporárias
  assert.deepEqual(PERSONAS.filter((p) => p.quick).map((p) => p.id), ['seguranca', 'revisor', 'docs']);
  for (const p of PERSONAS) {
    assert.ok(p.title && p.description && p.body.split('\n').length >= 3, p.id);
    assert.ok(p.models.claude && p.models.codex && p.models.agy, p.id);
  }
  const card = personaCard(personaById('seguranca'), 'codex');
  assert.match(card, /^\[Terminus · a sua persona\] Segurança — .*Recomendado para ela: modelo gpt-6-astra, esforço xhigh\./);
  assert.match(personaCard(personaById('seguranca')), /modelo opus/);
  assert.ok(!personaMessage(personaById('docs')).includes('\n'));
});

test('a persona do dono: o cabeçalho e o corpo; a de mesmo id troca a do Terminus; sem corpo ou id ruim, não vale', () => {
  const p = parsePersona('---\r\ntitulo: Mobile\r\ndescricao: Apps React Native\r\nclaude: sonnet\r\nesforco: high\r\n---\r\nSeu foco é o app.\r\n', 'mobile');
  assert.deepEqual({ ...p, body: p.body }, { id: 'mobile', title: 'Mobile', description: 'Apps React Native', models: { claude: 'sonnet' }, effort: 'high', body: 'Seu foco é o app.', custom: true });
  assert.equal(parsePersona('---\ntitulo: x\n---\n', 'vazia'), null);
  assert.equal(parsePersona('corpo', '../fora'), null);
  assert.equal(parsePersona('só o corpo', 'simples').title, 'simples');
  assert.ok(parsePersona(PERSONA_TEMPLATE, 'modelo'));
  assert.equal(parsePersona(PERSONA_TEMPLATE, 'modelo').quick, undefined);
  assert.equal(parsePersona('---\nrapida: sim\n---\nUma revisão.', 'rapidinha').quick, true);
  const mine = parsePersona('---\ntitulo: Meu front\n---\nDo meu jeito.', 'frontend');
  assert.equal(personaById('frontend', [mine]).title, 'Meu front');
  assert.equal(allPersonas([mine]).filter((x) => x.id === 'frontend').length, 1);
  assert.equal(personaById('nao-existe'), null);
});

test('abrir um membro novo: o comando de cada agente, com o modelo e o esforço só nesta sessão', () => {
  const id = '0f0f0f0f-0000-4000-8000-000000000001';
  assert.deepEqual(memberCommand({ agent: 'claude', model: 'sonnet', effort: 'high', sessionId: id }), { command: `claude --session-id ${id} --model sonnet --effort high` });
  assert.deepEqual(memberCommand({ agent: 'claude', model: 'default' }), { command: 'claude' });
  assert.deepEqual(memberCommand({ agent: 'codex', model: 'gpt-6.1-sol', effort: 'xhigh' }), { command: 'codex -m gpt-6.1-sol -c model_reasoning_effort=xhigh' });
  assert.deepEqual(memberCommand({ agent: 'agy', model: 'argon', effort: 'high' }), { command: 'agy', after: { kind: 'model', model: 'argon', effort: 'high' } });
  assert.deepEqual(memberCommand({ agent: 'agy' }), { command: 'agy', after: null });
  assert.match(memberCommand({ agent: 'claude', model: 'opus & calc' }).error, /caracteres/);
  assert.match(memberCommand({ agent: 'claude', effort: 'ultra' }).error, /não tem o esforço ultra/);
  assert.match(memberCommand({ agent: 'codex', effort: 'ultracode' }).error, /não tem o esforço/);
});

test('o papel leva a persona: o texto inteiro no começo, o nome a cada mensagem, o id no arquivo', () => {
  const g = { name: 'Orion', leader: 'a', members: [{ sessionId: 'a', peer: 'lider' }, { sessionId: 'b', peer: 'front', persona: 'frontend' }] };
  const r = roleOf(g, 'b');
  assert.equal(r.persona.title, 'Front-end');
  assert.match(roleCard(r), /\n\n\[Terminus · a sua persona\] Front-end — /);
  assert.match(roleLine(r), /A sua persona: Front-end\.$/);
  assert.equal(roleFile(r).persona, 'frontend');
  // quem lidera tem a persona de líder, mesmo que o grupo diga outra; e vê as que pode dar
  const lead = roleOf({ ...g, members: [{ sessionId: 'a', peer: 'lider', persona: 'frontend' }, g.members[1]] }, 'a');
  assert.equal(lead.persona.id, 'lider');
  assert.match(roleCard(lead), /\[Terminus · a sua persona\] Líder — /);
  assert.match(roleCard(lead), /terminus_persona \{to, persona\}.*frontend \(Front-end\).*revisor \(Revisor de código, uso rápido\)/);
  assert.ok(!roleCard(lead).includes('lider (Líder)'));
  assert.match(roleCard(lead), /terminus_open .*só abre com o clique do dono/);
  assert.match(roleCard(lead), /terminus_close \{to, resumo\}/);
  assert.match(roleLine(lead), /A sua persona: Líder\.$/);
});

test('o ajudante temporário sabe que é temporário: o relatório final ao líder, que fecha', () => {
  const g = { name: 'Orion', leader: 'a', members: [{ sessionId: 'a', peer: 'lider' }, { sessionId: 'b', peer: 'rev', persona: 'revisor', temp: true }] };
  const r = roleOf(g, 'b');
  assert.equal(r.temp, true);
  assert.match(roleCard(r), /AJUDANTE TEMPORÁRIO/);
  assert.match(roleLine(r), /ajudante temporário: ao terminar, o relatório final ao líder/);
  assert.equal(roleFile(r).temp, true);
  assert.equal(roleOf({ ...g, members: [g.members[0], { ...g.members[1], temp: undefined }] }, 'b').temp, false);
});
