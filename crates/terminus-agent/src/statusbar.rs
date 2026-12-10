//! O que a statusline do Claude Code (statusline.js), a corrente (chain.cjs) e a linha do Antigravity
//! (agy-feed.cjs) do Terminus em Electron têm em comum, copiado delas: as cores ANSI, o gradiente, a barra de uso, os
//! números curtos, o prazo da janela, o git, a conta logada, a pasta de dados do Terminus (com a ZNotch de antes) e
//! a gravação do retrato que o painel lê.

use crate::js::{self, Prim, get, present, string, truthy};
use crate::proc;
use serde_json::{Map, Value};
use std::io::{Read, Write};
use std::path::Path;
use std::time::{Duration, UNIX_EPOCH};

// ---- as cores (as dos scripts) ----

pub const R: &str = "\x1b[0m";
pub const DIM: &str = "\x1b[2m";
pub const BOLD: &str = "\x1b[1m";

pub const OPUS: &str = "\x1b[38;2;200;130;255m";
pub const SONNET: &str = "\x1b[38;2;80;200;255m";
pub const HAIKU: &str = "\x1b[38;2;100;220;130m";
pub const FABLE: &str = "\x1b[38;2;255;150;180m";
pub const OTHER: &str = "\x1b[38;2;200;200;200m";
pub const DIR: &str = "\x1b[38;2;160;160;200m";
pub const GIT: &str = "\x1b[38;2;230;170;70m";
pub const DIRTY: &str = "\x1b[38;2;255;120;90m";
pub const SESS_LABEL: &str = "\x1b[38;2;100;190;255m";
pub const WEEK_LABEL: &str = "\x1b[38;2;255;175;70m";
pub const ARGON_LABEL: &str = "\x1b[38;2;255;130;200m";
pub const TIME: &str = "\x1b[38;2;120;120;160m";
pub const TOK: &str = "\x1b[38;2;180;180;220m";
pub const TOK_LABEL: &str = "\x1b[38;2;100;100;140m";
pub const ACCT: &str = "\x1b[38;2;120;205;185m";
pub const THINKING: &str = "\x1b[38;2;165;150;220m";
pub const FAST: &str = "\x1b[38;2;255;120;20m";
pub const STATUS_WARN: &str = "\x1b[38;2;230;180;40m";
pub const STATUS_BAD: &str = "\x1b[38;2;255;130;50m";
pub const STATUS_DOWN: &str = "\x1b[38;2;230;60;60m";
const BAR_BLUE: &str = "\x1b[38;2;70;150;255m";
const BAR_GREEN: &str = "\x1b[38;2;60;200;90m";
const BAR_MAGENTA: &str = "\x1b[38;2;215;110;255m";
const BAR_YEL: &str = "\x1b[38;2;230;180;40m";
const BAR_RED: &str = "\x1b[38;2;230;60;60m";
const BAR_EMPTY: &str = "\x1b[38;2;55;55;75m";
const RESET: &str = "\x1b[38;2;140;140;170m";
const RESET_WARN: &str = "\x1b[38;2;230;60;60m";

/// `SEP`, `TIGHT_SEP` e o divisor entre as janelas de uso.
pub const SEP: &str = "\x1b[38;2;70;70;100m  \u{B7}  \x1b[0m";
pub const TIGHT_SEP: &str = "\x1b[38;2;70;70;100m \u{B7} \x1b[0m";
pub const RATE_DIV: &str = "   \x1b[38;2;120;120;165m\u{2502}\x1b[0m   ";

/// `FG(r, g, b)`.
pub fn fg(c: [f64; 3]) -> String {
    format!("\x1b[38;2;{};{};{}m", js::float(c[0]), js::float(c[1]), js::float(c[2]))
}

/// `BG(r, g, b)`.
pub fn bg(c: [f64; 3]) -> String {
    format!("\x1b[48;2;{};{};{}m", js::float(c[0]), js::float(c[1]), js::float(c[2]))
}

// ---- o gradiente (o nome do Fable / Argon, o fundo do ultracode) ----

pub const FABLE_STOPS: [[f64; 3]; 4] = [[255.0, 205.0, 60.0], [255.0, 110.0, 190.0], [190.0, 90.0, 255.0], [255.0, 205.0, 60.0]];

