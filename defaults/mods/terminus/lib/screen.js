// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/screen.mjs), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
// Terminus (09/12): e as telas do Claude Code 2.1.340, que o Electron ainda não lê — as linhas
// marcadas "2.1.340" (abas "Ask  Cor   Fruta   Submit", "Type something else", a múltipla escolha
// com "Space to toggle" e a revisão na aba Submit, com "1. Submit answers").
// O que está desenhado no terminal de uma sessão, lido do console dela pelo
// ajudante Win32 (`terminus-win screen <pid>`). É a fonte que não mente sobre
// "o que o Claude Code está perguntando agora": o transcript às vezes nem tem
// a pergunta pendente (visto em 24/09 numa sessão que recebia mensagens de
// outra sessão enquanto perguntava).
//
// Telas do Claude Code 2.1.281, todas vistas num pseudoterminal:
//  - pergunta (AskUserQuestion): abas "☐ Cor ☐ Fruta ✔ Submit", o texto, as
//    opções "1. …" com descrição, "Type something", rodapé "Enter to select".
//    Na múltipla escolha as opções vêm com "[ ]"/"[✔]" e há uma linha
//    "Submit" sem número;
//  - revisão: "Review your answers" … "Ready to submit your answers?";
//  - permissão: "Do you want to proceed?" (Bash), "Do you want to create x?"
//    (Write), "Do you want to make this edit to x?" (Edit), "Do you want to
//    allow Claude to fetch this content?" (WebFetch) — nem sempre com rodapé;
//  - plano: "Here is Claude's plan:" + o plano + "Would you like to proceed?".
//
// Como se responde (provado): número de opção simples escolhe e avança; na
// múltipla escolha o número marca/desmarca, e o envio é descer até "Submit" +
// Enter; "Type something" e "Tell Claude what to change" são o número, o
// texto e Enter; na revisão e nas permissões, o número.

const OPTION = /^\s*(?:│\s*)?(❯\s*)?(\d{1,2})\.\s+(.+?)\s*$/;
const SEPARATOR = /^\s*[─╌━]{8,}\s*$/;
const DASHED = /^\s*╌{8,}\s*$/;
// O topo de um bloco é a linha contínua; a tracejada (╌) emoldura a prévia de
// um arquivo ou de um plano.
const SOLID = /^\s*[─━]{8,}\s*$/;
// 2.1.340: "Ask · Cor" (uma pergunta) ou "Ask  Cor ✔   Fruta   Submit" (várias)
const NEW_TABS = /^\s*Ask(?:\s+·\s+|\s{2,})\S/;
const TABS = /[☐☒✔]|^\s*Ask(?:\s+·\s+|\s{2,})\S/;
const SUBMIT_ROW = /^\s*(❯\s*)?Submit\s*$/;
const PROMPT = /Do you want|Would you like|want to proceed/i;
const WANTS_TEXT = /tell Claude|Type something/i;

/** @param {string} s */
function hash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const strip = (l) => l.replace(/^\s*│\s?/, '').trim();

/**
 * As opções entre `from` e `to`, com a descrição recuada embaixo, a caixa de
 * marcar (múltipla escolha) e onde está o cursor.
 */
function readOptions(lines, from, to) {
  const opts = [];
  let cursor = -1;
  let submitAt = -1;
  for (let i = from; i < to; i++) {
    const l = lines[i];
    if (SEPARATOR.test(l) || !l.trim()) continue;
    const m = l.match(OPTION);
    if (m && (opts.length === 0 || Number(m[2]) === opts[opts.length - 1].n + 1)) {
      let label = m[3].trim();
      let checked = null;
      const box = label.match(/^\[([ ✔✓x])\]\s*(.*)$/);
      if (box) {
        checked = box[1] !== ' ';
        label = box[2].trim();
      }
      // Voltando (←) a uma pergunta já respondida, a escolhida vem com "✔"
      // depois do rótulo ("2. Verde ✔" — provado no 2.1.282, 25/09)
      let chosen = false;
      const mark = checked == null ? label.match(/^(.*?)\s+✔$/) : null;
      if (mark) {
        chosen = true;
        label = mark[1].trim();
      }
      if (m[1]) cursor = opts.length;
      opts.push({ n: Number(m[2]), label, description: null, checked, chosen });
      continue;
    }
    if (SUBMIT_ROW.test(l)) {
      submitAt = opts.length;
      if (/❯/.test(l)) cursor = submitAt;
      continue;
    }
    const last = opts[opts.length - 1];
    if (last && /^\s{3,}\S/.test(l)) last.description = last.description ? `${last.description} ${strip(l)}` : strip(l);
  }
  return { opts, cursor, submitAt };
}

