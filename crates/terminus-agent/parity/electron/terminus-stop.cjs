#!/usr/bin/env node
// O gancho do fim da resposta (Stop) do Terminus (06/10, o dono: "alguns
// terminais com o tempo param de seguir o padrão do Terminus, não mandam as
// perguntas ou mandam fora do padrão; faça que isso seja persistente").
//
// O Claude Code roda este script toda vez que uma sessão termina uma resposta
// e manda pelo stdin o caminho da conversa. Ele lê o fim da última resposta e
// confere o padrão: a marca do fim na última linha, e, quando ela pede algo, o
// bloco **Perguntas para você:** com as perguntas numeradas. Fora do padrão,
// devolve {"decision":"block"} com o que corrigir: a sessão escreve só o fim de
// novo antes de devolver a vez. Uma segunda vez seguida nunca é cobrada
// (stop_hook_active), e qualquer falha deixa a resposta passar como veio.
// As sessões de script (claude -p e o SDK: CLAUDE_CODE_ENTRYPOINT=sdk-*) não
// são cobradas: lá a reescrita trocaria o "result" inteiro só pelo fim.
// O doutor do Terminus copia este arquivo para <dados>/hooks e o regrava.
'use strict';
const fs = require('fs');
const path = require('path');

const MARK = /(?:\[ \]\(terminus:(responder|pronto)\)|\[\/\/\]:[ \t]*#[ \t]*\(terminus:(responder|pronto)\)|<!--[ \t]*terminus:(responder|pronto)[ \t]*-->)[ \t]*$/;
const HEADING = /\*\*Perguntas para voc[êe]:?\*\*:?/i;

/** O texto da última resposta do Claude no fim da conversa (só a mensagem final, sem as ferramentas). */
function lastTurnText(entries) {
  let id;
  const texts = [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const o = entries[i];
    if (!o || o.isSidechain) continue;
    if (o.type === 'user') {
      // um pedido de verdade (não o resultado de uma ferramenta) fecha a busca
      const c = o.message?.content;
      const isTool = Array.isArray(c) && c.some((b) => b?.type === 'tool_result');
      if (!isTool) break;
      continue;
    }
    if (o.type !== 'assistant' || o.isApiErrorMessage) continue;
    const msgId = o.message?.id ?? null;
    if (id !== undefined && msgId !== id && texts.length) break;
    id = msgId;
    const blocks = Array.isArray(o.message?.content) ? o.message.content : [];
    for (const b of blocks.slice().reverse()) if (b?.type === 'text' && b.text?.trim()) texts.unshift(b.text);
  }
  return texts.join('\n\n');
}

/** Fora de bloco de código: as linhas que contam. */
function proseLines(text) {
  const out = [];
  let fence = false;
  for (const l of String(text).split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(l)) {
      fence = !fence;
      continue;
    }
    if (!fence) out.push(l);
  }
  return out;
}

/**
 * O fim da resposta segue o padrão do Terminus? null quando sim; senão, o problema.
 * @param {string} text
 * @returns {string | null}
 */
function checkEnding(text) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  // o que o Claude Code escreve quando um aviso automático (o fim de uma tarefa em segundo plano) não pede resposta
  if (/^No response requested\.?$/i.test(t)) return null;
  const lines = proseLines(t).map((l) => l.replace(/\s+$/, ''));
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const last = lines[lines.length - 1] ?? '';
  const m = MARK.exec(last.trim());
  if (!m || last.trim().replace(MARK, '').trim()) return 'a última linha não é a marca do fim do Terminus';
  const kind = m[1] || m[2] || m[3];
  const body = lines.slice(0, -1);
  if (kind === 'responder') {
    const at = body.findIndex((l) => HEADING.test(l));
    if (at < 0) return 'a marca diz que a resposta pede algo, mas falta o bloco **Perguntas para você:**';
    const items = body.slice(at + 1).filter((l) => /^\s*\d+[.)]\s+\S/.test(l));
    if (!items.length) return 'o bloco **Perguntas para você:** está sem os itens numerados';
    if (!items.some((l) => /\?/.test(l))) return 'os itens do bloco **Perguntas para você:** não são perguntas (terminam em ?)';
    return null;
  }
  // "pronto": a resposta não pode terminar com uma pergunta ao usuário fora do bloco
  if (body.some((l) => HEADING.test(l))) return 'há o bloco **Perguntas para você:**, mas a marca diz que não se pede nada (use [ ](terminus:responder))';
  const tail = body.filter((l) => l.trim()).slice(-1)[0] ?? '';
  if (/\?\s*\**\s*$/.test(tail) && !/^\s*[>|]/.test(tail)) return 'a resposta termina com uma pergunta, mas fora do bloco **Perguntas para você:** e com a marca de pronto';
  return null;
}

/** O tipo da marca na última linha: 'responder', 'pronto' ou null. */
function endingKind(text) {
  const lines = proseLines(String(text ?? '').trim()).map((l) => l.trim()).filter(Boolean);
  const m = MARK.exec(lines[lines.length - 1] ?? '');
  return m ? m[1] || m[2] || m[3] : null;
}

