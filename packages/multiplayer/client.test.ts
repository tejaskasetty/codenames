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


test('unlocked departure releases the name and a saved main-menu card rejoins the same room after reload', async context => {
  const api = createApi(new MemoryRoomStore());
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  let saved: string | null = null;
  const storage: StorageLike = { getItem: async () => saved, setItem: async (_key, value) => { saved = value; }, removeItem: async () => { saved = null; } };
  const host = new RoomClient({ serverUrl: 'http://test.local' }); const guest = new RoomClient({ serverUrl: 'http://test.local', storage });
  let returned: RoomClient | undefined;
  try {
    await host.connect('Host'); const code = host.getSnapshot().room!.code;
    await guest.connect('Guest', code); const oldId = guest.getSnapshot().room!.youId;
    await guest.leave(); await host.refresh();
    assert.equal(host.getSnapshot().room!.players.length, 1); assert.equal(guest.getSnapshot().room, null);
    assert.deepEqual(guest.getSnapshot().previousRoom, { code, name: 'Guest', seatReserved: false }); guest.dispose();
    returned = new RoomClient({ storage }); await returned.resume(code);
    assert.equal(returned.getSnapshot().room, null); assert.equal(returned.getSnapshot().resumable, true);
    await returned.rejoin(); const room = returned.getSnapshot().room!;
    assert.equal(room.code, code); assert.notEqual(room.youId, oldId); assert.equal(room.players.length, 2);
    assert.equal(room.players.find(p => p.id === room.youId)!.name, 'Guest');
  } finally { host.dispose(); guest.dispose(); returned?.dispose(); }
});

test('locked seats preserve identity, team and role, and typing the saved name resumes rather than duplicates', async context => {
  const api = createApi(new MemoryRoomStore());
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  let saved: string | null = null;
  const storage: StorageLike = { getItem: () => saved, setItem: (_key, value) => { saved = value; }, removeItem: () => { saved = null; } };
  const host = new RoomClient({ serverUrl: 'http://test.local' }); const guest = new RoomClient({ serverUrl: 'http://test.local', storage });
  let returned: RoomClient | undefined;
  try {
    await host.connect('Host'); const code = host.getSnapshot().room!.code;
    await guest.connect('Reserved player', code);
    await guest.command({ type: 'join-team', team: 'blue' }); await guest.command({ type: 'set-role', role: 'spymaster' });
    await guest.command({ type: 'lock-role', locked: true }); const before = guest.getSnapshot().room!.players.find(p => p.id === guest.getSnapshot().room!.youId)!;
    await guest.leave(); await host.refresh(); assert.equal(host.getSnapshot().room!.players.length, 2);
    assert.equal(guest.getSnapshot().previousRoom!.seatReserved, true); guest.dispose();
    returned = new RoomClient({ storage }); await returned.resume(code); assert.equal(returned.getSnapshot().room, null);
    await returned.connect(' RESERVED PLAYER ', code);
    const room = returned.getSnapshot().room!; assert.equal(room.youId, before.id);
    assert.deepEqual(room.players.find(p => p.id === room.youId), before); assert.equal(room.players.length, 2);
  } finally { host.dispose(); guest.dispose(); returned?.dispose(); }
});

test('rejoining a released name cannot take over another current player', async context => {
  const api = createApi(new MemoryRoomStore());
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  const host = new RoomClient({ serverUrl: 'http://test.local' }); const guest = new RoomClient({ serverUrl: 'http://test.local' });
  const other = new RoomClient({ serverUrl: 'http://test.local' });
  try {
    await host.connect('Host'); const code = host.getSnapshot().room!.code;
    await guest.connect('Shared name', code); await guest.leave(); await other.connect('Shared name', code);
    const otherId = other.getSnapshot().room!.youId;
    await guest.rejoin(); assert.equal(guest.getSnapshot().room, null); assert.match(guest.getSnapshot().error, /already in this room/);
    await host.refresh(); assert.equal(host.getSnapshot().room!.players.find(p => p.name === 'Shared name')!.id, otherId);
    await guest.connect('Different name', code); assert.equal(guest.getSnapshot().room!.players.length, 3);
  } finally { host.dispose(); guest.dispose(); other.dispose(); }
});

test('a lost leave response is retried safely and retains the rejoin card', async context => {
  const api = createApi(new MemoryRoomStore()); let lost = false;
  context.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const response = await api(new Request(input, init));
    if (input.endsWith('/leave') && !lost) { lost = true; throw new TypeError('Lost response'); }
    return response;
  });
  const client = new RoomClient({ serverUrl: 'http://test.local' });
  try {
    await client.connect('Solo host'); const code = client.getSnapshot().room!.code;
    await client.leave(); assert.equal(client.getSnapshot().room, null);
    assert.deepEqual(client.getSnapshot().previousRoom, { code, name: 'Solo host', seatReserved: false });
    await client.rejoin(); assert.equal(client.getSnapshot().room!.players.length, 1);
  } finally { client.dispose(); }
});

test('the previous-room card returns to its saved server after changing the server address', async context => {
  const firstApi = createApi(new MemoryRoomStore()); const secondApi = createApi(new MemoryRoomStore());
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => {
    const request = new Request(input, init);
    return (request.url.startsWith('http://first.local') ? firstApi : secondApi)(request);
  });
  const client = new RoomClient({ serverUrl: 'http://first.local', allowRelative: false });
  try {
    await client.connect('Saved server player'); const code = client.getSnapshot().room!.code;
    await client.leave(); client.setServerUrl('http://second.local'); await client.rejoin();
    assert.equal(client.getSnapshot().serverUrl, 'http://first.local'); assert.equal(client.getSnapshot().room!.code, code);
  } finally { client.dispose(); }
});


