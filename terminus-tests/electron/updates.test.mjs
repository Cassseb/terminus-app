// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/updates.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupSignature, parseUpdate, sessionDigest, updatesPrompt } from '../../defaults/mods/terminus/lib/updates.js';

const NOW = new Date(2026, 9, 5, 10, 30).getTime();
const u = (text) => ({ type: 'user', message: { content: text } });
const a = (content) => ({ type: 'assistant', message: { content } });

test('o resumo da sessão: o último pedido de verdade, a última fala e as últimas ferramentas', () => {
  const entries = [
    u('corrija o login do site'),
    a([{ type: 'text', text: 'Vou olhar.' }, { type: 'tool_use', name: 'Read', input: { file_path: 'C:\\site\\src\\login.ts' } }]),
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'ok' }] } },
    a([{ type: 'tool_use', name: 'Bash', input: { command: 'npm test' } }]),
    u('[Terminus] Você (@site) agora é o grupo “Site”…'),
    u('<system-reminder>lembrete</system-reminder>'),
    a([{ type: 'text', text: 'Corrigi e os testes passaram.\n\n[ ](terminus:pronto)' }]),
  ];
  const d = sessionDigest(entries);
  assert.equal(d.ask, 'corrija o login do site');
  assert.equal(d.said, 'Corrigi e os testes passaram.');
  assert.deepEqual(d.tools, ['Read login.ts', 'Bash npm test']);
  assert.deepEqual(sessionDigest([]), { ask: null, said: null, tools: [] });
});

test('o pedido leva cada sessão resumida e o formato fixo da resposta', () => {
  const p = updatesPrompt({ name: 'Site', now: NOW, members: [{ name: 'front', leader: true, state: 'busy', since: NOW - 5 * 60e3, ask: 'corrija o login', tools: ['Bash npm test'], said: 'rodando os testes' }, { name: 'api', leader: false, state: 'waiting', pending: 'Posso publicar?' }] });
  assert.match(p, /Sessão 1: "front" \(líder\) · claude · trabalhando há 5 min/);
  assert.match(p, /aberto para o usuário: Posso publicar\?/);
  assert.match(p, /Responda SÓ com um JSON/);
});

test('a resposta conferida: o status conhecido, uma linha por sessão pelo número, e o JSON quebrado não passa', () => {
  const members = [{ sessionId: 's1' }, { sessionId: 's2' }];
  const r = parseUpdate('```json\n{"objetivo":"Publicar o login novo","status":"atenção","resumo":"O front testa; a api espera você.","sessoes":[{"n":1,"objetivo":"corrigir o login","agora":"rodando os testes","proximo":"commit","bloqueio":""},{"n":2,"objetivo":"publicar","agora":"esperando","proximo":"deploy","bloqueio":"seu aval"},{"n":9,"objetivo":"x"}]}\n```', members);
  assert.equal(r.objective, 'Publicar o login novo');
  assert.equal(r.status, 'atenção');
  assert.deepEqual(Object.keys(r.sessions), ['s1', 's2']);
  assert.equal(r.sessions.s2.blocker, 'seu aval');
  assert.equal(parseUpdate('{"objetivo":"x","status":"ótimo","sessoes":[]}', members).status, 'no rumo');
  assert.equal(parseUpdate('não sei', members), null);
  assert.equal(parseUpdate('{"status":"no rumo"}', members), null);
});

test('a assinatura muda com o estado, a conversa e a pergunta', () => {
  const base = [{ sessionId: 's1', state: 'busy', stamp: 10, pendingKey: null }];
  assert.equal(groupSignature(base), groupSignature([{ ...base[0] }]));
  assert.notEqual(groupSignature(base), groupSignature([{ ...base[0], state: 'idle' }]));
  assert.notEqual(groupSignature(base), groupSignature([{ ...base[0], stamp: 11 }]));
});

test('parada com shells em segundo plano não sai como parada só (06/10)', () => {
  const p = updatesPrompt({ name: 'ZPAY', now: NOW, members: [{ name: 'console', leader: true, state: 'idle', shells: 6 }, { name: 'api', leader: false, state: 'idle', shells: 0 }] });
  assert.match(p, /"console" \(líder\) · claude · parada com 6 shells rodando em segundo plano/);
  assert.match(p, /"api" · claude · parada com shells rodando em segundo plano/);
});
