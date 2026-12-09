//! Terminus (R1): os arquivos grandes, que o `readTextFile`/`writeTextFile` do
//! app não alcançam (param em 1 MiB; o relay.json do Electron tem uns 3 MB).
//!
//! - `readRange(path, offset, bytes)`: um trecho, cortado na última quebra de
//!   linha (o livro-razão lido aos pedaços).
//! - `writeFileIf(path, text, expected)`: grava só se o arquivo ainda for o
//!   esperado (não existe; o tamanho e a hora de `fileInfo`; ou o sha256), por
//!   um arquivo temporário trocado no lugar, até 32 MiB, criando as pastas que
//!   faltam. Um escritor só por arquivo é a regra; a condição pega o resto.
//!
//! Só na pasta pessoal, como o resto do módulo `terminus`.

use herdr_shell::{HostError, HostModule, HostValue};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};

/// O maior trecho de uma vez.
const MAX_RANGE: u64 = 16 << 20;
/// O maior arquivo que se grava.
pub const MAX_WRITE: usize = 32 << 20;

pub fn register(m: HostModule) -> HostModule {
    m.async_function("readRange", |a| {
        let path = a.string(0)?.to_owned();
        let offset = a.number(1)?;
        if !(offset >= 0.0 && offset.is_finite()) {
            return Err(HostError::new("offset must be a number of bytes, 0 or more"));
        }
        let bytes = match a.get(2) {
            Some(HostValue::Number(n)) if *n >= 1.0 => (*n as u64).min(MAX_RANGE),
            _ => 1 << 20,
        };
        Ok(super::blocking(move || read_range(&path, offset as u64, bytes).map(|v| v.map(|v| crate::mods::to_host(&v)).unwrap_or(HostValue::Null))))
    })
    .async_function("writeFileIf", |a| {
        let path = a.string(0)?.to_owned();
        let text = a.string(1)?;
        if text.len() > MAX_WRITE {
            return Err(HostError::new(format!("the text has {} bytes; at most {MAX_WRITE}", text.len())));
        }
        let text = text.to_owned();
        let expected = Expected::from_host(a.get(2))?;
        Ok(super::blocking(move || write_file_if(&path, &text, &expected).map(|v| crate::mods::to_host(&v))))
    })
}

/// De `offset`, até `bytes`, cortado depois da última quebra de linha: a linha
/// que ainda se escreve fica para a próxima leitura. Uma linha maior que
/// `bytes` vem cortada (os primeiros `bytes`). `next` é de onde ler depois;
/// `size` menor que `offset` diz que o arquivo encolheu (recomeçar).
pub fn read_range(path: &str, offset: u64, bytes: u64) -> Result<Option<Value>, String> {
    let path = super::in_home(path)?;
    let mut file = match std::fs::File::open(&path) {
        Ok(f) => f,
        Err(e) if super::missing(&e) => return Ok(None),
        Err(e) => return Err(format!("{}: {e}", path.display())),
    };
    let size = file.metadata().map_err(|e| e.to_string())?.len();
    if offset >= size {
        return Ok(Some(json!({ "text": "", "next": offset, "size": size })));
    }
    file.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    let mut buf = Vec::with_capacity(bytes.min(size - offset) as usize);
    (&mut file).take(bytes).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    let end = match buf.iter().rposition(|&b| b == b'\n') {
        Some(i) => i + 1,
        None if buf.len() as u64 == bytes => buf.len(),
        None => 0,
    };
    Ok(Some(json!({ "text": String::from_utf8_lossy(&buf[..end]), "next": offset + end as u64, "size": size })))
}

/// O que o arquivo tem de ser para a gravação valer.
#[derive(Debug)]
pub enum Expected {
    /// Ainda não existe (criar).
    Missing,
    /// O tamanho e a hora (milissegundos), como `fileInfo` os dá.
    Stat { size: u64, mtime: u64 },
    /// O sha256 do conteúdo, em hexadecimal.
    Sha256(String),
}

