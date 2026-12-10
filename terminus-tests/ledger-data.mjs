// Terminus (S8): os dados de exemplo dos testes do livro-razão do Electron (src/main/ledger.test.mjs), os mesmos
// de lá: o instante e a linha de transcript. A receita do recopiador (lib/SOURCES.json) copia só blocos `test(...)`
// e declarações de uma linha; a `line` de lá tem duas, e vem daqui (terminus-tests/electron/ledger.test.mjs a importa).

export const NOW = Date.UTC(2026, 8, 24, 13, 0, 0);
export const line = (id, sid, ts, usage, model = 'claude-opus-5-5') =>
  JSON.stringify({ type: 'assistant', sessionId: sid, timestamp: new Date(ts).toISOString(), message: { id, model, usage } });
