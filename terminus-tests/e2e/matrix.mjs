// Terminus: a matriz de ponta a ponta da resposta (a do Terminus em Electron, tests/e2e/matrix.mjs),
// agora pelo núcleo do Terminus. Para cada cenário: abre o Claude Code (Haiku) num terminal do
// núcleo (`tm run`), detecta a pendência COMO O PAINEL (transcript + a tela pelo `tm read`,
// mergePending) e responde COMO O PAINEL (answerPending, digitando pelo `tm keys` com o term.js
// do mod), e confere a resposta no transcript.
//
// Fora da CI: precisa do Claude Code instalado e logado, e gasta um pouco do limite (Haiku).
// Use um núcleo ISOLADO (HC_SESSION próprio), nunca o do dia a dia:
//   TM=C:/caminho/tm.exe HC_SESSION=prova TERMINUS_E2E_WORK=C:/pasta/fora/de/repo node terminus-tests/e2e/matrix.mjs ask1 ask2 multi bash plan fetch list yesno duas ask2screen
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTerm } from '../../defaults/mods/terminus/term.js';
import { detectPending, entriesFromTail } from '../../defaults/mods/terminus/lib/pending.js';
import { parseScreen } from '../../defaults/mods/terminus/lib/screen.js';
import { answerPending, mergePending } from '../../defaults/mods/terminus/lib/answer.js';

const TM = process.env.TM || 'tm';
if (!process.env.HC_SESSION) {
  console.error('defina HC_SESSION (um núcleo isolado, nunca o do dia a dia)');
  process.exit(2);
}
// não CLAUDE: no Windows o nome não diferencia maiúscula, e uma variável `claude` do ambiente o tomaria
const CLAUDE = process.env.TERMINUS_E2E_CLAUDE || path.join(os.homedir(), '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude');
// Uma pasta FORA de repositório git: dentro de um, o Claude Code pergunta se confia no repositório
// inteiro antes de começar (e a matriz não responde por você).
const work = process.env.TERMINUS_E2E_WORK || path.join(os.tmpdir(), 'terminus-e2e-work');
fs.mkdirSync(work, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// O ambiente do núcleo e do Claude: sem as variáveis da sessão do Claude Code que roda este script.
const env = { ...process.env };
for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k.startsWith('CLAUDE_CODE_')) delete env[k];

const tm = (args) =>
  new Promise((resolve) => {
    execFile(TM, args, { env, timeout: 30_000, windowsHide: true, maxBuffer: 16 << 20 }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) }),
    );
  });

let listed = [];
const term = createTerm({ terminals: () => listed, rows: () => null, tm });
// O `tm ls --json` da linha de comando é um resumo (sem pid nem foreground); o registro inteiro,
// como o `terminals()` do app o tem, vem do `tm get`.
async function refreshList() {
  const r = await tm(['ls', '--json']);
  let short = [];
  try {
    short = JSON.parse(r.stdout).terminals ?? [];
  } catch {}
  const full = [];
  for (const t of short) {
    const g = await tm(['get', t.address, '--json']);
    try {
      full.push(JSON.parse(g.stdout));
    } catch {}
  }
  listed = full;
}

