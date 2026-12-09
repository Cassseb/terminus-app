// Terminus: o adaptador do automation-store.mjs do Terminus em Electron (Cassseb/terminus,
// src/main/automation-store.mjs). É NOSSO (não é cópia): o original lê e grava com `node:fs`
// síncrono, e o QuickJS do app não tem Node. A lógica é a mesma, linha a linha: o formato do
// automations.json (v: 1), o `parse`, o .bak da versão boa e o `.corrupt-<data>` do arquivo ilegível.
// O que muda é só de onde vem a entrada e a saída: um `io` que o serviço liga uma vez,
//
//   setAutomationsIo({ readSync, write, rename?, onError? })
//     readSync(file)       o texto do arquivo, ou null se ele não existe; erro de verdade: lance.
//                          Pode servir de um cache que o serviço mantém (lê o arquivo antes de criar
//                          o motor; `readTail`/`readTextFile` do mod são assíncronos).
//     write(file, text)    grava o texto inteiro (no mod: `writeTextFile`; no Node dos testes: tmp +
//                          rename, como o Electron). Pode devolver uma promessa; se ela falhar, vai
//                          para `onError(e, file)` (o motor não espera por ela: o saveNow dele é síncrono).
//     rename(from, to)     opcional. Sem ele, o arquivo ilegível é guardado COPIANDO o texto para
//                          `.corrupt-<data>` (o original fica no lugar até a próxima gravação).
//
// As exportações são as do Electron: EMPTY, loadAutomations(file, log), saveAutomations(file, data).
// O sha256 do original está em lib/SOURCES.json (kind "adapter"): quando o Electron mudar o
// automation-store.mjs, terminus-tests/electron-sync.mjs avisa e este arquivo se reajusta à mão.

export const EMPTY = { v: 1, triggers: [], groups: [], fired: {}, notices: [], jobs: [], lastFired: {}, links: [] };

let io = null;

/** Liga a entrada e a saída. O serviço chama uma vez, antes de `createAutomation`. */
export function setAutomationsIo(next) {
  io = next ?? null;
}

function need() {
  if (!io || typeof io.readSync !== 'function' || typeof io.write !== 'function') {
    throw new Error('automation-store: falta o setAutomationsIo({ readSync, write }) antes de ler ou gravar');
  }
  return io;
}

// o `structuredClone(EMPTY)` do original: o QuickJS pode não ter, e o EMPTY é só JSON
const emptyCopy = () => JSON.parse(JSON.stringify(EMPTY));

function parse(text) {
  const d = JSON.parse(text);
  if (!d || typeof d !== 'object' || d.v !== 1) throw new Error('formato desconhecido');
  return {
    v: 1,
    triggers: Array.isArray(d.triggers) ? d.triggers : [],
    groups: Array.isArray(d.groups) ? d.groups : [],
    fired: d.fired && typeof d.fired === 'object' ? d.fired : {},
    notices: Array.isArray(d.notices) ? d.notices : [],
    // a fila também sobrevive a reiniciar: o disparo já foi registrado, a ação não pode sumir
    jobs: Array.isArray(d.jobs) ? d.jobs : [],
    lastFired: d.lastFired && typeof d.lastFired === 'object' ? d.lastFired : {},
    // os grupos ligados (09/11): { id, a, b, mode, createdAt }
    links: Array.isArray(d.links) ? d.links.filter((l) => l && typeof l.a === 'string' && typeof l.b === 'string') : [],
  };
}

/**
 * @param {string} file
 * @param {(line: string) => void} [log]
 */
export function loadAutomations(file, log = () => {}) {
  const { readSync, write, rename } = need();
  let text = null;
  try {
    text = readSync(file);
  } catch (e) {
    log(`automações: não li ${file}: ${e?.message ?? e}`);
    return tryBackup(file, log);
  }
  // null: o arquivo não existe (o ENOENT do original), e sem barulho
  if (text == null) return tryBackup(file, log);
  try {
    return parse(text);
  } catch (e) {
    const aside = `${file}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    try {
      if (typeof rename === 'function') rename(file, aside);
      else {
        const r = write(aside, text);
        if (r && typeof r.catch === 'function') r.catch((err) => io?.onError?.(err, aside));
      }
      log(`automações: arquivo ilegível (${e.message}) guardado em ${aside}`);
    } catch {}
    return tryBackup(file, log);
  }
}

function tryBackup(file, log) {
  try {
    const raw = io.readSync(`${file}.bak`);
    if (raw == null) throw new Error('sem .bak');
    const d = parse(raw);
    log('automações: carregadas do .bak');
    return d;
  } catch {
    return emptyCopy();
  }
}

/**
 * @param {string} file
 * @param {typeof EMPTY} data
 */
export function saveAutomations(file, data) {
  const { readSync, write, onError } = need();
  const json = JSON.stringify(
    { v: 1, triggers: data.triggers, groups: data.groups, fired: data.fired, notices: data.notices, jobs: data.jobs ?? [], lastFired: data.lastFired ?? {}, links: data.links ?? [] },
    null,
    2,
  );
  const settle = (r, target) => {
    if (r && typeof r.catch === 'function') r.catch((e) => onError?.(e, target));
  };
  // a versão anterior, se estava boa, vira o .bak
  try {
    const cur = readSync(file);
    if (cur != null && cur !== json) {
      parse(cur);
      settle(write(`${file}.bak`, cur), `${file}.bak`);
    }
  } catch {}
  // o original grava num tmp e renomeia; aqui a atomicidade é do `write` do io
  settle(write(file, json), file);
}
