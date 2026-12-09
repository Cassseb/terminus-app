// Terminus · a parte `personas` (pacote G5): as personas do Electron e as do dono em `<dados>/personas/*.md`.
// O miolo está em units/personas-core.js (sem `herdr`, para os testes); aqui só se liga ao app: abrir a pasta ou
// o arquivo no programa do sistema, e criar a pasta, pelo `exec`.
import { exec, home } from "herdr";
import { platformOf } from "../paths.js";
import { createPersonas } from "./personas-core.js";

const message = (e) => String(e?.message ?? e);

/** Abre a pasta (ou o arquivo, no programa dele) como o `shell.openPath` do Electron. */
async function openPath(platform, path) {
  try {
    // o Explorer devolve 1 mesmo quando abre: só a falha ao rodar conta
    if (platform === "win32") await exec("explorer.exe", [path]);
    else {
      const r = await exec(platform === "darwin" ? "open" : "xdg-open", [path]);
      if (r.code !== 0) return { error: String(r.stderr || r.stdout || `saída ${r.code}`).trim().split("\n")[0] };
    }
    return { ok: true };
  } catch (e) {
    return { error: message(e) };
  }
}

async function makeDir(platform, dir) {
  if (platform === "win32") return exec("cmd.exe", ["/d", "/c", "mkdir", dir]);
  return exec("mkdir", ["-p", dir]);
}

export default {
  name: "personas",
  pkg: "G5",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    const platform = platformOf(home());
    createPersonas(svc, {
      open: (path) => openPath(platform, path),
      mkdir: (dir) => makeDir(platform, dir),
    });
  },
};
