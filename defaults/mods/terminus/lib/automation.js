// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/automation.mjs, c2601d8), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// Gatilhos e grupos — a parte pura: que valor cada gatilho olha, quando ele
// dispara (e quando se rearma), a frase que o descreve e os textos que os
// grupos mandam aos terminais. O processo principal decide e a tela mostra
// com as mesmas regras.
import { AGENT_NAME, slug } from './relay.js';
import { pace, effectivePace } from './pace.js';
import { ORCHESTRA_SKILL } from './roles.js';
import { isPersonaId } from './personas.js';

/**
 * O que um gatilho pode olhar. `session`: um valor por sessão; `window`: um
 * limite da conta, o mesmo para todas, e o gatilho vale uma vez por janela.
 */
export const METRICS = {
  ctx: { short: 'Contexto', label: 'o contexto da sessão', unit: '%', kind: 'session', hint: 'quanto da janela de contexto a sessão já usou' },
  five: { short: 'Sessão 5h', label: 'o uso da sessão de 5h', unit: '%', kind: 'window', window: 'five_hour', hint: 'o limite de 5 horas da conta' },
  week: { short: 'Semana', label: 'o uso da semana', unit: '%', kind: 'window', window: 'seven_day', hint: 'o limite semanal da conta' },
  pace_five: { short: 'Ritmo 5h', label: 'a projeção da sessão de 5h no reset', unit: '%', kind: 'window', window: 'five_hour', pace: true, hint: 'onde o uso chega no reset, no ritmo de agora (100% = acaba antes)' },
  pace_week: { short: 'Ritmo semana', label: 'a projeção da semana no reset', unit: '%', kind: 'window', window: 'seven_day', pace: true, hint: 'onde o uso da semana chega no reset, no ritmo de agora' },
  limit: { short: 'Outro limite', label: 'o limite', unit: '%', kind: 'window', hint: 'um limite extra da conta (ex.: Fable 7d)' },
  cost: { short: 'Custo', label: 'o custo da sessão', unit: '$', kind: 'session', hint: 'o custo em dólar da sessão desde que abriu' },
  waiting: { short: 'Esperando você', label: 'o tempo esperando você', unit: 'min', kind: 'session', hint: 'há quanto tempo a sessão espera uma resposta sua' },
};

