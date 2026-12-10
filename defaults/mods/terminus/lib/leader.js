// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/leader.mjs, 915b00b), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// As ferramentas do líder do grupo (19/10, o dono: "faça com que o líder possa
// atribuir as personas (líder tem que ter a persona de líder); líder também
// pode solicitar a criação de terminais com personas para ajudar ele (mas ele
// tem que ser cauteloso e, se for uma persona de uso rápido, ele tem que salvar
// o contexto e depois encerrar quando tiver finalizado, para não acumular
// terminais)").
//
// Pelo correio (src/relay/mcp-server.cjs), só para quem é líder:
//   - terminus_persona: dá ou tira a persona de um membro — na hora;
//   - terminus_open: pede ao dono um terminal novo com o agente, a persona e a
//     tarefa — vira um cartão no notch e só abre com o clique dele ("com o meu
//     clique", a autonomia que o dono escolheu para o líder);
//   - terminus_close: o líder fecha um ajudante temporário que terminou, com o
//     resumo do que ele fez — o Terminus grava a nota de contexto (com o jeito
//     de reabrir a conversa) e fecha o terminal. O clique do dono que abriu o
//     temporário já valeu para fechá-lo; os membros fixos não fecham por aqui.
// Aqui ficam as regras puras; o que abre, grava e fecha é de src/main/main.mjs.
import { AGENT_NAME } from './relay.js';
import { isPersonaId, personaById } from './personas.js';

/** A persona de quem lidera um grupo (o dono: "líder tem que ter a persona de líder"). */
export const LEADER_PERSONA = 'lider';

/** A cautela, em números: pedidos esperando o dono, ajudantes temporários abertos e o tamanho do grupo. */
export const HELPER_LIMITS = { pending: 2, helpers: 3, members: 8 };

const AGENTS = ['claude', 'codex', 'agy'];
const TOKEN = /^[\w.\-[\]]{1,60}$/;
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** O grupo em que esta sessão é a líder, ou null. Sozinha num grupo, ela também lidera. */
export function ledGroup(groups, sessionId) {
  return (groups || []).find((g) => g.members?.some((m) => m.sessionId === sessionId) && (g.leader === sessionId || g.members.length === 1)) ?? null;
}

/**
 * O pedido de um terminal novo, conferido, ou { error }.
 * @param {any} args { agente, persona, tarefa, motivo, temporario?, modelo?, esforco? }
 * @param {{ group: any, personas?: any[], pending?: number, helpers?: number }} ctx
 */
export function parseOpenRequest(args, { group, personas = [], pending = 0, helpers = 0 }) {
  const a = args && typeof args === 'object' ? args : {};
  const agent = String(a.agente ?? a.agent ?? 'claude').toLowerCase().replace('antigravity', 'agy');
  if (!AGENTS.includes(agent)) return { error: 'agente: claude, codex ou agy' };
  const personaId = String(a.persona ?? '').trim().toLowerCase();
  if (!isPersonaId(personaId)) return { error: 'diga a persona do terminal novo (o id, como frontend, testes, revisor)' };
  if (personaId === LEADER_PERSONA) return { error: 'o grupo já tem líder: o terminal novo é um membro, com outra persona' };
  const persona = personaById(personaId, personas);
  if (!persona) return { error: `não há a persona ${personaId} (as que valem estão no papel do líder)` };
  const task = String(a.tarefa ?? a.task ?? '').trim();
  if (task.length < 20) return { error: 'tarefa: o que o terminal novo vai fazer, com o escopo, os arquivos e quando está pronto' };
  if (task.length > 4000) return { error: 'tarefa: até 4000 caracteres (para mais, grave num arquivo e mande o caminho)' };
  const reason = clip(a.motivo ?? a.reason, 300);
  if (reason.length < 10) return { error: 'motivo: por que o grupo precisa de mais um terminal (o dono lê isso para decidir)' };
  const model = a.modelo ?? a.model ?? null;
  if (model != null && model !== '' && !TOKEN.test(String(model))) return { error: 'modelo: só o nome, como sonnet, gpt-6.1-sol ou flash' };
  const effort = a.esforco ?? a.effort ?? null;
  if (effort != null && effort !== '' && !/^[a-z]{2,12}$/.test(String(effort))) return { error: 'esforço: low, medium, high…' };
  if (pending >= HELPER_LIMITS.pending) return { error: `já há ${pending} pedidos esperando o dono: espere a resposta dele antes de pedir outro` };
  const temp = a.temporario ?? a.temp ?? !!persona.quick;
  if (temp && helpers >= HELPER_LIMITS.helpers) return { error: `o grupo já tem ${helpers} ajudantes temporários abertos: feche os que terminaram (terminus_close) antes de pedir outro` };
  if ((group?.members?.length ?? 0) >= HELPER_LIMITS.members) return { error: `o grupo já tem ${group.members.length} terminais: use os que estão lá` };
  return {
    request: {
      agent,
      persona: persona.id,
      personaTitle: persona.title,
      task,
      reason,
      temp: !!temp,
      model: model ? String(model) : null,
      effort: effort ? String(effort) : null,
    },
  };
}

/** A frase do pedido, para o cartão do notch. */
export function requestSummary(r) {
  const how = [AGENT_NAME[r.agent] ?? r.agent, r.model, r.effort].filter(Boolean).join(' · ');
  return `${r.temp ? 'Um ajudante temporário' : 'Um membro novo'}: ${r.personaTitle} (${how})`;
}

/** Como reabrir a conversa de um terminal fechado. */
export function resumeHint(agent, sessionId) {
  if (!sessionId) return null;
  if (agent === 'codex') return `codex resume ${sessionId}`;
  if (agent === 'agy') return null;
  return `claude --resume ${sessionId}`;
}

/**
 * A nota de contexto de um ajudante que terminou: o que ele fez, as últimas
 * mensagens dele no correio e como reabrir a conversa.
 */
export function contextNote({ group, member, persona, agent, sessionId, summary, by, at, messages = [], cwd = null }) {
  const when = new Date(at);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())} ${pad(when.getHours())}:${pad(when.getMinutes())}`;
  const resume = resumeHint(agent, sessionId);
  const lines = [
    `# ${persona ?? 'Ajudante'} — @${member} (grupo ${group})`,
    '',
    `- Fechado em ${stamp} por @${by}, o líder, ao terminar a tarefa.`,
    `- Agente: ${AGENT_NAME[agent] ?? agent}${sessionId ? ` · sessão ${sessionId}` : ''}${cwd ? ` · pasta ${cwd}` : ''}`,
    ...(resume ? [`- Para reabrir a conversa: \`${resume}\`${cwd ? ' (na pasta acima)' : ''}, ou "Reabrir" no Terminus.`] : []),
    '',
    '## O que ele fez',
    '',
    String(summary).trim(),
  ];
  if (messages.length) {
    lines.push('', '## As últimas mensagens dele no grupo', '');
    for (const m of messages) lines.push(`### Para @${m.to} (${m.at})`, '', String(m.text).trim(), '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

/** O nome do arquivo da nota: a data, a persona e o @ do ajudante. */
export function contextFileName({ at, persona, member }) {
  const d = new Date(at);
  const pad = (n) => String(n).padStart(2, '0');
  const safe = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'x';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}-${safe(persona)}-${safe(member)}.md`;
}
