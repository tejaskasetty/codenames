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
    view, send, online: async (members = sessions.slice(1)) => {
      // These clients stayed connected while the controlled clock advanced.
      // Renew all their heartbeats before evaluating a sole-player takeover.
      for (const session of members) await store.setPresence(code, session.playerId, now, true);
      for (const session of members) await view(session);
    },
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

test('all-player inactivity hides the room immediately, then ends it without client polling or revival', async () => {
  const f = await fixture(undefined, true);
  for (const session of f.sessions) await f.away(session);
  for (let step = 1; step < 5; step++) {
    f.setNow(1_000_000 + step * 60000);
    assert.equal((await (await f.api(req('/api/rooms'))).json()).rooms.length, 0);
    assert.equal((await f.store.get(f.code))!.endedAt, null);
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


test('unassigned visitors can refresh within grace, then disconnect cleanup releases their name and session', async () => {
  const f = await fixture();
  const joinVisitor = async () => (await (await f.api(req(`/api/rooms/${f.code}/join`, 'POST', { name: 'Visitor' }))).json()).credentials as Session;
  const visitor = await joinVisitor(); await f.away(visitor);
  f.setNow(f.now + 14000); await f.view(visitor); // A normal reload preserves the seat.
  await f.away(visitor); f.setNow(f.now + 15000); await f.online(); await f.api.sweepInactiveRooms();
  assert.ok(!(await f.store.get(f.code))!.players.some(p => p.id === visitor.playerId));
  assert.equal((await f.api(req(`/api/rooms/${f.code}`, 'GET', undefined, visitor.token))).status, 401);
  const replacement = await joinVisitor(); assert.notEqual(replacement.playerId, visitor.playerId);
});

test('team members keep their seats and show disconnected whether or not their role was confirmed', async () => {
  const f = await fixture(); await f.send(f.sessions[1], { type: 'lock-role', locked: false });
  await f.away(f.sessions[1]); await f.away(f.sessions[2]);
  f.setNow(f.now + 16000); const view = await f.view(f.sessions[0]);
  for (const session of [f.sessions[1], f.sessions[2]]) {
    assert.ok(view.players.some(p => p.id === session.playerId));
    assert.ok(!view.presence!.onlinePlayerIds.includes(session.playerId));
    assert.deepEqual(await (await f.api(req(`/api/rooms/${f.code}/leave`, 'POST', { releaseSeat: true }, session.token))).json(), { seatReserved: false });
    assert.ok(!(await f.store.get(f.code))!.players.some(p => p.id === session.playerId));
  }
});

test('one connected participant becomes host automatically after sixty seconds without changing seats or roles', async () => {
  const f = await fixture(); const before = (await f.store.get(f.code))!;
  for (const session of [f.sessions[0], f.sessions[2], f.sessions[3]]) await f.away(session);
  f.setNow(f.now + HOST_RECOVERY_MS - 1); const countdown = await f.view(f.sessions[1]);
  assert.equal(countdown.hostId, f.sessions[0].playerId); assert.equal(countdown.presence!.hostRecovery!.canChoose, false);
  f.setNow(f.now + 1); await f.api.sweepInactiveRooms(); const after = await f.view(f.sessions[1]);
  assert.equal(after.hostId, f.sessions[1].playerId); assert.equal(after.presence!.hostRecovery, null);
  assert.deepEqual(after.players.map(p => [p.id, p.team, p.role, p.roundReady]), before.players.map(p => [p.id, p.team, p.role, p.roundReady]));
  assert.equal((await f.view(f.sessions[0])).hostId, f.sessions[1].playerId);
});

test('host reconnect at the countdown boundary is applied before automatic host recovery', async () => {
  const f = await fixture(); await f.away(f.sessions[0]);
  f.setNow(f.now + HOST_RECOVERY_MS - 1); await f.view(f.sessions[1]);
  f.setNow(f.now + 1); const returned = await f.view(f.sessions[0]);
  assert.equal(returned.hostId, f.sessions[0].playerId); assert.equal(returned.presence!.hostRecovery, null);
});

test('a reconnect racing unassigned cleanup keeps the visitor in the room', async () => {
  class RacingStore extends MemoryRoomStore {
    reconnect: (() => Promise<void>) | undefined;
    override async save(room: RoomState, revision: number, guard?: PresenceSaveGuard) {
      if (guard?.removedPlayers && this.reconnect) { const run = this.reconnect; this.reconnect = undefined; await run(); }
      return super.save(room, revision, guard);
    }
  }
  const store = new RacingStore(); const f = await fixture(store);
  const visitor = (await (await f.api(req(`/api/rooms/${f.code}/join`, 'POST', { name: 'Racing visitor' }))).json()).credentials as Session;
  await f.away(visitor); f.setNow(f.now + 15000);
  store.reconnect = () => store.setPresence(f.code, visitor.playerId, f.now, true);
  await f.api.sweepInactiveRooms(); assert.ok((await store.get(f.code))!.players.some(p => p.id === visitor.playerId));
});

test('SQLite cleanup checks the removed player heartbeat atomically', async () => {
  const store = new SqliteRoomStore(':memory:', resolve('drizzle'));
  try {
    const f = await fixture(store); const before = (await store.get(f.code))!;
    f.setNow(f.now + 15000); await store.setPresence(f.code, f.sessions[1].playerId, f.now, true);
    const removal = { ...before, players: before.players.filter(p => p.id !== f.sessions[1].playerId), revision: before.revision + 1 };
    assert.equal(await store.save(removal, before.revision, { removedPlayers: { ids: [f.sessions[1].playerId], absentBefore: f.now - 15000 } }), false);
    assert.equal((await store.get(f.code))!.players.length, 4);
  } finally { store.close(); }
});

test('team deselection is an authenticated absolute choice and duplicate delivery cannot put the player back', async () => {
  const f = await fixture(); const before = (await f.store.get(f.code))!;
  assert.equal((await f.send(f.sessions[1], { type: 'leave-team' }, 'same-deselect-command')).status, 200);
  assert.equal((await f.send(f.sessions[1], { type: 'leave-team' }, 'same-deselect-command')).status, 200);
  const after = (await f.store.get(f.code))!; assert.equal(after.revision, before.revision + 1);
  assert.equal(after.players[1].team, null); assert.equal(after.players[1].roundReady, false);
  assert.deepEqual(after.players[0], before.players[0]);
  assert.deepEqual(await (await f.api(req(`/api/rooms/${f.code}/leave`, 'POST', undefined, f.sessions[1].token))).json(), { seatReserved: false });
});


test('an explicit host exit announces the departure and prevents voting or takeover until the countdown ends', async () => {
  const f = await fixture();
  assert.equal((await f.api(req(`/api/rooms/${f.code}/leave`, 'POST', { releaseSeat: true }, f.sessions[0].token))).status, 200);
  const announced = await f.view(f.sessions[1]);
  assert.equal(announced.hostDeparture!.name, 'Host'); assert.equal(announced.hostDeparture!.reason, 'left');
  assert.ok(!announced.players.some(p => p.id === f.sessions[0].playerId));
  assert.equal(announced.hostId, f.sessions[0].playerId); assert.equal(announced.presence!.hostRecovery!.availableAt, f.now + HOST_RECOVERY_MS);
  assert.equal((await f.vote(f.sessions[1], f.sessions[2])).status, 409);
  f.setNow(f.now + HOST_RECOVERY_MS - 1); await f.online();
  assert.equal((await f.vote(f.sessions[1], f.sessions[2])).status, 409);
  f.setNow(f.now + 1); await f.online();
  assert.equal((await f.view(f.sessions[1])).presence!.hostRecovery!.canChoose, true);
  assert.equal((await f.vote(f.sessions[1], f.sessions[2])).status, 200);
  assert.equal((await f.store.get(f.code))!.hostId, f.sessions[0].playerId);
  assert.equal((await f.vote(f.sessions[3], f.sessions[2])).status, 200);
  const elected = (await f.store.get(f.code))!;
  assert.equal(elected.hostId, f.sessions[2].playerId); assert.equal(elected.hostDeparture, null);
});

test('an explicit host exit waits the entire countdown before defaulting to the sole remaining participant', async () => {
  const f = await fixture();
  await f.api(req(`/api/rooms/${f.code}/leave`, 'POST', { releaseSeat: true }, f.sessions[0].token));
  await f.away(f.sessions[2]); await f.away(f.sessions[3]);
  f.setNow(f.now + HOST_RECOVERY_MS - 1); const pending = await f.view(f.sessions[1]);
  assert.equal(pending.hostId, f.sessions[0].playerId);
  f.setNow(f.now + 1); await f.api.sweepInactiveRooms();
  assert.equal((await f.store.get(f.code))!.hostId, f.sessions[1].playerId);
});


test('a late in-flight heartbeat cannot cancel an exited host’s vacancy countdown', async () => {
  const f = await fixture();
  await f.api(req(`/api/rooms/${f.code}/leave`, 'POST', { releaseSeat: true }, f.sessions[0].token));
  // Simulate an already-authenticated poll finishing after its seat was removed.
  f.setNow(f.now + 5000); await f.store.setPresence(f.code, f.sessions[0].playerId, f.now, true);
  const view = await f.view(f.sessions[1]);
  assert.equal(view.hostDeparture!.reason, 'left'); assert.ok(view.presence!.hostRecovery);
  f.setNow(1_000_000 + HOST_RECOVERY_MS); await f.online();
  await f.vote(f.sessions[1], f.sessions[2]); await f.vote(f.sessions[3], f.sessions[2]);
  assert.equal((await f.store.get(f.code))!.hostId, f.sessions[2].playerId);
});


test('the exited host reclaims their original identity with their saved session and cancels the countdown', async () => {
  const f = await fixture(); const host = f.sessions[0];
  await f.api(req(`/api/rooms/${f.code}/leave`, 'POST', { releaseSeat: true }, host.token));
  const waiting = await f.view(f.sessions[1]);
  assert.ok(waiting.presence!.hostRecovery); assert.equal('hostReturnSession' in waiting, false);
  f.setNow(f.now + 10000);
  const response = await f.api(req(`/api/rooms/${f.code}/join`, 'POST', { name: 'Host' }, host.token));
  assert.equal(response.status, 201); const returned = await response.json();
  assert.equal(returned.credentials.playerId, host.playerId); assert.equal(returned.room.hostId, host.playerId);
  assert.equal(returned.room.presence.hostRecovery, null); assert.equal(returned.room.hostDeparture, null);
  assert.equal('hostReturnSession' in returned.room, false); assert.equal(returned.credentials.token, host.token);
  assert.equal((await f.view(f.sessions[1])).presence!.hostRecovery, null);
  assert.equal((await f.store.get(f.code))!.hostReturnSession, null);
});

test('an authenticated host return cancels a pending vote and restores fixed pre-round team and role', async () => {
  const f = await fixture(); await f.send(f.sessions[0], { type: 'start-match' });
  const original = (await f.store.get(f.code))!.players[0];
  await f.api(req(`/api/rooms/${f.code}/leave`, 'POST', { releaseSeat: true }, f.sessions[0].token));
  f.setNow(f.now + HOST_RECOVERY_MS); await f.online(); await f.vote(f.sessions[1], f.sessions[2]);
  const response = await f.api(req(`/api/rooms/${f.code}/join`, 'POST', { name: 'Host' }, f.sessions[0].token));
  assert.equal(response.status, 201); const returned = await response.json();
  const restored = returned.room.players.find((p: {id:string}) => p.id === original.id);
  assert.equal(returned.room.hostId, original.id); assert.equal(restored.team, original.team);
  assert.equal(restored.role, original.role); assert.equal(restored.roundReady, original.roundReady);
  assert.equal(returned.room.presence.hostRecovery, null); assert.deepEqual((await f.store.get(f.code))!.hostVotes, {});
});

test('a matching display name without the former host session cannot reclaim hosting', async () => {
  const f = await fixture(); await f.api(req(`/api/rooms/${f.code}/leave`, 'POST', { releaseSeat: true }, f.sessions[0].token));
  const response = await f.api(req(`/api/rooms/${f.code}/join`, 'POST', { name: 'Host' }, f.sessions[1].token));
  assert.equal(response.status, 201); const stranger = await response.json();
  assert.notEqual(stranger.credentials.playerId, f.sessions[0].playerId); assert.equal(stranger.room.hostId, f.sessions[0].playerId);
  assert.ok(stranger.room.presence.hostRecovery); assert.equal('hostReturnSession' in stranger.room, false);
});

test('return after a replacement is elected does not take hosting back', async () => {
  const f = await fixture(); await f.api(req(`/api/rooms/${f.code}/leave`, 'POST', { releaseSeat: true }, f.sessions[0].token));
  f.setNow(f.now + HOST_RECOVERY_MS); await f.online();
  await f.vote(f.sessions[1], f.sessions[2]); await f.vote(f.sessions[3], f.sessions[2]);
  const returned = await (await f.api(req(`/api/rooms/${f.code}/join`, 'POST', { name: 'Host' }, f.sessions[0].token))).json();
  assert.equal(returned.room.hostId, f.sessions[2].playerId); assert.notEqual(returned.credentials.playerId, f.sessions[0].playerId);
});
