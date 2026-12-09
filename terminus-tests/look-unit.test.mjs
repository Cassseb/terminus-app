// Terminus: a parte `look` do pacote S7 (defaults/mods/terminus/units/look-core.js) com um serviço de mentira e o
// disco do Node: os temas Preto e Vidro gravados sem pisar num que a pessoa tem; o começo com os ajustes do Electron
// (state.json só lido); o que cada ajuste faz (os avisos, o que mostrar, o tamanho do texto pelo zoom, o tema); os
// avisos de limite pelo aviso e o som do app (quietos com o Electron aberto); exportar e importar a configuração (o
// config-io.js do Electron), inclusive no espelho, onde os gatilhos e os grupos do Electron não se tocam.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createLook, applyLook } from '../defaults/mods/terminus/units/look-core.js';
import { createLookStore, LOOK_KEY, THEME_FILES, themeText, normalizeLook } from '../defaults/mods/terminus/look.js';
import { exportConfig } from '../defaults/mods/terminus/lib/config-io.js';
import { T } from '../defaults/mods/terminus/texts/look.js';
import { tmpDir, fakeIo, fakeSvc, modes, pathsFor, sha, withAutomation } from './g5-fakes.mjs';

const NOW = Date.UTC(2026, 11, 9, 15, 0, 0);

/** O mundo da parte: o `shared` e o `run` do app de mentira, o disco (a casa do app e a pasta do Electron) e o serviço. */
function world({ mode = 'owner', electronState = null, zoom = 1, theme = 'graphite' } = {}) {
  const dir = tmpDir('terminus-s7-');
  const home = path.join(dir, 'casa');
  const data = path.join(dir, 'dados');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(data, { recursive: true });
  const paths = { ...pathsFor(data), electronState: path.join(data, 'state.json') };
  if (electronState) fs.writeFileSync(paths.electronState, JSON.stringify(electronState));
  const io = fakeIo(paths);
  const svc = fakeSvc({ mode: mode === 'owner' ? modes.owner(data) : modes[mode](), io });
  const values = {};
  const runs = [];
  const notes = [];
  const sounds = [];
  const state = { zoom, theme, clock: NOW, layout: null };
  const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);
  const deps = {
    shared: (k) => values[k],
    setShared: (k, v) => (values[k] = v),
    run: (name, args) => {
      runs.push([name, args]);
      // o app anda o zoom um décimo por comando
      if (name === 'app.zoom_in') state.zoom = Math.round((state.zoom + 0.1) * 10) / 10;
      if (name === 'app.zoom_out') state.zoom = Math.round((state.zoom - 0.1) * 10) / 10;
      return null;
    },
    zoom: () => state.zoom,
    themeName: () => state.theme,
    notify: (n) => notes.push(n),
    playSound: (s) => sounds.push(s),
    now: () => state.clock,
    log: () => {},
    fileInfo: async (f) => (fs.existsSync(f) ? { size: fs.statSync(f).size } : null),
    readText: async (f) => read(f),
    // o writeTextFile do app: só grava se o arquivo ainda for o esperado (null: não existe), e cria as pastas
    writeText: async (f, text, expected) => {
      if (read(f) !== expected) throw new Error('The file changed outside the app');
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, text);
      return null;
    },
    appHome: () => home,
    join: (...p) => path.join(...p),
    version: () => '0.1.0',
    notchLayout: () => state.layout,
  };
  const look = createLook(svc, deps);
  return { dir, home, data, paths, io, svc, values, runs, notes, sounds, state, deps, look, read };
}

const themeFile = (w, name) => path.join(w.home, 'themes', `${name}.json`);

