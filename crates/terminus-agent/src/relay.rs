//! O cliente do canal do correio: o `ask` e o `relayAddress` do
//! src/relay/mcp-server.cjs do Electron. Um pedido é uma linha JSON de ida
//! (`{v:1, op, args, who}`) e uma de volta; quem responde é o Terminus (o
//! Electron, ou o app novo pelo R1), que sabe de qual sessão veio pelo `who`.

use crate::js;
use serde_json::{Value, json};
use std::io::{ErrorKind, Read, Write};
use std::sync::mpsc;
use std::time::{Duration, Instant};

pub const WAIT: Duration = Duration::from_secs(15);
/// O `terminus_close` espera o terminal sair (até uns 20 s).
pub const WAIT_CLOSE: Duration = Duration::from_secs(45);

const LATE: &str = "o Terminus não respondeu a tempo";
const UNREADABLE: &str = "resposta ilegível do Terminus";
const NOT_OPEN: &str = "o Terminus não está aberto nesta máquina (abra o app para falar com as outras sessões)";
const CLOSED: &str = "o Terminus fechou a conexão";

fn env_var(name: &str) -> Option<String> {
    std::env::var_os(name).map(|v| v.to_string_lossy().into_owned())
}

fn env_nonempty(name: &str) -> Option<String> {
    env_var(name).filter(|v| !v.is_empty())
}

/// O canal: o `TERMINUS_RELAY`, ou a mesma conta do relay-host.mjs.
pub fn address() -> String {
    env_nonempty("TERMINUS_RELAY").unwrap_or_else(default_address)
}

/// O nome no pipe: cada unidade UTF-16 fora de `[A-Za-z0-9_.-]` vira `_`.
#[cfg_attr(unix, allow(dead_code))]
pub fn pipe_safe(name: &str) -> String {
    name.encode_utf16()
        .map(|u| match u {
            0x30..=0x39 | 0x41..=0x5A | 0x61..=0x7A | 0x5F | 0x2E | 0x2D => char::from(u as u8),
            _ => '_',
        })
        .collect()
}

#[cfg(windows)]
fn default_address() -> String {
    // o os.userInfo().username do Node é o GetUserNameW
    let user = sys::user_name().or_else(|| env_nonempty("USERNAME")).filter(|u| !u.is_empty()).unwrap_or_else(|| "u".into());
    format!(r"\\.\pipe\terminus-relay-{}", pipe_safe(&user))
}

#[cfg(unix)]
fn default_address() -> String {
    posix_join(&[&node_tmpdir(), &format!("terminus-{}", sys::uid()), "relay.sock"])
}

/// O `os.tmpdir()` do Node no Mac e no Linux (não o `temp_dir` do Rust, que no Mac pergunta ao sistema).
#[cfg(unix)]
fn node_tmpdir() -> String {
    let p = env_nonempty("TMPDIR").or_else(|| env_nonempty("TMP")).or_else(|| env_nonempty("TEMP")).unwrap_or_else(|| "/tmp".into());
    if p.len() > 1 && p.ends_with('/') { p[..p.len() - 1].to_owned() } else { p }
}

/// O `path.posix.join`: junta e normaliza (`//`, `.` e `..`).
#[cfg_attr(windows, allow(dead_code))]
pub fn posix_join(parts: &[&str]) -> String {
    let joined = parts.iter().filter(|p| !p.is_empty()).copied().collect::<Vec<_>>().join("/");
    if joined.is_empty() {
        return ".".into();
    }
    let absolute = joined.starts_with('/');
    let trailing = joined.ends_with('/');
    let mut out: Vec<&str> = Vec::new();
    for seg in joined.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                if out.last().is_some_and(|l| *l != "..") {
                    out.pop();
                } else if !absolute {
                    out.push("..");
                }
            }
            s => out.push(s),
        }
    }
    let mut s = out.join("/");
    if s.is_empty() {
        return if absolute { "/".into() } else if trailing { "./".into() } else { ".".into() };
    }
    if trailing {
        s.push('/');
    }
    if absolute { format!("/{s}") } else { s }
}

/// Quem pede: `{claudeSession, ppid, pid, cwd}`. Sem pasta atual, o erro do Node (o `process.cwd()` lança).
pub fn who() -> Result<Value, String> {
    let cwd = std::env::current_dir().map_err(|_| "ENOENT: no such file or directory, uv_cwd".to_string())?;
    let session = env_nonempty("CLAUDE_CODE_SESSION_ID").map_or(Value::Null, Value::String);
    Ok(json!({ "claudeSession": session, "ppid": sys::parent_pid(), "pid": std::process::id(), "cwd": cwd.to_string_lossy() }))
}

/// Um pedido ao Terminus: uma linha de ida, uma de volta. Volta o que ele
/// respondeu (qualquer JSON) ou `{error}`; `Err` só quando o Node lançaria.
pub fn ask(op: &str, args: &Value, address: &str, timeout: Duration) -> Result<Value, String> {
    let who = who()?;
    let line = format!("{}\n", js::stringify(&json!({ "v": 1, "op": op, "args": args, "who": who })));
    Ok(exchange(address.to_owned(), line.into_bytes(), timeout))
}

