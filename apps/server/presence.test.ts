import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApi } from './api';
import { MemoryRoomStore, type RoomStore } from './store';
import { SqliteRoomStore } from './sqlite-store';
import { newRoom, type RoomCommand, type RoomState, type RoomView } from '../../packages/multiplayer/room';
import { HOST_RECOVERY_MS, ROOM_IDLE_MS, type PresenceSaveGuard } from '../../packages/multiplayer/presence';

interface Session { code: string; token: string; playerId: string }
const req = (path: string, method = 'GET', payload?: unknown, token?: string) => new Request(`http://presence.local${path}`, {
  method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
});
async function fixture(store: RoomStore = new MemoryRoomStore(), playing = false) {
  let now = 1_000_000; let serial = 0;
  let api = createApi(store, { now: () => now });
  const hosted = await (await api(req('/api/rooms', 'POST', { name: 'Host', visibility: 'public' }))).json();
  const sessions: Session[] = [hosted.credentials]; const code = hosted.credentials.code;
  for (const name of ['Ada', 'Bo', 'Cy']) sessions.push((await (await api(req(`/api/rooms/${code}/join`, 'POST', { name }))).json()).credentials);
  const view = async (session: Session) => {
    const response = await api(req(`/api/rooms/${code}`, 'GET', undefined, session.token));
    assert.equal(response.status, 200); return (await response.json()).room as RoomView;
  };
  const send = async (session: Session, command: RoomCommand, id?: string) => api(req(`/api/rooms/${code}/commands`, 'POST', {
    expectedRevision: (await store.get(code))!.revision, commandId: id || `presence-command-${++serial}`, command,
  }, session.token));
  for (let i = 0; i < sessions.length; i++) {
    assert.equal((await send(sessions[i], { type: 'join-team', team: i < 2 ? 'red' : 'blue' })).status, 200);
    if (i === 0 || i === 2) assert.equal((await send(sessions[i], { type: 'set-role', role: 'spymaster' })).status, 200);
    assert.equal((await send(sessions[i], { type: 'lock-role', locked: true })).status, 200);
  }
  if (playing) {
    assert.equal((await send(sessions[0], { type: 'start-match' })).status, 200);
    assert.equal((await send(sessions[0], { type: 'start-round' })).status, 200);
    assert.equal((await send(sessions[0], { type: 'game', action: { type: 'clue', word: 'CONNECTION', count: 2 } })).status, 200);
    const state = (await store.get(code))!; const card = state.game!.cards.find(c => c.identity === 'red')!;
    assert.equal((await send(sessions[1], { type: 'set-selection', cardIds: [card.id] })).status, 200);
  }
  return { store, code, sessions, get api() { return api; }, get now() { return now; }, setNow(value: number) { now = value; },
    replace(nextStore: RoomStore) { store = nextStore; api = createApi(store, { now: () => now }); },
    view, send, online: async (members = sessions.slice(1)) => { for (const session of members) await view(session); },
    away: async (session: Session) => api(req(`/api/rooms/${code}/presence`, 'POST', { connected: false }, session.token)),
    vote: async (voter: Session, candidate: Session, host = sessions[0]) => send(voter, { type: 'vote-host', hostId: host.playerId, playerId: candidate.playerId }),
  };
}

test('heartbeats update connection status without changing the game revision', async () => {
  const f = await fixture(); const initial = (await f.store.get(f.code))!.revision;
  f.setNow(f.now + 16000); const view = await f.view(f.sessions[1]);
  assert.equal(view.revision, initial);
  assert.deepEqual(view.presence!.onlinePlayerIds, [f.sessions[1].playerId]);
  assert.equal(view.presence!.hostRecovery!.canChoose, false);
  assert.equal(view.presence!.hostRecovery!.availableAt, 1_000_000 + HOST_RECOVERY_MS);
});

