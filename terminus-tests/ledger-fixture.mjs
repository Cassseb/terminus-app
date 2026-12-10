#!/usr/bin/env node
// Terminus (S8): o exemplo comum do livro-razão. A varredura do mod roda em Rust (src/terminus_ledger.rs,
// `ledgerPass`), com as regras da classe `Ledger` do Terminus em Electron (src/main/ledger.mjs); este exemplo prende
// os dois ao mesmo resultado: os transcripts de duas passadas (dados fictícios) e o que a classe do Electron dá deles,
// em terminus-tests/fixtures/ledger.json. O teste do Rust (cargo test, `terminus_ledger_gives_what_the_electron_…`)
// monta os mesmos arquivos e compara; terminus-tests/ledger-fixture.test.mjs confere que o arquivo é o deste gerador
// e, onde o Electron existe (~/znotch, ou TERMINUS_ELECTRON_SRC), que o esperado é o que ele dá. Fora da CI:
//
//   node terminus-tests/ledger-fixture.mjs           confere (precisa do Electron)
//   node terminus-tests/ledger-fixture.mjs --write   regrava o fixtures/ledger.json com o que o Electron dá
//
// Os transcripts vão como texto dentro do JSON (com o "\n" escapado): o git do Windows troca o fim de linha dos
// arquivos de texto, e o deslocamento de cada linha tem de ser o mesmo em todo sistema.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURE = path.join(HERE, 'fixtures', 'ledger.json');

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** Date.UTC(2026, 11, 10, 12, 0, 0) e dez minutos depois: as duas passadas. */
export const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
export const NOW2 = NOW + 10 * MIN;

const iso = (ms) => new Date(ms).toISOString();
/** A mesma hora escrita no fuso +03:00 (o Date.parse a lê igual). */
const isoPlus3 = (ms) => new Date(ms + 3 * HOUR).toISOString().replace('Z', '+03:00');
/** Sem os milissegundos. */
const isoNoMs = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Uma resposta do modelo como o Claude Code a grava (os campos que importam e alguns que não). */
function asst({ id, sid, ts, model, usage, text = 'ok' }) {
  const o = { parentUuid: null, isSidechain: false, type: 'assistant', uuid: `u-${id}-${ts}` };
  if (sid !== undefined) o.sessionId = sid;
  o.timestamp = ts;
  o.message = { id, type: 'message', role: 'assistant', model, content: [{ type: 'text', text }], usage };
  return JSON.stringify(o);
}

const lines = (list) => list.map((l) => `${l}\n`).join('');

const U1 = { input_tokens: 1200, output_tokens: 340, cache_read_input_tokens: 45000, cache_creation_input_tokens: 3000, cache_creation: { ephemeral_1h_input_tokens: 1000, ephemeral_5m_input_tokens: 2000 } };
const m7 = asst({ id: 'm7', sid: 's1', ts: iso(NOW - 2 * MIN), model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 70 } });