/// `lerp`: o `Math.round` do caminho de `a` a `b`.
pub fn lerp(a: f64, b: f64, t: f64) -> f64 {
    js::round(a + (b - a) * t)
}

/// `sampleGradient(stops, t)`, com `t` dando a volta em [0, 1).
pub fn sample_gradient(stops: &[[f64; 3]], t: f64) -> [f64; 3] {
    let clamped = ((t % 1.0) + 1.0) % 1.0;
    let scaled = clamped * (stops.len() - 1) as f64;
    let i = scaled.floor();
    let frac = scaled - i;
    let i = (i.max(0.0) as usize).min(stops.len() - 1);
    let (a, b) = (stops[i], stops[(i + 1).min(stops.len() - 1)]);
    [lerp(a[0], b[0], frac), lerp(a[1], b[1], frac), lerp(a[2], b[2], frac)]
}

/// `gradientText(text, stops, phase)`: uma cor por caractere (os de fora do plano básico contam um).
pub fn gradient_text(text: &str, stops: &[[f64; 3]], phase: f64) -> String {
    let chars: Vec<char> = text.chars().collect();
    let n = if chars.is_empty() { 1.0 } else { chars.len() as f64 };
    let mut out = String::new();
    for (i, ch) in chars.iter().enumerate() {
        out.push_str(&fg(sample_gradient(stops, i as f64 / n + phase)));
        out.push(*ch);
    }
    out
}

// ---- os números ----

/// `ctxColor(pct)`: nada (null) é cinza; um NaN cai no vermelho, como lá.
pub fn ctx_color(pct: Option<f64>) -> &'static str {
    match pct {
        None => "\x1b[38;2;150;150;180m",
        Some(p) if p < 50.0 => "\x1b[38;2;80;210;80m",
        Some(p) if p < 80.0 => "\x1b[38;2;230;180;40m",
        Some(_) => "\x1b[38;2;230;60;60m",
    }
}

/// `fmtTok(n)`: "—", "1.5k", "1.3M" ou o próprio `String(n)`.
pub fn fmt_tok(n: &Prim) -> String {
    let x = n.num();
    if matches!(n, Prim::Null) || x.is_nan() {
        return "\u{2014}".into();
    }
    if x >= 1_000_000.0 {
        return format!("{}M", js::to_fixed(x / 1_000_000.0, 1));
    }
    if x >= 1_000.0 {
        return format!("{}k", js::to_fixed(x / 1_000.0, 1));
    }
    n.text()
}

/// As três cores de uma barra (baixo, médio, alto).
pub struct Palette {
    low: &'static str,
    mid: &'static str,
    high: &'static str,
}

/// A sessão de 5 h: azul → âmbar → vermelho.
pub const SESS: Palette = Palette { low: BAR_BLUE, mid: BAR_YEL, high: BAR_RED };
/// A semana: verde → âmbar → vermelho.
pub const WEEK: Palette = Palette { low: BAR_GREEN, mid: BAR_YEL, high: BAR_RED };
/// A cota do Argon (agy): magenta → âmbar → vermelho.
pub const SCOPED: Palette = Palette { low: BAR_MAGENTA, mid: BAR_YEL, high: BAR_RED };

/// `tierColor` sobre um número já tirado do valor (o que é falso vira 0 ou NaN: os dois dão a cor de baixo).
fn tier(x: f64, p: &Palette) -> &'static str {
    let c = js::max(0.0, js::min(100.0, if x == 0.0 || x.is_nan() { 0.0 } else { x }));
    if c >= 85.0 {
        p.high
    } else if c >= 60.0 {
        p.mid
    } else {
        p.low
    }
}

/// `tierColor(pct, palette)`.
pub fn tier_color(pct: Option<&Value>, p: &Palette) -> &'static str {
    tier(js::to_number(pct), p)
}

/// `'█'.repeat(n)` com o `ToIntegerOrInfinity` (NaN repete nada).
fn repeat(s: &str, n: f64) -> String {
    if n.is_nan() || n <= 0.0 { String::new() } else { s.repeat(n as usize) }
}

