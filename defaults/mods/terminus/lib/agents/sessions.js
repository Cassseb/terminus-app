// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/agents/sessions.mjs, c2601d8), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// As sessões do Codex e do OpenCode no mesmo formato das do Claude Code (o
// que buildSnapshot monta), e as respostas do cartão no idioma de cada um.
// Funções puras: quem lê disco e processos é codex.mjs / opencode.mjs.
import { replyFromText } from '../pending.js';
import { codexWindows } from './codex.js';
import { agyState, agyWindows } from './agy.js';

export const AGENT_LABEL = { codex: 'Codex', opencode: 'OpenCode', agy: 'Antigravity' };

/** @param {string | null | undefined} p */
function baseName(p) {
  return String(p || '').split(/[\\/]/).filter(Boolean).pop() || '~';
}

/** Uma janela cujo reset já passou vale 0% (como rollOver em snapshot.mjs). */
function rolled(w, now) {
  return w.resetsAt && w.resetsAt <= now ? { ...w, used: 0, resetsAt: null, rolled: true } : { ...w, rolled: false };
}

/** O que é comum a toda sessão que não é do Claude Code. */
function base(agent, { id, pid, name, cwd, state, since, model, effort, ctx, cost, pending, agentLimits, git = null, mode = null }) {
  return {
    id,
    pid,
    agent,
    name,
    peer: null,
    state,
    waitingFor: pending?.kind === 'question' ? 'responder a pergunta' : pending?.kind === 'permission' ? 'permissão' : null,
    since,
    cwd: cwd || '',
    dirName: baseName(cwd),
    git,
    model,
    effort: effort ?? null,
    thinking: false,
    fast: false,
    ctx,
    cost,
    projectDir: null,
    cache: null,
    pending,
    where: null,
    mode,
    feedAt: null,
    agentLimits,
  };
}

/**
 * Uma sessão do Codex (codex.mjs: createCodexReader().read()).
 * @param {{ id: string, pid: number, cwd: string | null, title: string | null, info: any, git?: any }} x
 * @param {number} now
 */
export function codexSession(x, now) {
  const i = x.info;
  const state = i?.state ?? 'idle';
  let pending = null;
  if (i?.question) {
    pending = {
      kind: 'question',
      key: i.question.key,
      at: i.question.at,
      context: null,
      questions: i.question.questions.map(({ id, ...q }) => q),
    };
  } else if (state === 'idle' && i?.lastAgentMessage) {
    pending = replyFromText(i.lastAgentMessage, `codex:${x.id}:${i.lastAgentAt ?? ''}`, i.lastAgentAt ?? null);
  }
  const windows = i?.rateLimits ? codexWindows(i.rateLimits).map((w) => rolled(w, now)) : [];
  return base('codex', {
    id: x.id,
    pid: x.pid,
    name: x.title || baseName(x.cwd),
    cwd: x.cwd,
    state,
    since: i?.since ?? i?.startedAt ?? null,
    model: i?.model ? { label: i.model, family: 'other' } : null,
    effort: i?.effort,
    ctx: i?.ctx?.size ? { usedTokens: i.ctx.usedTokens ?? null, size: i.ctx.size, pct: i.ctx.pct ?? null } : null,
    cost: codexCost(i),
    pending,
    agentLimits: windows.length ? { name: AGENT_LABEL.codex, windows } : null,
    git: x.git ?? null,
    mode: codexMode(i),
  });
}

/**
 * O modo do Codex no idioma do chip do notch (o mesmo do Claude Code): plano,
 * só leitura, auto (o padrão dele: edita na pasta e roda comandos, pergunta o
 * resto), manual (pergunta quase tudo) ou permissão total.
 * @param {{ collab?: string | null, sandbox?: string | null, approval?: string | null } | null | undefined} i
 */
export function codexMode(i) {
  if (!i) return null;
  if (i.collab === 'plan') return 'plan';
  if (i.sandbox === 'danger-full-access') return 'bypassPermissions';
  if (i.sandbox === 'read-only') return 'readOnly';
  if (i.approval === 'untrusted') return 'default';
  if (i.sandbox === 'workspace-write') return 'auto';
  return null;
}

/**
 * O que a linha do Claude Code mostra em dólar, duração e linhas, no Codex:
 * os tokens da sessão (ele não diz o custo), de quando ela abriu até o último
 * evento, e as linhas dos patches que entraram.
 */
