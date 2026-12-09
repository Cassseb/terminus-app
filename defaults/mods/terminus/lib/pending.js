// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/pending.mjs), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
// O que uma sessão está esperando de você, lido do fim do transcript:
//  - question:   uma chamada de AskUserQuestion ainda sem tool_result;
//  - permission: uma ferramenta parada à espera de permissão;
//  - reply:      o turno terminou numa pergunta ("Posso seguir?").
// E como responder pelo teclado, na sequência provada contra o Claude Code
// 2.1.281 num pseudoterminal (24/09/2026):
//  - opção: o número dela escolhe e avança; com várias perguntas, no fim vem
//    uma revisão e o Enter envia;
//  - resposta própria: o número de "Type something" (opções + 1), o texto,
//    Enter;
//  - texto livre: o texto e Enter.

const TAIL_BYTES = 768 * 1024;

/** @param {any} o */
function blocks(o) {
  const c = o?.message?.content;
  if (Array.isArray(c)) return c;
  if (typeof c === 'string') return [{ type: 'text', text: c }];
  return [];
}

// O que começa um turno sem ser a pessoa: a mensagem de outra sessão (peer),
// o aviso de uma tarefa em segundo plano que terminou (task-notification) e a
// retomada depois do limite (auto-continuation). O Claude Code grava de onde
// veio em `origin.kind`; os mais antigos, só pelo texto.
// 'notch': o que o próprio Terminus digitou por um gatilho ou um grupo (markTyped)
const NOT_PERSON = new Set(['peer', 'task-notification', 'auto-continuation', 'notch']);

// A marca na frente da mensagem de gatilho ou de grupo que chega com uma
// pergunta aberta (30/09: "se tiver uma pergunta pendente e enviar uma
// mensagem do gatilho, ele trata como se tivesse sido respondida"): o Claude
// sabe que não é a resposta, e o leitor a reconhece mesmo depois de reiniciar.
export const NOTCH_MARK = '(mensagem automática do Terminus, não é a resposta do usuário — as perguntas de antes continuam abertas)';

/** O texto como se compara: sem espaços repetidos, até 300 letras. */
export const typedKey = (t) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);

/**
 * As falas de "user" que o Terminus digitou (os textos em `keys`, ou com a
 * NOTCH_MARK na frente) passam a ser interrupção, como a mensagem de outra
 * sessão: a pergunta que esperava você fica, como pergunta de antes.
 * @param {any[]} entries
 * @param {Set<string>} keys
 */
export function markTyped(entries, keys) {
  const mark = typedKey(NOTCH_MARK);
  return entries.map((e) => {
    if (e?.type !== 'user' || e.isSidechain) return e;
    const c = e.message?.content;
    const text = typeof c === 'string' ? c : Array.isArray(c) && c.length && c.every((b) => b?.type === 'text') ? c.map((b) => b.text).join('') : null;
    if (text == null) return e;
    const k = typedKey(text);
    if (!k.startsWith(mark) && !keys?.has(k)) return e;
    return { ...e, origin: { kind: 'notch', name: null } };
  });
}

/** A entrada de "user" que começou um turno sem ser a pessoa: de quem veio, ou null. */
export function interruption(o) {
  if (o?.type !== 'user') return null;
  const kind = o.origin?.kind;
  if (NOT_PERSON.has(kind)) return { kind, name: o.origin.name ?? null };
  if (kind) return null;
  const text = blocks(o)
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  const m = /^\s*Another Claude session sent a message:\s*<cross-session-message[^>]*from-name="([^"]*)"/.exec(text);
  if (m) return { kind: 'peer', name: m[1] || null };
  if (/^\s*<task-notification>/.test(text)) return { kind: 'task-notification', name: null };
  return null;
}

/** O Claude Code também grava como "user" coisas que a pessoa não disse. */
function isPersonSpeaking(o) {
  if (o.isMeta || o.isCompactSummary) return false;
  if (interruption(o)) return false;
  const bs = blocks(o);
  if (!bs.length || bs.every((b) => b.type === 'tool_result')) return false;
  const text = bs
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('');
  return !/^\s*<(local-command|command-name|system-reminder)/.test(text);
}

function lastLine(text) {
  const lines = String(text)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return lines[lines.length - 1] ?? '';
}

