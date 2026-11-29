import { isLocalRoomServer } from '../platform/network';
import type { PublicRoomSummary } from './room';

export const LAN_SERVICE_TYPE = 'fieldoffice';
export const LAN_SERVICE_TXT = { app: 'field-office', protocol: '1' };
export interface LanHost { id: string; name: string; urls: string[] }
export interface LanService { name: string; fullName?: string; host?: string; port: number; addresses?: string[]; txt?: Record<string, string> }
export interface ListedRoom extends PublicRoomSummary { serverUrl: string }

/** Advertisements only identify local endpoints. Never accept credentials or a public redirect. */
export function lanHostFromService(service: LanService): LanHost | null {
  if (service.txt?.app !== LAN_SERVICE_TXT.app || service.txt.protocol !== LAN_SERVICE_TXT.protocol ||
      !Number.isInteger(service.port) || service.port < 1 || service.port > 65535) return null;
  const urls: string[] = [];
  for (const value of [...(service.addresses || []), service.host || '']) {
    const host = value.replace(/\.$/, '').replace(/^\[|\]$/g, '');
    if (!host || host === '::1' || host.startsWith('127.') || /^fe[89ab][\da-f]:/i.test(host) || host.includes('%') || !(/^[\da-f:.]+$/i.test(host) || host.toLowerCase().endsWith('.local'))) continue;
    try {
      const url = new URL(`http://${host.includes(':') ? `[${host}]` : host}:${service.port}`);
      if (!url.username && !url.password && isLocalRoomServer(url.origin) && !urls.includes(url.origin)) urls.push(url.origin);
    } catch { /* An unusable address must not suppress other addresses for this host. */ }
  }
  return urls.length ? { id: service.fullName || service.name, name: service.name, urls } : null;
}

async function publicRequest(url: string, fetcher: typeof fetch, readBody = false, timeoutMs = 2500) {
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try { const response = await fetcher(url, { signal: controller.signal, cache: 'no-store', redirect: 'error' });
    if (response.url && new URL(response.url).origin !== new URL(url).origin) throw new Error('Unexpected discovery redirect.');
    const data = readBody && response.ok ? await response.json() : null;
    return { ok: response.ok, status: response.status, data };
  }
  finally { clearTimeout(timeout); }
}

/** Fail over a host's addresses, isolate failed hosts, and keep the join endpoint with each room. */
export async function discoverPublicRooms(hosts: readonly LanHost[], configured: string | null, fetcher: typeof fetch = fetch) {
  const candidates = hosts.slice(0, 32).map(host => host.urls);
  if (configured !== null && !candidates.some(urls => urls.includes(configured))) candidates.unshift([configured]);
  const results = await Promise.all(candidates.map(async urls => {
    for (const serverUrl of urls) {
      try {
        const response = await publicRequest(`${serverUrl}/api/rooms`, fetcher, true);
        if (!response.ok) continue;
        const data = response.data; if (!Array.isArray(data?.rooms)) continue;
        const rooms: ListedRoom[] = data.rooms.filter((room: PublicRoomSummary) => room && /^[A-Z2-9]{6}$/.test(room.code) && typeof room.hostName === 'string')
          .map((room: PublicRoomSummary) => ({ ...room, serverUrl }));
        return { serverUrl, rooms };
      } catch { /* Another interface or another computer may still be reachable. */ }
    }
    return null;
  }));
  const available = results.filter((result): result is NonNullable<typeof result> => result !== null);
  const rooms = [...new Map(available.flatMap(result => result.rooms).map(room => [`${room.serverUrl}/${room.code}`, room])).values()];
  return { rooms, servers: [...new Set(available.map(result => result.serverUrl))] };
}

/** Web uses its current server when a LAN directory is unavailable on the hosted Worker. */
export async function discoverWebRooms(origin: string, fetcher: typeof fetch = fetch): Promise<{ rooms: ListedRoom[]; servers: string[] }> {
  const server = new URL(origin).origin;
  const response = await fetcher(`${server}/api/lan/rooms`, { cache: 'no-store', redirect: 'error' });
  // Browser Response.url is absolute; keep the fallback request and its origin
  // check absolute too, rather than silently dropping a valid room directory.
  if (response.status === 404) return discoverPublicRooms([], server, fetcher);
  if (!response.ok) throw new Error('Games could not be loaded.');
  return await response.json();
}

/** A known room returns 401 without credentials. Locate it without creating seats or sharing tokens. */
export async function findRoomServer(code: string, servers: readonly string[], fetcher: typeof fetch = fetch): Promise<string | null> {
  if (!/^[A-Z2-9]{6}$/.test(code)) return null;
  const matches = await Promise.all([...new Set(servers)].slice(0, 32).map(async server => {
    try { const response = await publicRequest(`${server}/api/rooms/${code}`, fetcher); return response.status === 401 || response.ok ? server : null; }
    catch { return null; }
  }));
  return matches.find(server => server !== null) ?? null;
}