test('host recovery requires the grace period and a connected-player majority, preserving the active game', async () => {
  const f = await fixture(undefined, true); const before = (await f.store.get(f.code))!;
  await f.away(f.sessions[0]); f.setNow(f.now + HOST_RECOVERY_MS - 1); await f.online();
  assert.equal((await f.vote(f.sessions[1], f.sessions[3])).status, 409);
  f.setNow(f.now + 1); await f.online();
  const first = await f.vote(f.sessions[1], f.sessions[3]); assert.equal(first.status, 200);
  assert.equal((await first.json()).room.hostId, f.sessions[0].playerId);
  const elected = await f.vote(f.sessions[2], f.sessions[3]); assert.equal(elected.status, 200);
  const state = (await f.store.get(f.code))!;
  assert.equal(state.hostId, f.sessions[3].playerId);
  assert.deepEqual(state.game, before.game); assert.deepEqual(state.players, before.players);
  assert.deepEqual(state.selections, before.selections); assert.equal(state.stageDeadlineAt, before.stageDeadlineAt);
  const newHost = await f.view(f.sessions[3]); assert.ok(newHost.game!.cards.every(card => card.identity === null));
  assert.equal((await f.view(f.sessions[0])).hostId, f.sessions[3].playerId);
  assert.equal((await f.send(f.sessions[0], { type: 'restart-round' })).status, 403);
  assert.equal((await f.send(f.sessions[3], { type: 'restart-round' })).status, 200);
});

test('a returning host cancels an unfinished vote and starts a fresh grace period on the next departure', async () => {
  const f = await fixture(); await f.away(f.sessions[0]); f.setNow(f.now + HOST_RECOVERY_MS); await f.online();
  assert.equal((await f.vote(f.sessions[1], f.sessions[2])).status, 200);
  const returned = await f.view(f.sessions[0]);
  assert.equal(returned.hostId, f.sessions[0].playerId); assert.equal(returned.presence!.hostRecovery, null);
  assert.deepEqual((await f.store.get(f.code))!.hostVotes, {});
  await f.away(f.sessions[0]);
  assert.equal((await f.vote(f.sessions[2], f.sessions[2])).status, 409);
});

test('ties wait for agreement and changing a vote replaces the old choice', async () => {
  const f = await fixture(); await f.away(f.sessions[0]); f.setNow(f.now + HOST_RECOVERY_MS); await f.online();
  await f.vote(f.sessions[1], f.sessions[2]); await f.vote(f.sessions[2], f.sessions[1]);
  const tied = await f.view(f.sessions[3]); assert.equal(tied.hostId, f.sessions[0].playerId);
  assert.equal(tied.presence!.hostRecovery!.tallies[f.sessions[1].playerId], 1);
  assert.equal(tied.presence!.hostRecovery!.tallies[f.sessions[2].playerId], 1);
  await f.vote(f.sessions[1], f.sessions[1]);
  assert.equal((await f.store.get(f.code))!.hostId, f.sessions[1].playerId);
});

test('queued players and disconnected candidates cannot acquire hosting through voting', async () => {
  const f = await fixture(undefined, true); await f.away(f.sessions[0]);
  const queued = (await (await f.api(req(`/api/rooms/${f.code}/join`, 'POST', { name: 'Waiting' }))).json()).credentials as Session;
  f.setNow(f.now + HOST_RECOVERY_MS); await f.online();
  assert.equal((await f.vote(queued, queued)).status, 403);
  assert.equal((await f.vote(f.sessions[1], queued)).status, 400);
  await f.away(f.sessions[3]);
  assert.equal((await f.vote(f.sessions[1], f.sessions[3])).status, 400);
  assert.equal((await f.store.get(f.code))!.hostId, f.sessions[0].playerId);
});

