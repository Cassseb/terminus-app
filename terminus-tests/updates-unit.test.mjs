// Terminus: a parte `updates` (pacote S3, o resumo dos grupos) — o miolo (units/updates-core.js) com o Maestro de
// verdade (units/maestro-core.js) e um `runWithInput` de mentira (nunca o `claude` de verdade): o pedido que sai (o
// `claude -p` enxuto, sem ferramenta, Haiku, sem pensar), o resumo de cada sessão lido do transcript, a resposta
// conferida, o relógio (só quando mudou e passou o intervalo, um grupo por vez), a regra por grupo e a geral, o aviso, a
// leitura que some, e a decisão D7 — no espelho e no parado nada roda, nada se pede ao modelo e nada se grava.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpDir, fakeSvc, fakeIo, modes, pathsFor, sess, withAutomation, settle } from './g5-fakes.mjs';
import { createMaestro, claudeArgs, projectSlug, CHILD_ENV, LOST_MS, TIMEOUT_MS } from '../defaults/mods/terminus/units/maestro-core.js';
import { createUpdates, TICK_MS } from '../defaults/mods/terminus/units/updates-core.js';
import { T, byLanguage } from '../defaults/mods/terminus/texts/updates.js';
import { groupUpdateRule } from '../defaults/mods/terminus/lib/assistant.js';

const NOW = Date.parse('2026-12-10T10:00:00');
const MIN = 60_000;

const reply = (text, { cost = 0.012 } = {}) => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: text, total_cost_usd: cost, usage: { input_tokens: 2000, output_tokens: 150 }, session_id: 'x', duration_ms: 15000 });
const update = (o = {}) => JSON.stringify({ objetivo: 'Publicar o login novo', status: 'no rumo', resumo: 'O site testa.', sessoes: [{ n: 1, objetivo: 'corrigir o login', agora: 'rodando os testes', proximo: 'commit', bloqueio: '' }, { n: 2, objetivo: 'publicar', agora: 'esperando', proximo: 'deploy', bloqueio: 'seu aval' }], ...o });

/** Um runWithInput de mentira: anota cada chamada e responde pelo `answer(chamada, n)`. */
function fakeRun(answer = () => ({ code: 0, stdout: reply(update()), stderr: '' })) {
  const calls = [];
  let running = 0;
  let most = 0;
  const run = async (cmd, args, o) => {
    const c = { cmd, args, o };
    calls.push(c);
    running += 1;
    most = Math.max(most, running);
    try {
      return await answer(c, calls.length);
    } finally {
      running -= 1;
    }
  };
  return { run, calls, most: () => most };
}

const transcript = (entries) => entries.map((e) => JSON.stringify(e)).join('\n');
const user = (text) => ({ type: 'user', message: { content: text } });
const said = (text, tools = []) => ({ type: 'assistant', message: { content: [...tools.map((x) => ({ type: 'tool_use', name: x.name, input: x.input })), { type: 'text', text }] } });

