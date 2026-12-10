// Terminus · o miolo da parte `updates` (pacote S3): o resumo dos grupos (as Atualizações) — o `updateMembers`, o
// `runGroupUpdate`, o `tickUpdates` e o `groupUpdateView` do main.mjs do Terminus em Electron (c2601d8), sobre as
// contas puras de lib/updates.js (o `sessionDigest`, o `updatesPrompt`, o `parseUpdate`, o `groupSignature`, sem mudar)
// e as regras de lib/assistant.js (`groupUpdateRule`). Sem `herdr` aqui (os testes rodam no Node); o units/updates.js só
// liga o aviso do app.
//
// Como funciona (igual ao do Electron):
//   - o Terminus resume cada sessão ANTES, sem modelo (o último pedido, a última fala, as últimas ferramentas, o que
//     está aberto), e o Maestro só escreve um JSON curto: Haiku `bare` (sem ferramenta), esforço baixo, sem pensar
//     (`MAX_THINKING_TOKENS=0` no `env` do `runWithInput`) — isso o Maestro (units/maestro-core.js) já faz para a
//     função `updates` de lib/assistant.js; esta parte só pede por `svc.maestro.call({ fn: 'updates', oneShot: true })`,
//     na mesma fila de uma chamada por vez e com os tetos e a medição dele;
//   - olha a cada minuto: um grupo só roda sozinho quando a regra dele diz que sim (`groupUpdateRule`: o dele, ou o
//     geral — um grupo em "sim" roda mesmo com a função geral desligada), quando passou o intervalo e quando a assinatura
//     (`groupSignature`) mudou; um grupo por vez; o botão "Atualizar" do cartão pede na hora;
//   - o aviso (o evento `auto` do Electron, aqui o toast do app): só nas que rodam sozinhas, com o aviso ligado, e só se
//     o objetivo, o status ou o resumo mudaram.
//
// As decisões do dono: D7 — com o Terminus (Electron) aberto o Maestro daqui fica desligado (`svc.maestro.live()` é
// falso fora do dono), então nada daqui roda, não chama modelo e não grava; D1 — no espelho não se grava nada nos
// arquivos dele. O que o Electron resume fica só na memória dele (o `groupUpdates` do main.mjs não vai a disco), então
// no espelho o cartão diz isso e mostra a regra dele (lida do assistant.json dele, pelo Maestro), sem resumo.
//
// Sem `herdr` aqui; o units/updates.js liga as `deps` ao app:
//   deps.notify({ title, body, level })   o toast do app (o aviso de atualização nova)
//   deps.now?(), deps.log?(linha)
//
// O que esta parte expõe:
//   no retrato   `g.update` em cada grupo de `snap.automation.groups` (o `groupUpdateView` do Electron):
//                { mode ('owner' | 'mirror' | 'parked' | 'loading'), live (o Maestro daqui pode pedir), why (por que
//                não, ou null), rule ({ mode, notifyMode, auto, notify, everyMin, generalAuto, generalNotify } | null),
//                working, at, error, model, costUsd } e, no dono, o que o modelo escreveu: { objective, status
//                ('no rumo' | 'atenção' | 'parado'), summary, sessions: { [sessionId]: { objective, now, next, blocker } } }
//   pedidos      'updates.run'    { groupId }                       → { ok, pending } | { error }   (o botão: responde já; o
//                                                                    andamento e o erro de depois vêm pelo retrato)
//                'updates.group'  { groupId, mode?, notify? }       → { ok } | { error }   (a engrenagem do grupo)
//   svc.updates = { run(groupId), tick(), view(groupId), idle() }
//
// O que a parte lê das outras (por contrato):
//   G7   svc.maestro { call, live, why, config, setConfig, view }  e `snap.maestro` (o retrato dele, que chega antes)
//   G1   svc.automation.data.groups (ou snap.automation.groups): os grupos, com os membros e o líder
//   S4   svc.agents.lastText(sessionId) → { ok, text }: a última fala de uma sessão do Codex, do OpenCode ou do agy

import { groupSignature, parseUpdate, sessionDigest, updatesPrompt } from '../lib/updates.js';
import { groupUpdateRule } from '../lib/assistant.js';
import { pendingText } from '../lib/assistant-acts.js';
import { entriesFromTail } from '../lib/pending.js';
import { openOrder } from '../lib/terminal-look.js';
import { LOST_MS, TAIL_BYTES, projectSlug, shortText } from './maestro-core.js';
import { T } from '../texts/updates.js';

/** Um olhar por minuto (o `setInterval(tickUpdates, 60_000)` do Electron). */
export const TICK_MS = 60_000;
/** O olhar que não voltou em tanto tempo sumiu com a cópia que o fazia: o próximo começa de novo. */
export const TICK_LOST_MS = 15 * 60_000;

