// Terminus · o miolo da parte `look` (pacote S7): a aparência e os ajustes do Terminus. Sem `herdr` aqui (os testes
// rodam no Node: terminus-tests/look-unit.test.mjs); o units/look.js liga as `deps` ao app.
//
// ONDE SE GRAVA (look.js): o valor `terminus.look` do `shared` do app. Esta parte não tem arquivo próprio.
//
// O que a parte faz:
//   1. os temas Preto e Vidro: gravados em `themes/` na casa do app se ainda não existirem (nunca troca um que a
//      pessoa mexeu); o Herdr os lista em `themes()` e no seletor dele;
//   2. a primeira vez: quem já usava o Terminus em Electron começa com os avisos, o "o que mostrar" e as respostas
//      prontas dele (lidos do state.json, SÓ LIDO); depois de qualquer mudança aqui, nunca mais se lê;
//   3. os avisos de limite (80% e 100%, e 10 min antes do reinício da janela de 5 h), pelo aviso e o som do app —
//      só sem o Terminus em Electron aberto (aberto, é ele quem avisa);
//   4. exportar e importar a configuração (lib/config-io.js, o do Electron sem mudar). Exportar vale em todo modo
//      (no espelho, lê os gatilhos e os grupos do Electron); importar os gatilhos e os grupos só no dono — no
//      espelho entram só as preferências, a aparência e as respostas prontas.
//
// O que a parte dá às outras:
//   svc.look = { state(), pref(key), view(), quickReplies(), set(key, value), update(fn) }
//       pref('peek' | 'sound' | 'alerts' | 'resetNotice' | 'machineAlerts' | 'machine') → true/false, para quem avisa
//       (store.js `announce`: peek e sound; units/machine.js: machine e machineAlerts) conferir antes de agir.
//   pedidos  'look.state' → o estado · 'look.set' { key, value } → { ok } | { error } (key: um aviso, 'view', 'textScale',
//            'theme', 'quickReplies') · 'look.export' { folder } → { ok, path, triggers, groups } | { error }
//            · 'look.import.preview' { path } → { ok, file, app, triggers, groups, backups, mine } | { error }
//            · 'look.import.apply' { path } → { ok, triggers, groups, skipped, backup } | { error }
import { cleanQuickReplies, exportConfig, mergeAutomations, parseConfig } from "../lib/config-io.js";
import {
  LOOK_KEY, LOOK_VALUES, PREF_KEYS, NOTCH_LAYOUTS, LAYOUT_FROM_ELECTRON, LAYOUT_TO_ELECTRON, THEME_NAMES,
  createLookStore, limitNotes, scaleOf, planZoom, seedFromElectron, themeFromElectron, themeText, themeToElectron, normalizeLook, VIEWS, SCALES,
} from "../look.js";
import { T } from "../texts/look.js";

const message = (e) => String(e?.message ?? e);
/** Quantos passos de zoom no máximo por pedido (o app vai de 0,5 a 3 em décimos). */
const MAX_STEPS = 30;
const stamp = (ms) => new Date(ms).toISOString().replace(/[:.]/g, "-");

/**
 * Muda um ajuste (a tela e o pedido `look.set` usam esta mesma): um aviso, `view`, `textScale` (os passos de zoom do
 * app), `theme` (`app.theme`) ou `quickReplies`. Devolve { ok } ou { error }; nunca lança.
 * @param {{ store: ReturnType<typeof createLookStore>, run(name: string, args?: object): any, zoom(): number }} env
 */
export function applyLook(env, key, value) {
  try {
    if (PREF_KEYS.includes(key)) {
      env.store.update((s) => ({ ...s, prefs: { ...s.prefs, [key]: Boolean(value) } }));
      return { ok: true };
    }
    if (key === "view") {
      if (!VIEWS.includes(value)) return { error: T.err.unknownKey(`view=${value}`) };
      env.store.update((s) => ({ ...s, view: value }));
      return { ok: true };
    }
    if (key === "quickReplies") {
      env.store.update((s) => ({ ...s, quickReplies: cleanQuickReplies(value) }));
      return { ok: true };
    }
    if (key === "textScale") {
      if (!SCALES.includes(value)) return { error: T.err.unknownKey(`textScale=${value}`) };
      const plan = planZoom({ zoom: Number(env.zoom()), base: env.store.get().zoomBase, scale: value });
      env.store.update((s) => ({ ...s, zoomBase: plan.base }));
      const n = Math.min(MAX_STEPS, Math.abs(plan.steps));
      for (let i = 0; i < n; i++) env.run(plan.steps > 0 ? "app.zoom_in" : "app.zoom_out");
      return { ok: true, zoom: plan.target };
    }
    if (key === "theme") {
      if (typeof value !== "string" || !value) return { error: T.err.unknownKey(`theme=${value}`) };
      env.run("app.theme", { name: value });
      return { ok: true };
    }
    return { error: T.err.unknownKey(key) };
  } catch (e) {
    return { error: message(e) };
  }
}

