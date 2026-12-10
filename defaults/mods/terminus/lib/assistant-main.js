// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/main/main.mjs, 915b00b), sem mudar a lógica.
// Só as funções puras (stuckOf, diagnoseSession, checkConflicts, noteCard, cardAsk, assistOnPending, checkLoops, assistantTick), literais: o resto do arquivo usa Node (Electron, fs, path e child_process: a janela, o estado do processo principal, os transcripts e o git) e não vem para cá.
// Com as constantes do topo que elas usam (BOOT_AT, fiveUsedNow, shortText, diagnoses, diagnosing, conflictsAnnounced, cardNotes, cardWorking, JSON_ONLY, loopsAnnounced), também literais.
// E as variáveis do topo a que elas atribuem (lastSentJson), literais: a atribuição fica aqui dentro.
// O que elas pedem do Node (o `path`, ler um arquivo) vem do import abaixo, sobre o que o app dá a um mod.
// No fim, exportadas também as de dentro que o mod usa (BOOT_AT, shortText, diagnoses, diagnosing, conflictsAnnounced, cardNotes, cardWorking, loopsAnnounced, JSON_ONLY, stuckOf, diagnoseSession, checkConflicts, noteCard, cardAsk, assistOnPending, checkLoops, assistantTick).
// Terminus: S2: as regras do assistente master que o main.mjs do Electron roda (o diagnóstico, o conflito, a triagem, o revisor, a permissão explicada, o pedido do cartão, o loop, o relógio de 15 s e a sessão que pode ter travada), literais, com os prompts dele. Elas não são puras: leem o estado do processo principal (o `assistant`, o `snapshot`, a janela, os transcripts já lidos, o `log`, o `rebuild`, o `runCmd`), que vem do lib/assistant-host.js (nosso), ligado pela parte `maestro-auto` (units/maestro-auto-core.js) ao svc.maestro do G7 e ao que o app dá. Fora do dono o `assistant` do host é null e todas começam por `if (!assistant…) return`: no espelho nada roda (D1, D7).
// Terminus: Ficam de fora, por estarem dentro de funções grandes que fazem outras coisas (o `announce`, o `rebuild` e o `ipcMain.handle("znotch:assistant")`): o que dispara cada uma (a pergunta nova, o erro da API, a sessão travada), a nota no cartão e o diagnóstico na linha da sessão, e o pedido do cartão. A parte os refaz com as mesmas condições, citando a origem.
// Terminus: O `subagentMove` (fs.promises) fica de fora pela trava de lib/: o host tem um igual, com a leitura da pasta pela parte. O `assistantTick` não dá lembrete aqui: o `dueReminders` do host devolve [] (os lembretes são da parte `maestro`, units/maestro-core.js, com a mesma regra).
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
import { editsIn, fileConflicts, parseJsonBlock, asksForRelease, isBigQuestion, loopIn } from './assistant.js';
import { stuckSince } from './notices.js';
import { assistant, snapshot, win, rebuild, log, runCmd, path, Notification, NOTE_ICON, transcriptFor, transcripts, feedChanges, subagentMoves, subagentMove } from './assistant-host.js';

const BOOT_AT = Date.now();

const fiveUsedNow = () => snapshot?.limits.windows.find((w) => w.id === 'five_hour')?.used ?? null;

