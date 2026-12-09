// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/snapshot.test.mjs), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshot, windowsFromStatusline, weekPhase, WEEK_MS } from '../../defaults/mods/terminus/lib/snapshot.js';

const NOW = Date.UTC(2026, 8, 24, 13, 0, 0);
const MIN = 60 * 1000;

function feed(id, receivedAt, extra = {}) {
  return {
    receivedAt,
    payload: {
      session_id: id,
      session_name: `sessão ${id}`,
      workspace: { current_dir: `C:\\proj\\${id}` },
      model: { id: 'claude-opus-5-5[1m]', display_name: 'Opus 5.5 (1M context)' },
      context_window: { total_input_tokens: 1000, total_output_tokens: 24, context_window_size: 1_000_000, used_percentage: 12 },
      ...extra,
    },
    computed: { account: 'Samuel Casseb', dirName: id, git: null, model: { label: 'Opus 5.5 (1M context)', family: 'opus' }, effort: 'xhigh' },
  };
}

function reg(id, status, statusUpdatedAt, extra = {}) {
  return { pid: 100 + id.length, sessionId: id, name: `reg ${id}`, status, statusUpdatedAt, startedAt: 1, alive: true, ...extra };
}

test('limites vêm da statusline em epoch segundos e viram ms', () => {
  const w = windowsFromStatusline({ five_hour: { used_percentage: 33, resets_at: 1790270400 } });
  assert.deepEqual(w, [{ id: 'five_hour', label: '5h', used: 33, resetsAt: 1790270400 * 1000 }]);
});

test('percentual ausente não vira zero: a janela some', () => {
  assert.deepEqual(windowsFromStatusline({ five_hour: { resets_at: 1 }, seven_day: { used_percentage: NaN } }), []);
  assert.deepEqual(windowsFromStatusline(undefined), []);
});

test('sessão morta não aparece, mas o limite que ela leu vale', () => {
  const s = buildSnapshot({
    now: NOW,
    feeds: [feed('a', NOW - MIN, { rate_limits: { five_hour: { used_percentage: 40, resets_at: NOW / 1000 + 3600 } } })],
    registry: [reg('a', 'busy', NOW - MIN, { alive: false })],
  });
  assert.equal(s.sessions.length, 0);
  assert.equal(s.focus, null);
  assert.equal(s.limits.source, 'statusline');
  assert.equal(s.limits.windows[0].used, 40);
});

test('esperando vence trabalhando, que vence ocioso; o foco é o primeiro', () => {
  const s = buildSnapshot({
    now: NOW,
    feeds: [feed('a', NOW), feed('b', NOW), feed('c', NOW)],
    registry: [reg('a', 'idle', NOW), reg('b', 'busy', NOW - 5 * MIN), reg('c', 'waiting', NOW - 30 * MIN)],
  });
  assert.deepEqual(s.sessions.map((x) => x.id), ['c', 'b', 'a']);
  assert.equal(s.focus.id, 'c');
  assert.equal(s.activity, 'waiting');
  assert.deepEqual(s.counts, { waiting: 1, busy: 1, idle: 1 });
});

test('a barra fica na sessão que já mostrava enquanto nenhuma pedir mais atenção', () => {
  const base = { now: NOW, feeds: [feed('a', NOW), feed('b', NOW), feed('c', NOW)] };
  const reg3 = (sa, sb, sc) => [reg('a', sa, NOW), reg('b', sb, NOW - MIN), reg('c', sc, NOW - 2 * MIN)];
  // c estava na barra; a e b também trabalham — c fica
  assert.equal(buildSnapshot({ ...base, registry: reg3('busy', 'busy', 'busy'), previousFocusId: 'c' }).focus.id, 'c');
  // b passa a esperar você: a barra vai para b
  assert.equal(buildSnapshot({ ...base, registry: reg3('busy', 'waiting', 'busy'), previousFocusId: 'c' }).focus.id, 'b');
  // c ficou ociosa e outras trabalham: sai de c
  assert.equal(buildSnapshot({ ...base, registry: reg3('busy', 'busy', 'idle'), previousFocusId: 'c' }).focus.id, 'a');
});

