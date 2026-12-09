// Terminus: a aparência e os ajustes (pacote S7), a parte pura — sem `herdr`, para o Node testar. Quem liga isto
// ao app é units/look.js (o serviço), view/settings-screen.js (a aba Ajustes) e main.js (o seletor do painel).
//
// ONDE SE GRAVA. Os ajustes do Terminus ficam num valor só do `shared` do app, `terminus.look` (o app o guarda em
// disco; o notch faz o mesmo com `terminus.notch.*`). Assim:
//   - toda cópia do mod (o painel, o gerenciador, o notch) lê o mesmo valor na hora, sem pedido nem espera;
//   - `setShared` repinta todas as cópias, então um clique na aba Ajustes muda o painel no mesmo quadro;
//   - nada vai para o `state.json` nem para o `config.json`: nenhum dos dois é nosso para gravar (o 1º é do
//     Electron, o 2º é de quem manda no modo e na aposentadoria).
//
//   terminus.look = {
//     v: 1,
//     view: 'full' | 'limits' | 'sessions',     o que o painel mostra (o `look.view` do Electron)
//     zoomBase: número | null,                  o zoom que a pessoa chama de "normal" (o tamanho do texto é relativo a ele)
//     prefs: { peek, sound, alerts, resetNotice, machineAlerts, machine },   os mesmos nomes do Electron, todos ligados
//     quickReplies: [texto…],                   as respostas prontas do cartão (até 12)
//     resetKey: texto | null,                   o último reinício da janela de 5 h já avisado
//   }
//
// O que o app JÁ TEM não se repete aqui: o tema (Padrão e Branco são o graphite e o paper do Herdr; o "acompanhar
// o sistema" é o `appearance` dele), a fonte, o idioma, o som dos agentes e as atualizações ficam nos Ajustes do
// Herdr. Daqui saem o que o Electron tem e o app não: os temas Preto e Vidro, o tamanho do texto em passos, o
// que mostrar no painel, as respostas prontas e os avisos de limite.
import { cleanQuickReplies, QUICK_MAX } from "./lib/config-io.js";
import { thresholdAlerts } from "./lib/events.js";
import { RESET_NOTICE_MS } from "./lib/notices.js";
import { clock } from "./lib/format.js";
import { resetAt } from "./fmt.js";
import { T } from "./texts/look.js";

export { QUICK_MAX };

/** A chave do `shared`. */
export const LOOK_KEY = "terminus.look";
/** O que o painel mostra: tudo, só os limites, só as sessões (o `look.view` do Electron). */
export const VIEWS = ["full", "limits", "sessions"];
/** Os tamanhos do texto do Electron, e quanto cada um vale sobre o "normal" (o `TEXT_ZOOM` dele). */
export const SCALES = ["small", "normal", "large", "larger"];
export const TEXT_ZOOM = { small: 0.9, normal: 1, large: 1.12, larger: 1.25 };
/** Os limites do zoom do app (settings.rs: ZOOM_MIN..ZOOM_MAX). */
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;
/** Os avisos que o dono liga e desliga (o `DEFAULT_PREFS` do Electron, sem o `autostart`, que é do doutor, S5). */
export const PREF_KEYS = ["peek", "sound", "alerts", "resetNotice", "machineAlerts", "machine"];
/** Os valores que o arquivo de configuração do Electron pode trazer (o `LOOK_VALUES` dele), para o `parseConfig`. */
export const LOOK_VALUES = {
  layout: ["notch", "symbol", "side", "popup"],
  dock: ["notch", "symbol", "side"],
  theme: ["auto", "black", "dark", "light", "glass"],
  macPlace: ["below", "menubar"],
  view: VIEWS,
  textScale: SCALES,
};

const isObject = (x) => x && typeof x === "object" && !Array.isArray(x);