/// `progressBar(pct, width, palette)`: a barra com oitavos de célula.
pub fn progress_bar(pct: Option<&Value>, width: f64, p: &Palette) -> String {
    const BLOCKS: [&str; 9] = ["", "\u{258F}", "\u{258E}", "\u{258D}", "\u{258C}", "\u{258B}", "\u{258A}", "\u{2589}", "\u{2588}"];
    let clamped = js::max(0.0, js::min(100.0, if truthy(pct) { js::to_number(pct) } else { 0.0 }));
    let total = js::round((clamped / 100.0) * width * 8.0);
    let full = (total / 8.0).floor();
    let partial = total % 8.0;
    let empty = width - full - if partial > 0.0 { 1.0 } else { 0.0 };
    let mut bar = String::from(tier(clamped, p));
    bar.push_str(&repeat("\u{2588}", full));
    if partial > 0.0 {
        bar.push_str(BLOCKS[(partial as usize).min(8)]);
    }
    bar.push_str(BAR_EMPTY);
    bar.push_str(&repeat("\u{2591}", js::max(0.0, empty)));
    bar.push_str(R);
    bar
}

/// `fmtReset(epochSec)`: "3d 11h", "2h 54min", "54min", "<1min", "agora" (e se avisa em vermelho).
pub fn fmt_reset(epoch: Option<&Value>, now_ms: f64) -> Option<(String, bool)> {
    if !truthy(epoch) {
        return None;
    }
    let diff = js::to_number(epoch) - (now_ms / 1000.0).floor();
    if diff <= 0.0 {
        return Some(("agora".into(), true));
    }
    if diff < 60.0 {
        return Some(("<1min".into(), true));
    }
    let total_min = (diff / 60.0).floor();
    let h = (total_min / 60.0).floor();
    let m = total_min % 60.0;
    Some((
        if h >= 24.0 {
            format!("{}d {}h", js::float((h / 24.0).floor()), js::pad2(&js::float(h % 24.0)))
        } else if h <= 0.0 {
            format!("{}min", js::float(m))
        } else {
            format!("{}h {}min", js::float(h), js::pad2(&js::float(m)))
        },
        false,
    ))
}

/// Um bloco de janela de uso: o rótulo, a barra, o % e o prazo.
pub fn window_block(color: &str, name: &str, pct: Option<&Value>, p: &Palette, reset: &Option<(String, bool)>) -> String {
    let mut s = format!("{color}{BOLD}{name}{R} {} {}{BOLD}{}%{R}", progress_bar(pct, 8.0, p), tier_color(pct, p), js::float(js::round(js::to_number(pct))));
    if let Some((text, warn)) = reset {
        s.push_str(&format!(" {}\u{21BB} {text}{R}", if *warn { RESET_WARN } else { RESET }));
    }
    s
}

/// O esforço: o rótulo e a cor. `None` num dos dois é o `undefined` das chaves herdadas (`palette['constructor']`).
pub struct Effort {
    pub label: Option<String>,
    pub color: Option<String>,
}

/// `effortStyle(level)`; `ultracode` só na statusline do Claude Code (a do agy não o conhece).
pub fn effort_style(level: Option<&Value>, ultracode: bool) -> Option<Effort> {
    let level = js::truthy_field(level)?;
    let lv = string(level).to_lowercase();
    let style = |label: &str, color: &str| Some(Effort { label: Some(label.into()), color: Some(color.into()) });
    match lv.as_str() {
        "ultracode" if ultracode => style("ultracode", OPUS),
        "low" => style("low", "\x1b[38;2;140;140;160m"),
        "medium" => style("medium", "\x1b[38;2;90;170;240m"),
        "high" => style("high", "\x1b[38;2;255;160;60m"),
        "xhigh" => style("xhigh", "\x1b[38;2;255;110;110m"),
        "max" => style("max", "\x1b[38;2;240;80;200m"),
        k if js::inherited(k) => Some(Effort { label: None, color: None }),
        _ => Some(Effort { label: Some(lv.clone()), color: Some(OTHER.into()) }),
    }
}

/// O segmento do esforço na linha (` <cor><negrito><rótulo><reset>`).
pub fn effort_segment(e: &Effort) -> String {
    format!(" {}{BOLD}{}{R}", e.color.as_deref().unwrap_or("undefined"), e.label.as_deref().unwrap_or("undefined"))
}

