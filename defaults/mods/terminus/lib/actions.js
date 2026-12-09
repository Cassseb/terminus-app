// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/actions.mjs), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
// O que o Terminus digita numa sessão por conta de um gatilho ou de um grupo:
// uma mensagem, um comando /, a troca de modelo, de esforço ou de modo. Cada
// ação confere a tela antes e depois — nunca digita por cima de uma pergunta
// aberta nem do rascunho que você deixou no prompt.
//
// Provado no Claude Code 2.1.281 (24/09):
// - `/model X` e `/effort Y` GRAVAM o padrão das sessões novas no settings do
//   dono. Por isso modelo e esforço vão pelo seletor do `/model`, com `s`
//   ("use this session only"), que não grava nada.
// - Com o cache quente, trocar de modelo abre "Switch model?" → "1. Yes".
// - O modo só se troca com shift+tab, em ciclo; o rodapé diz onde parou.
// - Mensagem digitada com o Claude trabalhando entra na fila dele.
import { screenMode } from './screen.js';

// As bordas da caixa do prompt. A de cima pode levar o nome da sessão
// ("──── Orion líder ─"), então basta começar com a linha.
const SEP = /^\s*[─━]{8,}/;

// O rodapé do prompt no estado normal: a linha do modo.
const FOOTER = /(⏵⏵|⏸)\s*[a-z][a-z' ]*?\s+on\b|shift\+tab to cycle|\? for shortcuts/i;

/**
 * A caixa do prompt na tela: o que está digitado nela, ou null quando ela não
 * está lá (um diálogo, um seletor ou uma pergunta tomou o lugar). `footer`
 * diz se o rodapé normal (a linha do modo) está embaixo dela — com uma lista
 * de sugestões aberta (/, @) ele some.
 * `menu`: depois de digitar a primeira letra, a lista de sugestões (os
 * comandos /, as sessões @) abre embaixo da caixa e passa de dez linhas —
 * aí qualquer quantidade embaixo vale.
 * @param {string[]} raw
 * @param {{ menu?: boolean }} [opts]
 * @returns {{ text: string, rows: number, footer: boolean } | null}
 */
export function promptBox(raw, { menu = false } = {}) {
  const lines = raw.map((l) => l.replace(/\s+$/, ''));
  // O ajudante lê a janela inteira do terminal: numa sessão nova, a caixa
  // fica no alto e há dezenas de linhas em branco embaixo. Só as com texto
  // contam para "abaixo da caixa só cabe o rodapé".
  let bottom = -1;
  let below = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (SEP.test(lines[i])) {
      bottom = i;
      break;
    }
    if (lines[i].trim() && ++below > 10 && !menu) return null;
  }
  if (bottom < 1) return null;
  let top = bottom - 1;
  while (top >= 0 && !SEP.test(lines[top])) top--;
  if (top < 0 || bottom - top - 1 < 1 || bottom - top - 1 > 12) return null;
  const body = lines.slice(top + 1, bottom);
  if (!/^\s*❯(\s|$)/.test(body[0]) || /^\s*❯\s*\d+\./.test(body[0])) return null;
  const text = [body[0].replace(/^\s*❯\s?/, ''), ...body.slice(1).map((l) => l.trim())].join('\n').trim();
  const footer = lines.slice(bottom + 1).some((l) => FOOTER.test(l));
  // top: a linha de cima da moldura (a caixa começa na seguinte)
  return { text, rows: body.length, footer, top };
}

// Texto cinza que a caixa mostra quando está vazia.
const PLACEHOLDER = /^(Try ".*"|Press up to edit queued messages)$/;

export function boxIsEmpty(box) {
  return !!box && (box.text === '' || PLACEHOLDER.test(box.text));
}

