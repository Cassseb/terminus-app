// A statusline "de antes" das provas de paridade da S6b (a que a corrente põe atrás do Terminus): diz o que recebeu,
// o que a corrente pôs no ambiente e os argumentos, escreve no stderr e sai com o código pedido em `sair`.
'use strict';

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  let code = 0;
  try {
    code = Number(JSON.parse(raw.replace(/^﻿/, '')).sair) || 0;
  } catch {}
  const env = (k) => process.env[k] ?? '-';
  process.stdout.write(`antes: ${raw.length} ${JSON.stringify(raw.slice(0, 80))} TERMINUS_CHAIN=${env('TERMINUS_CHAIN')} ZNOTCH_CHAIN=${env('ZNOTCH_CHAIN')} ELECTRON=${env('ELECTRON_RUN_AS_NODE')} args=${JSON.stringify(process.argv.slice(2))} ação ✓\n`);
  process.stderr.write('o stderr de antes\n');
  process.exit(code);
});
