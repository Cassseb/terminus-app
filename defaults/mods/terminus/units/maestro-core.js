// Terminus · o miolo da parte `maestro` (pacote G7): o Maestro — o líder da máquina — com a caixa e as propostas. É
// o `createAssistant` do src/main/assistant.mjs do Terminus em Electron (c2601d8) — a fila de uma chamada por vez, o
// `claude -p` enxuto, a conversa própria com `--resume` e a rotação a 60 mil tokens, a medição, o assistant.json — e,
// do main.mjs dele, o `assistantContext`, o `assistantAsk`, o `readyProposals`, o `runProposal`, o
// `assistantProposal` e os lembretes do `assistantTick`. As regras puras são as de lib/assistant.js e
// lib/assistant-acts.js (sem mudar). Daqui, literal do assistant.mjs: o `ROLE`, as variáveis tiradas (`CHILD_ENV`), os
// 60 mil tokens e os 150 s (o terminus-tests/maestro-unit.test.mjs confere com o original quando o Electron está na
// máquina).
//
// A decisão D7 do dono: com o Terminus (Electron) aberto, o Maestro daqui fica DESLIGADO — não pode haver dois
// Maestros gastando. No espelho (e no parado) a caixa e a aba mostram o Maestro do Electron só para ler: o
// assistant.json DELE, relido quando muda, com o histórico e as propostas dele (sem "Fazer"), e a frase do porquê.
// Nada roda: nem `claude -p`, nem proposta, nem lembrete, nem gravação. Só no dono (mode.js: `owner`) ele pergunta,
// propõe e grava, no `<dados>/assistant/assistant.json` do modo (o `dataDir` da prova; na aposentadoria, o do
// Electron, adotado).
//
// Sem `herdr` aqui (os testes rodam no Node); o units/maestro.js liga as `deps` ao app:
//   deps.runWithInput(cmd, args, { input, cwd, env, unset, timeout }) → { code, stdout, stderr }   (o R1)
//   deps.findClaude() → Promise<caminho | null>      o Claude Code desta máquina (o `findClaude` do doutor do Electron)
//   deps.home                                        a pasta de casa (o ~/.codex/sessions que o Maestro lê)
//   deps.notify({ title, body, level })              o toast do app (o lembrete)
//   deps.playSound(kind)                             o som do app
//   deps.kill(address) → { ok } | { error }          fecha o terminal de uma aba (o `fechar_sessao`)
//   deps.openTab({ folder, argv?, name, space?, focus? }) → { ok } | { error }   uma aba nova (o `abrir`, a conversa)
//   deps.spaceOf(address) → id do espaço | null      o espaço da aba de uma sessão
//   deps.now?(), deps.log?(linha)
//
// O que esta parte expõe:
//   no retrato   snap.maestro = view(): { mode ('owner' | 'mirror' | 'parked' | 'loading'), source ('own' |
//                'electron'), live, owner, reason (a frase do porquê, ou null), enabled, busy (a função que roda),
//                asking [{ q, at }], config, metrics, history (todas, até 100, da mais velha à mais nova),
//                historyCount, reminders, sessionId, waiting (propostas esperando o clique), doing, canAsk, askOn,
//                remindOn, version }
//   atenção      svc.attend('maestro', …) os lembretes que chegaram (kind 'notice', `system: true`: com a janela
//                escondida, o aviso do sistema é do notch — D8), por 60 s
//   pedidos      'maestro.ask'            { text }              → { ok, answer } (lembrete) | { ok, pending } | { error }
//                'maestro.proposal'       { op: 'run' | 'drop', at, id } → { ok, running? } | { error }   (o clique)
//                'maestro.proposals.run'  { at }                → { ok, running } | { error }   ("Fazer todas", na ordem)
//                'maestro.config'         { …o que muda }       → { ok } | { error }
//                'maestro.history'                              → { ok, items }
//                'maestro.reminder.delete' { id }               → { ok } | { error }
//                'maestro.notice.dismiss' { id } | { all }      → { ok }
//                'maestro.open'                                 → a conversa num terminal (uma aba)
//                'maestro.status'                               → o diagnóstico
//   svc.maestro = { call(o), ask(text), config(), setConfig(patch), live(), why(), view(), history(),
//                   addReminder(r), removeReminder(id), ledger(), ready(), idle() }
//                (`ledger` e `ready`, do S2: o livro das chamadas para o histórico da aba, e "o dono com o arquivo lido")
//                `call({ fn, prompt, asked?, fiveUsed?, label?, oneShot?, forceOn? })` é o `assistant.call` do Electron:
//                as funções do S2 (diagnóstico, triagem…) e as Atualizações do S3 chamam o modelo por ele, na mesma
//                fila de uma chamada por vez, com os tetos (`canRun`) e a medição.
//
// O que a parte lê das outras (por contrato):
//   G1   svc.automation.apply(op, payload, snap, now) e .data ({ groups, triggers, jobs }) — as propostas de mensagem,
//        sessão, gatilho, grupo e fila; e o pedido 'answer' (store.js) para o `responder`.
//   S1   svc.machine.resources() → { text, killable: Map<pid, { pid, label, mb, sessionId, session }> } (o
//        `summarizeResources` do Electron: o texto vai ao pedido, e só o que está em `killable` se propõe encerrar);
//        svc.machine.killTree(pid) → { ok } | { error }. Sem a S1, o pedido diz "(não consegui ler agora)" e o
//        `encerrar` não vale.
//
// Uma coisa que muda do Electron, de propósito: a pergunta não segura a fila de pedidos do serviço (uma só, para todas
// as partes) pelos até 150 s do `claude -p`. O pedido 'maestro.ask' responde na hora ({ pending }) e a chamada segue
// numa tarefa da cópia anfitriã; a tela acompanha pelo retrato (`asking`, `busy`) e a resposta chega no histórico. O
// mesmo com o "Fazer" (o `responder` pede o 'answer', que é outro pedido: esperar de dentro travaria os dois). Se a
// cópia que perguntava fecha no meio, a chamada some com ela: o vigia (`LOST_MS`) solta a fila e diz "pergunte de novo".

import { FUNCTIONS, canRun, metrics, normalizeConfig, parseClaudeJson, parseReminder } from '../lib/assistant.js';
import { PROPOSAL_GUIDE, actSummary, answerFor, answerLabel, extrasText, findSession, parseProposals, parseWhen, pendingText } from '../lib/assistant-acts.js';
import { describeTrigger } from '../lib/automation.js';
import { handles as relayHandles } from '../lib/relay.js';
import { entriesFromTail, lastAssistantText } from '../lib/pending.js';
import { createJsonFile, WRITE_LIMIT, byteLength } from '../jsonfile.js';
import { draftWhyOf } from './leader-core.js';
import { terminalOfSession } from './members-core.js';
import { T } from '../texts/maestro.js';

