//! Terminus: a máquina — a memória, a CPU, os discos, os processos que pesam e
//! fechar um deles (S1). Registrada no módulo `terminus` (src/terminus_host.rs).
//!
//! - `machine()`: uma leitura da máquina, SEM abrir processo (a cada 5 s no mod):
//!   a memória no formato do `process.getSystemMemoryInfo()` do Electron (em KB;
//!   no Windows o "swap" é o compromisso: o limite e o que sobra dele), os
//!   tempos de CPU no formato do `os.cpus()` e os discos fixos. As contas
//!   (níveis, médias, o retrato, os avisos) ficam no mod (lib/machine.js, a
//!   mesma do Electron).
//! - `topProcesses(n)`: os processos com o pai, a memória (no Windows a
//!   privada, o que conta no compromisso; no Mac e no Linux a residente) e o
//!   início; os `n` que mais pesam, ou todos com 0 (o mod soma a memória de cada
//!   sessão com tudo o que ela abriu e precisa do mapa inteiro).
//! - `killTree(pid)`: encerra o processo e tudo o que ele abriu.
//!
//! Windows: `GlobalMemoryStatusEx`, `GetPerformanceInfo`, `GetSystemTimes`,
//! `GetDiskFreeSpaceExW`, Toolhelp e `GetProcessMemoryInfo`. Mac: `sysctl`,
//! `host_statistics` e `host_statistics64`, `statvfs` e o `proc_pidinfo`. Linux:
//! `/proc` e `statvfs`.

use herdr_shell::{HostModule, HostValue};
use serde_json::{Value, json};

/// As funções da máquina no módulo `terminus`.
pub fn register(m: HostModule) -> HostModule {
    m.async_function("machine", |_| Ok(super::blocking(|| Ok(crate::mods::to_host(&machine())))))
        .async_function("topProcesses", |a| {
            let n = a.get(0).and_then(HostValue::as_number).filter(|n| *n >= 1.0).map_or(0, |n| n as usize);
            Ok(super::blocking(move || Ok(crate::mods::to_host(&top_processes(n)))))
        })
        .async_function("killTree", |a| {
            let pid = a.get(0).and_then(HostValue::as_number).filter(|n| *n >= 0.0 && n.fract() == 0.0).map_or(0, |n| n as u32);
            Ok(super::blocking(move || Ok(crate::mods::to_host(&kill_tree(pid)))))
        })
}

/// Um processo: o pid, o pai, o nome, a memória em MB e o início (ms desde 1970), se o sistema diz.
pub struct Proc {
    pub pid: u32,
    pub ppid: u32,
    pub name: String,
    pub mb: f64,
    pub start: Option<f64>,
}

/// Um disco: o nome, o livre e o total em MB.
pub struct Disk {
    pub name: String,
    pub free_mb: f64,
    pub total_mb: f64,
}

/// A memória como o Electron a dá (KB), mais o texto que o `readMemory` do mod lê no Linux e no Mac.
pub struct Mem {
    pub info: Value,
    pub meminfo: Option<String>,
    pub swapusage: Option<String>,
}

// ── o que o mod recebe ──

pub fn machine() -> Value {
    let mem = os::memory();
    let cpu = os::cpu();
    let cores = std::thread::available_parallelism().map_or(1, |n| n.get());
    json!({
        "platform": os::PLATFORM,
        "info": mem.as_ref().map(|m| m.info.clone()),
        "meminfo": mem.as_ref().and_then(|m| m.meminfo.clone()),
        "swapusage": mem.as_ref().and_then(|m| m.swapusage.clone()),
        // os tempos somados de todos os núcleos, como UM só no formato do os.cpus()
        "cpus": cpu.map(|t| vec![json!({ "times": { "user": t[0], "nice": t[1], "sys": t[2], "idle": t[3], "irq": t[4] } })]).unwrap_or_default(),
        "cores": cores,
        "disks": os::disks().iter().map(|d| json!({ "name": d.name, "freeMB": d.free_mb, "totalMB": d.total_mb })).collect::<Vec<_>>(),
    })
}

