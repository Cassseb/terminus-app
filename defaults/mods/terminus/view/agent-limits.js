// Terminus · a tela `agent-limits` (pacote S4): os limites das contas do Codex e do Antigravity (o OpenCode não diz os
// dele), embaixo dos do Claude, e as peças de agente da linha da sessão (a etiqueta, os tokens, o 5h/7d da conta). É o
// LimitCard/AgentLimits do Panel.tsx do Terminus em Electron (0.2.56); a conta está em view/agents-calc.js.
//
// Toda tela é uma função pura (t, dados, ações, { compact, width }) que devolve o elemento, ou null enquanto não há o
// que mostrar (o registro das telas está em screens.js). `dados`: { snap, now }.
//
// O Electron mostra um grupo de limites por vez (um seletor que alterna a cada 25 s); aqui, numa coluna estreita, cada
// conta é um cartão compacto (a janela numa linha, com a barra fina embaixo), um embaixo do outro: o mesmo que lá, sem
// precisar escolher. O movimento é o nativo do gpui-kit: a barra anda até o valor novo (`transition` na largura, em
// px, com a largura da faixa medida uma vez pelo `on_size_change`) e o cartão aparece em opacidade; nada por timer.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import * as herdr from "herdr";
import { T } from "../texts/agents.js";
import { tierColor, section } from "./parts.js";
import { fadeIn, alpha, BAR } from "./triggers-ui.js";
import { agentLimitsModel, agentColor, agentTag, agentFigures } from "./agents-calc.js";

const zoom = () => {
  try {
    return Number(herdr.settings?.()?.zoom) || 1;
  } catch {
    return 1;
  }
};

/** A largura de cada faixa (por conta), medida: só px anima. */
const tracks = new Map();

/** A etiqueta do agente (a `.agent-tag` do Electron): a pílula na cor dele, o texto forte, o fundo e a borda claros. */
export function agentPill(t, id, agent, label, tip = null) {
  const c = agentColor(t, agent);
  return h_flex().id(id).flex_none().px(6).h(15).rounded(999).items_center().text_size(10).font_semibold()
    .text_color(c).bg(alpha(c, 0.14)).border_1().border_color(alpha(c, 0.32))
    .when(Boolean(tip), (e) => e.tooltip(tip))
    .child(label);
}

/** A barra fina de uma janela: a faixa medida e o preenchimento andando em px até o valor novo. */
function meter(t, key, pct, color) {
  const w = tracks.get(key) ?? 0;
  const fill = Math.max(0, Math.min(1, pct / 100));
  return div().id(`${key}-track`).relative().w_full().h(4).rounded_full().bg(t.raised)
    .on_size_change((size, cx) => {
      const px = size.width / zoom();
      if (Math.abs(px - (tracks.get(key) ?? 0)) < 1) return;
      tracks.set(key, px);
      if (tracks.size > 60) tracks.delete(tracks.keys().next().value);
      cx.notify();
    })
    .child(w > 0
      ? div().id(`${key}-fill`).absolute().left(0).top(0).h(4).w(Math.round(fill * w)).rounded_full().bg(color).transition("width", BAR)
      : div().absolute().left(0).top(0).h(4).w(`${fill * 100}%`).rounded_full().bg(color));
}

/** Uma janela numa linha: o título e a marca, o reinício, o número na cor da faixa; a barra embaixo. */
function windowLine(t, card, row) {
  const color = row.rolled ? t.dim : tierColor(t, row.tier);
  const key = `al-${card.id}-${row.id}`;
  return v_flex().id(key).gap(4).tooltip(row.tip)
    .child(h_flex().gap(6).items_center().min_w(0)
      .child(div().flex_none().text_size(12).font_medium().text_color(t.foreground).child(row.title))
      .when(Boolean(row.tag), (e) => e.child(div().flex_none().px(4).rounded(3).border_1().border_color(t.border).text_size(9.5).text_color(t.muted).child(row.tag)))
      .child(div().flex_1().min_w(0).truncate().text_size(10.5).text_color(row.exhausted ? t.ansi1 : t.dim).child(row.reset))
      .child(h_flex().flex_none().items_baseline().gap(1).text_color(color)
        .child(div().text_size(13).font_semibold().child(String(row.shown)))
        .child(div().text_size(10).child("%"))))
    .child(meter(t, key, row.pct, color));
}