const message = (e) => String(e?.message ?? e);

export function createUpdates(svc, deps = {}) {
  const now = deps.now ?? (() => Date.now());
  const log = (line) => (deps.log ?? ((l) => svc.log?.(l)))(`atualizações: ${line}`);

  /** groupId → { at, sig, data, model, costUsd, error } (só na memória, como no Electron) */
  const state = new Map();
  /** groupId → { since, token }: o grupo que está sendo lido agora */
  const running = new Map();
  /** sessionId → caminho do transcript */
  const files = new Map();
  const inflight = new Set();
  let ticking = 0;
  let version = 0;

  const io = () => svc.io ?? null;
  const join = (...p) => (svc.io?.join ? svc.io.join(...p) : p.join('/'));
  const maestro = () => svc.maestro ?? null;
  const snapNow = () => svc.snap ?? { sessions: [], limits: { windows: [] } };

  function changed() {
    version += 1;
    try {
      svc.tickNow?.();
    } catch {
      // sem serviço: o próximo retrato traz
    }
  }

  /** Roda `fn` fora do pedido (numa tarefa da anfitriã, quando há `cx`): o pedido responde já. */
  function detach(ctx, fn) {
    let done;
    const p = new Promise((resolve) => {
      done = resolve;
    });
    inflight.add(p);
    const go = async () => {
      try {
        await fn();
      } catch (e) {
        log(message(e));
      } finally {
        inflight.delete(p);
        done();
      }
    };
    if (typeof ctx?.cx?.spawn === 'function') ctx.cx.spawn(async () => go());
    else go();
    return p;
  }

  const groupsNow = () => {
    const a = svc.automation?.data?.groups;
    if (Array.isArray(a)) return a;
    const own = typeof svc.groups === 'function' ? svc.groups() : svc.groups;
    if (Array.isArray(own)) return own;
    return svc.snap?.automation?.groups ?? [];
  };
  const fiveUsedNow = () => snapNow().limits?.windows?.find((w) => w.id === 'five_hour')?.used ?? null;
  const hasOpen = (g) => g.members.some((m) => snapNow().sessions?.find((s) => s.id === m.sessionId)?.state);

  // ── o que se lê de cada sessão (o `updateMembers`) ────────────────────────────────────────────────
  async function transcriptOf(s) {
    if (files.has(s.id)) return files.get(s.id);
    const x = io();
    const projects = x?.paths?.projects;
    if (!projects) return null;
    const found = async (f) => {
      try {
        return (await x.fileInfo(f)) ? f : null;
      } catch {
        return null;
      }
    };
    let file = s.cwd ? await found(join(projects, projectSlug(s.cwd), `${s.id}.jsonl`)) : null;
    if (!file && typeof x.listDir === 'function') {
      for (const slug of ((await x.listDir(projects)) ?? []).slice(0, 400)) {
        file = await found(join(projects, slug, `${s.id}.jsonl`));
        if (file) break;
      }
    }
    if (file) files.set(s.id, file);
    return file;
  }

  /**
   * As sessões de um grupo, na ordem dele (o líder primeiro), com o resumo de cada uma (sem modelo). `digest: false`
   * é o olhar barato do relógio: só o que a assinatura precisa (o estado, a data da conversa e a pergunta); o resumo
   * (ler e interpretar o fim do transcript) só se faz quando vai mesmo pedir.
   */
  async function membersOf(g, { digest = true } = {}) {
    const sessions = snapNow().sessions ?? [];
    const byId = new Map(sessions.map((s) => [s.id, s]));
    const ordered = openOrder(
      g.members.map((m) => ({ ...m, name: byId.get(m.sessionId)?.name ?? m.title ?? m.peer ?? m.handle ?? '?' })),
      g.leader,
    );
    const out = [];
    for (const m of ordered) {
      const s = byId.get(m.sessionId) ?? null;
      let d = { ask: null, said: null, tools: [] };
      let stamp = null;
      if (s && !s.agent) {
        try {
          const file = await transcriptOf(s);
          if (file) {
            stamp = (await io().fileInfo(file))?.mtime ?? null;
            if (digest) {
              const text = await io().readTail(file, TAIL_BYTES);
              if (text) d = sessionDigest(entriesFromTail(text));
            }
          }
        } catch (e) {
          log(`o transcript de ${s.name ?? s.id}: ${message(e)}`);
        }
      } else if (s?.agent && digest) {
        // Codex, OpenCode e Antigravity: a última fala vem do leitor deles (S4)
        let said = null;
        try {
          said = svc.agents?.lastText?.(s.id)?.text ?? null;
        } catch {
          said = null;
        }
        d.said = shortText(said ?? '', 600) || null;
      }
      out.push({
        sessionId: m.sessionId,
        name: m.name,
        leader: g.leader === m.sessionId,
        agent: s?.agent ?? m.agent ?? null,
        state: s?.state ?? null,
        shells: s?.shells ?? null,
        since: s?.since ?? null,
        branch: s?.git?.branch ?? null,
        pending: digest && s?.pending ? pendingText(s.pending) : null,
        pendingKey: s?.pending?.key ?? null,
        stamp,
        ...d,
      });
    }
    return out;
  }

  // ── pedir a atualização de um grupo (o `runGroupUpdate`) ──────────────────────────────────────────
  /** `asked`: o botão (roda mesmo com a função desligada); `rule`: a do grupo (o automático). */
  async function runGroup(g, { asked = false, rule = null } = {}) {
    const m = maestro();
    if (!m?.call) return { error: T.err.noMaestro };
    if (running.has(g.id)) return { error: T.err.running };
    const token = {};
    running.set(g.id, { since: now(), token });
    try {
      const members = await membersOf(g, { digest: true });
      if (!members.some((x) => x.state)) {
        running.delete(g.id);
        return { error: T.err.noneOpen };
      }
      changed();
      const t = now();
      const r = await m.call({
        fn: 'updates',
        prompt: updatesPrompt({ name: g.name, members, now: t }),
        asked,
        forceOn: !!rule?.auto,
        fiveUsed: fiveUsedNow(),
        label: g.name,
        oneShot: true,
      });
      // o vigia soltou esta leitura (a cópia que a fazia fechou): a que veio depois vale, esta não mexe em nada
      if (running.get(g.id)?.token !== token || r.lost) return { error: T.err.lost };
      const sig = groupSignature(members);
      const prior = state.get(g.id);
      if (!r.ok) {
        // o que não pôde rodar (o modo, desligada, o teto) não gasta nem marca a hora; só o botão guarda o motivo
        if (!r.skipped) state.set(g.id, { ...(prior ?? { data: null }), at: t, sig, model: r.model ?? null, costUsd: r.costUsd ?? 0, error: r.error });
        else if (asked) state.set(g.id, { ...(prior ?? { data: null, at: null, sig: null }), error: r.error });
        return { error: r.error };
      }
      const data = parseUpdate(r.text, members);
      const prev = prior?.data ?? null;
      // o aviso (05/10, o dono: "sempre que tenha uma atualização nova eu possa saber"): só na que roda sozinha, e só se mudou
      if (data && !asked && rule?.notify && (!prev || prev.objective !== data.objective || prev.status !== data.status || prev.summary !== data.summary)) {
        try {
          deps.notify?.({ title: T.noticeTitle(g.name), body: shortText(T.noticeBody(data.status, data.objective, data.summary), 300), level: data.status === 'atenção' ? 'warning' : 'info' });
        } catch (e) {
          log(`o aviso: ${message(e)}`);
        }
      }
      state.set(g.id, { at: t, sig, data: data ?? prev, model: r.model, costUsd: r.costUsd, error: data ? null : asked ? T.err.badFormatAgain : T.err.badFormat });
      log(`${g.name}: ${data ? `${data.status} · ${data.objective}` : 'fora do formato'} · ${r.model} · US$ ${(r.costUsd ?? 0).toFixed(4)}`);
      return data ? { ok: true } : { error: T.err.badFormatAgain };
    } finally {
      if (running.get(g.id)?.token === token) running.delete(g.id);
      changed();
    }
  }

  // ── o relógio (o `tickUpdates`) ───────────────────────────────────────────────────────────────────
  /** Um olhar: os grupos que mudaram e já passaram do intervalo, um por vez. */
  async function tick() {
    const t = now();
    // a leitura que não voltou (a cópia que a fazia fechou): solta, com o motivo
    for (const [id, r] of [...running]) {
      if (t - r.since <= LOST_MS) continue;
      running.delete(id);
      state.set(id, { ...(state.get(id) ?? { data: null, at: null, sig: null }), error: T.err.lost });
      log(`a leitura de ${id} não voltou em ${Math.round(LOST_MS / 1000)} s: solto`);
      changed();
    }
    const m = maestro();
    // D7 (e a função desligada): fora do dono, ou com o Maestro desligado, nada roda
    if (!m?.live?.()) return;
    if (ticking && t - ticking < TICK_LOST_MS) return;
    ticking = t;
    try {
      const groups = groupsNow();
      // o que sobrou de grupo que já não existe
      for (const id of [...state.keys()]) if (!groups.some((g) => g.id === id)) state.delete(id);
      for (const g of groups) {
        if (!m.live()) break;
        // a regra do grupo: a dele, ou a geral (05/10, "por grupo ou geral")
        const rule = groupUpdateRule(m.config(), g.id);
        if (!rule.auto) continue;
        const last = state.get(g.id);
        if (last?.at != null && now() - last.at < rule.everyMin * 60_000) continue;
        if (!hasOpen(g)) continue;
        const members = await membersOf(g, { digest: false });
        if (last?.sig != null && last.sig === groupSignature(members)) continue;
        await runGroup(g, { asked: false, rule });
      }
    } finally {
      ticking = 0;
    }
  }

  // ── o que o cartão do grupo mostra (o `groupUpdateView`) ──────────────────────────────────────────
  function viewOf(g, mm) {
    const u = state.get(g.id);
    const owner = mm?.owner === true;
    const live = mm?.live === true;
    return {
      mode: mm?.mode ?? 'loading',
      live,
      why: live ? null : mm?.reason ?? T.loading,
      rule: mm?.config ? groupUpdateRule(mm.config, g.id) : null,
      working: running.has(g.id),
      at: u?.at ?? null,
      error: u?.error ?? null,
      model: u?.model ?? null,
      costUsd: u?.costUsd ?? 0,
      // o que o modelo escreveu só aparece no dono: no espelho o do Electron é o dele (e está só na memória dele)
      ...(owner && u?.data ? u.data : {}),
    };
  }

  // ── os pedidos ────────────────────────────────────────────────────────────────────────────────────
  async function runOp(p, ctx) {
    const g = groupsNow().find((x) => x.id === p?.groupId);
    if (!g) return { error: T.err.gone };
    const m = maestro();
    if (!m?.call) return { error: T.err.noMaestro };
    if (!m.live()) return { error: m.why() ?? T.err.noMaestro };
    if (running.has(g.id)) return { error: T.err.running };
    if (!hasOpen(g)) return { error: T.err.noneOpen };
    // o `claude -p` leva até 150 s: o pedido responde já (a fila de pedidos é uma só) e a tela acompanha pelo retrato
    detach(ctx, () => runGroup(g, { asked: true }));
    return { ok: true, pending: true };
  }

  async function groupOp(p) {
    const id = String(p?.groupId ?? '');
    if (!groupsNow().some((g) => g.id === id)) return { error: T.err.gone };
    const m = maestro();
    if (!m?.setConfig) return { error: T.err.noMaestro };
    const v = m.view();
    // os ajustes são do Maestro de quem manda (D7): no espelho e no parado nada se grava
    if (!v.owner) return { error: v.mode === 'mirror' || v.mode === 'parked' ? T.err.mirrorConfig : T.err.notWritable };
    if (!v.loaded) return { error: T.err.notWritable };
    const cur = m.config().updates?.groups?.[id] ?? { mode: 'inherit', notify: 'inherit' };
    const mode = p?.mode ?? cur.mode;
    const notify = p?.notify ?? cur.notify;
    if (!['inherit', 'auto', 'manual'].includes(mode) || !['inherit', 'on', 'off'].includes(notify)) return { error: T.err.badRule };
    await m.setConfig({ updates: { groups: { [id]: { mode, notify } } } });
    return { ok: true };
  }

  // ── a ligação ─────────────────────────────────────────────────────────────────────────────────────
  // o retrato chega do Maestro (que liga antes) e do motor dos grupos: cada grupo ganha o `update` dele
  svc.on?.('snapshot', (snap) => {
    try {
      for (const g of snap?.automation?.groups ?? []) g.update = viewOf(g, snap.maestro);
    } catch (e) {
      log(`o retrato: ${message(e)}`);
    }
  });
  svc.on?.('mode', () => changed());

  svc.handle?.('updates.run', (p, ctx) => runOp(p, ctx));
  svc.handle?.('updates.group', (p) => groupOp(p));
  svc.every?.(TICK_MS, () => tick(), 'atualizações: o resumo dos grupos');

  const api = {
    /** Pede a de agora (o botão), esperando o resultado: os testes e quem já está numa tarefa. */
    run: async (groupId) => {
      const g = groupsNow().find((x) => x.id === groupId);
      return g ? runGroup(g, { asked: true }) : { error: T.err.gone };
    },
    tick,
    view: (groupId) => {
      const g = groupsNow().find((x) => x.id === groupId);
      return g ? viewOf(g, svc.snap?.maestro) : null;
    },
    /** Espera o que está em andamento (os pedidos soltos). */
    idle: async () => {
      while (inflight.size) await Promise.all([...inflight]);
    },
    version: () => version,
  };
  svc.updates = api;
  return api;
}
