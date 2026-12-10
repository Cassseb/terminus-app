// Os limites, como os do Terminus em Electron (Panel.tsx: LimitCard, PaceLine, RateRow, Freshness; styles.css:
// .limit, .big, .track, .pace, .fresh): um cartão por janela — o título com a marca (5h azul, 7d âmbar) e quando
// reinicia; o número grande na cor da faixa e o "% livre"; a faixa com a marca de quanto da janela já passou; a
// linha do ritmo ("No ritmo de agora, projeção de 62% no reset", ou âmbar quando acaba antes); e, com largura, o
// medidor do ritmo (view/gauge.js). Embaixo: de quando é a leitura, as outras contas, os limites dos outros agentes
// (view/agent-limits.js) e o aviso da consulta. `compact` é a coluna da lateral do Electron: o número menor e sem o
// medidor — as sessões ganham a altura.
//
// A máquina tem o bloco dela (`machineView`, o MachineBlock do Electron, que o S1 preenche em view/machine-card.js);
// o painel o põe entre os limites e as sessões, na ordem do Electron.
//
// O movimento é o nativo do gpui-kit: a faixa anda até o valor novo (`transition` na largura, em px, com a largura
// medida uma vez pelo on_size_change, 0,9 s como o `.fill` do Electron) e a marca do ritmo anda junto; o cartão
// novo aparece em opacidade. Nada por timer.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import * as herdr from "herdr";
import { IS_EN, T } from "../texts.js";
import { fmtReset, resetAt, when, ago } from "../fmt.js";
import { effectivePace } from "../lib/pace.js";
import { palette, alpha, windowColor, blockHead } from "./parts.js";
import { rateBlock } from "./gauge.js";
import { agentLimits } from "./agent-limits.js";
import { machineCard } from "./machine-card.js";
import { fadeIn } from "./triggers-ui.js";

const TX = IS_EN
  ? {
      resets: (left, at) => `in ${left} · ${at}`,
      fresh: (x, src) => `updated ${x} · ${src}`,
      sources: { oauth: "usage endpoint", statusline: "statusline" },
      machine: "Machine",
      onlyTip: (model) => `A separate weekly limit that counts only ${model}. The Week counts everything.`,
      otherTip: "Sessions opened before the account switch stay on the previous account: their limits are that account's, not the ones above.",
    }
  : {
      resets: (left, at) => `em ${left} · ${at}`,
      fresh: (x, src) => `atualizado ${x} · ${src}`,
      sources: { oauth: "endpoint de uso", statusline: "statusline" },
      machine: "Máquina",
      onlyTip: (model) => `Limite semanal à parte, que conta só o uso do modelo ${model}. O da Semana conta tudo.`,
      otherTip: "Sessões abertas antes da troca de conta seguem na conta anterior: os limites delas são os dessa conta, não os de cima.",
    };

/** A faixa anda devagar até o valor novo (o `transition: transform 0.9s ease-out` do `.fill` do Electron). */
const FILL = { duration: 900, easing: "ease-out" };

const zoom = () => {
  try {
    return Number(herdr.settings?.()?.zoom) || 1;
  } catch {
    return 1;
  }
};

/** A largura de cada faixa, medida (só px anima). */
const tracks = new Map();

function titles(w) {
  if (T.windows[w.id]) return [T.windows[w.id], w.id === "five_hour" ? "5h" : "7d", null];
  if (w.label?.startsWith("7d ")) return [T.only(w.label.slice(3)), "7d", w.label.slice(3)];
  if (w.id?.startsWith("codex_")) return [w.label === "30d" ? T.month : T.window, w.label, null];
  return [w.label, "", null];
}

/** A marca da janela (o `.chip` do Electron): 5h em azul, as semanas em âmbar. */
const kindChip = (c, kind, label) =>
  div().flex_none().h(16).px(6).rounded(8).flex().items_center().text_size(10).font_bold()
    .text_color(kind === "five" ? c.fiveLabel : c.weekLabel).bg(alpha(kind === "five" ? c.fiveLabel : c.weekLabel, 0.12)).child(label);

// "No ritmo de agora, projeção de 62% no reset" (o ponto verde) ou, âmbar, "acaba às 16:10, antes do reset".
function paceLine(c, w, now) {
  if (w.rolled) return div().text_size(11).text_color(c.muted).child(T.rolled);
  if (w.used >= 100) {
    return h_flex().gap(6).items_center().text_size(11).text_color(c.amber)
      .child(div().flex_none().font_bold().child("!"))
      .child(div().min_w(0).child(T.exhausted + (w.resetsAt ? ` · ${T.backAt(when(w.resetsAt, now))}` : "")));
  }
  const p = effectivePace(w, now);
  if (!p) return null;
  const basis = p.basis === "recent" ? T.paceNow : T.paceAvg;
  if (p.status === "over" && p.exhaustsAt) {
    return h_flex().gap(6).items_center().text_size(11).text_color(c.amber)
      .child(div().flex_none().font_bold().child("!"))
      .child(div().flex_1().min_w(0).child(T.paceOver(basis, when(p.exhaustsAt, now))));
  }
  return h_flex().gap(6).items_center().text_size(11).text_color(c.muted)
    .child(div().size(5).rounded_full().flex_none().bg(c.green))
    .child(div().flex_1().min_w(0).child(T.paceProjection(basis, Math.round(Math.min(100, p.projected)))));
}

