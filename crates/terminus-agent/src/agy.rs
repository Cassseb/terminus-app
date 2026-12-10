//! A linha de status do Antigravity CLI (agy), sem Node: o statusline/agy-feed.cjs do Terminus em Electron. O agy a
//! roda a cada mudança de estado do agente e manda, pelo stdin, o retrato da sessão (o estado, a permissão pendente,
//! a cota do plano por modelo, o modelo, o contexto, a pasta, o git e o caminho da conversa): ela grava esse retrato
//! em `<dados>/agy/feed/<conversa>.json`, com o pid do agy (para o painel achar o terminal), e imprime a barra
//! colorida no mesmo desenho da statusline do Claude Code.
//!
//! As regras, as cores e os textos são os do script; a paridade byte a byte com ele é conferida na CI
//! (parity/run.mjs). O que não se repete: o pid do agy no Windows vem da lista do sistema, não de um PowerShell (o
//! mesmo processo, sem o segundo de espera); o `Date.parse` do `reset_time` só lê o formato ISO (o que o agy manda);
//! e, como na statusline, as chaves herdadas do JavaScript só se repetem no esforço.

use crate::clock;
use crate::js::{self, Prim, get, present, string, truthy};
use crate::proc;
use crate::statusbar::*;
use serde_json::{Map, Value, json};

pub fn cli() -> i32 {
    let input = read_stdin();
    let data = js::parse(strip_bom(&input)).unwrap_or_else(|| json!({}));
    print(&render(&data, clock::now_ms()).unwrap_or_else(|()| fallback(&data, "Gemini")));
    0
}

/// O modelo como o agy o manda ("Gemini 4 Argon (Medium)"): o nome limpo, a cor, a família, o esforço e o thinking.
struct Model {
    label: String,
    color: &'static str,
    family: &'static str,
    effort: Option<Value>,
    thinking: bool,
}

/// `/^(.*?)\s*\((low|medium|high|xhigh|max|thinking)\)\s*$/i`: o nome e a marca do fim. O `.` não passa de uma
/// quebra de linha; o `\s*` antes do parêntese, sim.
fn effort_suffix(s: &str) -> Option<(&str, &str)> {
    let inner = js::trim_end(s).strip_suffix(')')?;
    let open = inner.rfind('(')?;
    let tag = &inner[open + 1..];
    if !["low", "medium", "high", "xhigh", "max", "thinking"].iter().any(|t| t.eq_ignore_ascii_case(tag)) {
        return None;
    }
    let prefix = js::trim_end(&inner[..open]);
    if prefix.contains(['\n', '\r', '\u{2028}', '\u{2029}']) {
        return None;
    }
    Some((prefix, tag))
}

/// `parseModelAndEffort(data)`.
fn parse_model(d: Option<&Value>) -> Model {
    let model = js::truthy_field(get(d, "model"));
    let raw = js::trim(&js::or(&[get(model, "display_name"), get(model, "id")]).map_or_else(|| "Gemini".to_owned(), string)).to_owned();
    let mut label = raw.clone();
    let mut parsed: Option<String> = None;
    let mut thinking = truthy(get(get(d, "thinking"), "enabled"));
    if let Some((prefix, tag)) = effort_suffix(&raw) {
        label = js::trim(prefix).to_owned();
        let tag = tag.to_ascii_lowercase();
        if tag == "thinking" {
            thinking = true;
        } else {
            parsed = Some(tag);
        }
    }
    let effort = js::or(&[get(get(d, "effort"), "level"), get(model, "effort")]).cloned().or_else(|| parsed.map(Value::String));
    let lower = format!("{} {raw}", js::truthy_field(get(model, "id")).map(string).unwrap_or_default()).to_lowercase();
    let (color, family) = if lower.contains("argon") || lower.contains("fable") {
        (FABLE, "fable")
    } else if lower.contains("opus") || lower.contains("ultra") {
        (OPUS, "opus")
    } else if lower.contains("flash") || lower.contains("haiku") || lower.contains("lite") {
        (HAIKU, "haiku")
    } else {
        (SONNET, "sonnet")
    };
    Model { label: if label.is_empty() { "Gemini".into() } else { label }, color, family, effort, thinking }
}

