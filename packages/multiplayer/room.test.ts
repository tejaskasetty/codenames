import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createOpeningGame } from '../games/codenames/engine/game';
import { applyRoomCommand, joinRoom, newRoom, projectRoom, rolesReady, targetWins, teamsReady, type RoomPlayer, type RoomState } from './room';

const player = (id: string): RoomPlayer => ({ id, name: id, team: null, role: 'operative', teamLocked: false, roundReady: false, tokenHash: `secret-${id}` });
function lobby() {
  let room = newRoom('ABC234', player('host'));
  for (const id of ['r2', 'b1', 'b2']) room = joinRoom(room, player(id));
  for (const [id, team] of [['host', 'red'], ['r2', 'red'], ['b1', 'blue'], ['b2', 'blue']] as const) {
    room = applyRoomCommand(room, id, { type: 'set-team', team });
    room = applyRoomCommand(room, id, { type: 'lock-team', locked: true });
  }
  return room;
}
function roles(room = lobby()) {
  room = applyRoomCommand(room, 'host', { type: 'start-match' });
  room = applyRoomCommand(room, 'host', { type: 'set-role', role: 'spymaster' });
  room = applyRoomCommand(room, 'b1', { type: 'set-role', role: 'spymaster' });
  for (const p of room.players) room = applyRoomCommand(room, p.id, { type: 'lock-role', locked: true });
  return room;
}
function playing(): RoomState {
  const room = applyRoomCommand(roles(), 'host', { type: 'start-round' });
  return { ...room, game: createOpeningGame() };
}
test('only the host configures and starts the match or a round', () => {
  const room = lobby(); assert.equal(teamsReady(room), true);
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'set-format', bestOf: 5 }), /host/);
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'start-match' }), /host/);
  assert.throws(() => applyRoomCommand(roles(), 'r2', { type: 'start-round' }), /host/);
  assert.throws(() => applyRoomCommand(room, 'host', { type: 'set-format', bestOf: 4 }), /odd/);
  assert.equal(targetWins(1), 1); assert.equal(targetWins(3), 2); assert.equal(targetWins(5), 3);
});
test('players can unlock and change sides before the match; teams stay fixed afterward', () => {
  const room = lobby();
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'set-team', team: 'blue' }), /Unlock/);
  let next = applyRoomCommand(room, 'r2', { type: 'lock-team', locked: false });
  next = applyRoomCommand(next, 'r2', { type: 'set-team', team: 'blue' });
  assert.equal(next.players.find(p => p.id === 'r2')!.team, 'blue');
  assert.equal(teamsReady(next), false);
  const started = applyRoomCommand(room, 'host', { type: 'start-match' });
  for (const id of ['host', 'r2']) assert.throws(() => applyRoomCommand(started, id, { type: 'lock-team', locked: false }), /fixed/);
  assert.equal(joinRoom(started, player('late')).queue[0].id, 'late');
});
test('a round needs one spymaster per team and all role locks', () => {
  const room = applyRoomCommand(lobby(), 'host', { type: 'start-match' });
  assert.throws(() => applyRoomCommand(room, 'host', { type: 'start-round' }), /spymaster/);
  const ready = roles(); assert.equal(rolesReady(ready), true);
  assert.throws(() => applyRoomCommand(ready, 'r2', { type: 'set-role', role: 'spymaster' }), /already/);
  const shuffled = applyRoomCommand(ready, 'r2', { type: 'shuffle-roles' }, Date.now(), () => 0.99);
  assert.equal(shuffled.players.find(p => p.id === 'r2')!.role, 'spymaster');
  assert.ok(shuffled.players.filter(p => p.team === 'red').every(p => !p.roundReady));
  assert.ok(shuffled.players.filter(p => p.team === 'blue').every(p => p.roundReady));
});
test('server projections remove player secrets and operative board identities', () => {
  const room = playing(); const operative = projectRoom(room, 'r2');
  assert.ok(operative.game!.cards.every(c => c.identity === null));
  assert.ok(!JSON.stringify(operative).includes('secret-'));
  assert.ok(!('recentCommands' in operative));
  assert.ok(projectRoom(room, 'host').game!.cards.every(c => c.identity !== null));
});
test('only an operative of the active team can reveal, and batches stop on a wrong contact', () => {
  const room = playing();
  assert.throws(() => applyRoomCommand(room, 'host', { type: 'guess-selection', cardIds: ['card-0'] }), /operatives/);
  assert.throws(() => applyRoomCommand(room, 'b2', { type: 'guess-selection', cardIds: ['card-0'] }), /other team/);
  const next = applyRoomCommand(room, 'r2', { type: 'guess-selection', cardIds: ['card-2', 'card-0'] });
  assert.equal(next.game!.cards.find(c => c.id === 'card-2')!.revealed, true);
  assert.equal(next.game!.cards.find(c => c.id === 'card-0')!.revealed, false);
  assert.deepEqual(next.lastReveal!.cardIds, ['card-2']);
  assert.equal(next.game!.guessBank.red, 1);
  assert.ok(room.game!.cards.every(c => !c.revealed));
});
test('best-of score ends early at the majority, and next rounds preserve teams but reset roles and banks', () => {
  let room = playing();
  room = applyRoomCommand(room, 'r2', { type: 'guess-selection', cardIds: ['card-14'] });
  assert.deepEqual(room.score, { red: 0, blue: 1 }); assert.equal(room.phase, 'between-rounds');
  assert.throws(() => applyRoomCommand(room, 'b2', { type: 'next-round' }), /host/);
  room = applyRoomCommand(room, 'host', { type: 'next-round' });
  assert.equal(room.round, 2); assert.equal(room.game, null);
  assert.ok(room.players.every(p => p.teamLocked && p.role === 'operative' && !p.roundReady));
  room = applyRoomCommand(room, 'r2', { type: 'set-role', role: 'spymaster' });
  room = applyRoomCommand(room, 'b2', { type: 'set-role', role: 'spymaster' });
  for (const p of room.players) room = applyRoomCommand(room, p.id, { type: 'lock-role', locked: true });
  room = applyRoomCommand(room, 'host', { type: 'start-round' });
  assert.equal(room.game!.startingTeam, 'blue'); assert.deepEqual(room.game!.guessBank, { red: 0, blue: 0 });
  room.game = { ...createOpeningGame(), activeTeam: 'blue', clue: { word: 'CLUE', count: 2, carriedGuesses: 0, team: 'blue', turn: 1 } };
  room = applyRoomCommand(room, 'b1', { type: 'guess-selection', cardIds: ['card-14'] });
  assert.equal(room.score.red, 1); assert.equal(room.phase, 'between-rounds');
  // A majority is checked on every completed round, without replaying or double-counting it.
  const final: RoomState = { ...playing(), score: { red: 0, blue: 1 }, results: [room.results[0]], round: 2 };
  const won = applyRoomCommand(final, 'r2', { type: 'guess-selection', cardIds: ['card-14'] });
  assert.equal(won.phase, 'complete'); assert.equal(won.matchWinner, 'blue'); assert.equal(won.score.blue, 2);
  assert.throws(() => applyRoomCommand(won, 'host', { type: 'next-round' }), /stage/);
  const fresh = applyRoomCommand(won, 'host', { type: 'new-match' });
  assert.deepEqual(fresh.score, { red: 0, blue: 0 }); assert.ok(fresh.players.every(p => !p.teamLocked));
});

