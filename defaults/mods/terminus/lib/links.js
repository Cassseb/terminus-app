// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/links.mjs, 915b00b), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// Os grupos ligados (09/11, o dono: "uma atualização que eu conecto dois grupos
// — continuam diferentes, mas podendo se conectar e comunicar entre si de
// maneira facilitada").
//
// Uma ligação junta dois grupos sem fundi-los: cada um segue com o líder, os
// membros e as decisões dele. O que muda é o correio (src/shared/relay.mjs):
//   - "leaders" (o padrão): os dois líderes se falam direto pela terminus_send;
//     os membros levam ao próprio líder o que cruzar os grupos;
//   - "all": qualquer sessão de um alcança qualquer sessão do outro — para dois
//     grupos que trabalham colados (o front de um e a API do outro).
// As ligações ficam em automations.json (links), à parte dos grupos: apagar um
// grupo apaga as ligações dele.

export const LINK_MODES = ['leaders', 'all'];
export const LINK_MODE_LABEL = { leaders: 'só os líderes', all: 'todos' };
/** Quantas ligações um grupo pode ter: mais que isso vira um grupo só, ou o Maestro. */
export const MAX_LINKS = 6;

const pairOf = (a, b) => [a, b].sort().join('|');

/**
 * Uma ligação conferida, ou um erro. Ligar de novo os mesmos dois grupos troca o modo.
 * @param {{ a: string, b: string, mode?: string }} input
 * @param {Array<{ id: string }>} groups
 * @param {Array<{ id: string, a: string, b: string }>} links
 */
export function normalizeLink(input, groups, links, now, newId) {
  const a = String(input?.a ?? '');
  const b = String(input?.b ?? '');
  if (!a || !b) throw new Error('escolha os dois grupos');
  if (a === b) throw new Error('um grupo não se liga a ele mesmo');
  const ga = groups.find((g) => g.id === a);
  const gb = groups.find((g) => g.id === b);
  if (!ga || !gb) throw new Error('um dos grupos não existe mais');
  const mode = LINK_MODES.includes(input?.mode) ? input.mode : 'leaders';
  const same = links.find((l) => pairOf(l.a, l.b) === pairOf(a, b));
  if (same) return { ...same, mode };
  for (const g of [ga, gb]) {
    if (links.filter((l) => l.a === g.id || l.b === g.id).length >= MAX_LINKS) throw new Error(`“${g.name}” já está ligado a ${MAX_LINKS} grupos`);
  }
  return { id: newId('l', now), a, b, mode, createdAt: now };
}

/** As ligações de um grupo: o outro lado e o modo. */
export function linksOf(groupId, links) {
  return (links || []).filter((l) => l.a === groupId || l.b === groupId).map((l) => ({ id: l.id, groupId: l.a === groupId ? l.b : l.a, mode: l.mode }));
}

/** Os grupos como o correio os vê: cada um com os ligados a ele (linked). */
export function withLinks(groups, links) {
  if (!links?.length) return groups;
  return groups.map((g) => {
    const linked = linksOf(g.id, links).filter((l) => groups.some((x) => x.id === l.groupId));
    return linked.length ? { ...g, linked } : g;
  });
}

/** Quem lidera o grupo: o líder, ou a sessão sozinha nele. */
export const leaderOf = (g) => (g.leader && g.members.some((m) => m.sessionId === g.leader) ? g.leader : g.members.length === 1 ? g.members[0].sessionId : null);

/**
 * Quem desta sessão alcança pelo grupo ligado: no modo "all", todos de lá; no
 * "leaders", só o líder de lá, e só se esta sessão lidera o grupo dela.
 * @returns {string[]} os ids das sessões de lá
 */
export function linkedTargets(me, mine, other, mode) {
  if (mode === 'all') return other.members.map((m) => m.sessionId);
  const lead = leaderOf(other);
  return lead && leaderOf(mine) === me ? [lead] : [];
}

/** O aviso digitado aos líderes quando a ligação nasce, muda ou acaba (uma linha só). */
export function linkNotice(kind, mine, other, mode, otherLeader) {
  const name = `“${other.name}”`;
  if (kind === 'off') return `[Terminus · grupos ligados] O seu grupo “${mine.name}” não está mais ligado a ${name}: o correio entre os dois grupos fechou. Responda apenas “ok”.`;
  const lead = otherLeader ? `, cujo líder é @${otherLeader}` : '';
  const how =
    mode === 'all'
      ? 'todas as sessões dos dois grupos se alcançam pela terminus_send'
      : `você e o líder de lá se falam direto pela terminus_send; os seus membros trazem a você o que cruzar os grupos`;
  return `[Terminus · grupos ligados] O seu grupo “${mine.name}” está ligado a ${name}${lead}: ${how} (terminus_peers mostra quem). Cada grupo segue com o próprio líder e as próprias decisões; use a ligação para combinar o que cruza os dois (um contrato de API, um arquivo em comum, a ordem das entregas). Responda apenas “ok”.`;
}
