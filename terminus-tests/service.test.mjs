// Terminus: o serviço único do mod (defaults/mods/terminus/service.js), com cópias de mentira: cada
// cópia tem os timers e as tarefas dela, num relógio virtual; fechar a cópia para tudo dela, como no
// app. Confere a eleição e a troca da anfitriã, os pedidos na ordem, um tique só, o relógio próprio,
// a digitação única (com um executor de mentira no contrato do F2), a ordem da `attention`, a tecla
// que chega a várias cópias e o `terminus.op`. Roda com: node --test terminus-tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createService, service, currentService, surfaceOf, ATTENTION_KINDS, BEAT_MS, HOST_TIMEOUT_MS, TICK_MS, FAST_MS } from '../defaults/mods/terminus/service.js';
import { decideMode, sameMode } from '../defaults/mods/terminus/mode.js';

const MOD = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'defaults', 'mods', 'terminus');

// ── O mundo de mentira: um relógio virtual, timers e tarefas por cópia ─────────────────────────────
function world() {
  const w = { now: 1_000_000, timers: [], seq: 0, active: null, errors: [], logs: [] };
  w.system = { name: 'sistema', closed: false };
  w.cx = (copy) => {
    const cx = {
      copy,
      timer: {
        every: (ms, fn) => w.timers.push({ at: w.now + ms, every: ms, fn, copy, id: ++w.seq }),
        after: (ms, fn) => w.timers.push({ at: w.now + Math.max(0, ms), fn, copy, id: ++w.seq }),
      },
      spawn: (fn) => {
        if (copy.closed) return;
        Promise.resolve()
          .then(() => {
            w.active = copy;
            return fn(w.cx(copy));
          })
          .catch((e) => w.errors.push(e));
      },
      notify: () => {
        copy.notified = (copy.notified ?? 0) + 1;
      },
      write_to_clipboard: (text) => {
        copy.clip = text;
      },
    };
    return cx;
  };
  /** Espera do mundo (não é de cópia nenhuma): o que uma chamada do app levaria. */
  w.wait = (ms) => new Promise((resolve) => w.timers.push({ at: w.now + ms, fn: resolve, copy: w.system, id: ++w.seq }));
  return w;
}