export const MODEL_NAMES = {
  default: 'o padrão (Opus 5.5)',
  opus: 'Opus',
  fable: 'Fable',
  sonnet: 'Sonnet',
  haiku: 'Haiku',
  argon: 'Gemini 4 Argon',
  flash: 'Gemini 3.8 Flash',
};
export const EFFORT_NAMES = { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max', ultracode: 'ultracode' };
export const MODE_NAMES = { default: 'manual', acceptEdits: 'aceitar edições', plan: 'plano', auto: 'auto' };

// Os esforços de cada modelo, como o seletor do /model mostra (lido do Claude
// Code 2.1.282 em 24/09, e Sonnet 5 com ultracode aplicado de verdade numa
// sessão de teste): Opus 5.5, Fable 5.1 e Sonnet 5 vão de low a ultracode; o
// Haiku 4.5 não tem esforço. (Opus 4.6 e Sonnet 4.6, que o notch não oferece,
// param no max e não têm xhigh.)
const ALL_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'];
const AGY_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
export const MODEL_EFFORTS = { default: ALL_EFFORTS, opus: ALL_EFFORTS, fable: ALL_EFFORTS, sonnet: ALL_EFFORTS, haiku: [] };

/** Os esforços do modelo (a chave do notch ou a família da sessão); desconhecido, todos. */
export function effortsFor(model, agent = 'claude') {
  if (agent === 'agy' || model === 'flash' || model === 'argon') {
    return AGY_EFFORTS;
  }
  return MODEL_EFFORTS[model] ?? ALL_EFFORTS;
}

/** O nome do modelo para uma frase ("o Haiku não tem esforço"). */
const modelTitle = (m) => (m === 'default' ? 'o padrão' : (MODEL_NAMES[m] ?? m));
export const GROUP_COLORS = ['teal', 'violet', 'amber', 'pink', 'blue', 'lime'];

// Um valor de sessão velho não decide nada: a statusline grava a cada 10 s.
const SESSION_FRESH_MS = 5 * 60_000;
// O contexto cai com /compact; o gatilho se rearma com uma folga, para não
// disparar de novo na borda.
const REARM_MARGIN = 5;

const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** O valor que o gatilho olha nesta sessão, e a "época" que o identifica. */
export function metricValue(t, s, snap, now) {
  const m = METRICS[t.metric];
  if (!m) return null;
  if (m.kind === 'session') {
    if (t.metric === 'waiting') {
      if (s.state !== 'waiting' && !s.pending) return null;
      const since = s.pending?.at ?? s.since;
      return since ? { value: (now - since) / 60_000, epoch: String(since) } : null;
    }
    if (s.feedAt && now - s.feedAt > SESSION_FRESH_MS) return null;
    if (t.metric === 'ctx') return s.ctx?.pct != null ? { value: s.ctx.pct, epoch: '' } : null;
    if (t.metric === 'cost') return s.cost?.usd != null ? { value: s.cost.usd, epoch: '' } : null;
    return null;
  }
  return windowValue(t, snap, now, s);
}

// A janela do gatilho, pelo reset arredondado ao minuto. A consulta de uso e a
// statusline dizem o mesmo reset com alguns milissegundos de diferença
// (28/09: 16:49:59,948 e 16:50:00): com o valor exato, quem respondesse
// primeiro depois de reabrir o Terminus fazia o gatilho achar uma janela nova e
// disparar de novo. O minuto redondo é o mesmo número que a statusline grava.
export function windowEpoch(resetsAt) {
  return typeof resetsAt === 'number' && Number.isFinite(resetsAt) ? String(Math.round(resetsAt / 60_000) * 60_000) : '';
}

// Os limites são da conta: a sessão que segue noutra conta (aberta antes de
// trocar) responde pelos limites daquela conta, não pelos da conta logada.
function windowValue(t, snap, now, s = null) {
  const m = METRICS[t.metric];
  if (!snap?.limits || snap.limits.stale) return null;
  const id = m.window ?? t.windowId;
  const w = (s?.otherAccount?.windows ?? snap.limits.windows).find((x) => x.id === id);
  if (!w || w.rolled) return null;
  if (m.pace) {
    // o mesmo ritmo que o cartão mostra: o de agora, quando há leituras bastante
    const p = effectivePace(w, now);
    return p ? { value: p.projected, epoch: windowEpoch(w.resetsAt) } : null;
  }
  return { value: w.used, epoch: windowEpoch(w.resetsAt) };
}

/** As sessões que o gatilho cobre: todas, as de um grupo ou uma pelo nome. */
export function sessionsInScope(scope, sessions, groups) {
  if (!scope || scope.kind === 'all') return sessions;
  if (scope.kind === 'group') {
    const g = groups.find((x) => x.id === scope.groupId);
    if (!g) return [];
    const ids = new Set(g.members.map((m) => m.sessionId));
    const peers = new Set(g.members.map((m) => m.peer).filter(Boolean));
    return sessions.filter((s) => ids.has(s.id) || (s.peer && peers.has(s.peer)));
  }
  if (scope.kind === 'session') return sessions.filter((s) => (scope.peer && s.peer === scope.peer) || s.id === scope.sessionId);
  return [];
}

/**
 * As sessões de um gatilho: as do alcance dele, menos as da lista "exceto"
 * (29/09: "no gatilho precisa de um exceto") — pela identidade da sessão ou
 * pelo @nome dela.
 */
export function triggerSessions(t, sessions, groups) {
  const except = new Set(Array.isArray(t?.except) ? t.except : []);
  const inScope = sessionsInScope(t?.scope, sessions, groups);
  return except.size ? inScope.filter((s) => !except.has(s.id) && !(s.peer && except.has(`@${s.peer}`))) : inScope;
}

/**
 * A troca de esforço com "não subir" (29/09: "fiz um que muda todos para high
 * quando o limite chega a 90%, só que tinha terminais com medium"): a sessão
 * que já está nesse esforço, ou abaixo dele, fica como está.
 */
export function effortWouldRise(action, session) {
  if (action?.kind !== 'effort' || !action.onlyLower) return false;
  const cur = ALL_EFFORTS.indexOf(String(session?.effort ?? ''));
  const want = ALL_EFFORTS.indexOf(action.effort);
  return cur >= 0 && want >= 0 && cur <= want;
}

// Só avisar sobre um limite da conta é uma coisa só, não uma por sessão.
const isGlobal = (t) => METRICS[t.metric]?.kind === 'window' && t.action?.kind === 'notify';

/**
 * Avalia os gatilhos contra o retrato. Dispara quando o valor chega ao
 * limiar e a chave (gatilho + sessão + época) ainda não disparou; a chave
 * guardada é o que impede repetir — ela vai para o disco, então reiniciar o
 * app não repete nada.
 * @returns {{ firings: Array<{ trigger: any, hits: Array<{ sessionId: string | null, key: string, value: number }> }>, fired: Record<string, number> }}
 */
export function evaluateTriggers({ triggers, groups, snap, fired, now }) {
  const next = { ...(fired || {}) };
  const firings = [];
  const sessions = snap?.sessions ?? [];
  for (const t of triggers || []) {
    if (!t.enabled || !METRICS[t.metric]) continue;
    const inScope = triggerSessions(t, sessions, groups || []).filter((s) => !effortWouldRise(t.action, s));
    const hits = [];
    if (isGlobal(t)) {
      const v = windowValue(t, snap, now);
      if (v) {
        const key = `${t.id}|*|${v.epoch}`;
        if (v.value >= t.threshold) {
          if (!next[key]) {
            next[key] = now;
            hits.push({ sessionId: null, key, value: v.value });
          }
        } else if (next[key] && v.value < t.threshold - REARM_MARGIN) delete next[key];
      }
    } else {
      for (const s of inScope) {
        const v = metricValue(t, s, snap, now);
        if (!v) continue;
        const key = `${t.id}|${s.id}|${v.epoch}`;
        if (v.value >= t.threshold) {
          if (!next[key]) {
            next[key] = now;
            hits.push({ sessionId: s.id, key, value: v.value });
          }
        } else if (next[key] && t.metric !== 'cost' && v.value < t.threshold - REARM_MARGIN) delete next[key];
      }
    }
    if (hits.length) firings.push({ trigger: t, hits });
  }
  return { firings, fired: next };
}

/** Tira do registro de disparos o que não pode mais disparar. */
export function pruneFired(fired, { triggers, liveIds, now }) {
  const alive = new Set(liveIds);
  const tids = new Set((triggers || []).map((t) => t.id));
  const out = {};
  for (const [key, at] of Object.entries(fired || {})) {
    const [tid, sid] = key.split('|');
    if (!tids.has(tid)) continue;
    if (now - at > 8 * 24 * 3600e3) continue;
    // sessão fechada há mais de uma hora não volta com o mesmo contexto
    if (sid !== '*' && !alive.has(sid) && now - at > 3600e3) continue;
    out[key] = at;
  }
  return out;
}

export function fmtMetric(metric, v) {
  const unit = METRICS[metric]?.unit;
  if (v == null || !Number.isFinite(v)) return '—';
  if (unit === '$') return `$${v.toFixed(2)}`;
  if (unit === 'min') return `${Math.round(v)} min`;
  return `${Math.round(v)}%`;
}

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function actionLabel(a) {
  switch (a?.kind) {
    case 'notify':
      return 'só avisar';
    case 'text':
      return `mandar “${clip(String(a.text || ''), 70)}”`;
    case 'command':
      return `rodar ${clip(String(a.command || ''), 60)}`;
    case 'model':
      return `trocar o modelo para ${MODEL_NAMES[a.model] ?? a.model}${a.effort ? ` com esforço ${EFFORT_NAMES[a.effort] ?? a.effort}` : ''}`;
    case 'effort':
      return `trocar o esforço para ${EFFORT_NAMES[a.effort] ?? a.effort}`;
    case 'mode':
      return `trocar o modo para ${MODE_NAMES[a.mode] ?? a.mode}`;
    default:
      return 'ação desconhecida';
  }
}

/**
 * O que a tela pede para uma ou várias sessões pela aba Modelo: trocar o
 * modelo (com esforço opcional) ou só o esforço.
 */
export function normalizeSessionAction(a, agent = null) {
  if (a?.kind === 'model') {
    const isAgy = agent === 'agy' || a.model === 'argon' || a.model === 'flash';
    if (!MODEL_NAMES[a.model]) throw new Error('escolha o modelo');
    const validEfforts = effortsFor(a.model, isAgy ? 'agy' : 'claude');
    if (a.effort && EFFORT_NAMES[a.effort] && !validEfforts.includes(a.effort)) {
      throw new Error(validEfforts.length ? `${modelTitle(a.model)} não tem esforço ${a.effort}` : `${modelTitle(a.model)} não tem ajuste de esforço`);
    }
    return { kind: 'model', model: a.model, ...(a.effort && EFFORT_NAMES[a.effort] ? { effort: a.effort } : {}) };
  }
  if (a?.kind === 'effort') {
    if (!EFFORT_NAMES[a.effort]) throw new Error('escolha o esforço');
    return { kind: 'effort', effort: a.effort };
  }
  throw new Error('escolha o modelo ou o esforço');
}

export function scopeLabel(scope, groups, sessions) {
  if (!scope || scope.kind === 'all') return 'qualquer sessão';
  if (scope.kind === 'group') {
    const g = (groups || []).find((x) => x.id === scope.groupId);
    return g ? `as sessões do grupo “${g.name}”` : 'um grupo que não existe mais';
  }
  const s = (sessions || []).find((x) => x.peer === scope.peer || x.id === scope.sessionId);
  return `a sessão ${s?.name ? `“${s.name}”` : `@${scope.peer ?? '?'}`}`;
}

export function whenLabel(t, windows) {
  const m = METRICS[t.metric];
  if (!m) return 'gatilho desconhecido';
  const label = t.metric === 'limit' ? `o limite ${(windows || []).find((w) => w.id === t.windowId)?.label ?? t.windowId ?? '?'}` : m.label;
  return `${label} chegar a ${fmtMetric(t.metric, t.threshold)}`;
}

/** A frase do gatilho: "Quando o contexto da sessão chegar a 80% em qualquer sessão → rodar /compact". */
export function describeTrigger(t, { groups, sessions, windows } = {}) {
  const where = METRICS[t.metric]?.kind === 'window' && (!t.scope || t.scope.kind === 'all') ? '' : ` em ${scopeLabel(t.scope, groups, sessions)}`;
  const except = (Array.isArray(t.except) ? t.except : []).map((id) => (id.startsWith('@') ? id : sessions?.find((s) => s.id === id)?.name ?? 'uma sessão fechada'));
  const but = except.length ? ` (exceto ${list(except)})` : '';
  const keep = t.action?.kind === 'effort' && t.action.onlyLower ? ', sem subir o esforço de quem já está abaixo' : '';
  return `Quando ${whenLabel(t, windows)}${where}${but}, ${actionLabel(t.action)}${keep}`;
}

/**
 * Valida o que a tela mandou salvar. A tela é nossa, mas o arquivo é para
 * sempre: nada torto entra nele.
 */
export function normalizeTrigger(input, now) {
  const t = input || {};
  if (!METRICS[t.metric]) throw new Error('escolha o que o gatilho olha');
  const threshold = Number(t.threshold);
  if (!Number.isFinite(threshold) || threshold <= 0) throw new Error('o limiar precisa ser um número maior que zero');
  const max = METRICS[t.metric].unit === '%' ? 1000 : 1e6;
  const scope =
    t.scope?.kind === 'group' && t.scope.groupId
      ? { kind: 'group', groupId: String(t.scope.groupId) }
      : t.scope?.kind === 'session' && (t.scope.peer || t.scope.sessionId)
        ? { kind: 'session', peer: t.scope.peer ? String(t.scope.peer) : null, sessionId: t.scope.sessionId ? String(t.scope.sessionId) : null }
        : { kind: 'all' };
  const a = t.action || {};
  let action;
  switch (a.kind) {
    case 'notify':
      action = { kind: 'notify' };
      break;
    case 'text':
      if (!String(a.text || '').trim()) throw new Error('escreva a mensagem');
      action = { kind: 'text', text: String(a.text).slice(0, 4000) };
      break;
    case 'command': {
      const c = String(a.command || '').trim();
      if (!c.startsWith('/') || c.length < 2) throw new Error('o comando começa com / (ex.: /compact)');
      action = { kind: 'command', command: c.slice(0, 500) };
      break;
    }
    case 'model':
      // mesma regra da aba Modelo: modelo com o esforço que ele tem
      action = normalizeSessionAction(a);
      break;
    case 'effort':
      if (!EFFORT_NAMES[a.effort]) throw new Error('escolha o esforço');
      action = { kind: 'effort', effort: a.effort, ...(a.onlyLower ? { onlyLower: true } : {}) };
      break;
    case 'mode':
      if (!MODE_NAMES[a.mode]) throw new Error('escolha o modo');
      action = { kind: 'mode', mode: a.mode };
      break;
    default:
      throw new Error('escolha a ação');
  }
  return {
    id: typeof t.id === 'string' && /^t_[a-z0-9]{6,}$/.test(t.id) ? t.id : newId('t', now),
    enabled: t.enabled !== false,
    metric: t.metric,
    ...(t.metric === 'limit' ? { windowId: String(t.windowId || '') } : {}),
    threshold: clampNum(threshold, 0.01, max),
    scope,
    action,
    // "só avisar" não tem o que confirmar
    auto: action.kind === 'notify' ? false : t.auto === true,
    // as sessões de fora (a identidade, ou o @nome), no máximo 50
    ...(Array.isArray(t.except) && t.except.length ? { except: [...new Set(t.except.map(String).filter(Boolean))].slice(0, 50) } : {}),
    createdAt: Number(t.createdAt) || now,
    updatedAt: now,
  };
}

export function newId(prefix, now) {
  return `${prefix}_${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

// ── Grupos ────────────────────────────────────────────────────────────────

/** O nome com @ como o Claude Code entende: com aspas se tiver espaço. */
export function mention(peer) {
  const p = String(peer || '').replace(/"/g, '');
  return /^[\p{L}\p{N}_-]+$/u.test(p) ? `@${p}` : `@"${p}"`;
}

/** O endereço de um membro: o nome do Claude Code (SendMessage) ou o do Terminus (terminus_send). */
export const memberAddress = (m) => m.peer ?? m.handle ?? null;

export function normalizeGroup(input, now, liveSessions) {
  const g = input || {};
  const name = String(g.name || '').trim().slice(0, 60);
  if (!name) throw new Error('dê um nome ao grupo');
  const byId = new Map((liveSessions || []).map((s) => [s.id, s]));
  const seen = new Set();
  const members = [];
  for (const m of Array.isArray(g.members) ? g.members : []) {
    const sid = String(m.sessionId || '');
    if (!sid || seen.has(sid)) continue;
    seen.add(sid);
    const live = byId.get(sid);
    const peer = live?.peer ?? (m.peer ? String(m.peer) : null);
    const agent = live?.agent ?? (typeof m.agent === 'string' ? m.agent : null);
    const title = live?.name ?? (m.title ? String(m.title) : null);
    // 02/10: sessões de qualquer agente. A do Claude Code fala pelo nome dela
    // (SendMessage); as outras ganham um endereço do Terminus (terminus_send),
    // guardado no grupo para não mudar de uma abertura para outra.
    let handle = null;
    if (!peer) {
      const base = typeof m.handle === 'string' && /^[a-z0-9-]{1,40}$/.test(m.handle) ? m.handle : slug(title || agent || 'sessao');
      handle = base;
      for (let i = 2; members.some((x) => memberAddress(x)?.toLowerCase() === handle); i++) handle = `${base}-${i}`;
    }
    // a persona do membro (19/10, Fase 2): o foco dele no grupo
    // temp: o ajudante temporário que o líder pediu (19/10): fecha ao terminar
    members.push({ sessionId: sid, peer, handle, agent, title, ...(isPersonaId(m.persona) ? { persona: m.persona } : {}), ...(m.temp === true ? { temp: true } : {}) });
  }
  // um grupo pode começar com uma sessão só (01/10: "que possa criar grupo com apenas um terminal")
  if (members.length < 1) throw new Error('escolha ao menos uma sessão para o grupo');
  const leader = members.some((m) => m.sessionId === g.leader) ? String(g.leader) : null;
  return {
    id: typeof g.id === 'string' && /^g_[a-z0-9]{6,}$/.test(g.id) ? g.id : newId('g', now),
    name,
    color: GROUP_COLORS.includes(g.color) ? g.color : GROUP_COLORS[0],
    members,
    leader,
    // como ele aparece no painel (09/11): resumido ou oculto; aberto não se grava
    ...(GROUP_VIEWS.includes(g.view) && g.view !== 'open' ? { view: g.view } : {}),
    createdAt: Number(g.createdAt) || now,
    updatedAt: now,
  };
}

/** Como o grupo aparece no painel: aberto, resumido (só o cabeçalho e quem espera você) ou oculto. */
export const GROUP_VIEWS = ['open', 'compact', 'hidden'];

/** Os membros com a sessão viva de cada um (ou null, fora do ar). */
export function groupRoster(group, sessions) {
  return group.members.map((m) => ({
    ...m,
    session: sessions.find((s) => s.id === m.sessionId) ?? null,
    leader: group.leader === m.sessionId,
  }));
}

const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs.at(-1)}`);

/**
 * O aviso que cada terminal recebe ao entrar no grupo. Uma linha só (Enter no
 * meio enviaria). Pede para NÃO cumprimentar: mensagem que chega a uma sessão
 * parada começa um turno lá, e cada um cumprimentando todos acordaria o grupo
 * inteiro à toa.
 */
export function announcement(group, memberId) {
  const me = group.members.find((m) => m.sessionId === memberId);
  if (!me) return null;
  const others = group.members.filter((m) => m.sessionId !== memberId);
  const leader = group.members.find((m) => m.sessionId === group.leader) ?? null;
  const name = `“${group.name}”`;
  const tag = (m) => `${mention(memberAddress(m))}${m.agent ? ` (${AGENT_NAME[m.agent] ?? m.agent})` : ''}${leader && m.sessionId === leader.sessionId ? ' (líder)' : ''}`;
  // o correio do Terminus (02/10) vale entre agentes diferentes; entre duas do Claude Code o SendMessage também serve
  const anyOther = group.members.some((m) => m.agent);
  const how = anyOther || me.agent ? 'avise-o pela ferramenta terminus_send do Terminus (para: o @nome dele; terminus_peers mostra quem está no grupo)' : 'avise-o pelo nome da sessão, com o SendMessage ou com a ferramenta terminus_send do Terminus';
  const talk = `Vocês estão conectados e trabalham em conjunto: quando algo que você fizer ou descobrir afetar o trabalho de outro, ${how}; quando precisar de algo de um deles, peça a ele.`;
  const quiet = `Não mande mensagem agora só para cumprimentar; responda apenas “ok, grupo ${group.name}” e continue o que estava fazendo.`;
  // sozinha no grupo, por enquanto: sem "junto com" ninguém
  if (!others.length) {
    const role = leader && leader.sessionId === memberId ? ` e o líder dele: quando eu mandar um “comando geral”, faça você mesmo e me traga o resultado` : '';
    return `[Terminus] Você (${mention(memberAddress(me))}) agora é o grupo ${name}, por enquanto a única sessão dele${role}. Quando outras entrarem, eu aviso. ${quiet}`;
  }
  if (leader && leader.sessionId === memberId) {
    // 19/10: o líder é o orquestrador — só ele pergunta ao dono e decide (src/shared/roles.mjs)
    return `[Terminus] Você (${mention(memberAddress(me))}) agora é o LÍDER do grupo ${name}, com ${list(others.map(tag))}. ${talk} Quando eu mandar um “comando geral”, divida o trabalho entre o grupo, mande a cada um a parte dele, acompanhe e junte os resultados para mim. Só você pergunta ao dono e só de você vêm as decisões: os membros mandam as dúvidas a você — decida o que for técnico e leve ao dono só o que for dele (a skill ${ORCHESTRA_SKILL} ensina a dividir e a escolher o agente, o modelo e o esforço de cada parte). ${quiet}`;
  }
  const lead = leader
    ? ` O líder, ${mention(memberAddress(leader))}, recebe os comandos gerais e divide o trabalho — siga o que ele mandar e mande a ele o resultado da sua parte. Não pergunte ao dono: mande as dúvidas e os pedidos de decisão ao líder e siga a decisão dele (a não ser que o dono fale direto com você).`
    : '';
  return `[Terminus] Você (${mention(memberAddress(me))}) agora faz parte do grupo ${name}, junto com ${list(others.map(tag))}. ${talk}${lead} ${quiet}`;
}

/** O comando geral, digitado no terminal do líder. */
export function leaderCommand(group, text) {
  const leader = group.members.find((m) => m.sessionId === group.leader);
  if (!leader) return null;
  const others = group.members.filter((m) => m.sessionId !== group.leader).map((m) => mention(memberAddress(m)));
  const via = group.members.some((m) => m.agent) ? 'pelo terminus_send' : 'pelo SendMessage ou pelo terminus_send';
  const body = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!body) return null;
  if (!others.length) return `[Terminus · comando geral do grupo “${group.name}”] ${body} — Você é o líder e, por enquanto, a única sessão do grupo: faça isso e me traga o resultado.`;
  return `[Terminus · comando geral do grupo “${group.name}”] ${body} — Você é o líder: divida isso entre você, ${list(others)} (mande a cada um a parte dele ${via}), acompanhe e me traga o resultado junto.`;
}

/** Quando o grupo é desfeito (ou a sessão sai dele). */
export function farewell(group, memberId) {
  const others = group.members.filter((m) => m.sessionId !== memberId).map((m) => mention(memberAddress(m)));
  return `[Terminus] O grupo “${group.name}” foi desfeito: você não faz mais parte dele e não precisa mais coordenar com ${list(others)}. Responda apenas “ok” e continue o que estava fazendo.`;
}
