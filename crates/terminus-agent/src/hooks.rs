//! Os ganchos do Claude Code, sem Node:
//! - `hook role start|prompt`: o src/main/hooks/terminus-role.cjs do Electron
//!   (o papel da sessão no grupo, que o Terminus grava em `<dados>/papeis/`);
//! - `hook stop`: o src/main/hooks/terminus-stop.cjs (o fim de cada resposta
//!   no padrão do Terminus, e o membro que pergunta ao dono), com o `stop.log`.
//!
//! As regras e os textos são os dos scripts; a paridade byte a byte com eles
//! é conferida na CI (parity/run.mjs).

use crate::js::{self, get, present, string, template, truthy};
use serde_json::{Value, json};
use std::fs::{File, OpenOptions};
use std::io::{ErrorKind, Read, Seek, SeekFrom, Write};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

fn env_var(name: &str) -> Option<String> {
    std::env::var_os(name).map(|v| v.to_string_lossy().into_owned())
}

fn env_nonempty(name: &str) -> Option<String> {
    env_var(name).filter(|v| !v.is_empty())
}

/// O `path.join` do Node: no Mac e no Linux ele também normaliza (`..`, `//`);
/// no Windows a normalização é a do próprio sistema, igual.
fn node_join(parts: &[&str]) -> PathBuf {
    #[cfg(unix)]
    {
        PathBuf::from(crate::relay::posix_join(parts))
    }
    #[cfg(not(unix))]
    {
        parts.iter().fold(PathBuf::new(), |p, s| p.join(s))
    }
}

/// O `os.homedir()` do Node: o USERPROFILE (no Windows) ou o HOME, se existem; senão, o do sistema.
#[allow(deprecated)]
fn home() -> String {
    let var = if cfg!(windows) { "USERPROFILE" } else { "HOME" };
    env_var(var).unwrap_or_else(|| std::env::home_dir().map(|h| h.to_string_lossy().into_owned()).unwrap_or_default())
}

/// A pasta de dados do Terminus: o `dataDir()` dos dois scripts.
pub fn data_dir() -> String {
    if let Some(one) = env_nonempty("TERMINUS_DATA_DIR").or_else(|| env_nonempty("ZNOTCH_DATA_DIR")) {
        return one;
    }
    let base = if cfg!(windows) {
        env_nonempty("LOCALAPPDATA").unwrap_or_else(|| node_join(&[&home(), "AppData", "Local"]).to_string_lossy().into_owned())
    } else if cfg!(target_os = "macos") {
        node_join(&[&home(), "Library", "Application Support"]).to_string_lossy().into_owned()
    } else {
        env_nonempty("XDG_STATE_HOME").unwrap_or_else(|| node_join(&[&home(), ".local", "state"]).to_string_lossy().into_owned())
    };
    node_join(&[&base, if cfg!(target_os = "linux") { "terminus" } else { "Terminus" }]).to_string_lossy().into_owned()
}

/// `claude -p` e o SDK (`CLAUDE_CODE_ENTRYPOINT=sdk-*`): quem lê é um programa.
fn sdk() -> bool {
    env_var("CLAUDE_CODE_ENTRYPOINT").is_some_and(|e| e.get(..3).is_some_and(|p| p.eq_ignore_ascii_case("sdk")))
}

/// O arquivo do papel de uma sessão (o nome só com letras, números, `_` e hífen).
pub fn role_file(session: Option<&Value>, dir: &str) -> Option<PathBuf> {
    let raw = match session {
        Some(v) if truthy(Some(v)) => string(v),
        _ => String::new(),
    };
    let id: String = raw.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').collect();
    (!id.is_empty()).then(|| node_join(&[dir, "papeis", &format!("{id}.json")]))
}

/// O papel gravado pelo Terminus (um objeto com `v: 1`), ou nada.
pub fn read_role(session: Option<&Value>, dir: &str) -> Option<Value> {
    let bytes = std::fs::read(role_file(session, dir)?).ok()?;
    let r = js::parse(&String::from_utf8_lossy(&bytes))?;
    let v1 = get(Some(&r), "v").is_some_and(|v| v.is_number() && v.as_f64() == Some(1.0));
    (r.is_object() && v1).then_some(r)
}

