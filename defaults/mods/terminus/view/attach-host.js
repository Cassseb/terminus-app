// O que os anexos pedem ao app, num lugar só (pacote T3): o seletor de arquivos, a imagem da área de
// transferência e a miniatura. Fica fora de view/attach-calc.js (que roda no Node) porque importa o `herdr`.
//
// O `pasteImage(dir)` é do módulo `terminus` do R1 (src/terminus_clip.rs). Enquanto o app não o tem, a
// importação em bloco (`import * as`) devolve `undefined` em vez de quebrar o mod (a nomeada quebraria):
// o botão fica apagado e diz por quê. Quando o R1 entrar, não muda nada aqui.
import { appHome, pickFiles } from "herdr";
import * as terminus from "terminus";
import { attachDir, thumbPath } from "../lib/attachments.js";
import { T } from "../texts/attach.js";

let cached = null;

/**
 * @param {{ pasteImage?: (dir: string) => Promise<any> }} [override]  para o teste ou para outra fonte
 *   da imagem (um `svc.host.pasteImage`, se o serviço vier a dar um)
 */
export function createAttachHost(override = {}) {
  const home = appHome();
  const dir = attachDir(home);
  const paste = override.pasteImage ?? (typeof terminus.pasteImage === "function" ? terminus.pasteImage : null);
  return {
    dir,
    pickFiles: () => pickFiles({ prompt: T.pickPrompt, multiple: true }),
    pasteImage: paste ? () => paste(dir) : null,
    pasteOff: paste ? null : T.pasteOff,
    thumb: (path) => thumbPath(path, home),
  };
}

/** O de sempre (um só por versão do código). */
export const attachHost = () => (cached ??= createAttachHost());
