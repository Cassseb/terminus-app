// Terminus · o miolo da parte `roles` (pacote G5): o papel de cada sessão no grupo, em `<dados>/papeis/<sid>.json`,
// que os ganchos do Claude Code imprimem (o `terminus-role.cjs` do Electron: inteiro no começo da sessão, uma linha
// a cada mensagem; o `terminus-stop.cjs` cobra do membro que pergunta ao dono). É o `writeRoles` do main.mjs do
// Terminus em Electron: o texto sai de lib/roles.js (sem mudar), só grava o que mudou e tira os órfãos (na
// abertura, os de grupos que não existem mais; depois, os de quem saiu).
//
// SÓ NO DONO: no espelho quem grava os papéis é o Electron (decisão D1), e esta parte fica quieta.
//
// Sem `herdr` aqui (os testes rodam no Node: terminus-tests/roles-unit.test.mjs); o units/roles.js liga as `deps`:
//   deps.remove(path)   apaga o arquivo → Promise<any> (lança se não conseguiu). Sem ele, ou falhando, o arquivo
//                       ganha `{"v":0}`: o gancho só lê o papel com `v === 1`, então nada mais se imprime.
//
// Lê dos outros: `snap.automation.groups` (o G1, com os `links`), `snap.sessions` (quem está no ar),
// `svc.personas.custom()` (as do dono), `svc.io` (a pasta `papeis` do modo e a gravação condicionada).

import { roleOf, roleFile } from '../lib/roles.js';
import { AGENT_NAME } from '../lib/relay.js';
import { leaderOf as linkLeaderOf } from '../lib/links.js';

/** O nome do arquivo do papel: o mesmo do Electron e do gancho (só letras, números e hífen). */
export const roleName = (id) => `${String(id).replace(/[^\w-]/g, '')}.json`;
/** O que fica no lugar de um papel que não se conseguiu apagar: o gancho o ignora. */
export const TOMBSTONE = '{"v":0}';
/** De quanto em quanto se confere se há o que gravar. */
export const ROLES_EVERY_MS = 1000;

const message = (e) => String(e?.message ?? e);

/**
 * O que o `writeRoles` do Electron quer no disco, para um retrato: sessionId → o JSON do papel. Literal.
 * @param {any} snap  o retrato (sessions; automation.groups do G1, com os `links` de cada grupo)
 * @param {any[]} personas  as do dono
 * @returns {Map<string, string>}
 */
export function wantedRoles(snap, personas = []) {
  const online = new Set((snap?.sessions ?? []).map((s) => s.id));
  const want = new Map();
  const all = snap?.automation?.groups ?? [];
  for (const g of all) {
    // os grupos ligados a este (09/11): o nome, o modo e o líder de lá
    const linked = (g.links ?? []).flatMap((l) => {
      const o = all.find((x) => x.id === l.groupId);
      if (!o) return [];
      const lead = o.members.find((m) => m.sessionId === linkLeaderOf(o));
      return [{ name: o.name, mode: l.mode, leader: lead ? (lead.peer ?? lead.handle) : null, leaderAgent: lead ? (AGENT_NAME[lead.agent ?? 'claude'] ?? 'Claude Code') : null, leaderOnline: !!lead && online.has(lead.sessionId) }];
    });
    for (const m of g.members ?? []) {
      if (want.has(m.sessionId) || !roleName(m.sessionId).slice(0, -5)) continue;
      const f = roleFile(roleOf(g, m.sessionId, { online, personas, linked }));
      if (f) want.set(m.sessionId, JSON.stringify(f));
    }
  }
  return want;
}

export function createRoles(svc, deps = {}) {
  /** sessionId → o JSON gravado (só grava o que mudou) */
  const written = new Map();
  let swept = false;
  let failed = false;
  let want = null;
  let wantKey = null;
  let dirty = false;
  let busy = false;

  const owner = () => svc.mode?.mode === 'owner' && svc.mode.writes === true;
  const join = (...p) => (svc.io?.join ? svc.io.join(...p) : p.join('/'));

  /** Apaga; sem conseguir, deixa o arquivo sem papel (o gancho não imprime nada). */
  async function drop(file) {
    const io = svc.io;
    try {
      if (typeof deps.remove !== 'function') throw new Error('sem como apagar');
      await deps.remove(file);
      // o `del` do Windows sai com 0 até quando não apaga: confere
      if (!(await io.fileInfo(file))) return;
    } catch {}
    const cur = await io.readText(file);
    if (cur == null || cur === TOMBSTONE) return;
    await io.fileHost.write(file, TOMBSTONE, cur);
  }

  /** Leva o que o retrato quer ao disco. */
  async function sync() {
    if (busy || !dirty || !want || !owner()) return;
    const io = svc.io;
    const dir = io?.paths?.roles;
    if (!io || !dir) return;
    busy = true;
    dirty = false;
    const target = want;
    try {
      // na abertura: os papéis de grupos que não existem mais saem
      if (!swept) {
        swept = true;
        const keep = new Set([...target.keys()].map(roleName));
        for (const f of (await io.listFiles(dir)) ?? []) if (!keep.has(f.name)) await drop(join(dir, f.name));
      }
      for (const [id, json] of target) {
        if (written.get(id) === json) continue;
        const file = join(dir, roleName(id));
        const cur = await io.readText(file);
        if (cur !== json) await io.fileHost.write(file, json, cur);
        written.set(id, json);
      }
      for (const id of [...written.keys()]) {
        if (target.has(id)) continue;
        await drop(join(dir, roleName(id)));
        written.delete(id);
      }
      failed = false;
    } catch (e) {
      if (!failed) svc.log?.(`papéis: não gravei (${message(e)})`);
      failed = true;
      dirty = true; // tenta de novo na próxima volta
    } finally {
      busy = false;
    }
  }

  svc.on('snapshot', (snap) => {
    // sem os grupos do G1 no retrato (o motor ainda não leu o automations.json) não se sabe quem está em grupo:
    // nada muda no disco — senão a varredura da abertura apagaria os papéis de todos
    if (!owner() || !Array.isArray(snap?.automation?.groups)) return;
    const w = wantedRoles(snap, svc.personas?.custom?.() ?? []);
    const key = JSON.stringify([...w]);
    if (key === wantKey) return;
    want = w;
    wantKey = key;
    dirty = true;
  });
  svc.on('engine', () => {
    // outras pastas: começa de novo (a varredura dos órfãos vale para a pasta nova)
    written.clear();
    swept = false;
    want = null;
    wantKey = null;
    dirty = false;
  });
  svc.every(ROLES_EVERY_MS, () => sync(), 'papéis');
  svc.handle('roles.state', () => ({ owner: owner(), written: [...written.keys()], failed, pending: dirty }));
  return { sync, wanted: () => want, written };
}