// ── Os temas ─────────────────────────────────────────────────────────────────────────────────────
test('os temas Preto e Vidro são gravados em themes/ na casa; um que já existe (ou que a pessoa editou) fica como está', async () => {
  const w = world();
  await w.svc.runTasks();
  for (const name of Object.keys(THEME_FILES)) assert.equal(w.read(themeFile(w, name)), themeText(name), name);
  // de novo: nada muda (uma volta só instala)
  const before = sha(themeFile(w, 'terminus-black'));
  await w.svc.runTasks();
  assert.equal(sha(themeFile(w, 'terminus-black')), before);

  // a pessoa editou o Preto: o serviço renasce e não o refaz
  const w2 = world();
  fs.mkdirSync(path.dirname(themeFile(w2, 'terminus-black')), { recursive: true });
  fs.writeFileSync(themeFile(w2, 'terminus-black'), '{"editado":true}');
  await w2.svc.runTasks();
  assert.equal(w2.read(themeFile(w2, 'terminus-black')), '{"editado":true}');
  assert.equal(w2.read(themeFile(w2, 'terminus-glass')), themeText('terminus-glass'), 'o outro entra');
});

test('uma gravação que falha não derruba a parte: fica no log e a volta seguinte não insiste', async () => {
  const w = world();
  const logs = [];
  w.deps.log = (l) => logs.push(l);
  const calls = [];
  const w2 = world();
  w2.deps.writeText = async (f) => (calls.push(f), Promise.reject(new Error('sem permissão')));
  const again = createLook(fakeSvc({ mode: w2.svc.mode, io: w2.io }), { ...w2.deps, log: (l) => logs.push(l) });
  await again.run();
  await again.run();
  assert.equal(calls.length, 2, 'cada tema tenta uma vez só');
  assert.ok(logs.some((l) => /sem permissão/.test(l)));
});

// ── A primeira vez ───────────────────────────────────────────────────────────────────────────────
test('o começo: quem usava o Terminus em Electron leva os avisos, o que mostrar e as respostas prontas (state.json só lido)', async () => {
  const w = world({ electronState: { oauth: { a: 1 }, prefs: { peek: false, sound: true, alerts: false }, look: { view: 'sessions', textScale: 'large' }, quickReplies: ['Rode os testes.'] } });
  const stateSha = sha(w.paths.electronState);
  await w.svc.runTasks();
  const s = w.look.state();
  assert.equal(s.view, 'sessions');
  assert.equal(s.prefs.peek, false);
  assert.equal(s.prefs.alerts, false);
  assert.equal(s.prefs.sound, true);
  assert.deepEqual(s.quickReplies, ['Rode os testes.']);
  assert.equal(sha(w.paths.electronState), stateSha, 'o state.json do Electron não é tocado');
  // depois de uma mudança aqui, o state.json não manda mais
  w.look.set('view', 'full');
  fs.writeFileSync(w.paths.electronState, JSON.stringify({ look: { view: 'limits' }, quickReplies: ['Outra.'] }));
  await w.svc.runTasks();
  assert.equal(w.look.view(), 'full');
  assert.deepEqual(w.look.quickReplies(), ['Rode os testes.']);
});

test('o começo: sem state.json ou com um valor já guardado, nada se grava; o motor que ainda não nasceu espera a volta seguinte', async () => {
  const w = world();
  await w.svc.runTasks();
  assert.equal(w.values[LOOK_KEY], undefined, 'o padrão não é gravado');
  const w2 = world({ electronState: { look: { view: 'limits' } } });
  w2.values[LOOK_KEY] = normalizeLook({ view: 'sessions' });
  await w2.svc.runTasks();
  assert.equal(w2.look.view(), 'sessions');
  // o motor ainda não tem as pastas: a volta não decide nada
  const w3 = world({ electronState: { look: { view: 'limits' } } });
  const io = w3.svc.io;
  w3.svc.io = null;
  await w3.look.run();
  assert.equal(w3.values[LOOK_KEY], undefined);
  w3.svc.io = io;
  await w3.look.run();
  assert.equal(w3.look.view(), 'limits');
});

