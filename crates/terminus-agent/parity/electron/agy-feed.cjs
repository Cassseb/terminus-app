#!/usr/bin/env node
// A linha de status do Antigravity CLI (agy) a serviço do Terminus: o agy a
// roda a cada mudança de estado do agente e manda, pelo stdin, o retrato da
// sessão (o estado, a permissão pendente, a cota do plano por modelo, o modelo,
// o contexto, a pasta, o git e o caminho da conversa). Este script grava esse
// retrato em <dados do Terminus>/agy/feed/<conversa>.json E imprime a barra
// colorida no mesmo layout da statusline do Claude Code.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// ─── ANSI helpers ────────────────────────────────────────────────────────────
const R    = '\x1b[0m';
const FG   = (r, g, b) => `\x1b[38;2;${r};${g};${b}m`;
const DIM  = '\x1b[2m';
const BOLD = '\x1b[1m';

const C = {
  // Model colors
  opus:    FG(200, 130, 255), // Opus / Ultra (violeta-magenta)
  sonnet:  FG( 80, 200, 255), // Pro / Sonnet (azul-céu)
  haiku:   FG(100, 220, 130), // Flash / Haiku (verde-menta)
  fable:   FG(255, 150, 180), // Argon / Fable (dourado→magenta→violeta)
  other:   FG(200, 200, 200),

  // UI
  dir:        FG(160, 160, 200),
  git:        FG(230, 170,  70),
  dirty:      FG(255, 120,  90),
  sep:        FG( 70,  70, 100),

  // Rate-limit windows (5h sessão, 7d semanal e 7d Argon exclusivo)
  sessLabel:  FG(100, 190, 255),
  weekLabel:  FG(255, 175,  70),
  argonLabel: FG(255, 130, 200),
  rateDiv:    FG(120, 120, 165),
  time:       FG(120, 120, 160),
  tok:        FG(180, 180, 220),
  tokLabel:   FG(100, 100, 140),
  white:      FG(230, 230, 230),
  acct:       FG(120, 205, 185),
  thinking:   FG(165, 150, 220),
  fast:       FG(255, 120,  20),

  // Bar
  barFillBlue:    FG( 70, 150, 255),
  barFillGreen:   FG( 60, 200,  90),
  barFillMagenta: FG(215, 110, 255),
  barFillYel:     FG(230, 180,  40),
  barFillRed:     FG(230,  60,  60),
  barEmpty:       FG( 55,  55,  75),

  // Reset timer
  reset:      FG(140, 140, 170),
  resetWarn:  FG(230,  60,  60),
};

const SEP = `${C.sep}  ·  ${R}`;
const TIGHT_SEP = `${C.sep} · ${R}`;

// ─── Gradiente Fable / Argon (dourado→magenta→violeta) ───────────────────────
const FABLE_GRAD_STOPS = [
  [255, 205,  60], // dourado
  [255, 110, 190], // magenta/rosa vibrante
  [190,  90, 255], // violeta
  [255, 205,  60], // volta ao dourado
];

function lerp(a, b, t) { return Math.round(a + (b - a) * t); }

function sampleGradient(stops, t) {
  const clamped = ((t % 1) + 1) % 1;
  const scaled  = clamped * (stops.length - 1);
  const i       = Math.floor(scaled);
  const frac    = scaled - i;
  const a = stops[i];
  const b = stops[Math.min(i + 1, stops.length - 1)];
  return [lerp(a[0], b[0], frac), lerp(a[1], b[1], frac), lerp(a[2], b[2], frac)];
}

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

// ─── Terminus Feed ───────────────────────────────────────────────────────────
function dataDir() {
  const one = process.env.TERMINUS_DATA_DIR || process.env.ZNOTCH_DATA_DIR;
  if (one) return one;
  const base =
    process.platform === 'win32'
      ? process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
      : process.platform === 'darwin'
        ? path.join(os.homedir(), 'Library', 'Application Support')
        : process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  const [now, before] = process.platform === 'linux' ? ['terminus', 'znotch'] : ['Terminus', 'ZNotch'];
  const fresh = path.join(base, now);
  return fs.existsSync(fresh) || !fs.existsSync(path.join(base, before)) ? fresh : path.join(base, before);
}

