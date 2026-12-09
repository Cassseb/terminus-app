// O painel do Terminus: os limites de uso em cima e as sessões do Claude Code embaixo.
// O motor de dados (store.js) entrega o "retrato"; esta tela só o desenha.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, window, props, notify, playSound, nextCommand } from "herdr";
// Para ver sem o motor (retrato de amostra): trocar "./store.js" por "./dev-store.js" na linha abaixo.
import { start } from "./store.js";
import { T } from "./texts.js";
import { answerByNumber } from "./shortcut.js";
import { limitsView, incidentBanner } from "./view/limits.js";
import { sessionsView, totalsLine } from "./view/sessions.js";
// O notch: esta mesma tela numa janela por cima de todos os programas (props().notch, src/terminus_notch.rs).
import { notchView, notchButton } from "./view/notch.js";
import { notchAction } from "terminus";

// Quanto tempo o aviso do rascunho fica à vista.
const NOTICE_MS = 30_000;

export default class Terminus extends View {
  init(_props, cx) {
    this.snap = null;
    this.notice = null;
    const engine = start(
      cx,
      // os avisos de "terminou" e "espera você" chegam a uma cópia só (store.js: o motor é um para todas)
      (snap, cx, notices) => {
        announce(notices);
        this.snap = snap;
        cx.notify();
      },
      (notice, cx) => {
        this.notice = { ...notice, at: Date.now() };
        cx.notify();
      },
    );
    // O cartão responde por aqui; o cx do init dura (é o que espera entre as teclas).
    this.actions = { answer: (id, answer) => engine.answer(id, answer, cx) };
    // "terminus.answer-N" (um atalho do keys.json, ou `terminus do`): a opção N da 1ª pergunta aberta.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        // "terminus.notch" mostra e oculta o notch; notch-on, notch-off, notch-layout-side...
        if (/^notch(-|$)/.test(String(c))) {
          notchAction(String(c));
          continue;
        }
        const m = /^answer-([1-9])$/.exec(String(c));
        if (!m) continue;
        const pick = answerByNumber(this.snap, Number(m[1]));
        const r = pick ? await this.actions.answer(pick.sessionId, pick.answer) : { error: T.notice.nothingToAnswer };
        if (!r?.ok) {
          this.notice = { kind: "answer", sessionId: pick?.sessionId ?? null, error: r?.error ?? T.card.failed, at: Date.now() };
          cx.notify();
        }
      }
    });
    // Os tempos ("há 5 min", "reinicia em 2h") andam sozinhos: repinta de vez em quando.
    cx.timer.every(15000, (cx) => {
      if (this.notice && Date.now() - this.notice.at > NOTICE_MS) this.notice = null;
      if (this.snap && (props()?.notch === true || window()?.visible !== false)) cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    if (props()?.notch === true) return notchView(t, this.snap, Date.now(), this.actions, this.notice ? noticeText(this.notice, this.snap) : null);
    const bare = props()?.bare === true;
    const snap = this.snap;
    const now = Date.now();
    const notchToggle = notchButton(t);
    const totals = snap ? totalsLine(snap) : null;
    const banner = snap ? incidentBanner(t, snap) : null;
    const notice = this.notice ? noticeText(this.notice, snap) : null;
    return v_flex().id("terminus").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, (el) => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, (el) => el.text_size(12.5))
        .when(!bare, (el) => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child(T.title))
        .when(Boolean(snap?.account), (el) => el.child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(snap.account)))
        .child(div().flex_1())
        .when(Boolean(notchToggle), (el) => el.child(notchToggle)))
      .child(snap
        ? v_flex().id("terminus-scroll").flex_1().min_h(0).overflow_y_scrollbar().py(6).gap(4)
          .when(Boolean(banner), (el) => el.child(div().px(8).pb(4).child(banner)))
          .when(Boolean(notice), (el) => el.child(div().mx(8).mb(4).px(10).py(6).rounded(6).border_1().border_color(t.blocked).text_size(12).child(notice)))
          .child(limitsView(t, snap, now))
          .child(sessionsView(t, snap, now, this.actions))
        : div().flex_1().p(14).text_size(12).text_color(t.dim).child(T.loading))
      .when(Boolean(totals), (el) => el.child(h_flex().flex_none().h(30).px(14).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5).text_color(t.muted)
        .child(div().flex_1().min_w(0).truncate().child(totals.text))
        .when(totals.add > 0 || totals.del > 0, (e) => e.child(div().text_color(t.ansi2).child(`+${totals.add}`)).child(div().text_color(t.ansi1).child(`−${totals.del}`)))));
  }
}

// O aviso do rascunho que o Terminus guardou para responder e não conseguiu devolver igual.
function noticeText(n, snap) {
  const name = snap?.sessions?.find((s) => s.id === n.sessionId)?.name ?? "";
  if (n.kind === "answer") return T.notice.answerFailed(name, n.error);
  if (n.kind !== "draft") return null;
  return n.stashed ? T.notice.draftStashed(name) : T.notice.draftLost(name);
}

// "Terminou" e "espera você" das sessões fora do Terminus (notices.js), pelo aviso e o som do app.
function announce(list) {
  for (const n of list) {
    try {
      notify(n.kind === "asks"
        ? { title: T.notice.asks(n.name), body: n.text ?? undefined, level: "warning" }
        : { title: T.notice.done(n.name), level: "success" });
      playSound(n.kind === "asks" ? "blocked" : "done");
    } catch (e) {
      console.log(`terminus: aviso: ${e?.message ?? e}`);
    }
  }
}
