// Terminus: o jsonfile.js (ler até 16 MB, gravar condicionado, .bak, .corrupt-<data>) contra um disco de
// mentira que tem os tetos e as regras do app: o readTail devolve só o fim do que passa do pedido, e o
// writeTextFile só grava se o arquivo ainda for o esperado (null cria, e falha se já existe) e até 1 MiB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJsonFile, byteLength, stamp, READ_LIMIT, WRITE_LIMIT } from '../defaults/mods/terminus/jsonfile.js';

class FakeDisk {
  constructor() {
    this.files = new Map();
    this.writes = [];
    this.fakeSize = new Map();
    this.readError = null;
    this.failWriteTo = null;
    this.beforeWrite = null;
  }
  host({ rename = false } = {}) {
    const h = {
      fileInfo: async (p) => (this.files.has(p) ? { size: this.fakeSize.get(p) ?? Buffer.byteLength(this.files.get(p)), mtime: 1 } : null),
      readTail: async (p, bytes) => {
        if (this.readError) throw new Error(this.readError);
        if (!this.files.has(p)) return null;
        const buf = Buffer.from(this.files.get(p));
        if (buf.length <= bytes) return buf.toString();
        // do meio do arquivo: começa depois da primeira quebra de linha, como o readTail do app
        const cut = buf.subarray(buf.length - bytes).toString();
        return cut.slice(cut.indexOf('\n') + 1);
      },
      write: async (p, text, expected) => {
        if (this.failWriteTo && p.includes(this.failWriteTo)) throw new Error('disco cheio');
        if (Buffer.byteLength(text) > WRITE_LIMIT) throw new Error('Text file exceeds 1 MiB');
        this.beforeWrite?.(p);
        const cur = this.files.has(p) ? this.files.get(p) : null;
        if (cur !== expected) throw new Error('The file changed outside the app. Reload before saving; your draft is still here.');
        this.files.set(p, text);
        this.writes.push(p);
        return null;
      },
    };
    if (rename) {
      h.rename = async (from, to) => {
        this.files.set(to, this.files.get(from));
        this.files.delete(from);
      };
    }
    return h;
  }
}

const FILE = 'C:\\casa\\Terminus\\automations.json';
const json = (o) => JSON.stringify(o, null, 2);
const strict = (text) => {
  const d = JSON.parse(text);
  if (!d || typeof d !== 'object' || d.v !== 1) throw new Error('formato desconhecido');
  return d;
};
const make = (disk, extra = {}) => createJsonFile({ path: FILE, host: disk.host(extra.host), now: () => Date.UTC(2026, 11, 9, 10, 0, 0, 5), ...extra.opts });

test('arquivo que não existe: vazio, e a primeira gravação o cria', async () => {
  const disk = new FakeDisk();
  const f = make(disk, { opts: { empty: () => ({ v: 1, groups: [] }) } });
  const r = await f.load();
  assert.deepEqual([r.ok, r.state, r.source], [true, 'missing', 'empty']);
  assert.deepEqual(r.value, { v: 1, groups: [] });
  assert.equal(f.text(), null);
  const s = await f.save({ v: 1, groups: ['a'] });
  assert.equal(s.ok, true);
  assert.equal(disk.files.get(FILE), json({ v: 1, groups: ['a'] }));
  assert.equal(disk.files.has(`${FILE}.bak`), false, 'não havia versão anterior');
});

test('gravar de novo: a versão boa anterior vira o .bak; igual ao que já está, não grava', async () => {
  const disk = new FakeDisk();
  const f = make(disk);
  await f.load();
  await f.save({ v: 1, n: 1 });
  await f.save({ v: 1, n: 2 });
  assert.equal(disk.files.get(FILE), json({ v: 1, n: 2 }));
  assert.equal(disk.files.get(`${FILE}.bak`), json({ v: 1, n: 1 }));
  const before = disk.writes.length;
  const same = await f.save({ v: 1, n: 2 });
  assert.deepEqual([same.ok, same.unchanged], [true, true]);
  assert.equal(disk.writes.length, before, 'nada foi gravado');
  // lê o que foi gravado
  const g = make(disk);
  assert.deepEqual((await g.load()).value, { v: 1, n: 2 });
});

