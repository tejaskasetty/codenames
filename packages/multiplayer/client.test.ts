import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { RoomClient, type StorageLike } from './client';
import { createApi } from '../../apps/server/api';
import { MemoryRoomStore } from '../../apps/server/store';
import { isLocalRoomServer } from '../platform/network';

test('a delayed saved LAN session cannot redirect new hosting or public discovery away from the online server', async context => {
  const online = 'https://field-office.example'; const lan = 'http://192.168.1.3:8787';
  const api = createApi(new MemoryRoomStore());
  const requests: { url: string; authorization: string | null }[] = [];
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => {
    const request = new Request(input, init);
    requests.push({ url: request.url, authorization: request.headers.get('authorization') });
    if (request.url.startsWith(lan)) throw new Error('No Wi-Fi connection');
    return api(request);
  });
  const legacy = JSON.stringify({ code: 'ABC234', playerId: 'old-lan-player', token: 'a'.repeat(64), name: 'Old LAN host', serverUrl: lan, released: true, atMenu: true });
  let restore!: (value: string) => void;
  const storage: StorageLike = { getItem: () => new Promise<string>(resolve => { restore = resolve; }), setItem: async () => {}, removeItem: async () => {} };
  const client = new RoomClient({ storage, serverUrl: online, allowRelative: false, prepareServer: async server => {
    if (isLocalRoomServer(server)) throw new Error('Connect this phone to Wi-Fi to host a LAN game.');
  } });
  try {
    client.setServerUrl(online);
    const hosting = client.connect('Mobile data host', undefined, 'public');
    restore(legacy); await hosting;
    assert.equal(client.getEntryServerUrl(), online);
    assert.equal(client.getSnapshot().serverUrl, online);
    assert.equal(client.getSnapshot().room?.players[0].name, 'Mobile data host');
    assert.equal(client.getSnapshot().error, '');
    assert.deepEqual((await client.listPublicRooms()).map(room => room.code), [client.getSnapshot().room!.code]);
    assert(requests.every(request => request.url.startsWith(online) && request.authorization === null));
  } finally { client.dispose(); }
});

test('saved LAN seats still rejoin their original server while new games keep the online default', async context => {
  const online = 'https://field-office.example'; const lan = 'http://192.168.1.3:8787';
  const apis = new Map([[online, createApi(new MemoryRoomStore())], [lan, createApi(new MemoryRoomStore())]]);
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => {
    const request = new Request(input, init); return apis.get(new URL(request.url).origin)!(request);
  });
  let saved: string | null = null;
  const storage: StorageLike = { getItem: async () => saved, setItem: async (_key, value) => { saved = value; }, removeItem: async () => { saved = null; } };
  const old = new RoomClient({ storage, serverUrl: lan });
  const friend = new RoomClient({ serverUrl: lan });
  let updated: RoomClient | undefined;
  const prepared: string[] = [];
  try {
    await old.connect('Returning LAN player'); const original = old.getSnapshot().room!;
    await friend.connect('LAN friend', original.code);
    await old.command({ type: 'set-team', team: 'red' });
    await old.leave(); old.dispose();
    updated = new RoomClient({ storage, serverUrl: online, allowRelative: false, prepareServer: async server => { prepared.push(server); } });
    await updated.resume();
    assert.equal(updated.getEntryServerUrl(), online);
    assert.deepEqual(await updated.listPublicRooms(), []);
    assert.deepEqual(prepared, []);
    await updated.rejoin();
    assert.equal(updated.getSnapshot().room!.youId, original.youId);
    assert.equal(updated.getSnapshot().serverUrl, lan);
    assert.equal(updated.getEntryServerUrl(), online);
    assert.deepEqual(prepared, [lan]);
    await updated.leaveLobby();
    await updated.connect('Online host', undefined, 'public');
    assert.equal(updated.getSnapshot().serverUrl, online);
    assert.equal(updated.getSnapshot().room!.players[0].name, 'Online host');
    assert.deepEqual(prepared, [lan, online]);
  } finally { old.dispose(); friend.dispose(); updated?.dispose(); }
});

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

