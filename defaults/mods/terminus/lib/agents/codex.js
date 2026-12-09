// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/agents/codex.mjs, c2601d8), sem mudar a lógica.
// Só as funções puras (parseWinLocks, parseRollout, codexWindows, patchLines, patchFailed, addPatchLines, parseJsonl, parseSessionIndex), literais: o resto do arquivo usa Node (fs e path: as pastas, as travas pelo lsof e a leitura dos rollouts) e não vem para cá.
// Com as constantes do topo que elas usam (LOCK_DIR, ID_RE, num, QUESTION_TOOLS), também literais.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.

const LOCK_DIR = 'thread-writer-locks';

const ID_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const QUESTION_TOOLS = new Set(['request_user_input']);

/**
 * A resposta do `terminus-win locks <pasta>...` (Windows) → o mesmo mapa do
 * parseLockHolders: id da sessão → pid que segura a trava.
 * @param {any} r  { locks: [{ file, pid }] }
 */
export function parseWinLocks(r) {
  const out = new Map();
  for (const l of Array.isArray(r?.locks) ? r.locks : []) {
    const file = String(l?.file ?? '');
    const pid = Number(l?.pid);
    if (!file.toLowerCase().endsWith('.lock') || !Number.isInteger(pid) || pid <= 0) continue;
    const sep = file.includes('\\') ? '\\' : '/';
    const parts = file.split(sep);
    if (parts.length < 3 || parts[parts.length - 2] !== LOCK_DIR) continue;
    const id = parts[parts.length - 1].match(ID_RE)?.[1];
    if (id && !out.has(id)) out.set(id, { pid, home: parts.slice(0, -2).join(sep) });
  }
  return out;
}

/**
 * O que o rollout diz da sessão, das linhas já interpretadas (em ordem).
 * @param {any[]} entries
 */
export function parseRollout(entries) {
  const r = {
    id: null,
    cwd: null,
    startedAt: null,
    model: null,
    effort: null,
    approval: null,
    // o sandbox (read-only, workspace-write, danger-full-access) e o modo de colaboração (default, plan)
    sandbox: null,
    collab: null,
    // o total de tokens da sessão (o Codex não diz o custo em dólar) e a hora do último evento
    tokens: null,
    lastAt: null,
    state: 'idle',
    since: null,
    ctx: null,
    rateLimits: null,
    rateLimitsAt: null,
    lastAgentMessage: null,
    lastAgentAt: null,
    turnId: null,
    question: null,
  };
  const calls = new Map();
  for (const e of entries) {
    const p = e?.payload ?? {};
    const at = Date.parse(e?.timestamp) || null;
    if (at && (!r.lastAt || at > r.lastAt)) r.lastAt = at;
    if (e?.type === 'session_meta') {
      r.id = p.id ?? p.session_id ?? r.id;
      r.cwd = p.cwd ?? r.cwd;
      r.startedAt = Date.parse(p.timestamp) || at || r.startedAt;
    } else if (e?.type === 'turn_context') {
      r.cwd = p.cwd ?? r.cwd;
      r.model = p.model ?? r.model;
      r.effort = p.effort ?? p.reasoning_effort ?? p.collaboration_mode?.settings?.reasoning_effort ?? r.effort;
      r.approval = p.approval_policy ?? r.approval;
      r.sandbox = p.sandbox_policy?.type ?? r.sandbox;
      r.collab = p.collaboration_mode?.mode ?? r.collab;
    } else if (e?.type === 'event_msg') {
      if (p.type === 'thread_settings_applied') {
        const s = p.thread_settings ?? {};
        r.model = s.model ?? r.model;
        r.effort = s.reasoning_effort ?? r.effort;
        r.approval = s.approval_policy ?? r.approval;
        r.cwd = s.cwd ?? r.cwd;
        r.collab = s.collaboration_mode?.mode ?? r.collab;
      } else if (p.type === 'task_started') {
        r.state = 'busy';
        r.since = (num(p.started_at) ? p.started_at * 1000 : null) ?? at;
        r.turnId = p.turn_id ?? null;
        if (typeof p.collaboration_mode_kind === 'string') r.collab = p.collaboration_mode_kind;
        if (num(p.model_context_window)) r.ctx = { ...(r.ctx ?? {}), size: p.model_context_window };
      } else if (p.type === 'task_complete' || p.type === 'turn_aborted') {
        r.state = 'idle';
        r.since = (num(p.completed_at) ? p.completed_at * 1000 : null) ?? at;
        if (typeof p.last_agent_message === 'string' && p.last_agent_message.trim()) {
          r.lastAgentMessage = p.last_agent_message;
          r.lastAgentAt = r.since;
        }
      } else if (p.type === 'token_count') {
        const info = p.info ?? {};
        const size = num(info.model_context_window) ?? r.ctx?.size ?? null;
        const last = info.last_token_usage ?? {};
        const used = num(last.total_tokens) ?? (num(last.input_tokens) ?? 0) + (num(last.output_tokens) ?? 0);
        if (size) r.ctx = { usedTokens: used, size, pct: Math.min(100, (used / size) * 100) };
        const total = num(info.total_token_usage?.total_tokens);
        if (total != null) r.tokens = total;
        if (p.rate_limits) {
          r.rateLimits = p.rate_limits;
          r.rateLimitsAt = at;
        }
      }
    } else if (e?.type === 'response_item') {
      if (p.type === 'function_call' && QUESTION_TOOLS.has(p.name)) calls.set(p.call_id, { p, at });
      else if (p.type === 'function_call_output') calls.delete(p.call_id);
    }
  }
  // a pergunta ainda sem resposta (a mais nova)
  for (const { p, at } of [...calls.values()].reverse()) {
    let args = null;
    try {
      args = JSON.parse(p.arguments);
    } catch {}
    const qs = Array.isArray(args?.questions) ? args.questions : [];
    if (!qs.length) continue;
    r.question = {
      key: p.call_id,
      at,
      questions: qs.map((q) => ({
        id: q.id ? String(q.id) : null,
        question: String(q.question ?? q.title ?? ''),
        header: q.header ? String(q.header) : null,
        multiSelect: q.multiple === true || q.multi_select === true,
        options: (Array.isArray(q.options) ? q.options : []).map((o) => ({ label: String(o.label ?? ''), description: o.description ? String(o.description) : null })),
      })),
    };
    r.state = 'waiting';
    break;
  }
  return r;
}

