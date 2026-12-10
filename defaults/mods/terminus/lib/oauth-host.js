// Terminus (S8): o que as funções da consulta de uso trazidas do Electron (lib/oauth.js, cópias literais do
// src/main/oauth.mjs) pedem do Node e do navegador, sobre o que o app dá a um mod. Este arquivo é nosso (não é
// cópia): o lib/oauth.js o importa, e os nomes daqui valem dentro dele no lugar dos do Node.
//
//   AbortSignal   o app não tem: o `fetch` dele não aceita `signal`. O `AbortSignal.timeout(ms)` do fetchUsage
//                 devolve só o prazo ({ timeoutMs }), e quem o cumpre é o fetch que a parte `usage` entrega ao
//                 fetchUsage (units/usage-core.js, `appFetch`): passou do prazo, falha com `name: 'TimeoutError'`,
//                 e o fetchUsage diz "sem resposta", como no Electron.
//   createHash    o `node:crypto` do tokenTag: só o sha256 em hexadecimal, pelo lib/sha256.js (o mesmo texto UTF-8,
//                 o mesmo resultado).
//   readToken     o do Electron lê o arquivo da credencial com `fs.readFileSync`; o mod só lê de forma assíncrona.
//                 A parte `usage` lê a credencial antes (o mesmo caminho do readCredential do Electron) e a entrega
//                 ao fetchUsage pelo `credential`; este só responde quando ninguém entregou: sem credencial.
//
// Nada aqui lê nem grava a credencial.
import { sha256 } from './sha256.js';

/** O prazo de uma consulta, para quem faz o pedido cumprir (o app não tem AbortSignal). */
export const AbortSignal = {
  timeout: (ms) => ({ timeoutMs: ms, aborted: false }),
};

/** O `createHash('sha256').update(texto).digest('hex')` do Node, e só isso. */
export function createHash(algorithm) {
  if (algorithm !== 'sha256') throw new Error(`createHash: só sha256 (pediram ${algorithm})`);
  let text = '';
  const h = {
    update(chunk) {
      text += String(chunk);
      return h;
    },
    digest(encoding) {
      if (encoding !== 'hex') throw new Error(`digest: só hex (pediram ${encoding})`);
      return sha256(text);
    },
  };
  return h;
}

/** Sem leitura síncrona no mod: a credencial chega ao fetchUsage pelo `credential` (ver acima). */
export function readToken() {
  return null;
}
