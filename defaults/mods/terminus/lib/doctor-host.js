// Terminus (S5): o que as funções do doutor trazidas do Electron (lib/doctor.js, cópias literais do src/main/doctor.mjs)
// pedem do Node, sobre o que o app dá a um mod. Este arquivo é nosso (não é cópia): o lib/doctor.js o importa.
//
//   path            o `node:path` que elas usam: `path.win32`, `path.posix` e o `path` do sistema da máquina (o
//                   QuickJS do app não tem Node; quem diz o sistema é `setPlatform`, pela pasta de casa). Só o que as
//                   funções copiadas chamam: join, relative, isAbsolute, resolve, basename, dirname, normalize, sep
//                   e delimiter, com as mesmas respostas do Node (terminus-tests/doctor-lib.test.mjs compara).
//   exists, readText  o `fs.accessSync` e o `fs.readFileSync` delas, síncronos. O mod só lê arquivos de forma
//                   assíncrona; então elas leem de um retrato (`knowFile`), e `settle(fn, load)` roda a função,
//                   anota o que ela quis ver e não estava no retrato, lê tudo isso de uma vez (`load`) e roda de
//                   novo, até ela não pedir mais nada. O resultado é o mesmo do Electron lendo na hora.
//
// Nada aqui grava: o doutor (units/doctor-core.js) grava pelo que o app dá, e só no dono.

// ── path ─────────────────────────────────────────────────────────────────────────────────────────

function posixNormalize(p) {
  const text = String(p);
  if (!text) return '.';
  const abs = text.startsWith('/');
  const trailing = text.endsWith('/');
  const out = [];
  for (const seg of text.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop();
      else if (!abs) out.push('..');
    } else out.push(seg);
  }
  let res = out.join('/');
  if (!res && !abs) res = '.';
  if (res && trailing) res += '/';
  return (abs ? '/' : '') + res;
}

/** O começo de um caminho do Windows: { root, abs, rest } (C:\, \\servidor\pasta\, \, C: ou nada). */
function winRoot(p) {
  const s = String(p).replace(/\//g, '\\');
  let m = /^\\\\([^\\]+)\\([^\\]+)(\\|$)/.exec(s);
  if (m) return { root: `\\\\${m[1]}\\${m[2]}${m[3]}`, abs: true, rest: s.slice(m[0].length), device: `\\\\${m[1]}\\${m[2]}` };
  m = /^([A-Za-z]:)(\\?)/.exec(s);
  if (m) return { root: m[2] ? `${m[1]}\\` : m[1], abs: Boolean(m[2]), rest: s.slice(m[0].length), device: m[1] };
  if (s.startsWith('\\')) return { root: '\\', abs: true, rest: s.replace(/^\\+/, ''), device: '' };
  return { root: '', abs: false, rest: s, device: '' };
}

function winNormalize(p) {
  const text = String(p);
  if (!text) return '.';
  const parsed = winRoot(text);
  const { abs, rest } = parsed;
  // \\servidor\pasta sozinho: o Node põe a barra do fim
  const root = parsed.root.startsWith('\\\\') && !parsed.root.endsWith('\\') ? `${parsed.root}\\` : parsed.root;
  const trailing = /[\\/]$/.test(rest);
  const out = [];
  for (const seg of rest.split('\\')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop();
      else if (!abs) out.push('..');
    } else out.push(seg);
  }
  let res = out.join('\\');
  if (!res && !abs) res = '.';
  if (res && trailing) res += '\\';
  if (!root) return res;
  if (!abs && res === '.') return `${root}.`;
  return root + (abs && res === '.' ? '' : res);
}

function makePath(win) {
  const sep = win ? '\\' : '/';
  const normalize = win ? winNormalize : posixNormalize;
  const isAbsolute = (p) => (win ? /^[\\/]/.test(String(p)) || /^[A-Za-z]:[\\/]/.test(String(p)) : String(p).startsWith('/'));
  const join = (...parts) => {
    const list = parts.map(String).filter((x) => x !== '');
    return list.length ? normalize(list.join(sep)) : '.';
  };
  const trimEnd = (p) => {
    const s = String(p);
    if (win) {
      const { root } = winRoot(s);
      let end = s.length;
      while (end > root.length && /[\\/]/.test(s[end - 1])) end--;
      return s.slice(0, end);
    }
    return s.length > 1 ? s.replace(/\/+$/, '') || '/' : s;
  };
  const resolve = (...parts) => {
    let acc = '';
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = String(parts[i] ?? '');
      if (!p) continue;
      acc = acc ? `${p}${sep}${acc}` : p;
      if (isAbsolute(p)) break;
    }
    if (!isAbsolute(acc)) acc = `${sep}${acc}`; // sem pasta atual: o mod não tem `process.cwd()`
    const n = normalize(acc);
    return trimEnd(n);
  };
  const basename = (p, ext) => {
    const s = trimEnd(String(p));
    const start = win ? winRoot(s).root.length : 0;
    let i = s.length - 1;
    while (i >= start && !(win ? /[\\/]/.test(s[i]) : s[i] === '/')) i--;
    let base = s.slice(i + 1);
    if (ext && base.endsWith(ext) && base !== ext) base = base.slice(0, -ext.length);
    return base;
  };
  const dirname = (p) => {
    const s = String(p);
    if (!s) return '.';
    const root = win ? winRoot(s).root : s.startsWith('/') ? '/' : '';
    const t = trimEnd(s);
    if (t.length <= root.length) return root || '.';
    let i = t.length - 1;
    while (i >= root.length && !(win ? /[\\/]/.test(t[i]) : t[i] === '/')) i--;
    if (i < root.length) return root || '.';
    // como o Node: só a última barra sai (a/b//c → a/b/)
    return t.slice(0, Math.max(i, root.length)) || root;
  };
  const relative = (from, to) => {
    const a = resolve(from);
    const b = resolve(to);
    const same = (x, y) => (win ? x.toLowerCase() === y.toLowerCase() : x === y);
    if (same(a, b)) return '';
    if (win && !same(winRoot(a).device, winRoot(b).device)) return b;
    const split = (p) => {
      const r = win ? winRoot(p).root : '/';
      return p.slice(r.length).split(win ? /[\\/]/ : '/').filter(Boolean);
    };
    const fa = split(a);
    const fb = split(b);
    let i = 0;
    while (i < fa.length && i < fb.length && same(fa[i], fb[i])) i++;
    return [...fa.slice(i).map(() => '..'), ...fb.slice(i)].join(sep);
  };
  return { sep, delimiter: win ? ';' : ':', normalize, isAbsolute, join, resolve, basename, dirname, relative };
}