/**
 * A sugestão que o Claude Code mostra em cinza na caixa vazia depois de um
 * turno (25/09: "atualize só o texto do PDF" — "não tem rascunho"). A tela
 * lida não tem a cor; o que a denuncia é o cursor do console, que o Claude
 * Code põe no ponto de digitação: no começo da caixa quando o texto é a
 * sugestão, no fim do que foi digitado num rascunho (provado no 2.1.282:
 * "texto meu" → coluna 2 + 9). Só um rascunho com o cursor levado ao começo
 * engana; por isso a sugestão é só OFERECIDA, e digitar continua conferido.
 * @param {string[] & { cursor?: { x: number, y: number } }} lines
 */
export function ghostSuggestion(lines) {
  const c = lines?.cursor;
  if (!c || !Array.isArray(lines)) return null;
  const box = promptBox(lines);
  if (!box || box.rows !== 1 || boxIsEmpty(box) || !box.text) return null;
  const row = box.top + 1;
  const col = String(lines[row] ?? '').indexOf('❯') + 2;
  return c.y === row && c.x === col ? box.text : null;
}

const MODEL_ROW = /^\s*(❯)?\s*(\d+)\.\s+(.*?)\s{2,}(\S.*)$/;
const EFFORT_LINE = /^\s*[○◐●◉◈✦]\s+(\w+) effort/;

/**
 * O seletor do `/model`: as linhas, onde está o cursor, qual é o modelo atual
 * e o esforço da linha do cursor (null quando o modelo não tem esforço).
 * @param {string[]} raw
 */
export function parseModelPicker(raw) {
  const lines = raw.map((l) => l.replace(/\s+$/, ''));
  const top = lines.findIndex((l) => /^\s*Select model\s*$/.test(l));
  if (top < 0) return null;
  const rows = [];
  let effort = null;
  let effortSupported = true;
  for (let i = top + 1; i < lines.length; i++) {
    const l = lines[i];
    const m = l.match(MODEL_ROW);
    if (m) {
      const current = /\s✔\s*$/.test(m[3]) || /✔/.test(m[3]);
      rows.push({ n: Number(m[2]), label: m[3].replace(/\s*✔\s*$/, '').trim(), detail: m[4].trim(), cursor: !!m[1], current });
      continue;
    }
    const e = l.match(EFFORT_LINE);
    if (e) effort = e[1].toLowerCase();
    if (/Effort not supported/i.test(l)) effortSupported = false;
  }
  if (!rows.length) return null;
  return { rows, cursor: rows.findIndex((r) => r.cursor), current: rows.findIndex((r) => r.current), effort, effortSupported };
}

// Os modelos do seletor pelo nome curto que o gatilho guarda.
export const MODEL_KEYS = {
  default: /^Default\b/i,
  opus: /^Opus\b/i,
  fable: /^Fable\b/i,
  sonnet: /^Sonnet\b/i,
  haiku: /^Haiku\b/i,
};

// A ordem das setas no seletor: → sobe, ← desce, e dá a volta.
export const EFFORT_CYCLE = ['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'];

/** O diálogo "Switch model?" (ou o de esforço) que pede confirmação. */
export function confirmOption(raw) {
  const lines = raw.map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
  const q = lines.findIndex((l) => /^\s*(Switch model|Change effort|Switch effort)[^?]*\?\s*$/i.test(l));
  if (q < 0) return null;
  for (const l of lines.slice(q + 1)) {
    const m = l.match(/^\s*(?:❯\s*)?(\d+)\.\s+(Yes\b.*)$/i);
    if (m) return { n: Number(m[1]), label: m[2] };
  }
  return null;
}

const last = (lines, n = 14) => lines.filter((l) => l.trim()).slice(-n).join('\n');

/**
 * Digita o texto na caixa do prompt, com a guarda do rascunho: a primeira
 * letra vai sozinha e a caixa tem de ficar só com ela. Se já havia texto seu
 * ali, a letra sai (backspace) e a ação fica para depois.
 */
