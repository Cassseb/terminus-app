//! A statusline do Claude Code, sem Node:
//! - `statusline`: o statusline/statusline.js do Terminus em Electron — a linha colorida e o retrato da sessão em
//!   `<dados>/feed/<sessão>.json`, que o painel lê (o JSON da sessão só existe ali, no stdin da statusline);
//! - `statusline --chain`: o statusline/chain.cjs — o Terminus na frente da statusline que a pessoa já tinha
//!   (`<dados>/statusline/original.json`, que o doutor guarda): grava o retrato e a saída da de antes passa intacta;
//! - `statusline --status-fetch`: a busca do status da Anthropic, que a linha abre solta quando o cache envelhece.
//!
//! As regras, as cores e os textos são os dos scripts; a paridade byte a byte com eles é conferida na CI
//! (parity/run.mjs). O que não se repete, e não acontece no Claude Code:
//! - num terminal de verdade (o `process.stdout.columns` do Node), a largura do fundo do ultracode vem só do
//!   COLUMNS (o Claude Code lê a statusline por um pipe: lá o Node também usa o COLUMNS);
//! - o status da Anthropic vem pelo `curl` do sistema (o `fetch` do Node); quando a resposta não é um JSON ou não
//!   tem a forma esperada, o texto do `error` no cache não é o do V8;
//! - um texto com meio par UTF-16 (um `\ud800` no JSON) vira U+FFFD no retrato (o `JSON.stringify` do Node
//!   escreveria `\ud800`; na linha, os dois escrevem U+FFFD);
//! - as chaves que todo objeto do JavaScript herda (`constructor`, `__proto__`) só se repetem no esforço.

use crate::clock;
use crate::js::{self, Prim, get, present, string, truthy};
use crate::proc;
use crate::statusbar::*;
use serde_json::{Map, Value, json};
use std::fs::OpenOptions;
use std::io::Write;
use std::process::{Command, Stdio};

const STATUS_URL: &str = "https://status.claude.com";
const STATUS_API: &str = "https://status.claude.com/api/v2/summary.json";
/// Tudo normal: consulta de novo a cada 10 min; algo fora do normal, a cada 3 min; um sucesso com mais de 30 min não
/// aparece; a trava de quem morreu sem soltar vence em 1 min.
const STATUS_TTL_OK: f64 = 600_000.0;
const STATUS_TTL_INCIDENT: f64 = 180_000.0;
const STATUS_MAX_AGE: f64 = 1_800_000.0;
const STATUS_LOCK_TTL: f64 = 60_000.0;

const VIOLET_BG: [[f64; 3]; 7] = [[19.0, 12.0, 34.0], [26.0, 16.0, 46.0], [35.0, 21.0, 62.0], [46.0, 28.0, 82.0], [35.0, 21.0, 62.0], [26.0, 16.0, 46.0], [19.0, 12.0, 34.0]];

pub fn cli(args: &[&str]) -> i32 {
    match args.first().copied() {
        Some(a) if chain_flag(a) => chain(),
        Some("--status-fetch") => {
            status_fetch();
            0
        }
        // o que vem depois é ignorado, como no Node (o --no-sandbox do AppImage)
        _ => {
            let raw = read_stdin();
            print(&render(&raw, clock::now_ms()));
            0
        }
    }
}

/// O `--chain` do lançador: o `if /i "%~1"=="--chain"` do run.cmd não liga para maiúsculas; o `[ "$1" = "--chain" ]`
/// do run.sh, sim.
fn chain_flag(a: &str) -> bool {
    if cfg!(windows) { a.eq_ignore_ascii_case("--chain") } else { a == "--chain" }
}

// ---- a linha ----

/// A linha inteira (com o `\n`), a partir do que o Claude Code mandou.
pub fn render(raw: &str, now: f64) -> String {
    let data = js::parse(strip_bom(raw)).unwrap_or_else(|| json!({}));
    compose(&data, now).unwrap_or_else(|()| fallback(&data, "Claude"))
}

/// `/^claude-/i.test(s) || /\d{8}/.test(s)` sobre o `String(s)`; o vazio também.
fn looks_raw(s: Option<&Value>) -> bool {
    let Some(v) = js::truthy_field(s) else { return true };
    let t = string(v);
    t.get(..7).is_some_and(|p| p.eq_ignore_ascii_case("claude-")) || t.as_bytes().split(|c| !c.is_ascii_digit()).any(|run| run.len() >= 8)
}

/// `claude-opus-4-1-20250805` → `4.1`: sem o `claude-<família>-`, sem a data, `-` vira `.`.
fn version(lower: &str) -> String {
    let mut s = lower;
    if let Some(r) = s.strip_prefix("claude-") {
        let n = r.bytes().take_while(u8::is_ascii_lowercase).count();
        if n > 0 && r.as_bytes().get(n) == Some(&b'-') {
            s = &r[n + 1..];
        }
    }
    let b = s.as_bytes();
    if b.len() >= 9 && b[b.len() - 9] == b'-' && b[b.len() - 8..].iter().all(u8::is_ascii_digit) {
        s = &s[..s.len() - 9];
    }
    s.replace('-', ".")
}

