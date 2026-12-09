// Terminus: o `herdr` de mentira dos testes (só o que as partes usam). O teste mexe em `world`.
export const world = {
  spaces: [],
  panes: [],
  terminals: [],
  sharedValues: {},
  /** os comandos que as partes pediram: { name, args } */
  runs: [],
  /** os `hc(...)` que as partes pediram */
  hcs: [],
  hcCode: 0,
  /** o efeito de um comando no mundo: o teste liga (por exemplo, tab.move muda a ordem) */
  onRun: null,
  /** as gravações de shared: [chave, valor] */
  sets: [],
};

export const reset = () => {
  Object.assign(world, { spaces: [], panes: [], terminals: [], sharedValues: {}, runs: [], hcs: [], hcCode: 0, onRun: null, sets: [] });
};

export const spaces = () => world.spaces;
export const panes = () => world.panes;
export const terminals = () => world.terminals;
export const shared = (key) => world.sharedValues[key];
export const setShared = (key, value) => {
  world.sets.push([key, value]);
  world.sharedValues[key] = value;
  return null;
};
export const run = (name, args = {}) => {
  world.runs.push({ name, args });
  world.onRun?.(name, args);
  return null;
};
export const hc = async (args) => {
  world.hcs.push(args);
  return { code: world.hcCode, stdout: '', stderr: '' };
};
