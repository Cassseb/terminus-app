// Terminus: a fileira de anexos (view/attach.js, pacote T3) desenhada no Node, com o `gpui-kit`, o `gpui-base`,
// o `herdr` e o `terminus` de mentira (um gancho de carga troca os módulos do app, como em g5-views.test.mjs):
// cada elemento guarda os filhos, o id, a altura, a opacidade e os movimentos, e o teste lê e clica. Confere o
// que aparece, que os ids e as alturas não pulam, o que cada clique pede ao controlador e o que acontece sem o
// `pasteImage` do app. A foto no app fica para a prova (prova4).
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const GPUI = `
function el(kind) {
  const node = { kind, kids: [], props: {}, on: {} };
  const proxy = new Proxy(node, {
    get(_t, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop === '__node') return node;
      if (prop === 'child') return (c) => { if (c !== null && c !== undefined && c !== false) node.kids.push(c); return proxy; };
      if (prop === 'children') return (cs) => { for (const c of cs || []) if (c !== null && c !== undefined && c !== false) node.kids.push(c); return proxy; };
      if (prop === 'when') return (cond, fn) => (cond ? fn(proxy) : proxy);
      if (['id', 'tooltip', 'h', 'opacity', 'w'].includes(prop)) return (v) => { node.props[prop] = v; return proxy; };
      if (prop === 'transition') return (p) => { (node.props.motion = node.props.motion || []).push(p); return proxy; };
      if (prop.startsWith('on_')) return (...a) => { node.on[prop] = a[a.length - 1]; return proxy; };
      return () => proxy;
    },
  });
  return proxy;
}
export const div = () => el('div');
export const h_flex = () => el('h_flex');
export const v_flex = () => el('v_flex');
export const svg = (p) => { const e = el('svg'); e.__node.props.src = p; return e; };
export const image = (p) => { const e = el('image'); e.__node.props.src = p; return e; };
export const InputState = { new: (o) => { const st = { value: () => st.v, set_value: (v) => { st.v = v; }, v: o?.value ?? '', handlers: {}, on(n, f) { st.handlers[n] = f; return true; }, focus() {}, release() {} }; (globalThis.__inputs ??= []).push(st); return st; } };
export const Input = { new: () => el('input') };
export const TextView = { markdown: (_id, text) => el('md').child(String(text)) };
`;
const HERDR = `
export const appHome = () => 'C:\\\\Users\\\\ana\\\\.config\\\\herdr-app';
export const settings = () => ({});
export const theme = () => ({});
export const pickFiles = (o) => { (globalThis.__picked ??= []).push(o); return Promise.resolve(['C:\\\\x\\\\a.txt']); };
`;
const TERMINUS = `export const readTail = () => null;`;
const MODS = { 'gpui-kit': GPUI, 'gpui-base': GPUI, herdr: HERDR, terminus: TERMINUS };
const HOOKS = `
const mods = ${JSON.stringify(MODS)};
export async function resolve(specifier, context, next) {
  if (Object.prototype.hasOwnProperty.call(mods, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(mods[specifier]), shortCircuit: true };
  return next(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`);

const { attachRow, attachButtons, attachOf, attachDrop, bindAttach } = await import('../defaults/mods/terminus/view/attach.js');
const { pendingCard } = await import('../defaults/mods/terminus/view/card.js');
const { createAttachHost } = await import('../defaults/mods/terminus/view/attach-host.js');
const { stripHeight, previewHeight, ERROR_H } = await import('../defaults/mods/terminus/view/attach-calc.js');
const { byLanguage } = await import('../defaults/mods/terminus/texts/attach.js');

const t = new Proxy({}, { get: (_o, k) => (typeof k === 'string' ? '#808080' : undefined) });
const node = (el) => el?.__node ?? null;
function walk(el, fn) {
  const n = node(el);
  if (!n) return;
  fn(n);
  for (const k of n.kids) walk(k, fn);
}
function byId(el, id) {
  let found = null;
  walk(el, (n) => {
    if (n.props.id === id) found ??= n;
  });
  return found;
}
const ids = (el) => {
  const out = [];
  walk(el, (n) => n.props.id && out.push(n.props.id));
  return out;
};
const texts = (el) => {
  const out = [];
  const go = (e) => (typeof e === 'string' ? out.push(e) : node(e)?.kids.forEach(go));
  go(el);
  return out;
};
function fakeCx() {
  const cx = {
    notified: 0, jobs: [], timers: [], stopped: 0,
    notify() { cx.notified += 1; },
    stop_propagation() { cx.stopped += 1; },
    spawn(fn) { const p = Promise.resolve(fn(cx)); cx.jobs.push(p); return p; },
    timer: { after: (ms, fn) => cx.timers.push({ ms, fn }) },
    settle: async () => { while (cx.jobs.length) await cx.jobs.shift(); },
  };
  return cx;
}