// ── O estado ─────────────────────────────────────────────────────────────────────────────────────
/** O valor guardado, sempre completo: o que falta ou não presta volta ao padrão. Idempotente. */
export function normalizeLook(raw) {
  const d = isObject(raw) ? raw : {};
  const prefs = {};
  for (const k of PREF_KEYS) prefs[k] = typeof d.prefs?.[k] === "boolean" ? d.prefs[k] : true;
  const base = Number(d.zoomBase);
  return {
    v: 1,
    view: VIEWS.includes(d.view) ? d.view : "full",
    zoomBase: Number.isFinite(base) && base >= ZOOM_MIN && base <= ZOOM_MAX ? base : null,
    prefs,
    quickReplies: Array.isArray(d.quickReplies) ? cleanQuickReplies(d.quickReplies) : [...T.quick.defaults],
    resetKey: typeof d.resetKey === "string" && d.resetKey ? d.resetKey : null,
  };
}

/** Um aviso ligado? (o que não foi desligado de propósito vale ligado). */
export const prefOf = (rawLook, key) => normalizeLook(rawLook).prefs[key] !== false;

/**
 * O estado sobre o `shared` (`shared(key)` e `setShared(key, valor)` do app, ou de mentira nos testes):
 * `get()` normalizado; `update(fn)` lê, muda e só grava se mudou (nada de repintar à toa).
 */
export function createLookStore({ shared, setShared, key = LOOK_KEY }) {
  const get = () => normalizeLook(shared(key));
  return {
    get,
    update(fn) {
      const cur = get();
      const next = normalizeLook(fn(cur));
      // com o valor ainda sem existir, o padrão não se grava: só uma mudança de verdade cria o valor
      if (JSON.stringify(next) !== JSON.stringify(cur)) setShared(key, next);
      return next;
    },
  };
}

/** O retrato com as respostas prontas (o `view/card.js` as lê de `snap.quickReplies`). Sem mudança, o mesmo objeto. */
export function decorateSnap(snap, look) {
  if (!snap) return snap;
  const list = look?.quickReplies ?? [];
  const same = Array.isArray(snap.quickReplies) && snap.quickReplies.length === list.length && snap.quickReplies.every((x, i) => x === list[i]);
  return same ? snap : { ...snap, quickReplies: list };
}

/**
 * Os ajustes do Electron que valem aqui, lidos do `state.json` dele (SÓ LIDO): o avisos, o que mostrar e as respostas
 * prontas. É o começo de quem já usava o Terminus em Electron; depois de uma mudança aqui, nunca mais se lê.
 * @returns {{ prefs?: object, view?: string, quickReplies?: string[] } | null}
 */
export function seedFromElectron(text) {
  let d;
  try {
    d = JSON.parse(String(text ?? "").replace(/^﻿/, ""));
  } catch {
    return null;
  }
  if (!isObject(d)) return null;
  const out = {};
  if (isObject(d.prefs)) {
    const prefs = {};
    for (const k of PREF_KEYS) if (typeof d.prefs[k] === "boolean") prefs[k] = d.prefs[k];
    if (Object.keys(prefs).length) out.prefs = prefs;
  }
  if (VIEWS.includes(d.look?.view)) out.view = d.look.view;
  if (Array.isArray(d.quickReplies)) out.quickReplies = cleanQuickReplies(d.quickReplies);
  return Object.keys(out).length ? out : null;
}

// ── O tamanho do texto: o zoom do app ────────────────────────────────────────────────────────────
const tenth = (z) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(z * 10) / 10));

/** O zoom de cada tamanho, sobre o "normal" da pessoa (`base`), na grade de décimos do app. */
export const zoomFor = (base, scale) => tenth(base * (TEXT_ZOOM[scale] ?? 1));

/**
 * Qual tamanho o zoom de agora é: 'normal' sem `base` (o zoom de agora é o normal), o que bate com a conta, ou
 * null (a pessoa mexeu no zoom por fora destes passos).
 */
export function scaleOf(zoom, base) {
  if (!Number.isFinite(zoom)) return null;
  if (base == null) return "normal";
  for (const s of SCALES) if (Math.abs(zoom - zoomFor(base, s)) < 0.015) return s;
  return null;
}

