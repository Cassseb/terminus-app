// Terminus: de onde o mod lê e onde grava. As pastas são as do Terminus em Electron (dirsFor, trazido
// dele em lib/paths.js, sem mudar) ou as próprias do app (o `dataDir` do config.json, nas provas e na
// CI), conforme o modo (mode.js). Aqui também mora o endereço do correio: a conta do `relayAddress`
// do Electron (relay-host.mjs), ou o `relay` do config.
//
// O mod não tem variáveis de ambiente nem `os`: o que o Electron lê de lá chega por parâmetro.
//   home       a pasta de casa (`home()` do app)
//   env        opcional: LOCALAPPDATA, APPDATA, XDG_STATE_HOME (sem ele, as pastas saem do `home`)
//   claudeDir  opcional: o ~/.claude, se o dono usa outro (CLAUDE_CONFIG_DIR)
//   user       o nome do usuário do sistema (o Windows o usa no nome do canal); sem ele, o último
//              trecho do `home`, que quase sempre é o mesmo
//   uid, tmpdir  só no Mac e no Linux (o soquete fica em <tmpdir>/terminus-<uid>/relay.sock)

import { dirsFor } from './lib/paths.js';

/** O sistema, pela pasta de casa (a mesma conta do io.js de antes). */
export function platformOf(home) {
  const h = String(home ?? '');
  if (/^[A-Za-z]:[\\/]/.test(h) || h.startsWith('\\\\')) return 'win32';
  return h.startsWith('/Users/') ? 'darwin' : 'linux';
}

/** O limite do caminho de um soquete Unix. */
export const SOCKET_LIMIT = 104;

export function createPaths({ home, env = {}, claudeDir = null, user = null, uid = null, tmpdir = null } = {}) {
  const platform = platformOf(home);
  const windows = platform === 'win32';
  const sep = windows ? '\\' : '/';
  const join = (...parts) => parts.join(sep);
  const claude = claudeDir || join(home, '.claude');
  // o `dataDir` do ambiente não conta: as pastas do Electron são as do sistema (o dataDir próprio vem do config)
  const { TERMINUS_DATA_DIR, ZNOTCH_DATA_DIR, ...clean } = env ?? {};
  const electron = dirsFor(platform, clean, home);

  /** A árvore de arquivos para um par de pastas { data, state } (o do Electron ou o próprio). */
  function tree(dirs) {
    const { data, state } = dirs;
    return {
      dataDir: data,
      stateDir: state,
      // o que o painel (fases 1 e 2) lê: os mesmos nomes de antes
      feeds: join(data, 'feed'),
      assistant: join(data, 'assistant'),
      ledger: join(data, 'ledger.json'),
      electronState: join(state, 'state.json'),
      sessions: join(claude, 'sessions'),
      projects: join(claude, 'projects'),
      claudeJson: claudeDir ? join(claude, '.claude.json') : join(home, '.claude.json'),
      claudeSettings: join(claude, 'settings.json'),
      // S8: a credencial do Claude Code (o `credentialsFile` do paths.mjs do Electron), só LIDA, e só no dono, pela
      // consulta de uso (units/usage-core.js); no Mac ela fica no Keychain e este arquivo pode não existir
      credentials: join(claude, '.credentials.json'),
      // a skill das perguntas que o Terminus instala (o lembrete do formato só vale com ela)
      skill: join(claude, 'skills', 'terminus-perguntas', 'SKILL.md'),
      // o que as fases 3, 4 e 6 leem (e, sendo o dono, gravam): os nomes e as pastas do Electron
      log: join(state, 'run.log'),
      automations: join(state, 'automations.json'),
      relay: join(data, 'relay.json'),
      roles: join(data, 'papeis'),
      personas: join(data, 'personas'),
      contexts: join(data, 'contextos'),
      leaderRequests: join(data, 'pedidos-do-lider.json'),
      assistantFile: join(data, 'assistant', 'assistant.json'),
      attachments: join(data, 'attachments'),
    };
  }

  /** O endereço do canal do Electron: a mesma conta do `relayAddress` dele (relay-host.mjs). */
  function electronAddress() {
    if (windows) {
      const name = user || String(home).split(/[\\/]/).filter(Boolean).pop() || 'u';
      return `\\\\.\\pipe\\terminus-relay-${(name || 'u').replace(/[^\w.-]/g, '_')}`;
    }
    return join(tmpdir || '/tmp', `terminus-${uid ?? 'u'}`, 'relay.sock');
  }

  return {
    platform,
    windows,
    join,
    /** O config do app novo: <casa do app>/terminus/config.json. */
    configFile: (appHome) => join(appHome, 'terminus', 'config.json'),
    /** As pastas do Terminus em Electron: { data, state }. */
    electron,
    /** Os arquivos para o modo (o retrato de decideMode); sem modo, os do Electron. */
    forMode: (decision) => tree(decision?.dirs === 'own' && decision.dataDir ? { data: decision.dataDir, state: decision.stateDir || decision.dataDir } : electron),
    /**
     * O canal do correio para o modo: nenhum, o `relay` do config (provas) ou o endereço do Electron
     * (a aposentadoria). `error` quando falta o que o endereço pede ou ele passa do limite do soquete.
     * @returns {{ channel: 'none' | 'config' | 'electron', address: string | null, error?: string }}
     */
    channel(decision) {
      const channel = decision?.channel ?? 'none';
      if (channel === 'none') return { channel, address: null };
      if (channel === 'config') return decision.relay ? { channel, address: decision.relay } : { channel, address: null, error: 'o config.json não tem o `relay` da prova' };
      const address = electronAddress();
      if (!windows && [...address].length > SOCKET_LIMIT) return { channel, address, error: `o endereço do canal passa de ${SOCKET_LIMIT} caracteres` };
      return { channel, address };
    },
    electronAddress,
  };
}