test('arquivo ilegível: guardado em .corrupt-<data>, o app sobe com o .bak, e o .bak não é trocado pelo ilegível', async () => {
  const disk = new FakeDisk();
  disk.files.set(FILE, '{ isto não é json');
  disk.files.set(`${FILE}.bak`, json({ v: 1, n: 7 }));
  const logs = [];
  const f = make(disk, { opts: { log: (l) => logs.push(l) } });
  const r = await f.load();
  assert.deepEqual([r.ok, r.state, r.source], [true, 'corrupt', 'backup']);
  assert.deepEqual(r.value, { v: 1, n: 7 });
  assert.equal(r.aside, `${FILE}.corrupt-2026-12-09T10-00-00-005Z`);
  assert.equal(disk.files.get(r.aside), '{ isto não é json', 'o texto ilegível ficou guardado inteiro');
  assert.ok(logs.some((l) => /ilegível guardado/.test(l)));
  // ler de novo o mesmo ilegível não empilha outra cópia
  await f.load();
  assert.equal([...disk.files.keys()].filter((k) => k.includes('.corrupt-')).length, 1);
  // a próxima gravação troca o ilegível; o .bak continua a versão boa
  assert.equal((await f.save({ v: 1, n: 8 })).ok, true);
  assert.equal(disk.files.get(FILE), json({ v: 1, n: 8 }));
  assert.equal(disk.files.get(`${FILE}.bak`), json({ v: 1, n: 7 }), 'o ilegível nunca vira .bak');
});

test('ilegível e sem .bak: volta o vazio; formato desconhecido (o parse do chamador) também é ilegível', async () => {
  const disk = new FakeDisk();
  disk.files.set(FILE, json({ v: 2, x: 1 }));
  const f = make(disk, { opts: { parse: strict, empty: () => ({ v: 1, groups: [] }) } });
  const r = await f.load();
  assert.deepEqual([r.state, r.source], ['corrupt', 'empty']);
  assert.match(r.reason, /formato desconhecido/);
  assert.deepEqual(r.value, { v: 1, groups: [] });
  assert.equal([...disk.files.keys()].filter((k) => k.includes('.corrupt-')).length, 1);
});

test('arquivo que não existe, mas há o .bak: o app sobe com ele (como o automation-store)', async () => {
  const disk = new FakeDisk();
  disk.files.set(`${FILE}.bak`, json({ v: 1, n: 3 }));
  const r = await make(disk).load();
  assert.deepEqual([r.state, r.source, r.value.n], ['missing', 'backup', 3]);
});

test('com `rename` no host, o ilegível é movido (o original sai do lugar)', async () => {
  const disk = new FakeDisk();
  disk.files.set(FILE, 'lixo');
  const f = make(disk, { host: { rename: true } });
  const r = await f.load();
  assert.equal(disk.files.has(FILE), false);
  assert.equal(disk.files.get(r.aside), 'lixo');
  assert.equal(f.text(), null);
  assert.equal((await f.save({ v: 1 })).ok, true, 'e a gravação cria o arquivo novo');
});

test('se o ilegível não pôde ser guardado, nada se grava por cima (a menos que force)', async () => {
  const disk = new FakeDisk();
  disk.files.set(FILE, 'lixo');
  disk.failWriteTo = '.corrupt-';
  const f = make(disk);
  const r = await f.load();
  assert.equal(r.state, 'corrupt');
  assert.ok(r.asideError);
  assert.equal(f.blocked(), 'corrupt-unsaved');
  const s = await f.save({ v: 1 });
  assert.equal(s.blocked, 'corrupt-unsaved');
  assert.equal(disk.files.get(FILE), 'lixo');
  assert.equal((await f.save({ v: 1 }, { force: true })).ok, true);
  assert.equal(f.blocked(), null);
});

test('gravação condicionada: se o arquivo mudou fora, não grava (stale); ler de novo destrava; force sobrescreve', async () => {
  const disk = new FakeDisk();
  disk.files.set(FILE, json({ v: 1, n: 1 }));
  const f = make(disk);
  await f.load();
  disk.files.set(FILE, json({ v: 1, n: 99 })); // outro escritor
  const s = await f.save({ v: 1, n: 2 });
  assert.equal(s.stale, true);
  assert.equal(disk.files.get(FILE), json({ v: 1, n: 99 }), 'nada foi sobrescrito');
  assert.equal((await f.load()).value.n, 99);
  assert.equal((await f.save({ v: 1, n: 100 })).ok, true);
  disk.files.set(FILE, json({ v: 1, n: 5 }));
  assert.equal((await f.save({ v: 1, n: 101 }, { force: true })).ok, true);
  assert.equal(disk.files.get(FILE), json({ v: 1, n: 101 }));
});

test('a corrida entre ler e gravar: o app recusa (o expected mudou no meio) e o jsonfile avisa, sem lançar', async () => {
  const disk = new FakeDisk();
  disk.files.set(FILE, json({ v: 1, n: 1 }));
  const f = make(disk);
  await f.load();
  disk.beforeWrite = (p) => {
    if (p === FILE) disk.files.set(FILE, json({ v: 1, n: 50 }));
  };
  const s = await f.save({ v: 1, n: 2 });
  assert.ok(s.error);
  assert.equal(s.stale, true);
  assert.equal(disk.files.get(FILE), json({ v: 1, n: 50 }));
});

