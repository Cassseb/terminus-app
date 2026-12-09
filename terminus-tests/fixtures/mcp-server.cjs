#!/usr/bin/env node
// O servidor MCP "terminus": as ferramentas do correio do Terminus, iguais em
// todo agente (Claude Code, Codex, Antigravity, OpenCode…). Cada agente o abre
// como um processo filho (stdio, JSON-RPC uma mensagem por linha). Ele não
// guarda nada: cada chamada vira um pedido ao Terminus pelo canal local
// (TERMINUS_RELAY), que sabe de qual sessão veio pelo processo que o abriu
// (o pai deste) e, no Claude Code, pelo CLAUDE_CODE_SESSION_ID.
// Roda no Node ou no próprio executável do Terminus (ELECTRON_RUN_AS_NODE=1).
'use strict';

const net = require('net');
const os = require('os');
const path = require('path');

const VERSION = '1';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

/** O canal do Terminus: o que a configuração mandou, ou a mesma conta de relay-host.mjs. */
function relayAddress(env = process.env) {
  if (env.TERMINUS_RELAY) return env.TERMINUS_RELAY;
  if (process.platform === 'win32') return `\\\\.\\pipe\\terminus-relay-${(os.userInfo().username || 'u').replace(/[^\w.-]/g, '_')}`;
  const uid = typeof process.getuid === 'function' ? process.getuid() : 'u';
  return path.join(os.tmpdir(), `terminus-${uid}`, 'relay.sock');
}

const TOOLS = [
  {
    name: 'terminus_peers',
    description:
      'Lista as outras sessões dos seus grupos no Terminus — de qualquer agente (Claude Code, Codex, Antigravity, OpenCode) —, com o @nome para mandar mensagem, o agente, o estado (livre, trabalhando, esperando o usuário) e a pasta. Use antes de mandar uma mensagem.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'terminus_send',
    description:
      'Manda uma mensagem a outra sessão de um grupo seu no Terminus, de qualquer agente. Ela chega lá como mensagem de outra sessão (não do usuário) assim que a sessão puder receber. Use para avisar de algo que afeta o trabalho dela, pedir uma parte do trabalho ou entregar um resultado. Junte tudo numa mensagem só e não mande só para cumprimentar.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'O @nome da sessão (de terminus_peers).' },
        message: { type: 'string', description: 'O texto da mensagem (até 6000 caracteres; para mais, grave num arquivo e mande o caminho).' },
      },
      required: ['to', 'message'],
      additionalProperties: false,
    },
  },
  {
    name: 'terminus_inbox',
    description: 'As mensagens que outras sessões mandaram para você pelo Terminus e que você ainda não leu. As longas chegam só por aqui.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  // as do líder do grupo (19/10): quem não lidera recebe a recusa com o motivo
  {
    name: 'terminus_persona',
    description:
      'Só para o LÍDER do grupo: dá a um membro a persona que combina com a parte dele (o foco: frontend, backend, seguranca, testes, revisor, docs, devops, dados ou uma do dono), ou tira a dele. A persona chega ao terminal do membro na hora. A do líder é sempre a de líder.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'O @nome do membro (de terminus_peers).' },
        persona: { type: 'string', description: 'O id da persona, ou "nenhuma" para tirar.' },
      },
      required: ['to', 'persona'],
      additionalProperties: false,
    },
  },
  {
    name: 'terminus_open',
    description:
      'Só para o LÍDER do grupo, e com cautela: pede ao usuário um terminal novo com uma persona para ajudar — só quando a parte for grande, de outra especialidade ou puder correr ao mesmo tempo; antes, use quem já está no grupo. Vira um cartão no Terminus e só abre com o clique do usuário; quando abrir, o terminal entra no grupo e recebe a tarefa em seu nome. Uso rápido (uma revisão, uma varredura, um texto): peça temporário e feche com terminus_close quando ele entregar.',
    inputSchema: {
      type: 'object',
      properties: {
        agente: { type: 'string', enum: ['claude', 'codex', 'agy'], description: 'O agente: claude (Claude Code), codex ou agy (Antigravity).' },
        persona: { type: 'string', description: 'O id da persona do terminal novo.' },
        tarefa: { type: 'string', description: 'O que ele vai fazer: o objetivo, o escopo, os arquivos e quando está pronto. Vai a ele como a sua primeira mensagem.' },
        motivo: { type: 'string', description: 'Por que o grupo precisa de mais um terminal, em uma frase (o usuário lê para decidir).' },
        temporario: { type: 'boolean', description: 'true: um ajudante de uso rápido, que você fecha ao terminar. As personas de uso rápido já nascem temporárias.' },
        modelo: { type: 'string', description: 'Opcional: o modelo (sonnet, opus, haiku; gpt-6.1-sol, gpt-6-luna; flash, argon), pela skill terminus-orquestracao.' },
        esforco: { type: 'string', description: 'Opcional: o esforço (low, medium, high…).' },
      },
      required: ['agente', 'persona', 'tarefa', 'motivo'],
      additionalProperties: false,
    },
  },
  {
    name: 'terminus_close',
    description:
      'Só para o LÍDER do grupo: fecha um ajudante TEMPORÁRIO que terminou a tarefa, salvando o contexto — o Terminus grava a nota com o seu resumo, as últimas mensagens dele e o jeito de reabrir a conversa, tira ele do grupo e fecha o terminal. Só fecha o que está parado (não no meio de um trabalho). Os membros fixos não fecham por aqui.',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'O @nome do ajudante temporário.' },
        resumo: { type: 'string', description: 'O que ele fez, onde está o resultado (arquivos, commits) e o que falta — o contexto que fica salvo.' },
      },
      required: ['to', 'resumo'],
      additionalProperties: false,
    },
  },
];

