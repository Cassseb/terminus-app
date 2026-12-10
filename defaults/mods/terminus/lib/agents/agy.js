// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/agents/agy.mjs, 915b00b), sem mudar a lógica.
// Só as funções puras (agyLastTurn, agyState, agyWindows, agyPromptEmpty, agyPermissionFromScreen, agyPermissionSteps, formatAgyModelTarget), literais: o resto do arquivo usa Node (fs, os e path: os retratos, a conversa e o settings.json do agy) e não vem para cá.
// Com as constantes do topo que elas usam (AGY_FEED_TTL_MS, RULE, OPTION, hash), também literais.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.

/** O retrato que vale: mais novo que isto, ou a sessão fechou sem avisar. */
export const AGY_FEED_TTL_MS = 12 * 3600e3;

// ─── A tela do agy (02/10, provado no 1.2.15 no console do Windows) ─────────
// A caixa do prompt fica entre duas réguas (─────), com "> " na frente; vazia,
// é só ">". O pedido de permissão vem como
//   ● Bash(Get-ChildItem …)
//   Requesting permission for:
//      Get-ChildItem -Path …
//   Run this command?
//   > 1. Yes, run command
//     2. Yes, and always allow in this conversation for commands that start with '…'
//     3. Yes, and always allow for commands that start with '…' (Persist to settings.json)
//     4. No, cancel
//   ↑/↓ Navigate · tab Amend · ctrl+g edit/expand command
// e se responde com as setas e o Enter.
const RULE = /^\s*─{10,}\s*$/;

const OPTION = /^\s*(>)?\s*(\d+)\.\s+(.*)$/;

const hash = (s) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

/**
 * O fim da conversa: a última resposta do modelo, quando foi, e se o último
 * passo é um pedido ainda sem resposta (então ele está trabalhando).
 * @param {string} text o transcript.jsonl
 */
export function agyLastTurn(text) {
  let last = null;
  let lastUser = null;
  for (const line of String(text ?? '').split('\n')) {
    if (!line.trim()) continue;
    let o;
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    if (o.type === 'USER_INPUT') lastUser = o;
    const content = typeof o.content === 'string' ? o.content : (typeof o.message?.content === 'string' ? o.message.content : null);
    if (o.type === 'PLANNER_RESPONSE' && o.source === 'MODEL' && content && content.trim()) {
      last = { ...o, content };
    }
  }
  const at = (o) => (o?.created_at ? Date.parse(o.created_at) : null);
  return {
    text: last?.content ?? null,
    at: at(last),
    waitingModel: !!lastUser && (!last || Number(lastUser.step_index) > Number(last.step_index)),
  };
}

/** O estado do agy, nas palavras do Terminus. */
export function agyState(payload) {
  if (payload?.tool_confirmation_pending) return 'waiting';
  const s = String(payload?.agent_state ?? '');
  return s === 'idle' || s === '' ? 'idle' : 'busy';
}

/**
 * A cota do plano no formato das janelas de limite: o quanto já foi (1 − a
 * fração que resta) e quando renova. O agy 1.2.15 manda as janelas por família
 * (provado em 02/10): gemini-5h e gemini-weekly para os Gemini, 3p-5h e
 * 3p-weekly para os modelos de terceiros (Claude, GPT) dentro do Antigravity.
 * Vale a família do modelo em uso.
 */
export function agyWindows(payload, now) {
  const q = payload?.quota;
  if (!q || typeof q !== 'object') return [];
  const name = `${payload?.model?.id ?? ''} ${payload?.model?.display_name ?? ''}`;
  const fam = /gemini|argon/i.test(name) || !q['3p-5h'] ? 'gemini' : '3p';
  const one = (key, id, label) => {
    const m = q[key];
    if (!m || typeof m.remaining_fraction !== 'number') return null;
    const secs = Number(m.reset_in_seconds);
    const resetsAt = m.reset_time ? Date.parse(m.reset_time) : Number.isFinite(secs) ? now + secs * 1000 : null;
    return { id, label, used: Math.max(0, Math.min(100, Math.round((1 - m.remaining_fraction) * 1000) / 10)), resetsAt: Number.isFinite(resetsAt) ? resetsAt : null };
  };
  const named = [
    one(`${fam}-5h`, 'five_hour', '5h'),
    one(`${fam}-weekly`, 'seven_day', '7d'),
    fam === 'gemini' ? one('gemini-argon-wtu-weekly', 'weekly_scoped', '7d Argon') : null,
  ].filter(Boolean);
  if (named.length) return named;
  // outra forma (uma cota por modelo): a janela cai como a de 5 h quando renova em até 5 h, senão como a longa
  const id = payload?.model?.id;
  const mine = (id && q[id]) || Object.values(q)[0];
  if (!mine || typeof mine.remaining_fraction !== 'number') return [];
  const secs = Number(mine.reset_in_seconds);
  const resetsAt = mine.reset_time ? Date.parse(mine.reset_time) : Number.isFinite(secs) ? now + secs * 1000 : null;
  const horizon = resetsAt ? resetsAt - now : Infinity;
  const winId = horizon <= 5.2 * 3600e3 ? 'five_hour' : 'seven_day';
  return [
    {
      id: winId,
      label: winId === 'five_hour' ? '5h' : '7d',
      used: Math.max(0, Math.min(100, Math.round((1 - mine.remaining_fraction) * 1000) / 10)),
      resetsAt: Number.isFinite(resetsAt) ? resetsAt : null,
    },
  ];
}