export async function guardedType(text, io) {
  const lines = await io.readScreen();
  if (!lines) return { retry: true, reason: 'não consegui ler a tela' };
  const box = promptBox(lines);
  // Sem o rodapé normal embaixo da caixa, algo está aberto (um diálogo, um
  // seletor, uma lista de sugestões): não é hora de digitar.
  if (!box || !box.footer) return { retry: true, reason: 'o terminal está com outra tela aberta' };
  if (!boxIsEmpty(box) && box.rows > 1) return { retry: true, reason: 'há um rascunho seu no prompt' };
  const first = text[0];
  const t1 = await io.type([{ text: first }]);
  if (!t1.ok) return { error: t1.error || 'não consegui digitar' };
  await io.sleep(450);
  const after = await io.readScreen();
  const box2 = after && promptBox(after, { menu: true });
  if (!box2 || box2.text !== first) {
    // havia um rascunho (ou a tela mudou): tira só a letra que pus
    await io.type([{ key: 'backspace' }]);
    return { retry: true, reason: 'há um rascunho seu no prompt' };
  }
  if (text.length > 1) {
    const t2 = await io.type([{ text: text.slice(1) }]);
    if (!t2.ok) return { error: t2.error || 'não consegui digitar' };
  }
  await io.sleep(350);
  return { ok: true };
}

// ── O rascunho de quem usa ──────────────────────────────────────────────
// Com texto seu na caixa do prompt, o Terminus guarda o texto, apaga, faz o que
// precisa e devolve o rascunho SEM enviar (pedido do dono, 25/09: "ele copia
// o que está escrito, apaga, manda o que precisa e traz de volta sem
// mandar"). Cada passo é conferido na tela; o que não dá para redigitar igual
// (várias linhas, imagem ou bloco colado, que a tela mostra só pelo marcador)
// não é tocado — a ação espera, como antes. Só teclas que existem nos dois
// sistemas: setas e backspace (ajudante do Windows, ponte do Mac, extensão).
const PASTED = /\[(Image|Pasted text|Pasted image)\b[^\]]*#\d+/i;

/** O rascunho da caixa, se dá para apagar e redigitar igual; null se não há ou se não dá. */
export function retypableDraft(box) {
  if (!box || boxIsEmpty(box) || box.rows !== 1) return null;
  const t = box.text;
  if (!t || [...t].length > 600 || PASTED.test(t) || /[\n\t]/.test(t)) return null;
  return t;
}

const keys = (key, n) => Array.from({ length: n }, () => ({ key, wait: 0 }));

/** Espera a caixa do prompt de volta e vazia (a mensagem foi, o seletor fechou). */
async function waitEmptyBox(io, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const lines = await io.readScreen();
    const box = lines && promptBox(lines, { menu: true });
    if (box && boxIsEmpty(box)) return true;
    await io.sleep(300);
  }
  return false;
}

/** O rodapé diz que há um rascunho guardado no stash do Claude Code ("› stashed"). */
export function stashedShown(lines) {
  return !!lines && lines.slice(-6).some((l) => /›\s*stashed\b/i.test(l));
}

/** Espera a caixa mostrar o rascunho de volta. */
async function waitDraftBack(io, draft, ms = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const lines = await io.readScreen();
    const box = lines && promptBox(lines, { menu: true });
    if (box && box.text === draft) return true;
    await io.sleep(300);
  }
  return false;
}

/**
 * Roda `fn` com o rascunho guardado. Devolve o resultado de `fn`, com
 * `draft: 'restored'` quando o rascunho voltou igual, `'stashed'` quando ele
 * ficou no stash do Claude Code (volta sozinho depois da próxima mensagem) e
 * `'lost'` quando não deu (o app põe o texto visto na área de transferência:
 * `io.draftLost(texto)`).
 *
 * O caminho principal é o stash do próprio Claude Code (Ctrl+S, `chat:stash`,
 * provado no 2.1.282 em 25/09): guarda o rascunho INTEIRO — várias linhas, o
 * que foi colado — e o devolve sozinho depois do envio (e depois do /model);
 * com a caixa vazia, o Ctrl+S devolve. Sem ele (Claude Code antigo, tecla
 * trocada), o rascunho de uma linha é apagado e redigitado.
 * @param {{ readScreen(): Promise<string[] | null>, type(steps: any[]): Promise<any>, sleep(ms: number): Promise<void>, draftLost?: (text: string, stillStashed?: boolean) => void }} io
 * @param {() => Promise<any>} fn
 */