pub fn top_processes(n: usize) -> Value {
    let mut procs = os::processes();
    procs.sort_by(|a, b| b.mb.partial_cmp(&a.mb).unwrap_or(std::cmp::Ordering::Equal));
    if n > 0 {
        procs.truncate(n);
    }
    Value::Array(procs.iter().map(|p| json!({ "pid": p.pid, "ppid": p.ppid, "name": p.name, "mb": p.mb, "start": p.start })).collect())
}

/// Os pids abaixo de `root` (filhos, netos…). No Windows o filho guarda o número do pai mesmo
/// depois que o pai morre, e o número volta a ser usado: só vale o pai que nasceu antes do filho.
pub fn descendants(procs: &[Proc], root: u32) -> Vec<u32> {
    let mut out: Vec<u32> = Vec::new();
    let mut stack = vec![root];
    while let Some(parent) = stack.pop() {
        let parent_start = procs.iter().find(|p| p.pid == parent).and_then(|p| p.start);
        for p in procs.iter().filter(|p| p.ppid == parent && p.pid != parent && p.pid != root) {
            if matches!((p.start, parent_start), (Some(child), Some(father)) if child < father) {
                continue;
            }
            if out.contains(&p.pid) {
                continue;
            }
            out.push(p.pid);
            stack.push(p.pid);
        }
    }
    out
}

fn alive(pid: u32) -> bool {
    super::procs::process_tree(&[pid])[pid.to_string()]["alive"].as_bool() == Some(true)
}

/// Encerra `pid` e tudo o que ele abriu: `{ ok: true, killed }`, ou `{ error }` se ele não fechou em 5 s.
pub fn kill_tree(pid: u32) -> Value {
    let me = std::process::id();
    // o sistema (0, 4 no Windows; 1 no Mac e no Linux) e o próprio app nunca
    if pid <= 4 || pid == me {
        return json!({ "error": format!("o processo {pid} não se encerra por aqui") });
    }
    let procs = os::processes();
    if !procs.iter().any(|p| p.pid == pid) {
        return json!({ "ok": true, "killed": 0 });
    }
    let mut list = vec![pid];
    list.extend(descendants(&procs, pid));
    let mut killed = 0;
    for p in list.into_iter().filter(|p| *p != me) {
        if os::kill(p) {
            killed += 1;
        }
    }
    for _ in 0..20 {
        if !alive(pid) {
            return json!({ "ok": true, "killed": killed });
        }
        std::thread::sleep(std::time::Duration::from_millis(250));
    }
    json!({ "error": format!("o processo {pid} não fechou") })
}

#[cfg(unix)]
mod disk {
    use super::Disk;

    /// O espaço de um caminho: o disco, com o total e o livre em blocos (para ver se dois caminhos são o mesmo).
    pub fn stat(name: &str, path: &str) -> Option<(Disk, u64, u64)> {
        let c = std::ffi::CString::new(path).ok()?;
        // SAFETY: a estrutura é nossa e o sistema a preenche; o caminho termina em zero.
        let mut s: libc::statvfs = unsafe { std::mem::zeroed() };
        // SAFETY: idem.
        if unsafe { libc::statvfs(c.as_ptr(), &mut s) } != 0 {
            return None;
        }
        let frsize = if s.f_frsize > 0 { s.f_frsize as f64 } else { s.f_bsize as f64 };
        let mb = |blocks: f64| blocks * frsize / 1_048_576.0;
        Some((Disk { name: name.to_owned(), free_mb: mb(s.f_bavail as f64), total_mb: mb(s.f_blocks as f64) }, s.f_blocks as u64, s.f_bfree as u64))
    }
}

// ───────────────────────────── Windows ─────────────────────────────

