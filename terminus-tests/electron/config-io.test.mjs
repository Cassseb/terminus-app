// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/config-io.test.mjs, c2601d8), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanQuickReplies, CONFIG_FORMAT, exportConfig, mergeAutomations, parseConfig, QUICK_MAX } from '../../defaults/mods/terminus/lib/config-io.js';

const NOW = Date.UTC(2026, 8, 29, 15, 0, 0);
const KNOWN = {
  prefKeys: ['peek', 'sound', 'alerts', 'autostart', 'resetNotice'],
  lookValues: { layout: ['notch', 'symbol', 'side', 'popup'], dock: ['notch', 'symbol', 'side'], theme: ['auto', 'black', 'dark', 'light', 'glass'], macPlace: ['below', 'menubar'], view: ['full', 'limits', 'sessions'], textScale: ['small', 'normal', 'large', 'larger'] },
};
const trigger = { id: 't_abc1234', enabled: true, metric: 'ctx', threshold: 80, scope: { kind: 'all' }, action: { kind: 'command', command: '/compact' }, auto: false, createdAt: NOW - 1000, updatedAt: NOW - 1000 };
const group = { id: 'g_abc1234', name: 'LOJA V3', color: 'blue', leader: 's1', members: [{ sessionId: 's1', peer: 'lider', title: 'V3 Líder' }, { sessionId: 's2', peer: 'mem', title: 'V3 Memorização' }], createdAt: NOW - 1000, updatedAt: NOW - 1000 };

test('exportar e ler de volta dá a mesma configuração', () => {
  const file = exportConfig({
    prefs: { peek: true, sound: false, alerts: true, autostart: true, resetNotice: true },
    look: { layout: 'side', dock: 'side', theme: 'glass', macPlace: 'below', view: 'full', textScale: 'large', side: { edge: 'left' } },
    quickReplies: ['Pode seguir.', 'Pode seguir.', '  Revise   antes. '],
    triggers: [trigger],
    groups: [group],
    version: '0.2.27',
    now: NOW,
  });
  assert.equal(file.format, CONFIG_FORMAT);
  assert.deepEqual(file.quickReplies, ['Pode seguir.', 'Revise antes.']);
  // as posições na tela são deste monitor: não vão
  assert.equal(file.look.side, undefined);
  const back = parseConfig(JSON.stringify(file), KNOWN);
  assert.deepEqual(back.prefs, file.prefs);
  assert.deepEqual(back.look, { layout: 'side', dock: 'side', theme: 'glass', macPlace: 'below', view: 'full', textScale: 'large' });
  assert.equal(back.triggers.length, 1);
  assert.equal(back.app, '0.2.27');
});

test('arquivo de outro programa, quebrado ou de versão futura é recusado com o motivo', () => {
  assert.throws(() => parseConfig('{', KNOWN), /não é JSON/);
  assert.throws(() => parseConfig('{"triggers":[]}', KNOWN), /não é uma configuração do Terminus/);
  assert.throws(() => parseConfig(JSON.stringify({ format: CONFIG_FORMAT, v: 2, app: '0.9.0' }), KNOWN), /versão mais nova do Terminus \(0\.9\.0\)/);
  // o que esta versão não conhece fica de fora; o BOM do Bloco de Notas não atrapalha
  const r = parseConfig(`﻿${JSON.stringify({ format: CONFIG_FORMAT, v: 1, prefs: { peek: 'sim', sound: true, hack: true }, look: { theme: 'neon', view: 'limits' } })}`, KNOWN);
  assert.deepEqual(r.prefs, { sound: true });
  assert.deepEqual(r.look, { view: 'limits' });
  assert.equal(r.quickReplies, null);
});

test('importar soma aos daqui: o do mesmo id é trocado, nada daqui se perde', () => {
  const mine = { ...trigger, id: 't_mine000', threshold: 90 };
  const r = mergeAutomations({ current: { triggers: [mine, { ...trigger, threshold: 50 }], groups: [] }, incoming: { triggers: [trigger, { metric: 'nada' }], groups: [group] }, now: NOW });
  assert.deepEqual(r.triggers.map((t) => [t.id, t.threshold]), [['t_mine000', 90], ['t_abc1234', 80]]);
  assert.equal(r.groups.length, 1);
  assert.equal(r.addedTriggers, 1);
  assert.equal(r.addedGroups, 1);
  assert.equal(r.skipped.length, 1);
  assert.match(r.skipped[0], /um gatilho/);
});

test('o grupo com uma sessão que aqui já está noutro grupo fica de fora', () => {
  const here = { ...group, id: 'g_here000', name: 'Daqui' };
  const r = mergeAutomations({ current: { triggers: [], groups: [here] }, incoming: { triggers: [], groups: [group] }, now: NOW });
  assert.deepEqual(r.groups.map((g) => g.id), ['g_here000']);
  assert.match(r.skipped[0], /“LOJA V3”: a sessão “V3 Líder” já está num grupo daqui/);
});

test('respostas prontas: sem vazias, sem repetidas, no máximo doze', () => {
  assert.deepEqual(cleanQuickReplies(['', ' a ', 'a', null, 'b']), ['a', 'b']);
  assert.equal(cleanQuickReplies(Array.from({ length: 20 }, (_, i) => `r${i}`)).length, QUICK_MAX);
  assert.deepEqual(cleanQuickReplies('não é lista'), []);
});
