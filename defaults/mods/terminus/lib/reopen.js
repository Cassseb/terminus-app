// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/reopen.mjs, c2601d8), sem mudar a lógica.
// Só os imports apontam para .js.
// Terminus: o arquivo inteiro é puro (sem Node), então vem inteiro e não só cwdFromTranscript e startupStep: os testes do Electron valem sem recorte. O mod usa as duas; reopenCommand (console, wt, osascript) fica sem uso no Herdr (decisão D6: reabrir é sempre uma aba).
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// Reabrir uma sessão fechada de um grupo (29/09: "faça uma atualização para
// instanciar as sessões fechadas dos grupos novamente"): um terminal novo, na
// pasta onde ela trabalhava, com `claude --resume <sessão>` — a mesma conversa,
// que volta ao grupo pela identidade dela. Funções puras; quem abre é main.mjs.

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A pasta da sessão: o último "cwd" das linhas do transcript. */
export function cwdFromTranscript(text) {
  let cwd = null;
  for (const line of String(text).split('\n')) {
    if (!line.includes('"cwd"')) continue;
    try {
      const e = JSON.parse(line);
      if (typeof e?.cwd === 'string' && e.cwd) cwd = e.cwd;
    } catch {}
  }
  return cwd;
}

/**
 * O que responder na tela de uma sessão que acabou de reabrir, para ela ficar
 * pronta para usar (29/09, o dono: "sempre sim, quando voltar faça pra ficar a
 * ponto de utilização"):
 *  - "N new MCP servers found in this project": todos marcados e "Enable
 *    selected". Ali o Enter marca e desmarca o item em que está (visto em
 *    29/09: desmarcou o supabase-pg); confirmar é descer até "Enable selected";
 *  - "Do you trust the files in this folder?": sim (a opção 1, já destacada);
 *  - o prompt do Claude Code à vista: pronta.
 * @param {string[]} lines a tela, uma linha por fileira
 * @returns {{ kind: 'mcp' | 'trust', keys: string[] } | { kind: 'ready' } | null}
 */
export function startupStep(lines) {
  const text = lines.join('\n');
  if (/new MCP servers? found in this project/i.test(text)) {
    const items = [];
    let cursor = 0;
    let enableAt = -1;
    for (const l of lines) {
      const m = l.match(/^\s*(❯|>)?\s*\[(✔|√|x|X| )\]\s+\S/);
      if (m) {
        if (m[1]) cursor = items.length;
        items.push(m[2] !== ' ');
      } else if (/Enable selected/i.test(l)) {
        enableAt = items.length;
        if (/❯|>/.test(l)) cursor = items.length;
      }
    }
    if (!items.length || enableAt < 0) return null;
    const keys = [];
    let pos = cursor;
    const go = (to) => {
      for (; pos < to; pos++) keys.push('down');
      for (; pos > to; pos--) keys.push('up');
    };
    items.forEach((checked, i) => {
      if (checked) return;
      go(i);
      keys.push('enter');
    });
    go(enableAt);
    keys.push('enter');
    return { kind: 'mcp', keys };
  }
  if (/Do you trust the files in this folder|trust this folder/i.test(text) && /Yes/i.test(text)) {
    // No 2.1.284 a pergunta abre com o cursor em "No, exit" (visto em 29/09):
    // o Enter direto FECHAVA a sessão. Vai até o "Yes" e confirma.
    const opts = lines.map((l, i) => ({ i, l })).filter(({ l }) => /^\s*(❯|>)?\s*(\d+\.\s*)?(Yes|No)\b/i.test(l));
    const cur = opts.findIndex(({ l }) => /^\s*(❯|>)/.test(l));
    const yes = opts.findIndex(({ l }) => /\bYes\b/i.test(l));
    if (yes < 0) return null;
    const from = cur < 0 ? 0 : cur;
    const keys = [];
    for (let k = from; k < yes; k++) keys.push('down');
    for (let k = from; k > yes; k--) keys.push('up');
    keys.push('enter');
    return { kind: 'trust', keys };
  }
  if (/shift\+tab to cycle|\? for shortcuts|bypass permissions on|auto mode on|plan mode on|accept edits on/i.test(text)) return { kind: 'ready' };
  return null;
}

/** O nome do app que cada editor dá à extensão (vscode.env.appName). */
export const EDITOR_APP = {
  'VS Code': 'Visual Studio Code',
  'VS Code Insiders': 'Visual Studio Code - Insiders',
  Cursor: 'Cursor',
  Antigravity: 'Antigravity',
  'Antigravity IDE': 'Antigravity IDE',
  Windsurf: 'Windsurf',
};

// o título da janela, sem o que o cmd ou o shell interpretariam
const safeTitle = (t) => String(t || 'Claude').replace(/["&|<>^%!\r\n]/g, '').slice(0, 60) || 'Claude';
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/**
 * O comando que abre um terminal novo retomando a sessão — ou, com `fresh`,
 * uma sessão nova do Claude na mesma pasta (29/09: "nova sessão aqui").
 * @param {'win32'|'darwin'|'linux'} platform
 * @param {{ sessionId?: string | null, cwd: string, title?: string | null, where?: string, fresh?: boolean }} o
 * @returns {{ cmd: string, args: string[], verbatim?: boolean } | null}
 */
export function reopenCommand(platform, { sessionId, cwd, title, where = 'console', fresh = false, command = null }) {
  if ((!fresh && !command && !ID_RE.test(String(sessionId))) || !cwd) return null;
  // command: um membro novo de outro agente ou com modelo e esforço (19/10, memberCommand em src/shared/personas.mjs)
  const resume = command ?? (fresh ? 'claude' : `claude --resume ${sessionId}`);
  if (platform === 'win32') {
    const dir = String(cwd).replace(/"/g, '');
    // o Windows Terminal: uma janela nova dele, na pasta, com o título
    if (where === 'wt') return { cmd: 'cmd.exe', args: [`/c start "" wt.exe -w new --title "${safeTitle(title)}" -d "${dir}" cmd.exe /k ${resume}`], verbatim: true };
    // uma janela de console nova, na pasta, com o título da sessão
    return { cmd: 'cmd.exe', args: [`/c start "${safeTitle(title)}" /d "${dir}" cmd.exe /k ${resume}`], verbatim: true };
  }
  const shell = `cd ${shq(cwd)} && ${resume}`;
  if (platform === 'darwin') {
    const as = shell.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return { cmd: 'osascript', args: ['-e', `tell application "Terminal" to do script "${as}"`, '-e', 'tell application "Terminal" to activate'] };
  }
  // Linux: o terminal padrão do sistema; ao sair do claude, o shell fica
  return { cmd: 'x-terminal-emulator', args: ['-e', 'sh', '-c', `${shell}; exec "\${SHELL:-sh}"`] };
}
