// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/relay-host.mjs, c2601d8), sem mudar a lógica.
// Só as funções puras (codexPromptEmpty, resolveSender, toolText), literais: o resto do arquivo usa Node (fs, net, os, path e process: o canal, o arquivo e o endereço) e não vem para cá.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.

/**
 * A caixa do prompt do Codex está vazia? A linha "›" mais de baixo, nas últimas
 * da tela: vazia, ou só a frase de espera dele (0.159: "Ask Codex to do
 * anything", depois "Ask a follow-up question"). null: não achei a caixa.
 */
export function codexPromptEmpty(lines) {
  // as linhas em branco do fim do console (a janela é mais alta que o Codex) não contam
  const tail = (lines || []).filter((l) => String(l).trim()).slice(-12);
  for (let i = tail.length - 1; i >= 0; i--) {
    const m = /^\s*›(?:\s(.*))?$/.exec(tail[i]);
    if (!m) continue;
    const t = (m[1] ?? '').trim();
    return !t || /^(Ask Codex to do anything|Ask a follow-up question)$/.test(t);
  }
  return null;
}

/**
 * Quem pediu: o processo que abriu o servidor MCP (o pai dele), subindo uns
 * níveis até uma sessão conhecida. O CLAUDE_CODE_SESSION_ID só vale como
 * reserva: um Codex aberto de dentro de um terminal do Claude Code herda o id
 * do Claude, e o correio confundiria quem mandou (02/10, na prova ao vivo).
 */
export async function resolveSender(who, sessions, parentOf) {
  let pid = Number(who?.ppid);
  for (let i = 0; i < 5 && Number.isInteger(pid) && pid > 1; i++) {
    const s = sessions.find((x) => x.pid === pid);
    if (s) return s;
    pid = await parentOf(pid);
  }
  if (who?.claudeSession) {
    const s = sessions.find((x) => x.id === who.claudeSession && !x.agent);
    if (s) return s;
  }
  return null;
}

/** O texto que cada ferramenta devolve ao agente. */
export function toolText(op, r) {
  if (op === 'terminus_peers') {
    if (!r.peers.length) return `Você é @${r.me}. ${r.groups.length ? `No(s) grupo(s) ${r.groups.join(', ')} não há outra sessão aberta agora.` : 'Esta sessão não está em nenhum grupo do Terminus: o usuário põe as sessões num grupo pelo app.'}`;
    const lines = r.peers.map((p) => `- @${p.handle} — ${p.agent}${p.leader ? ' (líder)' : ''}, ${p.state}${p.folder ? `, pasta ${p.folder}` : ''}${p.name && p.name !== p.handle ? ` (“${p.name}”)` : ''} · ${p.linked ? `do grupo ligado ${p.group}` : `grupo ${p.group}`}`);
    return `Você é @${r.me}. Sessões que você alcança com terminus_send:\n${lines.join('\n')}`;
  }
  if (op === 'terminus_inbox') {
    if (!r.length) return 'Nenhuma mensagem nova.';
    return r.map((m) => `De @${m.from} (${m.agent}), grupo ${m.group}, ${m.at}:\n${m.text}`).join('\n\n— — —\n\n');
  }
  return String(r);
}
