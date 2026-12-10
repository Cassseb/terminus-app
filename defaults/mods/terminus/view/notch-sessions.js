// Terminus: as sessões e os limites do painel do notch, enxutos como os do Terminus em Electron (Panel.tsx:
// SessionRow, LimitCard; a coluna da lateral). O dono (09/12): o painel cheio de caixas de grupo e membros fora
// do ar "fica confuso" — aqui vale a hierarquia do Electron: quem pede você primeiro, depois quem trabalha,
// depois as paradas; cada sessão em duas linhas (a MESMA linha do painel da janela, view/sessions.js), o grupo
// como um chip na linha (a coroa da líder), nada de bloco alto vazio. Os grupos inteiros (os fora do ar, reabrir,
// comando geral) ficam no painel da janela e na aba Grupos do gerenciador.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { IS_EN } from "../texts.js";
import { fmtReset } from "../fmt.js";
import { effectivePace } from "../lib/pace.js";
import { blockHead } from "./parts.js";
import { sessionRow, countsLine } from "./sessions.js";
import { orderSessions } from "./notch-calc.js";
import { mixedAgents } from "./agents-calc.js";
import { alpha, tierColor } from "./notch-bar.js";

const TX = IS_EN
  ? {
      sessions: "Sessions",
      limits: "Limits",
      none: "No open session",
      noneHint: "Open Claude Code in a terminal and it shows up here.",
      waiting: (n) => `${n} waiting`,
      busy: (n) => `${n} working`,
      idle: (n) => `${n} idle`,
      state: { waiting: "waiting for you", busy: "working", idle: "idle", background: "in the background", error: "stopped on an error" },
      pending: { permission: "asks for permission", plan: "wants a plan approved", question: "asks you", review: "wants to confirm", reply: "asks you" },
      answer: "Answer",
      answerTip: "Bring this question's card down",
      goTip: "Click to go to this session's terminal",
      leader: "leader",
      groups: (n) => `${n} ${n === 1 ? "group" : "groups"} — open the Groups tab`,
      used: (p) => `${p}% used`,
      free: (p) => `${p}% free`,
      over: "runs out before the reset",
      stale: "old reading",
      noLimits: "No limit reading yet.",
      five: "Session",
      week: "Week",
    }
  : {
      sessions: "Sessões",
      limits: "Limites",
      none: "Nenhuma sessão aberta",
      noneHint: "Abra o Claude Code num terminal e ele aparece aqui.",
      waiting: (n) => `${n} esperando`,
      busy: (n) => `${n} trabalhando`,
      idle: (n) => `${n} ${n > 1 ? "paradas" : "parada"}`,
      state: { waiting: "espera você", busy: "trabalhando", idle: "parada", background: "em segundo plano", error: "parou por um erro" },
      pending: { permission: "pede permissão", plan: "quer aprovar um plano", question: "pergunta", review: "quer confirmar", reply: "pergunta" },
      answer: "Responder",
      answerTip: "Descer o cartão desta pergunta",
      goTip: "Clique para ir ao terminal desta sessão",
      leader: "líder",
      groups: (n) => `${n} ${n === 1 ? "grupo" : "grupos"} — abrir a aba Grupos`,
      used: (p) => `${p}% usado`,
      free: (p) => `${p}% livre`,
      over: "acaba antes do reset",
      stale: "leitura antiga",
      noLimits: "Nenhuma leitura de limite ainda.",
      five: "Sessão",
      week: "Semana",
    };

/** As sessões na ordem do Electron: quem pede você, quem trabalha, as paradas (a conta está em notch-calc.js). */
export { orderSessions };

/**
 * A coluna das sessões do notch: o título com as contas e a linha de cada sessão (a mesma do painel, view/sessions.js,
 * com o grupo num chip e o "Responder" que desce o cartão). `o`: { onGo(session, cx), onAnswer(session, cx), groups (quantos
 * há), onGroups(cx), wide (há largura: a fatia de cada limite) }.
 */
export function notchSessions(t, c, snap, now, o = {}) {
  const list = orderSessions(snap?.sessions ?? []);
  const box = v_flex().gap(1).px(6).child(div().px(4).child(blockHead(c, TX.sessions, countsLine(c, snap?.counts))));
  if (!list.length) {
    return box.child(v_flex().gap(4).items_center().px(12).py(18)
      .child(div().text_size(12.5).text_color(c.muted).child(TX.none))
      .child(div().text_size(11).text_color(c.faint).text_center().child(TX.noneHint)));
  }
  const many = mixedAgents(snap);
  for (const s of list) {
    box.child(sessionRow(t, s, now, { c, prefix: "nsess", snap, groupChip: true, wide: Boolean(o.wide), mixed: many, onGo: o.onGo, onAnswer: o.onAnswer }));
  }
  if (o.groups > 0 && typeof o.onGroups === "function") {
    box.child(div().id("nsess-groups").mx(10).mt(4).text_size(11).text_color(c.muted).cursor_pointer().hover((el) => el.text_color(c.text))
      .on_click((_e, cx) => o.onGroups(cx)).child(TX.groups(o.groups)));
  }
  return box;
}

/** Os limites compactos (a coluna da lateral): uma linha por janela — o rótulo, a barra com a marca do ritmo, o %, o reset. */
export function notchLimitsCompact(c, snap, now) {
  const windows = (snap?.limits?.windows ?? []).filter((w) => w.id === "five_hour" || w.id === "seven_day");
  const box = v_flex().gap(6).px(16).py(8);
  if (!windows.length) return box.child(div().text_size(11.5).text_color(c.muted).child(snap?.limits?.note || TX.noLimits));
  for (const w of windows) {
    const kind = w.id === "five_hour" ? "five" : "week";
    const used = w.rolled ? 0 : Math.round(w.used);
    const pc = effectivePace(w, now);
    const reset = fmtReset(w.resetsAt, now);
    box.child(v_flex().gap(3)
      .child(h_flex().gap(8).items_center().text_size(11.5)
        .child(div().flex_none().font_semibold().text_color(c.text).child(kind === "five" ? TX.five : TX.week))
        .child(div().flex_none().text_size(10).font_bold().text_color(kind === "five" ? c.fiveLabel : c.weekLabel).child(kind === "five" ? "5h" : "7d"))
        .child(div().flex_1())
        .when(pc?.status === "over" && used < 100, (el) => el.child(div().text_size(10.5).text_color(c.amber).child(TX.over)))
        .child(div().flex_none().font_semibold().text_color(tierColor(c, kind, used)).child(`${used}%`)))
      .child(div().relative().h(4).w_full().rounded(2).bg(alpha(c.ink, 0.08))
        .child(div().absolute().left(0).top(0).h(4).w(`${Math.max(0, Math.min(100, used))}%`).rounded(2).bg(tierColor(c, kind, used)))
        .when(Boolean(pc), (el) => el.child(div().absolute().top(-2).h(8).w(1.5).rounded(1).left(`${Math.max(0, Math.min(99, pc.elapsedFrac * 100))}%`)
          .bg(pc.status === "over" ? c.amber : alpha(c.ink, 0.5)))))
      .child(h_flex().gap(8).text_size(10.5).text_color(c.muted)
        .child(div().flex_1().child(reset?.text ?? ""))
        .child(div().child(TX.free(Math.max(0, 100 - used))))));
  }
  if (snap?.limits?.stale) box.child(div().text_size(10.5).text_color(c.amber).child(TX.stale));
  return box;
}
