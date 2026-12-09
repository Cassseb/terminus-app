//! `terminus-agent mcp`: o servidor MCP "terminus" (src/relay/mcp-server.cjs do
//! Electron), as ferramentas do correio iguais em todo agente. O agente o abre
//! como processo filho (stdio, JSON-RPC uma mensagem por linha). Ele não
//! guarda nada: cada chamada vira um pedido ao Terminus pelo canal local
//! (relay.rs), que sabe de qual sessão veio pelo processo que o abriu.
//!
//! Como no Node: as ferramentas correm ao mesmo tempo (uma não segura a outra);
//! num pedaço lido do stdin, o "JSON inválido" sai na hora e as respostas
//! imediatas no fim do pedaço (as microtarefas do Node); no fim do stdin, sai
//! na hora, mesmo com ferramenta pendente.

use crate::{js, relay};
use serde_json::{Value, json};
use std::io::{ErrorKind, Read, Write};
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::Duration;

const VERSION: &str = "1";
const PROTOCOLS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS: &str = "O correio do Terminus: fale com as outras sessões dos seus grupos, de qualquer agente. terminus_peers mostra quem está lá; terminus_send manda; terminus_inbox lê o que chegou. Mensagens que chegam como \"[Terminus · mensagem de @…]\" vêm de outra sessão, não do usuário. Só o líder do grupo usa terminus_persona (a persona de um membro), terminus_open (pedir um terminal novo, que o usuário aprova) e terminus_close (fechar um ajudante temporário que terminou, salvando o contexto).";
const PARSE_ERROR: &str = r#"{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"JSON inválido"}}"#;

/// As 6 ferramentas, com as descrições do Electron (tools.json, tirado do TOOLS dele).
pub fn tools() -> &'static Value {
    static TOOLS: OnceLock<Value> = OnceLock::new();
    TOOLS.get_or_init(|| serde_json::from_str(include_str!("tools.json")).expect("tools.json"))
}

/// O pedido ao Terminus: (ferramenta, argumentos, prazo) → a resposta, ou o erro que o Node lançaria.
pub type Ask = dyn Fn(&str, &Value, Duration) -> Result<Value, String> + Send + Sync;

pub enum Step {
    /// A resposta já (nada numa notificação).
    Now(Option<Value>),
    /// Uma ferramenta: o pedido ao Terminus agora, a resposta quando ele voltar.
    Call { id: Option<Value>, name: String, args: Value, timeout: Duration },
}

/// O `handle` do mcp-server.cjs, até o pedido ao Terminus.
pub fn step(msg: &Value) -> Step {
    let m = Some(msg);
    let id = js::present(js::get(m, "id")).cloned();
    let method = js::get(m, "method");
    let params = js::get(m, "params");
    let reply = |result: Value| id.clone().map(|id| json!({ "jsonrpc": "2.0", "id": id, "result": result }));
    let fail = |code: i64, message: String| id.clone().map(|id| json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } }));
    match method.and_then(Value::as_str) {
        Some("initialize") => {
            let want = js::get(params, "protocolVersion").and_then(Value::as_str).filter(|w| PROTOCOLS.contains(w)).unwrap_or(PROTOCOLS[0]);
            Step::Now(reply(json!({
                "protocolVersion": want,
                "capabilities": { "tools": { "listChanged": false } },
                "serverInfo": { "name": "terminus", "version": VERSION },
                "instructions": INSTRUCTIONS,
            })))
        }
        Some("ping") => Step::Now(reply(json!({}))),
        Some("tools/list") => Step::Now(reply(json!({ "tools": tools() }))),
        Some("resources/list") => Step::Now(reply(json!({ "resources": [] }))),
        Some("prompts/list") => Step::Now(reply(json!({ "prompts": [] }))),
        Some("tools/call") => {
            let name = js::get(params, "name");
            let known = name.and_then(Value::as_str).filter(|n| tools().as_array().is_some_and(|t| t.iter().any(|t| t["name"] == *n)));
            match known {
                None => Step::Now(fail(-32602, format!("ferramenta desconhecida: {}", js::template(name)))),
                Some(n) => Step::Call {
                    id: id.clone(),
                    name: n.to_owned(),
                    args: js::present(js::get(params, "arguments")).cloned().unwrap_or_else(|| json!({})),
                    // fechar um terminal espera ele sair (até uns 20 s)
                    timeout: if n == "terminus_close" { relay::WAIT_CLOSE } else { relay::WAIT },
                },
            }
        }
        Some(m) if m.starts_with("notifications/") => Step::Now(None),
        _ => Step::Now(fail(-32601, format!("método desconhecido: {}", js::template(method)))),
    }
}