test('Exit lobby releases a locked seat and lets the saved player rejoin and choose a team', async context => {
  const api = createApi(new MemoryRoomStore());
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  const saved = new Map<string, string>();
  const storage = { getItem: async (key: string) => saved.get(key) || null, setItem: async (key: string, value: string) => { saved.set(key, value); }, removeItem: async (key: string) => { saved.delete(key); } };
  const client = new RoomClient({ serverUrl: 'http://phone.local', storage });
  try {
    await client.connect('Leaving player');
    await api(new Request(`http://phone.local/api/rooms/${client.getSnapshot().room!.code}/join`, { method: 'POST', body: JSON.stringify({ name: 'Still in lobby' }) }));
    await client.command({ type: 'join-team', team: 'red' });
    await client.leaveLobby();
    assert.equal(client.getSnapshot().room, null); assert.equal(client.getSnapshot().resumable, true);
    assert.equal(client.getSnapshot().previousRoom!.seatReserved, false); assert.equal(saved.size, 1);
    await client.rejoin();
    const room = client.getSnapshot().room!; const me = room.players.find(p => p.id === room.youId)!;
    assert.equal(me.name, 'Leaving player'); assert.equal(me.team, null);
  } finally { client.dispose(); }
});


test('returning after an unassigned seat expires offers rejoin with the same name and a fresh seat', async context => {
  let now = 1_000_000; const api = createApi(new MemoryRoomStore(), { now: () => now });
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  const client = new RoomClient({ serverUrl: 'http://presence.local' });
  try {
    const hosted = await (await api(new Request('http://presence.local/api/rooms', { method: 'POST', body: JSON.stringify({ name: 'Visitor host' }) }))).json();
    await client.connect('Away visitor', hosted.credentials.code); const before = client.getSnapshot().room!;
    client.setActive(false); await new Promise(resolve => setTimeout(resolve, 0));
    now += 16000; await api.sweepInactiveRooms(); client.setActive(true); await client.refresh();
    assert.equal(client.getSnapshot().room, null); assert.equal(client.getSnapshot().previousRoom!.seatReserved, false);
    await client.rejoin(); const after = client.getSnapshot().room!;
    assert.equal(after.code, before.code); assert.notEqual(after.youId, before.youId); assert.equal(after.players[0].name, 'Away visitor');
  } finally { client.dispose(); }
});


test('the final explicit exit clears Rejoin room and saved credentials, including after reload', async context => {
  const api = createApi(new MemoryRoomStore());
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  for (const enrolled of [false, true]) {
    const saved = new Map<string, string>();
    const storage = { getItem: (key: string) => saved.get(key) || null, setItem: (key: string, value: string) => { saved.set(key, value); }, removeItem: (key: string) => { saved.delete(key); } };
    const client = new RoomClient({ serverUrl: 'http://test.local', storage });
    try {
      await client.connect('Last player'); if (enrolled) await client.command({ type: 'join-team', team: 'red' });
      await client.leaveLobby();
      assert.equal(client.getSnapshot().previousRoom, null); assert.equal(client.getSnapshot().resumable, false);
      assert.equal(client.getSnapshot().room, null); assert.equal(client.getSnapshot().error, ''); assert.equal(saved.size, 0);
      const reloaded = new RoomClient({ serverUrl: 'http://test.local', storage });
      try { await reloaded.resume(); assert.equal(reloaded.getSnapshot().previousRoom, null); }
      finally { reloaded.dispose(); }
    } finally { client.dispose(); }
  }
});

