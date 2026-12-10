// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/main/ledger.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
// Terminus: só os testes das contas (costOf, parseLine): os da leitura incremental usam a classe Ledger, com fs, que no app é o Rust (src/terminus_ledger.rs) — os mesmos casos estão nos testes de lá (cargo test) e em terminus-tests/ledger-fixture.test.mjs. O `NOW` e a `line` vêm de terminus-tests/ledger-data.mjs, iguais aos de lá.
import test from 'node:test';
import assert from 'node:assert/strict';
import { costOf, parseLine } from '../../defaults/mods/terminus/lib/ledger.js';
import { NOW, line } from '../ledger-data.mjs';

test('custo pesa cada tipo de token pelo preço do modelo', () => {
  // Opus 5.5: $4 entrada, $20 saída, $0,20 leitura de cache; escrita 1h = 2× entrada
  const c = costOf('claude-opus-5-5', {
    input_tokens: 1_000_000,
    output_tokens: 1_000_000,
    cache_read_input_tokens: 1_000_000,
    cache_creation_input_tokens: 1_000_000,
    cache_creation: { ephemeral_1h_input_tokens: 1_000_000, ephemeral_5m_input_tokens: 0 },
  });
  assert.equal(Math.round(c * 100) / 100, 4 + 20 + 0.2 + 8);
  assert.ok(costOf('claude-fable-5-1', { output_tokens: 1000 }) > costOf('claude-sonnet-5', { output_tokens: 1000 }));
});

test('só resposta com usage vira registro', () => {
  assert.equal(parseLine('{"type":"user","message":{}}'), null);
  assert.equal(parseLine('{"type":"assistant","message":{"id":"m"}}'), null);
  const r = parseLine(line('m1', 's1', NOW, { output_tokens: 10 }));
  assert.equal(r.msgId, 'm1');
  assert.equal(r.sessionId, 's1');
  assert.equal(r.ts, NOW);
});
