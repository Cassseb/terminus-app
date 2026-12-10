//! Terminus: a host module of our own, "terminus", for Terminus's mods (the
//! sessions and limits panel). Herdr's "herdr" module stays as it is: these
//! are what our mods need beyond it, read without loading a whole file.
//!
//! - `readTail(path, bytes)`: the end of a text file (a Claude Code transcript
//!   can pass 1 GB; the pending question is in its last part).
//! - `fileInfo(path)`: its size and last change, to skip unchanged files.
//! - `listFiles(dir)`: a folder's files with their size and last change.
//! - `processes(pids)`: which processes still run, and when each started (the
//!   registry in ~/.claude/sessions names pids that may be gone or reused).
//!
//! - `notch()`, `notchAction(a)`, `notchFit(w, h)`: the notch window's state,
//!   what to do with it, and the box its body needs (src/terminus_notch.rs).
//!
//! Only files under the person's home are read.

use herdr_shell::{HostError, HostModule, HostValue};
use serde_json::{Value, json};
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;

// ── Terminus R1: o correio, os processos, a entrada, os arquivos grandes e a imagem
// colada, em arquivos nossos; a máquina (S1) e o livro-razão (S8), registrados aqui.
// Cada parte põe as funções dela pelo `register`; as declarações ficam no
// bloco do R1 no começo de DECLARATIONS. ──
#[path = "terminus_relay.rs"]
mod relay;
#[path = "terminus_proc.rs"]
mod procs;
#[path = "terminus_files.rs"]
mod files;
#[path = "terminus_clip.rs"]
mod clip;
#[path = "terminus_machine.rs"]
mod machine;
#[path = "terminus_ledger.rs"]
mod ledger;

/// O módulo `terminus` com as funções dos arquivos acima.
fn ours(module: HostModule) -> HostModule {
    let parts: [fn(HostModule) -> HostModule; 6] = [relay::register, procs::register, files::register, clip::register, machine::register, ledger::register];
    parts.into_iter().fold(module, |module, register| register(module))
}
// ── fim do bloco do R1 ──

