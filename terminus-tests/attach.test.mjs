// Terminus: os anexos (pacote T3) no que é puro — as contas de lib/attachments.js (do attachments.mjs do
// Electron), o controlador de uma caixa (view/attach-calc.js: o Attach.tsx sem React), as contas de
// tamanho da fileira, a limpeza dos 30 dias (units/attachments-core.js) e os textos nas duas línguas.
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ATTACH_MAX, ATTACH_TTL_MS, imageExt, isImagePath, baseName, staleAttachments, attachDir, thumbPath,
} from '../defaults/mods/terminus/lib/attachments.js';
import { joinAttachments, splitAttachments } from '../defaults/mods/terminus/lib/attach-text.js';
import {
  createAttachments, holdOpen, ERROR_MS, chipWidth, stripRows, stripHeight, previewHeight, keyOf,
  CHIP_H, THUMB_W, NAME_MAX_W, STRIP_PAD, PREVIEW_H, PREVIEW_H_COMPACT, PREVIEW_CAPTION_H,
} from '../defaults/mods/terminus/view/attach-calc.js';
import { pruneOld } from '../defaults/mods/terminus/units/attachments-core.js';
import { byLanguage } from '../defaults/mods/terminus/texts/attach.js';

const bytes = (...xs) => Uint8Array.from(xs);
const asc = (s) => [...s].map((c) => c.charCodeAt(0));

// ── lib/attachments.js (o attachments.mjs do Electron) ───────────────────────────────────────────────
test('o teto e os 30 dias são os do Electron', () => {
  assert.equal(ATTACH_MAX, 25 * 1024 * 1024);
  assert.equal(ATTACH_TTL_MS, 30 * 24 * 3600e3);
});

test('imageExt: o tipo pela assinatura dos bytes, não pelo nome', () => {
  assert.equal(imageExt(bytes(0x89, ...asc('PNG'), 0x0d, 0x0a, 0x1a, 0x0a, 0)), 'png');
  assert.equal(imageExt(bytes(0xff, 0xd8, 0xff, 0xe0, 0)), 'jpg');
  assert.equal(imageExt(bytes(...asc('GIF89a'), 0, 0)), 'gif');
  assert.equal(imageExt(bytes(...asc('RIFF'), 1, 2, 3, 4, ...asc('WEBP'), 0)), 'webp');
  assert.equal(imageExt(bytes(...asc('BM'), 1, 2, 3)), 'bmp');
  assert.equal(imageExt(bytes(...asc('hello world, not an image'))), null);
  assert.equal(imageExt(bytes()), null);
  assert.equal(imageExt(null), null);
  // curto demais para a assinatura: não vale (os limites `>` do Electron)
  assert.equal(imageExt(bytes(0x89, ...asc('PNG'))), null);
});

test('isImagePath e baseName: o que o clipe e o arrastar trazem, sem os bytes', () => {
  assert.equal(isImagePath('C:\\a\\b\\foto.PNG'), true);
  assert.equal(isImagePath('/x/y.jpeg'), true);
  assert.equal(isImagePath('/x/y.pdf'), false);
  assert.equal(isImagePath(null), false);
  assert.equal(baseName('C:\\a\\b\\foto.png'), 'foto.png');
  assert.equal(baseName('/x/y/z.txt'), 'z.txt');
});

test('staleAttachments: mais de 30 dias sai; 30 dias exatos fica (o `>` do Electron)', () => {
  const now = 1_000_000_000_000;
  const files = [
    { name: 'velha.png', mtime: now - ATTACH_TTL_MS - 1 },
    { name: 'no-limite.png', mtime: now - ATTACH_TTL_MS },
    { name: 'nova.png', mtime: now - 1000 },
  ];
  assert.deepEqual(staleAttachments(files, now), ['velha.png']);
  assert.deepEqual(staleAttachments(null, now), []);
});

