// Terminus: o modo do app novo, a tabela da seção 3.1 do desenho (fases 3, 4 e 6). Função pura: quem
// chama (o serviço, a cada tique) lê o config.json e diz se o Terminus em Electron está aberto; aqui só
// se decide quem é o dono dos arquivos e do canal do correio. Um segundo escritor nos arquivos do
// Electron (automations.json, relay.json, papeis/) perderia dados; por isso, com o Electron aberto, o
// novo só lê.
//
//   config: { authority, dataDir, stateDir, relay, test, ... } ou null (sem config.json)
//   electronOpen: true | false | null (null = ainda não sei; vale como aberto, nunca vira dono por engano)
//
// As linhas (a 1ª que casa vale):
//
//   linha            quando                                           modo   pastas   canal
//   own-dir          dataDir próprio no config (provas, CI)           owner  own      config (o `relay` dele, nunca o do Electron)
//   adopted          authority "app" e o Electron fechado             owner  electron electron (o mesmo endereço dele)
//   electron-back    authority "app" e o Electron abriu de novo       mirror electron nenhum, e fecha o canal na hora (com aviso)
//   parked           sem authority e o Electron fechado               parked electron nenhum; mostra o último estado, nada roda
//   electron-open    sem authority e o Electron aberto (ou incerto)   mirror electron nenhum

/** O que cada linha liga. */
const ROWS = {
  'own-dir': { mode: 'owner', dirs: 'own', reads: true, writes: true, engine: true, executor: true, editable: true, channel: 'config' },
  adopted: { mode: 'owner', dirs: 'electron', reads: true, writes: true, engine: true, executor: true, editable: true, channel: 'electron' },
  'electron-back': { mode: 'mirror', dirs: 'electron', reads: true, writes: false, engine: false, executor: true, editable: false, channel: 'none' },
  parked: { mode: 'parked', dirs: 'electron', reads: true, writes: false, engine: false, executor: false, editable: false, channel: 'none' },
  'electron-open': { mode: 'mirror', dirs: 'electron', reads: true, writes: false, engine: false, executor: true, editable: false, channel: 'none' },
};

/** As linhas, na ordem em que se avaliam (para a documentação e para os testes). */
export const MODE_ROWS = Object.keys(ROWS);

const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** O texto do config.json como objeto; null quando falta, não é JSON ou não é um objeto (vale como "sem config"). */
export function parseConfig(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const c = JSON.parse(raw.replace(/^﻿/, ''));
    return c && typeof c === 'object' && !Array.isArray(c) ? c : null;
  } catch {
    return null;
  }
}

/**
 * @param {{ config?: any, electronOpen?: boolean | null }} [o]
 * @returns {{
 *   row: string, mode: 'owner' | 'mirror' | 'parked', dirs: 'own' | 'electron',
 *   dataDir: string | null, stateDir: string | null,
 *   reads: boolean, writes: boolean, engine: boolean, executor: boolean, editable: boolean,
 *   channel: 'none' | 'config' | 'electron', relay: string | null, closeChannel: boolean,
 *   notice: 'electron-back' | null, test: boolean,
 * }}
 */
export function decideMode({ config = null, electronOpen = null } = {}) {
  const cfg = config && typeof config === 'object' ? config : null;
  const dataDir = text(cfg?.dataDir);
  let row;
  if (dataDir) row = 'own-dir';
  else if (cfg?.authority === 'app') row = electronOpen === false ? 'adopted' : 'electron-back';
  else row = electronOpen === false ? 'parked' : 'electron-open';
  const own = row === 'own-dir';
  return {
    row,
    ...ROWS[row],
    dataDir: own ? dataDir : null,
    stateDir: own ? text(cfg?.stateDir) ?? dataDir : null,
    // o canal de uma prova é o do config; sem ele, a prova fica sem correio (nunca cai no do Electron)
    relay: own ? text(cfg?.relay) : null,
    closeChannel: row === 'electron-back',
    // o aviso só quando o Electron realmente voltou, não enquanto não se sabe
    notice: row === 'electron-back' && electronOpen === true ? 'electron-back' : null,
    test: own && cfg?.test === true,
  };
}

/** Dois retratos do modo são o mesmo (para o serviço só reagir a uma troca). */
export function sameMode(a, b) {
  return Boolean(a && b) && a.row === b.row && a.dataDir === b.dataDir && a.stateDir === b.stateDir && a.relay === b.relay && a.notice === b.notice && a.test === b.test;
}
