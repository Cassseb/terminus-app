// Terminus · o miolo da parte `relay` (pacote G3): o correio entre as sessões. É o relay-host.mjs do Terminus em
// Electron (c2601d8: `createRelayHost`, com o `request` e o `tick`) e o `relayView` do main.mjs dele, sobre o canal
// do R1 (Rust: relayOpen/relayNext/relayReply/relayClose) no lugar do `node:net`, e sobre `writeFileIf` (até 32 MiB)
// no lugar do `fs`. As regras (grupo, 15 s, repetida, 8 trocas, 6000 caracteres, fila de 2 h, caixa de entrada)
// são as de lib/relay.js; quem pediu, o texto de cada ferramenta e a caixa do Codex, as de lib/relay-host.js —
// todas cópias literais do Electron.
//
// PORTADO QUASE LITERAL: `createRelayHost` (o `request`, o `tick`, o `sendAs`, o `ownerSpoke`, o `timeline`) e
// `relayView` têm a lógica do Electron, linha a linha. As trocas, e só elas:
//   - o arquivo: `store` e `save` chegam de fora (o Electron lia e gravava o relay.json ali dentro);
//   - quem pediu: o pid de quem conectou vem do sistema (o R1 o dá em cada pedido); o pai DELE abre a subida do
//     `resolveSender`, e o `who.ppid` que o pedido traz fica de reserva (o mesmo processo, dito por ele mesmo);
//   - o `leader` é lido na hora do pedido (a parte `leader` do G5 liga depois desta);
//   - o relógio (`now`) chega de fora, para os testes.
//
// Um modo de cada vez (mode.js, seção 3.1 e 3.2 do desenho; decisão D1 do dono):
//
//   dono     (own-dir, adopted)  abre o canal (`relayOpen`): o `relay` do config.json numa prova (NUNCA o endereço
//                                do Electron: recusado), o endereço do Electron na aposentadoria (D2: o mesmo,
//                                nada se registra de novo). Ocupado: tenta de novo em 2 s, 4 s… até 30 s, enquanto o
//                                modo ainda o quiser. Atende as ferramentas, entrega pelo executor (uma mensagem por
//                                vez, a cada 3 s, na digitação única) e grava o relay.json (writeFileIf condicionado;
//                                mudou fora daqui: lê de novo, junta as mensagens de lá e grava).
//   espelho  (electron-open, electron-back)  o Electron é o único com o canal e ele mesmo entrega nas abas deste
//                                Terminus (sonda X0-2). Aqui o canal NUNCA abre (e o nosso, se estava aberto, fecha
//                                na hora), nada se grava: o relay.json dele só é LIDO (passa de 1 MiB: `readTail`,
//                                até 16 MB, só quando o tamanho ou a hora mudam), para a Conversa do grupo.
//   parado   (parked)            o mesmo que o espelho: mostra o último estado do arquivo; nada roda.
//
// Sem `herdr` nem `terminus` aqui (os testes rodam no Node: terminus-tests/relay-unit.test.mjs); o units/relay.js
// liga as `deps` ao módulo `terminus` (R1):
//   deps.open(address) → { ok } | { busy } | { error }       relayOpen
//   deps.next() → Promise<{ id, line, pid } | null>          relayNext (null: o canal fechou)
//   deps.reply(id, text) → boolean                           relayReply (false: passou do prazo, 15 s / 45 s)
//   deps.close()                                             relayClose
//   deps.electronAddress() → string | null                   o canal do Electron (whoami().relay): para o recusar
//                                                            numa prova e para o adotar na aposentadoria
//   deps.processTree(pids) → Promise<{ [pid]: { ppid } }>    o pai de cada processo
//   deps.readTail(path, bytes), deps.fileInfo(path), deps.writeFileIf(path, text, expected)
//   deps.now?()
//
// O que a parte dá às outras (o contrato do G3):
//   svc.relay = {
//     mode                         'owner' | 'mirror' | 'parked' | null (carregando)
//     sendAs(me, to, text)         uma mensagem em nome de uma sessão (a tarefa do líder ao membro novo, do G5):
//                                  { ok, id, to } | { error }. Só no dono (no espelho, a recusa).
//     timeline(groupId, limit)     as mensagens cruas do grupo, mais nova por último (o `core.timeline`): no dono as
//                                  daqui, no espelho as do Electron
//     ownerSpoke(sessionId)        o dono falou com a sessão: a contagem das duplas dela recomeça (o serviço o chama
//                                  no evento 'answered'; o notch pode chamar também)
//     tick()                       entrega a próxima que pode ir (o dono)
//     request(req, { pid })        um pedido do canal, como o MCP o manda ({ v, op, args, who })
//     view()                       o que o retrato leva (abaixo)
//     status()
//   }
//   no retrato   snap.relay = { byGroup: { [groupId]: [{ id, at, from, to, fromAgent, toAgent, text, status,
//                error, cross? }] }, mode, channel, note }   — o `relayView` do Electron (as últimas 40 de cada
//                grupo, o texto até 600), mais o modo, o estado do canal e a linha de aviso (null: nada a dizer)
//   pedidos      'relay.status'                         → status()
//                'relay.timeline' { groupId, limit }     → timeline
//                'relay.tick'                            → entrega uma agora (o dono)
//                'relay.request'  { op, args, who, pid } → o que o canal responderia (só com `test: true`)
//                'relay.send'     { from, to, text }      → sendAs pela sessão `from` (só com `test: true`)
//   O que a parte lê das outras: svc.snap.sessions, svc.groups() (G1: com as ligações; null enquanto carrega),
//   svc.executor.deliver (F2), svc.leader (G5), svc.mode e svc.io.paths.relay (F1/F2), e os eventos 'snapshot',
//   'answered' e 'retired' do serviço. Quando algo muda (uma ferramenta deu certo, uma entrega), `svc.tickNow()`.

