import test from 'node:test';
import assert from 'node:assert/strict';
import { withLanDirectory } from './lan-directory';
import { parseBonjourBrowse, parseBonjourResolve } from './lan-browser';
import { createApi } from './api';
import { MemoryRoomStore } from './store';

test('browser LAN directory lists public phone/computer rooms with the correct join endpoint, and keeps private rooms hidden', async () => {
  const local = createApi(new MemoryRoomStore()); const phone = createApi(new MemoryRoomStore());
  const host = async (api: typeof local, name: string, visibility: string) => (await (await api(new Request('http://host/api/rooms', { method: 'POST', body: JSON.stringify({ name, visibility }) }))).json()).credentials;
  const laptop = await host(local, 'Laptop', 'public'); const publicPhone = await host(phone, 'Phone', 'public'); const privatePhone = await host(phone, 'Private phone', 'private');
  const fetcher = (async (url: string, init?: RequestInit) => { assert.equal(init?.headers, undefined); return phone(new Request(url, init)); }) as typeof fetch;
  const directory = withLanDirectory(local, () => [{ id: 'phone', name: 'Phone', urls: ['http://192.168.1.22:8787'] }], () => ['http://192.168.1.10:8787'], fetcher);
  const result = await (await directory(new Request('http://laptop/api/lan/rooms'))).json();
  assert.deepEqual(result.rooms.map((r: { code: string }) => r.code).sort(), [laptop.code, publicPhone.code].sort());
  assert.equal(result.rooms.find((r: {code:string}) => r.code === publicPhone.code).serverUrl, 'http://192.168.1.22:8787');
  assert.ok(!JSON.stringify(result).includes(privatePhone.code)); assert.ok(!JSON.stringify(result).includes('tokenHash'));
});

test('macOS Bonjour parsing preserves spaced device names and requires the game protocol', () => {
  assert.deepEqual(parseBonjourBrowse('23:04:57.357  Add        3   1 local.               _fieldoffice._tcp.   Codenames My phone'), { added: true, interface: '1', name: 'Codenames My phone' });
  assert.equal(parseBonjourBrowse('Timestamp A/R Flags if Domain Service Type Instance Name'), null);
  assert.deepEqual(parseBonjourResolve('Codenames phone can be reached at phone.local.:8787 (interface 11)\n app=field-office protocol=1\n'), { host: 'phone.local.', port: 8787 });
  assert.equal(parseBonjourResolve('Phone can be reached at phone.local.:8787 (interface 11)\n app=other protocol=1\n'), null);
});


test('LAN directory refresh drops closed local and remote rooms', async () => {
  const local = createApi(new MemoryRoomStore()); const remote = createApi(new MemoryRoomStore());
  const create = async (api: typeof local, name: string) => (await (await api(new Request('http://host/api/rooms', { method: 'POST', body: JSON.stringify({ name, visibility: 'public' }) }))).json()).credentials;
  const localHost = await create(local, 'Local'); const remoteHost = await create(remote, 'Remote');
  const fetcher = ((url: string, init?: RequestInit) => remote(new Request(url, init))) as typeof fetch;
  const directory = withLanDirectory(local, () => [{ id: 'remote', name: 'Remote', urls: ['http://192.168.1.22:8787'] }], () => ['http://192.168.1.10:8787'], fetcher);
  assert.equal((await (await directory(new Request('http://local/api/lan/rooms'))).json()).rooms.length, 2);
  for (const [api, host] of [[local, localHost], [remote, remoteHost]] as const)
    await api(new Request(`http://host/api/rooms/${host.code}/leave`, { method: 'POST', headers: { authorization: `Bearer ${host.token}` }, body: JSON.stringify({ releaseSeat: true }) }));
  assert.deepEqual((await (await directory(new Request('http://local/api/lan/rooms'))).json()).rooms, []);
});

test('a slow LAN peer cannot return a local snapshot captured before the room closed', async () => {
  const local = createApi(new MemoryRoomStore());
  const host = (await (await local(new Request('http://local/api/rooms', { method: 'POST', body: JSON.stringify({ name: 'Closing', visibility: 'public' }) }))).json()).credentials;
  let release!: () => void; let started!: () => void;
  const waiting = new Promise<void>(resolve => { started = resolve; }); const gate = new Promise<void>(resolve => { release = resolve; });
  const fetcher = (async () => { started(); await gate; return new Response(JSON.stringify({ rooms: [] }), { headers: { 'content-type': 'application/json' } }); }) as typeof fetch;
  const directory = withLanDirectory(local, () => [{ id: 'slow', name: 'Slow', urls: ['http://192.168.1.22:8787'] }], () => [], fetcher);
  const pending = directory(new Request('http://local/api/lan/rooms')); await waiting;
  await local(new Request(`http://local/api/rooms/${host.code}/leave`, { method: 'POST', headers: { authorization: `Bearer ${host.token}` }, body: JSON.stringify({ releaseSeat: true }) }));
  release(); assert.deepEqual((await (await pending).json()).rooms, []);
});
