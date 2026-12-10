// Terminus · os grupos nos espaços e nas abas (pacote G2, seção 3.7 do desenho das fases 3, 4 e 6): a parte
// PURA, sem `herdr` (o Node a testa: terminus-tests/decor.test.mjs). A parte `units/decor.js` liga isto ao app.
//
// O vínculo grupo↔espaço NÃO vai para o grupo (o `normalizeGroup` descarta campos desconhecidos): é
// calculado a cada olhada, do que está aberto agora:
//   1. o espaço do terminal do líder;
//   2. senão, o espaço onde estão mais membros do grupo (empate: o do primeiro membro da lista);
//   3. senão, o dos terminais com o rótulo `terminus.group=<id>` (a ajuda de vínculo: nunca a fonte);
//   4. senão, o que o serviço reservou ao criá-lo (`space.new`), ou um espaço de nome igual ao do grupo.
// Dois grupos que caem no mesmo espaço: fica com ele o que tem mais membros lá (empate: o da frente na lista).
//
// O que sai (`published`) é o `shared("terminus.decor")` que as edições conferidas do build desenham:
//   { spaces:    { [spaceId]:  { group, name, color, colorName } },
//     terminals: { [address]:  { group, name, color, colorName, leader, handle } },
//     tabs:      { [tabId]:    { group, name, color, colorName, leader } } }     (`tabs` é o que a aba usa)
// `color` é a chave do tema (`ansi6`…), pronta para `theme()[color]`; `colorName` é a cor do grupo (teal…).
//
// As cores saem do Terminus em Electron (GROUP_TERMINAL_COLOR de terminal-look.mjs → `terminal.ansiCyan`),
// aqui apontadas para as chaves `ansiN` do tema do app.

import { GROUP_TERMINAL_COLOR, terminalLook, openOrder } from './lib/terminal-look.js';
import { mention, memberAddress } from './lib/automation.js';
import { promptBox, boxIsEmpty, ghostSuggestion } from './lib/actions.js';
import { codexPromptEmpty } from './lib/relay-host.js';
// o nome das abas no Organizar é o da tela (o apelido, o título sem o "(Branch)", a pasta no lugar do título que é
// a resposta de um cartão), o mesmo do painel e do notch; o Electron põe o nome cru (o dono, 09/12: confunde)
import { sessionTitle } from './view/notch-calc.js';

/** O rótulo que o serviço põe nos terminais dos membros (`tm label`). */
export const GROUP_LABEL = 'terminus.group';
/** A chave do `shared` que o serviço publica. */
export const DECOR_KEY = 'terminus.decor';
/** O que se publica quando não há grupo nenhum. */
export const EMPTY_DECOR = Object.freeze({ spaces: {}, terminals: {}, tabs: {} });

const ANSI_INDEX = { Black: 0, Red: 1, Green: 2, Yellow: 3, Blue: 4, Magenta: 5, Cyan: 6, White: 7 };
const DEFAULT_COLOR = 'ansi6';

/** A cor do grupo (teal, violet…) na chave do tema (`ansi6`…); null para uma cor que não existe. */
export function ansiOf(colorName) {
  const m = /^terminal\.ansi(\w+)$/.exec(GROUP_TERMINAL_COLOR[colorName] ?? '');
  const n = m ? ANSI_INDEX[m[1]] : undefined;
  return n === undefined ? null : `ansi${n}`;
}

/** O JSON com as chaves em ordem: dois retratos iguais dão o mesmo texto (só se publica quando muda). */
export function stable(value) {
  const sorted = (v) => {
    if (Array.isArray(v)) return v.map(sorted);
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])]));
    return v;
  };
  return JSON.stringify(sorted(value));
}

const norm = (s) => String(s ?? '').trim().toLowerCase();

/** Quem é o líder, o `@nome` (ou null) — as mesmas regras do Electron (mention, memberAddress). */
const handleOf = (m) => (memberAddress(m) ? mention(memberAddress(m)) : null);

/**
 * O vínculo e a decoração de todos os grupos.
 * @param {{
 *   groups: any[],                                  os grupos (automations.json: id, name, color, leader, members)
 *   terminalOf: (sessionId: string) => string | null,   o terminal (endereço) onde a sessão roda, ou null
 *   terminals?: any[],                              terminals() — só os rótulos e o estado
 *   panes?: any[],                                  panes() — terminal → aba
 *   spaces?: any[],                                 spaces() — espaço → abas
 *   reserved?: Record<string, string> | Map<string, string>,   grupo → espaço que o serviço reservou
 * }} input
 * @returns {{ published: typeof EMPTY_DECOR, groups: Record<string, { space: string | null, source: string | null, lostTo?: string, tabs: string[], terminals: string[] }> }}
 */
