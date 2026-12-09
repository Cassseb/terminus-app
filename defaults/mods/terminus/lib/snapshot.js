// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/snapshot.mjs), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
// Junta as três fontes num retrato só, que é tudo o que a tela recebe:
// - feed: o JSON que o Claude Code entrega à statusline, uma entrada por sessão;
// - registro: ~/.claude/sessions/<pid>.json, que diz se a sessão trabalha ou espera;
// - oauth: o endpoint de uso, para quando nenhuma sessão atualizou a statusline.
// Função pura: quem lê disco, rede e relógio é o processo principal.

import { shareOfWindow } from './share.js';
import { WINDOW_MS, windowMs, recentRate, burstRate } from './pace.js';

export const STALE_AFTER_MS = 15 * 60 * 1000;
const FEED_MAX_AGE_MS = 24 * 3600 * 1000;

const STATE_RANK = { waiting: 0, busy: 1, idle: 2 };

/** @param {unknown} status */
function normState(status) {
  return status === 'busy' || status === 'waiting' ? status : 'idle';
}

/** @param {string | null | undefined} p */
function baseName(p) {
  return String(p || '').split(/[\\/]/).filter(Boolean).pop() || '~';
}

/**
 * Janelas de limite a partir do `rate_limits` da statusline (percentual 0–100,
 * reset em epoch SEGUNDOS).
 * @param {any} rl
 */
export function windowsFromStatusline(rl) {
  const out = [];
  const add = (id, label, w) => {
    if (!w || typeof w.used_percentage !== 'number' || !Number.isFinite(w.used_percentage)) return;
    out.push({
      id,
      label,
      used: w.used_percentage,
      resetsAt: typeof w.resets_at === 'number' ? w.resets_at * 1000 : null,
    });
  };
  add('five_hour', '5h', rl?.five_hour);
  add('seven_day', '7d', rl?.seven_day);
  return out;
}

/**
 * De quando é o número de cada sessão. O arquivo da statusline é regravado a
 * cada 10 s, trabalhando ou não, com o limite da ÚLTIMA resposta da API que a
 * sessão recebeu; o que muda a cada resposta é o limite, o custo e os tokens.
 * A hora em que isso mudou é a hora do número (`changedAt`, e `changeSeen`
 * quando a mudança foi vista acontecer). Na primeira vez que o notch vê a
 * sessão, só sabe que o número é no máximo daquela gravação.
 * @param {Array<{ receivedAt: number, payload: any, changedAt?: number, changeSeen?: boolean }>} feeds
 * @param {Map<string, { sig: string, at: number, seen: boolean }>} memo por sessão, entre uma leitura e outra
 */
export function stampFeeds(feeds, memo) {
  const alive = new Set();
  for (const f of feeds) {
    const p = f.payload;
    const id = p?.session_id;
    if (!id) continue;
    alive.add(id);
    const cw = p.context_window;
    const sig = JSON.stringify([p.rate_limits ?? null, p.cost?.total_cost_usd ?? null, cw?.total_input_tokens ?? null, cw?.total_output_tokens ?? null]);
    const prev = memo.get(id);
    if (!prev) memo.set(id, { sig, at: f.receivedAt, seen: false });
    else if (prev.sig !== sig) memo.set(id, { sig, at: f.receivedAt, seen: true });
    const m = memo.get(id);
    f.changedAt = m.at;
    f.changeSeen = m.seen;
  }
  for (const id of memo.keys()) if (!alive.has(id)) memo.delete(id);
  return feeds;
}

const SAME_WINDOW_MS = 60 * 1000;
// Leituras a menos disto uma da outra são "do mesmo momento": entre elas vence a maior.
export const SAME_MOMENT_MS = 3 * 60 * 1000;

/**
 * Os limites são da conta, não da sessão, e cada sessão só conhece o número
 * da última resposta que ELA recebeu. Uma sessão ociosa regrava a cada 10 s o
 * número velho dela — "o feed mais novo vence" deixaria esse número passar por
 * cima do de uma sessão que está trabalhando. Por isso cada leitura diz de
 * quando é (`asOf`) e se é certa (`sure`: a consulta de uso e a sessão que
 * está trabalhando); a de sessão parada ou fechada é "no máximo desta hora".
 *
 * A janela mais nova (reset mais tarde) vence. Na mesma janela, vale o momento
 * da leitura certa mais recente: fica de fora o que é mais velho que ela, e
 * entre as do mesmo momento vence a maior. O uso só sobe dentro da janela —
 * menos quando o limite é redefinido no meio dela (25/09: 93% → 1%, o mesmo
 * reset): "a maior de todas" prendia o 93% de uma sessão já fechada. Sem
 * leitura certa nenhuma, vence a maior. `confirmedAt` é a última vez que
 * alguém viu essa janela.
 * @param {Array<{ source: string, observedAt: number, asOf?: number, sure?: boolean,
 *   windows: Array<{ id: string, label: string, used: number, resetsAt: number | null }> }>} candidates
 */