const DECLARATIONS: &str = r#"
// ── Terminus R1 (src/terminus_relay.rs, terminus_proc.rs, terminus_files.rs, terminus_clip.rs); a S1 (a máquina, abaixo) e a S8 acrescentam aqui ──
/** Abre o canal do correio em `address`: no Windows um pipe nomeado (`\\.\pipe\…`), no Mac e no Linux um soquete Unix numa pasta só sua (0700). `busy`: outro programa já atende nesse nome, e ele nunca é tomado (tente de novo mais tarde: 2 s, 4 s… até 30 s). No mesmo endereço já aberto, `ok`. */
export function relayOpen(address: string): { ok: true } | { busy: true } | { error: string };
/** O próximo pedido do canal: a linha como chegou (JSON, até 64 KB) e o pid de quem conectou, dito pelo sistema. Null quando o canal fecha. */
export function relayNext(): Promise<{ id: number; line: string; pid: number | null } | null>;
/** Responde ao pedido `id` com uma linha (JSON). False se ele já passou do prazo (15 s; 45 s no `terminus_close`), quando quem pediu recebeu `{"error":"o Terminus não respondeu a tempo"}`, ou se o canal fechou. */
export function relayReply(id: number, reply: string): boolean;
/** Fecha o canal; quem ainda espera resposta recebe um erro. */
export function relayClose(): null;
/** Se alguém atende em `address` (só conecta e desliga; nada é enviado). */
export function relayProbe(address: string): Promise<boolean>;
/** Quem roda o app: o usuário, o uid e a pasta temporária (como o Node os dá), o endereço do canal do Electron (a conta do `relayAddress` dele) e as variáveis de pasta que estão definidas (LOCALAPPDATA, APPDATA, XDG_STATE_HOME, CLAUDE_CONFIG_DIR, TERMINUS_DATA_DIR…). */
export function whoami(): { user: string; uid: number | null; tmpdir: string; relay: string; env: Record<string, string> };
/** Para cada pid: o pai, o executável (o caminho, ou só o nome se o sistema não disser), o início (um marco por sistema: igual = o mesmo processo; no Windows o FILETIME, como em ~/.claude/sessions) e se roda. */
export function processTree(pids: number[]): Promise<Record<string, { ppid: number | null; exe: string | null; start: string | null; alive: boolean }>>;
/** Todos os processos da máquina: o pid, o pai, o nome e o executável (o caminho, quando o sistema diz; senão o nome). */
export function processList(): Promise<{ pid: number; ppid: number; name: string; exe: string }[]>;
/** Roda um programa nesta máquina: `input` vai pela entrada (e ela fecha), `env` acrescenta variáveis, `unset` tira (`NOME` ou `PREFIXO*`), `timeout` em ms (padrão 30 s, até 10 min; passou, o programa para e a promessa falha). Até 8 MiB de cada saída. */
export function runWithInput(cmd: string, args: string[], o?: { input?: string; cwd?: string; env?: Record<string, string>; unset?: string[]; timeout?: number }): Promise<{ code: number; stdout: string; stderr: string }>;
/** Uma chamada JSON-RPC ao núcleo do app (pelo `tm connect`): volta o `result`; o erro do núcleo vira exceção. Ex.: coreCall("terminal.run", { argv, cwd, env, labels, keep }). */
export function coreCall(method: string, params?: unknown): Promise<unknown>;
/** Um trecho de um arquivo da pasta pessoal: de `offset`, até `bytes` (padrão 1 MiB, até 16 MiB), cortado depois da última quebra de linha (a linha que ainda se escreve fica para depois; uma maior que `bytes` vem cortada). `next`: de onde ler em seguida; `size` menor que `offset`: o arquivo encolheu. Null se não existe. */
export function readRange(path: string, offset: number, bytes?: number): Promise<{ text: string; next: number; size: number } | null>;
/** Grava `text` (até 32 MiB) se o arquivo ainda é o esperado: `null`, não existe; `{ size, mtime }`, os de `fileInfo`; `{ sha256 }`. Por um temporário trocado no lugar, criando as pastas que faltam, só na pasta pessoal. Mudou: `{ stale: true, current }` e nada é gravado. */
export function writeFileIf(path: string, text: string, expected: null | { size: number; mtime: number } | { sha256: string }): Promise<{ ok: true; size: number; mtime: number; sha256: string } | { stale: true; current: { size: number; mtime: number } | null }>;
/** A imagem da área de transferência gravada em `dir` (na pasta pessoal) como `imagem-<data>-<sorteio>.<ext>`: PNG, JPG, GIF e WebP como vieram; BMP, TIFF e o resto em PNG; até 25 MB. Null sem imagem. */
export function pasteImage(dir: string): Promise<{ ok: true; path: string; size: number } | { error: string } | null>;
// ── Terminus S1 (src/terminus_machine.rs): a máquina ──
/** Uma leitura da máquina, sem abrir processo. `info`: a memória no formato do process.getSystemMemoryInfo() do Electron (KB; no Windows o "swap" é o compromisso: o limite e o que sobra dele; no Mac, também fileBacked e purgeable); `meminfo`: o /proc/meminfo (Linux); `swapusage`: o texto do `sysctl -n vm.swapusage` (Mac); `cpus`: os tempos somados de todos os núcleos, num só item no formato do os.cpus() (crescem; a CPU é a diferença entre duas leituras); `cores`: quantos núcleos; `disks`: os discos fixos (no Windows as letras, o do sistema primeiro, sem tirar os repetidos do Google Drive; no Mac "/"; no Linux "/" e "~" se for outro disco), em MB. */
export function machine(): Promise<{ platform: "win32" | "darwin" | "linux" | "other"; info: { total: number; free: number; swapTotal: number; swapFree: number; fileBacked?: number; purgeable?: number } | null; meminfo: string | null; swapusage: string | null; cpus: { times: { user: number; nice: number; sys: number; idle: number; irq: number } }[]; cores: number; disks: { name: string; freeMB: number; totalMB: number }[] }>;
/** Os processos com o pai, a memória em MB (no Windows a privada; no Mac e no Linux a residente; 0 se o sistema não deixa ler) e o início (ms desde 1970, ou null), do mais pesado para o mais leve; `n` corta nos `n` que mais pesam, 0 ou nada traz todos. */
export function topProcesses(n?: number): Promise<{ pid: number; ppid: number; name: string; mb: number; start: number | null }[]>;
/** Encerra o processo e tudo o que ele abriu (Windows: TerminateProcess em cada um; Mac e Linux: SIGTERM em cada um) e espera até 5 s ele sair. Recusa o sistema (pids até 4) e o próprio app. Já fechado: `ok` com killed 0. */
export function killTree(pid: number): Promise<{ ok: true; killed: number } | { error: string }>;
// ── Terminus S8 (src/terminus_ledger.rs): o livro-razão ──
/** Uma passada do livro-razão (o ledger-worker do Electron): na primeira vez carrega o `cacheFile` (o ledger.json, `{ v: 1, files, buckets }`) e o guarda na memória; lê o que cresceu em cada transcript de `root` (~/.claude/projects) dos últimos 8 dias; poda; e, se mudou, grava o `cacheFile` (temporário trocado no lugar, só se ele ainda é o que se leu ou gravou: `saved` diz o tamanho e a hora). `foreign`: outro programa gravou o `cacheFile` — nada se grava e a memória é esquecida. `busy`: outra passada está no meio. `rebuilt`: o arquivo era de outros caminhos e foi refeito do zero. Só na pasta pessoal. */
export function ledgerPass(root: string, cacheFile: string, o?: { now?: number }): Promise<{ ok: true; changed: boolean; rebuilt: boolean; files: number; sessions: number; read: number; ms: number; saved: { size: number; mtime: number } | null } | { foreign: true; current: { size: number; mtime: number } | null } | { busy: true }>;
/** Esquece o livro-razão da memória (o próximo `ledgerPass` relê o arquivo). */
export function ledgerForget(): Promise<null>;
// ── fim do bloco do R1 ──
/** The end of a text file: at most `bytes` (default 1 MiB), starting at a line. Null if it doesn't exist. */
export function readTail(path: string, bytes?: number): Promise<string | null>;
/** A file's size in bytes and last change in epoch milliseconds. Null if it doesn't exist. */
export function fileInfo(path: string): Promise<{ size: number; mtime: number } | null>;
/** The files in a folder (not its subfolders), with size and last change. Null if it doesn't exist. */
export function listFiles(dir: string): Promise<{ name: string; size: number; mtime: number }[] | null>;
/** For each pid: whether it runs, and its start (Windows: the FILETIME, as in ~/.claude/sessions; elsewhere null). */
export function processes(pids: number[]): Promise<Record<string, { alive: boolean; start: string | null }>>;
/** The notch (a window above every program): its state, or null where the app has none. `pointer`: the pointer is over its window; `active`: it has the keyboard; `work`: the screen's work area, in logical pixels. */
export function notch(): { supported: boolean; on: boolean; shown: boolean; layout: "top" | "symbol" | "side" | "float"; edge: "left" | "right"; fillet: number; bar: number; hotkey: string; hotkeyOk: boolean | null; screens: number; pointer: boolean; active: boolean; work: { width: number; height: number } } | null;
/** Asks the notch to: toggle, show, hide, on, off, layout-top|symbol|side|float, screen-next, screen-1…9, screen-cursor, focus-app (the main window to the front), release (the keyboard back to the program that had it). False when it isn't one of these, or there is no notch. */
export function notchAction(action: string): boolean;
/** The box the notch's body needs, in logical pixels (without the fillets): the window grows to it now and shrinks to it after the closing motion. */
export function notchFit(width: number, height: number): boolean;
"#;

