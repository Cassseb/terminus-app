#!/usr/bin/env node
// ~/.claude/statusline.js
// Claude Code statusLine — modern colored layout for Windows Terminal
// Reads session JSON from stdin and prints a single styled status line.

'use strict';

// ─── ANSI helpers ────────────────────────────────────────────────────────────
const R    = '\x1b[0m';
const FG   = (r,g,b) => `\x1b[38;2;${r};${g};${b}m`;
const BG   = (r,g,b) => `\x1b[48;2;${r};${g};${b}m`;
const DIM  = '\x1b[2m';
const BOLD = '\x1b[1m';

const C = {
  // Model colors
  opus:    FG(200, 130, 255),
  sonnet:  FG( 80, 200, 255),
  haiku:   FG(100, 220, 130),
  fable:   FG(255, 150, 180),
  other:   FG(200, 200, 200),

  // UI
  dir:        FG(160, 160, 200),
  git:        FG(230, 170,  70),
  dirty:      FG(255, 120,  90),   // marcador de mudanças não commitadas
  sep:        FG( 70,  70, 100),

  // Rate-limit windows — cores bem distintas para diferenciar 5h (sessão) de
  // 7d (semanal) à primeira vista, além do rótulo e do ícone.
  sessLabel:  FG(100, 190, 255),   // azul-céu → janela curta (sessão de 5h)
  weekLabel:  FG(255, 175,  70),   // âmbar    → janela longa (semana de 7d)
  rateDiv:    FG(120, 120, 165),   // divisor mais visível entre os dois blocos
  time:       FG(120, 120, 160),
  tok:        FG(180, 180, 220),
  tokLabel:   FG(100, 100, 140),
  white:      FG(230, 230, 230),
  acct:       FG(120, 205, 185),   // verde-água → conta logada
  thinking:   FG(165, 150, 220),   // lavanda apagada → ∴ thinking ligado
  fast:       FG(255, 120,  20),   // laranja do próprio Claude Code → ↯ fast mode

  // Status da Anthropic (status.claude.com), por gravidade
  statusWarn: FG(230, 180,  40),   // lentidão · instabilidade · manutenção
  statusBad:  FG(255, 130,  50),   // falha parcial
  statusDown: FG(230,  60,  60),   // fora do ar

  // Bar
  barFillBlue:  FG( 70, 150, 255),
  barFillGreen: FG( 60, 200,  90),  // escala verde→âmbar→vermelho, usada só no 7d
  barFillYel:   FG(230, 180,  40),
  barFillRed:   FG(230,  60,  60),
  barEmpty:     FG( 55,  55,  75),

  // Reset timer
  reset:      FG(140, 140, 170),
  resetWarn:  FG(230,  60,  60),
};

const SEP = `${C.sep}  ·  ${R}`;
const TIGHT_SEP = `${C.sep} · ${R}`;   // entre conta, pasta e modelo

// ─── Fable badge (dourado→magenta→violeta) ────────────────────────────────────
// Fable é tratado pelo usuário como o "modelo principal/maior" — merece um
// destaque bem mais marcante que o bold simples usado em Opus/Sonnet/Haiku.
// Reaproveita `sampleGradient` (definida abaixo) para pintar o nome letra a
// letra num gradiente vibrante, com leve shimmer (fase baseada no relógio) a
// cada render, similar em espírito ao ripple do ultracode mas aplicado só ao
// nome do modelo (foreground), não ao fundo da linha inteira.
const FABLE_GRAD_STOPS = [
  [255, 205,  60],   // dourado
  [255, 110, 190],   // magenta/rosa vibrante (evolução do rosa original)
  [190,  90, 255],   // violeta
  [255, 205,  60],   // volta ao dourado → looping suave
];

function gradientText(text, stops, phase = 0) {
  const chars = Array.from(String(text ?? ''));
  const n = chars.length || 1;
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const t = i / n + phase;
    const [r, g, b] = sampleGradient(stops, t);
    out += `${FG(r, g, b)}${chars[i]}`;
  }
  return out;
}

// ─── Ultracode (violet-ripple) ─────────────────────────────────────────────────
// Replica a identidade visual que o Claude Code usa para o modo ultracode do
// Opus 4.8: um gradiente violeta "ripple" (xhigh effort + orquestração de
// workflows). Cada caractere recebe uma cor ao longo do gradiente, com uma
// crista de brilho que desliza pela palavra a cada render → efeito de onda.
function lerp(a, b, t) { return Math.round(a + (b - a) * t); }

function sampleGradient(stops, t) {
  const clamped = ((t % 1) + 1) % 1;            // wrap para [0,1)
  const scaled  = clamped * (stops.length - 1);
  const i       = Math.floor(scaled);
  const frac    = scaled - i;
  const a = stops[i];
  const b = stops[Math.min(i + 1, stops.length - 1)];
  return [lerp(a[0], b[0], frac), lerp(a[1], b[1], frac), lerp(a[2], b[2], frac)];
}

