import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApi } from './api';
import { MemoryRoomStore } from './store';
import { SqliteRoomStore } from './sqlite-store';
import { applyRoomCommand, joinRoom, newRoom, type RoomCommand, type RoomPlayer, type RoomView } from '../../packages/multiplayer/room';
import type { RoomStore } from './store';

interface Session { code: string; token: string; playerId: string }
const request = (path: string, method = 'GET', payload?: unknown, token?: string) => new Request(`http://test.local${path}`, {
  method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  ...(payload ? { body: JSON.stringify(payload) } : {}),
});

async function timedFixture(store: RoomStore = new MemoryRoomStore(), timerMode: 'soft' | 'strict' = 'strict') {
  let now = 1000000;
  const tokens = ['1', '2', '3', '4'].map(n => n.repeat(64));
  const players: RoomPlayer[] = await Promise.all(tokens.map(async (token, i) => ({
    id: `timer-player-${i}`, name: `Timer ${i}`, team: null, role: 'operative' as const,
    teamLocked: false, roundReady: false,
    tokenHash: Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex'),
  })));
  let room = newRoom('TMR234', players[0], now);
  room = applyRoomCommand(room, players[0].id, { type: 'set-time-limits', clueSeconds: 90, guessSeconds: 120, timerMode }, now);
  for (const player of players.slice(1)) room = joinRoom(room, player);
  for (let i = 0; i < players.length; i++) {
    room = applyRoomCommand(room, players[i].id, { type: 'set-team', team: i < 2 ? 'red' : 'blue' }, now);
    room = applyRoomCommand(room, players[i].id, { type: 'lock-team', locked: true }, now);
  }
  room = applyRoomCommand(room, players[0].id, { type: 'start-match' }, now);
  for (const i of [0, 2]) room = applyRoomCommand(room, players[i].id, { type: 'set-role', role: 'spymaster' }, now);
  for (const player of players) room = applyRoomCommand(room, player.id, { type: 'lock-role', locked: true }, now);
  room = applyRoomCommand(room, players[0].id, { type: 'start-round' }, now);
  assert.equal(await store.insert(room), true);
  return { store, tokens, room, setNow: (value: number) => { now = value; }, api: createApi(store, { now: () => now }) };
}

test('independent polls share a deadline and concurrent expiry advances the turn exactly once', async () => {
  const f = await timedFixture();
  const first = await f.api(request('/api/rooms/TMR234', 'GET', undefined, f.tokens[1]));
  const firstRoom = (await first.json()).room;
  assert.equal(firstRoom.stageDeadlineAt, 1090000); assert.equal(firstRoom.serverNow, 1000000);
  f.setNow(1090000);
  const responses = await Promise.all(f.tokens.map(token => f.api(request('/api/rooms/TMR234', 'GET', undefined, token))));
  const snapshots = await Promise.all(responses.map(async r => { assert.equal(r.status, 200); return (await r.json()).room; }));
  for (const room of snapshots) {
    assert.equal(room.game.activeTeam, 'blue'); assert.equal(room.stageDeadlineAt, 1180000);
    assert.equal(room.revision, f.room.revision + 1); assert.equal(room.game.history.filter((e: {kind:string}) => e.kind === 'timeout').length, 1);
  }
  assert.ok(snapshots[1].game.cards.every((c: {identity:unknown}) => c.identity === null));
});

test('late clues and guesses are rejected server-side, even without a prior countdown poll', async () => {
  const f = await timedFixture();
  f.setNow(1090000);
  const lateClue = await f.api(request('/api/rooms/TMR234/commands', 'POST', {
    expectedRevision: f.room.revision, commandId: 'late-clue-at-deadline', command: { type: 'game', action: { type: 'clue', word: 'TIMETEST', count: 2 } },
  }, f.tokens[0]));
  assert.equal(lateClue.status, 409); assert.equal((await lateClue.json()).room.game.activeTeam, 'blue');
  const g = await timedFixture();
  const clueResponse = await g.api(request('/api/rooms/TMR234/commands', 'POST', {
    expectedRevision: g.room.revision, commandId: 'timed-valid-clue', command: { type: 'game', action: { type: 'clue', word: 'TIMETEST', count: 2 } },
  }, g.tokens[0]));
  const clue = (await clueResponse.json()).room; assert.equal(clue.stageDeadlineAt, 1120000);
  g.setNow(1120000);
  const lateGuess = await g.api(request('/api/rooms/TMR234/commands', 'POST', {
    expectedRevision: clue.revision, commandId: 'late-guess-at-deadline', command: { type: 'guess-selection', cardIds: ['card-0'] },
  }, g.tokens[1]));
  assert.equal(lateGuess.status, 409);
  const after = (await lateGuess.json()).room;
  assert.equal(after.game.guessBank.red, 2); assert.ok(after.game.cards.every((c: {revealed:boolean}) => !c.revealed));
  assert.deepEqual(after.selections, {});
});

test('SQLite restart preserves the deadline and returning clients cannot reset it', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'field-office-clock-'));
  const filename = join(directory, 'rooms.sqlite');
  let store = new SqliteRoomStore(filename, resolve('drizzle'));
  try {
    const f = await timedFixture(store);
    store.close(); store = new SqliteRoomStore(filename, resolve('drizzle'));
    let now = 1089999;
    const restarted = createApi(store, { now: () => now });
    const response = await restarted(request('/api/rooms/TMR234', 'GET', undefined, f.tokens[1]));
    assert.equal((await response.json()).room.stageDeadlineAt, 1090000);
    now = 1090000;
    const expired = await restarted(request('/api/rooms/TMR234', 'GET', undefined, f.tokens[1]));
    assert.equal((await expired.json()).room.game.activeTeam, 'blue');
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});

