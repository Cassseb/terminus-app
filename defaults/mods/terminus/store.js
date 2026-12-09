// Terminus: o relógio do painel. A cada 2 s o motor (engine.js) relê o que
// mudou e entrega o retrato novo à tela. Um tique só por vez: se um demora, o
// próximo espera. Daqui também sai a resposta do cartão: ela é digitada na aba
// da sessão (term.js), com as travas do Terminus em Electron (lib/answer.js).

import { createStore } from './engine.js';
import { createIo } from './io.js';
import { parseScreen } from './lib/screen.js';
import { answerPending, withHeldMark, withSkillReminder, SETTLE_MS } from './lib/answer.js';

const TICK_MS = 2000;

/**
 * Liga o motor; `onSnapshot(snap, cx)` recebe cada retrato e `onNotice(notice, cx)` os avisos
 * (o rascunho que não voltou à caixa). Devolve `answer(sessionId, answer)`.
 */
export function start(cx, onSnapshot, onNotice = () => {}) {
  const io = createIo();
  const store = createStore(io);
  let busy = false;
  const run = (cx) => {
    if (busy) return;
    busy = true;
    cx.spawn(async (cx) => {
      try {
        onSnapshot(await store.tick(Date.now()), cx);
      } catch (e) {
        console.log(`terminus: ${e?.message ?? e}`);
      } finally {
        busy = false;
      }
    });
  };
  run(cx);
  cx.timer.every(TICK_MS, (cx) => run(cx));

  // Uma digitação por vez em qualquer aba: duas respostas nunca se intercalam tecla a tecla.
  let typing = Promise.resolve();
  /** Quando cada sessão levou o lembrete da skill das perguntas pela última vez. */
  const skillRemindedAt = new Map();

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
    run(cx);
    return r;
  }

  /** Responde a pendência da sessão; `cx` é um contexto que dura (o do init ou de um spawn). */
  function answer(id, a, cx) {
    const go = () => answerNow(id, a, cx).catch((e) => ({ error: String(e?.message ?? e) }));
    const result = typing.then(go, go);
    typing = result.catch(() => null);
    return result;
  }

  return { answer };
}
