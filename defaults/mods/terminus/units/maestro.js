// Terminus · a parte `maestro` (pacote G7): o Maestro — a caixa e as propostas. Com o Terminus (Electron) aberto, o
// daqui fica desligado e só mostra o dele (decisão D7). O miolo, com o contrato, está em units/maestro-core.js (sem
// `herdr`, para os testes); aqui só se liga ao app: o `claude -p` pelo `runWithInput` do R1, achar o Claude Code, o
// aviso e o som do lembrete, abrir uma aba e fechar o terminal de uma sessão.
import { exec, run, terminals, home, notify, playSound } from "herdr";
import * as host from "terminus";
import { createMaestro } from "./maestro-core.js";
import { labelOf } from "./members-core.js";
import { platformOf } from "../paths.js";

const message = (e) => String(e?.message ?? e);

/** Onde o Claude Code costuma estar (o `claudeCandidates` do doutor do Electron, sem o PATH, que o mod não tem). */
export function claudeCandidates({ home: h, windows, appData = null }) {
  const j = (...p) => p.join(windows ? "\\" : "/");
  if (windows) return [j(h, ".local", "bin", "claude.exe"), j(appData || j(h, "AppData", "Roaming"), "npm", "claude.cmd")];
  return [j(h, ".local", "bin", "claude"), j(h, ".claude", "local", "claude"), "/opt/homebrew/bin/claude", "/usr/local/bin/claude", j(h, ".npm-global", "bin", "claude"), j(h, ".bun", "bin", "claude")];
}

/** O Claude Code desta máquina: os lugares de sempre e, sem ele lá, o que o PATH do dono diz. */
async function findClaude() {
  const h = home();
  const windows = platformOf(h) === "win32";
  let appData = null;
  try {
    appData = typeof host.whoami === "function" ? host.whoami()?.env?.APPDATA ?? null : null;
  } catch {
    // sem o R1: o lugar padrão
  }
  for (const c of claudeCandidates({ home: h, windows, appData })) {
    try {
      if (await host.fileInfo(c)) return c;
    } catch {
      // fora da pasta pessoal: o próximo
    }
  }
  try {
    const r = windows ? await exec("where", ["claude"], { timeout: 10_000 }) : await exec("sh", ["-lc", "command -v claude"], { timeout: 10_000 });
    const lines = String(r?.stdout ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return (windows ? lines.find((l) => /\.(exe|cmd)$/i.test(l)) : lines[0]) ?? null;
  } catch {
    return null;
  }
}

export default {
  name: "maestro",
  pkg: "G7",
  /** Liga a parte ao serviço (uma vez por versão do código). */
  start(svc) {
    createMaestro(svc, {
      home: home(),
      runWithInput: (cmd, args, o) => {
        if (typeof host.runWithInput !== "function") throw new Error("este Terminus ainda não tem o runWithInput (R1)");
        return host.runWithInput(cmd, args, o);
      },
      findClaude,
      // o toast do app; o aviso do sistema com a janela escondida fica com o notch (decisão D8)
      notify: (n) => notify(n),
      playSound: (s) => playSound(s),
      kill: async (address) => {
        try {
          run("terminal.kill", { terminal: address });
          return { ok: true };
        } catch (e) {
          return { error: message(e) };
        }
      },
      openTab: async ({ folder, argv = ["claude"], name, space = null, focus = false }) => {
        try {
          run("tab.new", { ...(space ? { space } : {}), folder, argv, name, focus });
          return { ok: true };
        } catch (e) {
          return { error: message(e) };
        }
      },
      spaceOf: (address) => {
        try {
          const t = terminals().find((x) => x.address === address || x.id === address);
          return t ? labelOf(t, "herdr.space") : null;
        } catch {
          return null;
        }
      },
    });
  },
};