test('five independent player sessions share a room, enforce permissions, and record a round once', async () => {
  const api = createApi(new MemoryRoomStore());
  const hostedResponse = await api(request('/api/rooms', 'POST', { name: 'Alex' }));
  assert.equal(hostedResponse.status, 201);
  const hosted = await hostedResponse.json() as { credentials: Session; room: RoomView };
  const host = hosted.credentials; const code = host.code;
  assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  assert.equal(hosted.room.hostId, host.playerId);
  assert.ok(!JSON.stringify(hosted.room).includes(host.token));
  const sessions: Session[] = [host];
  for (const name of ['Sam', 'Taylor', 'Jordan', 'Casey']) {
    const response = await api(request(`/api/rooms/${code}/join`, 'POST', { name }));
    assert.equal(response.status, 201); sessions.push((await response.json()).credentials);
  }
  const view = async (session: Session) => (await (await api(request(`/api/rooms/${code}`, 'GET', undefined, session.token))).json()).room as RoomView;
  let counter = 0;
  const command = async (session: Session, action: RoomCommand) => {
    const room = await view(session);
    return api(request(`/api/rooms/${code}/commands`, 'POST', { command: action, expectedRevision: room.revision, commandId: `test-command-${++counter}` }, session.token));
  };
  assert.equal((await api(request(`/api/rooms/${code}`))).status, 401);
  assert.equal((await api(request(`/api/rooms/${code}`, 'GET', undefined, 'a'.repeat(64)))).status, 401);
  assert.equal((await command(sessions[1], { type: 'set-format', bestOf: 1 })).status, 403);
  assert.equal((await command(host, { type: 'set-format', bestOf: 1 })).status, 200);
  for (let i = 0; i < sessions.length; i++) {
    assert.equal((await command(sessions[i], { type: 'set-team', team: i < 2 || i === 4 ? 'red' : 'blue' })).status, 200);
    assert.equal((await command(sessions[i], { type: 'lock-team', locked: true })).status, 200);
  }
  assert.equal((await view(host)).players.length, 5);
  assert.equal((await command(sessions[1], { type: 'start-match' })).status, 403);
  assert.equal((await command(host, { type: 'start-match' })).status, 200);
  assert.equal((await command(sessions[1], { type: 'set-team', team: 'blue' })).status, 409);
  const lateResponse = await api(request(`/api/rooms/${code}/join`, 'POST', { name: 'Late guest' }));
  assert.equal(lateResponse.status, 201);
  const late = (await lateResponse.json()).credentials as Session;
  assert.equal((await view(late)).game, null);
  assert.equal((await command(host, { type: 'set-role', role: 'spymaster' })).status, 200);
  assert.equal((await command(sessions[2], { type: 'set-role', role: 'spymaster' })).status, 200);
  for (const session of sessions) assert.equal((await command(session, { type: 'lock-role', locked: true })).status, 200);
  assert.equal((await command(host, { type: 'start-round' })).status, 200);
  const spy = await view(host); const operative = await view(sessions[1]);
  assert.equal((await command(late, { type: 'set-team', team: 'red' })).status, 200);
  assert.equal((await command(late, { type: 'lock-team', locked: true })).status, 200);
  assert.equal((await command(late, { type: 'guess-selection', cardIds: ['card-0'] })).status, 403);
  assert.equal((await command(sessions[1], { type: 'approve-player', playerId: late.playerId })).status, 403);
  assert.equal((await command(host, { type: 'approve-player', playerId: late.playerId })).status, 200);
  assert.equal((await view(late)).game, null);
  assert.equal((await view(host)).players.length, 5);
  assert.equal(spy.game!.cards.length, 25); assert.ok(spy.game!.cards.every(c => c.identity !== null));
  assert.ok(operative.game!.cards.every(c => c.identity === null));
  assert.ok(!JSON.stringify(operative).includes('tokenHash'));
  // Caller-supplied role hints cannot turn an operative into a spymaster.
  const hinted = await api(request(`/api/rooms/${code}?role=spymaster`, 'GET', undefined, sessions[1].token));
  assert.ok((await hinted.json()).room.game.cards.every((c: {identity:unknown}) => c.identity === null));
  assert.equal((await command(sessions[1], { type: 'game', action: { type: 'clue', word: 'CONNECTION', count: 2 } })).status, 400);
  assert.equal((await command(host, { type: 'game', action: { type: 'clue', word: 'CONNECTION', count: 2 } })).status, 200);
  const nominationRevision = (await view(sessions[1])).revision;
  const nominatedCard = spy.game!.cards.find(c => c.identity === 'red')!.id;
  const nominations = await Promise.all([sessions[1], sessions[4]].map((session, i) => api(request(`/api/rooms/${code}/commands`, 'POST', {
    expectedRevision: nominationRevision, commandId: `concurrent-selection-${i}`, command: { type: 'set-selection', cardIds: [nominatedCard] },
  }, session.token))));
  assert.deepEqual(nominations.map(r => r.status), [200, 200]);
  const shared = await view(host);
  assert.deepEqual(shared.selections[sessions[1].playerId], [nominatedCard]);
  assert.deepEqual(shared.selections[sessions[4].playerId], [nominatedCard]);
  assert.deepEqual((await view(sessions[2])).selections, {});
  assert.equal(shared.game!.guessesRemaining, 2);
  const before = await view(sessions[1]);
  const assassin = spy.game!.cards.find(c => c.identity === 'assassin')!;
  const other = spy.game!.cards.find(c => c.identity === 'red')!;
  const payload = { command: { type: 'guess-selection', cardIds: [assassin.id, other.id] }, expectedRevision: before.revision, commandId: 'same-guess-command' };
  const reveal = await api(request(`/api/rooms/${code}/commands`, 'POST', payload, sessions[1].token));
  assert.equal(reveal.status, 200);
  const after = (await reveal.json()).room as RoomView;
  assert.equal(after.phase, 'complete'); assert.equal(after.matchWinner, 'blue');
  assert.deepEqual(after.score, { red: 0, blue: 1 }); assert.equal(after.results.length, 1); assert.deepEqual(after.selections, {});
  assert.equal(after.game!.cards.find(c => c.id === other.id)!.revealed, false);
  const duplicate = await api(request(`/api/rooms/${code}/commands`, 'POST', payload, sessions[1].token));
  assert.equal(duplicate.status, 200); assert.equal((await duplicate.json()).room.score.blue, 1);
  assert.equal((await view(host)).players.length, 6);
  assert.equal((await view(late)).game!.phase, 'finished');
  assert.deepEqual((await view(host)).queue, []);
  const reconnected = await view(sessions[2]); assert.equal(reconnected.youId, sessions[2].playerId); assert.equal(reconnected.results.length, 1);
  assert.equal((await command(sessions[2], { type: 'new-match' })).status, 403);
  assert.equal((await command(host, { type: 'new-match' })).status, 200);
  assert.deepEqual((await view(host)).score, { red: 0, blue: 0 });
});