/** O mundo: o serviço de mentira, o motor dos grupos de verdade, o Maestro de verdade e esta parte. */
function world({ mode = 'owner', run = fakeRun().run, dir = tmpDir('terminus-s3-'), sessions = null, deps = {}, group = true, on = true } = {}) {
  const paths = { ...pathsFor(dir), assistant: path.join(dir, 'assistant'), assistantFile: path.join(dir, 'assistant', 'assistant.json'), projects: path.join(dir, 'claude', 'projects') };
  fs.mkdirSync(paths.projects, { recursive: true });
  const io = fakeIo(paths);
  const svc = fakeSvc({ mode: modes[mode](dir), io });
  const auto = withAutomation(svc, dir);
  const clock = { t: NOW };
  const notified = [];
  const maestro = createMaestro(svc, { now: () => clock.t, home: dir, runWithInput: run, findClaude: async () => 'C:/bin/claude.exe', notify: () => {}, playSound: () => {}, log: () => {}, kill: async () => ({ ok: true }), openTab: async () => ({ ok: true }), spaceOf: () => null });
  const updates = createUpdates(svc, { now: () => clock.t, log: () => {}, notify: (n) => notified.push(n), ...deps });
  const list = sessions ?? [sess('a', { name: 'site', peer: 'site', cwd: dir, state: 'busy', since: NOW - 5 * MIN }), sess('b', { name: 'api', peer: 'api', cwd: dir, state: 'idle' })];
  const w = { dir, paths, io, svc, auto, clock, notified, maestro, updates, list, groupId: null };
  w.publish = () => svc.publish(auto.snap(w.list, clock.t));
  if (group && mode === 'owner') w.groupId = auto.eng.apply('group.save', { name: 'Site', members: list.map((s) => ({ sessionId: s.id, peer: s.peer })), leader: list[0]?.id, announce: false }, { sessions: list }, clock.t).id;
  return w;
}
const ready = async (w) => {
  await w.maestro.ensure();
  w.publish();
};
const ownerWorld = async (o = {}) => {
  const w = world(o);
  await ready(w);
  return w;
};
const gview = (w) => w.svc.snap.automation.groups.find((g) => g.id === w.groupId).update;
const setConfig = async (w, patch) => {
  assert.deepEqual(await w.svc.request('maestro.config', patch), { ok: true });
  w.publish();
};
/** O fim de um transcript do Claude Code da sessão `id`, na pasta onde o Maestro e esta parte o procuram. */
const writeTranscript = (w, id, entries) => {
  const s = w.list.find((x) => x.id === id);
  const dir = path.join(w.paths.projects, projectSlug(s.cwd));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.jsonl`), transcript(entries));
};
const runUpdate = async (w, groupId = w.groupId) => {
  const r = await w.svc.request('updates.run', { groupId });
  await w.updates.idle();
  w.publish();
  return r;
};

// ── o pedido que sai ──────────────────────────────────────────────────────────────────────────────
test('o botão: responde na hora, e o claude -p sai enxuto — Haiku, sem ferramenta, sem pensar, avulso — com cada sessão já resumida', async () => {
  const fake = fakeRun();
  const w = await ownerWorld({ run: fake.run });
  writeTranscript(w, 'a', [
    user('corrija o login do site'),
    said('Vou olhar.', [{ name: 'Read', input: { file_path: 'C:\\site\\src\\login.ts' } }]),
    said('Corrigi e os testes passaram.\n\n[ ](terminus:pronto)', [{ name: 'Bash', input: { command: 'npm test' } }]),
  ]);
  // a função está desligada (o padrão do Electron): o botão roda mesmo assim
  assert.equal(w.maestro.config().functions.updates.on, false);
  const r = await w.svc.request('updates.run', { groupId: w.groupId });
  assert.deepEqual(r, { ok: true, pending: true });
  await w.updates.idle();
  w.publish();
  assert.equal(fake.calls.length, 1);
  const c = fake.calls[0];
  assert.equal(c.cmd, 'C:/bin/claude.exe');
  assert.deepEqual(c.args, claudeArgs({ model: 'haiku', effort: 'low', bare: true, roleFile: path.join(w.paths.assistant, 'papel.md') }));
  assert.ok(c.args.includes('') && c.args[c.args.indexOf('--tools') + 1] === '', 'sem ferramenta nenhuma');
  assert.ok(!c.args.includes('--resume'), 'avulso: sem a conversa de antes');
  assert.ok(!c.args.includes('--add-dir'), 'o modelo não lê arquivo nenhum');
  assert.deepEqual(c.o.env, { MAX_THINKING_TOKENS: '0' });
  assert.deepEqual(c.o.unset, CHILD_ENV);
  assert.equal(c.o.timeout, TIMEOUT_MS);
  assert.match(c.o.input, /^Grupo "Site" do Terminus\. Agora: /);
  assert.match(c.o.input, /Sessão 1: "site" \(líder\) · claude · trabalhando há 5 min/);
  assert.match(c.o.input, /último pedido do usuário: corrija o login do site/);
  assert.match(c.o.input, /últimas ferramentas: Read login\.ts · Bash npm test/);
  assert.match(c.o.input, /última fala: Corrigi e os testes passaram\./);
  assert.doesNotMatch(c.o.input, /terminus:pronto/, 'a marca do fim não vai ao modelo');
  assert.match(c.o.input, /Sessão 2: "api" · claude · parada/);
  assert.match(c.o.input, /Responda SÓ com um JSON/);
  const u = gview(w);
  assert.equal(u.objective, 'Publicar o login novo');
  assert.equal(u.status, 'no rumo');
  assert.equal(u.summary, 'O site testa.');
  assert.deepEqual(Object.keys(u.sessions), ['a', 'b']);
  assert.equal(u.sessions.b.blocker, 'seu aval');
  assert.equal(u.model, 'haiku');
  assert.equal(u.costUsd, 0.012);
  assert.equal(u.working, false);
  assert.equal(u.error, null);
  assert.equal(u.at, NOW);
  // o gasto entra na medição do Maestro, na função certa
  assert.equal(w.svc.snap.maestro.metrics.updates.today.calls, 1);
});

test('o cartão acompanha pelo retrato: "lendo o grupo…" enquanto o Maestro trabalha, e nada mais é pedido durante', async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const fake = fakeRun(async () => {
    await gate;
    return { code: 0, stdout: reply(update()), stderr: '' };
  });
  const w = await ownerWorld({ run: fake.run });
  assert.deepEqual(await w.svc.request('updates.run', { groupId: w.groupId }), { ok: true, pending: true });
  await settle();
  w.publish();
  assert.equal(gview(w).working, true);
  assert.equal(gview(w).objective, undefined);
  // um segundo pedido do mesmo grupo: já está atualizando
  assert.deepEqual(await w.svc.request('updates.run', { groupId: w.groupId }), { error: T.err.running });
  release();
  await w.updates.idle();
  w.publish();
  assert.equal(gview(w).working, false);
  assert.equal(gview(w).objective, 'Publicar o login novo');
  assert.equal(fake.calls.length, 1);
});

test('os erros que voltam já: grupo que não existe, nenhuma sessão aberta, Maestro desligado', async () => {
  const w = await ownerWorld();
  assert.deepEqual(await w.svc.request('updates.run', { groupId: 'g_naoexiste' }), { error: T.err.gone });
  w.list = [];
  w.publish();
  assert.deepEqual(await w.svc.request('updates.run', { groupId: w.groupId }), { error: T.err.noneOpen });
  w.list = [sess('a', { name: 'site', peer: 'site', cwd: w.dir, state: 'busy' }), sess('b', { name: 'api', peer: 'api', cwd: w.dir })];
  await setConfig(w, { enabled: false });
  const off = await w.svc.request('updates.run', { groupId: w.groupId });
  assert.deepEqual(off, { error: w.maestro.why() });
  assert.equal(gview(w).live, false);
  assert.equal(gview(w).why, w.maestro.why());
});

test('a resposta fora do formato: o erro fica no cartão, e o que já estava lá não se perde', async () => {
  let n = 0;
  const fake = fakeRun(() => ({ code: 0, stdout: reply(++n === 1 ? update() : 'não sei dizer'), stderr: '' }));
  const w = await ownerWorld({ run: fake.run });
  await runUpdate(w);
  assert.equal(gview(w).objective, 'Publicar o login novo');
  await runUpdate(w);
  assert.equal(gview(w).objective, 'Publicar o login novo', 'o resumo de antes fica');
  assert.equal(gview(w).error, T.err.badFormatAgain);
  // a chamada que falhou de verdade guarda o erro e a hora
  const bad = fakeRun(() => ({ code: 1, stdout: '', stderr: 'rate limit' }));
  const w2 = await ownerWorld({ run: bad.run });
  await runUpdate(w2);
  assert.match(gview(w2).error, /rate limit/);
  assert.equal(gview(w2).at, NOW);
});

test('o Codex e o Antigravity entram pela última fala do leitor deles (S4), sem ler transcript do Claude', async () => {
  const fake = fakeRun();
  const dir = tmpDir('terminus-s3-');
  const list = [
    sess('a', { name: 'site', peer: 'site', cwd: dir, state: 'busy' }),
    sess('c', { name: 'revisor', peer: null, agent: 'codex', cwd: dir, state: 'idle' }),
  ];
  const w = world({ run: fake.run, dir, sessions: list, group: false });
  w.groupId = w.auto.eng.apply('group.save', { name: 'Mix', members: [{ sessionId: 'a', peer: 'site' }, { sessionId: 'c', handle: 'revisor', agent: 'codex' }], leader: 'a', announce: false }, { sessions: list }, NOW).id;
  w.svc.agents = { lastText: (id) => (id === 'c' ? { ok: true, text: 'Revisei o PR #12 e achei dois problemas.' } : { error: 'sem fala' }) };
  await ready(w);
  await runUpdate(w);
  assert.match(fake.calls[0].o.input, /"revisor" · codex · parada/);
  assert.match(fake.calls[0].o.input, /última fala: Revisei o PR #12 e achei dois problemas\./);
});

// ── o relógio ─────────────────────────────────────────────────────────────────────────────────────
test('o relógio: só roda sozinho com a função ligada, quando o grupo mudou e passou o intervalo — um grupo por vez', async () => {
  const fake = fakeRun();
  const w = await ownerWorld({ run: fake.run });
  // desligada (o padrão): nada roda sozinho
  await w.svc.runTasks();
  assert.equal(fake.calls.length, 0);
  await setConfig(w, { functions: { updates: { on: true } } });
  await w.svc.runTasks();
  w.publish();
  assert.equal(fake.calls.length, 1, 'o primeiro olhar: o grupo nunca foi lido');
  assert.equal(gview(w).objective, 'Publicar o login novo');
  // dentro do intervalo (15 min): nada, mesmo com o grupo mudado
  w.list[0].state = 'idle';
  w.clock.t += 5 * MIN;
  w.publish();
  await w.svc.runTasks();
  assert.equal(fake.calls.length, 1);
  // passou o intervalo, mas o grupo é o mesmo (a assinatura): nada
  w.list[0].state = 'busy';
  w.clock.t += 11 * MIN;
  w.publish();
  await w.svc.runTasks();
  assert.equal(fake.calls.length, 1, 'mesma assinatura: não gasta');
  // passou o intervalo e mudou (uma sessão parou): roda de novo
  w.list[0].state = 'idle';
  w.clock.t += 16 * MIN;
  w.publish();
  await w.svc.runTasks();
  assert.equal(fake.calls.length, 2);
  assert.equal(fake.most(), 1, 'uma chamada por vez');
});

test('a mudança da conversa também muda a assinatura (a data do transcript), e o relógio é de um minuto', async () => {
  assert.equal(TICK_MS, 60_000);
  const fake = fakeRun();
  const w = await ownerWorld({ run: fake.run });
  await setConfig(w, { functions: { updates: { on: true } }, updates: { every: 5 } });
  writeTranscript(w, 'a', [user('um'), said('feito')]);
  await w.svc.runTasks();
  assert.equal(fake.calls.length, 1);
  w.clock.t += 6 * MIN;
  await w.svc.runTasks();
  assert.equal(fake.calls.length, 1, 'nada mudou');
  // a conversa andou: o transcript ganhou uma linha, com data nova
  const file = path.join(w.paths.projects, projectSlug(w.dir), 'a.jsonl');
  fs.appendFileSync(file, `\n${JSON.stringify(user('dois'))}`);
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(file, later, later);
  await w.svc.runTasks();
  assert.equal(fake.calls.length, 2);
  assert.match(fake.calls[1].o.input, /último pedido do usuário: dois/);
});

test('a regra de cada grupo: "só no botão" vence o geral ligado, e "sozinho" vale com o geral desligado', async () => {
  const fake = fakeRun();
  const w = await ownerWorld({ run: fake.run });
  const id = w.groupId;
  // geral desligado + o grupo em "sozinho": roda sozinho (o `forceOn` do Electron) mesmo com a função desligada
  assert.deepEqual(await w.svc.request('updates.group', { groupId: id, mode: 'auto' }), { ok: true });
  w.publish();
  assert.deepEqual([gview(w).rule.mode, gview(w).rule.auto, gview(w).rule.generalAuto], ['auto', true, false]);
  await w.svc.runTasks();
  assert.equal(fake.calls.length, 1);
  // geral ligado + o grupo "só no botão": não roda
  await setConfig(w, { functions: { updates: { on: true } } });
  assert.deepEqual(await w.svc.request('updates.group', { groupId: id, mode: 'manual' }), { ok: true });
  w.list[0].state = 'idle';
  w.clock.t += 20 * MIN;
  w.publish();
  await w.svc.runTasks();
  assert.equal(fake.calls.length, 1);
  assert.equal(gview(w).rule.auto, false);
  // o botão roda assim mesmo
  await runUpdate(w);
  assert.equal(fake.calls.length, 2);
});

test('a engrenagem do grupo: cada ajuste guarda o outro como estava, e o inválido não passa', async () => {
  const w = await ownerWorld();
  const id = w.groupId;
  assert.deepEqual(await w.svc.request('updates.group', { groupId: id, mode: 'auto' }), { ok: true });
  assert.deepEqual(await w.svc.request('updates.group', { groupId: id, notify: 'on' }), { ok: true });
  assert.deepEqual(w.maestro.config().updates.groups[id], { mode: 'auto', notify: 'on' });
  assert.deepEqual(await w.svc.request('updates.group', { groupId: id, mode: 'manual' }), { ok: true });
  assert.deepEqual(w.maestro.config().updates.groups[id], { mode: 'manual', notify: 'on' });
  assert.deepEqual(await w.svc.request('updates.group', { groupId: id, mode: 'sempre' }), { error: T.err.badRule });
  assert.deepEqual(await w.svc.request('updates.group', { groupId: id, notify: 'talvez' }), { error: T.err.badRule });
  assert.deepEqual(await w.svc.request('updates.group', { groupId: 'g_naoexiste', mode: 'auto' }), { error: T.err.gone });
  // de volta ao geral: a entrada some do arquivo
  await w.svc.request('updates.group', { groupId: id, mode: 'inherit' });
  await w.svc.request('updates.group', { groupId: id, notify: 'inherit' });
  assert.equal(w.maestro.config().updates.groups[id], undefined);
  // gravado no assistant.json do dono
  await w.svc.request('updates.group', { groupId: id, mode: 'auto' });
  assert.equal(JSON.parse(fs.readFileSync(w.paths.assistantFile, 'utf8')).config.updates.groups[id].mode, 'auto');
});

test('o aviso: só no que roda sozinho, com o aviso ligado, e só se o objetivo, o status ou o resumo mudaram', async () => {
  let n = 0;
  const answers = [update(), update(), update({ status: 'atenção', resumo: 'A api espera você.' }), update({ status: 'atenção', resumo: 'A api espera você.' })];
  const fake = fakeRun(() => ({ code: 0, stdout: reply(answers[n++]), stderr: '' }));
  const w = await ownerWorld({ run: fake.run });
  await setConfig(w, { functions: { updates: { on: true } }, updates: { notify: true } });
  const step = async () => {
    w.list[0].state = w.list[0].state === 'busy' ? 'idle' : 'busy';
    w.clock.t += 16 * MIN;
    w.publish();
    await w.svc.runTasks();
    w.publish();
  };
  await w.svc.runTasks();
  assert.equal(w.notified.length, 1, 'a primeira: não havia nada antes');
  assert.deepEqual(w.notified[0], { title: 'Atualização · Site', body: 'no rumo — Publicar o login novo. O site testa.', level: 'info' });
  await step();
  assert.equal(fake.calls.length, 2);
  assert.equal(w.notified.length, 1, 'igual à de antes: sem aviso');
  await step();
  assert.equal(w.notified.length, 2);
  assert.equal(w.notified[1].level, 'warning', 'atenção avisa em âmbar');
  assert.match(w.notified[1].body, /^atenção — Publicar o login novo\. A api espera você\.$/);
  // o botão nunca avisa (você acabou de pedir)
  await runUpdate(w);
  assert.equal(w.notified.length, 2);
});

test('o aviso desligado (o geral) e ligado só neste grupo', async () => {
  const fake = fakeRun();
  const w = await ownerWorld({ run: fake.run });
  await setConfig(w, { functions: { updates: { on: true } } });
  await w.svc.runTasks();
  assert.equal(w.notified.length, 0, 'o geral: sem aviso');
  await w.svc.request('updates.group', { groupId: w.groupId, notify: 'on' });
  w.list[0].state = 'idle';
  w.clock.t += 16 * MIN;
  w.publish();
  await w.svc.runTasks();
  assert.equal(fake.calls.length, 2);
  assert.equal(w.notified.length, 0, 'o resumo é o mesmo de antes: nada de novo');
});

test('o teto: o que o Maestro não deixa rodar não gasta, e só o botão guarda o motivo no cartão', async () => {
  const fake = fakeRun();
  const w = await ownerWorld({ run: fake.run });
  await setConfig(w, { functions: { updates: { on: true } }, caps: { usdPerDay: 0.001 } });
  await runUpdate(w);
  assert.equal(fake.calls.length, 1);
  w.list[0].state = 'idle';
  w.clock.t += 16 * MIN;
  w.publish();
  // o limite do dia já foi gasto: o relógio nem tenta de novo escrever erro no cartão
  await w.svc.runTasks();
  assert.equal(fake.calls.length, 1);
  assert.equal(gview(w).error, null);
  assert.deepEqual(await w.svc.request('updates.run', { groupId: w.groupId }), { ok: true, pending: true });
  await w.updates.idle();
  w.publish();
  assert.match(gview(w).error, /limite de US\$ 0\.00 por dia/);
  assert.equal(fake.calls.length, 1);
  assert.equal(gview(w).objective, 'Publicar o login novo', 'o resumo de antes fica');
});

test('a leitura que não voltou (a cópia que a fazia fechou): o vigia solta e o próximo pedido roda', async () => {
  const hang = fakeRun(() => new Promise(() => {}));
  const w = await ownerWorld({ run: hang.run });
  assert.deepEqual(await w.svc.request('updates.run', { groupId: w.groupId }), { ok: true, pending: true });
  await settle();
  w.publish();
  assert.equal(gview(w).working, true);
  w.clock.t += LOST_MS + 1000;
  await w.svc.runTasks();
  w.publish();
  assert.equal(gview(w).working, false);
  assert.equal(gview(w).error, T.err.lost);
});

// ── D7 e D1: o espelho e o parado ──────────────────────────────────────────────────────────────────
for (const mode of ['mirror', 'parked']) {
  test(`${mode}: nada roda, nada se pede ao modelo e nada se grava; o cartão diz de quem é`, async () => {
    const fake = fakeRun();
    const dir = tmpDir('terminus-s3-');
    const list = [sess('a', { name: 'site', peer: 'site', cwd: dir, state: 'busy' }), sess('b', { name: 'api', peer: 'api', cwd: dir })];
    const w = world({ mode, run: fake.run, dir, sessions: list, group: false });
    const before = fs.readdirSync(dir);
    // o motor do espelho: um grupo vindo de fora, sem passar por aqui
    w.svc.automation = { data: { groups: [{ id: 'g_electron1', name: 'Site', color: 'teal', leader: 'a', members: [{ sessionId: 'a', peer: 'site' }, { sessionId: 'b', peer: 'api' }] }] } };
    await w.maestro.ensure();
    w.svc.publish({ sessions: list, limits: { windows: [] }, automation: { mode, groups: [{ id: 'g_electron1', name: 'Site', members: [], roster: [] }] } });
    const u = w.svc.snap.automation.groups[0].update;
    assert.equal(u.mode, mode);
    assert.equal(u.live, false);
    assert.equal(u.working, false);
    assert.equal(u.objective, undefined);
    assert.ok(u.why);
    // o que o botão e a engrenagem respondem
    assert.deepEqual(await w.svc.request('updates.run', { groupId: 'g_electron1' }), { error: w.maestro.why() });
    assert.deepEqual(await w.svc.request('updates.group', { groupId: 'g_electron1', mode: 'auto' }), { error: T.err.mirrorConfig });
    // o relógio: nem com a função "ligada" no arquivo dele
    await w.svc.runTasks();
    assert.equal(fake.calls.length, 0, 'nenhum claude -p');
    assert.deepEqual(fs.readdirSync(dir), before, 'nada gravado');
    assert.equal(w.notified.length, 0);
  });
}

test('no espelho a regra é a do Electron (o assistant.json dele, lido pelo Maestro), só para ler', async () => {
  const dir = tmpDir('terminus-s3-');
  const paths = { ...pathsFor(dir), assistant: path.join(dir, 'assistant'), assistantFile: path.join(dir, 'assistant', 'assistant.json'), projects: path.join(dir, 'claude', 'projects') };
  fs.mkdirSync(paths.assistant, { recursive: true });
  fs.writeFileSync(paths.assistantFile, JSON.stringify({ v: 1, config: { v: 2, enabled: true, functions: { updates: { on: true, model: 'haiku' } }, updates: { every: 30, notify: true, groups: { g_electron1: { mode: 'inherit', notify: 'off' } } } }, history: [], reminders: [], ledger: [] }));
  const list = [sess('a', { name: 'site', peer: 'site', cwd: dir, state: 'busy' })];
  const svc = fakeSvc({ mode: modes.mirror(dir), io: fakeIo(paths) });
  const maestro = createMaestro(svc, { runWithInput: async () => assert.fail('o Maestro do espelho não chama o modelo'), findClaude: async () => 'claude', notify: () => {}, playSound: () => {}, log: () => {} });
  createUpdates(svc, { log: () => {} });
  await maestro.ensure();
  svc.publish({ sessions: list, limits: { windows: [] }, automation: { mode: 'mirror', groups: [{ id: 'g_electron1', name: 'Site', members: [], roster: [] }] } });
  const u = svc.snap.automation.groups[0].update;
  assert.equal(u.mode, 'mirror');
  assert.equal(u.live, false);
  assert.deepEqual(
    { auto: u.rule.auto, notify: u.rule.notify, everyMin: u.rule.everyMin, generalAuto: u.rule.generalAuto, notifyMode: u.rule.notifyMode },
    { auto: true, notify: false, everyMin: 30, generalAuto: true, notifyMode: 'off' },
  );
  assert.deepEqual(u.rule, groupUpdateRule(maestro.config(), 'g_electron1'));
});

// ── o retrato ─────────────────────────────────────────────────────────────────────────────────────
test('o retrato: o `update` entra em cada grupo do retrato, sem tocar nos dados do motor (que vão para o disco)', async () => {
  const w = await ownerWorld();
  await runUpdate(w);
  const g = w.svc.snap.automation.groups.find((x) => x.id === w.groupId);
  assert.equal(g.update.objective, 'Publicar o login novo');
  assert.equal(w.auto.eng.data.groups.find((x) => x.id === w.groupId).update, undefined);
  assert.equal(JSON.stringify(w.auto.eng.data).includes('Publicar o login novo'), false);
  // um retrato novo traz o mesmo cartão, em objetos novos
  const again = w.publish().automation.groups.find((x) => x.id === w.groupId);
  assert.notEqual(again, g);
  assert.equal(again.update.objective, g.update.objective);
  assert.equal(w.updates.view(w.groupId).objective, 'Publicar o login novo');
  assert.equal(w.updates.view('g_x'), null);
});

test('um grupo apagado leva o cartão dele embora no olhar seguinte', async () => {
  const w = await ownerWorld();
  await runUpdate(w);
  w.auto.eng.apply('group.delete', { id: w.groupId }, w.svc.snap, w.clock.t);
  await setConfig(w, { functions: { updates: { on: true } } });
  await w.svc.runTasks();
  assert.equal(w.updates.view(w.groupId), null);
});

test('os textos: as duas línguas têm as mesmas chaves, e o "há quanto" bate com o do Electron', () => {
  const { pt, en } = byLanguage;
  const shape = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'object' ? shape(v) : typeof v]));
  assert.deepEqual(shape(en), shape(pt));
  assert.deepEqual([pt.ago(0), pt.ago(7), pt.ago(59), pt.ago(60), pt.ago(150)], ['agora', 'há 7 min', 'há 59 min', 'há 1 h', 'há 3 h']);
  assert.equal(en.ago(7), '7 min ago');
  assert.equal(pt.status['no rumo'], 'No rumo');
  assert.equal(pt.auto(15, true), 'sozinha a cada 15 min, com aviso');
  assert.equal(pt.noticeBody('atenção', 'Publicar', 'A api espera.'), 'atenção — Publicar. A api espera.');
});