/// `hook role`: no começo (`start`) o texto inteiro do papel, a cada mensagem
/// (`prompt`) a linha; fora de grupo, ou em qualquer falha, nada.
pub fn role(prompt_mode: bool, input: &str, dir: &str) -> Option<String> {
    if sdk() {
        return None;
    }
    let h = js::parse(if input.is_empty() { "{}" } else { input })?;
    if h.is_null() {
        return None;
    }
    let r = read_role(get(Some(&h), "session_id"), dir)?;
    let text = get(Some(&r), if prompt_mode { "line" } else { "card" });
    truthy(text).then(|| format!("{}\n", template(text)))
}

// ---- o fim da resposta ----

const NOT_MARK: &str = "a última linha não é a marca do fim do Terminus";
const NO_BLOCK: &str = "a marca diz que a resposta pede algo, mas falta o bloco **Perguntas para você:**";
const NO_ITEMS: &str = "o bloco **Perguntas para você:** está sem os itens numerados";
const NOT_QUESTIONS: &str = "os itens do bloco **Perguntas para você:** não são perguntas (terminam em ?)";
const HAS_BLOCK: &str = "há o bloco **Perguntas para você:**, mas a marca diz que não se pede nada (use [ ](terminus:responder))";
const ENDS_QUESTION: &str = "a resposta termina com uma pergunta, mas fora do bloco **Perguntas para você:** e com a marca de pronto";

const FIX: &str = "Escreva agora só o fim da resposta, sem repetir o resto e sem comentar este aviso:\n\
- se você pede algo ao usuário: o bloco **Perguntas para você:** com um item numerado por pergunta (a pergunta primeiro, terminando em ?; a que tem opções diz logo depois do ? \"(escolha uma)\" ou \"(pode marcar várias)\", e as opções vêm como subitens \"- a)\", \"- b)\"), e na última linha [ ](terminus:responder);\n\
- se não pede nada: só a última linha [ ](terminus:pronto).";

fn kind(s: &str) -> Option<(&'static str, &str)> {
    if let Some(r) = s.strip_prefix("responder") { Some(("responder", r)) } else { s.strip_prefix("pronto").map(|r| ("pronto", r)) }
}

const BLANKS: [char; 2] = [' ', '\t'];

/// Uma das três marcas começa aqui e vai até o fim (só espaço e tab depois)?
fn mark_at(s: &str) -> Option<&'static str> {
    let (k, rest) = if let Some(r) = s.strip_prefix("[ ](terminus:") {
        let (k, r) = kind(r)?;
        (k, r.strip_prefix(')')?)
    } else if let Some(r) = s.strip_prefix("[//]:") {
        let r = r.trim_start_matches(BLANKS).strip_prefix('#')?.trim_start_matches(BLANKS).strip_prefix("(terminus:")?;
        let (k, r) = kind(r)?;
        (k, r.strip_prefix(')')?)
    } else if let Some(r) = s.strip_prefix("<!--") {
        let r = r.trim_start_matches(BLANKS).strip_prefix("terminus:")?;
        let (k, r) = kind(r)?;
        (k, r.trim_start_matches(BLANKS).strip_prefix("-->")?)
    } else {
        return None;
    };
    rest.trim_start_matches(BLANKS).is_empty().then_some(k)
}

/// O `MARK.exec(s)`: onde a marca começa (a primeira posição que casa) e o tipo dela.
fn mark(s: &str) -> Option<(usize, &'static str)> {
    s.char_indices().find_map(|(i, _)| mark_at(&s[i..]).map(|k| (i, k)))
}

/// `/\*\*Perguntas para voc[êe]:?\*\*:?/i`
fn heading(l: &str) -> bool {
    const WORDS: &str = "**perguntas para voc";
    l.char_indices().any(|(i, _)| {
        let mut it = l[i..].chars();
        for w in WORDS.chars() {
            if !it.next().is_some_and(|c| c.eq_ignore_ascii_case(&w)) {
                return false;
            }
        }
        if !it.next().is_some_and(|e| matches!(e, 'e' | 'E' | 'ê' | 'Ê')) {
            return false;
        }
        let rest = it.as_str();
        rest.starts_with("**") || rest.starts_with(":**")
    })
}

