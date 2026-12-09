// Terminus · a tela `member-form` (pacote G5): o formulário de membro novo (o NewMember do GroupsScreen.tsx do
// Terminus em Electron, na caixa violeta `.gd-add` do manager.css): o agente, a persona (que sugere o modelo e o
// esforço dela), o modelo, o esforço (`effortsFor`), a pasta (`pickFolder`; sem ela, a do líder) e se é temporário.
// Abre numa aba do espaço do grupo (decisão D6: não há mais "onde abrir") e entra no grupo sozinho quando a sessão
// aparece (o pedido 'member.new'). Embaixo, "Nova persona" e "Abrir a pasta das personas".
//
// O `<select>` do Electron vira aqui um seletor em segmentos (o `.gd-tabs` dele): a escolha aparece num toque, sem
// a lista que abre e fecha. A marca da escolhida desliza em opacidade; a descrição da persona e a frase do resultado
// abrem em altura; o "temporário" é um interruptor cuja bolinha corre. Tudo no GPUI (`.transition`), sem timer.
//
// Toda tela é uma função pura (t, dados, ações, { compact, width }); esta pede também `groupId` (o grupo aberto
// na tela de Grupos, do G4) e aceita `onDone(result)` (o membro abriu) e `bare` (sem a caixa violeta, para quem já
// a desenha em volta). O que se escolhe fica aqui, por grupo, entre um desenho e outro. No espelho, tudo apagado:
// a edição de grupos é do Electron.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { pickFolder } from "herdr";
import { AGENTS, memberModels, memberEfforts, choose, payloadOf } from "../units/members-core.js";
import { alpha, ink, tones, button, textLink, linesFor, requestOf, sendFrom, FADE, SLIDE } from "./members-ui.js";
import { T } from "../texts/members.js";

const forms = new Map(); // groupId → o que se escolheu

function stateOf(groupId) {
  let st = forms.get(groupId);
  if (!st) {
    st = { agent: "claude", persona: "", model: "default", effort: "", cwd: null, temp: false, tempTouched: false, busy: false, err: null, msg: null };
    forms.set(groupId, st);
  }
  return st;
}

/** Um segmento (o botão do `.gd-tabs`): a marca da escolhida por baixo, em opacidade. */
function segment(t, id, label, on, onClick, enabled) {
  const el = h_flex().id(id).relative().h(26).px(10).rounded(8).items_center().flex_none().text_size(12)
    .child(div().id(`${id}-on`).absolute().inset_0().rounded(8).bg(ink(t, 0.09)).opacity(on ? 1 : 0).transition("opacity", FADE))
    .child(div().relative().whitespace_nowrap().text_color(on ? t.foreground : t.muted).child(label));
  if (!enabled) return el;
  return el.cursor_pointer().hover((e) => e.bg(ink(t, 0.04))).on_click((_e, cx) => onClick(cx));
}

/** A trilha dos segmentos (o fundo do `.gd-tabs`). */
const track = (t, id, kids, enabled) =>
  h_flex().id(id).gap(2).p(2).rounded(10).flex_wrap().bg(ink(t, 0.05)).opacity(enabled ? 1 : 0.55).transition("opacity", FADE).children(kids);

/** Um campo: o rótulo pequeno em cima (o `label` do `.gd-fields`) e o controle. */
const field = (t, label, body, { full = false } = {}) =>
  v_flex().gap(4).min_w(0).when(full, (e) => e.w_full()).child(div().text_size(11).text_color(t.muted).child(label)).child(body);

/** O interruptor do "temporário": a bolinha corre (left), o fundo acende em violeta. */
function toggle(t, id, on, onClick, enabled) {
  const c = tones(t);
  const el = div().id(id).relative().w(30).h(18).rounded_full().flex_none().bg(on ? c.violet : ink(t, 0.16)).opacity(enabled ? 1 : 0.55).transition("opacity", FADE)
    .child(div().id(`${id}-knob`).absolute().top(3).left(on ? 15 : 3).size(12).rounded_full().bg("#ffffff").transition("left", SLIDE));
  return enabled ? el.cursor_pointer().on_click((_e, cx) => onClick(cx)) : el;
}

