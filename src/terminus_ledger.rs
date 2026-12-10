//! Terminus (S8): o livro-razão — o custo de cada sessão em fatias de 5
//! minutos, lendo os transcripts do Claude Code (~/.claude/projects/**/*.jsonl,
//! cerca de 1,4 GB nos últimos 8 dias). É o `ledger-worker.mjs` do Terminus em
//! Electron (src/main/ledger.mjs: o `listTranscripts`, a classe `Ledger` com
//! `readFile`, `prune` e `toJSON`, e o `costOf`/`parseLine` que ela usa), com as
//! mesmas regras e o mesmo arquivo: o `ledger.json`, `{ v: 1, files, buckets }`.
//! Em QuickJS a primeira leitura não cabe (o app dá 500 ms a cada continuação
//! de tarefa); aqui ela leva segundos, numa thread. As contas (o preço, o custo,
//! a linha) são as do lib/ledger.js do mod, cópia das do Electron:
//! terminus-tests/fixtures/ledger.json prende os dois ao mesmo resultado (o
//! esperado lá é o que a classe `Ledger` do Electron dá), e um teste do Node
//! confere a tabela de preços daqui com a de lá.
//!
//! - `ledgerPass(root, cacheFile, o?)`: uma passada, a do worker: na primeira
//!   vez carrega o `cacheFile` (e o guarda na memória); lê o que cresceu em cada
//!   transcript dos últimos 8 dias; poda; e, se mudou, grava o `cacheFile` (um
//!   temporário trocado no lugar, só se ele ainda é o que se leu ou gravou).
//!   Outro programa gravou o `cacheFile` (o Electron voltou): não grava, esquece
//!   a memória e responde `foreign`.
//! - `ledgerForget()`: esquece a memória (o serviço deixou de ser o dono).
//!
//! Só na pasta pessoal, como o resto do módulo `terminus`.

use herdr_shell::{HostModule, HostValue};
use serde::Deserialize;
use serde::de::{Deserializer, MapAccess, Visitor};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, TryLockError};

/// A fatia de tempo (o `BUCKET_MS` de src/shared/share.mjs do Electron): 5 minutos.
pub const BUCKET_MS: f64 = 5.0 * 60.0 * 1000.0;
/// O que se guarda: 8 dias (o `KEEP_MS` do ledger.mjs).
pub const KEEP_MS: f64 = 8.0 * 24.0 * 3600.0 * 1000.0;
/// Os ids de resposta guardados por arquivo: os últimos (a repetição vem sempre em sequência).
const RECENT_KEEP: usize = 200;

/// $ por milhão de tokens: a entrada, a saída e a leitura de cache.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Price {
    pub input: f64,
    pub output: f64,
    pub read: f64,
}

// A tabela `PRICES` do ledger.mjs, na mesma ordem (a primeira que casa vale). Uma linha por modelo, neste
// formato: terminus-tests/ledger-fixture.test.mjs a lê e confere com o `priceFor` de lib/ledger.js.
pub const PRICES: &[(&[&str], Price)] = &[
    (&["fable", "mythos"], Price { input: 10.0, output: 50.0, read: 0.25 }),
    (&["opus-5-5"], Price { input: 4.0, output: 20.0, read: 0.2 }),
    (&["opus"], Price { input: 5.0, output: 25.0, read: 0.5 }),
    (&["sonnet-5"], Price { input: 2.0, output: 10.0, read: 0.2 }),
    (&["sonnet"], Price { input: 3.0, output: 15.0, read: 0.3 }),
    (&["haiku"], Price { input: 1.0, output: 5.0, read: 0.1 }),
];
pub const DEFAULT_PRICE: Price = Price { input: 4.0, output: 20.0, read: 0.2 };

// ── o que o JavaScript faria com um valor ──

/// A verdade do JavaScript (`if (v)`).
fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()),
        Value::String(s) => !s.is_empty(),
        Value::Array(_) | Value::Object(_) => true,
    }
}

/// O `n(v)` do costOf: um número finito, senão 0.
fn num(v: Option<&Value>) -> f64 {
    v.and_then(Value::as_f64).filter(|x| x.is_finite()).unwrap_or(0.0)
}

/// Um número como o `String(n)` do JavaScript o escreve (inteiros sem ponto; o resto, o mais curto que volta igual).
fn number_text(x: f64) -> String {
    if x.is_nan() {
        "NaN".to_owned()
    } else if x.is_infinite() {
        if x > 0.0 { "Infinity".to_owned() } else { "-Infinity".to_owned() }
    } else if x == 0.0 {
        "0".to_owned()
    } else if x == x.trunc() && x.abs() < 1e21 {
        format!("{x:.0}")
    } else {
        format!("{x}")
    }
}

/// Um número no JSON (o `JSON.stringify`): o que não é finito vira `null`.
fn json_number(x: f64) -> String {
    if x.is_finite() { number_text(x) } else { "null".to_owned() }
}

/// O `String(v)` do JavaScript, para as chaves (o id da resposta, o da sessão).
fn js_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.as_f64().map_or_else(|| n.to_string(), number_text),
        Value::Bool(b) => b.to_string(),
        Value::Null => "null".to_owned(),
        Value::Array(a) => a.iter().map(|x| if x.is_null() { String::new() } else { js_string(x) }).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".to_owned(),
    }
}

// ── as contas: priceFor, costOf, parseLine (as do ledger.mjs) ──

/// O preço do modelo: o primeiro da tabela cujo nome aparece no do modelo (em minúsculas).
pub fn price_for(model: Option<&Value>) -> Price {
    let m = match model {
        Some(v) if truthy(v) => js_string(v).to_lowercase(),
        _ => String::new(),
    };
    PRICES.iter().find(|(names, _)| names.iter().any(|n| m.contains(*n))).map_or(DEFAULT_PRICE, |(_, p)| *p)
}

