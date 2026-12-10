#!/usr/bin/env node
// Terminus: recopia do Terminus em Electron (Cassseb/terminus) os módulos puros, os testes dele e os
// arquivos que vão como estão (as skills, S5), conforme a receita de defaults/mods/terminus/lib/SOURCES.json. Fica FORA da CI (a CI não tem o
// Electron); quem trava as cópias na CI é terminus-tests/lib-sources.test.mjs.
//
//   node terminus-tests/electron-sync.mjs            confere: lista o que o Electron mudou depois
//                                                    do commit do SOURCES.json e as cópias mexidas
//                                                    (sai com 1 se houver algo)
//   node terminus-tests/electron-sync.mjs --write    recopia tudo (lib e testes), atualiza os sha256
//                                                    e o commit do SOURCES.json (cada arquivo com o
//                                                    fim de linha que já tinha: CRLF fica CRLF)
//   node terminus-tests/electron-sync.mjs --ack-adapter   o adaptador (lib/automation-store.js) é
//                                                    nosso: depois de reler a mudança do Electron e
//                                                    ajustar à mão, grava o sha256 novo dele
//
// O Electron nunca é gravado: só lido (~/znotch, ou TERMINUS_ELECTRON_SRC).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const APP = path.resolve(HERE, '..');
export const MOD_DIR = path.join(APP, 'defaults', 'mods', 'terminus');
export const LIB_DIR = path.join(MOD_DIR, 'lib');
export const TESTS_DIR = path.join(HERE, 'electron');
export const SOURCES_FILE = path.join(LIB_DIR, 'SOURCES.json');

/** O texto sempre com \n: o sha256 não pode depender do autocrlf do git. */
export const norm = (t) => String(t).replace(/\r\n/g, '\n');
export const sha256 = (t) => crypto.createHash('sha256').update(norm(t), 'utf8').digest('hex');

/**
 * S2: o texto com o fim de linha que o arquivo já tem — CRLF fica CRLF, LF fica LF; arquivo novo (`existing` null), \n.
 * O checkout do Windows (core.autocrlf) põe CRLF nas cópias; regravar tudo em LF as marcaria como mudadas sem mudar nada.
 * Os sha256 não mudam (são do texto com \n).
 */
export function withEolOf(existing, text) {
  const t = norm(text);
  return typeof existing === 'string' && existing.includes('\r\n') ? t.replace(/\n/g, '\r\n') : t;
}

/** Grava mantendo o fim de linha do arquivo, e só quando o conteúdo muda (o que é igual nem é tocado). */
export function writeKeepingEol(file, text) {
  let existing = null;
  try {
    existing = fs.readFileSync(file, 'utf8');
  } catch {
    // ainda não existe
  }
  const out = withEolOf(existing, text);
  if (existing !== out) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, out);
  }
  return out;
}

export function readManifest() {
  return JSON.parse(fs.readFileSync(SOURCES_FILE, 'utf8'));
}

/** A raiz do Electron, se existir nesta máquina (senão null: a CI, outro PC). */
export function electronRoot(manifest) {
  // `~/znotch` no SOURCES.json: a pasta pessoal de quem roda (o repositório não guarda o usuário de ninguém)
  const raw = process.env.TERMINUS_ELECTRON_SRC || manifest.electron.root;
  const root = typeof raw === 'string' && raw.startsWith('~') ? path.join(os.homedir(), raw.slice(1)) : raw;
  return root && fs.existsSync(path.join(root, 'src')) ? root : null;
}