/**
 * @param {any} svc o serviço (units.js)
 * @param {{
 *   shared(key: string): any, setShared(key: string, value: any): any,
 *   run(name: string, args?: object): any, zoom(): number, themeName(): string | null,
 *   notify(n: object): any, playSound(name: string): any,
 *   now(): number, log(line: string): void,
 *   fileInfo(path: string): Promise<{ size: number } | null>,
 *   readText(path: string): Promise<string | null>,
 *   writeText(path: string, text: string, expected: string | null): Promise<any>,
 *   appHome(): string, join(...parts: string[]): string, version(): string,
 *   notchLayout?(): string | null,
 * }} deps
 */
export function createLook(svc, deps) {
  const now = deps.now ?? Date.now;
  const log = (line) => (deps.log ?? svc.log)?.(`aparência: ${line}`);
  const store = createLookStore({ shared: deps.shared, setShared: deps.setShared });
  const env = { store, run: deps.run, zoom: deps.zoom };

  let seeded = false;
  let themesDone = false;
  /** O nível de cada janela de limite (0, 80, 100), para o aviso de cruzamento. null: ainda não li. */
  let memory = null;

  // ── os temas ──────────────────────────────────────────────────────────────────────────────────
  async function installThemes() {
    const dir = deps.join(deps.appHome(), "themes");
    for (const name of THEME_NAMES) {
      const path = deps.join(dir, `${name}.json`);
      try {
        // um tema que a pessoa já tem (ou editou) fica como está
        if (await deps.fileInfo(path)) continue;
        await deps.writeText(path, themeText(name), null);
        log(`tema ${name} instalado`);
      } catch (e) {
        log(`tema ${name}: ${message(e)}`);
      }
    }
  }

  // ── a primeira vez: o que o Electron já tinha ────────────────────────────────────────────────
  async function seed() {
    if (deps.shared(LOOK_KEY) != null) return void (seeded = true);
    const path = svc.io?.paths?.electronState;
    if (!path || !svc.io?.readText) return; // o motor ainda não nasceu: na próxima volta
    seeded = true;
    const found = seedFromElectron(await svc.io.readText(path).catch(() => null));
    if (!found) return;
    store.update((s) => ({
      ...s,
      view: found.view ?? s.view,
      prefs: { ...s.prefs, ...(found.prefs ?? {}) },
      quickReplies: found.quickReplies ?? s.quickReplies,
    }));
    log("começou com os ajustes do Terminus (Electron)");
  }

  // ── os avisos de limite ──────────────────────────────────────────────────────────────────────
  function onSnapshot(snap) {
    if (!snap) return;
    // com o Electron aberto, é ele quem avisa; a memória zera para a primeira leitura depois não avisar do que já era
    if (snap.electronAlive) {
      memory = null;
      return;
    }
    const look = store.get();
    const r = limitNotes({
      windows: snap.limits?.windows ?? [],
      stale: Boolean(snap.limits?.stale),
      memory,
      resetKey: look.resetKey,
      prefs: look.prefs,
      now: now(),
      active: (snap.sessions ?? []).some((s) => !s.agent),
    });
    memory = r.memory;
    if (r.resetKey !== look.resetKey) store.update((s) => ({ ...s, resetKey: r.resetKey }));
    for (const n of r.notes) {
      try {
        deps.notify({ title: n.title, body: n.body || undefined, level: n.level >= 100 ? "error" : n.kind === "reset" ? "info" : "warning" });
        if (n.kind === "limit" && look.prefs.sound) deps.playSound("blocked");
        log(`${n.kind === "reset" ? "aviso" : "alerta"}: ${n.title}`);
      } catch (e) {
        log(`aviso: ${message(e)}`);
      }
    }
  }

  // ── levar a configuração ─────────────────────────────────────────────────────────────────────
  const automation = () => svc.automation ?? null;
  const owner = () => automation()?.mode === "owner";

  /** A configuração de agora no formato do Electron (config-io.js). */
  function currentConfig() {
    const s = store.get();
    const layout = LAYOUT_TO_ELECTRON[deps.notchLayout?.() ?? "top"] ?? "notch";
    const data = automation()?.data ?? null;
    return exportConfig({
      prefs: s.prefs,
      look: { view: s.view, textScale: scaleOf(Number(deps.zoom()), s.zoomBase) ?? "normal", layout, theme: themeToElectron(deps.themeName?.()) },
      quickReplies: s.quickReplies,
      triggers: data?.triggers ?? [],
      groups: data?.groups ?? [],
      version: deps.version?.() ?? "",
      now: now(),
    });
  }

  async function exportOp(p) {
    const folder = typeof p?.folder === "string" ? p.folder.trim() : "";
    if (!folder) return { error: T.err.noFolder };
    const cfg = currentConfig();
    const day = new Date(now()).toISOString().slice(0, 10);
    const path = deps.join(folder, `terminus-config-${day}.json`);
    try {
      const before = await deps.readText(path);
      await deps.writeText(path, JSON.stringify(cfg, null, 2), before);
    } catch (e) {
      return { error: T.err.noWrite(message(e)) };
    }
    log(`configuração exportada: ${path} (${cfg.triggers.length} gatilhos, ${cfg.groups.length} grupos)`);
    return { ok: true, path, triggers: cfg.triggers.length, groups: cfg.groups.length };
  }

  const backupsDir = () => deps.join(deps.appHome(), "terminus", "backups");

  async function readConfigFile(path) {
    let text;
    try {
      text = await deps.readText(path);
    } catch {
      text = null;
    }
    if (text == null) return { error: T.err.noFile };
    try {
      return { cfg: parseConfig(text, { prefKeys: PREF_KEYS, lookValues: LOOK_VALUES }) };
    } catch (e) {
      return { error: message(e) };
    }
  }

  async function importPreview(p) {
    const path = typeof p?.path === "string" ? p.path : "";
    const r = await readConfigFile(path);
    if (r.error) return { error: r.error };
    const file = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
    return { ok: true, file, app: r.cfg.app, triggers: r.cfg.triggers.length, groups: r.cfg.groups.length, backups: backupsDir(), mine: !owner() };
  }

  async function importApply(p) {
    const path = typeof p?.path === "string" ? p.path : "";
    const r = await readConfigFile(path);
    if (r.error) return { error: r.error };
    const cfg = r.cfg;
    const t = now();
    // antes de mudar qualquer coisa, a configuração de agora fica guardada
    let backup;
    try {
      backup = deps.join(backupsDir(), `antes-de-importar-${stamp(t)}.json`);
      await deps.writeText(backup, JSON.stringify(currentConfig(), null, 2), null);
    } catch (e) {
      return { error: T.err.noBackup(message(e)) };
    }
    let merged = { addedTriggers: 0, addedGroups: 0, skipped: [] };
    const auto = automation();
    if (owner() && auto?.data) {
      // o `replaceConfig` do motor (automation-engine.js): troca os gatilhos e os grupos pelos somados, solta as ligações
      // de grupo que sumiram e grava na hora (o `flush` do motor)
      merged = mergeAutomations({ current: auto.data, incoming: cfg, now: t });
      auto.data.triggers = merged.triggers;
      auto.data.groups = merged.groups;
      auto.data.links = (auto.data.links ?? []).filter((l) => merged.groups.some((g) => g.id === l.a) && merged.groups.some((g) => g.id === l.b));
      auto.flush?.();
      svc.tickNow?.();
    }
    store.update((s) => ({ ...s, prefs: { ...s.prefs, ...cfg.prefs }, quickReplies: cfg.quickReplies ?? s.quickReplies, view: cfg.look.view ?? s.view }));
    if (cfg.look.textScale) applyLook(env, "textScale", cfg.look.textScale);
    const theme = themeFromElectron(cfg.look.theme);
    if (theme) applyLook(env, "theme", theme);
    const layout = LAYOUT_FROM_ELECTRON[cfg.look.layout];
    if (layout && NOTCH_LAYOUTS.includes(layout)) {
      try {
        deps.run(`terminus.notch-layout-${layout}`);
      } catch {
        // sem o notch, ninguém escuta: o formato fica de fora
      }
    }
    log(`configuração importada de ${path}: ${merged.addedTriggers} gatilhos, ${merged.addedGroups} grupos${merged.skipped.length ? `; fora: ${merged.skipped.join("; ")}` : ""} (a de antes em ${backup})`);
    return { ok: true, triggers: merged.addedTriggers, groups: merged.addedGroups, skipped: merged.skipped, backup, mine: !owner() };
  }

  // ── a parte no serviço ───────────────────────────────────────────────────────────────────────
  const api = {
    state: store.get,
    pref: (key) => store.get().prefs[key] !== false,
    view: () => store.get().view,
    quickReplies: () => store.get().quickReplies,
    set: (key, value) => applyLook(env, key, value),
    update: store.update,
    /** Para os testes: as tarefas de partida, uma volta. */
    run: async () => {
      if (!seeded) await seed();
      if (!themesDone) {
        themesDone = true;
        await installThemes();
      }
    },
  };
  svc.look = api;
  svc.on("snapshot", onSnapshot);
  svc.every(2000, () => api.run(), "aparência: o começo");
  svc.handle("look.state", () => normalizeLook(deps.shared(LOOK_KEY)));
  svc.handle("look.set", (p) => applyLook(env, p?.key, p?.value));
  svc.handle("look.export", (p) => exportOp(p));
  svc.handle("look.import.preview", (p) => importPreview(p));
  svc.handle("look.import.apply", (p) => importApply(p));
  return api;
}
