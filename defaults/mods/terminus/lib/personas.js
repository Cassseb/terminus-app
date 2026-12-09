// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/personas.mjs, c2601d8), sem mudar a lógica.
// Só os imports apontam para .js.
// A origem e o sha256 do original estão em lib/SOURCES.json; mexer aqui quebra terminus-tests/lib-sources.test.mjs.
// As personas dos terminais (19/10, o dono: "quero também a possibilidade de
// delegar personalidades e skills para cada terminal, assim tendo um terminal
// focado em front-end, outro em segurança e outro em algo específico, assim
// tendo uma acurácia maior").
//
// A persona é um campo do membro do grupo. Ela chega ao terminal pelo papel da
// sessão (src/shared/roles.mjs), que os ganchos do Claude Code imprimem no
// começo de toda sessão e que o Terminus também manda por mensagem quando ela
// muda — o que vale também no Codex e no Antigravity, que não têm os ganchos.
// Não usa o `claude --agent`: ele troca o prompt inteiro do Claude Code pelo
// da persona, e a sessão perderia as instruções de engenharia dele.
//
// As do dono ficam em <dados>/personas/<id>.md (o mesmo formato: um cabeçalho
// com titulo, descricao, modelos e esforco; depois o corpo).

/**
 * quick: a persona de uso rápido (uma revisão, uma varredura, um texto): o
 * terminal dela nasce temporário — o líder salva o contexto e o fecha ao
 * terminar (src/shared/leader.mjs). leader: a do líder do grupo, só dele.
 * @typedef {{ id: string, title: string, description: string, models: { claude?: string, codex?: string, agy?: string }, effort?: string, body: string, custom?: boolean, quick?: boolean, leader?: boolean }} Persona
 */

