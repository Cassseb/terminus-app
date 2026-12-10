//! Os processos das statuslines, sem Node: um programa com prazo e limite de saída (o `execSync`/`execFile` do Node:
//! o `git status`, o `ps`), um filho que segue depois deste sair (o `spawn(…, {detached: true})` da busca do status
//! da Anthropic), o pai deste processo, se um pid ainda vive (`process.kill(pid, 0)`) e o agy acima deste processo.

use std::io::{ErrorKind, Read};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// O que um programa escreveu, se ele terminou bem (código 0) dentro do prazo e sem passar de `max` bytes; senão,
/// nada — o processo é morto, como o `timeout` e o `maxBuffer` do Node fazem.
pub fn run(program: &str, args: &[&str], cwd: Option<&str>, timeout: Duration, max: usize) -> Option<Vec<u8>> {
    let mut cmd = Command::new(program);
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    if let Some(d) = cwd {
        cmd.current_dir(d);
    }
    no_window(&mut cmd);
    let deadline = Instant::now() + timeout;
    let mut child = cmd.spawn().ok()?;
    let mut out = child.stdout.take()?;
    let (tx, rx) = std::sync::mpsc::channel();
    let reader = std::thread::Builder::new().name("terminus-run".into()).spawn(move || {
        let mut buf = Vec::new();
        let mut chunk = [0u8; 16 * 1024];
        loop {
            match out.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => {
                    buf.extend_from_slice(&chunk[..n]);
                    if buf.len() > max {
                        let _ = tx.send(None);
                        return;
                    }
                }
                Err(e) if e.kind() == ErrorKind::Interrupted => {}
                Err(_) => break,
            }
        }
        let _ = tx.send(Some(buf));
    });
    if reader.is_err() {
        let _ = child.kill();
        let _ = child.wait();
        return None;
    }
    let kill = |child: &mut std::process::Child| {
        let _ = child.kill();
        let _ = child.wait();
    };
    let Ok(Some(buf)) = rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) else {
        kill(&mut child);
        return None;
    };
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success().then_some(buf),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(2)),
            _ => {
                kill(&mut child);
                return None;
            }
        }
    }
}

/// No Windows, o programa de console que este abre não ganha janela (este pode não ter console: o agy, o filho solto).
pub fn no_window(cmd: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = cmd;
}

/// O `spawn(prog, args, {detached: true, stdio: 'ignore', windowsHide: true}).unref()`: o filho segue sozinho
/// depois que este sair, sem prender a saída deste (quem lê a statusline espera o fim dela).
pub fn spawn_detached(program: &Path, args: &[&str]) -> bool {
    let mut cmd = Command::new(program);
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    sys::detach(&mut cmd);
    cmd.spawn().is_ok()
}

/// O `process.ppid`.
pub fn parent_pid() -> u32 {
    sys::parent_pid()
}

/// O `process.kill(pid, 0)` não lança: o processo existe (e este pode mexer nele).
pub fn alive(pid: u32) -> bool {
    sys::alive(pid)
}

/// O `agyPid` do agy-feed.cjs, sem a memória: o agy subindo até 6 pais a partir do pai deste processo.
pub fn agy_ancestor() -> Option<f64> {
    sys::agy_ancestor()
}

#[cfg(unix)]
mod sys {
    use super::Duration;
    use crate::js;
    use std::process::Command;

    unsafe extern "C" {
        fn setsid() -> i32;
        fn kill(pid: i32, sig: i32) -> i32;
    }

    fn new_session() -> std::io::Result<()> {
        // SAFETY: o setsid só mexe no próprio processo (é permitido entre o fork e o exec).
        unsafe { setsid() };
        Ok(())
    }

    pub fn detach(cmd: &mut Command) {
        use std::os::unix::process::CommandExt;
        // SAFETY: o gancho só chama o setsid, que pode rodar entre o fork e o exec.
        unsafe { cmd.pre_exec(new_session) };
    }

    pub fn parent_pid() -> u32 {
        std::os::unix::process::parent_id()
    }

    pub fn alive(pid: u32) -> bool {
        let Ok(pid) = i32::try_from(pid) else { return false };
        // SAFETY: o sinal 0 não manda nada: só confere o processo.
        pid > 0 && unsafe { kill(pid, 0) } == 0
    }

    fn ps(args: &[&str]) -> Option<String> {
        super::run("ps", args, None, Duration::from_secs(2), 1024 * 1024).map(|b| String::from_utf8_lossy(&b).into_owned())
    }

    /// Pelo `ps`, como o script (`ps -o comm= -p <pid>`, `ps -o ppid= -p <pid>`); um `ps` que falha encerra a busca.
    pub fn agy_ancestor() -> Option<f64> {
        let mut p = f64::from(parent_pid());
        let mut i = 0;
        while i < 6 && p > 1.0 {
            let pid = js::float(p);
            let comm = ps(&["-o", "comm=", "-p", &pid])?;
            let comm = js::trim(&comm);
            if comm == "agy" || comm.ends_with("/agy") {
                return Some(p);
            }
            p = js::str_to_number(&ps(&["-o", "ppid=", "-p", &pid])?);
            i += 1;
        }
        None
    }
}

