// Terminus · o miolo da parte `members` (pacote G5): abrir um membro novo numa aba do espaço do grupo e juntá-lo
// ao grupo quando a sessão dele aparece. É o `newMember` e o `resolveJoins` do main.mjs do Terminus em Electron
// (c2601d8), com a decisão D6: "onde abrir" deixa de existir, é sempre uma aba (`tab.new {space, folder, argv,
// name, focus:false}`). O comando vem de lib/personas.js (`memberCommand`, sem mudar).
//
// Este arquivo não importa nada do app (`herdr`, `terminus`): fala com o `svc` (units.js) e com as `deps` que o
// units/members.js liga ao app, para rodar no Node (terminus-tests/members.test.mjs). Aqui moram também as portas
// do G5 para as partes dos outros pacotes — o que o G5 espera delas, num lugar só:
//
//   G1 (o motor das automações)
//     svc.automation   o objeto do `createAutomation` (lib/automation-engine.js): `data` ({ groups, jobs, links })
//                      e `apply(op, payload, snap, now)`, que lança com a frase do erro. No espelho, o só de leitura:
//                      o G1 decide o que o `apply` dele aceita (as ações do dono, na hora: `session.message`).
//                      Sem ele, os grupos saem de `svc.groups` (função ou lista) e, por fim, de `snap.automation`.
//     no retrato       `snap.automation = view(snap, now)` (os grupos com `links`) e `annotate(snap)` (o `s.group`
//                      de cada sessão), no evento 'snapshot', ANTES das partes do G5 (a ordem de units.js garante).
//     o G1 usa do G5   `personas: () => svc.personas.custom()` no `createAutomation` (o `personaTo` digita a persona).
//   G2 (os grupos nos espaços)
//     svc.groupSpace(groupId) → o espaço do grupo agora, ou null. O rótulo `terminus.group` no terminal do membro
//     novo é do G2 (o `planLabels` dele marca todo membro do grupo, no dono).
//   G3 (o correio)
//     svc.relay        { sendAs(me, to, text) → { ok } | { error }, timeline(groupId, limit) → mensagens }: o que o
//                      `createRelayHost` devolve. A tarefa do líder vai ao membro novo pelo `sendAs`.
//     o G3 usa do G5   `leader: svc.leader` no `createRelayHost` ({ status, terminus_persona, terminus_open,
//                      terminus_close }), lido na hora do pedido (a parte `leader` liga depois da `relay`).
//   R1 (Rust)
//     coreCall('terminal.run', { argv, cwd, env, keep, labels: { herdr.space, herdr.tab } }) do módulo `terminus`:
//     abrir com ambiente. Só nas provas (dataDir próprio) o membro precisa dele (TERMINUS_DATA_DIR, para os ganchos
//     acharem o papel); sem o coreCall, abre pelo `tab.new`, sem o ambiente, e o log avisa uma vez.
//   A prova (G8): com `dataDir` próprio, o `mcpConfig` do config.json (o `mcp-terminus.json` dela) vai como
//     `--mcp-config` ao Claude Code do membro novo — senão o correio dele falaria com o canal do Electron.
//
// O que esta parte expõe:
//   pedidos   'member.new'      { groupId, agent?, model?, effort?, persona?, cwd?, temp? } → { ok, command, argv } | { error }
//             'member.pending'  → os membros que abriram e ainda não entraram no grupo
//   svc.members = { newMember(o), pending() }   (o pedido do líder abre por aqui, com `task` e `from`)
//
// No espelho e no parado nada abre (a edição de grupos é do Electron: "quem manda agora é o Terminus (Electron)").

import { memberCommand, isPersonaId, allPersonas } from '../lib/personas.js';
import { effortsFor } from '../lib/automation.js';
import { handles as relayHandles } from '../lib/relay.js';
import { T } from '../texts/members.js';

