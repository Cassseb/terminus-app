// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/assistant.mjs, 915b00b), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// O assistente do Terminus (01/10: "um terminal reservado a monitorar e fazer
// outras coisas, totalmente a serviço do Terminus"): uma conversa do Claude
// Code própria, chamada por `claude -p` só quando precisa de julgamento, com o
// modelo de cada função e tudo medido. Aqui, as funções puras: o catálogo, a
// configuração, a leitura do que o `claude -p` devolve, os tetos, os
// lembretes e o conflito entre sessões.

/** Os modelos que se escolhe por função ('default': o que o Claude Code usar). */
export const MODELS = ['haiku', 'sonnet', 'opus', 'default'];
export const MODEL_LABEL = { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', default: 'o padrão' };
/** Quanto a função pode agir nas outras sessões. */
export const AUTONOMY = ['observe', 'confirm', 'act'];
export const AUTONOMY_LABEL = { observe: 'só observa e sugere', confirm: 'age com confirmação', act: 'age sozinha' };

/**
 * O catálogo. `model: null` = não chama modelo (custo zero). `acts`: a função
 * pode propor ações nas sessões (aí a autonomia vale). `ready`: já existe nesta
 * versão; as outras aparecem como "em breve".
 */
export const FUNCTIONS = [
  { id: 'ask', title: 'Fale com o Maestro', what: 'Você pergunta pela caixa do painel ("o que a sessão X está fazendo?", "o que mudou hoje?") e ele responde lendo as sessões. Peça uma ação ("mande ao site que pode publicar", "crie um gatilho…") e ele a propõe: cada uma espera o seu "Fazer".', when: 'quando você pergunta', model: 'sonnet', on: true, acts: false, ready: true },
  { id: 'updates', title: 'Atualizações', what: 'Lê cada grupo e diz o objetivo de agora (do grupo e de cada terminal), o status, o que está acontecendo e o próximo passo — no cartão do grupo. O Terminus resume as sessões antes e o modelo só escreve: barato no Haiku (ou no Sonnet, com esforço baixo).', when: 'a cada 15 min, se algo mudou no grupo; e no botão do grupo', model: 'haiku', on: false, auto: true, acts: false, ready: true, bare: true, effort: 'low' },
  { id: 'diagnose', title: 'Diagnóstico na hora', what: 'Quando uma sessão cai por erro do Claude ou pode ter travado, ele lê o fim da conversa e diz o porquê no aviso.', when: 'erro ou sessão travada', model: 'haiku', on: false, auto: true, acts: false, ready: true },
  { id: 'conflict', title: 'Conflito entre sessões', what: 'Duas sessões editando o mesmo arquivo na última meia hora: um aviso na hora.', when: 'cada arquivo editado', model: null, on: false, auto: true, acts: false, ready: true },
  { id: 'remind', title: 'Lembretes', what: 'Escreva na caixa "me lembre de responder a sessão do site às 15h" (ou "em 20 min") e o aviso chega na hora.', when: 'o relógio', model: null, on: true, acts: false, ready: true },
  { id: 'triage', title: 'Triagem da pergunta grande', what: 'Resume a pergunta longa e deixa uma resposta sugerida no cartão.', when: 'pergunta nova longa', model: 'haiku', on: false, auto: true, acts: false, ready: true },
  { id: 'review', title: 'Revisor antes do aval', what: 'Quando uma sessão pede o commit ou a publicação, lê o diff e lista os riscos no cartão.', when: 'pergunta de aval', model: 'sonnet', on: false, auto: true, acts: false, ready: true },
  { id: 'loop', title: 'Loop de erro', what: 'O mesmo erro ou teste falhando três vezes seguidas: um aviso com o diagnóstico.', when: 'o transcript', model: 'haiku', on: false, auto: true, acts: false, ready: true },
  { id: 'permission', title: 'Permissão explicada', what: 'O cartão de permissão diz em português o que o comando faz e o risco.', when: 'pedido de permissão', model: 'haiku', on: false, auto: true, acts: true, ready: true },
  { id: 'compact', title: 'Guardião da compactação', what: 'Antes de compactar, tira as decisões e as pendências da conversa e salva.', when: 'antes de compactar', model: 'haiku', on: false, acts: true, ready: false },
  { id: 'close', title: 'Fechamento da sessão', what: 'Ao fechar, o resumo e o que ficou aberto.', when: 'sessão fechou', model: 'haiku', on: false, acts: false, ready: false },
  { id: 'away', title: 'Resumo da volta', what: 'O que aconteceu enquanto você esteve fora.', when: 'você voltou', model: 'haiku', on: false, acts: false, ready: false },
  { id: 'spend', title: 'Quem gastou o limite', what: 'O ritmo por sessão e quem baixar de modelo ou de esforço.', when: 'sob demanda ou a 80%', model: 'haiku', on: false, acts: true, ready: false },
  { id: 'nltrigger', title: 'Gatilho em linguagem natural', what: '"Se a sessão do site perguntar sobre deploy, me avise."', when: 'pergunta nova', model: 'haiku', on: false, acts: false, ready: false },
  { id: 'lessons', title: 'Lições aprendidas', what: 'No fim do dia, propõe linhas para o MEMORIA.md ou o AGENTS.md; você aprova cada uma.', when: 'fim do dia', model: 'sonnet', on: false, acts: true, ready: false },
  { id: 'relay', title: 'Salvar e repassar', what: 'O "salve tudo no vault/workspace" que vai a cada sessão do grupo, com o pedaço de cada uma.', when: 'sob demanda', model: 'sonnet', on: false, acts: true, ready: false },
  { id: 'groupmem', title: 'Memória do grupo', what: 'Um arquivo curto por grupo com o que é comum entre as sessões; cada uma o recebe ao começar.', when: 'começo da sessão', model: null, on: false, acts: true, ready: false },
  { id: 'keeper', title: 'O zelador das memórias', what: 'Propõe o que entra nas memórias dos grupos, junta as repetidas e marca as velhas.', when: 'fim do dia e fechamentos', model: 'sonnet', on: false, acts: true, ready: false },
];
const BY_ID = new Map(FUNCTIONS.map((f) => [f.id, f]));

/** Os tetos de gasto: acima de `fivePct` da janela de 5 h só roda o que você pedir; `usdPerDay` vale para tudo. */
export const DEFAULT_CAPS = { fivePct: 85, usdPerDay: 2 };

/** A configuração guardada, completa e só com valores conhecidos. */
/** A versão do formato dos ajustes: a 2 desligou o que roda sozinho. */
export const CONFIG_V = 2;

export function normalizeConfig(raw) {
  const fns = {};
  // a v2 (01/10, o dono: "só faça as coisas se programado e solicitado, não
  // faça por conta própria"): o que roda sozinho volta desligado uma vez, e
  // só liga de novo se ele ligar
  const old = (Number(raw?.v) || 1) < CONFIG_V;
  for (const f of FUNCTIONS) {
    const r = raw?.functions?.[f.id] ?? {};
    fns[f.id] = {
      on: typeof r.on === 'boolean' && !(old && f.auto) ? r.on : f.on,
      model: f.model == null ? null : MODELS.includes(r.model) ? r.model : f.model,
      autonomy: f.acts ? (AUTONOMY.includes(r.autonomy) ? r.autonomy : 'observe') : null,
    };
  }
  const caps = raw?.caps ?? {};
  const num = (v, d, lo, hi) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
  return {
    v: CONFIG_V,
    enabled: raw?.enabled !== false,
    functions: fns,
    caps: { fivePct: num(caps.fivePct, DEFAULT_CAPS.fivePct, 10, 100), usdPerDay: num(caps.usdPerDay, DEFAULT_CAPS.usdPerDay, 0, 1000) },
    updates: normalizeUpdates(raw?.updates),
  };
}

/** De quantos em quantos minutos as Atualizações rodam sozinhas. */
export const UPDATE_EVERY = [5, 10, 15, 30, 60];

/**
 * Os ajustes das Atualizações (05/10): o intervalo e o aviso, gerais, e o de
 * cada grupo — `mode` (inherit: segue o geral; auto: sozinho; manual: só no
 * botão) e `notify` (inherit, on, off). "Sozinho" no geral é a função ligada.
 */
export function normalizeUpdates(raw) {
  const groups = {};
  for (const [id, g] of Object.entries(raw?.groups ?? {})) {
    if (!/^g_[a-z0-9]{6,}$/.test(id)) continue;
    const mode = ['inherit', 'auto', 'manual'].includes(g?.mode) ? g.mode : 'inherit';
    const notify = ['inherit', 'on', 'off'].includes(g?.notify) ? g.notify : 'inherit';
    if (mode !== 'inherit' || notify !== 'inherit') groups[id] = { mode, notify };
  }
  return { every: UPDATE_EVERY.includes(Number(raw?.every)) ? Number(raw.every) : 15, notify: raw?.notify === true, groups };
}

/** O que vale num grupo: roda sozinho? avisa? de quanto em quanto tempo? */
export function groupUpdateRule(config, groupId) {
  const u = config.updates ?? normalizeUpdates(null);
  const g = u.groups[groupId] ?? { mode: 'inherit', notify: 'inherit' };
  const auto = g.mode === 'auto' || (g.mode === 'inherit' && !!config.functions.updates?.on);
  const notify = g.notify === 'on' || (g.notify === 'inherit' && u.notify);
  return { mode: g.mode, notifyMode: g.notify, auto, notify, everyMin: u.every, generalAuto: !!config.functions.updates?.on, generalNotify: u.notify };
}

/**
 * O que o `claude -p --output-format json` devolveu (provado em 01/10 com o
 * Claude Code 2.1.284): o texto, o custo, os tokens, a duração e a sessão.
 * @param {string} stdout
 */
export function parseClaudeJson(stdout) {
  let d;
  try {
    d = JSON.parse(String(stdout).trim().split('\n').filter(Boolean).pop() ?? '');
  } catch {
    return { ok: false, error: 'a resposta do Claude Code não veio em JSON', text: null, costUsd: 0, tokens: null, sessionId: null, durationMs: null, models: [] };
  }
  const u = d.usage ?? {};
  const tokens = {
    input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    output: u.output_tokens ?? 0,
  };
  const ok = d.type === 'result' && d.is_error !== true && d.subtype === 'success';
  return {
    ok,
    error: ok ? null : String(d.result || d.error || d.subtype || 'erro').slice(0, 300),
    // a marca do fim do Terminus, se vier, não vai para a tela
    text: typeof d.result === 'string' ? d.result.replace(/\n*\[ \]\(terminus:(?:responder|pronto)\)\s*$/, '').trim() : null,
    costUsd: Number(d.total_cost_usd) || 0,
    tokens,
    sessionId: typeof d.session_id === 'string' ? d.session_id : null,
    durationMs: Number(d.duration_ms) || null,
    models: Object.keys(d.modelUsage ?? {}),
  };
}

const DAY = 24 * 3600e3;
const dayStart = (now) => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** O que já se gastou hoje (dia local), em dólar. */
export function spentToday(ledger, now) {
  const from = dayStart(now);
  return (ledger ?? []).filter((c) => c.at >= from).reduce((a, c) => a + (c.costUsd || 0), 0);
}

/**
 * Pode chamar o modelo agora? O que você pede passa do teto da janela de 5 h
 * (você decidiu), mas não do limite de custo do dia.
 * @returns {{ ok: true } | { ok: false, reason: string }}
 */
export function canRun({ fn, config, fiveUsed, ledger, now, asked = false, forceOn = false }) {
  const f = BY_ID.get(fn);
  const c = config.functions[fn];
  if (!f || !c) return { ok: false, reason: 'função desconhecida' };
  if (!config.enabled) return { ok: false, reason: 'o assistente está desligado' };
  // o que você pede no cartão roda mesmo com a função desligada: desligada quer dizer "não sozinho"
  // forceOn: o grupo pediu "sozinho" com a função geral desligada (as Atualizações)
  if (!c.on && !asked && !forceOn) return { ok: false, reason: 'esta função está desligada' };
  if (f.model == null) return { ok: true };
  const spent = spentToday(ledger, now);
  if (config.caps.usdPerDay > 0 && spent >= config.caps.usdPerDay) return { ok: false, reason: `o limite de US$ ${config.caps.usdPerDay.toFixed(2)} por dia já foi gasto (US$ ${spent.toFixed(2)})` };
  if (!asked && fiveUsed != null && fiveUsed >= config.caps.fivePct) return { ok: false, reason: `a janela de 5 h está em ${Math.round(fiveUsed)}% (o teto automático é ${config.caps.fivePct}%)` };
  return { ok: true };
}

/** A medição de cada função: hoje, na semana, o total, o custo médio. */
export function metrics(ledger, now) {
  const from = dayStart(now);
  const week = now - 7 * DAY;
  const out = {};
  for (const f of FUNCTIONS) out[f.id] = { today: { calls: 0, usd: 0 }, week: { calls: 0, usd: 0, tokens: 0 }, avgUsd: 0, fails: 0 };
  for (const c of ledger ?? []) {
    const m = out[c.fn];
    if (!m) continue;
    if (c.at >= week) {
      m.week.calls += 1;
      m.week.usd += c.costUsd || 0;
      m.week.tokens += (c.tokens?.input ?? 0) + (c.tokens?.output ?? 0);
      if (!c.ok) m.fails += 1;
    }
    if (c.at >= from) {
      m.today.calls += 1;
      m.today.usd += c.costUsd || 0;
    }
  }
  for (const m of Object.values(out)) m.avgUsd = m.week.calls ? m.week.usd / m.week.calls : 0;
  return out;
}

/**
 * "me lembre de responder a sessão do site às 15h" / "às 15:30" / "em 20 min" / "daqui a 2 h".
 * @returns {{ text: string, at: number } | null}
 */
export function parseReminder(input, now) {
  const s = String(input ?? '').trim();
  const m = /^(?:me\s+)?lembr(?:e|a|ar)(?:-me)?\s+(?:de\s+|que\s+)?(.+?)\s+(?:(às|as|a)\s+(\d{1,2})(?:[:h](\d{2}))?\s*h?|(?:em|daqui\s+a)\s+(\d{1,3})\s*(min|minutos?|h|horas?))\s*\.?$/i.exec(s);
  if (!m) return null;
  const text = m[1].trim();
  if (m[3] != null) {
    const d = new Date(now);
    d.setHours(Number(m[3]), Number(m[4] ?? 0), 0, 0);
    if (Number(m[3]) > 23 || Number(m[4] ?? 0) > 59) return null;
    // a hora que já passou hoje é a de amanhã
    let at = d.getTime();
    if (at <= now) at += DAY;
    return { text, at };
  }
  const n = Number(m[5]);
  const ms = /^h/i.test(m[6]) ? n * 3600e3 : n * 60e3;
  return n > 0 ? { text, at: now + ms } : null;
}

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const normPath = (p) => String(p).replace(/\\/g, '/').toLowerCase();

/**
 * Os arquivos que cada sessão editou na janela, lidos das chamadas de
 * ferramenta do transcript (sem modelo, sem gancho novo).
 * @param {any[]} entries
 * @returns {Array<{ file: string, at: number }>}
 */
export function editsIn(entries, since) {
  const out = [];
  for (const o of entries ?? []) {
    if (o?.type !== 'assistant' || o.isSidechain) continue;
    const at = Date.parse(o.timestamp) || 0;
    if (at < since) continue;
    for (const b of Array.isArray(o.message?.content) ? o.message.content : []) {
      if (b?.type !== 'tool_use' || !EDIT_TOOLS.has(b.name)) continue;
      const f = b.input?.file_path ?? b.input?.notebook_path;
      if (typeof f === 'string' && f) out.push({ file: f, at });
    }
  }
  return out;
}

/**
 * Duas sessões ou mais editando o mesmo arquivo (01/10, o "um arquivo, um
 * dono" dos orquestradores de agentes).
 * @param {Array<{ id: string, name: string, edits: Array<{ file: string, at: number }> }>} sessions
 * @returns {Array<{ file: string, sessions: Array<{ id: string, name: string, at: number }> }>}
 */
export function fileConflicts(sessions) {
  const byFile = new Map();
  for (const s of sessions) {
    for (const e of s.edits) {
      const k = normPath(e.file);
      if (!byFile.has(k)) byFile.set(k, { file: e.file, who: new Map() });
      const w = byFile.get(k).who;
      if (!w.has(s.id) || w.get(s.id).at < e.at) w.set(s.id, { id: s.id, name: s.name, at: e.at });
    }
  }
  return [...byFile.values()].filter((x) => x.who.size > 1).map((x) => ({ file: x.file, sessions: [...x.who.values()].sort((a, b) => a.at - b.at) }));
}

/**
 * O bloco JSON que o assistente devolve nas funções do cartão, achado no meio
 * do texto (com ou sem a cerca ```json) e com os campos conferidos.
 * @returns {Record<string, any> | null}
 */
export function parseJsonBlock(text) {
  const s = String(text ?? '');
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  const raw = fenced ? fenced[1] : s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1);
  try {
    const o = JSON.parse(raw);
    return o && typeof o === 'object' && !Array.isArray(o) ? o : null;
  } catch {
    return null;
  }
}