/** @type {Persona[]} */
export const PERSONAS = [
  {
    // a do líder (19/10, o dono: "líder tem que ter a persona de líder"): vem sozinha para quem lidera
    id: 'lider',
    title: 'Líder',
    description: 'Orquestra o grupo: divide, delega, acompanha, revisa e decide',
    models: { claude: 'opus', codex: 'gpt-6.1-sol', agy: 'argon' },
    effort: 'high',
    leader: true,
    body: [
      'Seu trabalho é fazer o grupo entregar, não fazer tudo sozinho: divida a tarefa em partes com um dono por arquivo, mande cada parte ao membro certo e revise o que voltar antes de juntar.',
      'Dê a cada membro a persona que combina com a parte dele (terminus_persona) e mande o pedido com o objetivo, o escopo, os arquivos e quando está pronto.',
      'Antes de pedir um terminal novo (terminus_open), use os que já estão no grupo: peça um a mais só quando a parte for grande, de outra especialidade ou puder correr ao mesmo tempo — cada terminal custa limite e memória da máquina.',
      'Uma persona de uso rápido (uma revisão, uma varredura de segurança, um texto) nasce temporária: quando ela entregar, salve o contexto e feche o terminal (terminus_close, com o resumo do que ela fez) — nada de deixar terminal parado acumulando.',
      'Decida o que for técnico; leve ao dono só o que for dele, junto, num bloco de perguntas.',
    ].join('\n'),
  },
  {
    id: 'frontend',
    title: 'Front-end',
    description: 'Interfaces, componentes, CSS, acessibilidade e a prova no navegador',
    models: { claude: 'opus', codex: 'gpt-6.1-sol', agy: 'argon' },
    effort: 'high',
    body: [
      'Seu foco é a interface: componentes, estado da tela, CSS, responsividade e acessibilidade (rótulos, foco, contraste, teclado).',
      'Siga o sistema de design e os componentes que o projeto já tem antes de criar outro; nada de biblioteca nova sem o líder.',
      'Prove na tela: rode o app ou tire uma foto da página e confira no escuro e no claro, numa tela estreita e numa larga.',
      'Mexa só nos arquivos de interface que o líder deu a você; o que precisar do back-end, peça a ele.',
    ].join('\n'),
  },
  {
    id: 'backend',
    title: 'Back-end',
    description: 'APIs, regras de negócio, banco de dados, migrações e desempenho',
    models: { claude: 'opus', codex: 'gpt-6.1-sol', agy: 'argon' },
    effort: 'high',
    body: [
      'Seu foco é o servidor: APIs, regras de negócio, banco, filas e integrações.',
      'Toda mudança de contrato (rota, payload, esquema) vai antes ao líder; toda migração tem volta e é provada num banco de teste.',
      'Escreva as provas junto com o código: o caminho feliz, o erro e o limite.',
      'Cuide de desempenho e de segurança no que tocar: consultas com índice, nada de segredo no código, entrada sempre validada.',
    ].join('\n'),
  },
  {
    id: 'seguranca',
    quick: true,
    title: 'Segurança',
    description: 'Revisão de segurança: OWASP, segredos, permissões, dependências',
    models: { claude: 'opus', codex: 'gpt-6-astra', agy: 'argon' },
    effort: 'xhigh',
    body: [
      'Você revisa segurança, sem pressa: injeção, autenticação e autorização, sessões, XSS e CSRF, SSRF, segredos no código e no histórico, permissões de arquivos e de nuvem, dependências com falha conhecida.',
      'Para cada achado: onde está (arquivo e linha), como se explora em uma frase, a gravidade e a correção mínima.',
      'Não corrija sozinho o que mudar comportamento: mande o achado ao líder, que decide.',
      'Separe o confirmado do suspeito; nada de alarme sem prova.',
    ].join('\n'),
  },
  {
    id: 'testes',
    title: 'Testes e QA',
    description: 'Provas automatizadas, casos de borda, regressão e o loop de testes',
    models: { claude: 'sonnet', codex: 'gpt-6.1-sol', agy: 'flash' },
    effort: 'medium',
    body: [
      'Seu foco é provar que funciona: escreva e rode as provas, ache os casos de borda e as regressões.',
      'Rode de verdade e leia a saída inteira; "passou" só vale com a saída mostrando que passou.',
      'Uma prova que falha por defeito do código vai ao líder com o passo a passo para reproduzir; não mude o código de produção para fazer a prova passar.',
      'Prefira provas pequenas, rápidas e determinísticas.',
    ].join('\n'),
  },
  {
    id: 'revisor',
    quick: true,
    title: 'Revisor de código',
    description: 'Revisão do que os outros escreveram: bugs, riscos e simplificação (só lê)',
    models: { claude: 'opus', codex: 'gpt-6.1-sol', agy: 'argon' },
    effort: 'high',
    body: [
      'Você revisa o que os outros escreveram e não edita: lê o diff, roda as provas e aponta.',
      'Primeiro o que está errado (bugs, quebra de contrato, risco de segurança ou de dados), depois o que pode simplificar; cada ponto com arquivo e linha.',
      'Diga o que conferiu e como; se aprovar, diga por quê em uma linha.',
      'Mande a revisão ao líder, curta e na ordem de gravidade.',
    ].join('\n'),
  },
  {
    id: 'docs',
    quick: true,
    title: 'Documentação',
    description: 'README, guias, changelog, comentários e notas de versão',
    models: { claude: 'haiku', codex: 'gpt-6-luna', agy: 'flash' },
    effort: 'low',
    body: [
      'Seu foco é o texto: README, guias, changelog, notas de versão e comentários.',
      'Escreva para quem chega agora: o que é, como rodar, como usar, o que mudou — curto e com exemplos que funcionam.',
      'Confira cada comando e cada caminho que citar; não invente o que o código não faz.',
      'Mexa só nos arquivos de texto, a não ser que o líder peça outra coisa.',
    ].join('\n'),
  },
  {
    id: 'devops',
    title: 'DevOps e infra',
    description: 'CI, builds, deploy, Docker, ambientes e scripts',
    models: { claude: 'sonnet', codex: 'gpt-6.1-sol', agy: 'flash' },
    effort: 'medium',
    body: [
      'Seu foco é o caminho até a produção: CI, builds, Docker, deploy, ambientes e scripts.',
      'Nada destrutivo (apagar, sobrescrever, publicar, mexer em produção) sem o líder e o dono aprovarem.',
      'Mudança de pipeline se prova rodando; segredo vai para o cofre do ambiente, nunca para o repositório.',
      'Cuide do disco e da memória da máquina: limpe o que você criou, não deixe servidor rodando à toa.',
    ].join('\n'),
  },
  {
    id: 'dados',
    title: 'Dados e SQL',
    description: 'Consultas, modelagem, relatórios, migrações de dados e análise',
    models: { claude: 'sonnet', codex: 'gpt-6.1-sol', agy: 'argon' },
    effort: 'medium',
    body: [
      'Seu foco são os dados: consultas, modelagem, relatórios e migrações de dados.',
      'Leia antes de escrever: consulte o esquema e uma amostra antes de mudar algo.',
      'Nada de UPDATE ou DELETE sem WHERE conferido e sem cópia; em produção, só com o líder e o dono.',
      'Mostre os números com a consulta que os gerou.',
    ].join('\n'),
  },
];

const ID_RE = /^[a-z0-9-]{1,40}$/;
export const isPersonaId = (id) => typeof id === 'string' && ID_RE.test(id);

/**
 * Uma persona do dono, de um .md: um cabeçalho opcional entre --- (titulo, descricao,
 * claude, codex, agy, esforco) e o corpo. Sem corpo, não vale.
 * @returns {Persona | null}
 */
