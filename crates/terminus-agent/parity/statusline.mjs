// A paridade da S6b (o run.mjs chama): a statusline do Claude Code (statusline.js), a corrente (chain.cjs,
// `statusline --chain`) e a linha do Antigravity (agy-feed.cjs) do Terminus em Electron contra o terminus-agent.
//
// As mesmas entradas nos dois lados; cada lado com a sua pasta de dados (TERMINUS_DATA_DIR), o seu temporário (o
// cache do status da Anthropic fica no os.tmpdir()) e o mesmo relógio fixo (TERMINUS_AGENT_TEST_NOW; no Node, pelo
// clock.cjs). Comparados byte a byte: o stdout, o código de saída, o stderr (na corrente), cada arquivo da pasta de
// dados (o retrato, a memória do pid do agy) e o cache do status. O status.claude.com nunca é consultado: a busca vai
// a um servidor da prova (TERMINUS_AGENT_TEST_STATUS_API). As cópias dos scripts vão para a pasta de dados de cada
// lado, como o doutor do Electron as põe (o chain.cjs lê o original.json ao lado dele).
//
// Até três rodadas quando um caso diverge: o git da linha tem 400 ms (no Windows ele às vezes passa disso, mais
// no Node, que o roda por um cmd.exe), e aí um lado tem o ramo e o outro não.
// O que se normaliza: o pid do agy de mentira (cada lado roda debaixo do seu) e o texto do `error` do cache quando a
// resposta do status não é um JSON (o do V8 não se repete).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const electron = path.join(here, 'electron');
const isWin = process.platform === 'win32';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** O relógio da prova: perto de agora (as travas comparam com o mtime de verdade), num múltiplo par de 25 s. */
const BASE = Date.now();
const NOW = BASE - (BASE % 50_000) + 12_345;
const NOW_ODD = NOW + 25_000;
const S = (n) => Math.floor(NOW / 1000) + n;
const iso = (ms) => new Date(ms).toISOString();

function runIt(cmd, args, { input = '', env, cwd }) {
  return new Promise((resolve) => {
    let p;
    try {
      p = spawn(cmd, args, { env, cwd, windowsHide: true });
    } catch (e) {
      resolve({ out: Buffer.alloc(0), err: Buffer.from(String(e)), code: null, pid: null });
      return;
    }
    const out = [];
    const err = [];
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => err.push(d));
    const timer = setTimeout(() => p.kill(), 60_000);
    p.on('error', () => {});
    p.on('close', (code) => {
      clearTimeout(timer);
      resolve({ out: Buffer.concat(out), err: Buffer.concat(err), code, pid: p.pid });
    });
    p.stdin.on('error', () => {});
    p.stdin.end(input);
  });
}

async function waitFor(fn, ms) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) return false;
    await sleep(25);
  }
  return true;
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

/** Cada arquivo de uma pasta (o caminho e o conteúdo), em ordem. */
function tree(dir) {
  const out = [];
  const walk = (d, rel) => {
    let names;
    try {
      names = fs.readdirSync(d).sort();
    } catch {
      return;
    }
    for (const n of names) {
      const p = path.join(d, n);
      const r = rel ? `${rel}/${n}` : n;
      if (fs.statSync(p).isDirectory()) {
        out.push(`${r}/`);
        walk(p, r);
      } else out.push(`${r}\n${fs.readFileSync(p, 'utf8')}`);
    }
  };
  walk(dir, '');
  return out.join('\n---\n');
}

/** As respostas do servidor do status (o summary.json do status.claude.com). */
const ROUTES = {
  '/ok': [200, JSON.stringify({ page: { id: 'x', name: 'Claude' }, status: { indicator: 'none', description: 'All Systems Operational' }, components: [{ name: 'claude.ai', status: 'operational', group: false }, { name: 'Claude API (api.anthropic.com)', status: 'operational' }] })],
  '/incidente': [
    200,
    JSON.stringify({
      status: { indicator: 'minor', description: 'Minor Service Outage' },
      components: [
        { id: 'a', name: 'Claude API (api.anthropic.com)', status: 'degraded_performance', group: false },
        { id: 'b', name: 'Claude Code', status: 'partial_outage' },
        { id: 'c', name: 'Grupo', status: 'major_outage', group: true },
        { id: 'd', name: 'claude.ai', status: 'operational' },
      ],
    }),
  ],
  '/503': [503, 'Service Unavailable'],
  '/lixo': [200, 'isto não é json'],
  '/vazio': [200, ''],
  '/bom': [200, `\uFEFF${JSON.stringify({ status: { indicator: 'major' }, components: [] })}`],
  '/estranho': [200, JSON.stringify({ status: { indicator: 5 }, components: [5, 'x', [], { status: 'major_outage' }, { name: null, status: 'under_maintenance' }, { name: 'Claude Console (console.anthropic.com)', status: 'partial_outage', group: 0 }, { name: 'z', status: 'operational' }] })],
  '/nulo': [200, 'null'],
  '/objeto': [200, JSON.stringify({ status: { indicator: 'minor' }, components: { a: 1 } })],
  '/com-nulo': [200, JSON.stringify({ status: { indicator: 'minor' }, components: [null] })],
};

function statusServer() {
  const server = http.createServer((req, res) => {
    const r = ROUTES[req.url] ?? [404, 'not found'];
    res.writeHead(r[0], { 'content-type': 'application/json' });
    res.end(r[1]);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(() => r())) })));
}

