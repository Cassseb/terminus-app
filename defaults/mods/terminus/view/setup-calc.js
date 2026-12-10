// Terminus · as contas da aba Instalação (pacote S5), sem desenho: as do SetupScreen.tsx do Terminus em Electron (0.2.56)
// — a área de cada conferência, a ordem (o que pede você primeiro), as contagens, o tom e a frase do cabeçalho, e o
// filtro "Só o que pede atenção". A tela (view/setup-screen.js) só desenha o que sai daqui; os testes conferem aqui.

/** A ordem das áreas (a do Electron). */
export const AREA_ORDER = ['claude', 'codex', 'agy', 'editors', 'sys'];
/** O que pede você primeiro: precisa de você, atenção, arrumado agora, certo, não se aplica. */
export const RANK = { error: 0, warn: 1, fixed: 2, ok: 3, skip: 4 };

const CLAUDE_IDS = ['claude', 'login', 'statusline', 'relay', 'skill', 'hooks', 'pty', 'helper'];

/** A área de uma conferência (o `areaOf` do Electron): a chave e a cor do selo. */
export function areaOf(id) {
  const s = String(id ?? '');
  if (s === 'agy') return 'agy';
  if (s === 'agents') return 'codex';
  if (CLAUDE_IDS.includes(s)) return 'claude';
  if (s === 'editors' || s.includes('code') || s.includes('cursor') || s.includes('windsurf')) return 'editors';
  return 'sys';
}

/** Pede você: precisa de você ou atenção. */
export const needsYou = (state) => state === 'error' || state === 'warn';

/** A colunas da grade das áreas (o `repeat(auto-fill, minmax(330px, 1fr))` do Electron, com o espaço de 12 px). */
export function columnsFor(width, { min = 330, gap = 12 } = {}) {
  const w = Number(width);
  if (!Number.isFinite(w) || w <= 0) return 2;
  return Math.max(1, Math.floor((w + gap) / (min + gap)));
}

/** As linhas da grade: as áreas em grupos de `cols`. */
export function gridRows(areas, cols) {
  const out = [];
  for (let i = 0; i < areas.length; i += cols) out.push(areas.slice(i, i + cols));
  return out;
}

let memo = { setup: undefined, onlyNeeds: undefined, busy: undefined, model: null };

/**
 * O que a aba mostra: `setup` é o `snap.setup` da parte doctor (ou null enquanto não há).
 * @returns {{ checks: any[], count: Record<string, number>, needs: number, tone: 'good' | 'warn' | 'bad',
 *   headline: 'checking' | 'bad' | 'some' | 'good', busy: boolean,
 *   areas: { key: string, all: any[], shown: Set<string>, worst: string | null, n: number }[] }}
 *   `all`: todas as da área, na ordem; `shown`: os ids à vista com o filtro (as outras fecham, sem sumir da árvore).
 */
export function setupModel(setup, { onlyNeeds = false, busy = false } = {}) {
  if (memo.model && memo.setup === setup && memo.onlyNeeds === onlyNeeds && memo.busy === busy) return memo.model;
  const checks = Array.isArray(setup?.checks) ? setup.checks : [];
  const count = { ok: 0, fixed: 0, warn: 0, error: 0, skip: 0 };
  for (const c of checks) if (c.state in count) count[c.state] += 1;
  const needs = count.error + count.warn;
  const tone = count.error ? 'bad' : count.warn ? 'warn' : 'good';
  const running = Boolean(busy || setup?.running);
  const headline = running && !checks.length ? 'checking' : count.error ? 'bad' : needs ? 'some' : 'good';
  const areas = [];
  for (const key of AREA_ORDER) {
    const all = checks.filter((c) => areaOf(c.id) === key).sort((a, b) => (RANK[a.state] ?? 9) - (RANK[b.state] ?? 9));
    if (!all.length) continue;
    const shown = new Set(all.filter((c) => !onlyNeeds || needsYou(c.state)).map((c) => c.id));
    // com o filtro, a área sem nada que pede você sai (como no Electron)
    if (!shown.size) continue;
    const worst = all.reduce((w, c) => (w == null || (RANK[c.state] ?? 9) < (RANK[w] ?? 9) ? c.state : w), null);
    areas.push({ key, all, shown, worst, n: all.length });
  }
  const model = { checks, count, needs, tone, headline, busy: running, areas };
  memo = { setup, onlyNeeds, busy, model };
  return model;
}