#[cfg(windows)]
mod os {
    use super::{Disk, Mem, Proc};
    use serde_json::json;
    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS};
    use windows_sys::Win32::System::ProcessStatus::{GetPerformanceInfo, GetProcessMemoryInfo, PERFORMANCE_INFORMATION, PROCESS_MEMORY_COUNTERS_EX};
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    use windows_sys::Win32::System::Threading::{GetProcessTimes, GetSystemTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE, TerminateProcess};

    pub const PLATFORM: &str = "win32";
    /// O disco fixo (o `DriveType=3` do CIM que o Electron usava).
    const DRIVE_FIXED: u32 = 3;
    /// De 1601 (o FILETIME) a 1970, em ms.
    const EPOCH_GAP_MS: f64 = 11_644_473_600_000.0;

    fn ticks(f: &FILETIME) -> f64 {
        ((u64::from(f.dwHighDateTime) << 32) | u64::from(f.dwLowDateTime)) as f64
    }

    pub fn memory() -> Option<Mem> {
        let size = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
        // SAFETY: a estrutura é nossa, com o tamanho dito; o sistema a preenche.
        let status = unsafe {
            let mut s: MEMORYSTATUSEX = std::mem::zeroed();
            s.dwLength = size;
            (GlobalMemoryStatusEx(&mut s) != 0).then_some(s)
        }?;
        // o compromisso (o "Confirmado" do Gerenciador de Tarefas): o limite e o que ainda cabe
        let mut limit = status.ullTotalPageFile;
        let mut free = status.ullAvailPageFile;
        let cb = std::mem::size_of::<PERFORMANCE_INFORMATION>() as u32;
        // SAFETY: idem.
        let perf = unsafe {
            let mut p: PERFORMANCE_INFORMATION = std::mem::zeroed();
            p.cb = cb;
            (GetPerformanceInfo(&mut p, cb) != 0).then_some(p)
        };
        if let Some(p) = perf.filter(|p| p.CommitLimit > 0) {
            let page = p.PageSize as u64;
            limit = p.CommitLimit as u64 * page;
            free = (p.CommitLimit as u64).saturating_sub(p.CommitTotal as u64) * page;
        }
        Some(Mem {
            info: json!({ "total": status.ullTotalPhys / 1024, "free": status.ullAvailPhys / 1024, "swapTotal": limit / 1024, "swapFree": free / 1024 }),
            meminfo: None,
            swapusage: None,
        })
    }

    /// user, nice, sys, idle, irq (em tiques de 100 ns, somados dos núcleos; o do núcleo conta o ocioso, por isso sai dele).
    pub fn cpu() -> Option<[f64; 5]> {
        let zero = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
        let (mut idle, mut kernel, mut user) = (zero, zero, zero);
        // SAFETY: as saídas são nossas.
        let ok = unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) } != 0;
        ok.then(|| [ticks(&user), 0.0, (ticks(&kernel) - ticks(&idle)).max(0.0), ticks(&idle), 0.0])
    }

    pub fn disks() -> Vec<Disk> {
        let system = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into()).to_uppercase();
        // SAFETY: só pergunta quais letras existem.
        let mask = unsafe { GetLogicalDrives() };
        let mut out: Vec<Disk> = Vec::new();
        for i in 0..26u32 {
            if mask & (1 << i) == 0 {
                continue;
            }
            let name = format!("{}:", (b'A' + i as u8) as char);
            let root: Vec<u16> = format!("{name}\\").encode_utf16().chain(std::iter::once(0)).collect();
            // SAFETY: o caminho termina em zero.
            if unsafe { GetDriveTypeW(root.as_ptr()) } != DRIVE_FIXED {
                continue;
            }
            let (mut caller, mut total, mut free) = (0u64, 0u64, 0u64);
            // SAFETY: as saídas são nossas.
            if unsafe { GetDiskFreeSpaceExW(root.as_ptr(), &mut caller, &mut total, &mut free) } == 0 || total == 0 {
                continue;
            }
            out.push(Disk { name, free_mb: caller as f64 / 1_048_576.0, total_mb: total as f64 / 1_048_576.0 });
        }
        // o do sistema primeiro: entre os repetidos (o Google Drive mostra o espaço dele), é ele que fica
        out.sort_by_key(|d| d.name.to_uppercase() != system);
        out
    }

    /// A memória privada (MB) e o início (ms desde 1970) de um processo que se abre; senão 0 e nada.
    fn usage(pid: u32) -> (f64, Option<f64>) {
        if pid == 0 {
            return (0.0, None);
        }
        // SAFETY: um handle que abrimos e fechamos aqui; as saídas são nossas.
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return (0.0, None);
            }
            let cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
            let mut c: PROCESS_MEMORY_COUNTERS_EX = std::mem::zeroed();
            c.cb = cb;
            let mb = if GetProcessMemoryInfo(h, (&mut c as *mut PROCESS_MEMORY_COUNTERS_EX).cast(), cb) != 0 { c.PrivateUsage as f64 / 1_048_576.0 } else { 0.0 };
            let zero = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
            let (mut created, mut exited, mut kernel, mut user) = (zero, zero, zero, zero);
            let start = (GetProcessTimes(h, &mut created, &mut exited, &mut kernel, &mut user) != 0).then(|| ticks(&created) / 10_000.0 - EPOCH_GAP_MS);
            CloseHandle(h);
            (mb, start)
        }
    }

    pub fn processes() -> Vec<Proc> {
        let mut out = Vec::new();
        // SAFETY: uma foto que abrimos e fechamos aqui; a entrada é nossa, com o dwSize certo.
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap == INVALID_HANDLE_VALUE {
                return out;
            }
            let mut e: PROCESSENTRY32W = std::mem::zeroed();
            e.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut more = Process32FirstW(snap, &mut e) != 0;
            while more {
                let len = e.szExeFile.iter().position(|&c| c == 0).unwrap_or(e.szExeFile.len());
                let (mb, start) = usage(e.th32ProcessID);
                out.push(Proc { pid: e.th32ProcessID, ppid: e.th32ParentProcessID, name: String::from_utf16_lossy(&e.szExeFile[..len]), mb, start });
                more = Process32NextW(snap, &mut e) != 0;
            }
            CloseHandle(snap);
        }
        out
    }

    pub fn kill(pid: u32) -> bool {
        // SAFETY: um handle que abrimos e fechamos aqui.
        unsafe {
            let h = OpenProcess(PROCESS_TERMINATE, 0, pid);
            if h.is_null() {
                return false;
            }
            let ok = TerminateProcess(h, 1) != 0;
            CloseHandle(h);
            ok
        }
    }
}

