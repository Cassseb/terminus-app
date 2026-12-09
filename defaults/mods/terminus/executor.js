// Terminus: o executor — o que o Terminus digita numa sessão por conta de um gatilho, de um grupo, do
// comando geral, de uma mensagem direta ou do correio. É o `runSessionAction` do main.mjs do Terminus em
// Electron (e o `relayDeliver`, o `relayToCodex` e o `codexEnsureSent` dele), sobre o terminal do app
// (term.js) no lugar do ajudante do Windows. Uma digitação por vez, a mesma fila das respostas do cartão.
//
//   createExecutor({ lane, term, typed, sleep?, log?, onDraftLost? })
//     lane(fn)  a fila única de digitação (service.js do F1; `createLane()` aqui serve de padrão): roda `fn`
//               depois das anteriores e devolve a promessa do que `fn` devolve.
//     term      term.js: terminalOf(session), screen(address), type(address, steps, sleep)
//     typed     o que o Terminus digitou, para o markTyped do engine.js: { note(sessionId, text), keys(sessionId) }
//               (`createTyped()` aqui serve de padrão)
//     sleep     (ms) => Promise; sem ele, o setTimeout que o serviço instala em globalThis
//     onDraftLost(session, text, stillStashed)  o rascunho que não voltou à caixa (o app o põe na área de
//               transferência e avisa; o executor nunca o perde calado)
//
//   executor.run(session, action, job?)   ação: { kind: 'text' | 'command' | 'model' | 'effort' | 'mode', ... }
//   executor.deliver(session, text, message?)   o correio (terminus_send): a mesma estrada, com `retry` onde
//                                         o Electron esperaria
//
//   session: { id, pid, cwd, agent?, state?, pending?, name? } — o retrato da sessão (agent vazio = Claude Code;
//            `state` ('idle' | 'busy' | 'waiting') e `pending` valem para o Codex)
//   job: { source: { kind: 'manual', what: 'message' } | { kind: 'relay', messageId } | ... } (opcional)
//
// O resultado é o do actions.js: { ok } | { retry, reason } (tente de novo mais tarde) | { error },
// com `draft: 'restored' | 'stashed' | 'lost' | 'none'` quando havia um rascunho seu na caixa.
//
// - Claude Code: `runAction` do actions.js sobre o term.js. Com uma pergunta aberta, a mensagem do gatilho
//   ou do grupo vai com a NOTCH_MARK na frente (não é a resposta); a sua mensagem direta, não.
// - Codex: espera ele parado e a caixa vazia (nunca por cima do rascunho), texto + Enter + o Enter de novo
//   que o Codex 0.160 às vezes pede para uma colagem comprida (codexEnsureSent).
// - Antigravity (agy, S4): o texto com ele parado e a caixa vazia, e o Enter até ela esvaziar (o relayToAgy e o
//   typeIntoAgy do Electron); o modelo e o esforço pelo settings.json dele (o switchAgyModel), que a parte `agents`
//   (units/agents-core.js) liga com `executor.attach({ agyModel })` — sem ela, `retry`. Só na aba do Terminus.
// - Sessão fora das abas do Terminus: `retry` no correio (a mensagem espera); erro nas ações.
// - Anota o que digitou (`typed.note`), para o texto do Terminus não virar resposta do usuário.

import { runAction } from './lib/actions.js';
import { NOTCH_MARK, typedKey } from './lib/pending.js';
import { agyPromptEmpty } from './lib/agents/agy.js';

const AGENT_LABEL = { codex: 'Codex', opencode: 'OpenCode', agy: 'Antigravity' };

/**
 * A caixa do prompt do Codex está vazia? A linha "›" mais de baixo, nas últimas
 * da tela: vazia, ou só a frase de espera dele (0.159: "Ask Codex to do
 * anything", depois "Ask a follow-up question"). null: não achei a caixa.
 * Cópia local, literal, de relay-host.mjs do Electron (codexPromptEmpty): quando o L1 trouxer
 * lib/relay-host.js, este trecho sai e o import passa a vir de lá.
 */
export function codexPromptEmpty(lines) {
  // as linhas em branco do fim do console (a janela é mais alta que o Codex) não contam
  const tail = (lines || []).filter((l) => String(l).trim()).slice(-12);
  for (let i = tail.length - 1; i >= 0; i--) {
    const m = /^\s*›(?:\s(.*))?$/.exec(tail[i]);
    if (!m) continue;
    const t = (m[1] ?? '').trim();
    return !t || /^(Ask Codex to do anything|Ask a follow-up question)$/.test(t);
  }
  return null;
}

/** A fila única: cada `fn` roda depois da anterior, ande bem ou mal. */
export function createLane() {
  let chain = Promise.resolve();
  return (fn) => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => null);
    return run;
  };
}

/**
 * O que o Terminus digitou em cada sessão (o `typedByNotch` do Electron): com a sessão trabalhando, o texto
 * entra na FILA dela, e a fila conta como a pessoa falando (pending.js) — o texto do gatilho não pode
 * desfazer a pergunta que espera você. `keys(id)` é o que o markTyped do pending.js recebe.
 */
