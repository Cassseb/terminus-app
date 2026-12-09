//! Terminus: a máquina — a memória, a CPU, os discos, os processos que pesam e
//! fechar um deles (S1). Esqueleto do R1, já registrado no módulo `terminus`
//! (src/terminus_host.rs): a S1 põe as funções em `register` e as declarações
//! no bloco do R1 de `DECLARATIONS`. As features do `windows-sys` que ela usa
//! (`Win32_System_ProcessStatus`, `Win32_System_SystemInformation`) já estão
//! no Cargo.toml.

use herdr_shell::HostModule;

/// As funções da máquina no módulo `terminus` (nenhuma ainda).
pub fn register(m: HostModule) -> HostModule {
    m
}
