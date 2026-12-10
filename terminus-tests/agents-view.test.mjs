// Terminus: as telas do pacote S4 — a conta (view/agents-calc.js: a etiqueta de cada agente, os limites das contas do
// Codex e do Antigravity, os chips da linha, os limites da barra do notch) e o desenho no Node (view/agent-limits.js e
// a linha da sessão em view/sessions.js), com o `gpui-kit`, o `gpui-base` e o `herdr` de mentira: o que aparece, a
// barra que anda em px (transição nativa) depois de medida, e o cartão de uma sessão do Codex respondendo pela parte
// `agents` (o pedido 'agents.answer'), não pelo `answer` do Claude Code.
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
      if (['id', 'tooltip', 'h', 'w', 'opacity', 'left', 'text_color', 'bg'].includes(prop)) return (v) => { node.props[prop] = v; return proxy; };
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
export const svg = () => el('svg');
export const image = () => el('image');
export const InputState = { new: () => ({ value: () => '', release() {}, on() {} }) };
export const Input = { new: () => el('input') };
export const TextView = { markdown: (_id, text) => el('md').child(String(text)) };
// o traço da máquina (view/machine-ui.js, que o bloco da máquina importa)
const chain = () => new Proxy({}, { get: (_t, p) => (p === 'then' ? undefined : p === 'build' ? () => ({}) : () => chain()) });
export const PathBuilder = { fill: () => chain(), stroke: () => chain() };
globalThis.window = globalThis.window || {};
globalThis.window.paint_path = () => el('path');
`;
const HERDR = `
export const settings = () => ({ zoom: 1 });
export const theme = () => ({});
export const appHome = () => 'C:\\\\Users\\\\ana\\\\.config\\\\herdr-app';
export const pickFiles = () => Promise.resolve(null);
export const pickFolder = () => Promise.resolve(null);
export const terminals = () => [];
export const run = () => null;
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

const C = await import('../defaults/mods/terminus/view/agents-calc.js');
const { agentLimits, sessionLimitChips } = await import('../defaults/mods/terminus/view/agent-limits.js');
const { sessionsView, attentionView } = await import('../defaults/mods/terminus/view/sessions.js');
const { limitsView } = await import('../defaults/mods/terminus/view/limits.js');
const { T } = await import('../defaults/mods/terminus/texts/agents.js');
const { codexSession, opencodeSession, agyAccounts } = await import('../defaults/mods/terminus/lib/agents/sessions.js');
const { parseRollout } = await import('../defaults/mods/terminus/lib/agents/codex.js');
const F = await import('./agents-fakes.mjs');

const t = new Proxy({}, { get: (_o, k) => (typeof k === 'string' ? `#${k}` : undefined) });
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

const NOW = 1790607200000;
const codex = () => codexSession({ id: F.ID, pid: 500, cwd: '/Users/p/IA', title: 'Limpeza', info: { ...parseRollout([F.meta(), F.started, F.ctx, F.tokens, F.done]), lines: null } }, NOW);
const CODEX_ACCT = { id: 'codex:/h/.codex', agent: 'codex', name: 'Codex', plan: 'plus', observedAt: NOW - 120_000, windows: [{ id: 'five_hour', label: '5h', used: 62, resetsAt: NOW + 2 * 3600e3, rolled: false }, { id: 'seven_day', label: '7d', used: 100, resetsAt: NOW + 3 * 86_400e3, rolled: false }] };

test('a etiqueta: a do agente sempre; a do Claude só com outro agente na máquina', () => {
  const claudeOnly = { sessions: [{ id: 'c1' }], agentAccounts: [] };
  assert.equal(C.mixedAgents(claudeOnly), false);
  assert.equal(C.agentTag({ id: 'c1' }, false), null);
  const mixed = { sessions: [{ id: 'c1' }, codex()], agentAccounts: [] };
  assert.equal(C.mixedAgents(mixed), true);
  assert.deepEqual(C.agentTag({ id: 'c1' }, true), { agent: 'claude', label: 'Claude', tip: T.tagTip.claude });
  assert.equal(C.agentTag(codex(), false).label, 'Codex');
  // só os limites do Codex ao lado (sem sessão dele): também conta como mais de um
  assert.equal(C.mixedAgents({ sessions: [{ id: 'c1' }], agentAccounts: [CODEX_ACCT] }), true);
  // cada agente com uma cor do tema (a mesma do crachá da tela de Grupos)
  assert.equal(C.agentColor(t, 'codex'), '#ansi2');
  assert.equal(C.agentColor(t, 'agy'), '#ansi4');
});

