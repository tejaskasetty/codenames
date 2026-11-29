import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverPublicRooms, discoverWebRooms, findRoomServer, lanHostFromService, LAN_SERVICE_TXT } from './discovery';

test('hosted browser discovery lists rooms when the LAN directory is unavailable and Response.url is absolute', async () => {
  const origin = 'https://field-office.example';
  const calls: string[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers, undefined);
    const response = Response.json(url.endsWith('/api/lan/rooms') ? { error: 'Not found.' } : {
      rooms: [{ code: 'ABC234', hostName: 'Online host' }],
    }, { status: url.endsWith('/api/lan/rooms') ? 404 : 200 });
    Object.defineProperty(response, 'url', { value: url });
    return response;
  }) as typeof fetch;
  const result = await discoverWebRooms(origin, fetcher);
  assert.deepEqual(calls, [`${origin}/api/lan/rooms`, `${origin}/api/rooms`]);
  assert.deepEqual(result.servers, [origin]);
  assert.deepEqual(result.rooms, [{ code: 'ABC234', hostName: 'Online host', serverUrl: origin }]);
});

test('web discovery preserves LAN directory endpoints when that directory exists', async () => {
  const directory = { rooms: [{ code: 'ABC234', hostName: 'Phone', serverUrl: 'http://phone.local:8787' }], servers: ['http://phone.local:8787'] };
  let calls = 0;
  const fetcher = (async (url: string) => {
    calls++;
    assert.equal(url, 'http://computer.local:8787/api/lan/rooms');
    return Response.json(directory);
  }) as typeof fetch;
  assert.deepEqual(await discoverWebRooms('http://computer.local:8787', fetcher), directory);
  assert.equal(calls, 1);
});

test('LAN advertisements validate protocol and local addresses, prefer IPs, and reject public redirects', () => {
  const service = { name: 'Another computer', host: 'another.local.', port: 8787, addresses: ['192.168.1.25', '203.0.113.5', 'fc12::1', 'fe80::1%en0'], txt: LAN_SERVICE_TXT };
  assert.deepEqual(lanHostFromService(service)?.urls, ['http://192.168.1.25:8787', 'http://[fc12::1]:8787', 'http://another.local:8787']);
  assert.equal(lanHostFromService({ ...service, txt: { app: 'other', protocol: '1' } }), null);
  assert.equal(lanHostFromService({ ...service, port: 0 }), null);
  assert.equal(lanHostFromService({ ...service, host: 'example.com', addresses: ['8.8.8.8'] }), null);
});

test('rooms from two computers retain their own endpoints and failed interfaces do not hide other hosts', async () => {
  const calls: string[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push(url); assert.equal(init.headers, undefined); assert.equal(init.redirect, 'error');
    if (url.startsWith('http://192.168.1.20')) throw new Error('offline interface');
    return new Response(JSON.stringify({ rooms: [{ code: 'ABC234', hostName: url.includes('first.local') ? 'First' : 'Second' }] }), { status: 200 });
  }) as typeof fetch;
  const result = await discoverPublicRooms([
    { id: 'first', name: 'First', urls: ['http://192.168.1.20:8787', 'http://first.local:8787'] },
    { id: 'second', name: 'Second', urls: ['http://second.local:8787'] },
  ], null, fetcher);
  assert.equal(result.rooms.length, 2);
  assert.deepEqual(new Set(result.rooms.map(room => room.serverUrl)), new Set(['http://first.local:8787', 'http://second.local:8787']));
  assert.equal(calls.length, 3);
});

test('code joins find private rooms across hosts without sending player credentials or creating a seat', async () => {
  const fetcher = (async (url: string, init: RequestInit) => {
    assert.equal(init.method, undefined); assert.equal(init.headers, undefined); assert.equal(init.body, undefined);
    return new Response('', { status: url.startsWith('http://right.local') ? 401 : 404 });
  }) as typeof fetch;
  assert.equal(await findRoomServer('ABC234', ['http://wrong.local:8787', 'http://right.local:8787'], fetcher), 'http://right.local:8787');
  assert.equal(await findRoomServer('bad', ['http://right.local:8787'], fetcher), null);
});

test('peer discovery ignores loopback and unscoped link-local addresses that point at the joining device', () => {
  const service = { name: 'Phone', port: 8787, addresses: ['::1', '127.0.0.1', 'fe80::1', '192.168.1.25'], txt: LAN_SERVICE_TXT };
  assert.deepEqual(lanHostFromService(service)?.urls, ['http://192.168.1.25:8787']);
});