export function computeDecor({ groups = [], terminalOf = () => null, terminals = [], panes = [], spaces = [], reserved = {} } = {}) {
  const tabOf = new Map();
  for (const p of panes) if (p?.terminal && p.tab) tabOf.set(p.terminal, p.tab);
  for (const t of terminals) if (t?.address && !tabOf.has(t.address) && t.labels?.['herdr.tab']) tabOf.set(t.address, String(t.labels['herdr.tab']));
  const spaceOfTab = new Map();
  const spaceById = new Map();
  for (const s of spaces) {
    spaceById.set(s.id, s);
    for (const tb of s.tabs ?? []) spaceOfTab.set(tb.id, s.id);
  }
  const where = (address) => {
    const tab = tabOf.get(address) ?? null;
    return { tab, space: tab ? spaceOfTab.get(tab) ?? null : null };
  };
  const reservedOf = (id) => (reserved instanceof Map ? reserved.get(id) : reserved?.[id]) ?? null;

  /** Para cada grupo: os membros achados e o espaço que ele quer. */
  const wants = [];
  for (const g of groups) {
    if (!g?.id) continue;
    const color = ansiOf(g.color) ?? DEFAULT_COLOR;
    const members = [];
    for (const m of g.members ?? []) {
      const address = terminalOf(m.sessionId) ?? null;
      if (!address) continue;
      members.push({ m, address, leader: g.leader === m.sessionId, ...where(address) });
    }
    const count = new Map();
    for (const x of members) if (x.space) count.set(x.space, (count.get(x.space) ?? 0) + 1);
    let space = null;
    let source = null;
    const lead = members.find((x) => x.leader && x.space);
    if (lead) [space, source] = [lead.space, 'leader'];
    else if (count.size) {
      // a maioria; no empate, o espaço do primeiro membro da lista
      let best = 0;
      for (const [id, n] of count) if (n > best) [space, best] = [id, n];
      source = 'majority';
    }
    if (!space) {
      const tally = new Map();
      for (const t of terminals) {
        if (t?.labels?.[GROUP_LABEL] !== g.id) continue;
        const sp = where(t.address).space;
        if (sp) tally.set(sp, (tally.get(sp) ?? 0) + 1);
      }
      let best = 0;
      for (const [id, n] of tally) if (n > best) [space, best] = [id, n];
      if (space) source = 'label';
    }
    if (!space && reservedOf(g.id) && spaceById.has(reservedOf(g.id))) [space, source] = [reservedOf(g.id), 'reserved'];
    if (!space) {
      const named = spaces.find((s) => s.named && norm(s.name) === norm(g.name));
      if (named) [space, source] = [named.id, 'name'];
    }
    wants.push({ g, color, members, space, source, here: space ? count.get(space) ?? 0 : 0 });
  }

  // dois grupos no mesmo espaço: o de mais membros lá; no empate, o da frente
  const winner = new Map();
  for (const w of wants) {
    if (!w.space) continue;
    const cur = winner.get(w.space);
    if (!cur || w.here > cur.here) winner.set(w.space, w);
  }

  const published = { spaces: {}, terminals: {}, tabs: {} };
  const byGroup = {};
  for (const w of wants) {
    const { g, color } = w;
    const base = { group: g.id, name: g.name, color, colorName: GROUP_TERMINAL_COLOR[g.color] ? g.color : 'teal' };
    let space = w.space;
    let lostTo;
    if (space && winner.get(space) !== w) {
      lostTo = winner.get(space).g.id;
      space = null;
    }
    if (space) published.spaces[space] = { ...base };
    const tabs = [];
    const addrs = [];
    for (const x of w.members) {
      published.terminals[x.address] = { ...base, leader: x.leader, handle: handleOf(x.m) };
      addrs.push(x.address);
      if (x.tab) {
        const prev = published.tabs[x.tab];
        published.tabs[x.tab] = { ...base, leader: Boolean(prev?.leader) || x.leader };
        if (!tabs.includes(x.tab)) tabs.push(x.tab);
      }
    }
    byGroup[g.id] = { space, source: space ? w.source : null, ...(lostTo ? { lostTo } : {}), tabs, terminals: addrs };
  }
  return { published, groups: byGroup };
}

/**
 * Os rótulos `terminus.group` a pôr ou tirar (só no dono): um terminal de membro leva o id do grupo dele;
 * sai o rótulo de um grupo que não existe mais, e o de uma sessão conhecida que não está em grupo nenhum.
 * Um terminal que ainda não se achou nos grupos (a sessão acabou de abrir) fica como está.
 * @returns {Array<{ address: string, value: string }>}  value '' tira o rótulo
 */