export function createTyped({ now = Date.now, ttlMs = 6 * 3600e3, max = 30 } = {}) {
  /** @type {Map<string, Array<{ key: string, at: number }>>} */
  const bySession = new Map();
  const fresh = (id) => (bySession.get(id) ?? []).filter((x) => now() - x.at < ttlMs);
  return {
    note(sessionId, text) {
      const key = typedKey(text);
      if (!key) return;
      const list = fresh(sessionId);
      list.push({ key, at: now() });
      bySession.set(sessionId, list.slice(-max));
    },
    keys: (sessionId) => new Set(fresh(sessionId).map((x) => x.key)),
    forget: (sessionId) => bySession.delete(sessionId),
  };
}

const message = (e) => String(e?.message ?? e);

/**
 * S4: o texto na caixa do Antigravity CLI, nunca por cima de um rascunho; confere que foi (o `typeIntoAgy` do
 * Electron: o texto, depois o Enter numa chamada à parte, até 3 vezes, olhando a caixa). `relay`: o que não dá
 * agora espera (retry) em vez de errar. Também a resposta do cartão (units/agents-core.js) passa por aqui.
 */
export async function typeIntoAgy(term, address, text, { relay = false, sleep, log = () => {}, note = () => {} } = {}) {
  const empty = agyPromptEmpty(await term.screen(address));
  if (empty === false) return relay ? { retry: true, reason: 'há um rascunho na caixa do Antigravity' } : { error: 'há um rascunho na caixa do Antigravity — apague ou envie antes' };
  if (empty === null) return relay ? { retry: true, reason: 'não achei a caixa do prompt do Antigravity' } : { error: 'não achei a caixa do prompt do Antigravity' };
  note(text);
  const t = await term.type(address, [{ text }, { wait: 600 }], sleep);
  if (!t?.ok) return { error: t?.error ?? 'não consegui digitar no terminal do Antigravity' };
  for (let i = 0; i < 3; i++) {
    await term.type(address, [{ key: 'enter' }], sleep);
    await sleep(900);
    if (agyPromptEmpty(await term.screen(address)) !== false) return { ok: true };
  }
  log('Antigravity: o texto ficou na caixa depois de 3 Enters');
  return { error: 'o texto ficou na caixa do Antigravity — aperte Enter lá' };
}

