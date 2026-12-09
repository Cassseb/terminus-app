//! Terminus (R1): o canal do correio. O servidor MCP `terminus` de cada agente
//! (src/relay/mcp-server.cjs do Terminus em Electron) pede por um canal local:
//! uma linha JSON de ida, uma de volta, e a conexão fecha. Aqui o app serve
//! esse canal; quem responde é o mod (a parte do correio).
//!
//! - `relayOpen(address)`: no Windows, um pipe nomeado (`\\.\pipe\…`) aberto só
//!   como a primeira instância (`FILE_FLAG_FIRST_PIPE_INSTANCE`): se outro
//!   programa já serve o nome, volta `busy` e o nome nunca é tomado. No Mac e
//!   no Linux, um soquete Unix numa pasta só do usuário (0700): um soquete que
//!   ainda responde nunca é apagado; o que sobrou de um app que morreu, sim.
//! - `relayNext()`: o próximo pedido, com o pid de quem conectou (dito pelo
//!   sistema, não pelo pedido).
//! - `relayReply(id, reply)`, `relayClose()`, `relayProbe(address)`.
//!
//! As regras são as do relay-host.mjs do Electron: uma linha de até 64 KB (maior,
//! a conexão fecha sem resposta); JSON ilegível volta `{"error":"pedido ilegível"}`
//! sem chegar ao mod; o mod tem 15 s para responder (o triplo no
//! `terminus_close`, que o cliente espera 45 s), e depois volta
//! `{"error":"o Terminus não respondeu a tempo"}`.
//!
//! Tentar de novo quando ocupado é de quem chama (o mod), que sabe pelo modo
//! (espelho ou dono) se ainda deve querer o canal.

use herdr_shell::{HostModule, HostValue};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::{ErrorKind, Read, Write};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, mpsc};
use std::time::{Duration, Instant};

/// A linha mais longa que se aceita (a do relay-host.mjs).
pub const MAX_LINE: usize = 64 * 1024;
/// Quanto o mod tem para responder: o prazo do cliente (mcp-server.cjs).
pub const WAIT: Duration = Duration::from_secs(15);
/// Quanto se espera a linha de quem conectou.
const READ_LIMIT: Duration = Duration::from_secs(15);

const LATE: &str = r#"{"error":"o Terminus não respondeu a tempo"}"#;
const UNREADABLE: &str = r#"{"error":"pedido ilegível"}"#;
const CLOSED: &str = r#"{"error":"o correio do Terminus fechou"}"#;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Um pedido para o mod.
#[derive(Debug)]
pub struct Item {
    pub id: u64,
    pub line: String,
    pub pid: Option<u32>,
}

/// O que o canal, as conexões e o mod dividem.
pub struct Shared {
    stop: AtomicBool,
    next: AtomicU64,
    wait: Duration,
    /// Os pedidos que esperam resposta: o id e por onde ela volta à conexão.
    pending: Mutex<HashMap<u64, mpsc::Sender<String>>>,
    items: async_channel::Sender<Item>,
}

impl Shared {
    fn stopped(&self) -> bool {
        self.stop.load(Ordering::SeqCst)
    }

    /// Se o pedido ainda espera (um que passou do prazo não vai mais ao mod).
    pub fn waiting(&self, id: u64) -> bool {
        lock(&self.pending).contains_key(&id)
    }

    /// Entrega a resposta do mod à conexão que espera; false se ela já desistiu.
    pub fn reply(&self, id: u64, reply: &str) -> bool {
        let Some(tx) = lock(&self.pending).remove(&id) else { return false };
        // uma linha só: num JSON a quebra só aparece fora das strings, onde vale um espaço
        tx.send(reply.replace(['\r', '\n'], " ")).is_ok()
    }

