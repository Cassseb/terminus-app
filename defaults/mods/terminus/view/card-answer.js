// A parte pura do cartão de resposta (view/card.js): montar as respostas que o answerPending
// (lib/answer.js) espera, a linha do "Perguntas para você", e as contas de texto do
// PendingCard.tsx do Terminus em Electron. Sem import de "gpui-kit", para rodar no Node
// (terminus-tests/card.test.mjs). Os textos na tela ficam em texts.js (T.card).

// ── As respostas: os mesmos objetos que o PendingCard.tsx manda ─────────────
/** @param {string} key @param {number} option */
export const answerOption = (key, option) => ({ key, option });
/** Múltipla escolha da tela: os índices marcados, em ordem. */
export const answerOptions = (key, set) => ({ key, options: sortedNumbers(set) });
export const answerText = (key, text) => ({ key, text });
/** Plano e permissão: a opção que pede texto ("Tell Claude what to change"), mais o texto. */
export const answerOptionText = (key, option, text) => ({ key, option, text });
/** Andar entre as perguntas sem responder: -1 volta uma, +1 segue uma. */
export const answerNav = (key, nav) => ({ key, nav });
/** Todas as perguntas de uma chamada: o que não foi marcado vai como a opção 0 (como o tsx). */
export const answerList = (key, picked) => ({ key, answers: picked.map((x) => x ?? { option: 0 }) });

/** Os índices de um Set em ordem numérica (o .sort() do JS sem função ordena como texto: 10 antes de 2). */
export const sortedNumbers = (set) => [...set].sort((a, b) => a - b);

/** Um novo Set com o índice marcado ou desmarcado. */
export function toggled(set, i) {
  const n = new Set(set);
  if (n.has(i)) n.delete(i);
  else n.add(i);
  return n;
}

// ── Opções ──────────────────────────────────────────────────────────────────
// "(Recomendada)" no fim do rótulo vira uma etiqueta; o Claude Code também escreve "(Recommended)".
const REC = /\s*\((?:Recomendad[oa]|Recommended)\)\s*$/i;
export const isRecommended = (label) => REC.test(String(label ?? ""));
export const stripRecommended = (label) => String(label ?? "").replace(REC, "");

// Como a opção vai na resposta: como o Claude escreveu (a) … ou 1. …).
export const optionText = (o) => `${o.letter ? `${o.letter.toLowerCase()})` : `${o.n}.`} ${o.label}`;

/**
 * Múltipla escolha numa resposta escrita: as opções marcadas são as que estão no texto da
 * resposta; marcar acrescenta ", a) …", desmarcar tira só a dela — o que a pessoa escreveu
 * à mão fica.
 */
export function marked(options, answer) {
  return new Set(options.map((o, i) => (String(answer ?? "").includes(optionText(o)) ? i : -1)).filter((i) => i >= 0));
}
export function toggleOption(options, answer, oi) {
  const a = String(answer ?? "");
  const t = optionText(options[oi]);
  if (a.includes(t)) return a.replace(`, ${t}`, "").replace(`${t}, `, "").replace(t, "").trim();
  return a.trim() ? `${a.trim()}, ${t}` : t;
}

/** A resposta de uma pergunta escrita de múltipla escolha: as marcadas numa linha, "a) …, c) …". */
export const markedLine = (options, set) => sortedNumbers(set).map((i) => optionText(options[i])).join(", ");

/**
 * A resposta de um fim de turno com várias perguntas: UMA linha, "1) Sim · 2) a) … · 3) a) …, c) …",
 * no número que o Claude deu (ou na posição). Pergunta sem resposta fica de fora; nenhuma → null.
 * @param {Array<{ n?: number | null }>} qs
 * @param {string[]} answers
 */