/// `/^\s*\d+[.)]\s+\S/`
fn numbered(l: &str) -> bool {
    let s = js::trim_start(l);
    let digits = s.bytes().take_while(u8::is_ascii_digit).count();
    if digits == 0 {
        return false;
    }
    let Some(rest) = s[digits..].strip_prefix(['.', ')']) else { return false };
    let after = js::trim_start(rest);
    after.len() < rest.len() && !after.is_empty()
}

/// `/\?\s*\**\s*$/`
fn ends_question(l: &str) -> bool {
    js::trim_end(js::trim_end(l).trim_end_matches('*')).ends_with('?')
}

/// `/^No response requested\.?$/i`
fn no_response(t: &str) -> bool {
    const BASE: &str = "no response requested";
    t.get(..BASE.len()).is_some_and(|p| p.eq_ignore_ascii_case(BASE)) && matches!(&t[BASE.len()..], "" | ".")
}

/// Fora de bloco de código: as linhas que contam (`split(/\r?\n/)`).
fn prose_lines(text: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut fence = false;
    for l in text.split('\n') {
        let l = l.strip_suffix('\r').unwrap_or(l);
        let t = js::trim_start(l);
        if t.starts_with("```") || t.starts_with("~~~") {
            fence = !fence;
            continue;
        }
        if !fence {
            out.push(l);
        }
    }
    out
}

/// O fim da resposta segue o padrão do Terminus? Nada quando sim; senão, o problema.
pub fn check_ending(text: &str) -> Option<&'static str> {
    let t = js::trim(text);
    if t.is_empty() || no_response(t) {
        return None;
    }
    let mut lines: Vec<&str> = prose_lines(t).into_iter().map(js::trim_end).collect();
    while lines.last().is_some_and(|l| js::trim(l).is_empty()) {
        lines.pop();
    }
    let last = js::trim(lines.last().copied().unwrap_or(""));
    let Some((0, k)) = mark(last) else { return Some(NOT_MARK) };
    let body = &lines[..lines.len().saturating_sub(1)];
    if k == "responder" {
        let Some(at) = body.iter().position(|l| heading(l)) else { return Some(NO_BLOCK) };
        let items: Vec<&&str> = body[at + 1..].iter().filter(|l| numbered(l)).collect();
        if items.is_empty() {
            return Some(NO_ITEMS);
        }
        if !items.iter().any(|l| l.contains('?')) {
            return Some(NOT_QUESTIONS);
        }
        return None;
    }
    // "pronto": a resposta não pode terminar com uma pergunta ao usuário fora do bloco
    if body.iter().any(|l| heading(l)) {
        return Some(HAS_BLOCK);
    }
    let tail = body.iter().rev().find(|l| !js::trim(l).is_empty()).copied().unwrap_or("");
    if ends_question(tail) && !js::trim_start(tail).starts_with(['>', '|']) {
        return Some(ENDS_QUESTION);
    }
    None
}

/// O tipo da marca na última linha: "responder", "pronto" ou nada.
pub fn ending_kind(text: &str) -> Option<&'static str> {
    let lines: Vec<&str> = prose_lines(js::trim(text)).into_iter().map(js::trim).filter(|l| !l.is_empty()).collect();
    mark(lines.last().copied().unwrap_or("")).map(|(_, k)| k)
}

fn is_tool_result(content: Option<&Value>) -> bool {
    content.and_then(Value::as_array).is_some_and(|a| a.iter().any(|b| get(Some(b), "type").and_then(Value::as_str) == Some("tool_result")))
}

fn type_is(o: Option<&Value>, t: &str) -> bool {
    get(o, "type").and_then(Value::as_str) == Some(t)
}