export function codexCost(i) {
  if (!i) return null;
  const durationMs = i.startedAt && i.lastAt && i.lastAt > i.startedAt ? i.lastAt - i.startedAt : null;
  const tokens = typeof i.tokens === 'number' && i.tokens > 0 ? i.tokens : null;
  const lines = i.lines ?? null;
  if (durationMs == null && tokens == null && !lines) return null;
  return { usd: null, durationMs, linesAdded: lines ? lines.added : null, linesRemoved: lines ? lines.removed : null, tokens };
}

/** O nome de um perfil do Codex: ~/.codex → "Codex", ~/.codex2 → "Codex 2", outra pasta → "Codex (pasta)". */
export function codexProfileName(home) {
  const b = baseName(home);
  const m = b.match(/^\.codex[-_ ]?(.*)$/);
  if (!m) return `${AGENT_LABEL.codex} (${b})`;
  return m[1] ? `${AGENT_LABEL.codex} ${m[1]}` : AGENT_LABEL.codex;
}

/**
 * Os limites de cada conta do Codex, para a coluna de limites: uma por pasta
 * (~/.codex, ~/.codex2…), com o plano e de quando é a leitura — só das que
 * têm sessão aberta agora (`openHomes`; pedido de 28/09: "só as sessões que
 * estão abertas no terminal").
 * @param {Array<{ home: string, rateLimits: any, at: number }>} all
 * @param {number} now
 * @param {Set<string> | string[]} openHomes
 */
export function codexAccounts(all, now, openHomes) {
  const open = new Set(openHomes);
  const list = all.filter((x) => open.has(x.home));
  const named = all.length > 1;
  return list
    .map((x) => ({
      id: `codex:${x.home}`,
      agent: 'codex',
      name: named ? codexProfileName(x.home) : AGENT_LABEL.codex,
      plan: typeof x.rateLimits?.plan_type === 'string' ? x.rateLimits.plan_type : null,
      observedAt: x.at ?? null,
      windows: codexWindows(x.rateLimits).map((w) => rolled(w, now)),
    }))
    .filter((a) => a.windows.length);
}

/** As opções de permissão do OpenCode, na ordem do cartão. */
export const OPENCODE_PERMISSION = [
  { label: 'Permitir uma vez', reply: 'once' },
  { label: 'Sempre permitir', reply: 'always' },
  { label: 'Negar', reply: 'reject' },
];

/**
 * Uma sessão do OpenCode (o arquivo do plugin, opencode.mjs).
 * @param {any} o
 */
export function opencodeSession(o) {
  let pending = null;
  if (o.question?.id && Array.isArray(o.question.questions) && o.question.questions.length) {
    pending = {
      kind: 'question',
      key: o.question.id,
      at: o.question.at ?? null,
      context: null,
      questions: o.question.questions.map((q) => ({
        question: String(q.question ?? ''),
        header: q.header ? String(q.header) : null,
        multiSelect: q.multiple === true,
        options: (Array.isArray(q.options) ? q.options : []).map((op) => ({ label: String(op.label ?? ''), description: op.description ? String(op.description) : null })),
      })),
    };
  } else if (o.permission?.id) {
    const what = o.permission.permission ? String(o.permission.permission) : 'uma ferramenta';
    pending = {
      kind: 'permission',
      source: 'screen',
      key: o.permission.id,
      at: o.permission.at ?? null,
      title: `Posso usar ${what}?`,
      tool: what,
      detail: (o.permission.patterns ?? []).join(' '),
      preview: [],
      options: OPENCODE_PERMISSION.map(({ label }) => ({ label })),
      context: null,
    };
  } else if (o.status === 'idle' && o.text) {
    pending = replyFromText(o.text, `opencode:${o.id}:${o.textAt ?? ''}`, o.textAt ?? null);
  }
  const t = o.tokens;
  return base('opencode', {
    id: o.id,
    pid: o.pid,
    name: o.title && !/^New session\b/i.test(o.title) ? o.title : baseName(o.directory),
    cwd: o.directory,
    state: o.question || o.permission ? 'waiting' : o.status === 'busy' ? 'busy' : 'idle',
    since: o.since ?? null,
    model: o.model?.id ? { label: o.model.id, family: 'other' } : null,
    effort: null,
    // o OpenCode não diz o tamanho do contexto do modelo: só os tokens do último turno
    ctx: t ? { usedTokens: (t.input ?? 0) + (t.cacheRead ?? 0) + (t.output ?? 0), size: null, pct: null } : null,
    cost: typeof o.cost === 'number' && o.cost > 0 ? { usd: o.cost, durationMs: null, linesAdded: null, linesRemoved: null } : null,
    pending,
    agentLimits: null,
  });
}