export function replyLine(qs, answers) {
  const parts = qs
    .map((q, i) => {
      const a = String(answers[i] ?? "").trim();
      return a ? `${q.n ?? i + 1}) ${a}` : null;
    })
    .filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

// ── Texto ───────────────────────────────────────────────────────────────────
/** Os últimos parágrafos que cabem em `max` letras (o que o Claude disse antes de perguntar). */
export function tailParas(text, max = 900) {
  const paras = String(text ?? "").split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  const kept = [];
  let size = 0;
  for (let i = paras.length - 1; i >= 0; i--) {
    if (size + paras[i].length > max && kept.length) break;
    kept.unshift(paras[i]);
    size += paras[i].length;
  }
  return { text: kept.join("\n\n"), trimmed: kept.length < paras.length };
}

/** Uma pendência antiga (sem a lista de perguntas): o último parágrafo é a pergunta, o resto o contexto. */
export function splitDecision(text, maxContext = 900) {
  const paras = String(text ?? "").trim().split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const question = paras.pop() ?? "";
  const kept = [];
  let size = 0;
  for (let i = paras.length - 1; i >= 0; i--) {
    if (size + paras[i].length > maxContext && kept.length) break;
    kept.unshift(paras[i]);
    size += paras[i].length;
  }
  return { question, context: kept.join("\n\n"), trimmed: kept.length < paras.length };
}

/** As perguntas do `reply`: as da lista, ou (pendência antiga) uma só tirada do texto. */
export function replyQuestions(p) {
  const legacy = !p.questions?.length;
  if (legacy) {
    const d = splitDecision(p.text);
    return {
      legacy,
      qs: [{ n: null, question: d.question, context: "", options: p.options ?? [], yesNo: p.yesNo ?? !(p.options ?? []).length }],
      intro: d.context,
      outro: "",
    };
  }
  return { legacy, qs: p.questions, intro: p.intro ?? "", outro: p.outro ?? "" };
}

// ── A sequência de perguntas (as etapas da tela) ───────────────────────────
// A mesma pergunta chega com textos um pouco diferentes (a etapa, a revisão, o transcript com
// markdown, a linha cortada): vale a igual e, na falta, a única cujo começo bate.
export const qkey = (t) => String(t ?? "").replace(/[*`_~]/g, "").replace(/[│\s]+/g, " ").trim().toLowerCase();
export function sameStart(a, b) {
  const x = qkey(a);
  const y = qkey(b);
  const n = Math.min(x.length, y.length, 60);
  return n >= 12 && x.slice(0, n) === y.slice(0, n);
}
export function findQuestion(entries, q) {
  const exact = entries.find(([, k]) => qkey(k) === qkey(q));
  if (exact) return exact[0];
  const loose = entries.filter(([, k]) => sameStart(k, q));
  return loose.length === 1 ? loose[0][0] : undefined;
}
/**
 * O que o cartão aprende de uma sequência enquanto você responde: a pergunta de cada etapa
 * (`q`, por índice) e a resposta de cada pergunta (`a`, por texto). A tela só mostra uma
 * pergunta por vez, e a resposta de uma etapa que passou só reaparece voltando a ela ou na revisão.
 * @returns {{ q: Record<number, string>, a: Record<string, string> }}
 */
export const newSeq = () => ({ q: {}, a: {} });
/** A resposta que se deu a esta pergunta (pelo cartão ou lida na revisão). */
export function recall(seq, q) {
  const k = findQuestion(Object.keys(seq.a).map((x) => [x, x]), q);
  return k != null ? seq.a[k] : undefined;
}

/**
 * Em que etapa a pergunta da tela está: a da pergunta já vista; senão, a primeira sem resposta
 * (é para lá que o terminal vai depois de cada resposta). Anota em `seq` a etapa e a escolhida.
 * @returns {{ qtabs: any[], active: number, allDone: boolean }}
 */
export function screenStep(p, seq) {
  const qtabs = (p.tabs ?? []).filter((t) => !t.submit);
  const seen = findQuestion(Object.entries(seq.q), p.question);
  const firstOpen = qtabs.findIndex((t) => !t.done);
  const active = seen != null ? Number(seen) : p.chosen == null && firstOpen >= 0 ? firstOpen : -1;
  if (active >= 0) seq.q[active] = p.question;
  if (p.chosen != null && p.options[p.chosen]) seq.a[p.question] = p.options[p.chosen].label;
  return { qtabs, active, allDone: qtabs.length > 1 && qtabs.every((t) => t.done) };
}

/** A revisão diz a ordem e as respostas: vale para quando se voltar a uma etapa. */
export function learnReview(p, seq) {
  p.answers.forEach((a, i) => {
    seq.q[i] = a.question;
    if (a.answer) seq.a[a.question] = a.answer;
  });
}

// ── Permissão e plano: os rótulos do Claude Code em português ──────────────
// Cada um dá [chave de T.card.perm, argumento]; a tela traduz. Sem acerto: o rótulo original.
const PERM_LABELS = [
  [/^yes$/i, "yes"],
  [/^yes, and don.t ask again for (.+)$/i, "yesDontAsk", (m) => m[1]],
  [/^yes, and always allow access to/i, "yesFolder"],
  [/^yes, allow all edits|^yes, and switch to accept edits/i, "yesEdits"],
  [/^no$/i, "no"],
  // o Antigravity CLI
  [/^yes, run command$/i, "yes"],
  [/^yes, and always allow in this conversation/i, "yesConversation"],
  [/^yes, and always allow.*\(persist to settings\.json\)$/i, "yesAlways"],
  [/^yes, (allow|apply|proceed)\b/i, "yes"],
  [/^no, cancel$/i, "no"],
];
/** @returns {[string, string | undefined] | null} */
export function permLabelKey(label) {
  for (const [re, key, arg] of PERM_LABELS) {
    const m = String(label ?? "").match(re);
    if (m) return [key, arg ? arg(m) : undefined];
  }
  return null;
}

const PLAN_LABELS = [
  [/^yes, auto-accept edits/i, "autoAccept"],
  [/^yes, manually approve/i, "manual"],
  [/^yes, and bypass/i, "bypass"],
  [/^yes/i, "yes"],
];
export function planLabelKey(label) {
  const hit = PLAN_LABELS.find(([re]) => re.test(String(label ?? "")));
  return hit ? hit[1] : null;
}

/** O pedido da permissão: [chave de T.card.permTitle, argumento] ou null (fica o original). */
export function permTitleKey(title) {
  const t = String(title ?? "");
  let m;
  if (/^Do you want to proceed\?$/i.test(t) || /^Run this command\?$/i.test(t)) return ["run", undefined];
  if ((m = t.match(/^Do you want to create (.+)\?$/i))) return ["create", m[1]];
  if ((m = t.match(/^Do you want to make this edit to (.+)\?$/i))) return ["edit", m[1]];
  if (/^Do you want to allow Claude to fetch this content\?$/i.test(t)) return ["fetch", undefined];
  return null;
}

// ── O erro da API (o reply com `error`) ────────────────────────────────────
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, "0");
function clock24(h, m, ampm) {
  let hh = Number(h) % 12;
  if (/pm/i.test(ampm)) hh += 12;
  return `${pad(hh)}:${pad(Number(m ?? 0))}`;
}

/** A hora do reset no texto do Claude Code: "resets 9:10pm (…)" → { time: "21:10", date: null }. */
export function resetWhen(text) {
  const m = /resets\s+(?:([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(String(text ?? ""));
  if (!m) return null;
  const month = m[1] ? MONTHS[m[1].toLowerCase()] : null;
  return { time: clock24(m[3], m[4], m[5]), date: month ? `${pad(m[2])}/${pad(month)}` : null };
}

/**
 * O motivo do erro e o que dá para fazer, sem texto: `kind` escolhe o texto em T.card.api;
 * `action` é "retry" (mandar "continue"), "compact" (/compact) ou null.
 * @param {{ code?: string | null, status?: number | null, text?: string | null }} e
 * @returns {{ kind: string, when: { time: string, date: string | null } | null, action: "retry" | "compact" | null }}
 */
export function describeApiError(e) {
  const code = e?.code ?? null;
  const status = e?.status ?? null;
  const text = String(e?.text ?? "").trim();
  if (code === "rate_limit" || status === 429) {
    const kind = /weekly/i.test(text) ? "rateWeek" : /session/i.test(text) ? "rateSession" : "rate";
    return { kind, when: resetWhen(text), action: "retry" };
  }
  if (code === "authentication_failed" || /login expired|\/login/i.test(text)) return { kind: "auth", when: null, action: null };
  if (/prompt is too long|too long/i.test(text)) return { kind: "long", when: null, action: "compact" };
  if (status === 529 || /overloaded/i.test(text)) return { kind: "overloaded", when: null, action: "retry" };
  if (/can.t reach the api|ENOTFOUND|ECONNREFUSED|ETIMEDOUT/i.test(text)) return { kind: "offline", when: null, action: "retry" };
  if (/mid-response|stopped arriving|no response from api/i.test(text)) return { kind: "dropped", when: null, action: "retry" };
  return { kind: "generic", when: null, action: "retry" };
}
