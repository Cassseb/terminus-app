// Terminus: o modo do app novo (defaults/mods/terminus/mode.js): a tabela da seção 3.1 do desenho.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideMode, parseConfig, sameMode, MODE_ROWS } from '../defaults/mods/terminus/mode.js';

const pick = (d) => [d.row, d.mode, d.dirs, d.channel];

test('Electron aberto e sem pasta própria: espelho, lê os dados do Electron e não grava nem abre canal', () => {
  const d = decideMode({ config: null, electronOpen: true });
  assert.deepEqual(pick(d), ['electron-open', 'mirror', 'electron', 'none']);
  assert.deepEqual([d.reads, d.writes, d.engine, d.executor, d.editable], [true, false, false, true, false]);
  assert.equal(d.relay, null);
  assert.equal(d.closeChannel, false);
  // um config sem authority nem dataDir não muda nada
  assert.deepEqual(pick(decideMode({ config: { test: true }, electronOpen: true })), ['electron-open', 'mirror', 'electron', 'none']);
  assert.deepEqual(pick(decideMode({ config: { authority: 'electron' }, electronOpen: true })), ['electron-open', 'mirror', 'electron', 'none']);
});

test('dataDir próprio (provas, CI): dono, com o relay do config — com o Electron aberto ou fechado', () => {
  const config = { dataDir: 'C:\\prova4\\dados', stateDir: 'C:\\prova4\\estado', relay: '\\\\.\\pipe\\terminus-relay-prova4', test: true };
  for (const electronOpen of [true, false, null]) {
    const d = decideMode({ config, electronOpen });
    assert.deepEqual(pick(d), ['own-dir', 'owner', 'own', 'config']);
    assert.deepEqual([d.reads, d.writes, d.engine, d.executor, d.editable], [true, true, true, true, true]);
    assert.equal(d.dataDir, 'C:\\prova4\\dados');
    assert.equal(d.stateDir, 'C:\\prova4\\estado');
    assert.equal(d.relay, '\\\\.\\pipe\\terminus-relay-prova4');
    assert.equal(d.test, true);
    assert.equal(d.notice, null);
  }
  // sem stateDir, tudo na pasta de dados (como o TERMINUS_DATA_DIR do Electron)
  assert.equal(decideMode({ config: { dataDir: '/p/dados' }, electronOpen: true }).stateDir, '/p/dados');
  // o dataDir vale mais que a authority "app"
  assert.equal(decideMode({ config: { dataDir: '/p/dados', authority: 'app' }, electronOpen: false }).row, 'own-dir');
  // sem `relay` no config, a prova fica sem correio: nunca cai no canal do Electron
  const noRelay = decideMode({ config: { dataDir: '/p/dados' }, electronOpen: true });
  assert.deepEqual([noRelay.channel, noRelay.relay], ['config', null]);
  // `test` só vale numa pasta própria, e só com true
  assert.equal(decideMode({ config: { dataDir: '/p', test: 'sim' }, electronOpen: true }).test, false);
  assert.equal(decideMode({ config: { authority: 'app', test: true }, electronOpen: false }).test, false);
  // um dataDir em branco não conta
  assert.equal(decideMode({ config: { dataDir: '   ' }, electronOpen: true }).row, 'electron-open');
});

test('authority "app" e o Electron fechado (aposentadoria): dono, as pastas do Electron adotadas, o mesmo endereço', () => {
  const d = decideMode({ config: { authority: 'app', retiredAt: 1 }, electronOpen: false });
  assert.deepEqual(pick(d), ['adopted', 'owner', 'electron', 'electron']);
  assert.deepEqual([d.reads, d.writes, d.engine, d.executor, d.editable], [true, true, true, true, true]);
  assert.equal(d.dataDir, null, 'as pastas são as do Electron (paths.js as acha)');
  assert.equal(d.relay, null);
  assert.equal(d.closeChannel, false);
});

test('authority "app" e o Electron abriu de novo: espelho com aviso, e o canal fecha na hora', () => {
  const d = decideMode({ config: { authority: 'app' }, electronOpen: true });
  assert.deepEqual(pick(d), ['electron-back', 'mirror', 'electron', 'none']);
  assert.deepEqual([d.reads, d.writes, d.engine, d.executor, d.editable], [true, false, false, true, false]);
  assert.equal(d.closeChannel, true);
  assert.equal(d.notice, 'electron-back');
  // sem saber ainda se o Electron está aberto, nunca vira dono: espelho, fecha o canal, sem aviso falso
  const unknown = decideMode({ config: { authority: 'app' }, electronOpen: null });
  assert.deepEqual([unknown.row, unknown.closeChannel, unknown.notice], ['electron-back', true, null]);
  assert.equal(decideMode({ config: { authority: 'app' } }).mode, 'mirror');
});

test('sem config.json e o Electron fechado (antes da aposentadoria): espelho parado, nada roda', () => {
  for (const config of [null, undefined, {}, 'lixo', []]) {
    const d = decideMode({ config, electronOpen: false });
    assert.deepEqual(pick(d), ['parked', 'parked', 'electron', 'none']);
    assert.deepEqual([d.reads, d.writes, d.engine, d.executor, d.editable], [true, false, false, false, false]);
  }
});

test('as cinco linhas, na ordem da tabela, e sem argumentos vale o espelho (não sei se o Electron está aberto)', () => {
  assert.deepEqual(MODE_ROWS, ['own-dir', 'adopted', 'electron-back', 'parked', 'electron-open']);
  assert.equal(decideMode().row, 'electron-open');
  assert.equal(decideMode({}).mode, 'mirror');
});

test('só o dono grava: nenhuma linha de espelho escreve ou liga o motor', () => {
  for (const row of MODE_ROWS) {
    const d = decideMode(
      {
        'own-dir': { config: { dataDir: '/p' }, electronOpen: true },
        adopted: { config: { authority: 'app' }, electronOpen: false },
        'electron-back': { config: { authority: 'app' }, electronOpen: true },
        parked: { config: null, electronOpen: false },
        'electron-open': { config: null, electronOpen: true },
      }[row],
    );
    assert.equal(d.row, row);
    assert.equal(d.writes, d.mode === 'owner');
    assert.equal(d.engine, d.mode === 'owner');
    assert.equal(d.editable, d.mode === 'owner');
    assert.equal(d.channel !== 'none', d.mode === 'owner');
  }
});

test('parseConfig: JSON de objeto vale; o resto vale como sem config', () => {
  assert.deepEqual(parseConfig('{"authority":"app"}'), { authority: 'app' });
  assert.deepEqual(parseConfig('\uFEFF{"dataDir":"/p"}'), { dataDir: '/p' });
  for (const bad of [null, undefined, '', '  ', 'não é json', '[1]', '3', 'null']) assert.equal(parseConfig(bad), null);
});

test('sameMode: o serviço só reage a uma troca de verdade', () => {
  const a = decideMode({ config: { authority: 'app' }, electronOpen: false });
  assert.equal(sameMode(a, decideMode({ config: { authority: 'app' }, electronOpen: false })), true);
  assert.equal(sameMode(a, decideMode({ config: { authority: 'app' }, electronOpen: true })), false);
  assert.equal(sameMode(null, a), false);
});
