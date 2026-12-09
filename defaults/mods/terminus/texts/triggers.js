// Terminus: os textos do pacote T1 (os gatilhos: a tela, o cartão e os avisos), em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português.
// Esqueleto do F1: o T1 preenche.
const LANGUAGE = "__TERMINUS_LANGUAGE__";

const pt = {};

const en = {};

export const IS_EN = LANGUAGE === "en";
export const T = IS_EN ? en : pt;
