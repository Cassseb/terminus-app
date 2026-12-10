// Terminus: os avisos de "terminou" e "espera você". Das sessões nas abas do Terminus o próprio
// app avisa (com som) quando terminam ou precisam de você sem você olhar; aqui ficam as que rodam
// fora dele (outro terminal, o VS Code). Enquanto o Terminus em Electron está aberto, ele já avisa
// dessas: o painel fica quieto para o aviso não chegar em dobro.
// O nome é o da tela (view/notch-calc.js, sessionTitle): o apelido, o título sem o "(Branch)", ou a pasta quando o
// título é a resposta de um cartão — "a) Sim (recomendado) (Branch) terminou" não diz qual sessão é.

import { sessionTitle } from './view/notch-calc.js';

/**
 * O que avisar entre dois retratos.
 * @returns {Array<{ kind: 'done' | 'asks', id: string, name: string, text: string | null }>}
 */
export function noticesBetween(prev, next) {
  if (!prev || !next || next.electronAlive) return [];
  const before = new Map((prev.sessions ?? []).map((s) => [s.id, s]));
  const out = [];
  for (const s of next.sessions ?? []) {
    if (s.where?.canAnswer !== false) continue; // numa aba do Terminus: o app avisa
    const p = before.get(s.id);
    if (!p) continue; // acabou de aparecer: não é uma mudança
    const name = sessionTitle(s).title || s.id;
    if (s.pending && s.pending.key !== p.pending?.key) out.push({ kind: 'asks', id: s.id, name, text: questionOf(s.pending) });
    else if (p.state === 'busy' && s.state === 'idle' && !s.pending) out.push({ kind: 'done', id: s.id, name, text: null });
  }
  return out;
}

function questionOf(p) {
  const q = p.kind === 'question' ? p.questions?.[p.current ?? 0]?.question ?? p.question : p.kind === 'reply' ? p.question || p.text : p.title || p.detail || p.tool;
  const text = String(q ?? '').replace(/\s+/g, ' ').trim();
  return text ? (text.length > 140 ? `${text.slice(0, 139)}…` : text) : null;
}
