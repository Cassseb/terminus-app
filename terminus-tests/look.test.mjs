// Terminus: a aparência e os ajustes (pacote S7) no que é puro (defaults/mods/terminus/look.js): o estado guardado no
// `shared` (completo, idempotente, só grava o que mudou), o tamanho do texto pelo zoom do app, os arquivos dos temas
// Preto e Vidro (conferidos com as regras do settings.rs do app), os avisos de limite (80%, 100% e os 10 min antes do
// reinício, contra as funções do Electron), o começo com os ajustes do Electron e o retrato com as respostas prontas.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../defaults/mods/terminus/look.js';
import { resetNotice } from '../defaults/mods/terminus/lib/notices.js';
import { T, byLanguage } from '../defaults/mods/terminus/texts/look.js';

const NOW = Date.UTC(2026, 11, 9, 15, 0, 0);

/** O `shared` do app de mentira. */
const sharedWorld = () => {
  const values = {};
  const sets = [];
  return { values, sets, shared: (k) => values[k], setShared: (k, v) => (sets.push([k, v]), (values[k] = v), null) };
};

// ── O estado ─────────────────────────────────────────────────────────────────────────────────────
test('o estado vem sempre completo: o que falta ou não presta volta ao padrão, e normalizar duas vezes dá o mesmo', () => {
  const d = L.normalizeLook(undefined);
  assert.deepEqual(d, { v: 1, view: 'full', zoomBase: null, prefs: { peek: true, sound: true, alerts: true, resetNotice: true, machineAlerts: true, machine: true }, quickReplies: T.quick.defaults, resetKey: null });
  const odd = L.normalizeLook({ view: 'tudo', zoomBase: 9, prefs: { peek: 'sim', sound: false }, quickReplies: 'x', resetKey: 3 });
  assert.equal(odd.view, 'full');
  assert.equal(odd.zoomBase, null, 'fora de 0,5 a 3 não vale');
  assert.equal(odd.prefs.peek, true);
  assert.equal(odd.prefs.sound, false);
  assert.deepEqual(odd.quickReplies, T.quick.defaults);
  assert.equal(odd.resetKey, null);
  const mine = L.normalizeLook({ view: 'limits', zoomBase: 1.2, prefs: { alerts: false }, quickReplies: ['  A  ', 'A', '', 'B'], resetKey: '12' });
  assert.deepEqual(mine.quickReplies, ['A', 'B'], 'as respostas saem limpas, sem vazias nem repetidas');
  assert.deepEqual(L.normalizeLook(mine), mine);
  assert.equal(L.prefOf(mine, 'alerts'), false);
  assert.equal(L.prefOf(mine, 'peek'), true);
  assert.equal(L.prefOf(undefined, 'machine'), true, 'sem nada guardado, tudo ligado (o padrão do Electron)');
  // as respostas prontas passam do limite de 12 e de 300 letras
  const many = L.normalizeLook({ quickReplies: Array.from({ length: 20 }, (_, i) => `r${i}`.padEnd(400, 'x')) });
  assert.equal(many.quickReplies.length, L.QUICK_MAX);
  assert.ok(many.quickReplies.every((q) => q.length <= 300));
});

test('o estado no shared: lê normalizado e só grava quando algo mudou (nada de repintar todas as cópias à toa)', () => {
  const w = sharedWorld();
  const store = L.createLookStore(w);
  assert.equal(store.get().view, 'full');
  store.update((s) => s);
  assert.equal(w.sets.length, 0, 'sem mudança, sem gravação');
  store.update((s) => ({ ...s, view: 'sessions' }));
  assert.equal(w.sets.length, 1);
  assert.equal(w.sets[0][0], L.LOOK_KEY);
  assert.equal(L.LOOK_KEY, 'terminus.look');
  assert.equal(w.values[L.LOOK_KEY].view, 'sessions');
  store.update((s) => ({ ...s, view: 'sessions' }));
  assert.equal(w.sets.length, 1, 'o mesmo valor não grava de novo');
  // o que se grava já é o estado completo
  assert.deepEqual(w.values[L.LOOK_KEY], L.normalizeLook(w.values[L.LOOK_KEY]));
  // um valor estragado no disco do app volta ao padrão, sem lançar
  w.values[L.LOOK_KEY] = 'lixo';
  assert.equal(store.get().view, 'full');
});

