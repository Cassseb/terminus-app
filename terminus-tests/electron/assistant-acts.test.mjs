// Terminus: os testes do Terminus em Electron (Cassseb/terminus, src/shared/assistant-acts.test.mjs, 915b00b), sem mudar,
// rodando contra as cópias em defaults/mods/terminus/lib.
import test from 'node:test';
import assert from 'node:assert/strict';
import { actSummary, answerFor, answerLabel, extrasText, findSession, parseProposals, parseWhen, pendingText } from '../../defaults/mods/terminus/lib/assistant-acts.js';

const NOW = new Date(2026, 9, 2, 14, 0, 0).getTime();
const SESSIONS = [
  { id: 's-site', name: 'site', peer: 'site' },
  { id: 's-api', name: 'Berger revisão', peer: null },
  { id: 's-agy', name: 'ana', agent: 'agy' },
];
const HANDLES = new Map([
  ['s-site', 'site'],
  ['s-api', 'berger-revisao'],
  ['s-agy', 'ana'],
]);

test('o bloco de ações no fim da resposta: o texto sem ele e as propostas conhecidas', () => {
  const text = 'Proponho mandar o recado ao site.\n\n```acoes\n[{"acao":"mensagem","sessao":"@site","texto":"pode publicar"},{"acao":"apagar_tudo"},{"acao":"lembrete","op":"criar","quando":"15h","texto":"ver o deploy"}]\n```';
  const r = parseProposals(text);
  assert.equal(r.text, 'Proponho mandar o recado ao site.');
  assert.deepEqual(r.proposals, [
    { acao: 'mensagem', args: { sessao: '@site', texto: 'pode publicar' } },
    { acao: 'lembrete', args: { op: 'criar', quando: '15h', texto: 'ver o deploy' } },
  ]);
  assert.equal(r.broken, false);
  // sem bloco: o texto como veio
  assert.deepEqual(parseProposals('Nada a fazer.'), { text: 'Nada a fazer.', proposals: [], broken: false });
  // um objeto só também vale; JSON quebrado não vira ação
  assert.equal(parseProposals('ok\n```ações\n{"acao":"cancelar","id":"j_1"}\n```').proposals[0].acao, 'cancelar');
  assert.deepEqual(parseProposals('ok\n```acoes\n[{"acao":"mensagem",]\n```'), { text: 'ok', proposals: [], broken: true });
  // no máximo 10
  const many = `x\n\`\`\`acoes\n${JSON.stringify(Array.from({ length: 15 }, (_, i) => ({ acao: 'cancelar', id: `j_${i}` })))}\n\`\`\``;
  assert.equal(parseProposals(many).proposals.length, 10);
});

test('a sessão pelo @nome, pelo nome do notch ou por um pedaço único; a ambígua não passa', () => {
  assert.equal(findSession('@site', SESSIONS, HANDLES).session.id, 's-site');
  assert.equal(findSession('berger-revisao', SESSIONS, HANDLES).session.id, 's-api');
  assert.equal(findSession('Berger revisão', SESSIONS, HANDLES).session.id, 's-api');
  assert.equal(findSession('berger revisao', SESSIONS, HANDLES).session.id, 's-api');
  assert.equal(findSession('s-agy', SESSIONS, HANDLES).session.id, 's-agy');
  assert.match(findSession('e', SESSIONS, HANDLES).error, /mais de uma sessão/);
  assert.match(findSession('nada', SESSIONS, HANDLES).error, /não achei/);
  assert.match(findSession('', SESSIONS, HANDLES).error, /qual sessão/);
});

test('a resposta de cada tipo de cartão, com as opções contadas a partir de 1', () => {
  // a pergunta do fim do turno: texto
  assert.deepEqual(answerFor({ kind: 'reply', key: 'k1' }, { texto: '1) Sim · 2) a) Agora' }), { answer: { key: 'k1', text: '1) Sim · 2) a) Agora' } });
  assert.match(answerFor({ kind: 'reply', key: 'k1' }, { opcao: 1 }).error, /falta o texto/);
  // várias perguntas de escolha (do transcript)
  const q = { kind: 'question', key: 'k2', questions: [{ question: 'Cor?', multiSelect: false, options: [{ label: 'azul' }, { label: 'verde' }] }, { question: 'Frutas?', multiSelect: true, options: [{ label: 'maçã' }, { label: 'uva' }, { label: 'pera' }] }] };
  assert.deepEqual(answerFor(q, { respostas: [{ opcao: 2 }, { opcoes: [1, 3] }] }), { answer: { key: 'k2', answers: [{ option: 1 }, { options: [0, 2] }] } });
  assert.match(answerFor(q, { opcao: 1 }).error, /são 2 perguntas/);
  assert.match(answerFor(q, { respostas: [{ opcao: 5 }, { opcoes: [1] }] }).error, /pergunta 1: as opções vão de 1 a 2/);
  assert.match(answerFor(q, { respostas: [{ opcoes: [1, 2] }, { opcoes: [1] }] }).error, /uma escolha só/);
  // a pergunta da tela, a permissão e o plano: opcao
  assert.deepEqual(answerFor({ kind: 'question', key: 'k3', options: [{ label: 'a' }, { label: 'b' }], multiSelect: false }, { opcao: 2 }), { answer: { key: 'k3', option: 1 } });
  assert.deepEqual(answerFor({ kind: 'permission', key: 'k4', options: [{ label: 'Yes' }, { label: 'No' }] }, { opcao: 1 }), { answer: { key: 'k4', option: 0 } });
  assert.match(answerFor({ kind: 'permission', key: 'k5', tool: 'Bash', detail: 'x' }, { opcao: 1 }).error, /só se responde no terminal/);
  assert.match(answerFor(null, { opcao: 1 }).error, /não há nada aberto/);
});

