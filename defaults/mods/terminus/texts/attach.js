// Terminus: os textos do pacote T3 (os anexos), em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português.
// As frases em português são as do Attach.tsx do Terminus em Electron (0.2.56).
const LANGUAGE = "__TERMINUS_LANGUAGE__";

const pt = {
  label: "Anexar",
  tip: "Anexar arquivo ou imagem. Também dá para arrastar o arquivo para a caixa ou colar uma imagem com Ctrl+V.",
  pickPrompt: "Anexar",
  paste: "Colar imagem",
  pasteTip: "Colar a imagem da área de transferência (Ctrl+V na caixa também cola)",
  pasteOff: "Colar imagem precisa do módulo novo do app (pasteImage), que ainda não chegou a esta versão: anexe com o clipe ou arrastando o arquivo.",
  pasteNone: "Não há imagem na área de transferência",
  remove: "Tirar o anexo",
  openPreview: "Ver a imagem grande",
  closePreview: "Fechar a prévia",
  pasteFailed: "não consegui anexar a imagem",
  noPath: "não consegui o caminho do arquivo",
  pickFailed: "não consegui abrir o seletor de arquivos",
};

const en = {
  label: "Attach",
  tip: "Attach a file or image. You can also drag the file into the box or paste an image with Ctrl+V.",
  pickPrompt: "Attach",
  paste: "Paste image",
  pasteTip: "Paste the image from the clipboard (Ctrl+V in the box also pastes)",
  pasteOff: "Pasting an image needs the app's new module (pasteImage), which this version doesn't have yet: attach with the clip or by dragging the file.",
  pasteNone: "There is no image on the clipboard",
  remove: "Remove the attachment",
  openPreview: "See the large image",
  closePreview: "Close the preview",
  pasteFailed: "couldn't attach the image",
  noPath: "couldn't get the file's path",
  pickFailed: "couldn't open the file picker",
};

export const IS_EN = LANGUAGE === "en";
export const byLanguage = { pt, en };
export const T = IS_EN ? en : pt;
