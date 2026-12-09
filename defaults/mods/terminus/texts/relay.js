// Terminus: os textos do pacote G3 (o correio e a Conversa do grupo), em pt e en. A compilação troca
// "__TERMINUS_LANGUAGE__" por "en" ou "pt-BR"; qualquer valor que não seja "en" vale como português.
//
// Só o que a tela mostra. O que o correio devolve aos agentes (o texto de cada ferramenta, as recusas, a linha
// digitada "[Terminus · mensagem de @…]") é o do Electron, em português, sem tradução: é o protocolo que os
// agentes leem, o mesmo nos dois apps (e no `terminus-agent` da S6a). O log também fica em português, como o
// das outras partes.
const LANGUAGE = "__TERMINUS_LANGUAGE__";

const pt = {
  // a Conversa do grupo (o `Talk` do GroupsScreen.tsx)
  empty: "Ninguém conversou ainda. As sessões falam pelo terminus_send; o que passar aparece aqui.",
  last: "só as últimas",
  more: (n) => `ver as ${n} últimas`,
  cross: "pelo grupo ligado",
  status: { queued: "na fila", delivered: "entregue", failed: "não entregue", expired: "expirou" },
  // uma linha discreta embaixo da conversa, só quando há o que dizer
  readError: (why) => `Não li a conversa: ${why}`,
  channelBusy: "O canal do correio está ocupado por outro programa; tento de novo.",
  channelError: (why) => `O correio não abriu: ${why}`,
  now: "agora",
  ago: { min: (n) => `há ${n} min`, h: (n) => `há ${n} h`, d: (n) => `há ${n} d` },
};

const en = {
  empty: "Nobody has talked yet. Sessions talk through terminus_send; what goes through shows up here.",
  last: "only the latest",
  more: (n) => `see the last ${n}`,
  cross: "through the linked group",
  status: { queued: "queued", delivered: "delivered", failed: "not delivered", expired: "expired" },
  readError: (why) => `Could not read the conversation: ${why}`,
  channelBusy: "Another program holds the mail channel; trying again.",
  channelError: (why) => `The mail did not open: ${why}`,
  now: "now",
  ago: { min: (n) => `${n} min ago`, h: (n) => `${n} h ago`, d: (n) => `${n} d ago` },
};

export const IS_EN = LANGUAGE === "en";
export const T = IS_EN ? en : pt;
/** As duas línguas, para os testes. */
export const byLanguage = { pt, en };
