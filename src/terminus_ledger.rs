//! Terminus: o livro-razão — o custo de cada sessão em fatias de 5 minutos,
//! lendo os transcripts (cerca de 1,3 GB), se o JavaScript não der conta (S8).
//! Esqueleto do R1, já registrado no módulo `terminus` (src/terminus_host.rs):
//! a S8 põe as funções em `register` e as declarações no bloco do R1 de
//! `DECLARATIONS`. O `readRange` (src/terminus_files.rs) já lê aos pedaços.

use herdr_shell::HostModule;

/// As funções do livro-razão no módulo `terminus` (nenhuma ainda).
pub fn register(m: HostModule) -> HostModule {
    m
}
