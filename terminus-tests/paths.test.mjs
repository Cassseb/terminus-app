// Terminus: as pastas e o endereço do correio (defaults/mods/terminus/paths.js e lib/paths.js, o dirsFor do Electron).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirsFor, envVar } from '../defaults/mods/terminus/lib/paths.js';
import { createPaths, platformOf } from '../defaults/mods/terminus/paths.js';
import { decideMode } from '../defaults/mods/terminus/mode.js';

const WIN = 'C:\\Users\\ana';

test('dirsFor (trazido do Electron): as pastas de cada sistema e o TERMINUS_DATA_DIR', () => {
  assert.deepEqual(dirsFor('win32', {}, WIN), { data: `${WIN}\\AppData\\Local\\Terminus`, state: `${WIN}\\AppData\\Roaming\\Terminus` });
  assert.deepEqual(dirsFor('win32', { LOCALAPPDATA: 'D:\\L', APPDATA: 'D:\\R' }, WIN), { data: 'D:\\L\\Terminus', state: 'D:\\R\\Terminus' });
  const mac = '/Users/ana/Library/Application Support/Terminus';
  assert.deepEqual(dirsFor('darwin', {}, '/Users/ana'), { data: mac, state: mac });
  assert.deepEqual(dirsFor('linux', {}, '/home/ana'), { data: '/home/ana/.local/state/terminus', state: '/home/ana/.local/state/terminus' });
  assert.deepEqual(dirsFor('linux', { XDG_STATE_HOME: '/x/state' }, '/home/ana'), { data: '/x/state/terminus', state: '/x/state/terminus' });
  assert.deepEqual(dirsFor('win32', { TERMINUS_DATA_DIR: 'C:\\prova' }, WIN), { data: 'C:\\prova', state: 'C:\\prova' });
  assert.deepEqual(dirsFor('linux', { ZNOTCH_DATA_DIR: '/antiga' }, '/home/ana'), { data: '/antiga', state: '/antiga' });
  assert.equal(envVar('NO_MIGRATE', { ZNOTCH_NO_MIGRATE: '1' }), '1');
  assert.equal(envVar('NO_MIGRATE', { TERMINUS_NO_MIGRATE: '2', ZNOTCH_NO_MIGRATE: '1' }), '2');
});

test('o sistema, pela pasta de casa', () => {
  assert.equal(platformOf(WIN), 'win32');
  assert.equal(platformOf('\\\\srv\\home\\ana'), 'win32');
  assert.equal(platformOf('/Users/ana'), 'darwin');
  assert.equal(platformOf('/home/ana'), 'linux');
});

test('Windows: os mesmos caminhos que o io.js sempre leu, e os do Electron para as fases 3, 4 e 6', () => {
  const p = createPaths({ home: WIN }).forMode(null);
  const data = `${WIN}\\AppData\\Local\\Terminus`;
  const state = `${WIN}\\AppData\\Roaming\\Terminus`;
  assert.deepEqual(
    { feeds: p.feeds, assistant: p.assistant, sessions: p.sessions, projects: p.projects, claudeJson: p.claudeJson, claudeSettings: p.claudeSettings, electronState: p.electronState, ledger: p.ledger, skill: p.skill },
    {
      feeds: `${data}\\feed`,
      assistant: `${data}\\assistant`,
      sessions: `${WIN}\\.claude\\sessions`,
      projects: `${WIN}\\.claude\\projects`,
      claudeJson: `${WIN}\\.claude.json`,
      claudeSettings: `${WIN}\\.claude\\settings.json`,
      electronState: `${state}\\state.json`,
      ledger: `${data}\\ledger.json`,
      skill: `${WIN}\\.claude\\skills\\terminus-perguntas\\SKILL.md`,
    },
  );
  // onde o Electron guarda cada coisa: automations.json no estado (APPDATA); o resto nos dados (LOCALAPPDATA)
  assert.equal(p.automations, `${state}\\automations.json`);
  assert.equal(p.relay, `${data}\\relay.json`);
  assert.equal(p.roles, `${data}\\papeis`);
  assert.equal(p.personas, `${data}\\personas`);
  assert.equal(p.contexts, `${data}\\contextos`);
  assert.equal(p.leaderRequests, `${data}\\pedidos-do-lider.json`);
  assert.equal(p.assistantFile, `${data}\\assistant\\assistant.json`);
  assert.equal(p.attachments, `${data}\\attachments`);
  assert.equal(p.log, `${state}\\run.log`);
  // S8: a credencial do Claude Code (o credentialsFile do Electron), lida só pela consulta de uso, no dono
  assert.equal(p.credentials, `${WIN}\\.claude\\.credentials.json`);
  assert.equal(createPaths({ home: WIN, claudeDir: 'D:\\cc' }).forMode(null).credentials, 'D:\\cc\\.credentials.json');
});