/// O que vai no retrato: o rótulo do esforço, `null` sem esforço, nada (a chave some) com o `undefined`.
pub fn effort_feed(e: &Option<Effort>) -> Option<Value> {
    match e {
        None => Some(Value::Null),
        Some(e) => e.label.clone().map(Value::String),
    }
}

// ---- a pasta, o git e a conta ----

pub fn env_var(name: &str) -> Option<String> {
    std::env::var_os(name).map(|v| v.to_string_lossy().into_owned())
}

pub fn env_nonempty(name: &str) -> Option<String> {
    env_var(name).filter(|v| !v.is_empty())
}

/// O `path.join` do Node: no Mac e no Linux ele também normaliza (`..`, `//`); no Windows quem normaliza é o sistema.
pub fn join(parts: &[&str]) -> String {
    #[cfg(unix)]
    {
        crate::relay::posix_join(parts)
    }
    #[cfg(not(unix))]
    {
        parts.iter().fold(std::path::PathBuf::new(), |p, s| p.join(s)).to_string_lossy().into_owned()
    }
}

/// `os.homedir()`: o USERPROFILE (no Windows) ou o HOME, se existem; senão, o do sistema.
#[allow(deprecated)]
pub fn os_home() -> String {
    env_var(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).unwrap_or_else(|| std::env::home_dir().map(|h| h.to_string_lossy().into_owned()).unwrap_or_default())
}

/// `process.env.USERPROFILE || process.env.HOME || ''` (o statusline.js e o agy-feed.cjs, em todo sistema).
pub fn script_home() -> String {
    env_nonempty("USERPROFILE").or_else(|| env_nonempty("HOME")).unwrap_or_default()
}

/// O `os.tmpdir()` do Node (no Windows o TEMP vem antes do TMP; no Mac, o TMPDIR, sem perguntar ao sistema).
pub fn node_tmpdir() -> String {
    if cfg!(windows) {
        let p = env_nonempty("TEMP")
            .or_else(|| env_nonempty("TMP"))
            .unwrap_or_else(|| format!("{}\\temp", env_nonempty("SystemRoot").or_else(|| env_nonempty("windir")).unwrap_or_else(|| "undefined".into())));
        if p.len() > 1 && p.ends_with('\\') && !p.ends_with(":\\") { p[..p.len() - 1].to_owned() } else { p }
    } else {
        let p = env_nonempty("TMPDIR").or_else(|| env_nonempty("TMP")).or_else(|| env_nonempty("TEMP")).unwrap_or_else(|| "/tmp".into());
        if p.len() > 1 && p.ends_with('/') { p[..p.len() - 1].to_owned() } else { p }
    }
}

/// A pasta de dados do Terminus, a mesma conta de src/main/paths.mjs: o TERMINUS_DATA_DIR, senão a do sistema. Até
/// a 0.2.32 ela se chamava ZNotch: a nova vence, e a antiga vale enquanto a nova não existir.
pub fn data_dir() -> String {
    if let Some(one) = env_nonempty("TERMINUS_DATA_DIR").or_else(|| env_nonempty("ZNOTCH_DATA_DIR")) {
        return one;
    }
    let home = os_home();
    let base = if cfg!(windows) {
        env_nonempty("LOCALAPPDATA").unwrap_or_else(|| join(&[&home, "AppData", "Local"]))
    } else if cfg!(target_os = "macos") {
        join(&[&home, "Library", "Application Support"])
    } else {
        env_nonempty("XDG_STATE_HOME").unwrap_or_else(|| join(&[&home, ".local", "state"]))
    };
    let (now, before) = if cfg!(target_os = "linux") { ("terminus", "znotch") } else { ("Terminus", "ZNotch") };
    let fresh = join(&[&base, now]);
    let old = join(&[&base, before]);
    if Path::new(&fresh).exists() || !Path::new(&old).exists() { fresh } else { old }
}

/// O que o git diz da pasta (`git status --porcelain=v2 --branch`).
pub struct Git {
    pub branch: Value,
    pub dirty: bool,
    pub ahead: f64,
    pub behind: f64,
}