/** A pergunta pede o aval de commit, push, tag ou publicação? (o Revisor antes do aval) */
export function asksForRelease(text) {
  return /\b(commit|push|publica[rç]|publicação|deploy|subir|tag|release|merge)\b/i.test(String(text ?? ''));
}

/** A pergunta é grande o bastante para a triagem (texto longo ou várias perguntas). */
export function isBigQuestion(pending) {
  if (!pending) return false;
  if (pending.kind === 'reply') return (pending.questions?.length ?? 0) >= 2 || String(pending.text ?? '').length >= 1200;
  if (pending.kind === 'question') return (pending.questions?.length ?? 0) >= 2 || String(pending.context ?? '').length >= 1200;
  return false;
}

const errKey = (t) => String(t ?? '').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 160);

/**
 * O loop de erro (01/10, o critério de parada dos orquestradores): as três
 * últimas ferramentas que falharam deram o mesmo erro, ou o mesmo arquivo foi
 * editado 6 vezes ou mais em 15 min. Sem modelo.
 * @param {any[]} entries
 * @returns {{ kind: 'error', text: string, count: number } | { kind: 'edits', file: string, count: number } | null}
 */
export function loopIn(entries, now) {
  const results = [];
  for (const o of entries ?? []) {
    if (o?.isSidechain || o?.type !== 'user' || !Array.isArray(o.message?.content)) continue;
    for (const b of o.message.content) {
      if (b?.type !== 'tool_result') continue;
      const txt = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((x) => x?.text ?? '').join(' ') : '';
      const failed = b.is_error === true || /(^|\n)\s*(error|erro|exit code [1-9]|failed|traceback)/i.test(txt);
      results.push({ failed, key: errKey(txt), text: txt });
    }
  }
  const last = results.slice(-6).filter((r) => r.failed);
  const tail = results.slice(-3);
  if (tail.length === 3 && tail.every((r) => r.failed) && new Set(tail.map((r) => r.key)).size === 1 && tail[0].key) {
    return { kind: 'error', text: tail[2].text.slice(0, 400), count: last.length };
  }
  const edits = editsIn(entries, now - 15 * 60_000);
  const byFile = new Map();
  for (const e of edits) byFile.set(normPath(e.file), { file: e.file, n: (byFile.get(normPath(e.file))?.n ?? 0) + 1 });
  const hot = [...byFile.values()].sort((a, b) => b.n - a.n)[0];
  if (hot && hot.n >= 6) return { kind: 'edits', file: hot.file, count: hot.n };
  return null;
}