/// `friendlyModelName`: o `display_name` quando já é amigável; senão o nome refeito ("Claude Fable 5"). `Err` quando
/// o script lança (o `id` cru que não é texto, no `toLowerCase`).
fn friendly(id: Option<&Value>, disp: Option<&Value>) -> Result<Value, ()> {
    let mut candidate = disp;
    if looks_raw(candidate) {
        candidate = id;
    }
    if !looks_raw(candidate) {
        return Ok(candidate.cloned().unwrap_or_default());
    }
    let lower = match js::or(&[id, disp]) {
        None => String::new(),
        Some(Value::String(s)) => s.to_lowercase(),
        Some(_) => return Err(()),
    };
    let family = ["fable", "opus", "sonnet", "haiku"].into_iter().find(|f| lower.contains(f));
    Ok(match family {
        Some(f) => {
            let name = format!("{}{}", f[..1].to_uppercase(), &f[1..]);
            let ver = version(&lower);
            Value::String(if ver.starts_with(|c: char| c.is_ascii_digit()) { format!("Claude {name} {ver}") } else { format!("Claude {name}") })
        }
        None => js::or(&[disp, id]).cloned().unwrap_or_else(|| "Claude".into()),
    })
}

/// `modelStyle(model)`: o nome, a cor e a família.
fn model_style(m: Option<&Value>) -> Result<(Value, &'static str, &'static str), ()> {
    let id = js::truthy_field(get(m, "id"));
    let disp = js::truthy_field(get(m, "display_name"));
    let lower = format!("{} {}", id.map(string).unwrap_or_default(), disp.map(string).unwrap_or_default()).to_lowercase();
    let label = friendly(id, disp)?;
    Ok(if lower.contains("opus") {
        (label, OPUS, "opus")
    } else if lower.contains("haiku") {
        (label, HAIKU, "haiku")
    } else if lower.contains("fable") {
        (label, FABLE, "fable")
    } else {
        (if truthy(Some(&label)) { label } else { "Claude".into() }, SONNET, "sonnet")
    })
}

/// O último `/effort` da sessão no transcript (o `.jsonl` mais novo da pasta do projeto, no último 1 MiB).
fn last_effort(cwd: &str) -> Option<String> {
    let home = script_home();
    if home.is_empty() || cwd.is_empty() {
        return None;
    }
    let enc: String = cwd.chars().map(|c| if matches!(c, '\\' | '/' | ':' | '.') { '-' } else { c }).collect();
    let dir = join(&[&home, ".claude", "projects", &enc]);
    let mut names: Vec<String> = std::fs::read_dir(&dir).ok()?.filter_map(Result::ok).map(|e| e.file_name().to_string_lossy().into_owned()).filter(|f| f.ends_with(".jsonl")).collect();
    // o readdir do Node no Mac e no Linux vem em ordem (o scandir do libuv); no Windows, na ordem do sistema
    if cfg!(unix) {
        names.sort();
    }
    let mut best: Option<String> = None;
    let mut best_m = -1.0;
    for f in names {
        let m = mtime_ms(&std::fs::metadata(join(&[&dir, &f])).ok()?);
        if m > best_m {
            best_m = m;
            best = Some(f);
        }
    }
    let fp = join(&[&dir, &best?]);
    let size = std::fs::metadata(&fp).ok()?.len();
    let start = size.saturating_sub(1024 * 1024);
    let mut file = std::fs::File::open(&fp).ok()?;
    use std::io::{Read, Seek, SeekFrom};
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut buf = vec![0u8; (size - start) as usize];
    let mut got = 0;
    while got < buf.len() {
        match file.read(&mut buf[got..]) {
            Ok(0) => break,
            Ok(n) => got += n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
            Err(_) => return None,
        }
    }
    const NEEDLE: &str = "<local-command-stdout>Set effort level to";
    for line in String::from_utf8_lossy(&buf).split('\n').rev() {
        if !line.contains(NEEDLE) {
            continue;
        }
        let Some(obj) = js::parse(line) else { continue };
        let Some(Value::String(c)) = get(get(Some(&obj), "message"), "content") else { continue };
        if let Some(rest) = c.strip_prefix("<local-command-stdout>Set effort level to ") {
            let word: String = rest.chars().take_while(|ch| ch.is_ascii_alphanumeric() || *ch == '_').collect();
            if !word.is_empty() {
                return Some(word.to_lowercase());
            }
        }
    }
    None
}

/// O `ultracode: true` no settings.json da pessoa ou do projeto.
fn settings_ultracode(d: Option<&Value>) -> bool {
    let home = script_home();
    let proj = match js::or(&[get(get(d, "workspace"), "project_dir"), get(d, "cwd")]) {
        None => String::new(),
        Some(Value::String(s)) => s.clone(),
        // o path.join de um não-texto lança: o script devolve false
        Some(_) => return false,
    };
    let mut files = Vec::new();
    if !home.is_empty() {
        files.push(join(&[&home, ".claude", "settings.json"]));
    }
    if !proj.is_empty() {
        files.push(join(&[&proj, ".claude", "settings.local.json"]));
        files.push(join(&[&proj, ".claude", "settings.json"]));
    }
    files.iter().any(|f| std::fs::read(f).ok().and_then(|b| js::parse(&String::from_utf8_lossy(&b))).is_some_and(|cfg| get(Some(&cfg), "ultracode") == Some(&Value::Bool(true))))
}