test('attachDir e thumbPath: a pasta fica dentro da pasta do app, e só dela sai miniatura', () => {
  const home = 'C:\\Users\\ana\\.config\\herdr-app';
  assert.equal(attachDir(home), 'C:\\Users\\ana\\.config\\herdr-app\\terminus\\attachments');
  assert.equal(attachDir('/home/ana/.config/herdr-app/'), '/home/ana/.config/herdr-app/terminus/attachments');
  assert.equal(thumbPath(`${attachDir(home)}\\imagem-20251209-170640-ab12.png`, home), 'terminus/attachments/imagem-20251209-170640-ab12.png');
  // o Windows não diferencia maiúscula de minúscula
  assert.equal(thumbPath('c:\\users\\ana\\.config\\herdr-app\\terminus\\attachments\\a.png', home), 'terminus/attachments/a.png');
  assert.equal(thumbPath('/home/ana/.config/herdr-app/terminus/attachments/a.png', '/home/ana/.config/herdr-app'), 'terminus/attachments/a.png');
  assert.equal(thumbPath('/home/ana/.config/herdr-app/terminus/attachments/A.png', '/home/ana/.config/herdr-app'), 'terminus/attachments/A.png');
  // de fora da pasta, não-imagem e subpasta: sem miniatura
  assert.equal(thumbPath('C:\\Users\\ana\\Desktop\\foto.png', home), null);
  assert.equal(thumbPath(`${attachDir(home)}\\nota.txt`, home), null);
  assert.equal(thumbPath(`${attachDir(home)}\\sub\\a.png`, home), null);
  assert.equal(thumbPath('/home/ana/.config/herdr-app/terminus/attachments/A.png', '/home/bob/.config/herdr-app'), null);
});

// ── o controlador de uma caixa ──────────────────────────────────────────────────────────────────────
/** Um cx de mentira: spawn roda a tarefa e guarda a promessa; timer.after guarda a função. */
function fakeCx() {
  const cx = {
    notified: 0,
    jobs: [],
    timers: [],
    notify() {
      cx.notified += 1;
    },
    spawn(fn) {
      const p = Promise.resolve(fn(cx));
      cx.jobs.push(p);
      return p;
    },
    timer: { after: (ms, fn) => cx.timers.push({ ms, fn }) },
    settle: async () => {
      while (cx.jobs.length) await cx.jobs.shift();
    },
  };
  return cx;
}

function box({ host = {}, value = '' } = {}) {
  const holder = { value };
  const calls = { pick: 0, paste: 0 };
  const h = {
    pickFiles: async () => {
      calls.pick += 1;
      return host.picked ?? [];
    },
    pasteImage: host.pasteImage === null ? null : async () => {
      calls.paste += 1;
      return host.pasted ?? null;
    },
    thumb: (p) => (p.endsWith('.png') && p.includes('attachments') ? `terminus/attachments/${baseName(p)}` : null),
    pasteOff: host.pasteOff ?? null,
  };
  const att = createAttachments({ getValue: () => holder.value, setValue: (v) => (holder.value = v), host: h });
  return { att, holder, calls };
}

test('anexar por caminho: a caixa mostra só o texto, o valor de verdade leva os caminhos no fim', () => {
  const { att, holder } = box({ value: 'olha isso' });
  assert.equal(att.addPaths(['C:\\Users\\ana\\Desktop\\relatório final.pdf', '/tmp/a.txt']), true);
  assert.equal(holder.value, 'olha isso "C:\\Users\\ana\\Desktop\\relatório final.pdf" /tmp/a.txt');
  assert.equal(att.shown(), 'olha isso');
  assert.deepEqual(att.items.map((x) => x.name), ['relatório final.pdf', 'a.txt']);
  // o mesmo caminho de novo não entra
  assert.equal(att.addPaths(['/tmp/a.txt']), false);
  assert.equal(att.items.length, 2);
});