test('a hora do lembrete: "15h", "15:30", "em 20 min", "em 2 h" e ISO; a hora que passou é a de amanhã', () => {
  assert.equal(parseWhen('15h', NOW), new Date(2026, 9, 2, 15, 0, 0).getTime());
  assert.equal(parseWhen('às 15:30', NOW), new Date(2026, 9, 2, 15, 30, 0).getTime());
  assert.equal(parseWhen('9h', NOW), new Date(2026, 9, 3, 9, 0, 0).getTime());
  assert.equal(parseWhen('em 20 min', NOW), NOW + 20 * 60e3);
  assert.equal(parseWhen('em 2 h', NOW), NOW + 2 * 3600e3);
  assert.equal(parseWhen(new Date(2026, 9, 2, 18, 0).toISOString(), NOW), new Date(2026, 9, 2, 18, 0).getTime());
  assert.equal(parseWhen('ontem', NOW), null);
  assert.equal(parseWhen('25h', NOW), null);
});

test('o que está aberto e os ids, em texto para o assistente; a frase de cada ação', () => {
  assert.match(pendingText({ kind: 'permission', title: 'Run this command?', tool: 'Bash', detail: 'echo oi', options: [{ label: 'Yes, run command' }, { label: 'No, cancel' }] }), /1\) Yes, run command · 2\) No, cancel/);
  assert.match(pendingText({ kind: 'reply', question: 'Posso publicar?', questions: [{ n: 1, question: 'Posso publicar?', options: [{ n: 1, letter: 'a', label: 'Sim' }], multi: false }] }), /1\. Posso publicar\? \[a\) Sim\]/);
  const ex = extrasText({ groups: [{ id: 'g_1', name: 'Site', leader: 's-site', members: [{ sessionId: 's-site' }, { sessionId: 'x', title: 'velha' }] }], triggers: [{ id: 't_1', enabled: false, auto: true }], jobs: [], reminders: [], handles: HANDLES, describeTrigger: () => 'Quando o contexto chegar a 80%' });
  assert.match(ex, /“Site” \(id g_1\): @site \(líder\), velha \(fechada\)/);
  assert.match(ex, /t_1 \(desligado\): Quando o contexto chegar a 80% — roda sozinho/);
  const name = (r) => findSession(r, SESSIONS, HANDLES).session?.name ?? r;
  assert.equal(actSummary('mensagem', { sessao: '@site', texto: 'pode publicar' }, name), 'Mandar a “site”: “pode publicar”');
  assert.equal(actSummary('sessao', { sessoes: ['@site', 'berger-revisao'], modelo: 'sonnet', esforco: 'high' }, name), 'Trocar para sonnet high em “site”, “Berger revisão”');
  assert.equal(actSummary('grupo', { op: 'comando', id: 'g_1', texto: 'publique' }), 'Mandar o comando geral ao grupo g_1: “publique”');
  assert.equal(actSummary('lembrete', { op: 'criar', quando: '15h', texto: 'ver o deploy' }), 'Lembrar (15h) de ver o deploy');
});

test('a opção pelo texto dela, para o usuário ler antes do "Fazer"', () => {
  const perm = { kind: 'permission', options: [{ label: 'Yes, run command' }, { label: 'No, cancel' }] };
  assert.equal(answerLabel(perm, { opcao: 1 }), '1) Yes, run command');
  assert.equal(answerLabel({ kind: 'reply' }, { texto: '1) Sim · 2) b) Amanhã' }), '“1) Sim · 2) b) Amanhã”');
  const q = { kind: 'question', questions: [{ options: [{ label: 'azul' }, { label: 'verde' }] }, { options: [{ label: 'maçã' }, { label: 'uva' }, { label: 'pera' }] }] };
  assert.equal(answerLabel(q, { respostas: [{ opcao: 2 }, { opcoes: [1, 3] }] }), '1. 2) verde · 2. 1) maçã, 3) pera');
  // a opção que não existe: sem frase (a proposta mostra o número, e o "Fazer" acusa o erro)
  assert.equal(answerLabel(perm, { opcao: 7 }), null);
});

test('o master: encerrar um processo e fechar uma sessão parada também se propõem (06/10)', () => {
  const r = parseProposals('Libero 1,4 GB.\n```acoes\n[{"acao":"encerrar","pid":45736},{"acao":"fechar_sessao","sessao":"@site"},{"acao":"grupo","op":"comando","nome":"ZPAY V3","texto":"pare o next dev"}]\n```');
  assert.deepEqual(r.proposals.map((p) => p.acao), ['encerrar', 'fechar_sessao', 'grupo']);
  assert.equal(actSummary('fechar_sessao', { sessao: '@site' }, (x) => x.replace('@', '')), 'Fechar a sessão “site” (reabre depois, na mesma conversa)');
  assert.equal(actSummary('grupo', { op: 'comando', nome: 'ZPAY V3', texto: 'pare o next dev' }), 'Mandar o comando geral ao grupo “ZPAY V3”: “pare o next dev”');
});