/**
 * A resposta do cartão como pedido ao plugin do OpenCode. null: não dá.
 * @param {any} pending
 * @param {any} answer  { answers: [{option}|{options}|{text}] } | { option, text? } | { text }
 * @param {string} sessionID
 */
export function opencodeRequest(pending, answer, sessionID) {
  if (!pending) return null;
  if (pending.kind === 'question') {
    const list = Array.isArray(answer?.answers) ? answer.answers : Number.isInteger(answer?.option) ? [{ option: answer.option }] : answer?.text ? [{ text: answer.text }] : [];
    if (list.length !== pending.questions.length) return null;
    const answers = [];
    for (let i = 0; i < list.length; i++) {
      const q = pending.questions[i];
      const a = list[i];
      if (Number.isInteger(a?.option) && q.options[a.option]) answers.push([q.options[a.option].label]);
      else if (Array.isArray(a?.options) && a.options.every((k) => q.options[k])) answers.push(a.options.map((k) => q.options[k].label));
      else if (typeof a?.text === 'string' && a.text.trim()) answers.push([a.text.trim()]);
      else return null;
    }
    return { kind: 'question', sessionID, requestID: pending.key, answers };
  }
  if (pending.kind === 'permission') {
    const o = OPENCODE_PERMISSION[answer?.option];
    return o ? { kind: 'permission', sessionID, requestID: pending.key, reply: o.reply } : null;
  }
  if (pending.kind === 'reply') {
    const text = typeof answer?.text === 'string' ? answer.text.trim() : '';
    return text ? { kind: 'reply', sessionID, text } : null;
  }
  return null;
}

const clean = (t) => String(t ?? '').replace(/[\r\n]+/g, ' ').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim().slice(0, 2000);

/**
 * As teclas de uma resposta no terminal do Codex, como provadas contra o
 * codex-cli 0.153.4 num pseudoterminal (28/09/2026):
 *  - pergunta (request_user_input): o número da opção escolhe e passa para a
 *    próxima; a resposta própria é a última linha ("None of the above"),
 *    Tab abre a nota, o texto e Enter; com várias perguntas, Enter no fim
 *    envia todas (quem chama confere a tela e manda o Enter se preciso);
 *  - pergunta no fim do turno: o texto e Enter, na caixa do prompt.
 * null: não há jeito seguro (múltipla escolha, resposta incompleta).
 * @param {any} pending
 * @param {any} answer
 */
export function codexSteps(pending, answer) {
  if (!pending) return null;
  if (pending.kind === 'reply') {
    const text = clean(answer?.text);
    return text ? [{ text }, { wait: 900 }, { key: 'enter' }] : null;
  }
  if (pending.kind !== 'question') return null;
  const list = Array.isArray(answer?.answers) ? answer.answers : Number.isInteger(answer?.option) ? [{ option: answer.option }] : answer?.text ? [{ text: answer.text }] : [];
  if (list.length !== pending.questions.length) return null;
  const steps = [];
  for (let i = 0; i < pending.questions.length; i++) {
    const q = pending.questions[i];
    const a = list[i];
    if (q.multiSelect) return null;
    if (Number.isInteger(a?.option) && a.option >= 0 && a.option < q.options.length) {
      steps.push({ text: String(a.option + 1), wait: 900 });
    } else if (clean(a?.text)) {
      for (let k = 0; k < q.options.length; k++) steps.push({ key: 'down', wait: 120 });
      steps.push({ key: 'tab', wait: 500 }, { text: clean(a.text), wait: 300 }, { key: 'enter', wait: 900 });
    } else {
      return null;
    }
  }
  return steps;
}

/** A tela do Codex ainda mostra o cartão de perguntas (falta o Enter de enviar todas)? */
export const codexQuestionOpen = (lines) => Array.isArray(lines) && lines.some((l) => /enter to submit (all|answer)/.test(l));

function parseAgyModel(p) {
  const m = p?.model;
  if (!m?.display_name && !m?.id) return { model: null, effort: null, thinking: false };
  const raw = String(m.display_name || m.id).trim();
  let label = raw;
  let parsedEffort = null;
  let thinking = Boolean(p?.thinking?.enabled);
  label = label.replace(/\s*\((auto|default)\)\s*$/i, '').trim();
  const match = label.match(/^(.*?)\s*\((low|medium|high|xhigh|max|thinking)\)\s*$/i);
  if (match) {
    label = match[1].trim();
    const tag = match[2].toLowerCase();
    if (tag === 'thinking') thinking = true;
    else parsedEffort = tag;
  }
  const effort = p?.effort?.level || m.effort || parsedEffort || null;
  const lower = `${m.id || ''} ${raw}`.toLowerCase();
  let family = 'other';
  if (lower.includes('argon') || lower.includes('fable')) family = 'fable';
  else if (lower.includes('opus') || lower.includes('ultra')) family = 'opus';
  else if (lower.includes('pro') || lower.includes('sonnet')) family = 'sonnet';
  else if (lower.includes('flash') || lower.includes('haiku') || lower.includes('lite')) family = 'haiku';
  return { model: { label: label || raw, family }, effort, thinking };
}

