#!/usr/bin/env node
// O papel da sessão no grupo (19/10, o dono: "todos os agentes filhos devem
// seguir o líder e saber o que tem que ser feito e como ser feito").
//
// O Claude Code roda este script no começo de toda sessão (SessionStart, com
// "start") e a cada mensagem (UserPromptSubmit, com "prompt"), e manda pelo
// stdin o session_id. O Terminus grava o papel de cada sessão que está num
// grupo em <dados>/papeis/<session_id>.json (src/shared/roles.mjs): no começo,
// sai o texto inteiro (o papel, o líder, os membros, as regras); a cada
// mensagem, uma linha só. Fora de grupo, ou em qualquer falha, nada sai.
// O doutor do Terminus copia este arquivo para <dados>/hooks e o regrava.
'use strict';
const fs = require('fs');
const path = require('path');

function dataDir() {
  const one = process.env.TERMINUS_DATA_DIR || process.env.ZNOTCH_DATA_DIR;
  if (one) return one;
  const os = require('os');
  const base = process.platform === 'win32' ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local') : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support') : process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  return path.join(base, process.platform === 'linux' ? 'terminus' : 'Terminus');
}

/** O arquivo do papel de uma sessão (o nome só com letras, números e hífen). */
function roleFilePath(sessionId, dir = dataDir()) {
  const id = String(sessionId || '').replace(/[^\w-]/g, '');
  return id ? path.join(dir, 'papeis', `${id}.json`) : null;
}

/** O papel gravado pelo Terminus, ou null. */
function readRole(sessionId, dir) {
  const f = roleFilePath(sessionId, dir);
  if (!f) return null;
  try {
    const r = JSON.parse(fs.readFileSync(f, 'utf8'));
    return r && r.v === 1 ? r : null;
  } catch {
    return null;
  }
}

function main() {
  const mode = process.argv[2] === 'prompt' ? 'prompt' : 'start';
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => (input += d));
  process.stdin.on('end', () => {
    try {
      // claude -p e o SDK: quem lê é um programa
      if (/^sdk/i.test(process.env.CLAUDE_CODE_ENTRYPOINT || '')) return;
      const h = JSON.parse(input || '{}');
      const r = readRole(h.session_id);
      const text = r && (mode === 'start' ? r.card : r.line);
      if (text) process.stdout.write(`${text}\n`);
    } catch {}
  });
}

module.exports = { readRole, roleFilePath, dataDir };
if (require.main === module) main();