test('a reconnect racing the decisive vote prevents host replacement atomically', async () => {
  class RacingStore extends MemoryRoomStore {
    reconnect: (() => Promise<void>) | undefined;
    override async save(room: RoomState, revision: number, guard?: PresenceSaveGuard) {
      if (guard?.hostId && this.reconnect) { const run = this.reconnect; this.reconnect = undefined; await run(); }
      return super.save(room, revision, guard);
    }
  }
  const store = new RacingStore(); const f = await fixture(store);
  await f.away(f.sessions[0]); f.setNow(f.now + HOST_RECOVERY_MS); await f.online(); await f.vote(f.sessions[1], f.sessions[2]);
  store.reconnect = () => store.setPresence(f.code, f.sessions[0].playerId, f.now, true);
  assert.equal((await f.vote(f.sessions[2], f.sessions[2])).status, 409);
  assert.equal((await store.get(f.code))!.hostId, f.sessions[0].playerId);
  assert.deepEqual((await store.get(f.code))!.hostVotes, {});
});

test('all-player inactivity ends and hides the room without client polling, and reconnection cannot revive it', async () => {
  const f = await fixture(undefined, true);
  for (const session of f.sessions) await f.away(session);
  for (let step = 1; step < 5; step++) {
    f.setNow(1_000_000 + step * 60000);
    assert.equal((await (await f.api(req('/api/rooms'))).json()).rooms.length, 1);
    assert.equal((await f.api(req(`/api/rooms/${f.code}`))).status, 401);
  }
  f.setNow(1_000_000 + ROOM_IDLE_MS); await f.api.sweepInactiveRooms();
  const ended = (await f.store.get(f.code))!;
  assert.equal(ended.endedAt, f.now); assert.equal(ended.endReason, 'inactive'); assert.equal(ended.stageDeadlineAt, null);
  assert.deepEqual((await (await f.api(req('/api/rooms'))).json()).rooms, []);
  for (const session of f.sessions) assert.equal((await f.api(req(`/api/rooms/${f.code}`, 'GET', undefined, session.token))).status, 410);
  assert.equal((await f.api(req(`/api/rooms/${f.code}/join`, 'POST', { name: 'Too late' }))).status, 410);
});

test('a player reconnecting just before expiry keeps the room alive', async () => {
  const f = await fixture(); for (const session of f.sessions) await f.away(session);
  f.setNow(f.now + ROOM_IDLE_MS - 1); await f.view(f.sessions[1]);
  f.setNow(f.now + 2); await f.api.sweepInactiveRooms();
  assert.equal((await f.store.get(f.code))!.endedAt, null);
  assert.equal((await f.view(f.sessions[1])).code, f.code);
});

test('a heartbeat racing room closure prevents an active room from ending', async () => {
  class RacingStore extends MemoryRoomStore {
    reconnect: (() => Promise<void>) | undefined;
    override async save(room: RoomState, revision: number, guard?: PresenceSaveGuard) {
      if (guard?.inactiveBefore !== undefined && this.reconnect) { const run = this.reconnect; this.reconnect = undefined; await run(); }
      return super.save(room, revision, guard);
    }
  }
  const store = new RacingStore(); const f = await fixture(store);
  for (const session of f.sessions) await f.away(session); f.setNow(f.now + ROOM_IDLE_MS);
  store.reconnect = () => store.setPresence(f.code, f.sessions[1].playerId, f.now, true);
  await f.api.sweepInactiveRooms(); assert.equal((await store.get(f.code))!.endedAt, null);
});

test('presence departure messages affect only their authenticated player', async () => {
  const f = await fixture();
  assert.equal((await f.api(req(`/api/rooms/${f.code}/presence`, 'POST', { connected: false }))).status, 401);
  const response = await f.api(req(`/api/rooms/${f.code}/presence`, 'POST', { connected: false, playerId: f.sessions[0].playerId }, f.sessions[1].token));
  assert.equal(response.status, 200);
  const presence = await f.store.getPresence(f.code); assert.equal(presence[f.sessions[0].playerId].connected, true);
  assert.equal(presence[f.sessions[1].playerId].connected, false);
});