/// O texto da última resposta do Claude (só a mensagem final, sem as
/// ferramentas). Nada quando o script lançaria (um `text` que não é texto).
pub fn last_turn_text(entries: &[Value]) -> Option<String> {
    let mut id: Option<Value> = None;
    let mut texts: Vec<String> = Vec::new();
    for o in entries.iter().rev().map(Some) {
        if !truthy(o) || truthy(get(o, "isSidechain")) {
            continue;
        }
        if type_is(o, "user") {
            // um pedido de verdade (não o resultado de uma ferramenta) fecha a busca
            if !is_tool_result(get(get(o, "message"), "content")) {
                break;
            }
            continue;
        }
        if !type_is(o, "assistant") || truthy(get(o, "isApiErrorMessage")) {
            continue;
        }
        let msg_id = present(get(get(o, "message"), "id")).cloned().unwrap_or(Value::Null);
        if id.as_ref().is_some_and(|prev| !js::strict_eq(&msg_id, prev)) && !texts.is_empty() {
            break;
        }
        id = Some(msg_id);
        let mut mine = Vec::new();
        for b in get(get(o, "message"), "content").and_then(Value::as_array).into_iter().flatten() {
            if !type_is(Some(b), "text") {
                continue;
            }
            match present(get(Some(b), "text")) {
                None => {}
                Some(Value::String(s)) => {
                    if !js::trim(s).is_empty() {
                        mine.push(s.clone());
                    }
                }
                // `b.text?.trim()` de um número, objeto…: o script lança
                Some(_) => return None,
            }
        }
        mine.append(&mut texts);
        texts = mine;
    }
    Some(texts.join("\n\n"))
}

/// O último pedido de verdade na conversa (não o resultado de uma ferramenta): o texto dele.
pub fn last_prompt(entries: &[Value]) -> String {
    for o in entries.iter().rev().map(Some) {
        if !truthy(o) || truthy(get(o, "isSidechain")) || !type_is(o, "user") {
            continue;
        }
        let c = get(get(o, "message"), "content");
        if is_tool_result(c) {
            continue;
        }
        return match c {
            Some(Value::String(s)) => s.clone(),
            Some(Value::Array(a)) => a
                .iter()
                .filter(|b| type_is(Some(*b), "text"))
                .map(|b| present(get(Some(b), "text")).map(string).unwrap_or_default())
                .collect::<Vec<_>>()
                .join("\n"),
            _ => String::new(),
        };
    }
    String::new()
}

/// O que chega de outra sessão, do comando geral, do Maestro ou dos avisos do Terminus — não do dono.
fn from_peer(prompt: &str) -> bool {
    let s = js::trim_start(prompt);
    s.starts_with("<cross-session-message") || s.strip_prefix("[Terminus").and_then(|r| r.chars().next()).is_some_and(|c| js::is_space(c) || c == '·' || c == ']')
}

/// O membro de um grupo com o líder aberto não pergunta ao dono: a pergunta vai ao líder.
pub fn member_problem(text: &str, role: &Value, prompt: &str) -> Option<String> {
    let r = Some(role);
    if get(r, "role").and_then(Value::as_str) != Some("member") || !truthy(get(r, "leader")) || !truthy(get(r, "leaderOnline")) {
        return None;
    }
    if ending_kind(text) != Some("responder") || !from_peer(prompt) {
        return None;
    }
    Some(format!(
        "[Terminus] Você é membro do grupo “{}”: quem pergunta ao dono é o líder, @{}. Mande essa pergunta (ou o pedido de decisão) ao líder pela terminus_send, com o contexto que ele precisa para decidir, e termine agora com uma última linha só com [ ](terminus:pronto) — sem repetir o resto e sem comentar este aviso.",
        template(get(r, "group")),
        template(get(r, "leader"))
    ))
}

/// O fim da conversa: as últimas 384 KB, uma entrada JSON por linha (a primeira, cortada, sai).
pub fn read_tail(file: &str) -> std::io::Result<Vec<Value>> {
    const BYTES: u64 = 384 * 1024;
    let mut f = File::open(file)?;
    let size = f.metadata()?.len();
    let len = size.min(BYTES);
    f.seek(SeekFrom::Start(size - len))?;
    let mut buf = vec![0u8; len as usize];
    let mut got = 0;
    while got < buf.len() {
        match f.read(&mut buf[got..]) {
            Ok(0) => break,
            Ok(n) => got += n,
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(e) => return Err(e),
        }
    }
    let text = String::from_utf8_lossy(&buf);
    let skip = usize::from(len < size);
    Ok(text.split('\n').skip(skip).filter_map(js::parse).filter(|v| truthy(Some(v))).collect())
}