    /// A resposta a uma linha que chegou: a do mod, ou o erro.
    fn answer(&self, line: &[u8], pid: Option<u32>) -> String {
        let text = String::from_utf8_lossy(line);
        let text = text.trim_end_matches('\r');
        let Ok(request) = serde_json::from_str::<Value>(text) else { return UNREADABLE.into() };
        // o `terminus_close` salva o contexto e fecha um terminal: o cliente espera 45 s por ele
        let wait = if request.get("op").and_then(Value::as_str) == Some("terminus_close") { self.wait * 3 } else { self.wait };
        let id = self.next.fetch_add(1, Ordering::SeqCst) + 1;
        let (tx, rx) = mpsc::channel();
        lock(&self.pending).insert(id, tx);
        if self.stopped() || self.items.try_send(Item { id, line: text.to_owned(), pid }).is_err() {
            lock(&self.pending).remove(&id);
            return CLOSED.into();
        }
        match rx.recv_timeout(wait) {
            Ok(reply) => reply,
            Err(mpsc::RecvTimeoutError::Timeout) => {
                lock(&self.pending).remove(&id);
                // a resposta que chegou junto com o prazo ainda vale
                rx.try_recv().unwrap_or_else(|_| LATE.into())
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => CLOSED.into(),
        }
    }
}

enum Line {
    Got(Vec<u8>),
    TooLong,
    Gone,
}

/// A primeira linha de uma conexão. `more` lê o que chegou: 0 é o fim, e
/// `WouldBlock`/`TimedOut` é "nada ainda".
fn read_line(mut more: impl FnMut(&mut [u8]) -> std::io::Result<usize>, shared: &Shared) -> Line {
    let start = Instant::now();
    let mut buf = Vec::new();
    let mut chunk = vec![0u8; 16 * 1024];
    loop {
        match more(&mut chunk) {
            Ok(0) => return Line::Gone,
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if let Some(i) = buf.iter().position(|&b| b == b'\n') {
                    if i > MAX_LINE {
                        return Line::TooLong;
                    }
                    buf.truncate(i);
                    return Line::Got(buf);
                }
                if buf.len() > MAX_LINE {
                    return Line::TooLong;
                }
            }
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted) => {}
            Err(_) => return Line::Gone,
        }
        if shared.stopped() || start.elapsed() > READ_LIMIT {
            return Line::Gone;
        }
    }
}

/// Uma conexão: a linha, a resposta, e acabou. A linha grande demais fecha a
/// conexão sem resposta, como no Electron.
fn serve(shared: &Shared, pid: Option<u32>, more: impl FnMut(&mut [u8]) -> std::io::Result<usize>, out: &mut impl Write) {
    let reply = match read_line(more, shared) {
        Line::Gone | Line::TooLong => return,
        Line::Got(line) => shared.answer(&line, pid),
    };
    let _ = out.write_all(format!("{reply}\n").as_bytes());
    let _ = out.flush();
}

/// O canal aberto.
pub struct Server {
    address: String,
    shared: Arc<Shared>,
    items: async_channel::Receiver<Item>,
    accept: Option<std::thread::JoinHandle<()>>,
    #[cfg(unix)]
    identity: (u64, u64),
}

pub enum Opened {
    Ok(Server),
    Busy,
    Error(String),
}

impl Server {
    /// Abre o canal em `address`; `wait` é o prazo do mod para cada resposta.
    pub fn open(address: &str, wait: Duration) -> Opened {
        let (tx, rx) = async_channel::unbounded();
        let shared = Arc::new(Shared { stop: AtomicBool::new(false), next: AtomicU64::new(0), wait, pending: Mutex::new(HashMap::new()), items: tx });
        match sys::listen(address, shared.clone()) {
            sys::Bind::Ok(listener) => Opened::Ok(Server {
                address: address.to_owned(),
                shared,
                items: rx,
                accept: Some(listener.accept),
                #[cfg(unix)]
                identity: listener.identity,
            }),
            sys::Bind::Busy => Opened::Busy,
            sys::Bind::Error(e) => Opened::Error(e),
        }
    }

    pub fn reply(&self, id: u64, reply: &str) -> bool {
        self.shared.reply(id, reply)
    }

    fn shutdown(&mut self) {
        let Some(accept) = self.accept.take() else { return };
        self.shared.stop.store(true, Ordering::SeqCst);
        self.shared.items.close();
        // quem ainda espera resposta recebe o erro de fechado
        lock(&self.shared.pending).clear();
        sys::wake(&self.address);
        let until = Instant::now() + Duration::from_secs(2);
        while !accept.is_finished() && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(5));
        }
        if accept.is_finished() {
            let _ = accept.join();
        }
        #[cfg(unix)]
        sys::remove_if_ours(&self.address, self.identity);
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.shutdown();
    }
}

