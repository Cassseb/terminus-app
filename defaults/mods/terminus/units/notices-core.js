// Terminus · o miolo da parte `notices` (pacote T1): os avisos do motor das automações viram aviso do app e som, e
// entram na fila do que pede você (`svc.attention`). É o que o App.tsx do Terminus em Electron faz com o
// `znotch:events` (o `chime` e o Toast que desce da barra: "Contexto chegou a 82% em berger02", "Feito em X",
// "Não consegui em X: motivo") e com os avisos de gatilho que esperam a sua confirmação (o TriggerCard).
//
// Sem `herdr` aqui (os testes rodam no Node: terminus-tests/triggers-screen.test.mjs); o units/notices.js liga as
// `deps`:
//   deps.notify({ title, body?, level, action? })   o aviso do app (o toast; o clique vai ao terminal da sessão)
//   deps.playSound('done' | 'blocked')                o som do app (o settings.json decide se toca)
//   deps.now?(), deps.log?(linha)
//
// O que esta parte expõe:
//   atenção   svc.attend('triggers', …)   os gatilhos que esperam a sua confirmação (kind 'trigger'), de
//                                          snap.automation.notices, na ordem do motor: { id (o do aviso), noticeId,
//                                          triggerId, at, title, text, action, question, sessions[], sessionId,
//                                          readOnly, why }. No espelho e no parado vêm `readOnly: true` (os avisos são
//                                          do Terminus (Electron)): quem desenha NÃO oferece Rodar agora / Ignorar.
//             svc.attend('automation-notices', …)   os avisos passageiros (kind 'notice'), um por leva do motor:
//                                          { id, title, body, level ('info' | 'ask' | 'ok' | 'error'), sessionId,
//                                          terminal, at, count, system }. `system`: um "Só avisar" (o Electron também
//                                          o dá como notificação do sistema: com a janela escondida, é do notch, D8).
//                                          Ficam até 60 s (no máximo 8); quem os mostra fecha com `toast.dismiss`.
//   pedidos   'toast.dismiss' { id } | { all: true } → { ok }
//             'triggers.counts'                     → { enabled, total, waiting }
//   leitura   svc.triggerCounts()  → { enabled, total, waiting }   ("Gatilhos N" da barra do notch)
//             svc.toasts()         → os avisos passageiros de agora (a mesma lista da atenção)
import { attentionItems, triggerCounts } from "../view/triggers-calc.js";
import { T as TEXTS } from "../texts/triggers.js";

/** O Electron deixa cada aviso na barra por tanto tempo (o notch usa o mesmo). */
export const TOAST_MS = 5000;
/** Os avisos passageiros ficam na fila do que pede você por tanto tempo… */
export const NOTICE_KEEP_MS = 60_000;
/** …e no máximo tantos (o `.slice(-8)` do Electron). */
export const NOTICE_MAX = 8;

const LEVELS = { ok: "success", error: "error", ask: "warning", info: "info" };

/**
 * Uma leva de eventos do motor (o `emit`: o gatilho que disparou, "Feito em X", "Não consegui em X: motivo") vira um
 * aviso do app — o primeiro da leva, como o Toast do Electron, com os outros contados no corpo —, o som (o de
 * "precisa de você" quando pede confirmação ou falhou; o de "terminou" no resto) e o item da fila do que pede você.
 * `snap` dá o terminal da sessão (o clique no aviso vai a ele). null quando a leva não tem o que mostrar.
 */
export function toastOf(events, snap, { id = "auto", at = Date.now(), system = false } = {}, Tx = TEXTS) {
  const list = (events ?? []).filter((e) => e && e.title);
  if (!list.length) return null;
  const first = list[0];
  const s = first.sessionId ? (snap?.sessions ?? []).find((x) => x.id === first.sessionId) : null;
  const terminal = s?.where?.terminal ?? null;
  const more = list.length - 1;
  const body = [first.body, more > 0 ? Tx.more(more) : null].filter(Boolean).join(" · ");
  return {
    toast: { title: first.title, ...(body ? { body } : {}), level: LEVELS[first.level] ?? "info", ...(terminal ? { action: { name: "pane.focus", args: { terminal } } } : {}) },
    sound: list.some((e) => e.level === "ask" || e.level === "error") ? "blocked" : "done",
    item: { kind: "notice", id, key: id, title: first.title, body: body || null, level: first.level ?? "info", sessionId: first.sessionId ?? null, terminal, at, count: list.length, system },
  };
}

/** Os avisos que ainda valem: os de menos de `keepMs`, no máximo `max` (os mais novos). */
export function liveToasts(list, now, { keepMs = NOTICE_KEEP_MS, max = NOTICE_MAX } = {}) {
  return (list ?? []).filter((x) => now - x.at < keepMs).slice(-max);
}

/** Liga a parte ao serviço. Devolve o que os testes olham. */
export function createNotices(svc, deps = {}) {
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? ((line) => svc.log?.(line));
  let seq = 0;
  let toasts = [];
  /** Os títulos dos "Só avisar" que acabaram de chegar (o `notify` do motor vem antes da leva de eventos). */
  const system = new Set();

  const publishToasts = () => svc.attend?.("automation-notices", toasts);
  const prune = () => {
    const next = liveToasts(toasts, now());
    if (next.length === toasts.length) return false;
    toasts = next;
    return true;
  };

  svc.on?.("automation.notify", (n) => {
    if (n?.title) system.add(n.title);
    log(`gatilho: só avisar — ${n?.title ?? ""}`);
  });

  svc.on?.("automation.events", (events) => {
    const list = Array.isArray(events) ? events : [];
    const sys = list.some((e) => system.has(e?.title));
    system.clear();
    const r = toastOf(list, svc.snap, { id: `auto-${now()}-${++seq}`, at: now(), system: sys });
    if (!r) return;
    try {
      deps.notify?.(r.toast);
    } catch (e) {
      log(`aviso do gatilho: ${e?.message ?? e}`);
    }
    try {
      deps.playSound?.(r.sound);
    } catch {
      // sem som: o aviso já foi
    }
    toasts = liveToasts([...toasts, r.item], now());
    publishToasts();
  });

  svc.on?.("snapshot", (snap) => {
    // o `view` do motor já está em snap.automation (a parte `automation` liga antes desta)
    try {
      svc.attend?.("triggers", attentionItems(snap?.automation ?? null));
    } catch (e) {
      log(`gatilhos na atenção: ${e?.message ?? e}`);
    }
    if (prune()) publishToasts();
  });

  svc.handle?.("toast.dismiss", (p) => {
    const before = toasts.length;
    toasts = p?.all ? [] : toasts.filter((x) => x.id !== p?.id);
    if (toasts.length !== before) publishToasts();
    return { ok: true };
  });
  const counts = () => triggerCounts(svc.snap?.automation ?? null);
  svc.handle?.("triggers.counts", () => counts());
  svc.triggerCounts = counts;
  svc.toasts = () => toasts.slice();

  return {
    get toasts() {
      return toasts.slice();
    },
    counts,
  };
}
