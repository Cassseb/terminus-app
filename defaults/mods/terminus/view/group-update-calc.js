// Terminus · a conta do cartão de Atualizações do grupo (pacote S3), sem gpui: roda no Node para os testes. Do que a
// parte `updates` põe em cada grupo do retrato (`g.update`, units/updates-core.js) ao que o cartão mostra: o status e o
// tom, o objetivo e o resumo, a linha do "quando" (o `UpdateBlock` do Groups.tsx do Terminus em Electron, frase por
// frase), as linhas por terminal, a regra do grupo na engrenagem e a linha do modelo e do custo.
import { T, hhmm } from '../texts/updates.js';

/** As opções de cada ajuste da engrenagem (o `RuleRow` do Electron): o valor e o rótulo. */
export const MODE_OPTIONS = (t = T) => [['inherit', t.rule.inherit], ['auto', t.rule.yes], ['manual', t.rule.manual]];
export const NOTIFY_OPTIONS = (t = T) => [['inherit', t.rule.inherit], ['on', t.rule.yes], ['off', t.rule.no]];

/** Os minutos desde `at` (o `ago` do Electron: arredondado, nunca negativo). */
export const minutesSince = (at, now) => Math.max(0, Math.round((now - at) / 60_000));

/** O custo como o Electron o mostra: `US$ 0,0123` (quatro casas, a vírgula do idioma). */
export const usdText = (usd) => (usd ? String(Number(usd).toFixed(4)).replace('.', T.decimal) : '');

/**
 * O que o cartão do grupo mostra.
 * @param {any} group  um grupo de `snap.automation.groups` (com `update` e `roster`)
 * @param {{ now?: number }} [o]
 * @returns {null | {
 *   kind: 'live' | 'mirror' | 'parked' | 'loading', hasData: boolean, tone: 'ok' | 'warn' | 'idle' | 'brand',
 *   status: string | null, objective: string | null, summary: string | null, when: string, working: boolean,
 *   canRun: boolean, runTip: string, error: string | null, note: string | null,
 *   rule: any, gear: Array<{ key: 'mode' | 'notify', label: string, hint: string, value: string, options: Array<[string, string]> }>,
 *   terms: Array<{ id: string, name: string, leader: boolean, objective: string | null, rows: Array<{ key: 'now' | 'next' | 'block', label: string, text: string }> }>,
 *   meta: string | null,
 * }}  null enquanto a parte `updates` ainda não pôs o `update` no grupo (o cartão não aparece)
 */
export function cardModel(group, { now = Date.now() } = {}) {
  const u = group?.update;
  if (!u) return null;
  const kind = u.mode === 'owner' ? 'live' : u.mode === 'mirror' ? 'mirror' : u.mode === 'parked' ? 'parked' : 'loading';
  const rule = u.rule ?? null;
  const hasData = kind === 'live' && Boolean(u.objective);
  const tone = !hasData ? (kind === 'live' ? 'brand' : 'idle') : u.status === 'atenção' ? 'warn' : u.status === 'parado' ? 'idle' : 'ok';
  const working = Boolean(u.working);

  // a linha do quando: "há 4 min · sozinha a cada 15 min, com aviso"; no espelho a regra vai no texto, e não há "quando"
  let when = '';
  if (kind === 'live') {
    const first = working ? T.working : u.at ? T.ago(minutesSince(u.at, now)) : T.none;
    when = `${first} · ${rule?.auto ? T.auto(rule.everyMin, rule.notify) : T.manual}`;
  }
  const note = kind === 'mirror' ? `${T.mirror}${rule ? ` ${T.mirrorRule(rule.auto, rule.everyMin, rule.notify)}` : ''}` : kind === 'parked' ? T.parked : kind === 'loading' ? T.loading : null;

  const terms = hasData
    ? (group.roster ?? [])
        .filter((m) => u.sessions?.[m.sessionId])
        .map((m) => {
          const x = u.sessions[m.sessionId];
          const rows = [];
          if (x.now) rows.push({ key: 'now', label: T.rows.now, text: x.now });
          if (x.next) rows.push({ key: 'next', label: T.rows.next, text: x.next });
          if (x.blocker) rows.push({ key: 'block', label: T.rows.block, text: x.blocker });
          return { id: m.sessionId, name: m.name ?? m.peer ?? m.handle ?? '?', leader: Boolean(m.leader), objective: x.objective || null, rows };
        })
    : [];

  return {
    kind,
    hasData,
    tone,
    status: hasData ? T.status[u.status ?? 'no rumo'] ?? u.status : null,
    objective: hasData ? u.objective : null,
    summary: hasData ? u.summary || null : null,
    when,
    working,
    canRun: kind === 'live' && u.live === true && !working,
    runTip: u.live === false && u.why ? u.why : T.runTip,
    error: kind === 'live' ? u.error ?? null : null,
    note,
    rule,
    gear:
      kind === 'live'
        ? [
            { key: 'mode', label: T.rule.auto, hint: rule ? T.rule.general(rule.generalAuto, rule.everyMin) : '', value: rule?.mode ?? 'inherit', options: MODE_OPTIONS() },
            { key: 'notify', label: T.rule.notify, hint: rule ? T.rule.generalNotify(rule.generalNotify) : '', value: rule?.notifyMode ?? 'inherit', options: NOTIFY_OPTIONS() },
          ]
        : [],
    terms,
    meta: hasData && u.at ? T.meta(hhmm(u.at), u.model ? T.models[u.model] ?? u.model : null, usdText(u.costUsd)) : null,
  };
}
