// Sonda X0-5: `tab.new {space, argv, name, focus:false}` cai no espaço pedido? `tm run --keep --label herdr.space=<id>
// --label herdr.tab=<novo>` vira aba? Qual o formato do id?
// Precisa da prova aberta com ao menos dois espaços (A à vista, B em segundo plano). Não usa mod nenhum.
import crypto from 'node:crypto';
import { doCmd, terminus, tm, out, sleep, waitFor } from './comum.mjs';

const world = async () => JSON.parse((await terminus(['ls'])).stdout).spaces;
const where = (sp, pred) => { for (const s of sp) for (const t of s.tabs) if (pred(t)) return { space: s.name, spaceId: s.id, tab: t.id, tabName: t.name, active: t.active, terminals: t.terminals.map((x) => x.terminal) }; return null; };
const res = {};
const PS = ['powershell.exe', '-NoLogo', '-NoExit'];

let sp = await world();
const [a, b] = [sp.find((s) => s.active), sp.find((s) => !s.active)];
if (!a || !b) { console.error('preciso de dois espaços: um à vista (A) e outro em segundo plano (B)'); process.exit(2); }
res.antes = { aVisivel: a.name, b: b.name, abaAtivaDeA: a.tabs.find((t) => t.active)?.id };

// 1. tab.new no espaço B, sem foco
const r1 = await doCmd('tab.new', { space: b.id, argv: PS, name: 'sonda5-a', folder: `${process.env.PROVA ?? (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova-x0'}/trabalho`, focus: false });
await sleep(2500);
sp = await world();
const novo = where(sp, (t) => t.id === r1.json?.tab);
res.tabNew = { resposta: r1.json, ondeCaiu: novo, espacoCorreto: novo?.spaceId === b.id, espacoAtivoDepois: sp.find((s) => s.active)?.name, abaAtivaDeA: sp.find((s) => s.id === a.id).tabs.find((t) => t.active)?.id };
res.formatoDosIds = { space: /^sp[0-9a-f]{32}$/.test(b.id), tab: /^tb[0-9a-f]{32}$/.test(r1.json?.tab ?? ''), terminal: r1.json?.terminal, pane: r1.json?.pane };

// 2. tm run --keep com os rótulos, com um id de aba novo no formato do app (tb + 32 hex)
const novoId = 'tb' + crypto.randomBytes(16).toString('hex');
const t2 = await tm(['run', '--json', '--bg', '--keep', '--no-parent', '--cwd', `${process.env.PROVA ?? (process.env.USERPROFILE || process.env.HOME || '').replace(/\\/g, '/') + '/terminus-herdr/prova-x0'}/trabalho`, '--label', `herdr.space=${b.id}`, '--label', `herdr.tab=${novoId}`, '--', ...PS]);
res.tmRun = { code: t2.code, saida: t2.stdout.trim().slice(0, 200), stderr: t2.stderr.trim().slice(0, 200), idPedido: novoId };
const t0 = Date.now();
const adotou = await waitFor(async () => where(await world(), (t) => t.id === novoId), 12_000, 500);
res.tmRun.virouAba = adotou;
res.tmRun.segundosAteVirarAba = Math.round((Date.now() - t0) / 100) / 10;
res.tmRun.mesmoIdQueOPedido = Boolean(adotou);

// 3. o mesmo com um id curto qualquer, e sem herdr.tab (só o espaço)
const t3 = await tm(['run', '--json', '--bg', '--keep', '--no-parent', '--label', `herdr.space=${b.id}`, '--label', 'herdr.tab=tb-sonda5-curto', '--', ...PS]);
const curto = await waitFor(async () => { const s = await world(); return s.flatMap((x) => x.tabs).find((t) => t.id.includes('sonda5-curto') || false) ? where(s, (t) => t.id.includes('sonda5-curto')) : null; }, 12_000, 500);
res.tmRunIdCurto = { code: t3.code, saida: t3.stdout.trim().slice(0, 160), virouAba: curto };
const t4 = await tm(['run', '--json', '--bg', '--keep', '--no-parent', '--label', `herdr.space=${b.id}`, '--', ...PS]);
await sleep(5000);
sp = await world();
const spB = sp.find((s) => s.id === b.id);
res.tmRunSoEspaco = { code: t4.code, saida: t4.stdout.trim().slice(0, 160), abasDeBDepois: spB.tabs.map((t) => ({ id: t.id, nome: t.name, terminais: t.terminals.map((x) => x.terminal) })) };
res.estadoFinal = sp.map((s) => ({ espaco: s.name, ativo: s.active, abas: s.tabs.map((t) => `${t.id.slice(0, 8)}…/${t.name}/${t.terminals.map((x) => x.terminal).join(',')}`) }));
out(res);