impl Git {
    pub fn to_value(&self) -> Value {
        let mut m = Map::new();
        m.insert("branch".into(), self.branch.clone());
        m.insert("dirty".into(), Value::Bool(self.dirty));
        m.insert("ahead".into(), num(self.ahead));
        m.insert("behind".into(), num(self.behind));
        Value::Object(m)
    }
}

/// O `git --no-optional-locks status --porcelain=v2 --branch --untracked-files=normal` na pasta, com os 400 ms e o
/// 1 MiB de saída do Node; nada fora de um repositório, sem git, num erro ou sem ramo.
pub fn git_status(cwd: &str) -> Option<Git> {
    if cwd.is_empty() {
        return None;
    }
    let out = proc::run("git", &["--no-optional-locks", "status", "--porcelain=v2", "--branch", "--untracked-files=normal"], Some(cwd), Duration::from_millis(400), 1024 * 1024)?;
    if out.is_empty() {
        return None;
    }
    parse_porcelain(&String::from_utf8_lossy(&out))
}

/// `/\+(\d+)\s+-(\d+)/` numa linha.
fn ahead_behind(line: &str) -> Option<(f64, f64)> {
    for (i, _) in line.match_indices('+') {
        let r = &line[i + 1..];
        let a = r.bytes().take_while(u8::is_ascii_digit).count();
        if a == 0 {
            continue;
        }
        let after = &r[a..];
        let gap = after.len() - js::trim_start(after).len();
        if gap == 0 {
            continue;
        }
        let Some(b) = after[gap..].strip_prefix('-') else { continue };
        let n = b.bytes().take_while(u8::is_ascii_digit).count();
        if n == 0 {
            continue;
        }
        return Some((js::parse_int10(&r[..a]), js::parse_int10(&b[..n])));
    }
    None
}

/// As linhas do `git status --porcelain=v2 --branch`: o ramo (ou `HEAD@<7>` solto), se há mudança, e o ↑↓.
pub fn parse_porcelain(out: &str) -> Option<Git> {
    let (mut branch, mut oid, mut ahead, mut behind, mut dirty) = (String::new(), String::new(), 0.0, 0.0, false);
    for line in out.split('\n') {
        if let Some(r) = line.strip_prefix("# branch.head ") {
            branch = js::trim(r).to_owned();
        } else if let Some(r) = line.strip_prefix("# branch.oid ") {
            oid = js::trim(r).to_owned();
        } else if line.starts_with("# branch.ab ") {
            if let Some((a, b)) = ahead_behind(line) {
                ahead = a;
                behind = b;
            }
        } else if !line.is_empty() && !line.starts_with('#') {
            dirty = true;
        }
    }
    if branch.is_empty() || branch == "(detached)" {
        if oid.is_empty() || oid == "(initial)" {
            return None;
        }
        branch = format!("HEAD@{}", js::slice16(&oid, 7));
    }
    Some(Git { branch: Value::String(branch), dirty, ahead, behind })
}

/// A conta logada no Claude Code (o `oauthAccount` de `<base>/.claude.json`): o nome, nunca o e-mail; `null` fora de
/// um login OAuth ou num erro.
pub fn account_at(base: &str) -> Value {
    let Ok(bytes) = std::fs::read(join(&[base, ".claude.json"])) else { return Value::Null };
    let Some(cfg) = js::parse(&String::from_utf8_lossy(&bytes)) else { return Value::Null };
    let a = get(Some(&cfg), "oauthAccount");
    if !truthy(a) {
        return Value::Null;
    }
    js::or(&[get(a, "displayName"), get(a, "fullName")]).cloned().unwrap_or(Value::Null)
}

/// O `loggedAccount()` do statusline.js e do agy-feed.cjs (o CLAUDE_CONFIG_DIR, senão a casa).
pub fn script_account() -> Value {
    let base = env_nonempty("CLAUDE_CONFIG_DIR").unwrap_or_else(script_home);
    if base.is_empty() { Value::Null } else { account_at(&base) }
}

// ---- o retrato ----

/// Um número do JavaScript em JSON (os inteiros como inteiros).
pub fn num(x: f64) -> Value {
    if x.fract() == 0.0 && x.abs() < 9_007_199_254_740_992.0 {
        Value::from(x as i64)
    } else {
        serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number)
    }
}

