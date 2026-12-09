// Terminus: os textos do pacote S5 (o doutor e a aba Instalação), em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português.
// Esqueleto do F1: o S5 preenche.
const LANGUAGE = "__TERMINUS_LANGUAGE__";

const pt = {};

const en = {};

export const IS_EN = LANGUAGE === "en";
export const T = IS_EN ? en : pt;
