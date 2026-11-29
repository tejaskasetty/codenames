import { Buffer } from 'buffer';
import TcpSocket from 'react-native-tcp-socket';
import Zeroconf from 'react-native-zeroconf';
import * as Network from 'expo-network';
import * as Crypto from 'expo-crypto';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { activateKeepAwakeAsync } from 'expo-keep-awake';
import { createApi, type RoomSecurity } from '../../../server/api';
import { withLanDirectory } from '../../../server/lan-directory';
import { createMobileRoomStore } from '../../../server/mobile-store';
import { createHttpConnection, type HttpHandler } from '../../../../packages/platform/http-connection';
import { isLocalRoomServer } from '../../../../packages/platform/network';
import { LAN_SERVICE_TYPE, LAN_SERVICE_TXT, lanHostFromService, type LanHost } from '../../../../packages/multiplayer/discovery';
import { requireLocalNetworkAccess } from './localNetwork';

type WebAssets = Record<string, { type: string; body: string }>;
// Generated before Expo builds; kept out of the repository to avoid committing compiled web assets.
const assets = require('./generated/host-web-assets.json') as WebAssets;
const security: RoomSecurity = {
  randomBytes: length => Crypto.getRandomBytes(length),
  randomUUID: () => Crypto.randomUUID(),
  sha256: value => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value),
};
const listeners = new Set<() => void>();
const idle = { active: false, url: '', warning: '' };
let state = idle;
let starting: Promise<string> | null = null;
let database: Promise<SQLiteDatabase> | undefined;
let runningServer: ReturnType<typeof TcpSocket.createServer> | undefined;
let advertisement: Zeroconf | undefined;
let peerBrowser: Zeroconf | undefined;
const peers = new Map<string, LanHost>();
let sweep: ReturnType<typeof setInterval> | undefined;
export const getDeviceHostSnapshot = () => state;
export const subscribeDeviceHost = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const update = (next: typeof state) => { state = next; listeners.forEach(listener => listener()); };
async function getDatabase() {
  if (!database) database = openDatabaseAsync('codenames-host.sqlite');
  const db = await database; await createMobileRoomStore(db); return db;
}

function browserAndApi(api: HttpHandler): HttpHandler {
  return async request => {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const response = await api(request); response.headers.set('x-codenames-host', 'device'); return response;
    }
    if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    const asset = assets[url.pathname === '/' ? '/index.html' : url.pathname];
    if (!asset) return new Response('Not found', { status: 404 });
    return new Response(asset.body, { headers: { 'content-type': asset.type,
      'cache-control': url.pathname === '/' || url.pathname.endsWith('.html') ? 'no-cache' : 'public, max-age=3600', 'x-content-type-options': 'nosniff' } });
  };
}

async function listen(handle: HttpHandler) {
  for (let port = 8787; port <= 8797; port++) {
    const connections = new Set<object>();
    const server = TcpSocket.createServer({ noDelay: true }, socket => {
      if (connections.size >= 64) { socket.destroy(); return; }
      connections.add(socket); socket.setTimeout(15000, () => socket.destroy());
      const http = createHttpConnection(handle, bytes => {
        if (socket.destroyed) return;
        socket.write(Buffer.from(bytes), undefined, () => { if (!socket.destroyed) socket.end(); });
      });
      socket.on('data', data => http.feed(typeof data === 'string' ? Buffer.from(data) : new Uint8Array(data)));
      socket.on('error', () => { http.close(); socket.destroy(); });
      socket.on('close', () => { http.close(); connections.delete(socket); });
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('The phone game host did not start. Try again.')), 8000);
        const failed = (error: Error) => { clearTimeout(timer); reject(error); };
        server.once('error', failed);
        server.listen({ host: '0.0.0.0', port, reuseAddress: true }, () => { clearTimeout(timer); server.removeListener('error', failed); resolve(); });
      });
      server.on('error', () => update({ ...state, warning: 'The Wi-Fi game connection was interrupted. Keep this device connected.' }));
      return { server, port };
    } catch (error) {
      if (server.listening) server.close();
      if (!/address.*use|EADDRINUSE/i.test((error as Error).message) || port === 8797) throw error;
    }
  }
  throw new Error('A game host could not be started on this device.');
}

export async function startDeviceHost(): Promise<string> {
  if (state.active) return state.url;
  if (starting) return starting;
  starting = (async () => {
    const network = await Network.getNetworkStateAsync();
    const ip = await Network.getIpAddressAsync();
    if (!network.isConnected || ![Network.NetworkStateType.WIFI, Network.NetworkStateType.ETHERNET, Network.NetworkStateType.VPN].includes(network.type!) ||
        ip === '0.0.0.0' || ip.startsWith('127.') || !isLocalRoomServer(`http://${ip}`))
      throw new Error('Connect this phone to Wi-Fi to host a LAN game. A computer is not required.');
    await requireLocalNetworkAccess(`http://${ip}`);
    const db = await getDatabase(); const store = await createMobileRoomStore(db);
    const api = createApi(store, { security });
    const { server, port } = await listen(browserAndApi(withLanDirectory(api, () => [...peers.values()], () => [state.url]))); runningServer = server;
    const url = `http://${ip}:${port}`;
    try { await db.runAsync("INSERT OR REPLACE INTO host_settings (key, value) VALUES ('enabled', '1')"); }
    catch (error) { server.close(); runningServer = undefined; throw error; }
    sweep = setInterval(() => { void api.sweepInactiveRooms().catch(() => {}); }, 5000);
    void activateKeepAwakeAsync('codenames-host').catch(() => {});
    update({ active: true, url, warning: '' });
    peerBrowser = new Zeroconf();
    peerBrowser.on('resolved', service => { const peer = lanHostFromService(service); if (peer) peers.set(service.name, peer); });
    peerBrowser.on('remove', name => peers.delete(name));
    peerBrowser.on('error', () => {});
    peerBrowser.scan({ type: LAN_SERVICE_TYPE, protocol: 'tcp', domain: 'local.' });
    advertisement = new Zeroconf();
    advertisement.on('error', () => update({ ...state, warning: 'Wi-Fi discovery is unavailable. Share the invitation link to join.' }));
    let publishTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        advertisement.publishService({ type: LAN_SERVICE_TYPE, protocol: 'tcp', domain: 'local.', name: `Codenames ${Crypto.randomUUID().slice(0, 8)}`, port, txt: LAN_SERVICE_TXT }),
        new Promise((_, reject) => { publishTimer = setTimeout(() => reject(new Error('discovery timeout')), 6000); }),
      ]);
    } catch { update({ ...state, warning: 'Wi-Fi discovery is unavailable. Share the invitation link to join.' }); }
    finally { clearTimeout(publishTimer); }
    return url;
  })();
  try { return await starting; } finally { starting = null; }
}

export async function restoreDeviceHost() {
  const db = await getDatabase();
  const enabled = await db.getFirstAsync<{ value: string }>("SELECT value FROM host_settings WHERE key = 'enabled'");
  if (enabled?.value === '1') await startDeviceHost();
}
