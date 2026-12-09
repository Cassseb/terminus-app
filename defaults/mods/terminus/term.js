// Terminus: o terminal de cada sessão, dentro do Terminus. Uma sessão do Claude Code que roda numa
// aba é um terminal do núcleo: é o de pid (ou de programa da frente) igual ao do registro dela
// (~/.claude/sessions). A tela vem da própria aba (terminalRows) ou do núcleo (tm read); as teclas
// vão pelo núcleo (tm keys), que as codifica no modo de teclado do programa. O QUE digitar e as
// travas (o rascunho, a conferência pela tela) são as do Terminus em Electron (lib/answer.js,
// lib/actions.js), que recebem estas funções como o `io` delas.
//
// `host` vem de fora (io.js no app, um de mentira nos testes):
//   terminals(): os terminais do núcleo, como `tm ls --json` (address, pid, foreground, rows...);
//   rows(address, height): as últimas linhas da tela pela aba, ou null sem a aba à vista;
//   tm(args): roda o núcleo (`tm …`) e devolve { code, stdout, stderr }.

// Os nomes de tecla do Electron que o núcleo escreve de outro jeito.
const KEY = { 'ctrl-s': 'ctrl+s', shifttab: 'shift+tab', 'shift-tab': 'shift+tab' };
export const keyName = (k) => KEY[k] ?? k;

/**
 * Um texto, tecla a tecla: o núcleo digita um caractere sozinho como ele é (ç, ?, A, —). A
 * maiúscula vai como ela mesma, não como Shift+letra: no teclado kitty, Shift+letra vira uma
 * sequência de escape.
 */
export function textKeys(text) {
  const out = [];
  for (const c of String(text ?? '')) {
    if (c === ' ') out.push('space');
    else if (c === '\r' || c === '\n' || c === '\t') continue; // as respostas já chegam numa linha
    else out.push(c);
  }
  return out;
}

/**
 * Os passos do Electron ({ text } | { key } | { wait }, cada um com a espera dele depois) em
 * chamadas ao núcleo: as teclas seguidas vão juntas, e cada espera separa.
 * @returns {Array<{ keys: string[] } | { wait: number }>}
 */
export function plan(steps) {
  const out = [];
  let keys = [];
  const flush = () => {
    if (keys.length) out.push({ keys });
    keys = [];
  };
  for (const st of steps ?? []) {
    const typed = typeof st.text === 'string' || Boolean(st.key);
    if (typeof st.text === 'string') keys.push(...textKeys(st.text));
    else if (st.key) keys.push(keyName(st.key));
    if (!typed || st.wait) {
      flush();
      out.push({ wait: typed ? st.wait : st.wait ?? 120 });
    }
  }
  flush();
  return out;
}

const norm = (p) => String(p ?? '').replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
const local = (t) => t && t.state !== 'finished' && typeof t.address === 'string' && !t.address.includes('/');
const isClaude = (t) => t.program?.key === 'claude' || /^claude/.test(String(t.report?.app ?? t.app ?? ''));

/** Quantas teclas por chamada (a linha de comando do Windows tem teto). */
const CHUNK = 300;

export function createTerm(host) {
  const list = () => {
    try {
      return (host.terminals() ?? []).filter(local);
    } catch {
      return [];
    }
  };

  /**
   * A aba da sessão: o terminal com o pid dela (aberta direto) ou com ela na frente (aberta
   * num shell). Na falta, o único terminal do Claude Code na pasta dela.
   * @param {{ pid?: number, cwd?: string }} session
   */
  function terminalOf(session) {
    const all = list();
    const pid = session?.pid;
    if (Number.isInteger(pid)) {
      const t = all.find((x) => x.pid === pid || x.foreground?.pid === pid);
      if (t) return t.address;
    }
    if (!session?.cwd) return null;
    const here = all.filter((x) => isClaude(x) && norm(x.foreground?.cwd ?? x.last_cwd ?? x.cwd) === norm(session.cwd));
    return here.length === 1 ? here[0].address : null;
  }

  /** As linhas da tela agora (a última fileira por baixo), ou null quando não dá para ler. */
  async function screen(address) {
    const t = list().find((x) => x.address === address);
    if (!t) return null;
    try {
      const fromView = t.rows ? host.rows?.(address, t.rows) : null;
      if (Array.isArray(fromView)) return fromView;
    } catch {}
    const r = await Promise.resolve()
      .then(() => host.tm(['read', address, '--json']))
      .catch(() => null);
    if (!r || r.code !== 0) return null;
    try {
      return String(JSON.parse(r.stdout).text ?? '')
        .split('\n')
        .map((l) => l.replace(/\s+$/, ''));
    } catch {
      return null;
    }
  }

  /** Digita os passos; o núcleo recusa a chamada inteira (nada digitado) se uma tecla não existe. */
  async function type(address, steps, sleep) {
    for (const part of plan(steps)) {
      if ('wait' in part) {
        await sleep(part.wait);
        continue;
      }
      for (let i = 0; i < part.keys.length; i += CHUNK) {
        const r = await Promise.resolve()
          .then(() => host.tm(['keys', address, '--', ...part.keys.slice(i, i + CHUNK)]))
          .catch((e) => ({ code: -1, stdout: '', stderr: String(e?.message ?? e) }));
        if (r.code !== 0) {
          const why = String(r.stderr || r.stdout || '').trim().split('\n')[0];
          return { error: `não consegui digitar no terminal${why ? `: ${why}` : ''}` };
        }
      }
    }
    return { ok: true };
  }

  return { terminalOf, screen, type };
}