test('stale concurrent commands cannot overwrite a newer room state', async () => {
  const api = createApi(new MemoryRoomStore());
  const hosted = await (await api(request('/api/rooms', 'POST', { name: 'Host' }))).json();
  const { code, token } = hosted.credentials;
  const base = { expectedRevision: hosted.room.revision };
  const responses = await Promise.all([
    api(request(`/api/rooms/${code}/commands`, 'POST', { ...base, commandId: 'format-command-one', command: { type: 'set-format', bestOf: 5 } }, token)),
    api(request(`/api/rooms/${code}/commands`, 'POST', { ...base, commandId: 'format-command-two', command: { type: 'set-format', bestOf: 7 } }, token)),
  ]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
});

test('personal team choices tolerate unrelated lobby updates while still enforcing a lock', async () => {
  const api = createApi(new MemoryRoomStore());
  const hosted = await (await api(request('/api/rooms', 'POST', { name: 'Host' }))).json();
  const { code, token } = hosted.credentials;
  await api(request(`/api/rooms/${code}/join`, 'POST', { name: 'Guest' }));
  const choice = { expectedRevision: 1, commandId: 'personal-team-choice', command: { type: 'set-team', team: 'red' } };
  assert.equal((await api(request(`/api/rooms/${code}/commands`, 'POST', choice, token))).status, 200);
  assert.equal((await api(request(`/api/rooms/${code}/commands`, 'POST', { ...choice, commandId: 'personal-team-lock', command: { type: 'lock-team', locked: true } }, token))).status, 200);
  assert.equal((await api(request(`/api/rooms/${code}/commands`, 'POST', { ...choice, commandId: 'personal-team-change', command: { type: 'set-team', team: 'blue' } }, token))).status, 400);
});

test('LAN room sessions persist in SQLite across server restarts', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'field-office-rooms-'));
  const filename = join(directory, 'rooms.sqlite'); const migrations = resolve('drizzle');
  let store = new SqliteRoomStore(filename, migrations);
  try {
    const api = createApi(store);
    const hosted = await (await api(request('/api/rooms', 'POST', { name: 'Persistent host' }))).json();
    store.close(); store = new SqliteRoomStore(filename, migrations);
    const restored = await createApi(store)(request(`/api/rooms/${hosted.credentials.code}`, 'GET', undefined, hosted.credentials.token));
    assert.equal(restored.status, 200);
    assert.equal((await restored.json()).room.players[0].name, 'Persistent host');
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});


