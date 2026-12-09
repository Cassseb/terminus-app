// Terminus · o miolo da parte `leader` (pacote G5): as ferramentas do líder do grupo pelo correio e os pedidos de
// terminal dele, que esperam o clique do dono. É o `leaderTools`, o `leaderRequestOp`, o `helperKeepWhy` (com o
// `draftWhy`) e o `closeTerminal` do main.mjs do Terminus em Electron (c2601d8); as regras puras são as de
// lib/leader.js (sem mudar). Mais o "Levar ao líder" do cartão de um membro (o `LeaderDecides` do PendingCard.tsx).
//
//   terminus_persona   dá ou tira a persona de um membro — na hora (`group.save` sem aviso; a persona vai digitada)
//   terminus_open      o pedido de um terminal novo: conferido (`parseOpenRequest`, os limites 2, 3 e 8) e guardado
//                      em `<dados>/pedidos-do-lider.json` por 24 h; vira um cartão e SÓ ABRE COM O CLIQUE DO DONO
//   terminus_close     fecha um ajudante temporário parado: a nota de contexto em `<dados>/contextos/<grupo>/…md`
//                      (o resumo, as 3 últimas mensagens dele, como reabrir), tira do grupo sem o adeus e fecha a aba
//
// Sem `herdr` aqui (os testes rodam no Node: terminus-tests/leader-unit.test.mjs); o units/leader.js liga as `deps`:
//   deps.notify({ title, body })   o aviso do pedido novo (o toast do app; o do sistema fica com o notch, D8)
//   deps.kill(address)             fecha o terminal da aba → Promise<{ ok } | { error }>
//   deps.now?()
//
// No espelho as pastas são as do Electron e nada se grava: os pedidos dele aparecem (lidos de novo quando o arquivo
// muda), sem Abrir/Recusar; as ferramentas respondem que quem manda é o Electron (o canal nem abre no espelho).
//
// O que esta parte expõe:
//   svc.leader = { status(me), terminus_persona(me, args), terminus_open(me, args), terminus_close(me, args) }
//                (o `leader` do createRelayHost, para o G3; `me` é a sessão do retrato que pediu)
//   no retrato   snap.leaderRequests = os que esperam o clique (o `leaderRequestsView` do Electron)
//   atenção      svc.attend('leader', …) os pedidos; svc.attend('to-leader', …) as perguntas de membro que o líder
//                no ar pode decidir (o `sessionId` liga ao item 'question' da mesma sessão)
//   pedidos      'leader.request' { op: 'do' | 'drop', id } → { ok } | { error }   (o clique do dono)
//                'leader.ask'     { sessionId }              → { ok } | { error }   ("Levar ao líder": `session.message`)
//                'leader.requests'                           → o que o retrato mostra
//                'leader.tool'    { tool, from, args }        → o que a ferramenta responde (só com `test: true`)

import { ledGroup, parseOpenRequest, requestSummary, contextNote, contextFileName } from '../lib/leader.js';
import { memberPersonas, personaById } from '../lib/personas.js';
import { handles as relayHandles, cleanRef, slug as relaySlug } from '../lib/relay.js';
import { promptBox, boxIsEmpty, ghostSuggestion } from '../lib/actions.js';
import { createJsonFile } from '../jsonfile.js';
import { automationPort, relayPort, terminalOfSession } from './members-core.js';
import { T } from '../texts/members.js';

/** Os pedidos ficam guardados por tanto tempo (o Electron: 24 h). */
export const REQUEST_KEEP_MS = 24 * 3600_000;
/** E no máximo tantos no arquivo. */
export const REQUESTS_MAX = 40;
/** No espelho, de quanto em quanto se confere se o arquivo do Electron mudou. */
export const MIRROR_EVERY_MS = 3000;
export const TOOLS = ['terminus_persona', 'terminus_open', 'terminus_close'];

const message = (e) => String(e?.message ?? e);

// ── O que é puro (do main.mjs, literal) ───────────────────────────────────────────────────────────

// uma tarefa rodando em segundo plano (um comando, um agente) morreria junto
// ("← 3 agents" no rodapé é a contagem das outras sessões, não trabalho em segundo plano: não conta)
const BACKGROUND_WORK = /\b\d+\s+(background|bash|shell)(e?s)?\b|\bbackground (task|shell|job|bash)(e?s)?\b|\brunning in (the )?background\b|\b(bash|shell)(e?s)? running\b/i;

