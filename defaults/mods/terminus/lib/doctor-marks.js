// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/agents/opencode.mjs, 915b00b), sem mudar a lógica.
// Só as constantes do topo (PLUGIN_MARK, OLD_PLUGIN_MARK, PLUGIN_VERSION), literais: o resto do arquivo usa Node (crypto, fs e path: o plugin, os arquivos dele e a caixa de pedidos) e não vem para cá.
// Terminus: S5: só as marcas do plugin do OpenCode, que o doutor (lib/doctor.js) usa para reconhecer o que é do Terminus; o plugin em si (opencodePlugin) é um texto com node:fs e process dentro, que a trava de lib/ não aceita, e não vem.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.

export const PLUGIN_MARK = 'Terminus — mostra as sessões deste OpenCode no notch';

/** a marca do plugin até a 0.2.31, com o nome antigo */
export const OLD_PLUGIN_MARK = 'ZNotch — mostra as sessões deste OpenCode no notch';

export const PLUGIN_VERSION = 2;
