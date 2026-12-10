// Monta o que as sondas X0 precisam dentro de uma prova isolada (a casa do app e a pasta de testes), sem tocar no resto:
//   <prova>/home/mods/sonda/        o mod de teste das sondas 4, 6 e 7 (mod-sonda.mjs vira o main.js)
//   <prova>/mcp/                    o servidor MCP de teste (cópia do mcp-server.cjs do Electron + uma ferramenta extra), o
//                                   ouvinte do canal de teste e o --mcp-config das sondas 1 e 3
//   <prova>/log/, <prova>/dados/, <prova>/trabalho/ (a pasta de trabalho dos agentes, fora de repositório git)
//   <prova>/home/settings.json e shared.json, se faltarem
// Uso: node monta-prova.mjs [pasta da prova]   (padrão: PROVA ou ~/terminus-herdr/prova-x0)
// O servidor do Electron é só LIDO (ELECTRON_RELAY_SERVER, padrão ~/znotch/src/relay/mcp-server.cjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const PROVA = (process.argv[2] || process.env.PROVA || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova-x0').replace(/\\/g, '/');
const RELAY = process.env.ELECTRON_RELAY_SERVER || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/znotch/src/relay/mcp-server.cjs';
const CORE = process.env.TERMINUS_CORE_EXE || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova3/core/terminus-core.exe';
const put = (rel, text) => { const f = path.join(PROVA, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const putIfMissing = (rel, text) => { if (!fs.existsSync(path.join(PROVA, rel))) put(rel, text); };

for (const d of ['log', 'dados', 'trabalho', 'mcp', 'home']) fs.mkdirSync(path.join(PROVA, d), { recursive: true });
putIfMissing('home/settings.json', JSON.stringify({ core: CORE, updates: 'off', language: 'pt-BR' }, null, 2) + '\n');
putIfMissing('home/shared.json', JSON.stringify({ layout: 'main', 'frame.welcomed': 'skipped' }) + '\n');

// o mod de teste
put('home/mods/sonda/mod.json', '{"place":"none"}\n');
put('home/mods/sonda/main.js', fs.readFileSync(path.join(aqui, 'mod-sonda.mjs'), 'utf8').replaceAll('__PROVA__', PROVA));

// o servidor MCP de teste: o do Electron, com uma ferramenta que o dele não tem (para saber QUAL carregou) e um aviso ao abrir
let src = fs.readFileSync(RELAY, 'utf8');
src = src.replace('const TOOLS = [', `const TOOLS = [
  {
    name: 'terminus_sonda_x0',
    description: 'Ferramenta de teste da prova X0 (só existe no servidor de teste, não no do Terminus). Não use.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },`);
src = src.replace("const net = require('net');", `const net = require('net');
try {
  require('fs').appendFileSync('${PROVA}/log/mcp-start.log', JSON.stringify({ t: Date.now(), server: 'prova-x0', pid: process.pid, ppid: process.ppid, relay: process.env.TERMINUS_RELAY, session: process.env.CLAUDE_CODE_SESSION_ID || null, cwd: process.cwd() }) + '\\n');
} catch {}`);
put('mcp/mcp-server-prova.cjs', src);
put('mcp/ouvinte.mjs', fs.readFileSync(path.join(aqui, 'ouvinte.mjs'), 'utf8'));
// o canal é SÓ da prova (nunca o `terminus-relay-<usuário>` do Electron)
const win = (p) => p.replace(/\//g, '\\');
put('mcp/mcp-terminus.json', JSON.stringify({ mcpServers: { terminus: { type: 'stdio', command: process.execPath, args: [win(`${PROVA}/mcp/mcp-server-prova.cjs`)], env: { TERMINUS_RELAY: '\\\\.\\pipe\\terminus-relay-x0sonda1' } } } }) + '\n');
console.log('prova montada em', PROVA);