export async function keepDraft(io, fn) {
  // o stash por Ctrl+S é exclusivo do Claude Code (chat:stash); outros agentes não o possuem
  if (io?.agent && io.agent !== 'claude') return fn();
  const lines = await io.readScreen();
  const box = lines && promptBox(lines);
  // sem a caixa normal à vista, quem decide é a própria ação (espera ou erra);
  // a sugestão cinza do Claude Code não é rascunho: a 1ª letra a tira
  if (!box || !box.footer || boxIsEmpty(box) || ghostSuggestion(lines)) return fn();
  const seen = box.text;

  await io.type([{ key: 'ctrl-s' }]);
  await io.sleep(500);
  const s1 = await io.readScreen();
  const b1 = s1 && promptBox(s1);
  if (b1 && boxIsEmpty(b1)) {
    let r;
    try {
      r = await fn();
    } finally {
      let back = await waitDraftBack(io, seen);
      let stillStashed = false;
      if (!back) {
        const l2 = await io.readScreen();
        const b2 = l2 && promptBox(l2, { menu: true });
        // nada foi enviado (ou o Claude Code não devolveu): com a caixa vazia, o Ctrl+S devolve
        if (b2 && boxIsEmpty(b2) && stashedShown(l2)) {
          await io.type([{ key: 'ctrl-s' }]);
          back = await waitDraftBack(io, seen, 2000);
        }
        if (!back) stillStashed = stashedShown(await io.readScreen());
      }
      if (!back) io.draftLost?.(seen, stillStashed);
      r = { ...(r ?? { error: 'a ação não terminou' }), draft: back ? 'restored' : stillStashed ? 'stashed' : 'lost' };
    }
    return r;
  }
  // o Ctrl+S mexeu em algo que não era o stash: não arrisca mais nada
  if (!b1 || b1.text !== seen) return { retry: true, reason: 'o prompt mudou enquanto eu guardava o rascunho' };

  const draft = retypableDraft(box);
  if (draft == null) return { retry: true, reason: 'há um rascunho seu no prompt (de várias linhas ou com algo colado: não dá para guardar e devolver igual)' };
  const n = [...draft].length;
  // o cursor para o fim e apaga tudo; tecla a mais numa caixa vazia não faz nada
  await io.type([...keys('right', n + 2), ...keys('backspace', n + 4)]);
  await io.sleep(400);
  const after = await io.readScreen();
  const abox = after && promptBox(after);
  if (!abox || !boxIsEmpty(abox)) {
    // Nem o Ctrl+S nem o apagar mexeram no texto: ele não é de ninguém — é a
    // sugestão cinza (sem o cursor para dizer, como na extensão do VS Code).
    // Segue: a 1ª letra da resposta a tira, e a guarda da 1ª letra confere
    // que a caixa ficou só com ela.
    if (abox && abox.text === draft) return { ...(await fn()), draft: 'none' };
    io.draftLost?.(draft);
    return { error: 'não consegui guardar o seu rascunho — ele foi para a área de transferência', draft: 'lost' };
  }
  let r;
  try {
    r = await fn();
  } finally {
    // devolve, sem Enter, e confere
    let back = false;
    if (await waitEmptyBox(io)) {
      await io.type([{ text: draft }]);
      await io.sleep(500);
      const l2 = await io.readScreen();
      const b2 = l2 && promptBox(l2, { menu: true });
      back = !!b2 && b2.text === draft;
    }
    if (!back) io.draftLost?.(draft);
    r = { ...(r ?? { error: 'a ação não terminou' }), draft: back ? 'restored' : 'lost' };
  }
  return r;
}

