// Terminus · as contas da aba Ajustes (pacote S7), sem `herdr` nem `gpui-kit`, para o Node testar
// (terminus-tests/look-screen.test.mjs): as linhas das respostas prontas (editar, tirar, salvar), os cartões dos
// temas, e o jeito do notch de agora. O desenho está em view/settings-screen.js.
import { cleanQuickReplies, QUICK_MAX } from "../lib/config-io.js";
import { THEME_FILES, THEME_NAMES, NOTCH_LAYOUTS } from "../look.js";

// ── As respostas prontas: uma lista de linhas { key, text, gone? } ───────────────────────────────
/** As linhas de uma lista salva, cada uma com a chave que a acompanha (a chave não muda quando o texto muda). */
export const rowsOf = (list, seq) => (Array.isArray(list) ? list : []).map((text) => ({ key: seq(), text: String(text ?? "") }));

/** Os textos das linhas que valem (as que estão saindo não contam). */
export const liveTexts = (rows) => (rows ?? []).filter((r) => !r.gone).map((r) => r.text);

/** A lista que se grava: limpa (sem vazias nem repetidas, até QUICK_MAX). */
export const listOf = (rows) => cleanQuickReplies(liveTexts(rows));

/** A linha com o texto novo (em branco, a linha sai). Devolve a lista nova de linhas, sem mudar a velha. */
export function withText(rows, key, text, now = Date.now()) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return rows.map((r) => (r.key !== key ? r : clean ? { ...r, text: clean } : { ...r, text: "", gone: true, goneAt: now }));
}

/** A linha tirada: some pela altura (continua na lista, fechando, até `purge`). */
export const withoutRow = (rows, key, now = Date.now()) => rows.map((r) => (r.key === key && !r.gone ? { ...r, gone: true, goneAt: now } : r));

/** Tira da lista as que já terminaram de sair (`ms` depois). */
export const purge = (rows, now, ms) => rows.filter((r) => !r.gone || now - (r.goneAt ?? 0) < ms);

/** Cabe mais uma resposta? */
export const canAdd = (rows) => liveTexts(rows).length < QUICK_MAX;

/** As linhas e a lista salva dizem o mesmo? (uma repetida some ao salvar: aí as linhas se refazem). */
export const sameList = (a, b) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

// ── Os temas ─────────────────────────────────────────────────────────────────────────────────────
/**
 * Os cartões de tema do Terminus (Preto e Vidro) para a tela: as cores de cada um, vindas do `themes()` do app quando
 * o tema já está na pasta, senão do arquivo que a parte vai gravar (`installed: false`: o cartão fica apagado).
 * @param {Array<{ name: string, colors: Record<string, string> }>} themes o `themes()` do app
 * @param {string | null} current o tema de agora (`settings().theme`)
 */
export function themeCards(themes, current) {
  const byName = new Map((themes ?? []).map((x) => [x.name, x]));
  return THEME_NAMES.map((name) => {
    const found = byName.get(name);
    const file = THEME_FILES[name];
    const c = found?.colors ?? {};
    return {
      name,
      id: name.replace(/^terminus-/, ""),
      installed: Boolean(found),
      on: current === name,
      colors: {
        background: c.background ?? file.background,
        chrome: c.chrome ?? file.colors?.chrome ?? file.background,
        accent: c.accent ?? file.ansi[4],
        foreground: c.foreground ?? file.foreground,
      },
    };
  });
}

// ── O notch ──────────────────────────────────────────────────────────────────────────────────────
/** O jeito do notch de agora, do `terminus.notch.layout` do shared (sem ele, a barra no topo). */
export const notchLayoutNow = (value) => (NOTCH_LAYOUTS.includes(value) ? value : "top");

/** O comando de cada jeito (o ramo do notch escuta `terminus.notch-layout-<jeito>`). */
export const notchCommand = (layout) => `terminus.notch-layout-${layout}`;

// ── O tamanho do texto ───────────────────────────────────────────────────────────────────────────
export const zoomPercent = (zoom) => Math.round((Number(zoom) || 1) * 100);

/** O nome do arquivo do dia (o do Electron: terminus-config-AAAA-MM-DD.json). */
export const exportName = (now) => `terminus-config-${new Date(now).toISOString().slice(0, 10)}.json`;
