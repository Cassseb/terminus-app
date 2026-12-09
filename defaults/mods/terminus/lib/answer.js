// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/answer.mjs), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
// Responder uma pendência pelo teclado da sessão. Separado do processo
// principal para o mesmo código rodar no app e no teste de ponta a ponta: quem
// lê a tela, digita e lê o transcript vem de fora (`io`).
import { answerSteps } from './pending.js';
import { screenAnswerSteps } from './screen.js';
import { guardedType, keepDraft } from './actions.js';

export const DRAFT_ERROR = 'há um rascunho seu no terminal que não dá para guardar e devolver igual (várias linhas ou algo colado) — envie ou apague lá e responda de novo (não digitei nada)';

/**
 * A tela diz em que pergunta o terminal está; o transcript, quando tem a
 * chamada, traz TODAS as perguntas. Com os dois, o cartão mostra todas e a
 * resposta vai uma por uma, conferida na tela.
 */
export function mergePending(screen, transcript) {
  if (screen?.kind === 'review') return mergeReview(screen, transcript);
  if (screen?.kind !== 'question' || transcript?.kind !== 'question' || transcript.source === 'screen') return screen;
  const current = questionIndex(transcript.questions, screen.question);
  if (current < 0) return screen;
  // O contexto do transcript é o texto inteiro do turno; o da tela, só o que
  // coube acima da pergunta.
  const context = (transcript.context?.length ?? 0) >= (screen.context?.length ?? 0) ? transcript.context : screen.context;
  return { ...transcript, source: 'merged', current, tabs: screen.tabs, context: context ?? null };
}

// O lembrete da skill das perguntas: de vez em quando (no máximo uma vez a cada
// 30 min por sessão), respondendo a VÁRIAS perguntas que não vieram no formato
// da skill znotch-perguntas, a resposta leva uma linha que cita a skill — é o
// que faz o Claude voltar ao formato (28/09: 5 perguntas, e o cartão levou 2).
export const SKILL_REMINDER_EVERY_MS = 30 * 60e3;
export const SKILL_REMINDER = '(lembrete do Terminus: faça as próximas perguntas no formato da skill terminus-perguntas)';
/**
 * @param {{ pending: any, answer: any, lastAt: number | null, now: number, installed: boolean }} o
 * @returns {{ answer: any, reminded: boolean }}
 */
export function withSkillReminder({ pending, answer, lastAt, now, installed }) {
  const due =
    installed &&
    pending?.kind === 'reply' &&
    pending.format !== 'skill' &&
    (pending.questions?.length ?? 0) >= 2 &&
    typeof answer?.text === 'string' &&
    answer.text.trim() !== '' &&
    now - (lastAt ?? 0) >= SKILL_REMINDER_EVERY_MS;
  return due ? { answer: { ...answer, text: `${answer.text} · ${SKILL_REMINDER}` }, reminded: true } : { answer, reminded: false };
}

// A resposta às perguntas de antes (que outro turno atropelou, `held`) chega
// depois de outro assunto: sem a marca, o Claude não saberia a que ela responde.
// A skill znotch-perguntas cita essa marca.
export const HELD_MARK = '(respostas às suas perguntas de antes)';
export function withHeldMark(pending, answer) {
  if (!pending?.held || typeof answer?.text !== 'string' || !answer.text.trim()) return answer;
  return { ...answer, text: `${HELD_MARK} ${answer.text}` };
}

// Quanto tempo, depois de uma resposta, o transcript ainda pode estar atrasado.
export const SETTLE_MS = 15_000;

/**
 * O que o cartão mostra logo depois de uma resposta ("quando eu respondo ele
 * aumenta, diminui e volta", 25/09). Enquanto a resposta é digitada, o cartão
 * fica como estava: a tela passa por cada etapa, e o cartão mudava de tamanho
 * a cada uma. Depois, o transcript ainda mostra a pergunta respondida por um
 * instante (o Claude Code grava a resposta logo depois), e ela voltava ao
 * cartão — às vezes com todas as perguntas de uma vez. Até o prazo acabar, a
 * pergunta respondida só volta se a TELA a mostrar; a próxima etapa ou outra
 * pergunta na tela aparece na hora.
 * @param {{ previous: any, result: any, onScreen: any, answered: { keys: string[], until: number, typing: boolean } | null, now: number }} o
 */
