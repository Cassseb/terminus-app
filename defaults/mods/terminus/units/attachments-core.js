// A parte `attachments` no que é puro (pacote T3): apagar as imagens coladas com mais de 30 dias, o
// `pruneAttachments` do Terminus em Electron. Quem lista e apaga chega por parâmetro (o teste usa um
// mundo de mentira; a parte usa `listFiles` do módulo `terminus` e o `unlink` do `fs/promises`).
import { staleAttachments } from "../lib/attachments.js";

/**
 * @param {{ dir: string, sep?: string, now?: number,
 *           list: (dir: string) => Promise<Array<{ name: string, mtime: number }> | null>,
 *           remove: (path: string) => Promise<void> }} o
 * @returns {Promise<{ removed: number, failed: number }>}
 */
export async function pruneOld({ dir, sep = "/", now = Date.now(), list, remove }) {
  const files = await list(dir);
  let removed = 0;
  let failed = 0;
  for (const name of staleAttachments(files ?? [], now)) {
    try {
      await remove(`${dir}${sep}${name}`);
      removed += 1;
    } catch {
      failed += 1;
    }
  }
  return { removed, failed };
}
