// Um agy de mentira nas provas de paridade da S6b: uma cópia do node com o nome agy (agy.exe) roda este script, que
// roda o programa pedido com a mesma entrada e a mesma saída. A linha do agy acha esse processo subindo os pais.
'use strict';

const { spawnSync } = require('node:child_process');

const r = spawnSync(process.argv[2], process.argv.slice(3), { stdio: 'inherit', windowsHide: true });
process.exit(r.status ?? 1);