import { createRelayCore, deliveryText, AGENT_NAME } from '../lib/relay.js';
import { resolveSender, toolText } from '../lib/relay-host.js';
import { byteLength, stamp } from '../jsonfile.js';

/** A entrega roda a cada tanto (o `setInterval(relay.tick, 3000)` do main.mjs). */
export const TICK_MS = 3000;
/** O canal e o arquivo se conferem a cada tanto. */
export const SYNC_MS = 500;
/** No espelho, o relay.json do Electron se confere a cada tanto (só se lê quando o tamanho ou a hora mudam). */
export const MIRROR_MS = 3000;
/** Ocupado: tenta de novo em 2 s, 4 s… (o `retryMs * fails` do relay-host.mjs) até 30 s. */
export const RETRY_MS = 2000;
export const RETRY_MAX_MS = 30_000;
/** O relay.json que não se leu (no dono) se tenta de novo depois de tanto; o que não se gravou, depois de tanto. */
export const LOAD_RETRY_MS = 30_000;
export const SAVE_RETRY_MS = 5000;
/** Ler: o arquivo inteiro de até 16 MB (o `readTail`). Gravar: até 32 MiB (o `writeFileIf` do R1). */
export const READ_LIMIT = 16 << 20;
export const WRITE_LIMIT = 32 << 20;
/** O que o retrato leva de cada grupo (o `relayView` do main.mjs): as últimas 40, o texto até 600. */
export const VIEW_LIMIT = 40;
export const VIEW_TEXT = 600;
/** As mensagens que o relay.json guarda (o KEEP de lib/relay.js). */
export const KEEP = 500;
/** O pai de um processo vale por tanto tempo (o pid pode ser reusado). */
const PARENT_TTL_MS = 10 * 60_000;

const message = (e) => String(e?.message ?? e);

// ── O relay-host.mjs do Electron, sem o canal e sem o arquivo ──────────────────────────────────────────────

/**
 * @param {{
 *   store?: any, save?: (data: any) => void,
 *   sessions: () => any[], groups: () => any[],
 *   deliver: (s: any, text: string, m: any) => Promise<{ ok?: boolean, retry?: boolean, error?: string, reason?: string }>,
 *   parentOf?: (pid: number) => Promise<number | null>,
 *   log?: (line: string) => void, changed?: () => void,
 *   leader?: object | (() => object | null) | null,
 *   now?: () => number, newId?: (now: number) => string,
 * }} o
 */