test('a lista não se embaralha quando só a hora da mudança muda', () => {
  const regs = (t) => [reg('b', 'busy', t), reg('a', 'busy', NOW - 5 * MIN), reg('c', 'busy', NOW - 9 * MIN)];
  const ids = (t) => buildSnapshot({ now: NOW, feeds: [], registry: regs(t) }).sessions.map((s) => s.id);
  assert.deepEqual(ids(NOW), ids(NOW - 20 * MIN));
});

test('cada sessão recebe a fatia dela nos limites; sem livro pronto, nada', () => {
  const rl = { rate_limits: { five_hour: { used_percentage: 40, resets_at: NOW / 1000 + 3600 }, seven_day: { used_percentage: 70, resets_at: NOW / 1000 + 2 * 86400 } } };
  const bucket = String(Math.floor((NOW - 60e3) / 300e3) * 300e3);
  const ledger = { ready: true, buckets: { a: { [bucket]: 3 }, b: { [bucket]: 1 } } };
  const s = buildSnapshot({ now: NOW, feeds: [feed('a', NOW, rl), feed('b', NOW, rl)], registry: [reg('a', 'busy', NOW), reg('b', 'idle', NOW)], ledger });
  const by = Object.fromEntries(s.sessions.map((x) => [x.id, x.share]));
  assert.deepEqual(by.a, { five_hour: 30, seven_day: 52.5 });
  assert.deepEqual(by.b, { five_hour: 10, seven_day: 17.5 });
  const cedo = buildSnapshot({ now: NOW, feeds: [feed('a', NOW, rl)], registry: [reg('a', 'busy', NOW)], ledger: { ready: false, buckets: {} } });
  assert.equal(cedo.sessions[0].share, null);
});

test('a sessão fixada vira o foco enquanto estiver viva', () => {
  const base = { now: NOW, feeds: [feed('a', NOW), feed('b', NOW)] };
  const vivo = buildSnapshot({ ...base, registry: [reg('a', 'idle', NOW), reg('b', 'busy', NOW)], pinnedId: 'a' });
  assert.equal(vivo.focus.id, 'a');
  assert.equal(vivo.pinnedId, 'a');
  const morto = buildSnapshot({ ...base, registry: [reg('a', 'idle', NOW, { alive: false }), reg('b', 'busy', NOW)], pinnedId: 'a' });
  assert.equal(morto.focus.id, 'b');
  assert.equal(morto.pinnedId, null);
});

test('na mesma janela vence o maior uso, venha de onde vier', () => {
  const rl = { rate_limits: { five_hour: { used_percentage: 40, resets_at: NOW / 1000 + 3600 } } };
  // o endpoint devolve o reset com fração de segundo: continua sendo a mesma janela
  const oauth = { observedAt: NOW - 10 * MIN, status: 'ok', windows: [{ id: 'five_hour', label: '5h', used: 55, resetsAt: NOW + 3600e3 + 123 }] };
  const s = buildSnapshot({ now: NOW, feeds: [feed('a', NOW, rl)], registry: [], oauth });
  assert.equal(s.limits.windows.length, 1);
  assert.equal(s.limits.windows[0].used, 55);
  assert.equal(s.limits.source, 'oauth');
  // e a janela foi confirmada agora, pela statusline
  assert.equal(s.limits.observedAt, NOW);
});

test('sessão ociosa regravando número velho não apaga o fresco de outra', () => {
  const reset = NOW / 1000 + 2 * 3600;
  const ociosa = feed('a', NOW, { rate_limits: { five_hour: { used_percentage: 20, resets_at: reset } } });
  const ativa = feed('b', NOW - 8e3, { rate_limits: { five_hour: { used_percentage: 46, resets_at: reset } } });
  const s = buildSnapshot({ now: NOW, feeds: [ociosa, ativa], registry: [] });
  assert.equal(s.limits.windows[0].used, 46);
});

test('janela nova vence a velha mesmo com uso menor', () => {
  const velha = feed('a', NOW - 2 * MIN, { rate_limits: { five_hour: { used_percentage: 97, resets_at: NOW / 1000 - 60 } } });
  const nova = feed('b', NOW, { rate_limits: { five_hour: { used_percentage: 3, resets_at: NOW / 1000 + 5 * 3600 } } });
  const s = buildSnapshot({ now: NOW, feeds: [velha, nova], registry: [] });
  assert.equal(s.limits.windows[0].used, 3);
  assert.equal(s.limits.windows[0].rolled, false);
});

