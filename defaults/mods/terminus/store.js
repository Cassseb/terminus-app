// Terminus: o adaptador entre as telas (main.js, manager.js) e o serviço único (service.js). O tique
// do motor e a digitação moram no serviço, um só para todas as cópias; daqui sai a ligação dele ao
// app — o motor (engine.js) sobre o io (io.js), o executor (executor.js) com o mesmo `typed`, o
// config.json e o modo (mode.js), os avisos do app, a janela do gerenciador, as partes (units.js) —
// e a resposta do cartão (o pedido `answer`), digitada na aba da sessão (term.js) com as travas do
// Terminus em Electron (lib/answer.js), na MESMA fila do executor.
//
// Cada cópia continua com o que usava antes: `start(cx, onSnapshot, onNotice)`.

import { checking, props, home, appHome, readTextFile, notify, playSound, openOverlay, shared } from 'herdr';
import { notchAction } from 'terminus';
import { createService, service, evaluationOf, surfaceOf, BEAT_MS } from './service.js';
import { createStore } from './engine.js';
import { createIo } from './io.js';
import { createExecutor, createTyped } from './executor.js';
import { decideMode, sameMode } from './mode.js';
import { createPaths } from './paths.js';
import { noticesBetween } from './notices.js';
import { answerByNumber } from './shortcut.js';
import { UNITS } from './units.js';
import { T } from './texts.js';
import { prefOf } from './look.js';
import { parseScreen } from './lib/screen.js';
import { answerPending, withHeldMark, withSkillReminder, SETTLE_MS } from './lib/answer.js';

/** A janela do gerenciador: uma só (abrir de novo a troca, no mesmo lugar). */
export const MANAGER_KEY = 'terminus-manager';
const MANAGER_SIZE = { width: 760, height: 560 };

/** Abre o gerenciador (a janela com as abas), já na aba `tab` quando ela vem. */
export function openManager(tab = null) {
  openOverlay({ kind: 'window', key: MANAGER_KEY, mod: 'terminus', props: { surface: 'manager', ...(tab ? { tab } : {}) }, ...MANAGER_SIZE });
}

const log = (line) => console.log(`terminus: ${line}`);

/** O que o serviço precisa do app (as `deps` de service.js). Roda uma vez por versão do código. */
function appDeps() {
  // um `typed` só: o que o executor digita, e o motor não toma por resposta sua (o markTyped)
  const typed = createTyped();
  const where = createPaths({ home: home() });
  return {
    log,
    global: globalThis,
    typed,
    readConfig: async () => {
      const text = await readTextFile(where.configFile(appHome()));
      return text == null ? null : JSON.parse(text);
    },
    readText: (path) => readTextFile(path),
    decideMode,
    sameMode,
    makeEngine: (mode) => {
      const io = createIo({ mode, typed });
      return { io, engine: createStore(io) };
    },
    makeExecutor: ({ svc, io }) =>
      createExecutor({
        lane: svc.lane,
        term: io.term,
        typed,
        sleep: svc.sleep,
        log,
        // o rascunho que não voltou à caixa: para a área de transferência, com um aviso no painel
        onDraftLost: (session, text, stashed) => {
          svc.clipboard(text);
          svc.tell({ kind: 'draft', sessionId: session?.id ?? null, stashed: Boolean(stashed) });
        },
      }),
    noticesBetween,
    announce,
    openManager,
    units: UNITS,
    setup: (svc) => {
      svc.handle('answer', answerOp(svc));
      // "terminus.notch" mostra e oculta o notch; notch-on, notch-off, notch-layout-side… vão à janela
      // (src/terminus_notch.rs); abrir, fechar, manter aberto e a pergunta da frente são da página (view/notch.js)
      svc.onCommand('notch', (rest) => {
        const a = rest || 'toggle';
        if (/^(open|close|keep|front)$/.test(a)) return void svc.emit('notch.do', a);
        if (!notchAction(a)) log(`notch: não entendi "${rest}"`);
      });
      // "terminus.answer-N" (um atalho do keys.json, ou `terminus do`): a opção N da 1ª pergunta aberta
      svc.onCommand('answer', (n) => {
        if (!/^[1-9]$/.test(n)) return;
        const pick = answerByNumber(svc.snap, Number(n));
        const failed = (error) => svc.tell({ kind: 'answer', sessionId: pick?.sessionId ?? null, error });
        if (!pick) return failed(T.notice.nothingToAnswer);
        svc.request('answer', { sessionId: pick.sessionId, answer: pick.answer }).then(
          (r) => r?.ok || failed(r?.error ?? T.card.failed),
          (e) => failed(String(e?.message ?? e)),
        );
      });
    },
  };
}

