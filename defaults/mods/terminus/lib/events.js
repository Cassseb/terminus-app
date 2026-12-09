// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/events.mjs), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
// Eventos que valem um aviso. Regras herdadas do Codenotch, que aprendeu cada
// uma na prática:
// - só SAIR de "trabalhando" conta: uma pergunta respondida não é trabalho
//   terminado;
// - a primeira leitura não anuncia nada: toda sessão já aberta chegaria sem
//   histórico e tocaria uma vez por janela a cada partida;
// - sessão que some no meio do turno (o Claude Code foi fechado) não é
//   anunciada, porque não há mais janela para onde ir.

/**
 * @param {Map<string, { state: string, since: number | null }> | null} prev
 * @param {Array<{ id: string, name: string, state: string, since: number | null, waitingFor?: string | null }>} sessions
 * @param {number} now
 */
export function sessionEvents(prev, sessions, now) {
  const next = new Map(sessions.map((s) => [s.id, { state: s.state, since: s.since }]));
  if (!prev) return { events: [], next };
  const events = [];
  for (const s of sessions) {
    const p = prev.get(s.id);
    if (!p || p.state !== 'busy' || s.state === 'busy') continue;
    events.push({
      kind: s.state === 'waiting' ? 'waiting' : 'finished',
      sessionId: s.id,
      name: s.name,
      waitingFor: s.waitingFor ?? null,
      busyMs: p.since ? Math.max(0, (s.since || now) - p.since) : null,
      at: now,
    });
  }
  return { events, next };
}

/**
 * Cruzar 80% e 100% vira alerta uma vez por cruzamento; o nível desce junto
 * com o uso (reset), e só então um novo cruzamento avisa de novo.
 * @param {Record<string, number> | null} prev nível anterior por janela (0, 80 ou 100)
 * @param {Array<{ id: string, label: string, used: number, rolled?: boolean }>} windows
 */
export function thresholdAlerts(prev, windows) {
  const level = (w) => (w.rolled ? 0 : w.used >= 100 ? 100 : w.used >= 80 ? 80 : 0);
  const next = Object.fromEntries(windows.map((w) => [w.id, level(w)]));
  if (!prev) return { alerts: [], next };
  const alerts = [];
  for (const w of windows) {
    const now = next[w.id];
    if (now > (prev[w.id] ?? 0)) alerts.push({ id: w.id, label: w.label, level: now, used: w.used });
  }
  return { alerts, next };
}
