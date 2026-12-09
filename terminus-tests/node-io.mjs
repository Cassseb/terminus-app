// Terminus: o mesmo `io` do engine.js, com o disco do Node (para os testes).
import fs from 'node:fs';
import path from 'node:path';

export function nodeIo(paths, { alive = (pid) => isAlive(pid), fetchJson = async () => null } = {}) {
  const tail = (file, bytes) => {
    try {
      const fd = fs.openSync(file, 'r');
      try {
        const size = fs.fstatSync(fd).size;
        const start = Math.max(0, size - bytes);
        const buf = Buffer.alloc(size - start);
        fs.readSync(fd, buf, 0, buf.length, start);
        let text = buf.toString('utf8');
        if (start > 0) text = text.slice(text.indexOf('\n') + 1);
        return text;
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return null;
    }
  };
  const info = (file) => {
    try {
      const st = fs.statSync(file);
      return { size: st.size, mtime: Math.floor(st.mtimeMs) };
    } catch {
      return null;
    }
  };
  return {
    windows: false,
    join: (...p) => path.join(...p),
    paths,
    readText: async (f) => tail(f, 16 << 20),
    readTail: async (f, b) => tail(f, b),
    fileInfo: async (f) => info(f),
    listFiles: async (dir) => {
      try {
        return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => ({ name: e.name, ...info(path.join(dir, e.name)) }));
      } catch {
        return null;
      }
    },
    listDir: async (dir) => {
      try {
        return fs.readdirSync(dir);
      } catch {
        return null;
      }
    },
    processes: async (pids) => Object.fromEntries(pids.map((p) => [String(p), { alive: alive(p), start: null }])),
    fetchJson,
  };
}

export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}