test('o retrato ganha as respostas prontas que o cartão lê; sem mudança, é o mesmo objeto', () => {
  const snap = { sessions: [], limits: {} };
  const look = L.normalizeLook({ quickReplies: ['Pode seguir.'] });
  const out = L.decorateSnap(snap, look);
  assert.deepEqual(out.quickReplies, ['Pode seguir.']);
  assert.equal(snap.quickReplies, undefined, 'o retrato do serviço não muda');
  assert.equal(L.decorateSnap(out, look), out);
  assert.equal(L.decorateSnap(null, look), null);
  assert.deepEqual(L.decorateSnap(out, L.normalizeLook({ quickReplies: [] })).quickReplies, []);
});

test('o começo com os ajustes do Electron: só o que vale aqui, lido do state.json', () => {
  const state = JSON.stringify({
    oauth: { x: 1 },
    prefs: { peek: true, sound: false, alerts: false, autostart: true, resetNotice: true, machine: false, outro: true },
    look: { layout: 'side', theme: 'glass', view: 'limits', textScale: 'large' },
    quickReplies: ['Faça o commit.', 'Faça o commit.', 'Rode os testes.'],
  });
  const seed = L.seedFromElectron(state);
  assert.deepEqual(seed, { prefs: { peek: true, sound: false, alerts: false, resetNotice: true, machine: false }, view: 'limits', quickReplies: ['Faça o commit.', 'Rode os testes.'] });
  assert.equal(L.seedFromElectron('não é json'), null);
  assert.equal(L.seedFromElectron(JSON.stringify({ oauth: {} })), null);
  assert.equal(L.seedFromElectron(null), null);
  // o BOM não atrapalha
  assert.ok(L.seedFromElectron('﻿' + state));
});

// ── O tamanho do texto: o zoom do app ────────────────────────────────────────────────────────────
test('o tamanho do texto é relativo ao zoom que a pessoa chama de normal, na grade de décimos do app', () => {
  assert.deepEqual(Object.keys(L.TEXT_ZOOM), L.SCALES);
  // sem base, o zoom de agora é o normal
  assert.equal(L.scaleOf(1, null), 'normal');
  assert.deepEqual(L.planZoom({ zoom: 1, base: null, scale: 'small' }), { target: 0.9, steps: -1, base: 1 });
  assert.deepEqual(L.planZoom({ zoom: 1, base: null, scale: 'large' }), { target: 1.1, steps: 1, base: 1 });
  assert.deepEqual(L.planZoom({ zoom: 1, base: null, scale: 'larger' }), { target: 1.3, steps: 3, base: 1 });
  assert.deepEqual(L.planZoom({ zoom: 1, base: null, scale: 'normal' }), { target: 1, steps: 0, base: null });
  // de Grande para Maior, e de volta ao Normal: a base fica guardada até o Normal soltá-la
  assert.equal(L.scaleOf(1.1, 1), 'large');
  assert.deepEqual(L.planZoom({ zoom: 1.1, base: 1, scale: 'larger' }), { target: 1.3, steps: 2, base: 1 });
  assert.deepEqual(L.planZoom({ zoom: 1.3, base: 1, scale: 'normal' }), { target: 1, steps: -3, base: null });
  // a pessoa mexeu no zoom por fora destes passos: nenhum tamanho se acende, e o Normal volta ao zoom de antes
  assert.equal(L.scaleOf(1.6, 1), null);
  assert.deepEqual(L.planZoom({ zoom: 1.6, base: 1, scale: 'normal' }), { target: 1, steps: -6, base: null });
  assert.deepEqual(L.planZoom({ zoom: 1.6, base: 1, scale: 'small' }), { target: 0.9, steps: -7, base: 1 });
  // um normal de 1,5 (a pessoa já usava um zoom maior): os outros saem dele
  assert.deepEqual(L.planZoom({ zoom: 1.5, base: null, scale: 'small' }), { target: 1.4, steps: -1, base: 1.5 });
  assert.equal(L.scaleOf(1.4, 1.5), 'small');
  // os limites do app (0,5 a 3)
  assert.equal(L.zoomFor(3, 'larger'), 3);
  assert.equal(L.zoomFor(0.5, 'small'), 0.5);
  // o ponto flutuante não engana: 1,1 e 1,1000000000000002 são o mesmo passo
  assert.equal(L.scaleOf(1.1000000000000002, 1), 'large');
  assert.equal(L.scaleOf(NaN, 1), null);
});

