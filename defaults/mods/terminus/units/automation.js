// Terminus · a parte `automation` (pacote G1): o motor das automações (gatilhos, grupos, a fila de ações) e o `svc.groupOf`; no espelho, um motor só de leitura.
// Esqueleto do F1: o G1 preenche. O contrato das partes está em units.js.
export default {
  name: "automation",
  pkg: "G1",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(_svc) {},
};