/** Por que não fechar agora, pelo que a tela mostra (o `draftWhy` do Electron; null = pode). */
export function draftWhyOf(lines) {
  if (!Array.isArray(lines)) return 'não li a tela dela';
  if (lines.slice(-8).some((l) => BACKGROUND_WORK.test(l))) return 'com tarefa em segundo plano';
  const box = promptBox(lines);
  if (!box) return 'a caixa do prompt não está à vista';
  return boxIsEmpty(box) || ghostSuggestion(lines) ? null : 'com texto na caixa';
}

/** Por que não fechar o ajudante agora (null = pode): parado, sem pergunta, sem nada rodando. */
export async function helperKeepWhy(s, { now = Date.now(), screen = async () => null } = {}) {
  if (s.state === 'busy') return 'trabalhando';
  if (s.state === 'waiting' || s.pending) return 'esperando o dono';
  if (s.background || s.shells) return 'com shells em segundo plano';
  if (s.since && now - s.since < 8000) return 'acabou de parar (tente de novo em alguns segundos)';
  return s.agent ? null : draftWhyOf(await screen(s));
}

/** Os pedidos que esperam o clique, para o painel (o `leaderRequestsView` do Electron). */
export const requestsView = (list) =>
  (list ?? []).filter((r) => r.status === 'proposed' || r.status === 'opening').map((r) => ({ id: r.id, groupId: r.groupId, at: r.at, from: r.fromHandle, summary: requestSummary(r), task: r.task, reason: r.reason, temp: r.temp, status: r.status }));

/** O texto da pergunta aberta: a do cartão (o LeaderDecides); no AskUserQuestion, as perguntas dele. */
export function askOf(p) {
  const ask = [p && 'question' in p ? p.question : null, p && 'text' in p ? p.text : null].find((x) => typeof x === 'string' && !!x.trim()) ?? '';
  return ask || (p?.questions ?? []).map((q) => q?.question).filter(Boolean).join(' / ');
}

/** O grupo e o líder no ar de uma sessão que é membro (o LeaderDecides): null quando não cabe. */
export function toLeaderOf(snap, s) {
  const g = s?.group && !s.group.leader ? (snap?.automation?.groups ?? []).find((x) => x.id === s.group?.id) : null;
  const leader = g?.leader ? (snap?.sessions ?? []).find((x) => x.id === g.leader) : null;
  if (!g || !leader || leader.id === s.id) return null;
  return { g, leader };
}

/** O que vai ao líder, digitado (o PendingCard.tsx, literal). */
export const toLeaderText = (s, g, p) =>
  `[Terminus · pergunta de um membro] ${s.name}, do grupo “${g.name}”, perguntou ao dono: «${askOf(p).replace(/\s+/g, ' ').slice(0, 1500)}». Você é o líder: decida e responda a ele pelo terminus_send — ou, se for do dono, junte às suas perguntas para ele.`;

const parseList = (text) => {
  const d = JSON.parse(text);
  if (!Array.isArray(d)) throw new Error('formato desconhecido');
  return d;
};

// ── A parte ─────────────────────────────────────────────────────────────────────────────────────────