export function createExecutor({ lane, term, typed, sleep, log = () => {}, onDraftLost = () => {} }) {
  const wait = sleep ?? ((ms) => new Promise((resolve) => globalThis.setTimeout(resolve, ms)));
  const typing = (fn) => Promise.resolve(lane(fn)).catch((e) => ({ error: message(e) }));
  const label = (agent) => AGENT_LABEL[agent] ?? agent;

  /** Sem aba do Terminus para a sessão: o correio espera (retry), a ação erra. */
  const outside = (viaRelay, who) =>
    viaRelay ? { retry: true, reason: `não achei o terminal ${who}` } : { error: `não achei a aba do Terminus ${who}: ela roda fora do Terminus, então só dá para agir nela pelo terminal dela` };

  /** O Codex 0.160 trata um texto comprido digitado de uma vez como colagem e pode segurar o Enter que vem logo depois. */
  async function codexEnsureSent(address) {
    for (let i = 0; i < 3; i++) {
      await wait(900);
      const empty = codexPromptEmpty(await term.screen(address));
      if (empty !== false) {
        if (i) log(`Codex: a mensagem foi depois de ${i} Enter${i > 1 ? 's' : ''} a mais`);
        return;
      }
      await term.type(address, [{ key: 'enter' }], wait);
    }
    log('Codex: a mensagem ficou na caixa depois de 3 Enters a mais');
  }

  /** S4: o que a parte `agents` liga (o `agyModel`); sem ela, o modelo do Antigravity espera (retry). */
  const hooks = { agyModel: null };

  /**
   * S4: a aba de uma sessão do Codex ou do Antigravity: a que a parte `agents` achou subindo pelos pais do processo
   * (`where.terminal`: o codex.exe pode nascer de um node, filho do shell da aba); sem ela, a conta do term.js.
   */
  const agentAddress = async (session) => session.where?.terminal || (await term.terminalOf(session));

  /** Um texto ao Codex (o aviso do grupo, a mensagem direta, o correio): parado, com a caixa vazia. */
  function toCodex(session, text, viaRelay) {
    if (session.state !== 'idle' || session.pending?.kind === 'question' || session.pending?.kind === 'permission') return { retry: true, reason: 'o Codex está trabalhando ou esperando o usuário' };
    return typing(async () => {
      const address = await agentAddress(session);
      if (!address) return outside(viaRelay, 'do Codex');
      // nunca por cima do que o dono está escrevendo na caixa do Codex
      const empty = codexPromptEmpty(await term.screen(address));
      if (empty === false) return { retry: true, reason: 'há um rascunho na caixa do Codex' };
      if (empty === null) return { retry: true, reason: 'não achei a caixa do prompt do Codex' };
      typed.note(session.id, text);
      const t = await term.type(address, [{ text }, { wait: 900 }, { key: 'enter' }], wait);
      if (!t?.ok) return { error: t?.error ?? 'não consegui digitar no terminal do Codex' };
      await codexEnsureSent(address);
      return { ok: true };
    });
  }

  /** S4: um texto ao Antigravity (o aviso do grupo, o correio): parado, sem permissão pedindo, com a caixa vazia. */
  function toAgy(session, text, viaRelay) {
    if (session.state !== 'idle' || session.pending?.kind === 'permission') return Promise.resolve({ retry: true, reason: 'o Antigravity está trabalhando ou esperando o usuário' });
    return typing(async () => {
      const address = await agentAddress(session);
      if (!address) return outside(viaRelay, 'do Antigravity');
      return typeIntoAgy(term, address, text, { relay: true, sleep: wait, log, note: (t) => typed.note(session.id, t) });
    });
  }

  /** S4: o modelo e o esforço do Antigravity, pelo settings.json dele (a parte `agents`), só na aba do Terminus. */
  async function agyModel(session, action, viaRelay) {
    if (!hooks.agyModel) return { retry: true, reason: 'a parte dos agentes ainda não ligou' };
    if (!(await agentAddress(session))) return outside(viaRelay, 'do Antigravity');
    try {
      return await hooks.agyModel(session, action);
    } catch (e) {
      return { error: message(e) };
    }
  }

  /** A linha que vai para a caixa do prompt (a mensagem, o comando, o /model do seletor). */
  const typedText = (action) => (action.kind === 'text' ? action.text : action.kind === 'command' ? action.command : action.kind === 'model' || action.kind === 'effort' ? '/model' : '');

  /**
   * A ação de um gatilho, de um grupo ou do dono numa sessão (o `runSessionAction` do Electron).
   * @returns {Promise<{ ok?: boolean, retry?: boolean, reason?: string, error?: string, draft?: string, [k: string]: any }>}
   */
  function run(session, action, job) {
    if (!session?.id) return Promise.resolve({ error: 'sessão desconhecida' });
    const viaRelay = job?.source?.kind === 'relay';
    const agent = session.agent || 'claude';
    // um texto ao Codex vai pela mesma digitação do correio
    if (agent === 'codex' && action?.kind === 'text') return toCodex(session, session.pending && !String(action.text).startsWith(NOTCH_MARK) ? `${NOTCH_MARK} ${action.text}` : action.text, viaRelay);
    // o Antigravity CLI (S4): o texto como o do correio (sem a marca: o Electron não a põe); o modelo e o esforço
    if (agent === 'agy' && action?.kind === 'text') return toAgy(session, action.text, viaRelay);
    if (agent === 'agy' && (action?.kind === 'model' || action?.kind === 'effort')) return agyModel(session, action, viaRelay);
    if (agent !== 'claude') return Promise.resolve({ error: `gatilhos e grupos agem só nas sessões do Claude Code e do Antigravity (esta é do ${label(agent)})` });

    const yours = job?.source?.kind === 'manual' && job.source.what === 'message';
    // com uma pergunta aberta, a mensagem do gatilho ou do grupo vai marcada: não é a resposta
    if (!yours && action?.kind === 'text' && session.pending && !String(action.text).startsWith(NOTCH_MARK)) action = { ...action, text: `${NOTCH_MARK} ${action.text}` };
    return typing(async () => {
      const address = await term.terminalOf(session);
      if (!address) return outside(viaRelay, 'da sessão');
      if (!yours) typed.note(session.id, typedText(action));
      return runAction({
        action,
        io: {
          agent: 'claude',
          readScreen: () => term.screen(address),
          type: (steps) => term.type(address, steps, wait),
          sleep: wait,
          draftLost: (text, stashed) => onDraftLost(session, text, stashed),
        },
      });
    });
  }

  /**
   * A mensagem que uma sessão mandou pelo terminus_send, entregue na outra (o `relayDeliver` do Electron).
   * Pelo Claude Code, digitada pela mesma estrada das mensagens de grupo; pelo Codex, com ele parado e a caixa vazia.
   */
  function deliver(session, text, message) {
    const agent = session?.agent || 'claude';
    if (agent === 'claude') {
      if (session.state === 'waiting') return Promise.resolve({ retry: true, reason: 'esperando uma resposta do usuário' });
      return run(session, { kind: 'text', text }, { source: { kind: 'relay', messageId: message?.id } });
    }
    if (agent === 'codex') return toCodex(session, text, true);
    if (agent === 'agy') return toAgy(session, text, true);
    return Promise.resolve({ retry: true, reason: `o ${label(agent)} ainda não recebe mensagens do correio (lê com terminus_inbox)` });
  }

  /** S4: a parte `agents` liga o que o executor não alcança sozinho (o settings.json do Antigravity). */
  function attach({ agyModel: fn = null } = {}) {
    hooks.agyModel = typeof fn === 'function' ? fn : null;
  }

  return { run, deliver, attach };
}
