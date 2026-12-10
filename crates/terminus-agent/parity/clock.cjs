// O lado do Node nas provas de paridade da S6b (`node --require clock.cjs`): o mesmo relógio fixo e o mesmo
// servidor do status da Anthropic que o terminus-agent usa nelas.
// - TERMINUS_AGENT_TEST_NOW (ms): o Date.now() e o new Date() sem argumentos dão esse instante (as horas, os
//   gradientes e os prazos saem iguais byte a byte nos dois lados);
// - TERMINUS_AGENT_TEST_STATUS_API: o fetch do status.claude.com vai a esse endereço (o servidor da prova).
'use strict';

const fixed = Number(process.env.TERMINUS_AGENT_TEST_NOW);
if (process.env.TERMINUS_AGENT_TEST_NOW && Number.isFinite(fixed)) {
  const Real = Date;
  class Fixed extends Real {
    constructor(...args) {
      super(...(args.length ? args : [fixed]));
    }
    static now() {
      return fixed;
    }
  }
  globalThis.Date = Fixed;
}

const api = process.env.TERMINUS_AGENT_TEST_STATUS_API;
if (api && typeof globalThis.fetch === 'function') {
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => real(String(url) === 'https://status.claude.com/api/v2/summary.json' ? api : url, init);
}