test('legacy rooms receive a migration grace period rather than ending immediately', async () => {
  const store = new MemoryRoomStore(); const old = newRoom('OLD234', { id: 'old-host', name: 'Old host', team: null, role: 'operative', teamLocked: false, roundReady: false, tokenHash: 'old' }, 1);
  delete old.presenceStartedAt; await store.insert(old);
  const api = createApi(store, { now: () => 1_000_000 }); await api.sweepInactiveRooms();
  const migrated = (await store.get(old.code))!; assert.equal(migrated.endedAt, null); assert.equal(migrated.presenceStartedAt, 1_000_000);
});

test('SQLite preserves pending votes, host absence and room-ending deadlines across restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'field-office-presence-')); const filename = join(directory, 'rooms.sqlite');
  let store = new SqliteRoomStore(filename, resolve('drizzle'));
  try {
    const f = await fixture(store, true); await f.away(f.sessions[0]); f.setNow(f.now + HOST_RECOVERY_MS); await f.online();
    await f.vote(f.sessions[1], f.sessions[3]); const before = (await store.get(f.code))!;
    store.close(); store = new SqliteRoomStore(filename, resolve('drizzle')); f.replace(store); f.setNow(f.now + 1000);
    assert.equal((await f.vote(f.sessions[2], f.sessions[3])).status, 200);
    assert.equal((await store.get(f.code))!.hostId, f.sessions[3].playerId);
    assert.equal((await store.get(f.code))!.stageDeadlineAt, before.stageDeadlineAt);
    for (const session of f.sessions) await f.away(session);
    store.close(); store = new SqliteRoomStore(filename, resolve('drizzle')); f.replace(store); f.setNow(f.now + ROOM_IDLE_MS);
    await f.api.sweepInactiveRooms(); assert.equal((await store.get(f.code))!.endedAt, f.now);
    assert.equal((await f.api(req(`/api/rooms/${f.code}`, 'GET', undefined, f.sessions[3].token))).status, 410);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});

test('SQLite activity guards reject stale host transfers and stale idle closures', async () => {
  const store = new SqliteRoomStore(':memory:', resolve('drizzle'));
  try {
    const f = await fixture(store); const room = (await store.get(f.code))!;
    f.setNow(f.now + HOST_RECOVERY_MS); await store.setPresence(f.code, room.hostId, f.now, true);
    const transfer = { ...room, hostId: f.sessions[1].playerId, revision: room.revision + 1 };
    assert.equal(await store.save(transfer, room.revision, { hostId: room.hostId, hostAbsentBefore: f.now - HOST_RECOVERY_MS }), false);
    const ended = { ...room, endedAt: f.now, revision: room.revision + 1 };
    assert.equal(await store.save(ended, room.revision, { inactiveBefore: f.now - ROOM_IDLE_MS }), false);
    assert.equal((await store.get(f.code))!.endedAt, null);
  } finally { store.close(); }
});


test('the replacement host can remove a long-disconnected player before a round, while connected players stay protected', async () => {
  const f = await fixture(undefined, true); await f.away(f.sessions[0]); f.setNow(f.now + HOST_RECOVERY_MS); await f.online();
  await f.vote(f.sessions[1], f.sessions[1]); await f.vote(f.sessions[2], f.sessions[1]);
  const state = (await f.store.get(f.code))!; const assassin = state.game!.cards.find(c => c.identity === 'assassin')!;
  assert.equal((await f.send(f.sessions[1], { type: 'guess-selection', cardIds: [assassin.id] })).status, 200);
  assert.equal((await f.send(f.sessions[1], { type: 'next-round' })).status, 200);
  assert.equal((await f.send(f.sessions[1], { type: 'remove-player', playerId: f.sessions[2].playerId })).status, 409);
  assert.equal((await f.send(f.sessions[1], { type: 'remove-player', playerId: f.sessions[0].playerId })).status, 200);
  assert.equal((await f.api(req(`/api/rooms/${f.code}`, 'GET', undefined, f.sessions[0].token))).status, 401);
});