function agyPid(dir, id) {
  const memo = path.join(dir, `${id}.pid`);
  try {
    const pid = Number(fs.readFileSync(memo, 'utf8'));
    if (pid > 0) {
      process.kill(pid, 0);
      return pid;
    }
  } catch {}
  let pid = null;
  try {
    const { execFileSync } = require('child_process');
    if (process.platform === 'win32') {
      const ps = `$p=${Number(process.ppid)}; for($i=0;$i -lt 6;$i++){ $x=Get-CimInstance Win32_Process -Filter "ProcessId=$p"; if(-not $x){break}; if($x.Name -ieq 'agy.exe'){ $p; exit }; $p=$x.ParentProcessId }`;
      pid = Number(String(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', timeout: 8000, windowsHide: true })).trim()) || null;
    } else {
      let p = process.ppid;
      for (let i = 0; i < 6 && p > 1; i++) {
        const comm = String(execFileSync('ps', ['-o', 'comm=', '-p', String(p)], { encoding: 'utf8', timeout: 2000 })).trim();
        if (/(^|\/)agy$/.test(comm)) {
          pid = p;
          break;
        }
        p = Number(String(execFileSync('ps', ['-o', 'ppid=', '-p', String(p)], { encoding: 'utf8', timeout: 2000 })).trim());
      }
    }
  } catch {}
  if (pid) {
    try {
      fs.writeFileSync(memo, String(pid));
    } catch {}
  }
  return pid;
}

function saveAgyFeed(payload, computed) {
  try {
    const id = String(payload?.conversation_id || payload?.session_id || '');
    if (/^[\w-]{8,80}$/.test(id)) {
      const dir = path.join(dataDir(), 'agy', 'feed');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${id}.json`);
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(
        tmp,
        JSON.stringify({
          v: 1,
          receivedAt: Date.now(),
          ppid: process.ppid,
          agyPid: agyPid(dir, id),
          payload,
          computed,
        })
      );
      fs.renameSync(tmp, file);
    }
  } catch {}
}

// ─── Helpers de formatação (mesmo layout do ~/.claude/statusline.js) ─────────
function ctxColor(pct) {
  if (pct == null) return FG(150, 150, 180);
  if (pct < 50)    return FG( 80, 210,  80);
  if (pct < 80)    return FG(230, 180,  40);
  return                  FG(230,  60,  60);
}

// Extrai nome limpo do modelo e effort quando o agy manda ex.: "Gemini 4 Argon (Medium)"
function parseModelAndEffort(data) {
  const model = data?.model || {};
  const rawDisp = String(model.display_name || model.id || 'Gemini').trim();
  let label = rawDisp;
  let parsedEffort = null;
  let thinking = Boolean(data?.thinking?.enabled);

  const m = label.match(/^(.*?)\s*\((low|medium|high|xhigh|max|thinking)\)\s*$/i);
  if (m) {
    label = m[1].trim();
    const tag = m[2].toLowerCase();
    if (tag === 'thinking') thinking = true;
    else parsedEffort = tag;
  }

  const effortLevel = data?.effort?.level || model.effort || parsedEffort || null;
  const lower = `${model.id || ''} ${rawDisp}`.toLowerCase();

  let color = C.sonnet;
  let family = 'sonnet';
  if (lower.includes('argon') || lower.includes('fable')) {
    color = C.fable;
    family = 'fable';
  } else if (lower.includes('opus') || lower.includes('ultra')) {
    color = C.opus;
    family = 'opus';
  } else if (lower.includes('flash') || lower.includes('haiku') || lower.includes('lite')) {
    color = C.haiku;
    family = 'haiku';
  }

  return { label: label || 'Gemini', color, family, effortLevel, thinking };
}

function effortStyle(level) {
  if (!level) return null;
  const lv = String(level).toLowerCase();
  const palette = {
    low:    { label: 'low',    color: FG(140, 140, 160) },
    medium: { label: 'medium', color: FG( 90, 170, 240) },
    high:   { label: 'high',   color: FG(255, 160,  60) },
    xhigh:  { label: 'xhigh',  color: FG(255, 110, 110) },
    max:    { label: 'max',    color: FG(240,  80, 200) },
  };
  return palette[lv] || { label: lv, color: FG(200, 200, 200) };
}

function gitInfo(cwd, vcsFallback) {
  if (cwd) {
    try {
      const { execSync } = require('child_process');
      const out = execSync(
        'git --no-optional-locks status --porcelain=v2 --branch --untracked-files=normal',
        { cwd, stdio: ['ignore', 'pipe', 'ignore'], timeout: 400 }
      ).toString();
      if (out) {
        let branch = null, oid = null, ahead = 0, behind = 0, dirty = false;
        for (const line of out.split('\n')) {
          if (line.startsWith('# branch.head ')) branch = line.slice('# branch.head '.length).trim();
          else if (line.startsWith('# branch.oid ')) oid = line.slice('# branch.oid '.length).trim();
          else if (line.startsWith('# branch.ab ')) {
            const m = line.match(/\+(\d+)\s+-(\d+)/);
            if (m) { ahead = parseInt(m[1], 10); behind = parseInt(m[2], 10); }
          } else if (line && !line.startsWith('#')) {
            dirty = true;
          }
        }
        if (!branch || branch === '(detached)') {
          branch = (oid && oid !== '(initial)') ? `HEAD@${oid.slice(0, 7)}` : null;
        }
        if (branch) return { branch, dirty, ahead, behind };
      }
    } catch (_) {}
  }
  if (vcsFallback?.branch) {
    return { branch: vcsFallback.branch, dirty: !!vcsFallback.dirty, ahead: 0, behind: 0 };
  }
  return null;
}

function loggedAccount() {
  try {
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

function fmtTok(n) {
  if (n == null || isNaN(n)) return '—';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000)     return (n / 1_000).toFixed(1) + 'k';
  return String(n);
}

function tierColor(pct, palette) {
  const clamped = Math.max(0, Math.min(100, pct || 0));
  if (clamped >= 85) return palette.high;
  if (clamped >= 60) return palette.mid;
  return palette.low;
}

function progressBar(pct, width = 8, palette = { low: C.barFillBlue, mid: C.barFillYel, high: C.barFillRed }) {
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

function fmtReset(epochSec) {
  if (!epochSec) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  const diff   = epochSec - nowSec;
  if (diff <= 0) return { text: 'agora', warn: true };
  if (diff < 60) return { text: '<1min', warn: true };
  const totalMin = Math.floor(diff / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h >= 24) return { text: `${Math.floor(h / 24)}d ${String(h % 24).padStart(2, '0')}h`, warn: false };
  if (h <= 0)  return { text: `${m}min`, warn: false };
  return { text: `${h}h ${String(m).padStart(2, '0')}min`, warn: false };
}

// Extrai as janelas organizadas como o Fable:
// - fiveH: sessão de 5h (gemini-5h ou 3p-5h)
// - sevenD: semana geral (gemini-weekly ou 3p-weekly)
// - scoped7d: cota semanal exclusiva por modelo (ex.: gemini-argon-wtu-weekly → "7d Argon")
function extractRateLimits(data) {
  if (data?.rate_limits) {
    return {
      fiveH: data.rate_limits.five_hour || null,
      sevenD: data.rate_limits.seven_day || null,
      scoped7d: null,
    };
  }
  const q = data?.quota;
  if (!q || typeof q !== 'object') return { fiveH: null, sevenD: null, scoped7d: null };

  const nowSec = Math.floor(Date.now() / 1000);
  const toWindow = (entry, label) => {
    if (!entry || typeof entry.remaining_fraction !== 'number') return null;
    const used_percentage = Math.max(0, Math.min(100, (1 - entry.remaining_fraction) * 100));
    let resets_at = null;
    if (entry.reset_time) {
      const ms = Date.parse(entry.reset_time);
      if (Number.isFinite(ms)) resets_at = Math.floor(ms / 1000);
    } else if (typeof entry.reset_in_seconds === 'number' && Number.isFinite(entry.reset_in_seconds)) {
      resets_at = nowSec + Math.round(entry.reset_in_seconds);
    }
    return { used_percentage, resets_at, label };
  };

  const modelStr = `${data?.model?.id || ''} ${data?.model?.display_name || ''}`;
  const fam = /gemini|argon/i.test(modelStr) || !q['3p-5h'] ? 'gemini' : '3p';

  let fiveH = toWindow(q[`${fam}-5h`], '5h');
  let sevenD = toWindow(q[`${fam}-weekly`], '7d');
  let scoped7d = null;

  if (fam === 'gemini' && q['gemini-argon-wtu-weekly']) {
    const w = toWindow(q['gemini-argon-wtu-weekly'], 'Argon');
    // Mostra a cota exclusiva do Argon quando o modelo é Argon ou quando já houve uso nela
    if (w && (/argon/i.test(modelStr) || w.used_percentage > 0)) {
      scoped7d = w;
    }
  }

  if (!fiveH && !sevenD) {
    const id = data?.model?.id;
    const mine = (id && q[id]) || Object.values(q)[0];
    const w = toWindow(mine, '');
    if (w) {
      const horizonSec = w.resets_at ? w.resets_at - nowSec : Infinity;
      if (horizonSec <= 5.2 * 3600) fiveH = w;
      else sevenD = w;
    }
  }

  return { fiveH, sevenD, scoped7d };
}

// ─── Main ────────────────────────────────────────────────────────────────────
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  let data = {};
  try {
    data = JSON.parse(input.replace(/^\uFEFF/, ''));
  } catch {}

  try {
    // 1. Directory + git branch
    const fullDir = data?.workspace?.current_dir || data?.cwd || '';
    const dirName = fullDir.split(/[\\/]/).filter(Boolean).pop() || '~';
    const gitData = gitInfo(fullDir, data?.vcs);

    // 2. Model + effort
    const { label: modelLabel, color: modelColor, family: modelFamily, effortLevel, thinking } = parseModelAndEffort(data);
    const effort = effortStyle(effortLevel);

    // 3. Context % e tokens
    const totalIn  = data?.context_window?.total_input_tokens  ?? 0;
    const totalOut = data?.context_window?.total_output_tokens ?? 0;
    const usedTok  = totalIn + totalOut;
    const ctxSize  = data?.context_window?.context_window_size ?? null;
    const usedPct  = data?.context_window?.used_percentage ?? (ctxSize ? (usedTok / ctxSize) * 100 : null);
    const pctStr   = usedPct != null ? Math.round(usedPct) + '%' : '—%';
    const usedStr  = fmtTok(usedTok);
    const limitStr = ctxSize ? fmtTok(ctxSize) : '?';

    // 4. Rate limits (5h, 7d geral e 7d Argon separado igual ao Fable)
    const { fiveH, sevenD, scoped7d } = extractRateLimits(data);
    const sessPct     = fiveH?.used_percentage;
    const weekPct     = sevenD?.used_percentage;
    const scopedPct   = scoped7d?.used_percentage;
    const sessReset   = fmtReset(fiveH?.resets_at);
    const weekReset   = fmtReset(sevenD?.resets_at);
    const scopedReset = fmtReset(scoped7d?.resets_at);

    // 5. Conta logada
    const account = loggedAccount();

    // 6. Time
    const now = new Date();
    const hh  = String(now.getHours()).padStart(2, '0');
    const mm  = String(now.getMinutes()).padStart(2, '0');

    // Publica o retrato para o Terminus notch
    saveAgyFeed(data, {
      account,
      dirName,
      git: gitData,
      model: { label: modelLabel, family: modelFamily },
      effort: effort ? effort.label : null,
    });

    // ─── Compose ──────────────────────────────────────────────────────────────
    const parts = [];
    const head = [];

    if (account) {
      head.push(`${C.acct} ${account}${R}`);
    }

    let dirSeg = `${DIM}${C.dir}${account ? '' : ' '}${dirName}${R}`;
    if (gitData) {
      dirSeg += ` ${DIM}${C.git} ${gitData.branch}${R}`;
      if (gitData.dirty)  dirSeg += ` ${C.dirty}${BOLD}✱${R}`;
      if (gitData.ahead)  dirSeg += ` ${DIM}${C.reset}↑${gitData.ahead}${R}`;
      if (gitData.behind) dirSeg += ` ${DIM}${C.reset}↓${gitData.behind}${R}`;
    }
    head.push(dirSeg);

    // Modelo principal (Argon / Fable) recebe coroa + estrela + gradiente igual ao Fable no Claude Code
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
    if (effort) {
      modelSeg += ` ${effort.color}${BOLD}${effort.label}${R}`;
    }
    if (thinking)                 modelSeg += ` ${C.thinking}∴${R}`;
    if (data?.fast_mode === true) modelSeg += ` ${C.fast}${BOLD}↯${R}`;
    head.push(modelSeg);
    parts.push(head.join(TIGHT_SEP));

    // Contexto: tokens usados / limite e %
    parts.push(
      `${C.tokLabel}ctx ${R}` +
      `${C.tok}${usedStr}${R}` +
      `${C.tokLabel}/${R}` +
      `${C.tok}${limitStr}${R} ` +
      `${ctxColor(usedPct)}${BOLD}${pctStr}${R}`
    );

    // Rate limits: ⏱ 5h (sessão) e 1 barra semanal (alterna a cada 25s entre ◆ 7d e ♛ Argon para não alargar a linha)
    if (sessPct != null || weekPct != null || scopedPct != null) {
      const SESS_PALETTE   = { low: C.barFillBlue,    mid: C.barFillYel, high: C.barFillRed };
      const WEEK_PALETTE   = { low: C.barFillGreen,   mid: C.barFillYel, high: C.barFillRed };
      const SCOPED_PALETTE = { low: C.barFillMagenta, mid: C.barFillYel, high: C.barFillRed };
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

      const showScoped = scopedPct != null && (weekPct == null || Math.floor(Date.now() / 25000) % 2 === 1);
      if (showScoped) {
        const bar = progressBar(scopedPct, 8, SCOPED_PALETTE);
        let s = `${C.argonLabel}${BOLD}♛ ${scoped7d.label}${R} ${bar} ${tierColor(scopedPct, SCOPED_PALETTE)}${BOLD}${Math.round(scopedPct)}%${R}`;
        if (scopedReset) {
          const col = scopedReset.warn ? C.resetWarn : C.reset;
          s += ` ${col}↻ ${scopedReset.text}${R}`;
        }
        blocks.push(s);
      } else if (weekPct != null) {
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

    // Hora local
    parts.push(`${DIM}${C.time}${hh}:${mm}${R}`);

    process.stdout.write(parts.join(SEP) + '\n');
  } catch (_) {
    try {
      const dir = (data?.workspace?.current_dir || data?.cwd || '')
        .split(/[\\/]/).filter(Boolean).pop() || '~';
      const model = data?.model?.display_name || data?.model?.id || 'Gemini';
      process.stdout.write(
        `${DIM}${C.dir} ${dir}${R}${SEP}${C.other}${model}${R}${SEP}${DIM}statusline: erro${R}\n`
      );
    } catch (__) {
      process.stdout.write('\n');
    }
  }
});