test('os limites dos outros agentes: um cartão por conta, as janelas com o reinício, o esgotado e o mês do Codex free', () => {
  assert.equal(C.agentLimitsModel({ sessions: [], agentAccounts: [] }, NOW), null, 'sem outro agente, nada');
  const m = C.agentLimitsModel({ sessions: [], agentAccounts: [CODEX_ACCT] }, NOW);
  assert.equal(m.accounts.length, 1);
  const card = m.accounts[0];
  assert.equal(card.plan, 'plus');
  assert.match(card.fresh, /última resposta do Codex/);
  assert.deepEqual(card.rows.map((r) => [r.id, r.shown, r.tier]), [['five_hour', 62, 'mid'], ['seven_day', 100, 'high']]);
  assert.equal(card.rows[1].exhausted, true);
  assert.match(card.rows[1].reset, /^Esgotado · reinicia em/);
  assert.deepEqual(C.windowTitle({ id: 'codex_43200', label: '30d' }), ['Mês', '30d']);
  assert.deepEqual(C.windowTitle({ id: 'weekly_scoped', label: '7d Argon' }), ['Só o Argon', '7d']);
  // o OpenCode não diz os dele: o aviso; o status do Codex com problema, em cima
  const oc = opencodeSession({ id: 'ses', pid: 1, directory: '/site', status: 'idle', updatedAt: 1 });
  const m2 = C.agentLimitsModel({ sessions: [oc], agentAccounts: [], codexStatus: { text: 'Codex CLI: lentidão', severity: 'warn' } }, NOW);
  assert.equal(m2.opencodeNote, T.opencodeNote);
  assert.equal(m2.status.severity, 'warn');
  // o Antigravity: a conta pela statusline dele
  const agy = agyAccounts([{ feed: { receivedAt: NOW, payload: { model: { id: 'gemini-3.8-flash' }, plan_tier: 'Google AI Pro', quota: { 'gemini-3.8-flash': { remaining_fraction: 0.9, reset_in_seconds: 7200 } } } }, pid: 1 }], NOW);
  const m3 = C.agentLimitsModel({ sessions: [], agentAccounts: agy }, NOW);
  assert.equal(m3.accounts[0].agent, 'agy');
  assert.match(m3.accounts[0].fresh, /statusline do Antigravity/);
});

test('a linha da sessão: os tokens no lugar do dólar e o 5h/7d da conta dela', () => {
  const s = codex();
  const f = C.agentFigures(s, NOW);
  assert.equal(f.tokens.text, '96.0k tok');
  assert.match(f.tokens.tip, /o Codex não diz o custo em dólar/);
  assert.deepEqual(f.chips.map((c) => c.text), ['5h 10%', '7d 2%']);
  assert.equal(C.agentFigures({ id: 'c1', cost: { usd: 1 } }), null, 'o Claude Code tem o dólar e as fatias dele');
});

test('a barra do notch: os limites do agente da sessão em foco (o Claude, o Codex, o Antigravity, o OpenCode sem número)', () => {
  const claude = C.barLimits({ account: 'Ana', focus: { id: 'c1' }, limits: { windows: [{ id: 'five_hour', used: 40 }, { id: 'seven_day', used: 10 }], stale: false, note: null } });
  assert.equal(claude.agent, 'claude');
  assert.equal(claude.five.used, 40);
  const cx = C.barLimits({ focus: codex(), agentAccounts: [CODEX_ACCT], limits: { windows: [] } });
  assert.equal(cx.agent, 'codex');
  assert.equal(cx.five.used, 10, 'os da sessão em foco');
  const agy = C.barLimits({ focus: { id: 'a', agent: 'agy', agentLimits: null }, agentAccounts: [{ id: 'agy:x', agent: 'agy', name: 'Antigravity', windows: [{ id: 'five_hour', used: 5 }] }], limits: { windows: [] } });
  assert.equal(agy.five.used, 5, 'sem a da sessão, a da conta');
  const oc = C.barLimits({ focus: { id: 'o', agent: 'opencode' }, limits: { windows: [] } });
  assert.deepEqual([oc.five, oc.week, oc.note], [null, null, T.noBarLimits.opencode]);
});