/// O que a linha já calculou (`computed`): a conta, a pasta, o git, o modelo e o esforço (sem a chave, quando
/// `effort` é o `undefined`).
pub fn computed(account: Value, dir_name: &str, git: Option<&Git>, label: Value, family: &str, effort: Option<Value>) -> Value {
    let mut model = Map::new();
    model.insert("label".into(), label);
    model.insert("family".into(), Value::String(family.into()));
    let mut m = Map::new();
    m.insert("account".into(), account);
    m.insert("dirName".into(), Value::String(dir_name.into()));
    m.insert("git".into(), git.map_or(Value::Null, Git::to_value));
    m.insert("model".into(), Value::Object(model));
    if let Some(e) = effort {
        m.insert("effort".into(), e);
    }
    Value::Object(m)
}

/// Grava em temporário e renomeia: quem lê nunca pega o JSON pela metade.
pub fn write_atomic(file: &str, text: &str) -> std::io::Result<()> {
    let tmp = format!("{file}.{}.tmp", std::process::id());
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, file)
}

/// `/^[\w-]{min,max}$/`.
pub fn word_id(s: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&s.len()) && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
}

/// `data?.workspace?.current_dir || data?.cwd || ''`; `Err` quando não é texto (o `split` lança).
pub fn first_dir(d: Option<&Value>) -> Result<String, ()> {
    match js::or(&[get(get(d, "workspace"), "current_dir"), get(d, "cwd")]) {
        None => Ok(String::new()),
        Some(Value::String(s)) => Ok(s.clone()),
        Some(_) => Err(()),
    }
}

/// `dir.split(/[\\/]/).filter(Boolean).pop() || '~'`.
pub fn dir_name(full: &str) -> String {
    full.split(['\\', '/']).filter(|s| !s.is_empty()).next_back().unwrap_or("~").to_owned()
}

/// O texto de um número inteiro do JavaScript: `present` para os campos que contam como ausentes com null.
pub fn present_num(v: Option<&Value>) -> Option<f64> {
    present(v).map(|x| js::to_number(Some(x)))
}

/// A linha de quando algo dá errado no meio (a última rede dos scripts).
pub fn fallback(data: &Value, default_model: &str) -> String {
    let d = Some(data);
    let Ok(full) = first_dir(d) else { return "\n".into() };
    let model = get(d, "model");
    let model = js::or(&[get(model, "display_name"), get(model, "id")]).map_or_else(|| default_model.to_owned(), string);
    format!("{DIM}{DIR} {}{R}{SEP}{OTHER}{model}{R}{SEP}{DIM}statusline: erro{R}\n", dir_name(&full))
}

/// O `mtimeMs` do Node.
pub fn mtime_ms(m: &std::fs::Metadata) -> f64 {
    match m.modified().map(|t| t.duration_since(UNIX_EPOCH)) {
        Ok(Ok(d)) => d.as_secs_f64() * 1000.0,
        Ok(Err(e)) => -(e.duration().as_secs_f64() * 1000.0),
        Err(_) => f64::NAN,
    }
}

/// O que chegou pelo stdin, como o `setEncoding('utf8')` do Node.
pub fn read_stdin() -> String {
    let mut bytes = Vec::new();
    let _ = std::io::stdin().lock().read_to_end(&mut bytes);
    String::from_utf8_lossy(&bytes).into_owned()
}

/// Sem o BOM do começo (o PowerShell o põe no que manda pelo pipe).
pub fn strip_bom(s: &str) -> &str {
    s.strip_prefix('\u{FEFF}').unwrap_or(s)
}