// ───────────────────────────── Linux ─────────────────────────────

#[cfg(target_os = "linux")]
mod os {
    use super::{Disk, Mem, Proc, disk};
    use serde_json::json;

    pub const PLATFORM: &str = "linux";

    pub fn memory() -> Option<Mem> {
        let text = std::fs::read_to_string("/proc/meminfo").ok()?;
        let field = |key: &str| text.lines().find_map(|l| l.strip_prefix(key)?.strip_prefix(':')?.split_whitespace().next()?.parse::<u64>().ok());
        let total = field("MemTotal")?;
        let swap_total = field("SwapTotal").unwrap_or(0);
        let info = json!({
            "total": total,
            "free": field("MemAvailable").or_else(|| field("MemFree")).unwrap_or(0),
            "swapTotal": swap_total,
            "swapFree": field("SwapFree").unwrap_or(swap_total),
        });
        Some(Mem { info, meminfo: Some(text), swapusage: None })
    }

    /// user, nice, sys (com softirq e steal), idle (com iowait), irq: a linha `cpu` do /proc/stat.
    pub fn cpu() -> Option<[f64; 5]> {
        let text = std::fs::read_to_string("/proc/stat").ok()?;
        let line = text.lines().next().filter(|l| l.starts_with("cpu "))?;
        let n: Vec<f64> = line.split_whitespace().skip(1).filter_map(|v| v.parse().ok()).collect();
        if n.len() < 7 {
            return None;
        }
        let steal = n.get(7).copied().unwrap_or(0.0);
        Some([n[0], n[1], n[2] + n[6] + steal, n[3] + n[4], n[5]])
    }

