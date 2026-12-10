//! Terminus (R1): os processos e os programas.
//!
//! - `processTree(pids)`: o pai, o executável e o início de cada um (o correio
//!   sobe a cadeia de pais para achar a sessão que abriu o servidor MCP; no
//!   Electron isso era um PowerShell de 300 ms ou mais a cada pedido).
//! - `processList()`: todos os processos, com o executável (achar o Terminus em
//!   Electron rodando, por exemplo).
//! - `runWithInput(cmd, args, o)`: um programa com entrada, ambiente e
//!   variáveis tiradas (o `claude -p` do Maestro recebe o pedido pela entrada e
//!   sem `CLAUDECODE`/`CLAUDE_CODE_*`). O `exec` do app não tem entrada nem
//!   ambiente.
//! - `coreCall(method, params)`: uma chamada JSON-RPC ao núcleo pelo
//!   `tm connect` (o `terminal.run` com `env`, que a linha de comando não tem).
//! - `whoami()`: o usuário, o uid e a pasta temporária, com que o Electron dá
//!   nome ao canal do correio.

use herdr_shell::{HostError, HostModule, HostValue};
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// O prazo de um programa, se o mod não disser (o mesmo do `exec`).
const RUN_LIMIT: Duration = Duration::from_secs(30);
const RUN_MAX: Duration = Duration::from_secs(600);
/// A saída guardada de cada canal (o resto é lido e descartado).
const RUN_OUTPUT: u64 = 8 << 20;
const CORE_LIMIT: Duration = Duration::from_secs(30);
/// As variáveis de pasta que o mod usa para achar as pastas do Electron (lib/paths.js).
const FOLDER_VARS: &[&str] = &[
    "LOCALAPPDATA",
    "APPDATA",
    "XDG_STATE_HOME",
    "XDG_CONFIG_HOME",
    "CLAUDE_CONFIG_DIR",
    "TERMINUS_DATA_DIR",
    "TERMINUS_STATE_DIR",
    "ZNOTCH_DATA_DIR",
    "ZNOTCH_STATE_DIR",
];

pub fn register(m: HostModule) -> HostModule {
    m.async_function("processTree", |a| {
        let pids = pids(a.get(0));
        Ok(super::blocking(move || Ok(crate::mods::to_host(&process_tree(&pids)))))
    })
    .async_function("processList", |_| Ok(super::blocking(|| Ok(crate::mods::to_host(&Value::Array(process_list()))))))
    .async_function("runWithInput", |a| {
        let cmd = a.string(0)?.to_owned();
        let args = strings(a.get(1));
        let options = RunOptions::from_host(a.get(2))?;
        Ok(super::blocking(move || run_with_input(&cmd, &args, options).map(|v| crate::mods::to_host(&v))))
    })
    .async_function("coreCall", |a| {
        let method = a.string(0)?.to_owned();
        let params = a.get(1).map(crate::mods::from_host).unwrap_or(Value::Null);
        Ok(super::blocking(move || core_call(&method, &params).map(|v| crate::mods::to_host(&v))))
    })
    .function("whoami", |_| Ok(crate::mods::to_host(&whoami())))
}

fn pids(v: Option<&HostValue>) -> Vec<u32> {
    v.and_then(HostValue::as_array).map(|a| a.iter().filter_map(HostValue::as_number).filter(|n| *n >= 0.0 && n.fract() == 0.0).map(|n| n as u32).collect()).unwrap_or_default()
}

fn strings(v: Option<&HostValue>) -> Vec<String> {
    v.and_then(HostValue::as_array).map(|a| a.iter().filter_map(|s| s.as_str().map(str::to_owned)).collect()).unwrap_or_default()
}

// ── os processos ──

pub fn process_tree(pids: &[u32]) -> Value {
    let rows = os::snapshot();
    let mut out = serde_json::Map::new();
    for &pid in pids {
        let row = (pid != 0).then(|| rows.iter().find(|r| r.pid == pid)).flatten();
        let open = if pid == 0 { None } else { os::open(pid) };
        // o que não se abre (de outro usuário, do sistema) mas está na foto ainda roda
        let alive = open.as_ref().map_or(row.is_some(), |o| o.alive);
        let exe = open.as_ref().and_then(|o| o.exe.clone()).or_else(|| row.map(|r| r.name.clone()));
        let ppid = row.map(|r| r.ppid).filter(|p| *p != 0);
        let start = open.and_then(|o| o.start);
        out.insert(pid.to_string(), json!({ "ppid": ppid, "exe": exe, "start": start, "alive": alive }));
    }
    Value::Object(out)
}

