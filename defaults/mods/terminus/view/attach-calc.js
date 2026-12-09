// A parte pura dos anexos (pacote T3): o controlador de uma caixa de mensagem (o `useAttachments` do
// Attach.tsx do Terminus em Electron, sem React) e as contas de tamanho da fileira. Sem import de
// "gpui-kit", para rodar no Node (terminus-tests/attach.test.mjs). O desenho está em view/attach.js.
//
// O terminal recebe texto, então anexo é CAMINHO. A caixa mostra só o que se escreveu; o valor de verdade
// (o que vai ao terminal, e o rascunho que se guarda) é o texto com os caminhos no fim — as contas são as
// de lib/attach-text.js, do Electron, sem mudar.
import { joinAttachments, splitAttachments } from "../lib/attach-text.js";
import { isImagePath, baseName } from "../lib/attachments.js";
import { T as TEXT } from "../texts/attach.js";

/**
 * Enquanto o seletor de arquivos está aberto o ponteiro pode sair do notch; ele não pode fechar e levar
 * junto a caixa onde o caminho vai entrar. O notch lê `holdOpen.n > 0`.
 */
export const holdOpen = { n: 0 };

/** Por quanto tempo o erro fica na tela (o Electron: 4 s). */
export const ERROR_MS = 4000;

/**
 * O controlador de UMA caixa.
 *
 * @param {object} o
 * @param {() => string} o.getValue    o valor de verdade da caixa (o texto com os caminhos no fim)
 * @param {(v: string) => void} o.setValue
 * @param {object} o.host
 * @param {() => Promise<string[] | null>} o.host.pickFiles
 * @param {null | (() => Promise<any>)} o.host.pasteImage  `null`: o app ainda não sabe colar imagem
 * @param {(path: string) => string | null} [o.host.thumb]  o caminho que o `image()` lê, ou null
 * @param {string | null} [o.host.pasteOff]  por que não cola (o botão diz)
 * @param {typeof TEXT} [o.text]
 */
export function createAttachments({ getValue, setValue, host, text = TEXT }) {
  const st = {
    /** @type {Array<{ path: string, name: string, image: boolean, thumb: string | null }>} */
    items: [],
    /** o caminho da imagem aberta na prévia grande */
    open: null,
    /** a última aberta: fica na tela enquanto a prévia fecha */
    lastOpen: null,
    /** o que a fileira mostrava antes de esvaziar: fica na tela enquanto ela fecha */
    ghost: [],
    error: null,
    errorSeq: 0,
  };
  const paths = () => st.items.map((x) => x.path);
  const value = () => String(getValue() ?? "");

  /** o erro some sozinho */
  function flash(message, cx) {
    st.error = message;
    const seq = ++st.errorSeq;
    cx?.notify?.();
    cx?.timer?.after?.(ERROR_MS, (cx2) => {
      if (st.errorSeq !== seq) return;
      st.error = null;
      (cx2 ?? cx)?.notify?.();
    });
  }

  /** @returns {boolean} se entrou algum */
  function add(list) {
    const next = [...st.items];
    for (const p of list) {
      const path = typeof p === "string" ? p : p?.path;
      if (!path || next.some((x) => x.path === path)) continue;
      next.push({ path, name: baseName(path), image: isImagePath(path), thumb: host.thumb?.(path) ?? null });
    }
    if (next.length === st.items.length) return false;
    // o que a caixa mostra não muda ao anexar: o texto de antes, e os caminhos de agora no fim
    const shown = splitAttachments(value(), paths());
    st.items = next;
    st.ghost = next;
    setValue(joinAttachments(shown, paths()));
    return true;
  }

  const self = {
    st,
    get items() {
      return st.items;
    },
    get open() {
      return st.open;
    },
    get error() {
      return st.error;
    },
    /** O que a caixa mostra: o texto, sem os caminhos dos anexos. */
    shown: () => splitAttachments(value(), paths()),
    /** O que vai ao terminal: o texto com os caminhos no fim. */
    compose: (shownText) => joinAttachments(String(shownText ?? ""), paths()),
    /** A caixa mudou: o valor de verdade é o texto com os caminhos no fim. */
    type: (shownText) => setValue(joinAttachments(String(shownText ?? ""), paths())),
    /** O valor foi limpo por fora (a resposta foi): os anexos saem junto. Barata, vai no render. */
    sync() {
      if (!value() && st.items.length) {
        st.ghost = st.items;
        st.items = [];
        st.open = null;
      }
    },
    /** Se há por que não colar imagem, a frase; senão, null. */
    get pasteOff() {
      return host.pasteImage ? null : host.pasteOff ?? text.pasteOff;
    },
    /** Os caminhos de arquivos (o clipe, o arrastar). */
    addPaths: (list) => add(list),
    /** Arquivos soltos na caixa (`on_drop`). */
    drop(list, cx) {
      if (!list?.length) return flash(text.noPath, cx);
      if (add(list)) cx?.notify?.();
    },
    /** O clipe: abre o seletor do sistema. */
    pick(cx) {
      let job;
      try {
        // o seletor tem de ser chamado já, no clique; só a espera vai para a tarefa
        job = host.pickFiles();
      } catch (e) {
        return flash(text.pickFailed, cx);
      }
      holdOpen.n += 1;
      const run = async (cx2) => {
        try {
          const picked = await job;
          add(picked ?? []);
        } catch {
          flash(text.pickFailed, cx2);
        } finally {
          holdOpen.n = Math.max(0, holdOpen.n - 1);
          cx2?.notify?.();
        }
      };
      return cx?.spawn ? cx.spawn(run) : run(cx);
    },
    /**
     * Colar a imagem da área de transferência (Ctrl+V sem texto, ou o botão). `loud`: o botão diz quando
     * não há imagem; no Ctrl+V sem imagem não acontece nada, como no Electron.
     */
    paste(cx, { loud = false } = {}) {
      if (!host.pasteImage) return flash(self.pasteOff, cx);
      let job;
      try {
        // a área de transferência só se lê na hora do clique
        job = host.pasteImage();
      } catch (e) {
        return flash(String(e?.message ?? e) || text.pasteFailed, cx);
      }
      const run = async (cx2) => {
        let r = null;
        try {
          r = await job;
        } catch (e) {
          r = { error: String(e?.message ?? e) || text.pasteFailed };
        }
        if (!r) {
          if (loud) flash(text.pasteNone, cx2);
        } else if (r.error) flash(r.error, cx2);
        else if (Array.isArray(r.paths)) add(r.paths);
        else if (r.path) add([r.path]);
        else flash(text.pasteFailed, cx2);
        cx2?.notify?.();
      };
      return cx?.spawn ? cx.spawn(run) : run(cx);
    },
    /** Abre ou fecha a prévia grande de um anexo. */
    toggle(path, cx) {
      st.open = st.open === path ? null : path;
      if (st.open) st.lastOpen = st.open;
      cx?.notify?.();
    },
    /** Tira um anexo (e o caminho dele do texto). */
    remove(path, cx) {
      const shown = splitAttachments(value(), paths());
      const before = st.items;
      st.items = before.filter((x) => x.path !== path);
      if (!st.items.length) st.ghost = before;
      if (st.open === path) st.open = null;
      setValue(joinAttachments(shown, paths()));
      cx?.notify?.();
    },
    /** Zera (outra pergunta, outra caixa). Não mexe no texto. */
    reset() {
      st.items = [];
      st.ghost = [];
      st.open = null;
      st.lastOpen = null;
      st.error = null;
      st.errorSeq += 1;
    },
  };
  return self;
}

