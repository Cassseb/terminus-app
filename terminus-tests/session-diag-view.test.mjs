// Terminus: o que o S2 põe na linha da sessão (view/sessions.js, a mesma do painel e da notch) — o diagnóstico do
// Maestro (o `sess-diag` do Electron) como um sinal discreto na linha de baixo, e o "pode ter travado" que o motor agora
// calcula (`s.stuck`). Com o `gpui-kit` de mentira ESTRITO (recusa `.child(null)` e booleano, como o de verdade).
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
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
      const take = (c) => {
        if (c === null || c === undefined || typeof c === 'boolean') throw new TypeError('child(value) expects an element, a string, or an entity (got ' + c + ')');
        node.kids.push(c);
      };
      if (prop === 'child') return (c) => { take(c); return proxy; };
      if (prop === 'children') return (cs) => { for (const c of cs) take(c); return proxy; };
      if (prop === 'when') return (cond, fn) => (cond ? fn(proxy) : proxy);
      if (prop === 'transition' || prop === 'spring' || prop === 'loop') return (p, o) => { node.motion.push([prop, p, o]); return proxy; };
      if (prop.startsWith('on_')) return (...a) => { node.on[prop] = a[a.length - 1]; return proxy; };
      return (...a) => { node.props[prop] = a.length <= 1 ? a[0] : a; return proxy; };
    },
  });
  return proxy;
}
const chain = () => new Proxy({}, { get: (_t, p) => (p === 'then' ? undefined : p === 'build' ? () => ({}) : () => chain()) });
export const div = () => el('div');
export const h_flex = () => el('h_flex');
export const v_flex = () => el('v_flex');
export const svg = (p) => el('svg:' + p);
export const image = (p) => el('image:' + p);
export const PathBuilder = { fill: () => chain(), stroke: () => chain() };
export class View {}
export const InputState = { new: () => ({ value: () => '', release() {}, on() {}, focus() {} }) };
export const Input = { new: () => el('input') };
export const TextView = { markdown: (_id, text) => el('md').child(String(text)) };
`;
const HERDR = `
export const settings = () => ({ zoom: 1 });
export const theme = () => ({});
export const appHome = () => '/casa/.config/herdr-app';
export const pickFiles = () => Promise.resolve(null);
export const pickFolder = () => Promise.resolve(null);
export const terminals = () => [];
export const run = () => null;
export const shared = () => undefined;
export const setShared = () => null;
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

const { sessionRow, stateOf } = await import('../defaults/mods/terminus/view/sessions.js');
const { notchSessions } = await import('../defaults/mods/terminus/view/notch-sessions.js');
const { palette } = await import('../defaults/mods/terminus/view/parts.js');
const { T: S } = await import('../defaults/mods/terminus/texts/maestro-screen.js');
const { T } = await import('../defaults/mods/terminus/texts.js');

const t = new Proxy({}, { get: (_o, k) => (k === 'background' ? '#1e1e1e' : typeof k === 'string' ? '#808080' : undefined) });
const node = (el) => el?.__node ?? (el && Array.isArray(el.kids) ? el : null);
function texts(el, out = []) {
  if (typeof el === 'string') out.push(el);
  else if (node(el)) for (const k of node(el).kids) texts(k, out);
  return out;
}
function find(el, pred) {
  const n = node(el);
  if (!n) return null;
  if (pred(n)) return n;
  for (const k of n.kids) {
    const hit = find(k, pred);
    if (hit) return hit;
  }
  return null;
}
const byId = (el, id) => find(el, (n) => n.props.id === id);

const NOW = new Date(2026, 11, 9, 15, 0, 0).getTime();
const session = (id, extra = {}) => ({
  id, name: id, state: 'busy', since: NOW - 30 * 60_000, dirName: id, cwd: `/w/${id}`,
  model: { label: 'Haiku 5.5', family: 'haiku' }, effort: null, mode: 'auto', ctx: { pct: 42 }, cost: { usd: 0.4 }, ...extra,
});
const DIAG = { text: 'A API ficou sobrecarregada.\nEspere um minuto e mande "continue".', at: new Date(2026, 11, 9, 14, 52, 0).getTime() };

test('a linha com o diagnóstico do Maestro: um sinal na linha de baixo, depois do estado, com o começo do texto e o resto no tooltip', () => {
  const c = palette(t);
  const row = sessionRow(t, session('site', { diagnosis: DIAG }), NOW, { c, fade: false });
  const chip = byId(row, 'session-site-diag');
  assert.ok(chip, 'o sinal está na linha');
  assert.equal(chip.props.border_color, c.teal, 'a borda verde-água do sess-diag');
  assert.equal(chip.props.border_l, 2);
  assert.equal(chip.props.h, 15, 'da altura da linha de baixo: a linha não cresce');
  assert.equal(chip.props.min_w, 24, 'cede espaço, mas o ✻ fica');
  assert.ok(texts(chip).includes('✻'));
  assert.ok(texts(chip).includes('A API ficou sobrecarregada. Espere um minuto e mande "continue".'), 'numa linha só');
  assert.equal(chip.props.tooltip, S.diagTip('14:52', DIAG.text));
  // a linha continua com duas linhas: o sinal vai dentro da de baixo, logo depois do estado
  const meta = find(row, (n) => n.props.h === 17);
  assert.ok(meta, 'a linha de baixo');
  assert.equal(node(meta.kids[1])?.props.id, 'session-site-diag');
});

test('sem diagnóstico, nada (nem um espaço vazio); a notch usa a mesma linha', () => {
  const c = palette(t);
  const row = sessionRow(t, session('api'), NOW, { c, fade: false });
  assert.equal(byId(row, 'session-api-diag'), null);
  const snap = { sessions: [session('site', { diagnosis: DIAG }), session('api')], counts: { busy: 2 }, limits: { windows: [] } };
  const notch = notchSessions(t, c, snap, NOW, { wide: false });
  assert.ok(byId(notch, 'nsess-site-diag'), 'na notch também');
  assert.equal(byId(notch, 'nsess-api-diag'), null);
});

test('o "pode ter travado" que o motor calcula aparece no estado da linha', () => {
  const st = stateOf(session('site', { stuck: { since: NOW - 40 * 60_000 } }), NOW);
  assert.equal(st.tone, 'stuck');
  assert.equal(st.text, T.stuck('40 min'));
  const row = sessionRow(t, session('site', { stuck: { since: NOW - 40 * 60_000 } }), NOW, { c: palette(t), fade: false });
  assert.ok(texts(row).some((x) => x.startsWith(T.stuck('40 min'))));
});
