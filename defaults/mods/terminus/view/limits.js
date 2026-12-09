// A coluna dos limites: o status do Claude, uma ficha por janela (barra, reinício e ritmo),
// o aviso de leitura antiga e as outras contas.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { T } from "../texts.js";
import { fmtReset, fmtRate, rateUnit, rateTier } from "../lib/format.js";
import { effectivePace } from "../lib/pace.js";
import { tierColor, chip, bar, resetAt, when, ago, dec, section } from "./parts.js";

function titles(w) {
  if (T.windows[w.id]) return [T.windows[w.id], w.id === "five_hour" ? "5h" : "7d"];
  if (w.label?.startsWith("7d ")) return [T.only(w.label.slice(3)), "7d"];
  if (w.id?.startsWith("codex_")) return [w.label === "30d" ? T.month : T.window, w.label];
  return [w.label, ""];
}

// "No ritmo de agora, projeção de 62% no reset" ou "acaba às 16:10, antes do reset".
function paceLine(t, w, now) {
  if (w.rolled) return div().text_size(11).text_color(t.dim).child(T.rolled);
  if (w.used >= 100) {
    return div().text_size(11).text_color(t.ansi1).font_medium()
      .child(T.exhausted + (w.resetsAt ? ` · ${T.backAt(when(w.resetsAt, now))}` : ""));
  }
  const p = effectivePace(w, now);
  if (!p) return null;
  const basis = p.basis === "recent" ? T.paceNow : T.paceAvg;
  if (p.status === "over" && p.exhaustsAt) {
    return h_flex().gap(6).items_start().text_size(11).text_color(t.ansi1)
      .child(div().mt(4).size(6).rounded_full().flex_none().bg(t.ansi1))
      .child(div().flex_1().min_w(0).child(T.paceOver(basis, when(p.exhaustsAt, now))));
  }
  return h_flex().gap(6).items_start().text_size(11).text_color(t.muted)
    .child(div().mt(4).size(6).rounded_full().flex_none().bg(t.ansi2))
    .child(div().flex_1().min_w(0).child(T.paceProjection(basis, Math.round(Math.min(100, p.projected)))));
}

// O ritmo em número: quanto se gasta agora e quanto cabe até o reset sem esgotar.
function rateLine(t, w, now) {
  if (w.rolled || w.used >= 100) return null;
  const p = effectivePace(w, now);
  if (!p) return null;
  const unit = rateUnit(p.durMs);
  const need = fmtRate(p.needed, unit);
  const over = p.rate != null && p.rate > p.needed;
  const strong = (s) => div().text_color(over ? t.ansi1 : t.foreground).child(s);
  const row = h_flex().flex_wrap().gap_x(6).text_size(11).text_color(t.dim);
  if (p.rate == null) return row.child(T.rateEarly).child(div().child(`· ${T.fits} `)).child(strong(need));
  return row
    .child(div().child(p.basis === "recent" ? T.rateNow : T.rate)).child(strong(fmtRate(p.rate, unit)))
    .child(div().child(`· ${over ? T.mustDrop : T.fits}`)).child(strong(need));
}

function card(t, w, now, stale) {
  const [title, tag] = titles(w);
  const p = Math.max(0, Math.min(100, w.used));
  const tier = rateTier(p);
  const color = tierColor(t, tier);
  const reset = w.rolled ? null : fmtReset(w.resetsAt, now);
  const pc = effectivePace(w, now);
  const pace = paceLine(t, w, now), rate = rateLine(t, w, now);
  return v_flex().id(`limit-${w.id}`).gap(6).p(10).rounded(8).border_1().border_color(t.border)
    .when(stale, (el) => el.opacity(0.7))
    .child(h_flex().gap(6).items_center()
      .child(div().font_medium().truncate().child(title))
      .when(Boolean(tag), (el) => el.child(chip(tag, t.muted, t)))
      .child(div().flex_1())
      .child(h_flex().items_baseline().gap(1).text_color(color)
        .child(div().text_size(20).font_semibold().child(String(Math.round(p))))
        .child(div().text_size(11.5).child("%"))))
    .child(bar(t, p, color, 6, pc ? pc.elapsedFrac : null))
    .child(h_flex().gap(8).items_center().text_size(11).text_color(t.dim)
      .child(div().flex_1().min_w(0).truncate().child(reset && w.resetsAt ? T.resetsIn(reset.text, resetAt(w.resetsAt, now)) : ""))
      .child(div().flex_none().child(T.free(Math.max(0, 100 - Math.round(w.used))))))
    .when(Boolean(pace), (el) => el.child(pace))
    .when(Boolean(rate), (el) => el.child(rate));
}

export function incidentBanner(t, snap) {
  const a = snap.anthropic ?? (snap.claudeStatus?.state === "incident" ? snap.claudeStatus : null);
  if (!a) return null;
  const color = a.severity === "warn" ? t.blocked : t.ansi1;
  const detail = a.incident ? `${a.incident.name} · ${a.incident.status}` : null;
  return v_flex().gap(2).px(10).py(8).rounded(8).border_1().border_color(color + "66").bg(color + "1a")
    .child(div().text_size(12).font_medium().text_color(color).child(T.incident(a.text)))
    .when(Boolean(detail), (el) => el.child(div().text_size(11).text_color(t.muted).child(detail)));
}

export function limitsView(t, snap, now) {
  const { limits } = snap;
  const windows = limits?.windows ?? [];
  const seen = ago(limits?.observedAt, now);
  const box = v_flex().gap(8).px(8).pb(4)
    .child(section(t, T.limits, seen ? div().text_size(11).text_color(t.dim).child(seen) : null));
  if (limits?.stale) box.child(div().px(4).text_size(11).text_color(t.ansi3).child(T.stale));
  if (!windows.length) box.child(div().px(4).text_size(12).text_color(t.dim).child(limits?.note || T.noLimits));
  for (const w of windows) box.child(card(t, w, now, Boolean(limits?.stale)));
  for (const o of limits?.others ?? []) {
    const f = o.windows?.find((w) => w.id === "five_hour");
    const wk = o.windows?.find((w) => w.id === "seven_day");
    const n = o.sessionIds?.length ?? 0;
    const text = T.otherAccount(o.name, n)
      + (f && !f.rolled ? ` · 5h ${Math.round(f.used)}%` : "")
      + (wk && !wk.rolled ? ` · 7d ${Math.round(wk.used)}%` : "");
    box.child(div().px(4).text_size(11).text_color(t.muted).child(text));
  }
  if (limits?.note && windows.length) box.child(div().px(4).text_size(11).text_color(t.dim).child(limits.note));
  return box;
}