test('teammates keep independent selections, shared only with their team, without spending guesses', () => {
  let room = playing();
  room.players.push({ ...player('r3'), team: 'red', teamLocked: true, roundReady: true });
  room = applyRoomCommand(room, 'r2', { type: 'set-selection', cardIds: ['card-0', 'card-1'] });
  room = applyRoomCommand(room, 'r3', { type: 'set-selection', cardIds: ['card-0'] });
  assert.deepEqual(projectRoom(room, 'host').selections, { r2: ['card-0', 'card-1'], r3: ['card-0'] });
  assert.deepEqual(projectRoom(room, 'b2').selections, {});
  assert.equal(room.game!.guessesRemaining, 2);
  assert.ok(room.game!.cards.every(c => !c.revealed));
  const cleared = applyRoomCommand(room, 'r2', { type: 'set-selection', cardIds: [] });
  assert.deepEqual(cleared.selections.r3, ['card-0']);
  assert.throws(() => applyRoomCommand(room, 'host', { type: 'set-selection', cardIds: ['card-0'] }), /operatives/);
  assert.throws(() => applyRoomCommand(room, 'b2', { type: 'set-selection', cardIds: ['card-0'] }), /other team/);
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'set-selection', cardIds: ['card-0', 'card-1', 'card-2'] }), /guesses/);
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'set-selection', cardIds: ['card-0', 'card-0'] }), /once/);
  room = applyRoomCommand(room, 'r2', { type: 'guess-selection', cardIds: ['card-0'] });
  assert.ok(Object.values(room.selections).every(ids => !ids.includes('card-0') && ids.length <= 1));
  room = applyRoomCommand(room, 'r2', { type: 'game', action: { type: 'end-turn' } });
  assert.deepEqual(room.selections, {});
});