test('independent lobby sessions keep chosen roles through start and can swap only before the round', async () => {
  const api = createApi(new MemoryRoomStore());
  const hosted = await (await api(request('/api/rooms', 'POST', { name: 'Role host' }))).json();
  const sessions: Session[] = [hosted.credentials]; const code = hosted.credentials.code;
  for (const name of ['Red guest', 'Blue spy', 'Blue guest']) {
    sessions.push((await (await api(request(`/api/rooms/${code}/join`, 'POST', { name }))).json()).credentials);
  }
  const view = async (s: Session) => (await (await api(request(`/api/rooms/${code}`, 'GET', undefined, s.token))).json()).room as RoomView;
  let serial = 0;
  const send = async (s: Session, command: RoomCommand, revision?: number) => api(request(`/api/rooms/${code}/commands`, 'POST', {
    command, expectedRevision: revision ?? (await view(s)).revision, commandId: `lobby-role-command-${++serial}`,
  }, s.token));
  for (let i = 0; i < sessions.length; i++) {
    assert.equal((await send(sessions[i], { type: 'set-team', team: i < 2 ? 'red' : 'blue' })).status, 200);
    assert.equal((await send(sessions[i], { type: 'lock-team', locked: true })).status, 200);
  }
  const revision = (await view(sessions[0])).revision;
  const race = await Promise.all(sessions.slice(0, 2).map(s => send(s, { type: 'set-role', role: 'spymaster' }, revision)));
  assert.deepEqual(race.map(r => r.status).sort(), [200, 400]);
  assert.equal((await send(sessions[2], { type: 'set-role', role: 'spymaster' })).status, 200);
  for (const s of sessions) assert.equal((await send(s, { type: 'lock-role', locked: true })).status, 200);
  const chosen = (await view(sessions[0])).players;
  assert.equal((await send(sessions[0], { type: 'start-match' })).status, 200);
  for (const s of sessions) {
    const room = await view(s); assert.deepEqual(room.players, chosen); assert.equal(room.phase, 'roles');
  }
  const oldSpy = sessions.find(s => chosen.find(p => p.id === s.playerId)?.team === 'red' && chosen.find(p => p.id === s.playerId)?.role === 'spymaster')!;
  const newSpy = sessions.slice(0, 2).find(s => s.playerId !== oldSpy.playerId)!;
  assert.equal((await send(oldSpy, { type: 'set-role', role: 'operative' })).status, 200);
  assert.equal((await send(newSpy, { type: 'set-role', role: 'spymaster' })).status, 200);
  assert.equal((await send(sessions[0], { type: 'start-round' })).status, 400);
  for (const s of [oldSpy, newSpy]) assert.equal((await send(s, { type: 'lock-role', locked: true })).status, 200);
  assert.equal((await send(sessions[0], { type: 'start-round' })).status, 200);
  assert.ok((await view(oldSpy)).game!.cards.every(c => c.identity === null));
  assert.ok((await view(newSpy)).game!.cards.every(c => c.identity !== null));
  assert.equal((await send(oldSpy, { type: 'set-role', role: 'spymaster' })).status, 409);
});


test('team-area joins rebase atomically and affect only the authenticated player', async () => {
  const api = createApi(new MemoryRoomStore());
  const host = (await (await api(request('/api/rooms', 'POST', { name: 'Area host' }))).json()).credentials as Session;
  const guest = (await (await api(request(`/api/rooms/${host.code}/join`, 'POST', { name: 'Area guest' }))).json()).credentials as Session;
  const join = (s: Session, team: 'red' | 'blue', commandId: string) => api(request(`/api/rooms/${host.code}/commands`, 'POST', {
    expectedRevision: 1, commandId, command: { type: 'join-team', team, playerId: host.playerId },
  }, s.token));
  const responses = await Promise.all([join(host, 'red', 'area-host-join'), join(guest, 'blue', 'area-guest-join')]);
  assert.deepEqual(responses.map(r => r.status), [200, 200]);
  const room = (await (await api(request(`/api/rooms/${host.code}`, 'GET', undefined, host.token))).json()).room as RoomView;
  assert.equal(room.players.find(p => p.id === host.playerId)!.team, 'red');
  assert.equal(room.players.find(p => p.id === guest.playerId)!.team, 'blue');
  assert.ok(room.players.every(p => p.teamLocked)); assert.equal(room.players.length, 2);
  assert.equal((await join(guest, 'red', 'area-switch-team')).status, 200);
  const final = (await (await api(request(`/api/rooms/${host.code}`, 'GET', undefined, host.token))).json()).room as RoomView;
  assert.equal(final.players.length, 2); assert.ok(final.players.every(p => p.team === 'red' && p.teamLocked));
});

test('public discovery omits private, legacy, expired and full rooms and exposes only summaries', async () => {
  const store = new MemoryRoomStore(); const now = 1000000;
  const api = createApi(store, { now: () => now });
  const privateRoom = await (await api(request('/api/rooms', 'POST', { name: 'Private host' }))).json();
  const publicRoom = await (await api(request('/api/rooms', 'POST', { name: 'Public host', visibility: 'public' }))).json();
  assert.equal(privateRoom.room.visibility, 'private'); assert.equal(publicRoom.room.visibility, 'public');
  const host: RoomPlayer = { id: 'legacy-host', name: 'Legacy', team: null, role: 'operative', teamLocked: false, roundReady: false, tokenHash: 'secret-hash' };
  const legacy = newRoom('LEG234', host, now); delete (legacy as Partial<typeof legacy>).visibility;
  const expired = newRoom('EXP234', host, now - 86400001, 'public');
  const full = newRoom('FUL234', host, now, 'public'); full.players = Array.from({ length: 40 }, (_, i) => ({ ...host, id: `full-${i}` }));
  for (const room of [legacy, expired, full]) await store.insert(room);
  const response = await api(request('/api/rooms'));
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  const listed = (await response.json()).rooms;
  assert.deepEqual(listed, [{ code: publicRoom.room.code, hostName: 'Public host', playerCount: 1, phase: 'lobby', bestOf: 3, round: 1 }]);
  assert.equal((await api(request(`/api/rooms/${publicRoom.room.code}`))).status, 401);
  assert.ok(!JSON.stringify(listed).includes(publicRoom.credentials.token));
  const joined = await api(request(`/api/rooms/${privateRoom.room.code}/join`, 'POST', { name: 'Invited guest' }));
  assert.equal(joined.status, 201); assert.equal((await joined.json()).room.visibility, 'private');
  assert.equal((await api(request('/api/rooms', 'POST', { name: 'Invalid', visibility: 'friends' }))).status, 400);
});