export function mergeLimitWindows(candidates) {
  const byId = new Map();
  for (const c of candidates) {
    for (const w of c.windows) {
      if (!byId.has(w.id)) byId.set(w.id, []);
      byId.get(w.id).push({ w, source: c.source, confirmedAt: c.observedAt, asOf: c.asOf ?? c.observedAt, sure: c.sure ?? c.source === 'oauth' });
    }
  }
  const out = [];
  for (const all of byId.values()) {
    const newest = Math.max(...all.map((r) => r.w.resetsAt ?? 0));
    const same = all.filter((r) => Math.abs((r.w.resetsAt ?? 0) - newest) <= SAME_WINDOW_MS);
    const sure = same.filter((r) => r.sure);
    const moment = sure.length ? Math.max(...sure.map((r) => r.asOf)) : null;
    const current = moment == null ? same : same.filter((r) => r.asOf >= moment - SAME_MOMENT_MS);
    const best = current.reduce((a, b) => (b.w.used > a.w.used || (b.w.used === a.w.used && b.asOf > a.asOf) ? b : a));
    out.push({ ...best.w, source: best.source, confirmedAt: Math.max(...same.map((r) => r.confirmedAt)) });
  }
  const rank = (id) => (id === 'five_hour' ? 0 : id === 'seven_day' ? 1 : 2);
  return out.sort((a, b) => rank(a.id) - rank(b.id));
}

export const WEEK_MS = 7 * 24 * 3600 * 1000;
const PHASE_TOLERANCE_MS = 2 * 60 * 1000;

/**
 * A hora do reset da semana dentro da semana. Cada conta tem a sua, e ela
 * volta à mesma hora a cada 7 dias: é o que diz de que conta é uma leitura.
 * @param {number | null | undefined} resetsAt ms
 */
export function weekPhase(resetsAt) {
  if (typeof resetsAt !== 'number' || !Number.isFinite(resetsAt)) return null;
  return ((resetsAt % WEEK_MS) + WEEK_MS) % WEEK_MS;
}

/** @param {number | null} a @param {number | null} b */
export function samePhase(a, b) {
  if (a == null || b == null) return false;
  const d = Math.abs(a - b) % WEEK_MS;
  return Math.min(d, WEEK_MS - d) <= PHASE_TOLERANCE_MS;
}

/**
 * A fase da conta logada: a da consulta de uso feita com a credencial dela
 * ou, na falta, a aprendida numa consulta anterior dessa conta.
 * @param {{ oauth: any, accountId: string | null, accountPhases: Record<string, { phase: number, name?: string | null }> | null }} o
 */
function accountAnchor({ oauth, accountId, accountPhases }) {
  if (!accountId) return null;
  if (oauth?.observedAt && oauth.accountId === accountId) {
    const p = weekPhase(oauth.windows?.find((w) => w.id === 'seven_day')?.resetsAt);
    if (p != null) return { phase: p, from: 'oauth' };
  }
  const known = accountPhases?.[accountId];
  if (known && typeof known.phase === 'number') return { phase: known.phase, from: 'learned' };
  return null;
}

/**
 * Separa as leituras de limite por conta. Nada no feed diz de que conta ele
 * é: o nome que a statusline grava vem do ~/.claude.json, que depois de uma
 * troca vale para todas as sessões, inclusive as que seguem na conta velha.
 * Misturar as duas faz a janela de uma passar por cima da outra (24/09: a
 * semana da conta nova, 82%, sumia atrás dos 21% da velha, que reseta mais
 * tarde). Sem âncora, nada se separa.
 * @param {{ feeds: any[], now: number, oauth: any, accountId: string | null,
 *   accountPhases: Record<string, { phase: number, name?: string | null }> | null }} o
 */