test('host restart deals a fresh round and clears guesses while preserving players, tally and queue', () => {
  let room = playing();
  room = joinRoom(room, player('waiting'));
  room = applyRoomCommand(room, 'waiting', { type: 'set-team', team: 'blue' });
  room = applyRoomCommand(room, 'waiting', { type: 'lock-team', locked: true });
  room = applyRoomCommand(room, 'host', { type: 'approve-player', playerId: 'waiting' });
  room.score.blue = 1; room.game!.guessBank = { red: 4, blue: 2 };
  room.selections.r2 = ['card-0']; room.lastReveal = { id: 'previous', cardIds: ['card-3'], at: Date.now() };
  const snapshot = structuredClone(room);
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'restart-round' }), /host/);
  const fresh = applyRoomCommand(room, 'host', { type: 'restart-round' });
  assert.notEqual(fresh.game!.id, room.game!.id); assert.equal(fresh.game!.phase, 'clue');
  assert.ok(fresh.game!.cards.every(c => !c.revealed));
  assert.equal(fresh.game!.clue, null); assert.deepEqual(fresh.game!.guessBank, { red: 0, blue: 0 });
  assert.deepEqual(fresh.players, room.players); assert.deepEqual(fresh.score, room.score);
  assert.deepEqual(fresh.queue, room.queue); assert.deepEqual(fresh.results, room.results);
  assert.deepEqual(fresh.selections, {}); assert.equal(fresh.lastReveal, null);
  assert.deepEqual(room, snapshot);
  assert.throws(() => applyRoomCommand(roles(), 'host', { type: 'restart-round' }), /stage/);
});

test('host-approved arrivals wait through turns and enter only when the round finishes', () => {
  let room = joinRoom(playing(), player('late'));
  assert.equal(room.players.length, 4); assert.equal(room.queue.length, 1);
  assert.equal(projectRoom(room, 'late').game, null); assert.deepEqual(projectRoom(room, 'late').selections, {});
  assert.ok(!JSON.stringify(projectRoom(room, 'host')).includes('secret-late'));
  assert.throws(() => joinRoom(room, player('LATE')), /already/);
  assert.throws(() => applyRoomCommand(room, 'late', { type: 'guess-selection', cardIds: ['card-0'] }), /Wait/);
  assert.throws(() => applyRoomCommand(room, 'late', { type: 'set-role', role: 'spymaster' }), /Wait/);
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'approve-player', playerId: 'late' }), /host/);
  assert.throws(() => applyRoomCommand(room, 'host', { type: 'approve-player', playerId: 'late' }), /lock/);
  room = applyRoomCommand(room, 'late', { type: 'set-team', team: 'red' });
  room = applyRoomCommand(room, 'late', { type: 'lock-team', locked: true });
  room = applyRoomCommand(room, 'host', { type: 'approve-player', playerId: 'late' });
  assert.equal(room.queue[0].approved, true); assert.equal(room.players.length, 4);
  const endedTurn = applyRoomCommand(room, 'r2', { type: 'game', action: { type: 'end-turn' } });
  assert.equal(endedTurn.queue.length, 1); assert.equal(endedTurn.players.length, 4);
  room = applyRoomCommand(room, 'r2', { type: 'guess-selection', cardIds: ['card-14'] });
  assert.equal(room.phase, 'between-rounds'); assert.equal(room.queue.length, 0);
  const admitted = room.players.find(p => p.id === 'late')!;
  assert.equal(admitted.team, 'red'); assert.equal(admitted.role, 'operative'); assert.equal(admitted.roundReady, false);
  room = applyRoomCommand(room, 'host', { type: 'next-round' });
  assert.equal(room.phase, 'roles'); assert.equal(rolesReady(room), false);
});

test('queued team changes revoke approval, rejection removes access, and boundary approval admits immediately', () => {
  let room = joinRoom(playing(), player('late'));
  room = applyRoomCommand(room, 'late', { type: 'set-team', team: 'red' });
  room = applyRoomCommand(room, 'late', { type: 'lock-team', locked: true });
  room = applyRoomCommand(room, 'host', { type: 'approve-player', playerId: 'late' });
  room = applyRoomCommand(room, 'late', { type: 'lock-team', locked: false });
  assert.equal(room.queue[0].approved, false);
  const rejected = applyRoomCommand(room, 'host', { type: 'reject-player', playerId: 'late' });
  assert.throws(() => projectRoom(rejected, 'late'), /session/);
  room = applyRoomCommand(room, 'r2', { type: 'guess-selection', cardIds: ['card-14'] });
  assert.equal(room.queue.length, 1);
  room = applyRoomCommand(room, 'late', { type: 'lock-team', locked: true });
  room = applyRoomCommand(room, 'host', { type: 'approve-player', playerId: 'late' });
  assert.equal(room.players.length, 5); assert.equal(room.queue.length, 0);
});
