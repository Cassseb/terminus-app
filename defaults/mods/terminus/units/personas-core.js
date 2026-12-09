// Terminus · o miolo da parte `personas` (pacote G5): as personas do Terminus (lib/personas.js, sem mudar) e as
// do dono em `<dados>/personas/*.md`, lidas de novo a cada 10 s (o `customPersonas` do main.mjs do Terminus em
// Electron); "Nova persona" pelo `PERSONA_TEMPLATE` e "Abrir a pasta" (o `personaOp` dele).
//
// Sem `herdr` aqui (os testes rodam no Node: terminus-tests/personas-unit.test.mjs); o units/personas.js liga as
// `deps` ao app:
//   deps.open(path)   abre a pasta, ou o arquivo no editor do sistema → Promise<{ ok } | { error }>
//   deps.mkdir(dir)   cria a pasta → Promise<any>
//
// Lê do `svc.io` do modo: no espelho, a pasta do Electron (só lida — "Nova persona" fica desligada, porque no
// espelho nada se grava nas pastas dele); no dono, a do `dataDir`.
//
// O que esta parte expõe:
//   svc.personas = { custom(), all(), members(), byId(id), refresh() }   (o G1 passa `custom` ao createAutomation)
//   no retrato     snap.personas = as que valem, sem o corpo (o `snapshot.personas` do Electron)
//   pedidos        'persona.list' → snap.personas · 'persona.new' → { ok, file } | { error } · 'persona.folder' → { ok, dir } | { error }

import { parsePersona, allPersonas, memberPersonas, personaById, PERSONA_TEMPLATE } from '../lib/personas.js';
import { T } from '../texts/members.js';

/** De quanto em quanto as do dono são lidas de novo (o Electron: 10 s). */
export const PERSONAS_EVERY_MS = 10_000;

const message = (e) => String(e?.message ?? e);

/** As personas para o retrato: as que valem, sem o corpo. */
export const personasView = (custom = []) => allPersonas(custom).map(({ body: _, ...p }) => p);

/**
 * As do dono, de uma pasta: cada `<id>.md` que o `parsePersona` aceita, na ordem do nome.
 * @param {{ listFiles(dir): Promise<Array<{ name: string, size: number, mtime: number }> | null>, readText(path): Promise<string | null>, join(...p): string }} io
 * @returns {Promise<{ list: any[], key: string }>}  `key` muda quando algum arquivo muda
 */
export async function readCustom(io, dir, known = null) {
  const files = (await io.listFiles(dir)) ?? [];
  const md = files.filter((f) => f.name.endsWith('.md')).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const key = `${dir}|${md.map((f) => `${f.name}:${f.size}:${f.mtime}`).join('|')}`;
  if (known && known.key === key) return known;
  const list = [];
  for (const f of md) {
    const text = await io.readText(io.join(dir, f.name));
    if (text == null) continue;
    const p = parsePersona(text, f.name.slice(0, -3).toLowerCase());
    if (p) list.push(p);
  }
  return { list, key };
}

export function createPersonas(svc, deps = {}) {
  let read = { list: [], key: null };
  let loading = null;

  const dir = () => svc.io?.paths?.personas ?? null;
  const join = (...p) => (svc.io?.join ? svc.io.join(...p) : p.join('/'));
  const custom = () => read.list;

  async function refresh(force = false) {
    const io = svc.io;
    const d = dir();
    if (!io || !d) return read.list;
    if (loading) return loading;
    loading = (async () => {
      try {
        read = await readCustom({ listFiles: io.listFiles, readText: io.readText, join }, d, force ? null : read);
      } catch (e) {
        svc.log?.(`personas: ${message(e)}`);
      } finally {
        loading = null;
      }
      return read.list;
    })();
    return loading;
  }

  /** Uma nova pelo modelo (`minha-persona-N.md`), aberta no editor. Só no dono: no espelho nada se grava. */
  async function newPersona() {
    if (svc.mode?.writes !== true) return { error: T.mirror };
    const io = svc.io;
    const d = dir();
    if (!io || !d) return { error: T.notReady };
    const names = new Set(((await io.listFiles(d)) ?? []).map((f) => f.name.toLowerCase()));
    let n = 1;
    while (names.has(`minha-persona-${n}.md`)) n++;
    const file = join(d, `minha-persona-${n}.md`);
    try {
      // o writeTextFile cria as pastas que faltam
      await io.fileHost.write(file, PERSONA_TEMPLATE, null);
    } catch (e) {
      return { error: message(e) };
    }
    read = { ...read, key: null };
    const o = await Promise.resolve(deps.open?.(file)).catch((e) => ({ error: message(e) }));
    return o?.error ? { error: o.error, file } : { ok: true, file };
  }

  /** Abre a pasta das personas do dono (criada antes, no dono). */
  async function openFolder() {
    const io = svc.io;
    const d = dir();
    if (!io || !d) return { error: T.notReady };
    if ((await io.listFiles(d)) == null) {
      if (svc.mode?.writes !== true) return { error: T.noPersonasFolder };
      await Promise.resolve(deps.mkdir?.(d)).catch(() => null);
    }
    const o = await Promise.resolve(deps.open?.(d)).catch((e) => ({ error: message(e) }));
    return o?.error ? { error: o.error } : { ok: true, dir: d };
  }

  svc.on('snapshot', (snap) => {
    if (snap) snap.personas = personasView(read.list);
  });
  svc.on('engine', () => {
    // o motor nasceu (ou outras pastas: o modo mudou): lê de novo já, pela fila da anfitriã
    read = { list: read.list, key: null };
    svc.request?.('persona.list')?.catch?.(() => null);
  });
  svc.every(PERSONAS_EVERY_MS, () => refresh(), 'personas');
  svc.handle('persona.list', async () => {
    await refresh();
    return personasView(read.list);
  });
  svc.handle('persona.new', () => newPersona());
  svc.handle('persona.folder', () => openFolder());

  svc.personas = {
    custom,
    all: () => allPersonas(read.list),
    members: () => memberPersonas(read.list),
    byId: (id) => personaById(id, read.list),
    refresh: () => refresh(true),
  };
  return { refresh, newPersona, openFolder, custom };
}