test('janela cujo reset passou vira 0% marcada como virada', () => {
  const s = buildSnapshot({
    now: NOW,
    feeds: [feed('a', NOW - 2 * MIN, { rate_limits: { five_hour: { used_percentage: 97, resets_at: NOW / 1000 - 60 } } })],
    registry: [],
  });
  assert.equal(s.limits.windows[0].used, 0);
  assert.equal(s.limits.windows[0].rolled, true);
  assert.equal(s.limits.windows[0].resetsAt, null);
});

test('leitura com mais de 15 minutos é marcada como desatualizada', () => {
  const rl = { rate_limits: { seven_day: { used_percentage: 70, resets_at: NOW / 1000 + 86400 } } };
  assert.equal(buildSnapshot({ now: NOW, feeds: [feed('a', NOW - 16 * MIN, rl)], registry: [] }).limits.stale, true);
  assert.equal(buildSnapshot({ now: NOW, feeds: [feed('a', NOW - 14 * MIN, rl)], registry: [] }).limits.stale, false);
});

// 29/09: "apareceu um erro HTTP 503" — e ficava, com a statusline trazendo números novos
test('a falha passageira da consulta de uso sai quando chega leitura mais nova; a de login fica', () => {
  const rl = { rate_limits: { five_hour: { used_percentage: 40, resets_at: NOW / 1000 + 3600 } } };
  const fail = { observedAt: NOW - 30 * MIN, windows: [], status: 'error', message: 'O servidor de uso do Claude está fora do ar por um instante (HTTP 503); vale a última leitura', lastAttemptAt: NOW - 5 * MIN };
  const reg1 = [reg('a', 'busy', NOW - MIN)];
  // a statusline leu depois da falha: a nota sai
  assert.equal(buildSnapshot({ now: NOW, feeds: [feed('a', NOW - MIN, rl)], registry: reg1, oauth: fail }).limits.note, null);
  // a leitura mais nova é de antes da falha: a nota fica, explicando
  assert.match(buildSnapshot({ now: NOW, feeds: [feed('a', NOW - 10 * MIN, rl)], registry: reg1, oauth: fail }).limits.note ?? '', /fora do ar por um instante \(HTTP 503\)/);
  // o login que venceu não é passageiro: fica
  assert.equal(buildSnapshot({ now: NOW, feeds: [feed('a', NOW - MIN, rl)], registry: reg1, oauth: { ...fail, status: 'expired', message: 'Token vencido' } }).limits.note, 'Token vencido');
});

test('sem nenhuma leitura, a nota do endpoint explica o vazio', () => {
  const s = buildSnapshot({ now: NOW, feeds: [], registry: [], oauth: { observedAt: null, windows: [], status: 'needsAuth', message: 'Faça login no Claude Code' } });
  assert.equal(s.limits.source, null);
  assert.equal(s.limits.note, 'Faça login no Claude Code');
});

test('sessão sem feed ainda aparece com o nome e o estado do registro', () => {
  const s = buildSnapshot({ now: NOW, feeds: [], registry: [reg('z', 'busy', NOW, { cwd: 'C:\\x\\meu-repo' })] });
  assert.equal(s.focus.name, 'reg z');
  assert.equal(s.focus.dirName, 'meu-repo');
  assert.equal(s.focus.ctx, null);
});

test('mesmo sessionId em dois pids: fica o mais novo', () => {
  const s = buildSnapshot({
    now: NOW,
    feeds: [],
    registry: [reg('a', 'busy', NOW, { pid: 1, startedAt: 10 }), reg('a', 'idle', NOW, { pid: 2, startedAt: 20 })],
  });
  assert.equal(s.sessions.length, 1);
  assert.equal(s.sessions[0].pid, 2);
});

test('feed com mais de 24 h é ignorado', () => {
  const rl = { rate_limits: { five_hour: { used_percentage: 10, resets_at: NOW / 1000 + 60 } } };
  const s = buildSnapshot({ now: NOW, feeds: [feed('a', NOW - 25 * 3600e3, rl)], registry: [] });
  assert.equal(s.limits.source, null);
});

