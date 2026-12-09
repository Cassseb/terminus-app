// Terminus: os textos do gerenciador (a janela com as abas; pacote F1), em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português.
const LANGUAGE = "__TERMINUS_LANGUAGE__";

const pt = {
  title: "Terminus",
  close: "Fechar",
  tabs: {
    groups: "Grupos",
    triggers: "Gatilhos",
    models: "Modelo",
    maestro: "Maestro",
    machine: "Máquina",
    setup: "Instalação",
    settings: "Ajustes",
  },
  empty: "Ainda não há nada aqui.",
  emptyHint: (pkg) => `Esta aba chega com o pacote ${pkg}.`,
  failed: (why) => `Esta aba falhou: ${why}`,
};

const en = {
  title: "Terminus",
  close: "Close",
  tabs: {
    groups: "Groups",
    triggers: "Triggers",
    models: "Model",
    maestro: "Maestro",
    machine: "Machine",
    setup: "Setup",
    settings: "Settings",
  },
  empty: "Nothing here yet.",
  emptyHint: (pkg) => `This tab arrives with package ${pkg}.`,
  failed: (why) => `This tab failed: ${why}`,
};

export const IS_EN = LANGUAGE === "en";
export const M = IS_EN ? en : pt;