const SCEN = {
  ask1: {
    prompt: 'Use a ferramenta AskUserQuestion para me fazer UMA pergunta: Qual cor voce prefere, opcoes Azul, Verde e Vermelho. Quando eu responder, repita a escolha e pare.',
    answer: (p) => ({ key: p.key, answers: [{ option: 1 }], option: 1 }),
    expect: /Verde/,
  },
  ask2screen: {
    screenOnly: true,
    prompt: 'Use a ferramenta AskUserQuestion UMA vez, com DUAS perguntas: (1) Qual cor, opcoes Azul, Verde, Vermelho; (2) Qual fruta, opcoes Maca, Banana. Quando eu responder, repita as escolhas e pare.',
    rounds: (cur) => (cur.kind === 'review' ? { option: 0 } : /cor/i.test(cur.question) ? { option: 0 } : { text: 'Pêssego maduro' }),
    expect: /Azul[\s\S]*Pêssego maduro/,
  },
  ask2: {
    prompt: 'Use a ferramenta AskUserQuestion UMA vez, com DUAS perguntas: (1) Qual cor, opcoes Azul, Verde, Vermelho; (2) Qual fruta, opcoes Maca, Banana. Quando eu responder, repita as escolhas e pare.',
    answer: (p) => ({ key: p.key, answers: [{ option: 2 }, { text: 'Uva roxa, com acentuação' }] }),
    expect: /Vermelho[\s\S]*Uva roxa, com acentuação/,
  },
  multi: {
    prompt: 'Use a ferramenta AskUserQuestion com UMA pergunta de MULTIPLA ESCOLHA (multiSelect true): Quais frutas voce gosta, opcoes Maca, Banana, Uva. Quando eu responder, repita as escolhas e pare.',
    answer: (p) => ({ key: p.key, answers: [{ options: [0, 2] }], options: [0, 2] }),
    expect: /Ma[cç][aã][\s\S]*Uva|Uva[\s\S]*Ma[cç][aã]/,
  },
  bash: {
    args: ['--permission-mode', 'default'],
    prompt: 'Rode no Bash exatamente o comando: echo terminus > eco-matriz.txt   e depois diga apenas pronto.',
    before: () => fs.rmSync(path.join(work, 'eco-matriz.txt'), { force: true }),
    answer: (p) => ({ key: p.key, option: 0 }),
    check: () => fs.existsSync(path.join(work, 'eco-matriz.txt')),
  },
  plan: {
    args: ['--permission-mode', 'plan'],
    prompt: 'Planeje criar o arquivo plano-matriz.txt com o texto oi. O plano tem um passo so. Apresente o plano para aprovacao.',
    answer: (p) => ({ key: p.key, option: p.options.findIndex((o) => o.wantsText), text: 'Use o texto olá em vez de oi.' }),
    expect: /Use o texto olá em vez de oi\./,
  },
  fetch: {
    args: ['--permission-mode', 'default'],
    prompt: 'Use a ferramenta WebFetch para ler https://example.com e diga apenas o titulo da pagina.',
    answer: (p) => ({ key: p.key, option: p.options.findIndex((o) => o.wantsText), text: 'Não busque na web; responda que não sabe.' }),
    expect: /Não busque na web; responda que não sabe\./,
  },
  list: {
    prompt: 'Sem usar ferramentas, termine sua resposta com exatamente isto: Qual caminho prefere?\n1. Rapido\n2. Completo',
    answer: (p) => ({ key: p.key, text: `${p.options[1].n}. ${p.options[1].label}` }),
    expect: /2\. Completo/,
  },
  yesno: {
    prompt: 'Sem usar ferramentas, responda apenas: Terminei a primeira parte. Posso seguir para a segunda? Se preferir, reviso antes.',
    answer: (p) => ({ key: p.key, text: 'Sim, pode seguir.' }),
    expect: /Sim, pode seguir\./,
  },
  duas: {
    prompt: 'Sem usar ferramentas, termine sua resposta com exatamente estas tres linhas:\n**Duas perguntas**\n1. Pode subir?\n2. Depois de subir, aplico logo a baixa pendente?',
    answer: (p) => {
      const qs = p.questions ?? [];
      if (qs.length !== 2) throw new Error(`esperava 2 perguntas, vieram ${qs.length}`);
      if (qs.some((q) => q.options.length)) throw new Error('uma pergunta ganhou opção inventada');
      return { key: p.key, text: '1) Sim · 2) Não, só amanhã' };
    },
    expect: /1\) Sim · 2\) Não, só amanhã/,
  },
};

const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const readEntries = (f) => {
  try {
    const size = fs.statSync(f).size;
    const fd = fs.openSync(f, 'r');
    const n = Math.min(size, 768 * 1024);
    const buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, size - n);
    fs.closeSync(fd);
    let text = buf.toString('utf8');
    if (n < size) text = text.slice(text.indexOf('\n') + 1);
    return entriesFromTail(text);
  } catch {
    return [];
  }
};
const userTexts = (f) =>
  readEntries(f)
    .filter((o) => o.type === 'user')
    .map((o) => (Array.isArray(o.message?.content) ? o.message.content.map((b) => (typeof b.content === 'string' ? b.content : b.text ?? JSON.stringify(b.content ?? ''))).join(' ') : String(o.message?.content ?? '')));