/** As duas passadas: os arquivos escritos (ou acrescentados) antes de cada uma, e a idade de cada um nela. */
export function phases() {
  const s1 = [
    JSON.stringify({ type: 'user', sessionId: 's1', timestamp: iso(NOW - 60 * MIN), message: { role: 'user', content: 'Arrume o carrinho' } }),
    // a mesma resposta em três linhas (uma por bloco): conta uma vez
    asst({ id: 'm1', sid: 's1', ts: iso(NOW - 50 * MIN), model: 'claude-opus-5-5', usage: U1 }),
    asst({ id: 'm1', sid: 's1', ts: iso(NOW - 50 * MIN), model: 'claude-opus-5-5', usage: U1, text: 'mais' }),
    asst({ id: 'm1', sid: 's1', ts: iso(NOW - 50 * MIN), model: 'claude-opus-5-5', usage: U1, text: 'fim' }),
    // a mesma resposta crescendo: soma só a diferença
    asst({ id: 'm2', sid: 's1', ts: iso(NOW - 40 * MIN), model: 'claude-opus-5-5', usage: { input_tokens: 5, output_tokens: 10 } }),
    asst({ id: 'm2', sid: 's1', ts: iso(NOW - 40 * MIN), model: 'claude-opus-5-5', usage: { input_tokens: 5, output_tokens: 500 } }),
    // escrita de cache sem o detalhe por TTL
    asst({ id: 'm3', sid: 's1', ts: iso(NOW - 31 * MIN), model: 'claude-sonnet-5', usage: { input_tokens: 800, output_tokens: 120, cache_creation_input_tokens: 5000 } }),
    // de mais de 8 dias: fica de fora
    asst({ id: 'm4', sid: 's1', ts: iso(NOW - 9 * DAY), model: 'claude-haiku-4-5', usage: { output_tokens: 999 } }),
    // quebrada, com as palavras da triagem
    '{"type":"assistant","usage":{"output_tokens":',
    // sem a sessão na linha: vale a do arquivo; o resto da escrita sem detalhe vai como a de 5 min
    asst({ id: 'm5', ts: iso(NOW - 20 * MIN), model: 'claude-fable-5-1', usage: { output_tokens: 2000, cache_creation_input_tokens: 4000, cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 1000 } } }),
    // sem id: fica de fora
    asst({ id: '', sid: 's1', ts: iso(NOW - 19 * MIN), model: 'claude-opus-5-5', usage: { output_tokens: 50 } }),
    // as palavras da triagem lá dentro, mas a linha é do usuário
    JSON.stringify({ type: 'user', sessionId: 's1', timestamp: iso(NOW - 18 * MIN), message: { type: 'assistant', id: 'x', usage: { output_tokens: 50 } } }),
  ];
  const agent = [
    asst({ id: 'a1', ts: iso(NOW - 35 * MIN), model: 'claude-opus-4-1', usage: { input_tokens: 300, output_tokens: 900 } }),
    asst({ id: 'a2', sid: 's1', ts: iso(NOW - 34 * MIN), model: 'claude-opus-4-1', usage: { output_tokens: 100 } }),
  ];
  const s2 = [
    asst({ id: 'b1', sid: 's2-real', ts: iso(NOW - 2 * HOUR - 2 * MIN), model: 'claude-mythos-1', usage: { input_tokens: 100, output_tokens: 200 } }),
    asst({ id: 'b2', sid: 's2-real', ts: isoPlus3(NOW - 2 * HOUR + 3 * MIN), model: 'claude-mythos-1', usage: { output_tokens: 300 } }),
    asst({ id: 'b3', sid: 's2-real', ts: isoNoMs(NOW - 2 * HOUR + 4 * MIN + 500), model: 'claude-sonnet-4-5', usage: { input_tokens: 7, output_tokens: 70, cache_read_input_tokens: 7000 } }),
  ];
  const s4 = [
    // modelo desconhecido: o preço padrão; um número em texto não conta
    asst({ id: 'd1', sid: 's4', ts: iso(NOW - 3 * DAY), model: 'gpt-x', usage: { input_tokens: 1000, output_tokens: '100', cache_read_input_tokens: 2000 } }),
    asst({ id: 'd2', sid: 's4', ts: iso(NOW - 3 * DAY + MIN), model: null, usage: { output_tokens: 50 } }),
  ];
  // mais de 200 respostas num arquivo: ficam guardados os 200 últimos ids
  const many = [];
  for (let i = 0; i < 205; i++) many.push(asst({ id: `r${String(i).padStart(3, '0')}`, sid: 's6', ts: iso(NOW - 15 * MIN + i * 1000), model: 'claude-haiku-4-5', usage: { output_tokens: 1 + i } }));
  return [
    {
      now: NOW,
      files: [
        { path: 'projects/-home-ana-loja/s1.jsonl', write: lines(s1) + m7.slice(0, 60), mtimeAgoMs: 5 * MIN },
        { path: 'projects/-home-ana-loja/s1/subagents/agent-a1.jsonl', write: lines(agent), mtimeAgoMs: 6 * MIN },
        { path: 'projects/-home-ana-loja/s2.jsonl', write: lines(s2), mtimeAgoMs: 2 * HOUR },
        { path: 'projects/-home-ana-loja/s6.jsonl', write: lines(many), mtimeAgoMs: 10 * MIN },
        // de mais de 8 dias (pela hora do arquivo): nem se lê
        { path: 'projects/-home-ana-blog/s3.jsonl', write: lines([asst({ id: 'c1', sid: 's3', ts: iso(NOW - HOUR), model: 'claude-opus-5-5', usage: { output_tokens: 10 } })]), mtimeAgoMs: 9 * DAY },
        { path: 'projects/-home-ana-blog/notas.txt', write: lines([asst({ id: 'n1', sid: 'n', ts: iso(NOW - HOUR), model: 'claude-opus-5-5', usage: { output_tokens: 10 } })]), mtimeAgoMs: HOUR },
        { path: 'projects/-home-ana-blog/s4.jsonl', write: lines(s4), mtimeAgoMs: 3 * DAY },
      ],
    },
    {
      now: NOW2,
      files: [
        // a linha pela metade termina; a m1 volta maior; a m2 igual; uma nova
        {
          path: 'projects/-home-ana-loja/s1.jsonl',
          append: `${m7.slice(60)}\n${lines([
            asst({ id: 'm1', sid: 's1', ts: iso(NOW - 50 * MIN), model: 'claude-opus-5-5', usage: { ...U1, output_tokens: 400 } }),
            asst({ id: 'm2', sid: 's1', ts: iso(NOW - 40 * MIN), model: 'claude-opus-5-5', usage: { input_tokens: 5, output_tokens: 500 } }),
            asst({ id: 'm8', sid: 's1', ts: iso(NOW2 - MIN), model: 'claude-opus-5-5', usage: { input_tokens: 20, output_tokens: 200, cache_read_input_tokens: 60000 } }),
          ])}`,
          mtimeAgoMs: 30_000,
        },
        { path: 'projects/-home-ana-loja/s2.jsonl', append: lines([asst({ id: 'b5', sid: 's2-real', ts: iso(NOW2 - 2 * MIN), model: 'claude-mythos-1', usage: { output_tokens: 10 } })]), mtimeAgoMs: MIN },
        { path: 'projects/-home-ana-blog/s5.jsonl', write: lines([asst({ id: 'e1', sid: 's5', ts: iso(NOW2 - 3 * MIN), model: 'claude-haiku-4-5', usage: { input_tokens: 400, output_tokens: 40 } })]), mtimeAgoMs: MIN },
      ],
    },
  ];
}