// Paleta de FUNDO do ultracode: violeta MUITO escuro (quase o fundo do
// terminal) para preservar todo o contraste do texto. A crista da onda clareia
// só de leve → shimmer sutil e premium, sem competir com os segmentos.
const VIOLET_BG_STOPS = [
  [ 19,  12,  34],
  [ 26,  16,  46],
  [ 35,  21,  62],
  [ 46,  28,  82],
  [ 35,  21,  62],
  [ 26,  16,  46],
  [ 19,  12,  34],
];

// Distância circular em [0,0.5] entre duas posições normalizadas.
function circDist(a, b) {
  const d = Math.abs(((a - b) % 1 + 1) % 1);
  return Math.min(d, 1 - d);
}

// Ícones Nerd Font que ocupam 2 colunas no terminal — contados corretamente
// para o preenchimento full-width não estourar (gerar "…").
const WIDE_GLYPHS = new Set();  // sem ícones Nerd Font — nada ocupa 2 colunas
const charWidth = (ch) => (WIDE_GLYPHS.has(ch) ? 2 : 1);

// Sobrepõe o fundo violet-ripple por trás de uma statusline JÁ montada,
// preservando a ordem e a cor (foreground) original de cada segmento. Só injeta
// o background gradiente por coluna + a crista de brilho que desliza, e preenche
// com espaços até `width` colunas para a barra atravessar o terminal.
function overlayUltraBG(line, phase, width) {
  // tokeniza em hyperlinks OSC 8, escapes ANSI (SGR) e caracteres visíveis
  const tokens = line.match(/\x1b\][^\x07]*\x07|\x1b\[[0-9;]*m|[\s\S]/g) || [];
  const cells = [];
  let style = '';                          // SGR de fg/atributos desde o último reset
  for (const tk of tokens) {
    if (tk.startsWith('\x1b]')) {
      cells.push({ raw: tk });             // OSC 8: passa intacto e não ocupa coluna
    } else if (tk[0] === '\x1b') {
      if (tk === '\x1b[0m' || tk === '\x1b[m') style = '';
      else style += tk;
    } else {
      cells.push({ ch: tk, style });
    }
  }
  // preenche até a largura do terminal, deixando 1 coluna de margem para nunca
  // estourar (o que geraria o "…" de truncamento do Claude Code).
  const target = width ? width - 1 : null;
  let totalVis = cells.reduce((s, c) => s + (c.raw ? 0 : charWidth(c.ch)), 0);
  if (target) { while (totalVis < target) { cells.push({ ch: ' ', style: '' }); totalVis += 1; } }

  const denom = Math.max(1, totalVis);
  const ph = ((phase % 1) + 1) % 1;
  let out = '', col = 0;
  for (const cell of cells) {
    if (cell.raw) { out += cell.raw; continue; }
    const pos = col / denom;
    let bg = sampleGradient(VIOLET_BG_STOPS, pos + phase);
    // crista sutil: clareia o fundo de leve em direção a um violeta médio
    const crest = Math.max(0, 1 - circDist(pos, ph) * 4.5);
    const glow  = crest * crest;
    bg = [lerp(bg[0], 96, glow * 0.5), lerp(bg[1], 60, glow * 0.5), lerp(bg[2], 150, glow * 0.5)];
    // reset total → aplica o BG → reaplica o estilo original (fg/atributos do
    // segmento) → caractere. Evita vazamento de atributos entre células.
    out += `${R}${BG(bg[0], bg[1], bg[2])}${cell.style}${cell.ch}`;
    col += charWidth(cell.ch);
  }
  return out + R;
}