/// O custo em dólares de uma resposta (o `message.usage`), na mesma ordem de contas do costOf.
pub fn cost_of(model: Option<&Value>, u: &Value) -> f64 {
    if !truthy(u) {
        return 0.0;
    }
    let p = price_for(model);
    let n = |k: &str| num(u.get(k));
    let cc = u.get("cache_creation").filter(|c| truthy(c));
    let write1h = cc.map_or(0.0, |c| num(c.get("ephemeral_1h_input_tokens")));
    let write5m = match cc {
        Some(c) => num(c.get("ephemeral_5m_input_tokens")),
        None => n("cache_creation_input_tokens"),
    };
    // sem o detalhe por TTL, toda escrita conta como a de 5 min
    let write_rest = if cc.is_some() { f64::max(0.0, n("cache_creation_input_tokens") - write1h - write5m) } else { 0.0 };
    (n("input_tokens") * p.input + n("output_tokens") * p.output + write1h * p.input * 2.0 + (write5m + write_rest) * p.input * 1.25 + n("cache_read_input_tokens") * p.read) / 1e6
}

/// Os dias desde 1970-01-01 de uma data do calendário (o algoritmo de Howard Hinnant).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn days_in_month(y: i64, m: i64) -> i64 {
    match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 => 29,
        _ => 28,
    }
}

/// O `Date.parse` de uma hora ISO 8601 (a que o Claude Code grava: `2026-12-10T13:00:00.123Z`), em ms desde 1970.
/// A data sozinha vale em UTC; com hora, só com o fuso (`Z` ou `±hh:mm`): a hora local do JavaScript não se refaz
/// aqui, e a linha sem fuso fica de fora (o Claude Code sempre o grava).
pub fn date_parse(s: &str) -> Option<f64> {
    let b = s.as_bytes();
    let digits = |i: usize, n: usize| -> Option<i64> {
        let part = b.get(i..i + n)?;
        part.iter().try_fold(0i64, |acc, c| c.is_ascii_digit().then(|| acc * 10 + i64::from(c - b'0')))
    };
    let y = digits(0, 4)?;
    if b.get(4) != Some(&b'-') || b.get(7) != Some(&b'-') {
        return None;
    }
    let mo = digits(5, 2)?;
    let d = digits(8, 2)?;
    let (mut h, mut mi, mut sec, mut ms, mut offset) = (0i64, 0i64, 0i64, 0i64, 0i64);
    let mut i = 10;
    if i < b.len() {
        if b[i] != b'T' {
            return None;
        }
        h = digits(i + 1, 2)?;
        if b.get(i + 3) != Some(&b':') {
            return None;
        }
        mi = digits(i + 4, 2)?;
        i += 6;
        if b.get(i) == Some(&b':') {
            sec = digits(i + 1, 2)?;
            i += 3;
            if b.get(i) == Some(&b'.') {
                let start = i + 1;
                i = start;
                while i < b.len() && b[i].is_ascii_digit() {
                    i += 1;
                }
                if i == start {
                    return None;
                }
                // os milissegundos: os 3 primeiros dígitos (o resto se corta, como no V8)
                let frac = &b[start..i];
                ms = (0..3).fold(0i64, |acc, k| acc * 10 + frac.get(k).map_or(0, |c| i64::from(c - b'0')));
            }
        }
        match b.get(i) {
            Some(b'Z') => i += 1,
            Some(&c) if c == b'+' || c == b'-' => {
                let oh = digits(i + 1, 2)?;
                if b.get(i + 3) != Some(&b':') {
                    return None;
                }
                let om = digits(i + 4, 2)?;
                offset = if c == b'+' { oh * 60 + om } else { -(oh * 60 + om) };
                i += 6;
            }
            _ => return None,
        }
        if i != b.len() {
            return None;
        }
    }
    if !(1..=12).contains(&mo) || d < 1 || d > days_in_month(y, mo) || h > 24 || mi > 59 || sec > 59 || (h == 24 && (mi, sec, ms) != (0, 0, 0)) {
        return None;
    }
    let t = days_from_civil(y, mo, d) * 86_400_000 + h * 3_600_000 + mi * 60_000 + sec * 1000 + ms - offset * 60_000;
    Some(t as f64)
}

/// Só o que o parseLine olha numa linha (o resto da linha é pulado sem ser montado).
#[derive(Deserialize)]
struct RawLine {
    #[serde(rename = "type", default)]
    kind: Option<Value>,
    #[serde(rename = "sessionId", default)]
    session_id: Option<Value>,
    #[serde(default)]
    timestamp: Option<Value>,
    #[serde(default)]
    message: Option<RawMessage>,
}

#[derive(Deserialize)]
struct RawMessage {
    #[serde(default)]
    id: Option<Value>,
    #[serde(default)]
    model: Option<Value>,
    #[serde(default)]
    usage: Option<Value>,
}

/// Uma resposta do modelo: o id, a sessão (se a linha diz), a hora e o custo.
#[derive(Debug, PartialEq)]
pub struct Rec {
    pub msg_id: String,
    pub session_id: Option<String>,
    pub ts: f64,
    pub cost: f64,
}

/// Uma linha do transcript → a resposta, ou nada (o parseLine). A triagem por texto vem antes do JSON.
pub fn parse_line(line: &str) -> Option<Rec> {
    if !line.contains("\"type\":\"assistant\"") || !line.contains("\"usage\"") {
        return None;
    }
    let o: RawLine = serde_json::from_str(line).ok()?;
    if o.kind.as_ref().and_then(Value::as_str) != Some("assistant") {
        return None;
    }
    let m = o.message?;
    let usage = m.usage.filter(truthy)?;
    let id = m.id.filter(truthy)?;
    let ts = match &o.timestamp {
        Some(Value::String(s)) => date_parse(s)?,
        _ => return None,
    };
    Some(Rec { msg_id: js_string(&id), session_id: o.session_id.filter(truthy).map(|v| js_string(&v)), ts, cost: cost_of(m.model.as_ref(), &usage) })
}

// ── o livro (a classe Ledger) ──

/// Os ids de resposta já contados de um arquivo, na ordem em que entraram (o `recent` do Electron).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Recent {
    order: Vec<String>,
    cost: HashMap<String, f64>,
}