pub fn process_list() -> Vec<Value> {
    os::snapshot()
        .into_iter()
        .map(|r| {
            let exe = os::exe(r.pid).unwrap_or_else(|| r.name.clone());
            json!({ "pid": r.pid, "ppid": r.ppid, "name": r.name, "exe": exe })
        })
        .collect()
}

/// Um processo na foto de todos: o pid, o pai e o nome do executável.
pub struct Row {
    pub pid: u32,
    pub ppid: u32,
    pub name: String,
}

/// O que só o processo aberto diz.
pub struct Open {
    pub alive: bool,
    /// Um marco do início, por sistema: igual = o mesmo processo (o pid pode voltar em outro).
    pub start: Option<String>,
    pub exe: Option<String>,
}

#[cfg(windows)]
mod os {
    use super::{Open, Row};
    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, INVALID_HANDLE_VALUE, STILL_ACTIVE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, GetProcessTimes, OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW};

    pub fn snapshot() -> Vec<Row> {
        let mut out = Vec::new();
        // SAFETY: uma foto que abrimos e fechamos aqui; a entrada é nossa, com o dwSize certo.
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap == INVALID_HANDLE_VALUE {
                return out;
            }
            let mut e: PROCESSENTRY32W = std::mem::zeroed();
            e.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut ok = Process32FirstW(snap, &mut e) != 0;
            while ok {
                let len = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
                out.push(Row { pid: e.th32ProcessID, ppid: e.th32ParentProcessID, name: String::from_utf16_lossy(&e.szExeFile[..len]) });
                ok = Process32NextW(snap, &mut e) != 0;
            }
            CloseHandle(snap);
        }
        out
    }

    fn image(h: HANDLE) -> Option<String> {
        let mut buf = [0u16; 1024];
        let mut len = buf.len() as u32;
        // SAFETY: o buffer é nosso; `len` diz o tamanho dele e volta com o usado.
        (unsafe { QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut len) } != 0).then(|| String::from_utf16_lossy(&buf[..len as usize]))
    }

    pub fn open(pid: u32) -> Option<Open> {
        // SAFETY: um handle que abrimos e fechamos aqui; as saídas são nossas.
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return None;
            }
            let mut code = 0u32;
            let alive = GetExitCodeProcess(h, &mut code) != 0 && code == STILL_ACTIVE as u32;
            let zero = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
            let (mut created, mut exited, mut kernel, mut user) = (zero, zero, zero, zero);
            // o FILETIME do início, como em ~/.claude/sessions e no `processes`
            let start = (GetProcessTimes(h, &mut created, &mut exited, &mut kernel, &mut user) != 0)
                .then(|| ((u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime)).to_string());
            let exe = image(h);
            CloseHandle(h);
            Some(Open { alive, start, exe })
        }
    }

    pub fn exe(pid: u32) -> Option<String> {
        if pid == 0 {
            return None;
        }
        // SAFETY: um handle que abrimos e fechamos aqui.
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return None;
            }
            let exe = image(h);
            CloseHandle(h);
            exe
        }
    }
}

#[cfg(target_os = "linux")]
mod os {
    use super::{Open, Row};

    /// De /proc/<pid>/stat: o estado, o pai, o início (em tiques desde o boot) e o nome.
    fn stat(pid: u32) -> Option<(char, u32, u64, String)> {
        let s = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
        // o nome vem entre parênteses e pode ter espaços e parênteses: vale o último `)`
        let (open, close) = (s.find('(')?, s.rfind(')')?);
        let name = s.get(open + 1..close)?.to_owned();
        let rest: Vec<&str> = s.get(close + 1..)?.split_whitespace().collect();
        // rest[0] é o campo 3 (estado); o 4 é o pai; o 22 é o início
        let state = rest.first()?.chars().next()?;
        let ppid = rest.get(1)?.parse().ok()?;
        let start = rest.get(19)?.parse().ok()?;
        Some((state, ppid, start, name))
    }