// A troca de conta de 24/09, com os números daquela hora: sessões já na conta
// nova (Samuel) e outras ainda na velha (Tech). Hora de Brasília = UTC−3.
const SET = (d, h, m = 0) => Date.UTC(2026, 8, d, h + 3, m);
const OUT = (d, h, m = 0) => Date.UTC(2026, 9, d, h + 3, m);
const TROCA = SET(24, 17, 5);
const NOVA = { five: SET(24, 21, 50), week: SET(28, 2) };
const VELHA = { five: SET(24, 19, 40), week: OUT(1, 10) };
const rlOf = (acc, five, week) => ({
  rate_limits: {
    five_hour: { used_percentage: five, resets_at: acc.five / 1000 },
    seven_day: { used_percentage: week, resets_at: acc.week / 1000 },
  },
});
const oauthNova = {
  observedAt: TROCA - 8 * MIN,
  status: 'ok',
  accountId: 'samuel',
  windows: [
    { id: 'five_hour', label: '5h', used: 1, resetsAt: NOVA.five },
    { id: 'seven_day', label: '7d', used: 82, resetsAt: NOVA.week },
  ],
};
const fases = { samuel: { phase: weekPhase(NOVA.week), name: 'Samuel Casseb' }, tech: { phase: weekPhase(VELHA.week), name: 'Tech' } };
const byId = (windows) => Object.fromEntries(windows.map((w) => [w.id, w.used]));

function troca(extra = {}) {
  return buildSnapshot({
    now: TROCA,
    feeds: [
      feed('a', TROCA, rlOf(NOVA, 3, 82)),
      feed('b', TROCA, rlOf(NOVA, 2, 81)),
      feed('c', TROCA, rlOf(VELHA, 80, 21)),
      feed('d', TROCA, rlOf(VELHA, 34, 13)),
    ],
    registry: [reg('a', 'busy', TROCA), reg('b', 'idle', TROCA), reg('c', 'busy', TROCA), reg('d', 'idle', TROCA)],
    accountId: 'samuel',
    ...extra,
  });
}

test('trocou de conta: 5h e semana são os da conta logada, não os da que reseta mais tarde', () => {
  const s = troca({ oauth: oauthNova, accountPhases: fases });
  assert.deepEqual(byId(s.limits.windows), { five_hour: 3, seven_day: 82 });
  assert.equal(s.limits.anchor, 'oauth');
});

test('as sessões que seguem na conta velha aparecem com o nome e os limites dela', () => {
  const s = troca({ oauth: oauthNova, accountPhases: fases });
  assert.equal(s.limits.others.length, 1);
  const o = s.limits.others[0];
  assert.equal(o.name, 'Tech');
  assert.deepEqual([...o.sessionIds].sort(), ['c', 'd']);
  assert.deepEqual(byId(o.windows), { five_hour: 80, seven_day: 21 });
  const conta = Object.fromEntries(s.sessions.map((x) => [x.id, x.otherAccount?.name ?? null]));
  assert.deepEqual(conta, { a: null, b: null, c: 'Tech', d: 'Tech' });
});

test('sem consulta desta conta, a fase aprendida separa; a consulta da conta velha não entra', () => {
  const oauthVelha = {
    observedAt: TROCA - 20 * MIN,
    status: 'ok',
    accountId: 'tech',
    windows: [
      { id: 'five_hour', label: '5h', used: 59, resetsAt: VELHA.five },
      { id: 'seven_day', label: '7d', used: 17, resetsAt: VELHA.week },
    ],
  };
  const s = troca({ oauth: oauthVelha, accountPhases: fases });
  assert.equal(s.limits.anchor, 'learned');
  assert.deepEqual(byId(s.limits.windows), { five_hour: 3, seven_day: 82 });
  assert.equal(s.limits.source, 'statusline');
});

test('sem âncora nenhuma, nada se separa', () => {
  const s = troca({ accountPhases: null });
  assert.equal(s.limits.anchor, null);
  assert.deepEqual(s.limits.others, []);
  assert.ok(s.sessions.every((x) => x.otherAccount === null));
});

test('a semana que virou segue sendo da mesma conta: a fase volta a cada 7 dias', () => {
  const passada = { samuel: { phase: weekPhase(NOVA.week - WEEK_MS), name: 'Samuel Casseb' } };
  const s = buildSnapshot({
    now: TROCA,
    feeds: [feed('a', TROCA, rlOf(NOVA, 3, 82))],
    registry: [reg('a', 'busy', TROCA)],
    accountId: 'samuel',
    accountPhases: passada,
  });
  assert.equal(s.limits.anchor, 'learned');
  assert.equal(byId(s.limits.windows).seven_day, 82);
  assert.deepEqual(s.limits.others, []);
});