/**
 * O que o Claude disse logo antes: o último bloco "● …" acima de `top` que
 * não seja uma chamada de ferramenta ("● Write(x)").
 */
function readContext(lines, top) {
  for (let i = top - 1; i >= 0; i--) {
    const l = lines[i];
    if (!/^\s*●\s+/.test(l)) continue;
    const first = l.replace(/^\s*●\s+/, '');
    if (/^[A-Z][\w-]*\(.*\)\s*$/.test(first) || /^(Updated plan|User approved)/.test(first)) continue;
    const out = [first];
    for (let j = i + 1; j < top; j++) {
      const c = lines[j];
      if (!/^\s{2}\S/.test(c) || /^\s*(●|›|⎿|✻|✽)/.test(c)) break;
      out.push(c.trim());
    }
    return out.join(' ').replace(/\s+/g, ' ').trim();
  }
  return null;
}

const toOption = (o) => ({ label: o.label, description: o.description, wantsText: WANTS_TEXT.test(o.label) });

/** @param {string[]} raw linhas visíveis do console */
export function parseScreen(raw) {
  const lines = (raw || []).map((l) => String(l).replace(/\s+$/, ''));
  const lastIdx = (re) => {
    for (let i = lines.length - 1; i >= 0; i--) if (re.test(lines[i])) return i;
    return -1;
  };

  // Revisão das respostas
  const ready = lastIdx(/Ready to submit your answers\?/i);
  if (ready >= 0) {
    const review = lastIdx(/Review your answers/);
    const answers = [];
    // As linhas da pergunta longa vêm com um "│" na frente (" │ ● Assinatura…",
    // tela real do 2.1.282, 25/09): lidas sem tirá-lo, só a pergunta curta
    // aparecia — "só apareceu uma e são 4". A pergunta e a resposta longas
    // quebram em várias linhas: a continuação vai para a última das duas.
    let into = null;
    for (let i = review + 1; i < ready; i++) {
      const t = strip(lines[i]);
      const q = t.match(/^●\s+(.+)$/);
      const a = t.match(/^→\s+(.+)$/);
      const last = answers[answers.length - 1];
      if (q) {
        answers.push({ question: q[1].trim(), answer: null });
        into = 'question';
      } else if (a && last) {
        last.answer = a[1].trim();
        into = 'answer';
      } else if (t && into && last) {
        last[into] = `${last[into] ?? ''} ${t}`.trim();
      } else into = null;
    }
    const { opts } = readOptions(lines, ready + 1, lines.length);
    if (!opts.length) return null;
    const tabsLine = lines.slice(0, ready).reverse().find((l) => TABS.test(l));
    return { kind: 'review', source: 'screen', key: `s-${hash(JSON.stringify(answers))}`, answers, options: opts.map(toOption), tabs: tabsLine ? parseTabs(tabsLine) : [], context: null };
  }

  // Pergunta de opções
  // 2.1.340: a múltipla escolha diz "Space to toggle" e não "Enter to select"; 2.1.341: tudo em minúsculas
  // ("↑/↓ to navigate · enter to select · esc to cancel", visto na prova do notch2, 09/12)
  const footQ = lastIdx(/Enter to select|Space to toggle/i);
  if (footQ >= 0) {
    let tabsAt = -1;
    for (let i = footQ - 1; i >= 0; i--) {
      if (TABS.test(lines[i]) && !OPTION.test(lines[i])) {
        tabsAt = i;
        break;
      }
    }
    if (tabsAt < 0) return null;
    let firstOpt = -1;
    for (let i = tabsAt + 1; i < footQ; i++) {
      if (OPTION.test(lines[i])) {
        firstOpt = i;
        break;
      }
    }
    if (firstOpt < 0) return null;
    const question = lines
      .slice(tabsAt + 1, firstOpt)
      .map(strip)
      .filter(Boolean)
      .join(' ');
    const { opts, cursor, submitAt } = readOptions(lines, firstOpt, footQ);
    const customAt = opts.findIndex((o) => /^Type something(?: else)?\.?$/i.test(o.label)); // 2.1.340: "else"
    const chatAt = opts.findIndex((o) => /^Chat about this$/i.test(o.label));
    const answerOpts = opts.filter((_, i) => i !== customAt && i !== chatAt);
    if (!answerOpts.length) return null;
    // 2.1.340: a revisão é a aba Submit — "Cor:    Azul" acima de "1. Submit answers / 2. Cancel"
    if (NEW_TABS.test(lines[tabsAt]) && opts.some((o) => /^Submit answers$/i.test(o.label))) {
      const answers = lines
        .slice(tabsAt + 1, firstOpt)
        .map((l) => strip(l).match(/^(.+?):\s+(.+)$/))
        .filter(Boolean)
        .map((m) => ({ question: m[1].trim(), answer: m[2].trim() }));
      return { kind: 'review', source: 'screen', key: `s-${hash(JSON.stringify(answers))}`, answers, options: opts.map(toOption), tabs: parseTabs(lines[tabsAt]), context: null };
    }
    const multiSelect = answerOpts.some((o) => o.checked != null);
    const chosenAt = answerOpts.findIndex((o) => o.chosen);
    const tabs = parseTabs(lines[tabsAt]);
    let top = tabsAt;
    while (top > 0 && !SOLID.test(lines[top - 1])) top--;
    return {
      kind: 'question',
      source: 'screen',
      key: `s-${hash(question + '|' + answerOpts.map((o) => o.label).join('|') + '|' + tabs.map((t) => t.label + t.done).join(','))}`,
      tabs,
      question,
      multiSelect,
      options: answerOpts.map((o) => ({ label: o.label, description: o.description, checked: o.checked })),
      // a resposta que ela já tem (voltou a uma pergunta respondida): o índice, ou null
      chosen: chosenAt >= 0 ? chosenAt : null,
      customIndex: customAt >= 0 ? opts[customAt].n : null,
      // Múltipla escolha: em que linha está o cursor e em que linha está o
      // "Submit" (as linhas numeradas, na ordem, e o Submit depois delas).
      cursor,
      submitAt,
      context: readContext(lines, Math.max(0, top - 1)),
    };
  }

  // Permissão ou plano: o pedido seguido das opções, com ou sem rodapé
  let prompt = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (PROMPT.test(lines[i]) && lines.slice(i + 1, i + 3).some((l) => OPTION.test(l))) {
      prompt = i;
      break;
    }
  }
  if (prompt < 0) return null;
  const { opts } = readOptions(lines, prompt + 1, lines.length);
  if (!opts.length) return null;
  let top = prompt;
  while (top > 0 && !SOLID.test(lines[top - 1])) top--;
  const title = lines[prompt].trim();

  const isPlan = /plan/i.test(title) || lines.slice(Math.max(0, top - 40), prompt).some((l) => /Here is Claude's plan/i.test(l));
  if (isPlan) {
    // O plano fica entre as duas linhas tracejadas acima do pedido.
    const end = (() => {
      for (let i = prompt - 1; i >= 0; i--) if (DASHED.test(lines[i])) return i;
      return -1;
    })();
    let start = -1;
    for (let i = end - 1; i >= 0; i--) {
      if (DASHED.test(lines[i])) {
        start = i;
        break;
      }
    }
    const plan = start >= 0 && end > start ? lines.slice(start + 1, end).map((l) => l.replace(/^\s/, '')) : [];
    return {
      kind: 'plan',
      source: 'screen',
      key: `s-${hash(title + '|' + plan.join('|'))}`,
      title,
      plan: plan.join('\n'),
      options: opts.map(toOption),
      context: null,
    };
  }

  const detail = lines
    .slice(top, prompt)
    .filter((l) => l.trim() && !SEPARATOR.test(l))
    .map((l) => l.trim())
    .slice(0, 10);
  // A chamada da ferramenta aparece logo acima: "● Bash(npm test)".
  let tool = null;
  for (let i = top - 1; i >= Math.max(0, top - 6); i--) {
    const m = lines[i].match(/^\s*●\s+([A-Z][\w-]*)\((.*)\)\s*$/);
    if (m) {
      tool = { name: m[1], arg: m[2] };
      break;
    }
  }
  return {
    kind: 'permission',
    source: 'screen',
    key: `s-${hash(title + '|' + detail.join('|'))}`,
    title,
    tool: tool?.name ?? null,
    detail: tool?.arg ?? detail[1] ?? detail[0] ?? '',
    preview: detail,
    options: opts.map(toOption),
    context: readContext(lines, Math.max(0, top - 1)),
  };
}