/// O canal do app (um só).
static OPEN: Mutex<Option<Server>> = Mutex::new(None);

fn open(address: &str) -> Value {
    let mut open = lock(&OPEN);
    if let Some(server) = open.as_ref() {
        return if server.address == address {
            json!({ "ok": true })
        } else {
            json!({ "error": format!("o correio já está aberto em {}: feche antes (relayClose)", server.address) })
        };
    }
    match Server::open(address, WAIT) {
        Opened::Ok(server) => {
            *open = Some(server);
            json!({ "ok": true })
        }
        Opened::Busy => json!({ "busy": true }),
        Opened::Error(e) => json!({ "error": e }),
    }
}

pub fn register(m: HostModule) -> HostModule {
    m.function("relayOpen", |a| Ok(crate::mods::to_host(&open(a.string(0)?))))
        .async_function("relayNext", |_| {
            let channel = lock(&OPEN).as_ref().map(|s| (s.items.clone(), s.shared.clone()));
            Ok(async move {
                let Some((items, shared)) = channel else { return Ok(HostValue::Null) };
                while let Ok(item) = items.recv().await {
                    // o que passou do prazo já teve o erro como resposta: não vai ao mod
                    if shared.waiting(item.id) {
                        return Ok(crate::mods::to_host(&json!({ "id": item.id, "line": item.line, "pid": item.pid })));
                    }
                }
                Ok(HostValue::Null)
            })
        })
        .function("relayReply", |a| {
            let id = a.integer(0)?;
            let reply = a.string(1)?;
            Ok(HostValue::Bool(id > 0 && lock(&OPEN).as_ref().is_some_and(|s| s.reply(id as u64, reply))))
        })
        .function("relayClose", |_| {
            let server = lock(&OPEN).take();
            drop(server);
            Ok(HostValue::Null)
        })
        .async_function("relayProbe", |a| {
            let address = a.string(0)?.to_owned();
            Ok(super::blocking(move || Ok(HostValue::Bool(sys::probe(&address)))))
        })
}

