// Terminus · a conta do ⋯ da sessão (pacote T2), sem desenho (roda no Node para os testes): o que cada entrada do
// menu pode agora (e por que não), a validação da mensagem e do comando, a última resposta do agente (o texto que
// vai para a área de transferência), o apelido (o que se guarda no state.json) e a sessão nova na mesma pasta.
// É o SessionTools.tsx e o `copyLast`/`setNickname`/`newSession` do main.mjs do Terminus em Electron (0.2.56).
import { entriesFromTail, lastAssistantText } from "../lib/pending.js";
import { memberArgv } from "../units/members-core.js";

/** A mensagem direta passa de tanto e o motor corta (lib/automation-engine.js). */
export const MESSAGE_MAX = 4000;
/** O apelido tem até tantas letras (o `setNickname` do Electron). */
export const NICK_MAX = 60;
/** O apelido não visto por tanto tempo sai do arquivo (o `NICK_KEEP_MS` do Electron: 60 dias). */
export const NICK_KEEP_MS = 60 * 24 * 3600e3;
/** Os comandos de um clique no ⋯ (o resto se digita). */
export const QUICK_COMMANDS = ["/compact", "/clear"];

// ── O que o menu pode ────────────────────────────────────────────────────────────────────────────
/**
 * Cada entrada do menu para a sessão: `null` (pode), uma razão (aparece apagada, com o porquê) ou `'hidden'` (não
 * se aplica a esta sessão). As razões: 'loading' (o motor ainda não carregou), 'parked' (nada roda), 'outside' (a
 * sessão roda fora das abas deste Terminus: o executor não digita nela), 'mirror' (o dono é o Terminus em
 * Electron), 'noFolder'.
 *   message   Claude Code e Codex (o motor também aceita o Antigravity, mas o executor dele ainda só tenta de novo)
 *   command   só o Claude Code (comando de barra)
 *   newHere   só o Claude Code; precisa da pasta (abre uma aba, que não passa pelo executor: vale em qualquer modo)
 *   copy      só o Claude Code; lê o histórico, vale em qualquer modo
 *   nick      todas; só o dono grava o state.json
 */
export function accessOf(s, mode) {
  const claude = !s?.agent;
  const typing = !mode ? "loading" : mode === "parked" ? "parked" : s?.where?.terminal ? null : "outside";
  return {
    message: claude || s?.agent === "codex" ? typing : "hidden",
    command: claude ? typing : "hidden",
    newHere: claude ? (s?.cwd ? null : "noFolder") : "hidden",
    copy: claude ? null : "hidden",
    nick: !mode ? "loading" : mode === "owner" ? null : mode === "parked" ? "parked" : "mirror",
  };
}

/** As entradas que aparecem (as não escondidas), na ordem do Electron: Mensagem, Comando, Nova sessão, Copiar, Apelido. */
export function menuOf(s, mode) {
  const a = accessOf(s, mode);
  return ["message", "command", "newHere", "copy", "nick"].filter((k) => a[k] !== "hidden").map((k) => ({ key: k, off: a[k] }));
}

/** "ela está esperando uma resposta sua…" / "ela está trabalhando…" (ou null): o que a mensagem ou o comando vai enfrentar. */
export function waitKind(s) {
  if (s?.pending) return "pending";
  if (s?.state === "busy") return "busy";
  return null;
}

/** A mensagem pronta para o motor: { text } ou { error } (as frases são as chaves de texts/models.js). */
export function messageOf(text) {
  const t = String(text ?? "").trim();
  if (!t) return { error: "writeMessage" };
  return { text: t.slice(0, MESSAGE_MAX) };
}

/** O comando de barra pronto para o motor: { command } ou { error }. */
export function commandOf(text) {
  const c = String(text ?? "").trim();
  if (!c.startsWith("/") || c.length < 2) return { error: "commandStarts" };
  return { command: c.slice(0, 500) };
}

// ── Copiar a última resposta ─────────────────────────────────────────────────────────────────────
/** O nome da pasta do projeto no Claude Code: o caminho com tudo que não é letra nem número virando "-". */
export const projectSlug = (cwd) => String(cwd ?? "").replace(/[^a-zA-Z0-9]/g, "-");

/**
 * O histórico (.jsonl) da sessão: pela pasta do projeto, que o Claude Code nomeia pelo caminho; se o nome não
 * bater (um caminho com letra de fora do ASCII, por exemplo), procura nas pastas de projetos, como o engine.js.
 * `io`: o de io.js ({ paths.projects, join, fileInfo, listDir }).
 */