async function settle() {
  for (let i = 0; i < 12; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** Anda o relógio, disparando os timers na ordem (os de cópia fechada ou parada não disparam). */
async function advance(w, ms) {
  const end = w.now + ms;
  for (;;) {
    await settle();
    const due = w.timers.filter((t) => !t.dead && !t.copy.closed && !t.copy.frozen && t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
    if (!due) break;
    w.now = Math.max(w.now, due.at);
    if (due.every) due.at += due.every;
    else due.dead = true;
    w.active = due.copy;
    due.fn(w.cx(due.copy));
  }
  w.now = end;
  await settle();
}

/** Uma cópia do mod: entra no serviço, bate a cada BEAT_MS e recebe o que muda. */
function copyOf(w, svc, name, surface = 'panel') {
  const copy = { name, surface, closed: false, frozen: false, snaps: [], notices: [] };
  const cx = w.cx(copy);
  w.active = copy; // o init roda no escopo da cópia
  copy.member = svc.join({ surface });
  copy.member.beat(cx);
  cx.timer.every(BEAT_MS, (cx) => copy.member.beat(cx));
  cx.spawn(async () => {
    for (;;) {
      const d = await copy.member.next();
      if (!d) return;
      if (d.snap) copy.snaps.push(d.snap);
      copy.notices.push(...d.notices);
    }
  });
  copy.cx = cx;
  copy.close = () => {
    copy.member.leave();
    copy.closed = true;
  };
  return copy;
}

/** Um motor de mentira: cada tique leva `ms` e diz em que cópia rodou. */
function fakeEngine(w, { ms = 300, snap = (n) => ({ sessions: [], n }) } = {}) {
  const e = { ticks: [], running: 0, max: 0 };
  e.tick = async (now) => {
    e.ticks.push({ at: now, copy: w.active?.name });
    e.running += 1;
    e.max = Math.max(e.max, e.running);
    await w.wait(ms);
    e.running -= 1;
    return snap(e.ticks.length);
  };
  return e;
}

function deps(w, over = {}) {
  const engine = over.engine ?? fakeEngine(w);
  return {
    now: () => w.now,
    log: (line) => w.logs.push(line),
    global: over.global ?? {},
    readConfig: async () => over.config ?? null,
    decideMode,
    sameMode,
    makeEngine: () => ({ engine, io: {} }),
    ...over,
  };
}

const hosts = (w) => w.logs.filter((l) => l.startsWith('serviço: anfitriã'));

// ── A eleição ───────────────────────────────────────────────────────────────────────────────────
test('eleição: o painel é preferido; fechar a anfitriã passa a vez na hora; sumir passa em até 5 s', async () => {
  const w = world();
  const svc = createService(deps(w));
  const manager = copyOf(w, svc, 'gerenciador', 'manager');
  await advance(w, 100);
  assert.equal(svc.host.surface, 'manager', 'a única cópia é a anfitriã');

  const panel = copyOf(w, svc, 'painel', 'panel');
  await advance(w, 2 * BEAT_MS);
  assert.equal(svc.host.id, panel.member.id, 'o painel toma a vez num momento parado');
  assert.ok(manager.member.isHost === false && panel.member.isHost === true);

  // fechar a anfitriã: o gerenciador assume na hora (sem esperar os 5 s)
  panel.close();
  assert.equal(svc.host.id, manager.member.id);

  // um painel novo, que depois para de bater sem fechar (um código salvo solta as tarefas dele)
  const again = copyOf(w, svc, 'painel 2', 'panel');
  await advance(w, 2 * BEAT_MS);
  assert.equal(svc.host.id, again.member.id);
  again.frozen = true;
  await advance(w, HOST_TIMEOUT_MS - BEAT_MS - 1);
  assert.equal(svc.host.id, again.member.id, 'antes dos 5 s, ela continua');
  await advance(w, 2 * BEAT_MS);
  assert.equal(svc.host.id, manager.member.id, 'depois dos 5 s, outra assume');

  // se ela voltar a bater, volta à conta (e, preferida, à vez)
  again.frozen = false;
  await advance(w, 2 * BEAT_MS);
  assert.equal(svc.host.id, again.member.id);

  // nunca duas ao mesmo tempo: cada troca é uma linha no log
  assert.deepEqual(
    hosts(w).map((l) => l.replace(/ —.*/, '')),
    ['serviço: anfitriã #1 (manager)', 'serviço: anfitriã #2 (panel)', 'serviço: anfitriã #1 (manager)', 'serviço: anfitriã #3 (panel)', 'serviço: anfitriã #1 (manager)', 'serviço: anfitriã #3 (panel)'],
  );
  assert.deepEqual(w.errors, []);
});

test('eleição: a troca por preferência espera o trabalho no meio terminar', async () => {
  const w = world();
  const svc = createService(deps(w));
  let release;
  svc.handle('longo', () => new Promise((resolve) => (release = resolve)));
  const manager = copyOf(w, svc, 'gerenciador', 'manager');
  await advance(w, 100);
  const pending = manager.member.request('longo', null);
  await advance(w, 100);
  copyOf(w, svc, 'painel', 'panel');
  await advance(w, 3 * BEAT_MS);
  assert.equal(svc.host.surface, 'manager', 'com um pedido no meio, a anfitriã não troca');
  release('feito');
  assert.equal(await pending, 'feito');
  await advance(w, 2 * BEAT_MS);
  assert.equal(svc.host.surface, 'panel');
});

test('surfaceOf: panel por padrão, manager, e o notch do ramo notch ({ notch: true })', () => {
  assert.equal(surfaceOf(undefined), 'panel');
  assert.equal(surfaceOf({ bare: true }), 'panel');
  assert.equal(surfaceOf({ surface: 'manager', tab: 'groups' }), 'manager');
  assert.equal(surfaceOf({ surface: 'notch' }), 'notch');
  assert.equal(surfaceOf({ notch: true }), 'notch');
  assert.equal(surfaceOf({ surface: 'outra' }), 'panel');
});

test('service(): um serviço só no globalThis, para todas as cópias e avaliações', () => {
  const g = {};
  let made = 0;
  const build = () => {
    made += 1;
    return createService({ now: () => 0, global: g });
  };
  const a = service(build, g);
  const b = service(build, g);
  assert.equal(a, b);
  assert.equal(made, 1);
  assert.equal(g.__terminusService, a);
  assert.equal(currentService(g), a);
  assert.equal(currentService({}), null);
});

// ── A prova4: o módulo reavaliado (a revisão da pasta subiu) não pode dar um segundo serviço ──────
/** Uma cópia como o store.js a liga: pelo `globalThis` `g`, com a avaliação do código dela, seguindo o serviço refeito. */
function linkCopy(w, g, evaluation, name, surface, over = {}) {
  const copy = { name, surface, closed: false, frozen: false, snaps: [], notices: [] };
  const cx = w.cx(copy);
  const build = () => createService({ ...deps(w, over), global: g, evaluation });
  const link = { svc: null, member: null };
  const attach = () => {
    const svc = service(build, g);
    if (svc === link.svc) return;
    const before = link.member;
    link.svc = svc;
    link.member = svc.join({ surface, evaluation, build });
    before?.leave();
  };
  w.active = copy;
  attach();
  link.member.beat(cx);
  cx.timer.every(BEAT_MS, (cx) => {
    attach();
    link.member.beat(cx);
  });
  cx.spawn(async () => {
    for (;;) {
      const member = link.member;
      const d = await member.next();
      if (!d) {
        if (link.member !== member) continue;
        return;
      }
      if (d.snap) copy.snaps.push(d.snap);
      copy.notices.push(...d.notices);
    }
  });
  Object.assign(copy, { cx, link });
  copy.close = () => {
    link.member.leave();
    copy.closed = true;
  };
  return copy;
}

test('prova4: o painel e o gerenciador de avaliações diferentes do código usam UM serviço, com uma anfitriã', async () => {
  const w = world();
  const g = {};
  const engine = fakeEngine(w, { ms: 50 });
  const panel = linkCopy(w, g, { id: 1 }, 'painel', 'panel', { engine });
  await advance(w, 10_000);
  // a revisão subiu (o runtime gravou o gpui-kit.d.ts em view/): o gerenciador vem de outra avaliação
  const manager = linkCopy(w, g, { id: 2 }, 'gerenciador', 'manager', { engine });
  await advance(w, 10_000);
  assert.equal(manager.link.svc, panel.link.svc, 'o mesmo serviço');
  assert.equal(g.__terminusService, panel.link.svc);
  assert.deepEqual(hosts(w), ['serviço: anfitriã #1 (panel)'], 'uma anfitriã só, o tempo todo');
  assert.ok(w.logs.some((l) => l.includes('entrou a cópia #2 (manager, código 2; o serviço é do código 1)')));
  assert.equal(engine.max, 1);
  assert.ok(engine.ticks.length >= 10 && engine.ticks.length <= 11, `um tique a cada 2 s (foram ${engine.ticks.length} em 20 s)`);
  assert.ok(engine.ticks.every((t) => t.copy === 'painel'));
  assert.ok(manager.snaps.length >= 4, 'o gerenciador recebe os retratos do mesmo motor');
  assert.ok(!w.logs.some((l) => l.includes('refeito')));
});

test('prova4: a primeira cópia fecha (o código é o mesmo) — o serviço fica, e a outra vira a anfitriã', async () => {
  const w = world();
  const g = {};
  const panel = linkCopy(w, g, { id: 1 }, 'painel', 'panel');
  await advance(w, 2000);
  const manager = linkCopy(w, g, { id: 2 }, 'gerenciador', 'manager');
  await advance(w, 2000);
  const svc = panel.link.svc;
  panel.close();
  await advance(w, 3 * HOST_TIMEOUT_MS);
  assert.equal(manager.link.svc, svc, 'nada se refez');
  assert.equal(svc.host.surface, 'manager');
  assert.ok(!w.logs.some((l) => l.includes('refeito')));
});

test('código salvo: as cópias de antes param juntas — o serviço se refaz com o código novo e as cópias passam para ele', async () => {
  const w = world();
  const g = {};
  const engine = fakeEngine(w, { ms: 50 });
  const setup = (svc) => svc.handle('eco', (p, ctx) => ({ p, code: svc.evaluation.id, copy: ctx.cx.copy.name }));
  const panel = linkCopy(w, g, { id: 1 }, 'painel', 'panel', { engine, setup });
  const manager = linkCopy(w, g, { id: 2 }, 'gerenciador', 'manager', { engine, setup });
  await advance(w, 3000);
  const old = panel.link.svc;
  // salvar: o app recarrega as duas cópias no lugar (as tarefas de antes param; sem close)
  panel.frozen = true;
  manager.frozen = true;
  const panel2 = linkCopy(w, g, { id: 3 }, 'painel novo', 'panel', { engine, setup });
  const manager2 = linkCopy(w, g, { id: 3 }, 'gerenciador novo', 'manager', { engine, setup });
  assert.equal(panel2.link.svc, old, 'no primeiro instante, ainda o serviço de antes');
  // um pedido feito nesse meio-tempo não se perde: segue no serviço refeito
  const asked = manager2.link.member.request('eco', 7);
  await advance(w, HOST_TIMEOUT_MS + 2 * BEAT_MS);
  const fresh = g.__terminusService;
  assert.notEqual(fresh, old);
  assert.equal(old.retired, true);
  assert.equal(fresh.evaluation.id, 3);
  assert.equal(panel2.link.svc, fresh);
  assert.equal(manager2.link.svc, fresh);
  assert.ok(w.logs.some((l) => l.includes('refeito com o código 3')));
  // roda no serviço refeito, na anfitriã dele (a primeira cópia nova que passou para ele)
  const got = await asked;
  assert.equal(got.p, 7);
  assert.equal(got.code, 3);
  assert.ok(['painel novo', 'gerenciador novo'].includes(got.copy), got.copy);
  // o serviço novo trabalha: uma anfitriã (o painel novo), os retratos chegando
  const before = panel2.snaps.length;
  await advance(w, 5000);
  assert.equal(fresh.host.surface, 'panel');
  assert.ok(panel2.snaps.length > before);
  assert.ok(manager2.snaps.length > 0);
  // o de antes não faz mais nada, e o que chega nele vai ao novo
  assert.deepEqual(await (async () => {
    const r = old.request('eco', 8);
    await advance(w, BEAT_MS);
    return r;
  })(), { p: 8, code: 3, copy: 'painel novo' });
});

test('relógio próprio: o esboço do shell (que só lança "use cx.timer") é trocado pelo nosso', async () => {
  const w = world();
  const stub = (name) => () => {
    throw new TypeError(`\`${name}\` is not available in the shell: use cx.timer.after(ms, callback)`);
  };
  const g = { setTimeout: stub('setTimeout'), clearTimeout: stub('clearTimeout') };
  const svc = createService(deps(w, { global: g }));
  assert.equal(g.setTimeout.__terminusClock, true);
  assert.ok(!w.logs.some((l) => l.includes('fica o dele')));
  const fired = [];
  g.setTimeout(() => fired.push('ok'), 100);
  g.clearTimeout(undefined);
  copyOf(w, svc, 'painel', 'panel');
  await advance(w, 2000);
  assert.deepEqual(fired, ['ok']);
});

// ── Os pedidos ──────────────────────────────────────────────────────────────────────────────────
test('pedidos: na ordem em que chegam, um por vez, sempre na anfitriã', async () => {
  const w = world();
  const svc = createService(deps(w));
  const ran = [];
  let running = 0;
  let max = 0;
  const op = (ms) => async (p, ctx) => {
    running += 1;
    max = Math.max(max, running);
    ran.push({ n: p.n, copy: ctx.cx.copy.name, from: ctx.from });
    await ctx.sleep(ms);
    running -= 1;
    return p.n * 10;
  };
  svc.handle('lento', op(400));
  svc.handle('rapido', op(10));
  const panel = copyOf(w, svc, 'painel', 'panel');
  const manager = copyOf(w, svc, 'gerenciador', 'manager');
  await advance(w, 100);

  // quem pede é o gerenciador (não é a anfitriã), sem cx
  const results = [manager.member.request('lento', { n: 1 }), manager.member.request('rapido', { n: 2 }), svc.request('lento', { n: 3 }), manager.member.request('rapido', { n: 4 })];
  await advance(w, 3000);
  assert.deepEqual(await Promise.all(results), [10, 20, 30, 40]);
  assert.deepEqual(ran.map((r) => r.n), [1, 2, 3, 4]);
  assert.ok(ran.every((r) => r.copy === 'painel'), 'rodam todos na anfitriã');
  assert.equal(ran[0].from, manager.member.id);
  assert.equal(ran[2].from, null);
  assert.equal(max, 1, 'um por vez');

  const unknown = assert.rejects(svc.request('nao-existe', {}), /pedido desconhecido: nao-existe/);
  await advance(w, BEAT_MS);
  await unknown;
  assert.deepEqual(w.errors, []);
  void panel;
});

test('pedidos: o da anfitriã, com o cx dela, começa na hora (sem esperar a batida)', async () => {
  const w = world();
  const svc = createService(deps(w));
  const at = [];
  svc.handle('marca', () => at.push(w.now));
  const panel = copyOf(w, svc, 'painel', 'panel');
  await advance(w, 300);
  const t0 = w.now;
  const r = panel.member.request('marca', null, panel.cx);
  await settle();
  await r;
  assert.deepEqual(at, [t0], 'rodou sem o relógio andar');
});

test('pedidos: a anfitriã que fecha no meio — o pedido falha, e o resto da fila roda na nova', async () => {
  const w = world();
  const svc = createService(deps(w));
  svc.handle('trava', () => new Promise(() => {})); // a chamada que o fechamento da cópia cancelou
  svc.handle('ok', (p, ctx) => ({ p, copy: ctx.cx.copy.name }));
  const panel = copyOf(w, svc, 'painel', 'panel');
  const manager = copyOf(w, svc, 'gerenciador', 'manager');
  await advance(w, 100);
  const stuck = assert.rejects(manager.member.request('trava', null), /fechou/);
  const after = manager.member.request('ok', 7);
  await advance(w, BEAT_MS);
  panel.close();
  await advance(w, 2 * BEAT_MS);
  await stuck;
  assert.deepEqual(await after, { p: 7, copy: 'gerenciador' });
});

// ── O tique ─────────────────────────────────────────────────────────────────────────────────────
test('um tique só: a cada 2 s, nunca dois ao mesmo tempo, na anfitriã, e o retrato chega a todas', async () => {
  const w = world();
  const engine = fakeEngine(w, { ms: 300 });
  const svc = createService(deps(w, { engine }));
  const copies = [copyOf(w, svc, 'painel', 'panel'), copyOf(w, svc, 'gerenciador', 'manager'), copyOf(w, svc, 'painel 2', 'panel')];
  await advance(w, 10_000);
  assert.ok(engine.ticks.length >= 5 && engine.ticks.length <= 6, `5 ou 6 tiques em 10 s (foram ${engine.ticks.length})`);
  assert.equal(engine.max, 1);
  assert.ok(engine.ticks.every((t) => t.copy === 'painel'));
  for (let i = 1; i < engine.ticks.length; i++) assert.ok(engine.ticks[i].at - engine.ticks[i - 1].at >= TICK_MS);
  const last = engine.ticks.length - (engine.running ? 1 : 0);
  for (const c of copies) assert.equal(c.snaps.at(-1)?.n, last, `${c.name} recebeu o último retrato`);
  // a cópia que chega depois recebe o retrato que já existe
  const late = copyOf(w, svc, 'tarde', 'manager');
  await settle();
  assert.equal(late.snaps.length, 1);
});

test('um tique só: o que demora mais que 2 s não deixa outro começar por cima', async () => {
  const w = world();
  const engine = fakeEngine(w, { ms: 4500 });
  const svc = createService(deps(w, { engine }));
  copyOf(w, svc, 'painel', 'panel');
  copyOf(w, svc, 'gerenciador', 'manager');
  await advance(w, 12_000);
  assert.equal(engine.max, 1);
  assert.ok(engine.ticks.length >= 2 && engine.ticks.length <= 3);
});

test('o tique já (tickNow) não espera os 2 s; os avisos de "terminou" saem uma vez só', async () => {
  // fora de um trabalho, a anfitriã atende na batida seguinte; no meio de uma resposta, já (ela se serve a cada FAST_MS)
  const w = world();
  const engine = fakeEngine(w, { ms: 10 });
  const announced = [];
  const svc = createService(deps(w, { engine, noticesBetween: (prev, snap) => (prev ? [{ kind: 'done', n: snap.n }] : []), announce: (list) => announced.push(...list) }));
  copyOf(w, svc, 'painel', 'panel');
  copyOf(w, svc, 'painel 2', 'panel');
  await advance(w, 500);
  const before = engine.ticks.length;
  svc.tickNow();
  await advance(w, BEAT_MS);
  assert.equal(engine.ticks.length, before + 1);
  assert.ok(engine.ticks.at(-1).at - engine.ticks.at(-2).at < TICK_MS);
  assert.deepEqual(announced.map((a) => a.n), [2], 'um aviso, não um por cópia');
});

// ── O relógio ───────────────────────────────────────────────────────────────────────────────────
test('relógio próprio: setTimeout/clearTimeout em globalThis, servidos pela anfitriã', async () => {
  const w = world();
  const g = {};
  const svc = createService(deps(w, { global: g }));
  assert.equal(typeof g.setTimeout, 'function');
  assert.equal(typeof g.clearTimeout, 'function');
  const fired = [];
  // sem anfitriã, nada dispara
  const t0 = w.now;
  g.setTimeout((x) => fired.push({ x, at: w.now - t0, copy: w.active?.name }), 3000, 'a');
  const cancelled = g.setTimeout(() => fired.push({ x: 'cancelado' }), 3000);
  g.clearTimeout(cancelled);
  g.clearTimeout(undefined); // o automation-engine limpa um timer que pode nem existir
  await advance(w, 3500);
  assert.deepEqual(fired, []);
  // com uma cópia, dispara (atrasado, mas uma vez só, na anfitriã)
  copyOf(w, svc, 'painel', 'panel');
  await advance(w, 100);
  assert.deepEqual(fired.map((f) => [f.x, f.copy]), [['a', 'painel']]);

  // preciso: um timer de 1,7 s dispara em 1,7 s (não na batida seguinte)
  fired.length = 0;
  await advance(w, 400);
  const t1 = w.now;
  g.setTimeout(() => fired.push(w.now - t1), 1700);
  await advance(w, 3000);
  assert.equal(fired.length, 1);
  assert.ok(fired[0] >= 1700 && fired[0] <= 1700 + FAST_MS, `disparou em ${fired[0]} ms`);

  // svc.sleep anda no mesmo relógio: preciso no trabalho da anfitriã (um pedido, a digitação, um tique)…
  svc.handle('dorme', async (_p, ctx) => {
    const t = w.now;
    await ctx.sleep(250);
    return w.now - t;
  });
  const slept = svc.request('dorme');
  await advance(w, 2000);
  const ms = await slept;
  assert.ok(ms >= 250 && ms <= 250 + FAST_MS, `dormiu ${ms} ms`);
  // …e, marcado fora dele, visto na batida seguinte
  const t2 = w.now;
  let woke = null;
  svc.sleep(250).then(() => (woke = w.now - t2));
  await advance(w, 2000);
  assert.ok(woke >= 250 && woke <= BEAT_MS + FAST_MS, `acordou em ${woke} ms`);
});

test('relógio próprio: troca o de um serviço anterior, nunca o que o app já tenha', () => {
  const w = world();
  const native = () => 'nativo';
  const g = { setTimeout: native };
  createService(deps(w, { global: g }));
  assert.equal(g.setTimeout, native);
  assert.ok(w.logs.some((l) => l.includes('fica o dele')));

  const g2 = {};
  createService(deps(w, { global: g2 }));
  const first = g2.setTimeout;
  createService(deps(w, { global: g2 }));
  assert.notEqual(g2.setTimeout, first, 'o código salvo de novo instala o relógio dele');
});

// ── A digitação única ───────────────────────────────────────────────────────────────────────────
/** Um executor de mentira no contrato do F2: createExecutor({ lane, term, typed }). */
function fakeExecutor({ lane, term, typed }) {
  return {
    run: (session, action) =>
      lane(async () => {
        typed.note(session.id, action.text);
        return term.type(session.id, action.text);
      }),
  };
}

test('a digitação é uma só: a resposta do cartão e o executor nunca se intercalam, e rodam na anfitriã', async () => {
  const w = world();
  const typedLog = [];
  const typed = { note: (id, text) => typedLog.push([id, text]), keys: () => new Set() };
  const spans = [];
  let svcRef;
  const term = {
    type: async (who, text) => {
      const start = w.now;
      spans.push({ who, text, start, copy: w.active?.name });
      for (const _ of text) await svcRef.sleep(20); // tecla a tecla
      spans.at(-1).end = w.now;
      return { ok: true };
    },
  };
  const svc = (svcRef = createService(deps(w, { typed, makeExecutor: ({ svc }) => fakeExecutor({ lane: svc.lane, term, typed: svc.typed }) })));
  // a resposta do cartão: um pedido que digita pela mesma fila
  svc.handle('answer', ({ sessionId, answer }) => svc.lane(() => term.type(sessionId, answer)));
  const panel = copyOf(w, svc, 'painel', 'panel');
  const manager = copyOf(w, svc, 'gerenciador', 'manager');
  await advance(w, 100);
  assert.ok(svc.executor, 'o executor nasce com o motor');
  const all = [
    manager.member.request('answer', { sessionId: 's1', answer: 'abc' }),
    svc.executor.run({ id: 's2' }, { kind: 'text', text: 'olá mundo' }),
    panel.member.request('answer', { sessionId: 's3', answer: 'xy' }, panel.cx),
    svc.executor.run({ id: 's1' }, { kind: 'text', text: 'oi' }),
  ];
  assert.equal(svc.lane.busy, true);
  await advance(w, 5000);
  await Promise.all(all);
  assert.equal(spans.length, 4);
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].start >= sorted[i - 1].end, `${sorted[i].text} começou antes de ${sorted[i - 1].text} acabar`);
  assert.ok(spans.every((s) => s.copy === 'painel'), 'tudo digitado pela anfitriã');
  assert.deepEqual(typedLog, [['s2', 'olá mundo'], ['s1', 'oi']], 'o executor anota no `typed` do serviço');
  assert.equal(svc.lane.busy, false);
});

test('a digitação: um erro não trava a fila', async () => {
  const w = world();
  const svc = createService(deps(w));
  copyOf(w, svc, 'painel', 'panel');
  await advance(w, 100);
  const bad = assert.rejects(
    svc.lane(async () => {
      throw new Error('não consegui digitar');
    }),
    /não consegui digitar/,
  );
  const good = svc.lane(async ({ sleep }) => {
    await sleep(10);
    return 'ok';
  });
  await advance(w, 500);
  await bad;
  assert.equal(await good, 'ok');
});

// ── A fila do que pede você ─────────────────────────────────────────────────────────────────────
test('attention: pergunta, gatilho a confirmar, pedido do líder, "levar ao líder", aviso — e só avisa quando muda', async () => {
  assert.deepEqual(ATTENTION_KINDS, ['question', 'trigger', 'leader', 'to-leader', 'notice']);
  const w = world();
  const snap = { sessions: [{ id: 'b', name: 'B', pending: { key: 'kb' } }, { id: 'x', name: 'X' }, { id: 'a', name: 'A', pending: { key: 'ka' }, where: { canAnswer: false } }] };
  const engine = fakeEngine(w, { ms: 10, snap: () => snap });
  const svc = createService(deps(w, { engine }));
  const seen = [];
  svc.on('attention', (list) => seen.push(list.map((x) => `${x.kind}:${x.id}`)));
  // as partes chegam antes do primeiro retrato, numa ordem qualquer
  svc.attend('notices', [{ kind: 'notice', id: 'n1' }]);
  svc.attend('leader', [{ kind: 'to-leader', id: 'tl1' }, { kind: 'leader', id: 'l1' }]);
  svc.attend('triggers', [{ kind: 'trigger', id: 't2' }, { kind: 'trigger', id: 't1' }, { kind: 'estranho', id: 'z' }]);
  const panel = copyOf(w, svc, 'painel', 'panel');
  await advance(w, 300);
  assert.deepEqual(
    svc.attention.map((x) => `${x.kind}:${x.id}`),
    ['question:b', 'question:a', 'trigger:t2', 'trigger:t1', 'leader:l1', 'to-leader:tl1', 'notice:n1', 'estranho:z'],
  );
  const q = svc.attention[1];
  assert.equal(q.sessionId, 'a');
  assert.equal(q.canAnswer, false);
  assert.equal(q.source, 'questions');
  assert.ok(Number.isFinite(q.at));
  // os tiques seguintes, com as mesmas perguntas, não avisam de novo
  const n = seen.length;
  await advance(w, 5000);
  assert.equal(seen.length, n);
  // a cópia recebe a fila junto com o resto
  assert.ok(panel.snaps.length >= 1);
  // uma pergunta respondida sai; o aviso vai embora quando a parte diz a lista sem ele
  snap.sessions[0].pending = null;
  svc.attend('notices', []);
  await advance(w, 2500);
  assert.deepEqual(svc.attention.map((x) => x.id), ['a', 't2', 't1', 'l1', 'tl1', 'z']);
});

// ── As teclas ───────────────────────────────────────────────────────────────────────────────────
test('a mesma tecla chega a várias cópias e vale uma vez; apertada de novo, vale de novo', async () => {
  const w = world();
  const svc = createService(deps(w));
  const opened = [];
  const svc2 = createService(deps(w, { openManager: (tab) => opened.push(tab) }));
  const a = copyOf(w, svc, 'painel', 'panel');
  const b = copyOf(w, svc, 'gerenciador', 'manager');
  assert.equal(a.member.command('answer-1'), true, 'a primeira cópia atende');
  assert.equal(b.member.command('answer-1'), false, 'a mesma tecla, na outra cópia: não');
  assert.equal(b.member.command('answer-1'), true, 'a segunda tecla, chegando primeiro na outra cópia');
  assert.equal(a.member.command('answer-1'), false);
  await advance(w, 2000);
  assert.equal(a.member.command('answer-1'), true, 'passado o instante, é outra tecla');
  assert.equal(b.member.command('answer-2'), true);

  // os comandos do serviço: atendidos lá, uma vez, e a cópia não faz nada
  const c = copyOf(w, svc2, 'painel', 'panel');
  const d = copyOf(w, svc2, 'gerenciador', 'manager');
  assert.equal(c.member.command('manager-triggers'), false);
  assert.equal(d.member.command('manager-triggers'), false);
  assert.equal(c.member.command('manager'), false);
  assert.deepEqual(opened, ['triggers', null]);
});

test('onCommand: um comando de uma parte (ex.: o notch) atendido uma vez, com o resto da linha', () => {
  const w = world();
  const svc = createService(deps(w));
  const got = [];
  svc.onCommand('notch', (rest, { from }) => got.push([rest, from]));
  const a = copyOf(w, svc, 'painel', 'panel');
  const b = copyOf(w, svc, 'notch', 'notch');
  assert.equal(a.member.command('notch-layout-side'), false);
  assert.equal(b.member.command('notch-layout-side'), false);
  assert.equal(b.member.command('notch'), false);
  assert.deepEqual(got, [['layout-side', a.member.id], ['', b.member.id]]);
});

test('terminus.op: só com test: true e dataDir próprio; o JSON vai dentro do nome do comando', async () => {
  const w = world();
  const ran = [];
  const files = { 'C:/prova/op.json': JSON.stringify({ grande: 'x'.repeat(40_000) }) };
  const build = (config) => {
    const svc = createService(deps(w, { config, readText: async (p) => files[p] ?? null }));
    svc.handle('eco', (p, ctx) => {
      ran.push({ p, copy: ctx.cx.copy.name });
      return { ok: true, n: p?.n ?? null };
    });
    return svc;
  };

  // sem o config de teste: recusado, nada roda
  const off = build({ test: true }); // test sem dataDir próprio não vale (mode.js)
  const p1 = copyOf(w, off, 'painel', 'panel');
  await advance(w, 300);
  p1.member.command('op {"op":"eco","payload":{"n":1}}');
  await advance(w, 2000);
  assert.deepEqual(ran, []);
  assert.ok(w.logs.some((l) => l.startsWith('terminus.op: só vale com')));
  p1.close();

  // com o config de teste: roda uma vez, na anfitriã, mesmo chegando a duas cópias
  const on = build({ dataDir: 'C:/prova/dados', test: true });
  const a = copyOf(w, on, 'painel', 'panel');
  const b = copyOf(w, on, 'gerenciador', 'manager');
  await advance(w, 300);
  assert.equal(on.mode.test, true);
  const cmd = 'op {"op":"eco","payload":{"n":2}}';
  b.member.command(cmd);
  a.member.command(cmd);
  // os campos soltos também valem de payload
  a.member.command('op {"op":"eco","n":3}');
  // o que passa de ~32 KB vai por arquivo
  a.member.command('op {"op":"eco","payloadFile":"C:/prova/op.json"}');
  a.member.command('op {nada}');
  a.member.command('op {"payload":{}}');
  await advance(w, 2000);
  assert.deepEqual(ran.map((r) => r.p?.n ?? (r.p?.grande ? 'arquivo' : '?')), [2, 3, 'arquivo']);
  assert.ok(ran.every((r) => r.copy === 'painel'));
  assert.ok(w.logs.includes('terminus.op eco: {"ok":true,"n":2}'));
  assert.ok(w.logs.some((l) => l.includes('o JSON não se lê')));
  assert.ok(w.logs.some((l) => l.includes('falta o "op"')));

  // o ping diz a anfitriã e quantas cópias (a prova do "uma anfitriã só")
  a.member.command('op {"op":"ping"}');
  await advance(w, 1000);
  const ping = w.logs.find((l) => l.startsWith('terminus.op ping:'));
  assert.match(ping, /"host":\{"id":\d+,"surface":"panel"\},"members":2/);
});

// ── A entrega às cópias e os avisos ─────────────────────────────────────────────────────────────
test('tell: o aviso vai à cópia que pediu, ou a todas; a cópia que sai recebe null e para', async () => {
  const w = world();
  const svc = createService(deps(w));
  const a = copyOf(w, svc, 'painel', 'panel');
  const b = copyOf(w, svc, 'gerenciador', 'manager');
  svc.tell({ kind: 'draft', sessionId: 's1' }, b.member.id);
  await settle();
  assert.deepEqual(a.notices, []);
  assert.deepEqual(b.notices, [{ kind: 'draft', sessionId: 's1' }]);
  svc.tell({ kind: 'answer', error: 'x' });
  await settle();
  assert.equal(a.notices.length, 1);
  assert.equal(b.notices.length, 2);
  b.close();
  assert.equal(await b.member.next(), null);
});

test('o modo: o config.json lido na anfitriã; dataDir próprio monta o motor nas pastas da prova', async () => {
  const w = world();
  const made = [];
  const svc = createService(
    deps(w, {
      config: { dataDir: 'C:/prova/dados', test: true },
      makeEngine: (mode) => {
        made.push(mode?.dirs);
        return { engine: fakeEngine(w, { ms: 10 }), io: {} };
      },
    }),
  );
  const modes = [];
  svc.on('mode', (m) => modes.push(m.row));
  copyOf(w, svc, 'painel', 'panel');
  await advance(w, 3000);
  assert.deepEqual(made, ['own'], 'o motor nasce uma vez, nas pastas próprias');
  assert.deepEqual(modes, ['own-dir']);
  assert.equal(svc.mode.dataDir, 'C:/prova/dados');
});

// ── O registro das partes e das telas ───────────────────────────────────────────────────────────
test('o registro: units.js e screens.js apontam para arquivos que existem, um por parte e por tela', () => {
  const units = fs.readFileSync(path.join(MOD, 'units.js'), 'utf8');
  const unitFiles = [...units.matchAll(/from '\.\/units\/([\w-]+)\.js'/g)].map((m) => m[1]);
  assert.deepEqual(unitFiles, ['automation', 'decor', 'relay', 'members', 'personas', 'roles', 'leader', 'reopen', 'maestro', 'notices', 'attachments', 'machine', 'maestro-auto', 'updates', 'agents', 'doctor', 'usage', 'ledger', 'look', 'takeover']);
  for (const f of unitFiles) assert.ok(fs.existsSync(path.join(MOD, 'units', `${f}.js`)), f);

  const screens = fs.readFileSync(path.join(MOD, 'screens.js'), 'utf8');
  const viewFiles = [...screens.matchAll(/from '\.\/view\/([\w-]+)\.js'/g)].map((m) => m[1]);
  assert.equal(new Set(viewFiles).size, viewFiles.length);
  for (const f of viewFiles) assert.ok(fs.existsSync(path.join(MOD, 'view', `${f}.js`)), f);
  const tabs = [...screens.matchAll(/\{ id: '([\w-]+)', pkg: '(\w+)', view: \w+Screen \}/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['groups', 'triggers', 'models', 'maestro', 'machine', 'setup', 'settings']);

  // cada aba tem o título nas duas línguas
  const texts = fs.readFileSync(path.join(MOD, 'texts', 'manager.js'), 'utf8');
  for (const id of tabs) assert.equal(texts.match(new RegExp(`\\b${id}: "`, 'g'))?.length, 2, id);
});