// ── O que cada ajuste faz ────────────────────────────────────────────────────────────────────────
test('os avisos, o que mostrar e as respostas prontas gravam no terminus.look; `svc.look.pref` diz a quem avisa', () => {
  const w = world();
  assert.equal(w.look.pref('peek'), true, 'tudo ligado de partida');
  assert.deepEqual(w.look.set('peek', false), { ok: true });
  assert.equal(w.look.pref('peek'), false);
  assert.equal(w.values[LOOK_KEY].prefs.peek, false);
  assert.deepEqual(w.look.set('machine', false), { ok: true });
  assert.equal(w.svc.look.pref('machine'), false);
  assert.equal(w.svc.look.pref('machineAlerts'), true);
  assert.deepEqual(w.look.set('view', 'limits'), { ok: true });
  assert.equal(w.values[LOOK_KEY].view, 'limits');
  assert.match(w.look.set('view', 'metade').error, /view=metade/);
  assert.deepEqual(w.look.set('quickReplies', [' Pode seguir. ', 'Pode seguir.', '', 'Faça o commit.']), { ok: true });
  assert.deepEqual(w.look.quickReplies(), ['Pode seguir.', 'Faça o commit.']);
  assert.match(w.look.set('autostart', true).error, /autostart/, 'o início com o sistema é do doutor (S5), não daqui');
  // nada disso fala com o app (só o tamanho do texto e o tema)
  assert.deepEqual(w.runs, []);
  // os pedidos do serviço fazem o mesmo
  return w.svc.request('look.set', { key: 'sound', value: false }).then((r) => {
    assert.deepEqual(r, { ok: true });
    assert.equal(w.values[LOOK_KEY].prefs.sound, false);
    return w.svc.request('look.state').then((s) => assert.equal(s.prefs.sound, false));
  });
});

test('o tamanho do texto anda o zoom do app em passos de um décimo e guarda o normal da pessoa', () => {
  const w = world({ zoom: 1 });
  assert.deepEqual(w.look.set('textScale', 'large'), { ok: true, zoom: 1.1 });
  assert.deepEqual(w.runs, [['app.zoom_in', undefined]]);
  assert.equal(w.state.zoom, 1.1);
  assert.equal(w.values[LOOK_KEY].zoomBase, 1);
  // de Grande para Maior: mais dois passos
  w.runs.length = 0;
  assert.deepEqual(w.look.set('textScale', 'larger'), { ok: true, zoom: 1.3 });
  assert.deepEqual(w.runs.map((r) => r[0]), ['app.zoom_in', 'app.zoom_in']);
  // Pequeno: do 1,3 ao 0,9, quatro passos para baixo, ainda sobre o mesmo normal
  w.runs.length = 0;
  w.look.set('textScale', 'small');
  assert.deepEqual(w.runs.map((r) => r[0]), ['app.zoom_out', 'app.zoom_out', 'app.zoom_out', 'app.zoom_out']);
  assert.equal(w.state.zoom, 0.9);
  // Normal: volta ao zoom de antes e solta a conta
  w.look.set('textScale', 'normal');
  assert.equal(w.state.zoom, 1);
  assert.equal(w.values[LOOK_KEY].zoomBase, null);
  // o mesmo tamanho outra vez não faz nada
  w.runs.length = 0;
  w.look.set('textScale', 'normal');
  assert.deepEqual(w.runs, []);
  assert.match(w.look.set('textScale', 'enorme').error, /textScale=enorme/);
});

test('o tema chama app.theme com o nome do arquivo; o nome que não vem em texto é recusado', () => {
  const w = world();
  assert.deepEqual(w.look.set('theme', 'terminus-black'), { ok: true });
  assert.deepEqual(w.runs, [['app.theme', { name: 'terminus-black' }]]);
  assert.ok(w.look.set('theme', '').error);
  assert.ok(w.look.set('theme', 7).error);
  // um app.theme que falha vira erro, nunca exceção
  const bad = applyLook({ store: createLookStore({ shared: () => undefined, setShared() {} }), run() { throw new Error('sem tema'); }, zoom: () => 1 }, 'theme', 'x');
  assert.equal(bad.error, 'sem tema');
});