export function createRelayHost({ store = null, save = () => {}, sessions, groups, deliver, parentOf = async () => null, log = () => {}, changed = () => {}, leader = null, now = () => Date.now(), newId = undefined }) {
  const core = createRelayCore({ store, save, ...(newId ? { newId } : {}) });
  const tries = new Map();
  let delivering = false;
  // lido na hora do pedido (a parte `leader` liga depois desta)
  const leaderNow = () => (typeof leader === 'function' ? leader() : leader);

  async function request(req, { pid = null } = {}) {
    const all = sessions();
    // quem conectou, dito pelo sistema: o pai dele abre a subida; o `who.ppid` do pedido fica de reserva
    let who = req?.who;
    if (Number.isInteger(pid) && pid > 1) {
      const pp = await parentOf(pid).catch(() => null);
      if (pp) who = { ...(who && typeof who === 'object' ? who : {}), ppid: pp };
    }
    const me = await resolveSender(who, all, parentOf);
    if (!me) {
      log(`correio: pedido de uma sessão que não reconheci (sessão ${req?.who?.claudeSession ?? '-'}, processo pai ${who?.ppid ?? '-'})`);
      return { error: 'não reconheci de qual sessão veio este pedido (a sessão aparece no Terminus?)' };
    }
    const t0 = now();
    const op = req?.op;
    const args = req?.args ?? {};
    const lead = leaderNow();
    if (op === 'terminus_peers') {
      // o líder vê também os pedidos dele que esperam o dono (19/10)
      const more = lead?.status?.(me);
      return { ok: true, text: `${toolText(op, core.peers(me, all, groups()))}${more ? `\n\n${more}` : ''}` };
    }
    // as ferramentas do líder (src/shared/leader.mjs): o que faz é do G5
    if (op === 'terminus_persona' || op === 'terminus_open' || op === 'terminus_close') {
      if (!lead?.[op]) return { error: 'esta ferramenta não está disponível nesta versão do Terminus' };
      const r = await lead[op](me, args);
      log(`correio: ${me.name} pediu ${op}: ${r?.ok ? 'feito' : `recusado (${r?.error})`}`);
      if (r?.ok) changed();
      return r?.ok ? { ok: true, text: r.text } : { error: r?.error ?? 'não deu certo' };
    }
    if (op === 'terminus_inbox') return { ok: true, text: toolText(op, core.inbox(me, t0)) };
    if (op === 'terminus_send') {
      const r = core.send(me, args.to, args.message, all, groups(), t0);
      if (!r.ok) {
        log(`correio: ${me.name} → ${args.to}: recusada (${r.error})`);
        return { error: r.error };
      }
      const t = all.find((s) => (core.data.messages.find((m) => m.id === r.id) ?? {}).to === s.id);
      log(`correio: ${me.name} → @${r.to} (${r.id})`);
      changed();
      void tick();
      const when = !t ? 'chega quando ela abrir de novo' : t.state === 'busy' ? 'ela está trabalhando: chega assim que puder receber' : t.pending || t.state === 'waiting' ? 'ela espera o usuário: chega quando ele responder' : 'chega agora';
      return { ok: true, text: `Mensagem para @${r.to} (${AGENT_NAME[t?.agent ?? 'claude'] ?? 'sessão'}) na fila do Terminus — ${when}. A resposta, se vier, chega a você do mesmo jeito.` };
    }
    return { error: `ferramenta desconhecida: ${op}` };
  }

  /** Entrega a próxima mensagem que pode ir. Uma por vez. */
  async function tick() {
    if (delivering) return;
    delivering = true;
    try {
      const t0 = now();
      const all = sessions();
      for (const m of core.queued(t0)) {
        const s = all.find((x) => x.id === m.to);
        if (!s) continue;
        const t = tries.get(m.id);
        if (t && t0 < t.nextAt) continue;
        const r = await Promise.resolve()
          .then(() => deliver(s, deliveryText(m), m))
          .catch((e) => ({ error: message(e) }));
        if (r?.ok) {
          core.markDelivered(m.id, 'digitada', now());
          tries.delete(m.id);
          log(`correio: entregue em ${s.name} (${m.id})`);
          changed();
        } else if (r?.retry) {
          const n = (t?.n ?? 0) + 1;
          tries.set(m.id, { n, nextAt: now() + Math.min(60_000, 5000 * n), reason: r.reason ?? null });
        } else {
          core.markFailed(m.id, r?.error);
          tries.delete(m.id);
          log(`correio: falhou em ${s.name} (${m.id}): ${r?.error}`);
          changed();
        }
        // uma por vez: a próxima no próximo tique
        break;
      }
    } finally {
      delivering = false;
    }
  }

  return {
    tick,
    request,
    /** o dono falou com a sessão (pelo notch): a contagem das duplas dela recomeça */
    ownerSpoke: (sessionId) => core.resetRuns(sessionId),
    timeline: (groupId, limit) => core.timeline(groupId, limit),
    /** uma mensagem em nome de uma sessão (a tarefa do líder ao ajudante que acabou de abrir) */
    sendAs(me, to, text) {
      const r = core.send(me, to, text, sessions(), groups(), now());
      if (r.ok) {
        changed();
        void tick();
      }
      return r;
    },
    /** por que a mensagem ainda espera (o último `retry` dela), ou null */
    waitingWhy: (id) => tries.get(id)?.reason ?? null,
    core,
  };
}

/**
 * O que a tela mostra: por grupo, as últimas mensagens (quem → quem, o texto, como foi). O `relayView` do main.mjs.
 * @param {any[]} groups  @param {(groupId: string, limit: number) => any[]} timeline
 */
export function relayView(groups, timeline) {
  const out = {};
  for (const g of groups ?? []) {
    const list = timeline(g.id, VIEW_LIMIT);
    // a que cruzou para um grupo ligado (09/11) diz de qual grupo veio ou para qual foi
    if (list.length) out[g.id] = list.map((m) => ({ id: m.id, at: m.at, from: m.fromHandle, to: m.toHandle, fromAgent: m.fromAgent, toAgent: m.toAgent, text: String(m.text ?? '').slice(0, VIEW_TEXT), status: m.status, error: m.error ?? null, ...(m.fromGroupId ? { cross: m.fromGroupId === g.id ? m.groupName : m.fromGroupName } : {}) }));
  }
  return { byGroup: out };
}

// ── O relay.json ───────────────────────────────────────────────────────────────────────────────────────

/** O texto do relay.json como objeto ({ messages, runs }); lança se não presta. */
export function parseStore(text) {
  const d = JSON.parse(String(text).replace(/^﻿/, ''));
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('formato desconhecido');
  return { messages: Array.isArray(d.messages) ? d.messages : [], runs: d.runs && typeof d.runs === 'object' && !Array.isArray(d.runs) ? d.runs : {} };
}