// ── Os temas do Terminus ─────────────────────────────────────────────────────────────────────────
// As cores que o app resolve (settings.rs `resolve`): um `colors` com outro nome não faria nada.
const THEME_COLOR_NAMES = new Set([
  'background', 'terminal_foreground', 'foreground', 'surface', 'canvas', 'chrome', 'popover', 'raised', 'hover', 'selected',
  'border', 'input', 'muted', 'dim', 'accent', 'accent_foreground', 'solid', 'solid_foreground', 'ring', 'selection', 'cursor',
  'working', 'blocked', 'done', 'idle', 'unknown', ...Array.from({ length: 16 }, (_, i) => `ansi${i}`),
]);

test('os temas Preto e Vidro: arquivos que o app aceita (as regras do settings.rs), com cores que ele resolve', () => {
  assert.deepEqual(L.THEME_NAMES, ['terminus-black', 'terminus-glass']);
  for (const name of L.THEME_NAMES) {
    const file = L.THEME_FILES[name];
    assert.equal(L.themeProblem(file), null, name);
    for (const k of Object.keys(file.colors ?? {})) assert.ok(THEME_COLOR_NAMES.has(k), `${name}: o app não tem a cor ${k}`);
    // o texto gravado é o JSON do arquivo, com a quebra de linha no fim, e volta igual
    const text = L.themeText(name);
    assert.ok(text.endsWith('}\n'));
    assert.deepEqual(JSON.parse(text), file);
  }
  // o preto é preto puro; o vidro deixa os painéis translúcidos (alfa nos painéis) e o fundo do terminal opaco
  assert.equal(L.THEME_FILES['terminus-black'].background, '#000000');
  const glass = L.THEME_FILES['terminus-glass'];
  assert.match(glass.background, /^#[0-9a-f]{6}$/);
  for (const k of ['surface', 'chrome', 'canvas']) assert.match(glass.colors[k], /^#[0-9a-f]{6}[0-9a-f]{2}$/, `${k} com alfa`);
  // as regras: campo desconhecido, cor torta, 16 cores
  assert.match(L.themeProblem({ ...glass, extra: 1 }), /campo desconhecido/);
  assert.match(L.themeProblem({ ...glass, background: '#fff' }), /background/);
  assert.match(L.themeProblem({ ...glass, ansi: glass.ansi.slice(1) }), /16 cores/);
  assert.match(L.themeProblem({ ...glass, colors: { surface: 'red' } }), /colors\.surface/);
  assert.match(L.themeProblem({ ...glass, cursor: '#12345678' }), /cursor/);
  assert.match(L.themeProblem(null), /objeto/);
});

test('os temas e o arquivo de configuração do Electron se traduzem nos dois sentidos, sem tocar no que é do Herdr', () => {
  assert.equal(L.themeToElectron('terminus-black'), 'black');
  assert.equal(L.themeToElectron('terminus-glass'), 'glass');
  assert.equal(L.themeToElectron('paper'), 'light');
  assert.equal(L.themeToElectron('graphite'), 'dark');
  assert.equal(L.themeToElectron('atom-one-dark'), null);
  assert.equal(L.themeToElectron(null), null);
  // importando, só os dois do Terminus mudam o tema do app (os outros são do Herdr)
  assert.equal(L.themeFromElectron('black'), 'terminus-black');
  assert.equal(L.themeFromElectron('glass'), 'terminus-glass');
  for (const v of ['auto', 'dark', 'light', undefined]) assert.equal(L.themeFromElectron(v), null);
  // o formato do notch
  for (const [mine, theirs] of Object.entries(L.LAYOUT_TO_ELECTRON)) assert.equal(L.LAYOUT_FROM_ELECTRON[theirs], mine);
  assert.deepEqual(Object.keys(L.LAYOUT_TO_ELECTRON), L.NOTCH_LAYOUTS);
  for (const v of Object.values(L.LAYOUT_TO_ELECTRON)) assert.ok(L.LOOK_VALUES.layout.includes(v));
});

// ── Os avisos de limite ──────────────────────────────────────────────────────────────────────────
const win = (id, used, o = {}) => ({ id, label: id === 'five_hour' ? '5h' : '7d', used, resetsAt: NOW + 3 * 3600e3, ...o });
const PREFS = { alerts: true, resetNotice: true };

test('80% e 100%: avisa uma vez por cruzamento, não na primeira leitura, e leitura velha não decide', () => {
  // a primeira leitura só guarda o nível
  let r = L.limitNotes({ windows: [win('five_hour', 85)], memory: null, resetKey: null, prefs: PREFS, now: NOW, active: false });
  assert.deepEqual(r.notes, []);
  assert.deepEqual(r.memory, { five_hour: 80 });
  // sobe para 100: um aviso; repetir a leitura não repete
  r = L.limitNotes({ windows: [win('five_hour', 100)], memory: r.memory, resetKey: null, prefs: PREFS, now: NOW, active: false });
  assert.equal(r.notes.length, 1);
  assert.deepEqual([r.notes[0].kind, r.notes[0].id, r.notes[0].level, r.notes[0].title], ['limit', 'five_hour', 100, 'Limite da sessão de 5h esgotado']);
  assert.match(r.notes[0].body, /^Reinicia \d\d:\d\d$/);
  assert.deepEqual(L.limitNotes({ windows: [win('five_hour', 100)], memory: r.memory, resetKey: null, prefs: PREFS, now: NOW, active: false }).notes, []);
  // a semana cruza 80: a frase do Electron
  let w = L.limitNotes({ windows: [win('seven_day', 10)], memory: null, resetKey: null, prefs: PREFS, now: NOW, active: false });
  w = L.limitNotes({ windows: [win('seven_day', 82.4)], memory: w.memory, resetKey: null, prefs: PREFS, now: NOW, active: false });
  assert.equal(w.notes[0].title, '82% da semana usados');
  // o reset desce o nível: o cruzamento seguinte avisa de novo
  w = L.limitNotes({ windows: [win('seven_day', 5, { rolled: true })], memory: w.memory, resetKey: null, prefs: PREFS, now: NOW, active: false });
  assert.deepEqual(w.memory, { seven_day: 0 });
  w = L.limitNotes({ windows: [win('seven_day', 90)], memory: w.memory, resetKey: null, prefs: PREFS, now: NOW, active: false });
  assert.equal(w.notes.length, 1);
  // leitura velha: nada decide e a memória fica
  const mem = { five_hour: 0 };
  const stale = L.limitNotes({ windows: [win('five_hour', 99)], stale: true, memory: mem, resetKey: null, prefs: PREFS, now: NOW, active: false });
  assert.deepEqual(stale.notes, []);
  assert.equal(stale.memory, mem);
  // só a sessão de 5 h e a semana contam; o aviso desligado só cala, a memória anda
  const other = L.limitNotes({ windows: [win('codex_5h', 99)], memory: {}, resetKey: null, prefs: PREFS, now: NOW, active: false });
  assert.deepEqual(other.notes, []);
  const off = L.limitNotes({ windows: [win('five_hour', 95)], memory: { five_hour: 0 }, resetKey: null, prefs: { alerts: false }, now: NOW, active: false });
  assert.deepEqual(off.notes, []);
  assert.deepEqual(off.memory, { five_hour: 80 });
});

test('10 min antes de a janela de 5 h reiniciar: uma vez por reinício, com sessão aberta, e a frase é a do Electron', () => {
  const at = NOW + 8 * 60e3;
  const w = (used, o = {}) => win('five_hour', used, { resetsAt: at, ...o });
  const ask = (windows, o = {}) => L.limitNotes({ windows, memory: {}, resetKey: null, prefs: PREFS, now: NOW, active: true, ...o });
  for (const used of [40, 85, 100]) {
    const r = ask([w(used)]);
    assert.equal(r.notes.length >= 1, true);
    const note = r.notes.find((n) => n.kind === 'reset');
    // a mesma conta do resetNotice do Electron (lib/notices.js), palavra por palavra
    const theirs = resetNotice({ window: w(used), lastKey: null, now: NOW, active: true });
    assert.equal(note.title, theirs.title);
    assert.equal(note.body, theirs.body);
    assert.equal(note.key, theirs.key);
    assert.equal(r.resetKey, theirs.key);
  }
  // a chave guardada impede repetir; sem sessão aberta, ligado desligado ou janela longe, nada
  const first = ask([w(40)]);
  assert.equal(ask([w(40)], { resetKey: first.resetKey }).notes.filter((n) => n.kind === 'reset').length, 0);
  assert.equal(ask([w(40)], { active: false }).notes.length, 0);
  assert.equal(L.limitNotes({ windows: [w(40)], memory: {}, resetKey: null, prefs: { resetNotice: false }, now: NOW, active: true }).notes.length, 0);
  assert.equal(ask([w(40, { resetsAt: NOW + 3 * 3600e3 })]).notes.length, 0);
  assert.equal(ask([w(40, { rolled: true })]).notes.length, 0);
  assert.equal(ask([w(40, { resetsAt: NOW - 1000 })]).notes.length, 0);
  // o reinício seguinte (outro minuto) avisa de novo
  assert.equal(ask([w(40, { resetsAt: at + 5 * 3600e3 })], { resetKey: first.resetKey, now: NOW + 5 * 3600e3 }).notes.filter((n) => n.kind === 'reset').length, 1);
});

// ── Os textos ────────────────────────────────────────────────────────────────────────────────────
test('os textos do S7: pt e en têm as mesmas chaves (e funções que dão texto)', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${p}${k}.`) : [`${p}${k}`])).sort();
  assert.deepEqual(keys(byLanguage.en), keys(byLanguage.pt));
  assert.equal(T, byLanguage.pt);
  // as listas (as respostas de partida, o par título/dica de cada aviso) têm o mesmo tamanho nas duas línguas
  assert.equal(byLanguage.en.quick.defaults.length, byLanguage.pt.quick.defaults.length);
  for (const k of L.PREF_KEYS) {
    assert.equal(byLanguage.pt.alerts[k].length, 2, k);
    assert.equal(byLanguage.en.alerts[k].length, 2, k);
    assert.ok(byLanguage.pt.alerts[k][0] && byLanguage.en.alerts[k][0], k);
  }
  // as funções devolvem texto nas duas
  for (const l of [byLanguage.pt, byLanguage.en]) {
    assert.equal(typeof l.notes.resetTitle('14:00', 8), 'string');
    assert.equal(typeof l.carry.detail(1, 2, '/x'), 'string');
    assert.equal(typeof l.hints.quick(12), 'string');
    assert.equal(typeof l.text.custom(150), 'string');
  }
});
