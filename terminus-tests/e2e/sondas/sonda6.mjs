// Sonda X0-6: `terminus do '<mod>.op {...json...}'` chega inteiro ao nextCommand() do mod?
// Precisa do mod `sonda` com DUAS cópias à vista (um painel e a janela: rode antes a sonda4).
// Mede: o JSON com aspas/acentos/emoji/barras, tamanhos até o limite da linha de comando do Windows,
// a forma `do sonda.op '{json}'` (o 2º argumento), a ordem de 20 comandos seguidos, e o que uma cópia
// escondida (outra aba à vista) recebe.
import { doCmd, terminus, readLog, clearLog, waitFor, out, sleep, fnv } from './comum.mjs';

const res = [];
async function send(label, payload) {
  const before = readLog().filter((x) => x.ev === 'cmd').length;
  const text = 'op ' + payload;
  const r = await doCmd('sonda.' + text);
  await sleep(700);
  const got = readLog().filter((x) => x.ev === 'cmd').slice(before);
  res.push({
    label, sentLen: text.length, cli: r.json ?? { code: r.code, stderr: r.stderr.slice(0, 160) },
    copies: got.map((g) => ({ copy: g.copy, len: g.len, inteiro: g.len === text.length && g.hash === fnv(text), parsed: g.parsed })),
  });
}

clearLog();
const base = { k: 'noop', texto: 'aspas "duplas" e \'simples\', barra \\ e \\n, ç ã é, emoji 😀, tab\t, quebra\n, unicode ☃', n: [1, 2.5, null, true], ponto: 'a.b.c', dois: 'x:y' };
await send('json com aspas, acentos, emoji, barras, ponto e dois-pontos', JSON.stringify(base));
for (const kb of [4, 16, 30]) await send(`json de ${kb} KB`, JSON.stringify({ k: 'noop', blob: 'x'.repeat(kb * 1024 - 20) }));
await send('json de 33 KB (acima dos 32767 da linha de comando do Windows)', JSON.stringify({ k: 'noop', blob: 'y'.repeat(33 * 1024) }));

// a forma com o JSON como 2º argumento: os argumentos chegam?
{
  const before = readLog().filter((x) => x.ev === 'cmd').length;
  const r = await doCmd('sonda.op', { k: 'noop', via: 'segundo-argumento' });
  await sleep(700);
  const got = readLog().filter((x) => x.ev === 'cmd').slice(before);
  res.push({ label: 'do sonda.op \'{json}\' (JSON no 2º argumento)', cli: r.json, copies: got.map((g) => ({ copy: g.copy, recebido: g.head })) });
}

// 20 seguidos, na ordem
{
  const before = readLog().filter((x) => x.ev === 'cmd').length;
  for (let i = 0; i < 20; i++) await doCmd('sonda.op ' + JSON.stringify({ k: 'noop', i }));
  await sleep(1500);
  const got = readLog().filter((x) => x.ev === 'cmd').slice(before);
  const porCopia = {};
  for (const g of got) (porCopia[g.copy] ??= []).push(Number(/"i":(\d+)/.exec(g.head)?.[1]));
  res.push({ label: '20 comandos seguidos', porCopia: Object.fromEntries(Object.entries(porCopia).map(([k, v]) => [k, { n: v.length, naOrdem: v.every((x, i) => x === i) }])) });
}

// uma cópia escondida não recebe: seleciona a aba do terminal (o painel sai de vista) e manda de novo
{
  const spaces = JSON.parse((await terminus(['ls'])).stdout).spaces ?? [];
  const sp = spaces.find((x) => x.active);
  const termTab = sp?.tabs.find((t) => t.terminals.length > 0);
  const modTab = sp?.tabs.find((t) => t.terminals.length === 0);
  for (const [label, tab] of [['painel escondido (aba do terminal selecionada)', termTab], ['painel à vista de novo', modTab]]) {
    if (!tab) continue;
    await doCmd('tab.select', { id: tab.id });
    await sleep(800);
    const before = readLog().filter((x) => x.ev === 'cmd').length;
    await doCmd('sonda.op ' + JSON.stringify({ k: 'noop', fase: label }));
    await sleep(800);
    const got = readLog().filter((x) => x.ev === 'cmd').slice(before);
    res.push({ label, receberam: got.map((g) => g.copy) });
  }
}
out(res);
