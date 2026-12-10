// Terminus: o serviço único do mod (seção 3.5 do desenho das fases 3, 4 e 6).
//
// O painel, o gerenciador (uma janela) e, na fase 5, o notch são CÓPIAS do mod `terminus`. O serviço
// é um só para todas, guardado no `globalThis` da janela (ver "O ponto único", abaixo: o escopo de
// módulo nem sempre é um só, porque o app reavalia o módulo quando a revisão da pasta sobe). Aqui
// mora, uma vez por janela do app:
//
// - a anfitriã: cada cópia bate a cada 1 s (`member.beat(cx)`) e a eleita faz o trabalho com o `cx`
//   DELA, porque fechar uma cópia cancela as chamadas dela. Painel ou notch antes da janela; a que
//   fecha (`leave`) ou some por 5 s dá lugar a outra; a troca por preferência só num momento parado;
// - o tique do motor (engine.js): um só, a cada 2 s, e o retrato entregue a todas as cópias;
// - os pedidos: `svc.request(op, payload)` entra numa fila e roda na anfitriã, um por vez, na ordem;
// - a digitação única: `svc.lane(fn)` (o contrato do executor.js do F2) — a resposta do cartão, o
//   executor, o correio e os gatilhos passam pela mesma fila, um por vez, sempre na anfitriã;
// - o relógio próprio: setTimeout/clearTimeout em globalThis (o shell só tem esboços que lançam
//   "use cx.timer"; o lib/automation-engine.js grava em 3 s com eles), servidos pela anfitriã;
// - `svc.attention`: o que pede você, na ordem do Electron;
// - os comandos (`terminus.<cmd>`): chegam a todas as cópias à vista (sonda X0-6) e valem uma vez;
//   o de teste, `terminus.op {json}`, só com `test: true` (e `dataDir` próprio) no config.json.
//
// Sem `herdr` aqui: quem liga o serviço ao app é o store.js (as `deps`); os testes ligam cópias de
// mentira (terminus-tests/service.test.mjs). As partes (units.js) recebem o `svc` no `start`.
//
//   deps: {
//     now(), log(line), global (onde instalar o relógio e o lugar do serviço; no app, globalThis),
//     evaluation (a avaliação do código que monta o serviço: evaluationOf()),
//     readConfig() → Promise<config | null> (erro: o config.json não se lê; fica o anterior),
//     readText(path) → Promise<string | null> (o `payloadFile` do terminus.op),
//     decideMode({ config, electronOpen }), sameMode(a, b)  (mode.js, F2),
//     makeEngine(mode) → { engine, io }  (engine.tick(now) → Promise<retrato>),
//     makeExecutor({ svc, io }) → executor | null,
//     noticesBetween(prev, snap) → avisos, announce(avisos)  (os de "terminou"/"espera você"),
//     openManager(tab), typed, setup(svc), units: [{ name, start(svc) }],
//   }

/** Cada cópia bate a cada tanto. */
export const BEAT_MS = 1000;
/** A anfitriã que não bate há tanto tempo some: outra assume. */
export const HOST_TIMEOUT_MS = 5000;
/** O tique do motor (o mesmo das fases 1 e 2). */
export const TICK_MS = 2000;
/** Enquanto há trabalho (digitando, um pedido, um tique), a anfitriã se serve a cada tanto. */
export const FAST_MS = 25;
/** Um tique que não volta (a cópia que o rodava fechou) não segura os outros para sempre. */
const TICK_STUCK_MS = 30_000;
/** O mesmo para um pedido, uma digitação ou uma tarefa periódica. */
const STUCK_MS = 120_000;
/** O config.json é relido a cada tanto. */
const CONFIG_EVERY_MS = 10_000;
/** A mesma tecla que chega a várias cópias dentro disto é uma tecla só. */
const COMMAND_SAME_MS = 1500;
/** A cópia que não bate há tanto tempo saiu sem avisar (um código salvo solta as tarefas dela). */
const MEMBER_GONE_MS = 30_000;

/** Quem é preferida para anfitriã: menor primeiro (o painel e o notch antes de uma janela). */
export const SURFACE_RANK = { panel: 0, notch: 0, manager: 1 };

/**
 * A fila do que pede você, na ordem do Electron (3.5 e 3.9): pergunta, gatilho a confirmar, pedido
 * do líder, "levar ao líder", aviso. Um tipo desconhecido vai depois de todos.
 */
export const ATTENTION_KINDS = ['question', 'trigger', 'leader', 'to-leader', 'notice'];

/** O que uma cópia mostra, pelas props dela. O ramo notch abre a cópia com `{ notch: true }`. */
export function surfaceOf(p) {
  const s = p?.surface;
  if (s === 'panel' || s === 'manager' || s === 'notch') return s;
  return p?.notch === true ? 'notch' : 'panel';
}

