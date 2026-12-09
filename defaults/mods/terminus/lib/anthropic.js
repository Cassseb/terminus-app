// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/anthropic.mjs), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
// status.claude.com — mesmas regras da statusline: só aparece quando há algo
// fora do normal, e some se o último dado bom passar de 30 minutos (dado
// antigo não vira afirmação sobre agora).
export const STATUS_URL = 'https://status.claude.com';
const API = `${STATUS_URL}/api/v2/summary.json`;
// 29/09 (um incidente do Claude Code que o notch levou minutos para mostrar,
// com as sessões já dando erro): a página é um JSON pequeno — no normal, a
// cada 2 min; com problema, a cada minuto.
export const TTL_OK_MS = 2 * 60 * 1000;
export const TTL_INCIDENT_MS = 55 * 1000;
export const MAX_AGE_MS = 30 * 60 * 1000;

const RANK = {
  under_maintenance: { rank: 1, text: 'manutenção', severity: 'warn' },
  degraded_performance: { rank: 2, text: 'lentidão', severity: 'warn' },
  partial_outage: { rank: 3, text: 'falha parcial', severity: 'bad' },
  major_outage: { rank: 4, text: 'fora do ar', severity: 'down' },
};
const INDICATOR = {
  minor: { text: 'instabilidade', severity: 'warn' },
  major: { text: 'falha parcial', severity: 'bad' },
  critical: { text: 'fora do ar', severity: 'down' },
  maintenance: { text: 'manutenção', severity: 'warn' },
};

/** @param {string} name */
function shortComponent(name) {
  const n = String(name || '').replace(/\s*\(.*\)\s*$/, '').trim();
  if (n === 'Claude API') return 'API';
  if (n === 'Claude Console') return 'Console';
  return n;
}

const INCIDENT_STATUS = { investigating: 'em investigação', identified: 'causa achada', monitoring: 'em observação' };

/**
 * O incidente aberto (o nome que a empresa deu e em que pé está), quando há.
 * @param {any} summary
 * @param {(name: string) => boolean} [only] só os deste produto
 */
function openIncident(summary, only = () => true) {
  const i = (summary?.incidents || []).find((x) => x && x.status !== 'resolved' && x.status !== 'postmortem' && only(String(x.name || '')));
  return i ? { incident: { name: String(i.name || '').slice(0, 160), status: INCIDENT_STATUS[i.status] ?? String(i.status || '') } } : {};
}

/**
 * @param {any} summary resposta de /api/v2/summary.json
 * @returns {{ text: string, severity: string, incident?: { name: string, status: string } } | null}
 */
export function describeStatus(summary) {
  const indicator = summary?.status?.indicator || 'none';
  const comps = (summary?.components || []).filter((c) => !c.group && RANK[c.status]);
  if (comps.length) {
    const worst = comps.reduce((a, b) => (RANK[b.status].rank > RANK[a.status].rank ? b : a));
    const names = [...new Set(comps.map((x) => shortComponent(x.name)))].join(', ');
    return { text: `${names}: ${RANK[worst.status].text}`, severity: RANK[worst.status].severity, ...openIncident(summary) };
  }
  if (indicator === 'none') return null;
  const ind = INDICATOR[indicator] || INDICATOR.minor;
  return { text: `Claude: ${ind.text}`, severity: ind.severity, ...openIncident(summary) };
}

async function fetchSummary(url, userAgent) {
  const res = await fetch(url, { headers: { 'User-Agent': userAgent }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** @param {string} userAgent */
export async function fetchStatus(userAgent) {
  return describeStatus(await fetchSummary(API, userAgent));
}

// status.openai.com, na mesma API: só as partes do Codex ("Codex Web", "Codex
// API", "CLI", "VS Code extension") — um problema no ChatGPT não acende o
// ponto do Codex no rodapé.
export const OPENAI_STATUS_URL = 'https://status.openai.com';
const CODEX_PART = /codex|^CLI$|VS Code extension/i;

/**
 * @param {any} summary resposta de status.openai.com/api/v2/summary.json
 * @returns {{ text: string, severity: string } | null}
 */
export function describeCodexStatus(summary) {
  const comps = (summary?.components || []).filter((c) => !c.group && RANK[c.status] && CODEX_PART.test(String(c.name || '')));
  if (!comps.length) return null;
  const worst = comps.reduce((a, b) => (RANK[b.status].rank > RANK[a.status].rank ? b : a));
  const names = [...new Set(comps.map((x) => String(x.name).replace(/^Codex\s+/i, '')))].join(', ');
  return { text: `Codex ${names}: ${RANK[worst.status].text}`, severity: RANK[worst.status].severity, ...openIncident(summary, (n) => /codex/i.test(n)) };
}

/** @param {string} userAgent */
export async function fetchCodexStatus(userAgent) {
  return describeCodexStatus(await fetchSummary(`${OPENAI_STATUS_URL}/api/v2/summary.json`, userAgent));
}
