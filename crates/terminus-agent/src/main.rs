//! terminus-agent: o lado dos agentes do Terminus, num binário de console sem
//! Node e sem o app gráfico. Os lançadores que o doutor grava (o MCP em
//! `<dados>/relay/run.cmd|run.sh`, os ganchos em `<dados>/hooks/`, a
//! statusline em `<dados>/statusline/` e a linha do agy em `<dados>/agy/`) chamam:
//!
//!   terminus-agent mcp                      o servidor MCP "terminus" (o correio)
//!   terminus-agent hook role start|prompt   o papel da sessão no grupo
//!   terminus-agent hook stop                o fim de cada resposta no padrão
//!   terminus-agent statusline [--chain]     a statusline do Claude Code (e o retrato da sessão)
//!   terminus-agent agy-feed                 a linha de status do Antigravity CLI (e o retrato)
//!
//! Cada um é a cópia fiel de um script do Terminus em Electron (c2601d8):
//! src/relay/mcp-server.cjs, src/main/hooks/terminus-role.cjs,
//! src/main/hooks/terminus-stop.cjs, statusline/statusline.js,
//! statusline/chain.cjs e statusline/agy-feed.cjs, no mesmo protocolo, com os
//! mesmos textos e os mesmos arquivos.

mod agy;
mod clock;
mod hooks;
mod js;
mod mcp;
mod proc;
mod relay;
mod statusbar;
mod statusline;

use std::sync::Arc;

const USAGE: &str = "terminus-agent: o lado dos agentes do Terminus, sem Node

  terminus-agent mcp                      o servidor MCP \"terminus\" (o correio), por stdio
  terminus-agent hook role start|prompt   o papel da sessão no grupo (SessionStart, UserPromptSubmit)
  terminus-agent hook stop                confere o fim de cada resposta (Stop)
  terminus-agent statusline [--chain]     a statusline do Claude Code: a linha e o retrato da sessão em <dados>/feed
                                          (--chain: na frente da statusline de antes, em <dados>/statusline/original.json)
  terminus-agent agy-feed                 a linha de status do Antigravity CLI: a linha e o retrato em <dados>/agy/feed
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
        ["statusline", rest @ ..] => statusline::cli(rest),
        ["agy-feed", ..] => agy::cli(),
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
