// Terminus: o painel compacto (o dono, 09/12: "esse terminus na lateral fica confuso"). As vistas que o painel da
// janela e o do notch dividem (view/sessions.js, view/limits.js, view/parts.js, view/notch-sessions.js), desenhadas
// no Node com o `gpui-kit` de mentira — que, como o de verdade, RECUSA `.child(null)` (o prelúdio lança "child(value)
// expects an element…") e escreve "false" para um booleano: nenhuma peça que pode faltar pode chegar assim.
// O que se confere: a sessão em duas linhas, o nome como a tela dá (o apelido, o título sem o "(Branch)", a pasta no
// lugar do título que é uma resposta), quem pede você primeiro, o que pede você num bloco no alto (o cartão fora da
// lista), os limites no desenho do Electron (o medidor só com largura; a faixa anda em px, nativa) e o ponto de estado
// (o anel girando, o âmbar respirando).
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const N = await import('../defaults/mods/terminus/view/notch-calc.js');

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
export const appHome = () => 'C:\\\\Users\\\\ana\\\\.config\\\\herdr-app';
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

const { sessionsView, attentionView, sessionRow, stateOf } = await import('../defaults/mods/terminus/view/sessions.js');
const { limitsView, machineView } = await import('../defaults/mods/terminus/view/limits.js');
const { notchSessions } = await import('../defaults/mods/terminus/view/notch-sessions.js');
const { palette, paletteFor } = await import('../defaults/mods/terminus/view/parts.js');

// o tema do app: um escuro qualquer (a paleta do Electron escolhe o escuro pelo fundo)
const t = new Proxy({}, { get: (_o, k) => (k === 'background' ? '#1e1e1e' : typeof k === 'string' ? '#808080' : undefined) });
const node = (el) => el?.__node ?? null;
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
function ids(el, re, out = []) {
  const n = node(el);
  if (!n) return out;
  if (typeof n.props.id === 'string' && re.test(n.props.id)) out.push(n.props.id);
  for (const k of n.kids) ids(k, re, out);
  return out;
}

const NOW = 1_796_900_000_000;
const session = (id, extra = {}) => ({
  id,
  name: id,
  state: 'idle',
  since: NOW - 5 * 60_000,
  dirName: id,
  cwd: `C:/w/${id}`,
  model: { label: 'Opus 5.5', family: 'opus' },
  effort: 'high',
  mode: 'auto',
  ctx: { pct: 42, usedTokens: 84000, size: 200000 },
  cost: { usd: 1.25, linesAdded: 10, linesRemoved: 2 },
  git: { branch: 'main', dirty: false, ahead: 0, behind: 0 },
  share: { five_hour: 3.2, seven_day: 0.3 },
  ...extra,
});
const question = (key) => ({ kind: 'reply', key, question: 'Verde ou azul?', text: 'Qual cor?', where: { canAnswer: true } });

function world() {
  const sessions = [
    session('parada'),
    session('trabalha', { state: 'busy', name: 'como está a CI do app? (Branch)', dirName: 'app' }),
    session('pede', { state: 'idle', name: 'a) Sim (recomendado) (Branch)', dirName: 'terminus-herdr', pending: question('kp') }),
    session('apelidada', { name: 'Orion — agenda', baseName: 'orion02', dirName: 'orion' }),
  ];
  const five = { id: 'five_hour', label: '5h', used: 40, resetsAt: NOW + 2 * 3600e3, rolled: false, recent: { rate: 8 / 3600e3, spanMs: 3600e3 } };
  const week = { id: 'seven_day', label: '7d', used: 61, resetsAt: NOW + 3 * 86_400e3, rolled: false };
  return {
    sessions,
    counts: { waiting: 1, busy: 1, idle: 2 },
    account: 'Ana',
    limits: { windows: [five, week], observedAt: NOW - 5000, source: 'statusline', stale: false, note: null, others: [] },
    agentAccounts: [],
  };
}