test('only the host changes visibility, including during play, and discovered arrivals still wait', async () => {
  const f = await timedFixture();
  let serial = 0;
  const send = async (token: string, visibility: unknown) => {
    const current = (await (await f.api(request('/api/rooms/TMR234', 'GET', undefined, token))).json()).room;
    return f.api(request('/api/rooms/TMR234/commands', 'POST', {
      commandId: `visibility-command-${++serial}`, expectedRevision: current.revision, command: { type: 'set-visibility', visibility },
    }, token));
  };
  assert.equal((await send(f.tokens[1], 'public')).status, 403);
  assert.equal((await send(f.tokens[0], 'invalid')).status, 400);
  assert.equal((await send(f.tokens[0], 'public')).status, 200);
  const listed = (await (await f.api(request('/api/rooms'))).json()).rooms;
  assert.deepEqual(listed, [{ code: 'TMR234', hostName: 'Timer 0', playerCount: 4, phase: 'playing', bestOf: 3, round: 1 }]);
  const joined = await (await f.api(request('/api/rooms/TMR234/join', 'POST', { name: 'Discovered guest' }))).json();
  assert.equal(joined.room.game, null); assert.equal(joined.room.queue.length, 1); assert.equal(joined.room.players.length, 4);
  assert.equal((await send(joined.credentials.token, 'private')).status, 403);
  assert.equal((await send(f.tokens[0], 'private')).status, 200);
  assert.deepEqual((await (await f.api(request('/api/rooms'))).json()).rooms, []);
  assert.equal((await f.api(request('/api/rooms/TMR234', 'GET', undefined, joined.credentials.token))).status, 200);
});

test('SQLite discovery and visibility survive restart while legacy rooms remain unlisted', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'field-office-discovery-')); const filename = join(directory, 'rooms.sqlite');
  let store = new SqliteRoomStore(filename, resolve('drizzle')); let now = 1000000;
  try {
    const api = createApi(store, { now: () => now });
    const hosted = await (await api(request('/api/rooms', 'POST', { name: 'Persistent public', visibility: 'public' }))).json();
    const legacy = await store.get(hosted.room.code); assert.ok(legacy);
    legacy.code = 'OLD234'; delete (legacy as Partial<typeof legacy>).visibility; await store.insert(legacy);
    store.close(); store = new SqliteRoomStore(filename, resolve('drizzle'));
    const restarted = createApi(store, { now: () => now });
    assert.deepEqual((await (await restarted(request('/api/rooms'))).json()).rooms.map((r: { code: string }) => r.code), [hosted.room.code]);
    const restored = await restarted(request(`/api/rooms/${hosted.room.code}`, 'GET', undefined, hosted.credentials.token));
    assert.equal((await restored.json()).room.visibility, 'public');
    const old = await restarted(request('/api/rooms/OLD234', 'GET', undefined, hosted.credentials.token));
    assert.equal((await old.json()).room.visibility, 'private');
    now += 86400000;
    assert.deepEqual((await (await restarted(request('/api/rooms'))).json()).rooms, []);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});

test('public directories are isolated to a room server', async () => {
  const first = createApi(new MemoryRoomStore()); const second = createApi(new MemoryRoomStore());
  await first(request('/api/rooms', 'POST', { name: 'LAN host', visibility: 'public' }));
  assert.equal((await (await first(request('/api/rooms'))).json()).rooms.length, 1);
  assert.deepEqual((await (await second(request('/api/rooms'))).json()).rooms, []);
});

test('soft timer polls and server restart preserve overdue stages and accept late actions', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'field-office-soft-')); const filename = join(directory, 'rooms.sqlite');
  let store = new SqliteRoomStore(filename, resolve('drizzle'));
  try {
    const f = await timedFixture(store, 'soft');
    store.close(); store = new SqliteRoomStore(filename, resolve('drizzle'));
    let now = 1090001; const api = createApi(store, { now: () => now }); let serial = 0;
    const view = async (token = f.tokens[0]) => (await (await api(request('/api/rooms/TMR234', 'GET', undefined, token))).json()).room as RoomView;
    const send = async (token: string, command: RoomCommand) => api(request('/api/rooms/TMR234/commands', 'POST', {
      command, expectedRevision: (await view(token)).revision, commandId: `soft-api-command-${++serial}`,
    }, token));
    const overdue = await view();
    assert.equal(overdue.timerMode, 'soft'); assert.equal(overdue.game!.activeTeam, 'red'); assert.equal(overdue.game!.phase, 'clue');
    assert.equal(overdue.stageDeadlineAt, 1090000); assert.equal(overdue.revision, f.room.revision);
    assert.equal((await send(f.tokens[0], { type: 'game', action: { type: 'clue', word: 'TIMETEST', count: 2 } })).status, 200);
    const clue = await view(); assert.equal(clue.stageDeadlineAt, now + 120000);
    now += 120001;
    const card = clue.game!.cards.find(c => c.identity === 'red')!;
    assert.equal((await send(f.tokens[1], { type: 'set-selection', cardIds: [card.id] })).status, 200);
    assert.deepEqual((await view(f.tokens[1])).selections[f.room.players[1].id], [card.id]);
    assert.equal((await send(f.tokens[1], { type: 'guess-selection', cardIds: [card.id] })).status, 200);
    assert.equal((await view()).stageDeadlineAt, clue.stageDeadlineAt);
    assert.equal((await send(f.tokens[1], { type: 'game', action: { type: 'end-turn' } })).status, 200);
    const passed = await view(); assert.equal(passed.game!.activeTeam, 'blue'); assert.equal(passed.game!.guessBank.red, 1);
    assert.equal(passed.stageDeadlineAt, now + 90000); assert.ok(passed.game!.history.every(h => h.kind !== 'timeout'));
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});