const IMG = 'C:\\Users\\ana\\.config\\herdr-app\\terminus\\attachments\\imagem-20251209-170640-ab12.png';
function setup({ paste = true, value = '' } = {}) {
  const holder = { text: value };
  const host = {
    pickFiles: () => Promise.resolve(['C:\\docs\\relatório.pdf']),
    pasteImage: paste ? () => Promise.resolve({ ok: true, path: IMG, size: 10 }) : null,
    pasteOff: paste ? null : byLanguage.pt.pasteOff,
    thumb: (p) => (p === IMG ? 'terminus/attachments/imagem-20251209-170640-ab12.png' : null),
  };
  const att = attachOf(holder, 'resposta', { get: () => holder.text, set: (v) => { holder.text = v; }, host });
  const data = { att, id: 'att-s1-resposta' };
  return { holder, att, data, draw: (opts = {}) => attachRow(t, data, {}, { width: 404, ...opts }) };
}

test('sem anexo a fileira existe com altura 0 e sem opacidade (para poder abrir com movimento)', () => {
  const { draw, data } = setup();
  const row = draw();
  const strip = byId(row, `${data.id}-strip`);
  assert.equal(strip.props.h, 0);
  assert.equal(strip.props.opacity, 0);
  assert.deepEqual(strip.props.motion, ['height', 'opacity']);
  const preview = byId(row, `${data.id}-preview`);
  assert.equal(preview.props.h, 0);
  assert.deepEqual(preview.props.motion, ['height', 'opacity']);
  assert.equal(byId(row, `${data.id}-error`).props.h, 0);
  assert.equal(byId(row, `${data.id}-big`), null);
});

test('com anexos: a fileira abre na altura calculada, com um cartão por anexo e o × de cada um', async () => {
  const { draw, att, data, holder } = setup({ value: 'veja' });
  const cx = fakeCx();
  att.paste(cx);
  att.pick(cx);
  await cx.settle();
  const row = draw();
  const strip = byId(row, `${data.id}-strip`);
  assert.equal(strip.props.h, stripHeight(att.items, 404));
  assert.equal(strip.props.opacity, 1);
  assert.equal(att.items.length, 2);
  const [img] = att.items;
  assert.ok(ids(row).some((i) => i.endsWith('-thumb')), 'a imagem colada tem miniatura');
  assert.equal(texts(row).includes('relatório.pdf'), true, 'o arquivo do clipe mostra o nome');
  assert.equal(ids(row).filter((i) => i.endsWith('-x')).length, 2);
  // a miniatura é o arquivo da pasta dos anexos, pelo caminho que o image() lê
  let src = null;
  walk(row, (n) => { if (n.kind === 'image') src = n.props.src; });
  assert.equal(src, img.thumb);
  // os ids não mudam entre dois desenhos iguais
  assert.deepEqual(ids(draw()), ids(row));
  assert.equal(holder.text, `veja ${IMG} C:\\docs\\relatório.pdf`);
});

test('o × tira o anexo (e o caminho dele do texto) e não deixa o clique subir', async () => {
  const { draw, att, data, holder } = setup({ value: 'x' });
  const cx = fakeCx();
  att.addPaths(['/a.txt']);
  const row = draw();
  const xId = ids(row).find((i) => i.endsWith('-x'));
  byId(row, xId).on.on_click({}, cx);
  assert.equal(cx.stopped, 1);
  assert.equal(att.items.length, 0);
  assert.equal(holder.text, 'x');
  // fechando: a fileira desenha o que tinha (altura 0, o cartão ainda lá) em vez de sumir no primeiro quadro
  const closing = draw();
  assert.equal(byId(closing, `${data.id}-strip`).props.h, 0);
  assert.ok(ids(closing).some((i) => i.endsWith('-x')));
});

