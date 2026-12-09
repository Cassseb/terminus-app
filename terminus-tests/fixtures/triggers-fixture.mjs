// Terminus: o retrato de mentira dos gatilhos (pacote T1) — as sessões, os grupos, as janelas dos limites e os
// rascunhos do editor que o terminus-tests/triggers-screen.test.mjs confere. Os textos esperados (a frase de cada
// rascunho e o "já bate agora") foram gerados com o automation.mjs do Terminus em Electron (c2601d8), replicando o
// TriggersScreen.tsx (o toPayload, o sufixo e o hitsNow), e estão no teste: a tela nova tem de dar o mesmo.
export const NOW = Date.UTC(2026, 11, 9, 15, 0, 0);

export function fixture() {
  const now = NOW;
  const sessions = [
    { id: 's1', name: 'berger02', peer: 'berger02', state: 'busy', since: now - 600_000, ctx: { pct: 86 }, cost: { usd: 31.5 }, effort: 'medium', feedAt: now - 5_000, where: { terminal: 't1' } },
    { id: 's2', name: 'frzpayv3', peer: 'frzpayv3', state: 'waiting', since: now - 14 * 60_000, ctx: { pct: 42 }, cost: { usd: 4.2 }, effort: 'xhigh', feedAt: now - 5_000, where: { terminal: 't2' } },
    { id: 's3', name: 'notas', peer: null, state: 'idle', since: now - 3_600_000, ctx: { pct: 91 }, cost: { usd: 12 }, effort: 'high', feedAt: now - 5_000, where: {} },
    { id: 's4', name: 'codex-a', peer: null, agent: 'codex', state: 'idle', since: now - 60_000, ctx: { pct: 95 }, feedAt: now - 5_000, where: { terminal: 't4' } },
  ];
  const groups = [{ id: 'g1', name: 'Pagamentos', color: 'teal', leader: 's1', members: [{ sessionId: 's1', peer: 'berger02' }, { sessionId: 's2', peer: 'frzpayv3' }] }];
  const reset5 = now + 2 * 3_600_000;
  const resetW = now + 3 * 86_400_000;
  const windows = [
    { id: 'five_hour', label: 'Sessão 5h', used: 92, resetsAt: reset5 },
    { id: 'seven_day', label: 'Semana', used: 55, resetsAt: resetW },
    { id: 'fable_7d', label: 'Fable 7d', used: 81, resetsAt: resetW },
  ];
  const snap = { sessions, limits: { windows, stale: false }, automation: { groups } };
  const drafts = [
    { metric: 'ctx', threshold: '80', actionKind: 'command', command: '/compact', auto: true },
    { metric: 'ctx', threshold: '80', actionKind: 'command', command: '/compact', auto: false },
    { metric: 'ctx', threshold: '85', actionKind: 'text', text: 'Salve o que aprendeu no MEMORIA.md', auto: true, scope: { kind: 'group', groupId: 'g1' } },
    { metric: 'ctx', threshold: '80', actionKind: 'notify', auto: false, except: ['s3'] },
    { metric: 'ctx', threshold: '40', actionKind: 'effort', effort: 'high', onlyLower: true, auto: true },
    { metric: 'ctx', threshold: '40', actionKind: 'effort', effort: 'high', onlyLower: false, auto: false },
    { metric: 'five', threshold: '90', actionKind: 'model', model: 'sonnet', auto: false },
    { metric: 'five', threshold: '90', actionKind: 'model', model: 'opus', modelEffort: 'max', auto: true },
    { metric: 'five', threshold: '90', actionKind: 'notify', auto: false },
    { metric: 'week', threshold: '80', actionKind: 'mode', mode: 'plan', auto: true, scope: { kind: 'session', peer: 'frzpayv3' } },
    { metric: 'pace_week', threshold: '100', actionKind: 'notify', auto: false },
    { metric: 'pace_five', threshold: '100', actionKind: 'model', model: 'haiku', auto: false },
    { metric: 'limit', windowId: 'fable_7d', threshold: '80', actionKind: 'notify', auto: false },
    { metric: 'limit', windowId: 'fable_7d', threshold: '80', actionKind: 'model', model: 'sonnet', modelEffort: 'high', auto: true },
    { metric: 'cost', threshold: '20', actionKind: 'notify', auto: false },
    { metric: 'cost', threshold: '2,5', actionKind: 'command', command: '/clear', auto: true, scope: { kind: 'session', peer: 'berger02' } },
    { metric: 'waiting', threshold: '10', actionKind: 'notify', auto: false },
    { metric: 'waiting', threshold: '10', actionKind: 'text', text: 'continue', auto: false, scope: { kind: 'session', peer: 'sumiu' } },
    { metric: 'ctx', threshold: '0', actionKind: 'command', command: '/compact', auto: true },
    { metric: 'ctx', threshold: 'abc', actionKind: 'notify', auto: false },
  ];
  return { snap, groups, now, drafts };
}