// ── O ponto único: onde mora o serviço ───────────────────────────────────────────────────────────
// No `globalThis`, não no escopo deste módulo. O escopo de módulo só é um para as cópias carregadas
// na MESMA revisão do código (a X0-4 viu isso com um mod do usuário). Já a revisão de um mod sobe com
// qualquer evento na pasta dele: na prova4, a primeira carga gravou o `gpui-kit.d.ts` em `view/`, o
// Windows avisou "pasta modificada", e o gerenciador, aberto depois, reavaliou o módulo e montou um
// segundo serviço. O `globalThis` é um por janela do app (um contexto QuickJS só, o do ShellRuntime
// dela; o notch usa o da janela principal): todas as avaliações do mod o veem.
//
// Quando o código do mod é salvo, o app recarrega cada cópia no lugar (sem chamar o close): as cópias
// antigas param de bater juntas, e as novas, de uma avaliação mais nova, entram no serviço de antes.
// O serviço percebe isso (`checkCode`) e se refaz com o código novo; as cópias passam para ele na
// batida seguinte. Cópias de outra janela do app teriam outro `globalThis`: só aí entraria o Rust (o
// `lease`/`post`/`next` previsto no R1).
const SLOT = '__terminusService';
const EVALUATIONS = '__terminusEvaluations';

/** O serviço da janela: o mesmo para todas as cópias e avaliações do mod. `build()` faz um quando não há. */
export function service(build, g = globalThis) {
  const cur = g[SLOT];
  if (cur && !cur.retired) return cur;
  const fresh = build();
  g[SLOT] = fresh;
  return fresh;
}

/** O serviço já ligado, ou null (para quem só quer ler, sem ligar nada). */
export function currentService(g = globalThis) {
  const cur = g[SLOT];
  return cur && !cur.retired ? cur : null;
}

/** Esta avaliação do código do mod: `{ id }`, um número que cresce a cada avaliação (contado no `globalThis`). */
let evaluation = null;
export function evaluationOf(g = globalThis) {
  if (!evaluation) {
    const id = (Number(g[EVALUATIONS]) || 0) + 1;
    g[EVALUATIONS] = id;
    evaluation = { id };
  }
  return evaluation;
}

const message = (e) => String(e?.message ?? e);
const asError = (e) => (e instanceof Error ? e : new Error(message(e)));
const json = (v) => {
  try {
    const s = JSON.stringify(v);
    return s === undefined ? 'null' : s.length > 2000 ? `${s.slice(0, 1999)}…` : s;
  } catch {
    return String(v);
  }
};

