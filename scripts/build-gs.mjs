import { readFileSync as r, writeFileSync } from 'node:fs';
const at = (f) => new URL('../' + f, import.meta.url);
writeFileSync(at('apps-script/Code.gs'), '// Built by `npm run build` from docs/core.js and server/server.js. Edit those, not this.\n'
  + r(at('docs/core.js'), 'utf8').replace(/^export /gm, '') + '\n' + r(at('server/server.js'), 'utf8'));
