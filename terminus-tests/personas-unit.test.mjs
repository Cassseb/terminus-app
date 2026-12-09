// Terminus: a parte `personas` do pacote G5 (defaults/mods/terminus/units/personas-core.js): as do Terminus mais as
// do dono em `<dados>/personas/*.md` (relidas quando mudam), o retrato com elas (sem o corpo), "Nova persona" pelo
// modelo e "Abrir a pasta" — e o espelho, que lê as do Electron e não cria nada na pasta dele.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createPersonas, readCustom, personasView } from '../defaults/mods/terminus/units/personas-core.js';
import { PERSONAS, PERSONA_TEMPLATE } from '../defaults/mods/terminus/lib/personas.js';
import { T } from '../defaults/mods/terminus/texts/members.js';
import { tmpDir, modes, pathsFor, fakeIo, fakeSvc } from './g5-fakes.mjs';

const MINE = ['---', 'titulo: Mobile', 'descricao: Telas do app', 'claude: sonnet', 'esforco: medium', 'rapida: sim', '---', 'Seu foco é o app mobile.'].join('\n');

function world({ mode = 'owner', files = {} } = {}) {
  const dir = tmpDir();
  const paths = pathsFor(dir);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(paths.personas, { recursive: true });
    fs.writeFileSync(path.join(paths.personas, name), text);
  }
  const io = fakeIo(paths);
  const svc = fakeSvc({ mode: mode === 'owner' ? modes.owner(dir) : modes[mode](), io });
  const opened = [];
  const made = [];
  const personas = createPersonas(svc, {
    open: async (p) => (opened.push(p), { ok: true }),
    mkdir: async (d) => (made.push(d), fs.mkdirSync(d, { recursive: true })),
  });
  return { dir, paths, io, svc, personas, opened, made };
}

test('as do dono: cada .md que tem corpo, com o id do nome do arquivo; as outras não contam', async () => {
  const w = world({ files: { 'Mobile.md': MINE, 'vazia.md': '---\ntitulo: X\n---\n', 'notas.txt': 'Seu foco…', 'nome errado!.md': 'corpo' } });
  await w.svc.runTasks();
  const custom = w.svc.personas.custom();
  assert.deepEqual(custom.map((p) => p.id), ['mobile']);
  assert.equal(custom[0].title, 'Mobile');
  assert.equal(custom[0].quick, true);
  assert.deepEqual(custom[0].models, { claude: 'sonnet' });
  // as que valem: as do dono primeiro, depois as do Terminus; as do membro, sem a de líder
  assert.equal(w.svc.personas.all().length, PERSONAS.length + 1);
  assert.ok(!w.svc.personas.members().some((p) => p.id === 'lider'));
  assert.equal(w.svc.personas.byId('mobile').title, 'Mobile');
});

test('o retrato leva as que valem, sem o corpo (o snapshot.personas do Electron); a do dono troca a do Terminus de mesmo id', async () => {
  const w = world({ files: { 'revisor.md': '---\ntitulo: Meu revisor\n---\nSó leio.' } });
  await w.svc.runTasks();
  const s = w.svc.publish({ sessions: [] });
  assert.equal(s.personas.length, PERSONAS.length);
  assert.equal(s.personas.find((p) => p.id === 'revisor').title, 'Meu revisor');
  assert.ok(s.personas.every((p) => !('body' in p)));
  assert.deepEqual(personasView([]).map((p) => p.id), PERSONAS.map((p) => p.id));
});

test('relê só quando um arquivo muda', async () => {
  const w = world({ files: { 'a.md': 'corpo a' } });
  let reads = 0;
  const io = { listFiles: w.io.listFiles, readText: async (f) => (reads++, w.io.readText(f)), join: path.join };
  const first = await readCustom(io, w.paths.personas);
  assert.equal(reads, 1);
  assert.equal(await readCustom(io, w.paths.personas, first), first);
  assert.equal(reads, 1);
  fs.writeFileSync(path.join(w.paths.personas, 'b.md'), 'corpo b');
  const next = await readCustom(io, w.paths.personas, first);
  assert.deepEqual(next.list.map((p) => p.id), ['a', 'b']);
});

test('Nova persona: minha-persona-N.md pelo modelo, aberta no editor; a seguinte não pisa na primeira', async () => {
  const w = world();
  const a = await w.svc.request('persona.new');
  assert.equal(a.ok, true, a.error);
  assert.equal(path.basename(a.file), 'minha-persona-1.md');
  assert.equal(fs.readFileSync(a.file, 'utf8'), PERSONA_TEMPLATE);
  const b = await w.svc.request('persona.new');
  assert.equal(path.basename(b.file), 'minha-persona-2.md');
  assert.deepEqual(w.opened, [a.file, b.file]);
  // e ela vale na próxima leitura
  await w.svc.runTasks();
  assert.ok(w.svc.personas.byId('minha-persona-1'));
});

test('Abrir a pasta: cria no dono quando falta e abre', async () => {
  const w = world();
  assert.deepEqual(await w.svc.request('persona.folder'), { ok: true, dir: w.paths.personas });
  assert.deepEqual(w.made, [w.paths.personas]);
  assert.deepEqual(w.opened, [w.paths.personas]);
});

test('no espelho: lê as do Electron, abre a pasta que existe, e não cria nada na pasta dele', async () => {
  const w = world({ mode: 'mirror', files: { 'mobile.md': MINE } });
  await w.svc.runTasks();
  assert.deepEqual(w.svc.personas.custom().map((p) => p.id), ['mobile']);
  assert.deepEqual(await w.svc.request('persona.new'), { error: T.mirror });
  assert.deepEqual(await w.svc.request('persona.folder'), { ok: true, dir: w.paths.personas });
  assert.deepEqual(fs.readdirSync(w.paths.personas), ['mobile.md']);
  assert.equal(w.io.writes.length, 0);
  // sem a pasta, no espelho, não cria
  const v = world({ mode: 'mirror' });
  assert.deepEqual(await v.svc.request('persona.folder'), { error: T.noPersonasFolder });
  assert.deepEqual(v.made, []);
});