    pub fn snapshot() -> Vec<Row> {
        let Ok(dir) = std::fs::read_dir("/proc") else { return Vec::new() };
        dir.flatten()
            .filter_map(|e| e.file_name().to_str()?.parse::<u32>().ok())
            .filter_map(|pid| stat(pid).filter(|s| s.0 != 'Z' && s.0 != 'X').map(|(_, ppid, _, name)| Row { pid, ppid, name }))
            .collect()
    }

    pub fn exe(pid: u32) -> Option<String> {
        std::fs::read_link(format!("/proc/{pid}/exe")).ok().map(|p| p.to_string_lossy().into_owned())
    }

    pub fn open(pid: u32) -> Option<Open> {
        let (state, _, start, _) = stat(pid)?;
        Some(Open { alive: state != 'Z' && state != 'X', start: Some(start.to_string()), exe: exe(pid) })
    }
}

#[cfg(target_os = "macos")]
mod os {
    use super::{Open, Row};

    /// Um processo zumbi (saiu, o pai ainda não colheu).
    const SZOMB: u32 = 5;

    fn bsd(pid: u32) -> Option<libc::proc_bsdinfo> {
        let pid = i32::try_from(pid).ok().filter(|p| *p > 0)?;
        let mut info = std::mem::MaybeUninit::<libc::proc_bsdinfo>::zeroed();
        let size = std::mem::size_of::<libc::proc_bsdinfo>() as i32;
        // SAFETY: o núcleo escreve um registro de tamanho fixo; o parcial é recusado.
        let read = unsafe { libc::proc_pidinfo(pid, libc::PROC_PIDTBSDINFO, 0, info.as_mut_ptr().cast(), size) };
        // SAFETY: lido por inteiro.
        (read == size).then(|| unsafe { info.assume_init() })
    }

    fn name(info: &libc::proc_bsdinfo) -> String {
        let text = |chars: &[libc::c_char]| {
            let bytes: Vec<u8> = chars.iter().take_while(|c| **c != 0).map(|c| *c as u8).collect();
            String::from_utf8_lossy(&bytes).into_owned()
        };
        let long = text(&info.pbi_name[..]);
        if long.is_empty() { text(&info.pbi_comm[..]) } else { long }
    }