test('Mac e Linux', () => {
  const mac = createPaths({ home: '/Users/ana' }).forMode(null);
  assert.equal(mac.electronState, '/Users/ana/Library/Application Support/Terminus/state.json');
  assert.equal(mac.automations, '/Users/ana/Library/Application Support/Terminus/automations.json');
  assert.equal(mac.sessions, '/Users/ana/.claude/sessions');
  const linux = createPaths({ home: '/home/ana' }).forMode(null);
  assert.equal(linux.feeds, '/home/ana/.local/state/terminus/feed');
  assert.equal(linux.claudeJson, '/home/ana/.claude.json');
});

test('o dataDir próprio do config.json manda nas pastas de dados e de estado; o do ambiente não conta para as do Electron', () => {
  const own = decideMode({ config: { dataDir: 'C:\\p4\\dados', stateDir: 'C:\\p4\\estado', relay: 'X' }, electronOpen: true });
  const p = createPaths({ home: WIN }).forMode(own);
  assert.equal(p.feeds, 'C:\\p4\\dados\\feed');
  assert.equal(p.relay, 'C:\\p4\\dados\\relay.json');
  assert.equal(p.automations, 'C:\\p4\\estado\\automations.json');
  assert.equal(p.electronState, 'C:\\p4\\estado\\state.json');
  assert.equal(p.sessions, `${WIN}\\.claude\\sessions`, 'o ~/.claude continua o do dono');
  const withEnv = createPaths({ home: WIN, env: { TERMINUS_DATA_DIR: 'C:\\outra', LOCALAPPDATA: 'D:\\L' } });
  assert.equal(withEnv.electron.data, 'D:\\L\\Terminus');
  // aposentadoria: as pastas do Electron, adotadas
  assert.equal(createPaths({ home: WIN }).forMode(decideMode({ config: { authority: 'app' }, electronOpen: false })).relay, `${WIN}\\AppData\\Local\\Terminus\\relay.json`);
});

test('CLAUDE_CONFIG_DIR (claudeDir): o .claude.json fica dentro dele, como no Electron', () => {
  const p = createPaths({ home: WIN, claudeDir: 'D:\\cfg' }).forMode(null);
  assert.equal(p.sessions, 'D:\\cfg\\sessions');
  assert.equal(p.claudeJson, 'D:\\cfg\\.claude.json');
});

test('o config fica em <casa do app>/terminus/config.json', () => {
  assert.equal(createPaths({ home: WIN }).configFile(`${WIN}\\.config\\herdr-app`), `${WIN}\\.config\\herdr-app\\terminus\\config.json`);
});

test('o endereço do correio: nenhum, o do config (provas) ou a conta do relayAddress do Electron', () => {
  const win = createPaths({ home: WIN });
  assert.deepEqual(win.channel(decideMode({ config: null, electronOpen: true })), { channel: 'none', address: null });
  const prova = decideMode({ config: { dataDir: 'C:\\p', relay: '\\\\.\\pipe\\terminus-relay-prova4' }, electronOpen: true });
  assert.deepEqual(win.channel(prova), { channel: 'config', address: '\\\\.\\pipe\\terminus-relay-prova4' });
  assert.match(win.channel(decideMode({ config: { dataDir: 'C:\\p' }, electronOpen: true })).error, /relay/);
  const retired = decideMode({ config: { authority: 'app' }, electronOpen: false });
  assert.deepEqual(win.channel(retired), { channel: 'electron', address: '\\\\.\\pipe\\terminus-relay-ana' });
  // o usuário do sistema, quando a pasta de casa tem outro nome; [^\w.-] vira _
  assert.equal(createPaths({ home: WIN, user: 'Ana Souza' }).channel(retired).address, '\\\\.\\pipe\\terminus-relay-Ana_Souza');
  assert.equal(createPaths({ home: WIN, user: 'a.b-c_d' }).channel(retired).address, '\\\\.\\pipe\\terminus-relay-a.b-c_d');
  // Mac e Linux: <tmpdir>/terminus-<uid>/relay.sock
  const mac = createPaths({ home: '/Users/ana', uid: 501, tmpdir: '/var/folders/ab/xyz/T' });
  assert.deepEqual(mac.channel(retired), { channel: 'electron', address: '/var/folders/ab/xyz/T/terminus-501/relay.sock' });
  assert.equal(createPaths({ home: '/home/ana', uid: 1000 }).channel(retired).address, '/tmp/terminus-1000/relay.sock');
  // o soquete Unix tem limite de 104
  const long = createPaths({ home: '/Users/ana', uid: 501, tmpdir: `/var/${'x'.repeat(100)}` }).channel(retired);
  assert.match(long.error, /104/);
});