    pub fn disks() -> Vec<Disk> {
        let mut out = Vec::new();
        let Some((root, blocks, bfree)) = disk::stat("/", "/") else { return out };
        out.push(root);
        // a pasta do usuário noutro disco (um /home à parte) conta também
        if let Some(home) = std::env::home_dir().and_then(|h| h.to_str().map(str::to_owned))
            && let Some((d, b, f)) = disk::stat("~", &home)
            && (b != blocks || f != bfree)
        {
            out.push(d);
        }
        out
    }

    fn boot_ms() -> Option<f64> {
        let text = std::fs::read_to_string("/proc/stat").ok()?;
        let secs: f64 = text.lines().find_map(|l| l.strip_prefix("btime "))?.trim().parse().ok()?;
        Some(secs * 1000.0)
    }

    fn one(pid: u32, tick: f64, page: f64, boot: Option<f64>) -> Option<Proc> {
        let s = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
        // o nome vem entre parênteses e pode ter espaços e parênteses: vale o último `)`
        let (open, close) = (s.find('(')?, s.rfind(')')?);
        let name = s.get(open + 1..close)?.to_owned();
        let rest: Vec<&str> = s.get(close + 1..)?.split_whitespace().collect();
        let state = rest.first()?.chars().next()?;
        if state == 'Z' || state == 'X' {
            return None;
        }
        let ppid: u32 = rest.get(1)?.parse().ok()?;
        let started: f64 = rest.get(19)?.parse().ok()?;
        let rss = std::fs::read_to_string(format!("/proc/{pid}/statm")).ok().and_then(|t| t.split_whitespace().nth(1)?.parse::<f64>().ok()).unwrap_or(0.0);
        Some(Proc { pid, ppid, name, mb: rss * page / 1_048_576.0, start: boot.filter(|_| tick > 0.0).map(|b| b + started / tick * 1000.0) })
    }

    pub fn processes() -> Vec<Proc> {
        let Ok(dir) = std::fs::read_dir("/proc") else { return Vec::new() };
        // SAFETY: só lê constantes do sistema.
        let (tick, page) = unsafe { (libc::sysconf(libc::_SC_CLK_TCK) as f64, libc::sysconf(libc::_SC_PAGESIZE) as f64) };
        let boot = boot_ms();
        dir.flatten().filter_map(|e| e.file_name().to_str()?.parse::<u32>().ok()).filter_map(|pid| one(pid, tick, page, boot)).collect()
    }

    pub fn kill(pid: u32) -> bool {
        // SAFETY: só manda o sinal; o pid é um número.
        unsafe { libc::kill(pid as libc::pid_t, libc::SIGTERM) == 0 }
    }
}

// ───────────────────────────── Mac ─────────────────────────────

#[cfg(target_os = "macos")]
mod os {
    use super::{Disk, Mem, Proc, disk};
    use serde_json::json;
    use std::sync::OnceLock;

    pub const PLATFORM: &str = "darwin";

    // O Mach da libSystem (já ligada pelo `libc`): a foto da memória virtual e dos tempos da CPU.
    unsafe extern "C" {
        fn mach_host_self() -> u32;
        fn host_statistics(host: u32, flavor: i32, info: *mut i32, count: *mut u32) -> i32;
        fn host_statistics64(host: u32, flavor: i32, info: *mut i32, count: *mut u32) -> i32;
    }
    const HOST_CPU_LOAD_INFO: i32 = 3;
    const HOST_VM_INFO64: i32 = 4;
    /// O `vm_statistics64` tem 152 bytes: 38 inteiros.
    const VM64_WORDS: usize = 38;
    /// Onde cada contador mora, em inteiros de 4 bytes (free_count, purgeable_count, speculative_count, external_page_count).
    const VM_FREE: usize = 0;
    const VM_PURGEABLE: usize = 22;
    const VM_SPECULATIVE: usize = 23;
    const VM_EXTERNAL: usize = 34;

    fn host() -> u32 {
        static HOST: OnceLock<u32> = OnceLock::new();
        // SAFETY: devolve a porta do computador; guardada para não pedir de novo a cada leitura.
        *HOST.get_or_init(|| unsafe { mach_host_self() })
    }