#[cfg(windows)]
mod sys {
    use super::{Duration, Read, Shared};
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle};
    use std::sync::Arc;
    use windows_sys::Win32::Foundation::{ERROR_ACCESS_DENIED, ERROR_PIPE_BUSY, ERROR_PIPE_CONNECTED, GetLastError, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_DUPLEX};
    use windows_sys::Win32::System::Pipes::{
        ConnectNamedPipe, CreateNamedPipeW, GetNamedPipeClientProcessId, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT, PeekNamedPipe,
    };

    const BUFFER: u32 = 64 * 1024;
    /// De quanto em quanto se olha se a linha chegou (sem ficar preso num ReadFile).
    const POLL: Duration = Duration::from_millis(5);

    pub struct Listener {
        pub accept: std::thread::JoinHandle<()>,
    }

    pub enum Bind {
        Ok(Listener),
        Busy,
        Error(String),
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(Some(0)).collect()
    }

    /// Uma instância do pipe; a primeira só se ninguém tiver o nome.
    fn instance(name: &[u16], first: bool) -> Result<OwnedHandle, u32> {
        let open = PIPE_ACCESS_DUPLEX | if first { FILE_FLAG_FIRST_PIPE_INSTANCE } else { 0 };
        let mode = PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS;
        // SAFETY: `name` termina em 0; sem atributos de segurança (os padrão, como os do Node).
        let h = unsafe { CreateNamedPipeW(name.as_ptr(), open, mode, PIPE_UNLIMITED_INSTANCES, BUFFER, BUFFER, 0, std::ptr::null()) };
        if h == INVALID_HANDLE_VALUE {
            // SAFETY: sem argumentos; o erro desta thread.
            return Err(unsafe { GetLastError() });
        }
        // SAFETY: um handle válido que acabamos de criar, de mais ninguém.
        Ok(unsafe { OwnedHandle::from_raw_handle(h as RawHandle) })
    }

    pub fn listen(address: &str, shared: Arc<Shared>) -> Bind {
        if !address.starts_with(r"\\.\pipe\") {
            return Bind::Error(format!("{address} não é um pipe nomeado (\\\\.\\pipe\\…)"));
        }
        let name = wide(address);
        let first = match instance(&name, true) {
            Ok(h) => h,
            // o nome já tem dono (outro Terminus, ou o Electron): nunca se toma
            Err(ERROR_ACCESS_DENIED | ERROR_PIPE_BUSY) => return Bind::Busy,
            Err(e) => return Bind::Error(format!("o canal {address} não abriu: {}", std::io::Error::from_raw_os_error(e as i32))),
        };
        match std::thread::Builder::new().name("terminus-relay".into()).spawn(move || accept(name, first, shared)) {
            Ok(accept) => Bind::Ok(Listener { accept }),
            Err(e) => Bind::Error(e.to_string()),
        }
    }

    fn accept(name: Vec<u16>, first: OwnedHandle, shared: Arc<Shared>) {
        let mut listening = first;
        loop {
            // SAFETY: o handle é nosso e vive até o fim da chamada.
            let connected = unsafe { ConnectNamedPipe(listening.as_raw_handle() as HANDLE, std::ptr::null_mut()) } != 0
                // SAFETY: sem argumentos; o erro desta thread.
                || unsafe { GetLastError() } == ERROR_PIPE_CONNECTED;
            if shared.stopped() {
                return;
            }
            // a próxima instância antes de atender: quem chega acha o canal (ou espera, ocupado)
            let mut next = None;
            for _ in 0..50 {
                match instance(&name, false) {
                    Ok(h) => {
                        next = Some(h);
                        break;
                    }
                    Err(_) => std::thread::sleep(Duration::from_millis(20)),
                }
            }
            if connected {
                let conn = std::fs::File::from(listening);
                let shared = shared.clone();
                let _ = std::thread::Builder::new().name("terminus-relay-conn".into()).spawn(move || serve(conn, &shared));
            }
            match next {
                Some(h) => listening = h,
                None => {
                    tracing::warn!("terminus relay: no new pipe instance, the channel stops");
                    return;
                }
            }
        }
    }

    fn serve(conn: std::fs::File, shared: &Shared) {
        let h = conn.as_raw_handle() as HANDLE;
        let mut raw = 0u32;
        // SAFETY: handle nosso, saída nossa.
        let pid = (unsafe { GetNamedPipeClientProcessId(h, &mut raw) } != 0 && raw != 0).then_some(raw);
        let mut reader = &conn;
        let more = |chunk: &mut [u8]| -> std::io::Result<usize> {
            let mut avail = 0u32;
            // SAFETY: só pergunta quantos bytes esperam; nada é copiado.
            if unsafe { PeekNamedPipe(h, std::ptr::null_mut(), 0, std::ptr::null_mut(), &mut avail, std::ptr::null_mut()) } == 0 {
                return Ok(0); // o outro lado fechou
            }
            if avail == 0 {
                std::thread::sleep(POLL);
                return Err(std::io::ErrorKind::WouldBlock.into());
            }
            let n = (avail as usize).min(chunk.len());
            reader.read(&mut chunk[..n])
        };
        let mut writer = &conn;
        super::serve(shared, pid, more, &mut writer);
        // FlushFileBuffers: o cliente leu a resposta antes de a conexão fechar
        let _ = conn.sync_all();
    }

    fn connect(address: &str) -> std::io::Result<std::fs::File> {
        std::fs::OpenOptions::new().read(true).write(true).open(address)
    }

    /// Acorda o `ConnectNamedPipe` que espera, para a thread ver que fechou.
    pub fn wake(address: &str) {
        for _ in 0..100 {
            match connect(address) {
                Err(e) if e.raw_os_error() == Some(ERROR_PIPE_BUSY as i32) => std::thread::sleep(Duration::from_millis(10)),
                _ => return,
            }
        }
    }

    /// Se alguém serve o nome (ocupado também é alguém).
    pub fn probe(address: &str) -> bool {
        match connect(address) {
            Ok(_) => true,
            Err(e) => e.raw_os_error() == Some(ERROR_PIPE_BUSY as i32),
        }
    }
}

#[cfg(unix)]
mod sys {
    use super::{Duration, ErrorKind, Read, Shared};
    use std::os::unix::fs::{DirBuilderExt, FileTypeExt, MetadataExt, PermissionsExt};
    use std::os::unix::net::{UnixListener, UnixStream};
    use std::path::Path;
    use std::sync::Arc;