/**
 * O que fazer para chegar ao tamanho: o zoom que se quer, quantos passos de `app.zoom_in` (+) ou `app.zoom_out` (−)
 * (cada passo é 0,1) e o `base` que fica guardado. O "normal" volta ao zoom que a pessoa chamava de normal e solta a
 * conta; qualquer outro parte dele (sem base, parte do zoom de agora, que passa a ser o normal).
 */
export function planZoom({ zoom, base, scale }) {
  const normal = base ?? zoom;
  const target = scale === "normal" ? tenth(normal) : zoomFor(normal, scale);
  return { target, steps: Math.round((target - zoom) * 10), base: scale === "normal" ? null : normal };
}

// ── Os temas do Terminus ─────────────────────────────────────────────────────────────────────────
// Gravados em `themes/` na casa do app se ainda não existirem (o Herdr os lista em `themes()` e no seletor dele).
// O formato é o do settings.rs: { background, foreground, selection, cursor?, ansi[16], colors? }, tudo #rrggbb
// (em `colors`, também #rrggbbaa). Nomes em inglês de propósito: o nome do arquivo é o nome do tema, e a língua do
// Terminus muda por compilação, não por arquivo.
const ANSI = [
  "#45484f", "#dc8c95", "#a6bd91", "#d8be87", "#96b2d7", "#b5a2ce", "#8cbdc3", "#d2d4d9",
  "#818793", "#f0a5ad", "#bad5a2", "#ead2a1", "#b0cbef", "#cbb7e6", "#a4d5db", "#f0f0f2",
];

export const THEME_FILES = {
  // O escuro com o fundo preto puro (o `black` do Electron). Os painéis saem da paleta: chrome e canvas ficam pretos.
  "terminus-black": {
    background: "#000000",
    foreground: "#d2d4d9",
    selection: "#2b3544",
    cursor: "#d2d4d9",
    ansi: ANSI,
  },
  // O translúcido (o `glass` do Electron): o fundo do terminal segue opaco (o `background` do arquivo não tem
  // transparência) e os painéis ganham opacidade — o que está atrás deles, o desktop ou o fundo do layout, aparece.
  // Os cinzas discretos sobem de tom, como no Electron, para não sumirem no translúcido.
  "terminus-glass": {
    background: "#0b0d12",
    foreground: "#d6d9e0",
    selection: "#34415a",
    cursor: "#d6d9e0",
    ansi: ANSI,
    colors: {
      surface: "#0b0d12b8",
      chrome: "#07090dc2",
      canvas: "#07090d94",
      popover: "#12151cee",
      raised: "#ffffff1a",
      hover: "#ffffff14",
      selected: "#ffffff22",
      border: "#ffffff2e",
      input: "#ffffff30",
      muted: "#a3a6b6",
      dim: "#8a8da0",
    },
  },
};
export const THEME_NAMES = Object.keys(THEME_FILES);

/** O texto do arquivo do tema (com a quebra de linha no fim, como o app grava os dele). */
export const themeText = (name) => `${JSON.stringify(THEME_FILES[name], null, 2)}\n`;

const HEX6 = /^#[0-9a-fA-F]{6}$/;
const HEX68 = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const THEME_KEYS = ["background", "foreground", "selection", "cursor", "ansi", "colors"];

/** O arquivo de tema presta para o app (as regras do `parse_theme_file`, settings.rs)? null: presta; senão, o porquê. */
export function themeProblem(file) {
  if (!isObject(file)) return "não é um objeto";
  for (const k of Object.keys(file)) if (!THEME_KEYS.includes(k)) return `campo desconhecido: ${k}`;
  for (const k of ["background", "foreground", "selection"]) if (!HEX6.test(file[k] ?? "")) return `${k} não é #rrggbb`;
  if (file.cursor != null && !HEX6.test(file.cursor)) return "cursor não é #rrggbb";
  if (!Array.isArray(file.ansi) || file.ansi.length !== 16 || !file.ansi.every((c) => HEX6.test(c))) return "ansi precisa de 16 cores #rrggbb";
  for (const [k, v] of Object.entries(file.colors ?? {})) if (!HEX68.test(v)) return `colors.${k} não é #rrggbb nem #rrggbbaa`;
  return null;
}

