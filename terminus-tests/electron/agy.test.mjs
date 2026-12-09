// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/agents/agy.test.mjs, c2601d8), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
// Terminus: só os testes do que é puro (a troca no settings.json e o caminho da conversa, que usam fs e path, têm os testes do novo em terminus-tests/agents-*.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { agyLastTurn, agyPermissionFromScreen, agyPermissionSteps, agyPromptEmpty, agyState, agyWindows } from '../../defaults/mods/terminus/lib/agents/agy.js';
import { agyAccounts, agySession } from '../../defaults/mods/terminus/lib/agents/sessions.js';

const NOW = Date.UTC(2026, 9, 2, 18, 30, 0);

// a conversa que o agy 1.2.15 gravou de verdade (02/10), mais um turno inventado no mesmo formato
const REAL = [
  JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: '2026-10-02T18:20:49Z', content: '<USER_REQUEST>\nResponda apenas: ok\n</USER_REQUEST>' }),
  JSON.stringify({ step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', created_at: '2026-10-02T18:20:49Z', input_tokens: 16353, output_tokens: 72, content: 'ok' }),
].join('\n');

// as telas que o agy 1.2.15 mostrou no console do Windows (02/10)
const RULE = '─'.repeat(120);

const BANNER = ['', '      ▄▀▀▄        Antigravity CLI 1.2.15', '     ▀▀▀▀▀▀       ana@gmail.com (Google AI Pro)', '    ▀▀▀▀▀▀▀▀      Gemini 3.8 Flash (High)', ''];

const FOOT = ['? for shortcuts                                                                                  Gemini 3.8 Flash · high', '', ''];

const PERM = [
  ...BANNER,
  '▸ Thought for 4s, 857 tokens',
  '● Bash(Get-ChildItem -Path "C:\\Users\\ana\\site" -Recurse | Select-Objec...) (ctrl+o to',
  'expand)',
  'Command',
  '─'.repeat(60),
  'Requesting permission for:',
  '   Get-ChildItem -Path "C:\\Users\\ana\\site" -Recurse | Select-Object FullName',
  'Run this command?',
  '> 1. Yes, run command',
  "  2. Yes, and always allow in this conversation for commands that start with 'Get-ChildItem -Path",
  `"C:\\Users\\ana\\site" -Recurse | ...'`,
  "  3. Yes, and always allow for commands that start with 'Get-ChildItem -Path",
  `"C:\\Users\\ana\\site" -Recurse | ...' (Persist to settings.json)`,
  '  4. No, cancel',
  '  ↑/↓ Navigate · tab Amend · ctrl+g edit/expand command',
  'esc to cancel                                                                                    Gemini 3.8 Flash · high',
];

test('o fim da conversa do agy: a última resposta do modelo, e se há pedido sem resposta', () => {
  assert.deepEqual(agyLastTurn(REAL), { text: 'ok', at: Date.parse('2026-10-02T18:20:49Z'), waitingModel: false });
  const asking = `${REAL}\n${JSON.stringify({ step_index: 2, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: '2026-10-02T18:25:00Z', content: 'e agora?' })}`;
  assert.equal(agyLastTurn(asking).waitingModel, true);
  assert.deepEqual(agyLastTurn(''), { text: null, at: null, waitingModel: false });
  assert.equal(agyLastTurn('linha quebrada\n{"type":"PLANNER_RESPONSE","source":"MODEL","content":"oi","step_index":3}').text, 'oi');
});

test('o estado e a cota do plano, como a linha de status do agy manda', () => {
  assert.equal(agyState({ agent_state: 'idle' }), 'idle');
  assert.equal(agyState({ agent_state: 'tool_use' }), 'busy');
  assert.equal(agyState({ agent_state: 'thinking', tool_confirmation_pending: true }), 'waiting');
  const q = { model: { id: 'gemini-3.8-flash' }, quota: { 'gemini-3.8-flash': { remaining_fraction: 0.73, reset_in_seconds: 3 * 3600 }, 'gemini-3.8-pro': { remaining_fraction: 0.1, reset_in_seconds: 60 } } };
  assert.deepEqual(agyWindows(q, NOW), [{ id: 'five_hour', label: '5h', used: 27, resetsAt: NOW + 3 * 3600e3 }]);
  // renova em mais de 5 h: a janela longa
  assert.equal(agyWindows({ model: { id: 'x' }, quota: { x: { remaining_fraction: 0.5, reset_time: '2026-10-05T00:00:00Z' } } }, NOW)[0].id, 'seven_day');
  assert.deepEqual(agyWindows({}, NOW), []);
});

test('a cota como o agy manda: por família, a de 5 h, a da semana e a exclusiva do Argon (igual ao Fable)', () => {
  const quota = {
    '3p-5h': { remaining_fraction: 1, reset_time: '2026-10-02T23:44:46Z', reset_in_seconds: 17971 },
    '3p-weekly': { remaining_fraction: 1, reset_time: '2026-10-09T18:44:46Z', reset_in_seconds: 604771 },
    'gemini-5h': { remaining_fraction: 0.9979953, reset_time: '2026-10-02T23:20:50Z', reset_in_seconds: 16535 },
    'gemini-weekly': { remaining_fraction: 0.99966586, reset_time: '2026-10-09T18:20:50Z', reset_in_seconds: 603335 },
    'gemini-argon-wtu-weekly': { remaining_fraction: 0.788, reset_time: '2026-10-09T14:54:46Z', reset_in_seconds: 603526 },
  };
  const gemini = { model: { id: 'Gemini 4 Argon (Medium)', display_name: 'Gemini 4 Argon (Medium)', effort: 'medium' }, plan_tier: 'Google AI Pro', email: 'ana@gmail.com', quota };
  assert.deepEqual(agyWindows(gemini, NOW), [
    { id: 'five_hour', label: '5h', used: 0.2, resetsAt: Date.parse('2026-10-02T23:20:50Z') },
    { id: 'seven_day', label: '7d', used: 0, resetsAt: Date.parse('2026-10-09T18:20:50Z') },
    { id: 'weekly_scoped', label: '7d Argon', used: 21.2, resetsAt: Date.parse('2026-10-09T14:54:46Z') },
  ]);
  // na coluna de limites do Terminus: agyAccounts
  const accts = agyAccounts([{ feed: { receivedAt: NOW, payload: gemini }, pid: 100 }], NOW);
  assert.equal(accts.length, 1);
  assert.equal(accts[0].agent, 'agy');
  assert.equal(accts[0].name, 'Antigravity');
  assert.equal(accts[0].plan, 'Google AI Pro');
  assert.equal(accts[0].windows.length, 3);
  assert.equal(accts[0].windows[2].label, '7d Argon');
  // um Claude dentro do Antigravity: as janelas dos modelos de terceiros
  const claude = { model: { id: 'Claude Sonnet 4.6 (Thinking)' }, quota: { ...quota, '3p-5h': { remaining_fraction: 0.4, reset_in_seconds: 3600 } } };
  assert.deepEqual(agyWindows(claude, NOW)[0], { id: 'five_hour', label: '5h', used: 60, resetsAt: NOW + 3600e3 });
});

test('a sessão do agy no retrato: parada com a pergunta no formato da skill, a pasta, o modelo e o contexto', () => {
  const feed = {
    receivedAt: NOW - 5000,
    payload: {
      conversation_id: '20ac8000-bb56-402d-b299-8eb388f7ad1e',
      cwd: 'C:\\Users\\ana\\site',
      workspace: { current_dir: 'C:\\Users\\ana\\site' },
      model: { id: 'gemini-3.8-flash', display_name: 'Gemini 3.8 Flash' },
      agent_state: 'idle',
      context_window: { total_input_tokens: 16000, total_output_tokens: 400, context_window_size: 1000000, used_percentage: 2 },
      quota: { 'gemini-3.8-flash': { remaining_fraction: 0.9, reset_in_seconds: 7200 } },
      plan_tier: 'pro',
      vcs: { type: 'git', branch: 'main', dirty: true },
    },
  };
  const text = 'Pronto.\n\n**Perguntas para você:**\n1. Posso publicar? (escolha uma)\n   - a) Sim — publico\n   - b) Não\n\n[//]: # (terminus:responder)';
  const s = agySession({ feed, pid: 4242, last: { text, at: NOW - 6000, waitingModel: false } }, NOW);
  assert.equal(s.agent, 'agy');
  assert.equal(s.id, '20ac8000-bb56-402d-b299-8eb388f7ad1e');
  assert.equal(s.name, 'site');
  assert.equal(s.state, 'idle');
  assert.equal(s.model.label, 'Gemini 3.8 Flash');
  assert.equal(s.model.family, 'haiku');
  assert.equal(s.ctx.pct, 2);
  assert.equal(s.git.branch, 'main');
  assert.equal(s.pending.kind, 'reply');
  assert.equal(s.pending.questions[0].question, 'Posso publicar?');
  assert.equal(s.agentLimits.windows[0].used, 10);
  // pedindo permissão: o cartão diz para responder no terminal dele
  const w = agySession({ feed: { ...feed, payload: { ...feed.payload, tool_confirmation_pending: true } }, pid: 4242, last: null }, NOW);
  assert.equal(w.state, 'waiting');
  assert.equal(w.pending.kind, 'permission');
  // modelos com (auto) ou (default) limpos
  const autoFeed = { ...feed, payload: { ...feed.payload, model: { id: 'gemini-2.5-pro', display_name: 'Gemini 2.5 Pro (auto)' } } };
  assert.equal(agySession({ feed: autoFeed, pid: 4242, last: null }, NOW).model.label, 'Gemini 2.5 Pro');
  const defFeed = { ...feed, payload: { ...feed.payload, model: { id: 'claude-3.7-sonnet', display_name: 'Claude 3.7 Sonnet (default)' } } };
  assert.equal(agySession({ feed: defFeed, pid: 4242, last: null }, NOW).model.label, 'Claude 3.7 Sonnet');
});

test('a caixa do prompt do agy: vazia, com texto (quebrado em duas linhas) ou fora da tela', () => {
  assert.equal(agyPromptEmpty([...BANNER, RULE, '>', RULE, ...FOOT]), true);
  assert.equal(agyPromptEmpty([...BANNER, RULE, '> Teste do Terminus. Responda exatamente com estas tres linhas', '  vazia, terceira linha', RULE, ...FOOT]), false);
  // trabalhando: a conversa acima tem "> pedido" depois de uma régua curta, mas a caixa é a de baixo
  assert.equal(agyPromptEmpty([...BANNER, '─'.repeat(60), '> o pedido de antes', '  ok', RULE, '>', RULE, '  ● [15:47:43] Get-ChildItem … running', RULE, 'esc to cancel']), true);
  // pedindo permissão: "> 1. Yes" não é a caixa
  assert.equal(agyPromptEmpty(PERM), null);
  assert.equal(agyPromptEmpty(null), null);
});

test('o pedido de permissão do agy na tela: o comando, as quatro opções inteiras e as teclas de cada uma', () => {
  const p = agyPermissionFromScreen(PERM);
  assert.equal(p.title, 'Run this command?');
  assert.equal(p.tool, 'Bash');
  assert.equal(p.detail, 'Get-ChildItem -Path "C:\\Users\\ana\\site" -Recurse | Select-Object FullName');
  assert.deepEqual(
    p.options.map((o) => o.label),
    [
      'Yes, run command',
      `Yes, and always allow in this conversation for commands that start with 'Get-ChildItem -Path "C:\\Users\\ana\\site" -Recurse | ...'`,
      `Yes, and always allow for commands that start with 'Get-ChildItem -Path "C:\\Users\\ana\\site" -Recurse | ...' (Persist to settings.json)`,
      'No, cancel',
    ],
  );
  assert.equal(p.cursor, 0);
  assert.deepEqual(agyPermissionSteps(p, 0), [{ key: 'enter', wait: 600 }]);
  assert.deepEqual(agyPermissionSteps(p, 3), [{ key: 'down', wait: 150 }, { key: 'down', wait: 150 }, { key: 'down', wait: 150 }, { key: 'enter', wait: 600 }]);
  // o cursor já em outra opção (a pessoa mexeu): sobe
  const moved = agyPermissionFromScreen(PERM.map((l) => (l === '> 1. Yes, run command' ? '  1. Yes, run command' : l === '  4. No, cancel' ? '> 4. No, cancel' : l)));
  assert.equal(moved.cursor, 3);
  assert.deepEqual(agyPermissionSteps(moved, 0).map((x) => x.key), ['up', 'up', 'up', 'enter']);
  // o mesmo pedido: a mesma chave (o cartão não pisca quando o cursor anda)
  assert.equal(moved.sig, p.sig);
  assert.equal(agyPermissionSteps(p, 9), null);
  assert.equal(agyPermissionFromScreen([...BANNER, RULE, '>', RULE, ...FOOT]), null);
  // no cartão: o pedido com as opções, e a chave muda com o pedido
  const feed = { receivedAt: NOW, payload: { conversation_id: 'f7875943-c460-46d6-8429-254bd37dbf43', cwd: 'C:\\Users\\ana', agent_state: 'tool_use', tool_confirmation_pending: true } };
  const s = agySession({ feed, pid: 4564, last: null, perm: p }, NOW);
  assert.equal(s.pending.kind, 'permission');
  assert.equal(s.pending.key, `agy:f7875943-c460-46d6-8429-254bd37dbf43:perm:${p.sig}`);
  assert.equal(s.pending.options.length, 4);
  assert.equal(s.pending.tool, 'Bash');
});
