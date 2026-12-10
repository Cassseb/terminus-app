// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/terminal-look.mjs, 915b00b), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// A cara de cada terminal no editor (05/10, o dono: "quando criar os
// terminais, sempre organize eles: mude cor, ícone, deixe na ordem certa…
// para quem ver os terminais fique mais intuitivo"; e "renomear ou
// reorganizar os nomes dos terminais… para algo padrão").
//
// O padrão (o dono escolheu, 05/10: "só o nome da sessão" — a aba é estreita,
// e "Grupo · …" na frente cortava justamente o nome):
// - o nome da aba: o da sessão (o apelido do notch, se houver);
// - a cor: a do grupo no notch (a mesma da etiqueta dele);
// - o ícone: ★ o líder; os outros, o do agente (Claude ✦, Codex </>, Antigravity 🚀);
// - a ordem: o líder primeiro, depois os membros pelo nome.
// O nome da sessão no Claude Code não muda: é por ele que as sessões do grupo
// se chamam (@nome), e trocá-lo quebraria o endereço delas.

/** A cor do grupo no notch → a cor de terminal do editor (ThemeColor). */
export const GROUP_TERMINAL_COLOR = {
  teal: 'terminal.ansiCyan',
  violet: 'terminal.ansiMagenta',
  amber: 'terminal.ansiYellow',
  pink: 'terminal.ansiRed',
  blue: 'terminal.ansiBlue',
  lime: 'terminal.ansiGreen',
};

/** O ícone de cada agente (os codicons do VS Code). */
export const AGENT_ICON = { claude: 'sparkle', codex: 'code', agy: 'rocket', opencode: 'terminal' };
const LEADER_ICON = 'star-full';

const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * O nome, a cor e o ícone do terminal de uma sessão.
 * @param {{ name: string, agent?: string | null, group?: { name: string, color?: string, leader?: string | null } | null, sessionId?: string }} s
 * @returns {{ name: string, color: string | null, icon: string }}
 */
export function terminalLook({ name, agent = null, group = null, sessionId = null }) {
  const base = clean(name, 50) || 'Claude';
  const leader = !!group && !!sessionId && group.leader === sessionId;
  if (!group) return { name: base, color: null, icon: AGENT_ICON[agent ?? 'claude'] ?? 'terminal' };
  return {
    name: base,
    color: GROUP_TERMINAL_COLOR[group.color] ?? null,
    icon: leader ? LEADER_ICON : AGENT_ICON[agent ?? 'claude'] ?? 'terminal',
  };
}

/** O grupo de uma sessão (o primeiro que a tem), ou null. */
export function groupOf(groups, sessionId) {
  return (groups ?? []).find((g) => (g.members ?? []).some((m) => m.sessionId === sessionId)) ?? null;
}

/** A ordem de abrir os membros de um grupo: o líder primeiro, depois pelo nome. */
export function openOrder(members, leader) {
  return [...members].sort((a, b) => (a.sessionId === leader ? -1 : b.sessionId === leader ? 1 : String(a.name ?? a.title ?? '').localeCompare(String(b.name ?? b.title ?? ''), 'pt-BR')));
}