test('arquivo maior que o teto de leitura (16 MB): não é lido pela metade, não é "ilegível" e não se grava por cima', async () => {
  assert.equal(READ_LIMIT, 16 << 20);
  const disk = new FakeDisk();
  disk.files.set(FILE, json({ v: 1, grande: true }));
  disk.fakeSize.set(FILE, 20 << 20);
  const f = make(disk);
  const r = await f.load();
  assert.deepEqual([r.ok, r.state, r.value], [false, 'too-big', null]);
  assert.match(r.error, /16 MB/);
  assert.equal([...disk.files.keys()].filter((k) => k.includes('.corrupt-')).length, 0, 'nada foi movido');
  const s = await f.save({ v: 1 });
  assert.equal(s.blocked, 'too-big');
  assert.equal(disk.files.get(FILE), json({ v: 1, grande: true }));
});

test('erro de leitura de verdade não é "não existe" nem "ilegível"', async () => {
  const disk = new FakeDisk();
  disk.files.set(FILE, json({ v: 1 }));
  disk.readError = 'EACCES';
  const f = make(disk);
  const r = await f.load();
  assert.deepEqual([r.ok, r.state], [false, 'error']);
  assert.match(r.error, /EACCES/);
  assert.equal((await f.save({ v: 1, n: 2 })).blocked, 'read-error');
  disk.readError = null;
  assert.equal((await f.load()).ok, true);
  assert.equal((await f.save({ v: 1, n: 2 })).ok, true);
});

test('o teto de gravação do app (1 MiB, em bytes): avisa antes de tentar', async () => {
  const disk = new FakeDisk();
  const f = make(disk);
  await f.load();
  // 600 mil letras de 2 bytes passam de 1 MiB, mesmo com menos letras que o teto
  const s = await f.saveText('é'.repeat(600_000));
  assert.equal(s.tooBig, true);
  assert.equal(s.bytes, 1_200_000);
  assert.equal(disk.writes.length, 0);
  assert.equal((await f.saveText('é'.repeat(400_000))).ok, true);
  assert.equal(byteLength('aé€😀'), 1 + 2 + 3 + 4);
});

test('um arquivo atual acima de 1 MiB (lido pelo readTail) não dá para comparar na gravação: avisa', async () => {
  const disk = new FakeDisk();
  disk.files.set(FILE, json({ v: 1, texto: 'x'.repeat(WRITE_LIMIT + 10) }));
  const f = make(disk);
  assert.equal((await f.load()).ok, true, 'lê até 16 MB');
  const s = await f.save({ v: 1 });
  assert.equal(s.tooBig, true);
  assert.equal(disk.writes.length, 0);
});

test('BOM no começo não faz o arquivo parecer ilegível', async () => {
  const disk = new FakeDisk();
  disk.files.set(FILE, `\uFEFF${json({ v: 1, n: 4 })}`);
  const r = await make(disk).load();
  assert.deepEqual([r.state, r.value.n], ['ok', 4]);
});

test('um escritor só: gravações juntas andam na fila, na ordem', async () => {
  const disk = new FakeDisk();
  const f = make(disk);
  await f.load();
  const results = await Promise.all([f.save({ v: 1, n: 1 }), f.save({ v: 1, n: 2 }), f.save({ v: 1, n: 3 })]);
  assert.ok(results.every((r) => r.ok), JSON.stringify(results));
  assert.equal(disk.files.get(FILE), json({ v: 1, n: 3 }));
  assert.equal(disk.files.get(`${FILE}.bak`), json({ v: 1, n: 2 }));
});

test('gravar sem ter lido: lê antes (e não passa por cima de um ilegível sem guardar)', async () => {
  const disk = new FakeDisk();
  disk.files.set(FILE, json({ v: 1, n: 1 }));
  const f = make(disk);
  assert.equal((await f.save({ v: 1, n: 2 })).ok, true);
  assert.equal(disk.files.get(`${FILE}.bak`), json({ v: 1, n: 1 }));
  const lost = new FakeDisk();
  lost.files.set(FILE, 'lixo');
  const h = make(lost);
  await h.save({ v: 1 });
  assert.ok([...lost.files.keys()].some((k) => k.includes('.corrupt-')), 'o ilegível foi guardado antes de ser trocado');
});

test('a data do .corrupt é a do Electron', () => {
  assert.equal(stamp(Date.UTC(2026, 11, 9, 10, 0, 0, 5)), '2026-12-09T10-00-00-005Z');
});
