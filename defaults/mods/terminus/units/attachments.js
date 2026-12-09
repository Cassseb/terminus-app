// Terminus · a parte `attachments` (pacote T3): apaga as imagens coladas com mais de 30 dias (o
// `pruneAttachments` do Terminus em Electron, que roda uma vez ao abrir). A pasta é a do app novo
// (`<pasta do app>/terminus/attachments`, lib/attachments.js `attachDir`): em nenhum modo mexe no que é do
// Electron, então vale também no espelho. A tarefa roda só na cópia anfitriã (svc.every).
import { appHome } from "herdr";
import { listFiles } from "terminus";
import * as fs from "fs/promises";
import { attachDir } from "../lib/attachments.js";
import { pruneOld } from "./attachments-core.js";

/** Uma vez ao abrir e depois a cada 6 horas. */
const EVERY_MS = 6 * 3600e3;

export default {
  name: "attachments",
  pkg: "T3",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    svc.every(EVERY_MS, async () => {
      const dir = attachDir(appHome());
      const sep = dir.includes("\\") ? "\\" : "/";
      const r = await pruneOld({
        dir,
        sep,
        list: (d) => listFiles(d).catch(() => null),
        remove: (p) => fs.unlink(p),
      });
      if (r.removed || r.failed) svc.log?.(`anexos: ${r.removed} imagem(ns) antiga(s) apagada(s)${r.failed ? `, ${r.failed} não deu` : ""}`);
    }, "attachments.prune");
  },
};
