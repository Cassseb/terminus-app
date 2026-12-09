// A coluna das sessões, na ordem do retrato: o ponto de estado, o nome, o tempo, o custo, os
// chips (modelo, esforço, modo), o contexto, a pasta e o branch, e a pendência.
import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { T } from "../texts.js";
import { fmtUsd, ctxTier, splitModelLabel } from "../lib/format.js";
import { tierColor, chip, stateDot, stateColor, bar, ago, span, section } from "./parts.js";
import { pendingCard, pruneCards } from "./card.js";

// O que a sessão está fazendo, em palavras (o Claude Code diz "input needed" por dentro; aqui vale o que a pessoa tem a fazer).
function stateText(s, now) {
  if (s.apiRetry) return { text: `${T.apiRetry}${s.apiRetry.status ? ` (${s.apiRetry.status})` : ""}`, color: "error" };
  if (s.pending) {
    const k = s.pending.kind;
    return { text: k === "reply" && s.pending.error ? T.pending.error : T.pending[k] ?? T.state.waiting, color: "waiting" };
  }
  if (s.stuck) return { text: T.stuck(span(s.stuck.since, now)), color: "error" };
  if (s.state === "waiting") return { text: s.waitingFor === "permission" ? T.state.permission : T.state.waiting, color: "waiting" };
  if (s.state === "idle" && (s.background || s.shells != null)) return { text: T.state.background, color: "idle" };
  return { text: T.state[s.state] ?? s.state, color: s.state };
}

const cut = (s, n) => (s && s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s ?? "");

// A pergunta ou o pedido que está esperando você, numa linha (o cartão de view/card.js mostra tudo).
function pendingText(p) {
  switch (p.kind) {
    case "permission":
      return p.source === "screen" ? p.title || p.detail : [p.tool, p.detail].filter(Boolean).join(": ");
    case "plan":
      return p.title || p.plan;
    case "review":
      return p.answers?.map((a) => a.question).filter(Boolean).join(" · ");
    case "question":
      return p.questions?.[p.current ?? 0]?.question ?? p.question;
    default: // reply
      return p.error ? p.error.text : p.question || p.text;
  }
}

function modeLabel(mode) {
  return T.mode[mode] ?? mode;
}

function chips(t, s) {
  const out = [];
  if (s.model) {
    const { name, tag } = splitModelLabel(s.model.label);
    out.push(chip(name, t.foreground, t));
    if (tag) out.push(chip(tag, t.dim, t));
  }
  if (s.effort) out.push(chip(s.effort, t.muted, t));
  if (s.thinking) out.push(chip("∴", t.muted, t));
  if (s.fast) out.push(chip("↯", t.ansi3, t));
  if (s.mode) out.push(chip(modeLabel(s.mode), s.mode === "bypassPermissions" ? t.ansi1 : t.muted, t));
  if (s.shells != null && s.shells > 0) out.push(chip(T.bg(s.shells), t.muted, t));
  if (s.cache?.warm) {
    const left = s.cache.expiresAt - Date.now();
    out.push(left <= 0 ? chip(T.cacheCold, t.dim, t) : chip(T.cache(Math.ceil(left / 60000)), Math.ceil(left / 60000) <= 5 ? t.ansi3 : t.dim, t));
  }
  if (s.otherAccount) out.push(chip(T.otherAccountTag(s.otherAccount.name), t.blocked, t));
  // A fatia desta sessão no limite (estimativa do livro-razão): a de 5 h, senão a da semana.
  const share = s.share?.five_hour ?? null;
  const shareWeek = s.share?.seven_day ?? null;
  if (share != null && share >= 0.5) out.push(chip(T.share5h(Math.round(share)), t.muted, t));
  else if (shareWeek != null && shareWeek >= 0.5) out.push(chip(T.shareWeek(Math.round(shareWeek)), t.muted, t));
  return out;
}

function gitBits(t, git) {
  if (!git) return null;
  return h_flex().gap(4).items_center().flex_none().min_w(0).text_size(11.5).text_color(t.dim)
    .child(svg("mods/workspace-chrome/git-branch.svg").size(11).flex_none())
    .child(div().min_w(0).max_w(120).truncate().child(git.branch))
    .when(git.dirty, (el) => el.child(div().text_color(t.ansi3).child("✱")))
    .when(git.ahead > 0, (el) => el.child(div().child(`↑${git.ahead}`)))
    .when(git.behind > 0, (el) => el.child(div().child(`↓${git.behind}`)));
}