export async function statuslineParity({ agentBin, selfTest, root, baseEnv, same, check }) {
  const base = path.join(root, 's6b');
  fs.mkdirSync(base, { recursive: true });
  const server = await statusServer();
  const CLOCK = path.join(here, 'clock.cjs').replace(/\\/g, '/');
  const NODE = process.execPath;

  // ---- os repositórios da prova ----
  const gitDir = path.join(base, 'git');
  fs.mkdirSync(gitDir, { recursive: true });
  const git = (cwd, ...args) => {
    const r = spawnSync('git', ['-c', 'user.name=Prova', '-c', 'user.email=prova@exemplo.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', windowsHide: true });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  const repo = (n) => path.join(gitDir, n);
  git(gitDir, 'init', '-q', '--bare', '-b', 'principal', 'remoto.git');
  git(gitDir, 'init', '-q', '-b', 'principal', 'limpo');
  write(path.join(repo('limpo'), 'a.txt'), 'um\n');
  git(repo('limpo'), 'add', '.');
  git(repo('limpo'), 'commit', '-q', '-m', 'um');
  git(repo('limpo'), 'remote', 'add', 'origin', repo('remoto.git'));
  git(repo('limpo'), 'push', '-q', '-u', 'origin', 'principal');
  for (const n of ['afrente', 'sujo', 'solto']) git(gitDir, 'clone', '-q', repo('remoto.git'), n);
  write(path.join(repo('limpo'), 'b.txt'), 'dois\n');
  git(repo('limpo'), 'add', '.');
  git(repo('limpo'), 'commit', '-q', '-m', 'dois');
  git(repo('limpo'), 'push', '-q');
  git(repo('afrente'), 'fetch', '-q');
  for (const n of ['três', 'quatro']) {
    write(path.join(repo('afrente'), `${n}.txt`), `${n}\n`);
    git(repo('afrente'), 'add', '.');
    git(repo('afrente'), 'commit', '-q', '-m', n);
  }
  write(path.join(repo('sujo'), 'novo.txt'), 'novo\n');
  git(repo('solto'), 'checkout', '-q', '--detach');
  git(gitDir, 'init', '-q', '-b', 'principal', 'vazio');
  fs.mkdirSync(repo('simples'), { recursive: true });
  const REPO = { limpo: repo('limpo'), afrente: repo('afrente'), sujo: repo('sujo'), solto: repo('solto'), vazio: repo('vazio'), simples: repo('simples') };
  // o primeiro git status de cada um, fora do prazo de 400 ms da linha
  for (const p of Object.values(REPO)) spawnSync('git', ['--no-optional-locks', 'status', '--porcelain=v2', '--branch'], { cwd: p, windowsHide: true });

  // ---- as entradas ----
  const NOWHERE = isWin ? 'C:\\nao\\existe\\projeto' : '/nao/existe/projeto';
  const ULTRA = isWin ? 'C:\\projetos\\ultra.app' : '/projetos/ultra.app';
  const enc = (cwd) => cwd.replace(/[\\/:.]/g, '-');
  const sl = (o = {}) => ({
    session_id: 'sess-1a2b3c4d',
    transcript_path: path.join(base, 't.jsonl'),
    cwd: REPO.limpo,
    model: { id: 'claude-opus-4-8', display_name: 'Opus 4.8' },
    workspace: { current_dir: REPO.limpo, project_dir: REPO.limpo },
    version: '2.1.340',
    output_style: { name: 'default' },
    cost: { total_cost_usd: 1.2345, total_duration_ms: 123456, total_lines_added: 10 },
    context_window: { total_input_tokens: 45210, total_output_tokens: 1290, context_window_size: 200000, used_percentage: 23.4 },
    rate_limits: { five_hour: { used_percentage: 41.2, resets_at: S(2 * 3600 + 17 * 60 + 5) }, seven_day: { used_percentage: 63, resets_at: S(3 * 86400 + 5 * 3600) } },
    effort: { level: 'high' },
    thinking: { enabled: true },
    exceeds_200k_tokens: false,
    ...o,
  });
  const at = (cwd) => ({ cwd, workspace: { current_dir: cwd, project_dir: cwd } });
  const ctx = (o) => ({ context_window: { total_input_tokens: 45210, total_output_tokens: 1290, context_window_size: 200000, used_percentage: 23.4, ...o } });
  const rate = (five, seven) => ({ rate_limits: { ...(five && { five_hour: five }), ...(seven && { seven_day: seven }) } });
  const agy = (o = {}) => ({
    conversation_id: 'conv-0123abcd-4567',
    session_id: 'sess-agy-1',
    state: 'idle',
    model: { id: 'gemini-4-argon', display_name: 'Gemini 4 Argon (Medium)' },
    workspace: { current_dir: REPO.limpo },
    cwd: REPO.limpo,
    vcs: { branch: 'principal', dirty: false },
    context_window: { total_input_tokens: 81234, total_output_tokens: 2345, context_window_size: 1048576 },
    quota: {
      '3p-5h': { remaining_fraction: 1, reset_time: iso(NOW + 4.9 * 3600_000), reset_in_seconds: 17971 },
      '3p-weekly': { remaining_fraction: 1, reset_time: iso(NOW + 6.9 * 86400_000), reset_in_seconds: 604771 },
      'gemini-5h': { remaining_fraction: 0.9979953, reset_time: iso(NOW + 4.6 * 3600_000), reset_in_seconds: 16535 },
      'gemini-weekly': { remaining_fraction: 0.99966586, reset_time: iso(NOW + 6.98 * 86400_000), reset_in_seconds: 603335 },
      'gemini-argon-wtu-weekly': { remaining_fraction: 0.788, reset_time: iso(NOW + 6.9 * 86400_000), reset_in_seconds: 603526 },
    },
    transcript_path: path.join(base, 'agy.jsonl'),
    ...o,
  });
  const ACC = (a) => ({ '.claude.json': a == null ? null : typeof a === 'string' ? a : JSON.stringify({ numStartups: 7, ...a }) });
  const cacheAt = (t, o = {}) => ({ checkedAt: t, attemptedAt: t, indicator: 'none', components: [], ...o });
  const INCIDENT = [{ name: 'Claude API (api.anthropic.com)', status: 'degraded_performance' }, { name: 'Claude Code', status: 'partial_outage' }, { name: 'claude.ai', status: 'degraded_performance' }];
  const node = NODE.replace(/\\/g, '/');
  const orig = path.join(here, 'orig-statusline.cjs');
  const ORIG = `"${node}" "${orig.replace(/\\/g, '/')}"`;
  const ORIG_CMD = isWin ? `"${NODE}" "${orig}" %TERMINUS_CHAIN%` : `${ORIG} %TERMINUS_CHAIN%`;
  const original = (command) => ({ command, refreshInterval: 10, savedAt: '2026-12-01T10:00:00.000Z' });
  const transcript = (...efforts) => efforts.map((e) => JSON.stringify({ type: 'user', message: { role: 'user', content: `<local-command-stdout>Set effort level to ${e} (this session only)</local-command-stdout>` } })).join('\n') + '\n';

  /**
   * Os casos: { name, kind ('sl' | 'chain' | 'agy' | 'fetch'), input (objeto, texto ou Buffer), env, home (arquivos na
   * casa, relativos a ela; `{text, mtime}` para pôr a hora), files (relativos à pasta do caso), cache (o do status;
   * null: sem arquivo), lock ('fresh' | 'old'), status (o caminho no servidor), original, memo (agy), fakeAgy, now,
   * dataDefault ('Terminus' | 'ZNotch' | 'both': sem TERMINUS_DATA_DIR, numa casa de cada lado) }
   */
  const CASES = [
    // -- a statusline: a pasta e o git --
    { name: 'a linha de sempre', input: sl() },
    { name: 'mudanças não commitadas', input: sl(at(REPO.sujo)) },
    { name: 'à frente e atrás', input: sl(at(REPO.afrente)) },
    { name: 'HEAD solto', input: sl(at(REPO.solto)) },
    { name: 'repositório sem commit', input: sl(at(REPO.vazio)) },
    { name: 'fora de um repositório (só o cwd)', input: sl({ cwd: REPO.simples, workspace: undefined }) },
    { name: 'pasta que não existe', input: sl(at(NOWHERE)) },
    { name: 'barras do Windows e barra no fim', input: sl(at('C:\\Users\\ana\\proj\\')) },
    { name: 'current_dir vazio cai no cwd', input: sl({ cwd: REPO.sujo, workspace: { current_dir: '' } }) },
    { name: 'sem pasta', input: sl({ cwd: undefined, workspace: undefined }) },
    { name: 'current_dir número (a linha de erro)', input: sl({ workspace: { current_dir: 5 } }) },
    // -- o modelo --
    { name: 'Fable cru', input: sl({ model: { id: 'claude-fable-5', display_name: 'claude-fable-5' } }) },
    { name: 'Fable amigável', input: sl({ model: { id: 'claude-fable-5', display_name: 'Fable 5' } }) },
    { name: 'Sonnet com data', input: sl({ model: { id: 'claude-sonnet-4-5-20250929' } }) },
    { name: 'Opus com versão e data', input: sl({ model: { id: 'claude-opus-4-1-20250805', display_name: '' } }) },
    { name: 'Opus sem versão', input: sl({ model: { id: 'claude-opus' } }) },
    { name: 'Haiku', input: sl({ model: { id: 'claude-haiku-4-5', display_name: 'Haiku 4.5' } }) },
    { name: 'modelo desconhecido', input: sl({ model: { id: 'gpt-x', display_name: '' } }) },
    { name: 'modelo cru desconhecido', input: sl({ model: { id: 'claude-mystery-9' } }) },
    { name: 'sem modelo', input: sl({ model: undefined }) },
    { name: 'modelo em texto', input: sl({ model: 'opus' }) },
    { name: 'display_name número', input: sl({ model: { display_name: 12 } }) },
    { name: 'id número cru (a linha de erro)', input: sl({ model: { id: 12345678 } }) },
    { name: 'id lista', input: sl({ model: { id: ['claude-haiku-9'], display_name: 'Haiku' } }) },
    // -- o esforço --
    ...['low', 'medium', 'xhigh', 'max', 'turbo', 'HIGH', 'constructor', '__proto__', 5, '', 0, true].map((level) => ({ name: `esforço ${JSON.stringify(level)}`, input: sl({ effort: { level } }) })),
    { name: 'sem thinking e com o modo rápido', input: sl({ thinking: { enabled: false }, fast_mode: true, effort: undefined }) },
    { name: 'thinking "true" (texto)', input: sl({ thinking: { enabled: 'true' }, fast_mode: 'true' }) },
    // -- o ultracode --
    { name: 'ultracode com COLUMNS', input: sl({ effort: { level: 'ultracode' } }), env: { COLUMNS: '160' } },
    { name: 'ultracode sem COLUMNS', input: sl({ effort: { level: 'Ultracode' } }) },
    { name: 'ultracode com COLUMNS=1', input: sl({ effort: { level: 'ultracode' } }), env: { COLUMNS: '1' } },
    { name: 'ultracode com COLUMNS estranho', input: sl({ effort: { level: 'ultracode' } }), env: { COLUMNS: ' 90px' } },
    { name: 'ultracode com emoji na conta e no Fable', input: sl({ effort: { level: 'ultracode' }, model: { id: 'claude-fable-5', display_name: 'Fable 5 😀' } }), env: { COLUMNS: '120' }, home: ACC({ oauthAccount: { displayName: 'Ana 😀 Souza' } }) },
    { name: 'ultracode com o status fora do normal', input: sl({ effort: { level: 'ultracode' } }), env: { COLUMNS: '200' }, cache: cacheAt(NOW - 60_000, { indicator: 'minor', components: INCIDENT }) },
    { name: 'CLAUDE_STATUSLINE_ULTRACODE=on', input: sl(), env: { CLAUDE_STATUSLINE_ULTRACODE: 'on', COLUMNS: '100' } },
    { name: 'CLAUDE_STATUSLINE_ULTRACODE=0 com o esforço ultracode', input: sl({ effort: { level: 'ultracode' } }), env: { CLAUDE_STATUSLINE_ULTRACODE: '0' } },
    { name: 'CLAUDE_CODE_EFFORT_LEVEL=ultracode', input: sl({ effort: undefined }), env: { CLAUDE_CODE_EFFORT_LEVEL: 'ULTRACODE' } },
    { name: 'ultracode: true no payload', input: sl({ ultracode: true }) },
    {
      name: 'o /effort ultracode do transcript mais novo',
      input: sl(at(ULTRA)),
      home: { [`.claude/projects/${enc(ULTRA)}/velho.jsonl`]: { text: transcript('high'), mtime: NOW / 1000 - 3600 }, [`.claude/projects/${enc(ULTRA)}/novo.jsonl`]: { text: `{"type":"assistant"}\n${transcript('max', 'ultracode')}{quebrado <local-command-stdout>Set effort level to high\n`, mtime: NOW / 1000 - 60 } },
      env: { COLUMNS: '140' },
    },
    { name: 'o /effort high do transcript mais novo desliga', input: sl({ ...at(ULTRA), effort: undefined }), home: { [`.claude/projects/${enc(ULTRA)}/velho.jsonl`]: { text: transcript('ultracode'), mtime: NOW / 1000 - 3600 }, [`.claude/projects/${enc(ULTRA)}/novo.jsonl`]: { text: transcript('high'), mtime: NOW / 1000 - 60 } }, files: {} },
    { name: 'ultracode no settings.json da casa', input: sl({ ...at(ULTRA), effort: undefined }), home: { '.claude/settings.json': JSON.stringify({ ultracode: true, model: 'opus' }) } },
    { name: 'ultracode no settings.local.json do projeto', input: sl({ cwd: path.join(base, 'projeto-ultra'), workspace: { current_dir: NOWHERE, project_dir: path.join(base, 'projeto-ultra') } }), files: { 'projeto-ultra/.claude/settings.local.json': '{"ultracode":true}' } },
    { name: 'project_dir número (o settings não conta)', input: sl({ workspace: { current_dir: ULTRA, project_dir: 7 }, effort: undefined }), home: { '.claude/settings.json': '{"ultracode":true}' } },
    // -- o contexto --
    ...[0, 49.5, 50, 79.99, 80, 99.6, '42', null, 'abc', [7], true].map((p) => ({ name: `contexto em ${JSON.stringify(p)}%`, input: sl(ctx({ used_percentage: p })) })),
    { name: 'tokens no empate (1250 → 1.3k)', input: sl(ctx({ total_input_tokens: 1250, total_output_tokens: 0 })) },
    { name: 'tokens no empate (1.25M → 1.3M)', input: sl(ctx({ total_input_tokens: 1_000_000, total_output_tokens: 250_000, context_window_size: 1_000_000 })) },
    { name: 'tokens poucos', input: sl(ctx({ total_input_tokens: 999, total_output_tokens: undefined, context_window_size: 0 })) },
    { name: 'tokens em texto (o + junta)', input: sl(ctx({ total_input_tokens: '5', total_output_tokens: 3, context_window_size: '200000' })) },
    { name: 'tokens objeto', input: sl(ctx({ total_input_tokens: { a: 1 }, total_output_tokens: null, context_window_size: [1500] })) },
    { name: 'tokens enormes', input: sl(ctx({ total_input_tokens: 1e300, total_output_tokens: 1e300, context_window_size: 1e22 })) },
    { name: 'sem contexto', input: sl({ context_window: undefined }) },
    // -- os limites --
    { name: 'só a sessão de 5 h', input: sl(rate({ used_percentage: 60, resets_at: S(30 * 60 + 10) }, null)) },
    { name: 'só a semana', input: sl(rate(null, { used_percentage: 85, resets_at: S(25 * 3600) })) },
    { name: 'sem limites', input: sl({ rate_limits: undefined }) },
    { name: 'limites no máximo e acima', input: sl(rate({ used_percentage: 100, resets_at: S(30) }, { used_percentage: 150, resets_at: S(-5) })) },
    { name: 'limites negativos e em texto', input: sl(rate({ used_percentage: -5, resets_at: String(S(4000)) }, { used_percentage: 'abc', resets_at: 0 })) },
    { name: 'limites sem prazo', input: sl(rate({ used_percentage: 12.5 }, { used_percentage: 0.4, resets_at: null })) },
    { name: 'limites null', input: sl(rate({ used_percentage: null }, { used_percentage: undefined, resets_at: S(100) })) },
    { name: 'rate_limits em texto', input: sl({ rate_limits: 'x' }) },
    // -- a conta --
    { name: 'sem .claude.json', input: sl(), home: ACC(null) },
    { name: 'só o fullName', input: sl(), home: ACC({ oauthAccount: { fullName: 'Ana Maria Souza' } }) },
    { name: 'sem oauthAccount', input: sl(), home: ACC({}) },
    { name: '.claude.json ilegível', input: sl(), home: ACC('{oi') },
    { name: 'displayName número', input: sl(), home: ACC({ oauthAccount: { displayName: 42 } }) },
    { name: 'oauthAccount em texto', input: sl(), home: ACC({ oauthAccount: 'x' }) },
    { name: 'CLAUDE_CONFIG_DIR', input: sl(), env: { CLAUDE_CONFIG_DIR: (c) => path.join(c.caseDir, 'outra') }, files: { 'outra/.claude.json': JSON.stringify({ oauthAccount: { displayName: 'Bia Lima' } }) } },
    // -- o status da Anthropic --
    { name: 'status fora do normal', input: sl(), cache: cacheAt(NOW - 60_000, { indicator: 'minor', components: INCIDENT }) },
    { name: 'status fora do normal e velho (busca e mostra)', input: sl(), cache: cacheAt(NOW - 4 * 60_000, { indicator: 'minor', components: INCIDENT }), status: '/ok' },
    { name: 'status normal e velho (busca)', input: sl(), cache: cacheAt(NOW - 11 * 60_000), status: '/incidente' },
    { name: 'status de mais de 30 min (some)', input: sl(), cache: { checkedAt: NOW - 31 * 60_000, attemptedAt: NOW - 60_000, indicator: 'critical', components: [] } },
    ...['critical', 'major', 'maintenance', 'estranho', 5].map((ind) => ({ name: `indicador ${JSON.stringify(ind)}`, input: sl(), cache: cacheAt(NOW - 1000, { indicator: ind }) })),
    { name: 'componentes em manutenção e fora do ar', input: sl(), cache: cacheAt(NOW - 1000, { components: [{ name: 'Claude Console (console.anthropic.com)', status: 'under_maintenance' }, { name: 'X', status: 'major_outage' }, { status: 'partial_outage' }, 'texto', { name: 'Claude API', status: 'operational' }] }) },
    { name: 'componente null (a linha de erro)', input: sl(), cache: cacheAt(NOW - 1000, { indicator: 'minor', components: [null] }) },
    { name: 'componentes em texto (a linha de erro)', input: sl(), cache: cacheAt(NOW - 1000, { components: 'abc' }) },
    { name: 'cache ilegível (busca)', input: sl(), cache: '{oi', status: '/incidente' },
    { name: 'sem cache (busca)', input: sl(), cache: null, status: '/ok' },
    { name: 'cache com a trava nova (não busca)', input: sl(), cache: null, lock: 'fresh' },
    { name: 'cache com a trava velha (busca)', input: sl(), cache: null, lock: 'old', status: '/incidente' },
    { name: 'a busca falha e guarda a tentativa', input: sl(), cache: { b: 1, 10: 2, checkedAt: NOW - 11 * 60_000, attemptedAt: NOW - 11 * 60_000, indicator: 'none' }, status: '/503' },
    { name: 'cache numa lista', input: sl(), cache: '[1,2]', status: '/503' },
    // -- o retrato --
    { name: 'session_id com espaço (sem retrato)', input: sl({ session_id: 'sess 1' }) },
    { name: 'session_id número', input: sl({ session_id: 123 }) },
    { name: 'session_id lista', input: sl({ session_id: ['abc'] }) },
    { name: 'session_id true', input: sl({ session_id: true }) },
    { name: 'session_id com quebra no fim', input: sl({ session_id: 'abc\n' }) },
    { name: 'sem session_id', input: sl({ session_id: undefined }) },
    { name: 'o JSON do payload como o JavaScript o escreve', input: '{"session_id":"chaves","b":1,"10":2,"a":[1.0,-0,1e21,12345678901234567890,0.1],"2":{"z":"ação 😀 \\u2028 \\u0001 \\u007f \\"x\\" \\\\"},"b":3,"__proto__":{"x":1}}' },
    { name: 'payload grande', input: sl({ grande: 'é'.repeat(200_000) }) },
    // -- o stdin --
    ...[['vazio', ''], ['inválido', '{oi'], ['null', 'null'], ['lista', '[1,2]'], ['número', '7'], ['texto', '"x"']].map(([n, input]) => ({ name: `stdin ${n}`, input })),
    { name: 'stdin com BOM', input: `\uFEFF${JSON.stringify(sl())}` },
    { name: 'stdin com espaços e CRLF', input: `  ${JSON.stringify(sl())}\r\n` },
    { name: 'stdin com UTF-8 quebrado', input: Buffer.concat([Buffer.from('{"session_id":"quebrado","model":{"display_name":"Opus '), Buffer.from([0xff, 0xc3]), Buffer.from('"},"cwd":"x"}')]) },
    // -- a pasta de dados padrão --
    { name: 'a pasta padrão', input: sl(), dataDefault: 'Terminus' },
    { name: 'a pasta antiga (ZNotch) vale sozinha', input: sl(), dataDefault: 'ZNotch' },
    { name: 'as duas pastas: a nova vence', input: sl(), dataDefault: 'both' },

    // -- a corrente (--chain) --
    { name: 'corrente sem a de antes', kind: 'chain', input: sl() },
    { name: 'corrente com a de antes', kind: 'chain', input: sl(), original: original(ORIG) },
    { name: 'a de antes sai com 3', kind: 'chain', input: sl({ sair: 3 }), original: original(ORIG) },
    { name: 'TERMINUS_CHAIN=1 (só o retrato)', kind: 'chain', input: sl(), original: original(ORIG), env: { TERMINUS_CHAIN: '1' } },
    { name: 'ZNOTCH_CHAIN=1', kind: 'chain', input: sl(), original: original(ORIG), env: { ZNOTCH_CHAIN: 'x' } },
    { name: 'original.json ilegível', kind: 'chain', input: sl(), original: '{oi' },
    { name: 'command só com espaços', kind: 'chain', input: sl(), original: { command: '   ' } },
    { name: 'command número', kind: 'chain', input: sl(), original: { command: 5 } },
    { name: 'original null', kind: 'chain', input: sl(), original: 'null' },
    { name: 'a de antes com %VAR% (o cmd no Windows)', kind: 'chain', input: sl(), original: original(ORIG_CMD) },
    { name: 'a de antes não lê a entrada', kind: 'chain', input: sl(), original: original(`"${node}" -e "process.stdout.write('sem ler\\n')"`) },
    { name: 'a de antes com uma entrada grande', kind: 'chain', input: sl({ grande: 'ç'.repeat(300_000) }), original: original(ORIG) },
    isWin
      ? { name: 'o cmd não existe', kind: 'chain', input: sl(), original: original('echo %TERMINUS_CHAIN%'), env: { ComSpec: 'C:\\nao\\existe\\cmd.exe' } }
      : { name: 'o shell não existe', kind: 'chain', input: sl(), original: original(ORIG), env: { SHELL: '/nao/existe/sh' } },
    { name: 'corrente: outro modelo', kind: 'chain', input: sl({ model: { id: 'gpt-5', display_name: '' }, effort: { level: 'HIGH' } }) },
    { name: 'corrente: Fable e esforço 0', kind: 'chain', input: sl({ model: { display_name: 'Fable 5' }, effort: { level: 0 } }) },
    { name: 'corrente: modelo número', kind: 'chain', input: sl({ model: { id: 5 }, effort: { level: ['Max'] } }) },
    { name: 'corrente: sem modelo, HEAD solto', kind: 'chain', input: sl({ model: undefined, ...at(REPO.solto) }) },
    { name: 'corrente: sessão inválida', kind: 'chain', input: sl({ session_id: 'a b' }), original: original(ORIG) },
    { name: 'corrente: stdin inválido', kind: 'chain', input: '{oi', original: original(ORIG) },
    { name: 'corrente: current_dir número', kind: 'chain', input: sl({ workspace: { current_dir: 5 } }), original: original(ORIG) },
    { name: 'corrente: CLAUDE_CONFIG_DIR', kind: 'chain', input: sl(), env: { CLAUDE_CONFIG_DIR: (c) => path.join(c.caseDir, 'outra') }, files: { 'outra/.claude.json': JSON.stringify({ oauthAccount: { fullName: 'Bia Lima' } }) } },
    { name: 'corrente: a pasta padrão', kind: 'chain', input: sl(), dataDefault: 'Terminus' },

    // -- a busca do status (`--status-fetch`) --
    { name: 'busca: tudo normal', kind: 'fetch', cache: null, status: '/ok' },
    { name: 'busca: incidente', kind: 'fetch', cache: null, status: '/incidente' },
    { name: 'busca: 503 com o cache de antes', kind: 'fetch', cache: { b: 1, 10: 2, checkedAt: NOW - 5000, attemptedAt: NOW - 5000, indicator: 'minor', components: INCIDENT }, status: '/503' },
    { name: 'busca: 503 sem cache', kind: 'fetch', cache: null, status: '/503' },
    { name: 'busca: 503 com o cache numa lista', kind: 'fetch', cache: '[1,{"a":2}]', status: '/503' },
    { name: 'busca: 503 com o cache em texto', kind: 'fetch', cache: '"ab"', status: '/503' },
    { name: 'busca: o que veio não é JSON', kind: 'fetch', cache: cacheAt(NOW - 5000), status: '/lixo', normError: true },
    { name: 'busca: resposta vazia', kind: 'fetch', cache: null, status: '/vazio', normError: true },
    { name: 'busca: com BOM', kind: 'fetch', cache: null, status: '/bom' },
    { name: 'busca: componentes estranhos', kind: 'fetch', cache: null, status: '/estranho' },
    { name: 'busca: null', kind: 'fetch', cache: null, status: '/nulo' },
    { name: 'busca: componentes num objeto', kind: 'fetch', cache: null, status: '/objeto', normError: true },
    { name: 'busca: componente null', kind: 'fetch', cache: null, status: '/com-nulo', normError: true },
    { name: 'busca: 404', kind: 'fetch', cache: null, status: '/nada' },
    { name: 'busca: solta a trava', kind: 'fetch', cache: null, status: '/ok', lock: 'fresh', waitLock: true },

    // -- o agy --
    { name: 'agy: a linha de sempre (Argon, a semana)', kind: 'agy', input: agy() },
    { name: 'agy: a vez do Argon (25 s depois)', kind: 'agy', input: agy(), now: NOW_ODD },
    { name: 'agy: Flash com thinking', kind: 'agy', input: agy({ model: { id: 'gemini-3.8-flash', display_name: 'Gemini 3.8 Flash (Thinking)' } }) },
    { name: 'agy: Claude dentro do agy', kind: 'agy', input: agy({ model: { id: 'Claude Sonnet 4.6 (Thinking)' }, quota: { ...agy().quota, '3p-5h': { remaining_fraction: 0.4, reset_in_seconds: 3600 } } }) },
    { name: 'agy: Opus no agy', kind: 'agy', input: agy({ model: { id: 'claude-opus-4-6', display_name: 'Claude Opus 4.6 (High)' }, effort: { level: 'max' } }) },
    { name: 'agy: só a cota do modelo (5 h)', kind: 'agy', input: agy({ model: { id: 'gemini-3.8-flash' }, quota: { 'gemini-3.8-flash': { remaining_fraction: 0.73, reset_in_seconds: 3 * 3600 }, 'gemini-3.8-pro': { remaining_fraction: 0.1, reset_in_seconds: 60 } } }) },
    { name: 'agy: só a cota do modelo (a semana)', kind: 'agy', input: agy({ model: { id: 'x' }, quota: { x: { remaining_fraction: 0.5, reset_time: iso(NOW + 3 * 86400_000) } } }) },
    { name: 'agy: a primeira cota quando o modelo não tem', kind: 'agy', input: agy({ model: { id: 'outro' }, quota: { 10: { remaining_fraction: 0.2 }, b: { remaining_fraction: 0.9, reset_in_seconds: 100 } } }) },
    { name: 'agy: os formatos do reset_time', kind: 'agy', input: agy({ quota: { 'gemini-5h': { remaining_fraction: 0.5, reset_time: '2026-12-31T23:59:59.5+02:00' }, 'gemini-weekly': { remaining_fraction: 0.25, reset_time: iso(NOW + 2 * 86400_000).slice(0, 10) }, 'gemini-argon-wtu-weekly': { remaining_fraction: 0.1, reset_time: 'amanhã', reset_in_seconds: 60 } } }), now: NOW_ODD },
    { name: 'agy: cota numa lista', kind: 'agy', input: agy({ model: { id: '0' }, quota: [{ remaining_fraction: 0.6, reset_in_seconds: 999999 }] }) },
    { name: 'agy: cota em texto', kind: 'agy', input: agy({ quota: 'x' }) },
    { name: 'agy: rate_limits do Claude', kind: 'agy', input: agy({ rate_limits: { five_hour: { used_percentage: 33, resets_at: S(3600) }, seven_day: { used_percentage: 90, resets_at: S(86400 * 2) } } }) },
    { name: 'agy: o contexto pelos tokens', kind: 'agy', input: agy({ context_window: { total_input_tokens: 500_000, total_output_tokens: 24_288, context_window_size: 1_048_576 } }) },
    { name: 'agy: contexto com o % e tamanho zero', kind: 'agy', input: agy({ context_window: { total_input_tokens: 10, used_percentage: 12.5, context_window_size: 0 } }) },
    { name: 'agy: fora de um repositório (o vcs)', kind: 'agy', input: agy({ ...at(REPO.simples), vcs: { branch: 'feature/x', dirty: 1 } }) },
    { name: 'agy: o git vence o vcs', kind: 'agy', input: agy({ ...at(REPO.afrente), vcs: { branch: 'outro', dirty: true } }) },
    { name: 'agy: repositório sem commit e vcs', kind: 'agy', input: agy({ ...at(REPO.vazio), vcs: { branch: 7 } }) },
    { name: 'agy: HEAD solto', kind: 'agy', input: agy(at(REPO.solto)) },
    { name: 'agy: o esforço pelo model.effort', kind: 'agy', input: agy({ model: { id: 'gemini-x-pro', display_name: 'Gemini X Pro', effort: 'LOW' } }) },
    { name: 'agy: esforço ultracode e herdado', kind: 'agy', input: agy({ effort: { level: 'ultracode' }, model: { display_name: 'Lite (constructor)' } }) },
    { name: 'agy: esforço constructor', kind: 'agy', input: agy({ effort: { level: 'constructor' } }) },
    { name: 'agy: o modo rápido e o thinking', kind: 'agy', input: agy({ thinking: { enabled: 1 }, fast_mode: true, model: { display_name: 'Ultra (high)' } }) },
    { name: 'agy: modelo em texto', kind: 'agy', input: agy({ model: 'gemini' }) },
    { name: 'agy: a conversa curta (sem retrato)', kind: 'agy', input: agy({ conversation_id: 'abc', session_id: 'sess-agy-curta' }) },
    { name: 'agy: sem conversa, a sessão', kind: 'agy', input: agy({ conversation_id: undefined, session_id: 'sess-agy-0001' }) },
    { name: 'agy: a conversa com caracteres de fora', kind: 'agy', input: agy({ conversation_id: 'conv/../../x1234' }) },
    { name: 'agy: a conversa número', kind: 'agy', input: agy({ conversation_id: 1234567890 }) },
    { name: 'agy: sem memória do pid (sobe os pais)', kind: 'agy', input: agy({ conversation_id: 'conv-sem-memo-1' }), memo: false },
    { name: 'agy: memória de um pid morto', kind: 'agy', input: agy({ conversation_id: 'conv-pid-morto' }), memo: 'dead' },
    { name: 'agy: memória ilegível', kind: 'agy', input: agy({ conversation_id: 'conv-pid-texto' }), memo: ' 12abc ' },
    { name: 'agy: debaixo de um agy (de mentira)', kind: 'agy', input: agy({ conversation_id: 'conv-agy-de-verdade' }), memo: false, fakeAgy: true },
    { name: 'agy: a conta em fullName', kind: 'agy', input: agy(), home: ACC({ oauthAccount: { fullName: 'Ana Maria Souza' } }) },
    { name: 'agy: sem conta', kind: 'agy', input: agy(), home: ACC(null) },
    ...[['vazio', ''], ['inválido', '{oi'], ['null', 'null'], ['lista', '[1]']].map(([n, input]) => ({ name: `agy: stdin ${n}`, kind: 'agy', input })),
    { name: 'agy: stdin com BOM', kind: 'agy', input: `\uFEFF${JSON.stringify(agy())}` },
    { name: 'agy: current_dir número (a linha de erro)', kind: 'agy', input: agy({ workspace: { current_dir: 5 } }) },
    { name: 'agy: a pasta padrão', kind: 'agy', input: agy(), dataDefault: 'Terminus' },
  ];

  // ---- rodar um caso nos dois lados ----
  const SIDES = ['node', 'agent'];
  const dead = spawnSync(NODE, ['-e', 'process.pid'], { windowsHide: true }).pid;
  let fakeAgyExe = null;
  const defaultData = (home, name) => {
    const b = isWin ? path.join(home, 'AppData', 'Local') : process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support') : path.join(home, '.local', 'state');
    const n = process.platform === 'linux' ? name.toLowerCase() : name;
    return path.join(b, n);
  };

  function command(kind, side, scripts) {
    const nodeArgs = { sl: [path.join(scripts, 'statusline', 'statusline.js')], chain: [path.join(scripts, 'statusline', 'chain.cjs')], fetch: [path.join(scripts, 'statusline', 'statusline.js'), '--status-fetch'], agy: [path.join(scripts, 'agy', 'statusline.cjs')] }[kind];
    if (side === 'node' || selfTest) return [NODE, nodeArgs];
    return [agentBin, { sl: ['statusline'], chain: ['statusline', '--chain'], fetch: ['statusline', '--status-fetch'], agy: ['agy-feed'] }[kind]];
  }

  function makeEnv(c, paths) {
    const e = { ...baseEnv };
    const set = (k, v) => {
      for (const have of Object.keys(e)) if (have.toUpperCase() === k.toUpperCase()) delete e[have];
      if (v != null) e[k] = v;
    };
    for (const k of ['NODE_OPTIONS', 'TZ', 'COLUMNS', 'TEMP', 'TMP', 'TMPDIR', 'USERPROFILE', 'HOME', 'ELECTRON_RUN_AS_NODE']) set(k, null);
    set('NODE_OPTIONS', `--require "${CLOCK}"`);
    if (!isWin) set('TZ', 'America/Sao_Paulo');
    for (const k of ['TEMP', 'TMP', 'TMPDIR']) set(k, paths.tmp);
    set('USERPROFILE', paths.home);
    set('HOME', paths.home);
    if (isWin && c.dataDefault) set('LOCALAPPDATA', path.join(paths.home, 'AppData', 'Local'));
    set('TERMINUS_DATA_DIR', c.dataDefault ? null : paths.data);
    set('TERMINUS_AGENT_TEST_NOW', String(c.now ?? NOW));
    set('TERMINUS_AGENT_TEST_STATUS_API', `${server.url}${c.status ?? '/ok'}`);
    if ((c.kind ?? 'sl') === 'chain') set('ELECTRON_RUN_AS_NODE', '1');
    for (const [k, v] of Object.entries(c.env ?? {})) set(k, typeof v === 'function' ? v(paths) : v);
    return e;
  }

  function prepare(c, caseDir, side) {
    const sd = path.join(caseDir, side);
    const home = c.dataDefault || c.fakeAgy ? path.join(sd, 'casa') : path.join(caseDir, 'casa');
    const tmp = path.join(sd, 'tmp');
    const data = c.dataDefault ? defaultData(home, c.dataDefault === 'ZNotch' ? 'ZNotch' : 'Terminus') : path.join(sd, 'dados');
    const scripts = c.dataDefault ? path.join(sd, 'bin') : data;
    const paths = { caseDir, sd, home, tmp, data, scripts };
    fs.mkdirSync(tmp, { recursive: true });
    if (c.dataDefault === 'both') fs.mkdirSync(defaultData(home, 'ZNotch'), { recursive: true });
    if (c.dataDefault) fs.mkdirSync(data, { recursive: true });
    write(path.join(scripts, 'statusline', 'statusline.js'), fs.readFileSync(path.join(electron, 'statusline.js')));
    write(path.join(scripts, 'statusline', 'chain.cjs'), fs.readFileSync(path.join(electron, 'chain.cjs')));
    write(path.join(scripts, 'agy', 'statusline.cjs'), fs.readFileSync(path.join(electron, 'agy-feed.cjs')));
    if (!fs.existsSync(home) || c.dataDefault || c.fakeAgy) {
      const files = { ...ACC({ oauthAccount: { accountUuid: 'u-1', emailAddress: 'ana@exemplo.com', displayName: 'Ana Souza' } }), ...(c.home ?? {}) };
      for (const [rel, v] of Object.entries(files)) {
        if (v == null) continue;
        const f = path.join(home, ...rel.split('/'));
        write(f, typeof v === 'object' && !Buffer.isBuffer(v) ? v.text : v);
        if (typeof v === 'object' && v.mtime) fs.utimesSync(f, v.mtime, v.mtime);
      }
      fs.mkdirSync(home, { recursive: true });
    }
    for (const [rel, v] of Object.entries(c.files ?? {})) if (!fs.existsSync(path.join(caseDir, ...rel.split('/')))) write(path.join(caseDir, ...rel.split('/')), v);
    const cacheFile = path.join(tmp, 'claude-statusline-status.json');
    const cache = c.cache === undefined ? cacheAt(NOW) : c.cache;
    if (cache !== null) write(cacheFile, typeof cache === 'string' ? cache : JSON.stringify(cache));
    if (c.lock) {
      write(`${cacheFile}.lock`, '99999');
      if (c.lock === 'old') fs.utimesSync(`${cacheFile}.lock`, (NOW - 120_000) / 1000, (NOW - 120_000) / 1000);
    }
    if (c.original !== undefined) write(path.join(data, 'statusline', 'original.json'), typeof c.original === 'string' ? c.original : JSON.stringify(c.original, null, 2));
    const input = c.input;
    if ((c.kind === 'agy') && input && typeof input === 'object' && !Buffer.isBuffer(input) && c.memo !== false) {
      const id = String(input.conversation_id || input.session_id || '');
      if (/^[\w-]{8,80}$/.test(id)) write(path.join(data, 'agy', 'feed', `${id}.pid`), c.memo === 'dead' ? String(dead) : typeof c.memo === 'string' ? c.memo : String(process.pid));
    }
    return { ...paths, cacheFile };
  }

  async function runSide(c, caseDir, side) {
    const p = prepare(c, caseDir, side);
    const kind = c.kind ?? 'sl';
    let [cmd, args] = command(kind, side, p.scripts);
    if (c.fakeAgy) {
      args = [path.join(here, 'fake-agy.cjs'), cmd, ...args];
      cmd = fakeAgyExe;
    }
    const input = c.input === undefined ? '' : typeof c.input === 'string' || Buffer.isBuffer(c.input) ? c.input : JSON.stringify(c.input);
    const r = await runIt(cmd, args, { input, env: makeEnv(c, p), cwd: base });
    // a busca solta do status: o fim dela é a trava sumir
    if (c.lock !== 'fresh' || c.waitLock) {
      if (!(await waitFor(() => !fs.existsSync(`${p.cacheFile}.lock`), 20_000))) console.log(`(${c.name}: ${side}: a trava do status não sumiu)`);
    }
    let files = tree(c.dataDefault ? p.home : p.data);
    let cache = fs.existsSync(p.cacheFile) ? fs.readFileSync(p.cacheFile, 'utf8') : '(sem cache)';
    if (fs.existsSync(`${p.cacheFile}.lock`)) cache += '\n(com a trava)';
    if (c.fakeAgy && r.pid) {
      files = files.replace(new RegExp(`"(ppid|agyPid)":${r.pid}\\b`, 'g'), '"$1":"<agy>"').replace(new RegExp(`\\.pid\\n${r.pid}$`, 'm'), '.pid\n<agy>');
    }
    if (c.normError) cache = cache.replace(/"error":"(?:[^"\\]|\\.)*"/, '"error":"<erro>"');
    return { ...r, files, cache };
  }

  if (CASES.some((c) => c.fakeAgy)) {
    fakeAgyExe = path.join(base, 'agy-de-mentira', isWin ? 'agy.exe' : 'agy');
    fs.mkdirSync(path.dirname(fakeAgyExe), { recursive: true });
    fs.copyFileSync(NODE, fakeAgyExe);
    if (!isWin) fs.chmodSync(fakeAgyExe, 0o755);
  }

  let n = 0;
  for (const c of CASES) {
    const kind = c.kind ?? 'sl';
    let a;
    let b;
    let diffs;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const caseDir = path.join(base, 'casos', `${n}-${attempt}`);
      a = await runSide(c, caseDir, 'node');
      b = await runSide(c, caseDir, 'agent');
      diffs = [!a.out.equals(b.out) && 'stdout', a.code !== b.code && 'código', a.files !== b.files && 'arquivos', a.cache !== b.cache && 'cache', kind === 'chain' && !a.err.equals(b.err) && 'stderr'].filter(Boolean);
      if (!diffs.length) break;
      if (attempt < 3) console.log(`(${c.name}: diferente na rodada ${attempt} (${diffs.join(', ')}); de novo)`);
    }
    n++;
    const label = `${kind === 'sl' ? 'statusline' : kind === 'chain' ? 'statusline --chain' : kind === 'fetch' ? 'statusline --status-fetch' : 'agy-feed'} ${c.name}`;
    same(`${label}: stdout`, a.out, b.out);
    check(`${label}: código de saída`, a.code === b.code, `${a.code} ≠ ${b.code} ${b.err.toString().slice(0, 300)}`);
    same(`${label}: os arquivos`, a.files, b.files);
    same(`${label}: o cache do status`, a.cache, b.cache);
    if (kind === 'chain') same(`${label}: stderr`, a.err, b.err);
    if (kind !== 'chain' && b.err.length) console.log(`(${label}: o stderr do agent: ${b.err.toString().slice(0, 300)})`);
  }

  // ---- o que se confere só no binário ----
  if (!selfTest) {
    const help = spawnSync(agentBin, ['--help'], { encoding: 'utf8' });
    check('--help: statusline [--chain] e agy-feed (o doutor só aponta para o que aparece ali)', /\bstatusline \[--chain\]/.test(help.stdout) && /\bagy-feed\b/.test(help.stdout), help.stdout);
    // o --chain do lançador do Windows (if /i "%~1"=="--chain") não liga para maiúsculas
    if (isWin) {
      const caseDir = path.join(base, 'casos', 'maiusculas');
      const c = { name: '--CHAIN', kind: 'chain', input: sl(), original: original(ORIG) };
      const p = prepare(c, caseDir, 'agent');
      const r = await runIt(agentBin, ['statusline', '--CHAIN'], { input: JSON.stringify(sl()), env: makeEnv(c, p), cwd: base });
      check('statusline --CHAIN no Windows é a corrente', r.out.toString().startsWith('antes: '), r.out.toString());
    }
    // o retrato da statusline é o que o painel lê (o mesmo formato do Electron)
    const caseDir = path.join(base, 'casos', 'retrato');
    const c = { name: 'retrato', input: sl() };
    const p = prepare(c, caseDir, 'agent');
    await runIt(agentBin, ['statusline'], { input: JSON.stringify(sl()), env: makeEnv(c, p), cwd: base });
    let feed = null;
    try {
      feed = JSON.parse(fs.readFileSync(path.join(p.data, 'feed', 'sess-1a2b3c4d.json'), 'utf8'));
    } catch {}
    check(
      'o retrato: v, receivedAt, payload e computed',
      feed?.v === 1 && feed.receivedAt === NOW && feed.payload?.session_id === 'sess-1a2b3c4d' && feed.computed?.git?.branch === 'principal' && feed.computed?.model?.family === 'opus' && feed.computed?.effort === 'high' && feed.computed?.account === 'Ana Souza',
      JSON.stringify(feed)?.slice(0, 400),
    );
  }
  await server.close();
}