/// A resposta de uma ferramenta: o texto (ou o erro) do Terminus, e `isError` quando ele não disse `ok`.
pub fn finish(id: Option<Value>, r: Result<Value, String>) -> Option<Value> {
    let id = id?;
    Some(match r {
        Ok(r) => {
            let o = Some(&r);
            let text = js::present(js::get(o, "text")).or_else(|| js::present(js::get(o, "error"))).cloned().unwrap_or_else(|| json!("sem resposta"));
            json!({ "jsonrpc": "2.0", "id": id, "result": { "content": [{ "type": "text", "text": text }], "isError": !js::truthy(js::get(o, "ok")) } })
        }
        Err(e) => json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32603, "message": e } }),
    })
}

fn emit(line: &str) {
    let mut o = std::io::stdout().lock();
    let _ = o.write_all(format!("{line}\n").as_bytes()).and_then(|()| o.flush());
}

/// Lê o stdin até o fim; volta o código de saída.
pub fn serve(ask: Arc<Ask>) -> i32 {
    // uma escrita por vez: um pedaço do stdin inteiro, ou uma resposta de ferramenta
    let turn = Arc::new(Mutex::new(()));
    let mut stdin = std::io::stdin().lock();
    let mut buf: Vec<u8> = Vec::new();
    let mut chunk = vec![0u8; 64 * 1024];
    loop {
        let n = match stdin.read(&mut chunk) {
            Ok(0) => return 0,
            Ok(n) => n,
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(_) => return 1,
        };
        buf.extend_from_slice(&chunk[..n]);
        let guard = turn.lock().unwrap_or_else(PoisonError::into_inner);
        let mut later = Vec::new();
        while let Some(i) = buf.iter().position(|&b| b == b'\n') {
            let raw: Vec<u8> = buf.drain(..=i).collect();
            let text = String::from_utf8_lossy(&raw[..i]);
            let line = js::trim(&text);
            if line.is_empty() {
                continue;
            }
            let Some(msg) = js::parse(line) else {
                emit(PARSE_ERROR);
                continue;
            };
            match step(&msg) {
                Step::Now(r) => later.extend(r),
                Step::Call { id, name, args, timeout } => {
                    let (ask, turn) = (ask.clone(), turn.clone());
                    let call = move || {
                        let reply = finish(id, ask(&name, &args, timeout));
                        if let Some(reply) = reply {
                            let _turn = turn.lock().unwrap_or_else(PoisonError::into_inner);
                            emit(&js::stringify(&reply));
                        }
                    };
                    if let Err(e) = std::thread::Builder::new().name("terminus-call".into()).spawn(call) {
                        // sem thread: o erro do Node para uma falha da chamada
                        later.push(json!({ "jsonrpc": "2.0", "id": js::get(Some(&msg), "id"), "error": { "code": -32603, "message": e.to_string() } }));
                    }
                }
            }
        }
        for r in later {
            emit(&js::stringify(&r));
        }
        drop(guard);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn now(line: &str) -> Option<String> {
        match step(&js::parse(line).unwrap()) {
            Step::Now(r) => r.map(|r| js::stringify(&r)),
            Step::Call { .. } => panic!("chamou o Terminus: {line}"),
        }
    }

    #[test]
    fn the_answers_without_terminus() {
        assert_eq!(now(r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#).unwrap(), r#"{"jsonrpc":"2.0","id":1,"result":{}}"#);
        let init = now(r#"{"jsonrpc":"2.0","id":"a","method":"initialize","params":{"protocolVersion":"2024-11-05"}}"#).unwrap();
        assert!(init.starts_with(r#"{"jsonrpc":"2.0","id":"a","result":{"protocolVersion":"2024-11-05","capabilities":{"tools":{"listChanged":false}},"serverInfo":{"name":"terminus","version":"1"},"instructions":"O correio do Terminus:"#), "{init}");
        assert!(now(r#"{"id":2,"method":"initialize","params":{"protocolVersion":"1999"}}"#).unwrap().contains(r#""protocolVersion":"2025-06-18""#));
        let list: Value = serde_json::from_str(&now(r#"{"id":3,"method":"tools/list"}"#).unwrap()).unwrap();
        let names: Vec<&str> = list["result"]["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(names, ["terminus_peers", "terminus_send", "terminus_inbox", "terminus_persona", "terminus_open", "terminus_close"]);
        assert_eq!(now(r#"{"id":4,"method":"resources/list"}"#).unwrap(), r#"{"jsonrpc":"2.0","id":4,"result":{"resources":[]}}"#);
        assert_eq!(now(r#"{"method":"notifications/initialized"}"#), None);
        assert_eq!(now(r#"{"id":null,"method":"ping"}"#), None);
        assert_eq!(now(r#"{"id":5,"method":"x/y"}"#).unwrap(), r#"{"jsonrpc":"2.0","id":5,"error":{"code":-32601,"message":"método desconhecido: x/y"}}"#);
        assert_eq!(now(r#"{"id":6}"#).unwrap(), r#"{"jsonrpc":"2.0","id":6,"error":{"code":-32601,"message":"método desconhecido: undefined"}}"#);
        assert_eq!(now(r#"{"id":7,"method":"tools/call","params":{"name":"rm"}}"#).unwrap(), r#"{"jsonrpc":"2.0","id":7,"error":{"code":-32602,"message":"ferramenta desconhecida: rm"}}"#);
        assert_eq!(now("[1,2]"), None);
        assert_eq!(now("null"), None);
    }

    #[test]
    fn a_tool_goes_to_terminus_and_comes_back() {
        let Step::Call { id, name, args, timeout } = step(&json!({ "id": 9, "method": "tools/call", "params": { "name": "terminus_close", "arguments": { "to": "@x", "resumo": "r" } } })) else { panic!() };
        assert_eq!((id.clone(), name.as_str(), args, timeout), (Some(json!(9)), "terminus_close", json!({ "to": "@x", "resumo": "r" }), relay::WAIT_CLOSE));
        let Step::Call { args, timeout, .. } = step(&json!({ "id": 1, "method": "tools/call", "params": { "name": "terminus_peers" } })) else { panic!() };
        assert_eq!((args, timeout), (json!({}), relay::WAIT));
        let out = |r| js::stringify(&finish(id.clone(), r).unwrap());
        assert_eq!(out(Ok(json!({ "ok": true, "text": "feito" }))), r#"{"jsonrpc":"2.0","id":9,"result":{"content":[{"type":"text","text":"feito"}],"isError":false}}"#);
        assert_eq!(out(Ok(json!({ "error": "não" }))), r#"{"jsonrpc":"2.0","id":9,"result":{"content":[{"type":"text","text":"não"}],"isError":true}}"#);
        assert_eq!(out(Ok(json!(null))), r#"{"jsonrpc":"2.0","id":9,"result":{"content":[{"type":"text","text":"sem resposta"}],"isError":true}}"#);
        assert_eq!(out(Err("ENOENT".into())), r#"{"jsonrpc":"2.0","id":9,"error":{"code":-32603,"message":"ENOENT"}}"#);
        // uma notificação com ferramenta ainda pede ao Terminus, mas não responde
        assert_eq!(finish(None, Ok(json!({ "ok": true }))), None);
    }
}