/// `detectUltracode`: a variável que força, o payload, o último `/effort` da sessão e, sem ele, o settings.json.
fn ultracode(d: Option<&Value>, cwd: &str) -> bool {
    match env_var("CLAUDE_STATUSLINE_ULTRACODE").unwrap_or_default().to_lowercase().as_str() {
        "1" | "true" | "on" => return true,
        "0" | "false" | "off" => return false,
        _ => {}
    }
    let lvl = js::truthy_field(get(get(d, "effort"), "level")).map(|v| string(v).to_lowercase()).unwrap_or_default();
    if lvl == "ultracode" || get(d, "ultracode") == Some(&Value::Bool(true)) {
        return true;
    }
    if env_var("CLAUDE_CODE_EFFORT_LEVEL").is_some_and(|v| v.to_lowercase() == "ultracode") {
        return true;
    }
    match last_effort(cwd) {
        Some(l) => l == "ultracode",
        None => settings_ultracode(d),
    }
}

/// A distância em volta, em [0, 0.5], entre duas posições de [0, 1).
fn circ_dist(a: f64, b: f64) -> f64 {
    let d = (((a - b) % 1.0 + 1.0) % 1.0).abs();
    d.min(1.0 - d)
}

/// `overlayUltraBG`: o fundo violeta com a crista que desliza por trás da linha já montada, até `width - 1` colunas.
/// Como no script, a linha se parte em unidades UTF-16: um caractere de fora do plano básico vira duas células, e
/// cada metade sai como U+FFFD (o que o Node escreve de um meio par).
fn overlay(line: &str, phase: f64, width: Option<f64>) -> String {
    enum Cell<'a> {
        Raw(&'a str),
        Ch(char, String),
    }
    let mut cells: Vec<Cell> = Vec::new();
    let mut style = String::new();
    let mut i = 0;
    while i < line.len() {
        let rest = &line[i..];
        if rest.starts_with('\x1b') {
            if rest.starts_with("\x1b]") {
                if let Some(j) = rest.find('\x07') {
                    cells.push(Cell::Raw(&rest[..=j]));
                    i += j + 1;
                    continue;
                }
            } else if rest.starts_with("\x1b[") {
                let n = rest[2..].bytes().take_while(|c| c.is_ascii_digit() || *c == b';').count();
                if rest.as_bytes().get(2 + n) == Some(&b'm') {
                    let tk = &rest[..3 + n];
                    if tk == "\x1b[0m" || tk == "\x1b[m" {
                        style.clear();
                    } else {
                        style.push_str(tk);
                    }
                    i += 3 + n;
                    continue;
                }
            }
            style.push('\x1b');
            i += 1;
            continue;
        }
        let ch = rest.chars().next().unwrap_or(' ');
        if u32::from(ch) > 0xFFFF {
            cells.push(Cell::Ch('\u{FFFD}', style.clone()));
            cells.push(Cell::Ch('\u{FFFD}', style.clone()));
        } else {
            cells.push(Cell::Ch(ch, style.clone()));
        }
        i += ch.len_utf8();
    }
    let mut total = cells.iter().filter(|c| matches!(c, Cell::Ch(..))).count() as f64;
    if let Some(target) = width.map(|w| w - 1.0).filter(|t| *t != 0.0 && !t.is_nan()) {
        while total < target {
            cells.push(Cell::Ch(' ', String::new()));
            total += 1.0;
        }
    }
    let denom = js::max(1.0, total);
    let ph = ((phase % 1.0) + 1.0) % 1.0;
    let mut out = String::new();
    let mut col = 0.0;
    for cell in &cells {
        match cell {
            Cell::Raw(r) => out.push_str(r),
            Cell::Ch(ch, st) => {
                let pos = col / denom;
                let base = sample_gradient(&VIOLET_BG, pos + phase);
                let crest = js::max(0.0, 1.0 - circ_dist(pos, ph) * 4.5);
                let glow = crest * crest;
                let c = [lerp(base[0], 96.0, glow * 0.5), lerp(base[1], 60.0, glow * 0.5), lerp(base[2], 150.0, glow * 0.5)];
                out.push_str(R);
                out.push_str(&bg(c));
                out.push_str(st);
                out.push(*ch);
                col += 1.0;
            }
        }
    }
    out.push_str(R);
    out
}

/// `process.stdout.columns || parseInt(process.env.COLUMNS, 10) || null` (ver o começo do arquivo).
fn columns() -> Option<f64> {
    let w = js::parse_int10(&env_var("COLUMNS").unwrap_or_else(|| "undefined".into()));
    (w != 0.0 && !w.is_nan()).then_some(w)
}