/// `hook stop`: a linha do `stop.log` e o que sai no stdout, ou nada (no
/// padrão, na segunda vez seguida, no `claude -p`, e em qualquer falha).
pub fn stop(input: &str, dir: &str) -> Option<(String, String)> {
    let h = js::parse(if input.is_empty() { "{}" } else { input })?;
    // `h.stop_hook_active` de null lança
    if h.is_null() {
        return None;
    }
    let h = Some(&h);
    // a correção já foi pedida uma vez: deixa passar (nada de laço)
    if truthy(get(h, "stop_hook_active")) || sdk() {
        return None;
    }
    let mut cache: Option<Vec<Value>> = None;
    let tail = |cache: &mut Option<Vec<Value>>| -> Option<Vec<Value>> {
        if cache.is_none() {
            let p = get(h, "transcript_path");
            *cache = Some(if !truthy(p) {
                Vec::new()
            } else {
                // um caminho que não é texto: o fs lança
                read_tail(p.and_then(Value::as_str)?).ok()?
            });
        }
        cache.clone()
    };
    let text = match get(h, "last_assistant_message") {
        Some(Value::String(s)) if !js::trim(s).is_empty() => s.clone(),
        _ => last_turn_text(&tail(&mut cache)?)?,
    };
    let session = get(h, "session_id");
    let sid = js::slice16(&if truthy(session) { template(session) } else { "-".into() }, 8);
    let block = |reason: String| js::stringify(&json!({ "decision": "block", "reason": reason }));
    match check_ending(&text) {
        Some(problem) => Some((
            format!("{sid} {problem}"),
            block(format!("[Terminus] O fim da sua resposta saiu fora do padrão do Terminus ({problem}), e o notch não consegue mostrar ao usuário o que você pede. {FIX}")),
        )),
        None => {
            // no padrão: o membro que pergunta ao dono manda a pergunta ao líder
            let role = read_role(session, dir)?;
            if get(Some(&role), "role").and_then(Value::as_str) != Some("member") {
                return None;
            }
            let prompt = last_prompt(&tail(&mut cache)?);
            let m = member_problem(&text, &role, &prompt)?;
            Some((format!("{sid} membro perguntou ao dono (grupo {})", template(get(Some(&role), "group"))), block(m)))
        }
    }
}

/// O `toISOString()` de agora.
fn iso_now() -> String {
    let ms = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64);
    let (days, rem) = (ms.div_euclid(86_400_000), ms.rem_euclid(86_400_000));
    // de dias desde 1970 para a data (o algoritmo de Howard Hinnant)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{:03}Z", rem / 3_600_000, rem / 60_000 % 60, rem / 1000 % 60, rem % 1000)
}

/// Uma linha no registro das correções (para saber quanto o gancho cobra); 200 KB e ele recomeça.
pub fn note(dir: &str, line: &str) {
    let f = node_join(&[dir, "hooks", "stop.log"]);
    if f.parent().is_some_and(|p| std::fs::create_dir_all(p).is_err()) {
        return;
    }
    if std::fs::metadata(&f).is_ok_and(|m| m.len() > 200 * 1024) {
        let _ = std::fs::write(&f, "");
    }
    let _ = OpenOptions::new().append(true).create(true).open(&f).and_then(|mut o| o.write_all(format!("{} {line}\n", iso_now()).as_bytes()));
}

fn read_stdin() -> String {
    let mut bytes = Vec::new();
    let _ = std::io::stdin().lock().read_to_end(&mut bytes);
    String::from_utf8_lossy(&bytes).into_owned()
}

fn print(text: &str) {
    let mut out = std::io::stdout().lock();
    let _ = out.write_all(text.as_bytes()).and_then(|()| out.flush());
}

pub fn role_cli(prompt_mode: bool) -> i32 {
    let input = read_stdin();
    if let Some(text) = role(prompt_mode, &input, &data_dir()) {
        print(&text);
    }
    0
}