// Lê o ÚLTIMO `/effort` registrado no transcript da sessão atual, espelhando o
// comando. O Claude Code grava cada `/effort` como uma entrada do tipo
// `<local-command-stdout>Set effort level to <nível>…`. Devolve o nível em
// minúsculas (ex.: "ultracode", "high") ou null se não houver nenhum.
function lastEffortFromTranscript(data) {
  try {
    const fs = require('fs'), path = require('path');
    const home = process.env.USERPROFILE || process.env.HOME || '';
    const cwd  = data?.workspace?.current_dir || data?.cwd || '';
    if (!home || !cwd) return null;
    // cwd → nome do diretório do projeto (ex.: C:\Users\x → C--Users-x)
    const enc = cwd.replace(/[\\/:.]/g, '-');
    const dir = path.join(home, '.claude', 'projects', enc);
    let files;
    try { files = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl')); }
    catch (_) { return null; }
    if (!files.length) return null;
    // transcript da sessão ativa = .jsonl com mtime mais recente
    let best = null, bestM = -1;
    for (const f of files) {
      const m = fs.statSync(path.join(dir, f)).mtimeMs;
      if (m > bestM) { bestM = m; best = f; }
    }
    const fp = path.join(dir, best);
    const size = fs.statSync(fp).size;
    const start = Math.max(0, size - 1024 * 1024);   // só o último 1 MB (rápido)
    const buf = Buffer.alloc(size - start);
    const fd = fs.openSync(fp, 'r');
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    const lines = buf.toString('utf8').split('\n');
    const NEEDLE = '<local-command-stdout>Set effort level to';
    for (let i = lines.length - 1; i >= 0; i--) {
      if (lines[i].indexOf(NEEDLE) < 0) continue;
      let obj; try { obj = JSON.parse(lines[i]); } catch (_) { continue; }
      const c = obj?.message?.content;
      if (typeof c !== 'string') continue;            // ignora tool_results/assistant
      const m = c.match(/^<local-command-stdout>Set effort level to (\w+)/);
      if (m) return m[1].toLowerCase();
    }
    return null;
  } catch (_) { return null; }
}

// Estado base do ultracode vindo do settings.json (user/projeto) — usado quando
// a sessão ainda não teve nenhum `/effort`.
function settingsUltracode(data) {
  try {
    const fs = require('fs'), path = require('path');
    const home = process.env.USERPROFILE || process.env.HOME || '';
    const proj = data?.workspace?.project_dir || data?.cwd || '';
    const candidates = [
      home && path.join(home, '.claude', 'settings.json'),
      proj && path.join(proj, '.claude', 'settings.local.json'),
      proj && path.join(proj, '.claude', 'settings.json'),
    ].filter(Boolean);
    for (const f of candidates) {
      try {
        const cfg = JSON.parse(fs.readFileSync(f, 'utf8'));
        if (cfg && cfg.ultracode === true) return true;
      } catch (_) { /* ignora */ }
    }
  } catch (_) { /* ignora */ }
  return false;
}

// Detecta o modo ultracode. Ordem de prioridade:
//   1. override manual por env (CLAUDE_STATUSLINE_ULTRACODE=1/0);
//   2. payload (à prova de futuro, se a Anthropic expuser);
//   3. ÚLTIMO `/effort` da sessão → espelha o comando (ultracode liga, outro desliga);
//   4. estado base do settings.json (quando ainda não houve `/effort`).
function detectUltracode(data) {
  const force = String(process.env.CLAUDE_STATUSLINE_ULTRACODE || '').toLowerCase();
  if (force === '1' || force === 'true'  || force === 'on')  return true;
  if (force === '0' || force === 'false' || force === 'off') return false;

  const lvl = String(data?.effort?.level || '').toLowerCase();
  if (lvl === 'ultracode') return true;
  if (data?.ultracode === true) return true;
  if (String(process.env.CLAUDE_CODE_EFFORT_LEVEL || '').toLowerCase() === 'ultracode') return true;

  const last = lastEffortFromTranscript(data);
  if (last === 'ultracode') return true;   // /effort ultracode → ativa
  if (last) return false;                  // /effort <outro nível> → desativa

  return settingsUltracode(data);          // sem /effort ainda → estado base
}

// ─── Utility ──────────────────────────────────────────────────────────────────
function ctxColor(pct) {
  if (pct == null) return FG(150, 150, 180);
  if (pct < 50)    return FG( 80, 210,  80);
  if (pct < 80)    return FG(230, 180,  40);
  return                  FG(230,  60,  60);
}

// Reconhece se uma string "parece" um id cru de modelo (ex.: "claude-fable-5",
// "claude-opus-4-1-20250805") em vez de um nome amigável já formatado.
function looksRawModelId(s) {
  if (!s) return true;
  if (/^claude-/i.test(s)) return true;   // prefixo cru típico
  if (/\d{8}/.test(s))     return true;   // sufixo de data (snapshot)
  return false;
}

// Deriva um nome amigável ("Claude Fable 5", "Claude Opus 4.1", ...) a partir
// de model.id / model.display_name. Prioriza um display_name já amigável
// (o caso normal); só reconstrói o nome quando tudo que temos parece cru —
// isso cobre modelos novos/ainda não mapeados (ex.: Fable) sem quebrar os já
// conhecidos (Opus, Sonnet, Haiku).
function friendlyModelName(model) {
  const id   = (model && model.id) || '';
  const disp = (model && model.display_name) || '';

  let candidate = disp;
  if (looksRawModelId(candidate)) candidate = id;

  if (looksRawModelId(candidate)) {
    const lower = (id || disp || '').toLowerCase();
    let family = null;
    if (lower.includes('fable'))       family = 'Fable';
    else if (lower.includes('opus'))   family = 'Opus';
    else if (lower.includes('sonnet')) family = 'Sonnet';
    else if (lower.includes('haiku'))  family = 'Haiku';

    if (family) {
      let ver = lower
        .replace(/^claude-[a-z]+-/, '')   // remove "claude-<family>-"
        .replace(/-\d{8}$/, '')           // remove sufixo de data
        .replace(/-/g, '.');              // "4-1" → "4.1"
      candidate = /^\d/.test(ver) ? `Claude ${family} ${ver}` : `Claude ${family}`;
    } else {
      candidate = disp || id || 'Claude';
    }
  }
  return candidate;
}

function modelStyle(model) {
  const id   = (model && model.id) || '';
  const disp = (model && model.display_name) || '';
  const lower = `${id} ${disp}`.toLowerCase();
  const label = friendlyModelName(model);
  if (lower.includes('opus'))   return { label, color: C.opus,  family: 'opus'   };
  if (lower.includes('haiku'))  return { label, color: C.haiku, family: 'haiku'  };
  if (lower.includes('fable'))  return { label, color: C.fable, family: 'fable'  };
  return { label: label || 'Claude', color: C.sonnet, family: 'sonnet' };
}

// Info de git — branch, estado sujo (mudanças não commitadas) e ahead/behind
// do upstream — numa ÚNICA chamada (`git status --porcelain=v2 --branch`),
// no lugar dos dois `rev-parse` de antes. Skip optional locks para não
// competir com outros processos git em andamento. Retorna null fora de um
// repo, sem git instalado, ou em QUALQUER erro — nunca lança (o statusline
// deve degradar graciosamente sem git).
function gitInfo(cwd) {
  if (!cwd) return null;
  try {
    const { execSync } = require('child_process');
    const out = execSync(
      'git --no-optional-locks status --porcelain=v2 --branch --untracked-files=normal',
      { cwd, stdio: ['ignore', 'pipe', 'ignore'], timeout: 400 }
    ).toString();
    if (!out) return null;

    let branch = null, oid = null, ahead = 0, behind = 0, dirty = false;
    for (const line of out.split('\n')) {
      if (line.startsWith('# branch.head ')) branch = line.slice('# branch.head '.length).trim();
      else if (line.startsWith('# branch.oid ')) oid = line.slice('# branch.oid '.length).trim();
      else if (line.startsWith('# branch.ab ')) {
        const m = line.match(/\+(\d+)\s+-(\d+)/);
        if (m) { ahead = parseInt(m[1], 10); behind = parseInt(m[2], 10); }
      } else if (line && !line.startsWith('#')) {
        dirty = true; // qualquer linha de arquivo (staged/unstaged/untracked)
      }
    }
    // HEAD destacado → cai para hash curto do commit atual
    if (!branch || branch === '(detached)') {
      branch = (oid && oid !== '(initial)') ? `HEAD@${oid.slice(0, 7)}` : null;
    }
    return branch ? { branch, dirty, ahead, behind } : null;
  } catch (_) {
    return null;
  }
}

// Conta logada no Claude Code. O JSON da sessão não traz a conta, então lê o
// `oauthAccount` do ~/.claude.json (ou de $CLAUDE_CONFIG_DIR/.claude.json).
// Devolve o nome da pessoa (nunca o e-mail) e null fora de login OAuth
// (ex.: API key) ou em qualquer erro — o segmento simplesmente some.
function loggedAccount() {
  try {
    const fs = require('fs'), path = require('path');
    const home = process.env.USERPROFILE || process.env.HOME || '';
    const base = process.env.CLAUDE_CONFIG_DIR || home;
    if (!base) return null;
    const cfg = JSON.parse(fs.readFileSync(path.join(base, '.claude.json'), 'utf8'));
    const a = cfg?.oauthAccount;
    if (!a) return null;
    return a.displayName || a.fullName || null;
  } catch (_) {
    return null;
  }
}

// ─── Status da Anthropic (status.claude.com) ──────────────────────────────────
// A consulta é de rede, então NUNCA roda no render: o render só lê um cache em
// arquivo e, quando ele envelhece, dispara este mesmo script destacado
// (`--status-fetch`), que baixa o status e regrava o cache. Todas as sessões
// abertas dividem o mesmo cache e a mesma trava. O segmento só aparece quando
// há algo fora do normal, e some se o último dado bom estiver velho demais —
// dado antigo não vira afirmação sobre agora.
const STATUS_URL          = 'https://status.claude.com';
const STATUS_API          = `${STATUS_URL}/api/v2/summary.json`;
const STATUS_TTL_OK       = 10 * 60 * 1000;  // tudo normal → reconsulta a cada 10 min
const STATUS_TTL_INCIDENT =  3 * 60 * 1000;  // algo fora do normal → a cada 3 min, para sumir logo
const STATUS_MAX_AGE      = 30 * 60 * 1000;  // último sucesso mais velho que isso não é mostrado
const STATUS_LOCK_TTL     = 60 * 1000;       // trava de processo que morreu sem soltar

function statusPaths() {
  const path = require('path'), os = require('os');
  const cache = path.join(os.tmpdir(), 'claude-statusline-status.json');
  return { cache, lock: cache + '.lock' };
}

function readStatusCache() {
  try { return JSON.parse(require('fs').readFileSync(statusPaths().cache, 'utf8')); }
  catch (_) { return null; }
}

// Grava em arquivo temporário e renomeia: quem lê nunca pega o JSON pela metade.
function writeStatusCache(obj) {
  const fs = require('fs');
  const { cache } = statusPaths();
  const tmp = `${cache}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, cache);
}

// Modo `--status-fetch`: roda destacado, fora do render.
async function statusFetch() {
  const fs = require('fs');
  try {
    const res = await fetch(STATUS_API, {
      signal: AbortSignal.timeout(8000),
      headers: { 'user-agent': 'claude-statusline' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    const now = Date.now();
    writeStatusCache({
      checkedAt:   now,
      attemptedAt: now,
      indicator:   j?.status?.indicator || 'none',
      components:  (j?.components || [])
        .filter(c => !c.group && c.status && c.status !== 'operational')
        .map(c => ({ name: c.name, status: c.status })),
    });
  } catch (err) {
    // Falhou: registra só a tentativa e preserva o último sucesso, que o
    // render deixa de mostrar sozinho quando passa de STATUS_MAX_AGE.
    try {
      writeStatusCache({ ...(readStatusCache() || {}), attemptedAt: Date.now(), error: String(err?.message || err) });
    } catch (_) { /* ignora */ }
  } finally {
    try { fs.unlinkSync(statusPaths().lock); } catch (_) { /* ignora */ }
  }
}

function spawnStatusFetch() {
  try {
    const fs = require('fs');
    const { lock } = statusPaths();
    // Só uma sessão consulta por vez; a trava de um processo morto expira.
    try {
      if (Date.now() - fs.statSync(lock).mtimeMs < STATUS_LOCK_TTL) return;
      fs.unlinkSync(lock);
    } catch (_) { /* sem trava */ }
    fs.writeFileSync(lock, String(process.pid), { flag: 'wx' });   // lança se outra sessão ganhou
    const { spawn } = require('child_process');
    spawn(process.execPath, [__filename, '--status-fetch'], {
      detached: true, stdio: 'ignore', windowsHide: true,
    }).unref();
  } catch (_) { /* ignora */ }
}

// Nome do componente sem o domínio entre parênteses, e mais curto.
function shortComponent(name) {
  const n = String(name || '').replace(/\s*\(.*\)\s*$/, '').trim();
  if (n === 'Claude API')     return 'API';
  if (n === 'Claude Console') return 'Console';
  return n;
}

// Devolve { text, color } quando a Anthropic relata algo fora do normal, e null
// quando está tudo operando ou quando não há dado recente o bastante.
function anthropicStatus() {
  const c   = readStatusCache();
  const now = Date.now();
  const abnormal = !!c && ((c.indicator && c.indicator !== 'none') || (c.components || []).length > 0);
  const last = Math.max(c?.checkedAt || 0, c?.attemptedAt || 0);
  if (now - last > (abnormal ? STATUS_TTL_INCIDENT : STATUS_TTL_OK)) spawnStatusFetch();

  if (!abnormal || !c.checkedAt || now - c.checkedAt > STATUS_MAX_AGE) return null;

  // Gravidade: pior componente afetado; sem componente marcado, o indicador geral.
  const RANK = {
    under_maintenance:    { rank: 1, text: 'manutenção',    color: C.statusWarn },
    degraded_performance: { rank: 2, text: 'lentidão',      color: C.statusWarn },
    partial_outage:       { rank: 3, text: 'falha parcial', color: C.statusBad  },
    major_outage:         { rank: 4, text: 'fora do ar',    color: C.statusDown },
  };
  const INDICATOR = {
    minor:       { text: 'instabilidade', color: C.statusWarn },
    major:       { text: 'falha parcial', color: C.statusBad  },
    critical:    { text: 'fora do ar',    color: C.statusDown },
    maintenance: { text: 'manutenção',    color: C.statusWarn },
  };
  const comps = (c.components || []).filter(x => RANK[x.status]);
  if (comps.length) {
    const worst = comps.reduce((a, b) => (RANK[b.status].rank > RANK[a.status].rank ? b : a));
    const names = [...new Set(comps.map(x => shortComponent(x.name)))].join(', ');
    return { text: `${names}: ${RANK[worst.status].text}`, color: RANK[worst.status].color };
  }
  const ind = INDICATOR[c.indicator] || INDICATOR.minor;
  return { text: `Claude: ${ind.text}`, color: ind.color };
}

// ─── Feed do Terminus ───────────────────────────────────────────────────────────
// O JSON que o Claude Code manda para a statusline só existe aqui, no stdin.
// Para o notch mostrar o mesmo que esta linha, cada render grava o payload e o
// que já foi calculado (conta, git, modelo, esforço) em
// %LOCALAPPDATA%\ZNotch\feed\<session_id>.json. Grava em temporário e renomeia,
// para o notch nunca ler o JSON pela metade. Qualquer falha é engolida: a
// statusline não pode depender do notch.
function publishFeed(data, computed) {
  try {
    const sid = data?.session_id;
    if (!sid || !/^[\w-]+$/.test(sid)) return;
    const fs = require('fs'), path = require('path'), os = require('os');
    // a mesma pasta de src/main/paths.mjs do Terminus, em cada sistema (até a
    // 0.2.32, ZNotch: a nova vence, e a antiga vale enquanto a nova não existir)
    const root = process.platform === 'win32' ? (process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'))
      : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support')
      : (process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'));
    const [now, before] = process.platform === 'linux' ? ['terminus', 'znotch'] : ['Terminus', 'ZNotch'];
    const base = process.env.TERMINUS_DATA_DIR || process.env.ZNOTCH_DATA_DIR
      || (fs.existsSync(path.join(root, now)) || !fs.existsSync(path.join(root, before)) ? path.join(root, now) : path.join(root, before));
    const dir = path.join(base, 'feed');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${sid}.json`);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, receivedAt: Date.now(), payload: data, computed }));
    fs.renameSync(tmp, file);
  } catch (_) { /* ignora */ }
}

