// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/oauth.mjs, 915b00b), sem mudar a lógica.
// Só as funções puras (isoToMs, parseUsageResponse, backoffSeconds, parseRetryAfter, parseCredential, fetchUsage, applyResult, tokenTag, forAccountChange, credentialLagging, shouldFetch), literais: o resto do arquivo usa Node (fs e node:crypto: ler a credencial do disco (readToken, readCredential) e o sha256 da marca) e não vem para cá.
// Com as constantes do topo que elas usam (USAGE_URL, TIMEOUT_MS, BACKOFF_FLOOR_S, BACKOFF_CAP_S, LABELS, KIND_TO_ID, LEGACY_FIELDS, ORDER, MESSAGES, STATUSLINE_FRESH_MS, MIN_INTERVAL_MS), também literais.
// O que elas pedem do Node (o `path`, ler um arquivo) vem do import abaixo, sobre o que o app dá a um mod.
// No fim, exportadas também as de dentro que o mod usa (TIMEOUT_MS).
// Terminus: S8: a credencial o mod lê de forma assíncrona (units/usage-core.js, o mesmo caminho do readCredential: o arquivo e, no Mac, o `security`) e a entrega ao fetchUsage pelo `credential`; o `readToken` do import é um esboço sem leitura (o fetchUsage só o chama quando não há `credential`). O `AbortSignal` e o `createHash` também vêm do lib/oauth-host.js: o app não tem AbortSignal (o fetch dele não aceita `signal`: quem cumpre os 15 s é a parte) nem node:crypto (o sha256 é o de lib/sha256.js).
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
import { AbortSignal, createHash, readToken } from './oauth-host.js';

export const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';

const TIMEOUT_MS = 15_000;

const BACKOFF_FLOOR_S = 60;

const BACKOFF_CAP_S = 900;

const LABELS = {
  five_hour: '5h',
  seven_day: '7d',
  weekly_opus: '7d Opus',
  weekly_sonnet: '7d Sonnet',
};

// O array `limits` usa nomes próprios; os campos nomeados, os antigos.
const KIND_TO_ID = { session: 'five_hour', weekly_all: 'seven_day' };

const LEGACY_FIELDS = { five_hour: 'five_hour', seven_day: 'seven_day', seven_day_opus: 'weekly_opus', seven_day_sonnet: 'weekly_sonnet' };

const ORDER = ['five_hour', 'seven_day'];

const MESSAGES = {
  needsAuth: 'Entre no Claude Code para ver os limites',
  expired: 'Token vencido; o Claude Code renova na próxima sessão',
  accessDenied: 'Acesso recusado pelo servidor',
  nothingMetered: 'Este plano não tem limite de uso medido',
};

// Com sessão aberta a statusline traz o número a cada 10 s, de graça. O
// endpoint só entra quando ela se cala — e nunca mais de uma vez por minuto:
// consultado demais ele responde 429 e a espera chega a 15 minutos, o que
// deixaria o número mais velho, não mais novo.
export const STATUSLINE_FRESH_MS = 30 * 1000;

export const MIN_INTERVAL_MS = 60 * 1000;

/** @param {unknown} v */
function isoToMs(v) {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/**
 * @param {any} json
 * @returns {Array<{ id: string, label: string, used: number, resetsAt: number | null }>}
 */
export function parseUsageResponse(json) {
  const out = [];
  const seen = new Set();
  for (const l of Array.isArray(json?.limits) ? json.limits : []) {
    if (typeof l?.kind !== 'string' || typeof l.percent !== 'number' || !Number.isFinite(l.percent)) continue;
    const resetsAt = isoToMs(l.resets_at);
    // Janela sem hora de reset não se mostra (regra do Codenotch, #178).
    if (resetsAt == null) continue;
    const id = KIND_TO_ID[l.kind] || l.kind;
    if (seen.has(id)) continue;
    seen.add(id);
    const scoped = l.kind === 'weekly_scoped' ? l.scope?.model?.display_name : null;
    out.push({ id, label: scoped ? `7d ${scoped}` : LABELS[id] || id.replace(/_/g, ' '), used: l.percent, resetsAt });
  }
  // A janela que acabou de virar SAI de `limits`, mas continua no campo
  // nomeado — mesclar sempre é o que impede a semanal de ocupar o lugar da
  // sessão no exato momento do reset.
  for (const [field, id] of Object.entries(LEGACY_FIELDS)) {
    const w = json?.[field];
    if (seen.has(id) || !w || typeof w.utilization !== 'number' || !Number.isFinite(w.utilization)) continue;
    seen.add(id);
    out.push({ id, label: LABELS[id], used: w.utilization, resetsAt: isoToMs(w.resets_at) });
  }
  const rank = (id) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);
  return out.sort((a, b) => rank(a.id) - rank(b.id));
}

/**
 * O Claude responde 429 com `Retry-After: 0`. Obedecer ao pé da letra é
 * voltar direto para dentro do limite; a dica só pode SUBIR o piso.
 * @param {number} consecutive 1 no primeiro 429 seguido
 * @param {number | null} retryAfterS
 */
export function backoffSeconds(consecutive, retryAfterS) {
  const doubled = Math.min(BACKOFF_CAP_S, BACKOFF_FLOOR_S * 2 ** Math.min(Math.max(consecutive - 1, 0), 4));
  return Math.min(BACKOFF_CAP_S, Math.max(doubled, retryAfterS || 0));
}

/** @param {string | null} v */
function parseRetryAfter(v, now) {
  if (!v) return null;
  const n = Number(v);
  if (Number.isFinite(n)) return n;
  const t = Date.parse(v);
  return Number.isFinite(t) ? Math.max(0, (t - now) / 1000) : null;
}