/** O membro que não aparece em tanto tempo sai da fila (o `resolveJoins` do Electron: 3 min). */
export const JOIN_TIMEOUT_MS = 3 * 60_000;
/** A aba de um `terminal.run` com rótulos aparece em ~0,7 s (X0-5): o nome dela espera até tanto. */
export const RENAME_WAIT_MS = 15_000;
/** Os agentes que abrem como membro. */
export const AGENTS = ['claude', 'codex', 'agy'];
/** O `key` de cada agente no programs.json (o `run` do knownAgents()). */
export const AGENT_KEYS = { claude: ['claude'], codex: ['codex'], agy: ['antigravity', 'agy'] };
/** Os esforços do Codex (os do `memberCommand`): o `effortsFor` só conhece o Claude e o Antigravity. */
const CODEX_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
/** Os do Claude Code que o `memberCommand` aceita. */
const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'];

// O que vai digitado ao membro novo, em nome do líder (main.mjs, `resolveJoins`): literal.
const TEMP_TASK = 'Você é um ajudante temporário: ao terminar, mande-me o relatório final (o que fez, os arquivos, o que conferiu, o que falta) numa mensagem só e pare. ';
const TASK = 'A sua tarefa: ';

const message = (e) => String(e?.message ?? e);

/** A pasta para comparar: barras para a frente, sem a do fim, minúscula (o `path.resolve(…).toLowerCase()`). */
export const normPath = (p) => String(p ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** Um uuid v4 (o `--session-id` do Claude Code). */
export function uuid(random = Math.random) {
  const hex = (n) => Array.from({ length: n }, () => Math.floor(random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${(8 + Math.floor(random() * 4)).toString(16)}${hex(3)}-${hex(12)}`;
}

/** Um id de aba no formato do app (`tb` + 32 hex), para o `terminal.run` com rótulos (X0-5). */
export function newTabId(random = Math.random) {
  return `tb${Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16)).join('')}`;
}

// ── As portas ───────────────────────────────────────────────────────────────────────────────────────

/** O motor das automações (G1): os grupos e o `apply`. Ver o cabeçalho. */
export function automationPort(svc, now = () => Date.now()) {
  const engine = () => svc.automation ?? null;
  return {
    /** Há motor com dados (sem ele, nada se edita). */
    ready: () => Array.isArray(engine()?.data?.groups),
    groups() {
      const a = engine();
      if (Array.isArray(a?.data?.groups)) return a.data.groups;
      const own = typeof svc.groups === 'function' ? svc.groups() : svc.groups;
      if (Array.isArray(own)) return own;
      return svc.snap?.automation?.groups ?? [];
    },
    jobs: () => engine()?.data?.jobs ?? [],
    /** O `automation.apply` do Electron: lança com a frase do erro. */
    apply(op, payload) {
      const a = engine();
      if (typeof a?.apply !== 'function') throw new Error(T.notReady);
      const r = a.apply(op, payload, svc.snap, now());
      svc.tickNow?.();
      return r;
    },
  };
}

/** O correio (G3): `sendAs` e `timeline`. Sem ele, a tarefa não vai (e o log diz). */
export function relayPort(svc) {
  return {
    ready: () => typeof svc.relay?.sendAs === 'function',
    sendAs: (me, to, text) => (typeof svc.relay?.sendAs === 'function' ? svc.relay.sendAs(me, to, text) : { error: 'o correio do Terminus não está ligado' }),
    timeline: (groupId, limit) => {
      try {
        return typeof svc.relay?.timeline === 'function' ? svc.relay.timeline(groupId, limit) ?? [] : [];
      } catch {
        return [];
      }
    },
  };
}

/** O terminal (endereço) onde a sessão roda: o que o retrato já achou, ou o term.js. */
export function terminalOfSession(svc, s) {
  if (!s) return null;
  try {
    return s.where?.terminal ?? svc.io?.term?.terminalOf(s) ?? null;
  } catch {
    return null;
  }
}

/** O valor de um rótulo do núcleo (`labels` vem como objeto, ou como lista de "k=v"). */
export function labelOf(t, key) {
  const l = t?.labels;
  if (!l) return null;
  if (Array.isArray(l)) {
    const hit = l.map(String).find((x) => x.startsWith(`${key}=`));
    return hit ? hit.slice(key.length + 1) : null;
  }
  return l[key] != null ? String(l[key]) : null;
}

/**
 * O espaço do grupo: o do G2 (`svc.groupSpace`); sem ele, o do terminal do líder, senão o da maioria dos
 * membros (a regra da 3.7), pelo rótulo `herdr.space` dos terminais. null: nenhum (a aba vai para o espaço à vista).
 */
export function groupSpaceOf(svc, g, terminals = []) {
  try {
    const sp = svc.groupSpace?.(g.id);
    if (sp) return sp;
  } catch {}
  const sessions = svc.snap?.sessions ?? [];
  const spaceOf = (id) => {
    const address = terminalOfSession(svc, sessions.find((s) => s.id === id));
    const t = address ? terminals.find((x) => x.address === address) : null;
    return t ? labelOf(t, 'herdr.space') : null;
  };
  const lead = g.leader ? spaceOf(g.leader) : null;
  if (lead) return lead;
  const count = new Map();
  let best = null;
  for (const m of g.members ?? []) {
    const sp = spaceOf(m.sessionId);
    if (!sp) continue;
    count.set(sp, (count.get(sp) ?? 0) + 1);
    if (!best || count.get(sp) > count.get(best)) best = sp;
  }
  return best;
}

// ── O formulário (puro, para a tela e os testes) ───────────────────────────────────────────────────

/** Os modelos que o formulário oferece a cada agente (os do GroupsScreen.tsx): [[chave, nome]]. */
export const memberModels = (agent) => T.models[AGENTS.includes(agent) ? agent : 'claude'];

/** Os esforços que o formulário oferece: os do modelo (`effortsFor`), e no Codex os dele. */
export function memberEfforts(agent, model) {
  if (agent === 'codex') return CODEX_EFFORTS;
  const list = effortsFor(model || 'default', agent === 'agy' ? 'agy' : 'claude');
  return agent === 'agy' ? list : list.filter((x) => CLAUDE_EFFORTS.includes(x));
}

/** O que a persona sugere (o `recommend` do GroupsScreen.tsx): o modelo dela para o agente, o esforço dela. */
export function recommend(agent, persona) {
  const m = persona?.models?.[agent];
  const model = m && memberModels(agent).some(([k]) => k === m) ? m : 'default';
  const effort = persona?.effort && memberEfforts(agent, model).includes(persona.effort) ? persona.effort : '';
  return { model, effort };
}

/** Troca o agente ou a persona: o modelo e o esforço voltam ao que a persona sugere (o `recommend` do Electron). */
export function choose(st, { agent = st.agent, persona = st.persona } = {}, personas = []) {
  st.agent = AGENTS.includes(agent) ? agent : 'claude';
  st.persona = persona || '';
  const p = personas.find((x) => x.id === st.persona) ?? null;
  Object.assign(st, recommend(st.agent, p));
  // a persona de uso rápido nasce temporária (como no pedido do líder), a menos que o dono já tenha escolhido
  if (!st.tempTouched) st.temp = Boolean(p?.quick);
  return st;
}

/** O que vai no pedido 'member.new'. */
export const payloadOf = (groupId, st) => ({
  groupId,
  agent: st.agent,
  model: st.model === 'default' ? null : st.model,
  effort: st.effort || null,
  persona: st.persona || null,
  cwd: st.cwd || null,
  temp: Boolean(st.temp),
});

// ── O comando ───────────────────────────────────────────────────────────────────────────────────────

/**
 * O argv do membro novo: o `memberCommand` do Electron, com o `run` do programs.json no lugar do nome do agente
 * (o dono pode ter outro `claude`; o Codex roda com `--no-daemon`), mais os `extra` (os da prova).
 * @param {string} agent
 * @param {string} command  o `command` do memberCommand (fichas sem espaço: o modelo e o esforço são conferidos)
 * @param {Array<{ key: string, run?: string[] }> | null} known  o knownAgents()
 */
export function memberArgv(agent, command, known = null, extra = []) {
  const parts = String(command).split(' ').filter(Boolean);
  const keys = AGENT_KEYS[agent] ?? [agent];
  const hit = (known ?? []).find((a) => keys.includes(a?.key) && Array.isArray(a.run) && a.run.length);
  let head = hit ? hit.run.map(String) : parts.slice(0, 1);
  if (agent === 'codex' && !head.includes('--no-daemon')) head = [...head, '--no-daemon'];
  return [...head, ...parts.slice(1), ...extra];
}

/**
 * A sessão que entrou, para um membro que abriu (o `resolveJoins` do Electron): pelo uuid; nos outros agentes, a
 * sessão nova (não existia ao abrir), do mesmo agente, fora de grupo — a que roda num terminal que não existia
 * antes, senão a da mesma pasta.
 */
export function findJoin(j, sessions = [], groups = [], terminalOf = null) {
  if (j.sessionId) return sessions.find((x) => x.id === j.sessionId) ?? null;
  const inGroup = (id) => groups.some((g) => (g.members ?? []).some((m) => m.sessionId === id));
  const fresh = sessions.filter((x) => !j.known.has(x.id) && (x.agent ?? 'claude') === j.agent && !inGroup(x.id));
  if (terminalOf && j.before) {
    const byTab = fresh.find((x) => {
      const a = terminalOf(x);
      return a && !j.before.has(a);
    });
    if (byTab) return byTab;
  }
  return fresh.find((x) => x.cwd && normPath(x.cwd) === j.cwd) ?? null;
}

// ── A parte ─────────────────────────────────────────────────────────────────────────────────────────

/**
 * @param {any} svc
 * @param {{
 *   now?: () => number,
 *   random?: () => number,
 *   openTab: (o: { space?: string, folder: string, argv: string[], name: string }) => any,   run('tab.new', {…, focus:false}); lança se o app recusar
 *   run?: (command: string, args: object) => any,                 outros comandos do app (`tab.rename`)
 *   coreCall?: (method: string, params: object) => Promise<any>,   o do R1 (módulo `terminus`), quando houver
 *   terminals: () => any[],
 *   spaces?: () => any[],
 *   knownAgents: () => Promise<any[]>,
 *   folderExists: (path: string) => Promise<boolean | null>,      null: não sei (fora da pasta pessoal)
 * }} deps
 */
export function createMembers(svc, deps) {
  const now = deps.now ?? (() => Date.now());
  const random = deps.random ?? Math.random;
  const log = (line) => svc.log?.(`membro novo: ${line}`);
  const auto = automationPort(svc, now);
  const relay = relayPort(svc);
  /** Os que abriram e ainda não entraram: { groupId, agent, cwd, persona, sessionId, known, before, after, t0, temp, task, from } */
  const pending = [];
  /** As abas do `terminal.run` que esperam o nome: { tab, name, until } */
  const renames = [];
  let warnedEnv = false;

  const editable = () => svc.mode?.editable === true;
  const personaList = () => (typeof svc.personas?.all === 'function' ? svc.personas.all() : allPersonas());

  /** O que a prova pede a mais (o dataDir próprio): o ambiente dos ganchos e o MCP dela. */
  function proveExtras(agent) {
    const m = svc.mode;
    if (m?.row !== 'own-dir' || !m.dataDir) return { env: null, extra: [] };
    const mcp = typeof svc.config?.mcpConfig === 'string' && svc.config.mcpConfig.trim() ? svc.config.mcpConfig.trim() : null;
    return { env: { TERMINUS_DATA_DIR: m.dataDir }, extra: agent === 'claude' && mcp ? ['--mcp-config', mcp] : [] };
  }

  /** Abre a aba: com ambiente pelo `terminal.run` (R1), senão pelo `tab.new`. */
  async function launch({ space, folder, argv, name, env }) {
    if (env && space && typeof deps.coreCall === 'function') {
      const tab = newTabId(random);
      try {
        const r = await deps.coreCall('terminal.run', { argv, cwd: folder, env, keep: true, name, labels: { 'herdr.space': space, 'herdr.tab': tab } });
        if (r?.error) return { error: String(r.error?.message ?? r.error) };
        renames.push({ tab, name, until: now() + RENAME_WAIT_MS });
        return { ok: true, terminal: r?.address ?? null, tab };
      } catch (e) {
        return { error: message(e) };
      }
    }
    if (env && !warnedEnv) {
      warnedEnv = true;
      log(`sem o coreCall (R1)${space ? '' : ' ou sem o espaço do grupo'}, abre sem o ambiente da prova (TERMINUS_DATA_DIR): os ganchos não acham o papel dele`);
    }
    try {
      await deps.openTab({ ...(space ? { space } : {}), folder, argv, name });
    } catch (e) {
      return { error: message(e) };
    }
    return { ok: true };
  }

  /**
   * Um membro novo do grupo: { groupId, agent, model?, effort?, persona?, cwd?, temp? }. Sem pasta, a do líder
   * (ou a do primeiro membro aberto). O pedido do líder traz também `task` (vai a ele em nome do líder quando ele
   * entrar) e `from` (a sessão do líder).
   */
  async function newMember(o = {}) {
    if (!editable()) return { error: T.mirror };
    if (!auto.ready()) return { error: T.notReady };
    const g = auto.groups().find((x) => x.id === o?.groupId);
    if (!g) return { error: 'o grupo não existe mais' };
    const agent = AGENTS.includes(o.agent) ? o.agent : 'claude';
    const snap = svc.snap;
    const open = (id) => snap?.sessions?.find((s) => s.id === id);
    const cwd = (o.cwd && String(o.cwd)) || open(g.leader)?.cwd || (g.members ?? []).map((m) => open(m.sessionId)?.cwd).find(Boolean);
    if (!cwd) return { error: T.noFolder };
    let exists = null;
    try {
      exists = await deps.folderExists(cwd);
    } catch {}
    if (exists === false) return { error: T.noFolder };
    const sessionId = agent === 'claude' ? uuid(random) : null;
    const c = memberCommand({ agent, model: o.model ?? null, effort: o.effort ?? null, sessionId });
    if (c.error) return { error: c.error };
    const persona = isPersonaId(o.persona) ? o.persona : null;
    const personaTitle = persona ? personaList().find((p) => p.id === persona)?.title : null;
    const title = `${g.name} · ${persona ? (personaTitle ?? T.tabMember) : T.tabMember}${o.temp ? T.tabTemp : ''}`;
    const known = new Set((snap?.sessions ?? []).map((s) => s.id));
    let terms = [];
    try {
      terms = deps.terminals() ?? [];
    } catch {}
    const before = new Set(terms.map((t) => t?.address).filter(Boolean));
    let agents = null;
    try {
      agents = await deps.knownAgents();
    } catch {}
    const { env, extra } = proveExtras(agent);
    const argv = memberArgv(agent, c.command, agents, extra);
    const space = groupSpaceOf(svc, g, terms);
    const r = await launch({ space, folder: cwd, argv, name: title, env });
    if (!r.ok) return { error: r.error ?? T.failed };
    pending.push({ groupId: g.id, agent, cwd: normPath(cwd), persona, sessionId, known, before, after: c.after ?? null, t0: now(), temp: !!o.temp, task: o.task ? String(o.task) : null, from: o.from ?? null });
    log(`${agent} em ${cwd} para o grupo ${g.name}${persona ? ` (persona ${persona})` : ''} · ${argv.join(' ')}${space ? '' : ' (sem o espaço do grupo: no que está à vista)'}`);
    svc.tickNow?.();
    return { ok: true, command: c.command, argv, space: space ?? null };
  }

  /** Os membros novos que apareceram entram no grupo; os que não apareceram em 3 min saem da fila. */
  function resolveJoins(snap, t) {
    // sem o motor (G1) ninguém entra: quem abriu espera na fila (e os 3 min contam)
    if (!pending.length || !snap || !auto.ready()) return;
    const sessions = snap.sessions ?? [];
    for (let i = pending.length - 1; i >= 0; i--) {
      const j = pending[i];
      const s = findJoin(j, sessions, auto.groups(), (x) => terminalOfSession(svc, x));
      if (!s) {
        if (t - j.t0 > JOIN_TIMEOUT_MS) {
          pending.splice(i, 1);
          log(`não apareceu em 3 min (${j.agent} em ${j.cwd})`);
        }
        continue;
      }
      pending.splice(i, 1);
      const g = auto.groups().find((x) => x.id === j.groupId);
      if (!g) continue;
      try {
        auto.apply('group.save', { ...g, members: [...g.members, { sessionId: s.id, ...(j.persona ? { persona: j.persona } : {}), ...(j.temp ? { temp: true } : {}) }] });
        if (j.after) auto.apply('session.action', { sessionIds: [s.id], action: j.after });
        log(`${s.name} entrou no grupo ${g.name}`);
        // o pedido do líder: a tarefa vai ao membro novo em nome dele, pelo correio
        const lead = j.from && sessions.find((x) => x.id === j.from);
        if (j.task && lead) {
          const to = relayHandles(sessions, auto.groups()).get(s.id);
          const r = relay.sendAs(lead, to, `${j.temp ? TEMP_TASK : ''}${TASK}${j.task}`);
          if (!r?.ok) log(`a tarefa não foi para ${s.name} (${r?.error})`);
        }
      } catch (e) {
        log(`${s.name} não entrou no grupo ${g.name} (${message(e)})`);
      }
    }
  }

  /** O nome das abas do `terminal.run`, quando elas aparecem (a adotada nasce com um número). */
  function renameTabs() {
    if (!renames.length) return;
    let list = [];
    try {
      list = deps.spaces?.() ?? [];
    } catch {}
    const tabs = new Set(list.flatMap((s) => (s.tabs ?? []).map((tb) => tb.id)));
    for (let i = renames.length - 1; i >= 0; i--) {
      const r = renames[i];
      if (tabs.has(r.tab)) {
        try {
          deps.run?.('tab.rename', { id: r.tab, name: r.name });
        } catch (e) {
          log(`não dei o nome à aba (${message(e)})`);
        }
        renames.splice(i, 1);
      } else if (now() > r.until) renames.splice(i, 1);
    }
  }

  const pendingView = () => pending.map(({ known, before, ...j }) => ({ ...j }));

  // a cada retrato (o mesmo lugar do Electron, depois dos papéis): quem apareceu entra; a aba nova ganha o nome
  svc.on('snapshot', (snap) => {
    try {
      resolveJoins(snap, now());
      renameTabs();
    } catch (e) {
      log(message(e));
    }
  });
  svc.on('engine', () => {
    // as pastas mudaram (outro modo): o que esperava entrar fica para trás
    pending.length = 0;
    renames.length = 0;
  });
  svc.handle('member.new', (p) => newMember(p && typeof p === 'object' ? p : {}));
  svc.handle('member.pending', () => pendingView());
  svc.members = { newMember, pending: pendingView };
  return { newMember, resolveJoins, renameTabs, pending: pendingView };
}