export function afterAnswer({ previous, result, onScreen, answered, now }) {
  if (!answered) return result;
  if (answered.typing) return previous ?? result;
  if (now >= answered.until || onScreen) return result;
  return result && answered.keys.includes(result.key) ? null : result;
}

/**
 * Qual das perguntas do transcript é a da tela. A tela mostra o texto já
 * formatado, sem os ** e as crases que o transcript guarda (25/09: das 14
 * perguntas respondidas pelo notch, só 2 se juntaram ao transcript), e pode
 * cortá-lo: vale a igual sem a marcação e, na falta, a única cujo começo bate.
 * @param {Array<{ question: string }>} questions
 * @param {string} text
 */
export function questionIndex(questions, text) {
  const exact = questions.findIndex((q) => bare(q.question) === bare(text));
  if (exact >= 0) return exact;
  const loose = questions.flatMap((q, i) => (sameStart(q.question, text) ? [i] : []));
  return loose.length === 1 ? loose[0] : -1;
}

/**
 * A revisão lida da tela só tem o que coube nela: uma revisão longa num
 * terminal baixo rola para cima. As perguntas vêm do transcript, todas e em
 * ordem; a resposta, da tela quando aparece nela (null quando rolou — o
 * cartão completa com o que se respondeu por ele).
 */
function mergeReview(screen, transcript) {
  if (transcript?.kind !== 'question' || transcript.source === 'screen' || !transcript.questions?.length) return screen;
  const qs = transcript.questions;
  if (screen.answers.length >= qs.length) return screen;
  const used = new Set();
  const answers = qs.map((q) => {
    const k = screen.answers.findIndex((a, i) => !used.has(i) && sameStart(a.question, q.question));
    if (k < 0) return { question: q.question, answer: null };
    used.add(k);
    return { question: q.question, answer: screen.answers[k].answer };
  });
  // uma resposta da tela que não é de nenhuma destas: a revisão é de outra pergunta
  if (used.size < screen.answers.length) return screen;
  return { ...screen, answers };
}

/** O texto da tela pode vir cortado (a linha quebra ou a tela corta): basta o começo bater. */
export function sameStart(a, b) {
  const x = bare(a);
  const y = bare(b);
  const n = Math.min(x.length, y.length, 60);
  return n >= 12 && x.slice(0, n) === y.slice(0, n);
}