/** O cartão de uma conta: a etiqueta do agente, o plano, de quando é a leitura e as janelas. */
function accountCard(t, card) {
  const el = v_flex().id(`al-${card.id}`).gap(8).p(10).rounded(8).border_1().border_color(t.border)
    .child(h_flex().gap(6).items_center().min_w(0)
      .child(agentPill(t, `al-${card.id}-tag`, card.agent, card.name))
      .when(Boolean(card.plan), (e) => e.child(div().flex_none().max_w(110).truncate().text_size(10.5).text_color(t.muted).child(card.plan)))
      // de quando é a leitura: à direita, cortado (nunca empurra a etiqueta numa coluna estreita)
      .child(div().flex_1().min_w(0).truncate().text_right().text_size(10.5).text_color(t.dim).child(card.fresh ?? "")))
    .when(!card.rows.length, (e) => e.child(div().text_size(11.5).text_color(t.dim).child(T.noReading)))
    .children(card.rows.map((row) => windowLine(t, card, row)));
  return fadeIn(el, `al-${card.id}`);
}

/** O status do Codex com problema (status.openai.com): o ponto na cor da gravidade e o que há. */
function statusLine(t, status) {
  const color = status.severity === "warn" ? t.blocked : t.ansi1;
  const detail = status.incident ? `${status.incident.name} · ${status.incident.status}` : null;
  return h_flex().id("al-codex-status").gap(6).items_center().px(4).text_size(11).text_color(color)
    .when(Boolean(detail), (e) => e.tooltip(detail))
    .child(div().size(6).rounded_full().flex_none().bg(color))
    .child(div().flex_1().min_w(0).truncate().child(status.text));
}

/**
 * Os limites dos outros agentes, para a coluna dos limites (o painel, o notch).
 * @param {any} t theme()
 * @param {{ snap: any, now?: number }} data
 */
export function agentLimits(t, data, _actions, _opts = {}) {
  const now = data?.now ?? Date.now();
  const m = agentLimitsModel(data?.snap, now);
  if (!m) return null;
  return v_flex().id("agent-limits").gap(8)
    .child(section(t, T.section, null))
    .when(Boolean(m.status), (e) => e.child(statusLine(t, m.status)))
    .children(m.accounts.map((card) => accountCard(t, card)))
    .when(Boolean(m.opencodeNote), (e) => e.child(div().px(4).text_size(11).text_color(t.dim).child(m.opencodeNote)));
}

// ── As peças da linha da sessão (view/sessions.js) ─────────────────────────────────────────────────────

/** A etiqueta do agente depois do nome; a do Claude só com mais de um agente na máquina. */
export function sessionAgentTag(t, s, mixed) {
  const tag = agentTag(s, mixed);
  return tag ? fadeIn(agentPill(t, `session-${s.id}-agent`, tag.agent, tag.label, tag.tip), `session-${s.id}-agent`) : null;
}

/** Os tokens no lugar do dólar (o Codex não diz o custo), à direita do nome. */
export function sessionTokens(t, s) {
  const f = agentFigures(s);
  if (!f?.tokens) return null;
  return div().id(`session-${s.id}-tok`).flex_none().text_size(11.5).text_color(t.muted).tooltip(f.tokens.tip).child(f.tokens.text);
}

/** O 5h/7d da conta do agente, como os chips de fatia do Claude, na cor da faixa. */
export function sessionLimitChips(t, s) {
  const f = agentFigures(s);
  return (f?.chips ?? []).map((c) => h_flex().id(`session-${s.id}-lim-${c.id}`).flex_none().gap(3).items_center().px(5).py(1).rounded(4).border_1().border_color(t.border)
    .text_size(10).tooltip(c.tip)
    .child(div().text_color(t.muted).child(c.label))
    .child(div().font_semibold().text_color(tierColor(t, c.tier)).child(`${c.pct}%`)));
}
