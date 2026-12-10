// Terminus · a parte `takeover` (pacote S9): aposentar o Terminus em Electron — adotar as pastas e o endereço dele, regravar
// os lançadores pelo doutor, descer para o espelho se ele voltar — e a volta. O miolo (e o contrato) está em
// units/takeover-core.js, sem `herdr` nem `terminus`, para os testes; aqui só se liga ao app:
//
//   processos   `processList` do módulo terminus (o Electron pela lista do sistema, a cada 2 s com a autoridade)
//   marcas      `fileInfo` (na pasta pessoal) e, fora dela, o `readdir` (as marcas do Electron ao lado de um Terminus.exe)
//   ler         `readTail`/`fileInfo` na pasta pessoal; fora dela (uma casa do app em outro lugar), `readTextFile`
//   gravar      `writeFileIf` (só se o arquivo ainda é o que se leu, por um temporário trocado no lugar, só na pasta
//               pessoal); o config.json fora dela, pelo `writeTextFile` (também condicionado)
//   sistema     no Windows, `reg query` do Run do usuário (só lê: o Electron abre com o Windows?); no Linux, o
//               ~/.config/autostart/terminus.desktop dele; no Mac, não se sabe sem pedir permissão: a tela pede para
//               conferir à mão
//   avisos      `notify` do app (o Electron abriu de novo; este voltou a ser o dono; a troca e a volta terminaram)
import { home, appHome, readTextFile, writeTextFile, notify } from "herdr";
import { processList, fileInfo, readTail, writeFileIf, whoami, runWithInput } from "terminus";
import * as fs from "fs/promises";
import { createTakeover, parseRunKey, electronAutostart, linuxAutostartOn } from "./takeover-core.js";
import { createPaths, platformOf } from "../paths.js";
import { path } from "../lib/doctor-host.js";
import { sha256 } from "../lib/sha256.js";

/** Os arquivos daqui são pequenos (o config.json, o volta.json, os lançadores, o run.log só pela hora). */
const SMALL = 1 << 20;
const message = (e) => String(e?.message ?? e);
const outside = (e) => /outside the home folder/i.test(message(e));

function identity() {
  try {
    return whoami() ?? {};
  } catch {
    return {};
  }
}

export default {
  name: "takeover",
  pkg: "S9",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    const platform = platformOf(home());
    const P = platform === "win32" ? path.win32 : path.posix;
    const me = identity();
    const where = createPaths({ home: home(), env: me.env ?? {}, user: me.user ?? null, uid: me.uid ?? null, tmpdir: me.tmpdir ?? null });
    const configFile = () => where.configFile(appHome());
    const backupFile = () => P.join(P.dirname(configFile()), "volta.json");

    async function readFile(p) {
      try {
        return await readTail(p, SMALL);
      } catch (e) {
        if (!outside(e)) return null;
      }
      try {
        return await readTextFile(p);
      } catch {
        return null;
      }
    }

    async function probe(p) {
      try {
        return Boolean(await fileInfo(p));
      } catch {
        try {
          return (await fs.readdir(P.dirname(p))).includes(P.basename(p));
        } catch {
          return false;
        }
      }
    }

    async function writeFile(p, text, expected) {
      try {
        const r = await writeFileIf(p, text, expected == null ? null : { sha256: sha256(expected) });
        return r?.ok ? { ok: true } : r?.stale ? { stale: true } : { error: "falhou" };
      } catch (e) {
        if (!outside(e)) return { error: message(e) };
      }
      // a casa do app fora da pasta pessoal (HERDR_APP_HOME): o writeTextFile, também condicionado
      try {
        await writeTextFile(p, text, expected ?? null);
        return { ok: true };
      } catch (e) {
        return /stale|changed|match/i.test(message(e)) ? { stale: true } : { error: message(e) };
      }
    }

    async function autostart() {
      if (platform === "win32") {
        const r = await runWithInput("reg.exe", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"], { timeout: 10_000 });
        if (r?.code !== 0 && !r?.stdout) return { on: false, entries: [] };
        const entries = await electronAutostart(parseRunKey(r.stdout), { platform, probe });
        return { on: entries.length > 0, entries };
      }
      if (platform === "linux") {
        const base = me.env?.XDG_CONFIG_HOME || P.join(home(), ".config");
        return { on: linuxAutostartOn(await readFile(P.join(base, "autostart", "terminus.desktop"))) };
      }
      return null;
    }

    createTakeover(svc, {
      platform: () => platform,
      electronDirs: () => where.electron,
      // o endereço que a parte do correio abre na aposentadoria (o `whoami().relay` do R1: a conta do relay-host dele)
      channel: () => {
        const c = where.channel({ channel: "electron" });
        return me.relay && !c.error ? { ...c, address: me.relay } : c;
      },
      configFile,
      backupFile,
      processes: () => processList(),
      probe,
      autostart,
      readFile,
      fileInfo: async (p) => {
        try {
          return await fileInfo(p);
        } catch {
          return null;
        }
      },
      listDir: async (d) => {
        try {
          return await fs.readdir(d);
        } catch {
          return null;
        }
      },
      writeFile,
      notify: (n) => notify(n),
      log: (line) => svc.log(line),
    });
  },
};