export function planLabels({ groups = [], byGroup = {}, terminals = [], sessions = [], terminalOf = () => null } = {}) {
  const want = new Map();
  for (const [id, info] of Object.entries(byGroup)) for (const a of info.terminals) want.set(a, id);
  const known = new Set(groups.map((g) => g?.id));
  const loose = new Set();
  const inGroup = new Set(groups.flatMap((g) => (g?.members ?? []).map((m) => m.sessionId)));
  for (const s of sessions) {
    const a = terminalOf(s.id);
    if (a && !inGroup.has(s.id)) loose.add(a);
  }
  const out = [];
  for (const t of terminals) {
    const address = t?.address;
    if (!address || t.state === 'finished' || String(address).includes('/')) continue;
    const have = t.labels?.[GROUP_LABEL] || null;
    const next = want.get(address) ?? null;
    if (next) {
      if (have !== next) out.push({ address, value: next });
    } else if (have && (!known.has(have) || loose.has(address))) out.push({ address, value: '' });
  }
  return out;
}

// ── O "Organizar" ─────────────────────────────────────────────────────────────────────────────────────

/** Os códigos de `why` (a tela os escreve, em texts/organize.js). */
export const WHY = ['closed', 'outside', 'notab', 'multi', 'busy', 'waiting', 'draft', 'noscreen'];

/**
 * Por que NÃO mexer na aba agora (null: pode). É o `keepWhy` do Electron: a sessão parada, sem pergunta
 * aberta e com a caixa do prompt vazia. `lines`: a tela dela (null: não deu para ler).
 * @param {{ state?: string, pending?: any, agent?: string | null }} s
 * @param {string[] | null} lines
 */
export function whyBlocked(s, lines) {
  if (s.state === 'busy') return 'busy';
  if (s.state === 'waiting' || s.pending) return 'waiting';
  // um agente que não é o Claude Code: o Codex tem a caixa dele; os outros não se leem, e a aba só ganha o nome
  if (s.agent && s.agent !== 'codex') return null;
  if (!Array.isArray(lines)) return 'noscreen';
  if (s.agent === 'codex') {
    const empty = codexPromptEmpty(lines);
    return empty === null ? 'noscreen' : empty ? null : 'draft';
  }
  const box = promptBox(lines);
  if (!box) return 'noscreen';
  return boxIsEmpty(box) || ghostSuggestion(lines) ? null : 'draft';
}

/**
 * O próximo `tab.move` para o grupo ficar na frente do espaço, na ordem dele (o líder primeiro, depois
 * pelo nome); as outras abas seguem na ordem que têm. null: já está.
 * @param {string[]} current  as abas do espaço, na ordem de agora
 * @param {string[]} group    as abas do grupo, na ordem desejada
 * @returns {{ id: string, index: number } | null}  index conta de 1, como o `tab.move`
 */
export function nextMove(current, group) {
  const inGroup = group.filter((id) => current.includes(id));
  const target = [...inGroup, ...current.filter((id) => !inGroup.includes(id))];
  for (let i = 0; i < target.length; i++) if (current[i] !== target[i]) return { id: target[i], index: i + 1 };
  return null;
}

/** Todos os `tab.move` até a ordem ficar certa (a prévia mostra quantos). */
export function allMoves(current, group) {
  const cur = [...current];
  const out = [];
  for (let i = 0; i < cur.length + 1; i++) {
    const mv = nextMove(cur, group);
    if (!mv) break;
    out.push(mv);
    cur.splice(cur.indexOf(mv.id), 1);
    cur.splice(mv.index - 1, 0, mv.id);
  }
  return out;
}

/**
 * O plano do Organizar de um grupo (ou de todos): o nome de cada aba é o da sessão, e o grupo vai para a
 * frente do espaço, o líder primeiro. Nada se faz aqui: `applyOrganize` executa, depois da prévia.
 * @param {{
 *   groups: any[], groupId?: string | null,
 *   sessions: any[],                               o retrato (id, name, agent, state, pending)
 *   terminalOf: (sessionId: string) => string | null,
 *   panes: any[], spaces: any[],
 *   blocked?: Record<string, string | null>,        sessionId → por que não (whyBlocked), já lido da tela
 * }} input
 * @returns {{ error: string } | { ok: true, plan: PlanItem[], order: OrderItem[] }}
 */