export const norm = (t) => String(t ?? '').replace(/[│\s]+/g, ' ').trim().toLowerCase().slice(0, 80);
// sem a marcação do markdown, que a tela já mostra formatada
const bare = (t) => norm(String(t ?? '').replace(/[*`_~]/g, ''));

/**
 * @param {{
 *   readScreen: () => Promise<{ ok: boolean, pending: any }>,
 *   type: (steps: any[]) => Promise<{ ok?: boolean, error?: string }>,
 *   readTranscript: () => any,
 *   sleep: (ms: number) => Promise<void>,
 * }} io
 */
async function waitScreenChange(io, key, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    await io.sleep(300);
    const now = await io.readScreen();
    if (now.ok && (!now.pending || now.pending.key !== key)) return true;
  }
  return false;
}

/**
 * Várias perguntas (ou múltipla escolha): uma por vez. Antes de cada uma, lê
 * a tela e confere que o terminal está naquela pergunta; depois, espera a tela
 * mudar. Na revisão, envia.
 */
async function answerSequence(io, pending, answers) {
  for (let round = 0; round < pending.questions.length * 2 + 3; round++) {
    const now = await io.readScreen();
    if (!now.ok) return { error: 'não consegui ler a tela do terminal' };
    const p = now.pending;
    if (!p) return { ok: true };
    let steps;
    if (p.kind === 'review') steps = [{ text: '1', wait: 900 }];
    else if (p.kind === 'question') {
      const i = questionIndex(pending.questions, p.question);
      if (i < 0) return { error: 'o terminal mostra outra pergunta — confira lá' };
      steps = screenAnswerSteps(p, answers[i]);
    } else return { ok: true }; // as perguntas acabaram e o Claude seguiu
    if (!steps) return { error: 'uma das respostas precisa ser dada no terminal' };
    const t = await io.type(steps);
    if (!t.ok) return { error: t.error ?? 'não consegui digitar no terminal' };
    if (!(await waitScreenChange(io, p.key, 5000))) return { error: 'o terminal não aceitou a resposta — confira lá' };
  }
  return { error: 'as respostas não terminaram — confira no terminal' };
}

/**
 * @param {{ pending: any, answer: any, io: any, confirmMs?: number }} o
 * @returns {Promise<{ ok?: boolean, error?: string }>}
 */
export async function answerPending({ pending, answer, io, confirmMs = 8000 }) {
  if (!pending) return { error: 'não há mais nada pendente nesta sessão' };
  if (answer?.key !== pending.key) return { error: 'a pergunta mudou — confira de novo' };

  // Andar entre as perguntas de uma sequência (← e →) sem responder nada:
  // voltar para ver e trocar uma resposta, ou seguir (pedido do dono, 25/09:
  // "não consigo voltar e alterar e nem ver o que respondi"). Provado no
  // 2.1.282: ← volta à anterior, que mostra a escolhida com "✔"; → vai à próxima.
  if (Number.isInteger(answer?.nav) && answer.nav !== 0) {
    const inSequence = (pending.kind === 'question' || pending.kind === 'review') && (pending.source === 'screen' || pending.source === 'merged');
    if (!inSequence) return { error: 'aqui não há outras perguntas para onde ir' };
    const steps = Array.from({ length: Math.min(12, Math.abs(answer.nav)) }, () => ({ key: answer.nav < 0 ? 'left' : 'right', wait: 250 }));
    const t = await io.type(steps);
    if (!t.ok) return { error: t.error ?? 'não consegui digitar no terminal' };
    return (await waitScreenChange(io, pending.key, 3000)) ? { ok: true } : { error: 'o terminal não mudou de pergunta — confira lá' };
  }

  const isSequence =
    pending.kind === 'question' && Array.isArray(pending.questions) && (pending.source === 'merged' || pending.questions.length > 1 || pending.questions.some((q) => q.multiSelect));
  if (isSequence) return answerSequence(io, pending, answer.answers ?? []);

  const steps = pending.source === 'screen' ? screenAnswerSteps(pending, answer) : answerSteps(pending, answer);
  if (!steps) return { error: 'esta resposta precisa ser dada no terminal' };
  // A resposta de fim de turno vai na caixa do prompt: se você já estava
  // escrevendo ali, digitar junto mandaria o seu rascunho com a resposta
  // grudada ("ele completa minha escrita com o que respondi e manda", 25/09).
  // Agora o rascunho é guardado, a resposta vai sozinha e o rascunho volta
  // sem enviar (keepDraft); a guarda da 1ª letra continua embaixo.
  if (pending.kind === 'reply' && io.readLines) {
    const text = steps.find((s) => typeof s.text === 'string')?.text ?? '';
    const lineIo = { readScreen: io.readLines, type: io.type, sleep: io.sleep, draftLost: io.draftLost };
    const g = await keepDraft(lineIo, async () => {
      const first = await guardedType(text, lineIo);
      if (!first.ok) return first;
      const t = await io.type([{ key: 'enter' }]);
      return t.ok ? { ok: true } : { error: t.error ?? 'não consegui digitar no terminal' };
    });
    if (g.retry) return { error: /rascunho/.test(g.reason ?? '') ? DRAFT_ERROR : `o terminal não está pronto: ${g.reason} — confira lá` };
    if (!g.ok) return { error: g.error ?? 'não consegui digitar no terminal' };
  } else {
    const t = await io.type(steps);
    if (!t.ok) return { error: t.error ?? 'não consegui digitar no terminal' };
  }

  // Confirma: a pendência sumiu (ou mudou) — pela tela quando veio dela, pelo
  // transcript no resto.
  const t0 = Date.now();
  while (Date.now() - t0 < confirmMs) {
    await io.sleep(400);
    let now;
    if (pending.source === 'screen') {
      const r = await io.readScreen();
      now = r.ok ? r.pending : pending; // tela que não se deixou ler: ainda pendente
    } else now = io.readTranscript();
    if (!now || now.key !== pending.key) return { ok: true };
  }
  return { error: 'digitei, mas o Claude Code não registrou — confira no terminal' };
}