/// Reads at most this much from a tail.
const MAX_TAIL: u64 = 32 << 20;

pub fn module() -> HostModule {
    ours(HostModule::new("terminus")) // Terminus R1: as funções dos arquivos nossos (o bloco acima)
        .async_function("readTail", |a| {
            let path = a.string(0)?.to_owned();
            let bytes = match a.get(1) {
                Some(HostValue::Number(n)) if *n > 0.0 => (*n as u64).min(MAX_TAIL),
                _ => 1 << 20,
            };
            Ok(blocking(move || read_tail(&path, bytes).map(|t| t.map(HostValue::from).unwrap_or(HostValue::Null))))
        })
        .async_function("fileInfo", |a| {
            let path = a.string(0)?.to_owned();
            Ok(blocking(move || file_info(&path).map(|i| i.map(|v| crate::mods::to_host(&v)).unwrap_or(HostValue::Null))))
        })
        .async_function("listFiles", |a| {
            let dir = a.string(0)?.to_owned();
            Ok(blocking(move || list_files(&dir).map(|l| l.map(|v| crate::mods::to_host(&v)).unwrap_or(HostValue::Null))))
        })
        .async_function("processes", |a| {
            let pids: Vec<u32> = match a.get(0) {
                Some(HostValue::Array(items)) => items.iter().filter_map(|v| if let HostValue::Number(n) = v { Some(*n as u32) } else { None }).collect(),
                _ => Vec::new(),
            };
            Ok(blocking(move || Ok(crate::mods::to_host(&processes(&pids)))))
        })
        .function("notch", |_| Ok(crate::mods::to_host(&crate::terminus_notch::state())))
        .function("notchAction", |a| Ok(HostValue::Bool(crate::terminus_notch::action(a.string(0)?))))
        .function("notchFit", |a| Ok(HostValue::Bool(crate::terminus_notch::fit(a.number(0)?, a.number(1)?))))
        .declarations(DECLARATIONS)
}

