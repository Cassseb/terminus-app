// Terminus: os textos do pacote S1 (a máquina), em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português.
// Esqueleto do F1: o S1 preenche.
const LANGUAGE = "__TERMINUS_LANGUAGE__";

const pt = {};

const en = {};

export const IS_EN = LANGUAGE === "en";
export const T = IS_EN ? en : pt;