#[cfg(windows)]
mod sys {
    use std::ffi::c_void;
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const DETACHED_PROCESS: u32 = 0x0000_0008;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
    const STD_HANDLES: [u32; 3] = [-10i32 as u32, -11i32 as u32, -12i32 as u32];
    const HANDLE_FLAG_INHERIT: u32 = 1;
    const TH32CS_SNAPPROCESS: u32 = 2;
    const INVALID_HANDLE_VALUE: isize = -1;
    const PROCESS_TERMINATE: u32 = 0x0001;
    const PROCESS_QUERY_INFORMATION: u32 = 0x0400;
    const SYNCHRONIZE: u32 = 0x0010_0000;
    const STILL_ACTIVE: u32 = 259;
    const WAIT_TIMEOUT: u32 = 0x0000_0102;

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
        fn GetStdHandle(which: u32) -> *mut c_void;
        fn SetHandleInformation(handle: *mut c_void, mask: u32, flags: u32) -> i32;
        fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> *mut c_void;
        fn Process32FirstW(snapshot: *mut c_void, entry: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(snapshot: *mut c_void, entry: *mut ProcessEntry32W) -> i32;
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> *mut c_void;
        fn GetExitCodeProcess(process: *mut c_void, code: *mut u32) -> i32;
        fn WaitForSingleObject(handle: *mut c_void, ms: u32) -> u32;
        fn CloseHandle(handle: *mut c_void) -> i32;
    }

    pub fn detach(cmd: &mut Command) {
        // Os handles da entrada e da saída deste processo (os pipes de quem lê a statusline) não passam ao filho:
        // senão quem lê esperaria o fim do filho para ver a linha.
        for which in STD_HANDLES {
            // SAFETY: o handle é o deste processo; só se tira dele a marca de herança.
            unsafe {
                let h = GetStdHandle(which);
                if !h.is_null() && h as isize != INVALID_HANDLE_VALUE {
                    SetHandleInformation(h, HANDLE_FLAG_INHERIT, 0);
                }
            }
        }
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }

    struct Proc {
        pid: u32,
        parent: u32,
        name: String,
    }

    /// A lista do sistema (o Toolhelp): pid, pai e o nome do executável.
    fn processes() -> Option<Vec<Proc>> {
        // SAFETY: a lista é fechada no fim; a entrada é nossa, com o tamanho certo.
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap.is_null() || snap as isize == INVALID_HANDLE_VALUE {
                return None;
            }
            let mut e: ProcessEntry32W = std::mem::zeroed();
            e.size = std::mem::size_of::<ProcessEntry32W>() as u32;
            let mut out = Vec::new();
            let mut ok = Process32FirstW(snap, &mut e) != 0;
            while ok {
                let len = e.exe_file.iter().position(|&c| c == 0).unwrap_or(e.exe_file.len());
                out.push(Proc { pid: e.pid, parent: e.parent_pid, name: String::from_utf16_lossy(&e.exe_file[..len]) });
                ok = Process32NextW(snap, &mut e) != 0;
            }
            CloseHandle(snap);
            Some(out)
        }
    }

    pub fn parent_pid() -> u32 {
        let me = std::process::id();
        processes().and_then(|ps| ps.iter().find(|p| p.pid == me).map(|p| p.parent)).unwrap_or(0)
    }

    /// O `uv_kill(pid, 0)` do Node: abre com os mesmos direitos e confere que ainda roda.
    pub fn alive(pid: u32) -> bool {
        // SAFETY: o handle aberto é fechado; o código de saída vai numa variável nossa.
        unsafe {
            let h = OpenProcess(PROCESS_TERMINATE | PROCESS_QUERY_INFORMATION | SYNCHRONIZE, 0, pid);
            if h.is_null() {
                return false;
            }
            let mut code = 0u32;
            let running = GetExitCodeProcess(h, &mut code) != 0 && code == STILL_ACTIVE && WaitForSingleObject(h, 0) == WAIT_TIMEOUT;
            CloseHandle(h);
            running
        }
    }

    /// O mesmo que o PowerShell do script (`Get-CimInstance Win32_Process`, o `Name` igual a agy.exe), pela lista do
    /// sistema: sem abrir o PowerShell (um segundo ou mais a cada linha).
    pub fn agy_ancestor() -> Option<f64> {
        let ps = processes()?;
        let mut p = parent_pid();
        for _ in 0..6 {
            let x = ps.iter().find(|x| x.pid == p)?;
            if x.name.eq_ignore_ascii_case("agy.exe") {
                return Some(f64::from(p));
            }
            p = x.parent;
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn this_process_is_alive_and_has_a_parent() {
        assert!(alive(std::process::id()));
        assert!(parent_pid() > 0);
        assert!(!alive(0));
    }

    #[test]
    fn run_keeps_the_output_and_the_deadline() {
        let (prog, ok_args, fail_args): (&str, Vec<&str>, Vec<&str>) =
            if cfg!(windows) { ("cmd", vec!["/d", "/c", "echo oi"], vec!["/d", "/c", "exit 3"]) } else { ("sh", vec!["-c", "echo oi"], vec!["-c", "exit 3"]) };
        let out = run(prog, &ok_args, None, Duration::from_secs(10), 1024).expect("o eco");
        assert!(String::from_utf8_lossy(&out).starts_with("oi"));
        assert_eq!(run(prog, &fail_args, None, Duration::from_secs(10), 1024), None);
        assert_eq!(run(prog, &ok_args, None, Duration::from_secs(10), 1), None, "passou do limite");
        assert_eq!(run("terminus-nao-existe-de-jeito-nenhum", &[], None, Duration::from_secs(1), 1024), None);
    }
}