/**
 * Uma sessão do Antigravity CLI (agy.mjs): o retrato da linha de status dele,
 * o processo achado pelo Terminus e o fim da conversa.
 * @param {{ feed: any, pid: number, last: { text: string | null, at: number | null, waitingModel: boolean } | null, perm?: any, git?: any }} x
 * @param {number} now
 */
export function agySession(x, now) {
  const p = x.feed.payload;
  const id = String(p.conversation_id || p.session_id);
  const cwd = p.workspace?.current_dir || p.cwd || '';
  let state = agyState(p);
  if (state === 'idle' && x.last?.waitingModel) state = 'busy';
  let pending = null;
  if (state === 'waiting') {
    // o pedido como a tela dele mostra (lido pelo Terminus), com as opções; sem a tela, só o aviso
    const perm = x.perm ?? null;
    pending = {
      kind: 'permission',
      source: 'screen',
      key: perm ? `agy:${id}:perm:${perm.sig}` : `agy:${id}:perm:${x.feed.receivedAt}`,
      at: x.feed.receivedAt,
      title: perm?.title ?? 'O Antigravity pede uma permissão',
      tool: perm?.tool ?? 'uma ferramenta',
      detail: perm?.detail ?? 'responda no terminal dele',
      preview: perm?.preview ?? [],
      options: perm?.options ?? [],
      context: null,
    };
  } else if (state === 'idle' && x.last?.text) {
    pending = replyFromText(x.last.text, `agy:${id}:${x.last.at ?? ''}`, x.last.at ?? null);
  }
  const cw = p.context_window;
  const windows = agyWindows(p, now).map((w) => rolled(w, now));
  const { model, effort, thinking } = parseAgyModel(p);
  const baseSess = base('agy', {
    id,
    pid: x.pid,
    name: baseName(cwd),
    cwd,
    state,
    since: x.feed.receivedAt ?? null,
    model,
    effort,
    ctx: cw?.context_window_size ? { usedTokens: (cw.total_input_tokens ?? 0) + (cw.total_output_tokens ?? 0), size: cw.context_window_size, pct: cw.used_percentage ?? null } : null,
    cost: null,
    pending,
    agentLimits: windows.length ? { name: p.plan_tier ? `Antigravity · ${p.plan_tier}` : 'Antigravity', windows } : null,
    git: x.git ?? x.feed?.computed?.git ?? (p.vcs?.branch ? { branch: p.vcs.branch, dirty: !!p.vcs.dirty, ahead: 0, behind: 0 } : null),
  });
  return { ...baseSess, thinking };
}

/**
 * Os limites de cada conta aberta do Antigravity CLI, para a coluna de limites
 * do Terminus (ao lado do Claude e do Codex): agrupa por conta (email) a partir
 * das sessões abertas, pegando a leitura mais recente.
 * @param {Array<{ feed: any, pid: number }>} all
 * @param {number} now
 */
export function agyAccounts(all, now) {
  if (!Array.isArray(all) || !all.length) return [];
  const byAcct = new Map();
  for (const x of all) {
    const f = x?.feed ?? x;
    const p = f?.payload;
    if (!p?.quota) continue;
    const key = String(p.email || 'default');
    const prev = byAcct.get(key);
    if (!prev || Number(f.receivedAt) > Number(prev.receivedAt)) byAcct.set(key, f);
  }
  const named = byAcct.size > 1;
  const out = [];
  for (const [key, f] of byAcct) {
    const p = f.payload;
    const windows = agyWindows(p, now).map((w) => rolled(w, now));
    if (!windows.length) continue;
    out.push({
      id: `agy:${key}`,
      agent: 'agy',
      name: named && p.email ? `${AGENT_LABEL.agy} (${p.email.split('@')[0]})` : AGENT_LABEL.agy,
      plan: typeof p.plan_tier === 'string' ? p.plan_tier : (typeof p.email === 'string' ? p.email : null),
      observedAt: f.receivedAt ?? null,
      windows,
    });
  }
  return out;
}
