// Terminus: trazido do Terminus em Electron (Cassseb/terminus, src/shared/attach-text.mjs), sem mudar
// as contas, para os números baterem com os dele. Só os imports apontam para .js.
// O texto de uma caixa com anexos: o que vai para o terminal é o texto com os
// caminhos no fim (o Claude abre a imagem pelo caminho); o que a caixa mostra
// é só o texto (28/09: o caminho entrava no meio do que se escrevia).

/** Caminho com espaço vai entre aspas, como o terminal espera. */
export const quotePath = (p) => (/[\s]/.test(p) ? `"${p.replace(/"/g, '')}"` : p);

/** o texto com os caminhos no fim */
export function joinAttachments(text, paths) {
  if (!paths.length) return text;
  const tail = paths.map(quotePath).join(' ');
  // sempre um espaço de separação (e só ele sai ao separar): o espaço que a
  // pessoa digitou no fim fica na caixa, e o cursor não pula
  return text ? `${text} ${tail}` : tail;
}

/** o texto sem os caminhos do fim (o que a caixa mostra) */
export function splitAttachments(value, paths) {
  if (!paths.length) return value;
  const tail = paths.map(quotePath).join(' ');
  if (value === tail) return '';
  if (value.endsWith(` ${tail}`)) return value.slice(0, -(tail.length + 1));
  if (value.endsWith(tail)) return value.slice(0, -tail.length);
  return value;
}