/// `toWindow(entry, label)`: o uso (em %) e o fim da janela a partir de uma cota do agy.
fn to_window(entry: Option<&Value>, label: &str, now_sec: f64) -> Option<Value> {
    js::truthy_field(entry)?;
    let rf = match get(entry, "remaining_fraction") {
        Some(Value::Number(n)) => n.as_f64()?,
        _ => return None,
    };
    let used = js::max(0.0, js::min(100.0, (1.0 - rf) * 100.0));
    let resets = match js::truthy_field(get(entry, "reset_time")) {
        Some(t) => Some(clock::date_parse(&string(t))).filter(|ms| ms.is_finite()).map(|ms| (ms / 1000.0).floor()),
        None => match get(entry, "reset_in_seconds") {
            Some(Value::Number(n)) => n.as_f64().filter(|s| s.is_finite()).map(|s| now_sec + js::round(s)),
            _ => None,
        },
    };
    let mut m = Map::new();
    m.insert("used_percentage".into(), num(used));
    m.insert("resets_at".into(), resets.map_or(Value::Null, num));
    m.insert("label".into(), Value::String(label.into()));
    Some(Value::Object(m))
}

/// `Object.values(q)[0]`.
fn first_value(q: Option<&Value>) -> Option<&Value> {
    match q? {
        Value::Object(m) => js::ordered(m).first().map(|(_, v)| *v),
        Value::Array(a) => a.first(),
        _ => None,
    }
}

/// `extractRateLimits(data)`: a sessão de 5 h, a semana e a cota semanal só do Argon.
fn rate_limits(d: Option<&Value>, now: f64) -> (Option<Value>, Option<Value>, Option<Value>) {
    let rl = get(d, "rate_limits");
    if truthy(rl) {
        let w = |k| js::truthy_field(get(rl, k)).cloned();
        return (w("five_hour"), w("seven_day"), None);
    }
    let q = get(d, "quota");
    if !truthy(q) || !matches!(q, Some(Value::Object(_) | Value::Array(_))) {
        return (None, None, None);
    }
    let now_sec = (now / 1000.0).floor();
    let m = get(d, "model");
    let model_str = format!("{} {}", js::truthy_field(get(m, "id")).map(string).unwrap_or_default(), js::truthy_field(get(m, "display_name")).map(string).unwrap_or_default()).to_ascii_lowercase();
    let fam = if model_str.contains("gemini") || model_str.contains("argon") || !truthy(js::index(q, "3p-5h")) { "gemini" } else { "3p" };
    let mut five = to_window(js::index(q, &format!("{fam}-5h")), "5h", now_sec);
    let mut seven = to_window(js::index(q, &format!("{fam}-weekly")), "7d", now_sec);
    let mut scoped = None;
    if fam == "gemini" && truthy(js::index(q, "gemini-argon-wtu-weekly")) {
        // a cota exclusiva do Argon aparece quando o modelo é o Argon ou quando já houve uso nela
        scoped = to_window(js::index(q, "gemini-argon-wtu-weekly"), "Argon", now_sec).filter(|w| model_str.contains("argon") || js::to_number(get(Some(w), "used_percentage")) > 0.0);
    }
    if five.is_none() && seven.is_none() {
        let id = js::truthy_field(get(m, "id"));
        let mine = js::truthy_field(id.and_then(|id| js::index(q, &string(id)))).or_else(|| first_value(q));
        if let Some(w) = to_window(mine, "", now_sec) {
            let r = get(Some(&w), "resets_at");
            let horizon = if truthy(r) { js::to_number(r) - now_sec } else { f64::INFINITY };
            if horizon <= 5.2 * 3600.0 {
                five = Some(w);
            } else {
                seven = Some(w);
            }
        }
    }
    (five, seven, scoped)
}

/// O agy acima desta linha: o da memória (`<conversa>.pid`, se ainda vive), senão subindo os pais (e guardando).
fn agy_pid(dir: &str, id: &str) -> Option<f64> {
    let memo = join(&[dir, &format!("{id}.pid")]);
    if let Ok(b) = std::fs::read(&memo) {
        let pid = js::str_to_number(&String::from_utf8_lossy(&b));
        // o process.kill(pid, 0) do Node lança com um pid que não é inteiro de 32 bits
        if pid > 0.0 && pid.fract() == 0.0 && pid <= 2_147_483_647.0 && proc::alive(pid as u32) {
            return Some(pid);
        }
    }
    let pid = proc::agy_ancestor();
    if let Some(p) = pid {
        let _ = std::fs::write(&memo, js::float(p));
    }
    pid
}

