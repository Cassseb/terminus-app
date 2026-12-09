// Terminus · a parte `look` (pacote S7): a aparência e os ajustes — os temas Preto e Vidro, o tamanho do texto pelo
// zoom do app, os avisos de limite, as respostas prontas, exportar e importar a configuração. O miolo (e o contrato)
// está em units/look-core.js, sem `herdr`, para os testes; aqui só se liga ao app. Onde se grava: look.js.
import { run, shared, setShared, settings, notify, playSound, appHome, readTextFile, writeTextFile, home, updates } from "herdr";
import { fileInfo } from "terminus";
import { createLook } from "./look-core.js";
import { createPaths } from "../paths.js";

export default {
  name: "look",
  pkg: "S7",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    const where = createPaths({ home: home() });
    createLook(svc, {
      shared: (key) => shared(key),
      setShared: (key, value) => setShared(key, value),
      run: (name, args) => run(name, args),
      zoom: () => Number(settings()?.zoom ?? 1),
      themeName: () => {
        const t = settings()?.theme;
        return typeof t === "string" ? t : null;
      },
      notify: (n) => notify(n),
      playSound: (s) => playSound(s),
      now: () => Date.now(),
      log: (line) => svc.log(line),
      fileInfo: (path) => fileInfo(path).catch(() => null),
      readText: (path) => readTextFile(path),
      writeText: (path, text, expected) => writeTextFile(path, text, expected),
      appHome: () => appHome(),
      join: where.join,
      version: () => {
        try {
          return String(updates()?.app?.version ?? "");
        } catch {
          return "";
        }
      },
      notchLayout: () => {
        const v = shared("terminus.notch.layout");
        return typeof v === "string" ? v : null;
      },
    });
  },
};