// ── Os avisos de limite ──────────────────────────────────────────────────────────────────────────
const snapOf = (windows, o = {}) => ({ sessions: [{ id: 's1', agent: null }], limits: { stale: false, windows }, ...o });
const five = (used, o = {}) => ({ id: 'five_hour', label: '5h', used, resetsAt: NOW + 4 * 3600e3, ...o });

test('80% e 100%: o aviso do app e o som, só com o Electron fechado; a preferência desliga o aviso e o som', () => {
  const w = world();
  w.svc.publish(snapOf([five(70)]));
  assert.deepEqual(w.notes, [], 'a primeira leitura só guarda o nível');
  w.svc.publish(snapOf([five(84)]));
  assert.equal(w.notes.length, 1);
  assert.equal(w.notes[0].title, '84% da sessão de 5h usados');
  assert.equal(w.notes[0].level, 'warning');
  assert.match(w.notes[0].body, /^Reinicia /);
  assert.deepEqual(w.sounds, ['blocked']);
  w.svc.publish(snapOf([five(100)]));
  assert.equal(w.notes[1].level, 'error');
  assert.equal(w.notes[1].title, 'Limite da sessão de 5h esgotado');
  // sem o som: o aviso sai quieto
  w.look.set('sound', false);
  w.svc.publish(snapOf([five(0, { rolled: true })]));
  w.svc.publish(snapOf([five(90)]));
  assert.equal(w.notes.length, 3);
  assert.equal(w.sounds.length, 2);
  // sem o alerta: nem o aviso
  w.look.set('alerts', false);
  w.svc.publish(snapOf([five(0, { rolled: true })]));
  w.svc.publish(snapOf([five(95)]));
  assert.equal(w.notes.length, 3);
});

test('com o Terminus em Electron aberto, nada avisa daqui — e o cruzamento de antes não avisa quando ele fecha', () => {
  const w = world();
  w.svc.publish(snapOf([five(70)]));
  w.svc.publish(snapOf([five(85)], { electronAlive: true }));
  w.svc.publish(snapOf([five(100)], { electronAlive: true }));
  assert.deepEqual(w.notes, []);
  // o Electron fechou: a primeira leitura só guarda o nível (já estava em 100)
  w.svc.publish(snapOf([five(100)]));
  assert.deepEqual(w.notes, []);
  // um retrato sem nada e leitura velha também não avisam
  w.svc.publish(null);
  w.svc.publish(snapOf([five(0, { rolled: true })]));
  w.svc.publish({ sessions: [], limits: { stale: true, windows: [five(95)] } });
  assert.deepEqual(w.notes, []);
});

test('10 min antes do reinício: um aviso por reinício, lembrado no terminus.look; sem som e sem aviso se a preferência está desligada', () => {
  const w = world();
  const near = (used, minutes = 8) => snapOf([five(used, { resetsAt: NOW + minutes * 60e3 })]);
  w.svc.publish(near(40));
  assert.equal(w.notes.length, 1);
  assert.equal(w.notes[0].level, 'info');
  assert.match(w.notes[0].title, /^A janela de 5 h reinicia às \d\d:\d\d \(em 8 min\)$/);
  assert.equal(w.notes[0].body, 'Ainda sobram 60% desta janela até lá.');
  assert.deepEqual(w.sounds, [], 'o aviso do reinício é silencioso, como o do Electron');
  const key = w.values[LOOK_KEY].resetKey;
  assert.ok(key);
  // o mesmo reinício não avisa de novo, nem depois de a parte renascer (a chave está no shared)
  w.svc.publish(near(41, 8));
  assert.equal(w.notes.length, 1);
  const again = world();
  again.values[LOOK_KEY] = w.values[LOOK_KEY];
  again.svc.publish(near(40));
  assert.equal(again.notes.length, 0);
  // sem sessão aberta (só do Codex, por exemplo), nada
  const quiet = world();
  quiet.svc.publish({ sessions: [{ id: 'x', agent: 'codex' }], limits: { stale: false, windows: [five(40, { resetsAt: NOW + 8 * 60e3 })] } });
  assert.deepEqual(quiet.notes, []);
  const off = world();
  off.look.set('resetNotice', false);
  off.svc.publish(near(40));
  assert.deepEqual(off.notes, []);
});

