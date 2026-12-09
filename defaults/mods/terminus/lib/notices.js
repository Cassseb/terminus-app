// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/notices.mjs), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
// Dois avisos pequenos, em funções puras (29/09):
//  - a sessão que pode ter travado: "trabalhando" há muito tempo sem nenhum
//    movimento — nem no transcript, nem nos dos subagentes, nem no custo;
//  - a janela de 5 h que reinicia daqui a pouco.
import { clock } from './format.js';

export const STUCK_MS = 20 * 60_000;

/**
 * Trabalhando e parada há `ms`: pode ter travado. `moves` são as horas de
 * cada sinal de vida (o transcript, os subagentes, o custo da statusline, a
 * hora em que ela começou a trabalhar); vale o mais recente.
 * @param {{ state: string, moves: Array<number | null | undefined>, now: number, ms?: number }} o
 * @returns {number | null} desde quando está parada
 */
export function stuckSince({ state, moves, now, ms = STUCK_MS }) {
  if (state !== 'busy') return null;
  const known = moves.filter((x) => Number.isFinite(x));
  if (!known.length) return null;
  const last = Math.max(...known);
  return now - last >= ms ? last : null;
}

export const RESET_NOTICE_MS = 10 * 60_000;

/**
 * Dez minutos antes de a janela de 5 h reiniciar, um aviso — só com alguma
 * sessão aberta, uma vez por reinício (`lastKey`).
 * @param {{ window: { used: number, resetsAt: number | null, rolled?: boolean } | null | undefined, lastKey: string | null, now: number, active: boolean }} o
 * @returns {{ key: string, title: string, body: string } | null}
 */
export function resetNotice({ window: w, lastKey, now, active }) {
  if (!w || w.rolled || !w.resetsAt || !active) return null;
  const left = w.resetsAt - now;
  if (left <= 0 || left > RESET_NOTICE_MS) return null;
  // o horário vem arredondado de leituras diferentes: a chave é o minuto
  const key = String(Math.round(w.resetsAt / 60_000));
  if (key === lastKey) return null;
  const used = Math.round(w.used);
  const at = clock(w.resetsAt);
  const min = Math.max(1, Math.round(left / 60_000));
  const body =
    used >= 100
      ? `Ela está esgotada: as sessões voltam a responder às ${at}.`
      : used >= 80
        ? `Você está em ${used}% — se puder, deixe o trabalho pesado para depois das ${at}.`
        : `Ainda sobram ${100 - used}% desta janela até lá.`;
  return { key, title: `A janela de 5 h reinicia às ${at} (em ${min} min)`, body };
}