fn error(text: &str) -> Value {
    json!({ "error": text })
}

/// A ida e volta numa thread: passado o prazo, a resposta é o "não respondeu a
/// tempo" (a thread acaba quando o canal fechar a conexão).
pub fn exchange(address: String, line: Vec<u8>, timeout: Duration) -> Value {
    let deadline = Instant::now() + timeout;
    let (tx, rx) = mpsc::channel();
    let spawned = std::thread::Builder::new().name("terminus-ask".into()).spawn(move || {
        let _ = tx.send(talk(&address, &line, deadline));
    });
    if spawned.is_err() {
        return error(NOT_OPEN);
    }
    rx.recv_timeout(timeout).unwrap_or_else(|_| error(LATE))
}

fn talk(address: &str, line: &[u8], deadline: Instant) -> Value {
    let Ok(mut conn) = sys::connect(address, deadline) else { return error(NOT_OPEN) };
    if let Err(e) = conn.write_all(line).and_then(|()| conn.flush()) {
        return error(if late(&e) { LATE } else { NOT_OPEN });
    }
    let mut buf = Vec::new();
    let mut chunk = [0u8; 16 * 1024];
    loop {
        match conn.read(&mut chunk) {
            Ok(0) => return error(CLOSED),
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if let Some(i) = buf.iter().position(|&b| b == b'\n') {
                    return js::parse(&String::from_utf8_lossy(&buf[..i])).unwrap_or_else(|| error(UNREADABLE));
                }
            }
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(e) => return error(if late(&e) { LATE } else { NOT_OPEN }),
        }
    }
}

/// O prazo do soquete passou: é o "não respondeu a tempo", não o "não está aberto".
fn late(e: &std::io::Error) -> bool {
    matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut)
}

#[cfg(unix)]
mod sys {
    use std::os::unix::net::UnixStream;
    use std::time::{Duration, Instant};

    unsafe extern "C" {
        fn getuid() -> u32;
    }

    pub fn uid() -> u32 {
        // SAFETY: getuid não falha nem mexe em memória.
        unsafe { getuid() }
    }

    pub fn parent_pid() -> u32 {
        std::os::unix::process::parent_id()
    }

    pub fn connect(address: &str, deadline: Instant) -> std::io::Result<UnixStream> {
        let s = UnixStream::connect(address)?;
        // a thread não fica presa depois do prazo; a folga deixa quem espera vencer sempre
        let left = deadline.saturating_duration_since(Instant::now()) + Duration::from_secs(1);
        s.set_read_timeout(Some(left))?;
        s.set_write_timeout(Some(left))?;
        Ok(s)
    }
}

#[cfg(windows)]
mod sys {
    use std::ffi::c_void;
    use std::fs::{File, OpenOptions};
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::AsRawHandle;
    use std::time::{Duration, Instant};

    const ERROR_PIPE_BUSY: i32 = 231;
    const FILE_TYPE_PIPE: u32 = 3;
    const SECURITY_IDENTIFICATION: u32 = 1 << 16;
    const TH32CS_SNAPPROCESS: u32 = 2;
    const INVALID_HANDLE_VALUE: isize = -1;

    #[repr(C)]
    struct ProcessEntry32W {
        size: u32,
        usage: u32,
        pid: u32,
        default_heap_id: usize,
        module_id: u32,
        threads: u32,
        parent_pid: u32,
        pri_class_base: i32,
        flags: u32,
        exe_file: [u16; 260],
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetFileType(file: *mut c_void) -> u32;
        fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> *mut c_void;
        fn Process32FirstW(snapshot: *mut c_void, entry: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(snapshot: *mut c_void, entry: *mut ProcessEntry32W) -> i32;
        fn CloseHandle(handle: *mut c_void) -> i32;
    }

    #[link(name = "advapi32")]
    unsafe extern "system" {
        fn GetUserNameW(buffer: *mut u16, size: *mut u32) -> i32;
    }

    pub fn user_name() -> Option<String> {
        let mut buf = [0u16; 257];
        let mut len = buf.len() as u32;
        // SAFETY: o buffer é nosso; `len` diz o tamanho dele e volta com o usado (com o 0 do fim).
        if unsafe { GetUserNameW(buf.as_mut_ptr(), &mut len) } == 0 || len < 2 {
            return None;
        }
        Some(String::from_utf16_lossy(&buf[..len as usize - 1]))
    }

    /// O pai deste processo (o `process.ppid` do Node), pela lista do sistema.
    pub fn parent_pid() -> u32 {
        let me = std::process::id();
        // SAFETY: a lista é fechada no fim; a entrada é nossa, com o tamanho certo.
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap.is_null() || snap as isize == INVALID_HANDLE_VALUE {
                return 0;
            }
            let mut e: ProcessEntry32W = std::mem::zeroed();
            e.size = std::mem::size_of::<ProcessEntry32W>() as u32;
            let mut parent = 0;
            let mut ok = Process32FirstW(snap, &mut e) != 0;
            while ok {
                if e.pid == me {
                    parent = e.parent_pid;
                    break;
                }
                ok = Process32NextW(snap, &mut e) != 0;
            }
            CloseHandle(snap);
            parent
        }
    }