test('a prévia: clicar na miniatura abre a imagem grande numa altura fixa; clicar nela fecha', async () => {
  const { draw, att, data } = setup();
  const cx = fakeCx();
  att.paste(cx);
  await cx.settle();
  let row = draw();
  assert.equal(byId(row, `${data.id}-preview`).props.h, 0);
  const thumbId = ids(row).find((i) => i.endsWith('-thumb'));
  byId(row, thumbId).on.on_click({}, cx);
  assert.equal(att.open, IMG);
  row = draw();
  assert.equal(byId(row, `${data.id}-preview`).props.h, previewHeight(false));
  assert.equal(byId(row, `${data.id}-preview`).props.opacity, 1);
  assert.ok(byId(row, `${data.id}-big`));
  assert.equal(byId(draw({ compact: true }), `${data.id}-preview`).props.h, previewHeight(true));
  byId(row, `${data.id}-big`).on.on_click({}, cx);
  assert.equal(att.open, null);
  // fechando, a imagem segue desenhada enquanto a altura volta a 0
  row = draw();
  assert.equal(byId(row, `${data.id}-preview`).props.h, 0);
  assert.ok(byId(row, `${data.id}-big`));
});

test('o erro abre a linha do erro, com a frase; some quando o relógio dispara', async () => {
  const { draw, att, data } = setup({ paste: false });
  const cx = fakeCx();
  att.paste(cx);
  const row = draw();
  assert.equal(byId(row, `${data.id}-error`).props.h, ERROR_H);
  assert.ok(texts(row).includes(byLanguage.pt.pasteOff));
  cx.timers.at(-1).fn(cx);
  const after = draw();
  assert.equal(byId(after, `${data.id}-error`).props.h, 0);
});

test('os botões: o clipe abre o seletor; o Colar imagem cola; sem o pasteImage fica apagado e diz o motivo', async () => {
  const on = setup();
  const bar = attachButtons(t, on.data, {}, {});
  const cx = fakeCx();
  assert.deepEqual(texts(bar), [byLanguage.pt.label, byLanguage.pt.paste]);
  byId(bar, `${on.data.id}-clip`).on.on_click({}, cx);
  await cx.settle();
  assert.deepEqual(on.att.items.map((a) => a.path), ['C:\\docs\\relatório.pdf']);
  assert.equal(byId(bar, `${on.data.id}-paste`).props.opacity, 1);
  byId(bar, `${on.data.id}-paste`).on.on_click({}, cx);
  await cx.settle();
  assert.equal(on.att.items.length, 2);

  const off = setup({ paste: false });
  const bar2 = attachButtons(t, off.data, {}, {});
  const paste = byId(bar2, `${off.data.id}-paste`);
  assert.equal(paste.props.opacity, 0.5);
  assert.equal(paste.props.tooltip, byLanguage.pt.pasteOff);
  paste.on.on_click({}, cx);
  assert.equal(off.att.error, byLanguage.pt.pasteOff);
  // compacto (o notch): só os ícones
  assert.deepEqual(texts(attachButtons(t, on.data, {}, { compact: true })), []);
  // enviando: os dois apagados e sem efeito
  const busy = attachButtons(t, { ...off.data, disabled: true }, {}, {});
  byId(busy, `${off.data.id}-clip`).on.on_click({}, cx);
  assert.equal(off.att.items.length, 0);
});

test('bindAttach: o `change` entrega o texto sem caminhos e o Ctrl+V sem texto cola a imagem', async () => {
  const { att, holder } = setup({ value: '' });
  const handlers = {};
  const input = { value: () => 'oi', on: (name, fn) => { handlers[name] = fn; return true; } };
  bindAttach(att, input);
  const cx = fakeCx();
  att.addPaths(['/a.txt']);
  handlers.change({}, cx);
  assert.equal(holder.text, 'oi /a.txt');
  handlers.paste_other({}, cx);
  await cx.settle();
  assert.equal(att.items.length, 2);
});

