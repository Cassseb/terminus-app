// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/updates.mjs, c2601d8), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// "Atualizações" (05/10, o dono: "o assistente fica lendo o grupo, dizendo
// qual o objetivo atual — seja em conjunto ou individual de cada terminal —,
// qual o status, o que está acontecendo e tudo mais… um modelo que funcione
// bem em modelos baratos, como o Haiku ou um Sonnet com esforço baixo").
//
// O que deixa barato e firme num modelo pequeno:
// - o Terminus resume cada sessão ANTES, sem modelo (o último pedido, a última
//   fala, as últimas ferramentas, o que está aberto) — o modelo não lê arquivo
//   nenhum (`--tools ""`) e cada chamada vai avulsa, sem a conversa de antes;
// - a resposta é um JSON pequeno, de campos fixos e curtos, com um exemplo;
// - só roda quando algo mudou no grupo (a assinatura), e no máximo a cada N min.
// Aqui, as contas puras: o resumo de cada sessão, o pedido, a leitura da
// resposta e a assinatura.

const cut = (t, n) => {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};
const blocks = (o) => {
  const c = o?.message?.content;
  return typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : [];
};
// o que não é pedido do usuário: lembretes do sistema, avisos do Terminus, resultados de ferramenta
const NOISE = /^\s*(<(system-reminder|local-command|command-name|task-notification|cross-session-message)|\[Terminus\]|\(mensagem automática do Terminus)/;
const MARK = /\n*\s*(\[ \]\(terminus:(responder|pronto)\)|\[\/\/\]: # \(terminus:(responder|pronto)\))\s*$/;

/** O nome curto de uma chamada de ferramenta: "Edit doctor.mjs", "Bash npm test". */
function toolLabel(b) {
  const i = b.input ?? {};
  const file = i.file_path || i.path || i.notebook_path;
  if (file) return `${b.name} ${String(file).split(/[\\/]/).pop()}`;
  if (i.command) return `${b.name} ${cut(i.command, 60)}`;
  if (i.pattern) return `${b.name} ${cut(i.pattern, 40)}`;
  if (i.description) return `${b.name} ${cut(i.description, 50)}`;
  return b.name;
}

/**
 * O resumo de uma sessão do Claude Code pelo transcript (o fim dele): o
 * último pedido do usuário, a última fala do Claude e as últimas ferramentas.
 * @param {any[]} entries
 */
export function sessionDigest(entries) {
  let ask = null;
  let said = null;
  const tools = [];
  for (let i = (entries ?? []).length - 1; i >= 0 && (!ask || !said || tools.length < 8); i--) {
    const o = entries[i];
    if (!o || o.isSidechain || o.isMeta) continue;
    if (o.type === 'assistant' && !o.isApiErrorMessage) {
      for (const b of blocks(o).slice().reverse()) {
        if (b.type === 'tool_use' && tools.length < 8) tools.unshift(toolLabel(b));
        if (b.type === 'text' && b.text?.trim() && !said) said = cut(b.text.replace(MARK, ''), 600);
      }
    } else if (o.type === 'user' && !ask) {
      const text = blocks(o)
        .filter((b) => b.type === 'text' && b.text)
        .map((b) => b.text)
        .join(' ');
      if (text.trim() && !NOISE.test(text)) ask = cut(text, 400);
    }
  }
  return { ask, said, tools };
}

const STATE = { busy: 'trabalhando', waiting: 'esperando o usuário', idle: 'parada' };

/**
 * O pedido ao modelo: o grupo e cada sessão já resumidos, e o formato da resposta.
 * @param {{ name: string, members: Array<{ name: string, leader: boolean, agent?: string | null, state: string | null, since?: number | null, ask?: string | null, said?: string | null, tools?: string[], pending?: string | null, branch?: string | null }>, now: number }} g
 */
export function updatesPrompt({ name, members, now }) {
  const lines = [`Grupo "${name}" do Terminus. Agora: ${new Date(now).toLocaleString('pt-BR')}.`, ''];
  members.forEach((m, i) => {
    const mins = m.since ? Math.max(1, Math.round((now - m.since) / 60_000)) : null;
    const bg = m.state === 'idle' && m.shells != null ? ` com ${m.shells > 0 ? `${m.shells} shells` : 'shells'} rodando em segundo plano` : '';
    lines.push(`Sessão ${i + 1}: "${m.name}"${m.leader ? ' (líder)' : ''} · ${m.agent ?? 'claude'} · ${m.state ? STATE[m.state] ?? m.state : 'fechada'}${bg}${mins ? ` há ${mins} min` : ''}${m.branch ? ` · ramo ${m.branch}` : ''}`);
    if (m.ask) lines.push(`  último pedido do usuário: ${m.ask}`);
    if (m.tools?.length) lines.push(`  últimas ferramentas: ${m.tools.join(' · ')}`);
    if (m.said) lines.push(`  última fala: ${m.said}`);
    if (m.pending) lines.push(`  aberto para o usuário: ${m.pending}`);
  });
  lines.push(
    '',
    'Escreva a atualização do grupo para o usuário, em português do Brasil, só com o que está acima (não invente). Responda SÓ com um JSON, sem texto fora dele, neste formato:',
    '{"objetivo":"o objetivo do grupo agora, em uma frase","status":"no rumo | atenção | parado","resumo":"o que está acontecendo, em até 2 frases","sessoes":[{"n":1,"objetivo":"o que esta sessão busca agora","agora":"o que ela está fazendo","proximo":"o próximo passo","bloqueio":"o que trava (ou vazio)"}]}',
    'Regras: uma entrada em "sessoes" para cada sessão, pelo número; no texto, chame as sessões pelo nome (nunca "Sessão 1"); cada campo com até 15 palavras; "status" "atenção" quando alguma sessão espera o usuário ou tem bloqueio; "parado" quando nenhuma trabalha nem espera.',
  );
  return lines.join('\n');
}

const STATUS = ['no rumo', 'atenção', 'parado'];

/**
 * A resposta do modelo, conferida: o objetivo, o status e uma linha por sessão.
 * @param {string} text
 * @param {Array<{ sessionId: string }>} members na ordem do pedido
 * @returns {{ objective: string, status: string, summary: string, sessions: Record<string, { objective: string, now: string, next: string, blocker: string }> } | null}
 */
export function parseUpdate(text, members) {
  const s = String(text ?? '');
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  const raw = fenced ? fenced[1] : s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1);
  let o;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!o || typeof o !== 'object') return null;
  const str = (v, n = 200) => cut(typeof v === 'string' ? v : '', n);
  const sessions = {};
  for (const x of Array.isArray(o.sessoes) ? o.sessoes : []) {
    const m = members[Number(x?.n) - 1];
    if (!m) continue;
    sessions[m.sessionId] = { objective: str(x.objetivo), now: str(x.agora), next: str(x.proximo), blocker: str(x.bloqueio) };
  }
  const status = STATUS.includes(String(o.status).toLowerCase()) ? String(o.status).toLowerCase() : 'no rumo';
  if (!str(o.objetivo) && !Object.keys(sessions).length) return null;
  return { objective: str(o.objetivo, 240), status, summary: str(o.resumo, 400), sessions };
}

/** A assinatura do grupo: muda quando alguma sessão muda de estado, de conversa ou de pergunta. */
export function groupSignature(members) {
  return members.map((m) => [m.sessionId, m.state ?? '-', m.stamp ?? '', m.pendingKey ?? ''].join(':')).join('|');
}
