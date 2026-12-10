// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/resources.mjs, 915b00b), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// Os recursos da máquina para o assistente master (06/10, o dono: "ele pode
// direcionar vários grupos, orquestrar recursos — aí ele tem que ter
// ferramentas para ver RAM, armazenamento e etc"). O Terminus mede (main.mjs:
// a memória, o disco e os processos, com o pai de cada um) e aqui está a
// conta pura: quanto cada sessão ocupa com tudo o que ela abriu (os servidores
// de desenvolvimento, os testes), os programas que mais pesam e o texto curto
// que vai ao assistente. O que ele pode propor encerrar sai daqui também: só
// processos abertos por uma sessão, nunca a própria sessão nem o correio dela.

const MB = (n) => Math.round(Number(n) || 0);

/** O nome curto de um processo pela linha de comando: "next dev :3013", "vite", "node provar.mjs". */
export function procLabel(p) {
  const cmd = String(p.cmd ?? '');
  const name = String(p.name ?? '').replace(/\.exe$/i, '');
  if (/\bnext(\.js)?\b[\s\S]*\bdev\b|next[\\/]dist[\\/]server[\\/]lib[\\/]start-server/.test(cmd)) {
    const port = /-p\s+(\d+)|--port[ =](\d+)/.exec(cmd);
    return `next dev${port ? ` :${port[1] ?? port[2]}` : ''}`;
  }
  for (const tool of ['vite', 'webpack', 'nodemon', 'tsc', 'jest', 'vitest', 'playwright', 'electron', 'uvicorn', 'django', 'manage.py runserver']) {
    if (cmd.toLowerCase().includes(tool)) return `${name} (${tool})`;
  }
  const script = /\s([^\s"]+\.(m?js|cjs|ts|py))\b/.exec(cmd);
  if (script) return `${name} ${script[1].split(/[\\/]/).pop()}`;
  return name || `processo ${p.pid}`;
}

/** O correio e os servidores MCP das sessões não se encerram: sem eles a sessão perde as ferramentas. */
const PROTECTED = /mcp-server\.cjs|\bmcp\b|modelcontextprotocol/i;
/**
 * Nunca se propõe encerrar: as sessões dos agentes, os shells (encerra-se o
 * servidor, não o terminal), os editores e os processos do sistema.
 */
const NEVER = /^(claude|codex|agy|opencode|code|cursor|windsurf|antigravity|antigravity ide|explorer|dwm|csrss|winlogon|wininit|services|svchost|lsass|smss|system|registry|conhost|openconsole|windowsterminal|powershell|pwsh|cmd|bash|sh|zsh|fish|wsl|wslhost|vmmem|vmmemwsl|msmpeng|terminus|electron|znotch)(\.exe)?$/i;

/**
 * A conta dos recursos.
 * @param {{ mem: { totalMB: number, freeMB: number, commitMB?: number | null, commitLimitMB?: number | null }, disks: Array<{ name: string, freeMB: number, totalMB: number }>, procs: Array<{ pid: number, ppid: number, name: string, mb: number, cmd?: string }>, sessions: Array<{ id: string, name: string, pid: number | null, state?: string | null }> }} x
 */
export function summarizeResources({ mem, disks, procs, sessions }) {
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  // No Windows, o filho guarda o número do pai mesmo depois que o pai morre, e o
  // número volta a ser usado: só vale o pai que nasceu antes do filho (06/10, a
  // queda do VS Code fez uma sessão nova "ser mãe" de todas as outras).
  const kids = new Map();
  for (const p of procs) {
    const parent = byPid.get(p.ppid);
    if (!parent || parent.pid === p.pid) continue;
    if (Number.isFinite(p.start) && Number.isFinite(parent.start) && p.start < parent.start) continue;
    if (!kids.has(p.ppid)) kids.set(p.ppid, []);
    kids.get(p.ppid).push(p);
  }
  const below = (pid) => {
    const out = [];
    const seen = new Set([pid]);
    const stack = [...(kids.get(pid) ?? [])];
    while (stack.length) {
      const p = stack.pop();
      if (seen.has(p.pid)) continue;
      seen.add(p.pid);
      out.push(p);
      stack.push(...(kids.get(p.pid) ?? []));
    }
    return out;
  };
  const killable = new Map();
  const perSession = sessions.map((s) => {
    const self = s.pid ? byPid.get(s.pid) : null;
    const tree = s.pid ? below(s.pid) : [];
    const heavy = tree
      .filter((p) => p.mb >= 50 && !PROTECTED.test(p.cmd ?? '') && !NEVER.test(String(p.name ?? '')))
      // o mais pesado de cada ramo: o filho de um servidor que pesa entra junto com ele
      .sort((a, b) => b.mb - a.mb)
      .slice(0, 5)
      .map((p) => ({ pid: p.pid, label: procLabel(p), mb: MB(p.mb) }));
    for (const h of heavy) killable.set(h.pid, { ...h, sessionId: s.id, session: s.name });
    return { id: s.id, name: s.name, state: s.state ?? null, mb: MB((self?.mb ?? 0) + tree.reduce((a, p) => a + p.mb, 0)), selfMb: MB(self?.mb ?? 0), heavy };
  });
  const apps = [...procs.reduce((m, p) => m.set(p.name, { name: p.name, n: (m.get(p.name)?.n ?? 0) + 1, mb: (m.get(p.name)?.mb ?? 0) + p.mb }), new Map()).values()]
    .sort((a, b) => b.mb - a.mb)
    .slice(0, 8)
    .map((a) => ({ ...a, mb: MB(a.mb) }));
  const gb = (mb) => `${(mb / 1024).toFixed(1).replace('.', ',')} GB`;
  const lines = [
    `Memória: ${gb(mem.freeMB)} livres de ${gb(mem.totalMB)}${mem.commitMB != null && mem.commitLimitMB ? ` · compromissada ${gb(mem.commitMB)} de ${gb(mem.commitLimitMB)} (o limite que derruba programas)` : ''}.`,
    `Disco: ${disks.map((d) => `${d.name} ${gb(d.freeMB)} livres de ${gb(d.totalMB)}`).join(' · ') || '?'}.`,
    `Os programas que mais pesam: ${apps.map((a) => `${a.name.replace(/\.exe$/i, '')} ${gb(a.mb)} (${a.n})`).join(', ')}.`,
    'Cada sessão, com o que ela abriu:',
    ...perSession.map((s) => `- ${s.name}${s.state ? ` (${s.state === 'busy' ? 'trabalhando' : s.state === 'waiting' ? 'esperando o usuário' : 'parada'})` : ''}: ${gb(s.mb)} no total${s.heavy.length ? ` — ${s.heavy.map((h) => `${h.label} pid ${h.pid} ${gb(h.mb)}`).join(', ')}` : ''}`),
  ];
  return { text: lines.join('\n'), sessions: perSession, apps, killable };
}