    fn sysctl_bytes<const N: usize>(name: &str) -> Option<([u8; N], usize)> {
        let c = std::ffi::CString::new(name).ok()?;
        let mut buf = [0u8; N];
        let mut len = N;
        // SAFETY: o buffer é nosso e `len` diz o tamanho dele.
        let ok = unsafe { libc::sysctlbyname(c.as_ptr(), buf.as_mut_ptr().cast(), &mut len, std::ptr::null_mut(), 0) } == 0;
        ok.then_some((buf, len))
    }

    fn word(b: &[u8], at: usize) -> u64 {
        b.get(at * 8..at * 8 + 8).and_then(|s| s.try_into().ok()).map_or(0, u64::from_ne_bytes)
    }

    pub fn memory() -> Option<Mem> {
        let (mem, n) = sysctl_bytes::<8>("hw.memsize")?;
        let total = if n == 8 { u64::from_ne_bytes(mem) } else { return None };
        // SAFETY: só lê uma constante do sistema.
        let page = unsafe { libc::sysconf(libc::_SC_PAGESIZE) }.max(4096) as u64;
        let mut vm = [0i32; VM64_WORDS];
        let mut count = VM64_WORDS as u32;
        // SAFETY: o buffer é nosso e `count` diz quantos inteiros cabem.
        let ok = unsafe { host_statistics64(host(), HOST_VM_INFO64, vm.as_mut_ptr(), &mut count) } == 0;
        let pages = |i: usize| if ok { u64::from(vm[i] as u32) } else { 0 };
        // o livre do Mac é o das páginas vazias menos as especulativas; o cache de arquivos e o purgável se soltam na hora
        let free = pages(VM_FREE).saturating_sub(pages(VM_SPECULATIVE)) * page / 1024;
        let swap = sysctl_bytes::<64>("vm.swapusage").filter(|(_, n)| *n >= 24).map(|(b, _)| {
            let mb = |v: u64| v as f64 / 1_048_576.0;
            // o texto do `sysctl -n vm.swapusage`, que o parseSwapusage do mod lê
            format!("total = {:.2}M  used = {:.2}M  free = {:.2}M", mb(word(&b, 0)), mb(word(&b, 2)), mb(word(&b, 1)))
        });
        Some(Mem {
            info: json!({ "total": total / 1024, "free": free, "swapTotal": 0, "swapFree": 0, "fileBacked": pages(VM_EXTERNAL) * page / 1024, "purgeable": pages(VM_PURGEABLE) * page / 1024 }),
            meminfo: None,
            swapusage: swap,
        })
    }

    /// user, nice, sys, idle, irq: o `HOST_CPU_LOAD_INFO` (tiques: usuário, sistema, ocioso, nice).
    pub fn cpu() -> Option<[f64; 5]> {
        let mut t = [0i32; 4];
        let mut count = 4u32;
        // SAFETY: o buffer é nosso e `count` diz quantos inteiros cabem.
        let ok = unsafe { host_statistics(host(), HOST_CPU_LOAD_INFO, t.as_mut_ptr(), &mut count) } == 0;
        let v = |i: usize| f64::from(t[i] as u32);
        ok.then(|| [v(0), v(3), v(1), v(2), 0.0])
    }

    pub fn disks() -> Vec<Disk> {
        disk::stat("/", "/").map(|(d, _, _)| d).into_iter().collect()
    }

    /// Um processo zumbi (saiu, o pai ainda não colheu).
    const SZOMB: u32 = 5;

    fn bsd(pid: i32) -> Option<libc::proc_bsdinfo> {
        let mut info = std::mem::MaybeUninit::<libc::proc_bsdinfo>::zeroed();
        let size = std::mem::size_of::<libc::proc_bsdinfo>() as i32;
        // SAFETY: o núcleo escreve um registro de tamanho fixo; o parcial é recusado.
        let read = unsafe { libc::proc_pidinfo(pid, libc::PROC_PIDTBSDINFO, 0, info.as_mut_ptr().cast(), size) };
        // SAFETY: lido por inteiro.
        (read == size).then(|| unsafe { info.assume_init() })
    }