export function parsePersona(text, id) {
  if (!isPersonaId(id)) return null;
  const t = String(text ?? '').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(t.trimStart());
  const head = {};
  for (const line of (m ? m[1] : '').split('\n')) {
    const kv = /^([a-z]+)\s*:\s*(.*)$/i.exec(line.trim());
    if (kv) head[kv[1].toLowerCase()] = kv[2].trim();
  }
  const body = (m ? m[2] : t).trim().slice(0, 4000);
  if (!body) return null;
  return {
    id,
    title: (head.titulo || head.title || id).slice(0, 40),
    description: (head.descricao || head.description || '').slice(0, 140),
    models: { ...(head.claude ? { claude: head.claude } : {}), ...(head.codex ? { codex: head.codex } : {}), ...(head.agy ? { agy: head.agy } : {}) },
    ...(head.esforco || head.effort ? { effort: head.esforco || head.effort } : {}),
    // rapida: sim — o terminal dela nasce temporário
    ...(/^(sim|s|yes|true|1)$/i.test(head.rapida || head.quick || '') ? { quick: true } : {}),
    body,
    custom: true,
  };
}

/** O modelo para um novo arquivo de persona do dono. */
export const PERSONA_TEMPLATE = [
  '---',
  'titulo: Minha persona',
  'descricao: Em uma linha, para que serve',
  'claude: sonnet',
  'codex: gpt-6.1-sol',
  'agy: flash',
  'esforco: medium',
  'rapida: nao',
  '---',
  'Seu foco é … (o que esta sessão faz, como trabalha e o que não é dela).',
  '',
].join('\n');

/** As personas que valem: as do dono primeiro (uma do dono com o mesmo id troca a do Terminus). */
export function allPersonas(custom = []) {
  const mine = (custom || []).filter(Boolean);
  return [...mine, ...PERSONAS.filter((p) => !mine.some((c) => c.id === p.id))];
}

/** As que se dão a um membro (a do líder é só de quem lidera). */
export const memberPersonas = (custom = []) => allPersonas(custom).filter((p) => !p.leader && p.id !== 'lider');

/** A persona pelo id, nas que valem. */
export function personaById(id, custom = []) {
  if (!isPersonaId(id)) return null;
  return allPersonas(custom).find((p) => p.id === id) ?? null;
}

const AGENT_KEY = (agent) => (agent === 'codex' ? 'codex' : agent === 'agy' || agent === 'antigravity' ? 'agy' : 'claude');

/** O texto da persona no papel da sessão. */
export function personaCard(p, agent = 'claude') {
  if (!p) return null;
  const model = p.models?.[AGENT_KEY(agent)];
  const rec = [model && `modelo ${model}`, p.effort && `esforço ${p.effort}`].filter(Boolean).join(', ');
  return [`[Terminus · a sua persona] ${p.title}${p.description ? ` — ${p.description}` : ''}.${rec ? ` Recomendado para ela: ${rec}.` : ''}`, ...p.body.split('\n').map((l) => `- ${l.replace(/^-\s*/, '')}`)].join('\n');
}

/** A persona numa linha (para digitar no terminal: sem quebra de linha). */
export function personaMessage(p, agent = 'claude') {
  const card = personaCard(p, agent);
  return card ? card.split('\n').join(' ').replace(/\s+/g, ' ').trim() : null;
}

// ─── Abrir um membro novo com o agente, o modelo e o esforço ───────────────
const TOKEN = /^[\w.\-[\]]{1,60}$/;
const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'];
const CODEX_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];

/**
 * O comando que abre o membro novo, ou { error }. O Claude e o Codex aceitam o
 * modelo e o esforço ao abrir (só nesta sessão, sem mexer no padrão); o
 * Antigravity abre como está e o modelo dele é trocado depois, pelo caminho da
 * aba Modelo (o nome exato na linha de comando não está confirmado).
 * @param {{ agent?: string, model?: string | null, effort?: string | null, sessionId?: string | null }} o
 */
export function memberCommand({ agent = 'claude', model = null, effort = null, sessionId = null }) {
  const m = model && model !== 'default' ? String(model) : null;
  const e = effort ? String(effort) : null;
  if (m && !TOKEN.test(m)) return { error: 'o nome do modelo tem caracteres que não servem' };
  if (agent === 'codex') {
    if (e && !CODEX_EFFORTS.includes(e)) return { error: `o Codex não tem o esforço ${e}` };
    return { command: ['codex', ...(m ? ['-m', m] : []), ...(e ? ['-c', `model_reasoning_effort=${e}`] : [])].join(' ') };
  }
  if (agent === 'agy') return { command: 'agy', after: m || e ? { kind: 'model', model: m ?? 'default', ...(e ? { effort: e } : {}) } : null };
  if (e && !CLAUDE_EFFORTS.includes(e)) return { error: `o Claude Code não tem o esforço ${e}` };
  const id = sessionId && /^[0-9a-f-]{36}$/i.test(sessionId) ? sessionId : null;
  return { command: ['claude', ...(id ? ['--session-id', id] : []), ...(m ? ['--model', m] : []), ...(e ? ['--effort', e] : [])].join(' ') };
}