const win32 = makePath(true);
const posix = makePath(false);
let current = posix;

/** O `node:path` das funções copiadas: o do sistema da máquina (setPlatform), com `win32` e `posix` dentro. */
export const path = {
  win32,
  posix,
  get sep() {
    return current.sep;
  },
  get delimiter() {
    return current.delimiter;
  },
  normalize: (...a) => current.normalize(...a),
  isAbsolute: (...a) => current.isAbsolute(...a),
  join: (...a) => current.join(...a),
  resolve: (...a) => current.resolve(...a),
  basename: (...a) => current.basename(...a),
  dirname: (...a) => current.dirname(...a),
  relative: (...a) => current.relative(...a),
};

let platform = 'linux';

/** O sistema da máquina ('win32' | 'darwin' | 'linux'): diz qual `path` vale, como o `node:path` do Electron. */
export function setPlatform(p) {
  platform = p === 'win32' ? 'win32' : p === 'darwin' ? 'darwin' : 'linux';
  current = platform === 'win32' ? win32 : posix;
  files.clear();
}

export const currentPlatform = () => platform;

// ── o retrato dos arquivos ───────────────────────────────────────────────────────────────────────

/** caminho → { exists, text } (text: o conteúdo, null se não é um arquivo de texto ou não existe) */
const files = new Map();
/** o que a função quis ver e não estava no retrato (a chave → o caminho como ela pediu) */
const wanted = new Map();

const keyOf = (f) => (platform === 'win32' ? String(f).replace(/\//g, '\\').toLowerCase() : String(f));

function want(f) {
  const k = keyOf(f);
  if (!wanted.has(k)) wanted.set(k, String(f));
}

/** O `exists` do doctor.mjs (o `fs.accessSync`): arquivo ou pasta. Fora do retrato: false, e fica anotado. */
export function exists(f) {
  const e = files.get(keyOf(f));
  if (!e) {
    want(f);
    return false;
  }
  return e.exists;
}

/** O `readText` do doctor.mjs (o `fs.readFileSync` em utf8, null se não lê). Fora do retrato: null, e fica anotado. */
export function readText(f) {
  const e = files.get(keyOf(f));
  if (!e) {
    want(f);
    return null;
  }
  return e.exists ? e.text : null;
}

/** Põe no retrato o que se sabe de um arquivo: { exists, text } (o doutor também chama depois de gravar). */
export function knowFile(f, look) {
  files.set(keyOf(f), { exists: Boolean(look?.exists), text: typeof look?.text === 'string' ? look.text : null });
}

/** Esquece um arquivo: a próxima função que o pedir faz o `settle` lê-lo de novo (um programa de fora o gravou). */
export function forgetFile(f) {
  files.delete(keyOf(f));
}

/** Esquece o retrato (a cada conferência: os arquivos mudam entre uma e outra). */
export function forgetFiles() {
  files.clear();
  wanted.clear();
}

/**
 * Roda `fn` (uma função copiada que lê arquivos de forma síncrona) até ela não pedir nada fora do retrato: a cada
 * volta, `load(caminho)` → Promise<{ exists, text }> lê o que ela quis ver. Devolve o que ela devolveu por último.
 */
export async function settle(fn, load, { passes = 8 } = {}) {
  for (let i = 0; ; i++) {
    wanted.clear();
    const r = fn();
    if (!wanted.size || i >= passes) {
      wanted.clear();
      return r;
    }
    const list = [...wanted.values()];
    const looks = await Promise.all(list.map((f) => Promise.resolve(load(f)).catch(() => ({ exists: false, text: null }))));
    list.forEach((f, j) => knowFile(f, looks[j]));
  }
}