    fn resident(pid: i32) -> f64 {
        let mut info = std::mem::MaybeUninit::<libc::proc_taskinfo>::zeroed();
        let size = std::mem::size_of::<libc::proc_taskinfo>() as i32;
        // SAFETY: o núcleo escreve um registro de tamanho fixo; o parcial é recusado.
        let read = unsafe { libc::proc_pidinfo(pid, libc::PROC_PIDTASKINFO, 0, info.as_mut_ptr().cast(), size) };
        // SAFETY: lido por inteiro.
        if read == size { unsafe { info.assume_init() }.pti_resident_size as f64 / 1_048_576.0 } else { 0.0 }
    }

    fn name(info: &libc::proc_bsdinfo) -> String {
        let text = |chars: &[libc::c_char]| {
            let bytes: Vec<u8> = chars.iter().take_while(|c| **c != 0).map(|c| *c as u8).collect();
            String::from_utf8_lossy(&bytes).into_owned()
        };
        let long = text(&info.pbi_name[..]);
        if long.is_empty() { text(&info.pbi_comm[..]) } else { long }
    }

    pub fn processes() -> Vec<Proc> {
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
            .filter_map(|p| {
                let i = bsd(p).filter(|i| i.pbi_status != SZOMB)?;
                // o início em ms desde 1970
                let start = i.pbi_start_tvsec as f64 * 1000.0 + i.pbi_start_tvusec as f64 / 1000.0;
                Some(Proc { pid: p as u32, ppid: i.pbi_ppid, name: name(&i), mb: resident(p), start: Some(start) })
            })
            .collect()
    }

    pub fn kill(pid: u32) -> bool {
        // SAFETY: só manda o sinal; o pid é um número.
        unsafe { libc::kill(pid as libc::pid_t, libc::SIGTERM) == 0 }
    }
}

#[cfg(not(any(windows, target_os = "linux", target_os = "macos")))]
mod os {
    use super::{Disk, Mem, Proc};
    pub const PLATFORM: &str = "other";
    pub fn memory() -> Option<Mem> {
        None
    }
    pub fn cpu() -> Option<[f64; 5]> {
        None
    }
    pub fn disks() -> Vec<Disk> {
        Vec::new()
    }
    pub fn processes() -> Vec<Proc> {
        Vec::new()
    }
    pub fn kill(_: u32) -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    fn proc(pid: u32, ppid: u32, start: Option<f64>) -> Proc {
        Proc { pid, ppid, name: format!("p{pid}"), mb: 0.0, start }
    }

    #[test]
    fn terminus_machine_the_tree_below_a_process_ignores_a_stale_parent() {
        // 10 → 11 → 12; 13 diz ter o pai 10, mas nasceu ANTES dele (o número do pai foi reusado)
        let procs = [proc(10, 1, Some(100.0)), proc(11, 10, Some(110.0)), proc(12, 11, Some(120.0)), proc(13, 10, Some(50.0)), proc(14, 99, Some(200.0))];
        let mut below = descendants(&procs, 10);
        below.sort();
        assert_eq!(below, vec![11, 12]);
        // sem o início (Mac e Linux dizem; aqui vale o pai que consta)
        let bare = [proc(10, 1, None), proc(11, 10, None), proc(12, 11, None), proc(13, 13, None)];
        let mut below = descendants(&bare, 10);
        below.sort();
        assert_eq!(below, vec![11, 12]);
        // um laço (pai de si, ciclo) não trava
        let loops = [proc(1, 2, None), proc(2, 1, None)];
        assert_eq!(descendants(&loops, 1), vec![2]);
    }