const settled = (m) => (m?.status === 'queued' ? 0 : 1);

/**
 * Junta nas mensagens daqui (`ours`, os dados do core, mudados no lugar) as de outro escritor (`theirs`): as que só
 * lá existem entram (na ordem da hora); a mesma mensagem fica com o estado mais adiantado (entregue, não entregue ou
 * expirada vencem "na fila") e com a leitura de qualquer um dos dois. As duplas ficam com a conta mais recente.
 * Só acontece quando o relay.json mudou fora deste Terminus — um escritor só é a regra; isto é a rede.
 * @returns {number} quantas mensagens entraram
 */
export function mergeStores(ours, theirs) {
  const byId = new Map(ours.messages.map((m, i) => [m?.id, i]));
  let added = 0;
  for (const m of theirs?.messages ?? []) {
    if (!m?.id) continue;
    const i = byId.get(m.id);
    if (i == null) {
      ours.messages.push(m);
      byId.set(m.id, ours.messages.length - 1);
      added += 1;
      continue;
    }
    const o = ours.messages[i];
    if (settled(m) > settled(o)) ours.messages[i] = { ...m, readAt: o.readAt ?? m.readAt ?? null };
    else if (!o.readAt && m.readAt) o.readAt = m.readAt;
  }
  if (added) ours.messages.sort((a, b) => (Number(a?.at) || 0) - (Number(b?.at) || 0));
  if (ours.messages.length > KEEP) ours.messages = ours.messages.slice(-KEEP);
  for (const [k, r] of Object.entries(theirs?.runs ?? {})) {
    const o = ours.runs[k];
    if (!o || (Number(r?.lastAt) || 0) > (Number(o.lastAt) || 0)) ours.runs[k] = r;
  }
  return added;
}

/**
 * O relay.json do dono: lido inteiro (até 16 MB, pelo `readTail`), gravado pelo `writeFileIf` condicionado ao que
 * se leu (ou ao sha256 do que se gravou). Um escritor só, numa fila; o que chega durante uma gravação vai na seguinte
 * (o texto sai sempre de `data()`, o de agora). O ilegível é guardado em `.corrupt-<data>` antes de qualquer
 * gravação por cima (o Electron recomeçava vazio e perdia o arquivo). Mudou fora daqui: `onStale(o de lá)` junta, e
 * grava de novo.
 */
export function createRelayFile({ path, host, log = () => {}, now = () => Date.now(), readLimit = READ_LIMIT, writeLimit = WRITE_LIMIT }) {
  /** undefined: não li; null: não existe; { size, mtime } | { sha256 } */
  let expected;
  let dirty = false;
  let writing = null;
  let retryAt = 0;
  let lastError = null;
  let data = () => null;
  let onStale = () => {};

  async function readWhole() {
    for (let i = 0; i < 3; i++) {
      const before = await host.fileInfo(path);
      if (!before) return { ok: true, store: null, info: null };
      if (before.size > readLimit) return { ok: false, error: `${path} passa de ${Math.round(readLimit / (1 << 20))} MB` };
      const text = await host.readTail(path, readLimit);
      const after = await host.fileInfo(path);
      if (text == null || !after || after.size !== before.size || after.mtime !== before.mtime) continue;
      try {
        return { ok: true, store: parseStore(text), info: { size: after.size, mtime: after.mtime } };
      } catch (e) {
        return { ok: true, store: null, info: { size: after.size, mtime: after.mtime }, corrupt: message(e), text };
      }
    }
    return { ok: false, error: `${path} mudou enquanto eu lia` };
  }

  async function load() {
    let r;
    try {
      r = await readWhole();
    } catch (e) {
      r = { ok: false, error: message(e) };
    }
    if (!r.ok) return r;
    if (r.corrupt) {
      const aside = `${path}.corrupt-${stamp(now())}`;
      try {
        await host.writeFileIf(aside, r.text, null);
        log(`correio: ${path} ilegível (${r.corrupt}); guardado em ${aside}, e o correio recomeça vazio`);
      } catch (e) {
        return { ok: false, error: `${path} está ilegível e não consegui guardar uma cópia (${message(e)}): não gravo por cima` };
      }
    }
    expected = r.info;
    return { ok: true, store: r.store, state: !r.info ? 'missing' : r.corrupt ? 'corrupt' : 'ok' };
  }

  async function writeOnce() {
    for (let attempt = 0; attempt < 4; attempt++) {
      const text = JSON.stringify(data());
      const bytes = byteLength(text);
      if (bytes > writeLimit) throw new Error(`o correio tem ${bytes} bytes e só se grava até ${writeLimit}`);
      const r = await host.writeFileIf(path, text, expected === undefined ? null : expected);
      if (r?.ok) {
        expected = r.sha256 ? { sha256: r.sha256 } : { size: r.size, mtime: r.mtime };
        return;
      }
      if (r?.stale) {
        const theirs = await readWhole();
        if (!theirs.ok) throw new Error(theirs.error);
        if (theirs.corrupt) throw new Error(`${path} mudou fora daqui e ficou ilegível: não gravo por cima`);
        const added = theirs.store ? onStale(theirs.store) : 0;
        expected = theirs.info;
        log(`correio: o ${path} mudou fora daqui${added ? `: juntei ${added} mensagem(ns) de lá` : ''}`);
        continue;
      }
      throw new Error('o writeFileIf não respondeu como devia');
    }
    throw new Error(`${path} mudou várias vezes seguidas fora daqui`);
  }

  function kick() {
    if (writing || !dirty || expected === undefined || now() < retryAt) return writing;
    writing = (async () => {
      while (dirty) {
        dirty = false;
        try {
          await writeOnce();
          lastError = null;
        } catch (e) {
          dirty = true;
          retryAt = now() + SAVE_RETRY_MS;
          if (lastError !== message(e)) log(`correio: não gravei ${path} (${message(e)}); tento de novo`);
          lastError = message(e);
          break;
        }
      }
    })().finally(() => {
      writing = null;
    });
    return writing;
  }

  return {
    path,
    load,
    /** De onde sai o texto e como juntar o de outro escritor (o units liga ao core). */
    bind(get, stale) {
      data = get;
      onStale = stale;
    },
    /** Há o que gravar: grava já (ou depois da gravação em andamento). */
    save() {
      dirty = true;
      return kick();
    },
    /** Tenta de novo o que ficou (a tarefa periódica chama). */
    kick,
    /** Espera tudo ir ao disco (ou falhar). */
    async flush() {
      if (writing) await writing;
      if (dirty) await kick();
    },
    get dirty() {
      return dirty;
    },
    get error() {
      return lastError;
    },
  };
}