/** A resposta do cartão: o pedido `answer` ({ sessionId, answer }), digitado na fila única. */
function answerOp(svc) {
  /** Quando cada sessão levou o lembrete da skill das perguntas pela última vez. */
  const skillRemindedAt = new Map();

  async function answerNow(id, answer, from, cx) {
    const store = svc.engine;
    const io = svc.io;
    if (!store || !io) return { error: T.loading };
    const pending = store.shown(id);
    const session = store.session(id);
    if (!pending || !session) return { error: 'não há mais nada pendente nesta sessão' };
    const address = io.term.terminalOf(session);
    if (!address) return { error: 'esta sessão roda fora do Terminus: responda no terminal dela' };
    // a pergunta respondida, pelas duas chaves: a do cartão e a do transcript
    const keys = [pending.key, store.transcriptPending(id)?.key].filter(Boolean);
    store.answered(id, { keys, until: Infinity, typing: true });
    const installed = Boolean(await io.fileInfo(io.paths.skill));
    const sr = withSkillReminder({ pending, answer: withHeldMark(pending, answer), lastAt: skillRemindedAt.get(id) ?? null, now: Date.now(), installed });
    if (sr.reminded) skillRemindedAt.set(id, Date.now());
    const lines = () => io.term.screen(address);
    let r;
    try {
      r = await answerPending({
        pending,
        answer: sr.answer,
        io: {
          readScreen: async () => {
            const l = await lines();
            return Array.isArray(l) ? { ok: true, pending: parseScreen(l) } : { ok: false, pending: null };
          },
          // a tela crua, para conferir o rascunho antes de responder na caixa do prompt
          readLines: lines,
          type: (steps) => io.term.type(address, steps, svc.sleep),
          readTranscript: () => store.transcriptPending(id),
          sleep: svc.sleep,
          draftLost: (text, stashed) => {
            // o rascunho nunca se perde: vai para a área de transferência, com um aviso
            try {
              cx.write_to_clipboard(text);
            } catch {
              svc.clipboard(text);
            }
            svc.tell({ kind: 'draft', sessionId: id, stashed: Boolean(stashed) }, from);
          },
        },
      });
    } catch (e) {
      store.answered(id, null);
      throw e;
    }
    // respondida: o transcript atrasado não traz a pergunta de volta; com erro, o cartão continua
    if (r?.ok) {
      store.answered(id, { keys, until: Date.now() + SETTLE_MS, typing: false });
      svc.emit('answered', { sessionId: id });
    } else store.answered(id, null);
    svc.tickNow();
    return r;
  }

  // a fila única: a resposta espera a digitação do executor (e a dele espera esta), nunca se intercalam
  return ({ sessionId, answer } = {}, ctx) => {
    // Codex, OpenCode e Antigravity respondem pela parte deles (S4), que já usa a fila; chamar dentro dela travaria
    if (svc.snap?.sessions?.find((x) => x.id === sessionId)?.agent && svc.agents?.answer) return svc.agents.answer(sessionId, answer);
    return svc.lane(({ cx }) => answerNow(sessionId, answer, ctx?.from ?? null, cx));
  };
}

/** "Terminou" e "espera você" das sessões fora do Terminus (notices.js), pelo aviso e o som do app. */
function announce(list) {
  // os ajustes da aba Ajustes (look.js): "Avisar quando uma sessão terminar" e "Tocar som no aviso"
  const look = shared('terminus.look');
  if (!prefOf(look, 'peek')) return;
  const sound = prefOf(look, 'sound');
  for (const n of list) {
    try {
      notify(n.kind === 'asks' ? { title: T.notice.asks(n.name), body: n.text ?? undefined, level: 'warning' } : { title: T.notice.done(n.name), level: 'success' });
      if (sound) playSound(n.kind === 'asks' ? 'blocked' : 'done');
    } catch (e) {
      log(`aviso: ${e?.message ?? e}`);
    }
  }
}

/**
 * Liga esta cópia ao serviço da janela (service.js: um só no `globalThis`, para todas as cópias e
 * avaliações do mod): a batida (a cada BEAT_MS) e a entrega do que muda. `onSnapshot(snap, cx)` recebe
 * cada retrato novo; `onNotice(notice, cx)` os avisos (o rascunho que não voltou à caixa, a resposta
 * pelo número que falhou). Quando o serviço se refaz (o código do mod foi salvo), a cópia passa para o
 * novo na batida seguinte. Devolve `{ svc, member }` (sempre os de agora), ou null no `terminus check`.
 */
export function connect(cx, surface, { onSnapshot = () => {}, onNotice = () => {} } = {}) {
  // no `terminus check` nada liga: nem motor, nem relógio, nem timers
  if (checking()) return null;
  // esta avaliação do código: com ela o serviço sabe quando o código mudou, e com `build` se refaz nele
  const evaluation = evaluationOf();
  const build = () => createService({ ...appDeps(), evaluation });
  const link = { svc: null, member: null };
  const attach = () => {
    const svc = service(build);
    if (svc === link.svc) return;
    const before = link.member;
    link.svc = svc;
    link.member = svc.join({ surface, evaluation, build });
    before?.leave();
  };
  attach();
  link.member.beat(cx);
  cx.timer.every(BEAT_MS, (cx) => {
    attach();
    link.member.beat(cx);
  });
  cx.spawn(async (cx) => {
    for (;;) {
      const member = link.member;
      const d = await member.next();
      if (!d) {
        if (link.member !== member) continue; // passou para o serviço novo
        return;
      }
      if (d.snap) onSnapshot(d.snap, cx);
      for (const n of d.notices) onNotice(n, cx);
      if (!d.snap && !d.notices.length) cx.notify(); // a fila do que pede você mudou
    }
  });
  return {
    get svc() {
      return link.svc;
    },
    get member() {
      return link.member;
    },
  };
}

/**
 * O painel (e o notch): liga a cópia ao serviço. Devolve `answer(sessionId, answer, cx)`, `command(c)`
 * (uma tecla do nextCommand: o serviço a atende uma vez só, por mais cópias à vista que a recebam) e
 * `leave()` (no close da cópia).
 */
export function start(cx, onSnapshot, onNotice = () => {}) {
  const link = connect(cx, surfaceOf(props()), { onSnapshot, onNotice });
  if (!link) return { answer: async () => ({ error: T.loading }), command: () => {}, leave: () => {} };
  // `link.member` sempre o de agora: a cópia pode ter passado para um serviço refeito
  return {
    answer: (id, answer, cx) => link.member.request('answer', { sessionId: id, answer }, cx).catch((e) => ({ error: String(e?.message ?? e) })),
    command: (c) => link.member.command(c),
    leave: () => link.member.leave(),
  };
}