    #[test]
    fn terminus_machine_reads_memory_cpu_and_disks() {
        let m = machine();
        let info = &m["info"];
        let total = info["total"].as_f64().expect("a memória total");
        let free = info["free"].as_f64().expect("a memória livre");
        assert!(total > 256.0 * 1024.0, "total em KB: {info}");
        assert!(free > 0.0 && free <= total, "livre dentro do total: {info}");
        if cfg!(windows) {
            let (limit, left) = (info["swapTotal"].as_f64().unwrap(), info["swapFree"].as_f64().unwrap());
            assert!(limit >= total * 0.5 && left <= limit, "o compromisso: {info}");
        }
        if cfg!(target_os = "linux") {
            assert!(m["meminfo"].as_str().unwrap().contains("MemTotal"));
        }
        assert!(m["cores"].as_u64().unwrap() >= 1);
        let disks = m["disks"].as_array().unwrap();
        assert!(!disks.is_empty(), "ao menos um disco: {m}");
        for d in disks {
            let (free, total) = (d["freeMB"].as_f64().unwrap(), d["totalMB"].as_f64().unwrap());
            assert!(total > 0.0 && free >= 0.0 && free <= total * 1.001, "{d}");
            assert!(d["name"].as_str().is_some_and(|n| !n.is_empty()));
        }
        // a CPU: os tempos só crescem
        let times = |m: &Value| m["cpus"][0]["times"].clone();
        let (a, b) = (times(&m), times(&machine()));
        let sum = |t: &Value| ["user", "nice", "sys", "idle", "irq"].iter().map(|k| t[*k].as_f64().unwrap()).sum::<f64>();
        assert!(sum(&a) > 0.0 && sum(&b) >= sum(&a), "{a} → {b}");
    }

    #[test]
    fn terminus_machine_lists_this_process_with_its_memory_and_parent() {
        let me = std::process::id();
        let all = top_processes(0);
        let all = all.as_array().unwrap();
        let mine = all.iter().find(|p| p["pid"] == me).expect("este processo está na lista");
        assert!(mine["mb"].as_f64().unwrap() > 1.0, "{mine}");
        assert!(mine["ppid"].as_u64().unwrap() > 0, "{mine}");
        assert!(mine["name"].as_str().is_some_and(|n| !n.is_empty()));
        // do mais pesado para o mais leve; `n` corta
        let weights: Vec<f64> = all.iter().map(|p| p["mb"].as_f64().unwrap()).collect();
        assert!(weights.windows(2).all(|w| w[0] >= w[1]));
        assert_eq!(top_processes(3).as_array().unwrap().len(), 3);
    }

    #[test]
    fn terminus_machine_will_not_close_the_system_or_itself() {
        for pid in [0u32, 1, 4, std::process::id()] {
            assert!(kill_tree(pid).get("error").is_some(), "{pid}");
        }
        // um processo que não existe já está fechado
        assert_eq!(kill_tree(4_000_000_000)["ok"], true);
    }

    /// Um programa que dorme (um processo e um filho dele).
    fn sleeper() -> Command {
        #[cfg(windows)]
        let mut c = {
            let mut c = Command::new("cmd");
            c.args(["/c", "ping", "-n", "60", "127.0.0.1"]);
            c
        };
        #[cfg(not(windows))]
        let mut c = {
            let mut c = Command::new("sh");
            c.args(["-c", "sleep 60; true"]);
            c
        };
        c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        c
    }

    #[test]
    fn terminus_machine_closes_a_process_and_what_it_opened() {
        let mut child = sleeper().spawn().expect("abrir o programa de teste");
        let pid = child.id();
        // espera o filho nascer
        let until = Instant::now() + Duration::from_secs(5);
        let mut kids = Vec::new();
        while Instant::now() < until {
            kids = descendants(&os::processes(), pid);
            if !kids.is_empty() {
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        assert!(!kids.is_empty(), "o filho de {pid} não apareceu");
        let r = kill_tree(pid);
        assert_eq!(r["ok"], true, "{r}");
        assert!(r["killed"].as_u64().unwrap() >= 2, "{r}");
        let _ = child.wait();
        for k in kids {
            let until = Instant::now() + Duration::from_secs(5);
            while alive(k) && Instant::now() < until {
                std::thread::sleep(Duration::from_millis(100));
            }
            assert!(!alive(k), "o filho {k} ainda roda");
        }
    }
}