// ── Do src/main/assistant.mjs do Electron, literal ──────────────────────────────────────────────────

export const ROLE = [
  // 19/10: o assistente virou o Maestro, o líder da máquina (o nome escolhido pelo dono)
  'Você é o Maestro do Terminus — o líder da máquina de um desenvolvedor que acompanha várias sessões do Claude Code, do Codex e do Antigravity ao mesmo tempo, pelo notch na tela. Você segue as ordens do dono (o usuário) e comanda os líderes dos grupos: direciona entre os projetos, raciona os recursos (os limites dos planos e a máquina) e encaminha as decisões.',
  'Responda em português do Brasil, direto e curto: até umas 8 linhas, em lista quando ajudar, sem rodeio e sem repetir a pergunta.',
  'Use só o que está no contexto que o Terminus manda e nos arquivos que você ler; se não souber, diga que não dá para saber pelo que há. Nunca invente.',
  'Os transcripts das sessões são JSONL grandes: quando precisar, leia com Grep ou com Read em trechos pequenos, nunca o arquivo inteiro.',
  'Quando a decisão envolver qual agente, modelo ou esforço usar, como dividir o trabalho ou o modo economia, siga a skill terminus-orquestracao (o SKILL.md e as references, na pasta de skills do Claude Code que você pode ler).',
  'Você não age nas sessões nem muda arquivos: só lê e responde. Quando o usuário pedir uma ação, você a propõe no formato que o pedido explica, e ele confirma cada uma no notch.',
].join(' ');

/**
 * As variáveis que fazem o Claude Code achar que é filho de outra sessão (o `CHILD_ENV` do Electron, nome a nome: o
 * `CLAUDE_CODE_*` inteiro levaria junto as do dono, como o `CLAUDE_CODE_GIT_BASH_PATH` de que o Windows precisa).
 */
export const CHILD_ENV = [
  'CLAUDECODE',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SSE_PORT',
];
/** Passou disto de entrada, a conversa recomeça (cada chamada carrega a conversa inteira). */
export const ROTATE_TOKENS = 60_000;
export const TIMEOUT_MS = 150_000;

// ── Os nossos ────────────────────────────────────────────────────────────────────────────────────────

/** O livro das chamadas e o histórico guardados (os do Electron). */
export const LEDGER_MAX = 2000;
export const HISTORY_MAX = 100;
/** A chamada que não volta em tanto tempo sumiu com a cópia que a fazia: a fila se solta. */
export const LOST_MS = TIMEOUT_MS + 30_000;
/** Os lembretes e o vigia (o `assistantTick` do Electron: 15 s). */
export const TICK_MS = 15_000;
/** De quanto em quanto se confere se o arquivo do Electron mudou (o espelho relê). */
export const MIRROR_EVERY_MS = 3000;
/** Quanto do fim do transcript se lê para a "última fala" de cada sessão. */
export const TAIL_BYTES = 256 << 10;
/** O lembrete que chegou fica na fila do que pede você por tanto tempo. */
export const NOTICE_KEEP_MS = 60_000;
/** O Claude Code achado vale por tanto tempo. */
const CLAUDE_CACHE_MS = 10 * 60_000;
/** O que a S1 leu da máquina vale por tanto (o `readResources` do Electron: 1 min). */
const RESOURCES_MS = 60_000;
/** O `ORGANIZE_QUIET_MS` do Electron: a sessão que acabou de parar não se fecha. */
const QUIET_MS = 60_000;

const message = (e) => String(e?.message ?? e);
const two = (n) => String(n).padStart(2, '0');
const WEEKDAY = ['dom.', 'seg.', 'ter.', 'qua.', 'qui.', 'sex.', 'sáb.'];

