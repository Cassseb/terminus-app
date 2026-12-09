// Terminus: um carregador de módulos para os testes de partes que importam `herdr` (units/decor.js…): o
// especificador `herdr` aponta para fixtures/herdr-stub.mjs, um mundo de mentira que o teste controla.
export async function resolve(specifier, context, next) {
  if (specifier === 'herdr') return { url: new URL('./herdr-stub.mjs', import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}
