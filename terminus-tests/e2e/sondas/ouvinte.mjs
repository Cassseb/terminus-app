// O ouvinte do canal de teste da sonda X0-1: um servidor de pipe nomeado SÓ da prova (terminus-relay-x0sonda1).
// Anota cada linha que chega (op, args, quem) em prova-x0/log/ouvinte.log e responde como o Terminus responderia.
import net from 'node:net';
import fs from 'node:fs';
const ADDR = process.env.SONDA_RELAY || '\\\\.\\pipe\\terminus-relay-x0sonda1';
const LOG = (process.env.PROVA || (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova-x0') + '/log/ouvinte.log';
net.createServer((c) => {
  let buf = '';
  c.on('data', (d) => {
    buf += d;
    const i = buf.indexOf('\n');
    if (i < 0) return;
    let msg = null;
    try { msg = JSON.parse(buf.slice(0, i)); } catch {}
    fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), recebido: msg }) + '\n');
    c.end(JSON.stringify({ ok: true, text: `OUVINTE-X0-RECEBEU op=${msg?.op}` }) + '\n');
  });
  c.on('error', () => {});
}).listen(ADDR, () => fs.appendFileSync(LOG, JSON.stringify({ t: Date.now(), ouvindo: ADDR }) + '\n'));