/** "09/12/2026, 15:30:00": o `toLocaleString('pt-BR')` do Electron (o QuickJS não tem Intl). */
export function stamp(ms) {
  const d = new Date(ms);
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}
/** "qua., 15:30": o `{ weekday: 'short', hour, minute }` do Electron. */
export const weekTime = (ms) => {
  const d = new Date(ms);
  return `${WEEKDAY[d.getDay()]}, ${two(d.getHours())}:${two(d.getMinutes())}`;
};
/** "15:30". */
export const hhmm = (ms) => {
  const d = new Date(ms);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
};
/** O `shortText` do main.mjs. */
export const shortText = (t, n) => {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/** A pasta do projeto do Claude Code para a pasta da sessão (`C:\a\b` → `C--a-b`): o primeiro palpite do transcript. */
export const projectSlug = (cwd) => String(cwd ?? '').replace(/[^A-Za-z0-9]/g, '-');

/** O argv do `claude -p` enxuto (o `runClaude` do Electron, na mesma ordem). */
export function claudeArgs({ model = 'default', effort = null, bare = false, resumeId = null, roleFile, addDirs = [] } = {}) {
  // `bare`: sem ferramenta nenhuma (o Terminus já mandou tudo resumido no pedido)
  const args = ['-p', '--output-format', 'json', '--setting-sources', '', '--tools', ...(bare ? [''] : ['Read', 'Grep', 'Glob']), '--system-prompt-file', roleFile];
  if (model && model !== 'default') args.push('--model', model);
  // o esforço baixo vale no Sonnet e no Opus (o Haiku não tem ajuste de esforço)
  if (effort && model !== 'haiku') args.push('--effort', effort);
  if (resumeId) args.push('--resume', resumeId);
  if (!bare) for (const d of addDirs) if (d) args.push('--add-dir', d);
  return args;
}

/** O assistant.json como o Electron o carrega (o `load` do createAssistant). */
export function normalizeData(d) {
  return {
    config: normalizeConfig(d?.config),
    sessionId: typeof d?.sessionId === 'string' ? d.sessionId : null,
    ledger: Array.isArray(d?.ledger) ? d.ledger : [],
    history: Array.isArray(d?.history) ? d.history.filter((h) => h && typeof h === 'object' && Number.isFinite(Number(h.at))) : [],
    reminders: Array.isArray(d?.reminders) ? d.reminders.filter((r) => r && typeof r === 'object' && Number.isFinite(Number(r.at))) : [],
  };
}

const parseData = (text) => {
  const d = JSON.parse(text);
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('formato desconhecido');
  return d;
};
/** O formato do Electron: `{ v: 1, config, sessionId, ledger, history, reminders }`, com 2 espaços. */
export const serializeData = (data) => JSON.stringify({ v: 1, ...data }, null, 2);

/** O que cabe no `writeTextFile` (1 MiB): sai primeiro o livro mais velho, depois o histórico mais velho. */
export function fitForDisk(data, limit = WRITE_LIMIT) {
  let d = data;
  const size = (x) => byteLength(serializeData(x));
  while (size(d) > limit && d.ledger.length > 200) d = { ...d, ledger: d.ledger.slice(Math.ceil(d.ledger.length / 4)) };
  while (size(d) > limit && d.history.length > 5) d = { ...d, history: d.history.slice(Math.ceil(d.history.length / 4)) };
  return d;
}

/** O retrato em texto, para o Maestro (o `assistantContext` do main.mjs): cada sessão, o estado, a pergunta aberta e a última fala. */
export function contextText({ snap, now, handles = new Map(), transcripts = new Map() }) {
  const lines = [`Agora: ${stamp(now)}.`];
  for (const w of snap?.limits?.windows ?? []) if (w.id === 'five_hour' || w.id === 'seven_day') lines.push(`Limite ${w.id === 'five_hour' ? 'de 5 h' : 'da semana'}: ${Math.round(w.used)}%${w.resetsAt ? `, reinicia ${weekTime(w.resetsAt)}` : ''}.`);
  lines.push('', 'Sessões abertas:');
  for (const s of snap?.sessions ?? []) {
    const tx = transcripts.get(s.id) ?? null;
    const file = s.agent ? null : tx?.file ?? null;
    const last = tx?.last ?? null;
    const since = s.since ? `há ${Math.max(1, Math.round((now - s.since) / 60_000))} min` : '';
    lines.push(
      `- @${handles.get(s.id) ?? s.name} — ${s.name} (${s.agent ?? 'claude'}) · ${s.state === 'busy' ? 'trabalhando' : s.state === 'waiting' ? 'esperando o usuário' : 'parada'} ${since} · pasta ${s.cwd}${s.git ? ` · ramo ${s.git.branch}` : ''}${s.model ? ` · ${s.model.label}` : ''}${s.ctx?.pct != null ? ` · contexto ${Math.round(s.ctx.pct)}%` : ''}${s.group ? ` · grupo ${s.group.name}${s.group.leader ? ' (líder)' : ''}` : ''}${file ? ` · transcript: ${file}` : ''}`,
    );
    if (s.pending) lines.push(`  aberto para o usuário: ${pendingText(s.pending)}`);
    if (last) lines.push(`  última fala: ${shortText(last, 400)}`);
  }
  return lines.join('\n');
}

/** O pedido inteiro ao Maestro (o `assistantAsk` do main.mjs): o retrato, os ids, a máquina, o guia e a pergunta. */
export const askPrompt = ({ context, extras, resources, question }) =>
  `${context}\n\n${extras}\n\nRecursos da máquina:\n${resources ?? '(não consegui ler agora)'}\n\n${PROPOSAL_GUIDE}\n\nPergunta do usuário: ${question}`;

/**
 * As propostas da resposta, prontas para a caixa (o `readyProposals` do main.mjs): o id, a frase, e o que impede de
 * fazer (a sessão que não existe). A pergunta que a proposta de resposta viu fica guardada: se mudar até o clique,
 * a proposta não vale mais.
 */
export function readyProposals(found, { sessions = [], handles = new Map(), killable = new Map(), now }) {
  const name = (ref) => {
    const r = findSession(ref, sessions, handles);
    return r.session ? r.session.name : String(ref);
  };
  return found.map((p, i) => {
    const out = { id: `p${now.toString(36)}${i}`, acao: p.acao, args: p.args, summary: actSummary(p.acao, p.args, name), status: 'proposed', error: null };
    // encerrar: só um processo que uma sessão abriu (um servidor, um teste), e a frase diz qual e quanto pesa
    if (p.acao === 'encerrar') {
      const k = killable.get(Number(p.args.pid));
      if (!k) {
        out.status = 'invalid';
        out.error = T.run.notKillable;
      } else out.summary = T.run.kill(k.label, k.pid, (k.mb / 1024).toFixed(1).replace('.', T.decimal), k.session);
    }
    const refs = p.acao === 'sessao' ? (Array.isArray(p.args.sessoes) ? p.args.sessoes : []) : ['mensagem', 'responder', 'fechar_sessao'].includes(p.acao) || (p.acao === 'abrir' && p.args.sessao) ? [p.args.sessao] : [];
    for (const ref of refs) {
      const r = findSession(ref, sessions, handles);
      if (r.error) {
        out.status = 'invalid';
        out.error = r.error;
      } else if (p.acao === 'responder') {
        out.pendingKey = r.session.pending?.key ?? null;
        // a opção pelo texto dela: é o que você lê antes de clicar
        const label = answerLabel(r.session.pending, p.args);
        if (label) out.summary = T.run.answerTo(r.session.name, label);
        if (!r.session.pending) {
          out.status = 'invalid';
          out.error = T.run.nothingOpen;
        }
      }
    }
    return out;
  });
}

/** Por que não fechar a sessão agora (o `keepWhy` do Organizar do Electron; null = pode). */
export async function keepWhy(s, { now = Date.now(), screen = async () => null } = {}) {
  if (s.agent) return T.keepWhy.agent;
  if (s.state === 'busy') return T.keepWhy.busy;
  if (s.state === 'waiting' || s.pending) return T.keepWhy.waiting;
  if (s.background || s.shells) return T.keepWhy.shells;
  if (s.since && now - s.since < QUIET_MS) return T.keepWhy.fresh;
  return draftWhyOf(await screen(s));
}

/** O que a S1 devolve, com o `killable` sempre um Map por pid. */
export function normalizeResources(d) {
  if (!d || typeof d !== 'object') return null;
  let killable = new Map();
  const k = d.killable;
  if (k instanceof Map) killable = new Map([...k].map(([pid, v]) => [Number(pid), v]));
  else if (Array.isArray(k)) killable = new Map(k.filter((x) => x && Number.isFinite(Number(x.pid))).map((x) => [Number(x.pid), x]));
  else if (k && typeof k === 'object') killable = new Map(Object.entries(k).map(([pid, v]) => [Number(pid), v]));
  return { text: typeof d.text === 'string' && d.text.trim() ? d.text : null, killable };
}

const parentOf = (p) => String(p ?? '').replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '');
const baseOf = (p) => String(p ?? '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';

// ── A parte ─────────────────────────────────────────────────────────────────────────────────────────

export function createMaestro(svc, deps = {}) {
  const now = deps.now ?? (() => Date.now());
  const log = (line) => (deps.log ?? ((l) => svc.log?.(l)))(`maestro: ${line}`);

  let data = normalizeData(null);
  let loaded = false;
  let loadError = null;
  let file = null;
  /** para que arquivo (e com que direito) ele foi aberto */
  let fileFor = null;
  /** o tamanho e a data da última leitura (o espelho relê quando muda) */
  let fileKey = null;
  let loading = null;
  /** a fila das chamadas (uma por vez) */
  let chain = Promise.resolve();
  /** a chamada que roda agora: { fn, since, epoch } */
  let busy = null;
  /** sobe quando o vigia solta a fila: a chamada antiga, se voltar, não mexe em mais nada */
  let epoch = 0;
  /** as perguntas na fila ou rodando: { q, at, lost? } */
  let asking = [];
  /** o "Fazer todas" em andamento: { at } */
  let doing = null;
  /** os lembretes que chegaram (a atenção) */
  let notices = [];
  let resources = null;
  let claude = null;
  /** sessionId → caminho do transcript */
  const transcripts = new Map();
  const inflight = new Set();
  let version = 0;
  let metricsMemo = { key: '', value: null };

  const io = () => svc.io ?? null;
  const join = (...p) => (svc.io?.join ? svc.io.join(...p) : p.join('/'));
  const owner = () => svc.mode?.mode === 'owner' && svc.mode?.writes === true;
  const modeName = () => (svc.mode ? svc.mode.mode : 'loading');
  /** Por que não pergunta agora (null: pode). */
  const why = () => {
    if (!svc.mode) return T.why.loading;
    if (svc.mode.mode === 'mirror') return T.why.mirror;
    if (!owner()) return T.why.parked;
    if (!loaded) return T.why.loading;
    if (!data.config.enabled) return T.why.off;
    return null;
  };
  const live = () => why() === null;

  function changed() {
    version += 1;
    try {
      svc.tickNow?.();
    } catch {
      // sem serviço: o próximo retrato traz
    }
  }

  /** Roda `fn` fora do pedido (numa tarefa da anfitriã, quando há `cx`): o pedido responde já. */
  function detach(ctx, fn) {
    let done;
    const p = new Promise((resolve) => {
      done = resolve;
    });
    inflight.add(p);
    const run = async () => {
      try {
        await fn();
      } catch (e) {
        log(message(e));
      } finally {
        inflight.delete(p);
        done();
      }
    };
    if (typeof ctx?.cx?.spawn === 'function') ctx.cx.spawn(async () => run());
    else run();
    return p;
  }

  // ── o arquivo ─────────────────────────────────────────────────────────────────────────────────
  const readOnly = (h) => ({
    readTail: h.readTail,
    fileInfo: h.fileInfo,
    write: async () => {
      throw new Error('no espelho nada se grava');
    },
  });

  /** Lê o assistant.json quando precisa: no dono, uma vez por arquivo; no espelho e no parado, quando ele muda. */
  async function ensure() {
    const x = io();
    const path = x?.paths?.assistantFile;
    if (!x || !path || !svc.mode) return false;
    const mine = owner();
    const want = `${path}|${mine ? 'owner' : 'read'}`;
    if (fileFor === want && mine && loaded) return true;
    if (loading) return loading;
    loading = (async () => {
      try {
        const info = await x.fileInfo(path);
        const key = info ? `${info.size}|${info.mtime}` : 'none';
        if (fileFor === want && key === fileKey && loaded) return true;
        if (fileFor !== want) file = createJsonFile({ path, host: mine ? x.fileHost : readOnly(x.fileHost), parse: parseData, serialize: serializeData, empty: () => null, log: (l) => log(l) });
        const r = await file.load();
        if (r.ok) {
          data = normalizeData(r.value);
          loadError = null;
        } else {
          if (fileFor !== want) data = normalizeData(null);
          loadError = r.error ?? 'não li';
        }
        fileFor = want;
        fileKey = key;
        loaded = true;
        changed();
        return true;
      } catch (e) {
        log(`não li o assistant.json (${message(e)})`);
        return false;
      } finally {
        loading = null;
      }
    })();
    return loading;
  }

  async function save() {
    if (!owner() || !file) return;
    data = fitForDisk(data);
    let r = await file.save(data);
    // um escritor só (esta parte): o arquivo que mudou por fora perde para a memória, como no Electron
    if (r?.stale) r = await file.save(data, { force: true });
    if (r?.error) log(`não gravei o assistant.json (${r.error})`);
  }

  async function ensureRole(roleFile) {
    const x = io();
    try {
      const cur = await x.readText(roleFile);
      if (cur !== ROLE) await x.fileHost.write(roleFile, ROLE, cur ?? null);
    } catch (e) {
      log(`não gravei o papel (${message(e)})`);
    }
  }

  async function exists(dir) {
    const x = io();
    if (!dir || !x) return false;
    try {
      if (typeof x.listDir === 'function' && (await x.listDir(dir)) != null) return true;
      return (await x.fileInfo(dir)) != null;
    } catch {
      return false;
    }
  }

  /** O que o Maestro pode ler: os transcripts, as conversas do Codex e a skill de orquestração (os que existem). */
  async function readDirs() {
    const projects = io()?.paths?.projects;
    const claudeDir = projects ? parentOf(projects) : null;
    const list = [projects, deps.home ? join(deps.home, '.codex', 'sessions') : null, claudeDir ? join(claudeDir, 'skills', 'terminus-orquestracao') : null].filter(Boolean);
    const out = [];
    for (const d of list) if (await exists(d)) out.push(d);
    return out;
  }

  async function claudeBin() {
    if (claude && now() - claude.at < CLAUDE_CACHE_MS) return claude.path;
    let path = null;
    try {
      path = (await deps.findClaude?.()) ?? null;
    } catch (e) {
      log(`não achei o Claude Code (${message(e)})`);
    }
    claude = path ? { path, at: now() } : null;
    return path;
  }

  // ── a chamada (o `call` do createAssistant) ────────────────────────────────────────────────────
  async function runClaude(model, prompt, resume, { bare = false, effort = null } = {}) {
    const bin = await claudeBin();
    if (!bin) return { ok: false, error: T.err.noClaude, stdout: '' };
    const dir = io().paths.assistant;
    // o papel vai por arquivo: sem texto com espaços na linha de comando (o claude.cmd passa pelo cmd.exe)
    const roleFile = join(dir, 'papel.md');
    await ensureRole(roleFile);
    const args = claudeArgs({ model, effort, bare, resumeId: resume ? data.sessionId : null, roleFile, addDirs: bare ? [] : await readDirs() });
    // sem ferramenta, sem pensar antes (05/10): a resposta já vem toda resumida no pedido
    const env = bare ? { MAX_THINKING_TOKENS: '0' } : {};
    try {
      const r = await deps.runWithInput(bin, args, { input: prompt, cwd: dir, env, unset: CHILD_ENV, timeout: TIMEOUT_MS });
      const code = Number(r?.code);
      const stdout = String(r?.stdout ?? '');
      const stderr = String(r?.stderr ?? '');
      return { ok: code === 0, error: code === 0 ? null : (stderr || stdout).trim().slice(0, 300) || `saiu com ${code}`, stdout };
    } catch (e) {
      return { ok: false, error: message(e), stdout: '' };
    }
  }

  /**
   * Chama o Maestro para uma função. Uma por vez; o que não pode rodar agora (o modo, desligada, teto) volta com o
   * motivo, sem gastar.
   */
  function call({ fn, prompt, asked = false, fiveUsed = null, label = null, oneShot = false, forceOn = false } = {}) {
    if (!owner() || !loaded) return Promise.resolve({ ok: false, skipped: true, error: why() ?? T.why.loading });
    const gate = canRun({ fn, config: data.config, fiveUsed, ledger: data.ledger, now: now(), asked, forceOn });
    if (!gate.ok) return Promise.resolve({ ok: false, skipped: true, error: gate.reason });
    const run = chain.then(async () => {
      const mine = epoch;
      busy = { fn, since: now(), epoch: mine };
      changed();
      try {
        const model = data.config.functions[fn]?.model ?? 'default';
        // só a conversa com você continua a mesma (--resume); o resto vai avulso
        const resume = fn === 'ask' && !oneShot;
        const t0 = now();
        const spec = FUNCTIONS.find((f) => f.id === fn) ?? {};
        const how = { bare: !!spec.bare, effort: spec.effort ?? null };
        let raw = await runClaude(model, prompt, resume, how);
        let r = parseClaudeJson(raw.stdout);
        // a conversa guardada sumiu: recomeça uma
        if (!r.ok && resume && data.sessionId && /No conversation found|session.*not found/i.test(`${r.error ?? ''} ${raw.error ?? ''}`)) {
          data.sessionId = null;
          raw = await runClaude(model, prompt, resume, how);
          r = parseClaudeJson(raw.stdout);
        }
        if (!r.ok && !r.error) r.error = raw.error;
        // nada veio na saída (o programa nem rodou): o erro de verdade é o do programa, não "não veio em JSON"
        if (!r.ok && !raw.stdout.trim() && raw.error) r.error = raw.error;
        if (mine === epoch && resume && r.sessionId) data.sessionId = r.tokens && r.tokens.input > ROTATE_TOKENS ? null : r.sessionId;
        data.ledger = [...data.ledger, { fn, at: t0, model, ok: r.ok, costUsd: r.costUsd, tokens: r.tokens, durationMs: r.durationMs ?? now() - t0, label }].slice(-LEDGER_MAX);
        log(`${fn}${label ? ` (${label})` : ''} · ${model} · ${r.ok ? 'ok' : `erro: ${r.error}`} · US$ ${r.costUsd.toFixed(4)} · ${r.tokens ? `${r.tokens.input}+${r.tokens.output} tokens` : '-'}`);
        await save();
        return { ...r, model, ...(mine === epoch ? {} : { lost: true }) };
      } finally {
        if (busy?.epoch === mine) busy = null;
        changed();
      }
    });
    chain = run.catch(() => null);
    return run;
  }

  // ── o que fica guardado ─────────────────────────────────────────────────────────────────────────
  function addHistory(item) {
    data.history = [...data.history, item].slice(-HISTORY_MAX);
    changed();
    return save();
  }
  const findProposal = (at, id) => data.history.find((h) => h.at === at)?.proposals?.find((p) => p.id === id) ?? null;
  function setProposal(at, id, patch) {
    let hit = false;
    data.history = data.history.map((h) => {
      if (h.at !== at || !Array.isArray(h.proposals)) return h;
      return {
        ...h,
        proposals: h.proposals.map((p) => {
          if (p.id !== id) return p;
          hit = true;
          return { ...p, ...patch };
        }),
      };
    });
    if (hit) {
      changed();
      save();
    }
    return hit;
  }
  function addReminder(r) {
    data.reminders = [...data.reminders, r];
    changed();
    return save();
  }
  function removeReminder(id) {
    data.reminders = data.reminders.filter((r) => r.id !== id);
    changed();
    return save();
  }
  /** Os lembretes que chegaram à hora: saem da lista e voltam para avisar. */
  function dueReminders(t) {
    const due = data.reminders.filter((r) => r.at <= t);
    if (due.length) {
      data.reminders = data.reminders.filter((r) => r.at > t);
      changed();
      save();
    }
    return due;
  }
  function setConfig(next) {
    data.config = normalizeConfig({
      ...data.config,
      ...next,
      functions: { ...data.config.functions, ...(next?.functions ?? {}) },
      caps: { ...data.config.caps, ...(next?.caps ?? {}) },
      updates: { ...data.config.updates, ...(next?.updates ?? {}), groups: { ...(data.config.updates?.groups ?? {}), ...(next?.updates?.groups ?? {}) } },
    });
    changed();
    return save();
  }

  // ── o que o Maestro vê ──────────────────────────────────────────────────────────────────────────
  const snapNow = () => svc.snap ?? { sessions: [], limits: { windows: [] } };
  const autoData = () => svc.automation?.data ?? null;
  function groupsNow() {
    const a = autoData();
    if (Array.isArray(a?.groups)) return a.groups;
    const own = typeof svc.groups === 'function' ? svc.groups() : svc.groups;
    if (Array.isArray(own)) return own;
    return svc.snap?.automation?.groups ?? [];
  }
  const fiveUsedNow = () => snapNow().limits?.windows?.find((w) => w.id === 'five_hour')?.used ?? null;
  const sortedReminders = () => data.reminders.slice().sort((a, b) => a.at - b.at);

  async function transcriptOf(s) {
    if (transcripts.has(s.id)) return transcripts.get(s.id);
    const x = io();
    const projects = x?.paths?.projects;
    if (!projects) return null;
    const found = async (f) => {
      try {
        return (await x.fileInfo(f)) ? f : null;
      } catch {
        return null;
      }
    };
    let file = s.cwd ? await found(join(projects, projectSlug(s.cwd), `${s.id}.jsonl`)) : null;
    if (!file && typeof x.listDir === 'function') {
      for (const slug of ((await x.listDir(projects)) ?? []).slice(0, 400)) {
        file = await found(join(projects, slug, `${s.id}.jsonl`));
        if (file) break;
      }
    }
    if (file) transcripts.set(s.id, file);
    return file;
  }

  async function transcriptsFor(sessions) {
    const out = new Map();
    for (const s of sessions) {
      if (s.agent) continue;
      try {
        const file = await transcriptOf(s);
        if (!file) continue;
        const text = await io().readTail(file, TAIL_BYTES);
        out.set(s.id, { file, last: text ? lastAssistantText(entriesFromTail(text)) : null });
      } catch (e) {
        log(`o transcript de ${s.name}: ${message(e)}`);
      }
    }
    return out;
  }

  async function readResources(force = false) {
    const m = svc.machine;
    if (typeof m?.resources !== 'function') return null;
    if (!force && resources && now() - resources.at < RESOURCES_MS) return resources.data;
    try {
      resources = { at: now(), data: normalizeResources(await m.resources()) };
      return resources.data;
    } catch (e) {
      log(`os recursos: ${message(e)}`);
      return null;
    }
  }

  async function buildPrompt(question, t) {
    const snap = snapNow();
    const sessions = snap.sessions ?? [];
    const groups = groupsNow();
    const hs = relayHandles(sessions, groups);
    const context = contextText({ snap, now: t, handles: hs, transcripts: await transcriptsFor(sessions) });
    // o que ele precisa para propor: os ids dos grupos, dos gatilhos, da fila e dos lembretes, e o formato do bloco
    const extras = extrasText({
      groups,
      triggers: autoData()?.triggers ?? [],
      jobs: autoData()?.jobs ?? [],
      reminders: sortedReminders(),
      handles: hs,
      describeTrigger: (tr) => describeTrigger(tr, { groups, sessions, windows: snap.limits?.windows ?? [] }),
    });
    // os recursos da máquina (a memória, o disco, o que cada sessão abriu): o Maestro orquestra com eles
    const res = await readResources();
    return { prompt: askPrompt({ context, extras, resources: res?.text ?? null, question }), sessions, handles: hs, killable: res?.killable ?? new Map() };
  }

  // ── a caixa: perguntar (o `assistantAsk`) ───────────────────────────────────────────────────────
  async function askOp(p, ctx) {
    await ensure();
    const no = why();
    if (no) return { error: no };
    const q = String(p?.text ?? '').trim().slice(0, 2000);
    if (!q) return { error: T.err.empty };
    const t = now();
    // um lembrete ("me lembre de … às 15h") não chama modelo
    const rem = parseReminder(q, t);
    if (rem) {
      if (!data.config.functions.remind?.on) return { error: T.err.remindOff };
      const tomorrow = new Date(rem.at).toDateString() !== new Date(t).toDateString();
      const answer = T.remindOk(hhmm(rem.at), tomorrow, rem.text);
      await addReminder({ id: `r${t.toString(36)}`, text: rem.text, at: rem.at, createdAt: t });
      await addHistory({ q, a: answer, at: t, fn: 'remind', ok: true, costUsd: 0 });
      return { ok: true, answer };
    }
    if (asking.length) return { error: T.err.busy };
    const item = { q, at: t };
    asking = [...asking, item];
    changed();
    detach(ctx, () => answer(item));
    return { ok: true, pending: true };
  }

  async function answer(item) {
    try {
      const { prompt, sessions, handles: hs, killable } = await buildPrompt(item.q, item.at);
      const r = await call({ fn: 'ask', prompt, asked: true, fiveUsed: fiveUsedNow(), label: shortText(item.q, 60) });
      // o vigia já disse "pergunte de novo", ou o Electron voltou no meio (agora é o dele que vale)
      if (item.lost || r.lost || !owner()) return;
      if (!r.ok) {
        await addHistory({ q: item.q, a: null, error: r.error, at: item.at, fn: 'ask', ok: false, costUsd: r.costUsd ?? 0 });
        return;
      }
      // as ações que ele propôs: nada roda até o clique em "Fazer"
      const found = parseProposals(r.text);
      const proposals = readyProposals(found.proposals, { sessions, handles: hs, killable, now: item.at });
      const shown = found.broken ? `${found.text}\n\n${T.broken}` : found.text;
      await addHistory({ q: item.q, a: shown, at: item.at, fn: 'ask', ok: true, costUsd: r.costUsd, model: r.model, durationMs: r.durationMs, ...(proposals.length ? { proposals } : {}) });
      if (proposals.length) log(`${proposals.length} proposta(s) esperando o dono · ${proposals.map((x) => x.summary).join(' | ')}`);
    } catch (e) {
      log(`a pergunta não foi (${message(e)})`);
      if (!item.lost && owner()) await addHistory({ q: item.q, a: null, error: message(e), at: item.at, fn: 'ask', ok: false, costUsd: 0 });
    } finally {
      asking = asking.filter((x) => x !== item);
      changed();
    }
  }

  // ── o "Fazer" (o `runProposal` e o `assistantProposal`) ────────────────────────────────────────
  function apply(op, payload) {
    const a = svc.automation;
    if (typeof a?.apply !== 'function') throw new Error(T.why.loading);
    const r = a.apply(op, payload, svc.snap, now());
    svc.tickNow?.();
    return r;
  }

  /** O "Fazer" de uma proposta: o dono clicou, então o Terminus faz, pelo mesmo caminho que a tela usaria. */
  async function runProposal(p) {
    const t = now();
    const sessions = snapNow().sessions ?? [];
    const hs = relayHandles(sessions, groupsNow());
    const a = { ...(p.args ?? {}) };
    const one = (ref) => {
      const r = findSession(ref, sessions, hs);
      if (r.error) throw new Error(r.error);
      return r.session;
    };
    switch (p.acao) {
      case 'mensagem': {
        const s = one(a.sessao);
        apply('session.message', { sessionId: s.id, text: String(a.texto ?? '') });
        return T.run.message;
      }
      case 'responder': {
        const s = one(a.sessao);
        if (p.pendingKey && s.pending?.key !== p.pendingKey) throw new Error(T.run.changed);
        const r = answerFor(s.pending, a);
        if (r.error) throw new Error(r.error);
        const sent = await svc.request('answer', { sessionId: s.id, answer: r.answer });
        if (!sent?.ok) throw new Error(sent?.error ?? T.run.notSent);
        return T.run.answered;
      }
      case 'sessao': {
        const ids = (Array.isArray(a.sessoes) ? a.sessoes : []).map((ref) => one(ref).id);
        if (!ids.length) throw new Error(T.run.noSession);
        if (a.comando) {
          for (const id of ids) apply('session.command', { sessionId: id, command: String(a.comando) });
          return T.run.commandQueued;
        }
        const action = a.modelo ? { kind: 'model', model: String(a.modelo), ...(a.esforco ? { effort: String(a.esforco) } : {}) } : { kind: 'effort', effort: String(a.esforco ?? '') };
        const r = apply('session.action', { sessionIds: ids, action });
        return r?.skipped?.length ? T.run.actionSkipped(r.skipped.join(', ')) : T.run.actionQueued;
      }
      case 'gatilho': {
        if (a.op === 'salvar') {
          apply('trigger.save', { ...(a.gatilho ?? {}), ...(a.id ? { id: String(a.id) } : {}) });
          return T.run.triggerSaved;
        }
        if (a.op === 'ligar' || a.op === 'desligar') {
          apply('trigger.toggle', { id: String(a.id ?? ''), enabled: a.op === 'ligar' });
          return a.op === 'ligar' ? T.run.triggerOn : T.run.triggerOff;
        }
        if (a.op === 'apagar') {
          apply('trigger.delete', { id: String(a.id ?? '') });
          return T.run.triggerDeleted;
        }
        throw new Error(T.run.triggerOp);
      }
      case 'grupo': {
        const groups = groupsNow();
        // pelo id, ou pelo nome (o Maestro fala dos grupos pelo nome)
        const byName = !a.id && a.nome && a.op !== 'salvar' ? groups.find((g) => g.name.toLowerCase() === String(a.nome).trim().toLowerCase()) : null;
        const prev = a.id ? groups.find((g) => g.id === a.id) : byName;
        if ((a.id || (a.nome && a.op !== 'salvar')) && !prev) throw new Error(T.run.groupMissing(a.id ?? `“${a.nome}”`));
        if (prev) a.id = prev.id;
        if (a.op === 'salvar') {
          const members = Array.isArray(a.membros) ? a.membros.map((ref) => ({ sessionId: one(ref).id })) : prev?.members ?? [];
          const leader = a.lider ? one(a.lider).id : prev?.leader ?? null;
          const r = apply('group.save', { ...(prev ?? {}), ...(a.nome ? { name: String(a.nome) } : {}), members, leader });
          return T.run.groupSaved(r?.announced ?? 0);
        }
        if (a.op === 'comando') {
          apply('group.command', { id: String(a.id ?? ''), text: String(a.texto ?? '') });
          return T.run.groupCommand;
        }
        if (a.op === 'anunciar') {
          const r = apply('group.announce', { id: String(a.id ?? '') });
          return T.run.groupAnnounced(r?.announced ?? 0);
        }
        if (a.op === 'apagar') {
          apply('group.delete', { id: String(a.id ?? ''), notify: true });
          return T.run.groupDeleted;
        }
        throw new Error(T.run.groupOp);
      }
      case 'lembrete': {
        if (a.op === 'apagar') {
          await removeReminder(String(a.id ?? ''));
          return T.run.reminderGone;
        }
        const at = parseWhen(a.quando, t);
        const text = String(a.texto ?? '').trim();
        if (!at) throw new Error(T.run.reminderWhen);
        if (!text) throw new Error(T.run.reminderText);
        await addReminder({ id: `r${t.toString(36)}`, text, at, createdAt: t });
        return T.run.reminderAt(hhmm(at));
      }
      case 'abrir': {
        let r;
        if (a.sessao) {
          const s = one(a.sessao);
          if (s.agent) throw new Error(T.run.otherAgent);
          if (!s.cwd || !(await exists(s.cwd))) throw new Error(T.run.noFolder);
          const address = terminalOfSession(svc, s);
          r = await deps.openTab?.({ folder: s.cwd, name: s.dirName || baseOf(s.cwd) || 'Claude', space: address ? deps.spaceOf?.(address) ?? null : null });
        } else if (a.pasta && (await exists(String(a.pasta)))) {
          r = await deps.openTab?.({ folder: String(a.pasta), name: baseOf(a.pasta) || 'Claude' });
        } else throw new Error(T.run.noFolder);
        if (!r?.ok) throw new Error(r?.error ?? T.run.notOpened);
        return T.run.opened;
      }
      case 'cancelar': {
        apply('job.cancel', { id: String(a.id ?? '') });
        return T.run.canceled;
      }
      case 'encerrar': {
        const m = svc.machine;
        if (typeof m?.resources !== 'function' || typeof m?.killTree !== 'function') throw new Error(T.run.noMachine);
        // lido de novo na hora do clique: o processo tem de continuar sendo de uma sessão
        const res = await readResources(true);
        const k = res?.killable.get(Number(a.pid));
        if (!k) throw new Error(T.run.procGone);
        const r = await m.killTree(k.pid);
        if (r?.error) throw new Error(r.error);
        resources = null;
        log(`encerrei ${k.label} (pid ${k.pid}, ${k.mb} MB) da sessão ${k.session}`);
        return T.run.killed(k.label, k.mb);
      }
      case 'fechar_sessao': {
        // só parada, sem pergunta, com a caixa vazia e sem tarefa em segundo plano (a mesma regra do Organizar)
        const s = one(a.sessao);
        const screen = async (x) => {
          const address = terminalOfSession(svc, x);
          return address ? (svc.io?.term?.screen?.(address) ?? null) : null;
        };
        const no = await keepWhy(s, { now: now(), screen });
        if (no) throw new Error(T.run.keep(no));
        const address = terminalOfSession(svc, s);
        if (!address) throw new Error(T.run.outside);
        const k = await deps.kill?.(address);
        if (!k?.ok) throw new Error(k?.error ?? T.run.outside);
        log(`fechei a sessão ${s.name} (reabre pelo Reabrir)`);
        return T.run.closed;
      }
      default:
        throw new Error(T.run.unknown(p.acao));
    }
  }

  async function runOne(at, id) {
    const p = findProposal(at, id);
    if (!p) return { error: T.err.gone };
    try {
      const note = await runProposal(p);
      setProposal(at, id, { status: 'done', note, error: null, doneAt: now() });
      log(`proposta feita pelo dono · ${p.summary} · ${note}`);
      return { ok: true, note };
    } catch (e) {
      setProposal(at, id, { status: 'proposed', error: message(e) });
      log(`proposta não foi · ${p.summary} · ${message(e)}`);
      return { error: message(e) };
    }
  }

  /** O clique no "Fazer" (ou no "×") de uma proposta. */
  async function proposalOp(p, ctx) {
    await ensure();
    if (!owner() || !loaded) return { error: svc.mode && loaded ? T.err.mirrorDo : T.why.loading };
    const at = Number(p?.at);
    const id = String(p?.id ?? '');
    const x = findProposal(at, id);
    if (!x) return { error: T.err.gone };
    if (p?.op === 'drop') {
      setProposal(at, id, { status: 'dropped' });
      return { ok: true };
    }
    if (x.status !== 'proposed') return { error: x.status === 'done' ? T.err.already : T.err.notValid };
    setProposal(at, id, { status: 'running', error: null });
    detach(ctx, () => runOne(at, id));
    return { ok: true, running: true };
  }

  /** "Fazer todas": uma por uma, na ordem (a que você descartou no meio do caminho fica de fora). */
  async function runAllOp(p, ctx) {
    await ensure();
    if (!owner() || !loaded) return { error: svc.mode && loaded ? T.err.mirrorDo : T.why.loading };
    const at = Number(p?.at);
    const open = (data.history.find((h) => h.at === at)?.proposals ?? []).filter((x) => x.status === 'proposed');
    if (!open.length) return { error: T.err.notValid };
    if (doing) return { error: T.err.busy };
    doing = { at };
    changed();
    detach(ctx, async () => {
      try {
        for (const x of open) {
          if (findProposal(at, x.id)?.status !== 'proposed') continue;
          setProposal(at, x.id, { status: 'running', error: null });
          await runOne(at, x.id);
        }
      } finally {
        doing = null;
        changed();
      }
    });
    return { ok: true, running: true };
  }

  async function configOp(p) {
    await ensure();
    if (!owner() || !loaded) return { error: svc.mode && loaded ? T.err.mirrorConfig : T.why.loading };
    await setConfig(p && typeof p === 'object' ? p : {});
    return { ok: true };
  }

  async function openOp() {
    await ensure();
    if (!owner() || !loaded) return { error: why() ?? T.why.loading };
    if (!data.sessionId) return { error: T.err.notChat };
    const r = await deps.openTab?.({ folder: io().paths.assistant, argv: ['claude', '--resume', data.sessionId], name: T.tag, focus: true });
    return r?.ok ? { ok: true } : { error: r?.error ?? T.run.notOpened };
  }

  // ── o relógio: os lembretes e o vigia ──────────────────────────────────────────────────────────
  function publishNotices() {
    try {
      svc.attend?.('maestro', notices);
    } catch {
      // sem a fila: o toast já foi
    }
  }

  async function tick() {
    const t = now();
    await ensure();
    if (owner() && loaded) {
      const due = dueReminders(t);
      for (const r of due) {
        try {
          deps.notify?.({ title: T.reminderTitle, body: r.text, level: 'warning' });
          deps.playSound?.('blocked');
        } catch (e) {
          log(`o aviso do lembrete: ${message(e)}`);
        }
        notices = [...notices, { kind: 'notice', id: `maestro-${r.id}`, key: r.id, title: T.reminderTitle, body: r.text, level: 'ask', sessionId: null, terminal: null, at: t, count: 1, system: true }];
        log(`lembrete · ${r.text}`);
      }
      if (due.length) publishNotices();
    }
    // a chamada que não voltou (a cópia que a fazia fechou): solta a fila e diz "pergunte de novo"
    if (busy && t - busy.since > LOST_MS) {
      log(`a chamada ${busy.fn} não voltou em ${Math.round(LOST_MS / 1000)} s: solto a fila`);
      epoch += 1;
      busy = null;
      chain = Promise.resolve();
      const lost = asking;
      asking = [];
      for (const item of lost) {
        item.lost = true;
        if (owner()) await addHistory({ q: item.q, a: null, error: T.err.lost, at: item.at, fn: 'ask', ok: false, costUsd: 0 });
      }
      changed();
    }
    const kept = notices.filter((n) => t - n.at < NOTICE_KEEP_MS);
    if (kept.length !== notices.length) {
      notices = kept;
      publishNotices();
    }
  }

  // ── o retrato ───────────────────────────────────────────────────────────────────────────────────
  function metricsNow(t) {
    const last = data.ledger[data.ledger.length - 1];
    const key = `${data.ledger.length}|${last?.at ?? 0}|${Math.floor(t / 60_000)}`;
    if (metricsMemo.key !== key) metricsMemo = { key, value: metrics(data.ledger, t) };
    return metricsMemo.value;
  }

  function view(t = now()) {
    const fns = data.config.functions;
    const waiting = data.history.reduce((n, h) => n + (h.proposals ?? []).filter((p) => p.status === 'proposed').length, 0);
    return {
      mode: modeName(),
      source: owner() ? 'own' : 'electron',
      live: live(),
      owner: owner(),
      reason: why(),
      loaded,
      error: loadError,
      enabled: data.config.enabled,
      busy: busy ? busy.fn : null,
      busySince: busy ? busy.since : null,
      asking: asking.map((x) => ({ q: x.q, at: x.at })),
      config: data.config,
      metrics: metricsNow(t),
      history: data.history,
      historyCount: data.history.length,
      reminders: sortedReminders(),
      sessionId: data.sessionId,
      waiting,
      doing: doing ? { at: doing.at } : null,
      canAsk: live() && Boolean(fns.ask?.on || fns.remind?.on),
      askOn: Boolean(fns.ask?.on),
      remindOn: Boolean(fns.remind?.on),
      version,
    };
  }

  // ── a ligação ───────────────────────────────────────────────────────────────────────────────────
  svc.on?.('snapshot', (snap) => {
    try {
      if (snap && typeof snap === 'object') snap.maestro = view(now());
    } catch (e) {
      log(`o retrato: ${message(e)}`);
    }
  });
  // o motor foi montado de novo (outro modo, outras pastas): o arquivo se abre de novo, pela tarefa da anfitriã (um
  // evento não chama o app: quem lê é a tarefa, com o `cx` dela)
  svc.on?.('engine', () => {
    fileFor = null;
    fileKey = null;
    transcripts.clear();
    changed();
  });
  svc.on?.('mode', () => changed());

  svc.handle?.('maestro.ask', (p, ctx) => askOp(p, ctx));
  svc.handle?.('maestro.proposal', (p, ctx) => proposalOp(p, ctx));
  svc.handle?.('maestro.proposals.run', (p, ctx) => runAllOp(p, ctx));
  svc.handle?.('maestro.config', (p) => configOp(p));
  svc.handle?.('maestro.history', async () => {
    await ensure();
    return { ok: true, items: data.history.slice() };
  });
  svc.handle?.('maestro.reminder.delete', async (p) => {
    await ensure();
    if (!owner() || !loaded) return { error: why() ?? T.why.loading };
    await removeReminder(String(p?.id ?? ''));
    return { ok: true };
  });
  svc.handle?.('maestro.notice.dismiss', (p) => {
    const before = notices.length;
    notices = p?.all ? [] : notices.filter((n) => n.id !== p?.id);
    if (notices.length !== before) publishNotices();
    return { ok: true };
  });
  svc.handle?.('maestro.open', () => openOp());
  svc.handle?.('maestro.status', async () => {
    await ensure();
    return { mode: modeName(), owner: owner(), loaded, error: loadError, file: io()?.paths?.assistantFile ?? null, busy: busy?.fn ?? null, asking: asking.length, history: data.history.length, reminders: data.reminders.length, ledger: data.ledger.length, sessionId: data.sessionId, reason: why() };
  });
  svc.every?.(MIRROR_EVERY_MS, () => ensure(), 'maestro: o arquivo');
  svc.every?.(TICK_MS, () => tick(), 'maestro: lembretes');

  const api = {
    call,
    ask: (text, ctx = null) => askOp({ text }, ctx),
    config: () => data.config,
    setConfig,
    live,
    why,
    view: () => view(now()),
    history: () => data.history.slice(),
    addReminder,
    removeReminder,
    /** S2: o livro das chamadas (o do dono, ou o do Electron no espelho), da mais velha à mais nova: o histórico da aba. */
    ledger: () => data.ledger,
    /** S2: o dono, com o assistant.json já lido (ligado ou não): as funções do assistente master podem olhar. */
    ready: () => owner() && loaded,
    /** Espera o que está em andamento (as perguntas e os "Fazer" soltos): os testes. */
    idle: async () => {
      while (inflight.size) await Promise.all([...inflight]);
      await chain;
    },
    ensure,
    tick,
  };
  svc.maestro = api;
  return api;
}
