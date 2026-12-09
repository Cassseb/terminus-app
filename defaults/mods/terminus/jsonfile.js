// Terminus: um arquivo JSON do mod, lido e gravado com as regras do automation-store.mjs do Terminus em
// Electron (a versão boa vira `.bak`; o arquivo ilegível vai para `.corrupt-<data>` e o app sobe com o
// `.bak`), mas sem `node:fs`: tudo passa pelo que o app dá a um mod.
//
//   host (quem toca o disco; no app, o módulo "terminus" e o herdr; nos testes, o Node):
//     readTail(path, bytes)      o fim do arquivo (o arquivo todo, se couber); null se não existe; erro: lance
//     fileInfo(path)             { size, mtime } ou null
//     write(path, text, expected)  o `writeTextFile`: só grava se o arquivo ainda for `expected` (null cria)
//     rename?(from, to)          opcional; sem ele o ilegível é COPIADO para o `.corrupt-<data>`
//
// Dois tetos do app moldam isto:
//   - ler: o `readTextFile` para em 1 MiB; por isso lê-se pelo `readTail`, até 16 MB. O `readTail` de um
//     arquivo maior que o teto devolve só o fim (JSON cortado ao meio): o arquivo grande demais NUNCA é
//     lido como se fosse inteiro, e nunca é tido por ilegível (nada é movido para `.corrupt`).
//   - gravar: o `writeTextFile` recusa texto (e arquivo a comparar) acima de 1 MiB. `save` avisa antes de
//     tentar (`tooBig`), e o `relay.json` do Electron (até 3 MB) precisa de outra saída: a sonda X0-7
//     (writeTextFile com 3 MB) confirma, e a saída é do R1 (uma escrita em Rust) ou um relay.json menor.
//
// Um escritor só: as chamadas de um mesmo arquivo andam numa fila.

/** O teto de leitura: um arquivo inteiro de até 16 MB. */
export const READ_LIMIT = 16 << 20;
/** O teto de gravação do `writeTextFile` do app (mod_files.rs: LIMIT). */
export const WRITE_LIMIT = 1 << 20;