/// A linha, ou `Err` quando o script lança no meio (aí sai a linha de erro).
fn compose(data: &Value, now: f64) -> Result<String, ()> {
    let d = Some(data);
    // 1. a pasta e o git
    let full_dir = first_dir(d)?;
    let dir = dir_name(&full_dir);
    let git = git_status(&full_dir);
    // 2. o modelo e o esforço
    let (label, model_color, family) = model_style(get(d, "model"))?;
    let ultra = ultracode(d, &full_dir);
    let effort = effort_style(get(get(d, "effort"), "level"), true);
    // 3 e 4. o contexto
    let cw = get(d, "context_window");
    let used_pct = present_num(get(cw, "used_percentage"));
    let pct_str = used_pct.map_or_else(|| "\u{2014}%".to_owned(), |p| format!("{}%", js::float(js::round(p))));
    let tokens = |k| present(get(cw, k)).map_or(Prim::Num(0.0), Prim::of);
    let used_str = fmt_tok(&tokens("total_input_tokens").add(&tokens("total_output_tokens")));
    let ctx_size = present(get(cw, "context_window_size"));
    let limit_str = match js::truthy_field(ctx_size) {
        Some(v) => fmt_tok(&Prim::of(v)),
        None => "?".into(),
    };
    // 5. os limites: a sessão de 5 h e a semana
    let rl = get(d, "rate_limits");
    let (five, seven) = (get(rl, "five_hour"), get(rl, "seven_day"));
    let (sess_pct, week_pct) = (present(get(five, "used_percentage")), present(get(seven, "used_percentage")));
    let (sess_reset, week_reset) = (fmt_reset(get(five, "resets_at"), now), fmt_reset(get(seven, "resets_at"), now));
    // 6. a conta; 7. o status da Anthropic (só o cache: a busca roda solta); 8. a hora
    let account = script_account();
    let svc = anthropic_status(now)?;
    let (hh, mm) = clock::local_hm(now);
    let effort_v = if ultra { Some(Value::String("ultracode".into())) } else { effort_feed(&effort) };
    publish(data, computed(account.clone(), &dir, git.as_ref(), label.clone(), family, effort_v), now, None);

    let has_account = truthy(Some(&account));
    let mut head = Vec::new();
    if has_account {
        head.push(format!("{ACCT} {}{R}", string(&account)));
    }
    let mut dir_seg = format!("{DIM}{DIR}{}{dir}{R}", if has_account { "" } else { " " });
    if let Some(g) = &git {
        dir_seg.push_str(&format!(" {DIM}{GIT} {}{R}", string(&g.branch)));
        if g.dirty {
            dir_seg.push_str(&format!(" {DIRTY}{BOLD}\u{2731}{R}"));
        }
        if g.ahead != 0.0 && !g.ahead.is_nan() {
            dir_seg.push_str(&format!(" {DIM}\x1b[38;2;140;140;170m\u{2191}{}{R}", js::float(g.ahead)));
        }
        if g.behind != 0.0 && !g.behind.is_nan() {
            dir_seg.push_str(&format!(" {DIM}\x1b[38;2;140;140;170m\u{2193}{}{R}", js::float(g.behind)));
        }
    }
    head.push(dir_seg);
    let mut model_seg = if family == "fable" {
        let phase = (now / 2000.0) % 1.0;
        format!("{FABLE}{BOLD}\u{265B}{R} {BOLD}{}{R}{FABLE}{BOLD} \u{2726}{R}", gradient_text(&string(&label), &FABLE_STOPS, phase))
    } else {
        format!("{model_color}{BOLD}{}{R}", string(&label))
    };
    if ultra {
        model_seg.push_str(&format!(" \x1b[38;2;199;150;255m{BOLD}ultracode{R}"));
    } else if let Some(e) = &effort {
        model_seg.push_str(&effort_segment(e));
    }
    if get(get(d, "thinking"), "enabled") == Some(&Value::Bool(true)) {
        model_seg.push_str(&format!(" {THINKING}\u{2234}{R}"));
    }
    if get(d, "fast_mode") == Some(&Value::Bool(true)) {
        model_seg.push_str(&format!(" {FAST}{BOLD}\u{21AF}{R}"));
    }
    head.push(model_seg);
    let mut parts = vec![head.join(TIGHT_SEP)];
    if let Some((text, color)) = svc {
        parts.push(format!("{color}{BOLD}\x1b]8;;{STATUS_URL}\x07\u{26A0} {text}\x1b]8;;\x07{R}"));
    }
    parts.push(format!("{TOK_LABEL}ctx {R}{TOK}{used_str}{R}{TOK_LABEL}/{R}{TOK}{limit_str}{R} {}{BOLD}{pct_str}{R}", ctx_color(used_pct)));
    if sess_pct.is_some() || week_pct.is_some() {
        let mut blocks = Vec::new();
        if sess_pct.is_some() {
            blocks.push(window_block(SESS_LABEL, "\u{23F1} 5h", sess_pct, &SESS, &sess_reset));
        }
        if week_pct.is_some() {
            blocks.push(window_block(WEEK_LABEL, "\u{25C6} 7d", week_pct, &WEEK, &week_reset));
        }
        parts.push(blocks.join(RATE_DIV));
    }
    parts.push(format!("{DIM}{TIME}{hh:02}:{mm:02}{R}"));
    let mut line = parts.join(SEP);
    if ultra {
        line = overlay(&line, (now / 1100.0) % 1.0, columns());
    }
    Ok(format!("{line}\n"))
}

/// `publishFeed` (e o `publish` da corrente, com `via: 'chain'`): `<dados>/feed/<session_id>.json`.
fn publish(data: &Value, computed: Value, now: f64, via: Option<&str>) {
    let Some(sid) = js::truthy_field(get(Some(data), "session_id")).map(string) else { return };
    if !word_id(&sid, 1, usize::MAX) {
        return;
    }
    let dir = join(&[&data_dir(), "feed"]);
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    let mut m = Map::new();
    m.insert("v".into(), Value::from(1));
    m.insert("receivedAt".into(), num(now));
    m.insert("payload".into(), data.clone());
    m.insert("computed".into(), computed);
    if let Some(v) = via {
        m.insert("via".into(), Value::String(v.into()));
    }
    let _ = write_atomic(&join(&[&dir, &format!("{sid}.json")]), &js::stringify(&Value::Object(m)));
}