test('embedded card clues are rejected by the API without changing the turn or deadline', async () => {
  const f = await timedFixture();
  const before = (await (await f.api(request('/api/rooms/TMR234', 'GET', undefined, f.tokens[0]))).json()).room as RoomView;
  const cardWord = f.room.game!.cards[0].word;
  let serial = 0;
  for (const word of [cardWord + 'ISH', cardWord.slice(0, -1)]) {
    const response = await f.api(request('/api/rooms/TMR234/commands', 'POST', {
      expectedRevision: before.revision, commandId: `invalid-embedded-clue-${++serial}`,
      command: { type: 'game', action: { type: 'clue', word, count: 2 } },
    }, f.tokens[0]));
    assert.equal(response.status, 400);
    assert.ok((await response.json()).error.includes(cardWord));
    const after = (await (await f.api(request('/api/rooms/TMR234', 'GET', undefined, f.tokens[0]))).json()).room;
    assert.deepEqual(after, before);
  }
  const valid = await f.api(request('/api/rooms/TMR234/commands', 'POST', {
    expectedRevision: before.revision, commandId: 'valid-clue-after-rejection',
    command: { type: 'game', action: { type: 'clue', word: 'CONNECTION', count: 2 } },
  }, f.tokens[0]));
  assert.equal(valid.status, 200); assert.equal((await valid.json()).room.game.phase, 'guess');
});


test('leaving an unlocked lobby seat releases only the authenticated name and starts host recovery', async () => {
  const api = createApi(new MemoryRoomStore());
  const host = (await (await api(request('/api/rooms', 'POST', { name: 'Leave host' }))).json()).credentials as Session;
  const joinPlayer = async (name: string) => (await (await api(request(`/api/rooms/${host.code}/join`, 'POST', { name }))).json()).credentials as Session;
  const guest = await joinPlayer('Guest'); const other = await joinPlayer('Other');
  assert.equal((await api(request(`/api/rooms/${host.code}/leave`, 'POST'))).status, 401);
  const left = await api(request(`/api/rooms/${host.code}/leave`, 'POST', { playerId: host.playerId }, guest.token));
  assert.equal(left.status, 200); assert.deepEqual(await left.json(), { seatReserved: false });
  assert.equal((await api(request(`/api/rooms/${host.code}`, 'GET', undefined, guest.token))).status, 401);
  const roster = (await (await api(request(`/api/rooms/${host.code}`, 'GET', undefined, host.token))).json()).room.players;
  assert.deepEqual(roster.map((p: {id: string}) => p.id), [host.playerId, other.playerId]);
  assert.equal((await api(request(`/api/rooms/${host.code}/join`, 'POST', { name: 'Other' }))).status, 400);
  const returned = await joinPlayer('Guest'); assert.notEqual(returned.playerId, guest.playerId);
  await api(request(`/api/rooms/${host.code}/leave`, 'POST', undefined, host.token));
  const transferred = (await (await api(request(`/api/rooms/${host.code}`, 'GET', undefined, other.token))).json()).room;
  assert.equal(transferred.hostId, host.playerId); assert.equal(transferred.hostDeparture.reason, 'left'); assert.equal(transferred.presence.hostRecovery.canChoose, false); assert.ok(!transferred.players.some((p: {id: string}) => p.id === host.playerId));
});

test('match seats and locked waiting requests remain reserved, while unlocked waiting names are released', async () => {
  const f = await timedFixture();
  for (const token of f.tokens) {
    const response = await f.api(request('/api/rooms/TMR234/leave', 'POST', undefined, token));
    assert.deepEqual(await response.json(), { seatReserved: true });
    assert.equal((await f.api(request('/api/rooms/TMR234', 'GET', undefined, token))).status, 200);
  }
  let guest = await (await f.api(request('/api/rooms/TMR234/join', 'POST', { name: 'Waiting guest' }))).json();
  const leave = await f.api(request('/api/rooms/TMR234/leave', 'POST', undefined, guest.credentials.token));
  assert.deepEqual(await leave.json(), { seatReserved: false });
  guest = await (await f.api(request('/api/rooms/TMR234/join', 'POST', { name: 'Waiting guest' }))).json();
  let serial = 0;
  for (const command of [{ type: 'set-team', team: 'blue' }, { type: 'lock-team', locked: true }]) {
    const current = (await (await f.api(request('/api/rooms/TMR234', 'GET', undefined, guest.credentials.token))).json()).room;
    assert.equal((await f.api(request('/api/rooms/TMR234/commands', 'POST', {
      command, expectedRevision: current.revision, commandId: `waiting-leave-${++serial}`,
    }, guest.credentials.token))).status, 200);
  }
  assert.deepEqual(await (await f.api(request('/api/rooms/TMR234/leave', 'POST', undefined, guest.credentials.token))).json(), { seatReserved: true });
  const after = (await (await f.api(request('/api/rooms/TMR234', 'GET', undefined, guest.credentials.token))).json()).room;
  assert.equal(after.game, null); assert.equal(after.queue.length, 1); assert.equal(after.queue[0].team, 'blue');
  assert.equal(after.stageDeadlineAt, f.room.stageDeadlineAt);
});