impl Recent {
    fn get(&self, id: &str) -> Option<f64> {
        self.cost.get(id).copied()
    }

    /// Põe ou troca o custo; um id novo vai para o fim (a troca fica no lugar, como numa chave do JavaScript).
    fn set(&mut self, id: String, cost: f64) {
        if self.cost.insert(id.clone(), cost).is_none() {
            self.order.push(id);
        }
    }

    /// Só os `n` últimos.
    fn keep_last(&mut self, n: usize) {
        if self.order.len() > n {
            let cut = self.order.len() - n;
            for id in self.order.drain(..cut) {
                self.cost.remove(&id);
            }
        }
    }
}

/// Lê o `recent` de um ledger.json na ordem do arquivo: os últimos são os que ficam.
struct RecentVisitor;

impl<'v> Visitor<'v> for RecentVisitor {
    type Value = Recent;

    fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("an object of response ids")
    }

    fn visit_map<A: MapAccess<'v>>(self, mut map: A) -> Result<Recent, A::Error> {
        let mut r = Recent::default();
        while let Some((id, v)) = map.next_entry::<String, Value>()? {
            if let Some(c) = v.as_f64() {
                r.set(id, c);
            }
        }
        Ok(r)
    }
}

impl<'de> Deserialize<'de> for Recent {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        d.deserialize_map(RecentVisitor)
    }
}

/// Até onde um arquivo já foi lido.
#[derive(Clone, Debug, PartialEq)]
pub struct FileState {
    pub offset: u64,
    pub size: u64,
    pub mtime_ms: f64,
    pub recent: Recent,
}

#[derive(Deserialize)]
struct CacheFile {
    #[serde(default)]
    v: Option<Value>,
    #[serde(default)]
    files: Option<BTreeMap<String, CacheEntry>>,
    #[serde(default)]
    buckets: Option<BTreeMap<String, BTreeMap<String, f64>>>,
}

#[derive(Deserialize)]
struct CacheEntry {
    #[serde(default)]
    offset: Option<f64>,
    #[serde(default)]
    size: Option<f64>,
    #[serde(default, rename = "mtimeMs")]
    mtime_ms: Option<f64>,
    #[serde(default)]
    recent: Option<Recent>,
}

/// Um transcript: o arquivo e a sessão de quem é (o subagente é da sessão-mãe).
#[derive(Clone, Debug)]
pub struct Transcript {
    pub file: PathBuf,
    pub session_id: String,
}

impl Transcript {
    /// A chave no `files` (o caminho como o `path.join` do Node o escreve).
    fn key(&self) -> String {
        self.file.to_string_lossy().into_owned()
    }
}

/// `files` guarda até onde cada arquivo já foi lido; `buckets`, o custo por sessão e fatia.
#[derive(Debug, Default)]
pub struct Book {
    pub files: BTreeMap<String, FileState>,
    pub buckets: BTreeMap<String, BTreeMap<String, f64>>,
}

/// A hora de modificação em ms, com a fração (a mesma conta do `mtimeMs` do Node: segundos × 1000 + ns / 10⁶).
fn mtime_ms(meta: &std::fs::Metadata) -> f64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0.0, |d| d.as_secs() as f64 * 1000.0 + f64::from(d.subsec_nanos()) / 1e6)
}

impl Book {
    /// O livro de um `ledger.json` (`{ v: 1, files, buckets }`); nada se o arquivo não é desse formato (o `load` do worker).
    pub fn from_cache(text: &str) -> Option<Book> {
        let c: CacheFile = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
        if c.v.as_ref().and_then(Value::as_f64) != Some(1.0) {
            return None;
        }
        let files = c
            .files
            .unwrap_or_default()
            .into_iter()
            .map(|(k, e)| {
                let f = FileState {
                    offset: e.offset.filter(|x| *x >= 0.0).map_or(0, |x| x as u64),
                    size: e.size.filter(|x| *x >= 0.0).map_or(0, |x| x as u64),
                    mtime_ms: e.mtime_ms.unwrap_or(0.0),
                    recent: e.recent.unwrap_or_default(),
                };
                (k, f)
            })
            .collect();
        Some(Book { files, buckets: c.buckets.unwrap_or_default() })
    }

    /// Soma o custo à fatia de 5 min da sessão (o `add`).
    fn add(&mut self, session_id: &str, ts: f64, cost: f64) {
        if session_id.is_empty() || !(cost > 0.0) {
            return;
        }
        let bucket = number_text((ts / BUCKET_MS).floor() * BUCKET_MS);
        *self.buckets.entry(session_id.to_owned()).or_default().entry(bucket).or_insert(0.0) += cost;
    }