// ── As contas de tamanho: a fileira cresce sem pular ────────────────────────────────────────────────
/** A altura do cartãozinho; a miniatura tem 42 × 30 (a 48 × 34 na janela do gerenciador, a mesma peça maior). */
export const CHIP_H = 30;
export const THUMB_W = 42;
export const NAME_MAX_W = 150;
export const CHIP_GAP = 6;
/** O respiro do alto e da direita da fileira: o × da miniatura sai 5 px do cartão e não pode ser cortado. */
export const STRIP_PAD = 6;
/** A prévia grande: o Electron limita a 220 px de altura e 520 de largura. */
export const PREVIEW_H = 200;
export const PREVIEW_H_COMPACT = 150;
export const PREVIEW_CAPTION_H = 18;
export const ERROR_H = 18;

/** O quanto o cartãozinho ocupa de largura: a miniatura é fixa; o nome cresce até NAME_MAX_W. */
export function chipWidth(item) {
  if (item.image && item.thumb) return THUMB_W;
  // 11 px de texto ≈ 6,2 px por letra, com a folga do nome (9 à esquerda, 22 do ×)
  return Math.min(NAME_MAX_W + 31, Math.ceil(String(item.name).length * 6.2) + 31);
}

/** Em quantas linhas os cartõezinhos cabem em `width` (guloso, na ordem). */
export function stripRows(items, width) {
  const room = Math.max(THUMB_W, (Number(width) || 360) - STRIP_PAD);
  let rows = 0;
  let used = 0;
  for (const it of items) {
    const w = chipWidth(it);
    if (rows === 0 || (used > 0 && used + CHIP_GAP + w > room)) {
      rows += 1;
      used = w;
    } else used += CHIP_GAP + w;
  }
  return rows;
}

/** A altura da fileira: 0 sem anexo; com, o respiro do alto mais as linhas. */
export function stripHeight(items, width) {
  const rows = stripRows(items, width);
  return rows ? STRIP_PAD + rows * CHIP_H + (rows - 1) * CHIP_GAP : 0;
}

/** A altura da prévia aberta (a imagem e o nome embaixo). */
export const previewHeight = (compact) => 4 + (compact ? PREVIEW_H_COMPACT : PREVIEW_H) + PREVIEW_CAPTION_H;

/** O id de um elemento a partir do caminho (estável, só letras, números e traços). */
export const keyOf = (path) => String(path ?? "").replace(/[^\w.-]+/g, "_").slice(-60);
