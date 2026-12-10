// A paridade do terminus-agent com os scripts do Terminus em Electron (S6a):
// as mesmas entradas no .cjs original (Node) e no binário, e as saídas
// comparadas byte a byte — o stdout, o código de saída, o stop.log (sem a hora
// de cada linha) e as linhas que o canal do correio recebeu (sem o pid, que é
// de cada processo). A statusline, a corrente e a linha do agy (S6b) estão em
// statusline.mjs: o stdout, o código, o retrato e o cache do status.
//
//   node crates/terminus-agent/parity/run.mjs target/debug/terminus-agent[.exe]
//   node crates/terminus-agent/parity/run.mjs --node   (o Node dos dois lados: confere o próprio roteiro)
//
// As cópias em electron/ são as do Electron (SOURCES.json, travadas pelo sha256).
// O canal é sempre um da prova (TERMINUS_RELAY): o do Electron nunca é usado.
//
// Uma diferença de propósito: o mcp-server.cjs junta a resposta do canal pedaço por pedaço
// (`buf += d`), e um caractere de vários bytes partido entre dois pedaços vira "��" (no Mac, onde
// os pedaços do soquete são menores, acontece com uma resposta grande acentuada). O binário lê a
// linha inteira e entrega o texto certo: aqui a resposta grande comparada é ASCII, e a acentuada
// é conferida só no binário (sem U+FFFD).
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { statuslineParity } from './statusline.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const electron = path.join(here, 'electron');
const arg = process.argv[2];
if (!arg) {
  console.error('uso: node run.mjs <terminus-agent> | --node');
  process.exit(2);
}
const selfTest = arg === '--node';
const agentBin = selfTest ? null : path.resolve(arg);
const SCRIPTS = { mcp: path.join(electron, 'mcp-server.cjs'), role: path.join(electron, 'terminus-role.cjs'), stop: path.join(electron, 'terminus-stop.cjs') };
/** [programa, argumentos] de cada lado */
const SIDES = {
  node: (which, rest = []) => [process.execPath, [SCRIPTS[which], ...rest]],
  agent: (which, rest = []) => (selfTest ? SIDES.node(which, rest) : [agentBin, which === 'mcp' ? ['mcp', ...rest] : ['hook', which, ...rest]]),
};