// O texto que vai para o terminal numa linha só: Enter no meio enviaria.
export function oneLine(text) {
  return String(text ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/[\t ]{2,}/g, ' ')
    .trim();
}

async function sendLine(text, io) {
  let line = oneLine(text);
  if (!line) return { error: 'mensagem vazia' };
  // Terminar numa @menção deixaria a lista de sessões aberta, e o Enter
  // escolheria a sugestão em vez de enviar: um espaço fecha a lista.
  if (/(^|\s)@("[^"]*"|\S+)$/.test(line)) line += ' ';
  const g = await guardedType(line, io);
  if (!g.ok) return g;
  const t = await io.type([{ key: 'enter' }]);
  if (!t.ok) return { error: t.error || 'não consegui enviar' };
  await io.sleep(900);
  const lines = await io.readScreen();
  const box = lines && promptBox(lines, { menu: true });
  // Enviada, a caixa esvazia (ou mostra a fila do Claude trabalhando). Um
  // comando / pode abrir a tela dele no lugar da caixa: também foi.
  if (box && !boxIsEmpty(box) && oneLine(box.text).endsWith(line.trim().slice(-12))) return { error: 'o texto ficou no prompt sem enviar' };
  return { ok: true, screen: lines ? last(lines, 8) : '' };
}

async function openModelPicker(io) {
  const g = await guardedType('/model', io);
  if (!g.ok) return g;
  await io.type([{ key: 'enter' }]);
  for (let i = 0; i < 6; i++) {
    await io.sleep(600);
    const lines = await io.readScreen();
    const picker = lines && parseModelPicker(lines);
    if (picker) return { ok: true, picker, lines };
  }
  return { error: 'o seletor do /model não abriu' };
}

async function finishPicker(io, target) {
  // `s` = só nesta sessão. Com o cache quente vem a confirmação.
  await io.type([{ text: 's' }]);
  for (let i = 0; i < 6; i++) {
    await io.sleep(700);
    const lines = await io.readScreen();
    if (!lines) continue;
    const c = confirmOption(lines);
    if (c) {
      await io.type([{ text: String(c.n) }]);
      await io.sleep(900);
      const after = (await io.readScreen()) || lines;
      return { ok: true, confirmed: true, screen: last(after, 6) };
    }
    const text = last(lines, 10);
    if (/for this session only/i.test(text)) return { ok: true, confirmed: false, screen: last(lines, 6) };
    if (/Kept model as/i.test(text)) return { ok: true, unchanged: true, screen: last(lines, 6) };
  }
  // O seletor ficou aberto: fecha, para o terminal não ficar preso nele.
  await io.type([{ key: 'esc' }]);
  return { error: `não consegui confirmar a troca${target ? ` para ${target}` : ''}` };
}

async function switchModel(action, io) {
  const want = MODEL_KEYS[action.model];
  if (!want) return { error: `modelo desconhecido: ${action.model}` };
  const o = await openModelPicker(io);
  if (!o.ok) return o;
  let { picker } = o;
  const target = picker.rows.findIndex((r) => want.test(r.label));
  if (target < 0) {
    await io.type([{ key: 'esc' }]);
    return { error: `o seletor não tem ${action.model}` };
  }
  const delta = target - picker.cursor;
  if (delta !== 0) {
    await io.type(Array.from({ length: Math.abs(delta) }, () => ({ key: delta > 0 ? 'down' : 'up', wait: 160 })));
    await io.sleep(500);
    const lines = await io.readScreen();
    picker = (lines && parseModelPicker(lines)) || picker;
    if (picker.cursor !== target) {
      await io.type([{ key: 'esc' }]);
      return { error: 'o cursor do seletor não chegou no modelo' };
    }
  }
  if (action.effort) {
    const e = await adjustEffort(action.effort, picker, io);
    if (!e.ok) return e;
  }
  return finishPicker(io, picker.rows[target].label);
}

async function adjustEffort(want, picker, io) {
  if (!picker.effortSupported || !picker.effort) {
    await io.type([{ key: 'esc' }]);
    return { error: 'este modelo não tem nível de esforço' };
  }
  const n = EFFORT_CYCLE.length;
  const to = EFFORT_CYCLE.indexOf(want);
  if (to < 0) {
    await io.type([{ key: 'esc' }]);
    return { error: `esforço desconhecido: ${want}` };
  }
  for (let guard = 0; guard < n + 1; guard++) {
    const from = EFFORT_CYCLE.indexOf(picker.effort);
    if (from === to) return { ok: true };
    const right = (to - from + n) % n;
    await io.type([{ key: right <= n - right ? 'right' : 'left' }]);
    await io.sleep(450);
    const lines = await io.readScreen();
    const p = lines && parseModelPicker(lines);
    if (!p?.effort) break;
    picker = p;
  }
  await io.type([{ key: 'esc' }]);
  return { error: `não consegui pôr o esforço em ${want}` };
}

async function switchEffort(action, io) {
  const o = await openModelPicker(io);
  if (!o.ok) return o;
  // o cursor já abre no modelo desta sessão
  const e = await adjustEffort(action.effort, o.picker, io);
  if (!e.ok) return e;
  return finishPicker(io, null);
}

async function switchMode(action, io) {
  let lines = await io.readScreen();
  if (!lines || !promptBox(lines)?.footer) return { retry: true, reason: 'o terminal está com outra tela aberta' };
  const start = screenMode(lines);
  if (!start) return { error: 'não achei o modo no rodapé do terminal' };
  if (start === action.mode) return { ok: true, unchanged: true };
  const seen = [start];
  for (let i = 0; i < 6; i++) {
    await io.type([{ key: 'shifttab' }]);
    await io.sleep(700);
    lines = (await io.readScreen()) || lines;
    const now = screenMode(lines);
    if (now === action.mode) return { ok: true, from: start, screen: last(lines, 3) };
    if (now && now === start) break; // deu a volta
    if (now) seen.push(now);
  }
  // Não existe neste modelo (auto no Haiku): o ciclo voltou ao começo.
  return { error: `o modo ${action.mode} não está disponível nesta sessão (ciclo: ${[...new Set(seen)].join(' → ')})` };
}

/**
 * Roda uma ação numa sessão.
 * @param {{ action: any, io: { readScreen(): Promise<string[] | null>, type(steps: any[]): Promise<{ ok?: boolean, error?: string }>, sleep(ms: number): Promise<void> } }} p
 * @returns {Promise<{ ok?: boolean, retry?: boolean, reason?: string, error?: string, [k: string]: any }>}
 */
export async function runAction({ action, io }) {
  // tudo o que passa pela caixa do prompt guarda e devolve o seu rascunho;
  // o modo (shift+tab) não mexe nela
  switch (action?.kind) {
    case 'text':
      return keepDraft(io, () => sendLine(action.text, io));
    case 'command': {
      const cmd = oneLine(action.command);
      if (!cmd.startsWith('/')) return { error: 'o comando precisa começar com /' };
      return keepDraft(io, () => sendLine(cmd, io));
    }
    case 'model':
      return keepDraft(io, () => switchModel(action, io));
    case 'effort':
      return keepDraft(io, () => switchEffort(action, io));
    case 'mode':
      return switchMode(action, io);
    default:
      return { error: `ação desconhecida: ${action?.kind}` };
  }
}

/**
 * Ações que só rodam com a sessão parada. Mensagem vai para a fila do Claude
 * Code; modelo, esforço e modo trocam na hora, mesmo no meio do turno (pedido
 * do dono, 25/09: "pra trocar modelo e esforço não precisa esperar a sessão
 * terminar, só enviar" — provado no 2.1.282: com a sessão trabalhando, o
 * /model abre o seletor, o "s" aplica só nela e o turno segue até o fim). Só o
 * comando de barra (/compact e afins) espera o turno acabar.
 */
export function needsIdle(action) {
  return action?.kind === 'command';
}