export async function findTranscript(io, s) {
  const root = io?.paths?.projects;
  if (!root || !s?.id) return null;
  const name = `${s.id}.jsonl`;
  if (s.cwd) {
    const file = io.join(root, projectSlug(s.cwd), name);
    if (await io.fileInfo(file)) return file;
  }
  for (const slug of (await io.listDir(root)) ?? []) {
    const file = io.join(root, slug, name);
    if (await io.fileInfo(file)) return file;
  }
  return null;
}

/**
 * O texto da última resposta do agente: { ok, text, chars } ou { error } ('noTranscript' | 'noReply'). Lê o fim do
 * histórico (1 MB; se a última resposta não coube, 8 MB) e pega todos os blocos de texto da última mensagem que
 * tem texto (o `lastAssistantText` do Electron, sem a marca do Terminus).
 */
export async function lastReply(io, s) {
  const file = await findTranscript(io, s);
  if (!file) return { error: "noTranscript" };
  const info = await io.fileInfo(file);
  for (const bytes of [1 << 20, 8 << 20]) {
    const tail = await io.readTail(file, bytes);
    if (tail == null) break;
    const text = lastAssistantText(entriesFromTail(tail));
    if (text) return { ok: true, text, chars: text.length };
    if (!info || info.size <= bytes) break;
  }
  return { error: "noReply" };
}

// ── O apelido ────────────────────────────────────────────────────────────────────────────────────
/** O que se escreve vira o apelido: espaços juntos, sem as pontas, até 60 letras. */
export const cleanNick = (text) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, NICK_MAX);

/** O apelido de uma sessão num state.json (o do Electron guarda { name, at }; aceita também o texto solto). */
export function nickOf(state, sessionId) {
  const n = state?.nicknames?.[sessionId];
  if (typeof n === "string") return n || null;
  return typeof n?.name === "string" && n.name ? n.name : null;
}

/**
 * O state.json com o apelido posto (ou tirado, se vazio) — no formato do Electron (`nicknames[id] = { name, at }`),
 * e os de mais de 60 dias saem, como no `setNickname` dele. Nada mais do arquivo muda. `changed`: false se já estava assim.
 */
export function withNickname(state, sessionId, nick, now) {
  const base = state && typeof state === "object" && !Array.isArray(state) ? state : {};
  const cur = base.nicknames && typeof base.nicknames === "object" && !Array.isArray(base.nicknames) ? base.nicknames : {};
  if ((nickOf(base, sessionId) ?? "") === (nick ?? "")) return { value: base, changed: false };
  const next = { ...cur };
  if (nick) next[sessionId] = { name: nick, at: now };
  else delete next[sessionId];
  for (const [k, v] of Object.entries(next)) if (v && typeof v === "object" && now - (v.at ?? 0) > NICK_KEEP_MS) delete next[k];
  return { value: { ...base, nicknames: next }, changed: true };
}

/**
 * Guarda o apelido no state.json (o `file` é um `createJsonFile` de jsonfile.js sobre ele: lê o que há, grava
 * com a versão boa no .bak, e recusa se o arquivo mudou por fora). { ok } | { error }.
 * O que o usuário digitar igual ao nome da sessão (`baseName`) tira o apelido.
 */
export async function saveNickname(file, s, text, now = Date.now()) {
  let nick = cleanNick(text);
  if (nick && nick === (s.baseName ?? "")) nick = "";
  const r = await file.load();
  if (!r.ok) return { error: r.error ?? "noState" };
  const { value, changed } = withNickname(r.value, s.id, nick, now);
  if (!changed) return { ok: true, nick, unchanged: true };
  const w = await file.save(value);
  return w?.error ? { error: w.error } : { ok: true, nick };
}

// ── Sessão nova aqui ─────────────────────────────────────────────────────────────────────────────
/**
 * O que o app recebe para abrir outro Claude na pasta da sessão e no espaço dela: { folder, argv, name, space? }
 * ou { error }. `agents`: o `knownAgents()` (o `run` do programs.json no lugar do nome do programa); `spaceOf`: o
 * espaço (`herdr.space`) do terminal da sessão, ou null (a aba nasce no que está à vista).
 */
export function newSessionOf(s, { agents = null, spaceOf = null } = {}) {
  if (!s?.cwd) return { error: "noFolder" };
  const argv = memberArgv("claude", "claude", agents);
  if (!argv?.length) return { error: "noAgent" };
  const space = spaceOf ? spaceOf(s) : null;
  return { folder: s.cwd, argv, name: s.dirName || s.name || "claude", ...(space ? { space } : {}) };
}
