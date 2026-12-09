// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/paths.mjs (envVar, dirsFor)), sem mudar
// as contas, para as pastas baterem com as dele. Só os imports mudam: o QuickJS do app não tem `node:path`
// nem `node:os`, então o `path.join` (abaixo) é um `join` mínimo no separador de quem chamou (a pasta de
// casa diz se é Windows) e o `home` padrão é vazio — quem chama sempre passa `platform`, `env` e `homeDir`
// (paths.js do mod, com o `home()` do app). O `resolveDirs` e o `paths` do original (a migração das pastas
// ZNotch e os caminhos do `~/.claude`) ficam de fora: são do processo principal dele.

const sepOf = (p) => (/^[A-Za-z]:|\\/.test(String(p)) ? '\\' : '/');
const path = {
  join: (...parts) => {
    const list = parts.filter((p) => p !== '' && p != null).map(String);
    const sep = sepOf(list[0] ?? '');
    return list.map((p, i) => (i === 0 ? p.replace(/[\\/]+$/, '') || p : p.replace(/^[\\/]+|[\\/]+$/g, ''))).join(sep);
  },
};
const home = '';

/**
 * Uma variável do Terminus: `TERMINUS_<nome>`, ou a `ZNOTCH_<nome>` de antes
 * da troca do nome (01/10) — os scripts que o doutor gravou, os testes e o CI
 * ainda podem trazer a antiga.
 * @param {string} name sem o prefixo (DATA_DIR, NO_AUTOSTART…)
 */
export function envVar(name, env = process.env) {
  return env[`TERMINUS_${name}`] ?? env[`ZNOTCH_${name}`];
}

/**
 * As pastas do Terminus em cada sistema: no Windows, o feed, a ponte e os
 * anexos em %LOCALAPPDATA%\Terminus, o estado e o log em %APPDATA%\Terminus;
 * no Mac, tudo em ~/Library/Application Support/Terminus; no Linux, em
 * ~/.local/state/terminus. TERMINUS_DATA_DIR põe tudo numa pasta só (testes e
 * o CI). Até a 0.2.32 eram as pastas ZNotch (znotch no Linux): migrate.mjs as
 * leva para as novas na primeira abertura.
 * A statusline (statusline/), a ponte de terminal (src/wrapper) e a extensão
 * do VS Code fazem a mesma conta: mudar aqui é mudar lá.
 */
export function dirsFor(platform = process.platform, env = process.env, homeDir = home) {
  const one = envVar('DATA_DIR', env);
  if (one) return { data: one, state: one };
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');
    const roaming = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
    return { data: path.join(local, 'Terminus'), state: path.join(roaming, 'Terminus') };
  }
  if (platform === 'darwin') {
    const d = path.join(homeDir, 'Library', 'Application Support', 'Terminus');
    return { data: d, state: d };
  }
  const d = path.join(env.XDG_STATE_HOME || path.join(homeDir, '.local', 'state'), 'terminus');
  return { data: d, state: d };
}