function row(t, s, now) {
  const st = stateText(s, now);
  const stColor = st.color === "error" ? t.ansi1 : stateColor(t, st.color);
  const since = s.since ? ago(s.since, now) : "";
  const pct = s.ctx?.pct;
  const tier = ctxTier(pct);
  const waiting = s.state === "waiting" || Boolean(s.pending);
  return v_flex().id(`session-${s.id}`).gap(5).px(10).py(8).rounded(8)
    .when(waiting, (el) => el.bg(t.blocked + "14"))
    .hover((el) => el.bg(t.hover))
    .tooltip(s.cwd ?? "")
    .child(h_flex().gap(8).items_center()
      .child(stateDot(t, waiting ? "waiting" : s.state))
      .child(div().flex_1().min_w(0).truncate().font_medium().text_color(s.state === "idle" && !waiting ? t.muted : t.foreground).child(s.name))
      .when(s.cost?.usd != null, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.muted).child(fmtUsd(s.cost.usd)))))
    .child(h_flex().gap(6).pl(16).text_size(11.5).text_color(stColor)
      .child(div().min_w(0).truncate().child(st.text + (since && since !== "agora" && since !== "now" ? ` · ${since}` : ""))))
    .child(h_flex().pl(16).gap(5).flex_wrap().items_center().children(chips(t, s)))
    .child(h_flex().pl(16).gap(10).items_center().min_w(0)
      .when(pct != null, (el) => el.child(h_flex().gap(6).items_center().flex_none()
        .child(div().w(56).child(bar(t, pct, tierColor(t, tier), 3)))
        .child(div().text_size(11.5).text_color(tierColor(t, tier)).child(`${Math.round(pct)}%`))))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(s.dirName ?? ""))
      .when(Boolean(s.git), (el) => el.child(gitBits(t, s.git))));
}

// O cartão de resposta, logo abaixo da linha da sessão. Se o cartão quebrar, cai no resumo de uma
// linha da pendência (a coluna das sessões não pode sumir por causa dele).
function pendingBox(t, s, snap, actions) {
  const wrap = (el) => div().px(10).pb(4).child(el);
  try {
    return wrap(pendingCard(t, s, snap, actions));
  } catch (e) {
    console.log(`terminus: cartão de ${s.id} falhou: ${e?.message ?? e}`);
    return wrap(div().ml(16).px(8).py(5).rounded(6).bg(t.blocked + "1f").text_size(11.5).text_color(t.foreground).child(cut(pendingText(s.pending), 150)));
  }
}

function counts(t, c) {
  const parts = [];
  if (c?.waiting > 0) parts.push(div().text_color(t.blocked).child(T.counts.waiting(c.waiting)));
  if (c?.busy > 0) parts.push(div().text_color(t.working).child(T.counts.busy(c.busy)));
  if (c?.idle > 0) parts.push(div().text_color(t.dim).child(T.counts.idle(c.idle)));
  return parts.length ? h_flex().gap(8).text_size(11).children(parts) : null;
}

/**
 * @param {object} t as cores (theme())
 * @param {object} snap o retrato
 * @param {number} now
 * @param {{ answer?: (sessionId: string, answer: object) => Promise<{ ok?: boolean, error?: string }> }} [actions]
 *   `answer` digita a resposta no terminal da sessão; sem ele os cartões só mostram a pergunta.
 */
export function sessionsView(t, snap, now, actions) {
  const list = snap.sessions ?? [];
  pruneCards(snap); // quem deixou de ter pendência larga o estado do cartão
  const box = v_flex().gap(2).px(4).pb(6).flex_none()
    .child(div().px(4).child(section(t, T.sessions, counts(t, snap.counts))));
  if (!list.length) {
    return box.child(v_flex().gap(4).items_center().px(12).py(24)
      .child(div().text_size(13).text_color(t.muted).child(T.noSessions))
      .child(div().text_size(11.5).text_color(t.dim).text_center().child(T.noSessionsHint)));
  }
  for (const s of list) {
    box.child(row(t, s, now));
    if (s.pending) box.child(pendingBox(t, s, snap, actions));
  }
  return box;
}

export function totalsLine(snap) {
  const list = snap.sessions ?? [];
  if (!list.length) return null;
  const usd = list.reduce((n, s) => n + (s.cost?.usd ?? 0), 0);
  const add = list.reduce((n, s) => n + (s.cost?.linesAdded ?? 0), 0);
  const del = list.reduce((n, s) => n + (s.cost?.linesRemoved ?? 0), 0);
  return { text: T.sessionsTotal(list.length, fmtUsd(usd)), add, del };
}