export function planOrganize({ groups = [], groupId = null, sessions = [], terminalOf = () => null, panes = [], spaces = [], blocked = {} } = {}) {
  const list = groupId ? groups.filter((g) => g.id === groupId) : groups;
  if (groupId && !list.length) return { error: 'group-gone' };
  const tabOf = new Map();
  const panesIn = new Map();
  for (const p of panes) {
    if (!p?.tab) continue;
    if (p.terminal) tabOf.set(p.terminal, p.tab);
    panesIn.set(p.tab, (panesIn.get(p.tab) ?? 0) + 1);
  }
  const tabInfo = new Map();
  const spaceOfTab = new Map();
  for (const s of spaces) {
    for (const tb of s.tabs ?? []) {
      tabInfo.set(tb.id, tb);
      spaceOfTab.set(tb.id, s);
    }
  }
  const byId = new Map(sessions.map((s) => [s.id, s]));

  const plan = [];
  const order = [];
  for (const g of list) {
    const members = openOrder(
      (g.members ?? []).map((m) => ({ ...m, name: (byId.has(m.sessionId) ? sessionTitle(byId.get(m.sessionId)).title : '') || m.title || '' })),
      g.leader,
    );
    const items = [];
    for (const m of members) {
      const s = byId.get(m.sessionId);
      const base = { group: g.id, sessionId: m.sessionId, name: m.name || (s ? sessionTitle(s).title : ''), leader: g.leader === m.sessionId };
      if (!s) {
        items.push({ ...base, action: 'skip', why: 'closed' });
        continue;
      }
      const address = terminalOf(s.id);
      if (!address) {
        items.push({ ...base, action: 'skip', why: 'outside' });
        continue;
      }
      const tab = tabOf.get(address) ?? null;
      const info = tab ? tabInfo.get(tab) : null;
      if (!info) {
        items.push({ ...base, action: 'skip', why: 'notab' });
        continue;
      }
      const to = terminalLook({ name: sessionTitle(s).title, agent: s.agent ?? null, group: g, sessionId: s.id }).name;
      const why = blocked[s.id] ?? null;
      const one = (panesIn.get(tab) ?? 1) <= 1;
      const item = { ...base, tab, space: spaceOfTab.get(tab)?.id ?? null, from: info.name, to };
      if (why) items.push({ ...item, action: 'skip', why });
      else if (!one) items.push({ ...item, action: 'skip', why: 'multi' });
      else items.push({ ...item, action: info.named && info.name === to ? 'ok' : 'rename', why: null });
    }
    plan.push(...items);

    // a ordem, por espaço: só se todas as abas do grupo ali estão livres (uma ocupada fica onde está)
    const inSpace = new Map();
    for (const it of items) if (it.tab && it.space) (inSpace.get(it.space) ?? inSpace.set(it.space, []).get(it.space)).push(it);
    for (const [sp, its] of inSpace) {
      const space = spaces.find((s) => s.id === sp);
      const tabs = [];
      for (const it of its) if (!tabs.includes(it.tab)) tabs.push(it.tab);
      const stuck = its.find((it) => it.action === 'skip' && it.why !== 'multi');
      const current = (space?.tabs ?? []).map((tb) => tb.id);
      const moves = stuck ? [] : allMoves(current, tabs);
      order.push({ group: g.id, space: sp, spaceName: space?.name ?? '', tabs, moves: moves.length, why: stuck ? stuck.why : null });
    }
  }
  return { ok: true, plan, order };
}

/**
 * Faz o que o plano diz: renomeia as abas livres e põe o grupo na frente do espaço. `host`:
 *   run(command, args)   um comando do app (`tab.rename`, `tab.move`)
 *   spaces()             a lista de agora (o `tab.move` de um espaço muda a de todos)
 *   sleep(ms)            espera um pouco entre os movimentos
 * @returns {Promise<{ renamed: number, moved: number }>}
 */
export async function applyOrganize(planned, host) {
  let renamed = 0;
  let moved = 0;
  for (const it of planned.plan) {
    if (it.action !== 'rename') continue;
    host.run('tab.rename', { id: it.tab, name: it.to });
    renamed += 1;
  }
  for (const o of planned.order) {
    if (o.why || !o.moves) continue;
    for (let guard = 0; guard < 64; guard++) {
      const space = host.spaces().find((s) => s.id === o.space);
      const mv = nextMove((space?.tabs ?? []).map((tb) => tb.id), o.tabs);
      if (!mv) break;
      host.run('tab.move', { id: mv.id, index: mv.index });
      moved += 1;
      await host.sleep(150);
    }
  }
  return { renamed, moved };
}

/** @typedef {{ group: string, sessionId: string, name: string, leader: boolean, action: 'rename' | 'ok' | 'skip', why: string | null, tab?: string, space?: string | null, from?: string, to?: string }} PlanItem */
/** @typedef {{ group: string, space: string, spaceName: string, tabs: string[], moves: number, why: string | null }} OrderItem */