// ── Levar a configuração ─────────────────────────────────────────────────────────────────────────
const TRIGGER = { id: 't_abc1234', enabled: true, metric: 'ctx', threshold: 80, scope: { kind: 'all' }, action: { kind: 'command', command: '/compact' }, auto: false, createdAt: NOW - 1000, updatedAt: NOW - 1000 };
const GROUP = { id: 'g_abc1234', name: 'LOJA V3', color: 'blue', leader: 's1', members: [{ sessionId: 's1', peer: 'lider', title: 'V3 Líder' }, { sessionId: 's2', peer: 'mem', title: 'V3 Memorização' }], createdAt: NOW - 1000, updatedAt: NOW - 1000 };

/** O motor das automações de verdade por baixo do `svc.automation` (modo, dados e gravação, como a parte G1 os dá). */
function withEngine(w, mode) {
  const { eng } = withAutomation(w.svc, w.data);
  const flushed = [];
  w.svc.automation = { mode, get data() { return eng.data; }, flush: () => (flushed.push(1), eng.flush()), apply: eng.apply };
  return { eng, flushed };
}

const configFile = (w, over = {}) => {
  const file = path.join(w.dir, 'entrada.json');
  fs.writeFileSync(file, JSON.stringify(exportConfig({
    prefs: { peek: false, sound: true, alerts: true, autostart: false, resetNotice: false, machine: true, machineAlerts: true },
    look: { layout: 'side', dock: 'side', theme: 'glass', view: 'limits', textScale: 'large' },
    quickReplies: ['Faça o commit.'],
    triggers: [TRIGGER],
    groups: [GROUP],
    version: '0.2.56',
    now: NOW,
    ...over,
  })));
  return file;
};

test('exportar: o arquivo do Electron (format, prefs, look, respostas, gatilhos e grupos), na pasta escolhida, com a data do dia', async () => {
  const w = world({ zoom: 1.1 });
  w.look.set('quickReplies', ['Pode seguir.']);
  w.look.set('view', 'sessions');
  w.state.theme = 'terminus-black';
  w.state.layout = 'float';
  const { eng } = withEngine(w, 'owner');
  eng.apply('trigger.save', TRIGGER, snapOf([]), NOW);
  const out = path.join(w.dir, 'saida');
  fs.mkdirSync(out);
  const r = await w.svc.request('look.export', { folder: out });
  assert.deepEqual([r.ok, r.triggers, r.groups], [true, 1, 0]);
  assert.equal(r.path, path.join(out, 'terminus-config-2026-12-09.json'));
  const file = JSON.parse(w.read(r.path));
  assert.equal(file.format, 'terminus-config');
  assert.equal(file.app, '0.1.0');
  assert.deepEqual(file.quickReplies, ['Pode seguir.']);
  assert.equal(file.look.view, 'sessions');
  assert.equal(file.look.theme, 'black');
  assert.equal(file.look.layout, 'popup', 'o formato do notch no nome do Electron');
  assert.equal(file.look.textScale, 'normal', 'um zoom sem normal guardado é o normal');
  assert.equal(file.prefs.autostart, undefined, 'o início com o sistema não é daqui');
  assert.equal(file.prefs.peek, true);
  assert.equal(file.triggers[0].id, TRIGGER.id);
  // outra vez no mesmo dia troca o arquivo (confere o que estava lá)
  const again = await w.svc.request('look.export', { folder: out });
  assert.equal(again.ok, true);
  // sem pasta, o pedido diz o que falta
  assert.equal((await w.svc.request('look.export', {})).error, T.err.noFolder);
  // uma pasta onde não dá para gravar vira erro dito, nunca exceção
  const bad = await w.svc.request('look.export', { folder: path.join(w.dir, 'saida', 'terminus-config-2026-12-09.json') });
  assert.match(bad.error, /não consegui gravar/);
});