/** Termina em pergunta, ignorando o que o markdown põe em volta. */
export function endsWithQuestion(text) {
  return /\?\s*$/.test(lastLine(text).replace(/[*_`"”')\]]+$/g, '').trimEnd());
}

// Item de lista: numerado (1. / 1)), com letra (a) / A. / (b)) ou marcador.
const LIST_ITEM = /^\s*(?:(\d{1,2})[.)]|\(?([a-hA-H])[.)]|[-*•])\s+(.+)$/;
const LETTER_ITEM = /^\s*\(?[a-hA-H][.)]\s+/;
// Pergunta que pede sim ou não — "posso seguir?", "quer que eu…?", "aplico
// logo a baixa?" (verbo na primeira pessoa: o Claude pergunta se faz).
const YES_NO =
  /\b(posso|pode(mos)?|quer que|queres que|devo|deseja|prefere que eu|sigo|continuo|seguir|continuar|prossig|aprova|confirma|fecho|subo|publico|commit|tudo bem|ok|aplico|rodo|corro|faço|mando|envio|crio|apago|removo|abro|ligo|desligo|troco|atualizo|instalo|reinicio|limpo|gravo|salvo|marco|deixo|uso|incluo|junto|separo|migro|reverto|refaço|ajusto|corrijo|testo|valido|termino|paro|começo|comeco|avanço|avanco)\b/i;
// Pergunta que pede para ESCOLHER — só aí uma lista vizinha vira botões.
const CHOICE = /\b(qual|quais|escolh\w*|prefer\w*|opç\w*|opc\w*|alternativ\w*|caminho\w*|which|choose|prefer\w*|options?|pick)\b/i;
// Linha que anuncia as opções ("Opções:", "Alternativas:").
const OPTIONS_LABEL = /^\s*(?:\*\*)?(opç(ões|ao|ão)|opcoes|alternativas|escolhas|options|choices)\b[^:]*:?\s*(?:\*\*)?\s*$/i;

const plain = (l) => l.replace(/[*_`]/g, '').replace(/["”')\]]+\s*$/, '').trim();
/** A linha faz uma pergunta: termina em "?" ou tem "? Frase" logo depois. */
// O limite de 400 é para o parágrafo comprido com um "?" de passagem; item
// numerado com "?" em qualquer ponto é pergunta, por longo que seja (25/09: a
// pergunta 1 de 487 letras, com o "?" no meio, sumiu do cartão).
const isQuestionLine = (l) => {
  const t = plain(l);
  return /\?$/.test(t) || (/\?\s+\S/.test(t) && (t.length < 400 || numberOf(l) != null));
};
function numberOf(l) {
  const m = l.match(/^\s*(?:\*\*)?(\d{1,2})[.)]\s+/);
  return m ? Number(m[1]) : null;
}
const isBoldQuestion = (l) => /^\s*\*\*/.test(l) && isQuestionLine(l);
const isListLine = (l) => LIST_ITEM.test(l) && !isQuestionLine(l);

function toOption(l, i) {
  const m = l.match(LIST_ITEM);
  let raw = (m?.[3] ?? l).trim();
  // "- **(a) Só o banco:** …" e "- a) Só o banco": a letra depois do marcador
  // (dentro do negrito ou não) também é a letra
  const inner = !m?.[1] && !m?.[2] ? raw.match(/^(\*\*)?\(?([a-hA-H])[.)]\s+/) : null;
  if (inner) raw = `${inner[1] ?? ''}${raw.slice(inner[0].length)}`;
  const bold = raw.match(/^\*\*(.+?):?\*\*[\s:—–-]*(.*)$/);
  const split = raw.match(/^(.{2,60}?)\s+[—–-]\s+(.+)$/) || raw.match(/^([^:]{2,60}):\s+(.+)$/);
  const label = (bold?.[1] ?? split?.[1] ?? raw).replace(/[*_`]/g, '').trim();
  const detail = (bold ? bold[2] : split?.[2] ?? '').replace(/[*_`]/g, '').trim() || null;
  const letter = (m?.[2] ?? inner?.[2])?.toUpperCase() ?? null;
  const n = m?.[1] ? Number(m[1]) : letter ? letter.charCodeAt(0) - 64 : i + 1;
  return { n, letter, label, detail };
}

/**
 * Opções só quando o Claude APRESENTA opções: a pergunta pede para escolher
 * ("qual", "prefere", "opções") e há uma lista ao lado; ou a lista vem com
 * letras (a/b/c); ou uma linha anuncia "Opções:". Lista de explicação embaixo
 * de uma pergunta de sim/não não é opção — é contexto.
 */
function optionsFor(question, ctxLines, beforeLines) {
  const items = ctxLines.filter(isListLine);
  const labelled = ctxLines.some((l) => OPTIONS_LABEL.test(l));
  const lettered = items.length >= 2 && items.every((l) => LETTER_ITEM.test(l));
  const choice = CHOICE.test(plain(question));
  let list = items.length >= 2 && (choice || labelled || lettered) ? items : [];
  if (!list.length && choice) {
    // "Próximos passos: - A - B · Por qual começo?": a lista logo antes
    const before = [];
    for (let i = beforeLines.length - 1; i >= 0 && beforeLines[i].trim(); i--) {
      if (!isListLine(beforeLines[i])) break;
      before.unshift(beforeLines[i]);
    }
    if (before.length >= 2) list = before;
  }
  return list.slice(0, 8).map(toOption);
}

// O título que pede decisões sem "?" (25/09: "O que você precisa decidir" e,
// embaixo, "- **Liberar espaço no C:** …" e "- **O que … significa para você:**"
// com (a) e (b) — nada disso tem "?", e o cartão não apareceu).
const DECIDE_HEAD =
  /^(o que (s[oó] )?(voc[eê]|vc) (precisa |tem que |pode )?(decide|decidir|escolhe|escolher|define|definir|aprova|aprovar|responde|responder)|(as )?perguntas (para|pra) (voc[eê]|vc)|(o que )?depende de (voc[eê]|vc)|pend[eê]ncias (suas|para (voc[eê]|vc))|(suas|tuas) decis(ões|oes)|o que preciso que (voc[eê]|vc) (decida|escolha|defina)|(preciso|precisamos) (que (voc[eê]|vc) (decida|escolha|defina)|da sua decis[aã]o|de uma decis[aã]o)|decis(ões|oes|ão|ao) (pendentes?|suas?( pendentes?)?|para (voc[eê]|vc)|que (voc[eê]|vc) precisa tomar)|para (voc[eê]|vc) decidir|(voc[eê]|vc) decide|what you need to decide|decisions? (needed|for you))$/i;
// ("Decisões" sozinho é o resumo do que JÁ se decidiu: não pede nada.)
// A frase que pede uma decisão sem "?" (varredura de 1.589 fins de turno, 25/09):
// "Escolha sua:", "Duas decisões suas…", "Diga "libera"…", "Ainda falta você
// decidir…", "Sigo aguardando sua definição do item 4". Só pedido explícito à
// pessoa — "decidiu ontem" ou "aguardo o build" não contam.
// "decisão sua" sozinha é explicação ("porque foi decisão sua", "isso é decisão
// sua; a caça segue") — conta só contada, pendente, ou abrindo o que vem (":").
const DECISAO = 'decis(?:ão|ao|ões|oes)';
const DECIDE_ASK = new RegExp(
  [
    'escolha sua',
    'sua escolha',
    'decide voc[eê]',
    'voc[eê] decide',
    'falta voc[eê] decidir',
    'at[eé] decidires',
    'espera por (?:ti|voc[eê])',
    `(?:duas|tr[eê]s|quatro) ${DECISAO} (?:suas|tuas)`,
    `uma ${DECISAO} (?:sua|tua)\\s*(?::|fica|espera|pendente|em aberto)`,
    `vale uma ${DECISAO} sua`,
    `${DECISAO} (?:suas?|tuas?) pendentes?`,
    `a única ${DECISAO} que continua sua`,
    `(?:esperam?|dependem?(?: de)?|falta)(?: uma)? ${DECISAO} (?:sua|tua)`,
    `(?:é|são) ${DECISAO} (?:suas?|tuas?)\\s*:`,
    `^${DECISAO} (?:suas?|tuas?)\\b`,
    `(?:aguardando|aguardo|espero|sigo aguardando|continua aguardando) (?:a )?(?:sua|tua) (?:decis[aã]o|defini[cç][aã]o|escolha|resposta|confirma[cç][aã]o)`,
    '(?<!quiser, )\\bdiga\\s+["“]',
  ].join('|'),
  'i',
);
const isDecideAsk = (l) => DECIDE_ASK.test(plain(l).replace(/^[^\p{L}\d]+/u, ''));
// Título que abre uma lista de decisões: o fixo ("O que você precisa decidir")
// ou uma linha curta que pede decisão e termina em ":" ou é toda em negrito.
const isDecideHead = (l) => {
  const t = plain(l).replace(/^#+\s*/, '').replace(/[:.]\s*$/, '').trim();
  if (t.length <= 80 && DECIDE_HEAD.test(t)) return true;
  const opens = /:\s*$/.test(plain(l)) || /^\*\*[^*]+\*\*:?$/.test(l.trim());
  return opens && t.length <= 100 && isDecideAsk(l);
};
// "Escolha sua:", "Decisão sua, entre duas saídas:": os itens são as opções de uma pergunta só
const CHOICE_HEAD = /(escolh|opç|opc|alternativ|caminho|saídas|saidas|\bentre\b|which|choose|options?)/i;
const indentOf = (l) => l.match(/^\s*/)[0].length;

/**
 * As decisões embaixo de um título que as pede: cada item de primeiro nível é
 * uma pergunta; os subitens dele, as opções. Item sem subitens se responde
 * com sim ou não. Vale só no fim da mensagem (fecho curto).
 * @param {string[]} lines
 * @param {number} h a linha do título
 */
// O tipo da pergunta, na linha dela (a skill pede): múltipla escolha ou uma só
const MULTI_MARK = /\s*\((?:pode marcar v[áa]rias|marque quantas quiser|escolha v[áa]rias|v[áa]rias|m[úu]ltipla escolha)\)\s*/i;
const ONE_MARK = /\s*\((?:escolha uma|uma s[óo]|escolha [úu]nica)\)\s*/i;

function findDecisions(lines, h) {
  const rest = lines.slice(h + 1);
  let i = 0;
  while (i < rest.length && !rest[i].trim()) i++;
  const start = i;
  for (; i < rest.length; i++) {
    const l = rest[i];
    if (!l.trim()) {
      if (rest.slice(i + 1).find((x) => x.trim()) && LIST_ITEM.test(rest.slice(i + 1).find((x) => x.trim()))) continue;
      break;
    }
    // linha que não é item nem continuação recuada de um item: acabou a lista
    if (!LIST_ITEM.test(l) && indentOf(l) === 0) break;
  }
  const items = rest.slice(start, i).filter((l) => LIST_ITEM.test(l));
  if (!items.length) return null;
  // a última linha da lista, no texto inteiro: a pergunta com "?" até ali é um item dela
  const end = h + i;
  const outro = rest.slice(i).join('\n').trim();
  // O título pede decisão com todas as letras: o fecho depois da lista pode ser
  // mais longo que o de uma pergunta solta — e mais ainda no formato da skill.
  // Texto comprido depois é mensagem que segue, não pergunta de fim de turno.
  const format = isSkillHead(lines[h]) ? 'skill' : 'guess';
  if (outro.length > (format === 'skill' ? 900 : 600)) return null;
  const top = Math.min(...items.map(indentOf));
  const intro = lines.slice(0, h).join('\n').trim();
  if (CHOICE_HEAD.test(plain(lines[h]))) {
    const options = items.filter((l) => indentOf(l) <= top).slice(0, 8).map(toOption);
    if (options.length < 2) return null;
    return { questions: [{ n: null, question: lines[h].trim(), context: '', options, yesNo: false }], intro, outro, end, format };
  }
  const groups = [];
  for (const l of items) {
    if (indentOf(l) <= top) groups.push({ line: l, subs: [] });
    else groups[groups.length - 1]?.subs.push(l);
  }
  const questions = groups.slice(0, 12).map((g) => {
    const raw = g.line.match(LIST_ITEM)[3].trim();
    // o tipo, dito pela própria pergunta (01/10): "(pode marcar várias)" ou "(escolha uma)"; a marca sai do texto
    const multi = MULTI_MARK.test(raw);
    const question = raw.replace(MULTI_MARK, ' ').replace(ONE_MARK, ' ').replace(/\s+([?:.])/g, '$1').replace(/\s{2,}/g, ' ').trim();
    const options = g.subs.length >= 2 ? g.subs.slice(0, 8).map(toOption) : [];
    return { n: null, question, context: g.subs.length === 1 ? g.subs[0].trim() : '', options, yesNo: !options.length && isYesNoItem(question), ...(multi && options.length >= 2 ? { multi: true } : {}) };
  });
  return { questions, intro, outro, end, format };
}

// O título do formato da skill znotch-perguntas (que o doutor instala no Claude Code)
const SKILL_HEAD = /^(as )?perguntas (para|pra) (voc[eê]|vc)$/i;
const isSkillHead = (l) => SKILL_HEAD.test(plain(l).replace(/^#+\s*/, '').replace(/[:.]\s*$/, '').trim());
// A pergunta aberta ("qual…?", "como…?", "para onde vai…") pede texto, não sim ou não.
const OPEN_Q = /^(o\s+)?["“]?(como|onde|para onde|pra onde|aonde|quando|quanto|quantos|quantas|quem|por ?que|pra que|para que|o que|que|de que|em que|qual|quais|what|how|where|when|who|why|which)\b/i;
/**
 * O item de decisão sem opções se responde com sim ou não — é uma proposta
 * para aprovar ("Adotar a ordem dos slides?", "Liberar espaço no C: …") —,
 * menos quando pergunta em aberto (28/09: "Para onde vai o que os slides não
 * citam: …"). O campo de texto vem em todos.
 */
function isYesNoItem(question) {
  const first = plain(question).split(/[?:.!;]\s*/)[0].trim();
  if (OPEN_Q.test(first)) return false;
  // "Das 16 telas, quantas são…?", "é um nome funcional ou só um rótulo?": não é sim ou não
  return !/\b(qual|quais|quant[oa]s?|como|onde|quando|quem|por que)\b/i.test(first) && !/\s(ou|vs\.?|versus)\s/i.test(first);
}

/**
 * As perguntas do fim de um turno. Pode ser uma ("Posso seguir? Se preferir,
 * reviso antes.") ou várias em sequência — numeradas ("1. …? / 2. …?") ou em
 * negrito —, cada uma com o contexto dela (a lista de explicação embaixo). O
 * que vem antes da primeira é a introdução; o parágrafo depois da última que
 * não é da lista dela é o fecho ("Para saberes, não precisas decidir já…").
 * Pergunta enterrada no meio de uma resposta longa não conta; "?" dentro de
 * código ou de endereço também não.
 * @param {string} text
 */
export function findQuestions(text) {
  const body = String(text)
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`\n]*`/g, (m) => m.replace(/\?/g, ''))
    .replace(/https?:\/\/\S+/g, '');
  const lines = body.trim().split('\n');
  const qIdx = [];
  lines.forEach((l, i) => {
    if (isQuestionLine(l) || (isDecideAsk(l) && !LIST_ITEM.test(l))) qIdx.push(i);
  });
  // Um título que pede decisões: vale a lista inteira dele, inclusive quando
  // alguns itens têm "?" (28/09: "O que só você decide:" com 5 itens, os dois
  // primeiros com "?" — o cartão só levou os dois). Só uma pergunta DEPOIS da
  // lista (e.g. "Posso começar?") fica no lugar dela.
  const head = lines.findLastIndex(isDecideHead);
  if (head >= 0) {
    const d = findDecisions(lines, head);
    const lastQ = qIdx.length ? qIdx[qIdx.length - 1] : -1;
    if (d && lastQ <= d.end) return d;
  }
  if (!qIdx.length) return null;
  const last = qIdx[qIdx.length - 1];

  // Depois da última pergunta: a lista dela (e prosa do mesmo parágrafo);
  // o que vier depois de uma linha em branco e não for lista é o fecho.
  let end = last + 1;
  let sawBlank = false;
  for (; end < lines.length; end++) {
    const l = lines[end];
    if (!l.trim()) {
      sawBlank = true;
      continue;
    }
    if (sawBlank && !LIST_ITEM.test(l)) break;
    sawBlank = false;
  }
  const outro = lines.slice(end).join('\n').trim();
  const trailing = lines.slice(last + 1, end).filter((l) => l.trim() && !LIST_ITEM.test(l)).join(' ');
  if (trailing.length + outro.length > 420) return null;

  // As irmãs: as numeradas antes dela (…, N−1), ou as em negrito.
  let chosen = [last];
  const n = numberOf(lines[last]);
  if (n && n > 1) {
    let want = n - 1;
    for (let k = qIdx.length - 2; k >= 0 && want >= 1; k--) {
      if (numberOf(lines[qIdx[k]]) === want) {
        chosen.unshift(qIdx[k]);
        want -= 1;
      }
    }
  } else if (isBoldQuestion(lines[last])) {
    for (let k = qIdx.length - 2; k >= 0; k--) {
      if (!isBoldQuestion(lines[qIdx[k]]) || chosen[0] - qIdx[k] > 40) break;
      chosen.unshift(qIdx[k]);
    }
  }

  const questions = chosen.map((qi, j) => {
    const stop = j + 1 < chosen.length ? chosen[j + 1] : end;
    const ctxLines = lines.slice(qi + 1, stop);
    const raw = lines[qi].trim();
    const num = numberOf(raw);
    const question = num != null ? raw.replace(/^\s*(\*\*)?\d{1,2}[.)]\s+/, '$1') : raw;
    const options = optionsFor(question, ctxLines, lines.slice(0, qi));
    const sentence = (plain(question).match(/[^.!?]*\?+/g) ?? [plain(question)]).pop().trim();
    return {
      n: num,
      question: question.trim(),
      context: ctxLines.join('\n').trim(),
      options,
      // "qual…?" pede escolha, não sim/não; "como posso ajudar?" pede texto (28/09:
      // "esses casos não precisam de Sim, pode seguir e Não, espere")
      yesNo: !options.length && !CHOICE.test(sentence) && !OPEN_Q.test(sentence) && YES_NO.test(sentence),
    };
  });
  const intro = lines.slice(0, chosen[0]).join('\n').trim();
  return { questions, intro, outro };
}

/**
 * A pergunta do fim de um turno — a última (compatível com o cartão de uma
 * pergunta só).
 * @param {string} text
 * @returns {null | { question: string, options: Array<{ n: number, label: string, detail: string | null }>, yesNo: boolean }}
 */
export function findQuestion(text) {
  const r = findQuestions(text);
  if (!r) return null;
  const q = r.questions[r.questions.length - 1];
  const raw = q.n != null ? `${q.n}. ${q.question}` : q.question;
  return { question: r.questions.length === 1 ? raw : q.question, options: q.options.map(({ n, letter, label, detail }) => ({ n, ...(letter ? { letter } : {}), label, detail })), yesNo: q.yesNo };
}

function toolDetail(u) {
  const i = u.input ?? {};
  return String(i.command ?? i.file_path ?? i.path ?? i.url ?? i.description ?? i.pattern ?? JSON.stringify(i)).slice(0, 240);
}

/**
 * @param {any[]} entries o fim do transcript, em ordem, já parseado
 * @param {'busy' | 'waiting' | 'idle'} state o estado que o registro de sessões informa
 */
// Quanto do que o Claude disse antes da pergunta vai no cartão.
const SAID_MAX = 6000;

/**
 * O que o Claude escreveu no turno até a chamada da pergunta: os textos das
 * entradas anteriores do mesmo turno (até a última fala da pessoa) e os da
 * própria mensagem antes do bloco da ferramenta.
 */
function saidBefore(entries, i, sameMessageBefore) {
  const earlier = [];
  let size = sameMessageBefore.join('').length;
  for (let j = i - 1; j >= 0 && size < SAID_MAX; j--) {
    const e = entries[j];
    if (!e || e.isSidechain) continue;
    if (e.type === 'user') {
      if (isPersonSpeaking(e)) break;
      continue;
    }
    if (e.type !== 'assistant') continue;
    const ts = blocks(e)
      .filter((b) => b.type === 'text' && b.text)
      .map((b) => b.text);
    earlier.unshift(...ts);
    size += ts.join('').length;
  }
  const all = [...earlier, ...sameMessageBefore].join('\n\n').trim();
  return all ? all.slice(-SAID_MAX) : null;
}

/**
 * O que a sessão espera de você: a pergunta da última resposta ou, se um turno
 * que não é seu passou por cima dela, as perguntas de antes (`held`).
 */
export function detectPending(entries, state) {
  return latestPending(entries, state) ?? heldReply(entries);
}

/**
 * As perguntas do fim de um turno que outra coisa atropelou antes da sua
 * resposta (28/09: "o terminal vem com uma pergunta, aí outro terminal manda
 * mensagem e não dá tempo de responder, e se perde essa pergunta" — 34 de
 * 225 fins de turno com pergunta, nos transcripts). Guardadas até você falar:
 * a mesma chave de quando apareceram, então o cartão não pisca, não avisa de
 * novo e, fechado no ×, continua fechado. Quem as repete no fim da resposta
 * nova (a skill pede isso) vence: aí a pergunta da última resposta é a que vale.
 */
function heldReply(entries) {
  let by = null;
  for (let i = entries.length - 1; i >= 0; i--) {
    const o = entries[i];
    if (!o || o.isSidechain) continue;
    if (o.type === 'user') {
      if (isPersonSpeaking(o)) return null;
      const it = interruption(o);
      if (it) by = it;
      continue;
    }
    if (o.type !== 'assistant' || !by) continue;
    // a última resposta antes do que atropelou: um fim de turno (todas as
    // entradas dela, que vêm gravadas uma por bloco com o mesmo id)
    const msgId = o.message?.id ?? null;
    const texts = [];
    let j = i;
    for (; j >= 0; j--) {
      const e = entries[j];
      if (!e || e.isSidechain || e.type !== 'assistant' || (e.message?.id ?? null) !== msgId) break;
      for (const b of blocks(e).slice().reverse()) if (b.type === 'text' && b.text) texts.unshift(b.text);
    }
    const at = Date.parse(o.timestamp) || null;
    const r = texts.length ? replyFromText(texts.join('\n\n').trim(), msgId ?? `t${at}`, at) : null;
    if (r) return { ...r, held: { by: by.kind, name: by.name } };
    // esse fim de turno não perguntava nada: segue procurando antes dele
    by = null;
    i = j + 1;
  }
  return null;
}

/**
 * O texto da última resposta do agente (29/09: "copiar o que o agente disse"):
 * todos os blocos de texto da última mensagem que tem texto — a resposta que
 * termina numa ferramenta sem texto não conta, nem o erro sintético da API.
 * @returns {string | null}
 */
export function lastAssistantText(entries) {
  let id;
  const texts = [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const o = entries[i];
    if (!o || o.isSidechain || o.type !== 'assistant' || o.isApiErrorMessage) continue;
    const msgId = o.message?.id ?? null;
    // chegou à mensagem de antes: se a de depois tinha texto, é ela
    if (id !== undefined && msgId !== id && texts.length) break;
    id = msgId;
    for (const b of blocks(o).slice().reverse()) if (b.type === 'text' && b.text?.trim()) texts.unshift(b.text.trim());
  }
  // a marca do Terminus não vai junto para a área de transferência
  return texts.length ? readMark(texts.join('\n\n')).text || null : null;
}

/**
 * A sessão parou por um erro da API (29/09): a última resposta é a sintética
 * que o Claude Code grava (`isApiErrorMessage`). Vira uma pergunta de fim de
 * turno com o erro — responder é digitar no prompt ("Continue de onde parou.",
 * "/compact"), como qualquer resposta de texto.
 */
function apiErrorPending(o) {
  const text = blocks(o)
    .filter((b) => b.type === 'text' && b.text)
    .map((b) => b.text)
    .join('\n')
    .trim();
  const at = Date.parse(o.timestamp) || null;
  return {
    kind: 'reply',
    key: `err:${o.message?.id ?? o.uuid ?? at}`,
    at,
    question: text,
    options: [],
    yesNo: false,
    questions: [],
    intro: '',
    outro: '',
    format: 'error',
    text: text.slice(-SAID_MAX),
    error: { code: typeof o.error === 'string' ? o.error : null, status: Number.isInteger(o.apiErrorStatus) ? o.apiErrorStatus : null, text: text.slice(0, 600) },
  };
}

function latestPending(entries, state) {
  const resolved = new Set();
  let latestMsgId = null;
  let texts = [];
  let at = null;
  // alguém (a pessoa, um comando como o /compact, a retomada) falou depois da última resposta
  let userAfter = false;
  for (let i = entries.length - 1; i >= 0; i--) {
    const o = entries[i];
    if (!o || o.isSidechain) continue;
    if (o.type === 'user') {
      userAfter = true;
      for (const b of blocks(o)) if (b.type === 'tool_result') resolved.add(b.tool_use_id);
      // A pessoa falou depois da última resposta: nada pendente.
      if (isPersonSpeaking(o)) break;
      continue;
    }
    if (o.type !== 'assistant') continue;
    // o erro só vale sendo a última coisa da conversa, com a sessão parada
    if (!latestMsgId && o.isApiErrorMessage) return !userAfter && state !== 'busy' ? apiErrorPending(o) : null;
    const msgId = o.message?.id ?? null;
    // Uma resposta vem gravada em várias entradas (uma por bloco) com o mesmo
    // id; só a última resposta importa.
    if (latestMsgId && msgId !== latestMsgId) break;
    latestMsgId = msgId;
    at ??= Date.parse(o.timestamp) || null;
    const bs = blocks(o);
    const uses = bs.filter((b) => b.type === 'tool_use');
    for (let k = uses.length - 1; k >= 0; k--) {
      const u = uses[k];
      if (resolved.has(u.id)) return null; // já respondida: o Claude seguiu
      if (u.name === 'AskUserQuestion') {
        const qs = Array.isArray(u.input?.questions) ? u.input.questions : [];
        if (!qs.length) return null;
        const before = bs.slice(0, bs.indexOf(u)).filter((b) => b.type === 'text' && b.text).map((b) => b.text);
        return {
          kind: 'question',
          key: u.id,
          at,
          // o que o Claude disse antes de perguntar — explica a decisão
          context: saidBefore(entries, i, before),
          questions: qs.map((q) => ({
            question: String(q.question ?? ''),
            header: q.header ? String(q.header) : null,
            multiSelect: q.multiSelect === true,
            options: (Array.isArray(q.options) ? q.options : []).map((op) => ({
              label: String(op.label ?? ''),
              description: op.description ? String(op.description) : null,
            })),
          })),
        };
      }
      if (state === 'waiting') return { kind: 'permission', key: u.id, at, tool: u.name, detail: toolDetail(u) };
      return null; // ferramenta rodando
    }
    for (const b of bs) if (b.type === 'text' && b.text) texts.unshift(b.text);
  }
  if (state === 'busy' || !texts.length) return null;
  return replyFromText(texts.join('\n\n').trim(), latestMsgId ?? `t${at}`, at);
}

// A marca do Terminus no fim da resposta (29/09: "faça o Claude e o Codex
// mandarem uma flag dizendo se precisa de uma resposta minha, sempre, de
// maneira invisível"). Cada terminal esconde uma forma de Markdown — provado
// num terminal de verdade: o Claude Code esconde `[ ](terminus:…)` (e mostra
// o comentário HTML e a definição de link); o Codex esconde `[//]: # (terminus:…)`
// (e mostra os outros dois). O leitor aceita as três em qualquer agente.
const MARK_LINE = /^[ \t]*(?:\[ \]\(terminus:(responder|pronto)\)|\[\/\/\]:[ \t]*#[ \t]*\(terminus:(responder|pronto)\)|<!--[ \t]*terminus:(responder|pronto)[ \t]*-->)[ \t]*$/gm;

/**
 * A marca do fim da resposta: se ela pede resposta (true), se não pede
 * (false), ou se não tem marca (null) — e o texto sem as linhas da marca.
 * Vale a última.
 * @param {string} text
 * @returns {{ need: boolean | null, text: string }}
 */
export function readMark(text) {
  const s = String(text ?? '');
  let need = null;
  for (const m of s.matchAll(MARK_LINE)) need = (m[1] ?? m[2] ?? m[3]) === 'responder';
  if (need == null) return { need: null, text: s };
  return { need, text: s.replace(MARK_LINE, '').replace(/\n{3,}/g, '\n\n').trim() };
}

/**
 * A pergunta no fim de um turno, pelo texto que o agente deixou — do Claude
 * Code (acima) e dos outros agentes (agents/sessions.mjs). Com a marca do
 * Terminus, ela decide: "pronto" não tem pergunta (nem com um "?" de
 * passagem); "responder" sempre tem — sem as perguntas no formato, o último
 * parágrafo vira a pergunta, com a caixa de resposta.
 * @param {string} text
 * @param {string} key
 * @param {number | null} at
 */
export function replyFromText(rawText, key, at) {
  const mark = readMark(rawText);
  if (mark.need === false) return null;
  const text = mark.text;
  const r = findQuestions(text);
  if (!r) return mark.need ? markedReply(text, key, at) : null;
  const q = findQuestion(text);
  return {
    kind: 'reply',
    key,
    at,
    question: q.question,
    options: q.options,
    yesNo: q.yesNo,
    // todas as perguntas, em ordem, cada uma com o contexto e as opções dela
    questions: r.questions.map((x) => ({ ...x, options: x.options.map(({ n, letter, label, detail }) => ({ n, ...(letter ? { letter } : {}), label, detail })) })),
    intro: r.intro.slice(-SAID_MAX),
    outro: r.outro,
    // 'skill': no formato da skill znotch-perguntas (lido com certeza); 'guess': por aproximação
    format: r.format === 'skill' ? 'skill' : 'guess',
    // a marca do Terminus disse que pede resposta
    ...(mark.need ? { marked: true } : {}),
    text: text.slice(-SAID_MAX),
  };
}

/**
 * A marca diz "responder", mas as perguntas não vieram no formato: o último
 * parágrafo é a pergunta (o que o agente pede), o resto é o que ele disse antes.
 */
function markedReply(text, key, at) {
  const paras = text.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
  if (!paras.length) return null;
  const question = paras[paras.length - 1];
  const intro = paras.slice(0, -1).join('\n\n');
  return {
    kind: 'reply',
    key,
    at,
    question,
    options: [],
    yesNo: false,
    questions: [{ n: null, question, context: '', options: [], yesNo: false }],
    intro: intro.slice(-SAID_MAX),
    outro: '',
    format: 'guess',
    marked: true,
    text: text.slice(-SAID_MAX),
  };
}

// De onde veio o que entrou na fila, pelo texto (a operação da fila não diz):
// a mensagem de outra sessão, o aviso de uma tarefa, ou o que a pessoa digitou.
function queuedOrigin(text) {
  const m = /^\s*<cross-session-message[^>]*from-name="([^"]*)"/.exec(text);
  if (m) return { kind: 'peer', name: m[1] || null };
  if (/^\s*<cross-session-message/.test(text)) return { kind: 'peer', name: null };
  if (/^\s*<task-notification>/.test(text)) return { kind: 'task-notification', name: null };
  return { kind: 'human' };
}

/**
 * As linhas de conversa (assistant e user) de um pedaço do transcript — e o
 * que chegou com a sessão TRABALHANDO (29/09: "respondi tudo pelo terminal,
 * mas as perguntas continuam no Terminus"). Escrito no meio de um turno, o que
 * a pessoa digita não vira uma linha "user": vai para a fila
 * (`queue-operation` enqueue, na hora) e entra na conversa como anexo
 * (`attachment` queued_command, com `origin`), no meio do turno. Os dois viram
 * aqui uma fala de "user" com a origem — a da pessoa desfaz a pergunta, a de
 * outra sessão continua sendo interrupção. Puxar a fila de volta para editar
 * (`popAll`) desfaz o que estava nela e ainda não tinha entrado.
 */
function parseTailLines(lines) {
  const out = [];
  for (const l of lines) {
    if (l.indexOf('"type":"assistant"') >= 0 || l.indexOf('"type":"user"') >= 0) {
      try {
        out.push(JSON.parse(l));
      } catch {}
      continue;
    }
    if (l.indexOf('"queued_command"') >= 0 && l.indexOf('"type":"attachment"') >= 0) {
      try {
        const o = JSON.parse(l);
        const a = o.attachment;
        if (a?.type !== 'queued_command' || a.prompt == null) continue;
        const origin = a.origin?.kind ? a.origin : a.commandMode === 'task-notification' ? { kind: 'task-notification' } : typeof a.prompt === 'string' ? queuedOrigin(a.prompt) : { kind: 'human' };
        out.push({ type: 'user', queued: 'attachment', uuid: o.uuid, timestamp: o.timestamp, isSidechain: o.isSidechain === true, origin, message: { role: 'user', content: a.prompt } });
      } catch {}
      continue;
    }
    if (l.indexOf('"type":"queue-operation"') >= 0) {
      try {
        const o = JSON.parse(l);
        if (o.operation === 'popAll') {
          // o que estava na fila voltou para a caixa do terminal: não foi
          for (let i = out.length - 1; i >= 0; i--) if (out[i].queued === 'enqueue') out.splice(i, 1);
        } else if (o.operation === 'enqueue' && typeof o.content === 'string' && o.content.trim()) {
          out.push({ type: 'user', queued: 'enqueue', timestamp: o.timestamp, origin: queuedOrigin(o.content), message: { role: 'user', content: o.content } });
        }
      } catch {}
    }
  }
  return out;
}

/** O fim do transcript; a primeira linha, cortada no meio, é descartada. */
function parseTailText(text, cut) {
  const lines = text.split('\n');
  if (cut) lines.shift();
  return parseTailLines(lines);
}

/** As linhas do fim de um transcript, já cortado numa linha inteira (terminus.readTail). */
export function entriesFromTail(text) {
  return parseTailText(text, false);
}

const clean = (t) => String(t ?? '').replace(/[\r\n]+/g, ' ').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim().slice(0, 2000);

/**
 * As teclas de uma resposta. `answers` traz, para cada pergunta, `{ option }`
 * (índice) ou `{ text }`; para reply, `{ text }`. Devolve null quando não há
 * jeito seguro (múltipla escolha, resposta incompleta).
 * @param {any} pending
 * @param {any} answer
 */
export function answerSteps(pending, answer) {
  if (!pending) return null;
  if (pending.kind === 'reply') {
    const text = clean(answer?.text);
    return text ? [{ text }, { wait: 250 }, { key: 'enter' }] : null;
  }
  if (pending.kind !== 'question') return null;
  const list = Array.isArray(answer?.answers) ? answer.answers : [];
  if (list.length !== pending.questions.length) return null;
  const steps = [];
  for (let i = 0; i < pending.questions.length; i++) {
    const q = pending.questions[i];
    const a = list[i];
    if (q.multiSelect) return null;
    if (Number.isInteger(a?.option) && a.option >= 0 && a.option < q.options.length) {
      steps.push({ text: String(a.option + 1), wait: 900 });
    } else if (clean(a?.text)) {
      // "Type something" vem logo depois das opções
      steps.push({ text: String(q.options.length + 1), wait: 700 }, { text: clean(a.text), wait: 300 }, { key: 'enter', wait: 900 });
    } else {
      return null;
    }
  }
  if (pending.questions.length > 1) steps.push({ key: 'enter', wait: 600 });
  return steps;
}