let passes = 0;
let fails = 0;
function check(name, ok, detail) {
  if (ok) passes++;
  else {
    fails++;
    console.log(`FALHOU: ${name}${detail ? `\n  ${detail}` : ''}`);
  }
}
const show = (b, at) => JSON.stringify((b.length > 1600 ? b.subarray(Math.max(0, at - 300), at + 300) : b).toString('utf8'));
function same(name, a, b) {
  const x = Buffer.isBuffer(a) ? a : Buffer.from(String(a ?? ''));
  const y = Buffer.isBuffer(b) ? b : Buffer.from(String(b ?? ''));
  if (x.equals(y)) return void passes++;
  fails++;
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  console.log(`DIFERENTE: ${name} (no byte ${i}; ${x.length} e ${y.length} bytes)\n  node : ${show(x, i)}\n  agent: ${show(y, i)}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) return false;
    await sleep(20);
  }
  return true;
}

// ---- as cópias são as do Electron ----
const sources = JSON.parse(fs.readFileSync(path.join(electron, 'SOURCES.json'), 'utf8'));
for (const [name, s] of Object.entries(sources.files)) {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(electron, name))).digest('hex');
  check(`a cópia ${name} é a do Electron ${sources.electron.commit.slice(0, 7)}`, sha === s.sha256, `${sha} ≠ ${s.sha256}`);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'terminus-agent-paridade-'));
// sem o que o ambiente desta máquina diria por eles
const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(TERMINUS_|ZNOTCH_|CLAUDE|XDG_STATE_HOME$)/i.test(k)));
const env = (extra) => {
  const e = { ...baseEnv };
  for (const [k, v] of Object.entries(extra)) {
    for (const have of Object.keys(e)) if (have.toUpperCase() === k.toUpperCase()) delete e[have];
    if (v != null) e[k] = v;
  }
  return e;
};
function runOnce(side, which, rest, { input = '', env: e, cwd = root }) {
  const [cmd, args] = SIDES[side](which, rest);
  const r = spawnSync(cmd, args, { input: Buffer.from(input, 'utf8'), env: e, cwd, timeout: 30_000, windowsHide: true });
  return { out: r.stdout ?? Buffer.alloc(0), code: r.status, err: r.stderr?.toString() ?? '', error: r.error };
}

// ---- hook role ----
const ROLE_FILES = {
  'sess-1.json': JSON.stringify({ v: 1, role: 'member', group: 'Orion', me: 'front', leader: 'orion-lider', leaderOnline: true, card: '[Terminus · o seu papel] Você é MEMBRO\nlinha 2 ✓', line: '[Terminus] Você é membro' }),
  '123.json': JSON.stringify({ v: 1, card: 'número', line: 'n' }),
  'true.json': JSON.stringify({ v: 1, card: 'verdade', line: 'v' }),
  'ab.json': JSON.stringify({ v: 1, card: 'lista', line: 'l' }),
  'objectObject.json': JSON.stringify({ v: 1, card: 'objeto', line: 'o' }),
  'sess1.json': JSON.stringify({ v: 1, card: 'sem espaço', line: '' }),
  'v2.json': JSON.stringify({ v: 2, card: 'v2', line: 'v2' }),
  'vtexto.json': JSON.stringify({ v: '1', card: 'vtexto', line: 'vtexto' }),
  'vfloat.json': '{"v":1.0,"card":"vfloat","line":"vfloat"}',
  'quebrado.json': '{"v":1,"card":',
  'bom.json': '\uFEFF{"v":1,"card":"bom","line":"bom"}',
  'num.json': '{"v":1,"card":42.50,"line":0}',
  'obj.json': '{"v":1,"card":{"a":1},"line":[1,null,[2,"x"],true]}',
  'raiz.json': '[{"v":1,"card":"x"}]',
  'surrogate.json': '{"v":1,"card":"a\\ud800b","line":"\\ud83d\\ude00 \\udc00"}',
  'grande.json': JSON.stringify({ v: 1, card: `${'ação '.repeat(30000)}\nfim`, line: 'g' }),
  'crlf.json': '{"v":1,\r\n"card":"crlf\\r\\nlinha","line":"\\u2028"}\r\n',
  'nulo.json': 'null',
};
const roleDir = path.join(root, 'papeis-dados');
fs.mkdirSync(path.join(roleDir, 'papeis'), { recursive: true });
for (const [f, text] of Object.entries(ROLE_FILES)) fs.writeFileSync(path.join(roleDir, 'papeis', f), text);
const sid = (s) => JSON.stringify({ session_id: s, hook_event_name: 'SessionStart' });
const ROLE_INPUTS = [
  ['sess-1', sid('sess-1')],
  ['sem id', '{}'],
  ['../../etc', sid('../../etc')],
  ['número', '{"session_id":123}'],
  ['true', '{"session_id":true}'],
  ['lista', '{"session_id":["a","b"]}'],
  ['objeto', '{"session_id":{"x":1}}'],
  ['com espaço', sid('sess 1')],
  ['zero', '{"session_id":0}'],
  ['false', '{"session_id":false}'],
  ...['v2', 'vtexto', 'vfloat', 'quebrado', 'bom', 'num', 'obj', 'raiz', 'surrogate', 'grande', 'crlf', 'nulo', 'nao-existe'].map((s) => [s, sid(s)]),
  ['stdin vazio', ''],
  ['stdin inválido', '{oi'],
  ['stdin null', 'null'],
  ['stdin número', '7'],
  ['stdin com BOM', `\uFEFF${sid('sess-1')}`],
  ['stdin com espaços', `  ${sid('sess-1')}  \r\n`],
];
const roleEnv = env({ TERMINUS_DATA_DIR: roleDir, CLAUDE_CODE_ENTRYPOINT: 'cli' });
function rolePair(name, rest, input, e) {
  const a = runOnce('node', 'role', rest, { input, env: e });
  const b = runOnce('agent', 'role', rest, { input, env: e });
  same(`role ${name}: stdout`, a.out, b.out);
  check(`role ${name}: código de saída`, a.code === b.code, `${a.code} ≠ ${b.code} ${b.err}`);
  return a;
}
for (const mode of [['start'], ['prompt'], [], ['outro']]) for (const [name, input] of ROLE_INPUTS) rolePair(`${mode[0] ?? '(sem modo)'} ${name}`, mode, input, roleEnv);
const card = rolePair('o cartão', ['start'], sid('sess-1'), roleEnv);
check('role: o cartão sai mesmo', card.out.toString() === `${JSON.parse(ROLE_FILES['sess-1.json']).card}\n`, card.out.toString());
for (const entry of ['sdk-cli', 'SDK-ts', 'sdk', 'sd']) rolePair(`CLAUDE_CODE_ENTRYPOINT=${entry}`, ['start'], sid('sess-1'), env({ TERMINUS_DATA_DIR: roleDir, CLAUDE_CODE_ENTRYPOINT: entry }));
rolePair('ZNOTCH_DATA_DIR', ['prompt'], sid('sess-1'), env({ ZNOTCH_DATA_DIR: roleDir }));
rolePair('TERMINUS_DATA_DIR vazio', ['prompt'], sid('sess-1'), env({ TERMINUS_DATA_DIR: '', ZNOTCH_DATA_DIR: roleDir }));
{
  // a pasta padrão de cada sistema, numa casa falsa
  const home = path.join(root, 'casa');
  const base = process.platform === 'win32' ? path.join(home, 'AppData', 'Local', 'Terminus') : process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support', 'Terminus') : path.join(home, '.local', 'state', 'terminus');
  fs.mkdirSync(path.join(base, 'papeis'), { recursive: true });
  fs.copyFileSync(path.join(roleDir, 'papeis', 'sess-1.json'), path.join(base, 'papeis', 'sess-1.json'));
  const e = process.platform === 'win32' ? env({ USERPROFILE: home, LOCALAPPDATA: null }) : env({ HOME: home });
  const r = rolePair('a pasta padrão (pela casa)', ['prompt'], sid('sess-1'), e);
  check('role: a pasta padrão acha o papel', r.out.toString() === '[Terminus] Você é membro\n', r.out.toString());
  if (process.platform === 'win32') rolePair('o LOCALAPPDATA', ['start'], sid('sess-1'), env({ LOCALAPPDATA: path.join(home, 'AppData', 'Local') }));
  if (process.platform === 'linux') rolePair('o XDG_STATE_HOME', ['start'], sid('sess-1'), env({ XDG_STATE_HOME: path.join(home, '.local', 'state') }));
}

// ---- hook stop ----
const user = (content, extra = {}) => ({ type: 'user', message: { role: 'user', content }, ...extra });
const asst = (id, blocks, extra = {}) => ({ type: 'assistant', message: { id, role: 'assistant', content: blocks }, ...extra });
const text = (t) => ({ type: 'text', text: t });
const tool = () => ({ type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'ls' } });
const result = () => user([{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok' }]);
const jsonl = (entries, sep = '\n') => entries.map((e) => (typeof e === 'string' ? e : JSON.stringify(e))).join(sep) + sep;

const E = {
  pronto: 'Feito.\n\n[ ](terminus:pronto)',
  responder: 'Pronto.\n\n**Perguntas para você:**\n1. Posso publicar? (escolha uma)\n   - a) Sim\n   - b) Não\n\n[ ](terminus:responder)',
  comentario: 'ok\n\n[//]: # (terminus:pronto)',
  comentarioHtml: 'ok\n\n<!--\tterminus:responder  -->\t \n',
  semMarca: 'Terminei e publiquei.',
  marcaNoMeio: 'Terminei. [ ](terminus:pronto) e mais texto',
  semBloco: 'Quer que eu publique?\n\n[ ](terminus:responder)',
  semItens: '**Perguntas para você:**\nveja abaixo\n\n[ ](terminus:responder)',
  naoPerguntas: '**Perguntas para você:**\n1. Publicar agora.\n\n[ ](terminus:responder)',
  perguntaSolta: 'Fiz a mudança. Quer que eu publique?\n\n[ ](terminus:pronto)',
  perguntaNegrito: 'Fiz. **Publico?** \n\n[ ](terminus:pronto)',
  perguntaEstrela: 'Pode? *\n\n[ ](terminus:pronto)',
  blocoComPronto: '**Perguntas para você:**\n1. Posso?\n\n[ ](terminus:pronto)',
  marcaNoCodigo: 'Exemplo:\n```\n[ ](terminus:pronto)\n```',
  fenceAberto: 'ok\n```\n[ ](terminus:pronto)',
  tilFence: '~~~\nquer?\n~~~\nok\n[ ](terminus:pronto)',
  citacao: 'Citação:\n> quer mesmo?\n\n[ ](terminus:pronto)',
  tabela: '| coluna? |\n\n[ ](terminus:pronto)',
  semResposta: 'No response requested.',
  semRespostaMaiusc: '  NO RESPONSE REQUESTED  ',
  semRespostaMais: 'No response requested. Ok',
  maiusculas: '**PERGUNTAS PARA VOCÊ**\n  12) Sim ou não?\n<!-- terminus:responder -->',
  semAcento: '**Perguntas para voce:**\n1) Pode?\n\n[ ](terminus:responder)',
  doisPontosFora: '**Perguntas para você**:\n1. Pode?\n\n[ ](terminus:responder)',
  itemSemEspaco: '**Perguntas para você:**\n1.Pode?\n\n[ ](terminus:responder)',
  itemSoNumero: '**Perguntas para você:**\n1. \n2.  ?\n\n[ ](terminus:responder)',
  crlf: 'Feito.\r\n\r\n**Perguntas para você:**\r\n1. Pode?\r\n\r\n[ ](terminus:responder)\r\n',
  espacosJs: '\u00a0Feito.\u2028\n\n[ ](terminus:pronto)\u3000\ufeff',
  nel: 'Feito.\n\n[ ](terminus:pronto)\u0085',
  espacoMarca: 'ok\n\n[//]:\t#   (terminus:responder)',
  duasMarcas: 'ok\n[ ](terminus:pronto) [ ](terminus:pronto)',
  marcaErrada: 'ok\n[ ](terminus:Pronto)',
  emoji: 'Feito 😀?\n\n[ ](terminus:pronto)',
  maiusculaAcento: '**Perguntas para vocÊ:**\n1. Ok?\n\n[ ](terminus:responder)',
  vazio: '',
  soEspacos: '   \n  ',
};
const ask = '**Perguntas para você:**\n1. Posso? (escolha uma)\n   - a) Sim\n\n[ ](terminus:responder)';
const peer = '[Terminus · mensagem de @orion-lider (Claude Code), grupo “Orion”] faça o front';
const member = { v: 1, role: 'member', group: 'Orion', me: 'front', leader: 'orion-lider', leaderOnline: true, card: 'c', line: 'l' };
const roleOf = (o) => ({ 'sess-m.json': JSON.stringify({ ...member, ...o }) });
const T = '$T';
const filler = Array.from({ length: 900 }, (_, i) => (i % 2 ? asst(`f${i}`, [text(`ação ${'ã'.repeat(300)} ${i}`)]) : user(`pedido ${i} ${'ç'.repeat(200)}`)));

/** { name, input (objeto, com $T para a conversa; ou texto cru), transcript, roles, log, env } */
const STOP = [
  ...Object.entries(E).map(([k, t]) => ({ name: `fim ${k}`, input: { session_id: 'abcdefghijkl', last_assistant_message: t } })),
  { name: 'Electron: a pergunta solta pela conversa', input: { session_id: 'abc12345', transcript_path: T, stop_hook_active: false }, transcript: [user('oi'), asst('a', [text('Terminei. Quer que eu publique?')])] },
  { name: 'stop_hook_active', input: { transcript_path: T, stop_hook_active: true }, transcript: [user('oi'), asst('a', [text('Terminei.')])] },
  { name: 'stop_hook_active "false" (texto)', input: { transcript_path: T, stop_hook_active: 'false' }, transcript: [user('oi'), asst('a', [text('Terminei.')])] },
  { name: 'stop_hook_active 0', input: { transcript_path: T, stop_hook_active: 0 }, transcript: [user('oi'), asst('a', [text('Terminei.')])] },
  { name: 'claude -p (sdk-cli)', input: { transcript_path: T }, transcript: [user('oi'), asst('a', [text('Terminei.')])], env: { CLAUDE_CODE_ENTRYPOINT: 'sdk-cli' } },
  { name: 'no padrão pela conversa', input: { transcript_path: T }, transcript: [user('oi'), asst('a', [text('Feito.\n\n[ ](terminus:pronto)')])] },
  { name: 'a última mensagem em pedaços', input: { session_id: 's', transcript_path: T }, transcript: [user('publique'), asst('m1', [text('Vou publicar.'), tool()]), result(), asst('m2', [text('Publicado.')]), asst('m2', [text('  '), text('Quer mais?')])] },
  { name: 'subagente e erro da API no fim', input: { transcript_path: T }, transcript: [user('x'), asst('m1', [text('Sem marca.')]), asst('m9', [text('[ ](terminus:pronto)')], { isSidechain: true }), asst('m8', [text('[ ](terminus:pronto)')], { isApiErrorMessage: true })] },
  { name: 'ids null e ausente', input: { transcript_path: T }, transcript: [user('x'), asst(null, [text('um')]), { type: 'assistant', message: { content: [text('dois')] } }] },
  { name: 'ids objeto', input: { transcript_path: T }, transcript: [user('x'), asst({ a: 1 }, [text('um')]), asst({ a: 1 }, [text('dois')])] },
  { name: 'ids número', input: { transcript_path: T }, transcript: [user('x'), asst(1, [text('um')]), asst(1.0, [text('dois\n[ ](terminus:pronto)')])] },
  { name: 'linhas estranhas', input: { transcript_path: T }, transcript: [user('x'), asst('a', [text('Feito?')]), '0', '1', '"texto"', 'null', '[]', '{quebrado', '', '   ', 'true', '{"type":"assistant"}'] },
  { name: 'text que é número (o script lança)', input: { session_id: 'x', transcript_path: T }, transcript: [user('x'), asst('a', [text('ok'), { type: 'text', text: 5 }])] },
  { name: 'text que é objeto (o script lança)', input: { session_id: 'x', transcript_path: T }, transcript: [user('x'), asst('a', [{ type: 'text', text: { a: 1 } }])] },
  { name: 'text null', input: { transcript_path: T }, transcript: [user('x'), asst('a', [{ type: 'text', text: null }, text('Sem marca')])] },
  { name: 'content em texto', input: { transcript_path: T }, transcript: [user('x'), { type: 'assistant', message: { id: 'a', content: 'só texto' } }] },
  { name: 'message ausente', input: { transcript_path: T }, transcript: [user('x'), { type: 'assistant' }, asst('b', [text('Sem marca')])] },
  { name: 'conversa com CRLF', input: { transcript_path: T }, transcript: [user('x'), asst('a', [text('Feito?')])], sep: '\r\n' },
  { name: 'conversa grande (o fim de 384 KB)', input: { session_id: 'grande', transcript_path: T }, transcript: [...filler, user('fim'), asst('z', [text('Terminei sem marca')])] },
  { name: 'conversa grande no padrão', input: { transcript_path: T }, transcript: [...filler, user('fim'), asst('z', [text(E.pronto)])] },
  { name: 'uma linha só maior que 384 KB', input: { transcript_path: T }, transcript: [asst('z', [text(`${'é'.repeat(250_000)}\nsem marca`)])] },
  { name: 'meio surrogate na conversa', input: { transcript_path: T }, transcript: [user('x'), '{"type":"assistant","message":{"id":"a","content":[{"type":"text","text":"Pode?\\ud83d\\n\\n[ ](terminus:pronto)"}]}}'] },
  { name: 'meio surrogate sem marca', input: { session_id: 'a\ud800bcdefghij', transcript_path: T }, transcript: [user('x'), '{"type":"assistant","message":{"id":"a","content":[{"type":"text","text":"x\\udc00"}]}}'] },
  { name: 'arquivo que não existe', input: { transcript_path: path.join(root, 'nao-existe.jsonl') } },
  { name: 'a conversa é uma pasta', input: { transcript_path: root } },
  { name: 'transcript_path número', input: { transcript_path: 5 } },
  { name: 'transcript_path vazio', input: { transcript_path: '' } },
  { name: 'last_assistant_message número', input: { last_assistant_message: 5, transcript_path: T }, transcript: [user('x'), asst('a', [text('Sem marca')])] },
  { name: 'last_assistant_message só espaços', input: { last_assistant_message: ' \u00a0\n', transcript_path: T }, transcript: [user('x'), asst('a', [text('Sem marca')])] },
  // o membro que pergunta ao dono
  { name: 'membro: pergunta depois do líder', input: { session_id: 'sess-m', transcript_path: T }, transcript: [user(peer), asst('a', [text(ask)])], roles: roleOf({}) },
  { name: 'membro: o dono falou direto', input: { session_id: 'sess-m', transcript_path: T }, transcript: [user('qual o status do front?'), asst('a', [text(ask)])], roles: roleOf({}) },
  { name: 'membro: o líder fechado', input: { session_id: 'sess-m', transcript_path: T }, transcript: [user(peer), asst('a', [text(ask)])], roles: roleOf({ leaderOnline: false }) },
  { name: 'o líder pergunta', input: { session_id: 'sess-m', transcript_path: T }, transcript: [user(peer), asst('a', [text(ask)])], roles: roleOf({ role: 'leader' }) },
  { name: 'membro: sem a conversa (o script lança)', input: { session_id: 'sess-m', last_assistant_message: ask, transcript_path: path.join(root, 'nao-existe.jsonl') }, roles: roleOf({}) },
  { name: 'membro: sem transcript_path', input: { session_id: 'sess-m', last_assistant_message: ask }, roles: roleOf({}) },
  { name: 'membro: <cross-session-message> em blocos', input: { session_id: 'sess-m', transcript_path: T }, transcript: [user([text('  <cross-session-message from="x">'), { type: 'image' }, text('oi')]), asst('a', [text(ask)])], roles: roleOf({}) },
  { name: 'membro: sem grupo', input: { session_id: 'sess-m', transcript_path: T }, transcript: [user(peer), asst('a', [text(ask)])], roles: roleOf({ group: undefined }) },
  { name: 'membro: grupo número', input: { session_id: 'sess-m', transcript_path: T }, transcript: [user(peer), asst('a', [text(ask)])], roles: roleOf({ group: 7, leader: ['a', 'b'] }) },
  { name: 'membro: fora do padrão', input: { session_id: 'sess-m', transcript_path: T }, transcript: [user(peer), asst('a', [text('sem marca')])], roles: roleOf({}) },
  { name: 'membro: depois de ferramentas', input: { session_id: 'sess-m', transcript_path: T }, transcript: [user(peer), asst('x', [tool()]), result(), asst('y', [text(ask)])], roles: roleOf({}) },
  { name: 'membro: [Terminus] colado', input: { session_id: 'sess-m', transcript_path: T }, transcript: [user('[Terminusx] oi'), asst('a', [text(ask)])], roles: roleOf({}) },
  // o começo do id no stop.log
  ...[['emoji', 'a😀😀😀😀b'], ['número', 12345678901234], ['zero', 0], ['objeto', { a: 1 }], ['lista', [1, [2, 3]]], ['curto', 'ab']].map(([n, s]) => ({ name: `session_id ${n}`, input: { session_id: s, last_assistant_message: E.semMarca } })),
  { name: 'sem session_id', input: { last_assistant_message: E.semMarca } },
  // o stop.log: grande recomeça, pequeno cresce
  { name: 'stop.log maior que 200 KB', input: { session_id: 'log', last_assistant_message: E.semMarca }, log: 'x'.repeat(210 * 1024) },
  { name: 'stop.log pequeno', input: { session_id: 'log', last_assistant_message: E.semMarca }, log: '2026-01-01T00:00:00.000Z velho a linha de antes\n' },
  // o stdin
  ...[['vazio', ''], ['null', 'null'], ['lista', '[]'], ['número', '5'], ['inválido', '{oi'], ['texto', '"texto"'], ['BOM', `\uFEFF{"last_assistant_message":"sem marca"}`], ['com espaços', ' {"last_assistant_message":"sem marca"} \r\n']].map(([n, s]) => ({ name: `stdin ${n}`, input: s })),
];

const stopRoot = path.join(root, 'stop');
STOP.forEach((c, i) => {
  const dir = path.join(stopRoot, String(i));
  fs.mkdirSync(dir, { recursive: true });
  const tpath = path.join(dir, 't.jsonl');
  if (c.transcript) fs.writeFileSync(tpath, jsonl(c.transcript, c.sep));
  const input = typeof c.input === 'string' ? c.input : JSON.stringify(c.input).replace(/"\$T"/g, JSON.stringify(tpath));
  const outs = {};
  for (const side of ['node', 'agent']) {
    const data = path.join(dir, side);
    fs.mkdirSync(path.join(data, 'papeis'), { recursive: true });
    for (const [f, t] of Object.entries(c.roles ?? {})) fs.writeFileSync(path.join(data, 'papeis', f), t);
    if (c.log != null) {
      fs.mkdirSync(path.join(data, 'hooks'), { recursive: true });
      fs.writeFileSync(path.join(data, 'hooks', 'stop.log'), c.log);
    }
    const r = runOnce(side, 'stop', [], { input, env: env({ TERMINUS_DATA_DIR: data, CLAUDE_CODE_ENTRYPOINT: 'cli', ...c.env }) });
    let log = null;
    try {
      log = fs.readFileSync(path.join(data, 'hooks', 'stop.log'));
    } catch {}
    outs[side] = { ...r, log };
  }
  const { node: a, agent: b } = outs;
  same(`stop ${c.name}: stdout`, a.out, b.out);
  check(`stop ${c.name}: código de saída`, a.code === b.code, `${a.code} ≠ ${b.code} ${b.err}`);
  const stamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z /gm;
  const norm = (l) => (l == null ? '(sem stop.log)' : Buffer.from(l.toString('utf8').replace(stamp, '<hora> ')));
  same(`stop ${c.name}: stop.log`, norm(a.log), norm(b.log));
  if (b.log) check(`stop ${c.name}: a hora do stop.log`, /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z [^\n]*\n$/.test(b.log.toString('utf8')), b.log.toString('utf8').slice(-200));
});
{
  // o que o Electron já provava: fora do padrão cobra, no padrão nada
  const r = runOnce('agent', 'stop', [], { input: JSON.stringify({ session_id: 'abc12345', last_assistant_message: 'Terminei.' }), env: env({ TERMINUS_DATA_DIR: path.join(root, 'prova-stop'), CLAUDE_CODE_ENTRYPOINT: 'cli' }) });
  let out = null;
  try {
    out = JSON.parse(r.out.toString());
  } catch {}
  check('stop: fora do padrão devolve o block', out?.decision === 'block' && /fora do padrão do Terminus/.test(out.reason), r.out.toString());
}

// ---- mcp ----
const J = (o) => `${JSON.stringify(o)}\n`;
const call = (id, name, args) => J({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
const RELAY = process.platform === 'win32' ? `\\\\.\\pipe\\terminus-relay-paridade-${process.pid}` : path.join(root, 'relay.sock');
const NOBODY = process.platform === 'win32' ? `\\\\.\\pipe\\terminus-relay-paridade-ninguem-${process.pid}` : path.join(root, 'ninguem.sock');

/** Um canal de teste como o do Terminus: uma linha de ida, uma de volta; o caso vem em args.case. */
function answer(c, req) {
  const kase = String(req?.args?.case ?? '');
  const send = (o) => {
    try {
      c.end(typeof o === 'string' ? o : `${JSON.stringify(o)}\n`);
    } catch {}
  };
  const slow = /^lento:(\d+)/.exec(kase);
  if (slow) return void setTimeout(() => send({ ok: true, text: `devagar: ${req.op}` }), Number(slow[1]));
  switch (kase) {
    case 'erro':
      return send({ error: 'recusada: não há @ninguem no grupo' });
    case 'lixo':
      return send('isto não é json\n');
    case 'fecha':
      return c.end();
    case 'nulo':
      return send('null\n');
    case 'lista':
      return send('[1,2]\n');
    case 'sem-ok':
      return send({ text: 'sem o ok' });
    case 'texto-num':
      return send({ ok: 1, text: 42.5 });
    case 'texto-null':
      return send({ ok: true, text: null, error: 'o erro no lugar' });
    case 'unicode':
      return send({ ok: true, text: 'ação 😀 \u2028 \u0001 "aspas" \\ barra\n' });
    case 'grande':
      return send({ ok: true, text: 'abc'.repeat(20000) });
    case 'grande-acento':
      return send({ ok: true, text: 'é'.repeat(40000) });
    case 'texto-obj':
      return send('{"ok":true,"text":{"b":1,"10":2,"a":[1.5,1e21,-0.0,12345678901234567890]}}\n');
    case 'duas-linhas':
      return send(`${JSON.stringify({ ok: true, text: 'a primeira' })}\n${JSON.stringify({ ok: true, text: 'a segunda' })}\n`);
    case 'crlf':
      return send(`${JSON.stringify({ ok: true, text: 'com cr' })}\r\n`);
    default:
      return send({ ok: true, text: `eco ${req?.op}: ${JSON.stringify(req?.args)}` });
  }
}
async function relayServer(address) {
  const seen = [];
  const server = net.createServer((c) => {
    let buf = '';
    c.setEncoding('utf8');
    c.on('error', () => {});
    c.on('data', (d) => {
      buf += d;
      const i = buf.indexOf('\n');
      if (i < 0) return;
      const line = buf.slice(0, i);
      buf = '';
      seen.push(line);
      let req = null;
      try {
        req = JSON.parse(line);
      } catch {}
      answer(c, req);
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(address, resolve);
  });
  return { seen, close: () => new Promise((r) => server.close(() => r())) };
}

const SESSION = [
  { write: J({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'paridade', version: '0' } } }), expect: 1 },
  { write: J({ jsonrpc: '2.0', method: 'notifications/initialized' }), expect: 0 },
  { write: J({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }), expect: 1 },
  { write: J({ jsonrpc: '2.0', id: 'p', method: 'ping' }), expect: 1 },
  { write: J({ jsonrpc: '2.0', id: 2, method: 'resources/list' }) + J({ jsonrpc: '2.0', id: 3, method: 'prompts/list' }), expect: 2 },
  // num pedaço só: o "JSON inválido" sai antes das respostas imediatas (as microtarefas do Node)
  { write: `${J({ jsonrpc: '2.0', id: 10, method: 'ping' })}{isto não é json\n\n   \r\n${JSON.stringify({ jsonrpc: '2.0', id: 11, method: 'ping' })}\r\n`, expect: 3 },
  {
    write:
      J({ jsonrpc: '2.0', id: 12, method: 'nada/disso' }) +
      J({ jsonrpc: '2.0', method: 'nada/disso' }) +
      J({ jsonrpc: '2.0', id: 13, method: 5 }) +
      J({ jsonrpc: '2.0', id: null, method: 'ping' }) +
      J({ jsonrpc: '2.0', id: false, method: 'ping' }) +
      '{"jsonrpc":"2.0","id":{"a":1,"0":"z"},"method":"ping"}\n' +
      '{"jsonrpc":"2.0","id":1.0,"method":"ping"}\n' +
      '{"jsonrpc":"2.0","id":12345678901234567890,"method":"ping"}\n' +
      J({ id: 14 }) +
      'null\n[1,2]\n"texto"\n7\n',
    expect: 7,
  },
  { write: J({ jsonrpc: '2.0', id: 20, method: 'initialize', params: { protocolVersion: '1999-01-01' } }) + J({ jsonrpc: '2.0', id: 21, method: 'initialize', params: 'texto' }) + J({ jsonrpc: '2.0', id: 22, method: 'initialize' }), expect: 3 },
  { write: call(30, 'rm', {}) + J({ jsonrpc: '2.0', id: 31, method: 'tools/call', params: {} }) + J({ jsonrpc: '2.0', id: 32, method: 'tools/call', params: { name: 5 } }), expect: 3 },
  { write: call(40, 'terminus_peers', {}), expect: 1 },
  { write: call(41, 'terminus_send', { to: '@pagamentos', message: 'A migração 0042 entrou.\nPode rodar as provas. 😀' }), expect: 1 },
  { write: J({ jsonrpc: '2.0', id: 42, method: 'tools/call', params: { name: 'terminus_inbox' } }), expect: 1 },
  ...['erro', 'lixo', 'fecha', 'nulo', 'lista', 'sem-ok', 'texto-num', 'texto-null', 'unicode', 'grande', 'texto-obj', 'duas-linhas', 'crlf'].map((kase, i) => ({ write: call(50 + i, 'terminus_inbox', { case: kase }), expect: 1 })),
  { write: '{"jsonrpc":"2.0","id":70,"method":"tools/call","params":{"name":"terminus_persona","arguments":{"to":"@x","persona":"revisor","10":1,"2":[1.0,-0,1e21]}}}\n', expect: 1 },
  { write: call(71, 'terminus_open', { agente: 'claude', persona: 'revisor', tarefa: 't', motivo: 'm', temporario: true }), expect: 1 },
  { write: J({ jsonrpc: '2.0', id: 72, method: 'tools/call', params: { name: 'terminus_peers', arguments: null } }), expect: 1 },
  // uma notificação com ferramenta: o pedido vai ao Terminus, a resposta não sai
  { write: J({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'terminus_peers', arguments: { case: 'notificacao' } } }) + J({ jsonrpc: '2.0', id: 73, method: 'ping' }), expect: 1, settle: 500 },
  // ao mesmo tempo: o ping não espera; o terminus_peers passa dos 15 s; o terminus_close tem 45 s
  { write: call('c1', 'terminus_close', { to: '@x', resumo: 'r', case: 'lento:16500' }) + call('c2', 'terminus_peers', { case: 'lento:16500' }) + J({ jsonrpc: '2.0', id: 'c3', method: 'ping' }), expect: 3, timeout: 30_000 },
  // o fim do stdin com uma ferramenta pendente: sai na hora, sem responder
  { write: call('z', 'terminus_inbox', { case: 'lento:3000:saida' }), close: true },
];

async function mcpSession(side, e, cwd, steps) {
  const [cmd, args] = SIDES[side]('mcp');
  const p = spawn(cmd, args, { env: e, cwd, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const chunks = [];
  let err = '';
  p.stdout.on('data', (d) => chunks.push(d));
  p.stderr.on('data', (d) => (err += d));
  const exited = new Promise((r) => p.once('exit', (code) => r(code)));
  const lines = () => Buffer.concat(chunks).toString('utf8').split('\n').length - 1;
  for (const s of steps) {
    const before = lines();
    p.stdin.write(s.write);
    if (s.close) p.stdin.end();
    if (s.expect) {
      if (!(await waitFor(() => lines() >= before + s.expect, s.timeout ?? 10_000))) console.log(`(${side}: esperei ${s.expect} linha(s) e chegaram ${lines() - before}, depois de ${JSON.stringify(s.write).slice(0, 120)})`);
    }
    await sleep(s.settle ?? 60);
  }
  if (!steps.at(-1)?.close) p.stdin.end();
  const code = await Promise.race([exited, sleep(10_000).then(() => (p.kill(), 'não saiu'))]);
  return { out: Buffer.concat(chunks), code, err };
}

const cwd = path.join(root, 'pasta com ação');
fs.mkdirSync(cwd, { recursive: true });
const relay = await relayServer(RELAY);
const mcpEnv = env({ TERMINUS_RELAY: RELAY, CLAUDE_CODE_SESSION_ID: 'sess-paridade' });
const seenOf = async (side, e, dir, steps) => {
  relay.seen.length = 0;
  const r = await mcpSession(side, e, dir, steps);
  await sleep(300);
  return { ...r, seen: [...relay.seen] };
};
// o pid é de cada processo; o resto do pedido tem de ser igual
const normSeen = (seen) =>
  seen
    .filter((l) => !l.includes('saida'))
    .map((l) => l.replace(/"pid":\d+,"cwd"/, '"pid":0,"cwd"'))
    .sort()
    .join('\n');
const ppidOk = (seen) => seen.every((l) => JSON.parse(l).who.ppid === process.pid);
for (const [name, e, dir, steps] of [
  ['a sessão inteira', mcpEnv, cwd, SESSION],
  ['sem CLAUDE_CODE_SESSION_ID', env({ TERMINUS_RELAY: RELAY }), root, [{ write: call(1, 'terminus_peers', {}), expect: 1 }]],
  ['o Terminus fechado', env({ TERMINUS_RELAY: NOBODY, CLAUDE_CODE_SESSION_ID: 'x' }), root, [{ write: call(1, 'terminus_peers', {}) + J({ jsonrpc: '2.0', id: 2, method: 'ping' }), expect: 2 }]],
]) {
  const a = await seenOf('node', e, dir, steps);
  const b = await seenOf('agent', e, dir, steps);
  same(`mcp ${name}: stdout`, a.out, b.out);
  check(`mcp ${name}: código de saída`, a.code === b.code, `${a.code} ≠ ${b.code} ${b.err}`);
  same(`mcp ${name}: o que o canal recebeu`, normSeen(a.seen), normSeen(b.seen));
  check(`mcp ${name}: o pai é quem abriu o servidor`, ppidOk(a.seen) && ppidOk(b.seen), [...a.seen, ...b.seen].map((l) => JSON.parse(l).who.ppid).join(' '));
  if (b.err) console.log(`(${name}: o stderr do agent: ${b.err.slice(0, 300)})`);
}
if (!selfTest) {
  // a resposta grande acentuada: o binário entrega o texto inteiro, sem U+FFFD (a diferença de propósito)
  const r = await seenOf('agent', mcpEnv, root, [{ write: call(1, 'terminus_inbox', { case: 'grande-acento' }), expect: 1 }]);
  let text = null;
  try {
    text = JSON.parse(r.out.toString('utf8').split('\n')[0]).result.content[0].text;
  } catch {}
  check('mcp: uma resposta grande acentuada chega inteira, sem U+FFFD', text === 'é'.repeat(40000), `${text?.length} caracteres, U+FFFD: ${text?.includes('\uFFFD')}`);
}
await relay.close();

// ---- statusline, statusline --chain, statusline --status-fetch e agy-feed (S6b) ----
await statuslineParity({ agentBin, selfTest, root, baseEnv, same, check });

if (!selfTest) {
  const v = spawnSync(agentBin, ['--version'], { encoding: 'utf8' });
  check('--version', /^terminus-agent \d+\.\d+\.\d+\n$/.test(v.stdout), v.stdout);
  const bad = spawnSync(agentBin, ['nada'], { encoding: 'utf8' });
  check('um comando que não existe: o uso e o código 2', bad.status === 2 && bad.stderr.includes('terminus-agent mcp'), `${bad.status} ${bad.stderr}`);
}

fs.rmSync(root, { recursive: true, force: true });
console.log(`paridade do terminus-agent${selfTest ? ' (o Node dos dois lados)' : ''}: ${passes} iguais, ${fails} diferentes`);
process.exit(fails ? 1 : 0);