test('an empty public lobby is hidden and can be rejoined after SQLite restart with a pending host recovery countdown', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'field-office-leave-')); const filename = join(directory, 'rooms.sqlite');
  let store = new SqliteRoomStore(filename, resolve('drizzle'));
  try {
    let api = createApi(store);
    const hosted = await (await api(request('/api/rooms', 'POST', { name: 'Returning host', visibility: 'public' }))).json();
    const { code, token } = hosted.credentials;
    assert.deepEqual(await (await api(request(`/api/rooms/${code}/leave`, 'POST', undefined, token))).json(), { seatReserved: false });
    assert.deepEqual((await (await api(request('/api/rooms'))).json()).rooms, []);
    store.close(); store = new SqliteRoomStore(filename, resolve('drizzle')); api = createApi(store);
    const joined = await (await api(request(`/api/rooms/${code}/join`, 'POST', { name: 'Returning host' }))).json();
    assert.equal(joined.room.code, code); assert.equal(joined.room.hostId, hosted.credentials.playerId); assert.equal(joined.room.presence.hostRecovery.canChoose, false);
    assert.notEqual(joined.credentials.playerId, hosted.credentials.playerId); assert.equal(joined.room.players.length, 1);
    assert.equal((await api(request(`/api/rooms/${code}`, 'GET', undefined, token))).status, 401);
    assert.equal((await (await api(request('/api/rooms'))).json()).rooms[0].code, code);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});

test('explicit Leave lobby releases a locked pre-game seat but keeps active-round identities reserved', async () => {
  const api = createApi(new MemoryRoomStore());
  const host = (await (await api(request('/api/rooms', 'POST', { name: 'Leaving host' }))).json()).credentials as Session;
  const guest = (await (await api(request(`/api/rooms/${host.code}/join`, 'POST', { name: 'Remaining' }))).json()).credentials as Session;
  const current = (await (await api(request(`/api/rooms/${host.code}`, 'GET', undefined, host.token))).json()).room;
  assert.equal((await api(request(`/api/rooms/${host.code}/commands`, 'POST', { expectedRevision: current.revision, commandId: 'lock-leaving-host', command: { type: 'join-team', team: 'red' } }, host.token))).status, 200);
  assert.deepEqual(await (await api(request(`/api/rooms/${host.code}/leave`, 'POST', { releaseSeat: true }, host.token))).json(), { seatReserved: false });
  const after = (await (await api(request(`/api/rooms/${host.code}`, 'GET', undefined, guest.token))).json()).room;
  assert.equal(after.hostId, host.playerId); assert.equal(after.players.length, 1);
  assert.equal(after.hostDeparture.reason, 'left'); assert.equal(after.presence.hostRecovery.canChoose, false);
  assert.equal((await api(request(`/api/rooms/${host.code}/join`, 'POST', { name: 'Leaving host' }))).status, 201);
  const active = await timedFixture();
  assert.deepEqual(await (await active.api(request('/api/rooms/TMR234/leave', 'POST', { releaseSeat: true }, active.tokens[0]))).json(), { seatReserved: true });
});


test('the last explicit lobby exit closes public and private rooms immediately and rejects old invites', async () => {
  for (const visibility of ['public', 'private']) {
    const store = new MemoryRoomStore(); const api = createApi(store);
    const { credentials: host } = await (await api(request('/api/rooms', 'POST', { name: 'Last player', visibility }))).json();
    assert.deepEqual(await (await api(request(`/api/rooms/${host.code}/status`))).json(), { open: true });
    const exit = await api(request(`/api/rooms/${host.code}/leave`, 'POST', { releaseSeat: true }, host.token));
    assert.equal(exit.status, 200); assert.deepEqual(await exit.json(), { seatReserved: false, roomClosed: true });
    const closed = (await store.get(host.code))!;
    assert.equal(closed.endReason, 'empty'); assert.ok(closed.endedAt != null); assert.equal(closed.players.length, 0);
    assert.equal(closed.stageDeadlineAt, null); assert.equal(closed.hostDeparture, null);
    assert.deepEqual((await (await api(request('/api/rooms'))).json()).rooms, []);
    for (const req of [request(`/api/rooms/${host.code}/status`), request(`/api/rooms/${host.code}`, 'GET', undefined, host.token), request(`/api/rooms/${host.code}/join`, 'POST', { name: 'Returning' })]) {
      const rejected = await api(req); assert.equal(rejected.status, 410); assert.match((await rejected.json()).error, /last player exited/);
    }
  }
});