impl Expected {
    fn from_host(v: Option<&HostValue>) -> Result<Self, HostError> {
        let wrong = || HostError::new("expected must be null, { size, mtime } or { sha256 }");
        match v.map(crate::mods::from_host) {
            None | Some(Value::Null) => Ok(Self::Missing),
            Some(Value::Object(o)) => {
                if let Some(hash) = o.get("sha256") {
                    return hash.as_str().filter(|h| h.len() == 64).map(|h| Self::Sha256(h.to_ascii_lowercase())).ok_or_else(wrong);
                }
                match (o.get("size").and_then(Value::as_u64), o.get("mtime").and_then(Value::as_u64)) {
                    (Some(size), Some(mtime)) => Ok(Self::Stat { size, mtime }),
                    _ => Err(wrong()),
                }
            }
            Some(_) => Err(wrong()),
        }
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn sha256(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
}

/// Um caminho em que se pode gravar: absoluto, sem `..`, e dentro da pasta
/// pessoal pela parte que já existe (resolvida, com os atalhos).
pub fn writable(path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path);
    if !p.is_absolute() || p.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(format!("{path}: an absolute path without `..` is needed"));
    }
    let home = std::env::home_dir().ok_or("no home folder")?;
    let home = home.canonicalize().unwrap_or(home);
    let mut probe: &Path = &p;
    loop {
        if let Ok(real) = probe.canonicalize() {
            return if real.starts_with(&home) { Ok(p) } else { Err(format!("{} is outside the home folder", p.display())) };
        }
        probe = probe.parent().ok_or_else(|| format!("{} is outside the home folder", p.display()))?;
    }
}