/** Algo que abre e fecha em altura (a descrição da persona, a frase do resultado): sempre no lugar, nada pula. */
const reveal = (id, height, body) =>
  div().id(id).h(height).opacity(height ? 1 : 0).overflow_hidden().transition("height", SLIDE).transition("opacity", FADE).child(body);

/** A pasta do líder (ou a do primeiro membro aberto): a que o membro novo usa quando o dono não escolhe outra. */
function leaderFolder(snap, groupId) {
  const g = (snap?.automation?.groups ?? []).find((x) => x.id === groupId);
  if (!g) return null;
  const open = (id) => (snap.sessions ?? []).find((s) => s.id === id);
  return open(g.leader)?.cwd || (g.members ?? []).map((m) => open(m.sessionId)?.cwd).find(Boolean) || null;
}

/**
 * O formulário de membro novo do grupo `opts.groupId`. null sem grupo ou sem retrato.
 */
export function memberForm(t, data, actions, opts = {}) {
  const groupId = opts.groupId;
  const snap = data?.snap;
  if (!groupId || !snap) return null;
  const c = tones(t);
  const st = stateOf(groupId);
  const editable = data?.mode?.editable === true;
  const on = editable && !st.busy;
  const writes = data?.mode?.writes === true;
  const req = requestOf(actions);
  const personas = (snap.personas ?? []).filter((p) => !p.leader);
  const persona = personas.find((p) => p.id === st.persona) ?? null;
  const models = memberModels(st.agent);
  const efforts = memberEfforts(st.agent, st.model);
  const id = (x) => `mform-${groupId}-${x}`;
  const folder = st.cwd || leaderFolder(snap, groupId);
  const width = Math.max(240, (opts.width ?? 560) - (opts.bare ? 0 : 26));
  // um pedido por vez; a frase do anterior sai
  const send = (cx, run, after = () => {}) => {
    st.msg = null;
    sendFrom(cx, st, run, after);
  };
  const modelName = models.find(([k]) => k === st.model)?.[1] ?? st.model;
  const note = persona?.description ?? "";
  const result = st.err ? { text: st.err, color: c.red } : st.msg ? { text: st.msg, color: c.green } : null;

  const agentTrack = track(t, id("agents"), AGENTS.map((a) => segment(t, id(`agent-${a}`), T.agents[a], st.agent === a, (cx) => {
    choose(st, { agent: a }, personas);
    cx.notify();
  }, on)), editable);
  const modelTrack = track(t, id("models"), models.map(([k, label]) => segment(t, id(`model-${k}`), label, st.model === k, (cx) => {
    st.model = k;
    if (st.effort && !memberEfforts(st.agent, k).includes(st.effort)) st.effort = "";
    cx.notify();
  }, on)), editable).tooltip(T.modelHint);
  const effortTrack = efforts.length
    ? track(t, id("efforts"), [["", T.effortDefault], ...efforts.map((x) => [x, x])].map(([k, label]) => segment(t, id(`effort-${k || "default"}`), label, st.effort === k, (cx) => {
        st.effort = k;
        cx.notify();
      }, on)), editable)
    : h_flex().id(id("efforts")).h(30).items_center().text_size(11.5).text_color(c.muted).child(T.noEffort(modelName));
  const personaTrack = track(t, id("personas"), [{ id: "", title: T.noPersona }, ...personas].map((p) => segment(t, id(`persona-${p.id || "none"}`), p.title, st.persona === p.id, (cx) => {
    choose(st, { persona: p.id }, personas);
    cx.notify();
  }, on)), editable);

  // a pasta: o caminho na caixa do `select` do Electron, "Escolher…" e a volta à do líder (sempre no lugar)
  const folderRow = h_flex().gap(8).items_center().min_w(0)
    .child(div().id(id("folder-path")).flex_1().min_w(0).h(28).px(8).rounded(8).bg(ink(t, 0.045)).border_1().border_color(c.line)
      .flex().items_center().text_size(12).text_color(folder ? c.text : c.amber)
      .child(div().truncate().child(folder ? (st.cwd ? folder : `${T.folderLeader}: ${folder}`) : T.noFolder)))
    .child(button(t, id("folder"), T.folderChoose, (cx) => {
      cx.spawn(async (cx) => {
        let f = null;
        try {
          f = await pickFolder({});
        } catch {}
        if (f) st.cwd = f;
        cx.notify();
      });
    }, { kind: "small", disabled: !on }))
    .child(div().id(id("folder-back-wrap")).opacity(st.cwd ? 1 : 0).transition("opacity", FADE)
      .child(textLink(t, id("folder-back"), T.folderBack, (cx) => {
        st.cwd = null;
        cx.notify();
      }, { enabled: on && Boolean(st.cwd) })));

  const body = v_flex().gap(10)
    .when(!editable, (e) => e.child(div().text_size(11.5).text_color(c.amber).child(T.mirror)))
    .child(h_flex().gap(12).flex_wrap().items_start()
      .child(field(t, T.agent, agentTrack))
      .child(field(t, T.model, modelTrack))
      .child(field(t, T.effort, effortTrack)))
    .child(field(t, T.persona, personaTrack, { full: true }))
    // a descrição da persona (o `.gd-persona-note`, em violeta), abrindo em altura
    .child(reveal(id("persona-note"), note ? Math.ceil(linesFor(note, width, 6.3) * 17) : 0,
      div().text_size(11.5).line_height("17px").text_color(c.violet).child(note)))
    .child(field(t, T.folder, folderRow, { full: true }))
    .child(field(t, T.temp, h_flex().gap(10).items_center()
      .child(toggle(t, id("temp"), st.temp, (cx) => {
        st.temp = !st.temp;
        st.tempTouched = true;
        cx.notify();
      }, on))
      .child(div().text_size(11.5).text_color(c.muted).child(T.tempHint)), { full: true }))
    .child(h_flex().gap(8).items_center().flex_wrap().pt(2)
      .child(button(t, id("open"), st.busy ? T.opening : T.open, (cx) => send(cx, () => req("member.new", payloadOf(groupId, st)), (r) => {
        st.msg = r?.ok ? T.opened(r.command ?? "") : null;
        if (r?.ok) opts.onDone?.(r);
      }), { kind: "primary", disabled: !on, minW: 168 }))
      .child(div().flex_1())
      .child(button(t, id("persona-new"), T.newPersona, (cx) => send(cx, () => req("persona.new", {}), (r) => {
        st.msg = r?.ok ? T.personaCreated(r.file ?? "") : null;
      }), { kind: "small", disabled: !writes || st.busy }))
      .child(button(t, id("persona-folder"), T.personasFolder, (cx) => send(cx, () => req("persona.folder", {})), { kind: "small", disabled: st.busy })))
    // o resultado (aberto, a persona criada, o erro), abrindo em altura
    .child(reveal(id("result"), result ? Math.ceil(linesFor(result.text, width, 6) * 16) : 0,
      div().text_size(11).line_height("16px").text_color(result?.color ?? c.muted).child(result?.text ?? "")))
    .child(div().text_size(11.5).line_height("17px").text_color(c.muted).child(T.hint));

  if (opts.bare) return body.id(id("root"));
  // a caixa violeta do `.gd-add`
  return v_flex().id(id("root")).px(12).py(11).rounded(12).bg(alpha(c.violet, 0.05)).border_1().border_color(alpha(c.violet, 0.25)).child(body);
}
