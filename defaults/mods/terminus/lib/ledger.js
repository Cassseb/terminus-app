// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/ledger.mjs, 915b00b), sem mudar a lógica.
// Só as funções puras (priceFor, costOf, parseLine), literais: o resto do arquivo usa Node (fs, path e readline: listar e ler os transcripts (listTranscripts e a classe Ledger)) e não vem para cá.
// Com as constantes do topo que elas usam (KEEP_MS, PRICES, DEFAULT_PRICE), também literais.
// Terminus: S8: a varredura (o listTranscripts e a classe Ledger, com a leitura incremental de cada transcript, o prune e o toJSON) roda em Rust, src/terminus_ledger.rs (ledgerPass), com as mesmas regras: 1,4 GB de transcripts não cabem no QuickJS. Aqui ficam as contas que ela segue (o preço, o custo, a linha), e terminus-tests/ledger-fixture.test.mjs prende o Rust e o Electron ao mesmo resultado.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.

export const KEEP_MS = 8 * 24 * 3600 * 1000;

// $ por milhão de tokens (tabela da Anthropic de 24/09/2026). Só a proporção
// entre modelos importa aqui. A escrita de cache de 1 h custa 2× a entrada; a
// de 5 min, 1,25×.
const PRICES = [
  [/fable|mythos/, { in: 10, out: 50, read: 0.25 }],
  [/opus-5-5/, { in: 4, out: 20, read: 0.2 }],
  [/opus/, { in: 5, out: 25, read: 0.5 }],
  [/sonnet-5/, { in: 2, out: 10, read: 0.2 }],
  [/sonnet/, { in: 3, out: 15, read: 0.3 }],
  [/haiku/, { in: 1, out: 5, read: 0.1 }],
];

const DEFAULT_PRICE = { in: 4, out: 20, read: 0.2 };

/** @param {string | undefined} model */
export function priceFor(model) {
  const m = String(model || '').toLowerCase();
  for (const [re, p] of PRICES) if (re.test(m)) return p;
  return DEFAULT_PRICE;
}

/**
 * Custo em dólares de uma resposta.
 * @param {string | undefined} model
 * @param {any} u message.usage
 */
export function costOf(model, u) {
  if (!u) return 0;
  const p = priceFor(model);
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const cc = u.cache_creation;
  const write1h = cc ? n(cc.ephemeral_1h_input_tokens) : 0;
  const write5m = cc ? n(cc.ephemeral_5m_input_tokens) : n(u.cache_creation_input_tokens);
  // Sem o detalhe por TTL, toda escrita conta como a de 5 min.
  const writeRest = cc ? Math.max(0, n(u.cache_creation_input_tokens) - write1h - write5m) : 0;
  return (
    (n(u.input_tokens) * p.in +
      n(u.output_tokens) * p.out +
      write1h * p.in * 2 +
      (write5m + writeRest) * p.in * 1.25 +
      n(u.cache_read_input_tokens) * p.read) /
    1e6
  );
}

/**
 * Uma linha do transcript → o que interessa dela, ou null. A triagem por
 * substring vem antes do JSON.parse: a maioria das linhas não é resposta.
 * @param {string} line
 */
export function parseLine(line) {
  if (line.indexOf('"type":"assistant"') < 0 || line.indexOf('"usage"') < 0) return null;
  let o;
  try {
    o = JSON.parse(line);
  } catch {
    return null;
  }
  const m = o?.message;
  if (o?.type !== 'assistant' || !m?.usage || !m.id) return null;
  const ts = Date.parse(o.timestamp);
  if (!Number.isFinite(ts)) return null;
  return { msgId: m.id, sessionId: o.sessionId || null, ts, cost: costOf(m.model, m.usage) };
}