test('a lobby stays open for remaining players and closes on the final explicit exit', async () => {
  const store = new MemoryRoomStore(); const api = createApi(store);
  const host = (await (await api(request('/api/rooms', 'POST', { name: 'Host' }))).json()).credentials as Session;
  const guest = (await (await api(request(`/api/rooms/${host.code}/join`, 'POST', { name: 'Guest' }))).json()).credentials as Session;
  assert.deepEqual(await (await api(request(`/api/rooms/${host.code}/leave`, 'POST', { releaseSeat: true }, host.token))).json(), { seatReserved: false });
  const presenceBefore = await store.getPresence(host.code);
  assert.deepEqual(await (await api(request(`/api/rooms/${host.code}/status`))).json(), { open: true });
  assert.deepEqual(await store.getPresence(host.code), presenceBefore); // Main-menu checks never reconnect a departed player.
  assert.deepEqual(await (await api(request(`/api/rooms/${host.code}/leave`, 'POST', { releaseSeat: true }, guest.token))).json(), { seatReserved: false, roomClosed: true });
});

test('a join racing the final exit wins its seat without an active room being closed', async () => {
  class RacingStore extends MemoryRoomStore {
    join: (() => Promise<void>) | undefined;
    override async save(room: Parameters<MemoryRoomStore['save']>[0], revision: number, guard?: Parameters<MemoryRoomStore['save']>[2]) {
      if (room.endReason === 'empty' && this.join) { const run = this.join; this.join = undefined; await run(); }
      return super.save(room, revision, guard);
    }
  }
  const store = new RacingStore(); const api = createApi(store);
  const host = (await (await api(request('/api/rooms', 'POST', { name: 'Exiting' }))).json()).credentials as Session;
  store.join = async () => { assert.equal((await api(request(`/api/rooms/${host.code}/join`, 'POST', { name: 'Just arrived' }))).status, 201); };
  assert.deepEqual(await (await api(request(`/api/rooms/${host.code}/leave`, 'POST', { releaseSeat: true }, host.token))).json(), { seatReserved: false });
  const room = (await store.get(host.code))!;
  assert.equal(room.endedAt, null); assert.equal(room.players[0].name, 'Just arrived');
});

test('SQLite keeps an explicitly closed empty room closed after restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'field-office-final-exit-')); const filename = join(directory, 'rooms.sqlite');
  let store = new SqliteRoomStore(filename, resolve('drizzle'));
  try {
    let api = createApi(store);
    const host = (await (await api(request('/api/rooms', 'POST', { name: 'Final host' }))).json()).credentials as Session;
    await api(request(`/api/rooms/${host.code}/leave`, 'POST', { releaseSeat: true }, host.token));
    store.close(); store = new SqliteRoomStore(filename, resolve('drizzle')); api = createApi(store);
    assert.equal((await store.get(host.code))!.endReason, 'empty');
    assert.equal((await api(request(`/api/rooms/${host.code}/join`, 'POST', { name: 'Final host' }))).status, 410);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});


test('public discovery hides unattended reserved rooms and lists them again when a player returns', async () => {
  for (const store of [new MemoryRoomStore(), new SqliteRoomStore(':memory:', resolve('drizzle'))]) {
    let now = 1_000_000; const api = createApi(store, { now: () => now });
    try {
      const hosted = await (await api(request('/api/rooms', 'POST', { name: 'Live host', visibility: 'public' }))).json();
      const host = hosted.credentials as Session; const code = host.code;
      assert.equal((await api(request(`/api/rooms/${code}/commands`, 'POST', { commandId: 'reserve-live-host', expectedRevision: hosted.room.revision, command: { type: 'join-team', team: 'red' } }, host.token))).status, 200);
      const list = async () => (await (await api(request('/api/rooms'))).json()).rooms;
      assert.equal((await list()).length, 1);
      await api(request(`/api/rooms/${code}/presence`, 'POST', { connected: false }, host.token));
      assert.deepEqual(await list(), []); const away = (await store.get(code))!;
      assert.equal(away.endedAt, null); assert.equal(away.players.length, 1); assert.equal(away.players[0].team, 'red');
      assert.equal((await api(request(`/api/rooms/${code}`, 'GET', undefined, host.token))).status, 200);
      assert.equal((await list()).length, 1);
      now += 15000; assert.deepEqual(await list(), []); // A silent tab close has no explicit disconnect callback.
      assert.equal((await store.get(code))!.endedAt, null);
      assert.equal((await api(request(`/api/rooms/${code}`, 'GET', undefined, host.token))).status, 200);
      assert.equal((await list()).length, 1);
    } finally { if (store instanceof SqliteRoomStore) store.close(); }
  }
});

test('a public room remains discoverable while other admitted players are connected after the host leaves', async () => {
  const api = createApi(new MemoryRoomStore());
  const host = (await (await api(request('/api/rooms', 'POST', { name: 'Host', visibility: 'public' }))).json()).credentials as Session;
  const guest = (await (await api(request(`/api/rooms/${host.code}/join`, 'POST', { name: 'Still here' }))).json()).credentials as Session;
  await api(request(`/api/rooms/${host.code}/leave`, 'POST', { releaseSeat: true }, host.token));
  assert.equal((await (await api(request('/api/rooms'))).json()).rooms[0].code, host.code);
  await api(request(`/api/rooms/${host.code}/leave`, 'POST', { releaseSeat: true }, guest.token));
  assert.deepEqual((await (await api(request('/api/rooms'))).json()).rooms, []);
});
