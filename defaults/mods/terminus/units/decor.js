// Terminus · a parte `decor` (pacote G2): o vínculo grupo↔espaço (3.7 do desenho das fases 3, 4 e 6), o rótulo
// `terminus.group` nos terminais dos membros e o `shared("terminus.decor")` que o espaço, o agente e a aba desenham
// (as edições conferidas do scripts/terminus_build.rs). O cálculo é de decor.js (puro, com testes); aqui só a ligação
// ao serviço e ao app.
//
// De onde vêm os grupos, em ordem:
//   1. `svc.groups` (uma função, ou a lista): o G1 a instala com o motor das automações — os grupos de agora, na memória;
//   2. o `automations.json` das pastas do modo (as do Electron no espelho: SÓ LIDO, nunca gravado), pelo fileInfo/readText.
// Em qualquer modo a decoração aparece (ler o grupo não grava nada). O rótulo, por ser uma escrita no núcleo, só no dono.
//
// O que a parte dá às outras (G5 abre o membro numa aba do espaço do grupo, G6 reabre nele):
//   svc.groupSpace(groupId)                 → o id do espaço do grupo agora, ou null
//   svc.request('decor.space', { group })   → { space }
//   svc.request('decor.ensureSpace', { group, name?, folder? })
//                                           → { space, created } — o espaço do grupo; sem ele, cria um (`space.new`, sem trocar
//                                             o que está à vista) com o nome do grupo e o reserva até o primeiro membro entrar nele
//   svc.request('decor.state')              → { published, groups }
//   svc.request('decor.organize', { group?, dryRun? })  → o plano (dryRun) ou { renamed, moved }
//   svc.on('decor', (published) => …)       a decoração mudou
// Quem acha o terminal de um membro pelo `tm label`: o rótulo é `terminus.group=<id do grupo>` (GROUP_LABEL).

import { spaces, panes, terminals, run, hc, setShared, shared } from 'herdr';
import { computeDecor, planLabels, planOrganize, applyOrganize, whyBlocked, stable, DECOR_KEY, EMPTY_DECOR, GROUP_LABEL } from '../decor.js';

/** A olhada que recalcula (os terminais mudam de aba, as sessões abrem e fecham). */
const EVERY_MS = 1500;
/** O rótulo que falhou espera isto antes de tentar de novo. */
const LABEL_RETRY_MS = 30_000;
/** No máximo tantos `tm label` por olhada. */
const LABELS_PER_TICK = 4;

