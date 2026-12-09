// Terminus: as sessões e os limites do painel do notch, enxutos como os do Terminus em Electron (Panel.tsx:
// SessionRow, LimitCard; a coluna da lateral). O dono (09/12): o painel cheio de caixas de grupo e membros fora
// do ar "fica confuso" — aqui vale a hierarquia do Electron: quem pede você primeiro, depois quem trabalha,
// depois as paradas; cada sessão numa linha e meia, o grupo como um chip na linha (a coroa da líder), nada de
// bloco alto vazio. Os grupos inteiros (os fora do ar, reabrir, comando geral) ficam no painel da janela e na
// aba Grupos do gerenciador.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { IS_EN } from "../texts.js";
import { fmtReset } from "../fmt.js";
import { fmtUsd, ctxTier, splitModelLabel } from "../lib/format.js";
import { effectivePace } from "../lib/pace.js";
import { groupColor } from "./groups-calc.js";
import { ago } from "./parts.js";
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

const needsYou = (s) => Boolean(s.pending) || s.state === "waiting";
const rank = (s) => (needsYou(s) ? 0 : s.state === "busy" ? 1 : 2);

/** As sessões na ordem do Electron: quem pede você, quem trabalha, as paradas (cada grupo na ordem do retrato). */
export function orderSessions(list) {
  return (list ?? []).map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).map((x) => x.s);
}

function stateLine(s, now) {
  const since = s.since ? ago(s.since, now) : "";
  const tail = since && since !== "agora" && since !== "now" ? ` · ${since}` : "";
  if (s.pending) return { text: (s.pending.kind === "reply" && s.pending.error ? TX.state.error : TX.pending[s.pending.kind] ?? TX.state.waiting) + tail, tone: "waiting" };
  if (s.state === "waiting") return { text: TX.state.waiting + tail, tone: "waiting" };
  if (s.state === "busy") return { text: TX.state.busy + tail, tone: "busy" };
  if (s.background || s.shells > 0) return { text: TX.state.background + tail, tone: "idle" };
  return { text: TX.state.idle + tail, tone: "idle" };
}

/** O ponto do estado: âmbar pulsando (espera você), verde (trabalhando), um aro vazio (parada). */
function stateMark(c, tone) {
  if (tone === "waiting") return div().size(7).flex_none().rounded_full().bg(c.amber).loop("opacity", { from: 0.35, to: 1, period: 1400 });
  if (tone === "busy") return div().size(7).flex_none().rounded_full().bg(c.green);
  return div().size(7).flex_none().rounded_full().border_1().border_color(c.faint);
}

const FAMILY = (c, f) => (f === "opus" ? c.opus : f === "sonnet" ? c.sonnet : f === "haiku" ? c.haiku : c.other);

/** Uma sessão numa linha e meia: o estado, o nome, o grupo, "Responder", o custo; embaixo o que ela faz e onde. */
function row(t, c, s, now, o) {
  const st = stateLine(s, now);
  const g = s.group;
  const gc = g ? groupColor(t, g.color) : null;
  const model = s.model ? splitModelLabel(s.model.label).name : null;
  const pct = s.ctx?.pct;
  const ctxColor = pct == null ? c.muted : ctxTier(pct) === "high" ? c.high : ctxTier(pct) === "mid" ? c.mid : c.lowGreen;
  return v_flex().id(`nsess-${s.id}`).gap(3).px(10).py(7).rounded(10).cursor_pointer()
    .when(st.tone === "waiting", (el) => el.bg(alpha(c.amber, 0.06)))
    .hover((el) => el.bg(alpha(c.ink, 0.05)))
    .tooltip(`${s.cwd ?? ""}\n${TX.goTip}`)
    .on_click((_e, cx) => o.onGo?.(s, cx))
    .child(h_flex().gap(8).items_center().min_w(0)
      .child(stateMark(c, st.tone))
      .child(div().flex_1().min_w(0).truncate().font_medium().text_size(12.5).text_color(st.tone === "idle" ? c.text2 : c.text).child(s.name ?? ""))
      .when(Boolean(g?.name), (el) => el.child(h_flex().gap(3).items_center().flex_none().h(16).px(6).rounded(6).bg(alpha(gc, 0.11)).border_1().border_color(alpha(gc, 0.26))
        .text_size(10).font_semibold().text_color(gc).child(g.name).when(Boolean(g.leader), (e) => e.child(div().text_size(9).child("♛")))))
      .when(Boolean(s.pending) && typeof o.onAnswer === "function", (el) => el.child(div().id(`nsess-${s.id}-answer`).flex_none().h(20).px(8).rounded(7)
        .bg(alpha(c.amber, 0.14)).border_1().border_color(alpha(c.amber, 0.4)).text_size(11).font_semibold().text_color(c.amber)
        .flex().items_center().cursor_pointer().hover((e) => e.bg(alpha(c.amber, 0.24))).tooltip(TX.answerTip)
        .on_click((_e, cx) => {
          try {
            cx.stop_propagation?.();
          } catch {
            // segue: o clique também iria ao terminal
          }
          o.onAnswer(s, cx);
        })
        .child(TX.answer)))
      .when(s.cost?.usd != null, (el) => el.child(div().flex_none().text_size(11).text_color(c.muted).child(fmtUsd(s.cost.usd)))))
    .child(h_flex().pl(15).gap(8).items_center().min_w(0).overflow_hidden().text_size(11).whitespace_nowrap()
      .child(div().flex_none().text_color(st.tone === "waiting" ? c.amber : st.tone === "busy" ? c.green : c.muted).child(st.text))
      .when(Boolean(model), (el) => el.child(div().flex_none().font_semibold().text_color(FAMILY(c, s.model.family)).child(model)))
      .when(Boolean(s.effort), (el) => el.child(div().flex_none().text_color(c.effort[s.effort] ?? c.muted).child(s.effort)))
      .when(pct != null, (el) => el.child(div().flex_none().text_color(ctxColor).child(`ctx ${Math.round(pct)}%`)))
      .child(div().flex_none().text_color(c.dir).child(s.dirName ?? ""))
      .when(Boolean(s.git?.branch), (el) => el.child(h_flex().flex_none().gap(3).items_center().text_color(c.git)
        .child(svg("mods/terminus/icons/notch-branch.svg").size(9).text_color(c.git)).child(s.git.branch))));
}

/**
 * A coluna das sessões do notch. `o`: { onGo(session, cx), onAnswer(session, cx), groups (quantos há), onGroups(cx) }.
 */
export function notchSessions(t, c, snap, now, o = {}) {
  const list = orderSessions(snap?.sessions ?? []);
  const k = snap?.counts ?? {};
  const head = h_flex().h(26).px(10).gap(8).items_center()
    .child(div().flex_1().text_size(11.5).font_semibold().text_color(c.text2).child(TX.sessions))
    .when(k.waiting > 0, (el) => el.child(div().text_size(11).text_color(c.amber).child(TX.waiting(k.waiting))))
    .when(k.busy > 0, (el) => el.child(div().text_size(11).text_color(c.green).child(TX.busy(k.busy))))
    .when(k.idle > 0, (el) => el.child(div().text_size(11).text_color(c.muted).child(TX.idle(k.idle))));
  const box = v_flex().gap(1).px(6).child(head);
  if (!list.length) {
    return box.child(v_flex().gap(4).items_center().px(12).py(18)
      .child(div().text_size(12.5).text_color(c.muted).child(TX.none))
      .child(div().text_size(11).text_color(c.faint).text_center().child(TX.noneHint)));
  }
  for (const s of list) box.child(row(t, c, s, now, o));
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