fn current(path: &Path) -> Result<Option<(u64, u64)>, String> {
    match std::fs::metadata(path) {
        Ok(meta) => Ok(Some(super::info(&meta))),
        Err(e) if super::missing(&e) => Ok(None),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

fn still(path: &Path, expected: &Expected) -> Result<bool, String> {
    Ok(match expected {
        Expected::Missing => current(path)?.is_none(),
        Expected::Stat { size, mtime } => current(path)? == Some((*size, *mtime)),
        Expected::Sha256(hash) => match std::fs::read(path) {
            Ok(bytes) => sha256(&bytes) == *hash,
            Err(e) if super::missing(&e) => false,
            Err(e) => return Err(format!("{}: {e}", path.display())),
        },
    })
}

fn stale(path: &Path) -> Result<Value, String> {
    let now = current(path)?.map(|(size, mtime)| json!({ "size": size, "mtime": mtime }));
    Ok(json!({ "stale": true, "current": now }))
}

/// No Windows, um leitor (antivírus, indexador) pode segurar o arquivo por um instante.
fn rename_retrying(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut tries = 0;
    loop {
        match std::fs::rename(from, to) {
            Err(_) if tries < 10 => {
                tries += 1;
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            r => return r,
        }
    }
}

pub fn write_file_if(path: &str, text: &str, expected: &Expected) -> Result<Value, String> {
    if text.len() > MAX_WRITE {
        return Err(format!("the text has {} bytes; at most {MAX_WRITE}", text.len()));
    }
    let path = writable(path)?;
    let (Some(dir), Some(name)) = (path.parent(), path.file_name()) else { return Err(format!("{}: no file name", path.display())) };
    if !still(&path, expected)? {
        return stale(&path);
    }
    std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or_default();
    let tmp = dir.join(format!(".{}.{}-{stamp}.tmp", name.to_string_lossy(), std::process::id()));
    let result = (|| -> Result<Value, String> {
        let fail = |e: std::io::Error| format!("{}: {e}", tmp.display());
        let mut f = std::fs::OpenOptions::new().write(true).create_new(true).open(&tmp).map_err(fail)?;
        f.write_all(text.as_bytes()).map_err(fail)?;
        f.sync_all().map_err(fail)?;
        drop(f);
        // a condição de novo, logo antes da troca: o que mudou enquanto se escrevia também conta
        if !still(&path, expected)? {
            return stale(&path);
        }
        rename_retrying(&tmp, &path).map_err(|e| format!("{}: {e}", path.display()))?;
        let (size, mtime) = current(&path)?.ok_or_else(|| format!("{}: gone after the write", path.display()))?;
        Ok(json!({ "ok": true, "size": size, "mtime": mtime, "sha256": sha256(text.as_bytes()) }))
    })();
    // trocado, o temporário já não existe; recusado ou com erro, ele sai
    let _ = std::fs::remove_file(&tmp);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    static N: AtomicUsize = AtomicUsize::new(0);

    fn scratch() -> PathBuf {
        let n = N.fetch_add(1, Ordering::SeqCst);
        std::env::home_dir().unwrap().join(format!(".terminus-r1-files-{}-{n}", std::process::id()))
    }

    #[test]
    fn write_file_if_creates_checks_and_refuses_what_changed() {
        let dir = scratch();
        // pastas que ainda não existem
        let file = dir.join("a").join("b").join("relay.json");
        let path = file.to_str().unwrap();
        let made = write_file_if(path, "um", &Expected::Missing).unwrap();
        assert_eq!(made["ok"], true, "{made}");
        assert_eq!(made["size"], 2);
        // criar de novo: já existe, nada muda
        let again = write_file_if(path, "dois", &Expected::Missing).unwrap();
        assert_eq!(again["stale"], true);
        assert_eq!(again["current"]["size"], 2);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "um");
        // pelo tamanho e a hora de agora
        let stat = Expected::Stat { size: made["size"].as_u64().unwrap(), mtime: made["mtime"].as_u64().unwrap() };
        let second = write_file_if(path, "dois!", &stat).unwrap();
        assert_eq!(second["ok"], true, "{second}");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "dois!");
        // a mesma condição, agora velha
        assert_eq!(write_file_if(path, "três", &stat).unwrap()["stale"], true);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "dois!");
        // pelo sha256, com 3 MB (o tamanho do relay.json do Electron)
        let by_hash = Expected::Sha256(second["sha256"].as_str().unwrap().to_owned());
        assert_eq!(second["sha256"].as_str().unwrap(), sha256(b"dois!"));
        let big = "x".repeat(3 << 20);
        let third = write_file_if(path, &big, &by_hash).unwrap();
        assert_eq!(third["ok"], true, "{third}");
        assert_eq!(third["size"], 3 << 20);
        assert_eq!(std::fs::read_to_string(&file).unwrap().len(), 3 << 20);
        assert_eq!(write_file_if(path, "quatro", &by_hash).unwrap()["stale"], true);
        // nenhum temporário sobrou
        assert_eq!(std::fs::read_dir(file.parent().unwrap()).unwrap().count(), 1);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn write_file_if_stays_in_the_home_folder_and_under_its_limit() {
        let dir = scratch();
        let up = format!("{}{}..{}x.json", dir.display(), std::path::MAIN_SEPARATOR, std::path::MAIN_SEPARATOR);
        assert!(write_file_if(&up, "x", &Expected::Missing).is_err());
        #[cfg(windows)]
        let outside = "C:\\terminus-r1-outside.json";
        #[cfg(unix)]
        let outside = "/terminus-r1-outside.json";
        assert!(write_file_if(outside, "x", &Expected::Missing).is_err());
        assert!(write_file_if("relativo.json", "x", &Expected::Missing).is_err());
        let too_big = "x".repeat(MAX_WRITE + 1);
        assert!(write_file_if(dir.join("big.json").to_str().unwrap(), &too_big, &Expected::Missing).is_err());
        assert!(!dir.exists());
    }

    #[test]
    fn expected_comes_from_the_mod_as_null_stat_or_hash() {
        let host = |v: Value| crate::mods::to_host(&v);
        assert!(matches!(Expected::from_host(None), Ok(Expected::Missing)));
        assert!(matches!(Expected::from_host(Some(&HostValue::Null)), Ok(Expected::Missing)));
        assert!(matches!(Expected::from_host(Some(&host(json!({ "size": 3, "mtime": 1765300000123u64 })))), Ok(Expected::Stat { size: 3, mtime: 1765300000123 })));
        let hash = "A".repeat(64);
        assert!(matches!(Expected::from_host(Some(&host(json!({ "sha256": hash })))), Ok(Expected::Sha256(h)) if h == "a".repeat(64)));
        assert!(Expected::from_host(Some(&host(json!({ "sha256": "curto" })))).is_err());
        assert!(Expected::from_host(Some(&host(json!("texto")))).is_err());
    }

    #[test]
    fn read_range_ends_at_a_line_and_says_where_to_go_on() {
        let dir = scratch();
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("t.jsonl");
        std::fs::write(&file, "linha 1\nlinha 2\nmeia").unwrap();
        let path = file.to_str().unwrap();
        let all = read_range(path, 0, 1 << 20).unwrap().unwrap();
        assert_eq!(all, json!({ "text": "linha 1\nlinha 2\n", "next": 16, "size": 20 }));
        // a linha que ainda se escreve fica para depois
        assert_eq!(read_range(path, 16, 1 << 20).unwrap().unwrap()["text"], "");
        assert_eq!(read_range(path, 16, 1 << 20).unwrap().unwrap()["next"], 16);
        // pelo meio: do 8, só a segunda
        assert_eq!(read_range(path, 8, 1 << 20).unwrap().unwrap()["text"], "linha 2\n");
        // uma linha maior que o trecho vem cortada
        assert_eq!(read_range(path, 0, 4).unwrap().unwrap(), json!({ "text": "linh", "next": 4, "size": 20 }));
        // passou do fim: nada, e o tamanho diz que encolheu
        assert_eq!(read_range(path, 100, 10).unwrap().unwrap(), json!({ "text": "", "next": 100, "size": 20 }));
        assert_eq!(read_range(dir.join("nada").to_str().unwrap(), 0, 10).unwrap(), None);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