/// Runs `work` off the UI thread; the mod awaits its answer.
fn blocking(work: impl FnOnce() -> Result<HostValue, String> + Send + 'static) -> impl std::future::Future<Output = Result<HostValue, HostError>> + Send + 'static {
    let (tx, rx) = async_channel::bounded(1);
    std::thread::spawn(move || {
        let _ = tx.try_send(work());
    });
    async move { rx.recv().await.map_err(|e| HostError::new(e.to_string()))?.map_err(HostError::new) }
}

/// `path` if it is under the person's home, resolved.
fn in_home(path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(path);
    let home = std::env::home_dir().ok_or("no home folder")?;
    // Both resolved when the file exists (links, Windows' \\?\ form), else both as written.
    let inside = match (path.canonicalize(), home.canonicalize()) {
        (Ok(real), Ok(home)) => real.starts_with(home),
        _ => path.starts_with(&home),
    };
    if inside { Ok(path) } else { Err(format!("{} is outside the home folder", path.display())) }
}

fn missing(e: &std::io::Error) -> bool {
    e.kind() == std::io::ErrorKind::NotFound
}

pub fn read_tail(path: &str, bytes: u64) -> Result<Option<String>, String> {
    let path = in_home(path)?;
    let mut file = match std::fs::File::open(&path) {
        Ok(f) => f,
        Err(e) if missing(&e) => return Ok(None),
        Err(e) => return Err(format!("{}: {e}", path.display())),
    };
    let size = file.metadata().map_err(|e| e.to_string())?.len();
    let start = size.saturating_sub(bytes);
    file.seek(SeekFrom::Start(start)).map_err(|e| e.to_string())?;
    let mut buf = Vec::with_capacity((size - start) as usize);
    file.read_to_end(&mut buf).map_err(|e| e.to_string())?;
    // From the middle of a file: start after the first line break, so every line is whole.
    let from = if start > 0 { buf.iter().position(|&b| b == b'\n').map_or(buf.len(), |i| i + 1) } else { 0 };
    Ok(Some(String::from_utf8_lossy(&buf[from..]).into_owned()))
}

fn info(meta: &std::fs::Metadata) -> (u64, u64) {
    let mtime = meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
    (meta.len(), mtime)
}

pub fn file_info(path: &str) -> Result<Option<Value>, String> {
    let path = in_home(path)?;
    match std::fs::metadata(&path) {
        Ok(meta) => {
            let (size, mtime) = info(&meta);
            Ok(Some(json!({ "size": size, "mtime": mtime })))
        }
        Err(e) if missing(&e) => Ok(None),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

pub fn list_files(dir: &str) -> Result<Option<Value>, String> {
    let dir = in_home(dir)?;
    let entries = match std::fs::read_dir(&dir) {
        Ok(e) => e,
        Err(e) if missing(&e) => return Ok(None),
        Err(e) => return Err(format!("{}: {e}", dir.display())),
    };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else { continue };
        if !meta.is_file() {
            continue;
        }
        let (size, mtime) = info(&meta);
        out.push(json!({ "name": entry.file_name().to_string_lossy(), "size": size, "mtime": mtime }));
    }
    Ok(Some(Value::Array(out)))
}

pub fn processes(pids: &[u32]) -> Value {
    let mut out = serde_json::Map::new();
    for &pid in pids {
        let (alive, start) = process(pid);
        out.insert(pid.to_string(), json!({ "alive": alive, "start": start }));
    }
    Value::Object(out)
}

#[cfg(windows)]
fn process(pid: u32) -> (bool, Option<String>) {
    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    if pid == 0 {
        return (false, None);
    }
    // SAFETY: a handle we open and close here; the out-params are ours.
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return (false, None);
        }
        let mut code = 0u32;
        let alive = GetExitCodeProcess(handle, &mut code) != 0 && code == STILL_ACTIVE as u32;
        let zero = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
        let (mut created, mut exited, mut kernel, mut user) = (zero, zero, zero, zero);
        let start = (GetProcessTimes(handle, &mut created, &mut exited, &mut kernel, &mut user) != 0)
            .then(|| ((u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime)).to_string());
        CloseHandle(handle);
        (alive, start)
    }
}