pub fn stop_cli() -> i32 {
    let input = read_stdin();
    let dir = data_dir();
    if let Some((line, out)) = stop(&input, &dir) {
        note(&dir, &line);
        print(&out);
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn in_the_pattern() {
        assert_eq!(check_ending("Feito.\n\n[ ](terminus:pronto)"), None);
        assert_eq!(check_ending("Pronto.\n\n**Perguntas para você:**\n1. Posso publicar? (escolha uma)\n   - a) Sim\n   - b) Não\n\n[ ](terminus:responder)"), None);
        assert_eq!(check_ending("ok\n\n[//]: # (terminus:pronto)"), None);
        assert_eq!(check_ending("ok\n\n<!--\tterminus:responder -->  \n**PERGUNTAS PARA VOCÊ**"), Some(NOT_MARK));
        assert_eq!(check_ending("**PERGUNTAS PARA VOCÊ:**\n2) Sim?\n<!--\tterminus:responder -->"), None);
        assert_eq!(check_ending(""), None);
        assert_eq!(check_ending("  no RESPONSE requested. "), None);
        assert_eq!(check_ending("Citação:\n> quer mesmo?\n\n[ ](terminus:pronto)"), None);
    }

    #[test]
    fn out_of_the_pattern() {
        assert_eq!(check_ending("Terminei e publiquei."), Some(NOT_MARK));
        assert_eq!(check_ending("Terminei. [ ](terminus:pronto) e mais texto"), Some(NOT_MARK));
        assert_eq!(check_ending("Quer que eu publique?\n\n[ ](terminus:responder)"), Some(NO_BLOCK));
        assert_eq!(check_ending("**Perguntas para você:**\nveja abaixo\n\n[ ](terminus:responder)"), Some(NO_ITEMS));
        assert_eq!(check_ending("**Perguntas para você:**\n1. Publicar agora.\n\n[ ](terminus:responder)"), Some(NOT_QUESTIONS));
        assert_eq!(check_ending("Fiz a mudança. Quer que eu publique?\n\n[ ](terminus:pronto)"), Some(ENDS_QUESTION));
        assert_eq!(check_ending("Fiz. **Publico?** \n\n[ ](terminus:pronto)"), Some(ENDS_QUESTION));
        assert_eq!(check_ending("**Perguntas para você:**\n1. Posso?\n\n[ ](terminus:pronto)"), Some(HAS_BLOCK));
        assert_eq!(check_ending("Exemplo:\n```\n[ ](terminus:pronto)\n```"), Some(NOT_MARK));
        assert_eq!(check_ending("x\n\n[ ](terminus:pronto)x"), Some(NOT_MARK));
    }

    fn entries(text: &str) -> Vec<Value> {
        text.lines().filter_map(js::parse).collect()
    }

    #[test]
    fn the_last_turn_and_the_last_prompt() {
        let e = entries(
            r#"{"type":"user","message":{"content":"publique"}}
{"type":"assistant","message":{"id":"m1","content":[{"type":"text","text":"Vou publicar."},{"type":"tool_use","name":"Bash"}]}}
{"type":"user","message":{"content":[{"type":"tool_result","content":"ok"}]}}
{"type":"assistant","message":{"id":"m2","content":[{"type":"text","text":"Publicado."}]}}
{"type":"assistant","message":{"id":"m2","content":[{"type":"text","text":"[ ](terminus:pronto)"}]}}
{"type":"assistant","isSidechain":true,"message":{"id":"m3","content":[{"type":"text","text":"de um subagente"}]}}"#,
        );
        assert_eq!(last_turn_text(&e).unwrap(), "Publicado.\n\n[ ](terminus:pronto)");
        assert_eq!(last_prompt(&e), "publique");
        let bad = entries(r#"{"type":"assistant","message":{"id":"x","content":[{"type":"text","text":5}]}}"#);
        assert_eq!(last_turn_text(&bad), None);
        let blocks = entries(r#"{"type":"user","message":{"content":[{"type":"text","text":"a"},{"type":"image"},{"type":"text"},{"type":"text","text":2}]}}"#);
        assert_eq!(last_prompt(&blocks), "a\n\n2");
    }

    #[test]
    fn the_member_asks_the_leader() {
        let role = json!({ "role": "member", "group": "Orion", "leader": "orion-lider", "leaderOnline": true });
        let ask = "Fiz a parte do front.\n\n**Perguntas para você:**\n1. Posso fazer o commit? (escolha uma)\n   - a) Sim\n\n[ ](terminus:responder)";
        assert_eq!(ending_kind(ask), Some("responder"));
        assert_eq!(ending_kind("ok\n\n[ ](terminus:pronto)"), Some("pronto"));
        let peer = "[Terminus · mensagem de @orion-lider (Claude Code), grupo “Orion”] faça o front";
        assert!(member_problem(ask, &role, peer).unwrap().contains("quem pergunta ao dono é o líder, @orion-lider"));
        assert_eq!(member_problem(ask, &role, "qual o status do front?"), None);
        assert_eq!(member_problem("feito\n\n[ ](terminus:pronto)", &role, peer), None);
        let mut off = role.clone();
        off["leaderOnline"] = json!(false);
        assert_eq!(member_problem(ask, &off, peer), None);
        assert!(from_peer("  <cross-session-message from=x>") && from_peer("[Terminus]") && !from_peer("[Terminusx"));
    }

    #[test]
    fn the_hooks_from_stdin_with_a_data_folder() {
        let dir = std::env::temp_dir().join(format!("terminus-agent-hooks-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let d = dir.to_string_lossy().into_owned();
        std::fs::create_dir_all(dir.join("papeis")).unwrap();
        std::fs::write(
            dir.join("papeis").join("sess-1.json"),
            r#"{"v":1,"role":"member","group":"Orion","leader":"orion-lider","leaderOnline":true,"card":"[Terminus · o seu papel] Você é MEMBRO","line":"[Terminus] Você é membro"}"#,
        )
        .unwrap();
        let t = dir.join("t.jsonl");
        let ask = "**Perguntas para você:**\n1. Posso? (escolha uma)\n   - a) Sim\n\n[ ](terminus:responder)";
        let peer = "[Terminus · mensagem de @orion-lider (Claude Code), grupo “Orion”] faça o front";
        std::fs::write(&t, format!("{}\n{}\n", json!({"type":"user","message":{"content":peer}}), json!({"type":"assistant","message":{"id":"a","content":[{"type":"text","text":ask}]}}))).unwrap();
        let input = |sid: &str| json!({ "session_id": sid, "transcript_path": t.to_string_lossy() }).to_string();
        if !sdk() {
            let (line, out) = stop(&input("sess-1"), &d).unwrap();
            assert_eq!(line, "sess-1 membro perguntou ao dono (grupo Orion)");
            let out: Value = serde_json::from_str(&out).unwrap();
            assert_eq!(out["decision"], "block");
            assert!(out["reason"].as_str().unwrap().contains("membro do grupo “Orion”"));
            assert_eq!(stop(&input("sess-2"), &d), None);
            assert_eq!(role(false, r#"{"session_id":"sess-1"}"#, &d).as_deref(), Some("[Terminus · o seu papel] Você é MEMBRO\n"));
            assert_eq!(role(true, r#"{"session_id":"sess-1"}"#, &d).as_deref(), Some("[Terminus] Você é membro\n"));
            assert_eq!(role(false, r#"{"session_id":"../../etc"}"#, &d), None);
            // sem o arquivo da conversa: o script lança e nada sai
            assert_eq!(stop(r#"{"session_id":"sess-1","transcript_path":"/nao/existe.jsonl"}"#, &d), None);
            let (line, out) = stop(r#"{"session_id":"abcdefghijk","last_assistant_message":"Terminei."}"#, &d).unwrap();
            assert_eq!(line, format!("abcdefgh {NOT_MARK}"));
            assert!(out.starts_with(r#"{"decision":"block","reason":"[Terminus] O fim da sua resposta saiu fora do padrão"#), "{out}");
            note(&d, &line);
            let log = std::fs::read_to_string(dir.join("hooks").join("stop.log")).unwrap();
            assert!(log.ends_with(&format!("Z {line}\n")) && log.len() == 26 + line.len(), "{log}");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn iso_time_has_javascripts_shape() {
        let t = iso_now();
        assert_eq!(t.len(), 24, "{t}");
        assert!(t.ends_with('Z') && &t[4..5] == "-" && &t[10..11] == "T" && &t[19..20] == ".", "{t}");
    }
}
