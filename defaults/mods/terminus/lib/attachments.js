// Terminus: as contas puras dos anexos, do attachments.mjs do Terminus em Electron (src/main/attachments.mjs)
// sem mudar o que decidem: o tipo da imagem pelos bytes, o teto de 25 MB, os 30 dias. O que lá é `fs`
// (gravar a imagem, apagar a velha) aqui é do Rust (`pasteImage`, do R1) e da parte units/attachments.js;
// o que lá é `Buffer` aqui é Uint8Array, porque o mod roda no QuickJS, sem Node.
// Sem import: roda no Node para o teste (terminus-tests/attach.test.mjs).

/** O maior anexo (o ATTACH_MAX do Electron). */
export const ATTACH_MAX = 25 * 1024 * 1024;
/** Imagem colada há mais de 30 dias já cumpriu o papel. */
export const ATTACH_TTL_MS = 30 * 24 * 3600e3;

const ascii = (b, from, to) => {
  let s = '';
  for (let i = from; i < to && i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
};

/** O tipo pela assinatura dos bytes, não pelo nome: só imagem entra. */
export function imageExt(buf) {
  const b = buf ?? [];
  if (b.length > 8 && b[0] === 0x89 && ascii(b, 1, 4) === 'PNG') return 'png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 6 && ascii(b, 0, 3) === 'GIF') return 'gif';
  if (b.length > 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'webp';
  if (b.length > 2 && ascii(b, 0, 2) === 'BM') return 'bmp';
  return null;
}

/** Pelo nome (o `isImagePath` do Attach.tsx): o que o clipe e o arrastar trazem, sem os bytes. */
export const isImagePath = (p) => /\.(png|jpe?g|gif|webp|bmp)$/i.test(String(p ?? ''));
export const baseName = (p) => String(p ?? '').split(/[\\/]/).pop() || String(p ?? '');

/** Os nomes (de { name, mtime }) com mais de 30 dias: o `pruneAttachments` do Electron escolhe assim. */
export function staleAttachments(files, now = Date.now()) {
  return (files ?? []).filter((f) => f && f.name && now - Number(f.mtime ?? now) > ATTACH_TTL_MS).map((f) => f.name);
}

const norm = (p) => String(p ?? '').replace(/\\/g, '/').replace(/\/+$/, '');
const sepOf = (home) => (/^[A-Za-z]:|\\/.test(String(home ?? '')) ? '\\' : '/');

/**
 * A pasta das imagens coladas: `<pasta do app>/terminus/attachments`. Fica dentro da pasta do app (e
 * não nas do Electron) por dois motivos: o espelho não grava nada no que é do Electron, e o `image()`
 * do app só lê de dentro dela (é o que faz a miniatura aparecer).
 */
export const attachDir = (appHome) => `${String(appHome).replace(/[\\/]+$/, '')}${sepOf(appHome)}terminus${sepOf(appHome)}attachments`;

/**
 * O caminho que o `image()` lê (relativo à pasta do app, com `/`) para uma imagem que está na pasta dos
 * anexos; null para qualquer outra (a do clipe ou do arrastar mostra só o nome, como no Electron).
 */
export function thumbPath(path, appHome) {
  if (!isImagePath(path)) return null;
  const root = `${norm(appHome)}/terminus/attachments/`;
  const p = norm(path);
  const win = /^[A-Za-z]:/.test(root);
  const inside = win ? p.toLowerCase().startsWith(root.toLowerCase()) : p.startsWith(root);
  if (!inside) return null;
  const rest = p.slice(root.length);
  return rest && !rest.includes('/') ? `terminus/attachments/${rest}` : null;
}