#[cfg(unix)]
fn process(pid: u32) -> (bool, Option<String>) {
    // SAFETY: signal 0 only asks whether the process exists (EPERM: it does, someone else's).
    let alive = pid != 0
        && (unsafe { libc::kill(pid as libc::pid_t, 0) } == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM));
    (alive, None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tail_starts_at_a_line_and_missing_files_are_null() {
        let dir = std::env::home_dir().unwrap().join(format!(".terminus-host-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("t.jsonl");
        std::fs::write(&file, "first line\nsecond line\nthird\n").unwrap();
        let path = file.to_str().unwrap();
        assert_eq!(read_tail(path, 1 << 20).unwrap().as_deref(), Some("first line\nsecond line\nthird\n"));
        assert_eq!(read_tail(path, 14).unwrap().as_deref(), Some("third\n"));
        assert_eq!(file_info(path).unwrap().unwrap()["size"], 29);
        let listed = list_files(dir.to_str().unwrap()).unwrap().unwrap();
        assert_eq!(listed[0]["name"], "t.jsonl");
        assert_eq!(read_tail(dir.join("none").to_str().unwrap(), 10).unwrap(), None);
        #[cfg(unix)]
        assert!(read_tail("/etc/hostname", 10).is_err(), "outside the home folder");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn this_process_runs_and_pid_zero_does_not() {
        let me = processes(&[std::process::id(), 0]);
        assert_eq!(me[std::process::id().to_string()]["alive"], true);
        assert_eq!(me["0"]["alive"], false);
    }
}