    /// Lê o que cresceu desde a última vez (o `readFile`). Arquivo que encolheu foi reescrito: volta ao começo (e
    /// o que já foi contado dele fica). A última linha pela metade fica para a próxima leitura. `read` soma os bytes.
    pub fn read_file(&mut self, t: &Transcript, now: f64, read: &mut u64) -> bool {
        let Ok(meta) = std::fs::metadata(&t.file) else { return false };
        let size = meta.len();
        let mtime = mtime_ms(&meta);
        if now - mtime > KEEP_MS {
            return false;
        }
        let key = t.key();
        let had = self.files.contains_key(&key);
        let (offset, mut recent) = match self.files.get(&key) {
            Some(p) if p.size == size && p.mtime_ms == mtime => return false,
            Some(p) => (if size >= p.offset { p.offset } else { 0 }, p.recent.clone()),
            None => (0, Recent::default()),
        };
        let Ok(mut file) = std::fs::File::open(&t.file) else { return false };
        if file.seek(SeekFrom::Start(offset)).is_err() {
            return false;
        }
        let mut reader = BufReader::with_capacity(1 << 20, file.take(size - offset));
        let mut consumed = offset;
        let mut buf = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    // sem a quebra no fim: a linha ainda se escreve (ou passa do tamanho visto); fica para depois
                    if buf.last() != Some(&b'\n') {
                        break;
                    }
                    consumed += n as u64;
                    *read += n as u64;
                    let text = String::from_utf8_lossy(&buf[..n - 1]);
                    let Some(r) = parse_line(&text) else { continue };
                    if now - r.ts > KEEP_MS {
                        continue;
                    }
                    let session = r.session_id.clone().unwrap_or_else(|| t.session_id.clone());
                    // uma mesma resposta aparece em várias linhas (uma por bloco) com o mesmo id: conta uma vez, pelo maior valor
                    match recent.get(&r.msg_id) {
                        None => {
                            self.add(&session, r.ts, r.cost);
                            recent.set(r.msg_id, r.cost);
                        }
                        Some(seen) if r.cost > seen => {
                            self.add(&session, r.ts, r.cost - seen);
                            recent.set(r.msg_id, r.cost);
                        }
                        Some(_) => {}
                    }
                }
                Err(_) => {
                    // a leitura falhou no meio: como no Electron (o `recent` dele é o mesmo objeto), os ids já
                    // contados ficam, e o arquivo é relido do ponto de antes na próxima passada
                    if had {
                        if let Some(p) = self.files.get_mut(&key) {
                            p.recent = recent;
                        }
                    }
                    return false;
                }
            }
        }
        recent.keep_last(RECENT_KEEP);
        self.files.insert(key, FileState { offset: consumed, size, mtime_ms: mtime, recent });
        true
    }

    /// Tira o que passou de 8 dias (o `prune`).
    pub fn prune(&mut self, now: f64) {
        let cut = now - KEEP_MS;
        self.buckets.retain(|_, b| {
            b.retain(|k, _| !k.parse::<f64>().is_ok_and(|t| t < cut));
            !b.is_empty()
        });
        self.files.retain(|_, f| now - f.mtime_ms <= KEEP_MS);
    }

    /// Uma passada sobre os transcripts (a do worker): mudou, poda. Devolve se mudou e os bytes lidos.
    pub fn pass(&mut self, listing: &[Transcript], now: f64) -> (bool, u64) {
        let mut changed = false;
        let mut read = 0u64;
        for t in listing {
            if self.read_file(t, now, &mut read) {
                changed = true;
            }
        }
        if changed {
            self.prune(now);
        }
        (changed, read)
    }

    /// O `ledger.json` (o `toJSON`: `{ v: 1, files, buckets }`, sem espaços, `buckets` por último — o motor do mod
    /// lê só o fim do arquivo, depois do último `"buckets":`).
    pub fn to_json(&self) -> String {
        let s = |t: &str| serde_json::to_string(t).unwrap_or_else(|_| "\"\"".to_owned());
        let mut out = String::with_capacity(1 << 20);
        out.push_str("{\"v\":1,\"files\":{");
        for (i, (k, f)) in self.files.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(&s(k));
            out.push_str(&format!(":{{\"offset\":{},\"size\":{},\"mtimeMs\":{},\"recent\":{{", f.offset, f.size, json_number(f.mtime_ms)));
            for (j, id) in f.recent.order.iter().enumerate() {
                if j > 0 {
                    out.push(',');
                }
                out.push_str(&s(id));
                out.push(':');
                out.push_str(&json_number(f.recent.cost.get(id).copied().unwrap_or(0.0)));
            }
            out.push_str("}}");
        }
        out.push_str("},\"buckets\":{");
        for (i, (sid, b)) in self.buckets.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(&s(sid));
            out.push_str(":{");
            for (j, (k, c)) in b.iter().enumerate() {
                if j > 0 {
                    out.push(',');
                }
                out.push_str(&s(k));
                out.push(':');
                out.push_str(&json_number(*c));
            }
            out.push('}');
        }
        out.push_str("}}");
        out
    }
}

/// A raiz como o `path.join` do Node a escreveria no Windows (barras invertidas, sem a do fim): as chaves do
/// `files` têm de ser as mesmas do ledger.json do Electron, senão cada arquivo seria lido de novo do começo.
fn norm_root(root: &Path) -> PathBuf {
    if !cfg!(windows) {
        return root.to_path_buf();
    }
    let text = root.to_string_lossy().replace('/', "\\");
    let trimmed = text.trim_end_matches('\\');
    // "C:\" fica como está
    if trimmed.len() == 2 && trimmed.ends_with(':') { PathBuf::from(format!("{trimmed}\\")) } else { PathBuf::from(trimmed) }
}

/// Os transcripts (o `listTranscripts`): `<raiz>/<projeto>/<sessão>.jsonl` e os subagentes,
/// `<raiz>/<projeto>/<sessão>/subagents/*.jsonl`, cujo gasto é da sessão-mãe.
pub fn list_transcripts(root: &Path) -> Vec<Transcript> {
    let mut out = Vec::new();
    let Ok(slugs) = std::fs::read_dir(root) else { return out };
    for slug in slugs.flatten() {
        if !slug.file_type().is_ok_and(|t| t.is_dir()) {
            continue;
        }
        let dir = root.join(slug.file_name());
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for e in entries.flatten() {
            let Ok(kind) = e.file_type() else { continue };
            let name = e.file_name().to_string_lossy().into_owned();
            if kind.is_file() && name.ends_with(".jsonl") {
                let session_id = name[..name.len() - ".jsonl".len()].to_owned();
                out.push(Transcript { file: dir.join(&name), session_id });
            } else if kind.is_dir() {
                let sub = dir.join(&name).join("subagents");
                let Ok(files) = std::fs::read_dir(&sub) else { continue };
                for f in files.flatten() {
                    let fname = f.file_name().to_string_lossy().into_owned();
                    if fname.ends_with(".jsonl") {
                        out.push(Transcript { file: sub.join(&fname), session_id: name.clone() });
                    }
                }
            }
        }
    }
    out
}

// ── a memória entre as passadas, e o que o mod chama ──

/// O livro na memória: de qual arquivo, e como o arquivo estava quando foi lido ou gravado por último.
pub struct Held {
    cache: PathBuf,
    book: Book,
    known: Option<(u64, u64)>,
}

static HELD: Mutex<Option<Held>> = Mutex::new(None);

