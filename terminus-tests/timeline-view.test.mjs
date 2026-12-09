// Terminus: a "Conversa do grupo" (pacote G3) no Node — view/timeline-calc.js (as linhas, o recorte, o aviso e o
// movimento) e view/timeline.js desenhada com o `gpui-kit`, o `gpui-base` e o `herdr` de mentira (um gancho de carga
// troca os módulos do app por estes: cada elemento guarda os filhos, o id, a altura, a opacidade, as transições e os
// ganchos). Confere os textos do Electron, as cores pelo estado, "ver as 40 últimas" (com a rolagem até a mais nova)
// e que nada pula: a mensagem nova nasce com altura 0 e vai à altura medida (dividida pelo zoom), a que sai do
// recorte vai a 0, sempre por transição nativa. A foto no app é do G8.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const GPUI = `
function el(kind) {
  const node = { kind, kids: [], props: {}, on: {}, motion: [] };
  const proxy = new Proxy(node, {
    get(_t, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop === '__node') return node;
      if (prop === 'child') return (c) => { if (c !== null && c !== undefined && c !== false) node.kids.push(c); return proxy; };
      if (prop === 'children') return (cs) => { for (const c of cs || []) if (c !== null && c !== undefined && c !== false) node.kids.push(c); return proxy; };
      if (prop === 'when') return (cond, fn) => (cond ? fn(proxy) : proxy);
      if (['id', 'tooltip', 'h', 'opacity', 'max_h', 'text_color', 'bg', 'track_scroll'].includes(prop)) return (v) => { node.props[prop] = v; return proxy; };
      if (prop === 'transition') return (p, policy) => { node.motion.push([p, policy]); return proxy; };
      if (prop === 'overflow_y_scrollbar') return () => { node.props.scroll = true; return proxy; };
      if (prop.startsWith('on_')) return (...a) => { node.on[prop] = a[a.length - 1]; return proxy; };
      return () => proxy;
    },
  });
  return proxy;
}
export const div = () => el('div');
export const h_flex = () => el('h_flex');
export const v_flex = () => el('v_flex');
export const ScrollHandle = { new: () => { const h = { asked: [], scroll_to_item(i) { h.asked.push(i); } }; (globalThis.__handles ??= []).push(h); return h; } };
`;
const HERDR = `export const settings = () => ({ zoom: globalThis.__zoom ?? 1 });`;
const MODS = { 'gpui-kit': GPUI, 'gpui-base': GPUI, herdr: HERDR };
const HOOKS = `
const mods = ${JSON.stringify(MODS)};
export async function resolve(specifier, context, next) {
  if (Object.prototype.hasOwnProperty.call(mods, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(mods[specifier]), shortCircuit: true };
  return next(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`);

const { timelineView } = await import('../defaults/mods/terminus/view/timeline.js');
const calc = await import('../defaults/mods/terminus/view/timeline-calc.js');
const { byLanguage, T } = await import('../defaults/mods/terminus/texts/relay.js');

const t = { foreground: '#e0e0e0', muted: '#7d7d94', accent: '#ba98ff', ansi1: '#f05656', ansi2: '#54d680', background: '#101018' };
const NOW = 1_765_000_000_000;
const node = (el) => el?.__node ?? null;
function texts(el, out = []) {
  if (typeof el === 'string') out.push(el);
  else if (node(el)) for (const k of node(el).kids) texts(k, out);
  return out;
}
function byId(el, id) {
  const n = node(el);
  if (!n) return null;
  if (n.props.id === id) return n;
  for (const k of n.kids) {
    const hit = byId(k, id);
    if (hit) return hit;
  }
  return null;
}
const msg = (i, extra = {}) => ({ id: `m${i}`, at: NOW - 60_000 * (10 - i), from: 'lider', to: 'front', fromAgent: 'claude', toAgent: 'claude', text: `mensagem ${i}`, status: 'delivered', error: null, ...extra });
const draw = (groupId, messages, extra = {}) => timelineView(t, { now: NOW, groupId, messages, snap: extra.snap ?? null }, {}, { groupId, compact: true });
/** O `on_size_change` de cada linha medida (o layout do GPUI): devolve quantas pediram desenho novo. */
function layout(el, heights) {
  let notified = 0;
  const cx = { notify: () => (notified += 1) };
  const walk = (e) => {
    const n = node(e);
    if (!n) return;
    const m = /^tl-(.+)-m$/.exec(n.props.id ?? '');
    if (m && n.on.on_size_change) n.on.on_size_change({ width: 300, height: heights(m[1]) }, cx);
    n.kids.forEach(walk);
  };
  walk(el);
  return notified;
}
const wrapper = (el, groupId, id) => byId(el, `tl-${groupId}:${id}-w`);

// ── A conta ───────────────────────────────────────────────────────────────────────────────────────────────

test('a linha: "@de", "→ @para", ⇄ o grupo ligado, a hora, o estado do Electron e a cor dele', () => {
  const r = calc.rowModel(msg(1, { cross: 'Loja', status: 'failed', error: 'não achei a aba' }), NOW);
  assert.equal(r.from, '@lider');
  assert.equal(r.to, '→ @front');
  assert.equal(r.cross, '⇄ Loja');
  assert.equal(r.when, '· há 9 min');
  assert.equal(r.status, 'não entregue');
  assert.equal(r.tone, 'warn');
  assert.equal(r.error, 'não achei a aba');
  assert.deepEqual(['queued', 'delivered', 'failed', 'expired'].map(calc.toneOf), ['muted', 'ok', 'warn', 'warn']);
  assert.deepEqual(byLanguage.pt.status, { queued: 'na fila', delivered: 'entregue', failed: 'não entregue', expired: 'expirou' });
  assert.deepEqual(Object.keys(byLanguage.en.status), Object.keys(byLanguage.pt.status));
  assert.equal(calc.rowModel(msg(2), NOW).cross, null);
});

test('as mensagens: as que a tela de Grupos passa, senão as do retrato; as últimas 6 ou 40', () => {
  const snap = { relay: { byGroup: { g1: [msg(1)] } } };
  assert.deepEqual(calc.messagesOf({ snap }, 'g1').map((m) => m.id), ['m1']);
  assert.deepEqual(calc.messagesOf({ snap, messages: [] }, 'g1'), []);
  assert.deepEqual(calc.messagesOf({ snap }, 'g2'), []);
  const many = Array.from({ length: 50 }, (_, i) => msg(i));
  assert.equal(calc.talkSlice(many, false).length, calc.TALK_LAST);
  assert.equal(calc.talkSlice(many, false)[0].id, 'm44');
  assert.equal(calc.talkSlice(many, true).length, calc.TALK_ALL);
});

test('o aviso do correio: ocupado, não li, não abriu; nada quando está tudo bem', () => {
  assert.equal(calc.noteText(null), null);
  assert.equal(calc.noteText({ kind: 'busy' }), T.channelBusy);
  assert.match(calc.noteText({ kind: 'read', text: 'passa de 16 MB' }), /passa de 16 MB/);
  assert.match(calc.noteText({ kind: 'channel', text: 'sem relay' }), /sem relay/);
});

test('o movimento: o primeiro desenho fica parado; a nova entra; a que sai do recorte encolhe e some', () => {
  const mo = calc.createMotion({ leaveMs: 400 });
  const shown = [msg(1), msg(2)];
  mo.nextPass();
  assert.deepEqual(mo.rows('g', shown, 0).map((r) => r.phase), ['stay', 'stay']);
  shown.forEach((m) => mo.measured(mo.keyOf('g', m.id), 40));
  mo.nextPass();
  const next = [msg(2), msg(3)];
  const rows = mo.rows('g', next, 100);
  assert.deepEqual(rows.map((r) => `${r.m.id}:${r.phase}`), ['m1:leave', 'm2:stay', 'm3:enter']);
  // a nova continua em 0 até a medida chegar; medida, pede desenho e fica
  mo.nextPass();
  assert.equal(mo.rows('g', next, 200).find((r) => r.m.id === 'm3').phase, 'enter');
  assert.equal(mo.measured(mo.keyOf('g', 'm3'), 52), true);
  mo.nextPass();
  const after = mo.rows('g', next, 600);
  assert.deepEqual(after.map((r) => `${r.m.id}:${r.phase}`), ['m2:stay', 'm3:stay'], 'a que saiu some depois de 400 ms');
  assert.equal(mo.height(mo.keyOf('g', 'm3')), 52);
  // a mesma medida não pede desenho; outra pede (a transição anda até ela)
  assert.equal(mo.measured(mo.keyOf('g', 'm3'), 52.2), false);
  assert.equal(mo.measured(mo.keyOf('g', 'm3'), 70), true);
  // depois do reset, o próximo desenho é como o primeiro
  mo.reset('g');
  mo.nextPass();
  assert.deepEqual(mo.rows('g', [msg(9)], 700).map((r) => r.phase), ['stay']);
});

// ── O desenho ─────────────────────────────────────────────────────────────────────────────────────────────

test('sem grupo, nada; sem mensagens, a frase do Electron', () => {
  assert.equal(timelineView(t, { now: NOW }, {}, {}), null);
  assert.deepEqual(texts(draw('vazio', [])).filter(Boolean), [byLanguage.pt.empty]);
});

test('a conversa: os textos, o estado na cor certa com o erro no cursor, ⇄ em violeta, o texto até 6 linhas', () => {
  const list = [msg(1), msg(2, { status: 'queued' }), msg(3, { status: 'expired', error: 'a sessão não ficou livre em 2 h', cross: 'Loja' })];
  const el = draw('g-texto', list);
  const words = texts(el);
  for (const w of ['@lider', '→ @front', '⇄ Loja', 'entregue', 'na fila', 'expirou', 'mensagem 3', '· há 7 min']) assert.ok(words.includes(w), `${w} em ${words.join(' | ')}`);
  assert.equal(byId(el, 'gd-talk-st-m1').props.text_color, t.ansi2);
  assert.equal(byId(el, 'gd-talk-st-m2').props.text_color, t.muted);
  const bad = byId(el, 'gd-talk-st-m3');
  assert.equal(bad.props.text_color, t.ansi1);
  assert.equal(bad.props.tooltip, 'a sessão não ficou livre em 2 h');
  assert.equal(byId(el, 'gd-talk-cross-m3').props.tooltip, 'pelo grupo ligado');
  assert.equal(byId(el, 'gd-talk-cross-m3').props.text_color, t.accent);
  // o fundo é a cor do texto a 3% (o rgba(var(--ink), 0.03))
  assert.equal(byId(el, 'gd-talk-m1').props.bg, '#e0e0e008');
  // com até 6, o "ver as…" fica no lugar com altura 0 (aparece deslizando quando chega a 7ª)
  assert.equal(byId(el, 'tl-more-wrap-g-texto').props.h, 0);
  assert.equal(byId(el, 'tl-more-wrap-g-texto').props.opacity, 0);
});

test('nada pula: a mensagem nova nasce em 0 e vai à altura medida (dividida pelo zoom), com transição nativa', () => {
  const g = 'g-anda';
  const list = [msg(1), msg(2)];
  let el = draw(g, list);
  // primeiro desenho: sem altura imposta; as medidas chegam e pedem um desenho com elas
  assert.equal(wrapper(el, g, 'm1').props.h, undefined);
  assert.equal(layout(el, () => 50), 2);
  el = draw(g, list);
  assert.equal(wrapper(el, g, 'm1').props.h, 50);
  assert.deepEqual(wrapper(el, g, 'm1').motion.map(([p]) => p), ['height', 'opacity']);
  // chega uma
  globalThis.__zoom = 1.25;
  const more = [...list, msg(3)];
  el = draw(g, more);
  const w3 = wrapper(el, g, 'm3');
  assert.equal(w3.props.h, 0);
  assert.equal(w3.props.opacity, 0);
  assert.equal(layout(el, (key) => (key.endsWith('m3') ? 75 : 50 * 1.25)), 1, 'só a nova pede desenho');
  el = draw(g, more);
  assert.equal(wrapper(el, g, 'm3').props.h, 60, '75 px da janela no zoom 1,25 = 60');
  assert.equal(wrapper(el, g, 'm3').props.opacity, 1);
  assert.equal(wrapper(el, g, 'm1').props.h, 50);
  globalThis.__zoom = 1;
});

test('a que sai do recorte das 6 encolhe até 0 no lugar dela antes de sumir', () => {
  const g = 'g-sai';
  const list = Array.from({ length: 6 }, (_, i) => msg(i));
  let el = draw(g, list);
  layout(el, () => 40);
  el = draw(g, list);
  const seven = [...list, msg(6)];
  el = draw(g, seven);
  const gone = wrapper(el, g, 'm0');
  assert.ok(gone, 'a mais antiga ainda está desenhada');
  assert.equal(gone.props.h, 0);
  assert.equal(gone.props.opacity, 0);
  assert.equal(wrapper(el, g, 'm6').props.h, 0, 'e a nova cresce');
  assert.ok(texts(el).includes(T.more(7)));
  assert.equal(byId(el, `tl-more-wrap-${g}`).props.h, 18, 'o "ver as 7 últimas" desliza para o lugar dele');
  assert.deepEqual(byId(el, `tl-more-wrap-${g}`).motion.map(([p]) => p), ['height', 'opacity']);
});

test('"ver as 40 últimas": o clique abre a área rolável (320) e rola até a mais nova; chegou mensagem, rola de novo', () => {
  const g = 'g-mais';
  const list = Array.from({ length: 12 }, (_, i) => msg(i));
  let el = draw(g, list);
  const link = byId(el, `tl-more-${g}`);
  assert.deepEqual(texts({ __node: link }), ['ver as 12 últimas']);
  let notified = 0;
  link.on.on_click({}, { notify: () => (notified += 1) });
  assert.equal(notified, 1);
  const handle = globalThis.__handles.at(-1);
  assert.deepEqual(handle.asked, [11]);
  el = draw(g, list);
  const area = byId(el, `tl-list-${g}`);
  assert.equal(area.props.max_h, 320);
  assert.equal(area.props.scroll, true);
  assert.equal(area.props.track_scroll, handle);
  assert.equal(wrapper(el, g, 'm0').props.h, undefined, 'abrir é um clique: troca de uma vez, sem animar as antigas');
  assert.ok(texts(el).includes('só as últimas'));
  el = draw(g, [...list, msg(12)]);
  assert.deepEqual(handle.asked, [11, 12]);
  // a nova, na área rolável, só aparece em opacidade (já na altura dela, para a rolagem acertar)
  assert.equal(wrapper(el, g, 'm12').props.h, undefined);
  assert.equal(wrapper(el, g, 'm12').props.opacity, 0);
});

test('o aviso do correio aparece embaixo, discreto, só quando há o que dizer', () => {
  const g = 'g-aviso';
  const el = draw(g, [msg(1)], { snap: { relay: { note: { kind: 'busy' } } } });
  assert.ok(texts(el).includes(T.channelBusy));
  assert.equal(byId(el, `tl-note-${g}`).props.text_color, t.muted);
  assert.equal(byId(el, `tl-note-${g}`).props.tooltip, T.channelBusy);
  assert.equal(byId(el, `tl-note-wrap-${g}`).props.h, 18);
  // sem aviso: o lugar dele fica com altura 0 (nada pula quando ele vem ou vai)
  const quiet = draw('g-sem-aviso', [msg(1)], { snap: { relay: { note: null } } });
  assert.equal(byId(quiet, 'tl-note-wrap-g-sem-aviso').props.h, 0);
  assert.ok(!texts(quiet).includes(T.channelBusy));
  const empty = draw('g-aviso-vazio', [], { snap: { relay: { note: { kind: 'read', text: 'ilegível' } } } });
  assert.deepEqual(texts(empty), [byLanguage.pt.empty, T.readError('ilegível')]);
});