/** Os bytes de um texto em UTF-8 (o teto do app conta bytes, não letras). */
export function byteLength(text) {
  let n = 0;
  const s = String(text ?? '');
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/** A data no nome do `.corrupt-<data>`: a mesma do Electron (2026-12-09T10-00-00-000Z). */
export const stamp = (ms) => new Date(ms).toISOString().replace(/[:.]/g, '-');

const defaultParse = (text) => {
  const d = JSON.parse(text);
  if (!d || typeof d !== 'object') throw new Error('formato desconhecido');
  return d;
};
const defaultSerialize = (value) => JSON.stringify(value, null, 2);
const withoutBom = (t) => t.replace(/^﻿/, '');
const message = (e) => String(e?.message ?? e);

/**
 * @param {{
 *   path: string,
 *   host: { readTail(path: string, bytes: number): Promise<string | null>, fileInfo(path: string): Promise<{ size: number, mtime?: number } | null>, write(path: string, text: string, expected: string | null): Promise<any>, rename?(from: string, to: string): Promise<any> },
 *   parse?: (text: string) => any,        lança se o conteúdo não presta (o `parse` do automation-store, por exemplo)
 *   serialize?: (value: any) => string,
 *   empty?: () => any,                    o valor quando não há arquivo nem .bak
 *   log?: (line: string) => void,
 *   now?: () => number,
 *   readLimit?: number, writeLimit?: number,
 * }} o
 */
export function createJsonFile({ path, host, parse = defaultParse, serialize = defaultSerialize, empty = () => null, log = () => {}, now = Date.now, readLimit = READ_LIMIT, writeLimit = WRITE_LIMIT }) {
  /** O texto do arquivo como o app o vê agora; undefined = ainda não li. */
  let known;
  /** Por que não se grava: 'too-big' | 'read-error' | 'corrupt-unsaved' (o ilegível não ficou guardado). */
  let blocked = null;
  let chain = Promise.resolve();
  let asideText = null;
  let asidePath = null;

  const enqueue = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => null);
    return run;
  };

  /** O texto de um arquivo: { text } (null: não existe), ou { error, tooBig? }. */
  async function readRaw(file) {
    let info;
    try {
      info = await host.fileInfo(file);
    } catch (e) {
      return { error: message(e) };
    }
    if (!info) return { text: null };
    if (info.size > readLimit) return { error: `${file} passa de ${Math.round(readLimit / (1 << 20))} MB`, tooBig: true };
    try {
      return { text: await host.readTail(file, readLimit) };
    } catch (e) {
      return { error: message(e) };
    }
  }

  async function fromBackup() {
    const b = await readRaw(`${path}.bak`);
    if (b.text == null) return null;
    try {
      const value = parse(withoutBom(b.text));
      log(`${path}: carregado do .bak`);
      return { value };
    } catch {
      return null;
    }
  }

  /** Guarda o arquivo ilegível ao lado, sem perdê-lo. */
  async function setAside(text) {
    if (asideText === text && asidePath) return { aside: asidePath };
    const aside = `${path}.corrupt-${stamp(now())}`;
    try {
      if (host.rename) {
        await host.rename(path, aside);
        known = null;
      } else await host.write(aside, text, null);
      asideText = text;
      asidePath = aside;
      log(`${path}: arquivo ilegível guardado em ${aside}`);
      return { aside };
    } catch (e) {
      log(`${path}: não consegui guardar o ilegível em ${aside}: ${message(e)}`);
      return { asideError: message(e) };
    }
  }

  async function loadNow() {
    const main = await readRaw(path);
    if (main.error) {
      known = undefined;
      blocked = main.tooBig ? 'too-big' : 'read-error';
      log(`${path}: não li: ${main.error}`);
      return { ok: false, value: null, source: 'none', state: main.tooBig ? 'too-big' : 'error', error: main.error };
    }
    blocked = null;
    if (main.text == null) {
      known = null;
      const b = await fromBackup();
      return { ok: true, value: b ? b.value : empty(), source: b ? 'backup' : 'empty', state: 'missing' };
    }
    known = main.text;
    try {
      return { ok: true, value: parse(withoutBom(main.text)), source: 'file', state: 'ok' };
    } catch (e) {
      const kept = await setAside(main.text);
      // sem a cópia (nem renomear), gravar por cima perderia o arquivo: a gravação fica travada
      if (kept.asideError) blocked = 'corrupt-unsaved';
      const b = await fromBackup();
      return { ok: true, value: b ? b.value : empty(), source: b ? 'backup' : 'empty', state: 'corrupt', reason: message(e), ...kept };
    }
  }

  /** A versão boa que vai ser trocada vira o .bak (só se ela presta e é diferente). */
  async function keepBackup(current) {
    try {
      parse(withoutBom(current));
      if (byteLength(current) > writeLimit) return;
      const b = await readRaw(`${path}.bak`);
      if (b.error || b.text === current) return;
      await host.write(`${path}.bak`, current, b.text);
    } catch {
      // o .bak é uma rede de segurança: não impede a gravação
    }
  }

  async function saveNow(text, { force = false } = {}) {
    if (known === undefined && !blocked) {
      const r = await loadNow();
      if (!r.ok) return { error: r.error, blocked: blocked };
    }
    if (blocked && !force) return { error: blockedWhy(blocked), blocked };
    const bytes = byteLength(text);
    if (bytes > writeLimit) return { error: `o texto tem ${bytes} bytes e o app só grava até ${writeLimit}`, tooBig: true, bytes };
    const cur = await readRaw(path);
    if (cur.error) return { error: cur.error, blocked: cur.tooBig ? 'too-big' : 'read-error' };
    if (!force && cur.text !== known) return { error: 'o arquivo mudou fora do Terminus: leia de novo antes de gravar', stale: true };
    if (cur.text === text) {
      known = text;
      return { ok: true, unchanged: true, bytes };
    }
    if (cur.text != null) {
      if (byteLength(cur.text) > writeLimit) return { error: 'o arquivo atual passa do que o app consegue comparar (1 MiB)', tooBig: true, bytes };
      await keepBackup(cur.text);
    }
    try {
      await host.write(path, text, cur.text);
    } catch (e) {
      return { error: message(e), stale: /changed|stale/i.test(message(e)) };
    }
    known = text;
    blocked = null;
    return { ok: true, bytes };
  }

  return {
    path,
    /**
     * Lê o arquivo. { ok, value, source: 'file' | 'backup' | 'empty' | 'none', state: 'ok' | 'missing' | 'corrupt' | 'too-big' | 'error', aside?, error? }.
     * `ok: false` (grande demais, erro de leitura): não há valor — nada se grava por cima.
     */
    load: () => enqueue(loadNow).catch((e) => ({ ok: false, value: null, source: 'none', state: 'error', error: message(e) })),
    /** Grava o valor (serializado). { ok, bytes } | { error, stale?, tooBig?, blocked? }; nunca lança. */
    save: (value, opts) => enqueue(() => saveNow(serialize(value), opts)).catch((e) => ({ error: message(e) })),
    /** Grava o texto como está. */
    saveText: (text, opts) => enqueue(() => saveNow(String(text), opts)).catch((e) => ({ error: message(e) })),
    /** O texto do arquivo como se viu da última vez (undefined: ainda não leu). */
    text: () => known,
    /** Por que a gravação está travada, ou null. */
    blocked: () => blocked,
  };
}

function blockedWhy(reason) {
  if (reason === 'too-big') return 'o arquivo é grande demais para ler inteiro: não vou gravar por cima';
  if (reason === 'corrupt-unsaved') return 'o arquivo está ilegível e não consegui guardar uma cópia: não vou gravar por cima';
  return 'não consegui ler o arquivo: não vou gravar por cima';
}