fn stat_of(path: &Path) -> Result<Option<(u64, u64)>, String> {
    match std::fs::metadata(path) {
        Ok(meta) => Ok(Some(super::info(&meta))),
        Err(e) if super::missing(&e) => Ok(None),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

fn stat_json(s: Option<(u64, u64)>) -> Value {
    s.map_or(Value::Null, |(size, mtime)| json!({ "size": size, "mtime": mtime }))
}

fn now_ms() -> f64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0.0, |d| d.as_millis() as f64)
}

/// Uma passada com a memória `slot` (a do `ledgerPass`; os testes passam a sua).
pub fn pass_with(slot: &mut Option<Held>, root: &Path, cache: &str, now: f64) -> Result<Value, String> {
    let cache_path = super::files::writable(cache)?;
    let root = norm_root(root);
    let current = stat_of(&cache_path)?;
    let listing = list_transcripts(&root);
    let mut rebuilt = false;
    let mut held = match slot.take() {
        Some(h) if h.cache == cache_path => {
            // outro programa gravou (ou apagou) o arquivo: ele é o dono agora; a memória fica esquecida
            if h.known != current {
                return Ok(json!({ "foreign": true, "current": stat_json(current) }));
            }
            h
        }
        _ => {
            let mut book = std::fs::read_to_string(&cache_path).ok().and_then(|t| Book::from_cache(&t)).unwrap_or_default();
            // nenhuma chave do arquivo é destes transcripts (outra raiz, outro jeito de escrever o caminho): seguir com
            // ele leria tudo de novo do começo e somaria por cima; refaz do zero
            if !book.files.is_empty() && !listing.iter().any(|t| book.files.contains_key(&t.key())) {
                book = Book::default();
                rebuilt = true;
            }
            Held { cache: cache_path.clone(), book, known: current }
        }
    };
    let started = std::time::Instant::now();
    let (changed, read) = held.book.pass(&listing, now);
    let mut saved = Value::Null;
    if changed {
        let expected = match held.known {
            Some((size, mtime)) => super::files::Expected::Stat { size, mtime },
            None => super::files::Expected::Missing,
        };
        let r = super::files::write_file_if(cache, &held.book.to_json(), &expected)?;
        if r.get("stale").is_some() {
            return Ok(json!({ "foreign": true, "current": r.get("current").cloned().unwrap_or(Value::Null) }));
        }
        let size = r.get("size").and_then(Value::as_u64);
        let mtime = r.get("mtime").and_then(Value::as_u64);
        held.known = size.zip(mtime);
        saved = json!({ "size": size, "mtime": mtime });
    }
    let out = json!({
        "ok": true,
        "changed": changed,
        "rebuilt": rebuilt,
        "files": held.book.files.len(),
        "sessions": held.book.buckets.len(),
        "read": read,
        "ms": started.elapsed().as_millis() as u64,
        "saved": saved,
    });
    *slot = Some(held);
    Ok(out)
}

/// O `ledgerPass`: a raiz e o arquivo só na pasta pessoal; uma passada por vez (a que chega no meio de outra
/// responde `busy`).
pub fn ledger_pass(root: &str, cache: &str, now: Option<f64>) -> Result<Value, String> {
    let root = super::in_home(root)?;
    let mut slot = match HELD.try_lock() {
        Ok(g) => g,
        Err(TryLockError::WouldBlock) => return Ok(json!({ "busy": true })),
        Err(TryLockError::Poisoned(p)) => p.into_inner(),
    };
    pass_with(&mut slot, &root, cache, now.unwrap_or_else(now_ms))
}

/// O `ledgerForget`.
pub fn ledger_forget() {
    let mut slot = HELD.lock().unwrap_or_else(|p| p.into_inner());
    *slot = None;
}