export function splitByAccount({ feeds, now, oauth, accountId, accountPhases }) {
  // a consulta feita com a credencial de outra conta (antes da troca) não vale para esta
  const oauthMine = !!oauth && (!oauth.accountId || !accountId || oauth.accountId === accountId);
  const anchor = accountAnchor({ oauth, accountId, accountPhases });
  if (!anchor) return { anchor: null, mine: feeds, others: [], oauthMine };
  const mine = [];
  const groups = [];
  for (const f of feeds) {
    const sd = f.payload?.rate_limits?.seven_day;
    const resetsAt = typeof sd?.resets_at === 'number' ? sd.resets_at * 1000 : null;
    const p = weekPhase(resetsAt);
    if (p == null || samePhase(p, anchor.phase)) {
      mine.push(f);
      continue;
    }
    // a semana de outra conta que já virou: leitura velha, não é conta em uso
    if (resetsAt <= now) continue;
    let g = groups.find((x) => samePhase(x.phase, p));
    if (!g) groups.push((g = { phase: p, feeds: [] }));
    g.feeds.push(f);
  }
  const nameOf = (phase) => {
    for (const [id, v] of Object.entries(accountPhases || {})) if (id !== accountId && v && samePhase(v.phase, phase)) return v.name ?? null;
    return null;
  };
  return { anchor, mine, others: groups.map((g) => ({ ...g, name: nameOf(g.phase) })), oauthMine };
}

/**
 * Uma janela cujo reset já passou terminou: o número dela não vale para a
 * janela nova. Mostra 0%, que é o que uma janela recém-aberta tem, marcada
 * como virada até chegar uma leitura nova.
 * @param {{ id: string, label: string, used: number, resetsAt: number | null }} w
 * @param {number} now
 */
function rollOver(w, now) {
  if (w.resetsAt && w.resetsAt <= now) return { ...w, used: 0, resetsAt: null, rolled: true };
  return { ...w, rolled: false };
}

/**
 * @param {{
 *   now: number,
 *   feeds: Array<{ receivedAt: number, payload: any, computed?: any }>,
 *   registry: Array<{ pid: number, sessionId: string, name?: string, cwd?: string, status?: string,
 *     waitingFor?: string, statusUpdatedAt?: number, updatedAt?: number, startedAt?: number, alive: boolean }>,
 *   oauth?: { observedAt: number | null, windows: any[], status: string, message?: string | null,
 *     backoffUntil?: number | null } | null,
 *   anthropic?: { text: string, severity: string } | null,
 *   accountFallback?: string | null,
 *   accountId?: string | null,
 *   accountPhases?: Record<string, { phase: number, name?: string | null }> | null,
 *   pinnedId?: string | null,
 *   previousFocusId?: string | null,
 *   ledger?: { buckets: Record<string, Record<string, number>>, ready: boolean } | null,
 *   pending?: Record<string, any> | null,
 *   where?: Record<string, any> | null,
 *   modes?: Record<string, string> | null,
 *   history?: Record<string, { resetsAt: number, samples: Array<[number, number]> }> | null,
 *   extraSessions?: any[] | null,
 * }} input
 */
