// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/agents/opencode.mjs, 915b00b), sem mudar a lógica.
// Só as funções puras (pickOpencode), literais: o resto do arquivo usa Node (crypto, fs e path: o plugin, os arquivos dele e a caixa de pedidos) e não vem para cá.
// Com as constantes do topo que elas usam (IDLE_HIDE_MS), também literais.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.

// sessão parada há mais que isto, noutra que não a última do processo, sai da lista
const IDLE_HIDE_MS = 30 * 60 * 1000;

/** A escolha de readOpencodeFeeds, pura (ver lá). */
export function pickOpencode(all, now) {
  const latest = new Map();
  for (const o of all) {
    const cur = latest.get(o.pid);
    if (!cur || (o.updatedAt ?? 0) > (cur.updatedAt ?? 0)) latest.set(o.pid, o);
  }
  return all.filter((o) => latest.get(o.pid) === o || o.status !== 'idle' || o.question || o.permission || now - (o.updatedAt ?? 0) < IDLE_HIDE_MS);
}