test('exportar no espelho: lê os gatilhos e os grupos que o Electron manda, sem gravar nada neles', async () => {
  const w = world({ mode: 'mirror' });
  const { eng } = withEngine(w, 'mirror');
  eng.apply('trigger.save', TRIGGER, snapOf([]), NOW);
  const automationsSha = sha(path.join(w.data, 'automations.json'));
  const r = await w.svc.request('look.export', { folder: w.dir });
  assert.equal(r.ok, true);
  assert.equal(r.triggers, 1);
  assert.equal(sha(path.join(w.data, 'automations.json')), automationsSha);
});

test('importar, passo 1: a prévia diz o que entra e onde fica a cópia de agora, sem mudar nada', async () => {
  const w = world();
  withEngine(w, 'owner');
  const file = configFile(w);
  const r = await w.svc.request('look.import.preview', { path: file });
  assert.deepEqual(r, { ok: true, file: 'entrada.json', app: '0.2.56', triggers: 1, groups: 1, backups: path.join(w.home, 'terminus', 'backups'), mine: false });
  assert.equal(w.values[LOOK_KEY], undefined);
  assert.equal(fs.existsSync(path.join(w.home, 'terminus', 'backups')), false);
  // no espelho, a prévia avisa que só o que é daqui entra
  const m = world({ mode: 'mirror' });
  withEngine(m, 'mirror');
  assert.equal((await m.svc.request('look.import.preview', { path: configFile(m) })).mine, true);
  // arquivo que não existe, que não é JSON, que é de outro programa, que é de versão futura
  assert.equal((await w.svc.request('look.import.preview', { path: path.join(w.dir, 'nao-ha.json') })).error, T.err.noFile);
  const junk = path.join(w.dir, 'lixo.json');
  fs.writeFileSync(junk, 'oi');
  assert.match((await w.svc.request('look.import.preview', { path: junk })).error, /não é uma configuração do Terminus/);
  fs.writeFileSync(junk, JSON.stringify({ format: 'terminus-config', v: 2, app: '9.9' }));
  assert.match((await w.svc.request('look.import.preview', { path: junk })).error, /versão mais nova/);
  assert.match((await w.svc.request('look.import.preview', {})).error, /./);
});

test('importar, passo 2 no dono: soma os gatilhos e os grupos, guarda a cópia de antes, e as preferências, a aparência e as respostas passam a ser as do arquivo', async () => {
  const w = world({ zoom: 1 });
  const { eng, flushed } = withEngine(w, 'owner');
  // já há um gatilho daqui: nenhum se perde
  const mine = { ...TRIGGER, id: 't_daqui123', threshold: 50 };
  eng.apply('trigger.save', mine, snapOf([]), NOW);
  w.look.set('quickReplies', ['De antes.']);
  const file = configFile(w);
  const r = await w.svc.request('look.import.apply', { path: file });
  assert.deepEqual([r.ok, r.triggers, r.groups, r.skipped, r.mine], [true, 1, 1, [], false]);
  // os gatilhos e os grupos somados, gravados na hora pelo motor
  assert.deepEqual(eng.data.triggers.map((t) => t.id).sort(), ['t_abc1234', 't_daqui123']);
  assert.deepEqual(eng.data.groups.map((g) => g.id), ['g_abc1234']);
  assert.ok(flushed.length >= 1);
  const onDisk = JSON.parse(w.read(path.join(w.data, 'automations.json')));
  assert.equal(onDisk.triggers.length, 2);
  assert.equal(onDisk.groups.length, 1);
  assert.equal(w.svc.ticks >= 1, true);
  // a cópia de antes (o que havia: o gatilho daqui e as respostas de antes)
  assert.ok(r.backup.startsWith(path.join(w.home, 'terminus', 'backups', 'antes-de-importar-')));
  const kept = JSON.parse(w.read(r.backup));
  assert.deepEqual(kept.quickReplies, ['De antes.']);
  assert.equal(kept.triggers.length, 1);
  assert.equal(kept.triggers[0].id, 't_daqui123');
  // as preferências, o que mostrar e as respostas, as do arquivo; o início com o sistema do arquivo não entra
  const s = w.look.state();
  assert.equal(s.prefs.peek, false);
  assert.equal(s.prefs.resetNotice, false);
  assert.equal(s.view, 'limits');
  assert.deepEqual(s.quickReplies, ['Faça o commit.']);
  assert.equal(s.prefs.autostart, undefined);
  // o texto grande vira passos de zoom; o Vidro vira o tema do app; o formato vai ao notch por comando
  assert.ok(w.runs.some((x) => x[0] === 'app.zoom_in'));
  assert.deepEqual(w.runs.find((x) => x[0] === 'app.theme'), ['app.theme', { name: 'terminus-glass' }]);
  assert.ok(w.runs.some((x) => x[0] === 'terminus.notch-layout-side'));
});