/** O último pedido de verdade na conversa (não o resultado de uma ferramenta): o texto dele. */
function lastPrompt(entries) {
  for (let i = entries.length - 1; i >= 0; i--) {
    const o = entries[i];
    if (!o || o.isSidechain || o.type !== 'user') continue;
    const c = o.message?.content;
    if (Array.isArray(c) && c.some((b) => b?.type === 'tool_result')) continue;
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) return c.filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
    return '';
  }
  return '';
}

// o que chega de outra sessão, do comando geral, do Maestro ou dos avisos do Terminus — não do dono
const FROM_PEER = /^\s*(\[Terminus[\s·\]]|<cross-session-message|\[Terminus · )/;

/**
 * O membro de um grupo com o líder aberto não pergunta ao dono (19/10, o dono:
 * "apenas ele perguntar, as decisões virem só dele"): a pergunta vai ao líder.
 * A exceção é o dono falar direto com o membro — aí ele responde ao dono.
 * @returns {string | null} o problema, ou null
 */
function memberProblem(text, role, prompt) {
  if (!role || role.role !== 'member' || !role.leader || !role.leaderOnline) return null;
  if (endingKind(text) !== 'responder') return null;
  if (!FROM_PEER.test(String(prompt ?? ''))) return null;
  return `[Terminus] Você é membro do grupo “${role.group}”: quem pergunta ao dono é o líder, @${role.leader}. Mande essa pergunta (ou o pedido de decisão) ao líder pela terminus_send, com o contexto que ele precisa para decidir, e termine agora com uma última linha só com [ ](terminus:pronto) — sem repetir o resto e sem comentar este aviso.`;
}

function readRoleOf(sessionId) {
  // copiado pelo doutor como terminus-hook-role.cjs; no código, terminus-role.cjs
  for (const name of ['./terminus-hook-role.cjs', './terminus-role.cjs']) {
    try {
      return require(name).readRole(sessionId);
    } catch {}
  }
  return null;
}

const FIX = [
  'Escreva agora só o fim da resposta, sem repetir o resto e sem comentar este aviso:',
  '- se você pede algo ao usuário: o bloco **Perguntas para você:** com um item numerado por pergunta (a pergunta primeiro, terminando em ?; a que tem opções diz logo depois do ? "(escolha uma)" ou "(pode marcar várias)", e as opções vêm como subitens "- a)", "- b)"), e na última linha [ ](terminus:responder);',
  '- se não pede nada: só a última linha [ ](terminus:pronto).',
].join('\n');

function dataDir() {
  const one = process.env.TERMINUS_DATA_DIR || process.env.ZNOTCH_DATA_DIR;
  if (one) return one;
  const os = require('os');
  const base = process.platform === 'win32' ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local') : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support') : process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  return path.join(base, process.platform === 'linux' ? 'terminus' : 'Terminus');
}

/** Uma linha no registro das correções (para saber quanto o gancho cobra). */
function note(line) {
  try {
    const f = path.join(dataDir(), 'hooks', 'stop.log');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    try {
      if (fs.statSync(f).size > 200 * 1024) fs.writeFileSync(f, '');
    } catch {}
    fs.appendFileSync(f, `${new Date().toISOString()} ${line}\n`);
  } catch {}
}

function readTail(file, bytes = 384 * 1024) {
  const st = fs.statSync(file);
  const len = Math.min(st.size, bytes);
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len);
    const lines = buf.toString('utf8').split('\n');
    if (len < st.size) lines.shift();
    return lines.map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    }).filter(Boolean);
  } finally {
    fs.closeSync(fd);
  }
}

function main() {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => (input += d));
  process.stdin.on('end', () => {
    try {
      const h = JSON.parse(input || '{}');
      // a correção já foi pedida uma vez: deixa passar (nada de laço)
      if (h.stop_hook_active) return;
      // claude -p e o SDK: quem lê é um programa, não o notch (provado em 06/10: o -p chega como sdk-cli)
      if (/^sdk/i.test(process.env.CLAUDE_CODE_ENTRYPOINT || '')) return;
      let entries = null;
      const tail = () => (entries ??= h.transcript_path ? readTail(h.transcript_path) : []);
      const text = typeof h.last_assistant_message === 'string' && h.last_assistant_message.trim() ? h.last_assistant_message : lastTurnText(tail());
      const problem = checkEnding(text);
      if (!problem) {
        // no padrão: o membro que pergunta ao dono manda a pergunta ao líder
        const role = readRoleOf(h.session_id);
        const member = role?.role === 'member' ? memberProblem(text, role, lastPrompt(tail())) : null;
        if (member) {
          note(`${String(h.session_id || '-').slice(0, 8)} membro perguntou ao dono (grupo ${role.group})`);
          process.stdout.write(JSON.stringify({ decision: 'block', reason: member }));
        }
        return;
      }
      note(`${String(h.session_id || '-').slice(0, 8)} ${problem}`);
      process.stdout.write(JSON.stringify({ decision: 'block', reason: `[Terminus] O fim da sua resposta saiu fora do padrão do Terminus (${problem}), e o notch não consegue mostrar ao usuário o que você pede. ${FIX}` }));
    } catch {}
  });
}

module.exports = { checkEnding, lastTurnText, proseLines, endingKind, lastPrompt, memberProblem };
if (require.main === module) main();
