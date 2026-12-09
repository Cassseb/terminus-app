// Terminus: o modelo em lote e o ⋯ da sessão (pacote T2) — a conta da aba Modelo (view/models-calc.js: quem entra e
// quem se marca, as seções por grupo, a busca, os atalhos, o que o modelo não tem, quem o Haiku deixa de fora, o que
// o Antigravity chama de Fable e de Haiku, a frase, o texto do que o motor aceitou — conferida com o motor de
// verdade, `session.action` do lib/automation-engine.js), a conta do ⋯ (view/session-tools-calc.js: o que cada entrada
// pode e por quê, a última resposta lida do histórico, o apelido no formato do Electron) e o desenho (a aba Modelo e o ⋯)
// com o `gpui-kit`, o `gpui-base`, o `herdr` e o `terminus` de mentira: o teste clica e confere o pedido que cada clique
// faz, e o que o espelho e o parado não deixam. A foto no app e a prova com sessões reais são da prova4 (T4).
// Roda com: node --test terminus-tests/*.test.mjs terminus-tests/electron/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const GPUI = `
function check(c) {
  if (c === null || c === undefined || typeof c === 'boolean') throw new TypeError('child(value) expects an element, a string, or an entity (got ' + c + ')');
}
function el(kind) {
  const node = { kind, kids: [], props: {}, on: {} };
  const proxy = new Proxy(node, {
    get(_t, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop === '__node') return node;
      if (prop === 'child') return (c) => { check(c); node.kids.push(c); return proxy; };
      if (prop === 'children') return (cs) => { for (const c of cs) { check(c); node.kids.push(c); } return proxy; };
      if (prop === 'when') return (cond, fn) => (cond ? fn(proxy) : proxy);
      if (['id', 'tooltip', 'opacity', 'h', 'w', 'left'].includes(prop)) return (v) => { node.props[prop] = v; return proxy; };
      if (prop === 'transition' || prop === 'spring') return (p) => { (node.props.motion ??= []).push(p); return proxy; };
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
const state = (o = {}) => { const s = { v: o.value ?? '', h: {}, placeholder: o.placeholder, value() { return s.v; }, set_value(v) { s.v = v; }, on(e, fn) { s.h[e] = fn; return true; }, focus() { s.focused = true; }, release() { s.released = true; }, set_auto_grow() {} }; (globalThis.__t2inputs ??= []).push(s); return s; };
export const InputState = { new: state };
export const TextareaState = { new: state };
export const Input = { new: () => el('input') };
export const Textarea = { new: () => el('textarea') };
export const TextView = { markdown: (_id, text) => el('md').child(String(text)) };
`;
const HERDR = `
export const run = (...a) => { (globalThis.__t2runs ??= []).push(a); };
export const terminals = () => globalThis.__t2terms ?? [];
export const knownAgents = async () => globalThis.__t2agents ?? [];
export const appHome = () => 'C:/Users/ana/.config/herdr-app';
export const pickFiles = async () => null;
export const notify = () => '';
export const playSound = () => null;
export const theme = () => ({});
export const settings = () => ({});
`;
const MODS = { 'gpui-kit': GPUI, 'gpui-base': GPUI, herdr: HERDR, terminus: 'export {};' };
const HOOKS = `
const mods = ${JSON.stringify(MODS)};
export async function resolve(specifier, context, next) {
  if (Object.prototype.hasOwnProperty.call(mods, specifier)) return { url: 'data:text/javascript,' + encodeURIComponent(mods[specifier]), shortCircuit: true };
  return next(specifier, context);
}
`;
register(`data:text/javascript,${encodeURIComponent(HOOKS)}`);

const C = await import('../defaults/mods/terminus/view/models-calc.js');
const K = await import('../defaults/mods/terminus/view/session-tools-calc.js');
const { T, byLanguage } = await import('../defaults/mods/terminus/texts/models.js');
const { modelsScreen, resetModelsScreen } = await import('../defaults/mods/terminus/view/models-screen.js');
const { toolsButton, sessionTools, resetSessionTools } = await import('../defaults/mods/terminus/view/session-tools.js');
const { createAutomation } = await import('../defaults/mods/terminus/lib/automation-engine.js');
const { setAutomationsIo } = await import('../defaults/mods/terminus/lib/automation-store.js');
const { normalizeSessionAction } = await import('../defaults/mods/terminus/lib/automation.js');
const { createJsonFile } = await import('../defaults/mods/terminus/jsonfile.js');

const NOW = Date.UTC(2026, 11, 9, 15, 0, 0);

/** Uma sessão do retrato (aberta numa aba, a menos que `where` diga o contrário). */
const sess = (id, name, o = {}) => ({
  id,
  name,
  state: 'idle',
  dirName: `pasta-${id}`,
  cwd: `C:\\Users\\ana\\pasta-${id}`,
  where: { terminal: `t-${id}` },
  model: { label: 'Opus 5.5 (1M context)', family: 'opus' },
  effort: 'high',
  ...o,
});
const SESSIONS = () => [
  sess('s1', 'berger02', { state: 'busy' }),
  sess('s2', 'frzpayv3', { model: { label: 'Sonnet 5.5', family: 'sonnet' }, effort: 'medium', state: 'waiting' }),
  sess('s3', 'notas', { model: { label: 'Haiku 5.5', family: 'haiku' }, effort: null }),
  sess('s4', 'gem', { agent: 'agy', model: { label: 'Gemini 3.8 Flash', family: 'other' }, effort: 'low' }),
  sess('s5', 'fora', { where: {} }),
  sess('s6', 'codex-a', { agent: 'codex', model: { label: 'gpt-5', family: 'other' }, effort: null }),
];
const GROUPS = [{ id: 'g1', name: 'Pagamentos', color: 'teal', leader: 's1', members: [{ sessionId: 's1' }, { sessionId: 's2' }] }];
const byId = (id) => SESSIONS().find((s) => s.id === id);

// ── A conta da aba ─────────────────────────────────────────────────────────────────────────────────
test('quem entra na lista e quem se marca: o Codex fica de lado; fora das abas e parado não se marca', () => {
  const { list, others } = C.splitSessions(SESSIONS());
  assert.deepEqual(list.map((s) => s.id), ['s1', 's2', 's3', 's4', 's5']);
  assert.deepEqual(others.map((s) => s.id), ['s6']);
  assert.equal(C.pickReason(byId('s1'), 'owner'), null);
  assert.equal(C.pickReason(byId('s1'), 'mirror'), null);
  assert.equal(C.pickReason(byId('s5'), 'owner'), 'outside');
  assert.equal(C.pickReason(byId('s5'), 'mirror'), 'outside');
  assert.equal(C.pickReason(byId('s1'), 'parked'), 'parked');
  assert.equal(C.pickReason(byId('s1'), null), 'loading');
});

test('as seções: por grupo, as sem grupo no fim; a busca sem acento acha por nome, pasta ou modelo', () => {
  const { list } = C.splitSessions(SESSIONS());
  const secs = C.sectionsOf(list, GROUPS, T);
  assert.deepEqual(secs.map((x) => [x.id, x.name, x.list.map((s) => s.id)]), [['g1', 'Pagamentos', ['s1', 's2']], ['_', 'Sem grupo', ['s3', 's4', 's5']]]);
  assert.equal(C.sectionsOf(list, [], T)[0].name, 'As sessões');
  assert.equal(C.matches(byId('s1'), 'BERGER'), true);
  assert.equal(C.matches(byId('s1'), 'pasta-s1'), true);
  assert.equal(C.matches(byId('s3'), 'haiku'), true);
  assert.equal(C.matches(byId('s3'), 'opus'), false);
  assert.equal(C.matches(byId('s1'), ''), true);
  const withAccent = [{ ...byId('s1'), name: 'Orçamento' }];
  assert.equal(C.matches(withAccent[0], 'orcamento'), true);
});

test('os atalhos de marcar: Todas, Só Claude / Só Antigravity, um por grupo; ligados quando é exatamente o marcado; a caixa do grupo', () => {
  const { list } = C.splitSessions(SESSIONS());
  const secs = C.sectionsOf(list, GROUPS, T);
  let picked = new Set();
  let q = C.shortcutsOf(list, secs, picked, 'owner', T);
  assert.deepEqual(q.map((x) => x.id), ['all', 'claude', 'agy', 'g:g1']);
  // s5 roda fora das abas: não entra em "Todas"
  assert.deepEqual(q[0].ids, ['s1', 's2', 's3', 's4']);
  assert.deepEqual(q[1].ids, ['s1', 's2', 's3']);
  assert.deepEqual(q[2].ids, ['s4']);
  assert.deepEqual(q[3].ids, ['s1', 's2']);
  assert.ok(q.every((x) => !x.on));
  picked = new Set(q[3].ids);
  q = C.shortcutsOf(list, secs, picked, 'owner', T);
  assert.equal(q.find((x) => x.id === 'g:g1').on, true);
  assert.equal(q.find((x) => x.id === 'all').on, false);
  // a caixa do grupo: inteiro, alguns, nenhum; marcar e desmarcar
  assert.deepEqual(C.sectionState(secs[0], picked, 'owner'), { ids: ['s1', 's2'], all: true, some: false });
  assert.deepEqual(C.sectionState(secs[0], new Set(['s1']), 'owner'), { ids: ['s1', 's2'], all: false, some: true });
  assert.deepEqual([...C.pickedBySection(new Set(['s1']), ['s1', 's2'], false)].sort(), ['s1', 's2']);
  assert.deepEqual([...C.pickedBySection(picked, ['s1', 's2'], true)], []);
  assert.deepEqual([...C.toggled(new Set(['s1']), 's1')], []);
  // sem Antigravity, não há "Só Claude"
  const only = C.splitSessions([byId('s1'), byId('s2')]).list;
  assert.deepEqual(C.shortcutsOf(only, C.sectionsOf(only, [], T), new Set(), 'owner', T).map((x) => x.id), ['all']);
  // parado: ninguém se marca
  assert.deepEqual(C.shortcutsOf(list, secs, new Set(), 'parked', T)[0].ids, []);
});

test('o lote de Claude Code: o modelo e o esforço, o que o Haiku não tem, quem fica de fora', () => {
  const claude = [byId('s1'), byId('s2'), byId('s3')];
  // só o esforço: o Haiku (sem esforço) fica de fora, e a tela diz
  let p = C.planOf(claude, 'keep', 'high', T);
  assert.deepEqual(p.action, { kind: 'effort', effort: 'high' });
  assert.deepEqual(p.skippedNow.map((s) => s.name), ['notas']);
  assert.equal(p.kind, 'claude');
  assert.equal(p.efforts.find((e) => e.value === 'high').hint, 'Fica de fora: notas');
  // o modelo: Sonnet com esforço high em 2 sessões
  p = C.planOf([byId('s1'), byId('s2')], 'sonnet', 'high', T);
  assert.deepEqual(p.action, { kind: 'model', model: 'sonnet', effort: 'high' });
  assert.equal(p.preset, null);
  const s = C.sentenceOf(p, T);
  assert.equal(s.kind, 'model');
  assert.deepEqual(s.parts, ['Trocar para', { tone: 'model', text: 'Sonnet 5.5', key: 'sonnet' }, 'com esforço', { tone: 'effort', text: 'high', key: 'high' }, 'nestas 2 sessões.']);
  // sem esforço: a vírgula cola no nome do modelo
  p = C.planOf([byId('s1')], 'opus', 'keep', T);
  assert.deepEqual(C.sentenceOf(p, T).parts, ['Trocar para', { tone: 'model', text: 'Opus 5.5', key: 'opus', after: ',' }, 'mantendo o esforço,', 'nesta sessão.']);
  p = C.planOf(claude, 'keep', 'low', T);
  assert.deepEqual(C.sentenceOf(p, T).parts, ['Trocar o esforço para', { tone: 'effort', text: 'low', key: 'low' }, 'nestas 3 sessões.']);
  // o Haiku não tem ajuste de esforço: todos os esforços apagados e o que estava escolhido volta a "manter"
  p = C.planOf(claude, 'haiku', 'high', T);
  assert.deepEqual(p.action, { kind: 'model', model: 'haiku' });
  assert.equal(p.effort, 'keep');
  assert.equal(p.noEffort, true);
  assert.ok(p.efforts.filter((e) => e.value !== 'keep').every((e) => e.disabled && e.hint === 'Haiku 5.5 não tem ajuste de esforço aqui'));
  // as ordens e os nomes (os do Electron)
  p = C.planOf(claude, 'keep', 'keep', T);
  assert.deepEqual(p.models.map((m) => m.value), ['keep', ...C.CLAUDE_ORDER]);
  assert.deepEqual(p.models.map((m) => m.label).slice(1), ['Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5', 'Fable 5.1', 'o padrão']);
  assert.deepEqual(p.efforts.map((e) => e.value), ['keep', ...C.EFFORT_ORDER]);
  assert.equal(p.action, null);
  assert.equal(C.sentenceOf(p, T).kind, 'action');
  assert.equal(C.sentenceOf(C.planOf([], 'sonnet', 'keep', T), T).parts[0], 'Marque as sessões à esquerda e escolha o que trocar.');
});

test('os atalhos da skill: Força, Dia a dia, Economia e Rápido batem com a escolha', () => {
  const two = [byId('s1'), byId('s2')];
  const find = (m, e) => C.planOf(two, m, e, T).preset;
  assert.equal(find('opus', 'high'), 'forca');
  assert.equal(find('sonnet', 'medium'), 'dia');
  assert.equal(find('sonnet', 'low'), 'eco');
  assert.equal(find('haiku', 'keep'), 'rapido');
  assert.equal(find('opus', 'low'), null);
  assert.deepEqual(T.presetList.map((p) => p.label), ['Força', 'Dia a dia', 'Economia', 'Rápido']);
  assert.deepEqual(byLanguage.en.presetList.map((p) => [p.model, p.effort]), T.presetList.map((p) => [p.model, p.effort]));
});

test('no Antigravity: o Fable é o Argon e o Haiku é o Flash; sem ultracode; num conjunto misto, o que não vale volta a "manter"', () => {
  const agy = [byId('s4')];
  let p = C.planOf(agy, 'fable', 'keep', T);
  assert.equal(p.kind, 'agy');
  assert.deepEqual(p.action, { kind: 'model', model: 'argon' });
  assert.equal(p.modelName, 'Gemini 4 Argon');
  p = C.planOf(agy, 'haiku', 'high', T);
  assert.deepEqual(p.action, { kind: 'model', model: 'flash', effort: 'high' });
  assert.equal(p.modelName, 'Gemini 3.8 Flash');
  assert.deepEqual(C.planOf(agy, 'keep', 'keep', T).models.map((m) => m.value), ['keep', ...C.AGY_ORDER]);
  assert.deepEqual(C.planOf(agy, 'keep', 'keep', T).efforts.map((e) => e.value), ['keep', ...C.AGY_EFFORT_ORDER]);
  // o ultracode não existe no Antigravity
  p = C.planOf(agy, 'keep', 'ultracode', T);
  assert.equal(p.effort, 'keep');
  assert.equal(p.action, null);
  // misto: o Argon não é do Claude Code; o ultracode fica de fora do Antigravity e a dica diz quem
  const mix = [byId('s1'), byId('s4')];
  p = C.planOf(mix, 'argon', 'keep', T);
  assert.equal(p.model, 'keep');
  assert.equal(p.kind, 'mixed');
  assert.deepEqual(p.models.map((m) => m.value), ['keep', ...C.MIXED_ORDER]);
  p = C.planOf(mix, 'opus', 'ultracode', T);
  assert.equal(p.efforts.find((e) => e.value === 'ultracode').hint, 'Fica de fora: gem');
});

test('tudo o que a tela monta o motor aceita (normalizeSessionAction): modelos, esforços e conjuntos', () => {
  const sets = [[byId('s1')], [byId('s1'), byId('s2'), byId('s3')], [byId('s4')], [byId('s1'), byId('s4')]];
  for (const set of sets) {
    for (const m of ['keep', ...C.CLAUDE_ORDER, ...C.AGY_ORDER]) {
      for (const e of ['keep', ...C.EFFORT_ORDER]) {
        const p = C.planOf(set, m, e, T);
        if (!p.action) continue;
        assert.doesNotThrow(() => normalizeSessionAction(p.action, p.isAgyOnly ? 'agy' : null), `${set.length} ${m} ${e}`);
      }
    }
  }
});

test('o que o motor responde ao lote: "Trocando agora…" e quem ficou de fora (o motor de verdade)', () => {
  const files = new Map();
  setAutomationsIo({ readSync: (f) => files.get(f) ?? null, write: (f, text) => files.set(f, text) });
  const e = createAutomation({ file: 'mem/automations.json', log() {}, run: async () => ({ ok: true }), emit() {}, notify() {}, changed() {}, personas: () => [] });
  const snap = { sessions: SESSIONS(), limits: { windows: [] } };
  const claude = [byId('s1'), byId('s2'), byId('s3')];
  // só o esforço em um lote com Haiku: duas na fila e o Haiku de fora, dito
  let plan = C.planOf(claude, 'keep', 'high', T);
  let r = e.apply('session.action', { sessionIds: claude.map((s) => s.id), action: plan.action }, snap, NOW);
  assert.equal(r.queued, 2);
  assert.deepEqual(r.skipped, ['notas']);
  assert.equal(C.doneText(r, T), 'Trocando agora, uma sessão por vez (2) — a que estiver com uma pergunta aberta troca depois que você responder. Ficou de fora: notas.');
  // uma só
  plan = C.planOf([byId('s1')], 'sonnet', 'keep', T);
  r = e.apply('session.action', { sessionIds: ['s1'], action: plan.action }, snap, NOW);
  assert.equal(C.doneText(r, T), 'Trocando agora — a que estiver com uma pergunta aberta troca depois que você responder.');
  // o pedido novo substitui o do mesmo tipo que ainda não rodou
  plan = C.planOf([byId('s1')], 'opus', 'keep', T);
  e.apply('session.action', { sessionIds: ['s1'], action: plan.action }, snap, NOW);
  assert.equal(e.data.jobs.filter((j) => j.sessionId === 's1' && j.action.kind === 'model').length, 1);
  assert.equal(e.data.jobs.find((j) => j.sessionId === 's1' && j.action.kind === 'model').action.model, 'opus');
  // o espelho: as de fora vêm no `outside`
  assert.match(C.doneText({ queued: 1, skipped: [], outside: ['fora'] }, T), /Ficou de fora, por ser do Terminus \(Electron\): fora\.$/);
  assert.equal(C.targetsOf(Array.from({ length: 10 }, (_, i) => ({ name: `n${i}` })), T).more, '+2');
  assert.equal(C.targetsOf([{ name: 'a' }], T).more, null);
});

test('a linha da sessão: o modelo vira nome e etiqueta, na cor da família; o esforço com o medidor', () => {
  const m = C.rowModel(byId('s1'));
  assert.deepEqual(m, { name: 'Opus 5.5', tag: '1M', family: 'opus', effort: 'high' });
  assert.equal(C.rowModel({ id: 'x' }), null);
  assert.equal(C.familyOf({ model: { label: 'Claude Sonnet 5.5', family: 'other' } }), 'sonnet');
  assert.equal(C.familyOf({ model: { label: 'gpt-5', family: 'other' } }), null);
  assert.equal(C.toneOf({ ansi5: '#a0f' }, 'ansi5'), '#a0f');
  assert.equal(C.toneOf({ foreground: '#fff' }, 'ansi5'), '#fff');
});

// ── A conta do ⋯ ───────────────────────────────────────────────────────────────────────────────────
test('o ⋯: o que cada entrada pode, e por que não, em cada modo', () => {
  const keys = (s, mode) => Object.fromEntries(K.menuOf(s, mode).map((m) => [m.key, m.off]));
  assert.deepEqual(keys(byId('s1'), 'owner'), { message: null, command: null, newHere: null, copy: null, nick: null });
  assert.deepEqual(keys(byId('s1'), 'mirror'), { message: null, command: null, newHere: null, copy: null, nick: 'mirror' });
  assert.deepEqual(keys(byId('s5'), 'mirror'), { message: 'outside', command: 'outside', newHere: null, copy: null, nick: 'mirror' });
  assert.deepEqual(keys(byId('s1'), 'parked'), { message: 'parked', command: 'parked', newHere: null, copy: null, nick: 'parked' });
  // o Codex: só a mensagem e o apelido; o Antigravity, só o apelido
  assert.deepEqual(keys(byId('s6'), 'owner'), { message: null, nick: null });
  assert.deepEqual(keys(byId('s4'), 'owner'), { nick: null });
  assert.deepEqual(keys({ ...byId('s1'), cwd: '' }, 'owner').newHere, 'noFolder');
  assert.equal(K.waitKind({ pending: { kind: 'reply' }, state: 'busy' }), 'pending');
  assert.equal(K.waitKind({ state: 'busy' }), 'busy');
  assert.equal(K.waitKind({ state: 'idle' }), null);
});

test('a mensagem e o comando: o que o motor aceita', () => {
  assert.deepEqual(K.messageOf('  oi  '), { text: 'oi' });
  assert.deepEqual(K.messageOf('   '), { error: 'writeMessage' });
  assert.equal(K.messageOf('x'.repeat(5000)).text.length, 4000);
  assert.deepEqual(K.commandOf(' /compact '), { command: '/compact' });
  assert.deepEqual(K.commandOf('compact'), { error: 'commandStarts' });
  assert.deepEqual(K.commandOf('/'), { error: 'commandStarts' });
});

/** Um io de mentira com o histórico da sessão. */
function fakeIo(files) {
  const norm = (p) => p.replace(/\\/g, '/');
  return {
    paths: { projects: '/home/.claude/projects' },
    join: (...a) => a.join('/'),
    fileInfo: async (f) => (files.has(norm(f)) ? { size: files.get(norm(f)).length, mtime: 1 } : null),
    listDir: async (d) => [...new Set([...files.keys()].filter((k) => k.startsWith(`${norm(d)}/`)).map((k) => k.slice(norm(d).length + 1).split('/')[0]))],
    readTail: async (f) => files.get(norm(f)) ?? null,
  };
}
const line = (o) => JSON.stringify(o);
const assistant = (id, ...texts) => line({ type: 'assistant', message: { id, role: 'assistant', content: texts.map((text) => ({ type: 'text', text })) } });

test('copiar a última resposta: a pasta do projeto pelo caminho, todos os blocos de texto da última mensagem com texto', async () => {
  assert.equal(K.projectSlug('C:\\Users\\ana\\pasta-s1'), 'C--Users-ana-pasta-s1');
  const history = [
    line({ type: 'user', message: { role: 'user', content: 'faça' } }),
    assistant('m1', 'primeira resposta'),
    line({ type: 'assistant', message: { id: 'm2', role: 'assistant', content: [{ type: 'tool_use', id: 'x', name: 'Bash', input: {} }] } }),
    assistant('m3', 'Feito.', 'Segundo bloco.'),
    line({ type: 'assistant', message: { id: 'm4', role: 'assistant', content: [{ type: 'tool_use', id: 'y', name: 'Read', input: {} }] } }),
  ].join('\n');
  const files = new Map([['/home/.claude/projects/C--Users-ana-pasta-s1/s1.jsonl', history]]);
  const io = fakeIo(files);
  const r = await K.lastReply(io, byId('s1'));
  assert.deepEqual(r, { ok: true, text: 'Feito.\n\nSegundo bloco.', chars: 22 });
  // o nome da pasta não bate (caminho com acento): procura nas pastas de projetos
  const files2 = new Map([['/home/.claude/projects/outro-nome/s2.jsonl', assistant('a', 'achei')]]);
  assert.equal((await K.lastReply(fakeIo(files2), byId('s2'))).text, 'achei');
  // sem histórico, e sem resposta
  assert.deepEqual(await K.lastReply(fakeIo(new Map()), byId('s1')), { error: 'noTranscript' });
  const empty = new Map([['/home/.claude/projects/C--Users-ana-pasta-s1/s1.jsonl', line({ type: 'user', message: { role: 'user', content: 'oi' } })]]);
  assert.deepEqual(await K.lastReply(fakeIo(empty), byId('s1')), { error: 'noReply' });
  // a marca do Terminus não vai junto
  const marked = new Map([['/home/.claude/projects/C--Users-ana-pasta-s1/s1.jsonl', assistant('a', 'Pronto.\n\n[ ](terminus:pronto)')]]);
  assert.equal((await K.lastReply(fakeIo(marked), byId('s1'))).text.includes('terminus:'), false);
});

test('o apelido: o formato do Electron ({ name, at }), o resto do state.json intacto, vazio tira, o antigo sai', async () => {
  assert.equal(K.cleanNick('  Orion   —  agenda  '), 'Orion — agenda');
  assert.equal(K.cleanNick('x'.repeat(80)).length, 60);
  const state = { oauth: { a: 1 }, prefs: { b: 2 }, nicknames: { velho: { name: 'antigo', at: NOW - K.NICK_KEEP_MS - 1 }, s9: { name: 'outro', at: NOW } } };
  let { value, changed } = K.withNickname(state, 's1', 'Orion', NOW);
  assert.equal(changed, true);
  assert.deepEqual(value.nicknames.s1, { name: 'Orion', at: NOW });
  assert.deepEqual(value.nicknames.s9, { name: 'outro', at: NOW });
  assert.equal(value.nicknames.velho, undefined);
  assert.deepEqual(value.oauth, { a: 1 });
  assert.deepEqual(value.prefs, { b: 2 });
  assert.equal(K.nickOf(value, 's1'), 'Orion');
  assert.equal(K.nickOf({ nicknames: { s1: 'texto solto' } }, 's1'), 'texto solto');
  // igual ao que já está: nada muda; vazio tira
  assert.equal(K.withNickname(value, 's1', 'Orion', NOW + 1).changed, false);
  ({ value, changed } = K.withNickname(value, 's1', '', NOW + 2));
  assert.equal(changed, true);
  assert.equal(value.nicknames.s1, undefined);
  assert.equal(K.withNickname({}, 's1', '', NOW).changed, false);
  // gravando num arquivo de verdade (jsonfile): a versão boa vira .bak e o texto de fora se mantém
  const disk = new Map([['state.json', JSON.stringify({ oauth: { a: 1 } }, null, 2)]]);
  const host = {
    readTail: async (p) => disk.get(p) ?? null,
    fileInfo: async (p) => (disk.has(p) ? { size: disk.get(p).length, mtime: 1 } : null),
    write: async (p, text, expected) => {
      if ((disk.get(p) ?? null) !== expected) throw new Error('changed');
      disk.set(p, text);
    },
  };
  const file = createJsonFile({ path: 'state.json', host, empty: () => ({}) });
  assert.deepEqual(await K.saveNickname(file, { id: 's1', name: 'berger02', baseName: 'berger02' }, ' Orion ', NOW), { ok: true, nick: 'Orion' });
  const saved = JSON.parse(disk.get('state.json'));
  assert.deepEqual(saved.nicknames.s1, { name: 'Orion', at: NOW });
  assert.deepEqual(saved.oauth, { a: 1 });
  assert.ok(disk.has('state.json.bak'));
  // o nome da sessão como apelido tira o apelido
  assert.deepEqual(await K.saveNickname(file, { id: 's1', name: 'Orion', baseName: 'berger02' }, 'berger02', NOW + 5), { ok: true, nick: '' });
  assert.equal(JSON.parse(disk.get('state.json')).nicknames.s1, undefined);
});

test('a sessão nova aqui: o programa do programs.json, a pasta e o espaço da sessão', () => {
  const r = K.newSessionOf(byId('s1'), { agents: [{ key: 'claude', run: ['C:\\bin\\claude.exe'] }], spaceOf: () => 'sp1' });
  assert.deepEqual(r, { folder: 'C:\\Users\\ana\\pasta-s1', argv: ['C:\\bin\\claude.exe'], name: 'pasta-s1', space: 'sp1' });
  assert.deepEqual(K.newSessionOf(byId('s1'), {}), { folder: 'C:\\Users\\ana\\pasta-s1', argv: ['claude'], name: 'pasta-s1' });
  assert.deepEqual(K.newSessionOf({ ...byId('s1'), cwd: '' }, {}), { error: 'noFolder' });
});

// ── O desenho ──────────────────────────────────────────────────────────────────────────────────────
const node = (x) => x?.__node ?? (x && Array.isArray(x.kids) ? x : null);
function walk(x, fn) {
  const n = node(x);
  if (!n) return;
  fn(n);
  for (const k of n.kids) walk(k, fn);
}
function find(root, id) {
  let hit = null;
  walk(root, (n) => {
    if (!hit && n.props.id === id) hit = n;
  });
  return hit;
}
function texts(root) {
  const out = [];
  const go = (x) => {
    if (typeof x === 'string' || typeof x === 'number') return out.push(String(x));
    const n = node(x);
    if (n) for (const k of n.kids) go(k);
  };
  go(root);
  return out.join(' | ');
}
/** Um cx de mentira: os timers esperam (`fire()` os roda), as tarefas se esperam com `settle()`. */
function fakeCx() {
  const tasks = [];
  const timers = [];
  const cx = {
    notified: 0,
    clipboard: [],
    notify() {
      cx.notified += 1;
    },
    stop_propagation() {},
    write_to_clipboard(text) {
      cx.clipboard.push(text);
    },
    spawn(fn) {
      const p = fn(cx);
      tasks.push(p);
      return p;
    },
    timer: { after: (ms, fn) => timers.push({ ms, fn }), every() {} },
    fire() {
      for (const t of timers.splice(0)) t.fn(cx);
    },
    settle: async () => {
      for (let i = 0; i < 5; i++) await Promise.all(tasks.splice(0));
    },
  };
  return cx;
}
async function click(root, id, cx = fakeCx()) {
  const n = find(root, id);
  assert.ok(n, `não achei ${id}`);
  assert.ok(n.on.on_click, `${id} não tem clique`);
  n.on.on_click({}, cx);
  await cx.settle();
  return cx;
}
const hasClick = (root, id) => Boolean(find(root, id)?.on.on_click);
/** As medidas chegam (on_size_change): o que abre ganha a altura. */
function measure(root, height = 40) {
  const cx = fakeCx();
  walk(root, (n) => n.on.on_size_change?.({ width: 600, height }, cx));
}

const THEME = new Proxy({}, { get: (_t, k) => (k === 'accent_foreground' ? '#111111' : '#808080') });

/** O retrato com o motor de verdade: o modo e a fila vêm de `snap.automation`. */
function snapOf(mode = 'owner') {
  const files = new Map();
  setAutomationsIo({ readSync: (f) => files.get(f) ?? null, write: (f, text) => files.set(f, text) });
  const e = createAutomation({ file: 'mem/automations.json', log() {}, run: async () => ({ ok: true }), emit() {}, notify() {}, changed() {}, personas: () => [] });
  const snap = { sessions: SESSIONS(), limits: { windows: [] }, automation: null };
  e.apply('group.save', { name: 'Pagamentos', color: 'teal', leader: 's1', members: [{ sessionId: 's1' }, { sessionId: 's2' }] }, snap, NOW);
  const v = e.view(snap, NOW);
  snap.automation = { ...v, mode, editable: mode === 'owner', readOnly: mode === 'owner' ? null : 'quem manda agora é o Terminus (Electron)' };
  return { snap, engine: e };
}

function withService(svc) {
  globalThis.__terminusService = svc;
  return () => {
    delete globalThis.__terminusService;
  };
}

test('a aba no dono: as seções por grupo, o modelo de cada sessão, marcar, o atalho Força e o Aplicar mandam session.action', async () => {
  resetModelsScreen();
  const { snap } = snapOf('owner');
  const calls = [];
  const actions = { request: async (op, payload) => (calls.push([op, payload]), { ok: true, queued: 2, skipped: [] }), openManager() {} };
  const draw = () => modelsScreen(THEME, { snap, now: NOW }, actions, { width: 1100 });
  let root = draw();
  measure(root);
  root = draw();
  const all = texts(root);
  assert.match(all, /Pagamentos/);
  assert.match(all, /Sem grupo/);
  assert.match(all, /berger02/);
  assert.match(all, /Opus 5\.5/);
  assert.match(all, /1M/);
  assert.match(all, /nenhuma marcada/);
  assert.match(all, /Marque as sessões à esquerda e escolha o que trocar\./);
  assert.match(all, /codex-a: o Codex e o OpenCode trocam de modelo pelo próprio \/model/);
  // a que roda fora das abas não se marca, e diz por quê
  assert.equal(hasClick(root, 'mo-row-s5'), false);
  assert.match(texts(find(root, 'mo-row-s5')), /fora das abas/);
  // marcar duas por uma (a caixa do grupo); o contador e o Aplicar
  const gid = snap.automation.groups[0].id;
  await click(root, `mo-sec-${gid}-head`);
  root = draw();
  measure(root);
  root = draw();
  assert.match(texts(root), /2 de 4 marcadas/);
  assert.match(texts(find(root, 'mo-apply')), /Aplicar/);
  assert.equal(find(root, 'mo-apply').on.on_click, undefined, 'sem escolha, o Aplicar não age');
  // o atalho Força
  await click(root, 'mo-preset-forca');
  root = draw();
  measure(root);
  root = draw();
  const sentence = texts(find(root, 'mo-sentence-in'));
  assert.equal(sentence, 'Trocar para | Opus 5.5 | com esforço | high | nestas 2 sessões.');
  assert.match(texts(find(root, 'mo-apply')), /Aplicar em 2 sessões/);
  assert.ok(find(root, 'mo-target-0') && find(root, 'mo-target-1'), 'quem recebe');
  await click(root, 'mo-apply');
  assert.deepEqual(calls.at(-1), ['session.action', { sessionIds: ['s1', 's2'], action: { kind: 'model', model: 'opus', effort: 'high' } }]);
  root = draw();
  measure(root);
  root = draw();
  assert.match(texts(root), /Trocando agora, uma sessão por vez \(2\)/);
  // mexer na escolha apaga o recado
  await click(root, 'mo-effort-low');
  root = draw();
  // a frase continua desenhada, fechando (altura 0 e opacidade 0), em vez de sumir de uma vez
  assert.equal(find(root, 'mo-done-reveal').props.h, 0, 'o recado fecha pela altura');
  assert.equal(find(root, 'mo-done-reveal').props.opacity, 0);
});

test('a aba: o Haiku no lote só de esforço é dito; o esforço que o modelo não tem fica riscado e sem clique', async () => {
  resetModelsScreen();
  const { snap } = snapOf('owner');
  const draw = () => modelsScreen(THEME, { snap, now: NOW }, { request: async () => ({}), openManager() {} }, { width: 1100 });
  let root = draw();
  measure(root);
  await click(root, 'mo-q-claude');
  await click(draw(), 'mo-effort-high');
  root = draw();
  measure(root);
  root = draw();
  assert.match(texts(root), /Fica de fora: notas — o modelo dela não tem esforço high\./);
  // com o Haiku escolhido: todos os esforços apagados
  await click(root, 'mo-model-haiku');
  root = draw();
  assert.equal(hasClick(root, 'mo-effort-medium'), false);
  assert.equal(hasClick(root, 'mo-model-sonnet'), true);
  assert.match(texts(root), /Haiku 5\.5 não tem ajuste de esforço por aqui/);
  assert.match(texts(find(root, 'mo-sentence-in')), /Trocar para \| Haiku 5\.5 \| , \| mantendo o esforço, \| nestas 3 sessões\./);
});

test('a aba: o clique no modelo da linha da sessão (T1) abre com ela marcada; as de fora das abas não entram', () => {
  resetModelsScreen();
  const { snap } = snapOf('owner');
  const svc = { modelsSelected: { sessionIds: ['s2', 's5', 'zz'] } };
  const done = withService(svc);
  try {
    const root = modelsScreen(THEME, { snap, now: NOW }, {}, { width: 1100 });
    assert.equal(svc.modelsSelected, null, 'o recado se consome');
    assert.match(texts(root), /1 de 4 marcadas/);
    assert.match(texts(root), /nesta sessão|Escolha o modelo, o esforço ou os dois\./);
  } finally {
    done();
  }
});

test('a aba no espelho e no parado: o aviso diz por quê; o espelho só marca as das abas; o parado, nenhuma', async () => {
  resetModelsScreen();
  let { snap } = snapOf('mirror');
  const draw = (s) => modelsScreen(THEME, { snap: s, now: NOW }, { request: async () => ({}), openManager() {} }, { width: 1100 });
  let root = draw(snap);
  assert.match(texts(root), /Aqui só mudam as sessões das abas deste Terminus/);
  assert.equal(hasClick(root, 'mo-row-s1'), true);
  assert.equal(hasClick(root, 'mo-row-s5'), false);
  await click(root, 'mo-q-all');
  root = draw(snap);
  assert.match(texts(root), /4 de 4 marcadas/);
  ({ snap } = snapOf('parked'));
  resetModelsScreen();
  root = draw(snap);
  assert.match(texts(root), /está fechado e este ainda não assumiu/);
  for (const id of ['s1', 's2', 's3', 's4', 's5']) assert.equal(hasClick(root, `mo-row-${id}`), false);
  assert.equal(hasClick(root, 'mo-q-all'), false);
  assert.match(texts(root), /0 de 0 marcadas|nenhuma marcada/);
  // sem o motor: só o "ainda carregando"
  assert.match(texts(modelsScreen(THEME, { snap: { sessions: [] }, now: NOW }, {}, {})), /ainda estão carregando/);
});

test('a aba: a fila ("Na fila") com o cancelar, e a busca só a partir de 9 sessões', async () => {
  resetModelsScreen();
  const { snap, engine } = snapOf('owner');
  engine.apply('session.action', { sessionIds: ['s1'], action: { kind: 'model', model: 'sonnet' } }, snap, NOW);
  snap.automation = { ...snap.automation, ...engine.view(snap, NOW), mode: 'owner', editable: true };
  const calls = [];
  const draw = (s) => modelsScreen(THEME, { snap: s, now: NOW }, { request: async (op, p) => (calls.push([op, p]), { ok: true }), openManager() {} }, { width: 1100 });
  let root = draw(snap);
  measure(root);
  root = draw(snap);
  assert.match(texts(root), /Na fila/);
  assert.equal(find(root, 'mo-search-fake'), null, 'com 5 sessões não há busca');
  const many = { ...snap, sessions: [...snap.sessions, ...Array.from({ length: 5 }, (_, i) => sess(`x${i}`, `extra${i}`))] };
  root = draw(many);
  assert.ok(find(root, 'mo-search-fake'), 'com 10 sessões, a busca');
  // a busca filtra a lista e a frase "nenhuma com"
  await click(root, 'mo-search-fake');
  const input = globalThis.__t2inputs.at(-1);
  input.v = 'extra3';
  input.h.change({}, fakeCx());
  root = draw(many);
  assert.ok(find(root, 'mo-row-x3'));
  assert.equal(find(root, 'mo-row-s1'), null);
  input.v = 'zzzz';
  input.h.change({}, fakeCx());
  assert.match(texts(draw(many)), /Nenhuma sessão com “zzzz”/);
});

test('o ⋯: o botão abre e fecha o painel pela altura; a mensagem vai pelo motor; o recado fecha o painel sozinho', async () => {
  resetSessionTools();
  const { snap } = snapOf('owner');
  const s = snap.sessions[0];
  const calls = [];
  const actions = { request: async (op, payload) => (calls.push([op, payload]), { ok: true }) };
  const panel = () => sessionTools(THEME, { snap, session: s, now: NOW }, actions);
  assert.equal(panel(), null, 'fechado, nada');
  const button = toolsButton(THEME, s, actions);
  assert.equal(find(button, 'session-s1-tools').on.on_click !== undefined, true);
  const cx = await click(button, 'session-s1-tools');
  assert.ok(cx.notified > 0);
  let root = panel();
  assert.equal(find(root, 'stl-s1-reveal').props.h, 0, 'nasce fechado, na altura 0');
  measure(root, 36);
  root = panel();
  assert.equal(find(root, 'stl-s1-reveal').props.h, 36, 'a altura medida');
  assert.match(texts(root), /Mensagem/);
  assert.match(texts(root), /Comando/);
  assert.match(texts(root), /Nova sessão aqui/);
  assert.match(texts(root), /Copiar a última resposta/);
  assert.match(texts(root), /Apelido/);
  // a mensagem: a caixa nasce no clique, com o foco
  await click(root, 'stl-s1-message');
  const input = globalThis.__t2inputs.at(-1);
  assert.equal(input.focused, true);
  assert.match(input.placeholder, /Mensagem para berger02 \(Enter envia\)/);
  root = panel();
  measure(root, 90);
  root = panel();
  // a sessão está trabalhando: a mensagem entra na fila dela, e a tela diz
  assert.match(texts(root), /ela está trabalhando: a mensagem entra na fila dela/);
  assert.equal(hasClick(root, 'stl-s1-send'), false, 'sem texto, o Enviar não age');
  input.v = '  oi, tudo bem?  ';
  input.h.change({}, fakeCx());
  root = panel();
  const sent = await click(root, 'stl-s1-send');
  assert.deepEqual(calls.at(-1), ['session.message', { sessionId: 's1', text: 'oi, tudo bem?' }]);
  root = panel();
  assert.match(texts(root), /mensagem na fila desta sessão/);
  // o recado some e o painel fecha sozinho
  sent.fire();
  root = panel();
  assert.equal(find(root, 'stl-s1-reveal').props.h, 0, 'fechando');
  sent.fire();
  const tail = fakeCx();
  tail.timer.after = (_ms, fn) => fn(tail);
  await click(toolsButton(THEME, s, actions), 'session-s1-tools', tail);
  assert.ok(panel(), 'abriu de novo');
});

test('o ⋯: Esc volta ao menu; o comando valida o /; o recado de erro do motor fica na caixa', async () => {
  resetSessionTools();
  const { snap } = snapOf('owner');
  const s = { ...snap.sessions[1], pending: { kind: 'reply' } };
  const calls = [];
  const actions = { request: async (op, payload) => (calls.push([op, payload]), calls.length === 2 ? { error: 'a sessão não está mais aberta' } : { ok: true }) };
  const panel = () => sessionTools(THEME, { snap, session: s, now: NOW }, actions);
  await click(toolsButton(THEME, s, actions), 'session-s2-tools');
  let root = panel();
  measure(root, 36);
  await click(panel(), 'stl-s2-command');
  const input = globalThis.__t2inputs.at(-1);
  input.v = 'compact';
  input.h.change({}, fakeCx());
  await click(panel(), 'stl-s2-run');
  assert.equal(calls.length, 0, 'sem a barra, nada vai ao motor');
  assert.match(texts(panel()), /o comando começa com \/ \(ex\.: \/compact\)/);
  // o de um clique
  await click(panel(), 'stl-s2-cmd-/compact');
  const again = globalThis.__t2inputs.at(-1);
  assert.equal(again.v, '/compact');
  assert.match(texts(panel()), /ela está esperando uma resposta sua: o comando roda depois dela/);
  await click(panel(), 'stl-s2-run');
  assert.deepEqual(calls[0], ['session.command', { sessionId: 's2', command: '/compact' }]);
  // deu certo: volta ao menu, com o recado
  assert.match(texts(panel()), /\/compact na fila desta sessão/);
  assert.equal(find(panel(), 'stl-s2-run'), null);
  // o motor recusou: a frase dele aparece, a caixa fica
  await click(panel(), 'stl-s2-command');
  const third = globalThis.__t2inputs.at(-1);
  third.v = '/clear';
  third.h.change({}, fakeCx());
  await click(panel(), 'stl-s2-run');
  assert.match(texts(panel()), /a sessão não está mais aberta/);
  // Esc: de volta ao menu
  const keys = find(panel(), 'stl-s2-in').on.on_key_down;
  keys({ key: 'escape' }, fakeCx());
  assert.equal(find(panel(), 'stl-s2-run'), null);
});

test('o ⋯ no espelho e fora das abas: o apelido fica apagado (só no dono) e a mensagem só vai às sessões das abas', async () => {
  resetSessionTools();
  const { snap } = snapOf('mirror');
  const mine = snap.sessions[0];
  const outside = snap.sessions[4];
  await click(toolsButton(THEME, mine, {}), 'session-s1-tools');
  await click(toolsButton(THEME, outside, {}), 'session-s5-tools');
  const p1 = sessionTools(THEME, { snap, session: mine, now: NOW }, {});
  assert.equal(hasClick(p1, 'stl-s1-nick'), false);
  assert.equal(find(p1, 'stl-s1-nick').props.tooltip, T.off.mirror);
  assert.equal(hasClick(p1, 'stl-s1-message'), true);
  assert.equal(hasClick(p1, 'stl-s1-copy'), true);
  const p5 = sessionTools(THEME, { snap, session: outside, now: NOW }, {});
  assert.equal(hasClick(p5, 'stl-s5-message'), false);
  assert.equal(hasClick(p5, 'stl-s5-command'), false);
  assert.equal(find(p5, 'stl-s5-message').props.tooltip, T.off.outside);
  assert.equal(hasClick(p5, 'stl-s5-newHere'), true, 'a sessão nova abre uma aba daqui: vale em qualquer modo');
  // o Codex: sem comando, sem copiar, sem sessão nova
  const codex = snap.sessions[5];
  await click(toolsButton(THEME, codex, {}), 'session-s6-tools');
  const p6 = sessionTools(THEME, { snap, session: codex, now: NOW }, {});
  assert.ok(find(p6, 'stl-s6-message'));
  assert.equal(find(p6, 'stl-s6-command'), null);
  assert.equal(find(p6, 'stl-s6-copy'), null);
  assert.equal(find(p6, 'stl-s6-newHere'), null);
});

test('o ⋯: copiar a última resposta vai para a área de transferência; sessão nova aqui abre uma aba no espaço da sessão; o apelido vai ao state.json', async () => {
  resetSessionTools();
  const { snap } = snapOf('owner');
  const s = snap.sessions[0];
  const history = [assistant('m1', 'Olá!', 'Tudo certo.')].join('\n');
  const disk = new Map([['/dados/state.json', JSON.stringify({ oauth: { a: 1 } })]]);
  const files = new Map([['/home/.claude/projects/C--Users-ana-pasta-s1/s1.jsonl', history]]);
  const io = {
    ...fakeIo(files),
    paths: { projects: '/home/.claude/projects', electronState: '/dados/state.json' },
    fileHost: {
      readTail: async (p) => disk.get(p) ?? null,
      fileInfo: async (p) => (disk.has(p) ? { size: disk.get(p).length, mtime: 1 } : null),
      write: async (p, text, expected) => {
        if ((disk.get(p) ?? null) !== expected) throw new Error('changed');
        disk.set(p, text);
      },
    },
  };
  const svc = { snap, io, log() {}, tickNow() { svc.ticked = true; } };
  const done = withService(svc);
  globalThis.__t2terms = [{ address: 't-s1', labels: { 'herdr.space': 'sp1' } }];
  globalThis.__t2agents = [{ key: 'claude', run: ['claude'] }];
  globalThis.__t2runs = [];
  try {
    const panel = () => sessionTools(THEME, { snap, session: s, now: NOW }, {});
    await click(toolsButton(THEME, s, {}), 'session-s1-tools');
    measure(panel(), 36);
    // copiar
    const copied = await click(panel(), 'stl-s1-copy');
    assert.deepEqual(copied.clipboard, ['Olá!\n\nTudo certo.']);
    assert.match(texts(panel()), /a última resposta foi copiada \(17 letras\)/);
    // sessão nova aqui
    await click(panel(), 'stl-s1-newHere');
    assert.deepEqual(globalThis.__t2runs.at(-1), ['tab.new', { space: 'sp1', folder: 'C:\\Users\\ana\\pasta-s1', argv: ['claude'], name: 'pasta-s1', focus: false }]);
    assert.match(texts(panel()), /sessão nova aberta na pasta pasta-s1/);
    // apelido
    await click(panel(), 'stl-s1-nick');
    const input = globalThis.__t2inputs.at(-1);
    assert.equal(input.v, 'berger02', 'a caixa nasce com o nome de agora');
    input.v = ' Orion — agenda ';
    input.h.change({}, fakeCx());
    await click(panel(), 'stl-s1-save');
    const saved = JSON.parse(disk.get('/dados/state.json'));
    assert.equal(saved.nicknames.s1.name, 'Orion — agenda');
    assert.deepEqual(saved.oauth, { a: 1 });
    assert.equal(svc.ticked, true, 'pede o retrato novo para o nome aparecer');
    assert.match(texts(panel()), /apelido guardado/);
    // sem histórico, o erro é dito
    files.clear();
    await click(panel(), 'stl-s1-copy');
    assert.match(texts(panel()), /não achei o histórico desta sessão/);
  } finally {
    done();
    delete globalThis.__t2terms;
    delete globalThis.__t2agents;
  }
});

test('os textos: pt e en têm as mesmas chaves, e as do ⋯ também', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${p}${k}.`) : [`${p}${k}`])).sort();
  assert.deepEqual(keys(byLanguage.en), keys(byLanguage.pt));
  assert.equal(T, byLanguage.pt);
  // as frases dos modelos e dos esforços cobrem todas as chaves do motor
  for (const l of [byLanguage.pt, byLanguage.en]) {
    for (const k of C.EFFORT_ORDER) assert.ok(l.effortNote[k], k);
    for (const k of C.CLAUDE_ORDER) assert.ok(l.hints.claude[k] && l.labels.claude[k], k);
    for (const k of C.AGY_ORDER) assert.ok(l.hints.agy[k] && l.labels.agy[k], k);
    for (const k of C.MIXED_ORDER) assert.ok(l.hints.mixed[k] && l.labels.mixed[k], k);
  }
});

test('a coluna das sessões ganha o ⋯ em cada linha, e o painel dele logo abaixo da linha quando aberto', async () => {
  resetSessionTools();
  const { sessionsView } = await import('../defaults/mods/terminus/view/sessions.js');
  const { snap } = snapOf('owner');
  const view = () => sessionsView(THEME, snap, NOW, { request: async () => ({ ok: true }), openManager() {} });
  let root = view();
  for (const s of snap.sessions) assert.ok(find(root, `session-${s.id}-tools`), `o ⋯ de ${s.id}`);
  assert.equal(find(root, 'stl-s1-reveal'), null, 'fechado, sem painel');
  await click(root, 'session-s1-tools');
  root = view();
  assert.ok(find(root, 'stl-s1-reveal'), 'aberto, o painel entra na coluna');
  assert.equal(find(root, 'stl-s2-reveal'), null);
  // o clique no modelo da linha abre a aba Modelo com a sessão marcada (T1) e o painel do ⋯ não atrapalha
  assert.ok(find(root, 'session-s1-model'));
});
