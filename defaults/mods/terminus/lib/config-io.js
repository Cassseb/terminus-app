// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/config-io.mjs, c2601d8), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// Levar a configuração para outro computador (29/09: "levar a configuração
// para outro PC — exportar e importar gatilhos, grupos e preferências num
// arquivo"). Funções puras: quem abre as janelas de salvar e abrir, e grava, é
// main.mjs.
//
// Importar SOMA, não substitui: os gatilhos e os grupos do arquivo entram ao
// lado dos daqui (o do mesmo id é trocado pelo do arquivo), e nada daqui se
// perde. As preferências, a aparência e as respostas prontas passam a ser as
// do arquivo — e, antes, uma cópia da configuração de agora fica guardada.
import { normalizeGroup, normalizeTrigger } from './automation.js';

export const CONFIG_FORMAT = 'terminus-config';
// da aparência, o que é gosto (as posições na tela são de cada monitor, ficam)
export const LOOK_KEYS = ['layout', 'dock', 'theme', 'macPlace', 'view', 'textScale'];
export const QUICK_MAX = 12;
export const QUICK_LEN = 300;

/** As respostas prontas limpas: texto, sem repetição, no máximo QUICK_MAX. */
export function cleanQuickReplies(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const t = String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, QUICK_LEN);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= QUICK_MAX) break;
  }
  return out;
}

/**
 * O arquivo que se leva: um objeto, pronto para JSON.
 * @param {{ prefs: object, look: object, quickReplies: string[], triggers: any[], groups: any[], version: string, now: number }} o
 */
export function exportConfig({ prefs, look, quickReplies, triggers, groups, version, now }) {
  const pickedLook = {};
  for (const k of LOOK_KEYS) if (look?.[k] != null) pickedLook[k] = look[k];
  return {
    format: CONFIG_FORMAT,
    v: 1,
    exportedAt: new Date(now).toISOString(),
    app: version,
    prefs: { ...prefs },
    look: pickedLook,
    quickReplies: cleanQuickReplies(quickReplies),
    triggers: triggers ?? [],
    groups: groups ?? [],
  };
}

/**
 * Lê o arquivo e fica só com o que esta versão conhece. Arquivo de outro
 * programa ou de uma versão futura é recusado com o motivo.
 * @param {string} text
 * @param {{ prefKeys: string[], lookValues: Record<string, string[]> }} known
 */
export function parseConfig(text, { prefKeys, lookValues }) {
  let d;
  try {
    d = JSON.parse(String(text).replace(/^﻿/, ''));
  } catch {
    throw new Error('o arquivo não é uma configuração do Terminus (não é JSON)');
  }
  if (!d || typeof d !== 'object' || d.format !== CONFIG_FORMAT) throw new Error('o arquivo não é uma configuração do Terminus');
  if (d.v !== 1) throw new Error(`a configuração é de uma versão mais nova do Terminus (${d.app ?? '?'}) — atualize este antes de importar`);
  const prefs = {};
  for (const k of prefKeys) if (typeof d.prefs?.[k] === 'boolean') prefs[k] = d.prefs[k];
  const look = {};
  for (const k of LOOK_KEYS) if (lookValues[k]?.includes(d.look?.[k])) look[k] = d.look[k];
  return {
    prefs,
    look,
    quickReplies: Array.isArray(d.quickReplies) ? cleanQuickReplies(d.quickReplies) : null,
    triggers: Array.isArray(d.triggers) ? d.triggers : [],
    groups: Array.isArray(d.groups) ? d.groups : [],
    exportedAt: typeof d.exportedAt === 'string' ? d.exportedAt : null,
    app: typeof d.app === 'string' ? d.app : null,
  };
}

/**
 * Os gatilhos e os grupos do arquivo somados aos daqui. O que não passa na
 * validação, ou o grupo com uma sessão que aqui já está noutro grupo, fica de
 * fora, com o porquê.
 * @param {{ current: { triggers: any[], groups: any[] }, incoming: { triggers: any[], groups: any[] }, now: number }} o
 */
export function mergeAutomations({ current, incoming, now }) {
  const triggers = [...current.triggers];
  const groups = [...current.groups];
  const skipped = [];
  let addedTriggers = 0;
  let addedGroups = 0;
  for (const raw of incoming.triggers) {
    let t;
    try {
      t = normalizeTrigger(raw, now);
    } catch (e) {
      skipped.push(`um gatilho: ${e.message}`);
      continue;
    }
    const i = triggers.findIndex((x) => x.id === t.id);
    if (i >= 0) triggers[i] = t;
    else triggers.push(t);
    addedTriggers += 1;
  }
  for (const raw of incoming.groups) {
    let g;
    try {
      g = normalizeGroup(raw, now, []);
    } catch (e) {
      skipped.push(`o grupo “${raw?.name ?? '?'}”: ${e.message}`);
      continue;
    }
    // uma sessão, um grupo (como ao salvar um grupo)
    const clash = g.members.find((m) => groups.some((x) => x.id !== g.id && x.members.some((y) => y.sessionId === m.sessionId)));
    if (clash) {
      skipped.push(`o grupo “${g.name}”: a sessão “${clash.title ?? clash.peer}” já está num grupo daqui`);
      continue;
    }
    const i = groups.findIndex((x) => x.id === g.id);
    if (i >= 0) groups[i] = g;
    else groups.push(g);
    addedGroups += 1;
  }
  return { triggers, groups, addedTriggers, addedGroups, skipped };
}