/** Um pedido ao Terminus: uma linha de ida, uma de volta. */
function ask(op, args, { address = relayAddress(), timeoutMs = 15000 } = {}) {
  return new Promise((resolve) => {
    const who = { claudeSession: process.env.CLAUDE_CODE_SESSION_ID || null, ppid: process.ppid, pid: process.pid, cwd: process.cwd() };
    let buf = '';
    let done = false;
    const end = (r) => {
      if (done) return;
      done = true;
      clearTimeout(t);
      try {
        c.destroy();
      } catch {}
      resolve(r);
    };
    const c = net.connect(address, () => c.write(`${JSON.stringify({ v: 1, op, args, who })}\n`));
    const t = setTimeout(() => end({ error: 'o Terminus não respondeu a tempo' }), timeoutMs);
    c.on('data', (d) => {
      buf += d;
      const i = buf.indexOf('\n');
      if (i < 0) return;
      try {
        end(JSON.parse(buf.slice(0, i)));
      } catch {
        end({ error: 'resposta ilegível do Terminus' });
      }
    });
    c.on('error', () => end({ error: 'o Terminus não está aberto nesta máquina (abra o app para falar com as outras sessões)' }));
    c.on('close', () => end({ error: 'o Terminus fechou a conexão' }));
  });
}

/** Responde a uma mensagem JSON-RPC (ou null para notificação). */
async function handle(msg, io = { ask }) {
  const { id, method, params } = msg || {};
  const reply = (result) => (id === undefined || id === null ? null : { jsonrpc: '2.0', id, result });
  const fail = (code, message) => (id === undefined || id === null ? null : { jsonrpc: '2.0', id, error: { code, message } });
  switch (method) {
    case 'initialize': {
      const want = params?.protocolVersion;
      return reply({
        protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'terminus', version: VERSION },
        instructions:
          'O correio do Terminus: fale com as outras sessões dos seus grupos, de qualquer agente. terminus_peers mostra quem está lá; terminus_send manda; terminus_inbox lê o que chegou. Mensagens que chegam como "[Terminus · mensagem de @…]" vêm de outra sessão, não do usuário. Só o líder do grupo usa terminus_persona (a persona de um membro), terminus_open (pedir um terminal novo, que o usuário aprova) e terminus_close (fechar um ajudante temporário que terminou, salvando o contexto).',
      });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS });
    case 'resources/list':
      return reply({ resources: [] });
    case 'prompts/list':
      return reply({ prompts: [] });
    case 'tools/call': {
      const name = params?.name;
      if (!TOOLS.some((t) => t.name === name)) return fail(-32602, `ferramenta desconhecida: ${name}`);
      // fechar um terminal espera ele sair (até uns 20 s)
      const r = await io.ask(name, params?.arguments ?? {}, name === 'terminus_close' ? { timeoutMs: 45000 } : undefined);
      const text = r?.text ?? r?.error ?? 'sem resposta';
      return reply({ content: [{ type: 'text', text }], isError: !r?.ok });
    }
    default:
      if (typeof method === 'string' && method.startsWith('notifications/')) return null;
      return fail(-32601, `método desconhecido: ${method}`);
  }
}

function serve(input = process.stdin, output = process.stdout) {
  let buf = '';
  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } })}\n`);
        continue;
      }
      Promise.resolve(handle(msg))
        .then((r) => r && output.write(`${JSON.stringify(r)}\n`))
        .catch((e) => msg.id != null && output.write(`${JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: String(e?.message || e) } })}\n`));
    }
  });
  input.on('end', () => process.exit(0));
}

module.exports = { handle, ask, relayAddress, TOOLS };
if (require.main === module) serve();