/** A caixa do prompt do agy está vazia? (null: não achei a caixa) */
export function agyPromptEmpty(lines) {
  const ls = Array.isArray(lines) ? lines.map(String) : [];
  for (let i = ls.length - 2; i >= 0; i--) {
    if (!RULE.test(ls[i])) continue;
    const m = /^>(?:\s(.*))?$/.exec(ls[i + 1]);
    if (!m) continue;
    let text = (m[1] ?? '').trim();
    for (let k = i + 2; k < ls.length && !RULE.test(ls[k]); k++) text += ls[k].trim();
    return !text;
  }
  return null;
}

/**
 * O pedido de permissão que a tela do agy mostra agora, ou null.
 * @returns {{ title: string, tool: string | null, detail: string, preview: string[], options: Array<{ label: string }>, cursor: number, sig: string } | null}
 */
export function agyPermissionFromScreen(lines) {
  const ls = Array.isArray(lines) ? lines.map(String) : [];
  let r = -1;
  for (let i = ls.length - 1; i >= 0; i--) {
    if (/^\s*Requesting permission\b/i.test(ls[i])) {
      r = i;
      break;
    }
  }
  if (r < 0) return null;
  const first = ls.findIndex((l, i) => i > r && /^\s*>?\s*1\.\s/.test(l));
  if (first < 0) return null;
  let q = first - 1;
  while (q > r && !ls[q].trim()) q--;
  if (q <= r) return null;
  const title = ls[q].trim();
  const preview = ls.slice(r + 1, q).map((l) => l.trim()).filter(Boolean);
  const options = [];
  let cursor = 0;
  for (let i = first; i < ls.length; i++) {
    const l = ls[i];
    if (!l.trim() || /↑\/↓|esc to cancel/i.test(l) || RULE.test(l)) break;
    const m = OPTION.exec(l);
    if (m && Number(m[2]) === options.length + 1) {
      if (m[1]) cursor = options.length;
      options.push({ label: m[3].trim() });
    } else if (options.length) options[options.length - 1].label += ` ${l.trim()}`;
  }
  if (!options.length) return null;
  let tool = null;
  for (let i = r - 1; i >= Math.max(0, r - 8); i--) {
    const m = /^\s*●\s+([A-Za-z][\w-]*)\(/.exec(ls[i]);
    if (m) {
      tool = m[1];
      break;
    }
  }
  return { title, tool, detail: preview.join(' ').slice(0, 400), preview, options, cursor, sig: hash(`${title}|${preview.join('|')}|${options.map((o) => o.label).join('|')}`) };
}

/** As teclas para escolher a opção `option` do pedido de permissão (das setas até o Enter). */
export function agyPermissionSteps(perm, option) {
  if (!perm || !Number.isInteger(option) || option < 0 || option >= perm.options.length) return null;
  const moves = option - (perm.cursor ?? 0);
  const key = moves < 0 ? 'up' : 'down';
  return [...Array.from({ length: Math.abs(moves) }, () => ({ key, wait: 150 })), { key: 'enter', wait: 600 }];
}

/**
 * Mapeia o modelo e o esforço do Terminus para o padrão oficial do Antigravity CLI.
 * Ex: 'Gemini 4 Argon (High)', 'Gemini 3.8 Flash (Medium)', 'Claude Sonnet 5.5 (High)'
 */
export function formatAgyModelTarget(currentModelLabel, action) {
  const MODEL_MAP = {
    fable: 'Gemini 4 Argon',
    argon: 'Gemini 4 Argon',
    haiku: 'Gemini 3.8 Flash',
    flash: 'Gemini 3.8 Flash',
    sonnet: 'Claude Sonnet 5.5',
    pro: 'Claude Sonnet 5.5',
    opus: 'Claude Opus 5.5',
    ultra: 'Claude Opus 5.5',
    default: 'Gemini 3.8 Flash',
  };

  let modelName = null;
  let effort = null;

  if (action?.kind === 'model') {
    modelName = MODEL_MAP[action.model] || action.model;
    if (action.effort) effort = action.effort;
  } else if (action?.kind === 'effort') {
    effort = action.effort;
    const cur = currentModelLabel || 'Gemini 3.8 Flash';
    modelName = cur.replace(/\s*\([^)]*\)\s*$/g, '').trim();
  }

  if (!modelName) modelName = 'Gemini 3.8 Flash';
  const effortTitle = effort
    ? effort.charAt(0).toUpperCase() + effort.slice(1).toLowerCase()
    : 'Medium';

  const full = `${modelName} (${effortTitle})`;
  let family = 'haiku';
  const lower = full.toLowerCase();
  if (lower.includes('argon') || lower.includes('fable')) family = 'fable';
  else if (lower.includes('opus') || lower.includes('ultra')) family = 'opus';
  else if (lower.includes('pro') || lower.includes('sonnet')) family = 'sonnet';
  else if (lower.includes('flash') || lower.includes('haiku')) family = 'haiku';

  return { full, label: modelName, effort: (effort || 'medium').toLowerCase(), family };
}