export function readOriginal(root, from) {
  try {
    return norm(fs.readFileSync(path.join(root, ...from.split('/')), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * O texto de uma função do topo do arquivo (exportada ou não: S5, o `cmdPath` e o `readSettings` do doctor.mjs),
 * com o comentário que vem logo acima: do primeiro `//`, `/**` ou ` *` contíguo até a linha `}` na coluna 0. É o
 * que o SOURCES.json hasheia e o que se copia.
 */
export function functionText(src, name) {
  const lines = norm(src).split('\n');
  const re = new RegExp(`^(?:export )?(?:async )?function ${name}\\b`);
  const i = lines.findIndex((l) => re.test(l));
  if (i < 0) return null;
  let start = i;
  while (start > 0 && /^(\/\/|\/\*\*| \*)/.test(lines[start - 1])) start--;
  let end = i;
  while (end < lines.length && lines[end] !== '}') end++;
  if (end >= lines.length) return null;
  return lines.slice(start, end + 1).join('\n');
}

/**
 * O texto de uma declaração `const` (ou `export const`) do topo do arquivo, com o comentário logo acima: a linha
 * `const NOME …;` sozinha, ou, numa declaração de várias linhas, até a primeira linha da coluna 0 que fecha (`}`,
 * `]` ou `)`) e termina com `;`. S4: as constantes que as funções copiadas usam (`num`, `RULE`…) e os dados dos
 * testes copiados (`meta`, `PERM`…) — a entrada lista os nomes em `consts`.
 */
export function constText(src, name) {
  const lines = norm(src).split('\n');
  const re = new RegExp(`^(?:export )?const ${name}\\b`);
  const i = lines.findIndex((l) => re.test(l));
  if (i < 0) return null;
  let start = i;
  while (start > 0 && /^(\/\/|\/\*\*| \*)/.test(lines[start - 1])) start--;
  let end = i;
  if (!/;\s*$/.test(lines[i])) {
    end = i + 1;
    while (end < lines.length && !/^[\]})].*;\s*$/.test(lines[end])) end++;
    if (end >= lines.length) return null;
  }
  return lines.slice(start, end + 1).join('\n');
}

/**
 * S2: o texto de uma declaração `let` do topo do arquivo, com o comentário logo acima (a mesma regra do `constText`).
 * As funções do assistente trazidas do main.mjs ATRIBUEM a algumas variáveis do topo dele (o `lastSentJson = ''`): um
 * nome importado não aceita atribuição, então a variável vem copiada junto (`lets`), e a atribuição fica dentro da cópia.
 */
export function letText(src, name) {
  const lines = norm(src).split('\n');
  const re = new RegExp(`^(?:export )?let ${name}\\b`);
  const i = lines.findIndex((l) => re.test(l));
  if (i < 0) return null;
  let start = i;
  while (start > 0 && /^(\/\/|\/\*\*| \*)/.test(lines[start - 1])) start--;
  if (!/;\s*$/.test(lines[i])) return null;
  return lines.slice(start, i + 1).join('\n');
}

/** As constantes (`consts`) de uma entrada, na ordem dela; sem a lista, nenhuma. */
function constBlocks(entry, original, label) {
  return (entry.consts ?? []).map((name) => {
    const t = constText(original, name);
    if (t == null) throw new Error(`${label}: a constante ${name} não está mais no original`);
    return t;
  });
}

/** S2: as variáveis `let` (`lets`) de uma entrada, na ordem dela; sem a lista, nenhuma. */
function letBlocks(entry, original, label) {
  return (entry.lets ?? []).map((name) => {
    const t = letText(original, name);
    if (t == null) throw new Error(`${label}: a variável ${name} não está mais no original (ou não é de uma linha)`);
    return t;
  });
}

/** Um bloco `test('título', …);` do arquivo de testes: da linha `test(` até a `});` da coluna 0. */
export function testBlock(src, title) {
  const lines = norm(src).split('\n');
  const i = lines.findIndex((l) => l.startsWith(`test('${title}`));
  if (i < 0) return null;
  let end = i;
  while (end < lines.length && lines[end] !== '});') end++;
  if (end >= lines.length) return null;
  return lines.slice(i, end + 1).join('\n');
}

/** Os imports do original apontam para .mjs; o mod usa .js, tudo plano em lib/. */
export function rewriteLibImports(text) {
  return text.replace(/(from\s+)'(?:\.\/|\.\.\/shared\/)([\w-]+)\.mjs'/g, "$1'./$2.js'");
}

/** Nos testes, os imports `./x.mjs` (estáticos e `await import(...)`) passam a apontar para as cópias em lib/. */
export function rewriteTestImports(text) {
  return text.replace(/(from\s+|import\()'\.\/([\w-]+)\.mjs'/g, "$1'../../defaults/mods/terminus/lib/$2.js'");
}

/** Cada patch é um achado-e-troca exato, que tem de acertar uma vez só; senão a receita quebrou. */
export function applyPatches(text, patches = [], label = '') {
  let out = text;
  for (const p of patches) {
    const n = out.split(p.find).length - 1;
    if (n !== 1) throw new Error(`${label}: o patch "${String(p.find).slice(0, 50)}…" acertou ${n} vezes (era para ser 1) — o Electron mudou?`);
    out = out.replace(p.find, () => p.replace);
  }
  return out;
}

function libHeader(entry, manifest) {
  const e = manifest.electron;
  const lines = [`// Terminus: trazido do Terminus em Electron (Cassseb/terminus, ${entry.from}, ${e.commit}), sem mudar a lógica.`];
  if (entry.kind === 'functions' && !entry.functions.length) {
    lines.push(`// Só as constantes do topo (${entry.consts.join(', ')}), literais: o resto do arquivo usa Node (${entry.node}) e não vem para cá.`);
  } else if (entry.kind === 'functions') {
    lines.push(`// Só as funções puras (${entry.functions.join(', ')}), literais: o resto do arquivo usa Node (${entry.node}) e não vem para cá.`);
    if (entry.consts?.length) lines.push(`// Com as constantes do topo que elas usam (${entry.consts.join(', ')}), também literais.`);
    if (entry.lets?.length) lines.push(`// E as variáveis do topo a que elas atribuem (${entry.lets.join(', ')}), literais: a atribuição fica aqui dentro.`);
    if (entry.imports?.length) lines.push('// O que elas pedem do Node (o `path`, ler um arquivo) vem do import abaixo, sobre o que o app dá a um mod.');
    if (entry.exports?.length) lines.push(`// No fim, exportadas também as de dentro que o mod usa (${entry.exports.join(', ')}).`);
  } else {
    lines.push('// Só os imports apontam para .js.');
  }
  for (const n of entry.notes ?? []) lines.push(`// Terminus: ${n}`);
  lines.push('// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.');
  return lines.join('\n');
}

function testHeader(entry, manifest) {
  const lines = [`// Terminus: os testes do Terminus em Electron (Cassseb/terminus, ${entry.from}, ${manifest.electron.commit}), sem mudar,`, '// rodando contra as cópias em defaults/mods/terminus/lib.'];
  for (const n of entry.notes ?? []) lines.push(`// Terminus: ${n}`);
  return lines.join('\n');
}

// O usuário da máquina de quem recopia (o nome da pasta pessoal) nunca vai para o repositório: onde os
// dados de exemplo do Electron o trazem (um caminho, um nome de sessão), ele vira "ana".
const ME = path.basename(os.homedir());
export const scrubUser = (text) => (ME.length >= 4 ? text.split(ME).join('ana') : text);

/** A cópia de um módulo de lib/, a partir do original (kind "file" ou "functions"). */
export function buildLib(entry, original, manifest) {
  const label = entry.from;
  if (entry.kind === 'file') {
    const body = rewriteLibImports(applyPatches(norm(original), entry.patches, label));
    return scrubUser(`${libHeader(entry, manifest)}\n${body}`);
  }
  if (entry.kind === 'functions') {
    const blocks = entry.functions.map((name) => {
      const t = functionText(original, name);
      if (t == null) throw new Error(`${label}: a função ${name} não está mais no original`);
      return t;
    });
    // S5: os imports do que as funções pedem do Node (sobre o app) e as de dentro exportadas no fim
    const imports = entry.imports?.length ? `\n${entry.imports.join('\n')}` : '';
    const exports = entry.exports?.length ? `\n\nexport { ${entry.exports.join(', ')} };` : '';
    return scrubUser(`${libHeader(entry, manifest)}${imports}\n\n${[...constBlocks(entry, original, label), ...letBlocks(entry, original, label), ...blocks].join('\n\n')}${exports}\n`);
  }
  throw new Error(`${label}: kind ${entry.kind} não se gera`);
}

/** S5: um arquivo que vai como está (kind "raw": as skills), só com o texto em \n. */
export function buildAsset(entry, original) {
  if (entry.kind !== 'raw') throw new Error(`${entry.from}: kind ${entry.kind} não se gera como arquivo`);
  return scrubUser(norm(original));
}

/** A cópia de uma entrada, pelo grupo dela ('lib', 'teste' ou 'asset'). */
export function buildCopy(group, entry, original, manifest) {
  if (group === 'lib') return buildLib(entry, original, manifest);
  if (group === 'asset') return buildAsset(entry, original);
  return buildTest(entry, original, manifest);
}

/** A cópia de um arquivo de testes (kind "file", ou "tests": só os testes listados em `only`). */
export function buildTest(entry, original, manifest) {
  const label = entry.from;
  if (entry.kind === 'file') {
    const body = rewriteTestImports(applyPatches(norm(original), entry.patches, label));
    return scrubUser(`${testHeader(entry, manifest)}\n${body}`);
  }
  if (entry.kind === 'tests') {
    const blocks = entry.only.map((title) => {
      const t = testBlock(original, title);
      if (t == null) throw new Error(`${label}: o teste "${title}" não está mais no original`);
      return t;
    });
    return scrubUser(`${testHeader(entry, manifest)}\n${entry.imports.join('\n')}\n\n${[...constBlocks(entry, original, label), ...blocks].join('\n\n')}\n`);
  }
  throw new Error(`${label}: kind ${entry.kind} não se gera`);
}

/** Todas as entradas, na forma [grupo, nome, entrada, caminho da cópia]. */
export function entries(manifest) {
  const out = [];
  for (const [name, e] of Object.entries(manifest.libs)) out.push(['lib', name, e, path.join(LIB_DIR, name)]);
  for (const [name, e] of Object.entries(manifest.tests)) out.push(['teste', name, e, path.join(TESTS_DIR, name)]);
  // S5: os arquivos que vão como estão, com o caminho a partir da pasta do mod (skills/SKILL.md…)
  for (const [name, e] of Object.entries(manifest.assets ?? {})) out.push(['asset', name, e, path.join(MOD_DIR, ...name.split('/'))]);
  return out;
}

function electronHead(root) {
  try {
    return execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function gitDiffStat(root, commit, from) {
  try {
    return execFileSync('git', ['-C', root, 'diff', '--stat', commit, '--', from], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

/** Confere (sem gravar nada) e devolve os problemas. */
export function check(manifest, root) {
  const problems = [];
  for (const [group, name, e, file] of entries(manifest)) {
    const label = `${group} ${name}`;
    const orig = readOriginal(root, e.from);
    if (orig == null) problems.push({ label, what: 'sumiu do Electron', from: e.from });
    else if (sha256(orig) !== e.originalSha256) problems.push({ label, what: 'o Electron mudou', from: e.from });
    if (!fs.existsSync(file)) problems.push({ label, what: 'a cópia não existe' });
    else if (sha256(fs.readFileSync(file, 'utf8')) !== e.copySha256) problems.push({ label, what: 'a cópia foi mexida' });
  }
  return problems;
}

/** Recopia tudo: regrava as cópias e os sha256. Só os `adapter` ficam de fora (são nossos). */
export function write(manifest, root) {
  const head = electronHead(root);
  if (head) manifest.electron.commit = head;
  const done = [];
  for (const [group, name, e, file] of entries(manifest)) {
    const orig = readOriginal(root, e.from);
    if (orig == null) throw new Error(`${e.from}: não existe no Electron`);
    if (e.kind === 'adapter') {
      if (sha256(orig) !== e.originalSha256) done.push(`${group} ${name}: o original mudou — adaptador NÃO regravado (é nosso; ajuste à mão e rode --ack-adapter)`);
      continue;
    }
    const text = buildCopy(group, e, orig, manifest);
    writeKeepingEol(file, text);
    e.originalSha256 = sha256(orig);
    e.copySha256 = sha256(text);
    if (e.kind === 'functions') {
      e.functionSha256 = Object.fromEntries(e.functions.map((f) => [f, sha256(functionText(orig, f))]));
    }
    if (e.consts?.length) e.constSha256 = Object.fromEntries(e.consts.map((c) => [c, sha256(constText(orig, c))]));
    if (e.lets?.length) e.letSha256 = Object.fromEntries(e.lets.map((c) => [c, sha256(letText(orig, c))]));
    done.push(`${group} ${name}: regravado`);
  }
  writeKeepingEol(SOURCES_FILE, `${JSON.stringify(manifest, null, 2)}\n`);
  return done;
}

function ackAdapters(manifest, root) {
  const done = [];
  for (const [group, name, e, file] of entries(manifest)) {
    if (e.kind !== 'adapter') continue;
    const orig = readOriginal(root, e.from);
    if (orig == null) continue;
    e.originalSha256 = sha256(orig);
    e.copySha256 = sha256(fs.readFileSync(file, 'utf8'));
    done.push(`${group} ${name}: sha256 anotado`);
  }
  writeKeepingEol(SOURCES_FILE, `${JSON.stringify(manifest, null, 2)}\n`);
  return done;
}

function main() {
  const args = process.argv.slice(2);
  const manifest = readManifest();
  const root = electronRoot(manifest);
  if (!root) {
    console.error(`O Electron não está em ${process.env.TERMINUS_ELECTRON_SRC || manifest.electron.root} (use TERMINUS_ELECTRON_SRC).`);
    process.exit(2);
  }
  if (args.includes('--write')) {
    for (const l of write(manifest, root)) console.log(l);
    console.log(`\nCommit do Electron: ${manifest.electron.commit}. Rode: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs`);
    return;
  }
  if (args.includes('--ack-adapter')) {
    for (const l of ackAdapters(manifest, root)) console.log(l);
    return;
  }
  const problems = check(manifest, root);
  const head = electronHead(root);
  console.log(`Electron em ${root}: HEAD ${head ?? '?'}, cópias feitas do ${manifest.electron.commit}.`);
  if (!problems.length) {
    console.log('Tudo igual: nada a recopiar.');
    return;
  }
  for (const p of problems) {
    console.log(`- ${p.label}: ${p.what}`);
    if (p.what === 'o Electron mudou') {
      const stat = gitDiffStat(root, manifest.electron.commit, p.from);
      if (stat) console.log(`    ${stat.split('\n').join('\n    ')}`);
    }
  }
  console.log('\nPara recopiar: node terminus-tests/electron-sync.mjs --write (o adaptador automation-store.js é à mão).');
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