    pub fn snapshot() -> Vec<Row> {
        // SAFETY: sem buffer, só pergunta quantos são.
        let count = unsafe { libc::proc_listallpids(std::ptr::null_mut(), 0) };
        if count <= 0 {
            return Vec::new();
        }
        let mut pids = vec![0 as libc::pid_t; count as usize + 64];
        let bytes = (pids.len() * std::mem::size_of::<libc::pid_t>()) as libc::c_int;
        // SAFETY: o buffer é nosso e `bytes` é o tamanho dele.
        let n = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast(), bytes) };
        if n <= 0 {
            return Vec::new();
        }
        pids.truncate(n as usize);
        pids.into_iter()
            .filter(|p| *p > 0)
            .filter_map(|p| bsd(p as u32).filter(|i| i.pbi_status != SZOMB).map(|i| Row { pid: p as u32, ppid: i.pbi_ppid, name: name(&i) }))
            .collect()
    }

    pub fn exe(pid: u32) -> Option<String> {
        let pid = i32::try_from(pid).ok().filter(|p| *p > 0)?;
        let mut buf = vec![0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
        // SAFETY: o buffer é nosso e o tamanho vai junto.
        let n = unsafe { libc::proc_pidpath(pid, buf.as_mut_ptr().cast(), buf.len() as u32) };
        (n > 0).then(|| String::from_utf8_lossy(&buf[..n as usize]).into_owned())
    }

    pub fn open(pid: u32) -> Option<Open> {
        let info = bsd(pid)?;
        // o início em microssegundos desde 1970
        let start = info.pbi_start_tvsec.saturating_mul(1_000_000).saturating_add(info.pbi_start_tvusec);
        Some(Open { alive: info.pbi_status != SZOMB, start: Some(start.to_string()), exe: exe(pid) })
    }
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
mod os {
    use super::{Open, Row};
    pub fn snapshot() -> Vec<Row> {
        Vec::new()
    }
    pub fn exe(_: u32) -> Option<String> {
        None
    }
    pub fn open(_: u32) -> Option<Open> {
        None
    }
}

// ── rodar um programa ──

pub struct RunOptions {
    pub input: Option<String>,
    pub cwd: Option<String>,
    pub env: Vec<(String, String)>,
    pub unset: Vec<String>,
    pub limit: Duration,
}

impl RunOptions {
    fn from_host(v: Option<&HostValue>) -> Result<Self, HostError> {
        let o = v.map(crate::mods::from_host).unwrap_or(Value::Null);
        if !(o.is_null() || o.is_object()) {
            return Err(HostError::new("the options must be an object"));
        }
        let text = |k: &str| o.get(k).and_then(Value::as_str).map(str::to_owned);
        let env = o.get("env").and_then(Value::as_object).map(|m| m.iter().filter_map(|(k, v)| v.as_str().map(|v| (k.clone(), v.to_owned()))).collect()).unwrap_or_default();
        let unset = o.get("unset").and_then(Value::as_array).map(|a| a.iter().filter_map(|s| s.as_str().map(str::to_owned)).collect()).unwrap_or_default();
        let limit = match o.get("timeout") {
            None | Some(Value::Null) => RUN_LIMIT,
            Some(v) => match v.as_f64() {
                Some(ms) if ms.is_finite() && ms > 0.0 => Duration::from_secs_f64(ms.min(RUN_MAX.as_millis() as f64) / 1000.0),
                _ => return Err(HostError::new("timeout must be a positive number of milliseconds")),
            },
        };
        Ok(Self { input: text("input"), cwd: text("cwd"), env, unset, limit })
    }
}

/// Os nomes do ambiente do app que `unset` tira: o nome inteiro, ou um prefixo
/// com `*` no fim (`CLAUDE_CODE_*`). No Windows, sem diferença de maiúsculas.
fn unset_names(patterns: &[String]) -> Vec<std::ffi::OsString> {
    let fold = |s: &str| if cfg!(windows) { s.to_ascii_uppercase() } else { s.to_owned() };
    let patterns: Vec<String> = patterns.iter().map(|p| fold(p)).collect();
    let mut out: Vec<std::ffi::OsString> = patterns.iter().filter(|p| !p.ends_with('*')).map(|p| std::ffi::OsString::from(p.clone())).collect();
    for (name, _) in std::env::vars_os() {
        let Some(text) = name.to_str() else { continue };
        let text = fold(text);
        if patterns.iter().any(|p| p.strip_suffix('*').is_some_and(|prefix| text.starts_with(prefix))) {
            out.push(name);
        }
    }
    out
}

pub fn run_with_input(cmd: &str, args: &[String], o: RunOptions) -> Result<Value, String> {
    let mut c = crate::spawn::detached_command(cmd);
    c.args(args).current_dir(o.cwd.map(PathBuf::from).or_else(std::env::home_dir).unwrap_or_else(|| PathBuf::from(".")));
    for name in unset_names(&o.unset) {
        c.env_remove(name);
    }
    for (k, v) in &o.env {
        c.env(k, v);
    }
    let (code, stdout, stderr) = run_child(c, o.input.map(String::into_bytes), o.limit, cmd)?;
    Ok(json!({ "code": code, "stdout": stdout, "stderr": stderr }))
}

/// Roda `c` até o fim ou o prazo, com a entrada dada (fechada depois) e as duas saídas.
fn run_child(mut c: Command, input: Option<Vec<u8>>, limit: Duration, what: &str) -> Result<(i32, String, String), String> {
    c.stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(|e| format!("não consegui rodar {what}: {e}"))?;
    if let (Some(bytes), Some(mut stdin)) = (input, child.stdin.take()) {
        // numa thread: um programa que escreve antes de ler não trava a entrada; ao fim, o EOF
        std::thread::spawn(move || {
            let _ = stdin.write_all(&bytes);
        });
    }
    let drain = |r: Box<dyn Read + Send>| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let mut r = r;
            let _ = (&mut r).take(RUN_OUTPUT).read_to_end(&mut buf);
            let _ = std::io::copy(&mut r, &mut std::io::sink());
            String::from_utf8_lossy(&buf).into_owned()
        })
    };
    let out = drain(Box::new(child.stdout.take().expect("piped stdout")));
    let err = drain(Box::new(child.stderr.take().expect("piped stderr")));
    let start = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break s,
            Ok(None) if start.elapsed() > limit => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{what} passou de {} s e foi parado", limit.as_secs_f64()));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(10)),
            Err(e) => return Err(e.to_string()),
        }
    };
    Ok((status.code().unwrap_or(-1), out.join().unwrap_or_default(), err.join().unwrap_or_default()))
}