test('conta velha só numa sessão fechada não aparece como conta em uso', () => {
  const s = buildSnapshot({
    now: TROCA,
    feeds: [feed('a', TROCA, rlOf(NOVA, 3, 82)), feed('c', TROCA - 30 * MIN, rlOf(VELHA, 80, 21))],
    registry: [reg('a', 'busy', TROCA), reg('c', 'idle', TROCA, { alive: false })],
    accountId: 'samuel',
    oauth: oauthNova,
    accountPhases: fases,
  });
  assert.deepEqual(s.limits.others, []);
  assert.equal(byId(s.limits.windows).seven_day, 82);
});

test('leitura de outra conta com a semana já virada é velha: fica de fora', () => {
  const virada = { five: SET(24, 15), week: TROCA - 3600e3 };
  const s = buildSnapshot({
    now: TROCA,
    feeds: [feed('a', TROCA, rlOf(NOVA, 3, 82)), feed('c', TROCA, rlOf(virada, 90, 99))],
    registry: [reg('a', 'busy', TROCA), reg('c', 'idle', TROCA)],
    accountId: 'samuel',
    oauth: oauthNova,
    accountPhases: fases,
  });
  assert.deepEqual(s.limits.others, []);
  assert.deepEqual(byId(s.limits.windows), { five_hour: 3, seven_day: 82 });
});

test('cada conta divide o limite dela só entre as sessões dela', () => {
  const bucket = String(Math.floor((TROCA - 60e3) / 300e3) * 300e3);
  const ledger = { ready: true, buckets: { a: { [bucket]: 1 }, c: { [bucket]: 3 } } };
  const s = buildSnapshot({
    now: TROCA,
    feeds: [feed('a', TROCA, rlOf(NOVA, 3, 82)), feed('c', TROCA, rlOf(VELHA, 80, 21))],
    registry: [reg('a', 'busy', TROCA), reg('c', 'busy', TROCA)],
    accountId: 'samuel',
    oauth: oauthNova,
    accountPhases: fases,
    ledger,
  });
  const by = Object.fromEntries(s.sessions.map((x) => [x.id, x.share]));
  assert.deepEqual(by.a, { five_hour: 3, seven_day: 82 });
  assert.deepEqual(by.c, { five_hour: 80, seven_day: 21 });
});

test('o retrato traz o ritmo de agora pelas leituras guardadas da janela (e ignora as de outra janela)', () => {
  const resetsAt = NOW + 3600 * 1000;
  const input = {
    now: NOW,
    feeds: [feed('a', NOW - MIN, { rate_limits: { five_hour: { used_percentage: 40, resets_at: resetsAt / 1000 } } })],
    registry: [reg('a', 'busy', NOW - MIN)],
  };
  const history = { five_hour: { resetsAt, samples: [[NOW - 61 * MIN, 20], [NOW - 30 * MIN, 30], [NOW - MIN, 40]] } };
  const s = buildSnapshot({ ...input, history });
  const w = s.limits.windows.find((x) => x.id === 'five_hour');
  assert.ok(w.recent, 'tem ritmo de agora');
  assert.equal(Math.round(w.recent.rate * 3600e3), 20); // 20 pontos na última hora
  // leituras de uma janela que já virou (outro reset) não valem
  const old = buildSnapshot({ ...input, history: { five_hour: { resetsAt: resetsAt - 5 * 3600e3, samples: history.five_hour.samples } } });
  assert.equal(old.limits.windows.find((x) => x.id === 'five_hour').recent, null);
});

test('as sessões de outros agentes entram na lista e nas contas, fora dos limites e das fatias do Claude', () => {
  const now = Date.now();
  const extra = { id: 'cx1', pid: 9, agent: 'codex', name: 'Codex', state: 'waiting', cwd: '/x', dirName: 'x', pending: null, agentLimits: null };
  const snap = buildSnapshot({ now, feeds: [], registry: [], extraSessions: [extra], ledger: { ready: true, buckets: {} } });
  assert.equal(snap.sessions.length, 1);
  assert.equal(snap.sessions[0].agent, 'codex');
  assert.equal(snap.counts.waiting, 1);
  assert.equal(snap.activity, 'waiting');
  assert.equal(snap.sessions[0].share, null);
  assert.equal(snap.sessions[0].otherAccount, undefined);
});
