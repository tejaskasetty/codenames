import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { RoomClient, type StorageLike } from './client';
import { createApi } from '../../apps/server/api';
import { MemoryRoomStore } from '../../apps/server/store';

test('countdowns use the server clock and keep synchronizing on unchanged revisions', async context => {
  let serverNow = 1000000;
  const api = createApi(new MemoryRoomStore(), { now: () => serverNow });
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  const client = new RoomClient({ serverUrl: 'http://test.local' });
  try {
    await client.connect('Clock test');
    const revision = client.getSnapshot().room!.revision;
    assert.ok(Math.abs(client.getServerNow() - serverNow) < 100);
    context.mock.method(Date, 'now', () => serverNow + 86400000);
    assert.ok(Math.abs(client.getServerNow() - serverNow) < 100);
    serverNow += 30000; await client.refresh();
    assert.equal(client.getSnapshot().room!.revision, revision);
    assert.ok(Math.abs(client.getServerNow() - serverNow) < 100);
  } finally { client.dispose(); }
});

test('native async storage restores the same player and room after an app restart', async context => {
  const api = createApi(new MemoryRoomStore());
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  let saved: string | null = null;
  const storage: StorageLike = { getItem: async () => saved, setItem: async (_key, value) => { saved = value; }, removeItem: async () => { saved = null; } };
  const first = new RoomClient({ storage, serverUrl: 'http://192.168.1.3:8787', allowRelative: false });
  let second: RoomClient | undefined;
  try {
    await first.connect('Native host');
    const room = first.getSnapshot().room!;
    assert.ok(saved); first.dispose();
    second = new RoomClient({ storage, allowRelative: false });
    await second.resume();
    assert.equal(second.getSnapshot().room!.code, room.code);
    assert.equal(second.getSnapshot().room!.youId, room.youId);
    assert.equal(second.getSnapshot().room!.players.length, 1);
    assert.equal(second.getSnapshot().serverUrl, 'http://192.168.1.3:8787');
    await second.disconnect(); assert.equal(saved, null);
  } finally { first.dispose(); second?.dispose(); }
});

test('disconnect during a secure-store write cannot resurrect a player session', async context => {
  const api = createApi(new MemoryRoomStore());
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  let saved: string | null = null;
  let releaseWrite!: () => void;
  let startedWrite!: () => void;
  const writing = new Promise<void>(resolve => { startedWrite = resolve; });
  const storage: StorageLike = { getItem: async () => null, setItem: async (_key, value) => { startedWrite(); await new Promise<void>(resolve => { releaseWrite = resolve; }); saved = value; }, removeItem: async () => { saved = null; } };
  const client = new RoomClient({ storage, serverUrl: 'http://192.168.1.3:8787', allowRelative: false });
  try {
    const connecting = client.connect('Native host'); await writing;
    const disconnected = client.disconnect(); releaseWrite();
    await Promise.all([connecting, disconnected]);
    assert.equal(saved, null); assert.equal(client.getSnapshot().room, null); assert.equal(client.getSnapshot().resumable, false);
  } finally { client.dispose(); }
});

test('discovery does not replace a saved player session and public hosting is explicit', async context => {
  const api = createApi(new MemoryRoomStore());
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  const client = new RoomClient({ serverUrl: 'http://lan.local' });
  try {
    await client.connect('Discoverable host', undefined, 'public');
    const room = client.getSnapshot().room!;
    assert.equal(room.visibility, 'public');
    assert.deepEqual((await client.listPublicRooms()).map(r => r.code), [room.code]);
    assert.equal(client.getSnapshot().room!.youId, room.youId);
    await client.command({ type: 'set-visibility', visibility: 'private' });
    assert.deepEqual(await client.listPublicRooms(), []);
    assert.equal(client.getSnapshot().room!.code, room.code);
    await client.refresh(); assert.equal(client.getSnapshot().status, 'connected');
  } finally { client.dispose(); }
});
