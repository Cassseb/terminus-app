// Terminus · a parte `doctor` (pacote S5): o doutor do Terminus e a aba Instalação. No espelho só confere e mostra; no
// dono, arruma, com os lançadores apontando para o terminus-agent. O miolo (as conferências, a política de cada modo e o
// contrato com o terminus-agent) está em units/doctor-core.js, sem `herdr`, para os testes; aqui só se liga ao app:
//
//   ler       `fileInfo` + `readTail` do módulo terminus na pasta pessoal (até 16 MB: o ~/.claude.json passa de 1 MB;
//             um binário maior que isso conta como existente, sem ser lido); fora dela (os programas do PATH),
//             `readTextFile` (até 1 MiB; o que não cabe ou não é texto também conta como existente)
//   gravar    `writeFileIf` (temporário trocado no lugar, só se o arquivo ainda é o que se leu, só na pasta pessoal) — e
//             só com o serviço no dono: a gravação confere o modo de novo na hora (o Electron pode ter aberto no meio)
//   rodar     `runWithInput` (o ambiente da máquina mais `env`: o CODEX_HOME do `codex mcp add`; um .cmd roda direto)
//   ambiente  as variáveis da máquina (o PATH, o CODEX_HOME…), lidas uma vez por conferência pelo próprio sistema
import { home, appHome, readTextFile, updates } from "herdr";
import { readTail, fileInfo, writeFileIf, whoami, processList, runWithInput } from "terminus";
import * as fs from "fs/promises";
import { createDoctor, ORCHESTRA_FILES } from "./doctor-core.js";
import { createPaths, platformOf } from "../paths.js";
import { sha256 } from "../lib/sha256.js";

/** O que se lê inteiro; maior que isso, o arquivo existe mas não é lido (um binário). */
const BIG = 16 << 20;
const message = (e) => String(e?.message ?? e);

/**
 * As linhas `NOME=valor` do `set` (Windows) ou do `env` (Mac, Linux) → { NOME: valor }. No Windows os nomes não ligam
 * para maiúsculas (o `set` diz `Path`, e as funções do Electron leem `env.PATH`, como o `process.env` do Node deixa):
 * cada nome vai também em maiúsculas.
 */
export function parseEnv(text, platform = "linux") {
  const out = {};
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const i = line.indexOf("=");
    if (i > 0) out[line.slice(0, i)] = line.slice(i + 1);
  }
  if (platform === "win32") for (const [k, v] of Object.entries(out)) if (!(k.toUpperCase() in out)) out[k.toUpperCase()] = v;
  return out;
}

/** O io do doutor sobre o app (exportado para os testes). */
export function appIo(svc, platform) {
  const owner = () => svc.mode?.mode === "owner";
  return {
    async look(path) {
      let info;
      try {
        info = await fileInfo(path);
      } catch {
        info = undefined; // fora da pasta pessoal (ou sem acesso): pelo readTextFile
      }
      if (info === null) return { exists: false, text: null };
      if (info) {
        if (info.size > BIG) return { exists: true, text: "" };
        try {
          const text = await readTail(path, BIG);
          return text == null ? { exists: false, text: null } : { exists: true, text };
        } catch {
          return { exists: true, text: null }; // uma pasta
        }
      }
      try {
        const text = await readTextFile(path);
        return text == null ? { exists: false, text: null } : { exists: true, text };
      } catch (e) {
        // uma pasta não é um arquivo; o que passa de 1 MiB ou não é texto (um programa) existe
        return { exists: true, text: /regular file/i.test(message(e)) ? null : "" };
      }
    },
    async list(dir) {
      try {
        return await fs.readdir(dir);
      } catch {
        return null;
      }
    },
    async write(path, text, expected) {
      if (!owner()) return { error: "o doutor só grava com o Terminus no dono" };
      const r = await writeFileIf(path, text, expected == null ? null : { sha256: sha256(expected) });
      return r?.ok ? { ok: true } : r?.stale ? { stale: true } : { error: "falhou" };
    },
    async chmod(path) {
      if (!owner()) return;
      await runWithInput("chmod", ["755", path], { timeout: 10_000 });
    },
    run: (cmd, args, { timeout = 30_000, env } = {}) => runWithInput(cmd, args, { timeout, ...(env ? { env } : {}) }),
    async env() {
      let base = {};
      try {
        base = whoami()?.env ?? {};
      } catch {}
      try {
        const r = platform === "win32" ? await runWithInput("cmd.exe", ["/d", "/c", "set"], { timeout: 10_000 }) : await runWithInput("/usr/bin/env", [], { timeout: 10_000 });
        // as de pasta do whoami valem sobre as do `set`: ele sai na página de código do console (um acento no nome da
        // pessoa estragaria a pasta), e o whoami vem do sistema já em UTF-8
        return { ...parseEnv(r?.stdout, platform), ...base };
      } catch {
        return base;
      }
    },
    processes: () => processList(),
  };
}

export default {
  name: "doctor",
  pkg: "S5",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    const platform = platformOf(home());
    const skills = () => `${appHome()}/mods/terminus/skills`;
    createDoctor(svc, {
      io: appIo(svc, platform),
      platform: () => platform,
      home: () => home(),
      // as pastas e o endereço do correio do Terminus em Electron (as variáveis de pasta de verdade, do whoami)
      electronDirs: (env) => createPaths({ home: home(), env }).electron,
      electronRelay: () => {
        try {
          return whoami()?.relay ?? null;
        } catch {
          return createPaths({ home: home() }).electronAddress();
        }
      },
      // as skills que vêm com o mod (skills/, cópias byte a byte das do Electron)
      bundle: async () => {
        const read = (rel) => readTextFile(`${skills()}/${rel}`).catch(() => null);
        const orchestra = [];
        for (const rel of ORCHESTRA_FILES) {
          const text = await read(`orquestracao/${rel}`);
          if (text != null) orchestra.push([rel, text]);
        }
        return { skill: await read("SKILL.md"), rules: await read("TERMINUS.md"), orchestra };
      },
      version: () => {
        try {
          return String(updates()?.app?.version ?? "") || null;
        } catch {
          return null;
        }
      },
      log: (line) => svc.log(line),
    });
  },
};