    /// A espera de cada leitura (o prazo todo é o READ_LIMIT).
    const POLL: Duration = Duration::from_millis(100);

    pub struct Listener {
        pub accept: std::thread::JoinHandle<()>,
        /// O soquete que criamos (dispositivo e inode): só ele sai no fim.
        pub identity: (u64, u64),
    }

    pub enum Bind {
        Ok(Listener),
        Busy,
        Error(String),
    }

    /// A pasta do soquete: criada 0700; a que já existe tem de ser do usuário, e fica 0700.
    fn private_dir(socket: &Path) -> Result<(), String> {
        let dir = socket.parent().filter(|d| !d.as_os_str().is_empty()).ok_or_else(|| format!("{}: sem pasta", socket.display()))?;
        if !dir.exists() {
            std::fs::DirBuilder::new().recursive(true).mode(0o700).create(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        }
        let meta = std::fs::symlink_metadata(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        // SAFETY: getuid não falha.
        let me = unsafe { libc::getuid() };
        if !meta.is_dir() || meta.uid() != me {
            return Err(format!("a pasta do canal ({}) não é uma pasta sua", dir.display()));
        }
        if meta.mode() & 0o077 != 0 {
            std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700)).map_err(|e| format!("{}: {e}", dir.display()))?;
        }
        Ok(())
    }

    pub fn listen(address: &str, shared: Arc<Shared>) -> Bind {
        let path = Path::new(address);
        if !path.is_absolute() {
            return Bind::Error(format!("{address} não é um caminho absoluto"));
        }
        if let Err(e) = private_dir(path) {
            return Bind::Error(e);
        }
        let mut tries = 0;
        let listener = loop {
            match UnixListener::bind(path) {
                Ok(l) => break l,
                Err(e) if e.kind() == ErrorKind::AddrInUse => {
                    // alguém atende: nunca se apaga (regra do relay-host.mjs)
                    if UnixStream::connect(path).is_ok() || tries >= 3 {
                        return Bind::Busy;
                    }
                    tries += 1;
                    // ninguém atende: a sobra de um app que morreu; só um soquete sai
                    match std::fs::symlink_metadata(path) {
                        Ok(m) if m.file_type().is_socket() => {
                            let _ = std::fs::remove_file(path);
                        }
                        Ok(_) => return Bind::Error(format!("{address} existe e não é um soquete")),
                        Err(_) => {}
                    }
                }
                Err(e) => return Bind::Error(format!("o canal {address} não abriu: {e}")),
            }
        };
        let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
        let identity = match std::fs::symlink_metadata(path) {
            Ok(m) => (m.dev(), m.ino()),
            Err(e) => return Bind::Error(format!("{address}: {e}")),
        };
        match std::thread::Builder::new().name("terminus-relay".into()).spawn(move || accept(listener, shared)) {
            Ok(accept) => Bind::Ok(Listener { accept, identity }),
            Err(e) => Bind::Error(e.to_string()),
        }
    }

    fn accept(listener: UnixListener, shared: Arc<Shared>) {
        for conn in listener.incoming() {
            if shared.stopped() {
                return;
            }
            let Ok(conn) = conn else {
                std::thread::sleep(Duration::from_millis(20));
                continue;
            };
            let shared = shared.clone();
            let _ = std::thread::Builder::new().name("terminus-relay-conn".into()).spawn(move || serve(conn, &shared));
        }
    }

    fn serve(conn: UnixStream, shared: &Shared) {
        let pid = peer_pid(&conn);
        let _ = conn.set_read_timeout(Some(POLL));
        let mut reader = &conn;
        let more = |chunk: &mut [u8]| reader.read(chunk);
        let mut writer = &conn;
        super::serve(shared, pid, more, &mut writer);
        let _ = conn.shutdown(std::net::Shutdown::Write);
    }

    #[cfg(target_os = "linux")]
    fn peer_pid(conn: &UnixStream) -> Option<u32> {
        use std::os::fd::AsRawFd;
        // SAFETY: uma struct de inteiros; zero é um valor válido.
        let mut cred: libc::ucred = unsafe { std::mem::zeroed() };
        let mut len = std::mem::size_of::<libc::ucred>() as libc::socklen_t;
        // SAFETY: getsockopt escreve no máximo `len` bytes em `cred`.
        let ok = unsafe { libc::getsockopt(conn.as_raw_fd(), libc::SOL_SOCKET, libc::SO_PEERCRED, &mut cred as *mut libc::ucred as *mut libc::c_void, &mut len) } == 0;
        (ok && cred.pid > 0).then_some(cred.pid as u32)
    }