test('o texto com os caminhos é o que o Electron monta (joinAttachments/splitAttachments)', () => {
  const { att, holder } = box({ value: 'dividam isso ' });
  att.addPaths(['/x/y.png']);
  assert.equal(holder.value, joinAttachments('dividam isso ', ['/x/y.png']));
  assert.equal(att.shown(), 'dividam isso ');
  assert.equal(att.compose('outro texto'), joinAttachments('outro texto', ['/x/y.png']));
  // digitar na caixa devolve o valor com os caminhos no fim
  att.type('dividam isso agora');
  assert.equal(holder.value, 'dividam isso agora /x/y.png');
  assert.equal(splitAttachments(holder.value, ['/x/y.png']), 'dividam isso agora');
  // só anexo, sem texto: o valor é só o caminho (dá para enviar), e a caixa fica vazia
  const b = box();
  b.att.addPaths(['/x/y.png']);
  assert.equal(b.holder.value, '/x/y.png');
  assert.equal(b.att.shown(), '');
});

test('tirar um anexo tira o caminho dele do valor, e o último deixa o texto como estava', () => {
  const { att, holder } = box({ value: 'oi' });
  const cx = fakeCx();
  att.addPaths(['/a.txt', '/b.txt']);
  att.remove('/a.txt', cx);
  assert.equal(holder.value, 'oi /b.txt');
  att.remove('/b.txt', cx);
  assert.equal(holder.value, 'oi');
  assert.equal(att.items.length, 0);
  assert.ok(cx.notified >= 2);
});

test('sync: o valor limpo por fora (a resposta foi) leva os anexos junto; a fileira fecha com o que tinha', () => {
  const { att, holder } = box({ value: 'oi' });
  att.addPaths(['/a.txt']);
  holder.value = '';
  att.sync();
  assert.equal(att.items.length, 0);
  assert.deepEqual(att.st.ghost.map((x) => x.path), ['/a.txt']);
  // sem anexo e com texto, não mexe em nada
  holder.value = 'novo';
  att.sync();
  assert.equal(holder.value, 'novo');
});

test('o clipe: o seletor traz os arquivos; cancelar (null) não faz nada; segura o notch aberto enquanto espera', async () => {
  const { att, holder, calls } = box({ host: { picked: ['/p/um.png', '/p/dois.pdf'] }, value: 'x' });
  const cx = fakeCx();
  att.pick(cx);
  assert.equal(holdOpen.n, 1);
  await cx.settle();
  assert.equal(holdOpen.n, 0);
  assert.equal(calls.pick, 1);
  assert.deepEqual(att.items.map((a) => a.path), ['/p/um.png', '/p/dois.pdf']);
  assert.equal(holder.value, 'x /p/um.png /p/dois.pdf');
  // a imagem do clipe não está na pasta dos anexos: só o nome, sem miniatura (como no Electron)
  assert.equal(att.items[0].image, true);
  assert.equal(att.items[0].thumb, null);

  const b = box({ host: { picked: null } });
  const cx2 = fakeCx();
  b.att.pick(cx2);
  await cx2.settle();
  assert.equal(b.att.items.length, 0);
  assert.equal(holdOpen.n, 0);
});

test('o seletor que falha diz por quê e solta o notch', async () => {
  const holder = { value: '' };
  const a = createAttachments({
    getValue: () => holder.value,
    setValue: (v) => (holder.value = v),
    host: { pickFiles: () => Promise.reject(new Error('sem janela')), pasteImage: null },
  });
  const cx = fakeCx();
  a.pick(cx);
  await cx.settle();
  assert.equal(a.error, byLanguage.pt.pickFailed);
  assert.equal(holdOpen.n, 0);
});

test('colar imagem (Ctrl+V): o arquivo que o app gravou vira anexo, com miniatura', async () => {
  const path = 'C:\\Users\\ana\\.config\\herdr-app\\terminus\\attachments\\imagem-20251209-170640-ab12.png';
  const { att, holder, calls } = box({ host: { pasted: { ok: true, path, size: 1234 } }, value: 'veja' });
  // o thumb do teste só reconhece caminho com "attachments" e termina em .png
  const cx = fakeCx();
  att.paste(cx);
  await cx.settle();
  assert.equal(calls.paste, 1);
  assert.equal(att.items.length, 1);
  assert.equal(att.items[0].image, true);
  assert.equal(att.items[0].thumb, 'terminus/attachments/imagem-20251209-170640-ab12.png');
  assert.equal(holder.value, `veja ${path}`);
});

