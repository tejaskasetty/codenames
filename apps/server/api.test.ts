import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApi } from './api';
import { MemoryRoomStore } from './store';
import { SqliteRoomStore } from './sqlite-store';
import type { RoomCommand, RoomView } from '../../packages/multiplayer/room';

interface Session { code: string; token: string; playerId: string }
const request = (path: string, method = 'GET', payload?: unknown, token?: string) => new Request(`http://test.local${path}`, {
  method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
  ...(payload ? { body: JSON.stringify(payload) } : {}),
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
