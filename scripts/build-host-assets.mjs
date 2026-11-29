import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, relative, resolve } from 'node:path';
const result = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build'], { stdio: 'inherit', env: process.env });
if (result.status !== 0) process.exit(result.status || 1);
const folder = resolve('dist/client'); const assets = {};
const types = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml' };
function collect(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) collect(path);
    else if (types[extname(path)]) assets['/' + relative(folder, path).replaceAll('\\','/')] = { type: types[extname(path)], body: readFileSync(path, 'utf8') };
  }
}
collect(folder);
mkdirSync('apps/client/src/native/generated', { recursive: true });
writeFileSync('apps/client/src/native/generated/host-web-assets.json', JSON.stringify(assets));
console.log(`Bundled ${Object.keys(assets).length} web resources for phone-hosted browser play.`);