/** A faixa (o `.track`): o preenchimento andando em px até o valor novo e a marca do ritmo (âmbar se passou). */
function track(c, key, p, color, pc) {
  const w = tracks.get(key) ?? 0;
  const el = div().id(`${key}-track`).relative().w_full().h(5).rounded(3).bg(alpha(c.ink, 0.07))
    .on_size_change((size, cx) => {
      const px = size.width / zoom();
      if (Math.abs(px - (tracks.get(key) ?? 0)) < 1) return;
      tracks.set(key, px);
      if (tracks.size > 60) tracks.delete(tracks.keys().next().value);
      cx.notify();
    });
  if (w > 0) el.child(div().id(`${key}-fill`).absolute().left(0).top(0).h(5).w(Math.round((w * p) / 100)).rounded(3).bg(color).transition("width", FILL));
  else el.child(div().absolute().left(0).top(0).h(5).w(`${p}%`).rounded(3).bg(color));
  if (pc) {
    const tick = pc.status === "over" ? c.amber : alpha(c.ink, 0.5);
    if (w > 0) el.child(div().id(`${key}-tick`).absolute().top(-2).left(Math.max(0, Math.min(w - 1.5, w * pc.elapsedFrac - 0.75))).w(1.5).h(9).rounded(1).bg(tick).transition("left", FILL));
    else el.child(div().absolute().top(-2).left(`${Math.max(0, Math.min(99, pc.elapsedFrac * 100))}%`).w(1.5).h(9).rounded(1).bg(tick));
  }
  return el;
}

/** As cores do medidor do ritmo (view/gauge.js desenha com o tema): as do Electron, verde e âmbar sobre o apagado. */
const gaugeTheme = (t, c) => ({ ...t, ansi2: c.green, ansi3: c.amber, ansi1: c.high, muted: c.muted, dim: c.faint, foreground: c.text2 });

/** O cartão de uma janela (o LimitCard). */
function card(t, c, w, now, stale, compact, group) {
  const [title, tag, model] = titles(w);
  const kind = w.id === "five_hour" ? "five" : "week";
  const p = Math.max(0, Math.min(100, w.used));
  const color = w.rolled ? c.muted : windowColor(c, kind, p);
  const reset = w.rolled ? null : fmtReset(w.resetsAt, now);
  const pc = effectivePace(w, now);
  const pace = paceLine(c, w, now);
  // o medidor só existe com ritmo e janela aberta (nem reiniciada, nem esgotada), e só com largura
  const rate = compact || w.rolled || w.used >= 100 ? null : rateBlock(gaugeTheme(t, c), w, pc);
  // a coluna estreita (o painel) e a larga (o notch) medem faixas de larguras diferentes: cada uma com a sua chave
  const key = `limit-${group}-${w.id}${compact ? "-c" : ""}`;
  const el = v_flex().id(key).px(compact ? 13 : 15).pt(compact ? 10 : 13).pb(compact ? 10 : 12).rounded(15).bg(c.raise).border_1().border_color(c.line)
    .when(stale, (e) => e.opacity(0.6))
    .child(h_flex().gap(8).items_center().min_w(0)
      .child(h_flex().id(`${key}-title`).gap(7).items_center().min_w(0).flex_shrink_1()
        .when(Boolean(model), (e) => e.tooltip(TX.onlyTip(model)))
        .child(div().min_w(0).truncate().text_size(13).font_semibold().text_color(c.text).child(title))
        .when(Boolean(tag), (e) => e.child(kindChip(c, kind, tag))))
      .child(div().flex_1())
      .child(div().flex_none().text_size(11).text_color(reset?.warn ? c.high : c.muted).child(reset && w.resetsAt ? TX.resets(reset.text, resetAt(w.resetsAt, now)) : "")))
    .child(h_flex().items_baseline().mt(compact ? 3 : 6).mb(compact ? 5 : 7)
      .child(h_flex().items_baseline().gap(1).text_color(color)
        .child(div().text_size(compact ? 22 : 30).font_light().child(String(Math.round(p))))
        .child(div().text_size(compact ? 12 : 15).opacity(0.8).child("%")))
      .child(div().flex_1())
      .child(div().text_size(11).text_color(c.muted).child(T.free(Math.max(0, 100 - Math.round(w.used))))))
    .child(track(c, key, p, color, pc))
    .when(Boolean(pace), (e) => e.child(div().mt(9).child(pace)))
    .when(Boolean(rate), (e) => e.child(div().mt(8).child(rate)));
  return fadeIn(el, key);
}