test('earlier leavers discard stale rejoin cards when the last player closes the room', async context => {
  const api = createApi(new MemoryRoomStore());
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  const host = new RoomClient({ serverUrl: 'http://test.local' }); const guest = new RoomClient({ serverUrl: 'http://test.local' });
  try {
    await host.connect('First out'); const code = host.getSnapshot().room!.code; await guest.connect('Last out', code);
    await host.leaveLobby(); assert.ok(host.getSnapshot().previousRoom);
    await host.checkPreviousRoom(); assert.ok(host.getSnapshot().previousRoom);
    await guest.leaveLobby(); await host.checkPreviousRoom();
    assert.equal(host.getSnapshot().previousRoom, null); assert.equal(host.getSnapshot().resumable, false);
    assert.equal(guest.getSnapshot().previousRoom, null);
  } finally { host.dispose(); guest.dispose(); }
});

test('a lost final-exit response cannot restore a rejoin card for the closed room', async context => {
  const api = createApi(new MemoryRoomStore()); let lost = false;
  context.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const response = await api(new Request(input, init));
    if (input.endsWith('/leave') && !lost) { lost = true; throw new TypeError('Lost final exit reply'); }
    return response;
  });
  const client = new RoomClient({ serverUrl: 'http://test.local' });
  try {
    await client.connect('Last out'); await client.leaveLobby();
    assert.ok(lost); assert.equal(client.getSnapshot().previousRoom, null); assert.equal(client.getSnapshot().resumable, false);
  } finally { client.dispose(); }
});


test('Jim uses his saved session after explicit exit and reload to recover hosting and stop everyone’s countdown', async context => {
  const api = createApi(new MemoryRoomStore());
  context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => api(new Request(input, init)));
  for (const enrolled of [false, true]) {
    const saved = new Map<string, string>();
    const storage = { getItem: (key: string) => saved.get(key) || null, setItem: (key: string, value: string) => { saved.set(key, value); }, removeItem: (key: string) => { saved.delete(key); } };
    const jim = new RoomClient({ serverUrl: 'http://test.local', storage }); const tom = new RoomClient({ serverUrl: 'http://test.local' });
    let returning: RoomClient | undefined;
    try {
      await jim.connect('Jim'); const original = jim.getSnapshot().room!; await tom.connect('Tom', original.code);
      if (enrolled) await jim.command({ type: 'join-team', team: 'red' });
      await jim.leaveLobby(); jim.dispose(); await tom.refresh(); assert.ok(tom.getSnapshot().room!.presence!.hostRecovery);
      returning = new RoomClient({ serverUrl: 'http://test.local', storage }); await returning.resume(); await returning.rejoin();
      const restored = returning.getSnapshot().room!;
      assert.equal(restored.youId, original.youId); assert.equal(restored.hostId, original.youId);
      assert.equal(restored.presence!.hostRecovery, null); assert.equal(restored.hostDeparture, null);
      await tom.refresh(); assert.equal(tom.getSnapshot().room!.presence!.hostRecovery, null);
      await returning.command({ type: 'set-format', bestOf: 5 }); assert.equal(returning.getSnapshot().room!.bestOf, 5);
    } finally { jim.dispose(); tom.dispose(); returning?.dispose(); }
  }
});


test('retrying a lost host-rejoin response restores the same saved host session', async context => {
  const api = createApi(new MemoryRoomStore()); let loseJoin = false;
  context.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const result = await api(new Request(input, init));
    if (loseJoin && input.endsWith('/join')) { loseJoin = false; throw new TypeError('Lost host rejoin reply'); }
    return result;
  });
  const jim = new RoomClient({ serverUrl: 'http://test.local' }); const tom = new RoomClient({ serverUrl: 'http://test.local' });
  try {
    await jim.connect('Jim'); const original = jim.getSnapshot().room!; await tom.connect('Tom', original.code);
    await jim.leaveLobby(); loseJoin = true; await jim.rejoin(); assert.equal(jim.getSnapshot().room, null);
    await jim.rejoin(); const returned = jim.getSnapshot().room!;
    assert.equal(returned.youId, original.youId); assert.equal(returned.hostId, original.hostId); assert.equal(returned.presence!.hostRecovery, null);
  } finally { jim.dispose(); tom.dispose(); }
});
