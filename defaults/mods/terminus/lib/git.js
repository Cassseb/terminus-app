// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/git.mjs, 915b00b), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// O git de uma pasta, na mesma conta da statusline do Claude Code
// (statusline/statusline.js, gitInfo): branch, sujo (qualquer arquivo mudado,
// preparado ou novo) e ahead/behind do upstream, de um
// `git --no-optional-locks status --porcelain=v2 --branch --untracked-files=normal`.
// Serve às sessões que não passam pela statusline (o Codex, o OpenCode).

export const GIT_STATUS_ARGS = ['--no-optional-locks', 'status', '--porcelain=v2', '--branch', '--untracked-files=normal'];

/**
 * @param {string} out  a saída do git status acima
 * @returns {{ branch: string, dirty: boolean, ahead: number, behind: number } | null}
 */
export function parseGitStatus(out) {
  if (!out) return null;
  let branch = null;
  let oid = null;
  let ahead = 0;
  let behind = 0;
  let dirty = false;
  for (const line of String(out).split(/\r?\n/)) {
    if (line.startsWith('# branch.head ')) branch = line.slice('# branch.head '.length).trim();
    else if (line.startsWith('# branch.oid ')) oid = line.slice('# branch.oid '.length).trim();
    else if (line.startsWith('# branch.ab ')) {
      const m = line.match(/\+(\d+)\s+-(\d+)/);
      if (m) {
        ahead = Number(m[1]);
        behind = Number(m[2]);
      }
    } else if (line && !line.startsWith('#')) dirty = true;
  }
  // HEAD destacado: o hash curto do commit
  if (!branch || branch === '(detached)') branch = oid && oid !== '(initial)' ? `HEAD@${oid.slice(0, 7)}` : null;
  return branch ? { branch, dirty, ahead, behind } : null;
}