test('colar sem imagem: o Ctrl+V fica quieto; o botão avisa', async () => {
  const { att } = box({ host: { pasted: null } });
  const cx = fakeCx();
  att.paste(cx);
  await cx.settle();
  assert.equal(att.error, null);
  att.paste(cx, { loud: true });
  await cx.settle();
  assert.equal(att.error, byLanguage.pt.pasteNone);
});

test('colar com erro do app (grande demais, não é imagem): a frase do app aparece e some sozinha em 4 s', async () => {
  const { att } = box({ host: { pasted: { error: 'imagem grande demais (máx. 25 MB)' } } });
  const cx = fakeCx();
  att.paste(cx);
  await cx.settle();
  assert.equal(att.error, 'imagem grande demais (máx. 25 MB)');
  assert.equal(att.items.length, 0);
  assert.equal(cx.timers.at(-1).ms, ERROR_MS);
  cx.timers.at(-1).fn(cx);
  assert.equal(att.error, null);
});

test('o erro novo não é apagado pelo relógio do erro velho', async () => {
  const { att } = box({ host: { pasted: { error: 'um' } } });
  const cx = fakeCx();
  att.paste(cx);
  await cx.settle();
  const first = cx.timers.at(-1);
  att.paste(cx);
  await cx.settle();
  first.fn(cx);
  assert.equal(att.error, 'um');
  cx.timers.at(-1).fn(cx);
  assert.equal(att.error, null);
});

test('colar caminhos de arquivos (se o app passar a trazer): entram como anexos', async () => {
  const { att } = box({ host: { pasted: { paths: ['/d/a.txt', '/d/b.txt'] } } });
  const cx = fakeCx();
  att.paste(cx);
  await cx.settle();
  assert.deepEqual(att.items.map((x) => x.path), ['/d/a.txt', '/d/b.txt']);
});

test('sem o pasteImage do app (o R1 ainda não chegou): o botão diz o motivo e nada quebra', async () => {
  const { att, calls } = box({ host: { pasteImage: null } });
  assert.equal(att.pasteOff, byLanguage.pt.pasteOff);
  const cx = fakeCx();
  att.paste(cx, { loud: true });
  assert.equal(att.error, byLanguage.pt.pasteOff);
  assert.equal(calls.paste, 0);
  const on = box({ host: { pasted: null } });
  assert.equal(on.att.pasteOff, null);
});

test('arrastar arquivos para a caixa: viram caminhos; sem caminho, a frase do Electron', () => {
  const { att, holder } = box({ value: 'x' });
  const cx = fakeCx();
  att.drop(['/d/a.png'], cx);
  assert.equal(holder.value, 'x /d/a.png');
  assert.ok(cx.notified >= 1);
  att.drop([], cx);
  assert.equal(att.error, byLanguage.pt.noPath);
});

test('a prévia: abre uma, troca, fecha; lembra a última para fechar sem piscar; tirar o anexo a fecha', () => {
  const { att } = box();
  const cx = fakeCx();
  att.addPaths(['/a/attachments/um.png', '/a/attachments/dois.png']);
  att.toggle('/a/attachments/um.png', cx);
  assert.equal(att.open, '/a/attachments/um.png');
  att.toggle('/a/attachments/dois.png', cx);
  assert.equal(att.open, '/a/attachments/dois.png');
  att.toggle('/a/attachments/dois.png', cx);
  assert.equal(att.open, null);
  assert.equal(att.st.lastOpen, '/a/attachments/dois.png');
  att.toggle('/a/attachments/um.png', cx);
  att.remove('/a/attachments/um.png', cx);
  assert.equal(att.open, null);
});

test('reset zera tudo menos o texto', () => {
  const { att, holder } = box({ value: 'oi' });
  att.addPaths(['/a.txt']);
  att.reset();
  assert.equal(att.items.length, 0);
  assert.equal(att.st.ghost.length, 0);
  assert.equal(holder.value, 'oi /a.txt');
});