// ── o núcleo ──

/// A linha do pedido ao núcleo (JSON-RPC, id 1).
fn core_request(method: &str, params: &Value) -> String {
    let params = if params.is_null() { json!({}) } else { params.clone() };
    format!("{}\n", json!({ "id": 1, "method": method, "params": params }))
}

/// A resposta de id 1 na saída do `tm connect`: o `result`, ou a mensagem do erro do núcleo.
fn core_reply(stdout: &str) -> Option<Result<Value, String>> {
    for line in stdout.lines() {
        let Ok(v) = serde_json::from_str::<Value>(line.trim()) else { continue };
        if v.get("id") != Some(&json!(1)) {
            continue;
        }
        if let Some(e) = v.get("error") {
            return Some(Err(e.get("message").and_then(Value::as_str).map(str::to_owned).unwrap_or_else(|| e.to_string())));
        }
        return Some(Ok(v.get("result").cloned().unwrap_or(Value::Null)));
    }
    None
}

pub fn core_call(method: &str, params: &Value) -> Result<Value, String> {
    let mut c = crate::core_bin::command();
    c.arg("connect");
    let (code, stdout, stderr) = run_child(c, Some(core_request(method, params).into_bytes()), CORE_LIMIT, "tm connect")?;
    core_reply(&stdout).unwrap_or_else(|| Err(format!("o núcleo não respondeu a {method} (tm connect saiu com {code}: {})", stderr.trim())))
}

// ── quem roda o app ──

/// O nome no canal do Electron: `name.replace(/[^\w.-]/g, '_')`, que no
/// JavaScript olha cada unidade UTF-16 (um emoji vira dois `_`). Só o Windows
/// põe o nome no canal; o teste a confere em todos.
#[cfg_attr(not(windows), allow(dead_code))]
fn pipe_safe(name: &str) -> String {
    name.encode_utf16()
        .map(|u| match u {
            0x30..=0x39 | 0x41..=0x5A | 0x61..=0x7A | 0x5F | 0x2E | 0x2D => char::from(u as u8),
            _ => '_',
        })
        .collect()
}

fn env_nonempty(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.is_empty())
}

/// A pasta temporária como o Node a dá (`os.tmpdir()`), que o Electron usa no endereço do canal.
fn node_tmpdir() -> String {
    if cfg!(windows) {
        let p = env_nonempty("TEMP")
            .or_else(|| env_nonempty("TMP"))
            .unwrap_or_else(|| format!("{}\\temp", env_nonempty("SystemRoot").or_else(|| env_nonempty("windir")).unwrap_or_default()));
        if p.len() > 1 && p.ends_with('\\') && !p.ends_with(":\\") { p[..p.len() - 1].to_owned() } else { p }
    } else {
        let p = env_nonempty("TMPDIR").or_else(|| env_nonempty("TMP")).or_else(|| env_nonempty("TEMP")).unwrap_or_else(|| "/tmp".into());
        if p.len() > 1 && p.ends_with('/') { p[..p.len() - 1].to_owned() } else { p }
    }
}

#[cfg(windows)]
fn system_user() -> Option<String> {
    use windows_sys::Win32::System::WindowsProgramming::GetUserNameW;
    let mut buf = [0u16; 257];
    let mut len = buf.len() as u32;
    // SAFETY: o buffer é nosso; `len` diz o tamanho dele e volta com o usado (com o 0 do fim).
    if unsafe { GetUserNameW(buf.as_mut_ptr(), &mut len) } == 0 || len < 2 {
        return None;
    }
    Some(String::from_utf16_lossy(&buf[..len as usize - 1]))
}

