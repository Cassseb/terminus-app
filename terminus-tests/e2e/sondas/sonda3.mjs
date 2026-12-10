// Sonda X0-3: com o núcleo da prova aberto com TERMINUS_DATA_DIR, o gancho do Electron num Claude Code (Haiku) imprime o
// papel gravado em <prova>/dados/papeis/<sid>.json?
// Aproveita a mesma sessão para três coisas: (a) o gancho de SessionStart e o de UserPromptSubmit (lidos no transcript),
// (b) `--mcp-config` SEM --strict: o `terminus_peers` chega ao ouvinte da prova (sonda 1), (c) o ajudante terminus-win
// (`screen` e `type`) contra o pid do `claude` (sonda 2, o caso real).
// UMA sessão interativa em Haiku, aberta pelo `tm run` da prova e fechada no fim. O núcleo/app da prova têm de ter sido
// abertos com TERMINUS_DATA_DIR e sem as variáveis CLAUDE* (ver sondas.md). Precisa dos arquivos de prova-x0/mcp/.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PROVA, cleanEnv, readLog, out, sleep, tm, run, waitFor } from './comum.mjs';

const WIN = process.env.TERMINUS_WIN || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/znotch/bin/terminus-win.exe';
const CLAUDE = process.env.TERMINUS_E2E_CLAUDE || `${os.homedir()}/.local/bin/claude.exe`;
const sid = crypto.randomUUID();
const dados = (process.env.TERMINUS_DATA_DIR || `${PROVA}/dados`).replace(/\\/g, '/');
const MARCA = 'CARTAO-X0-' + crypto.randomBytes(3).toString('hex');
const MARCA_LINHA = 'LINHA-X0-' + crypto.randomBytes(3).toString('hex');

// o papel, no formato que o Electron grava (v:1, card = o texto inteiro do começo, line = a linha de cada mensagem)
fs.mkdirSync(`${dados}/papeis`, { recursive: true });
fs.writeFileSync(`${dados}/papeis/${sid}.json`, JSON.stringify({ v: 1, card: `${MARCA}: você é membro de um grupo de teste da prova X0.`, line: `${MARCA_LINHA}: lembrete do papel.` }));

const ouvinte = spawn(process.execPath, [`${PROVA}/mcp/ouvinte.mjs`], { env: cleanEnv({ PROVA }), stdio: 'ignore', windowsHide: true });
await sleep(800);
const res = { sessionId: sid, marca: MARCA, comEnvNoTerminalRun: !process.env.SONDA3_SEM_ENV };
const helper = async (args, input) => {
  const r = await run(WIN, args, { input, env: { ...process.env } });
  try { return JSON.parse(r.stdout.trim().split(/\r?\n/).pop()); } catch { return { raw: r.stdout.slice(0, 200) }; }
};
const transcript = () => {
  const root = `${os.homedir()}/.claude/projects`;
  for (const d of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const f = `${root}/${d}/${sid}.jsonl`;
    if (fs.existsSync(f)) return f;
  }
  return null;
};