/// As funções do livro-razão no módulo `terminus`.
pub fn register(m: HostModule) -> HostModule {
    m.async_function("ledgerPass", |a| {
        let root = a.string(0)?.to_owned();
        let cache = a.string(1)?.to_owned();
        let now = match a.get(2).map(crate::mods::from_host) {
            Some(Value::Object(o)) => o.get("now").and_then(Value::as_f64).filter(|x| x.is_finite()),
            _ => None,
        };
        Ok(super::blocking(move || ledger_pass(&root, &cache, now).map(|v| crate::mods::to_host(&v))))
    })
    .async_function("ledgerForget", |_| {
        Ok(super::blocking(|| {
            ledger_forget();
            Ok(HostValue::Null)
        }))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::sync::atomic::{AtomicUsize, Ordering};

    static N: AtomicUsize = AtomicUsize::new(0);

    /// Uma pasta de teste na pasta pessoal (o `ledgerPass` só grava lá), apagada no fim.
    struct Scratch(PathBuf);

    impl Scratch {
        fn new() -> Scratch {
            let n = N.fetch_add(1, Ordering::SeqCst);
            let dir = std::env::home_dir().unwrap().join(format!(".terminus-s8-ledger-{}-{n}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Scratch(dir)
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    /// Date.UTC(2026, 8, 24, 13, 0, 0): o NOW dos testes do Electron (src/main/ledger.test.mjs).
    const NOW: f64 = 1_790_254_800_000.0;

    fn line(id: &str, sid: &str, ts: &str, usage: Value, model: &str) -> String {
        json!({ "type": "assistant", "sessionId": sid, "timestamp": ts, "message": { "id": id, "model": model, "usage": usage } }).to_string()
    }

    fn set_mtime(path: &Path, ms: f64) {
        let f = std::fs::OpenOptions::new().write(true).open(path).unwrap();
        f.set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_millis(ms as u64)).unwrap();
    }

    fn total(book: &Book, sid: &str) -> f64 {
        book.buckets.get(sid).map_or(0.0, |b| b.values().sum())
    }

    #[test]
    fn terminus_ledger_cost_weighs_each_kind_of_token_by_the_model_price() {
        // o teste do Electron: Opus 5.5 com $4 entrada, $20 saída, $0,20 leitura; escrita 1 h = 2× a entrada
        let c = cost_of(
            Some(&json!("claude-opus-5-5")),
            &json!({ "input_tokens": 1_000_000, "output_tokens": 1_000_000, "cache_read_input_tokens": 1_000_000, "cache_creation_input_tokens": 1_000_000, "cache_creation": { "ephemeral_1h_input_tokens": 1_000_000, "ephemeral_5m_input_tokens": 0 } }),
        );
        assert_eq!((c * 100.0).round() / 100.0, 4.0 + 20.0 + 0.2 + 8.0);
        assert!(cost_of(Some(&json!("claude-fable-5-1")), &json!({ "output_tokens": 1000 })) > cost_of(Some(&json!("claude-sonnet-5")), &json!({ "output_tokens": 1000 })));
        // sem o detalhe por TTL, a escrita é a de 5 min (1,25×); modelo desconhecido, o preço padrão
        assert_eq!(cost_of(Some(&json!("x")), &json!({ "cache_creation_input_tokens": 1_000_000 })), 4.0 * 1.25);
        assert_eq!(price_for(None), DEFAULT_PRICE);
        assert_eq!(price_for(Some(&json!("Claude-Haiku-4-5"))).input, 1.0);
        assert_eq!(cost_of(None, &Value::Null), 0.0);
    }

    #[test]
    fn terminus_ledger_only_a_response_with_usage_is_a_record() {
        assert_eq!(parse_line(r#"{"type":"user","message":{}}"#), None);
        assert_eq!(parse_line(r#"{"type":"assistant","message":{"id":"m"}}"#), None);
        let r = parse_line(&line("m1", "s1", "2026-09-24T13:00:00.000Z", json!({ "output_tokens": 10 }), "claude-opus-5-5")).unwrap();
        assert_eq!(r.msg_id, "m1");
        assert_eq!(r.session_id.as_deref(), Some("s1"));
        assert_eq!(r.ts, NOW);
        // id vazio, uso vazio, linha quebrada, hora que não é hora: nada
        assert_eq!(parse_line(&line("", "s1", "2026-09-24T13:00:00.000Z", json!({ "output_tokens": 10 }), "m")), None);
        assert_eq!(parse_line(&line("m1", "s1", "2026-09-24T13:00:00.000Z", json!(0), "m")), None);
        assert_eq!(parse_line(r#"{"type":"assistant","usage" quebrada"#), None);
        assert_eq!(parse_line(&line("m1", "s1", "ontem", json!({ "output_tokens": 10 }), "m")), None);
        // sem sessão na linha: a do arquivo vale (quem decide é o read_file)
        assert_eq!(parse_line(&line("m1", "", "2026-09-24T13:00:00Z", json!({ "output_tokens": 10 }), "m")).unwrap().session_id, None);
    }

    #[test]
    fn terminus_ledger_dates_like_date_parse() {
        assert_eq!(date_parse("2026-09-24T13:00:00.000Z"), Some(NOW));
        assert_eq!(date_parse("2026-09-24T13:00:00.123456Z"), Some(NOW + 123.0));
        assert_eq!(date_parse("2026-09-24T13:00:00.5Z"), Some(NOW + 500.0));
        assert_eq!(date_parse("2026-09-24T13:00Z"), Some(NOW));
        assert_eq!(date_parse("2026-09-24T16:00:00+03:00"), Some(NOW));
        assert_eq!(date_parse("2026-09-24T10:30:00-02:30"), Some(NOW));
        assert_eq!(date_parse("2026-09-24"), Some(NOW - 13.0 * 3_600_000.0));
        assert_eq!(date_parse("1970-01-01T00:00:00Z"), Some(0.0));
        assert_eq!(date_parse("2024-02-29T00:00:00Z"), Some(1_709_164_800_000.0));
        for bad in ["2026-13-01T00:00:00Z", "2026-02-30T00:00:00Z", "2026-09-24T13:00:00", "2026-09-24 13:00:00Z", "ontem", "", "2026-09-24T13:00:00.Z", "2026-09-24T25:00:00Z"] {
            assert_eq!(date_parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn terminus_ledger_one_response_in_many_lines_counts_once_and_rereading_does_not_count_again() {
        let dir = Scratch::new();
        let file = dir.0.join("s1.jsonl");
        let u = json!({ "output_tokens": 1_000_000 });
        let l1 = line("m1", "s1", "2026-09-24T13:00:00.000Z", u.clone(), "claude-opus-5-5");
        std::fs::write(&file, format!("{l1}\n{l1}\n{l1}\n")).unwrap();
        let t = Transcript { file: file.clone(), session_id: "s1".into() };
        let mut book = Book::default();
        let mut read = 0;
        assert!(book.read_file(&t, NOW, &mut read));
        assert_eq!(total(&book, "s1").round(), 20.0);
        // o Claude Code anexa: a m1 repete e chega a m2
        let l2 = line("m2", "s1", "2026-09-24T13:01:00.000Z", u, "claude-opus-5-5");
        std::fs::OpenOptions::new().append(true).open(&file).unwrap().write_all(format!("{l1}\n{l2}\n").as_bytes()).unwrap();
        set_mtime(&file, NOW + 60_000.0);
        assert!(book.read_file(&t, NOW + 60_000.0, &mut read));
        assert_eq!(total(&book, "s1").round(), 40.0);
        // nada novo: nada muda
        assert!(!book.read_file(&t, NOW + 60_000.0, &mut read));
        assert_eq!(book.files[&t.key()].recent.order, ["m1", "m2"]);
    }

    #[test]
    fn terminus_ledger_a_half_written_last_line_waits_for_the_next_read() {
        let dir = Scratch::new();
        let file = dir.0.join("s1.jsonl");
        let full = line("m1", "s1", "2026-09-24T13:00:00.000Z", json!({ "output_tokens": 1_000_000 }), "claude-opus-5-5");
        std::fs::write(&file, &full[..40]).unwrap();
        let t = Transcript { file: file.clone(), session_id: "s1".into() };
        let mut book = Book::default();
        let mut read = 0;
        book.read_file(&t, NOW, &mut read);
        assert!(book.buckets.is_empty());
        assert_eq!(book.files[&t.key()].offset, 0);
        std::fs::write(&file, format!("{full}\n")).unwrap();
        set_mtime(&file, NOW + 1000.0);
        book.read_file(&t, NOW + 1000.0, &mut read);
        assert_eq!(total(&book, "s1").round(), 20.0);
        assert_eq!(book.files[&t.key()].offset, full.len() as u64 + 1);
    }

    #[test]
    fn terminus_ledger_old_files_and_old_responses_stay_out_and_prune_drops_them() {
        let dir = Scratch::new();
        let file = dir.0.join("s1.jsonl");
        let old = line("m0", "s1", "2026-09-10T13:00:00.000Z", json!({ "output_tokens": 1_000_000 }), "claude-opus-5-5");
        let new = line("m1", "s1", "2026-09-24T12:00:00.000Z", json!({ "output_tokens": 1_000_000 }), "claude-opus-5-5");
        std::fs::write(&file, format!("{old}\n{new}\n")).unwrap();
        set_mtime(&file, NOW - 3_600_000.0);
        let t = Transcript { file: file.clone(), session_id: "s1".into() };
        let mut book = Book::default();
        let mut read = 0;
        assert!(book.read_file(&t, NOW, &mut read));
        assert_eq!(total(&book, "s1").round(), 20.0);
        // nove dias depois: o arquivo não se lê mais, e a poda tira a fatia e o arquivo
        let later = NOW + 9.0 * 24.0 * 3_600_000.0;
        assert!(!book.read_file(&t, later, &mut read));
        book.prune(later);
        assert!(book.buckets.is_empty());
        assert!(book.files.is_empty());
    }

    #[test]
    fn terminus_ledger_json_has_the_electron_shape_with_buckets_last_and_comes_back_the_same() {
        let mut recent = Recent::default();
        for id in ["z9", "a1", "m5"] {
            recent.set(id.into(), 0.5);
        }
        let mut book = Book::default();
        book.files.insert("C:\\casa\\.claude\\projects\\p\\s1.jsonl".into(), FileState { offset: 120, size: 130, mtime_ms: 1_790_254_800_000.5, recent });
        book.add("s1", NOW + 1234.0, 0.25);
        book.add("s1", NOW + 2000.0, 0.5);
        let text = book.to_json();
        assert!(text.starts_with("{\"v\":1,\"files\":{"), "{text}");
        assert!(text.ends_with("}}"));
        let at = text.rfind("\"buckets\":").unwrap();
        // depois do último "buckets": só o objeto das fatias (o ledgerBuckets do engine.js)
        let tail: Value = serde_json::from_str(&text[at + "\"buckets\":".len()..text.len() - 1]).unwrap();
        assert_eq!(tail, json!({ "s1": { "1790254800000": 0.75 } }));
        let back = Book::from_cache(&text).unwrap();
        assert_eq!(back.files, book.files);
        assert_eq!(back.buckets, book.buckets);
        // a ordem dos ids volta igual (são os últimos que ficam)
        assert_eq!(back.files.values().next().unwrap().recent.order, ["z9", "a1", "m5"]);
        // o do Electron, com espaços e o v que não é 1
        assert!(Book::from_cache("{ \"v\": 1, \"files\": {}, \"buckets\": { \"s\": { \"1\": 2 } } }").is_some());
        assert!(Book::from_cache("{\"v\":2,\"files\":{},\"buckets\":{}}").is_none());
        assert!(Book::from_cache("não é json").is_none());
    }

    #[test]
    fn terminus_ledger_lists_sessions_and_subagents_like_list_transcripts() {
        let dir = Scratch::new();
        let root = dir.0.join("projects");
        let p = root.join("-casa-ana-loja");
        std::fs::create_dir_all(p.join("s1").join("subagents")).unwrap();
        std::fs::write(p.join("s1.jsonl"), "").unwrap();
        std::fs::write(p.join("s1").join("subagents").join("agent-a.jsonl"), "").unwrap();
        std::fs::write(p.join("notas.txt"), "").unwrap();
        std::fs::write(root.join("solto.jsonl"), "").unwrap();
        let mut got: Vec<(String, String)> = list_transcripts(&root).into_iter().map(|t| (t.file.strip_prefix(&root).unwrap().to_string_lossy().replace('\\', "/"), t.session_id)).collect();
        got.sort();
        assert_eq!(got, vec![("-casa-ana-loja/s1.jsonl".to_owned(), "s1".to_owned()), ("-casa-ana-loja/s1/subagents/agent-a.jsonl".to_owned(), "s1".to_owned())]);
        // a chave é o caminho com o separador do sistema (o path.join do Node)
        let sep = if cfg!(windows) { "\\" } else { "/" };
        let keys: Vec<String> = list_transcripts(&root).iter().map(Transcript::key).collect();
        assert!(keys.contains(&format!("{}{sep}-casa-ana-loja{sep}s1.jsonl", root.to_string_lossy())));
    }

    #[test]
    fn terminus_ledger_pass_writes_once_skips_when_nothing_changed_and_never_writes_over_another_writer() {
        let dir = Scratch::new();
        let root = dir.0.join("projects");
        let p = root.join("-casa-ana-loja");
        std::fs::create_dir_all(&p).unwrap();
        let file = p.join("s1.jsonl");
        let now = now_ms();
        let ts = |ago_ms: f64| {
            let t = (now - ago_ms) as i64;
            // a hora ISO de `t` (ms), sem biblioteca: só para o teste
            let (days, rest) = (t.div_euclid(86_400_000), t.rem_euclid(86_400_000));
            let z = days + 719_468;
            let era = z.div_euclid(146_097);
            let doe = z - era * 146_097;
            let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
            let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
            let mp = (5 * doy + 2) / 153;
            let d = doy - (153 * mp + 2) / 5 + 1;
            let m = if mp < 10 { mp + 3 } else { mp - 9 };
            let y = yoe + era * 400 + i64::from(m <= 2);
            format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{:03}Z", rest / 3_600_000, rest / 60_000 % 60, rest / 1000 % 60, rest % 1000)
        };
        std::fs::write(&file, format!("{}\n", line("m1", "s1", &ts(60_000.0), json!({ "output_tokens": 1000 }), "claude-opus-5-5"))).unwrap();
        let cache = dir.0.join("dados").join("ledger.json");
        let cache_s = cache.to_str().unwrap();
        let mut slot = None;
        let first = pass_with(&mut slot, &root, cache_s, now).unwrap();
        assert_eq!(first["ok"], true, "{first}");
        assert_eq!(first["changed"], true);
        assert!(first["saved"]["mtime"].is_u64());
        let written = std::fs::read_to_string(&cache).unwrap();
        assert!(written.starts_with("{\"v\":1,\"files\":{"));
        // a mesma passada: nada mudou, nada se grava
        let second = pass_with(&mut slot, &root, cache_s, now).unwrap();
        assert_eq!(second["changed"], false, "{second}");
        assert_eq!(second["saved"], Value::Null);
        // outro programa grava o arquivo: não se grava por cima, e a memória é esquecida
        std::thread::sleep(std::time::Duration::from_millis(20));
        std::fs::write(&cache, "{\"v\":1,\"files\":{},\"buckets\":{}}").unwrap();
        let third = pass_with(&mut slot, &root, cache_s, now).unwrap();
        assert_eq!(third["foreign"], true, "{third}");
        assert!(slot.is_none());
        assert_eq!(std::fs::read_to_string(&cache).unwrap(), "{\"v\":1,\"files\":{},\"buckets\":{}}");
        // a seguinte relê o arquivo de quem gravou: sem o arquivo dele no `files`, lê o transcript e grava
        let fourth = pass_with(&mut slot, &root, cache_s, now).unwrap();
        assert_eq!(fourth["changed"], true, "{fourth}");
        let book = Book::from_cache(&std::fs::read_to_string(&cache).unwrap()).unwrap();
        assert!(total(&book, "s1") > 0.0);
    }

    #[test]
    fn terminus_ledger_a_cache_from_other_paths_is_rebuilt_not_added_on_top() {
        let dir = Scratch::new();
        let root = dir.0.join("projects");
        let p = root.join("-casa-ana-loja");
        std::fs::create_dir_all(&p).unwrap();
        let now = NOW;
        let file = p.join("s1.jsonl");
        std::fs::write(&file, format!("{}\n", line("m1", "s1", "2026-09-24T12:59:00.000Z", json!({ "output_tokens": 1_000_000 }), "claude-opus-5-5"))).unwrap();
        set_mtime(&file, now - 1000.0);
        // um ledger.json com o mesmo gasto já contado, mas com as chaves de outra raiz
        let cache = dir.0.join("ledger.json");
        std::fs::write(&cache, "{\"v\":1,\"files\":{\"/outra/raiz/s1.jsonl\":{\"offset\":10,\"size\":10,\"mtimeMs\":1,\"recent\":{}}},\"buckets\":{\"s1\":{\"1790254500000\":20}}}").unwrap();
        let mut slot = None;
        let r = pass_with(&mut slot, &root, cache.to_str().unwrap(), now).unwrap();
        assert_eq!(r["rebuilt"], true, "{r}");
        let book = Book::from_cache(&std::fs::read_to_string(&cache).unwrap()).unwrap();
        assert_eq!(total(&book, "s1").round(), 20.0, "refeito, não somado por cima");
    }

    /// O exemplo comum com o Node (terminus-tests/fixtures/ledger.json): os transcripts de cada fase, e o que a
    /// classe Ledger do Electron dá deles (gerado por terminus-tests/ledger-fixture.mjs --write).
    #[test]
    fn terminus_ledger_gives_what_the_electron_ledger_gives_on_the_shared_fixture() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("terminus-tests").join("fixtures").join("ledger.json");
        let fx: Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        let dir = Scratch::new();
        let root = dir.0.join("projects");
        let mut book = Book::default();
        for (i, phase) in fx["phases"].as_array().unwrap().iter().enumerate() {
            let now = phase["now"].as_f64().unwrap();
            for f in phase["files"].as_array().unwrap() {
                let file = f["path"].as_str().unwrap().split('/').fold(dir.0.clone(), |p, part| p.join(part));
                std::fs::create_dir_all(file.parent().unwrap()).unwrap();
                if let Some(text) = f["write"].as_str() {
                    std::fs::write(&file, text).unwrap();
                } else {
                    std::fs::OpenOptions::new().append(true).open(&file).unwrap().write_all(f["append"].as_str().unwrap().as_bytes()).unwrap();
                }
                set_mtime(&file, now - f["mtimeAgoMs"].as_f64().unwrap());
            }
            book.pass(&list_transcripts(&root), now);
            let want = &phase["expected"];
            // as fatias: as mesmas chaves e os mesmos valores (a soma pode vir noutra ordem noutro sistema)
            let want_buckets: BTreeMap<String, BTreeMap<String, f64>> = serde_json::from_value(want["buckets"].clone()).unwrap();
            assert_eq!(book.buckets.keys().collect::<Vec<_>>(), want_buckets.keys().collect::<Vec<_>>(), "fase {i}: as sessões");
            for (sid, b) in &want_buckets {
                let got = &book.buckets[sid];
                assert_eq!(got.keys().collect::<Vec<_>>(), b.keys().collect::<Vec<_>>(), "fase {i}: as fatias de {sid}");
                for (k, v) in b {
                    let g = got[k];
                    assert!((g - v).abs() <= 1e-12 * v.abs().max(1.0), "fase {i}: {sid} {k}: {g} != {v}");
                }
            }
            // os arquivos: até onde cada um foi lido, e os ids guardados, na ordem
            let mut got_files = BTreeMap::new();
            for (k, f) in &book.files {
                let rel = Path::new(k).strip_prefix(&dir.0).unwrap().to_string_lossy().replace('\\', "/");
                got_files.insert(rel, json!({ "offset": f.offset, "size": f.size, "recent": f.recent.order }));
            }
            let want_files: BTreeMap<String, Value> = serde_json::from_value(want["files"].clone()).unwrap();
            assert_eq!(got_files, want_files, "fase {i}: os arquivos");
        }
    }
}