export function incidentBanner(t, snap) {
  const a = snap.anthropic ?? (snap.claudeStatus?.state === "incident" ? snap.claudeStatus : null);
  if (!a) return null;
  const c = palette(t);
  const color = a.severity === "warn" ? c.amber : c.high;
  const detail = a.incident ? `${a.incident.name} · ${a.incident.status}` : null;
  return v_flex().gap(2).px(12).py(9).rounded(12).border_1().border_color(alpha(color, 0.4)).bg(alpha(color, 0.1))
    .child(h_flex().gap(7).items_center()
      .child(div().size(6).rounded_full().flex_none().bg(color))
      .child(div().min_w(0).text_size(12).font_semibold().text_color(color).child(T.incident(a.text))))
    .when(Boolean(detail), (el) => el.child(div().pl(13).text_size(11).text_color(c.muted).child(detail)));
}

/** De quando é a leitura (o Freshness do Electron): o ponto verde enquanto é de agora. */
function freshness(c, limits, now) {
  if (!limits?.observedAt) return null;
  const live = now - limits.observedAt < 20_000;
  const src = TX.sources[limits.source] ?? TX.sources.statusline;
  return h_flex().gap(7).items_center().px(2).text_size(11).text_color(c.muted)
    .child(div().size(6).rounded_full().flex_none().bg(live ? c.green : c.faint))
    .child(div().min_w(0).truncate().child(TX.fresh(ago(limits.observedAt, now), src)));
}

/**
 * O bloco dos limites: o título com a conta, um cartão por janela, de quando é a leitura, as outras contas, os
 * limites dos outros agentes e o aviso. `opts.compact`: a coluna estreita (o painel da janela).
 */
export function limitsView(t, snap, now, opts = {}) {
  const c = palette(t);
  const compact = Boolean(opts.compact);
  const { limits } = snap;
  const windows = limits?.windows ?? [];
  const box = v_flex().id("terminus-limits").gap(8).px(8)
    .child(blockHead(c, T.limits, snap.account ? div().min_w(0).truncate().text_size(12).font_medium().text_color(c.teal).child(snap.account) : null));
  if (limits?.stale) box.child(div().px(2).text_size(11).text_color(c.amber).child(T.stale));
  if (!windows.length) box.child(div().px(2).text_size(12).text_color(c.muted).child(limits?.note || T.noLimits));
  for (const w of windows) box.child(card(t, c, w, now, Boolean(limits?.stale), compact, "claude"));
  const fresh = freshness(c, limits, now);
  if (fresh) box.child(fresh);
  for (const o of limits?.others ?? []) {
    const f = o.windows?.find((w) => w.id === "five_hour");
    const wk = o.windows?.find((w) => w.id === "seven_day");
    const n = o.sessionIds?.length ?? 0;
    const text = T.otherAccount(o.name, n)
      + (f && !f.rolled ? ` · 5h ${Math.round(f.used)}%` : "")
      + (wk && !wk.rolled ? ` · 7d ${Math.round(wk.used)}%` : "");
    box.child(div().id(`limits-other-${o.sessionIds?.join("-") ?? n}`).px(2).text_size(11).text_color(c.amber).tooltip(TX.otherTip).child(text));
  }
  if (limits?.note && windows.length) box.child(div().px(2).text_size(11).text_color(c.amber).child(limits.note));
  // S4: os limites do Codex e do Antigravity, embaixo dos do Claude (o seletor do Electron, aqui um embaixo do outro)
  try {
    const others = agentLimits(t, { snap, now });
    if (others) box.child(div().pt(6).child(others));
  } catch (e) {
    console.log(`terminus: os limites dos outros agentes falharam: ${e?.message ?? e}`);
  }
  return box;
}

/**
 * O bloco da máquina (o MachineBlock do Electron), entre os limites e as sessões; null enquanto não há o que mostrar.
 * O título do bloco diz "Máquina", e o cartão vem sem o dele. `where`: a superfície ("panel", "notch"), que guarda o
 * aberto/fechado e as medidas do cartão à parte.
 */
export function machineView(t, snap, now, opts = {}) {
  let card = null;
  try {
    card = machineCard(t, { snap, now }, null, { compact: Boolean(opts.compact), where: opts.where ?? "panel", titled: false });
  } catch (e) {
    console.log(`terminus: a máquina falhou: ${e?.message ?? e}`);
  }
  if (!card) return null;
  const c = palette(t);
  return v_flex().id("terminus-machine").gap(8).px(8).child(blockHead(c, TX.machine)).child(card);
}