test('presence changes update clients even when the game revision has not changed', async context => {
  let now = 1_000_000; const api = createApi(new MemoryRoomStore(), { now: () => now });
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  const host = new RoomClient({ serverUrl: 'http://presence.local' }); const guest = new RoomClient({ serverUrl: 'http://presence.local' });
  try {
    await host.connect('Presence host'); const code = host.getSnapshot().room!.code; await guest.connect('Presence guest', code);
    await host.command({ type: 'join-team', team: 'red' });
    await guest.command({ type: 'join-team', team: 'blue' });
    await guest.refresh(); const before = guest.getSnapshot().room!;
    now += 16000; await guest.refresh(); const after = guest.getSnapshot().room!;
    assert.equal(after.revision, before.revision); assert.notEqual(after, before);
    assert.ok(!after.presence!.onlinePlayerIds.includes(before.hostId)); assert.ok(after.presence!.hostRecovery);
  } finally { host.dispose(); guest.dispose(); }
});

test('an inactive room ends rejoin attempts cleanly for both released and reserved seats', async context => {
  let now = 1_000_000; const api = createApi(new MemoryRoomStore(), { now: () => now });
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  for (const reserved of [false, true]) {
    const client = new RoomClient({ serverUrl: 'http://presence.local' });
    try {
      await client.connect('Inactivity host'); if (reserved) await client.command({ type: 'join-team', team: 'red' });
      await client.leave(); now += 300000; await api.sweepInactiveRooms(); await client.rejoin();
      assert.equal(client.getSnapshot().room, null); assert.equal(client.getSnapshot().previousRoom, null);
      assert.equal(client.getSnapshot().resumable, false); assert.equal(client.getSnapshot().status, 'idle');
      assert.match(client.getSnapshot().error, /5 minutes/);
    } finally { client.dispose(); }
  }
});

test('foregrounding a player who left to the menu does not rejoin or send heartbeats', async context => {
  const api = createApi(new MemoryRoomStore());
  const fetcher = context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  const client = new RoomClient({ serverUrl: 'http://presence.local' });
  try {
    await client.connect('Menu player'); await client.command({ type: 'join-team', team: 'red' }); await client.leave();
    const calls = fetcher.mock.callCount(); client.setActive(false); client.setActive(true); await client.refresh();
    assert.equal(client.getSnapshot().room, null); assert.equal(fetcher.mock.callCount(), calls);
  } finally { client.dispose(); }
});


test('backgrounding during an in-flight command does not leave the resumed client busy', async context => {
  const api = createApi(new MemoryRoomStore()); let release!: () => void; let started!: () => void;
  const waiting = new Promise<void>(resolve => { started = resolve; }); let hold = true;
  context.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const response = await api(new Request(input, init));
    if (input.endsWith('/commands') && hold) { started(); await new Promise<void>(resolve => { release = resolve; }); }
    return response;
  });
  const client = new RoomClient({ serverUrl: 'http://presence.local' });
  try {
    await client.connect('Background player');
    const command = client.command({ type: 'join-team', team: 'red' }); await waiting;
    client.setActive(false); hold = false; release(); await command;
    client.setActive(true); await client.refresh();
    assert.equal(client.getSnapshot().busy, false); assert.equal(client.getSnapshot().status, 'connected');
    await client.command({ type: 'set-role', role: 'spymaster' });
    assert.equal(client.getSnapshot().room!.players[0].role, 'spymaster');
  } finally { client.dispose(); }
});

test('Exit lobby releases a locked seat and keeps a link to rejoin with a fresh identity', async context => {
  const api = createApi(new MemoryRoomStore());
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  const saved = new Map<string, string>();
  const storage = { getItem: async (key: string) => saved.get(key) || null, setItem: async (key: string, value: string) => { saved.set(key, value); }, removeItem: async (key: string) => { saved.delete(key); } };
  const client = new RoomClient({ serverUrl: 'http://phone.local', storage });
  try {
    await client.connect('Leaving player'); await client.command({ type: 'join-team', team: 'red' });
    await client.leaveLobby();
    assert.equal(client.getSnapshot().room, null); assert.equal(client.getSnapshot().resumable, true);
    assert.equal(client.getSnapshot().previousRoom!.seatReserved, false); assert.equal(saved.size, 1);
    await client.rejoin();
    assert.equal(client.getSnapshot().room!.players[0].name, 'Leaving player');
    assert.equal(client.getSnapshot().room!.players[0].team, null);
  } finally { client.dispose(); }
});


test('returning after an unassigned seat expires offers rejoin with the same name and a fresh seat', async context => {
  let now = 1_000_000; const api = createApi(new MemoryRoomStore(), { now: () => now });
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  const client = new RoomClient({ serverUrl: 'http://presence.local' });
  try {
    await client.connect('Away visitor'); const before = client.getSnapshot().room!;
    client.setActive(false); await new Promise(resolve => setTimeout(resolve, 0));
    now += 16000; await api.sweepInactiveRooms(); client.setActive(true); await client.refresh();
    assert.equal(client.getSnapshot().room, null); assert.equal(client.getSnapshot().previousRoom!.seatReserved, false);
    await client.rejoin(); const after = client.getSnapshot().room!;
    assert.equal(after.code, before.code); assert.notEqual(after.youId, before.youId); assert.equal(after.players[0].name, 'Away visitor');
  } finally { client.dispose(); }
});