/** "←  ☒ Cor  ☐ Fruta  ✔ Submit  →" → abas, com a atual e as feitas. */
function parseTabs(line) {
  const out = [];
  // 2.1.340: "Ask  Cor ✔   Fruta   Submit" — o ✔ depois do nome é a respondida
  if (NEW_TABS.test(line)) {
    for (const part of line.replace(/^\s*Ask/, '').split(/\s+·\s+|\s{2,}/)) {
      const label = part.replace(/\s*✔\s*$/, '').trim();
      if (label) out.push({ label, done: /✔\s*$/.test(part), submit: label === 'Submit' });
    }
    return out;
  }
  const re = /([☐☒✔])\s+([^☐☒✔←→]+?)(?=\s{2,}|\s*[☐☒✔←→]|\s*$)/g;
  let m;
  while ((m = re.exec(line))) {
    const label = m[2].trim();
    if (!label) continue;
    out.push({ label, done: m[1] === '☒', submit: m[1] === '✔' });
  }
  return out;
}

const clean = (t) => String(t ?? '').replace(/[\r\n]+/g, ' ').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim().slice(0, 2000);

/**
 * Teclas para responder o que a tela mostra agora.
 *  - `{ option }`: o número (na pergunta simples escolhe e avança);
 *  - `{ options: [...] }`: múltipla escolha — marca/desmarca pelo número o que
 *    difere, desce até "Submit" e dá Enter;
 *  - `{ text }` na pergunta: "Type something", o texto, Enter;
 *  - `{ option, text }` em plano/permissão: a opção que pede texto ("Tell
 *    Claude what to change"), o texto, Enter.
 */