// Hyperlink OSC 8 (Ctrl+clique no Windows Terminal).
const link = (url, text) => `\x1b]8;;${url}\x07${text}\x1b]8;;\x07`;

function effortStyle(level) {
  if (!level) return null;
  const lv = String(level).toLowerCase();
  // gray → blue → orange → red/magenta as effort climbs
  // ultracode tem renderização própria (gradiente violet-ripple), tratada no
  // compose — aqui devolvemos só um marcador.
  if (lv === 'ultracode') return { label: 'ultracode', color: C.opus, ultra: true };
  const palette = {
    low:    { label: 'low',    color: FG(140, 140, 160) },
    medium: { label: 'medium', color: FG( 90, 170, 240) },
    high:   { label: 'high',   color: FG(255, 160,  60) },
    xhigh:  { label: 'xhigh',  color: FG(255, 110, 110) },
    max:    { label: 'max',    color: FG(240,  80, 200) },
  };
  return palette[lv] || { label: lv, color: FG(200, 200, 200) };
}

function fmtTok(n) {
  if (n == null || isNaN(n)) return '—';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000)     return (n / 1_000).toFixed(1) + 'k';
  return String(n);
}

// Escolhe a cor de preenchimento de uma barra a partir de uma paleta de 3
// níveis (baixo/médio/alto) — permite que 5h e 7d usem escalas diferentes.
function tierColor(pct, palette) {
  const clamped = Math.max(0, Math.min(100, pct || 0));
  if (clamped >= 85)      return palette.high;
  if (clamped >= 60)      return palette.mid;
  return                  palette.low;
}