export default {
  name: 'decor',
  pkg: 'G2',
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    const state = {
      last: stable(shared(DECOR_KEY) ?? EMPTY_DECOR),
      result: null,
      /** grupo → espaço que o `ensureSpace` criou (até o primeiro membro entrar nele) */
      reserved: new Map(),
      labelFailed: new Map(),
      file: { key: null, groups: null },
    };

    /** Os grupos de agora: do motor (svc.groups) ou, sem ele, do automations.json (só lido). null: ainda não deu. */
    async function readGroups() {
      const own = typeof svc.groups === 'function' ? svc.groups() : svc.groups;
      if (Array.isArray(own)) return own;
      const io = svc.io;
      const file = io?.paths?.automations;
      if (!file) return null;
      const info = await io.fileInfo(file);
      if (!info) return (state.file = { key: 'none', groups: [] }).groups;
      const key = `${info.size}|${info.mtime}`;
      if (state.file.key === key) return state.file.groups;
      const text = await io.readText(file);
      if (text == null) return state.file.groups;
      try {
        const data = JSON.parse(String(text).replace(/^﻿/, ''));
        state.file = { key, groups: Array.isArray(data?.groups) ? data.groups : [] };
      } catch {
        // ilegível: fica a leitura anterior (o dono do arquivo é o Electron, ou o motor; nunca se mexe nele)
      }
      return state.file.groups;
    }

    /** O terminal de uma sessão: o que o retrato já achou, ou o term.js. */
    const terminalOf = (id) => {
      const s = svc.snap?.sessions?.find((x) => x.id === id);
      if (!s) return null;
      return s.where?.terminal ?? svc.io?.term?.terminalOf(s) ?? null;
    };

    function look(groups) {
      return computeDecor({ groups, terminalOf, terminals: terminals(), panes: panes(), spaces: spaces(), reserved: state.reserved });
    }

    async function refresh() {
      if (!svc.io) return null;
      const groups = await readGroups();
      if (!groups) return null;
      const result = look(groups);
      state.result = { ...result, groupsList: groups };
      for (const [g] of [...state.reserved]) if (result.groups[g]?.source !== 'reserved' && result.groups[g]?.space) state.reserved.delete(g);
      const key = stable(result.published);
      if (key !== state.last) {
        state.last = key;
        setShared(DECOR_KEY, result.published);
        svc.emit('decor', result.published);
      }
      if (svc.mode?.writes === true) await syncLabels(result, groups);
      return state.result;
    }

    /** `tm label <t> terminus.group=<id>` nos terminais dos membros; só o que mudou, e uma vez em cada falha. */
    async function syncLabels(result, groups) {
      const todo = planLabels({ groups, byGroup: result.groups, terminals: terminals(), sessions: svc.snap?.sessions ?? [], terminalOf });
      const t = Date.now();
      let n = 0;
      for (const { address, value } of todo) {
        if (n >= LABELS_PER_TICK) break;
        const failed = state.labelFailed.get(`${address}=${value}`);
        if (failed && t - failed < LABEL_RETRY_MS) continue;
        n += 1;
        try {
          const r = await hc(['label', address, `${GROUP_LABEL}=${value}`]);
          if (r?.code === 0) state.labelFailed.delete(`${address}=${value}`);
          else state.labelFailed.set(`${address}=${value}`, t);
        } catch {
          state.labelFailed.set(`${address}=${value}`, t);
        }
      }
    }

    svc.every(EVERY_MS, async () => {
      await refresh();
    }, 'decor');

    svc.groupSpace = (id) => state.result?.groups?.[id]?.space ?? null;
    svc.decor = { published: () => state.result?.published ?? EMPTY_DECOR, groups: () => state.result?.groups ?? {}, refresh };

    svc.handle('decor.state', async () => {
      const r = (await refresh()) ?? state.result;
      return { published: r?.published ?? EMPTY_DECOR, groups: r?.groups ?? {} };
    });

    svc.handle('decor.space', async ({ group } = {}) => {
      const r = (await refresh()) ?? state.result;
      return { space: r?.groups?.[group]?.space ?? null };
    });

    // O espaço do grupo; criado quando não há (um grupo novo, sem membro aberto ainda).
    svc.handle('decor.ensureSpace', async ({ group, name = null, folder = null } = {}, { sleep }) => {
      const r = (await refresh()) ?? state.result;
      const have = r?.groups?.[group]?.space;
      if (have) return { space: have, created: false };
      if (svc.mode?.editable === false) return { error: 'mirror' };
      const g = (r?.groupsList ?? []).find((x) => x.id === group);
      const title = String(name ?? g?.name ?? '').trim();
      if (!title) return { error: 'group-gone' };
      const before = new Set(spaces().map((s) => s.id));
      run('space.new', { name: title, focus: false, ...(folder ? { folder } : {}) });
      for (let i = 0; i < 40; i++) {
        await sleep(100);
        const made = spaces().find((s) => !before.has(s.id));
        if (made) {
          state.reserved.set(group, made.id);
          await refresh();
          return { space: made.id, created: true };
        }
      }
      return { error: 'space-timeout' };
    });

    // O Organizar: dryRun devolve o plano (a prévia); sem ele, faz — com o plano refeito na hora, sobre a tela de agora.
    svc.handle('decor.organize', async ({ group = null, dryRun = false } = {}, { sleep }) => {
      const r = (await refresh()) ?? state.result;
      const snap = svc.snap;
      if (!snap || !r) return { error: 'not-ready' };
      const groups = r.groupsList ?? [];
      const wanted = group ? groups.filter((g) => g.id === group) : groups;
      if (group && !wanted.length) return { error: 'group-gone' };
      const blocked = {};
      for (const g of wanted) {
        for (const m of g.members ?? []) {
          const s = snap.sessions?.find((x) => x.id === m.sessionId);
          const address = s ? terminalOf(s.id) : null;
          if (!s || !address) continue;
          const lines = await svc.io.term.screen(address).catch(() => null);
          blocked[s.id] = whyBlocked(s, lines);
        }
      }
      const planned = planOrganize({ groups, groupId: group, sessions: snap.sessions ?? [], terminalOf, panes: panes(), spaces: spaces(), blocked });
      if (planned.error || dryRun) return planned;
      const done = await applyOrganize(planned, { run, spaces, sleep });
      await refresh();
      return { ok: true, ...done, plan: planned.plan };
    });
  },
};