pub fn print(text: &str) {
    let mut out = std::io::stdout().lock();
    let _ = out.write_all(text.as_bytes()).and_then(|()| out.flush());
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn porcelain_like_the_scripts() {
        let g = parse_porcelain("# branch.oid 0123456789abcdef\n# branch.head principal\n# branch.upstream origin/principal\n# branch.ab +2 -1\n").unwrap();
        assert_eq!((g.branch.as_str(), g.dirty, g.ahead, g.behind), (Some("principal"), false, 2.0, 1.0));
        let g = parse_porcelain("# branch.oid 0123456789abcdef\n# branch.head (detached)\n? novo.txt\n").unwrap();
        assert_eq!((g.branch.as_str(), g.dirty), (Some("HEAD@0123456"), true));
        assert!(parse_porcelain("# branch.oid (initial)\n# branch.head (detached)\n").is_none());
        let g = parse_porcelain("# branch.oid (initial)\n# branch.head main\n").unwrap();
        assert_eq!(g.to_value(), json!({"branch": "main", "dirty": false, "ahead": 0, "behind": 0}));
    }

    #[test]
    fn bars_and_numbers() {
        assert_eq!(progress_bar(Some(&json!(50)), 8.0, &SESS), format!("{BAR_BLUE}\u{2588}\u{2588}\u{2588}\u{2588}{BAR_EMPTY}\u{2591}\u{2591}\u{2591}\u{2591}{R}"));
        assert_eq!(progress_bar(Some(&json!(41.2)), 8.0, &SESS), format!("{BAR_BLUE}\u{2588}\u{2588}\u{2588}\u{258E}{BAR_EMPTY}\u{2591}\u{2591}\u{2591}\u{2591}{R}"));
        assert_eq!(progress_bar(Some(&json!("abc")), 8.0, &WEEK), format!("{BAR_GREEN}{BAR_EMPTY}{R}"));
        assert_eq!(tier_color(Some(&json!(85)), &WEEK), BAR_RED);
        assert_eq!(tier_color(Some(&json!("60")), &WEEK), BAR_YEL);
        assert_eq!(fmt_tok(&Prim::Num(1250.0)), "1.3k");
        assert_eq!(fmt_tok(&Prim::Num(1_250_000.0)), "1.3M");
        assert_eq!(fmt_tok(&Prim::Num(999.0)), "999");
        assert_eq!(fmt_tok(&Prim::Str("53".into())), "53");
        assert_eq!(fmt_tok(&Prim::Str("x".into())), "\u{2014}");
        let now = 1_000_000_000_000.0;
        let at = |s: f64| fmt_reset(Some(&json!(1_000_000_000.0 + s)), now).map(|(t, w)| format!("{t}{}", if w { "!" } else { "" }));
        assert_eq!(at(-5.0).as_deref(), Some("agora!"));
        assert_eq!(at(30.0).as_deref(), Some("<1min!"));
        assert_eq!(at(30.0 * 60.0).as_deref(), Some("30min"));
        assert_eq!(at(2.0 * 3600.0 + 54.0 * 60.0).as_deref(), Some("2h 54min"));
        assert_eq!(at(25.0 * 3600.0).as_deref(), Some("1d 01h"));
        assert_eq!(fmt_reset(Some(&json!("x")), now).map(|r| r.0).as_deref(), Some("NaNh NaNmin"));
        assert_eq!(fmt_reset(Some(&json!(0)), now), None);
    }

    #[test]
    fn effort_and_names() {
        let e = effort_style(Some(&json!("HIGH")), true).unwrap();
        assert_eq!(e.label.as_deref(), Some("high"));
        let e = effort_style(Some(&json!("constructor")), true).unwrap();
        assert_eq!(effort_segment(&e), format!(" undefined{BOLD}undefined{R}"));
        assert_eq!(effort_feed(&Some(e)), None);
        assert_eq!(effort_style(Some(&json!("ultracode")), false).unwrap().label.as_deref(), Some("ultracode"));
        assert_eq!(effort_style(Some(&json!("ultracode")), false).unwrap().color.as_deref(), Some(OTHER));
        assert!(effort_style(Some(&json!("")), true).is_none());
        assert_eq!(dir_name("C:\\Users\\ana\\proj\\"), "proj");
        assert_eq!(dir_name(""), "~");
        assert!(word_id("sess-1_a", 1, usize::MAX) && !word_id("a b", 1, usize::MAX) && !word_id("abc", 8, 80));
        assert_eq!(first_dir(Some(&json!({"workspace": {"current_dir": 5}}))), Err(()));
        assert_eq!(first_dir(Some(&json!({"workspace": {"current_dir": ""}, "cwd": "/x"}))), Ok("/x".into()));
        assert_eq!(fallback(&json!({"workspace": {"current_dir": 5}}), "Claude"), "\n");
        assert_eq!(num(-0.0), json!(0));
        assert_eq!(num(1.5), json!(1.5));
    }
}