/** Escreve (ou acrescenta) os arquivos de uma passada em `dir` e põe a hora de cada um. */
export function lay(dir, phase) {
  for (const f of phase.files) {
    const file = path.join(dir, ...f.path.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (f.write != null) fs.writeFileSync(file, f.write);
    else fs.appendFileSync(file, f.append);
    const t = (phase.now - f.mtimeAgoMs) / 1000;
    fs.utimesSync(file, t, t);
  }
}

const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));

/** O que se compara de um livro: as fatias e, de cada arquivo (relativo a `dir`, com "/"), até onde foi lido e os ids guardados. */
export function summarize(book, dir) {
  const files = {};
  for (const [k, f] of Object.entries(book.files)) files[path.relative(dir, k).split(path.sep).join('/')] = { offset: f.offset, size: f.size, recent: Object.keys(f.recent) };
  const buckets = {};
  for (const [sid, b] of Object.entries(book.buckets)) buckets[sid] = sorted(b);
  return { buckets: sorted(buckets), files: sorted(files) };
}

/** A raiz do Electron nesta máquina, ou null. */
export function electronSrc() {
  const raw = process.env.TERMINUS_ELECTRON_SRC || path.join(os.homedir(), 'znotch');
  return fs.existsSync(path.join(raw, 'src', 'main', 'ledger.mjs')) ? raw : null;
}

/** O que a classe Ledger do Electron dá dos arquivos de cada passada (a passada do ledger-worker.mjs, sem a thread). */
export async function electronExpected(src) {
  const { Ledger, listTranscripts } = await import(pathToFileURL(path.join(src, 'src', 'main', 'ledger.mjs')).href);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-ledger-fx-'));
  try {
    const book = new Ledger();
    const out = [];
    for (const phase of phases()) {
      lay(dir, phase);
      let changed = false;
      for (const t of listTranscripts(path.join(dir, 'projects'))) {
        try {
          if (await book.readFile(t, phase.now)) changed = true;
        } catch {
          // como no worker
        }
      }
      if (changed) book.prune(phase.now);
      out.push(summarize(book, dir));
    }
    return out;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** O conteúdo do fixtures/ledger.json: as passadas, cada uma com o esperado. */
export function fixtureWith(expected) {
  return {
    _: 'Terminus (S8): o exemplo comum do livro-razão (dados fictícios). Gerado por terminus-tests/ledger-fixture.mjs --write: as passadas e, em cada uma, o que a classe Ledger do Terminus em Electron dá (expected). O Rust (src/terminus_ledger.rs) tem de dar o mesmo.',
    phases: phases().map((p, i) => ({ ...p, expected: expected[i] })),
  };
}

async function main() {
  const src = electronSrc();
  if (!src) {
    console.error('O Electron não está em ~/znotch (use TERMINUS_ELECTRON_SRC).');
    process.exit(2);
  }
  const expected = await electronExpected(src);
  const text = `${JSON.stringify(fixtureWith(expected), null, 2)}\n`;
  if (process.argv.includes('--write')) {
    fs.writeFileSync(FIXTURE, text);
    console.log(`Gravado: ${FIXTURE}`);
    return;
  }
  const now = fs.existsSync(FIXTURE) ? fs.readFileSync(FIXTURE, 'utf8').replace(/\r\n/g, '\n') : '';
  if (now === text) console.log('Igual: o exemplo é o que o Electron dá.');
  else {
    console.log('Diferente: rode com --write.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
