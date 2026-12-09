// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/local.mjs (parseEtime, pidReused, registryFrom)), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
/**
 * O `etime` do ps ("[[dd-]hh:]mm:ss", o tempo desde que o processo nasceu) em
 * segundos; null quando não se lê.
 * @param {string} s
 */
export function parseEtime(s) {
  const m = String(s).trim().match(/^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/);
  if (!m) return null;
  return (Number(m[1] || 0) * 24 + Number(m[2] || 0)) * 3600 + Number(m[3]) * 60 + Number(m[4]);
}

/**
 * O processo vivo com o PID do registro é OUTRO programa? (29/09: o 12224 da
 * "V3 Memorização", fechada havia 14 h, virou um svchost e a sessão aparecia
 * aberta.) No Windows, o nascimento do processo (FILETIME) tem de ser o
 * `procStart` do registro; sem ele (acesso negado: é de outro usuário), é
 * outro. No Mac e no Linux, o nascimento pelo ps tem de cair a até 2 min do
 * `startedAt`. Sem como conferir, não acusa.
 * @param {{ procStart?: string, startedAt?: number }} entry
 * @param {{ start?: string | null, etimeSec?: number | null, now?: number }} seen
 */
export function pidReused(entry, seen) {
  if (seen.start !== undefined) {
    if (!entry.procStart) return false;
    return seen.start == null || String(seen.start) !== String(entry.procStart);
  }
  if (seen.etimeSec == null || typeof entry.startedAt !== 'number') return false;
  const born = (seen.now ?? Date.now()) - seen.etimeSec * 1000;
  return Math.abs(born - entry.startedAt) > 120_000;
}

/** As entradas cruas do registro, como readRegistry as devolve (com `alive` de agora). */
export function registryFrom(raw, alive) {
  return raw.map((o) => ({
    pid: o.pid,
    sessionId: o.sessionId,
    name: typeof o.name === 'string' ? o.name : undefined,
    cwd: typeof o.cwd === 'string' ? o.cwd : undefined,
    status: o.status,
    waitingFor: typeof o.waitingFor === 'string' ? o.waitingFor : undefined,
    statusUpdatedAt: o.statusUpdatedAt,
    updatedAt: o.updatedAt,
    startedAt: o.startedAt,
    alive: alive(o.pid, o),
  }));
}

