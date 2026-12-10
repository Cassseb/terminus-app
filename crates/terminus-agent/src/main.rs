//! terminus-agent: o lado dos agentes do Terminus, num binário de console sem
//! Node e sem o app gráfico. Os lançadores que o doutor grava (o MCP em
//! `<dados>/relay/run.cmd|run.sh`, os ganchos em `<dados>/hooks/`) chamam:
//!
//!   terminus-agent mcp                      o servidor MCP "terminus" (o correio)
//!   terminus-agent hook role start|prompt   o papel da sessão no grupo
//!   terminus-agent hook stop                o fim de cada resposta no padrão
//!
//! Cada um é a cópia fiel de um script do Terminus em Electron (c2601d8):
//! src/relay/mcp-server.cjs, src/main/hooks/terminus-role.cjs e
//! src/main/hooks/terminus-stop.cjs, no mesmo protocolo e com os mesmos textos.

mod hooks;
mod js;
mod mcp;
mod relay;

use std::sync::Arc;

const USAGE: &str = "terminus-agent: o lado dos agentes do Terminus, sem Node

  terminus-agent mcp                      o servidor MCP \"terminus\" (o correio), por stdio
  terminus-agent hook role start|prompt   o papel da sessão no grupo (SessionStart, UserPromptSubmit)
  terminus-agent hook stop                confere o fim de cada resposta (Stop)
  terminus-agent --version
";

fn main() {
    let args: Vec<String> = std::env::args_os().skip(1).map(|a| a.to_string_lossy().into_owned()).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let code = match args.as_slice() {
        // o que vem depois é ignorado, como no Node (o --no-sandbox do AppImage)
        ["mcp", ..] => mcp::serve(Arc::new(|op: &str, args: &serde_json::Value, timeout| relay::ask(op, args, &relay::address(), timeout))),
        ["hook", "role", rest @ ..] => hooks::role_cli(rest.first() == Some(&"prompt")),
        ["hook", "stop", ..] => hooks::stop_cli(),
        ["--version" | "-V" | "version"] => {
            println!("terminus-agent {}", env!("CARGO_PKG_VERSION"));
            0
        }
        ["--help" | "-h" | "help"] => {
            print!("{USAGE}");
            0
        }
        _ => {
            eprint!("{USAGE}");
            2
        }
    };
    std::process::exit(code);
}