/**
 * Os limites do Codex no formato do notch: a janela de 5 h e a da semana
 * (pelo tamanho em minutos), percentual 0–100, reset em ms.
 * @param {any} rl
 */
export function codexWindows(rl) {
  const out = [];
  for (const w of [rl?.primary, rl?.secondary]) {
    if (!w || num(w.used_percent) == null) continue;
    const min = num(w.window_minutes);
    const id = min === 300 ? 'five_hour' : min === 10080 ? 'seven_day' : `codex_${min ?? 'x'}`;
    const label = min === 300 ? '5h' : min === 10080 ? '7d' : min ? (min % 1440 === 0 ? `${min / 1440}d` : `${Math.round(min / 60)}h`) : '?';
    out.push({ id, label, used: w.used_percent, resetsAt: num(w.resets_at) ? w.resets_at * 1000 : null });
  }
  const rank = (id) => (id === 'five_hour' ? 0 : id === 'seven_day' ? 1 : 2);
  return out.sort((a, b) => rank(a.id) - rank(b.id));
}

/**
 * As linhas que um apply_patch do Codex acrescenta e tira (o formato dele:
 * "*** Begin Patch", "*** Update File: …", "@@", e as linhas com + e -).
 * @param {string} input
 */
export function patchLines(input) {
  let added = 0;
  let removed = 0;
  for (const l of String(input ?? '').split('\n')) {
    if (l.startsWith('***')) continue;
    if (l.startsWith('+')) added++;
    else if (l.startsWith('-')) removed++;
  }
  return { added, removed };
}

/** A saída do apply_patch diz que ele não entrou? Aí as linhas não contam. */
export function patchFailed(output) {
  const t = typeof output === 'string' ? output : JSON.stringify(output ?? '');
  return /apply_patch verification failed|failed to apply|patch rejected|^error\b/i.test(t.trim());
}

/**
 * Soma as linhas dos patches que entraram, de um pedaço de rollout já
 * interpretado. `open` guarda os patches ainda sem saída (a saída pode vir no
 * pedaço seguinte).
 * @param {any[]} entries
 * @param {{ added: number, removed: number, open: Map<string, { added: number, removed: number }> }} acc
 */
export function addPatchLines(entries, acc) {
  for (const e of entries) {
    const p = e?.payload ?? {};
    if (e?.type !== 'response_item') continue;
    if ((p.type === 'custom_tool_call' || p.type === 'function_call') && p.name === 'apply_patch' && p.call_id) {
      acc.open.set(p.call_id, patchLines(p.input ?? p.arguments));
    } else if ((p.type === 'custom_tool_call_output' || p.type === 'function_call_output') && acc.open.has(p.call_id)) {
      const c = acc.open.get(p.call_id);
      acc.open.delete(p.call_id);
      if (!patchFailed(p.output)) {
        acc.added += c.added;
        acc.removed += c.removed;
      }
    }
  }
  return acc;
}

/** As linhas JSON de um pedaço de arquivo; a primeira, cortada no meio, sai. */
export function parseJsonl(text, cut) {
  const lines = String(text).split('\n');
  if (cut) lines.shift();
  const out = [];
  for (const l of lines) {
    if (!l.trim()) continue;
    try {
      out.push(JSON.parse(l));
    } catch {}
  }
  return out;
}

/** O título de cada sessão (o último thread_name de cada id). */
export function parseSessionIndex(text) {
  const out = new Map();
  for (const e of parseJsonl(text, false)) if (e?.id && typeof e.thread_name === 'string' && e.thread_name.trim()) out.set(e.id, e.thread_name.trim());
  return out;
}
