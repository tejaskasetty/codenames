import { build } from 'esbuild';
import { readFile, readdir, mkdir, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, extname } from 'node:path';

const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const assets = {};
async function collect(directory, prefix = '') {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name); const name = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) await collect(path, name);
    else { const bytes = await readFile(path); assets[name] = { data: bytes.toString('base64'), type: types[extname(path)] || 'application/octet-stream', etag: '"' + createHash('sha256').update(bytes).digest('hex').slice(0, 24) + '"' }; }
  }
}
await collect('dist/client');
// Clear obsolete generated outputs from the earlier static-only build.
for (const name of await readdir('dist')) if (name !== 'client') await rm(join('dist', name), { recursive: true, force: true });
await mkdir('dist/server', { recursive: true }); await mkdir('dist/.openai', { recursive: true });
await build({ entryPoints: ['apps/server/worker.ts'], outfile: 'dist/server/index.js', bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true,
  plugins: [{ name: 'client-assets', setup(build) {
    build.onResolve({ filter: /^virtual:client-assets$/ }, () => ({ path: 'client-assets', namespace: 'field' }));
    build.onLoad({ filter: /.*/, namespace: 'field' }, () => ({ contents: `export default ${JSON.stringify(assets)}`, loader: 'js' }));
  } }],
});
await writeFile('dist/.openai/hosting.json', await readFile('.openai/hosting.json'));
console.log('Built the shared-room Worker with embedded web assets.');
