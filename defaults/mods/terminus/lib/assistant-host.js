// Terminus (S2): o que as funções do assistente master trazidas do Electron (lib/assistant-main.js, cópias literais do
// src/main/main.mjs: diagnoseSession, checkConflicts, noteCard, cardAsk, assistOnPending, checkLoops, assistantTick e
// stuckOf) leem do resto do main.mjs dele — o estado do processo principal, os transcripts já lidos, o log, o git —,
// sobre o que a parte `maestro-auto` (units/maestro-auto-core.js) dá. Este arquivo é nosso (não é cópia): o
// lib/assistant-main.js o importa, e os nomes daqui valem dentro dele no lugar dos do main.mjs.
//
// Os que mudam com o tempo (o `assistant`, o `snapshot`) são `let` daqui, trocados pelo `setHost`: o import é vivo, a
// cópia vê o valor novo. Os Maps (`transcripts`, `feedChanges`, `subagentMoves`) são os mesmos objetos sempre: a parte
// os enche, a cópia lê e apaga, como no Electron.
//
//   assistant      o `createAssistant` do Electron, visto pelas funções: { config, call(o), dueReminders(now) }. A
//                  parte o liga ao svc.maestro (G7), que já tem a fila de uma chamada por vez, os tetos (`canRun`) e a
//                  medição. null fora do dono: as funções copiadas começam todas por `if (!assistant…) return`, então
//                  no espelho e no parado nada roda (decisões D1 e D7). `dueReminders` devolve []: os lembretes são da
//                  parte `maestro` (units/maestro-core.js), com a mesma regra.
//   snapshot       o retrato da vez (svc.snap); null fora do dono.
//   win            a janela: `win.webContents.send('znotch:events', eventos)` vira o aviso do app (a parte).
//   rebuild()      um retrato novo já (svc.tickNow): o cartão mostra "o Maestro está lendo…" e a nota.
//   transcriptFor(id) → caminho | null, e `transcripts` (caminho → { size, mtimeMs, entries, readAt }): síncronos,
//                  como no Electron. O app só lê de forma assíncrona: a parte lê antes, numa tarefa, e põe aqui.
//   feedChanges    sessionId → { at }: quando o custo ou o contexto da statusline mudou (o stampFeeds do motor).
//   subagentMoves, subagentMove(id, file, now)   o último movimento dos subagentes (o `stuckOf`): a mesma memória de
//                  60 s do Electron; o `fs.promises.readdir/stat` dele vira a leitura da parte (`subagents(dir)`).
//   runCmd(cmd, args, { timeout }) → { code, stdout, stderr }   o `exec` do app (o `git diff` do Revisor).
//   log(linha), path (só o `basename`), Notification ({ isSupported: () => false }: o aviso do sistema com a janela
//   escondida é do notch, decisão D8) e NOTE_ICON.
//
// Nada aqui lê nem grava arquivo, nem chama o app: só repassa ao que a parte ligou.

/** O que a parte liga (setHost). */
const hooks = {
  events: null,
  rebuild: null,
  log: null,
  runCmd: null,
  transcriptFor: null,
  subagents: null,
  now: null,
};

/** O `createAssistant` (ou null: fora do dono, nada roda). */
export let assistant = null;
/** O retrato da vez (ou null). */
export let snapshot = null;

/** Os transcripts já lidos pela parte: caminho → { size, mtimeMs, entries, readAt }. */
export const transcripts = new Map();
/** sessionId → { at }: a última mudança do custo ou do contexto que a statusline disse. */
export const feedChanges = new Map();
/** sessionId → { at, mtime }: o último movimento dos subagentes (a memória do `subagentMove`). */
export const subagentMoves = new Map();

/** A janela do Electron: só o canal dos avisos (`znotch:events`) existe aqui. */
export const win = {
  webContents: {
    send(channel, events) {
      if (channel === 'znotch:events' && typeof hooks.events === 'function') hooks.events(Array.isArray(events) ? events : []);
    },
  },
};

/** O aviso do sistema: com a janela escondida, ele é do notch (D8); aqui nunca. */
export const Notification = { isSupported: () => false };
export const NOTE_ICON = {};

/** O `path` do Node, só no que as funções usam: o nome do arquivo, com \ ou /. */
export const path = {
  basename: (p) => String(p ?? '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '',
};

export function rebuild() {
  if (typeof hooks.rebuild === 'function') hooks.rebuild();
}

export function log(line) {
  if (typeof hooks.log === 'function') hooks.log(line);
}

/** O `runCmd` do doctor.mjs do Electron: { code, stdout, stderr }, nunca lança. */
export async function runCmd(cmd, args, o = {}) {
  if (typeof hooks.runCmd !== 'function') return { code: -1, stdout: '', stderr: 'sem o exec' };
  try {
    const r = await hooks.runCmd(cmd, args, o);
    return { code: Number(r?.code ?? 0), stdout: String(r?.stdout ?? ''), stderr: String(r?.stderr ?? '') };
  } catch (e) {
    return { code: -1, stdout: '', stderr: String(e?.message ?? e) };
  }
}

/** O transcript da sessão, do que a parte já achou (síncrono, como no Electron). */
export function transcriptFor(sessionId) {
  if (typeof hooks.transcriptFor !== 'function') return null;
  try {
    return hooks.transcriptFor(sessionId) ?? null;
  } catch {
    return null;
  }
}

const nowMs = () => (typeof hooks.now === 'function' ? hooks.now() : Date.now());

/**
 * O `subagentMove` do main.mjs do Electron, com a leitura da pasta pela parte: a hora do último movimento dos
 * subagentes da sessão, relida no máximo a cada 60 s, em segundo plano (a resposta é a da leitura de antes).
 */
export function subagentMove(id, file, now) {
  const c = subagentMoves.get(id);
  if (!c || now - c.at > 60_000) {
    subagentMoves.set(id, { at: now, mtime: c?.mtime ?? null });
    const base = String(file).replace(/\.jsonl$/i, '');
    const dir = `${base}${base.includes('\\') && !base.includes('/') ? '\\' : '/'}subagents`;
    if (typeof hooks.subagents === 'function') {
      Promise.resolve()
        .then(() => hooks.subagents(dir))
        .then((m) => subagentMoves.set(id, { at: nowMs(), mtime: Number.isFinite(m) ? m : null }))
        .catch(() => {});
    }
  }
  return subagentMoves.get(id)?.mtime ?? null;
}

/**
 * A parte liga o que as funções leem. Só as chaves dadas mudam: `assistant` e `snapshot` (os valores da vez) e os
 * ganchos (`events`, `rebuild`, `log`, `runCmd`, `transcriptFor`, `subagents`, `now`).
 */
export function setHost(h = {}) {
  if ('assistant' in h) assistant = h.assistant ?? null;
  if ('snapshot' in h) snapshot = h.snapshot ?? null;
  for (const k of Object.keys(hooks)) if (k in h) hooks[k] = typeof h[k] === 'function' ? h[k] : null;
}

/** Esquece o que foi lido (o modo mudou, ou um teste começa do zero). */
export function resetHost() {
  assistant = null;
  snapshot = null;
  transcripts.clear();
  feedChanges.clear();
  subagentMoves.clear();
  for (const k of Object.keys(hooks)) hooks[k] = null;
}