    /// O pipe nomeado; ocupado, tenta de novo até o prazo. Só um pipe serve
    /// (um arquivo com esse nome nunca é escrito), e o servidor só pode
    /// identificar quem conectou, não agir em nome dele.
    pub fn connect(address: &str, deadline: Instant) -> std::io::Result<File> {
        loop {
            match OpenOptions::new().read(true).write(true).security_qos_flags(SECURITY_IDENTIFICATION).open(address) {
                Ok(f) => {
                    // SAFETY: o handle é do arquivo que acabou de abrir.
                    if unsafe { GetFileType(f.as_raw_handle()) } != FILE_TYPE_PIPE {
                        return Err(std::io::Error::other("não é um pipe"));
                    }
                    return Ok(f);
                }
                Err(e) if e.raw_os_error() == Some(ERROR_PIPE_BUSY) && Instant::now() < deadline => std::thread::sleep(Duration::from_millis(20)),
                Err(e) => return Err(e),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_address_is_relay_hosts() {
        assert_eq!(pipe_safe("joão.silva-2_x"), "jo_o.silva-2_x");
        // fora do plano básico, duas unidades UTF-16: dois `_`, como no `replace` do JavaScript
        assert_eq!(pipe_safe("a😀b c"), "a__b_c");
        assert_eq!(posix_join(&["/var/folders/x/T", "terminus-501", "relay.sock"]), "/var/folders/x/T/terminus-501/relay.sock");
        assert_eq!(posix_join(&["/tmp//a/./b/..", "terminus-0", "relay.sock"]), "/tmp/a/terminus-0/relay.sock");
        assert_eq!(posix_join(&["rel/../../x", "y"]), "../x/y");
        assert_eq!(posix_join(&["/", ".."]), "/");
    }

    #[test]
    fn who_says_this_process() {
        let w = who().unwrap();
        assert_eq!(w["pid"], std::process::id());
        assert!(w["ppid"].as_u64().is_some_and(|p| p > 0), "{w}");
        assert_eq!(w["cwd"].as_str(), Some(&*std::env::current_dir().unwrap().to_string_lossy()));
        let keys: Vec<&String> = w.as_object().unwrap().keys().collect();
        assert_eq!(keys, ["claudeSession", "ppid", "pid", "cwd"]);
    }

    #[test]
    fn nobody_listening_is_terminus_not_open() {
        let address = if cfg!(windows) { format!(r"\\.\pipe\terminus-agent-test-nobody-{}", std::process::id()) } else { format!("/tmp/terminus-agent-test-nobody-{}.sock", std::process::id()) };
        let r = ask("terminus_peers", &json!({}), &address, Duration::from_secs(2)).unwrap();
        assert_eq!(r, json!({ "error": NOT_OPEN }));
    }

    #[cfg(unix)]
    #[test]
    fn one_line_there_and_one_back_over_a_unix_socket() {
        use std::io::BufRead;
        use std::os::unix::net::UnixListener;
        let dir = std::env::temp_dir().join(format!("terminus-agent-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let address = dir.join("relay.sock").to_string_lossy().into_owned();
        let _ = std::fs::remove_file(&address);
        let listener = UnixListener::bind(&address).unwrap();
        let server = std::thread::spawn(move || {
            let mut seen = Vec::new();
            for reply in ["{\"ok\":true,\"text\":\"ação\"}\n", "não é json\n", "", "late"] {
                let (mut c, _) = listener.accept().unwrap();
                let mut line = String::new();
                std::io::BufReader::new(&c).read_line(&mut line).unwrap();
                seen.push(line);
                if reply == "late" {
                    std::thread::sleep(Duration::from_millis(600));
                }
                let _ = c.write_all(reply.as_bytes());
            }
            seen
        });
        let args = json!({ "to": "@b", "message": "oi" });
        assert_eq!(ask("terminus_send", &args, &address, WAIT).unwrap(), json!({ "ok": true, "text": "ação" }));
        assert_eq!(ask("terminus_peers", &json!({}), &address, WAIT).unwrap(), json!({ "error": UNREADABLE }));
        assert_eq!(ask("terminus_inbox", &json!({}), &address, WAIT).unwrap(), json!({ "error": CLOSED }));
        assert_eq!(ask("terminus_inbox", &json!({}), &address, Duration::from_millis(200)).unwrap(), json!({ "error": LATE }));
        let seen = server.join().unwrap();
        let first: Value = serde_json::from_str(&seen[0]).unwrap();
        assert_eq!(first["v"], 1);
        assert_eq!(first["op"], "terminus_send");
        assert_eq!(first["args"], args);
        assert_eq!(first["who"]["pid"], std::process::id());
        assert!(seen[0].starts_with(r#"{"v":1,"op":"terminus_send","args":{"to":"@b","message":"oi"},"who":{"claudeSession":"#), "{}", seen[0]);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