// ── as contas de tamanho ────────────────────────────────────────────────────────────────────────────
const thumbItem = (n) => ({ path: `/t/${n}.png`, name: `${n}.png`, image: true, thumb: `terminus/attachments/${n}.png` });
const nameItem = (name) => ({ path: `/t/${name}`, name, image: false, thumb: null });

test('chipWidth: a miniatura é fixa; o nome cresce até o teto', () => {
  assert.equal(chipWidth(thumbItem('a')), THUMB_W);
  // imagem sem miniatura (a do clipe) é um cartão de nome
  assert.ok(chipWidth({ path: '/x.png', name: 'x.png', image: true, thumb: null }) > THUMB_W);
  assert.equal(chipWidth(nameItem('a'.repeat(200))), NAME_MAX_W + 31);
  assert.ok(chipWidth(nameItem('ab.txt')) < chipWidth(nameItem('um-nome-bem-comprido.txt')));
});

test('a fileira: sem anexo 0; uma linha com o respiro; quebra só quando não cabe', () => {
  assert.equal(stripRows([], 360), 0);
  assert.equal(stripHeight([], 360), 0);
  assert.equal(stripHeight([thumbItem(1)], 360), STRIP_PAD + CHIP_H);
  // 404 px da coluna lateral: seis miniaturas de 42 (+6 de vão) cabem em uma linha
  const six = [1, 2, 3, 4, 5, 6].map(thumbItem);
  assert.equal(stripRows(six, 404), 1);
  const many = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(thumbItem);
  assert.equal(stripRows(many, 404), 2);
  assert.equal(stripHeight(many, 404), STRIP_PAD + 2 * CHIP_H + 6);
  // largura desconhecida: 360 de padrão; um cartão maior que a linha ainda ocupa uma linha
  assert.equal(stripRows([nameItem('x'.repeat(100))], 50), 1);
  assert.equal(stripRows(many), stripRows(many, 360));
});

test('a prévia tem altura fixa por modo (nada pula) e o id sai do caminho', () => {
  assert.equal(previewHeight(false), 4 + PREVIEW_H + PREVIEW_CAPTION_H);
  assert.equal(previewHeight(true), 4 + PREVIEW_H_COMPACT + PREVIEW_CAPTION_H);
  assert.equal(keyOf('C:\\Users\\ana\\a b.png'), keyOf('C:\\Users\\ana\\a b.png'));
  assert.match(keyOf('C:\\Users\\ana\\a b.png'), /^[\w.-]+$/);
});

// ── apagar as de mais de 30 dias ────────────────────────────────────────────────────────────────────
test('pruneOld: apaga só as velhas, junta o caminho, conta as que não deu', async () => {
  const now = 2_000_000_000_000;
  const removed = [];
  const r = await pruneOld({
    dir: 'C:\\app\\terminus\\attachments',
    sep: '\\',
    now,
    list: async () => [
      { name: 'velha.png', mtime: now - ATTACH_TTL_MS - 5 },
      { name: 'presa.png', mtime: now - ATTACH_TTL_MS - 9 },
      { name: 'nova.png', mtime: now - 10 },
    ],
    remove: async (p) => {
      if (p.endsWith('presa.png')) throw new Error('em uso');
      removed.push(p);
    },
  });
  assert.deepEqual(removed, ['C:\\app\\terminus\\attachments\\velha.png']);
  assert.deepEqual(r, { removed: 1, failed: 1 });
});

test('pruneOld: pasta que não existe (null) não faz nada', async () => {
  const r = await pruneOld({ dir: '/x', list: async () => null, remove: async () => assert.fail('não apaga') });
  assert.deepEqual(r, { removed: 0, failed: 0 });
});

// ── os textos ───────────────────────────────────────────────────────────────────────────────────────
test('textos: pt e en têm as mesmas chaves, do mesmo tipo', () => {
  const { pt, en } = byLanguage;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(pt).sort());
  for (const k of Object.keys(pt)) assert.equal(typeof en[k], typeof pt[k], k);
  // as frases do Electron
  assert.equal(pt.label, 'Anexar');
  assert.equal(pt.remove, 'Tirar o anexo');
  assert.equal(pt.noPath, 'não consegui o caminho do arquivo');
});