    #[cfg(target_os = "macos")]
    fn peer_pid(conn: &UnixStream) -> Option<u32> {
        use std::os::fd::AsRawFd;
        let mut pid: libc::pid_t = 0;
        let mut len = std::mem::size_of::<libc::pid_t>() as libc::socklen_t;
        // SAFETY: getsockopt escreve no máximo `len` bytes em `pid`.
        let ok = unsafe { libc::getsockopt(conn.as_raw_fd(), libc::SOL_LOCAL, libc::LOCAL_PEERPID, &mut pid as *mut libc::pid_t as *mut libc::c_void, &mut len) } == 0;
        (ok && pid > 0).then_some(pid as u32)
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    fn peer_pid(_: &UnixStream) -> Option<u32> {
        None
    }

    /// Acorda o `accept` que espera, para a thread ver que fechou.
    pub fn wake(address: &str) {
        let _ = UnixStream::connect(address);
    }

    pub fn probe(address: &str) -> bool {
        UnixStream::connect(address).is_ok()
    }

    /// Apaga o soquete só se ainda for o nosso (outro app pode ter aberto o seu no mesmo caminho).
    pub fn remove_if_ours(address: &str, identity: (u64, u64)) {
        if let Ok(m) = std::fs::symlink_metadata(address)
            && (m.dev(), m.ino()) == identity
        {
            let _ = std::fs::remove_file(address);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    static N: AtomicUsize = AtomicUsize::new(0);

    /// Um endereço só deste teste (nunca o do Electron).
    fn address() -> String {
        let n = N.fetch_add(1, Ordering::SeqCst);
        #[cfg(windows)]
        let a = format!(r"\\.\pipe\terminus-relay-test-{}-{n}", std::process::id());
        #[cfg(unix)]
        let a = std::env::temp_dir().join(format!("terminus-test-{}-{n}", std::process::id())).join("relay.sock").to_string_lossy().into_owned();
        a
    }

    fn opened(address: &str, wait: Duration) -> Server {
        match Server::open(address, wait) {
            Opened::Ok(s) => s,
            Opened::Busy => panic!("{address}: busy"),
            Opened::Error(e) => panic!("{address}: {e}"),
        }
    }

    #[cfg(windows)]
    fn client(address: &str) -> std::fs::File {
        for _ in 0..200 {
            match std::fs::OpenOptions::new().read(true).write(true).open(address) {
                Ok(f) => return f,
                Err(_) => std::thread::sleep(Duration::from_millis(10)),
            }
        }
        panic!("{address}: no pipe to connect to")
    }

    #[cfg(unix)]
    fn client(address: &str) -> std::os::unix::net::UnixStream {
        std::os::unix::net::UnixStream::connect(address).unwrap()
    }

    /// Um cliente como o mcp-server.cjs: manda os bytes e lê uma linha ("" se a conexão fechou sem resposta).
    fn ask(address: &str, bytes: &[u8]) -> String {
        let mut c = client(address);
        let _ = c.write_all(bytes);
        let mut reply = Vec::new();
        let mut byte = [0u8; 1];
        while let Ok(1) = c.read(&mut byte) {
            if byte[0] == b'\n' {
                break;
            }
            reply.push(byte[0]);
        }
        String::from_utf8(reply).unwrap()
    }

    #[test]
    fn a_line_goes_to_the_mod_and_its_answer_comes_back() {
        let address = address();
        let server = opened(&address, WAIT);
        let (items, shared) = (server.items.clone(), server.shared.clone());
        let consumer = std::thread::spawn(move || {
            let item = items.recv_blocking().unwrap();
            assert!(shared.waiting(item.id));
            let request: Value = serde_json::from_str(&item.line).unwrap();
            // a resposta do mod pode ter quebras: vira uma linha só
            assert!(shared.reply(item.id, &format!("{{\"ok\":true,\n\"op\":{}}}", request["op"])));
            item
        });
        let reply = ask(&address, b"{\"v\":1,\"op\":\"terminus_peers\",\"args\":{}}\r\n");
        let item = consumer.join().unwrap();
        let reply: Value = serde_json::from_str(&reply).unwrap();
        assert_eq!(reply, json!({ "ok": true, "op": "terminus_peers" }));
        assert_eq!(item.line, r#"{"v":1,"op":"terminus_peers","args":{}}"#);
        // quem conectou, dito pelo sistema: este processo
        #[cfg(any(windows, target_os = "linux", target_os = "macos"))]
        assert_eq!(item.pid, Some(std::process::id()));
        // a resposta já dada não vale de novo
        assert!(!server.reply(item.id, "{}"));
        // JSON ilegível: o erro volta sem chegar ao mod
        assert_eq!(ask(&address, b"isto nao e json\n"), UNREADABLE);
        assert!(server.items.try_recv().is_err());
    }

    #[test]
    fn a_second_server_on_the_same_name_is_busy_and_the_name_frees_on_close() {
        let address = address();
        let first = opened(&address, WAIT);
        assert!(matches!(Server::open(&address, WAIT), Opened::Busy));
        assert!(sys::probe(&address));
        drop(first);
        // a conexão da sonda acima termina na thread dela, logo depois
        let free = (0..100).any(|_| {
            let busy = sys::probe(&address);
            if busy {
                std::thread::sleep(Duration::from_millis(20));
            }
            !busy
        });
        assert!(free, "closed, nobody serves {address}");
        #[cfg(unix)]
        assert!(!std::path::Path::new(&address).exists(), "the socket file goes with it");
        drop(opened(&address, WAIT));
    }

    #[test]
    fn a_line_over_64_kb_is_refused_and_one_under_it_passes() {
        let address = address();
        let server = opened(&address, WAIT);
        let mut big = vec![b'x'; MAX_LINE + 1000];
        big.push(b'\n');
        assert_eq!(ask(&address, &big), "", "closed without an answer");
        assert!(server.items.try_recv().is_err(), "nothing reached the mod");
        let (items, shared) = (server.items.clone(), server.shared.clone());
        let consumer = std::thread::spawn(move || {
            let item = items.recv_blocking().unwrap();
            assert!(shared.reply(item.id, &format!("{{\"len\":{}}}", item.line.len())));
        });
        let line = format!("{{\"op\":\"x\",\"pad\":\"{}\"}}", "y".repeat(60 * 1024));
        assert_eq!(ask(&address, format!("{line}\n").as_bytes()), format!("{{\"len\":{}}}", line.len()));
        consumer.join().unwrap();
    }

    #[test]
    fn no_answer_in_time_is_an_error_and_a_late_answer_is_refused() {
        let address = address();
        let server = opened(&address, Duration::from_millis(300));
        assert_eq!(ask(&address, b"{\"op\":\"terminus_peers\"}\n"), LATE);
        let item = server.items.try_recv().unwrap();
        assert!(!server.shared.waiting(item.id), "relayNext skips it");
        assert!(!server.reply(item.id, "{}"));
    }

    #[test]
    fn closing_answers_whoever_still_waits() {
        let address = address();
        let server = opened(&address, WAIT);
        let asker = {
            let address = address.clone();
            std::thread::spawn(move || ask(&address, b"{\"op\":\"terminus_send\"}\n"))
        };
        let item = server.items.recv_blocking().unwrap();
        assert!(server.shared.waiting(item.id));
        drop(server);
        assert_eq!(asker.join().unwrap(), CLOSED);
    }

    #[cfg(unix)]
    #[test]
    fn a_dead_socket_is_replaced_in_a_private_folder() {
        use std::os::unix::fs::PermissionsExt;
        let address = address();
        let dir = std::path::Path::new(&address).parent().unwrap().to_owned();
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();
        // a sobra de um app que morreu: o arquivo do soquete, sem ninguém atendendo
        drop(std::os::unix::net::UnixListener::bind(&address).unwrap());
        assert!(std::path::Path::new(&address).exists());
        let server = opened(&address, WAIT);
        assert_eq!(std::fs::metadata(&dir).unwrap().permissions().mode() & 0o777, 0o700);
        assert!(sys::probe(&address));
        drop(server);
        assert!(!std::path::Path::new(&address).exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_terminus_module_declares_every_function_it_registers() {
        super::super::module().validate().unwrap();
    }
}
