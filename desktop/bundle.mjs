import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { join } from 'node:path';

const output = process.argv[2];
const root = new URL('../', import.meta.url);
const load = name => readFile(new URL(name, root), 'utf8');
const [page, timing, studio] = await Promise.all(['index.html', 'timing.js', 'app.js'].map(load));
// WebKit does not load ES modules from file URLs. Package the two modules as
// one private script so the desktop app can start offline.
const bundled = timing.replace(/^export /gm, '') + '\n' +
  studio.replace(/^import .* from '\.\/timing\.js';\n/, '');
await Promise.all([
  copyFile(new URL('styles.css', root), join(output, 'styles.css')),
  writeFile(join(output, 'index.html'), page.replace('type="module" src="app.js"', 'defer src="studio.js"')),
  writeFile(join(output, 'studio.js'), '(() => {\n"use strict";\n' + bundled + '\n})();\n'),
]);