/// `saveAgyFeed(payload, computed)`: `<dados>/agy/feed/<conversa>.json`.
fn save_feed(data: &Value, computed: Value, now: f64) {
    let d = Some(data);
    let id = js::or(&[get(d, "conversation_id"), get(d, "session_id")]).map(string).unwrap_or_default();
    if !word_id(&id, 8, 80) {
        return;
    }
    let dir = join(&[&data_dir(), "agy", "feed"]);
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    let mut m = Map::new();
    m.insert("v".into(), Value::from(1));
    m.insert("receivedAt".into(), num(now));
    m.insert("ppid".into(), Value::from(proc::parent_pid()));
    m.insert("agyPid".into(), agy_pid(&dir, &id).map_or(Value::Null, num));
    m.insert("payload".into(), data.clone());
    m.insert("computed".into(), computed);
    let _ = write_atomic(&join(&[&dir, &format!("{id}.json")]), &js::stringify(&Value::Object(m)));
}

/// A linha, ou `Err` quando o script lança no meio.
fn render(data: &Value, now: f64) -> Result<String, ()> {
    let d = Some(data);
    // 1. a pasta e o git (sem repositório, o ramo que o agy mandou)
    let full_dir = first_dir(d)?;
    let dir = dir_name(&full_dir);
    let vcs = get(d, "vcs");
    let git = git_status(&full_dir).or_else(|| {
        let branch = js::truthy_field(get(vcs, "branch"))?;
        Some(Git { branch: branch.clone(), dirty: truthy(get(vcs, "dirty")), ahead: 0.0, behind: 0.0 })
    });
    // 2. o modelo e o esforço
    let model = parse_model(d);
    let effort = effort_style(model.effort.as_ref(), false);
    // 3. o contexto
    let cw = get(d, "context_window");
    let tokens = |k| present(get(cw, k)).map_or(Prim::Num(0.0), Prim::of);
    let used_tok = tokens("total_input_tokens").add(&tokens("total_output_tokens"));
    let ctx_size = present(get(cw, "context_window_size"));
    let used_pct = present_num(get(cw, "used_percentage")).or_else(|| truthy(ctx_size).then(|| (used_tok.num() / js::to_number(ctx_size)) * 100.0));
    let pct_str = used_pct.map_or_else(|| "\u{2014}%".to_owned(), |p| format!("{}%", js::float(js::round(p))));
    let limit_str = match js::truthy_field(ctx_size) {
        Some(v) => fmt_tok(&Prim::of(v)),
        None => "?".into(),
    };
    // 4. os limites
    let (five, seven, scoped) = rate_limits(d, now);
    let pct = |w: &Option<Value>| present(get(w.as_ref(), "used_percentage")).cloned();
    let (sess_pct, week_pct, scoped_pct) = (pct(&five), pct(&seven), pct(&scoped));
    let reset = |w: &Option<Value>| fmt_reset(get(w.as_ref(), "resets_at"), now);
    let (sess_reset, week_reset, scoped_reset) = (reset(&five), reset(&seven), reset(&scoped));
    // 5. a conta; 6. a hora
    let account = script_account();
    let (hh, mm) = clock::local_hm(now);
    save_feed(data, computed(account.clone(), &dir, git.as_ref(), Value::String(model.label.clone()), model.family, effort_feed(&effort)), now);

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
    // o modelo principal (Argon / Fable) ganha a coroa, a estrela e o gradiente, como o Fable no Claude Code
    let mut model_seg = if model.family == "fable" {
        let phase = (now / 2000.0) % 1.0;
        format!("{FABLE}{BOLD}\u{265B}{R} {BOLD}{}{R}{FABLE}{BOLD} \u{2726}{R}", gradient_text(&model.label, &FABLE_STOPS, phase))
    } else {
        format!("{}{BOLD}{}{R}", model.color, model.label)
    };
    if let Some(e) = &effort {
        model_seg.push_str(&effort_segment(e));
    }
    if model.thinking {
        model_seg.push_str(&format!(" {THINKING}\u{2234}{R}"));
    }
    if get(d, "fast_mode") == Some(&Value::Bool(true)) {
        model_seg.push_str(&format!(" {FAST}{BOLD}\u{21AF}{R}"));
    }
    head.push(model_seg);
    let mut parts = vec![head.join(TIGHT_SEP)];
    parts.push(format!("{TOK_LABEL}ctx {R}{TOK}{}{R}{TOK_LABEL}/{R}{TOK}{limit_str}{R} {}{BOLD}{pct_str}{R}", fmt_tok(&used_tok), ctx_color(used_pct)));
    // ⏱ 5h e uma barra da semana, que alterna a cada 25 s entre ◆ 7d e ♛ Argon para não alargar a linha
    if sess_pct.is_some() || week_pct.is_some() || scoped_pct.is_some() {
        let mut blocks = Vec::new();
        if sess_pct.is_some() {
            blocks.push(window_block(SESS_LABEL, "\u{23F1} 5h", sess_pct.as_ref(), &SESS, &sess_reset));
        }
        let show_scoped = scoped_pct.is_some() && (week_pct.is_none() || (now / 25_000.0).floor() % 2.0 == 1.0);
        if show_scoped {
            let name = format!("\u{265B} {}", js::template(get(scoped.as_ref(), "label")));
            blocks.push(window_block(ARGON_LABEL, &name, scoped_pct.as_ref(), &SCOPED, &scoped_reset));
        } else if week_pct.is_some() {
            blocks.push(window_block(WEEK_LABEL, "\u{25C6} 7d", week_pct.as_ref(), &WEEK, &week_reset));
        }
        parts.push(blocks.join(RATE_DIV));
    }
    parts.push(format!("{DIM}{TIME}{hh:02}:{mm:02}{R}"));
    Ok(format!("{}\n", parts.join(SEP)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_model_as_agy_sends_it() {
        let m = parse_model(Some(&json!({"model": {"id": "gemini-4-argon", "display_name": "Gemini 4 Argon (Medium)"}})));
        assert_eq!((m.label.as_str(), m.family, m.effort, m.thinking), ("Gemini 4 Argon", "fable", Some(json!("medium")), false));
        let m = parse_model(Some(&json!({"model": {"display_name": "Gemini 3.8 Flash (Thinking)"}})));
        assert_eq!((m.label.as_str(), m.family, m.effort, m.thinking), ("Gemini 3.8 Flash", "haiku", None, true));
        let m = parse_model(Some(&json!({"model": {"display_name": "A\n(high)"}, "effort": {"level": "max"}})));
        assert_eq!((m.label.as_str(), m.effort), ("A", Some(json!("max"))));
        // o nome é aparado antes: a quebra do começo some e a marca casa
        let m = parse_model(Some(&json!({"model": {"display_name": "\nA (high)"}})));
        assert_eq!(m.label, "A");
        assert!(effort_suffix("\nA (high)").is_none());
        let m = parse_model(Some(&json!({"model": "texto"})));
        assert_eq!((m.label.as_str(), m.family), ("Gemini", "sonnet"));
        assert_eq!(parse_model(Some(&json!({"model": {"display_name": " (high) "}}))).label, "Gemini");
    }

    #[test]
    fn the_quota_windows() {
        let now = 1_790_984_686_000.0;
        let q = json!({"model": {"id": "gemini-3.8-flash"}, "quota": {"gemini-3.8-flash": {"remaining_fraction": 0.73, "reset_in_seconds": 10800}, "gemini-3.8-pro": {"remaining_fraction": 0.1}}});
        let (five, seven, scoped) = rate_limits(Some(&q), now);
        assert!(seven.is_none() && scoped.is_none());
        let five = five.unwrap();
        assert_eq!(five["resets_at"], json!(1_790_995_486));
        assert!((five["used_percentage"].as_f64().unwrap() - 27.0).abs() < 1e-9);
        let q = json!({"model": {"id": "x"}, "quota": {"x": {"remaining_fraction": 0.5, "reset_time": "2026-10-09T23:44:46Z"}}});
        let (five, seven, _) = rate_limits(Some(&q), now);
        assert!(five.is_none());
        assert_eq!(seven.unwrap()["resets_at"], json!(1_791_589_486));
        let q = json!({"model": {"id": "Claude Sonnet 4.6 (Thinking)"}, "quota": {"3p-5h": {"remaining_fraction": 0.4, "reset_in_seconds": 3600}, "gemini-5h": {"remaining_fraction": 1}}});
        let (five, ..) = rate_limits(Some(&q), now);
        assert!((five.unwrap()["used_percentage"].as_f64().unwrap() - 60.0).abs() < 1e-9);
        let q = json!({"model": {"id": "gemini-4-argon"}, "quota": {"gemini-5h": {"remaining_fraction": 0.9}, "gemini-argon-wtu-weekly": {"remaining_fraction": 1}}});
        let (_, _, scoped) = rate_limits(Some(&q), now);
        assert_eq!(scoped.unwrap()["label"], "Argon");
        assert!(effort_suffix("Gemini (Turbo)").is_none());
    }
}