/** O relógio próprio: timers servidos por quem chama `fire(now)` (a anfitriã, na batida). */
export function createClock(now, log = () => {}) {
  let seq = 0;
  /** id → { at, fn, args } */
  const timers = new Map();
  return {
    setTimeout(fn, ms = 0, ...args) {
      const id = ++seq;
      timers.set(id, { at: now() + Math.max(0, Number(ms) || 0), fn, args });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    /** Quando vence o próximo (Infinity: nenhum). */
    nextDue() {
      let at = Infinity;
      for (const t of timers.values()) if (t.at < at) at = t.at;
      return at;
    },
    /** Roda os vencidos, na ordem; os que nascem aqui dentro ficam para a próxima vez. */
    fire(t) {
      const due = [...timers.entries()].filter(([, x]) => x.at <= t).sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
      for (const [id, x] of due) {
        if (!timers.delete(id)) continue;
        try {
          if (typeof x.fn === 'function') x.fn(...x.args);
        } catch (e) {
          log(`relógio: ${message(e)}`);
        }
      }
    },
    get size() {
      return timers.size;
    },
  };
}

/** A marca do nosso setTimeout em globalThis (para trocar o de um serviço anterior, nunca o do app). */
const CLOCK_MARK = '__terminusClock';

/**
 * O setTimeout que está lá é o esboço do shell? O herdr-shell põe em `setTimeout`/`clearTimeout`
 * funções que só lançam "… is not available in the shell: use cx.timer…" (sandbox.rs). Um
 * clearTimeout de verdade aceita `undefined` calado; o esboço lança.
 */
function shellStub(g) {
  if (typeof g.clearTimeout !== 'function') return false;
  try {
    g.clearTimeout(undefined);
    return false;
  } catch {
    return true;
  }
}

export function createService(deps = {}) {
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? (() => {});
  const clock = createClock(now, log);
  /** Espera no relógio do serviço (o `sleep` do executor e da resposta). */
  const sleep = (ms) => new Promise((resolve) => clock.setTimeout(resolve, ms));

  // ── As cópias e a anfitriã ─────────────────────────────────────────────────────────────────────
  /** A avaliação do código que montou este serviço (evaluationOf). */
  const creator = deps.evaluation ?? { id: 0 };
  /** id → { id, surface, rank, evaluation, build, beatAt, left, gone, waiter, dirty, snapSeq, notices } */
  const members = new Map();
  /** As cópias que pararam de bater sem fechar (podem voltar; contam para o checkCode). */
  const strays = new Map();
  let memberSeq = 0;
  let host = null;
  /** Refeito com o código novo: este serviço não faz mais nada, e o que chega vai ao `successor`. */
  let retired = false;
  let successor = null;
  /** Quando a próxima acordada da anfitriã já está marcada (null: nenhuma). */
  let wakeAt = null;

  // ── O trabalho ────────────────────────────────────────────────────────────────────────────────
  let engine = null;
  let io = null;
  let executor = null;
  /** Para que pastas o motor foi montado (trocou o modo de pasta: monta de novo). */
  let engineFor = null;
  let snap = null;
  let snapSeq = 0;
  /** Quando o último retrato saiu. */
  let snapAt = null;
  let ticking = null;
  let lastTickAt = -Infinity;
  let tickWanted = false;
  let config = null;
  let configRead = false;
  let configLoading = null;
  let configAt = -Infinity;
  let mode = null;
  /** Os pedidos: { op, payload, from, resolve, reject, done, startedAt } */
  const queue = [];
  let worker = null;
  /** A digitação: { fn, resolve, reject, done, startedAt } */
  const laneQueue = [];
  let typist = null;
  /** As tarefas periódicas das partes: { name, ms, fn, nextAt, running } */
  const tasks = [];
  const clips = [];
  const ops = new Map();
  const commandHandlers = [];
  const listeners = new Map();
  /** As teclas recentes: { c, at, copies } */
  const recent = [];

  // ── Os eventos ────────────────────────────────────────────────────────────────────────────────
  function on(name, fn) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(fn);
    return () => listeners.get(name)?.delete(fn);
  }
  function emit(name, data) {
    for (const fn of [...(listeners.get(name) ?? [])]) {
      try {
        fn(data);
      } catch (e) {
        log(`evento ${name}: ${message(e)}`);
      }
    }
  }

  // ── O relógio em globalThis ───────────────────────────────────────────────────────────────────
  function installClock(g) {
    if (!g) return false;
    if (typeof g.setTimeout === 'function' && !g.setTimeout[CLOCK_MARK] && !shellStub(g)) {
      log('relógio: o app já tem um setTimeout que funciona; fica o dele');
      return false;
    }
    const set = (fn, ms, ...args) => clock.setTimeout(fn, ms, ...args);
    const clear = (id) => clock.clearTimeout(id);
    set[CLOCK_MARK] = true;
    clear[CLOCK_MARK] = true;
    g.setTimeout = set;
    g.clearTimeout = clear;
    if (g.setTimeout !== set || g.clearTimeout !== clear) {
      log('relógio: não consegui pôr o setTimeout no globalThis');
      return false;
    }
    return true;
  }

  // ── A entrega às cópias ───────────────────────────────────────────────────────────────────────
  function take(m) {
    const d = { snap: m.snapSeq !== snapSeq ? snap : null, notices: m.notices, attention: attentionList };
    m.snapSeq = snapSeq;
    m.notices = [];
    m.dirty = false;
    return d;
  }
  function poke(m) {
    m.dirty = true;
    const w = m.waiter;
    if (w) {
      m.waiter = null;
      w(take(m));
    }
  }
  function next(m) {
    if (m.left) return Promise.resolve(null);
    if (m.dirty) return Promise.resolve(take(m));
    return new Promise((resolve) => {
      m.waiter = resolve;
    });
  }
  /** Um aviso às cópias (o rascunho que não voltou, a resposta que falhou): a uma (`to`) ou a todas. */
  function tell(notice, to = null) {
    const one = to != null ? members.get(to) : null;
    for (const m of one ? [one] : [...members.values()]) {
      m.notices.push(notice);
      poke(m);
    }
  }

  // ── A eleição ─────────────────────────────────────────────────────────────────────────────────
  const idle = () => !ticking && !worker && !typist && !configLoading && !tasks.some((x) => x.running);
  const alive = (m, t) => !m.left && !m.gone && t - m.beatAt < HOST_TIMEOUT_MS;

  function elect() {
    const t = now();
    for (const m of [...members.values()]) if (m !== host && t - m.beatAt > MEMBER_GONE_MS) silent(m);
    const best = [...members.values()].filter((m) => alive(m, t)).sort((a, b) => a.rank - b.rank || a.id - b.id)[0] ?? null;
    if (!host || !alive(host, t)) {
      if (host !== best) setHost(best, host ? (host.left ? 'a anterior fechou' : 'a anterior parou de bater') : '');
    } else if (best && best !== host && best.rank < host.rank && idle()) setHost(best, 'preferência');
  }

  function setHost(next, why) {
    const prev = host;
    if (prev === next) return;
    host = next;
    wakeAt = null;
    // o que a anterior deixou no meio foi cancelado com ela: falha, e o resto da fila segue na nova
    if (prev) abandon('a cópia que fazia isso fechou; tente de novo');
    if (prev && !prev.left && !alive(prev, now())) silent(prev);
    log(next ? `serviço: anfitriã #${next.id} (${next.surface})${why ? ` — ${why}` : ''}` : 'serviço: sem anfitriã (nenhuma cópia aberta)');
    emit('host', next ? { id: next.id, surface: next.surface } : null);
  }

  function abandon(why) {
    ticking = null;
    configLoading = null;
    if (worker) {
      const r = worker.current;
      worker = null;
      if (r) settle(r, undefined, new Error(why));
    }
    if (typist) {
      const j = typist.current;
      typist = null;
      if (j) settle(j, undefined, new Error(why));
    }
    for (const task of tasks) task.running = null;
  }

  /** A cópia que parou de bater sai da conta; se voltar a bater, volta (nunca se corta uma cópia viva). */
  function silent(m) {
    if (m.left || m.gone) return;
    m.gone = true;
    members.delete(m.id);
    strays.set(m.id, m);
    log(`serviço: a cópia #${m.id} (${m.surface}) parou de bater`);
  }

  /** Uma cópia entra: `surface`, a avaliação do código dela e como ela monta um serviço com esse código. */
  function join({ surface = 'panel', evaluation = creator, build = null } = {}) {
    const m = { id: ++memberSeq, surface, rank: SURFACE_RANK[surface] ?? 1, evaluation, build, beatAt: now(), left: false, gone: false, waiter: null, dirty: false, snapSeq: 0, notices: [] };
    members.set(m.id, m);
    log(`serviço: entrou a cópia #${m.id} (${surface}, código ${evaluation?.id ?? '?'}${evaluation === creator || evaluation?.id === creator.id ? '' : `; o serviço é do código ${creator.id}`})`);
    if (snap) poke(m);
    if (!retired) elect();
    return m;
  }

  function leave(m) {
    if (m.left) return;
    m.left = true;
    members.delete(m.id);
    strays.delete(m.id);
    const w = m.waiter;
    m.waiter = null;
    if (w) w(null);
    log(`serviço: saiu a cópia #${m.id} (${m.surface})`);
    if (host === m && !retired) elect();
  }

  function beat(m, cx) {
    if (m.left || retired) return;
    m.beatAt = now();
    if (m.gone) {
      m.gone = false;
      strays.delete(m.id);
      members.set(m.id, m);
      log(`serviço: a cópia #${m.id} (${m.surface}) voltou a bater`);
    }
    if (checkCode()) return;
    elect();
    if (host === m) serve(m, cx);
  }

  /**
   * O código do mod foi salvo? O app recarrega cada cópia no lugar, sem o close: as de antes param
   * de bater todas juntas, e as recarregadas entram aqui com uma avaliação mais nova. Quando TODA cópia
   * de outra avaliação parou (há 5 s, sem fechar) e uma da avaliação nova bate, o serviço se refaz
   * com o código novo. Uma cópia de antes que só fechou (o painel saiu) não conta: aí o código é o
   * mesmo (a revisão subiu à toa) e o serviço fica. Devolve true quando este serviço passou a vez.
   */
  function checkCode() {
    if (retired) return true;
    const t = now();
    let newest = null;
    for (const m of members.values()) if (t - m.beatAt < HOST_TIMEOUT_MS && (!newest || (m.evaluation?.id ?? 0) > (newest.evaluation?.id ?? 0))) newest = m;
    if (!newest || (newest.evaluation?.id ?? 0) <= creator.id || typeof newest.build !== 'function') return false;
    const others = [...members.values(), ...strays.values()].filter((m) => (m.evaluation?.id ?? 0) !== newest.evaluation.id);
    if (!others.length || others.some((m) => t - m.beatAt < HOST_TIMEOUT_MS)) return false;
    let fresh = null;
    try {
      fresh = newest.build();
    } catch (e) {
      log(`serviço: não consegui me refazer com o código novo: ${message(e)}`);
      return false;
    }
    if (!fresh || fresh === svc) return false;
    log(`serviço: o código do mod mudou (as cópias de antes pararam juntas): refeito com o código ${newest.evaluation.id}`);
    retire(fresh);
    if (deps.global) deps.global[SLOT] = fresh;
    return true;
  }

  /** Passa a vez ao serviço novo: o que estava no meio falha; o que nem começou segue nele. */
  function retire(next) {
    retired = true;
    successor = next;
    abandon('o serviço foi refeito com o código novo; tente de novo');
    host = null;
    wakeAt = null;
    for (const r of queue.splice(0)) next.request(r.op, r.payload).then(r.resolve, r.reject);
    for (const j of laneQueue.splice(0)) next.lane(j.fn).then(j.resolve, j.reject);
    emit('retired', next);
  }

  // ── O trabalho da anfitriã ────────────────────────────────────────────────────────────────────
  function serve(m, cx) {
    if (retired || host !== m || m.left || !cx) return;
    const t = now();
    clock.fire(t);
    if (host !== m) return;
    unstick(t);
    if (clips.length) {
      const text = clips[clips.length - 1];
      clips.length = 0;
      try {
        cx.write_to_clipboard(text);
      } catch (e) {
        log(`área de transferência: ${message(e)}`);
      }
    }
    if (!configLoading && (!configRead || t - configAt >= CONFIG_EVERY_MS)) loadConfig(cx);
    // o motor nasce depois do config.json (as pastas dependem dele) e renasce quando o modo troca de pastas
    if (configRead && !ticking && engineFor !== dirsKey(mode)) buildEngine();
    maybeTick(cx, t);
    maybeWork(cx);
    maybeType(cx);
    maybeTasks(cx, t);
    schedule(m, cx, t);
  }

  function unstick(t) {
    if (ticking && t - ticking.since > TICK_STUCK_MS) {
      log('tique: não voltou em 30 s; sigo sem ele');
      ticking = null;
    }
    if (worker?.current && t - worker.current.startedAt > STUCK_MS) {
      settle(worker.current, undefined, new Error(`o pedido ${worker.current.op} demorou demais`));
      worker = null;
    }
    if (typist?.current && t - typist.current.startedAt > STUCK_MS) {
      settle(typist.current, undefined, new Error('a digitação demorou demais'));
      typist = null;
    }
    for (const task of tasks) {
      if (task.running && t - task.running.since > STUCK_MS) {
        log(`${task.name}: não voltou em 2 min; sigo sem ela`);
        task.running = null;
      }
    }
  }

  /** A próxima acordada da anfitriã antes da batida: o relógio, o tique, as tarefas, ou já, com trabalho. */
  function schedule(m, cx, t) {
    const busy = Boolean(ticking || worker || typist || configLoading || queue.length || laneQueue.length || tickWanted || clips.length || tasks.some((x) => x.running));
    let at = busy ? t + FAST_MS : Infinity;
    if (engine && !ticking) at = Math.min(at, lastTickAt + TICK_MS);
    at = Math.min(at, clock.nextDue());
    for (const task of tasks) if (!task.running) at = Math.min(at, task.nextAt);
    at = Math.max(at, t);
    if (at >= t + BEAT_MS) return; // a próxima batida chega antes
    if (wakeAt !== null && wakeAt >= t && wakeAt <= at) return; // já há uma acordada antes disso
    wakeAt = at;
    cx.timer.after(at - t, (cx) => {
      if (wakeAt === at) wakeAt = null;
      serve(m, cx);
    });
  }

  function loadConfig(cx) {
    const mine = (configLoading = { since: now() });
    cx.spawn(async () => {
      let next = config;
      let failed = false;
      try {
        next = deps.readConfig ? await deps.readConfig() : null;
      } catch (e) {
        failed = true;
        log(`config.json: ${message(e)} (fica o anterior)`);
      }
      if (configLoading !== mine) return;
      configLoading = null;
      configAt = now();
      const first = !configRead;
      configRead = true;
      if (!failed && json(next) !== json(config)) {
        config = next ?? null;
        if (!first) log('serviço: o config.json mudou');
        emit('config', config);
      }
      updateMode();
    });
  }

  const dirsKey = (m) => (m ? `${m.dirs ?? ''}|${m.dataDir ?? ''}|${m.stateDir ?? ''}` : '-');

  function updateMode() {
    if (!deps.decideMode) return;
    let next;
    try {
      next = deps.decideMode({ config, electronOpen: snap ? Boolean(snap.electronAlive) : null });
    } catch (e) {
      log(`modo: ${message(e)}`);
      return;
    }
    const same = mode && (deps.sameMode ? deps.sameMode(mode, next) : json(mode) === json(next));
    if (same) return;
    mode = next;
    log(`serviço: modo ${next?.mode ?? '?'} (${next?.row ?? '?'})${next?.test ? ', com os comandos de teste' : ''}`);
    emit('mode', next);
  }

  function buildEngine() {
    const rebuilt = Boolean(engine);
    // uma tentativa por modo de pasta (um erro não vira um laço)
    engineFor = dirsKey(mode);
    if (!deps.makeEngine) return;
    try {
      const made = deps.makeEngine(mode);
      engine = made?.engine ?? null;
      io = made?.io ?? null;
      executor = deps.makeExecutor ? deps.makeExecutor({ svc, io }) : null;
      lastTickAt = -Infinity;
      if (rebuilt) log(`serviço: o motor foi montado de novo (pastas: ${engineFor})`);
      emit('engine', { engine, io });
    } catch (e) {
      log(`motor: ${message(e)}`);
    }
  }

  function maybeTick(cx, t) {
    if (!engine || ticking) return;
    if (!tickWanted && t - lastTickAt < TICK_MS) return;
    tickWanted = false;
    lastTickAt = t;
    const mine = (ticking = { since: t });
    const e = engine;
    cx.spawn(async () => {
      let next = null;
      try {
        next = await e.tick(t);
      } catch (err) {
        log(`tique: ${message(err)}`);
      }
      if (ticking !== mine) return; // abandonado: a anfitriã trocou, ou travou
      ticking = null;
      if (next && e === engine) publish(next);
    });
  }

  function publish(next) {
    const prev = snap;
    snap = next;
    snapSeq += 1;
    snapAt = now();
    // os avisos de "terminou" e "espera você" das sessões de fora: uma vez só, daqui
    try {
      const list = deps.noticesBetween ? deps.noticesBetween(prev, next) : [];
      if (list?.length) deps.announce?.(list);
    } catch (e) {
      log(`avisos: ${message(e)}`);
    }
    updateMode();
    attendQuestions(next);
    emit('snapshot', next);
    for (const m of [...members.values()]) poke(m);
  }

  function settle(r, value, error) {
    if (r.done) return;
    r.done = true;
    if (error !== undefined) r.reject(asError(error));
    else r.resolve(value);
  }

  // ── Os pedidos ────────────────────────────────────────────────────────────────────────────────
  function request(op, payload, { from = null, cx = null } = {}) {
    if (retired && successor) return successor.request(op, payload);
    return new Promise((resolve, reject) => {
      queue.push({ op: String(op), payload, from, resolve, reject, done: false, startedAt: 0 });
      // pedido da própria anfitriã, com um cx dela: começa já, sem esperar a batida
      if (cx && from && host === from) serve(from, cx);
    });
  }

  function maybeWork(cx) {
    if (worker || !queue.length) return;
    const w = (worker = { current: null });
    cx.spawn(async (cx) => {
      while (worker === w && queue.length) {
        const r = queue.shift();
        w.current = r;
        r.startedAt = now();
        try {
          const fn = ops.get(r.op);
          if (!fn) throw new Error(`pedido desconhecido: ${r.op}`);
          settle(r, await fn(r.payload, { cx, svc, sleep, from: r.from?.id ?? null }));
        } catch (e) {
          settle(r, undefined, e);
        }
        if (worker !== w) return;
        w.current = null;
      }
      if (worker === w) worker = null;
    });
  }

  function handle(name, fn) {
    ops.set(String(name), fn);
    return () => {
      if (ops.get(String(name)) === fn) ops.delete(String(name));
    };
  }

  // ── A digitação única ─────────────────────────────────────────────────────────────────────────
  /** `lane(fn)`: roda `fn({ cx, sleep })` na anfitriã, depois das anteriores (ande bem ou mal). */
  const lane = (fn) =>
    retired && successor
      ? successor.lane(fn)
      : new Promise((resolve, reject) => {
          laneQueue.push({ fn, resolve, reject, done: false, startedAt: 0 });
        });
  Object.defineProperty(lane, 'busy', { get: () => Boolean(typist) || laneQueue.length > 0 });

  function maybeType(cx) {
    if (typist || !laneQueue.length) return;
    const run = (typist = { current: null });
    cx.spawn(async (cx) => {
      while (typist === run && laneQueue.length) {
        const j = laneQueue.shift();
        run.current = j;
        j.startedAt = now();
        try {
          settle(j, await j.fn({ cx, sleep }));
        } catch (e) {
          settle(j, undefined, e);
        }
        if (typist !== run) return;
        run.current = null;
      }
      if (typist === run) typist = null;
    });
  }

  // ── As tarefas periódicas das partes ──────────────────────────────────────────────────────────
  /** `fn({ cx, sleep, svc })` a cada `ms`, na anfitriã, uma por vez (a que demora pula a vez). */
  function every(ms, fn, name = 'tarefa') {
    const task = { name, ms: Math.max(FAST_MS, Number(ms) || 0), fn, nextAt: now(), running: null };
    tasks.push(task);
    return () => {
      const i = tasks.indexOf(task);
      if (i >= 0) tasks.splice(i, 1);
    };
  }

  function maybeTasks(cx, t) {
    for (const task of [...tasks]) {
      if (task.running || t < task.nextAt) continue;
      const mine = (task.running = { since: t });
      task.nextAt = t + task.ms;
      cx.spawn(async (cx) => {
        try {
          await task.fn({ cx, sleep, svc });
        } catch (e) {
          log(`${task.name}: ${message(e)}`);
        }
        if (task.running === mine) task.running = null;
      });
    }
  }

  // ── A fila do que pede você ───────────────────────────────────────────────────────────────────
  /** fonte → itens ({ kind, id, ... }), na ordem em que as fontes chegaram */
  const sources = new Map();
  const firstSeen = new Map();
  let attentionList = [];
  let attentionKey = '';
  const kindRank = (k) => {
    const i = ATTENTION_KINDS.indexOf(k);
    return i < 0 ? ATTENTION_KINDS.length : i;
  };

  /** A fonte `source` (uma parte) diz a lista inteira dela; a fila junta todas, na ordem do Electron. */
  function attend(source, items) {
    sources.set(String(source), Array.isArray(items) ? items.filter((x) => x && x.kind && x.id != null) : []);
    rebuildAttention();
  }

  function rebuildAttention() {
    const t = now();
    const all = [];
    let i = 0;
    for (const [source, items] of sources) {
      for (const x of items) {
        const key = `${source}:${x.id}:${x.key ?? ''}`;
        if (!firstSeen.has(key)) firstSeen.set(key, t);
        all.push({ item: { ...x, source, at: Number.isFinite(x.at) ? x.at : firstSeen.get(key) }, key, i: i++ });
      }
    }
    const live = new Set(all.map((x) => x.key));
    for (const k of [...firstSeen.keys()]) if (!live.has(k)) firstSeen.delete(k);
    // dentro de um tipo, a ordem da fonte (a do retrato, para as perguntas: a do Electron)
    all.sort((a, b) => kindRank(a.item.kind) - kindRank(b.item.kind) || a.i - b.i);
    attentionList = all.map((x) => x.item);
    const key = all.map((x) => x.key).join('|');
    if (key === attentionKey) return;
    attentionKey = key;
    emit('attention', attentionList);
    for (const m of [...members.values()]) poke(m);
  }

  /** As perguntas abertas das sessões (o cartão de responder), do retrato. */
  function attendQuestions(s) {
    const items = (s?.sessions ?? [])
      .filter((x) => x.pending)
      .map((x) => ({ kind: 'question', id: x.id, sessionId: x.id, key: x.pending.key ?? null, name: x.name ?? null, canAnswer: x.where?.canAnswer !== false }));
    // a fonte das perguntas é sempre a primeira
    if (!sources.has('questions')) {
      const rest = [...sources];
      sources.clear();
      sources.set('questions', items);
      for (const [k, v] of rest) sources.set(k, v);
    } else sources.set('questions', items);
    rebuildAttention();
  }

  // ── Os comandos ───────────────────────────────────────────────────────────────────────────────
  /** `terminus.<name>`, `terminus.<name>-<resto>` ou `terminus.<name> <resto>`: `fn(resto, { from })`. */
  function onCommand(name, fn) {
    const h = { name: String(name), fn };
    commandHandlers.push(h);
    return () => {
      const i = commandHandlers.indexOf(h);
      if (i >= 0) commandHandlers.splice(i, 1);
    };
  }

  /**
   * Uma tecla que chegou a uma cópia. A mesma chega a todas as cópias à vista (X0-6): a primeira
   * vale, as outras (da mesma tecla, em outras cópias) não. Devolve true quando a cópia deve
   * atendê-la ela mesma (nenhum atendente aqui a reconheceu).
   */
  function command(m, c) {
    const t = now();
    while (recent.length && t - recent[0].at >= COMMAND_SAME_MS) recent.shift();
    const same = recent.find((x) => x.c === c && !x.copies.has(m.id));
    if (same) {
      same.copies.add(m.id);
      return false;
    }
    recent.push({ c, at: t, copies: new Set([m.id]) });
    const h = commandHandlers.find(({ name }) => c === name || c.startsWith(`${name}-`) || c.startsWith(`${name} `));
    if (!h) return true;
    try {
      h.fn(c.slice(h.name.length).replace(/^[-\s]/, '').trim(), { from: m.id });
    } catch (e) {
      log(`comando ${h.name}: ${message(e)}`);
    }
    return false;
  }

  /** `terminus.op {"op": "...", "payload": {...}}` (ou os campos soltos; ou `payloadFile`): só em teste. */
  async function testOp(rest) {
    if (mode?.test !== true) {
      log('terminus.op: só vale com "test": true e um "dataDir" próprio no config.json');
      return;
    }
    let o;
    try {
      o = JSON.parse(rest || '{}');
    } catch {
      log('terminus.op: o JSON não se lê (ele vai dentro do nome do comando: terminus.op {…})');
      return;
    }
    const { op, payload, payloadFile, ...fields } = o ?? {};
    if (typeof op !== 'string' || !op) {
      log('terminus.op: falta o "op"');
      return;
    }
    let p = payload !== undefined ? payload : fields;
    if (typeof payloadFile === 'string') {
      try {
        const text = deps.readText ? await deps.readText(payloadFile) : null;
        if (text == null) throw new Error(`não achei ${payloadFile}`);
        p = JSON.parse(text);
      } catch (e) {
        log(`terminus.op ${op}: payloadFile: ${message(e)}`);
        return;
      }
    }
    try {
      const result = await request(op, p);
      log(`terminus.op ${op}: ${json(result)}`);
      emit('op', { op, result });
    } catch (e) {
      log(`terminus.op ${op}: erro: ${message(e)}`);
      emit('op', { op, error: message(e) });
    }
  }

  function status() {
    const t = now();
    return {
      host: host ? { id: host.id, surface: host.surface } : null,
      evaluation: creator.id,
      members: [...members.values()].map((m) => ({ id: m.id, surface: m.surface, evaluation: m.evaluation?.id ?? null, beatAgo: t - m.beatAt })),
      mode: mode ? { mode: mode.mode, row: mode.row, test: Boolean(mode.test) } : null,
      queue: queue.length,
      typing: lane.busy,
      ticking: Boolean(ticking),
      snapshotAt: snapAt,
      timers: clock.size,
      attention: attentionList.map((x) => ({ kind: x.kind, id: x.id, source: x.source })),
    };
  }

  // ── O serviço ─────────────────────────────────────────────────────────────────────────────────
  const svc = {
    /** Uma cópia entra: `{ surface }`. Devolve o que ela usa (ver `memberApi`). */
    join: (o) => memberApi(join(o)),
    request: (op, payload) => request(op, payload),
    handle,
    onCommand,
    on,
    emit,
    every,
    lane,
    sleep,
    clock,
    attend,
    tell,
    /** O texto vai para a área de transferência na próxima vez que a anfitriã se servir. */
    clipboard: (text) => {
      clips.push(String(text ?? ''));
    },
    /** Um tique já (depois de responder, por exemplo), sem esperar os 2 s. */
    tickNow: () => {
      tickWanted = true;
    },
    /** S9: relê o config.json na próxima vez que a anfitriã se servir, sem esperar os 10 s (a aposentadoria o gravou). */
    reloadConfig: () => {
      configAt = -Infinity;
    },
    openManager: (tab = null) => deps.openManager?.(tab),
    status,
    log,
    typed: deps.typed ?? null,
    get snap() {
      return snap;
    },
    get mode() {
      return mode;
    },
    get config() {
      return config;
    },
    get engine() {
      return engine;
    },
    get io() {
      return io;
    },
    get executor() {
      return executor;
    },
    get attention() {
      return attentionList;
    },
    get host() {
      return host ? { id: host.id, surface: host.surface } : null;
    },
    /** Refeito com o código novo: as cópias passam ao serviço do `globalThis` na batida seguinte. */
    get retired() {
      return retired;
    },
    /** A avaliação do código que montou este serviço. */
    evaluation: creator,
  };

  function memberApi(m) {
    return {
      id: m.id,
      surface: m.surface,
      get isHost() {
        return host === m;
      },
      get retired() {
        return retired;
      },
      /** A batida (a cada BEAT_MS, com o cx do timer da cópia); na anfitriã, também o trabalho. */
      beat: (cx) => beat(m, cx),
      /** O que mudou desde a última vez: { snap (null: o mesmo), notices, attention }; null quando a cópia saiu. */
      next: () => next(m),
      /** Um pedido; com o cx da cópia, e sendo ela a anfitriã, começa na hora. */
      request: (op, payload, cx = null) => request(op, payload, { from: m, cx }),
      /** Uma tecla (nextCommand) que chegou a esta cópia: true quando é dela atender. */
      command: (c) => command(m, String(c ?? '')),
      leave: () => leave(m),
    };
  }

  // os pedidos e os comandos do próprio serviço
  handle('ping', () => ({ ok: true, host: svc.host, members: members.size, at: now() }));
  handle('status', () => status());
  handle('tick', () => {
    tickWanted = true;
    return { ok: true };
  });
  handle('attention', () => attentionList);
  handle('manager', (p) => {
    deps.openManager?.(p?.tab ?? null);
    return { ok: true };
  });
  onCommand('op', (rest) => {
    testOp(rest);
  });
  onCommand('manager', (rest) => deps.openManager?.(rest || null));

  installClock(deps.global);
  try {
    deps.setup?.(svc);
  } catch (e) {
    log(`serviço: ${message(e)}`);
  }
  for (const u of deps.units ?? []) {
    try {
      u?.start?.(svc);
    } catch (e) {
      log(`parte ${u?.name ?? '?'}: ${message(e)}`);
    }
  }
  return svc;
}