test('o nome da tela: o apelido; o título sem o "(Branch)"; a pasta quando o título é a resposta de um cartão', () => {
  const T = (name, extra = {}) => N.sessionTitle({ name, dirName: 'pasta', ...extra });
  assert.deepEqual(T('a) Sim (recomendado) (Branch)'), { title: 'pasta', full: 'a) Sim (recomendado) (Branch)', nick: false, fromDir: true });
  assert.equal(T('como está a CI do app? (Branch)').title, 'como está a CI do app?');
  assert.equal(T('Não sei, diga você (Branch 2)').title, 'Não sei, diga você');
  assert.equal(T('1) Sim · 2) a) Verde').title, 'pasta', 'a resposta numerada do Terminus');
  assert.equal(T('b) Não').title, 'pasta');
  assert.equal(T('conciliacao-nibo-open-finance').title, 'conciliacao-nibo-open-finance');
  assert.equal(T('pasta').fromDir, true, 'sem título, o nome já é a pasta: a linha não a repete');
  const nick = T('Meu app', { baseName: 'a) Sim (Branch)' });
  assert.equal(nick.title, 'Meu app', 'o apelido vale como está');
  assert.equal(nick.nick, true);
  assert.equal(T('').title, 'pasta');
});

test('a ordem: quem pede você, quem trabalha, as paradas; entre iguais, a do retrato', () => {
  const list = [session('a'), session('b', { state: 'busy' }), session('c', { pending: question('k') }), session('d'), session('e', { state: 'waiting' })];
  assert.deepEqual(N.orderSessions(list).map((s) => s.id), ['c', 'e', 'b', 'a', 'd']);
});

test('as sessões: uma linha de duas linhas por sessão, na ordem; o nome da tela; nada de cartão no meio da lista', () => {
  const snap = world();
  const el = sessionsView(t, snap, NOW, { request: async () => ({ ok: true }), openManager() {} });
  assert.deepEqual(ids(el, /^session-[^-]+$/), ['session-pede', 'session-trabalha', 'session-parada', 'session-apelidada']);
  for (const id of ['session-pede', 'session-trabalha', 'session-parada', 'session-apelidada']) {
    const row = byId(el, id);
    const main = node(row.kids[1]);
    assert.equal(main.kids.length, 2, `${id}: duas linhas`);
  }
  const words = texts(el).join(' | ');
  assert.ok(!/\(Branch\)/.test(words), 'o "(Branch)" não aparece');
  assert.ok(words.includes('terminus-herdr'), 'a pergunta-título vira a pasta');
  assert.ok(words.includes('como está a CI do app?'));
  assert.ok(words.includes('Orion — agenda'), 'o apelido');
  assert.match(byId(el, 'session-pede').props.tooltip, /a\) Sim \(recomendado\) \(Branch\)/, 'o título inteiro fica na dica');
  // a pasta não se repete quando o nome já é ela; o branch fica
  const pede = { __node: byId(el, 'session-pede') };
  assert.equal(texts(pede).filter((x) => x === 'terminus-herdr').length, 1);
  assert.ok(texts(pede).includes('main'));
  assert.equal(byId(el, 'card-pede'), null, 'o cartão fica no bloco de cima');
  // o ⋯ e o modelo (que abre a aba Modelo) seguem na linha do painel
  assert.ok(byId(el, 'session-pede-tools'));
  assert.ok(byId(el, 'session-pede-model'));
  // sem largura (a coluna do painel): sem a fatia do limite
  assert.equal(byId(el, 'session-pede-share-five'), null);
});

test('o ponto de estado do Electron: o anel girando (nativo) trabalhando, o âmbar respirando esperando você', () => {
  const c = palette(t);
  const busy = sessionRow(t, session('b', { state: 'busy' }), NOW, { c, fade: false });
  const spin = find(busy, (n) => n.kind === 'svg:mods/workspace-chrome/spinner.svg');
  assert.ok(spin, 'o anel do app');
  assert.equal(spin.props.spin, 960);
  const waiting = sessionRow(t, session('w', { state: 'waiting' }), NOW, { c, fade: false });
  assert.ok(find(waiting, (n) => n.motion.some(([k, p]) => k === 'loop' && p === 'opacity') && n.props.bg === c.amber), 'o âmbar respirando');
  assert.equal(stateOf(session('x', { pending: { kind: 'reply', key: 'k', error: { text: 'x' } } }), NOW).tone, 'error');
});

test('o que pede você: no alto, a pergunta com quem, o quê e onde, e o cartão de responder; nada pedindo, nada', () => {
  const snap = world();
  const el = attentionView(t, snap, NOW, { answer: async () => ({ ok: true }), go() {} });
  assert.ok(el);
  assert.ok(byId(el, 'attn-pede'));
  assert.ok(byId(el, 'card-pede'), 'o cartão');
  const words = texts(el);
  assert.ok(words.includes('terminus-herdr'), 'o nome da tela no cabeçalho');
  assert.ok(words.includes('pergunta') || words.includes('asks'));
  assert.ok(byId(el, 'attn-pede-go'), 'ir ao terminal');
  assert.equal(attentionView(t, { ...snap, sessions: snap.sessions.filter((s) => !s.pending) }, NOW, {}), null);
});

