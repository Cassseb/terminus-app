// Terminus: responder pelo teclado. O comando "terminus.answer-N" (N de 1 a 9; num atalho do
// keys.json, "alt-1": "terminus:answer-1") escolhe a opção N da primeira pergunta aberta que se
// responde por aqui, como o clique no cartão faria. Só as perguntas de uma escolha: a múltipla
// escolha, o texto livre e as várias perguntas ficam no cartão.
import { answerOption, answerList, answerText, optionText } from './view/card-answer.js';

/**
 * A sessão e a resposta para a opção `n` (1 = a primeira), ou null quando não há o que responder assim.
 * @returns {{ sessionId: string, answer: any } | null}
 */
export function answerByNumber(snap, n) {
  const s = (snap?.sessions ?? []).find((x) => x.pending && x.where?.canAnswer !== false);
  if (!s || !Number.isInteger(n) || n < 1) return null;
  const p = s.pending;
  const i = n - 1;
  const opts = p.options ?? [];
  // da tela: a pergunta de uma escolha, a permissão, o plano e a revisão — o número da opção
  if (p.source === 'screen' && !p.multiSelect && i < opts.length && !opts[i].wantsText) return { sessionId: s.id, answer: answerOption(p.key, i) };
  // do transcript, uma pergunta só de uma escolha
  const qs = p.questions ?? [];
  if (p.kind === 'question' && p.source !== 'screen' && qs.length === 1 && !qs[0].multiSelect && i < (qs[0].options?.length ?? 0)) {
    return { sessionId: s.id, answer: answerList(p.key, [{ option: i }]) };
  }
  // o "Perguntas para você" de uma pergunta com opções: a linha que o cartão mandaria
  if (p.kind === 'reply' && qs.length === 1 && !qs[0].multi && i < (qs[0].options?.length ?? 0)) {
    return { sessionId: s.id, answer: answerText(p.key, optionText(qs[0].options[i])) };
  }
  return null;
}