test('o desenho: o cartão da conta com a etiqueta, o plano e as janelas; a barra anda em px depois de medida', () => {
  let el = agentLimits(t, { snap: { sessions: [], agentAccounts: [CODEX_ACCT] }, now: NOW });
  const words = texts(el);
  assert.ok(words.includes(T.section));
  assert.ok(words.includes('Codex') && words.includes('plus'));
  assert.ok(words.includes('62'));
  const track = byId(el, 'al-codex:/h/.codex-five_hour-track');
  assert.ok(track, 'a faixa da janela de 5 h');
  assert.equal(byId(el, 'al-codex:/h/.codex-five_hour-fill'), null, 'antes de medir, em %, sem transição');
  // a faixa diz a largura dela: dali em diante, a barra é em px e anda até o valor novo
  let notified = 0;
  track.on.on_size_change({ width: 200, height: 4 }, { notify: () => notified++ });
  assert.equal(notified, 1);
  el = agentLimits(t, { snap: { sessions: [], agentAccounts: [CODEX_ACCT] }, now: NOW });
  const fill = byId(el, 'al-codex:/h/.codex-five_hour-fill');
  assert.equal(fill.props.w, 124);
  assert.deepEqual(fill.props.motion, ['width']);
  assert.equal(agentLimits(t, { snap: { sessions: [], agentAccounts: [] }, now: NOW }), null);
  // os chips da linha, na cor da faixa
  const chips = sessionLimitChips(t, codex());
  assert.equal(chips.length, 2);
  assert.equal(node(chips[0]).props.id, `session-${F.ID}-lim-five_hour`);
});

test('o painel: os limites do Codex no bloco dos limites, a etiqueta e os tokens na linha, e o cartão (no alto) responde pela parte agents', async () => {
  const s = codex();
  s.pending = { ...s.pending, kind: 'reply' };
  s.where = { terminal: 't1', canAnswer: true };
  const snap = { sessions: [s], agentAccounts: [CODEX_ACCT], counts: { waiting: 0, busy: 0, idle: 1 } };
  const calls = [];
  const claudeAnswers = [];
  const actions = {
    answer: async (...a) => (claudeAnswers.push(a), { ok: true }),
    request: async (op, payload) => (calls.push({ op, payload }), { ok: true }),
  };
  // o dono (09/12): limites, máquina e sessões cada um no seu bloco, e o que pede você no alto
  const limits = limitsView(t, { ...snap, limits: { windows: [], others: [] } }, NOW);
  assert.ok(texts(limits).includes(T.section), 'os limites dos outros agentes, no bloco dos limites');
  const list = sessionsView(t, snap, NOW, actions);
  const words = texts(list);
  assert.ok(!words.includes(T.section), 'não mais no meio das sessões');
  assert.ok(byId(list, `session-${F.ID}-agent`), 'a etiqueta do agente na linha');
  assert.ok(words.includes('96.0k tok'));
  assert.equal(byId(list, `card-${F.ID}`), null, 'o cartão não fica no meio da lista');
  const el = attentionView(t, snap, NOW, actions);
  assert.ok(byId(el, `card-${F.ID}`), 'o cartão da pergunta do fim do turno, no bloco de cima');
  // responder: o pedido vai para a parte agents, não para o answer do Claude Code
  const input = byId(el, `c-${F.ID}-f-reply`);
  assert.ok(input, 'a caixa da resposta');
  // "Posso apagar os caches do Chrome?" é de sim ou não: o botão Sim manda a resposta
  const yes = byId(el, `c-${F.ID}-yes`);
  assert.ok(yes, 'o botão Sim');
  const spawned = [];
  const cx = { notify() {}, spawn: (fn) => spawned.push(fn(cx)) };
  yes.on.on_click({}, cx);
  await Promise.all(spawned);
  assert.equal(calls[0]?.op, 'agents.answer');
  assert.equal(calls[0].payload.sessionId, F.ID);
  assert.equal(calls[0].payload.answer.key, s.pending.key);
  assert.equal(claudeAnswers.length, 0);
});