// ── O pai de cada processo ─────────────────────────────────────────────────────────────────────────────

/** O `parentOf` do main.mjs, pelo `processTree` do R1 no lugar do PowerShell, guardado por 10 min. */
export function makeParentOf(processTree, now = () => Date.now()) {
  const cache = new Map();
  return async (pid) => {
    const hit = cache.get(pid);
    if (hit && now() - hit.at < PARENT_TTL_MS) return hit.ppid;
    let ppid = null;
    try {
      const r = await processTree([pid]);
      ppid = Number(r?.[String(pid)]?.ppid) || null;
    } catch {}
    cache.set(pid, { ppid, at: now() });
    if (cache.size > 500) cache.clear();
    return ppid;
  };
}

/** Quanto esperar para tentar o canal de novo depois de `fails` vezes ocupado. */
export const retryDelay = (fails) => Math.min(RETRY_MAX_MS, RETRY_MS * Math.max(1, fails));

/** O mesmo canal? (o nome do pipe do Windows não distingue maiúsculas) */
const sameAddress = (a, b) => Boolean(a && b) && String(a).toLowerCase() === String(b).toLowerCase();

// ── A parte ────────────────────────────────────────────────────────────────────────────────────────────

export function createRelay(svc, deps = {}) {
  const now = deps.now ?? (() => Date.now());
  const say = (line) => svc.log?.(line);
  const sessions = () => svc.snap?.sessions ?? [];
  const groupsNow = () => (typeof svc.groups === 'function' ? svc.groups() : null) ?? [];
  const parentOf = makeParentOf(deps.processTree ?? (async () => ({})), now);
  const electronAddress = () => {
    try {
      return deps.electronAddress?.() ?? svc.io?.where?.electronAddress?.() ?? null;
    } catch {
      return null;
    }
  };

  /** O que o modo pede agora: { kind, path, address?, error? } ou null (carregando). */
  let want = null;
  let key = null;
  /** No dono: o relay-host e o arquivo. */
  let host = null;
  let file = null;
  let loadRetryAt = 0;
  let loadError = null;
  /** No espelho e no parado: o relay.json lido ({ info, core, state, error }). */
  let mirror = null;
  let mirrorAt = 0;
  /** O canal: { state: 'closed' | 'open' | 'busy' | 'error', address, fails, nextAt, error, ours } */
  let channel = { state: 'closed', address: null, fails: 0, nextAt: 0, error: null, ours: false };
  /** A leitura do canal: uma por anfitriã; a geração velha atende o que já pegou e para. */
  let gen = 0;
  let chain = null;
  /** Os dados mudaram (para o retrato não refazer a conta à toa). */
  let version = 0;
  let viewKey = null;
  let viewCache = { byGroup: {}, mode: null, channel: 'closed', note: null };
  /** Refeito com o código novo: o que ainda chegar aqui vai ao serviço novo. */
  let retired = false;
  let successor = null;
  let syncing = false;
  const changed = () => {
    version += 1;
    svc.tickNow?.();
  };

  function addressFor(m) {
    if (m.channel === 'config') {
      if (!m.relay) return { error: 'o config.json não tem o `relay` da prova' };
      if (sameAddress(m.relay, electronAddress())) return { error: 'o `relay` do config.json é o canal do Terminus (Electron): numa prova o canal é outro, e este nunca se abre daqui' };
      return { address: m.relay };
    }
    if (m.channel === 'electron') {
      const a = electronAddress();
      return a ? { address: a } : { error: 'não sei o endereço do canal do Terminus (Electron)' };
    }
    return { error: 'o modo não pede canal' };
  }

  function wanted() {
    const m = svc.mode;
    const path = svc.io?.paths?.relay ?? null;
    if (!m || !path) return null;
    if (m.mode === 'owner' && m.writes === true) return { kind: 'owner', path, ...addressFor(m) };
    return { kind: m.mode === 'mirror' ? 'mirror' : 'parked', path };
  }

  const keyOf = (w) => (w ? `${w.kind}|${w.path}|${w.address ?? ''}|${w.error ?? ''}` : null);

  // ── O canal ────────────────────────────────────────────────────────────────────────────────────────
  /** Fecha o canal deste app. `always`: chama o relayClose mesmo sem ter aberto (o que sobrou de antes sai). */
  function closeChannel(why, { always = false } = {}) {
    gen += 1;
    chain = null;
    if (channel.ours || always) {
      try {
        deps.close?.();
      } catch {}
    }
    if (channel.ours) say(`correio: canal fechado (${why})`);
    channel = { state: 'closed', address: null, fails: 0, nextAt: 0, error: null, ours: false };
  }

  function ensureChannel(w) {
    if (w.error) {
      if (channel.error !== w.error) say(`correio: sem canal: ${w.error}`);
      if (channel.ours) closeChannel('o endereço mudou');
      channel = { ...channel, state: 'error', address: null, error: w.error };
      return;
    }
    if (channel.address && !sameAddress(channel.address, w.address)) closeChannel('o endereço mudou');
    if (channel.state === 'open') return;
    if (now() < channel.nextAt) return;
    let r;
    try {
      r = deps.open(w.address);
    } catch (e) {
      r = { error: message(e) };
    }
    const fails = channel.fails;
    if (r?.ok) {
      channel = { state: 'open', address: w.address, fails: 0, nextAt: 0, error: null, ours: true };
      say(`correio: ouvindo em ${w.address}${fails ? ` (na tentativa ${fails + 1})` : ''}`);
      return;
    }
    if (r?.busy) {
      const n = fails + 1;
      channel = { state: 'busy', address: w.address, fails: n, nextAt: now() + retryDelay(n), error: null, ours: false };
      if (n === 1 || n % 20 === 0) say(`correio: o canal não abriu (${w.address} ocupado); outro programa ainda o segura, tento de novo`);
      return;
    }
    const error = r?.error ?? 'resposta desconhecida do relayOpen';
    if (channel.error !== error) say(`correio: o canal não abriu (${error})`);
    channel = { state: 'error', address: w.address, fails: fails + 1, nextAt: now() + RETRY_MAX_MS, error, ours: false };
  }

  /** Lê o canal: uma leitura por anfitriã (a cópia que pediu pode fechar e levar a leitura junto). */
  function pump() {
    if (channel.state !== 'open') return;
    const hostId = svc.host?.id ?? null;
    if (chain && chain.host === hostId) return;
    const mine = { gen: ++gen, host: hostId };
    chain = mine;
    const loop = () => {
      let p;
      try {
        p = Promise.resolve(deps.next());
      } catch (e) {
        p = Promise.reject(e);
      }
      p.then(
        (item) => {
          if (!item) {
            // o canal fechou (o app, ou outro relayClose): reabre na próxima volta
            if (chain === mine) {
              chain = null;
              if (channel.state === 'open') channel = { ...channel, state: 'closed', ours: false };
            }
            return;
          }
          void handleItem(item);
          if (chain === mine && !retired) loop();
        },
        (e) => {
          if (chain === mine) chain = null;
          say(`correio: a leitura do canal falhou (${message(e)})`);
        },
      );
    };
    loop();
  }

  async function handleItem(item) {
    let req = null;
    try {
      req = JSON.parse(item.line);
    } catch {}
    let r;
    try {
      if (!req || typeof req !== 'object') r = { error: 'pedido ilegível' };
      else if (retired && successor?.relay?.request) r = await successor.relay.request(req, { pid: item.pid ?? null });
      else r = await api.request(req, { pid: item.pid ?? null });
    } catch (e) {
      r = { error: message(e) };
    }
    let delivered = false;
    try {
      delivered = deps.reply(item.id, JSON.stringify(r ?? { error: 'sem resposta' }));
    } catch {}
    if (!delivered) say(`correio: a resposta a ${req?.op ?? 'um pedido'} chegou tarde (o agente já ouviu "o Terminus não respondeu a tempo")`);
  }

  // ── O arquivo ──────────────────────────────────────────────────────────────────────────────────────
  async function loadOwner(w) {
    const f = createRelayFile({ path: w.path, host: deps, log: say, now });
    const r = await f.load();
    if (key !== keyOf(w)) return; // o modo trocou enquanto eu lia
    if (!r.ok) {
      loadRetryAt = now() + LOAD_RETRY_MS;
      if (loadError !== r.error) say(`correio: não li ${w.path} (${r.error}); sem ele o canal não abre, tento de novo`);
      loadError = r.error;
      return;
    }
    loadError = null;
    const h = createRelayHost({
      store: r.store,
      save: () => {
        version += 1;
        f.save();
      },
      sessions,
      groups: groupsNow,
      deliver: (s, text, m) => (svc.executor?.deliver ? svc.executor.deliver(s, text, m) : Promise.resolve({ retry: true, reason: 'o executor ainda não ligou' })),
      parentOf,
      log: say,
      changed,
      leader: () => svc.leader ?? null,
      now,
    });
    f.bind(() => h.core.data, (theirs) => mergeStores(h.core.data, theirs));
    file = f;
    host = h;
    version += 1;
    const n = h.core.data.messages.length;
    say(`correio: dono de ${w.path}${n ? ` (${n} mensagem${n === 1 ? '' : 's'})` : ''}`);
  }

  async function readMirror(w) {
    const m = mirror;
    let info;
    try {
      info = await deps.fileInfo(w.path);
    } catch (e) {
      if (m.error !== message(e)) version += 1;
      m.error = message(e);
      m.state = 'error';
      return;
    }
    if (key !== keyOf(w) || mirror !== m) return;
    if (!info) {
      if (m.state !== 'missing') {
        m.core = null;
        m.info = null;
        m.state = 'missing';
        m.error = null;
        version += 1;
      }
      return;
    }
    if (m.info && m.info.size === info.size && m.info.mtime === info.mtime) return;
    if (info.size > READ_LIMIT) {
      if (m.state !== 'too-big') version += 1;
      m.state = 'too-big';
      m.error = `o relay.json passa de ${READ_LIMIT >> 20} MB`;
      m.info = info;
      return;
    }
    let text = null;
    try {
      text = await deps.readTail(w.path, READ_LIMIT);
    } catch (e) {
      m.state = 'error';
      m.error = message(e);
      version += 1;
      return;
    }
    if (key !== keyOf(w) || mirror !== m) return;
    try {
      const store = parseStore(text ?? '');
      // só leitura: o `save` não faz nada, e nada aqui chama o que muda
      m.core = createRelayCore({ store, save: () => {} });
      m.state = 'ok';
      m.error = null;
    } catch (e) {
      // o Electron grava trocando o arquivo inteiro: ilegível é ilegível; fica o último que se leu
      m.state = 'unreadable';
      m.error = message(e);
    }
    m.info = info;
    version += 1;
  }

  // ── A troca de modo ────────────────────────────────────────────────────────────────────────────────
  async function switchTo(w, k) {
    const prev = want;
    key = k;
    want = w;
    if (host) {
      const f = file;
      host = null;
      file = null;
      try {
        await f?.flush();
      } catch {}
    }
    if (w?.kind === 'owner') {
      if (channel.address && !sameAddress(channel.address, w.address)) closeChannel('o endereço mudou');
    } else if (w) {
      // no espelho e no parado nenhum canal nosso fica aberto: o do Electron é dele (nunca se abre daqui), e o nosso,
      // se sobrou (a aposentadoria e o Electron voltou: `electron-back`), fecha na hora. O relayClose só fecha o
      // canal deste app; sem canal aberto, não faz nada.
      closeChannel(prev?.kind === 'owner' ? 'o modo não é mais o dono' : 'espelho', { always: true });
    }
    // carregando (sem modo ainda): o canal fica como está; os pedidos ouvem "carregando" até o dono voltar
    mirror = w && w.kind !== 'owner' ? { path: w.path, info: null, core: null, state: 'loading', error: null } : null;
    mirrorAt = 0;
    loadRetryAt = 0;
    loadError = null;
    version += 1;
    if (w) say(`correio: ${w.kind === 'owner' ? `dono${w.address ? ` (canal ${w.address})` : ''}` : w.kind === 'mirror' ? 'espelho (o Terminus em Electron é quem tem o canal; só leio a conversa)' : 'parado (só leio a conversa)'}`);
  }

  async function sync() {
    if (retired || syncing) return;
    syncing = true;
    try {
      const w = wanted();
      const k = keyOf(w);
      if (k !== key) await switchTo(w, k);
      if (!w) return;
      if (w.kind === 'owner') {
        if (!host) {
          if (now() >= loadRetryAt) await loadOwner(w);
          if (!host) return;
        }
        ensureChannel(w);
        pump();
        file?.kick();
        return;
      }
      if (now() >= mirrorAt) {
        mirrorAt = now() + MIRROR_MS;
        await readMirror(w);
      }
    } finally {
      syncing = false;
    }
  }

  // ── O que o retrato leva ───────────────────────────────────────────────────────────────────────────
  function noteOf() {
    if (!want) return null;
    if (want.kind === 'owner') {
      if (loadError) return { kind: 'read', text: loadError };
      if (want.error) return { kind: 'channel', text: want.error };
      if (channel.state === 'busy') return { kind: 'busy', text: null };
      if (channel.state === 'error') return { kind: 'channel', text: channel.error };
      return null;
    }
    if (mirror && ['error', 'too-big', 'unreadable'].includes(mirror.state)) return { kind: 'read', text: mirror.error };
    return null;
  }

  function source() {
    return host?.core ?? mirror?.core ?? null;
  }

  function view() {
    const gs = groupsNow();
    const note = noteOf();
    const k = `${version}|${key}|${channel.state}|${note?.kind ?? ''}:${note?.text ?? ''}|${gs.map((g) => g.id).join(',')}`;
    if (k === viewKey) return viewCache;
    viewKey = k;
    const src = source();
    viewCache = { ...relayView(gs, (id, n) => (src ? src.timeline(id, n) : [])), mode: want?.kind ?? null, channel: channel.state, note };
    return viewCache;
  }

  function status() {
    const src = source();
    return {
      mode: want?.kind ?? null,
      path: want?.path ?? null,
      retired,
      channel: { state: channel.state, address: channel.address ?? want?.address ?? null, fails: channel.fails, error: channel.error ?? want?.error ?? null, reading: Boolean(chain) },
      file: want?.kind === 'owner' ? { state: host ? 'ok' : loadError ? 'error' : 'loading', dirty: Boolean(file?.dirty), error: file?.error ?? loadError } : { state: mirror?.state ?? null, error: mirror?.error ?? null },
      messages: src?.data.messages.length ?? 0,
      queued: src ? src.data.messages.filter((m) => m.status === 'queued').length : 0,
    };
  }

  // ── O contrato ─────────────────────────────────────────────────────────────────────────────────────
  const LOADING = 'o correio do Terminus ainda está carregando: tente de novo em alguns segundos';
  const notOwner = () => (want?.kind === 'owner' ? LOADING : 'quem cuida do correio agora é o Terminus (Electron)');
  const api = {
    get mode() {
      return want?.kind ?? null;
    },
    sendAs(me, to, text) {
      if (!host) return { error: notOwner() };
      return host.sendAs(me, to, text);
    },
    timeline(groupId, limit = 60) {
      const src = source();
      return src ? src.timeline(groupId, limit) : [];
    },
    ownerSpoke(sessionId) {
      if (sessionId) host?.ownerSpoke(sessionId);
    },
    tick: () => (host ? host.tick() : Promise.resolve()),
    request(req, o = {}) {
      if (!host) return Promise.resolve({ error: notOwner() });
      // nos primeiros segundos (sem retrato, ou sem os grupos do G1) o agente ouviria "não reconheci a sessão" ou "não
      // está em nenhum grupo": ouve que o Terminus está carregando
      if (!svc.snap || (typeof svc.groups === 'function' && svc.groups() == null)) return Promise.resolve({ error: LOADING });
      return host.request(req, o);
    },
    view,
    status,
    /** Para os testes: uma volta do canal e do arquivo, e as gravações pendentes. */
    sync,
    flush: () => file?.flush() ?? Promise.resolve(),
  };

  svc.relay = api;
  svc.on('snapshot', (snap) => {
    if (snap && typeof snap === 'object') snap.relay = view();
  });
  // o dono respondeu pelo cartão: a contagem das duplas da sessão recomeça (o `ownerSpoke` do answerSession)
  svc.on('answered', (e) => api.ownerSpoke(e?.sessionId ?? null));
  // o código do mod foi salvo: o serviço novo atende o que ainda chegar a este; nada mais se grava daqui
  svc.on('retired', (next) => {
    retired = true;
    successor = next ?? null;
    gen += 1;
    chain = null;
    file?.flush().catch(() => {});
  });

  const testOnly = (fn) => (p) => (svc.mode?.test === true ? fn(p ?? {}) : { error: 'só com "test": true e um "dataDir" próprio no config.json' });
  svc.handle('relay.status', () => status());
  svc.handle('relay.timeline', (p) => api.timeline(p?.groupId, Number(p?.limit) || 60));
  svc.handle('relay.tick', async () => {
    await api.tick();
    return { ok: true };
  });
  svc.handle('relay.request', testOnly((p) => api.request({ v: 1, op: p.op, args: p.args ?? {}, who: p.who ?? null }, { pid: Number(p.pid) || null })));
  svc.handle(
    'relay.send',
    testOnly((p) => {
      const me = sessions().find((s) => s.id === p.from);
      if (!me) return { error: `não achei a sessão ${p.from}` };
      return api.sendAs(me, p.to, p.text);
    }),
  );
  svc.every(SYNC_MS, () => sync(), 'correio: o canal');
  // a entrega não depende do canal: o que ficou na fila do arquivo (ou veio pelo sendAs) vai mesmo com ele ocupado
  svc.every(TICK_MS, () => (host && !retired ? host.tick() : null), 'correio: a entrega');
  return api;
}