test('importar: um grupo com uma sessão que já está noutro grupo fica de fora, com o porquê; o resto entra', async () => {
  const w = world();
  const { eng } = withEngine(w, 'owner');
  eng.data.groups.push({ id: 'g_outro123', name: 'Outro', color: 'teal', leader: null, members: [{ sessionId: 's2', peer: 'mem', title: 'V3 Memorização' }], createdAt: NOW, updatedAt: NOW });
  const r = await w.svc.request('look.import.apply', { path: configFile(w) });
  assert.equal(r.ok, true);
  assert.equal(r.groups, 0);
  assert.equal(r.triggers, 1);
  assert.match(r.skipped[0], /o grupo “LOJA V3”: a sessão “V3 Memorização” já está num grupo daqui/);
  assert.deepEqual(eng.data.groups.map((g) => g.id), ['g_outro123']);
});

test('importar no espelho: entram só as preferências, a aparência e as respostas; os gatilhos e os grupos do Electron não se tocam', async () => {
  const w = world({ mode: 'mirror' });
  const { eng, flushed } = withEngine(w, 'mirror');
  eng.apply('trigger.save', { ...TRIGGER, id: 't_do_electron' }, snapOf([]), NOW);
  const before = JSON.stringify(eng.data);
  const autoSha = sha(path.join(w.data, 'automations.json'));
  const r = await w.svc.request('look.import.apply', { path: configFile(w) });
  assert.deepEqual([r.ok, r.triggers, r.groups, r.mine], [true, 0, 0, true]);
  assert.equal(JSON.stringify(eng.data), before);
  assert.equal(sha(path.join(w.data, 'automations.json')), autoSha);
  assert.deepEqual(flushed, []);
  assert.deepEqual(w.look.quickReplies(), ['Faça o commit.']);
  assert.equal(w.look.view(), 'limits');
});

test('importar: se a cópia de antes não se guarda, nada é importado', async () => {
  const w = world();
  const { eng } = withEngine(w, 'owner');
  // o disco enche entre ler o arquivo e guardar a cópia: a parte nasce com um writeText que falha
  const svc = fakeSvc({ mode: w.svc.mode, io: w.io });
  svc.automation = w.svc.automation;
  createLook(svc, {
    ...w.deps,
    writeText: async () => {
      throw new Error('disco cheio');
    },
  });
  const failed = await svc.request('look.import.apply', { path: configFile(w) });
  assert.match(failed.error, /nada foi importado/);
  assert.match(failed.error, /disco cheio/);
  assert.equal(eng.data.triggers.length, 0);
  assert.equal(eng.data.groups.length, 0);
  assert.equal(w.values[LOOK_KEY], undefined);
  assert.deepEqual(w.runs, []);
});