// Build a unicode progress bar with sub-cell precision. `palette` define as
// cores baixo/médio/alto; por padrão usa a escala azul→âmbar→vermelho
// (mesma de sempre). Passe uma paleta diferente (ex.: verde→âmbar→vermelho)
// para diferenciar visualmente uma barra da outra.
function progressBar(pct, width = 12, palette = { low: C.barFillBlue, mid: C.barFillYel, high: C.barFillRed }) {
  const blocks = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉', '█'];
  const clamped = Math.max(0, Math.min(100, pct || 0));
  const totalEighths = Math.round((clamped / 100) * width * 8);
  const fullCells = Math.floor(totalEighths / 8);
  const partial   = totalEighths % 8;
  const emptyCells = width - fullCells - (partial > 0 ? 1 : 0);

  const fillColor = tierColor(clamped, palette);

  let bar = '';
  bar += fillColor;
  bar += '█'.repeat(fullCells);
  if (partial > 0) bar += blocks[partial];
  bar += C.barEmpty + '░'.repeat(Math.max(0, emptyCells));
  bar += R;
  return bar;
}

// Format reset countdown from Unix epoch seconds → "3d 11h" / "2h 54min" / "54min" / "<1min"
// A partir de 24h conta em dias + horas (os minutos deixam de importar nessa escala).
function fmtReset(epochSec) {
  if (!epochSec) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  const diff   = epochSec - nowSec;
  if (diff <= 0)   return { text: 'agora', warn: true };
  if (diff < 60)   return { text: '<1min', warn: true };
  const totalMin = Math.floor(diff / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h >= 24) return { text: `${Math.floor(h / 24)}d ${String(h % 24).padStart(2, '0')}h`, warn: false };
  if (h <= 0) return { text: `${m}min`, warn: false };
  return { text: `${h}h ${String(m).padStart(2, '0')}min`, warn: false };
}