// ---- o status da Anthropic (status.claude.com) ----
// A consulta é de rede, então nunca roda na linha: a linha só lê um cache em arquivo e, quando ele envelhece, abre
// solto este mesmo programa (`statusline --status-fetch`), que baixa o status e regrava o cache. Todas as sessões
// (e o statusline.js do Electron) dividem o mesmo cache e a mesma trava.

fn status_cache() -> String {
    join(&[&node_tmpdir(), "claude-statusline-status.json"])
}

fn read_status_cache() -> Option<Value> {
    js::parse(&String::from_utf8_lossy(&std::fs::read(status_cache()).ok()?))
}

fn write_status_cache(v: &Value) -> std::io::Result<()> {
    write_atomic(&status_cache(), &js::stringify(v))
}

/// `(x || []).length > 0`.
fn length_positive(v: Option<&Value>) -> bool {
    match js::truthy_field(v) {
        Some(Value::Array(a)) => !a.is_empty(),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Object(m)) => js::to_number(m.get("length")) > 0.0,
        _ => false,
    }
}

fn or_zero(v: Option<&Value>) -> f64 {
    if truthy(v) { js::to_number(v) } else { 0.0 }
}

/// A gravidade de um componente.
fn rank(status: &str) -> Option<(u8, &'static str, &'static str)> {
    Some(match status {
        "under_maintenance" => (1, "manuten\u{E7}\u{E3}o", STATUS_WARN),
        "degraded_performance" => (2, "lentid\u{E3}o", STATUS_WARN),
        "partial_outage" => (3, "falha parcial", STATUS_BAD),
        "major_outage" => (4, "fora do ar", STATUS_DOWN),
        _ => return None,
    })
}

/// O indicador geral, quando nenhum componente está marcado.
fn indicator(ind: &str) -> (&'static str, &'static str) {
    match ind {
        "major" => ("falha parcial", STATUS_BAD),
        "critical" => ("fora do ar", STATUS_DOWN),
        "maintenance" => ("manuten\u{E7}\u{E3}o", STATUS_WARN),
        _ => ("instabilidade", STATUS_WARN),
    }
}

