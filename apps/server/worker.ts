import { createApi } from './api';
import { D1RoomStore, type DatabaseBinding } from './store';
// Generated from the Vite build by scripts/build-server.mjs.
// @ts-expect-error Build-time virtual module; no client assets are imported at runtime.
import assets from 'virtual:client-assets';

interface Asset { data: string; type: string; etag: string }
const decoded = new Map<string, Uint8Array<ArrayBuffer>>();
export default {
  async fetch(request: Request, env: { DB: DatabaseBinding }): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      if (!env.DB) return Response.json({ error: 'The shared-room database is unavailable.' }, { status: 503 });
      return createApi(new D1RoomStore(env.DB))(request);
    }
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    const asset = (assets as Record<string, Asset>)[path];
    if (!asset) return new Response('Not found', { status: 404 });
    const headers = { 'content-type': asset.type, 'etag': asset.etag, 'cache-control': path === '/index.html' ? 'no-cache' : 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' };
    if (request.headers.get('if-none-match') === asset.etag) return new Response(null, { status: 304, headers });
    if (!decoded.has(path)) decoded.set(path, Uint8Array.from(atob(asset.data), char => char.charCodeAt(0)));
    return new Response(request.method === 'HEAD' ? null : decoded.get(path)!, { headers });
  },
};