/** O JSON da credencial do Claude Code (o do arquivo ou o do Keychain do Mac) → token. */
export function parseCredential(text) {
  try {
    const o = JSON.parse(text);
    const c = o?.claudeAiOauth ?? o;
    if (typeof c?.accessToken !== 'string' || !c.accessToken) return null;
    return { token: c.accessToken, expiresAt: typeof c.expiresAt === 'number' ? c.expiresAt : null };
  } catch {
    return null;
  }
}

/**
 * Uma consulta. Token vencido não é enviado: o endpoint responde a ele com
 * 429 e uma hora de espera, não com 401.
 * @param {{ credentialsFile: string, now: number, fetchImpl?: typeof fetch, userAgent: string, credential?: () => Promise<{ token: string, expiresAt: number | null } | null> }} o
 */
export async function fetchUsage({ credentialsFile, now, fetchImpl = fetch, userAgent, credential }) {
  const cred = credential ? await credential() : readToken(credentialsFile);
  if (!cred) return { kind: 'needsAuth' };
  if (cred.expiresAt && cred.expiresAt <= now + 30_000) return { kind: 'expired' };
  let res;
  try {
    res = await fetchImpl(USAGE_URL, {
      headers: {
        Authorization: `Bearer ${cred.token}`,
        'anthropic-beta': 'oauth-2025-04-20',
        Accept: 'application/json',
        'User-Agent': userAgent,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    return { kind: 'error', message: e?.name === 'TimeoutError' ? 'sem resposta' : 'sem conexão' };
  }
  if (res.status === 429) return { kind: 'rateLimited', retryAfter: parseRetryAfter(res.headers.get('retry-after'), now) };
  if (res.status === 401) return { kind: 'needsAuth' };
  if (res.status === 403) return { kind: 'accessDenied' };
  // 29/09: "apareceu um erro HTTP 503" — o código cru não diz nada a quem lê
  if (!res.ok) {
    return {
      kind: 'error',
      message: res.status >= 500 ? `O servidor de uso do Claude está fora do ar por um instante (HTTP ${res.status}); vale a última leitura` : `A consulta de uso falhou (HTTP ${res.status}); vale a última leitura`,
    };
  }
  let json;
  try {
    json = await res.json();
  } catch {
    return { kind: 'error', message: 'resposta ilegível' };
  }
  const windows = parseUsageResponse(json);
  return windows.length ? { kind: 'ok', windows } : { kind: 'nothingMetered' };
}

/**
 * Aplica o resultado de uma consulta ao estado persistido. A leitura boa
 * anterior sobrevive a toda falha, exceto a de login: sem login, o número
 * antigo deixa de ser da conta.
 * @param {any} state
 * @param {any} result
 * @param {number} now
 */
export function applyResult(state, result, now) {
  const next = { ...state, lastAttemptAt: now };
  switch (result.kind) {
    case 'ok':
      return { ...next, status: 'ok', message: null, observedAt: now, windows: result.windows, consecutive429: 0, backoffUntil: null };
    case 'rateLimited': {
      const consecutive = (state.consecutive429 || 0) + 1;
      const wait = backoffSeconds(consecutive, result.retryAfter);
      return { ...next, status: 'rateLimited', message: `Limite de consultas; nova tentativa em ${Math.round(wait / 60)} min`, consecutive429: consecutive, backoffUntil: now + wait * 1000 };
    }
    case 'needsAuth':
    case 'nothingMetered':
      return { ...next, status: result.kind, message: MESSAGES[result.kind], observedAt: null, windows: [], consecutive429: 0 };
    case 'expired':
    case 'accessDenied':
      return { ...next, status: result.kind, message: MESSAGES[result.kind], consecutive429: 0 };
    default:
      return { ...next, status: 'error', message: result.message || 'erro' };
  }
}

/**
 * Uma marca curta da credencial (nunca o token): é o que diz se o /login já
 * trocou o token ou se a credencial ainda é a da conta de antes.
 * @param {string} token
 */
export function tokenTag(token) {
  return createHash('sha256').update(token).digest('hex').slice(0, 12);
}

/**
 * A conta logada mudou. A espera de um 429 foi ganha pela credencial da conta
 * de antes; a nova tem token próprio e se consulta na hora — é essa consulta
 * que traz a semana e os limites por modelo (Fable), que a statusline não tem.
 * @param {any} state
 */
export function forAccountChange(state) {
  return { ...state, backoffUntil: null, consecutive429: 0, lastAttemptAt: null };
}

/**
 * Depois da troca, o ~/.claude.json pode mudar antes da credencial. Consultar
 * nesse meio-tempo daria à conta nova os números da velha: a consulta espera
 * a credencial deixar de ser a da última leitura de outra conta.
 * @param {any} state
 * @param {{ accountId: string | null, tag: string | null }} o
 */
export function credentialLagging(state, { accountId, tag }) {
  return !!(tag && accountId && state.accountId && state.accountId !== accountId && state.tokenTag === tag);
}

/**
 * Um prazo de back-off que vence em menos de 1 s conta como vencido: sem essa
 * folga, o tique ressoa com a espera e a penalidade dobra à toa.
 * @param {any} state
 * @param {{ now: number, statuslineAt: number | null, force?: boolean }} o
 */
export function shouldFetch(state, { now, statuslineAt, force = false }) {
  if (state.backoffUntil && now < state.backoffUntil - 1000) return false;
  if (force) return true;
  if (statuslineAt && now - statuslineAt < STATUSLINE_FRESH_MS) return false;
  if (state.lastAttemptAt && now - state.lastAttemptAt < MIN_INTERVAL_MS) return false;
  return true;
}

export { TIMEOUT_MS };
