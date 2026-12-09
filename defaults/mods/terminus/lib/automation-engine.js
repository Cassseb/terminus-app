// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/automation-engine.mjs, c2601d8), sem mudar a lógica.
// Só os imports apontam para .js.
// Terminus: usa setTimeout/clearTimeout (gravar em 3 s): o serviço do mod instala os dele em globalThis (3.5 do desenho). A leitura e a gravação vão pelo adaptador lib/automation-store.js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// O motor dos gatilhos e dos grupos. A cada retrato avalia os gatilhos; o que
// disparou vira ação na fila (automático) ou um aviso com botão (pedir
// confirmação). A fila roda uma ação por vez, só quando a sessão está pronta:
// nunca com uma pergunta aberta, e comandos só com ela parada. Tudo — gatilhos,
// grupos, o que já disparou, a fila e os avisos — vai para o disco.
import {
  METRICS,
  evaluateTriggers,
  pruneFired,
  normalizeTrigger,
  normalizeGroup,
  normalizeSessionAction,
  effortsFor,
  announcement,
  leaderCommand,
  farewell,
  describeTrigger,
  actionLabel,
  fmtMetric,
  groupRoster,
  metricValue,
  sessionsInScope,
  triggerSessions,
  newId,
} from './automation.js';
import { needsIdle } from './actions.js';
import { loadAutomations, saveAutomations } from './automation-store.js';
import { personaById, personaMessage } from './personas.js';
import { leaderOf, linkNotice, linksOf, normalizeLink } from './links.js';

const RETRY_MS = 8_000;
const JOB_TTL_MS = 2 * 3600e3;
const NOTICE_TTL_MS = 24 * 3600e3;
// Registro de sessão some por instantes (o Claude Code regrava o arquivo):
// só depois disso a sessão conta como fechada.
const GONE_MS = 10 * 60_000;

