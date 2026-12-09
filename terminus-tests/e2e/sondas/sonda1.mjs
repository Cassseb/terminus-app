// Sonda X0-1: `claude --mcp-config f.json`, com um servidor `terminus` próprio, vence o `terminus` do escopo de usuário
// (~/.claude.json, que aponta para o canal do Electron)? E com `--strict-mcp-config`?
// Modos (um por vez; cada um é UMA sessão `claude -p` em Haiku, na pasta de trabalho da prova):
//   nao-estrito  : `-p "ok"`, SEM chamar ferramenta. Lê o evento `init` do stream-json: qual `terminus` carregou?
//                  (o servidor de teste tem a ferramenta extra `terminus_sonda_x0`; o do Electron não). Nunca chama o
//                  `terminus` do usuário: ele falaria com o canal do Electron.
//   estrito      : `--strict-mcp-config` + chamada de terminus_peers; o ouvinte da prova anota quem chegou.
//   chamada      : sem `--strict-mcp-config`, mas só depois de o `nao-estrito` mostrar que o de teste vence.
// Precisa de: prova-x0/mcp/mcp-terminus.json, mcp-server-prova.cjs e ouvinte.mjs (feitos à mão, ver sondas.md).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { PROVA, cleanEnv, readLog, clearLog, out, sleep, run } from './comum.mjs';

const modo = process.argv[2] || 'nao-estrito';
const CLAUDE = process.env.TERMINUS_E2E_CLAUDE || `${process.env.USERPROFILE}/.local/bin/claude.exe`;
const work = `${PROVA}/trabalho`;
const cfg = `${PROVA}/mcp/mcp-terminus.json`;
const ouvLog = 'ouvinte.log';

// o ouvinte do canal de teste
const ouvinte = spawn(process.execPath, [`${PROVA}/mcp/ouvinte.mjs`], { env: cleanEnv({ PROVA }), stdio: 'ignore', windowsHide: true });
await sleep(800);
fs.writeFileSync(`${PROVA}/log/mcp-start.log`, '');

const args = ['-p', '--model', 'haiku', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--mcp-config', cfg];
if (modo === 'estrito') args.push('--strict-mcp-config');
const prompt = modo === 'nao-estrito'
  ? 'Responda apenas com a palavra ok. Não use ferramenta nenhuma.'
  : 'Chame a ferramenta mcp__terminus__terminus_peers uma vez e me diga, em uma frase, o texto que ela devolveu.';
if (modo !== 'nao-estrito') args.push('--allowed-tools', 'mcp__terminus__terminus_peers');
args.push('--', prompt);

const r = await run(CLAUDE, args, { cwd: work, timeout: 150_000 });
ouvinte.kill();
const eventos = r.stdout.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const init = eventos.find((e) => e.type === 'system' && e.subtype === 'init');
const chamadas = eventos.filter((e) => e.type === 'assistant').flatMap((e) => (e.message?.content ?? []).filter((c) => c.type === 'tool_use').map((c) => c.name));
const resultados = eventos.filter((e) => e.type === 'user').flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : []).filter((c) => c.type === 'tool_result').map((c) => JSON.stringify(c.content).slice(0, 200)));
const fim = eventos.find((e) => e.type === 'result');
fs.writeFileSync(`${PROVA}/log/sonda1-${modo}.stream.jsonl`, r.stdout);
out({
  modo, codigoDeSaida: r.code, modelo: init?.model,
  servidoresMcp: init?.mcp_servers,
  ferramentasTerminus: (init?.tools ?? []).filter((t) => /terminus/i.test(t)),
  temFerramentaExtraDeTeste: (init?.tools ?? []).includes('mcp__terminus__terminus_sonda_x0'),
  totalDeFerramentasMcp: (init?.tools ?? []).filter((t) => t.startsWith('mcp__')).length,
  chamadas, resultados, resposta: fim?.result?.slice(0, 300), custoUsd: fim?.total_cost_usd,
  servidorDeTesteAbriu: readLog('mcp-start.log').map((x) => ({ pid: x.pid, relay: x.relay })),
  ouvinteRecebeu: readLog(ouvLog).filter((x) => x.recebido).map((x) => ({ op: x.recebido.op, who: x.recebido.who })),
  stderr: r.stderr.slice(0, 300),
});