export function screenAnswerSteps(p, answer) {
  if (!p) return null;
  const text = clean(answer?.text);
  if (p.kind === 'question' && p.multiSelect) {
    const want = new Set(Array.isArray(answer?.options) ? answer.options : []);
    if (!want.size || p.submitAt < 0 || p.cursor < 0) return null;
    const steps = [];
    p.options.forEach((o, i) => {
      if (!!o.checked !== want.has(i)) steps.push({ text: String(i + 1), wait: 500 });
    });
    for (let k = p.cursor; k < p.submitAt; k++) steps.push({ key: 'down', wait: 200 });
    steps.push({ key: 'enter', wait: 900 });
    return steps;
  }
  if (Number.isInteger(answer?.option) && answer.option >= 0 && answer.option < p.options.length) {
    const opt = p.options[answer.option];
    if (opt.wantsText) {
      if (!text) return null;
      return [{ text: String(answer.option + 1), wait: 900 }, { text, wait: 300 }, { key: 'enter', wait: 900 }];
    }
    return [{ text: String(answer.option + 1), wait: 900 }];
  }
  if (p.kind === 'question' && p.customIndex && text) {
    return [{ text: String(p.customIndex), wait: 700 }, { text, wait: 300 }, { key: 'enter', wait: 900 }];
  }
  return null;
}

// O rodapé do prompt diz o modo de permissão AGORA ("⏵⏵ auto mode on",
// "⏸ plan mode on", "⏵⏵ accept edits on", "⏸ manual mode on"…); o
// transcript só o grava quando você manda uma mensagem. Só as últimas linhas:
// o mesmo texto no meio da conversa não é o rodapé.
const MODE_LINE = /(?:⏵⏵|⏸)\s*([a-z][a-z' ]*?)\s+on\b/i;
const MODE_WORDS = [
  ['plan', 'plan'],
  ['accept', 'acceptEdits'],
  ['bypass', 'bypassPermissions'],
  ['auto', 'auto'],
  ['manual', 'default'],
  ['default', 'default'],
  ["don't ask", 'dontAsk'],
  ['dont ask', 'dontAsk'],
];

/** @param {string[]} raw */
export function screenMode(raw) {
  const tail = raw.filter((l) => l.trim()).slice(-4);
  for (let i = tail.length - 1; i >= 0; i--) {
    const m = tail[i].match(MODE_LINE);
    if (!m) continue;
    const t = m[1].toLowerCase();
    const hit = MODE_WORDS.find(([w]) => t.includes(w));
    if (hit) return hit[1];
  }
  return null;
}

/**
 * O Claude Code tentando de novo por um erro da API (29/09, num incidente do
 * Claude): a linha "API Error … · Retrying in 5 seconds… (attempt 3/10)" só
 * aparece na tela — o transcript só recebe o erro quando ele desiste.
 * @param {string[]} raw
 * @returns {{ text: string, attempt: number | null, of: number | null, status: number | null } | null}
 */
export function apiRetry(raw) {
  const lines = raw.filter((l) => l.trim()).slice(-14);
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (!/Retrying in\s+\d+/i.test(l) || !/API Error|overloaded|rate limit|timed out|connection/i.test(l)) continue;
    const a = /attempt\s+(\d+)\s*\/\s*(\d+)/i.exec(l);
    const code = /API Error[:\s(]*(\d{3})\b/i.exec(l);
    const text = l.replace(/^[\s⎿│]+/, '').replace(/\s*·\s*Retrying in.*$/i, '').trim().slice(0, 160);
    return { text, attempt: a ? Number(a[1]) : null, of: a ? Number(a[2]) : null, status: code ? Number(code[1]) : null };
  }
  return null;
}