/** Como o Electron chama o tema que o app tem hoje (o `look.theme` do arquivo de configuração); null: sem equivalente. */
export function themeToElectron(name) {
  if (name === "terminus-black") return "black";
  if (name === "terminus-glass") return "glass";
  if (name === "paper") return "light";
  if (name === "graphite" || name === "ink" || name === "moss") return "dark";
  return null;
}
/** O tema do app para o que o arquivo do Electron pede: só os dois do Terminus (o resto é do Herdr). */
export function themeFromElectron(value) {
  return value === "black" ? "terminus-black" : value === "glass" ? "terminus-glass" : null;
}

/** O formato do notch no Electron (`look.layout`) e aqui (`terminus.notch.layout`). */
export const LAYOUT_TO_ELECTRON = { top: "notch", symbol: "symbol", side: "side", float: "popup" };
export const LAYOUT_FROM_ELECTRON = { notch: "top", symbol: "symbol", side: "side", popup: "float" };
export const NOTCH_LAYOUTS = ["top", "symbol", "side", "float"];

// ── Os avisos de limite ──────────────────────────────────────────────────────────────────────────
/**
 * O que avisar de uma leitura dos limites (a conta do main.mjs do Electron, sem mudar): os 10 min antes de a janela
 * de 5 h reiniciar (com alguma sessão aberta, uma vez por reinício) e o cruzamento de 80% e de 100% (uma vez por
 * cruzamento; leitura velha não decide). Cada aviso só sai com a preferência dele ligada.
 *
 * @param {{ windows: any[], stale?: boolean, memory: Record<string, number> | null, resetKey: string | null,
 *           prefs: Record<string, boolean>, now: number, active: boolean }} o
 * @returns {{ notes: Array<{ kind: 'reset' | 'limit', id: string, level: number, title: string, body: string, key?: string }>,
 *             memory: Record<string, number> | null, resetKey: string | null }}
 */
export function limitNotes({ windows, stale = false, memory, resetKey, prefs, now, active }) {
  const notes = [];
  let nextKey = resetKey;
  const five = (windows ?? []).find((w) => w.id === "five_hour");
  if (prefs.resetNotice !== false && five && !five.rolled && five.resetsAt && active) {
    const left = five.resetsAt - now;
    // o horário vem arredondado de leituras diferentes: a chave é o minuto
    const key = String(Math.round(five.resetsAt / 60_000));
    if (left > 0 && left <= RESET_NOTICE_MS && key !== resetKey) {
      const used = Math.round(five.used);
      const at = clock(five.resetsAt);
      const min = Math.max(1, Math.round(left / 60_000));
      const body = used >= 100 ? T.notes.resetOut(at) : used >= 80 ? T.notes.resetHigh(used, at) : T.notes.resetLeft(100 - used);
      nextKey = key;
      notes.push({ kind: "reset", id: "five_hour_reset", level: 0, key, title: T.notes.resetTitle(at, min), body });
    }
  }
  const tracked = (windows ?? []).filter((w) => w.id === "five_hour" || w.id === "seven_day");
  let nextMemory = memory;
  if (!stale && tracked.length) {
    const r = thresholdAlerts(memory, tracked);
    nextMemory = r.next;
    if (prefs.alerts !== false) {
      for (const a of r.alerts) {
        const name = a.id === "five_hour" ? T.notes.window5 : T.notes.week;
        const title = a.level >= 100 ? T.notes.limitOut(name) : T.notes.limitUsed(Math.round(a.used), name);
        const reset = tracked.find((w) => w.id === a.id)?.resetsAt;
        notes.push({ kind: "limit", id: a.id, level: a.level, title, body: reset ? T.notes.resets(resetAt(reset, now)) : "" });
      }
    }
  }
  return { notes, memory: nextMemory, resetKey: nextKey };
}
