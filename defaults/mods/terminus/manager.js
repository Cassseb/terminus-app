// Terminus: o gerenciador — a janela com as abas Grupos, Gatilhos, Modelo, Maestro, Máquina,
// Instalação e Ajustes (3.9, item 4). É uma cópia do mod `terminus` com props { surface: "manager",
// tab? }, aberta por `openManager(tab)` (store.js: `openOverlay` de uma janela com a chave
// "terminus-manager"; também `terminus.manager` ou `terminus.manager-<aba>`). O main.js, o roteador,
// entrega a cópia a `managerSurface`. Cada aba desenha a tela do registro (screens.js); enquanto o
// pacote dela não a preenche, a aba diz que está vazia.
//
// A superfície vem como parâmetro (`surface`), para o notch, na fase 5, poder abrir o gerenciador
// descendo da barra em vez da janela.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme, closeOverlay, nextCommand } from "herdr";
import { SCREENS, screenById } from "./screens.js";
import { connect, openManager } from "./store.js";
import { M } from "./texts/manager.js";

// Os botões param a pressão: numa janela, a pressão que o mod não para arrasta a janela.
const stop = (_e, cx) => cx.stop_propagation();

/** A cópia do gerenciador: `{ render(cx), leave() }` para o main.js. */
export function managerSurface(cx, p, surface = "manager") {
  const self = {
    tab: screenById(p?.tab).id,
    overlay: p?.overlay ?? null,
    snap: null,
    width: null,
    // o serviço e a cópia nele, sempre os de agora (o serviço pode se refazer: o código do mod foi salvo)
    link: null,
  };
  const link = connect(cx, surface, {
    onSnapshot: (snap, cx) => {
      self.snap = snap;
      cx.notify();
    },
  });
  if (link) {
    self.link = link;
    // as teclas chegam a toda cópia à vista; o serviço atende cada uma uma vez só (com o painel escondido, por aqui)
    cx.spawn(async (cx) => {
      for (;;) link.member.command(String(await nextCommand()));
    });
  }
  self.render = (cx) => render(self, cx);
  self.leave = () => self.link?.member.leave();
  return self;
}

function render(self, cx) {
  const t = theme();
  const screen = screenById(self.tab);
  const svc = self.link?.svc ?? null;
  const data = { snap: self.snap, mode: svc?.mode ?? null, attention: svc?.attention ?? [], now: Date.now() };
  const actions = {
    request: (op, payload) => (self.link ? self.link.member.request(op, payload) : Promise.reject(new Error(M.empty))),
    openManager: (tab) => openManager(tab),
    close: () => self.overlay && closeOverlay(self.overlay),
  };
  let body = null;
  try {
    body = screen.view(t, data, actions, { compact: false, width: self.width });
  } catch (e) {
    body = div().p(14).text_size(12).text_color(t.ansi1).child(M.failed(String(e?.message ?? e)));
  }
  return v_flex().id("terminus-manager").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
    .on_size_change((size, cx) => {
      if (Math.abs((self.width ?? 0) - size.width) < 1) return;
      self.width = size.width;
      cx.notify();
    })
    .child(titleBar(t, self))
    .child(tabsRow(t, self))
    .child(v_flex().id("terminus-manager-body").flex_1().min_h(0).overflow_y_scrollbar().on_mouse_down("left", stop)
      .child(body ?? empty(t, screen)));
}

// A barra de cima (por onde a janela se arrasta): o título e o fechar.
function titleBar(t, self) {
  return h_flex().h(36).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
    .child(div().font_semibold().child(M.title))
    .child(div().flex_1())
    .when(Boolean(self.overlay), (el) => el.child(
      div().id("terminus-manager-close").px(8).py(2).rounded(5).text_size(12).text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", stop)
        .on_click(() => closeOverlay(self.overlay))
        .child(M.close)));
}

function tabsRow(t, self) {
  return h_flex().h(34).flex_none().px(8).gap(2).items_center().border_b(1).border_color(t.border)
    .children(SCREENS.map((s) => {
      const on = s.id === self.tab;
      return div().id(`terminus-manager-tab-${s.id}`).px(10).py(4).rounded(6).text_size(12.5)
        .text_color(on ? t.foreground : t.muted)
        .when(on, (el) => el.bg(t.selected).font_medium())
        .when(!on, (el) => el.hover((st) => st.bg(t.hover)))
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          self.tab = s.id;
          cx.notify();
        })
        .child(M.tabs[s.id] ?? s.id);
    }));
}

// A aba sem tela ainda: o nome dela e de que pacote ela vem.
function empty(t, screen) {
  return v_flex().flex_1().items_center().justify_center().gap(6).px(24).py(48)
    .child(div().text_size(14).text_color(t.muted).child(M.empty))
    .child(div().text_size(11.5).text_color(t.dim).child(M.emptyHint(screen.pkg)));
}
