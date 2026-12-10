// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/roles.mjs, 915b00b), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// O papel de cada sessão num grupo do Terminus (19/10, o dono: "quero uma
// arquitetura que tenha um líder geral da máquina… e o líder será o responsável
// direto e orquestrador dos seus agentes… apenas ele perguntar, as decisões
// virem só dele… todos os agentes filhos devem seguir o líder").
//
// A hierarquia: o dono → o Maestro (o líder da máquina, o assistente do
// Terminus) → o líder de cada grupo → os membros. Até a 0.2.51 o papel ia uma
// vez só, digitado no anúncio do grupo, e se perdia com o tempo. Agora ele sai
// daqui e vai:
//   - no começo de toda sessão do Claude Code (o gancho de SessionStart lê o
//     arquivo do papel pelo session_id), também depois do /clear e de compactar;
//   - numa linha a cada mensagem (o gancho de UserPromptSubmit);
//   - para o gancho do fim da resposta, que cobra do membro que pergunta ao dono;
//   - no anúncio digitado (o Codex e o Antigravity não têm os ganchos por sessão).
import { AGENT_NAME } from './relay.js';
import { memberPersonas, personaById, personaCard } from './personas.js';
import { HELPER_LIMITS, LEADER_PERSONA } from './leader.js';

// as mesmas de automation.mjs (que importa daqui: sem ciclo)
const mention = (peer) => {
  const p = String(peer || '').replace(/"/g, '');
  return /^[\p{L}\p{N}_-]+$/u.test(p) ? `@${p}` : `@"${p}"`;
};
const memberAddress = (m) => m.peer ?? m.handle ?? null;

/** O nome do líder da máquina, num lugar só (o dono escolheu em 19/10). */
export const MAESTRO = 'Maestro';
/** A skill que ensina a orquestrar (src/main/skill/orquestracao). */
export const ORCHESTRA_SKILL = 'terminus-orquestracao';

const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs.at(-1)}`);

/**
 * O papel de uma sessão no grupo, ou null fora de grupo.
 * @param {{ name: string, members: Array<{ sessionId: string, peer?: string | null, handle?: string | null, agent?: string | null }>, leader?: string | null }} group
 * @param {string} sessionId
 * @param {{ online?: Set<string> | string[], economy?: boolean, personas?: any[], linked?: Array<{ name: string, mode: string, leader: string | null, leaderAgent: string | null, leaderOnline: boolean }> }} [opt] personas: as do dono (as do Terminus valem sempre); linked: os grupos ligados a este (09/11)
 */
export function roleOf(group, sessionId, opt = {}) {
  const me = group?.members?.find((m) => m.sessionId === sessionId);
  if (!me) return null;
  const online = opt.online instanceof Set ? opt.online : new Set(opt.online ?? group.members.map((m) => m.sessionId));
  const leader = group.members.find((m) => m.sessionId === group.leader) ?? null;
  const others = group.members.filter((m) => m.sessionId !== sessionId);
  const role = !others.length ? 'solo' : leader && leader.sessionId === sessionId ? 'leader' : 'member';
  return {
    role,
    group: group.name,
    me: memberAddress(me),
    leader: leader ? memberAddress(leader) : null,
    leaderAgent: leader ? AGENT_NAME[leader.agent ?? 'claude'] : null,
    // sem o líder aberto, o membro volta a perguntar ao dono normalmente
    leaderOnline: !!leader && leader.sessionId !== sessionId && online.has(leader.sessionId),
    others: others.map((m) => ({ address: memberAddress(m), agent: AGENT_NAME[m.agent ?? 'claude'], online: online.has(m.sessionId) })),
    economy: !!opt.economy,
    // a persona do membro (19/10, Fase 2): o foco dele no grupo; quem lidera tem a de líder
    persona: (() => {
      const p = personaById(role === 'member' ? me.persona : LEADER_PERSONA, opt.personas);
      return p ? { id: p.id, title: p.title, card: personaCard(p, me.agent ?? 'claude') } : null;
    })(),
    // o ajudante temporário (o líder pediu, o dono abriu): fecha ao terminar
    temp: role === 'member' && !!me.temp,
    // as personas que o líder pode dar (o id e o nome)
    choices: role === 'member' ? [] : memberPersonas(opt.personas).map((p) => ({ id: p.id, title: p.title, quick: !!p.quick })),
    linked: opt.linked ?? [],
  };
}

/** O que o líder pode pedir ao Terminus (19/10): as personas, os terminais novos e o fim dos temporários. */
function leaderTools(r) {
  const ids = (r.choices ?? []).map((p) => `${p.id} (${p.title}${p.quick ? ', uso rápido' : ''})`);
  return [
    `- As personas: dê a cada membro a que combina com a parte dele, pela terminus_persona {to, persona}. A sua é a de líder. As que existem: ${ids.join(', ')}.`,
    `- Terminais novos, com cautela: só quando a parte for grande, de outra especialidade ou puder correr ao mesmo tempo — antes, use quem já está no grupo. Peça pela terminus_open {agente, persona, tarefa, motivo, temporario?, modelo?, esforco?}: vira um cartão no notch e só abre com o clique do dono; quando abrir, ele entra no grupo e recebe a tarefa em seu nome. No máximo ${HELPER_LIMITS.pending} pedidos esperando e ${HELPER_LIMITS.helpers} ajudantes temporários abertos.`,
    '- Uso rápido (uma revisão, uma varredura, um texto): peça temporário (as de uso rápido já nascem assim). Quando ele entregar, salve o contexto e feche: terminus_close {to, resumo} com o que ele fez, onde está o resultado e o que falta — o Terminus grava a nota (com o jeito de reabrir a conversa) e fecha o terminal. Não deixe ajudante parado acumulando.',
  ];
}

/** Os grupos ligados (09/11): com quem cruzar, e por onde. */
function linkedLines(r) {
  return (r.linked ?? []).map((l) => {
    const name = `“${l.name}”`;
    const lead = l.leader ? `${mention(l.leader)} (${l.leaderAgent}${l.leaderOnline ? '' : ', fechado agora'})` : null;
    if (r.role !== 'member') {
      const how = l.mode === 'all' ? 'todos dos dois grupos se falam' : 'só os líderes se falam';
      return `- O seu grupo está ligado ao grupo ${name} (${how}): ${lead ? `fale direto com o líder de lá, ${lead}, pela terminus_send` : 'ele está sem líder agora'} para combinar o que cruza os dois grupos (um contrato, um arquivo em comum, a ordem das entregas). Cada grupo segue com o próprio líder e as próprias decisões.`;
    }
    return l.mode === 'all'
      ? `- O seu grupo está ligado ao grupo ${name}: você alcança os de lá pela terminus_send para o que cruza os dois grupos; as decisões continuam com o seu líder.`
      : `- O seu grupo está ligado ao grupo ${name}: o que cruzar os dois grupos vai pelo seu líder, que fala com o de lá.`;
  });
}

const ECONOMY = `- O MODO ECONOMIA está ligado: siga a seção "O modo economia" da skill ${ORCHESTRA_SKILL} — um degrau abaixo no modelo ou no esforço, nada de modelos caros nem de max/ultra sem ordem do dono.`;

/**
 * O texto do papel, para o começo da sessão (o gancho de SessionStart) e o anúncio.
 * @param {ReturnType<typeof roleOf>} r
 */
export function roleCard(r) {
  if (!r) return null;
  const name = `“${r.group}”`;
  const tag = (o) => `${mention(o.address)} (${o.agent}${o.online ? '' : ', fechada agora'})`;
  const lines = [];
  if (r.role === 'solo') {
    lines.push(`[Terminus · o seu papel] Você (${mention(r.me)}) é, por enquanto, a única sessão do grupo ${name} e o líder dele: quando chegar um comando geral ou uma ordem do ${MAESTRO}, faça você mesmo e traga o resultado ao dono.`, ...leaderTools(r));
  } else if (r.role === 'leader') {
    lines.push(
      `[Terminus · o seu papel] Você (${mention(r.me)}) é o LÍDER do grupo ${name}: o responsável direto e o orquestrador de ${list(r.others.map(tag))}.`,
      '- Só você pergunta ao dono e só de você vêm as decisões: os membros mandam as dúvidas a você. Decida o que for técnico e leve ao dono só o que for dele, junto, num bloco **Perguntas para você:**.',
      `- Para dividir, mandar e acompanhar o trabalho, e para escolher o agente, o modelo e o esforço de cada parte, use a skill ${ORCHESTRA_SKILL}.`,
      '- Fale com eles pela terminus_send (terminus_peers mostra quem está no grupo; terminus_inbox, o que chegou).',
      `- Acima de você está o ${MAESTRO}, o líder da máquina, que segue as ordens do dono: uma ordem dele vale como do dono para o grupo.`,
      ...leaderTools(r),
    );
  } else {
    const lead = r.leader ? `${mention(r.leader)} (${r.leaderAgent})` : null;
    lines.push(`[Terminus · o seu papel] Você (${mention(r.me)}) é MEMBRO do grupo ${name}${lead ? `; o líder é ${lead}` : ', que está sem líder'}.`);
    if (lead && r.leaderOnline) {
      lines.push(
        `- Não pergunte ao dono: mande as dúvidas e os pedidos de decisão ao líder pela terminus_send, espere a resposta dele e siga. Enquanto espera, termine as respostas com a marca de pronto, não com a de responder.`,
        '- As decisões vêm do líder: não mude o escopo nem a arquitetura e não publique nada sem ele. Ao terminar a sua parte, mande a ele o que mudou, o que falta e os riscos.',
        '- A exceção: se o próprio dono falar direto com você no terminal, responda a ele.',
      );
    } else if (lead) {
      lines.push(`- O líder está fechado agora: até ele voltar, pergunte ao dono normalmente. Quando ele voltar, as dúvidas voltam a ir para ele.`);
    } else {
      lines.push('- Sem líder, pergunte ao dono normalmente.');
    }
    if (r.others.length > 1) lines.push(`- Os outros do grupo: ${list(r.others.filter((o) => o.address !== r.leader).map(tag))}.`);
    if (r.temp)
      lines.push(
        `- Você é um AJUDANTE TEMPORÁRIO: o líder pediu este terminal para uma tarefa só. Ao terminar, mande ao líder, numa mensagem só, o relatório final — o que fez, os arquivos, o que conferiu e o que falta — e pare: ele salva o contexto e fecha este terminal.`,
      );
  }
  lines.push(...linkedLines(r));
  if (r.economy) lines.push(ECONOMY);
  if (r.persona) lines.push('', r.persona.card);
  return lines.join('\n');
}

/** A linha curta que vai a cada mensagem (o gancho de UserPromptSubmit). */
export function roleLine(r) {
  if (!r) return null;
  const name = `“${r.group}”`;
  // sozinha no grupo, a persona de líder fica só no papel do começo (a linha de cada mensagem não repete)
  const eco = `${r.persona && r.role !== 'solo' ? ` A sua persona: ${r.persona.title}.` : ''}${r.economy ? ' Modo economia ligado.' : ''}`;
  const links = r.role !== 'member' && r.linked?.length ? ` Ligado a ${list(r.linked.map((l) => `“${l.name}”`))}: o líder de lá é alcançável pela terminus_send.` : '';
  if (r.role === 'leader') return `[Terminus] Você é o líder do grupo ${name}: só você pergunta ao dono e decide; oriente os membros pela terminus_send (skill ${ORCHESTRA_SKILL}); as personas pela terminus_persona, terminal novo pela terminus_open (com cautela, o dono aprova) e o temporário que terminou se fecha pela terminus_close.${links}${eco}`;
  if (r.role === 'member' && r.leader && r.leaderOnline) return `[Terminus] Você é membro do grupo ${name}${r.temp ? ' (ajudante temporário: ao terminar, o relatório final ao líder)' : ''}: dúvidas e decisões vão ao líder ${mention(r.leader)} pela terminus_send, não ao dono (a não ser que o dono fale direto com você).${eco}`;
  return eco || links ? `[Terminus]${links}${eco}` : null;
}

/** O que vai para o arquivo do papel (<dados>/papeis/<session_id>.json), lido pelos ganchos. */
export function roleFile(r) {
  if (!r) return null;
  return { v: 1, role: r.role, group: r.group, me: r.me, leader: r.leader, leaderOnline: r.leaderOnline, economy: r.economy, persona: r.persona?.id ?? null, temp: !!r.temp, card: roleCard(r), line: roleLine(r) };
}