/// `s.replace(/\s*\(.*\)\s*$/, '')`: o parêntese do fim (o `.` não passa de uma quebra de linha).
fn strip_paren_suffix(s: &str) -> &str {
    let body = js::trim_end(s);
    let Some(region) = body.strip_suffix(')') else { return s };
    let start = region.char_indices().filter(|(_, c)| matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')).last().map_or(0, |(i, c)| i + c.len_utf8());
    match region[start..].find('(') {
        Some(p) => js::trim_end(&s[..start + p]),
        None => s,
    }
}

/// `shortComponent`: o nome sem o domínio entre parênteses, e mais curto.
fn short_component(name: Option<&Value>) -> String {
    let n = js::truthy_field(name).map(string).unwrap_or_default();
    let n = js::trim(strip_paren_suffix(&n));
    match n {
        "Claude API" => "API".into(),
        "Claude Console" => "Console".into(),
        _ => n.to_owned(),
    }
}

/// `anthropicStatus()`: o texto e a cor quando a Anthropic relata algo fora do normal; nada quando está tudo bem ou o
/// dado é velho. Abre a busca quando o cache envelheceu. `Err` quando o script lança (um cache com outra forma).
fn anthropic_status(now: f64) -> Result<Option<(String, &'static str)>, ()> {
    let cache = read_status_cache();
    let c = cache.as_ref();
    let ind = get(c, "indicator");
    let comps = get(c, "components");
    let abnormal = truthy(c) && ((truthy(ind) && ind.and_then(Value::as_str) != Some("none")) || length_positive(comps));
    let last = js::max(or_zero(get(c, "checkedAt")), or_zero(get(c, "attemptedAt")));
    if now - last > if abnormal { STATUS_TTL_INCIDENT } else { STATUS_TTL_OK } {
        spawn_status_fetch(now);
    }
    let checked = get(c, "checkedAt");
    if !abnormal || !truthy(checked) || now - js::to_number(checked) > STATUS_MAX_AGE {
        return Ok(None);
    }
    let list: &[Value] = match js::truthy_field(comps) {
        None => &[],
        Some(Value::Array(a)) => a,
        // `.filter` de um texto, um número, um objeto: o script lança
        Some(_) => return Err(()),
    };
    let mut hits = Vec::new();
    for x in list {
        if x.is_null() {
            return Err(());
        }
        if let Some(r) = rank(&js::template(get(Some(x), "status"))) {
            hits.push((x, r));
        }
    }
    if let Some(first) = hits.first() {
        let worst = hits.iter().skip(1).fold(first, |a, b| if b.1.0 > a.1.0 { b } else { a });
        let mut names: Vec<String> = Vec::new();
        for (x, _) in &hits {
            let n = short_component(get(Some(x), "name"));
            if !names.contains(&n) {
                names.push(n);
            }
        }
        return Ok(Some((format!("{}: {}", names.join(", "), worst.1.1), worst.1.2)));
    }
    let (text, color) = indicator(&js::template(ind));
    Ok(Some((format!("Claude: {text}"), color)))
}

/// Só uma sessão consulta por vez (a trava); a trava de um processo morto vence em 1 min.
fn spawn_status_fetch(now: f64) {
    let lock = format!("{}.lock", status_cache());
    if let Ok(m) = std::fs::metadata(&lock) {
        if now - mtime_ms(&m) < STATUS_LOCK_TTL {
            return;
        }
        let _ = std::fs::remove_file(&lock);
    }
    let Ok(mut f) = OpenOptions::new().write(true).create_new(true).open(&lock) else { return };
    if f.write_all(std::process::id().to_string().as_bytes()).is_err() {
        return;
    }
    drop(f);
    if let Ok(me) = std::env::current_exe() {
        proc::spawn_detached(&me, &["statusline", "--status-fetch"]);
    }
}

/// O `curl` do sistema (no Windows, o que vem com ele, em System32).
fn curl() -> String {
    if cfg!(windows) {
        if let Some(root) = env_nonempty("SystemRoot") {
            let c = join(&[&root, "System32", "curl.exe"]);
            if std::path::Path::new(&c).exists() {
                return c;
            }
        }
    }
    "curl".into()
}

/// Um GET de até 8 s, com o mesmo user-agent: o código HTTP e o corpo; o erro com o texto do `fetch` do Node.
fn http_get(url: &str) -> Result<(u32, Vec<u8>), String> {
    let mut cmd = Command::new(curl());
    cmd.args(["-s", "-L", "--max-time", "8", "-A", "claude-statusline", "-w", "\\n%{http_code}", url]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    proc::no_window(&mut cmd);
    let failed = || "fetch failed".to_string();
    let out = cmd.output().map_err(|_| failed())?;
    if !out.status.success() {
        return Err(if out.status.code() == Some(28) { "The operation was aborted due to timeout".into() } else { failed() });
    }
    let body = out.stdout;
    let at = body.iter().rposition(|&b| b == b'\n').ok_or_else(failed)?;
    let code = std::str::from_utf8(&body[at + 1..]).ok().and_then(|s| s.trim().parse::<u32>().ok()).ok_or_else(failed)?;
    Ok((code, body[..at].to_vec()))
}

/// O cache de um summary.json: o indicador e os componentes fora do normal.
fn summary(j: &Value, now: f64) -> Result<Value, String> {
    let j = Some(j);
    let indicator = js::or(&[get(get(j, "status"), "indicator")]).cloned().unwrap_or_else(|| "none".into());
    let list: &[Value] = match js::truthy_field(get(j, "components")) {
        None => &[],
        Some(Value::Array(a)) => a,
        Some(_) => return Err("(j?.components || []).filter is not a function".into()),
    };
    let mut comps = Vec::new();
    for c in list {
        if c.is_null() {
            return Err("Cannot read properties of null (reading 'group')".into());
        }
        let status = get(Some(c), "status");
        if truthy(get(Some(c), "group")) || !truthy(status) || status.and_then(Value::as_str) == Some("operational") {
            continue;
        }
        let mut m = Map::new();
        if let Some(n) = get(Some(c), "name") {
            m.insert("name".into(), n.clone());
        }
        m.insert("status".into(), status.cloned().unwrap_or_default());
        comps.push(Value::Object(m));
    }
    let mut m = Map::new();
    m.insert("checkedAt".into(), num(now));
    m.insert("attemptedAt".into(), num(now));
    m.insert("indicator".into(), indicator);
    m.insert("components".into(), Value::Array(comps));
    Ok(Value::Object(m))
}

/// `{ ...x }` de um valor de JSON.
fn spread(v: Option<&Value>) -> Map<String, Value> {
    match v {
        Some(Value::Object(m)) => m.clone(),
        Some(Value::Array(a)) => a.iter().enumerate().map(|(i, x)| (i.to_string(), x.clone())).collect(),
        Some(Value::String(s)) => s.encode_utf16().enumerate().map(|(i, u)| (i.to_string(), Value::String(String::from_utf16_lossy(&[u])))).collect(),
        _ => Map::new(),
    }
}

/// `statusFetch()`: baixa o status e regrava o cache; numa falha, guarda só a tentativa (o último sucesso fica, e a
/// linha deixa de mostrá-lo sozinha quando ele passa de 30 min). No fim, solta a trava.
fn status_fetch() {
    let url = env_nonempty("TERMINUS_AGENT_TEST_STATUS_API").unwrap_or_else(|| STATUS_API.into());
    let fetched = http_get(&url).and_then(|(code, body)| {
        if !(200..300).contains(&code) {
            return Err(format!("HTTP {code}"));
        }
        let text = String::from_utf8_lossy(&body);
        let text = strip_bom(&text);
        if js::trim(text).is_empty() {
            return Err("Unexpected end of JSON input".into());
        }
        js::parse(text).ok_or_else(|| "Unexpected token in JSON".to_string())
    });
    let result = fetched.and_then(|j| summary(&j, clock::now_ms())).and_then(|c| write_status_cache(&c).map_err(|e| e.to_string()));
    if let Err(msg) = result {
        let mut m = spread(read_status_cache().as_ref());
        m.insert("attemptedAt".into(), num(clock::now_ms()));
        m.insert("error".into(), Value::String(msg));
        let _ = write_status_cache(&Value::Object(m));
    }
    let _ = std::fs::remove_file(format!("{}.lock", status_cache()));
}

// ---- a corrente (`--chain`) ----

/// O comando da statusline de antes (`<dados>/statusline/original.json`, que o doutor guarda ao lado dos lançadores).
fn original() -> Option<String> {
    let o = js::parse(&String::from_utf8_lossy(&std::fs::read(join(&[&data_dir(), "statusline", "original.json"])).ok()?))?;
    match get(Some(&o), "command") {
        Some(Value::String(c)) if !js::trim(c).is_empty() => Some(c.clone()),
        _ => None,
    }
}

/// `/%\w+%/`: uma variável do cmd.
#[cfg_attr(unix, allow(dead_code))]
fn has_percent_var(s: &str) -> bool {
    let b = s.as_bytes();
    b.iter().enumerate().any(|(i, &c)| {
        c == b'%' && {
            let n = b[i + 1..].iter().take_while(|c| c.is_ascii_alphanumeric() || **c == b'_').count();
            n > 0 && b.get(i + 1 + n) == Some(&b'%')
        }
    })
}

/// A de antes roda como o Claude Code a roda: pelo Git Bash no Windows (`bash -c`; o cmd quando o comando tem
/// `%VAR%` ou não há Git Bash) e pelo shell da pessoa no Mac e no Linux.
fn shell_for(command: &str) -> Command {
    #[cfg(unix)]
    {
        let mut c = Command::new(env_nonempty("SHELL").unwrap_or_else(|| "/bin/sh".into()));
        c.arg("-c").arg(command);
        c
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let pf = env_nonempty("ProgramFiles").unwrap_or_else(|| r"C:\Program Files".into());
        let pf86 = env_nonempty("ProgramFiles(x86)").unwrap_or_else(|| r"C:\Program Files (x86)".into());
        let local = env_nonempty("LOCALAPPDATA").unwrap_or_default();
        let mut cands: Vec<String> = env_nonempty("CLAUDE_CODE_GIT_BASH_PATH").into_iter().collect();
        cands.push(join(&[&pf, "Git", "bin", "bash.exe"]));
        cands.push(join(&[&pf86, "Git", "bin", "bash.exe"]));
        cands.push(join(&[&local, "Programs", "Git", "bin", "bash.exe"]));
        let bash = if has_percent_var(command) { None } else { cands.into_iter().find(|c| std::path::Path::new(c).exists()) };
        if let Some(b) = bash {
            let mut c = Command::new(b);
            c.arg("-c").arg(command);
            return c;
        }
        let mut c = Command::new(env_nonempty("ComSpec").unwrap_or_else(|| "cmd.exe".into()));
        c.raw_arg(format!("/d /s /c \"{command}\""));
        c
    }
}

/// `model(m)` da corrente: o nome como veio e a família (com `other`).
fn chain_model(m: Option<&Value>) -> (Value, &'static str) {
    let id = js::truthy_field(get(m, "id"));
    let disp = js::truthy_field(get(m, "display_name"));
    let lower = format!("{} {}", id.map(string).unwrap_or_default(), disp.map(string).unwrap_or_default()).to_lowercase();
    let label = js::or(&[disp, id]).cloned().unwrap_or_else(|| "Claude".into());
    let family = ["opus", "haiku", "fable", "sonnet"].into_iter().find(|f| lower.contains(f)).unwrap_or("other");
    (label, family)
}

/// O retrato da corrente; qualquer falha é engolida (a statusline de antes não pode depender do Terminus).
fn publish_chain(raw: &str) {
    let Some(data) = js::parse(strip_bom(raw)) else { return };
    let d = Some(&data);
    let Some(sid) = js::truthy_field(get(d, "session_id")).map(string) else { return };
    if !word_id(&sid, 1, usize::MAX) {
        return;
    }
    let account = account_at(&env_nonempty("CLAUDE_CONFIG_DIR").unwrap_or_else(os_home));
    let Ok(cwd) = first_dir(d) else { return };
    let git = git_status(&cwd);
    let (label, family) = chain_model(get(d, "model"));
    let effort = js::truthy_field(get(get(d, "effort"), "level")).map_or(Value::Null, |l| Value::String(string(l).to_lowercase()));
    publish(&data, computed(account, &dir_name(&cwd), git.as_ref(), label, family, Some(effort)), clock::now_ms(), Some("chain"));
}

/// O código de saída do Node quando o shell nem abre (o `exitCode` negativo do libuv).
fn spawn_errno(e: &std::io::Error) -> i32 {
    let denied = e.kind() == std::io::ErrorKind::PermissionDenied;
    match (cfg!(windows), denied) {
        (true, true) => -4092,
        (true, false) => -4058,
        (false, true) => -13,
        (false, false) => -2,
    }
}

/// `statusline --chain`: grava o retrato e entrega o mesmo JSON à statusline de antes, cuja saída passa intacta; o
/// código de saída é o dela.
fn chain() -> i32 {
    let raw = read_stdin();
    // chamado por si mesmo (a de antes apontando para o Terminus de novo): só o retrato, senão cada linha abriria outra
    let command = if env_nonempty("TERMINUS_CHAIN").is_some() || env_nonempty("ZNOTCH_CHAIN").is_some() { None } else { original() };
    let Some(command) = command else {
        publish_chain(&raw);
        return 0;
    };
    let mut cmd = shell_for(&command);
    // a de antes é um programa comum: não herda o modo "Electron como Node"
    cmd.stdin(Stdio::piped()).stdout(Stdio::inherit()).stderr(Stdio::inherit()).env("TERMINUS_CHAIN", "1").env("ZNOTCH_CHAIN", "1").env_remove("ELECTRON_RUN_AS_NODE");
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            publish_chain(&raw);
            return spawn_errno(&e);
        }
    };
    if let Some(mut stdin) = child.stdin.take() {
        let input = raw.clone();
        let _ = std::thread::Builder::new().name("terminus-chain".into()).spawn(move || {
            let _ = stdin.write_all(input.as_bytes());
        });
    }
    publish_chain(&raw);
    child.wait().ok().and_then(|s| s.code()).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn friendly_names_like_the_script() {
        let name = |id: Value, disp: Value| model_style(Some(&json!({"id": id, "display_name": disp}))).map(|(l, _, f)| (l, f));
        assert_eq!(name(json!("claude-fable-5"), json!("claude-fable-5")), Ok((json!("Claude Fable 5"), "fable")));
        assert_eq!(name(json!("claude-fable-5"), json!("Fable 5")), Ok((json!("Fable 5"), "fable")));
        assert_eq!(name(json!("claude-sonnet-4-5-20250929"), json!("")), Ok((json!("Claude Sonnet 4.5"), "sonnet")));
        assert_eq!(name(json!("claude-opus-4-1-20250805"), Value::Null), Ok((json!("Claude Opus 4.1"), "opus")));
        assert_eq!(name(json!("claude-opus"), Value::Null), Ok((json!("Claude Opus"), "opus")));
        assert_eq!(name(json!("claude-mystery-9"), Value::Null), Ok((json!("claude-mystery-9"), "sonnet")));
        assert_eq!(name(json!("gpt-x"), json!("")), Ok((json!("gpt-x"), "sonnet")));
        assert_eq!(name(Value::Null, json!(12)), Ok((json!(12), "sonnet")));
        assert_eq!(name(json!(12_345_678), Value::Null), Err(()));
        assert_eq!(model_style(None), Ok((json!("Claude"), SONNET, "sonnet")));
        assert_eq!(chain_model(Some(&json!({"id": "gpt-x"}))), (json!("gpt-x"), "other"));
    }

    #[test]
    fn the_status_names() {
        assert_eq!(short_component(Some(&json!("Claude API (api.anthropic.com)"))), "API");
        assert_eq!(short_component(Some(&json!("Claude Console (console.anthropic.com) "))), "Console");
        assert_eq!(short_component(Some(&json!("a (b\nc)"))), "a (b\nc)");
        assert_eq!(short_component(Some(&json!("x\n (y (z))"))), "x");
        assert_eq!(short_component(None), "");
        assert_eq!(strip_paren_suffix("Claude Code"), "Claude Code");
    }

    #[test]
    fn the_status_cache_from_a_summary() {
        let j = json!({"status": {"indicator": "minor"}, "components": [{"name": "claude.ai", "status": "operational"}, {"name": "Claude API (api.anthropic.com)", "status": "degraded_performance", "id": "x"}, {"name": "Grupo", "status": "major_outage", "group": true}, 5, {"status": "partial_outage"}]});
        assert_eq!(
            summary(&j, 10.0),
            Ok(json!({"checkedAt": 10, "attemptedAt": 10, "indicator": "minor", "components": [{"name": "Claude API (api.anthropic.com)", "status": "degraded_performance"}, {"status": "partial_outage"}]}))
        );
        assert_eq!(summary(&Value::Null, 1.0).unwrap()["indicator"], "none");
        assert!(summary(&json!({"components": {"a": 1}}), 1.0).is_err());
        let s = spread(Some(&json!({"b": 1, "10": 2, "attemptedAt": 0})));
        assert_eq!(s.keys().collect::<Vec<_>>(), ["b", "10", "attemptedAt"]);
        assert_eq!(spread(Some(&json!("ab"))), json!({"0": "a", "1": "b"}).as_object().unwrap().clone());
    }

    #[test]
    fn the_ultracode_background_splits_utf16() {
        let out = overlay("a\u{1F600}", 0.0, None);
        assert_eq!(out.matches('\u{FFFD}').count(), 2);
        assert_eq!(out.matches("\x1b[48;2;").count(), 3);
        let padded = overlay("\x1b[1mab\x1b[0m\x1b]8;;u\x07c\x1b]8;;\x07", 0.25, Some(10.0));
        assert_eq!(padded.matches("\x1b[48;2;").count(), 9);
        assert!(padded.contains("\x1b]8;;u\x07") && padded.ends_with(R));
        assert!(has_percent_var("echo %HOME% x") && !has_percent_var("50% off") && !has_percent_var("%%"));
        assert!(looks_raw(Some(&json!("Claude-x"))) && looks_raw(Some(&json!("x 20250101"))) && !looks_raw(Some(&json!("Opus 4.8"))));
        assert_eq!(version("claude-sonnet-4-5-20250929"), "4.5");
    }
}