export function buildSnapshot(input) {
  const { now, registry, oauth = null, anthropic = null, accountFallback = null, pinnedId = null } = input;
  const feeds = input.feeds.filter((f) => f && f.payload && now - f.receivedAt < FEED_MAX_AGE_MS);

  const feedById = new Map();
  for (const f of feeds) {
    const id = f.payload.session_id;
    const prev = feedById.get(id);
    if (!prev || prev.receivedAt < f.receivedAt) feedById.set(id, f);
  }

  // O mesmo sessionId pode aparecer em dois pids (retomada depois de um crash):
  // fica o mais novo.
  const liveById = new Map();
  for (const r of registry) {
    if (!r.alive || !r.sessionId) continue;
    const prev = liveById.get(r.sessionId);
    if (!prev || (prev.startedAt || 0) < (r.startedAt || 0)) liveById.set(r.sessionId, r);
  }

  const sessions = [...liveById.values()].map((r) => {
    const f = feedById.get(r.sessionId);
    const p = f?.payload;
    const c = f?.computed;
    const cw = p?.context_window;
    const usedTokens = cw ? (cw.total_input_tokens ?? 0) + (cw.total_output_tokens ?? 0) : null;
    const cwd = p?.workspace?.current_dir || p?.cwd || r.cwd || '';
    return {
      id: r.sessionId,
      pid: r.pid,
      name: p?.session_name || r.name || baseName(cwd),
      // o nome pelo qual as outras sessões falam com esta (@nome, SendMessage)
      peer: r.name || null,
      state: normState(r.status),
      // o turno acabou com comandos ainda rodando em segundo plano ("N shells still running")
      background: r.status === 'shell',
      waitingFor: r.waitingFor || null,
      since: r.statusUpdatedAt || r.updatedAt || null,
      cwd,
      dirName: c?.dirName || baseName(cwd),
      git: c?.git || null,
      model: c?.model || (p?.model ? { label: p.model.display_name || p.model.id, family: 'other' } : null),
      effort: c?.effort ?? p?.effort?.level ?? null,
      thinking: p?.thinking?.enabled === true,
      fast: p?.fast_mode === true,
      ctx: cw
        ? { usedTokens, size: cw.context_window_size ?? null, pct: cw.used_percentage ?? null }
        : null,
      cost: p?.cost
        ? {
            usd: p.cost.total_cost_usd ?? null,
            durationMs: p.cost.total_duration_ms ?? null,
            linesAdded: p.cost.total_lines_added ?? null,
            linesRemoved: p.cost.total_lines_removed ?? null,
          }
        : null,
      projectDir: p?.workspace?.project_dir || null,
      // O cache de prompt esfria depois do TTL; a volta dele custa caro. O
      // payload diz quando expira, em epoch segundos.
      cache:
        p?.prompt_cache && typeof p.prompt_cache.expires_at === 'number'
          ? { warm: p.prompt_cache.warm === true, ttl: p.prompt_cache.ttl ?? null, expiresAt: p.prompt_cache.expires_at * 1000 }
          : null,
      // O que a sessão espera de você (pergunta, permissão, resposta), lido
      // do transcript pelo processo principal.
      pending: input.pending?.[r.sessionId] ?? null,
      // O app e a aba de terminal onde a sessão roda.
      where: input.where?.[r.sessionId] ?? null,
      // O modo de permissão (auto, manual, plano…), como o rodapé mostra.
      mode: input.modes?.[r.sessionId] ?? null,
      feedAt: f?.receivedAt ?? null,
    };
  });

  // As sessões dos outros agentes (Codex, OpenCode) já vêm prontas, com
  // `agent`; os limites e as fatias de cima são só do Claude.
  for (const x of input.extraSessions ?? []) sessions.push(x);

  // Ordem estável: pelo estado e depois pelo nome. Ordenar pela hora da última
  // mudança fazia a lista se embaralhar a cada turno de cada sessão.
  sessions.sort(
    (a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id),
  );

  // A barra só troca de sessão quando outra passa a pedir mais atenção que a
  // atual (esperando > trabalhando > ociosa). Entre iguais fica a que já
  // estava: com cinco sessões trabalhando, pular de uma para outra a cada
  // turno é ruído, não informação.
  const best = sessions[0] || null;
  const prev = sessions.find((s) => s.id === input.previousFocusId);
  const focus =
    sessions.find((s) => s.id === pinnedId) ||
    (prev && best && STATE_RANK[prev.state] <= STATE_RANK[best.state] ? prev : best);

  const counts = { waiting: 0, busy: 0, idle: 0 };
  for (const s of sessions) counts[s.state] += 1;
  const activity = counts.waiting ? 'waiting' : counts.busy ? 'busy' : 'idle';

  const split = splitByAccount({ feeds, now, oauth, accountId: input.accountId ?? null, accountPhases: input.accountPhases ?? null });
  // De quando é o número de cada sessão: da última resposta da API que ela
  // recebeu (stampFeeds); a sessão aberta e parada, no máximo de quando parou;
  // a fechada, no máximo do último arquivo que gravou. Certa é a leitura cuja
  // mudança o notch viu acontecer.
  const readingOf = (f) => {
    const r = liveById.get(f.payload.session_id);
    const stopped = r && normState(r.status) !== 'busy' ? r.statusUpdatedAt || r.updatedAt || null : null;
    const at = f.changedAt ?? f.receivedAt;
    return { asOf: stopped ? Math.min(at, stopped) : at, sure: f.changeSeen === true };
  };
  const toCandidates = (list) =>
    list.map((f) => ({ source: 'statusline', observedAt: f.receivedAt, ...readingOf(f), windows: windowsFromStatusline(f.payload.rate_limits) }));
  const candidates = toCandidates(split.mine);
  if (split.oauthMine && oauth?.observedAt && oauth.windows?.length) {
    candidates.push({ source: 'oauth', observedAt: oauth.observedAt, asOf: oauth.observedAt, sure: true, windows: oauth.windows });
  }
  const merged = mergeLimitWindows(candidates);
  const observedAt = merged.length ? Math.max(...merged.map((w) => w.confirmedAt)) : null;
  const limits = {
    source: merged.find((w) => w.id === 'five_hour')?.source ?? merged[0]?.source ?? null,
    observedAt,
    stale: observedAt != null && now - observedAt > STALE_AFTER_MS,
    windows: merged.map(({ source, confirmedAt, ...w }) => rollOver(w, now)),
    // A falha passageira da consulta de uso (o servidor fora, o limite de
    // consultas) não aparece com os números em dia pela statusline: a consulta
    // nem roda de novo enquanto ela está fresca, e o aviso ficava para sempre.
    note:
      oauth && oauth.status !== 'ok'
        ? (oauth.status === 'error' || oauth.status === 'rateLimited') && merged.length && observedAt != null && now - observedAt <= STALE_AFTER_MS && (oauth.lastAttemptAt ?? 0) < observedAt
          ? null
          : oauth.message || null
        : merged.length
          ? null
          : oauth?.message || null,
    // de onde veio a conta das leituras: da consulta de uso, da fase aprendida ou de nada
    anchor: split.anchor?.from ?? null,
    /** @type {Array<{ name: string | null, windows: any[], sessionIds: string[] }>} */
    others: [],
  };

  // As leituras do limite ao longo da janela (o notch guarda, por conta): dão
  // o ritmo de agora — o % é da conta, então já inclui outro computador, o app
  // e o site — e separam o que foi gasto fora daqui na fatia de cada sessão.
  const historyOf = (w) => {
    const h = input.history?.[w.id];
    return h && w.resetsAt && Math.abs(h.resetsAt - w.resetsAt) < 120_000 ? h : null;
  };
  const samplesOf = (w) => historyOf(w)?.samples ?? null;
  for (const w of limits.windows) {
    const dur = windowMs(w);
    // o limite redefinido no meio da janela: o ritmo conta dali
    w.since = !w.rolled ? historyOf(w)?.restartedAt ?? null : null;
    w.recent = !w.rolled && dur ? recentRate(samplesOf(w), dur) : null;
    // na semana, o pico das últimas horas, à parte (só para mostrar)
    w.burst = !w.rolled && dur && dur > WINDOW_MS.five_hour ? burstRate(samplesOf(w)) : null;
  }

  // A outra conta que alguma sessão aberta ainda usa: os limites dela e quem
  // está nela. Sessão fechada da conta velha não conta como uso.
  for (const g of split.others) {
    const ids = [...new Set(g.feeds.map((f) => f.payload.session_id))].filter((id) => liveById.has(id));
    if (!ids.length) continue;
    const windows = mergeLimitWindows(toCandidates(g.feeds)).map(({ source, confirmedAt, ...w }) => rollOver(w, now));
    limits.others.push({ name: g.name, windows, sessionIds: ids });
  }
  for (const s of sessions) {
    if (s.agent) continue;
    const o = limits.others.find((x) => x.sessionIds.includes(s.id));
    s.otherAccount = o ? { name: o.name, windows: o.windows } : null;
  }

  // Quanto de cada limite cada sessão gastou, pela proporção do custo dela nos
  // transcripts dentro da janela. Estimativa: o que não passa pelo Claude Code
  // não entra na conta. Cada conta só divide o limite dela entre as sessões dela.
  const ledger = input.ledger;
  for (const s of sessions) s.share = null;
  if (ledger?.ready) {
    const sharesFor = (windows, buckets) => {
      const out = {};
      for (const w of windows) {
        if ((w.id === 'five_hour' || w.id === 'seven_day') && !w.rolled) out[w.id] = shareOfWindow(buckets, w, WINDOW_MS[w.id], windows === limits.windows ? samplesOf(w) : null);
      }
      return out;
    };
    const only = (keep) => Object.fromEntries(Object.entries(ledger.buckets).filter(([sid]) => keep(sid)));
    const otherIds = new Set(limits.others.flatMap((o) => o.sessionIds));
    const mineShares = sharesFor(limits.windows, otherIds.size ? only((sid) => !otherIds.has(sid)) : ledger.buckets);
    const otherShares = limits.others.map((o) => {
      const ids = new Set(o.sessionIds);
      return { ids, shares: sharesFor(o.windows, only((sid) => ids.has(sid))) };
    });
    for (const s of sessions) {
      if (s.agent) continue;
      const sh = otherShares.find((x) => x.ids.has(s.id))?.shares ?? mineShares;
      s.share = {
        five_hour: sh.five_hour ? (sh.five_hour.get(s.id) ?? 0) : null,
        seven_day: sh.seven_day ? (sh.seven_day.get(s.id) ?? 0) : null,
      };
    }
  }

  let account = accountFallback;
  let accountAt = -1;
  for (const f of feeds) {
    if (f.computed?.account && f.receivedAt > accountAt) {
      account = f.computed.account;
      accountAt = f.receivedAt;
    }
  }

  return { account, limits, sessions, focus, pinnedId: focus && focus.id === pinnedId ? pinnedId : null, counts, activity, anthropic };
}