test('attachDrop: soltar arquivos na caixa anexa os caminhos', () => {
  const { att, holder } = setup();
  const box = attachDrop({ on_drop(fn) { this.fn = fn; return this; } }, att);
  const cx = fakeCx();
  box.fn({ paths: ['/d/a.txt'] }, cx);
  assert.equal(holder.text, '/d/a.txt');
});

test('attachOf devolve o mesmo controlador da mesma caixa e um novo para outra', () => {
  const holder = {};
  const mk = (name) => attachOf(holder, name, { get: () => '', set: () => {}, host: { pickFiles: async () => [], pasteImage: null } });
  assert.equal(mk('a'), mk('a'));
  assert.notEqual(mk('a'), mk('b'));
});

test('createAttachHost: sem o pasteImage no módulo `terminus` fica desligado, com o motivo; com um dado, grava na pasta dos anexos', async () => {
  const off = createAttachHost();
  assert.equal(off.pasteImage, null);
  assert.equal(off.pasteOff, byLanguage.pt.pasteOff);
  assert.equal(off.dir, 'C:\\Users\\ana\\.config\\herdr-app\\terminus\\attachments');
  assert.equal(off.thumb(`${off.dir}\\a.png`), 'terminus/attachments/a.png');
  const seen = [];
  const on = createAttachHost({ pasteImage: async (dir) => { seen.push(dir); return null; } });
  assert.equal(on.pasteOff, null);
  assert.equal(await on.pasteImage(), null);
  assert.deepEqual(seen, [off.dir]);
  // o seletor pede vários arquivos
  await off.pickFiles();
  assert.deepEqual(globalThis.__picked.at(-1), { prompt: byLanguage.pt.pickPrompt, multiple: true });
});

// ── ligados ao cartão de resposta (view/card.js) ─────────────────────────────────────────────────────
const replySession = (extra = {}) => ({
  id: 'sx',
  name: 'x',
  state: 'idle',
  where: { terminal: 't-x' },
  pending: { kind: 'reply', key: 'k1', question: 'Sigo?', options: [], questions: [{ question: 'Sigo?', options: [] }], intro: '', outro: '', yesNo: false, ...extra },
});

test('o cartão de resposta tem os anexos: clipe, Colar imagem, fileira fechada e, anexando, o texto vai com os caminhos', async () => {
  const sess = replySession();
  const snap = { sessions: [sess] };
  const sent = [];
  const actions = { answer: async (id, answer) => { sent.push([id, answer]); return { ok: true }; } };
  let el = pendingCard(t, sess, snap, actions);
  assert.ok(byId(el, 'att-sx-reply-clip'));
  assert.ok(byId(el, 'att-sx-reply-paste'));
  assert.equal(byId(el, 'att-sx-reply-strip').props.h, 0);
  // apontar o mouse no cartão faz nascer a caixa de texto; digitar e anexar
  const cx = fakeCx();
  node(el).on.on_hover(true, cx);
  const input = globalThis.__inputs.at(-1);
  input.v = 'veja isso';
  input.handlers.change({}, cx);
  byId(el, 'att-sx-reply-clip').on.on_click({}, cx);
  await cx.settle();
  el = pendingCard(t, sess, snap, actions);
  assert.ok(byId(el, 'att-sx-reply-strip').props.h > 0, 'a fileira abriu');
  assert.ok(texts(el).includes('a.txt'));
  // enviar: o texto com o caminho no fim, como o Electron monta
  byId(el, 'c-sx-reply-go').on.on_click({}, cx);
  await cx.settle();
  assert.deepEqual(sent, [['sx', { key: 'k1', text: 'veja isso C:\\x\\a.txt' }]]);
});

test('o cartão de uma pergunta nova recomeça sem anexos', async () => {
  const sess = replySession();
  const snap = { sessions: [sess] };
  const actions = { answer: async () => ({ ok: true }) };
  let el = pendingCard(t, sess, snap, actions);
  const cx = fakeCx();
  node(el).on.on_hover(true, cx);
  const input = globalThis.__inputs.at(-1);
  input.v = 'a';
  input.handlers.change({}, cx);
  byId(el, 'att-sx-reply-clip').on.on_click({}, cx);
  await cx.settle();
  const next = replySession({ key: 'k2' });
  el = pendingCard(t, next, { sessions: [next] }, actions);
  assert.equal(byId(el, 'att-sx-reply-strip').props.h, 0);
});
