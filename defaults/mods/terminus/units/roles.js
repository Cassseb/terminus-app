// Terminus · a parte `roles` (pacote G5): os papéis em `<dados>/papeis/` (só no dono). O miolo está em
// units/roles-core.js (sem `herdr`, para os testes); aqui só se liga ao app o apagar do papel de quem saiu, pelo
// `exec` (o mod não apaga arquivo fora da casa do app).
import { exec, home } from "herdr";
import { platformOf } from "../paths.js";
import { createRoles } from "./roles-core.js";

/** Apaga o arquivo; lança se não conseguiu (o miolo deixa então o papel vazio no lugar). */
async function removeFile(platform, path) {
  const r = platform === "win32" ? await exec("cmd.exe", ["/d", "/c", "del", "/f", "/q", path]) : await exec("rm", ["-f", path]);
  if (r.code !== 0) throw new Error(String(r.stderr || r.stdout || `saída ${r.code}`).trim().split("\n")[0]);
}

export default {
  name: "roles",
  pkg: "G5",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    const platform = platformOf(home());
    createRoles(svc, { remove: (path) => removeFile(platform, path) });
  },
};