const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs.at(-1)}`);
const sameAction = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * @param {{
 *   file: string,
 *   log: (line: string) => void,
 *   run: (session: any, action: any, job?: any) => Promise<any>,
 *   emit: (events: any[]) => void,
 *   notify?: (title: string, body: string) => void,
 *   changed: () => void,
 * }} deps
 */
export function createAutomation({ file, log, run, emit, notify, changed, personas = () => [] }) {
  const data = loadAutomations(file, log);
  let running = false;
  let saveTimer = null;

  const saveNow = () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      saveAutomations(file, data);
    } catch (e) {
      log(`automações: não consegui gravar: ${e.message}`);
    }
  };
  // O registro de disparos muda a cada tique; o que você cria grava na hora.
  const saveSoon = () => {
    if (!saveTimer) saveTimer = setTimeout(saveNow, 3000);
  };

  const nameOf = (snap, id) => snap?.sessions.find((s) => s.id === id)?.name ?? 'sessão';
  const ctxOf = (snap) => ({ groups: data.groups, sessions: snap?.sessions ?? [], windows: snap?.limits.windows ?? [] });

  function enqueue(job, now) {
    if (data.jobs.some((j) => j.sessionId === job.sessionId && sameAction(j.action, job.action))) return false;
    data.jobs.push({ id: newId('j', now), createdAt: now, tries: 0, nextAt: now, reason: null, lastSeen: now, ...job });
    return true;
  }

  function jobLabel(j) {
    if (j.source?.kind === 'group') {
      const g = data.groups.find((x) => x.id === j.source.groupId);
      const name = g ? `“${g.name}”` : '';
      if (j.source.what === 'command') return `comando geral do grupo ${name}`;
      if (j.source.what === 'farewell') return `aviso de saída do grupo ${name}`;
      if (j.source.what === 'link') return `aviso da ligação do grupo ${name}`;
      return `aviso do grupo ${name}`;
    }
    if (j.source?.kind === 'manual' && j.source.what === 'message') return `sua mensagem “${String(j.action.text ?? '').slice(0, 50)}${String(j.action.text ?? '').length > 50 ? '…' : ''}”`;
    if (j.source?.kind === 'manual' && j.source.what === 'command') return `seu comando ${j.action.command}`;
    return actionLabel(j.action);
  }

  /** O retrato chegou: vê o que disparou. */
  function evaluate(snap, now) {
    if (!snap) return;
    const r = evaluateTriggers({ triggers: data.triggers, groups: data.groups, snap, fired: data.fired, now });
    const pruned = pruneFired(r.fired, { triggers: data.triggers, liveIds: snap.sessions.map((s) => s.id), now });
    const firedChanged = JSON.stringify(pruned) !== JSON.stringify(data.fired);
    data.fired = pruned;
    const events = [];
    for (const { trigger: t, hits } of r.firings) {
      const names = hits.filter((h) => h.sessionId).map((h) => nameOf(snap, h.sessionId));
      const value = fmtMetric(t.metric, hits[0].value);
      data.lastFired[t.id] = { at: now, sessions: names, value: hits[0].value };
      const title = `${METRICS[t.metric].short} chegou a ${value}${names.length ? ` em ${list(names)}` : ''}`;
      log(`gatilho ${t.id}: ${title} → ${actionLabel(t.action)}${t.auto ? ' (automático)' : ''}`);
      if (t.action.kind === 'notify') {
        events.push({ kind: 'auto', level: 'info', title, body: describeTrigger(t, ctxOf(snap)), at: now });
        notify?.(title, describeTrigger(t, ctxOf(snap)));
        continue;
      }
      if (t.auto) {
        for (const h of hits) enqueue({ sessionId: h.sessionId, action: t.action, source: { kind: 'trigger', triggerId: t.id, value: h.value } }, now);
        events.push({ kind: 'auto', level: 'info', title, body: `${actionLabel(t.action)} — assim que a sessão estiver pronta`, at: now });
      } else {
        // Um aviso por gatilho (29/09: "apareceu 3 vezes"): a sessão que chega
        // depois — uma que abriu, uma que voltou — entra no aviso que já espera
        // você, sem outro aviso nem outro som.
        const open = data.notices.find((n) => n.triggerId === t.id);
        const fresh = hits.map((h) => ({ sessionId: h.sessionId, value: h.value }));
        if (open) {
          for (const h of fresh) if (!open.hits.some((x) => x.sessionId === h.sessionId)) open.hits.push(h);
        } else {
          data.notices.push({ id: newId('n', now), triggerId: t.id, hits: fresh, at: now });
          events.push({ kind: 'auto', level: 'ask', title, body: `${actionLabel(t.action)}? Confirme no aviso.`, at: now });
        }
      }
    }
    // Aviso de um dia atrás não é mais decisão de agora. E o aviso cujas
    // sessões fecharam todas (há 3 min — o registro some por instantes) sai:
    // rodá-lo dava "as sessões deste aviso fecharam" (29/09).
    const before = data.notices.length;
    for (const n of data.notices) {
      const ids = n.hits.map((h) => h.sessionId).filter(Boolean);
      if (!ids.length || ids.some((id) => snap.sessions.some((s) => s.id === id))) delete n.goneSince;
      else n.goneSince ??= now;
    }
    data.notices = data.notices.filter((n) => now - n.at < NOTICE_TTL_MS && data.triggers.some((t) => t.id === n.triggerId) && !(n.goneSince && now - n.goneSince > 3 * 60_000));
    if (r.firings.length || data.notices.length !== before) saveNow();
    else if (firedChanged) saveSoon();
    if (events.length) emit(events);
  }

  function finish(job, result, snap, now) {
    data.jobs = data.jobs.filter((j) => j.id !== job.id);
    const who = nameOf(snap, job.sessionId);
    const label = jobLabel(job);
    if (result.ok) {
      const extra = result.confirmed ? ' (o cache do prompt foi refeito)' : result.unchanged ? ' (já estava assim)' : '';
      emit([{ kind: 'auto', level: 'ok', sessionId: job.sessionId, title: `Feito em ${who}`, body: `${label}${extra}`, at: now }]);
      log(`ação ok em ${who}: ${label}${extra}`);
    } else {
      emit([{ kind: 'auto', level: 'error', sessionId: job.sessionId, title: `Não consegui em ${who}`, body: `${label}: ${result.error}`, at: now }]);
      log(`ação falhou em ${who}: ${label}: ${result.error}`);
    }
    saveNow();
  }

  /** Roda a próxima ação que pode rodar. Uma por vez. */
  async function runJobs(snap) {
    if (running || !snap || !data.jobs.length) return;
    const now = Date.now();
    for (const j of [...data.jobs]) {
      const s = snap.sessions.find((x) => x.id === j.sessionId);
      if (s) j.lastSeen = now;
      if (now - j.createdAt > JOB_TTL_MS) finish(j, { error: 'ficou 2 horas sem a sessão ficar pronta' }, snap, now);
      else if (!s && now - (j.lastSeen ?? j.createdAt) > GONE_MS) finish(j, { error: 'a sessão fechou' }, snap, now);
    }
    let reasonChanged = false;
    const job = data.jobs.find((j) => {
      const s = snap.sessions.find((x) => x.id === j.sessionId);
      if (!s || j.nextAt > now) return false;
      let reason = null;
      if (s.state === 'waiting') reason = 'esperando uma resposta sua';
      else if (needsIdle(j.action) && s.state === 'busy') reason = 'espera a sessão terminar o que está fazendo';
      if (reason !== j.reason && reason) {
        j.reason = reason;
        reasonChanged = true;
      }
      return !reason;
    });
    if (reasonChanged) changed();
    if (!job) return;
    running = true;
    const s = snap.sessions.find((x) => x.id === job.sessionId);
    try {
      job.tries += 1;
      const r = await run(s, job.action, job);
      if (r?.retry) {
        job.reason = r.reason || 'o terminal não estava pronto';
        job.nextAt = Date.now() + RETRY_MS;
        saveSoon();
      } else finish(job, r?.ok ? r : { error: r?.error || 'sem resposta' }, snap, Date.now());
    } catch (e) {
      finish(job, { error: e.message }, snap, Date.now());
    } finally {
      running = false;
      changed();
    }
  }

  /** A persona do membro, digitada no terminal dele; sem persona, o aviso de que ela saiu. */
  function personaTo(m, now, groupId) {
    const p = m.persona ? personaById(m.persona, personas()) : null;
    const text = p ? personaMessage(p, m.agent ?? 'claude') : '[Terminus · a sua persona] Você não tem mais uma persona no grupo: volte ao seu jeito normal de trabalhar. Responda apenas “ok”.';
    if (text) enqueue({ sessionId: m.sessionId, action: { kind: 'text', text }, source: { kind: 'group', groupId, what: 'persona' } }, now);
  }

  function announceTo(group, memberIds, now) {
    let n = 0;
    for (const id of memberIds) {
      const text = announcement(group, id);
      if (text && enqueue({ sessionId: id, action: { kind: 'text', text }, source: { kind: 'group', groupId: group.id, what: 'announce' } }, now)) n += 1;
    }
    return n;
  }

  /** O aviso da ligação ao líder de cada lado que está no ar. */
  function linkTell(kind, l, sessions, now) {
    const ga = data.groups.find((g) => g.id === l.a);
    const gb = data.groups.find((g) => g.id === l.b);
    if (!ga || !gb) return;
    for (const [mine, other] of [
      [ga, gb],
      [gb, ga],
    ]) {
      const lead = leaderOf(mine);
      if (!lead || !sessions.some((s) => s.id === lead)) continue;
      const otherLead = other.members.find((m) => m.sessionId === leaderOf(other));
      const text = linkNotice(kind, mine, other, l.mode, otherLead ? (otherLead.peer ?? otherLead.handle) : null);
      enqueue({ sessionId: lead, action: { kind: 'text', text }, source: { kind: 'group', groupId: mine.id, what: 'link' } }, now);
    }
  }

  /** O que a tela pede (criar, editar, apagar, rodar). */
  function apply(op, p, snap, now) {
    const sessions = snap?.sessions ?? [];
    switch (op) {
      case 'trigger.save': {
        const prev = data.triggers.find((t) => t.id === p.id);
        const t = normalizeTrigger({ ...p, createdAt: prev?.createdAt }, now);
        if (prev) {
          data.triggers = data.triggers.map((x) => (x.id === t.id ? t : x));
          // mudou a regra: o que já tinha disparado vale de novo
          if (prev.metric !== t.metric || prev.threshold !== t.threshold || JSON.stringify(prev.scope) !== JSON.stringify(t.scope) || prev.windowId !== t.windowId) {
            for (const k of Object.keys(data.fired)) if (k.startsWith(`${t.id}|`)) delete data.fired[k];
          }
        } else data.triggers.push(t);
        saveNow();
        return { id: t.id };
      }
      case 'trigger.toggle': {
        const t = data.triggers.find((x) => x.id === p.id);
        if (!t) throw new Error('o gatilho não existe mais');
        t.enabled = !!p.enabled;
        t.updatedAt = now;
        saveNow();
        return {};
      }
      case 'trigger.delete': {
        data.triggers = data.triggers.filter((t) => t.id !== p.id);
        data.notices = data.notices.filter((n) => n.triggerId !== p.id);
        data.jobs = data.jobs.filter((j) => !(j.source?.kind === 'trigger' && j.source.triggerId === p.id));
        for (const k of Object.keys(data.fired)) if (k.startsWith(`${p.id}|`)) delete data.fired[k];
        delete data.lastFired[p.id];
        saveNow();
        return {};
      }
      case 'group.save': {
        const prev = data.groups.find((g) => g.id === p.id);
        const g = normalizeGroup({ ...p, createdAt: prev?.createdAt, color: p.color ?? prev?.color, view: p.view ?? prev?.view }, now, sessions);
        // Uma sessão, um grupo: em dois, ela receberia dois papéis e dois líderes.
        for (const m of g.members) {
          const other = data.groups.find((x) => x.id !== g.id && x.members.some((y) => y.sessionId === m.sessionId));
          if (other) throw new Error(`“${m.title ?? m.peer}” já está no grupo “${other.name}”`);
        }
        let announced = 0;
        if (prev) {
          data.groups = data.groups.map((x) => (x.id === g.id ? g : x));
          const removed = prev.members.filter((m) => !g.members.some((x) => x.sessionId === m.sessionId));
          for (const m of removed) {
            enqueue({ sessionId: m.sessionId, action: { kind: 'text', text: farewell(prev, m.sessionId) }, source: { kind: 'group', groupId: g.id, what: 'farewell' } }, now);
          }
          const roster = (x) => JSON.stringify([x.name, x.leader, x.members.map((m) => m.sessionId).sort()]);
          if (p.announce !== false && roster(prev) !== roster(g)) announced = announceTo(g, g.members.map((m) => m.sessionId), now);
          // a persona que mudou vai ao terminal na hora (o Codex e o agy não têm os ganchos do papel)
          for (const m of g.members) {
            const before = prev.members.find((x) => x.sessionId === m.sessionId);
            if (before && (before.persona ?? null) !== (m.persona ?? null)) personaTo(m, now, g.id);
          }
        } else {
          data.groups.push(g);
          if (p.announce !== false) announced = announceTo(g, g.members.map((m) => m.sessionId), now);
        }
        // quem entrou já com persona recebe a dela
        for (const m of g.members) if (m.persona && !prev?.members.some((x) => x.sessionId === m.sessionId)) personaTo(m, now, g.id);
        saveNow();
        return { id: g.id, announced };
      }
      case 'group.view': {
        // aberto, resumido ou oculto no painel (09/11): só a aparência, sem aviso a ninguém
        // um grupo ({ id }) ou vários de uma vez ({ ids }: "resumir todos")
        const list = data.groups.filter((x) => (Array.isArray(p.ids) ? p.ids : [p.id]).includes(x.id));
        if (!list.length) throw new Error('o grupo não existe mais');
        for (const x of list) {
          if (p.view === 'compact' || p.view === 'hidden') x.view = p.view;
          else delete x.view;
        }
        saveNow();
        return {};
      }
      case 'link.save': {
        // ligar dois grupos (09/11): cada um segue com o seu líder; o correio passa a cruzar
        data.links = data.links ?? [];
        const l = normalizeLink(p, data.groups, data.links, now, newId);
        const prev = data.links.find((x) => x.id === l.id);
        if (prev && prev.mode === l.mode) return { id: l.id };
        data.links = prev ? data.links.map((x) => (x.id === l.id ? l : x)) : [...data.links, l];
        linkTell('on', l, sessions, now);
        saveNow();
        return { id: l.id };
      }
      case 'link.delete': {
        const l = (data.links ?? []).find((x) => x.id === p.id);
        if (!l) return {};
        data.links = data.links.filter((x) => x.id !== p.id);
        linkTell('off', l, sessions, now);
        saveNow();
        return {};
      }
      case 'group.announce': {
        const g = data.groups.find((x) => x.id === p.id);
        if (!g) throw new Error('o grupo não existe mais');
        const online = g.members.filter((m) => sessions.some((s) => s.id === m.sessionId)).map((m) => m.sessionId);
        const n = announceTo(g, online, now);
        saveNow();
        return { announced: n };
      }
      case 'group.command': {
        const g = data.groups.find((x) => x.id === p.id);
        if (!g) throw new Error('o grupo não existe mais');
        if (!g.leader) throw new Error('o grupo não tem líder: escolha um para mandar o comando geral');
        if (!sessions.some((s) => s.id === g.leader)) throw new Error('o líder está fora do ar');
        const text = leaderCommand(g, p.text);
        if (!text) throw new Error('escreva o comando');
        // Comando geral repete de propósito: cada envio é um pedido novo.
        data.jobs.push({ id: newId('j', now), createdAt: now, tries: 0, nextAt: now, reason: null, lastSeen: now, sessionId: g.leader, action: { kind: 'text', text }, source: { kind: 'group', groupId: g.id, what: 'command' } });
        saveNow();
        return {};
      }
      case 'group.delete': {
        const g = data.groups.find((x) => x.id === p.id);
        if (!g) return {};
        if (p.notify) {
          for (const m of g.members) {
            if (sessions.some((s) => s.id === m.sessionId)) enqueue({ sessionId: m.sessionId, action: { kind: 'text', text: farewell(g, m.sessionId) }, source: { kind: 'group', groupId: g.id, what: 'farewell' } }, now);
          }
        }
        data.groups = data.groups.filter((x) => x.id !== p.id);
        // as ligações dele acabam junto
        data.links = (data.links ?? []).filter((l) => l.a !== p.id && l.b !== p.id);
        // avisos de entrada ainda na fila não fazem mais sentido
        data.jobs = data.jobs.filter((j) => !(j.source?.kind === 'group' && j.source.groupId === p.id && j.source.what === 'announce'));
        saveNow();
        return {};
      }
      case 'notice.run': {
        const n = data.notices.find((x) => x.id === p.id);
        if (!n) throw new Error('o aviso já foi resolvido');
        const t = data.triggers.find((x) => x.id === n.triggerId);
        if (!t) throw new Error('o gatilho não existe mais');
        let queued = 0;
        for (const h of n.hits) {
          if (h.sessionId && sessions.some((s) => s.id === h.sessionId)) {
            if (enqueue({ sessionId: h.sessionId, action: t.action, source: { kind: 'trigger', triggerId: t.id, value: h.value } }, now)) queued += 1;
          }
        }
        data.notices = data.notices.filter((x) => x.id !== p.id);
        saveNow();
        if (!queued) throw new Error('as sessões deste aviso fecharam');
        return { queued };
      }
      case 'notice.dismiss': {
        data.notices = data.notices.filter((x) => x.id !== p.id);
        saveNow();
        return {};
      }
      case 'job.cancel': {
        data.jobs = data.jobs.filter((j) => j.id !== p.id);
        saveNow();
        return {};
      }
      case 'session.message': {
        // A mensagem direta para uma sessão (29/09: "mandar um recado sem
        // esperar ela perguntar"): pela fila, esperando a pergunta que ela
        // tiver aberta; com ela trabalhando, entra na fila do Claude Code.
        const s = sessions.find((x) => x.id === p.sessionId);
        if (!s) throw new Error('a sessão não está mais aberta');
        if (s.agent && s.agent !== 'codex' && s.agent !== 'agy') throw new Error('a mensagem direta vai às sessões do Claude Code, do Codex e do Antigravity');
        const text = String(p.text ?? '').trim().slice(0, 4000);
        if (!text) throw new Error('escreva a mensagem');
        // cada envio é um pedido novo (como o comando geral)
        data.jobs.push({ id: newId('j', now), createdAt: now, tries: 0, nextAt: now, reason: null, lastSeen: now, sessionId: s.id, action: { kind: 'text', text }, source: { kind: 'manual', what: 'message' } });
        saveNow();
        return {};
      }
      case 'session.command': {
        // Um comando de barra numa sessão (02/10, a proposta do assistente que
        // o usuário confirma): a mesma fila dos gatilhos, esperando ela parar.
        const s = sessions.find((x) => x.id === p.sessionId);
        if (!s) throw new Error('a sessão não está mais aberta');
        if (s.agent) throw new Error('o comando de barra vai só às sessões do Claude Code');
        const c = String(p.command ?? '').trim();
        if (!c.startsWith('/') || c.length < 2) throw new Error('o comando começa com / (ex.: /compact)');
        data.jobs.push({ id: newId('j', now), createdAt: now, tries: 0, nextAt: now, reason: null, lastSeen: now, sessionId: s.id, action: { kind: 'command', command: c.slice(0, 500) }, source: { kind: 'manual', what: 'command' } });
        saveNow();
        return {};
      }
      case 'session.action': {
        // Trocar modelo e esforço pelo notch, numa sessão ou em várias: pela
        // mesma fila das ações de gatilho — só nesta sessão (o padrão das
        // novas não muda), esperando a sessão parar, nunca por cima de uma
        // pergunta nem do seu rascunho.
        let ids = [...new Set(Array.isArray(p.sessionIds) ? p.sessionIds : [])].filter((id) => sessions.some((s) => s.id === id));
        if (!ids.length) throw new Error('escolha ao menos uma sessão aberta');
        const targetSessions = sessions.filter((s) => ids.includes(s.id));
        const isAgy = targetSessions.length > 0 && targetSessions.every((s) => s.agent === 'agy');
        const action = normalizeSessionAction(p.action, isAgy ? 'agy' : null);
        // Só o esforço: fica de fora a sessão cujo modelo não tem aquele
        // esforço (o Haiku do Claude não tem nenhum), e a resposta diz quem.
        const skipped = [];
        if (action.kind === 'effort') {
          ids = ids.filter((id) => {
            const s = sessions.find((x) => x.id === id);
            const ok = effortsFor(s?.model?.family ?? 'other', s?.agent).includes(action.effort);
            if (!ok) skipped.push(s?.name ?? id);
            return ok;
          });
          if (!ids.length) throw new Error(`nenhuma das sessões escolhidas tem esforço ${action.effort} no modelo que usa`);
        }
        let queued = 0;
        for (const id of ids) {
          // o pedido novo substitui o do mesmo tipo que ainda não rodou
          data.jobs = data.jobs.filter((j) => !(j.sessionId === id && j.source?.kind === 'manual' && j.action.kind === action.kind));
          if (enqueue({ sessionId: id, action, source: { kind: 'manual' } }, now)) queued += 1;
        }
        saveNow();
        return { queued, skipped };
      }
      default:
        throw new Error(`operação desconhecida: ${op}`);
    }
  }

  /** A parte das automações no retrato, já com frases e valores de agora. */
  function view(snap, now) {
    const ctx = ctxOf(snap);
    const sessions = snap?.sessions ?? [];
    return {
      triggers: data.triggers.map((t) => {
        const covered = triggerSessions(t, sessions, data.groups);
        const global = METRICS[t.metric]?.kind === 'window';
        const live = global
          ? (() => {
              const v = covered.length || t.scope?.kind === 'all' ? metricValue(t, sessions[0] ?? {}, snap, now) : null;
              return v ? [{ sessionId: null, name: null, value: v.value, over: v.value >= t.threshold }] : [];
            })()
          : covered
              .map((s) => {
                const v = metricValue(t, s, snap, now);
                return v ? { sessionId: s.id, name: s.name, value: v.value, over: v.value >= t.threshold } : null;
              })
              .filter(Boolean);
        return { ...t, text: describeTrigger(t, ctx), live, lastFired: data.lastFired[t.id] ?? null };
      }),
      groups: data.groups.map((g) => ({
        ...g,
        // os grupos ligados a este (09/11), com o nome e a cor de cada um
        links: linksOf(g.id, data.links).flatMap((l) => {
          const o = data.groups.find((x) => x.id === l.groupId);
          return o ? [{ ...l, name: o.name, color: o.color }] : [];
        }),
        roster: groupRoster(g, sessions).map((m) => ({
          sessionId: m.sessionId,
          peer: m.peer ?? null,
          handle: m.handle ?? null,
          agent: m.agent ?? m.session?.agent ?? null,
          name: m.session?.name ?? m.title ?? m.peer ?? m.handle,
          online: !!m.session,
          state: m.session?.state ?? null,
          leader: m.leader,
        })),
      })),
      notices: data.notices.map((n) => {
        const t = data.triggers.find((x) => x.id === n.triggerId);
        return {
          id: n.id,
          triggerId: n.triggerId,
          at: n.at,
          title: t ? `${METRICS[t.metric]?.short ?? ''} chegou a ${fmtMetric(t.metric, n.hits[0]?.value)}` : 'Gatilho',
          text: t ? describeTrigger(t, ctx) : '',
          action: t ? actionLabel(t.action) : '',
          sessions: n.hits.filter((h) => h.sessionId).map((h) => ({ id: h.sessionId, name: nameOf(snap, h.sessionId), value: fmtMetric(t?.metric, h.value), online: sessions.some((s) => s.id === h.sessionId) })),
        };
      }),
      jobs: data.jobs.map((j) => ({ id: j.id, sessionId: j.sessionId, label: jobLabel(j), reason: j.reason, createdAt: j.createdAt, tries: j.tries })),
    };
  }

  /** O grupo e a fila de cada sessão, para a linha dela no painel. */
  function annotate(snap) {
    for (const s of snap.sessions) {
      const g = data.groups.find((x) => x.members.some((m) => m.sessionId === s.id));
      const me = g?.members.find((m) => m.sessionId === s.id);
      // quem lidera tem a persona de líder (19/10)
      const persona = g && (g.leader === s.id || g.members.length === 1) ? 'lider' : me?.persona;
      s.group = g ? { id: g.id, name: g.name, color: g.color, leader: g.leader === s.id, ...(persona ? { persona } : {}), ...(me?.temp ? { temp: true } : {}) } : null;
      s.queue = data.jobs.filter((j) => j.sessionId === s.id).map((j) => ({ id: j.id, label: jobLabel(j), reason: j.reason }));
    }
  }

  /** A importação de uma configuração (config-io.mjs): os gatilhos e os grupos já somados. */
  function replaceConfig({ triggers, groups }) {
    data.triggers = triggers;
    data.groups = groups;
    data.links = (data.links ?? []).filter((l) => groups.some((g) => g.id === l.a) && groups.some((g) => g.id === l.b));
    saveNow();
    changed();
  }

  return { evaluate, runJobs, apply, view, annotate, replaceConfig, flush: saveNow, get data() { return data; } };
}