export function createLeader(svc, deps = {}) {
  const now = deps.now ?? (() => Date.now());
  const auto = automationPort(svc, now);
  const relay = relayPort(svc);
  const log = (line) => svc.log?.(`líder: ${line}`);
  let requests = [];
  let file = null;
  /** para que pasta (e que modo) o arquivo foi aberto */
  let fileFor = null;
  /** o tamanho e a data do arquivo da última leitura (o espelho relê quando muda) */
  let fileKey = null;
  let loading = null;
  /** as perguntas já levadas ao líder: `${sessionId}|${key}` */
  const asked = new Set();

  const owner = () => svc.mode?.mode === 'owner' && svc.mode.editable === true && svc.mode.writes === true;
  const customPersonas = () => svc.personas?.custom?.() ?? [];
  const sessions = () => svc.snap?.sessions ?? [];
  const join = (...p) => (svc.io?.join ? svc.io.join(...p) : p.join('/'));

  // ── o arquivo dos pedidos ─────────────────────────────────────────────────────────────────────
  const readOnly = (h) => ({ readTail: h.readTail, fileInfo: h.fileInfo, write: async () => { throw new Error('no espelho nada se grava'); } });

  /** Lê o pedidos-do-lider.json quando precisa: no dono, uma vez por pasta; no espelho, quando ele muda. */
  async function ensure() {
    const io = svc.io;
    const path = io?.paths?.leaderRequests;
    if (!io || !path) return false;
    const want = `${path}|${owner() ? 'owner' : 'mirror'}`;
    if (fileFor === want && owner()) return true;
    if (loading) return loading;
    loading = (async () => {
      try {
        const info = await io.fileInfo(path);
        const key = info ? `${info.size}|${info.mtime}` : 'none';
        if (fileFor === want && key === fileKey) return true;
        if (fileFor !== want) file = createJsonFile({ path, host: owner() ? io.fileHost : readOnly(io.fileHost), parse: parseList, serialize: (v) => JSON.stringify(v), empty: () => [], log: svc.log ?? (() => {}) });
        const r = await file.load();
        const list = r.ok && Array.isArray(r.value) ? r.value.filter((x) => x && typeof x === 'object' && now() - x.at < REQUEST_KEEP_MS) : null;
        if (list || fileFor !== want) requests = list ?? [];
        fileFor = want;
        fileKey = key;
        publish();
        return true;
      } catch (e) {
        log(`não li os pedidos (${message(e)})`);
        return false;
      } finally {
        loading = null;
      }
    })();
    return loading;
  }

  async function save() {
    requests = requests.filter((r) => now() - r.at < REQUEST_KEEP_MS).slice(-REQUESTS_MAX);
    publish();
    if (!owner() || !file) return;
    let r = await file.save(requests);
    // um escritor só (esta parte): o arquivo que mudou por fora perde para a memória, como no Electron
    if (r?.stale) r = await file.save(requests, { force: true });
    if (r?.error) log(`não gravei os pedidos (${r.error})`);
  }

  // ── o que pede você ───────────────────────────────────────────────────────────────────────────
  const leaderItems = () =>
    requestsView(requests).map((r) => ({ kind: 'leader', id: r.id, groupId: r.groupId, at: r.at, from: r.from, summary: r.summary, temp: r.temp, status: r.status, canAct: owner() }));

  function toLeaderItems(snap) {
    const out = [];
    const live = new Set();
    for (const s of snap?.sessions ?? []) {
      const p = s.pending;
      if (!p || p.kind === 'permission') continue;
      const hit = toLeaderOf(snap, s);
      if (!hit) continue;
      const key = `${s.id}|${p.key ?? ''}`;
      live.add(key);
      if (asked.has(key)) continue;
      out.push({ kind: 'to-leader', id: s.id, sessionId: s.id, key: p.key ?? null, groupId: hit.g.id, leaderId: hit.leader.id, name: s.name ?? null });
    }
    for (const k of [...asked]) if (!live.has(k)) asked.delete(k);
    return out;
  }

  function publish() {
    try {
      svc.attend?.('leader', leaderItems());
    } catch {}
    svc.tickNow?.();
  }

  // ── as ferramentas do líder ───────────────────────────────────────────────────────────────────
  /** O grupo que esta sessão lidera, ou a recusa dizendo quem lidera. */
  function leaderGroupOf(me) {
    const groups = auto.groups();
    const g = ledGroup(groups, me.id);
    if (g) return { g };
    const mine = groups.find((x) => x.members.some((m) => m.sessionId === me.id));
    if (!mine) return { error: 'esta sessão não está em nenhum grupo do Terminus' };
    const lead = mine.members.find((m) => m.sessionId === mine.leader);
    return { error: `só o líder do grupo usa esta ferramenta${lead ? `: peça ao líder, @${lead.peer ?? lead.handle}, pela terminus_send` : ' (o grupo está sem líder: o dono escolhe um no Terminus)'}` };
  }

  /** O membro do grupo pelo @nome. */
  function memberByRef(g, ref) {
    const hs = relayHandles(sessions(), auto.groups());
    const want = cleanRef(ref).toLowerCase();
    const m = g.members.find((x) => [hs.get(x.sessionId), x.peer, x.handle].some((h) => h && h.toLowerCase() === want));
    if (!m) return { error: `não há @${cleanRef(ref)} no grupo “${g.name}” (terminus_peers mostra quem está nele)` };
    return { m, s: sessions().find((x) => x.id === m.sessionId) ?? null, handle: hs.get(m.sessionId) ?? m.peer ?? m.handle };
  }

  /** Fecha o terminal de uma sessão: a aba dela no Terminus (`terminal.kill`). */
  async function closeTerminal(s) {
    const address = terminalOfSession(svc, s);
    if (!address) return { error: 'o terminal dele não está numa aba do Terminus' };
    if (typeof deps.kill !== 'function') return { error: 'sem como fechar o terminal' };
    return deps.kill(address);
  }

  const screenOf = async (s) => {
    const address = terminalOfSession(svc, s);
    return address ? await Promise.resolve(svc.io?.term?.screen(address)).catch(() => null) : null;
  };

  const leaderTools = {
    /** O que o líder vê no fim do terminus_peers: os pedidos dele e os ajudantes temporários abertos. */
    status(me) {
      if (!me) return null;
      const r = ledGroup(auto.groups(), me.id);
      if (!r) return null;
      const mine = requests.filter((x) => x.groupId === r.id);
      const word = { proposed: 'esperando o dono', opening: 'aprovado, abrindo', done: 'aberto', dropped: 'recusado pelo dono', failed: 'não abriu' };
      const lines = mine.slice(-5).map((x) => `- ${requestSummary(x)} — ${word[x.status] ?? x.status}${x.error ? ` (${x.error})` : ''}`);
      const temps = r.members.filter((m) => m.temp).map((m) => `@${m.peer ?? m.handle}`);
      const out = [];
      if (lines.length) out.push(`Os seus pedidos de terminal (24 h):\n${lines.join('\n')}`);
      if (temps.length) out.push(`Ajudantes temporários abertos: ${temps.join(', ')} — feche cada um com terminus_close quando ele entregar.`);
      return out.join('\n\n') || null;
    },

    async terminus_persona(me, args) {
      if (!owner()) return { error: T.mirror };
      const { g, error } = leaderGroupOf(me);
      if (error) return { error };
      const t = memberByRef(g, args?.to);
      if (t.error) return t;
      if (t.m.sessionId === me.id) return { error: 'a sua persona é a de líder: ela não troca' };
      const raw = String(args?.persona ?? '').trim().toLowerCase();
      const none = ['', 'nenhuma', 'none', 'sem'].includes(raw);
      const p = none ? null : memberPersonas(customPersonas()).find((x) => x.id === raw);
      if (!none && !p) return { error: `não há a persona ${raw} (as que valem: ${memberPersonas(customPersonas()).map((x) => x.id).join(', ')})` };
      if ((t.m.persona ?? null) === (p?.id ?? null)) return { ok: true, text: `@${t.handle} já está ${p ? `com a persona ${p.title}` : 'sem persona'}.` };
      try {
        auto.apply('group.save', { ...g, members: g.members.map((x) => (x.sessionId === t.m.sessionId ? { ...x, persona: p?.id ?? null } : x)), announce: false });
      } catch (e) {
        return { error: message(e) };
      }
      log(`${me.name} deu a @${t.handle} ${p ? `a persona ${p.id}` : 'nenhuma persona'}`);
      return { ok: true, text: p ? `@${t.handle} agora é ${p.title}: a persona vai ao terminal dele agora.` : `@${t.handle} ficou sem persona.` };
    },

    async terminus_open(me, args) {
      if (!owner()) return { error: T.mirror };
      const { g, error } = leaderGroupOf(me);
      if (error) return { error };
      await ensure();
      const pending = requests.filter((x) => x.groupId === g.id && (x.status === 'proposed' || x.status === 'opening')).length;
      const helpers = g.members.filter((m) => m.temp).length;
      const r = parseOpenRequest(args, { group: g, personas: customPersonas(), pending, helpers });
      if (r.error) return { error: r.error };
      const hs = relayHandles(sessions(), auto.groups());
      const at = now();
      const req = { id: `r${at.toString(36)}${Math.random().toString(36).slice(2, 5)}`, at, groupId: g.id, groupName: g.name, from: me.id, fromHandle: hs.get(me.id) ?? me.name, status: 'proposed', error: null, ...r.request };
      requests.push(req);
      await save();
      try {
        deps.notify?.({ title: T.requestTitle(g.name), body: `${requestSummary(req)} — ${req.reason}` });
      } catch {}
      log(`${me.name} pediu ${requestSummary(req)} no grupo ${g.name}`);
      return { ok: true, text: `Pedido feito ao dono: ${requestSummary(req)}. Ele aprova num cartão do Terminus; quando o terminal abrir, entra no grupo e recebe a tarefa em seu nome. O andamento aparece no fim do terminus_peers. Enquanto isso, siga com o grupo que você tem.` };
    },

    async terminus_close(me, args) {
      if (!owner()) return { error: T.mirror };
      const { g, error } = leaderGroupOf(me);
      if (error) return { error };
      const t = memberByRef(g, args?.to);
      if (t.error) return t;
      if (t.m.sessionId === me.id) return { error: 'o líder não se fecha por aqui' };
      if (!t.m.temp) return { error: `@${t.handle} é um membro fixo do grupo: só os ajudantes temporários fecham por aqui (para os outros, fale com o dono)` };
      const summary = String(args?.resumo ?? '').trim();
      if (summary.length < 30) return { error: 'resumo: o que ele fez, onde está o resultado e o que falta — é o contexto que fica salvo' };
      if (t.s) {
        const why = await helperKeepWhy(t.s, { now: now(), screen: screenOf });
        if (why) return { error: `@${t.handle} está ${why}: feche quando ele parar` };
      }
      // a nota de contexto, antes de fechar
      const at = now();
      const persona = personaById(t.m.persona, customPersonas());
      const messages = relay
        .timeline(g.id, 200)
        .filter((x) => x.from === t.m.sessionId)
        .slice(-3)
        .map((x) => ({ to: x.toHandle, at: new Date(x.at).toLocaleString('pt-BR'), text: x.text }));
      const io = svc.io;
      const base = io?.paths?.contexts;
      if (!io || !base) return { error: `não gravei o contexto (${T.notReady}): nada foi fechado` };
      const dir = join(base, relaySlug(g.name) || g.id);
      const file = join(dir, contextFileName({ at, persona: t.m.persona ?? 'ajudante', member: t.handle }));
      try {
        const text = contextNote({ group: g.name, member: t.handle, persona: persona?.title ?? null, agent: t.m.agent ?? 'claude', sessionId: t.m.sessionId, summary, by: relayHandles(sessions(), auto.groups()).get(me.id) ?? me.name, at, messages, cwd: t.s?.cwd ?? null });
        // o writeTextFile cria a pasta; um arquivo do mesmo minuto é trocado, como o writeFileSync dele
        await io.fileHost.write(file, text, await io.readText(file));
      } catch (e) {
        return { error: `não gravei o contexto (${message(e)}): nada foi fechado` };
      }
      // sai do grupo (sem o adeus digitado: o terminal vai fechar) e fecha
      try {
        auto.apply('group.save', { ...g, members: g.members.filter((x) => x.sessionId !== t.m.sessionId), announce: false });
        for (const j of auto.jobs().filter((x) => x.sessionId === t.m.sessionId)) auto.apply('job.cancel', { id: j.id });
      } catch (e) {
        log(`${t.handle} não saiu do grupo ${g.name} (${message(e)})`);
      }
      let closed = !t.s;
      if (t.s) {
        const r = await Promise.resolve(closeTerminal(t.s)).catch((e) => ({ error: message(e) }));
        closed = !!r?.ok;
        if (r?.error) log(`não fechei ${t.s.name} (${r.error})`);
      }
      log(`${me.name} fechou o ajudante ${t.handle} do grupo ${g.name}; contexto em ${file}`);
      return {
        ok: true,
        text: `${closed ? `@${t.handle} saiu do grupo e o terminal foi fechado.` : `@${t.handle} saiu do grupo, mas o terminal não fechou: o dono fecha à mão.`} O contexto ficou em ${file} (o seu resumo, as últimas mensagens dele e o jeito de reabrir a conversa).`,
      };
    },
  };

  /** O clique do dono no cartão do pedido: abrir (o membro novo) ou recusar. */
  async function leaderRequestOp(op, id) {
    await ensure();
    if (!owner()) return { error: T.mirrorDecide };
    const req = requests.find((x) => x.id === id);
    if (!req) return { error: 'o pedido não existe mais' };
    if (req.status !== 'proposed') return { error: 'este pedido já foi decidido' };
    if (op === 'drop') {
      req.status = 'dropped';
      await save();
      log(`o dono recusou ${requestSummary(req)} (${req.groupName})`);
      return { ok: true };
    }
    if (op !== 'do') return { error: 'pedido desconhecido' };
    req.status = 'opening';
    await save();
    const open = svc.members?.newMember;
    const r = typeof open === 'function'
      ? await Promise.resolve(open({ groupId: req.groupId, agent: req.agent, model: req.model, effort: req.effort, persona: req.persona, temp: req.temp, task: req.task, from: req.from })).catch((e) => ({ error: message(e) }))
      : { error: 'a parte dos membros novos não está ligada' };
    req.status = r?.ok ? 'done' : 'failed';
    req.error = r?.ok ? null : (r?.error ?? 'não abriu');
    await save();
    return r?.ok ? { ok: true } : { error: req.error };
  }

  /** "Levar ao líder": a pergunta de um membro vai ao líder, pela fila de mensagens (`session.message`). */
  function askLeader({ sessionId } = {}) {
    const snap = svc.snap;
    const s = (snap?.sessions ?? []).find((x) => x.id === sessionId);
    const p = s?.pending;
    if (!s || !p) return { error: 'a pergunta não está mais aberta' };
    const hit = toLeaderOf(snap, s);
    if (!hit) return { error: 'o líder do grupo não está no ar' };
    try {
      auto.apply('session.message', { sessionId: hit.leader.id, text: toLeaderText(s, hit.g, p) });
    } catch (e) {
      return { error: message(e) };
    }
    asked.add(`${s.id}|${p.key ?? ''}`);
    try {
      svc.attend?.('to-leader', toLeaderItems(snap));
    } catch {}
    log(`a pergunta de ${s.name} foi levada ao líder do grupo ${hit.g.name}`);
    return { ok: true };
  }

  svc.on('snapshot', (snap) => {
    if (!snap) return;
    snap.leaderRequests = requestsView(requests);
    try {
      svc.attend?.('leader', leaderItems());
      svc.attend?.('to-leader', toLeaderItems(snap));
    } catch (e) {
      log(message(e));
    }
  });
  svc.on('engine', () => {
    // outras pastas: os pedidos são os de lá (lidos pela fila da anfitriã)
    fileFor = null;
    fileKey = null;
    requests = [];
    svc.request?.('leader.requests')?.catch?.(() => null);
  });
  // no espelho, os pedidos do Electron mudam por fora
  svc.every(MIRROR_EVERY_MS, async () => {
    if (!owner()) await ensure();
  }, 'pedidos do líder');

  svc.handle('leader.request', (p) => leaderRequestOp(String(p?.op ?? ''), String(p?.id ?? '')));
  svc.handle('leader.ask', (p) => askLeader(p ?? {}));
  svc.handle('leader.requests', async () => {
    await ensure();
    return requestsView(requests);
  });
  // a prova chama a ferramenta como se viesse do correio (sem o G3): só com `test: true`
  svc.handle('leader.tool', async (p) => {
    const { tool, from, args } = p ?? {};
    if (svc.mode?.test !== true) return { error: 'só nas provas (test: true no config.json)' };
    if (!TOOLS.includes(tool) && tool !== 'status') return { error: `ferramenta desconhecida: ${tool}` };
    const me = sessions().find((s) => s.id === from);
    if (!me) return { error: 'a sessão que pede não está no retrato' };
    return tool === 'status' ? { ok: true, text: leaderTools.status(me) } : leaderTools[tool](me, args ?? {});
  });

  svc.leader = leaderTools;
  return { leaderTools, leaderRequestOp, askLeader, ensure, requests: () => requests };
}