const shortText = (t, n) => {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/** @type {Map<string, { key: string, text: string, at: number }>} o diagnóstico de cada sessão (o motivo da queda ou da travada) */
const diagnoses = new Map();

const diagnosing = new Set();

// O conflito entre sessões: o mesmo arquivo editado por duas na última meia
// hora, lido das chamadas de ferramenta dos transcripts (sem modelo).
const conflictsAnnounced = new Map();

// As funções do cartão (fase 2): o que o assistente diz de cada pergunta,
// pela chave dela — a triagem (o resumo e a resposta sugerida), o revisor (os
// riscos antes do aval) e a permissão explicada.
/** @type {Map<string, { at: number, summary?: string, suggestion?: string, risks?: string[], explain?: string, risk?: string }>} */
const cardNotes = new Map();

const cardWorking = new Set();

const JSON_ONLY = 'Responda SÓ com um bloco JSON, sem texto fora dele.';

// O loop de erro: conferido no relógio do assistente, sem modelo até disparar.
const loopsAnnounced = new Map();

let lastSentJson = '';

function stuckOf(s, now) {
  if (s.state !== 'busy') {
    subagentMoves.delete(s.id);
    return null;
  }
  // Sem o transcript lido ainda (acabou de abrir, 29/09: um "41 min sem
  // movimento" falso com o transcript escrito um minuto antes), não se sabe:
  // nada de aviso. Nos 2 primeiros minutos do Terminus, também não.
  if (now - BOOT_AT < 2 * 60_000) return null;
  const file = transcriptFor(s.id);
  const main = file ? transcripts.get(file)?.mtimeMs ?? null : null;
  if (main == null) return null;
  const moves = [main, feedChanges.get(s.id)?.at ?? null, s.since];
  // os subagentes só são olhados quando o resto já está parado há 15 min
  if (file && Math.max(...moves.filter(Number.isFinite), 0) < now - 15 * 60_000) moves.push(subagentMove(s.id, file, now));
  const since = stuckSince({ state: s.state, moves, now });
  return since ? { since } : null;
}

/**
 * Diagnóstico na hora: a sessão caiu por erro da API ou pode ter travada. O
 * Terminus manda o fim da conversa já extraído (barato); o assistente diz o
 * porquê e o que fazer, e a resposta entra no aviso e na linha da sessão.
 */
async function diagnoseSession(s, key, why) {
  if (!assistant || diagnosing.has(key) || diagnoses.get(s.id)?.key === key) return;
  diagnosing.add(key);
  try {
    const file = transcriptFor(s.id);
    const tail = file ? transcripts.get(file) : null;
    const recent = (tail?.entries ?? [])
      .filter((o) => !o.isSidechain)
      .slice(-30)
      .map((o) => {
        const c = o.message?.content;
        const parts = typeof c === 'string' ? [c] : (Array.isArray(c) ? c : []).map((b) => (b.type === 'text' ? b.text : b.type === 'tool_use' ? `[ferramenta ${b.name}: ${shortText(JSON.stringify(b.input ?? {}), 160)}]` : b.type === 'tool_result' ? `[resultado: ${shortText(typeof b.content === 'string' ? b.content : JSON.stringify(b.content ?? ''), 200)}]` : '')).filter(Boolean);
        return `${o.type === 'assistant' ? 'Claude' : 'usuário/ferramenta'}${o.isApiErrorMessage ? ' (ERRO DA API)' : ''}: ${shortText(parts.join(' '), 400)}`;
      })
      .join('\n');
    const prompt = `A sessão "${s.name}" (pasta ${s.cwd}) ${why}.\nO fim da conversa dela (o mais recente embaixo):\n${recent || '(sem conversa legível)'}\n${file ? `O transcript inteiro está em ${file}, se precisar de mais.\n` : ''}\nEm até 3 linhas: o motivo mais provável e o que o usuário deve fazer.`;
    const r = await assistant.call({ fn: 'diagnose', prompt, fiveUsed: fiveUsedNow(), label: s.name });
    if (!r.ok) {
      if (!r.skipped) log(`diagnóstico de ${s.name}: ${r.error}`);
      return;
    }
    diagnoses.set(s.id, { key, text: r.text, at: Date.now() });
    win?.webContents.send('znotch:events', [{ kind: 'auto', level: 'info', sessionId: s.id, title: `Diagnóstico de ${s.name}`, body: shortText(r.text, 300), at: Date.now() }]);
    lastSentJson = '';
    rebuild();
  } finally {
    diagnosing.delete(key);
  }
}

function checkConflicts(now) {
  if (!assistant?.config.enabled || !assistant.config.functions.conflict.on || !snapshot) return;
  const since = now - 30 * 60_000;
  const live = snapshot.sessions.filter((s) => !s.agent).map((s) => {
    const file = transcriptFor(s.id);
    const tail = file ? transcripts.get(file) : null;
    return { id: s.id, name: s.name, edits: tail ? editsIn(tail.entries, since) : [] };
  });
  for (const c of fileConflicts(live)) {
    const k = `${c.file.toLowerCase()}|${c.sessions.map((x) => x.id).sort().join(',')}`;
    if (conflictsAnnounced.has(k)) continue;
    conflictsAnnounced.set(k, now);
    const names = c.sessions.map((x) => x.name);
    const body = `${path.basename(c.file)} — ${names.slice(0, -1).join(', ')} e ${names.at(-1)} editaram nos últimos 30 min (${c.file})`;
    win?.webContents.send('znotch:events', [{ kind: 'auto', level: 'error', sessionId: c.sessions.at(-1).id, title: 'Duas sessões no mesmo arquivo', body, at: now }]);
    log(`assistente: conflito · ${body}`);
  }
  for (const [k, at] of conflictsAnnounced) if (now - at > 2 * 3600e3) conflictsAnnounced.delete(k);
}

async function noteCard(key, fn, prompt, label, pick, asked = false) {
  if (!assistant || cardWorking.has(`${fn}|${key}`) || cardNotes.get(key)?.[fn]) return;
  cardWorking.add(`${fn}|${key}`);
  lastSentJson = '';
  rebuild();
  try {
    const r = await assistant.call({ fn, prompt, fiveUsed: fiveUsedNow(), label, asked });
    if (!r.ok) {
      if (asked) cardNotes.set(key, { ...(cardNotes.get(key) ?? { at: Date.now() }), failed: r.error ?? 'o assistente não respondeu' });
      return;
    }
    const o = parseJsonBlock(r.text);
    const add = o ? pick(o) : null;
    if (!add) return log(`assistente: ${fn} sem o JSON esperado (${shortText(r.text, 120)})`);
    cardNotes.set(key, { ...(cardNotes.get(key) ?? { at: Date.now() }), ...add, [fn]: true });
    if (cardNotes.size > 200) for (const k of [...cardNotes.keys()].slice(0, 100)) cardNotes.delete(k);
    lastSentJson = '';
  } finally {
    cardWorking.delete(`${fn}|${key}`);
    lastSentJson = '';
    rebuild();
  }
}

/**
 * O que você escreveu na caixa do assistente, sobre esta pergunta (01/10: "crie
 * um formato que eu posso falar algo diferente"). Vai avulso (sem a conversa
 * guardada), com o texto da sessão, e a resposta aparece no cartão.
 */
async function cardAsk(s, p, ask) {
  const key = p.key;
  const wk = `custom|${key}`;
  if (!assistant || cardWorking.has(wk)) return;
  cardWorking.add(wk);
  lastSentJson = '';
  rebuild();
  const text =
    p.kind === 'reply'
      ? p.text
      : p.kind === 'question'
        ? [p.context, ...(p.questions ?? []).map((q, i) => `${i + 1}. ${q.question} ${(q.options ?? []).map((o) => `[${o.label}]`).join(' ')}`)].filter(Boolean).join('\n')
        : p.kind === 'permission'
          ? `${p.tool ?? ''} ${p.detail ?? ''}\n${(p.preview ?? []).slice(0, 20).join('\n')}`
          : '';
  try {
    const r = await assistant.call({
      fn: 'ask',
      asked: true,
      oneShot: true,
      label: s.name,
      fiveUsed: fiveUsedNow(),
      prompt: `A sessão "${s.name}" (pasta ${s.cwd}) está esperando o usuário, com este texto:\n---\n${shortText(text, 6000)}\n---\nO usuário pede a você, sobre isso: "${shortText(ask, 1500)}"\n\nAtenda o pedido em português do Brasil, curto e direto. Se ele pedir uma resposta para mandar à sessão, ponha o texto pronto em "sugestao" (escrito como o usuário, para a sessão); senão, deixe "sugestao" vazio. ${JSON_ONLY} {"resposta": "...", "sugestao": ""}`,
    });
    const prev = cardNotes.get(key) ?? { at: Date.now() };
    if (!r.ok) {
      cardNotes.set(key, { ...prev, failed: r.error ?? 'o assistente não respondeu' });
      return;
    }
    const o = parseJsonBlock(r.text);
    const answer = typeof o?.resposta === 'string' ? o.resposta.trim() : shortText(r.text, 1500);
    const suggestion = typeof o?.sugestao === 'string' && o.sugestao.trim() ? o.sugestao.trim() : prev.suggestion;
    cardNotes.set(key, { ...prev, asked: shortText(ask, 300), answer, suggestion, failed: null });
  } finally {
    cardWorking.delete(wk);
    lastSentJson = '';
    rebuild();
  }
}

/**
 * Uma pergunta nova chegou: o que cada função LIGADA faz com ela. Com `asked`
 * (você apertou "Pedir ao assistente" no cartão), roda a que cabe na pergunta
 * mesmo desligada — desligada quer dizer só "não sozinho" (01/10).
 */
function assistOnPending(s, p, asked = false) {
  if (!assistant?.config.enabled || !p?.key || String(p.key).startsWith('err:')) return;
  const cf = assistant.config.functions;
  const release = p.kind === 'reply' && asksForRelease(p.question ?? p.text ?? '');
  const f = asked
    ? { triage: { on: p.kind !== 'permission' && !release }, review: { on: release }, permission: { on: p.kind === 'permission' } }
    : cf;
  const text = p.kind === 'reply' ? p.text : p.kind === 'question' ? [p.context, ...(p.questions ?? []).map((q, i) => `${i + 1}. ${q.question} ${(q.options ?? []).map((o) => `[${o.label}]`).join(' ')}`)].filter(Boolean).join('\n') : '';
  if (f.triage.on && (asked || isBigQuestion(p))) {
    void noteCard(
      p.key,
      'triage',
      `A sessão "${s.name}" (pasta ${s.cwd}) terminou com este texto para o usuário:\n---\n${shortText(text, 6000)}\n---\nResuma para ele em até 3 linhas o que a sessão fez e o que ela pergunta, e sugira a resposta (a recomendada, se houver; com várias perguntas, no formato "1) … · 2) …"). ${JSON_ONLY} {"resumo": "...", "sugestao": "..."}`,
      s.name,
      (o) => (typeof o.resumo === 'string' ? { summary: o.resumo.trim(), suggestion: typeof o.sugestao === 'string' ? o.sugestao.trim() : undefined } : null),
      asked,
    );
  }
  if (f.review.on && p.kind === 'reply' && asksForRelease(p.question ?? text) && s.cwd) {
    void (async () => {
      const st = await runCmd('git', ['-C', s.cwd, 'diff', 'HEAD', '--stat'], { timeout: 8000 });
      const diff = await runCmd('git', ['-C', s.cwd, 'diff', 'HEAD'], { timeout: 8000 });
      if (!st.stdout.trim() && !diff.stdout.trim()) {
        if (asked) {
          cardNotes.set(p.key, { ...(cardNotes.get(p.key) ?? { at: Date.now() }), risks: [], review: true });
          lastSentJson = '';
          rebuild();
        }
        return;
      }
      void noteCard(
        p.key,
        'review',
        `A sessão "${s.name}" pede o aval do usuário para isto:\n${shortText(p.question ?? text, 600)}\n\nO que mudou na pasta ${s.cwd} (git diff HEAD):\n${st.stdout.slice(0, 2000)}\n${diff.stdout.slice(0, 14000)}\n\nComo revisor, liste de 1 a 5 riscos concretos que o usuário deve conferir antes de aprovar (segredo no código, teste que falta, arquivo que não devia entrar, mudança grande demais…). Sem risco real, uma lista vazia. ${JSON_ONLY} {"riscos": ["..."]}`,
        s.name,
        (o) => (Array.isArray(o.riscos) ? { risks: o.riscos.filter((x) => typeof x === 'string').slice(0, 5) } : null),
        asked,
      );
    })();
  }
  if (f.permission.on && p.kind === 'permission') {
    void noteCard(
      p.key,
      'permission',
      `A sessão "${s.name}" (pasta ${s.cwd}) pede permissão para usar ${p.tool ?? 'uma ferramenta'}:\n${shortText(p.detail ?? '', 1500)}\n${(p.preview ?? []).slice(0, 20).join('\n')}\n\nExplique em português, em uma frase, o que isso faz, e o risco: "baixo" (só lê), "médio" (muda arquivos do projeto) ou "alto" (apaga, publica, mexe fora do projeto ou em segredos). ${JSON_ONLY} {"explica": "...", "risco": "baixo|médio|alto"}`,
      s.name,
      (o) => (typeof o.explica === 'string' ? { explain: o.explica.trim(), risk: ['baixo', 'médio', 'alto'].includes(o.risco) ? o.risco : undefined } : null),
      asked,
    );
  }
}

function checkLoops(now) {
  if (!assistant?.config.enabled || !assistant.config.functions.loop.on || !snapshot) return;
  for (const s of snapshot.sessions) {
    if (s.agent || s.state !== 'busy') continue;
    const file = transcriptFor(s.id);
    const tail = file ? transcripts.get(file) : null;
    const l = tail ? loopIn(tail.entries, now) : null;
    if (!l) continue;
    const k = `${s.id}|${l.kind}|${l.kind === 'error' ? shortText(l.text, 80) : l.file}`;
    if (loopsAnnounced.has(k)) continue;
    loopsAnnounced.set(k, now);
    const what = l.kind === 'error' ? `o mesmo erro ${l.count} vezes seguidas` : `${path.basename(l.file)} editado ${l.count} vezes em 15 min`;
    win?.webContents.send('znotch:events', [{ kind: 'auto', level: 'error', sessionId: s.id, title: `${s.name} pode estar em loop`, body: what, at: now }]);
    log(`assistente: loop · ${s.name} · ${what}`);
    void diagnoseSession(s, `loop|${k}`, `pode estar em loop: ${what}${l.kind === 'error' ? ` (${shortText(l.text, 200)})` : ''}`);
  }
  for (const [k, at] of loopsAnnounced) if (now - at > 3 * 3600e3) loopsAnnounced.delete(k);
}

/** A cada 15 s: os lembretes que chegaram e os conflitos. */
function assistantTick(now) {
  if (!assistant) return;
  for (const r of assistant.dueReminders(now)) {
    win?.webContents.send('znotch:events', [{ kind: 'auto', level: 'ask', title: 'Lembrete', body: r.text, at: now }]);
    if (Notification.isSupported()) new Notification({ ...NOTE_ICON, title: 'Terminus · Lembrete', body: r.text, silent: false }).show();
    log(`assistente: lembrete · ${r.text}`);
  }
  checkConflicts(now);
  checkLoops(now);
}

export { BOOT_AT, shortText, diagnoses, diagnosing, conflictsAnnounced, cardNotes, cardWorking, loopsAnnounced, JSON_ONLY, stuckOf, diagnoseSession, checkConflicts, noteCard, cardAsk, assistOnPending, checkLoops, assistantTick };