test('os limites: o cartão do Electron; o medidor só com largura; a faixa anda em px depois de medida', () => {
  const snap = world();
  const full = limitsView(t, snap, NOW);
  const compact = limitsView(t, snap, NOW, { compact: true });
  const fits = (el) => texts(el).some((x) => /cabe até|fits up to|precisa cair|needs to drop/.test(x));
  assert.ok(fits(full), 'com largura, o medidor do ritmo');
  assert.ok(!fits(compact), 'na coluna estreita, sem o medidor (a coluna da lateral do Electron)');
  assert.ok(texts(full).includes('Ana'), 'a conta no título');
  assert.ok(texts(full).some((x) => /^(em|in) 2h 00min · /.test(x)), 'quando reinicia, à direita');
  const track = byId(full, 'limit-claude-five_hour-track');
  assert.ok(track);
  assert.equal(byId(full, 'limit-claude-five_hour-fill'), null, 'antes de medir, em %');
  let notified = 0;
  track.on.on_size_change({ width: 300, height: 5 }, { notify: () => notified++ });
  assert.equal(notified, 1);
  const again = limitsView(t, snap, NOW);
  const fill = byId(again, 'limit-claude-five_hour-fill');
  assert.equal(fill.props.w, 120);
  assert.ok(fill.motion.some(([k, p, o]) => k === 'transition' && p === 'width' && o.duration === 900));
  // a máquina tem o bloco dela: vazio enquanto o S1 não chega
  assert.equal(machineView(t, snap, NOW), null);
  // sem leitura: o aviso, sem quebrar
  assert.ok(texts(limitsView(t, { ...snap, limits: { windows: [], others: [], note: null } }, NOW)).length > 0);
});

test('o notch usa a mesma linha: o grupo num chip, o "Responder", a fatia do limite com largura', () => {
  const snap = world();
  snap.sessions[2].group = { name: 'Equipe', color: 'blue', leader: true };
  const c = paletteFor(t);
  const answered = [];
  const el = notchSessions(t, c, snap, NOW, { onGo() {}, onAnswer: (s) => answered.push(s.id), wide: true });
  assert.deepEqual(ids(el, /^nsess-[^-]+$/), ['nsess-pede', 'nsess-trabalha', 'nsess-parada', 'nsess-apelidada']);
  assert.ok(byId(el, 'nsess-pede-group'), 'o grupo num chip');
  assert.ok(texts(el).includes('Equipe ♛'), 'com a coroa da líder');
  byId(el, 'nsess-pede-answer').on.on_click(null, { stop_propagation() {} });
  assert.deepEqual(answered, ['pede']);
  assert.ok(byId(el, 'nsess-pede-share-five'), 'a fatia de 5 h, com largura');
  assert.ok(texts(el).includes('~3%'));
  assert.equal(byId(el, 'nsess-pede-tools'), null, 'o ⋯ é do painel');
});

test('nenhuma peça vazia chega ao .child: sessões sem modelo, sem git, sem custo, de outro agente, sem nada', () => {
  const bare = { id: 'nada', name: '', state: 'busy' };
  const odd = { id: 'odd', name: 'x', state: 'waiting', dirName: '', git: { branch: '' }, cache: { warm: true, expiresAt: NOW - 1 }, shells: 2, otherAccount: { name: null }, queue: [], stuck: { since: NOW - 30 * 60e3 } };
  const snap = { sessions: [bare, odd], counts: {}, limits: { windows: [{ id: 'weekly_scoped', label: '7d Fable', used: 100, resetsAt: NOW + 3600e3, rolled: false }, { id: 'five_hour', label: '5h', used: 0, resetsAt: null, rolled: true }], others: [{ name: null, sessionIds: ['odd'], windows: [] }] } };
  assert.doesNotThrow(() => sessionsView(t, snap, NOW, {}));
  assert.doesNotThrow(() => attentionView(t, snap, NOW, {}));
  assert.doesNotThrow(() => limitsView(t, snap, NOW));
  assert.doesNotThrow(() => limitsView(t, snap, NOW, { compact: true }));
  assert.doesNotThrow(() => notchSessions(t, paletteFor(t), snap, NOW, { wide: true }));
  assert.doesNotThrow(() => sessionsView(t, { sessions: [], counts: {} }, NOW, {}));
});