/// O usuário, o uid e o endereço do canal do Electron (a conta do `relayAddress` do relay-host.mjs).
#[cfg(windows)]
fn identity(_tmpdir: &str) -> (String, Option<u32>, String) {
    // o que o Node dá em os.userInfo().username (GetUserNameW); o USERNAME, na falta dele
    let user = system_user().or_else(|| env_nonempty("USERNAME")).unwrap_or_default();
    let relay = format!(r"\\.\pipe\terminus-relay-{}", pipe_safe(if user.is_empty() { "u" } else { &user }));
    (user, None, relay)
}

#[cfg(unix)]
fn identity(tmpdir: &str) -> (String, Option<u32>, String) {
    // SAFETY: getuid não falha.
    let uid = unsafe { libc::getuid() };
    let user = env_nonempty("USER").or_else(|| env_nonempty("LOGNAME")).unwrap_or_else(|| uid.to_string());
    let relay = format!("{tmpdir}/terminus-{uid}/relay.sock").replace("//", "/");
    (user, Some(uid), relay)
}

pub fn whoami() -> Value {
    let tmpdir = node_tmpdir();
    let (user, uid, relay) = identity(&tmpdir);
    let env: serde_json::Map<String, Value> = FOLDER_VARS.iter().filter_map(|k| env_nonempty(k).map(|v| ((*k).to_owned(), Value::String(v)))).collect();
    json!({ "user": user, "uid": uid, "tmpdir": tmpdir, "relay": relay, "env": env })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn this_process_has_a_parent_an_exe_and_a_start_and_pid_zero_is_nothing() {
        let me = std::process::id();
        let tree = process_tree(&[me, 0]);
        let mine = &tree[me.to_string()];
        assert_eq!(mine["alive"], true);
        assert!(mine["ppid"].as_u64().is_some_and(|p| p > 0), "{mine}");
        let own = std::env::current_exe().unwrap();
        let stem = own.file_stem().unwrap().to_string_lossy().to_lowercase();
        assert!(mine["exe"].as_str().unwrap().to_lowercase().contains(&stem), "{mine}");
        #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
        assert!(mine["start"].as_str().is_some_and(|s| !s.is_empty()), "{mine}");
        assert_eq!(tree["0"], json!({ "ppid": null, "exe": null, "start": null, "alive": false }));
        // a lista tem este processo, com o mesmo pai
        let list = process_list();
        let row = list.iter().find(|r| r["pid"] == me).expect("this process in the list");
        assert_eq!(row["ppid"], mine["ppid"]);
        assert!(row["exe"].as_str().unwrap().to_lowercase().contains(&stem));
    }

    #[test]
    fn a_process_that_ended_is_not_alive() {
        // o filho espera a entrada: dá para ler o início dele vivo; fechada a entrada, ele sai
        #[cfg(windows)]
        let mut child = Command::new(format!("{}\\System32\\cmd.exe", std::env::var("SystemRoot").unwrap())).args(["/d", "/c", "set /p x="]).stdin(Stdio::piped()).spawn().unwrap();
        #[cfg(unix)]
        let mut child = Command::new("/bin/sh").args(["-c", "read x"]).stdin(Stdio::piped()).spawn().unwrap();
        let pid = child.id();
        let before = process_tree(&[pid])[pid.to_string()].clone();
        assert_eq!(before["alive"], true, "{before}");
        drop(child.stdin.take());
        child.wait().unwrap();
        drop(child);
        let after = process_tree(&[pid])[pid.to_string()].clone();
        // o Windows reaproveita logo o pid de quem saiu (os testes rodam juntos e abrem processos): vivo, só se for outro
        assert!(after["alive"] == false || after["start"] != before["start"], "{before} -> {after}");
    }

    #[test]
    fn run_with_input_feeds_stdin_and_sets_and_unsets_variables() {
        #[cfg(windows)]
        let (cmd, args) = (
            format!("{}\\System32\\cmd.exe", std::env::var("SystemRoot").unwrap()),
            vec!["/d".to_owned(), "/c".to_owned(), "%SystemRoot%\\System32\\sort.exe & echo [%TERMINUS_R1_A%][%PATH%]".to_owned()],
        );
        // o sh põe um PATH padrão quando ele falta: no Mac e no Linux sai o HOME (o cmd não inventa o PATH)
        #[cfg(unix)]
        let (cmd, args) = ("/bin/sh".to_owned(), vec!["-c".to_owned(), "cat; printf '[%s][%s]' \"$TERMINUS_R1_A\" \"${HOME-sem}\"".to_owned()]);
        let options = RunOptions {
            input: Some("linha de teste\n".into()),
            cwd: None,
            env: vec![("TERMINUS_R1_A".into(), "a".into())],
            unset: vec![(if cfg!(windows) { "PAT*" } else { "HOM*" }).to_owned()],
            limit: Duration::from_secs(30),
        };
        let r = run_with_input(&cmd, &args, options).unwrap();
        assert_eq!(r["code"], 0, "{r}");
        let out = r["stdout"].as_str().unwrap().replace("\r\n", "\n");
        // a entrada voltou, a variável chegou e a tirada saiu (pelo prefixo)
        #[cfg(windows)]
        assert_eq!(out, "linha de teste\n[a][%PATH%]\n");
        #[cfg(unix)]
        assert_eq!(out, "linha de teste\n[a][sem]");
    }

    #[test]
    fn a_program_past_its_time_is_stopped() {
        #[cfg(windows)]
        let (cmd, args) = (format!("{}\\System32\\cmd.exe", std::env::var("SystemRoot").unwrap()), vec!["/d".to_owned(), "/c".to_owned(), "ping -n 30 127.0.0.1 >nul".to_owned()]);
        #[cfg(unix)]
        let (cmd, args) = ("/bin/sh".to_owned(), vec!["-c".to_owned(), "sleep 30".to_owned()]);
        let options = RunOptions { input: None, cwd: None, env: vec![], unset: vec![], limit: Duration::from_millis(500) };
        let e = run_with_input(&cmd, &args, options).unwrap_err();
        assert!(e.contains("foi parado"), "{e}");
    }

    #[test]
    fn unset_takes_names_and_prefixes() {
        let names = unset_names(&["CLAUDECODE".into(), "PAT*".into()]);
        assert!(names.iter().any(|n| n.to_string_lossy().eq_ignore_ascii_case("CLAUDECODE")));
        assert!(names.iter().any(|n| n.to_string_lossy().eq_ignore_ascii_case("PATH")));
    }

    #[test]
    fn a_core_reply_is_its_result_or_its_error() {
        let request: Value = serde_json::from_str(core_request("terminal.run", &json!({ "argv": ["cmd.exe"], "env": { "A": "1" } })).trim_end()).unwrap();
        assert_eq!(request, json!({ "id": 1, "method": "terminal.run", "params": { "argv": ["cmd.exe"], "env": { "A": "1" } } }));
        assert!(core_request("server.status", &Value::Null).ends_with("\"params\":{}}\n"));
        assert_eq!(core_reply("{\"id\":1,\"result\":{\"address\":\"t3\"}}\n"), Some(Ok(json!({ "address": "t3" }))));
        assert_eq!(core_reply("ruído\n{\"id\":1,\"error\":{\"code\":-32602,\"message\":\"bad params\"}}\n"), Some(Err("bad params".into())));
        assert_eq!(core_reply(""), None);
    }

    #[test]
    fn whoami_names_the_electron_channel_like_relay_host() {
        let me = whoami();
        assert!(!me["user"].as_str().unwrap().is_empty(), "{me}");
        assert!(!me["tmpdir"].as_str().unwrap().is_empty(), "{me}");
        let relay = me["relay"].as_str().unwrap();
        #[cfg(windows)]
        assert!(relay.starts_with(r"\\.\pipe\terminus-relay-") && me["uid"].is_null(), "{me}");
        #[cfg(unix)]
        assert!(relay.ends_with(&format!("/terminus-{}/relay.sock", me["uid"])), "{me}");
        assert_eq!(pipe_safe("joão silva"), "jo_o_silva");
        assert_eq!(pipe_safe("a.b-c_D9"), "a.b-c_D9");
        assert_eq!(pipe_safe("x😀"), "x__");
    }
}