async function run(name) {
  const sc = SCEN[name];
  if (!sc) return { name, ok: false, why: 'cenário desconhecido' };
  sc.before?.();
  const started = await tm(['run', '--bg', '--json', '--cwd', work, '--', CLAUDE, '--model', 'haiku', ...(sc.args ?? []), sc.prompt]);
  let address;
  try {
    address = JSON.parse(started.stdout).address;
  } catch {}
  if (!address) return { name, ok: false, why: `tm run falhou: ${started.stderr.trim() || started.stdout.trim()}` };
  const done = async (res) => {
    await tm(['kill', address]);
    return res;
  };
  // a sessão do Claude Code desta aba: o registro cujo pid é o do terminal (ou o da frente dele)
  let reg = null;
  let file = null;
  const findReg = async () => {
    await refreshList();
    const dir = path.join(os.homedir(), '.claude', 'sessions');
    for (const f of fs.readdirSync(dir)) {
      const r = readJson(path.join(dir, f));
      if (r?.pid && term.terminalOf({ pid: r.pid }) === address) return r;
    }
    return null;
  };
  const transcript = () => {
    if (file || !reg) return file;
    const root = path.join(os.homedir(), '.claude', 'projects');
    for (const slug of fs.readdirSync(root)) {
      const f = path.join(root, slug, `${reg.sessionId}.jsonl`);
      if (fs.existsSync(f)) file = f;
    }
    return file;
  };
  const stateNow = () => {
    const r = readJson(path.join(os.homedir(), '.claude', 'sessions', `${reg.pid}.json`));
    return r?.status === 'busy' || r?.status === 'waiting' ? r.status : 'idle';
  };
  const lines = () => term.screen(address);
  const readScreen = async () => {
    const l = await lines();
    return Array.isArray(l) ? { ok: true, pending: parseScreen(l) } : { ok: false, pending: null };
  };
  const io = {
    readScreen,
    readLines: lines,
    type: (steps) => term.type(address, steps, sleep),
    readTranscript: () => (transcript() ? detectPending(readEntries(transcript()), stateNow()) : null),
    sleep,
  };

  let pending = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 120_000 && !pending) {
    await sleep(800);
    reg ??= await findReg();
    if (!reg) continue;
    const st = stateNow();
    if (st === 'busy') continue;
    const fromT = transcript() && !sc.screenOnly ? detectPending(readEntries(transcript()), st) : null;
    const s = st === 'waiting' ? (await readScreen()).pending : null;
    pending = s ? mergePending(s, fromT) : fromT;
  }
  if (!reg) return done({ name, ok: false, why: 'a sessão não apareceu em ~/.claude/sessions com o pid deste terminal' });
  if (!pending) {
    // o que havia: o estado da sessão e o fim da tela, para a causa aparecer
    const screen = ((await lines()) ?? []).filter((l) => l.trim()).slice(-14).join('\n    ');
    return done({ name, ok: false, why: `nenhuma pendência detectada em 120 s (estado: ${stateNow()}; transcript: ${transcript() ?? 'nenhum'})\n    ${screen}` });
  }

  if (sc.rounds) {
    await sleep(1500);
    let r = { ok: true };
    let rounds = 0;
    for (; rounds < 5; rounds++) {
      const cur = (await readScreen()).pending;
      if (!cur) break;
      r = await answerPending({ pending: cur, answer: { key: cur.key, ...sc.rounds(cur) }, io });
      if (!r.ok) break;
      await sleep(1200);
    }
    await sleep(4000);
    const ok = !!r.ok && userTexts(transcript()).some((t) => sc.expect.test(t));
    return done({ name, ok, detected: `${pending.kind}/${pending.source} em ${rounds} rodadas`, why: r.error ?? (ok ? '' : 'resposta ausente: ' + userTexts(transcript()).slice(-1)[0]?.slice(0, 160)) });
  }

  const summary = `${pending.kind}${pending.source ? '/' + pending.source : ''}${pending.questions ? ` (${pending.questions.length} pergunta(s))` : ''}${pending.options ? ` opções=${pending.options.length}` : ''}`;
  await sleep(1500);
  let r;
  try {
    r = await answerPending({ pending, answer: sc.answer(pending), io });
  } catch (e) {
    const qs = JSON.stringify((pending.questions ?? []).map((q) => ({ q: q.question, options: q.options?.map((o) => o.label) })));
    return done({ name, ok: false, detected: summary, why: `${e?.message ?? e} · perguntas: ${qs}` });
  }
  await sleep(4000);
  let ok = !!r.ok;
  let why = r.error ?? '';
  if (ok && sc.check) {
    ok = sc.check();
    if (!ok) why = 'efeito esperado não aconteceu';
  }
  if (ok && sc.expect) {
    const texts = userTexts(transcript());
    ok = texts.some((t) => sc.expect.test(t));
    if (!ok) why = 'a resposta não aparece no transcript: ' + texts.slice(-1)[0]?.slice(0, 160);
  }
  return done({ name, ok, detected: summary, why });
}

for (const n of process.argv.slice(2)) {
  const res = await run(n);
  console.log(`${res.ok ? 'PASSOU' : 'FALHOU'}  ${res.name.padEnd(10)}  detectado: ${res.detected ?? '—'}${res.why ? '  · ' + res.why : ''}`);
  await sleep(1500);
}
process.exit(0);
