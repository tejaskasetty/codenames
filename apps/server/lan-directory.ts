import { discoverPublicRooms, findRoomServer, type LanHost } from '../../packages/multiplayer/discovery';
import type { HttpHandler } from '../../packages/platform/http-connection';

/** Browsers cannot browse mDNS. Their current host supplies a public-only LAN directory. */
export function withLanDirectory(api: HttpHandler, hosts: () => readonly LanHost[], selfUrls: () => string[], fetcher: typeof fetch = fetch): HttpHandler {
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  const peers = () => hosts().filter(host => !host.urls.some(url => selfUrls().includes(url)));
  return async request => {
    const url = new URL(request.url);
    if (request.method !== 'GET') return api(request);
    if (url.pathname === '/api/lan/rooms') {
      const remote = await discoverPublicRooms(peers(), null, fetcher);
      // Read local rooms after peer discovery so a slow/offline LAN host cannot
      // preserve a local room snapshot from before its final player exited.
      const local = await api(new Request(new URL('/api/rooms', request.url)));
      const data = await local.json();
      return json({ rooms: [...data.rooms.map((room: object) => ({ ...room, serverUrl: '' })), ...remote.rooms], servers: ['', ...remote.servers] });
    }
    if (url.pathname === '/api/lan/resolve') {
      const code = url.searchParams.get('code') || '';
      if (!/^[A-Z2-9]{6}$/.test(code)) return json({ error: 'Invalid room code.' }, 400);
      const local = await api(new Request(new URL(`/api/rooms/${code}`, request.url)));
      if (local.status === 401) return json({ serverUrl: '' });
      const serverUrl = await findRoomServer(code, peers().flatMap(host => host.urls), fetcher);
      return serverUrl === null ? json({ error: 'Room not found on this Wi-Fi.' }, 404) : json({ serverUrl });
    }
    return api(request);
  };
}