// ─── Main ─────────────────────────────────────────────────────────────────────
// `--status-fetch` é o processo destacado que atualiza o cache do status da
// Anthropic; sem argumento, é o render normal (JSON da sessão pelo stdin).
let raw = '';
if (process.argv[2] === '--status-fetch') {
  statusFetch();
} else {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', chunk => { raw += chunk; });
  process.stdin.on('end', render);
}

function render() {
  let data = {};
  // O PowerShell com $OutputEncoding UTF-8 põe um BOM na frente do que envia
  // pelo pipe; sem tirá-lo, o JSON.parse falha e a linha sai sem dados.
  try { data = JSON.parse(raw.replace(/^﻿/, '')); } catch (_) {}

  try {

  // 1. Directory + git branch
  const fullDir = data?.workspace?.current_dir || data?.cwd || '';
  const dirName = fullDir.split(/[\\/]/).filter(Boolean).pop() || '~';
  const gitData = gitInfo(fullDir);

  // 2. Model + effort
  const { label: modelLabel, color: modelColor, family: modelFamily } = modelStyle(data?.model);
  const ultra  = detectUltracode(data);
  const effort = effortStyle(data?.effort?.level);

  // 3. Context %
  const usedPct = data?.context_window?.used_percentage ?? null;
  const pctStr  = usedPct != null ? Math.round(usedPct) + '%' : '—%';

  // 4. Tokens used / limit
  const totalIn  = data?.context_window?.total_input_tokens  ?? 0;
  const totalOut = data?.context_window?.total_output_tokens ?? 0;
  const usedTok  = totalIn + totalOut;
  const ctxSize  = data?.context_window?.context_window_size ?? null;
  const usedStr  = fmtTok(usedTok);
  const limitStr = ctxSize ? fmtTok(ctxSize) : '?';

  // 5. Rate limits — sessão de 5h e semanal de 7d, lado a lado
  const fiveH     = data?.rate_limits?.five_hour;
  const sevenD    = data?.rate_limits?.seven_day;
  const sessPct   = fiveH?.used_percentage;
  const weekPct   = sevenD?.used_percentage;
  const sessReset = fmtReset(fiveH?.resets_at);
  const weekReset = fmtReset(sevenD?.resets_at);

  // 6. Conta logada
  const account = loggedAccount();

  // 7. Status da Anthropic — só lê o cache (a consulta roda destacada)
  const svc = anthropicStatus();

  // 8. Time
  const now = new Date();
  const hh  = String(now.getHours()).padStart(2, '0');
  const mm  = String(now.getMinutes()).padStart(2, '0');

  publishFeed(data, {
    account,
    dirName,
    git: gitData,
    model: { label: modelLabel, family: modelFamily },
    effort: ultra ? 'ultracode' : (effort ? effort.label : null),
  });

  // ─── Compose ──────────────────────────────────────────────────────────────
  const parts = [];
  // Conta, pasta e modelo formam um bloco só, com separador mais justo que o
  // `SEP` do resto da linha.
  const head = [];

  // Conta logada — primeiro segmento da linha
  if (account) {
    head.push(`${C.acct} ${account}${R}`);
  }

  // Directory (+ git branch / estado sujo / ahead-behind, quando presente).
  // A margem de 1 espaço no início da linha fica com o primeiro segmento.
  let dirSeg = `${DIM}${C.dir}${account ? '' : ' '}${dirName}${R}`;
  if (gitData) {
    dirSeg += ` ${DIM}${C.git} ${gitData.branch}${R}`;
    if (gitData.dirty)  dirSeg += ` ${C.dirty}${BOLD}✱${R}`;
    if (gitData.ahead)  dirSeg += ` ${DIM}${C.reset}↑${gitData.ahead}${R}`;
    if (gitData.behind) dirSeg += ` ${DIM}${C.reset}↓${gitData.behind}${R}`;
  }
  head.push(dirSeg);

  // Model + effort badge. Em ultracode, o badge de effort vira um selo premium:
  // uma "pílula" arredondada (powerline) violeta vibrante com texto branco — o
  // único ponto de cor forte da linha, garantindo destaque sem perder contraste.
  //
  // Fable é o "modelo principal/maior" pro usuário → ganha um emblema à parte
  // (coroa + estrela) e o nome em gradiente dourado→magenta→violeta com leve
  // shimmer, bem mais chamativo que o bold de cor sólida dos demais modelos.
  let modelSeg;
  if (modelFamily === 'fable') {
    const fablePhase = (Date.now() / 2000) % 1;
    modelSeg =
      `${C.fable}${BOLD}♛${R} ` +
      `${BOLD}${gradientText(modelLabel, FABLE_GRAD_STOPS, fablePhase)}${R}` +
      `${C.fable}${BOLD} ✦${R}`;
  } else {
    modelSeg = `${modelColor}${BOLD}${modelLabel}${R}`;
  }
  // Badge de effort no lugar de sempre. Em ultracode, mostra apenas a label
  // "ultracode" (em violeta) no lugar do nível normal.
  if (ultra) {
    modelSeg += ` ${FG(199, 150, 255)}${BOLD}ultracode${R}`;
  } else if (effort) {
    modelSeg += ` ${effort.color}${BOLD}${effort.label}${R}`;
  }
  // Mesmos símbolos que o Claude Code usa: ∴ thinking, ↯ fast mode. Só quando ligados.
  if (data?.thinking?.enabled === true) modelSeg += ` ${C.thinking}∴${R}`;
  if (data?.fast_mode === true)         modelSeg += ` ${C.fast}${BOLD}↯${R}`;
  head.push(modelSeg);
  parts.push(head.join(TIGHT_SEP));

  // Status da Anthropic — só aparece quando algo está fora do normal; clicável
  if (svc) {
    parts.push(`${svc.color}${BOLD}${link(STATUS_URL, `⚠ ${svc.text}`)}${R}`);
  }

  // Contexto: tokens usados / limite e, ao lado, o % (com a cor do nível)
  parts.push(
    `${C.tokLabel}ctx ${R}` +
    `${C.tok}${usedStr}${R}` +
    `${C.tokLabel}/${R}` +
    `${C.tok}${limitStr}${R} ` +
    `${ctxColor(usedPct)}${BOLD}${pctStr}${R}`
  );

  // Rate limits: sessão (5h) e semanal (7d) — cada janela com rótulo, ícone,
  // cor de rótulo E escala de cor de barra PRÓPRIOS, para diferenciar à
  // primeira vista: 5h usa a escala azul→âmbar→vermelho; 7d usa uma escala
  // DIFERENTE, verde→âmbar→vermelho. Separadas por um divisor bem visível
  // (não apenas um espaço) para que os dois blocos não fiquem colados.
  if (sessPct != null || weekPct != null) {
    const SESS_PALETTE = { low: C.barFillBlue,  mid: C.barFillYel, high: C.barFillRed };
    const WEEK_PALETTE = { low: C.barFillGreen, mid: C.barFillYel, high: C.barFillRed };
    const RATE_DIV = `   ${C.rateDiv}│${R}   `;
    const blocks = [];

    if (sessPct != null) {
      const bar = progressBar(sessPct, 8, SESS_PALETTE);
      let s = `${C.sessLabel}${BOLD}⏱ 5h${R} ${bar} ${tierColor(sessPct, SESS_PALETTE)}${BOLD}${Math.round(sessPct)}%${R}`;
      if (sessReset) {
        const col = sessReset.warn ? C.resetWarn : C.reset;
        s += ` ${col}↻ ${sessReset.text}${R}`;
      }
      blocks.push(s);
    }

    if (weekPct != null) {
      const bar = progressBar(weekPct, 8, WEEK_PALETTE);
      let s = `${C.weekLabel}${BOLD}◆ 7d${R} ${bar} ${tierColor(weekPct, WEEK_PALETTE)}${BOLD}${Math.round(weekPct)}%${R}`;
      if (weekReset) {
        const col = weekReset.warn ? C.resetWarn : C.reset;
        s += ` ${col}↻ ${weekReset.text}${R}`;
      }
      blocks.push(s);
    }

    parts.push(blocks.join(RATE_DIV));
  }

  // Time
  parts.push(`${DIM}${C.time}${hh}:${mm}${R}`);

  let line = parts.join(SEP);

  // Em ultracode: sobrepõe o fundo violet-ripple por trás da linha inteira e
  // estende a barra até a largura do terminal (sem alterar a ordem/cores).
  if (ultra) {
    const phase = (Date.now() / 1100) % 1;
    const width = process.stdout.columns || parseInt(process.env.COLUMNS, 10) || null;
    line = overlayUltraBG(line, phase, width);
  }

  process.stdout.write(line + '\n');

  } catch (err) {
    // Última rede de segurança: os pontos individuais de risco (git ausente,
    // transcript ilegível, settings.json quebrado, payload atípico) já têm
    // try/catch próprios e degradam sozinhos. Isto cobre qualquer erro
    // inesperado no compose para NUNCA deixar a statusline em branco.
    try {
      const dir = (data?.workspace?.current_dir || data?.cwd || '')
        .split(/[\\/]/).filter(Boolean).pop() || '~';
      const model = data?.model?.display_name || data?.model?.id || 'Claude';
      process.stdout.write(
        `${DIM}${C.dir} ${dir}${R}${SEP}${C.other}${model}${R}${SEP}${DIM}statusline: erro${R}\n`
      );
    } catch (_) {
      process.stdout.write('\n');
    }
  }
}