// A variável NÃO chega por ter aberto o app/núcleo com ela: no Windows o núcleo implícito nasce com o ambiente do
// usuário (registro) mais uma lista fixa de variáveis HC_*, e o que ele dá aos terminais sai daí
// (core/…/platform/mod.rs `core_environment`, `windows_env.rs`). A forma que funciona é o `env` do `terminal.run`,
// pelo `tm connect` (JSON-RPC, uma linha por pedido): é o `coreCall` do R1. SONDA3_SEM_ENV=1 abre sem ele (controle).
const env = process.env.SONDA3_SEM_ENV ? {} : { TERMINUS_DATA_DIR: dados.replace(/\//g, '\\') };
const pedido = { id: 1, method: 'terminal.run', params: { argv: [CLAUDE, '--model', 'haiku', '--session-id', sid, '--mcp-config', `${PROVA}/mcp/mcp-terminus.json`, '--allowed-tools', 'mcp__terminus__terminus_peers'], cwd: `${PROVA}/trabalho`, env, name: 'x0claude', labels: {}, keep: true } };
const o = await tm(['connect'], { input: JSON.stringify(pedido) + '\n' });
const addr = JSON.parse(o.stdout.split('\n')[0]).result.address;
res.terminal = addr;
// espera a caixa do Claude (e responde a pergunta de confiança da pasta, se vier)
let pronto = false;
for (let i = 0; i < 40 && !pronto; i++) {
  await sleep(1500);
  const tela = (await tm(['read', addr])).stdout;
  if (/trust|confi[ae]/i.test(tela) && /Enter|enter/.test(tela)) { await tm(['keys', addr, 'enter']); continue; }
  pronto = /❯|>\s*$|\? for shortcuts|Try "/m.test(tela);
}
res.caixaPronta = pronto;
const rec = JSON.parse((await tm(['get', addr, '--json'])).stdout);
res.pid = rec.pid; res.foreground = rec.foreground?.pid;
await sleep(2000);
res.transcritoJaExiste = Boolean(transcript());

// (c) o ajudante contra o pid do claude: a tela, depois a digitação da pergunta
res.helperScreenAntes = (await helper(['screen', String(rec.pid)])).lines?.filter((l) => l.trim()).slice(-4) ?? 'sem linhas';
const pergunta = `Duas coisas. 1) Copie literalmente a linha de contexto do início da sessão que começa com CARTAO-X0, ou diga NAO-VI se não existir. 2) Chame mcp__terminus__terminus_peers e diga o texto devolvido. Responda curto.`;
res.helperType = await helper(['type', String(rec.pid)], `text:${pergunta}\nkey:enter\n`);

// espera a resposta no transcript (o assistente falando depois da pergunta) ou 150 s
const fim = await waitFor(() => {
  const f = transcript();
  if (!f) return null;
  const linhas = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const ia = linhas.findIndex((x) => x.type === 'user' && JSON.stringify(x.message ?? '').includes('Duas coisas'));
  if (ia < 0) return null;
  const apos = linhas.slice(ia + 1);
  const texto = apos.filter((x) => x.type === 'assistant' && x.message?.stop_reason === 'end_turn');
  return texto.length ? linhas : null;
}, 150_000, 2000);
const f = transcript();
res.transcript = f ? path.basename(f) : null;
const linhas = fim ?? (f ? fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : []);
const txt = (x) => JSON.stringify(x);
res.gancho = {
  sessionStartComOCartao: linhas.filter((x) => txt(x).includes(MARCA) && !txt(x).includes('Duas coisas') && x.type !== 'assistant').map((x) => ({ type: x.type, attachment: x.attachment?.type, hook: x.attachment?.hookName ?? x.attachment?.hookEvent, trecho: (txt(x).match(new RegExp(`.{0,60}${MARCA}.{0,60}`)) || [''])[0] })).slice(0, 3),
  promptSubmitComALinha: linhas.filter((x) => txt(x).includes(MARCA_LINHA) && x.type !== 'assistant').map((x) => ({ type: x.type, attachment: x.attachment?.type, hook: x.attachment?.hookName ?? x.attachment?.hookEvent })).slice(0, 3),
};
const respostas = linhas.filter((x) => x.type === 'assistant').flatMap((x) => (x.message?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text));
res.respostaDoHaiku = respostas.slice(-2);
res.chamouTerminusPeers = linhas.some((x) => x.type === 'assistant' && JSON.stringify(x.message?.content ?? '').includes('terminus_peers') && JSON.stringify(x.message?.content ?? '').includes('tool_use'));
res.ouvinteRecebeu = readLog('ouvinte.log').filter((x) => x.recebido).map((x) => ({ op: x.recebido.op, claudeSession: x.recebido.who?.claudeSession, ppid: x.recebido.who?.ppid }));
// a pasta de sessões do Claude Code (a armadilha: só existe depois da primeira mensagem)
const sj = `${os.homedir()}/.claude/sessions/${rec.pid}.json`;
res.sessionsJson = fs.existsSync(sj) ? JSON.parse(fs.readFileSync(sj, 'utf8')) : null;
res.helperScreenDepois = (await helper(['screen', String(rec.pid)])).lines?.filter((l) => l.trim()).slice(-6) ?? 'sem linhas';
res.stopHookLog = fs.existsSync(`${dados}/hooks/stop.log`) ? fs.readFileSync(`${dados}/hooks/stop.log`, 'utf8').split('\n').slice(-3) : null;

await tm(['kill', addr]);
ouvinte.kill();
out(res);
