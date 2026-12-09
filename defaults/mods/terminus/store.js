// Terminus: o relógio do painel. A cada 2 s o motor (engine.js) relê o que
// mudou e entrega o retrato novo à tela. Um tique só por vez: se um demora, o
// próximo espera. Daqui também sai a resposta do cartão: ela é digitada na aba
// da sessão (term.js), com as travas do Terminus em Electron (lib/answer.js).
//
// Um motor só para todas as cópias do painel na mesma VM: a da janela e a do
// notch (a janela por cima de tudo, src/terminus_notch.rs). Elas dividem as
// leituras, a fila de digitação, o "já respondida" e os avisos, que saem uma
// vez só (pela cópia que rodou o tique). O globalThis é um só na VM inteira.

import { createStore } from './engine.js';
import { createIo } from './io.js';
import { parseScreen } from './lib/screen.js';
import { answerPending, withHeldMark, withSkillReminder, SETTLE_MS } from './lib/answer.js';
import { noticesBetween } from './notices.js';

const TICK_MS = 2000;
/** De quanto em quanto cada cópia confere se há retrato novo (e roda o tique, se for a vez). */
const LOOK_MS = 500;
/** Um tique que não volta (a cópia que o rodou fechou no meio) não segura os outros para sempre. */
const STUCK_MS = 30_000;

function hub() {
  if (!globalThis.__terminusEngine) {
    const io = createIo();
    globalThis.__terminusEngine = {
      io,
      store: createStore(io),
      snap: null,
      seq: 0,
      busySince: 0,
      ranAt: 0,
      // Uma digitação por vez em qualquer aba: duas respostas nunca se intercalam tecla a tecla.
      typing: Promise.resolve(),
      /** Quando cada sessão levou o lembrete da skill das perguntas pela última vez. */
      skillRemindedAt: new Map(),
    };
  }
  return globalThis.__terminusEngine;
}

/**
 * Liga o motor; `onSnapshot(snap, cx, notices)` recebe cada retrato (e, numa cópia só, os avisos
 * de "terminou" e "espera você" entre o anterior e ele) e `onNotice(notice, cx)` os avisos do
 * rascunho que não voltou à caixa. Devolve `answer(sessionId, answer, cx)`.
 */
export function start(cx, onSnapshot, onNotice = () => {}) {
  const h = hub();
  const { store, io } = h;
  let seen = 0;
  const deliver = (cx, notices = []) => {
    if (!h.snap || h.seq === seen) return;
    seen = h.seq;
    onSnapshot(h.snap, cx, notices);
  };
  const run = (cx, force = false) => {
    const now = Date.now();
    const busy = h.busySince && now - h.busySince < STUCK_MS;
    if (busy || (!force && now - h.ranAt < TICK_MS - 250)) return deliver(cx);
    h.busySince = now;
    h.ranAt = now;
    cx.spawn(async (cx) => {
      try {
        const prev = h.snap;
        const snap = await store.tick(Date.now());
        h.snap = snap;
        h.seq += 1;
        deliver(cx, noticesBetween(prev, snap));
      } catch (e) {
        console.log(`terminus: ${e?.message ?? e}`);
      } finally {
        h.busySince = 0;
      }
    });
  };
  // A primeira cópia liga o motor; a seguinte recebe o retrato que já existe no primeiro tique dela
  // (fora do init: a tela só se repinta de um evento ou de uma tarefa).
  if (!h.snap) run(cx);
  cx.timer.after(0, (cx) => run(cx));
  cx.timer.every(LOOK_MS, (cx) => run(cx));

  async function answerNow(id, answer, cx) {
    const pending = store.shown(id);
    const session = store.session(id);
    if (!pending || !session) return { error: 'não há mais nada pendente nesta sessão' };
    const address = io.term.terminalOf(session);
    if (!address) return { error: 'esta sessão roda fora do Terminus: responda no terminal dela' };
    const sleep = (ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));
    // a pergunta respondida, pelas duas chaves: a do cartão e a do transcript
    const keys = [pending.key, store.transcriptPending(id)?.key].filter(Boolean);
    store.answered(id, { keys, until: Infinity, typing: true });
    const installed = Boolean(await io.fileInfo(io.paths.skill));
    const sr = withSkillReminder({ pending, answer: withHeldMark(pending, answer), lastAt: h.skillRemindedAt.get(id) ?? null, now: Date.now(), installed });
    if (sr.reminded) h.skillRemindedAt.set(id, Date.now());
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
          type: (steps) => io.term.type(address, steps, sleep),
          readTranscript: () => store.transcriptPending(id),
          sleep,
          draftLost: (text, stashed) => {
            // o rascunho nunca se perde: vai para a área de transferência, com um aviso
            try {
              cx.write_to_clipboard(text);
            } catch {}
            onNotice({ kind: 'draft', sessionId: id, stashed: Boolean(stashed) }, cx);
          },
        },
      });
    } catch (e) {
      store.answered(id, null);
      throw e;
    }
    // respondida: o transcript atrasado não traz a pergunta de volta; com erro, o cartão continua
    if (r?.ok) store.answered(id, { keys, until: Date.now() + SETTLE_MS, typing: false });
    else store.answered(id, null);
    run(cx, true);
    return r;
  }

  /** Responde a pendência da sessão; `cx` é um contexto que dura (o do init ou de um spawn). */
  function answer(id, a, cx) {
    const go = () => answerNow(id, a, cx).catch((e) => ({ error: String(e?.message ?? e) }));
    const result = h.typing.then(go, go);
    h.typing = result.catch(() => null);
    return result;
  }

  return { answer };
}
