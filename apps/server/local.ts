import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { networkInterfaces } from 'node:os';
import { announceLanHost } from './lan-announcement';
import { browseLanHosts } from './lan-browser';
import { withLanDirectory } from './lan-directory';
import { createApi } from './api';
import { SqliteRoomStore } from './sqlite-store';

const root = process.cwd();
const store = new SqliteRoomStore(process.env.FIELD_OFFICE_DB || resolve(root, '.data/rooms.sqlite'), resolve(root, 'drizzle'));
const api = createApi(store);
const port = Number(process.env.FIELD_OFFICE_PORT || 8787);
const clientRoot = resolve(root, 'dist/client');
const browser = browseLanHosts();
const selfUrls = () => [`http://localhost:${port}`, ...Object.values(networkInterfaces()).flatMap(addresses => (addresses || []).filter(a => a.family === 'IPv4').map(a => `http://${a.address}:${port}`))];
const handle = withLanDirectory(api, browser.hosts, selfUrls);
const contentTypes: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname.startsWith('/api/')) {
      const chunks: Buffer[] = []; let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 8192) { res.writeHead(413, { 'content-type': 'application/json' }); res.end('{"error":"Request is too large."}'); return; }
        chunks.push(Buffer.from(chunk));
      }
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
      const request = new Request(`http://localhost${req.url}`, { method: req.method, headers,
        ...(req.method !== 'GET' && req.method !== 'HEAD' ? { body: Buffer.concat(chunks) } : {}) });
      const response = await handle(request);
      res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer())); return;
    }
    const filename = resolve(clientRoot, `.${decodeURIComponent(pathname === '/' ? '/index.html' : pathname)}`);
    if (filename !== clientRoot && !filename.startsWith(clientRoot + sep)) { res.writeHead(403); res.end(); return; }
    if (!existsSync(filename)) { res.writeHead(404); res.end('Build the web client with npm run build, or use the Vite development URL.'); return; }
    res.writeHead(200, { 'content-type': contentTypes[extname(filename)] || 'application/octet-stream', 'cache-control': extname(filename) === '.html' ? 'no-cache' : 'public, max-age=3600' });
    res.end(readFileSync(filename));
  } catch { res.writeHead(500); res.end('The local room service could not complete the request.'); }
});
let announcement: ReturnType<typeof announceLanHost> | undefined;
server.listen(port, '0.0.0.0', () => {
  try { if (process.env.FIELD_OFFICE_DISCOVERY !== '0') announcement = announceLanHost(port); }
  catch (error) { console.warn('LAN discovery could not start:', (error as Error).message); }
  console.log(`Room service and built game: http://localhost:${port}`);
  for (const addresses of Object.values(networkInterfaces())) for (const address of addresses || [])
    if (address.family === 'IPv4' && !address.internal) console.log(`LAN: http://${address.address}:${port}`);
});
let sweeping = false;
const sweepRooms = async () => {
  if (sweeping) return;
  sweeping = true;
  try { await api.sweepInactiveRooms(); }
  catch (error) { console.error('Room activity check failed:', error instanceof Error ? error.message : 'Unknown error'); }
  finally { sweeping = false; }
};
void sweepRooms();
const activityTimer = setInterval(() => { void sweepRooms(); }, 5000);
activityTimer.unref();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, async () => { clearInterval(activityTimer); browser.stop(); await announcement?.stop(); server.close(() => { store.close(); process.exit(0); }); });
