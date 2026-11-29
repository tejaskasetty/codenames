import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createOpeningGame } from '../games/codenames/engine/game';
import { applyRoomCommand, expireRoomStage, joinRoom, newRoom, projectRoom, rolesReady, targetWins, teamsReady, type RoomPlayer, type RoomState } from './room';

const player = (id: string): RoomPlayer => ({ id, name: id, team: null, role: 'operative', teamLocked: false, roundReady: false, tokenHash: `secret-${id}` });

test('host configures independent stage limits before the match; defaults are 90 and 120 seconds', () => {
  const room = lobby();
  assert.deepEqual(room.timeLimits, { clueSeconds: 90, guessSeconds: 120 });
  assert.equal(room.stageDeadlineAt, null);
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'set-time-limits', clueSeconds: 60, guessSeconds: 180 }), /host/);
  for (const value of [-1, 1, 4, 1.5, 1801, NaN, Infinity]) {
    assert.throws(() => applyRoomCommand(room, 'host', { type: 'set-time-limits', clueSeconds: value, guessSeconds: 120 }), /timer/);
    assert.throws(() => applyRoomCommand(room, 'host', { type: 'set-time-limits', clueSeconds: 90, guessSeconds: value }), /timer/);
  }
  const configured = applyRoomCommand(room, 'host', { type: 'set-time-limits', clueSeconds: 45, guessSeconds: 180 });
  assert.deepEqual(configured.timeLimits, { clueSeconds: 45, guessSeconds: 180 });
  const started = roles(configured);
  assert.equal(started.stageDeadlineAt, null);
  assert.throws(() => applyRoomCommand(started, 'host', { type: 'set-time-limits', clueSeconds: 60, guessSeconds: 60 }), /fixed/);
});

test('fresh clue and guessing clocks start on stage changes, never on selections or partial reveals', () => {
  let room = applyRoomCommand(roles(), 'host', { type: 'start-round' }, 1000);
  assert.equal(room.stageDeadlineAt, 91000);
  room = applyRoomCommand(room, 'host', { type: 'game', action: { type: 'clue', word: 'QZXQZX', count: 2 } }, 11000);
  assert.equal(room.stageDeadlineAt, 131000);
  const card = room.game!.cards.find(c => c.identity === 'red')!;
  room = applyRoomCommand(room, 'r2', { type: 'set-selection', cardIds: [card.id] }, 21000);
  assert.equal(room.stageDeadlineAt, 131000);
  room = applyRoomCommand(room, 'r2', { type: 'guess-selection', cardIds: [card.id] }, 31000);
  assert.equal(room.stageDeadlineAt, 131000);
  room = applyRoomCommand(room, 'r2', { type: 'game', action: { type: 'end-turn' } }, 41000);
  assert.equal(room.stageDeadlineAt, 131000); // New clue stage: 41000 + 90 seconds.
  assert.equal(room.game!.phase, 'clue'); assert.equal(room.game!.activeTeam, 'blue');
});

test('clue expiry skips the turn while preserving banked guesses and queued approvals', () => {
  let room = applyRoomCommand(roles(), 'host', { type: 'start-round' }, 1000);
  room.game!.guessBank.red = 4;
  room = joinRoom(room, player('late'));
  room = applyRoomCommand(room, 'late', { type: 'set-team', team: 'red' }, 2000);
  room = applyRoomCommand(room, 'late', { type: 'lock-team', locked: true }, 2000);
  room = applyRoomCommand(room, 'host', { type: 'approve-player', playerId: 'late' }, 2000);
  assert.equal(expireRoomStage(room, 90999), room);
  const expired = expireRoomStage(room, 91000);
  assert.equal(expired.game!.activeTeam, 'blue'); assert.equal(expired.game!.phase, 'clue');
  assert.equal(expired.game!.guessBank.red, 4); assert.equal(expired.stageDeadlineAt, 181000);
  assert.equal(expired.queue.length, 1); assert.equal(expired.players.length, 4);
  assert.equal(expired.results.length, 0); assert.deepEqual(expired.score, { red: 0, blue: 0 });
  assert.equal(expired.game!.history.at(-1)!.kind, 'timeout');
  assert.equal(room.game!.activeTeam, 'red');
});

test('guess expiry banks the balance, clears every nomination, and rejects contacts at the deadline', () => {
  let room = applyRoomCommand(roles(), 'host', { type: 'start-round' }, 1000);
  room = applyRoomCommand(room, 'host', { type: 'game', action: { type: 'clue', word: 'QZXQZX', count: 2 } }, 2000);
  const card = room.game!.cards.find(c => c.identity === 'red')!;
  room = applyRoomCommand(room, 'r2', { type: 'set-selection', cardIds: [card.id] }, 3000);
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'guess-selection', cardIds: [card.id] }, 122000), /Time is up/);
  const expired = expireRoomStage(room, 122000);
  assert.deepEqual(expired.selections, {}); assert.equal(expired.lastReveal, null);
  assert.equal(expired.game!.guessBank.red, 2); assert.equal(expired.game!.activeTeam, 'blue');
  assert.ok(expired.game!.cards.every(c => !c.revealed));
  assert.equal(expired.stageDeadlineAt, 212000);
  assert.equal(expireRoomStage(expired, 122000), expired);
});

test('untimed stages, round restart, completion and legacy rooms retain the correct clock behavior', () => {
  let room = lobby();
  room = applyRoomCommand(room, 'host', { type: 'set-time-limits', clueSeconds: 0, guessSeconds: 10 });
  room = applyRoomCommand(roles(room), 'host', { type: 'start-round' }, 1000);
  assert.equal(room.stageDeadlineAt, null); assert.equal(expireRoomStage(room, 9999999999), room);
  room = applyRoomCommand(room, 'host', { type: 'game', action: { type: 'clue', word: 'QZXQZX', count: 2 } }, 2000);
  assert.equal(room.stageDeadlineAt, 12000);
  const restarted = applyRoomCommand(room, 'host', { type: 'restart-round' }, 3000);
  assert.equal(restarted.stageDeadlineAt, null); assert.deepEqual(restarted.timeLimits, room.timeLimits);
  const assassin = room.game!.cards.find(c => c.identity === 'assassin')!;
  const finished = applyRoomCommand(room, 'r2', { type: 'guess-selection', cardIds: [assassin.id] }, 3000);
  assert.equal(finished.stageDeadlineAt, null);
  const next = applyRoomCommand(finished, 'host', { type: 'next-round' }, 4000);
  assert.equal(next.stageDeadlineAt, null); assert.deepEqual(next.timeLimits, room.timeLimits);
  const { timeLimits: _limits, stageDeadlineAt: _deadline, ...legacy } = room;
  const old = projectRoom(legacy as RoomState, 'r2', 5000);
  assert.deepEqual(old.timeLimits, { clueSeconds: 0, guessSeconds: 0 }); assert.equal(old.stageDeadlineAt, null);
  assert.equal(old.serverNow, 5000);
});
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
test('best-of score ends early at the majority, and next rounds preserve teams and roles but reopen readiness and reset banks', () => {
  let room = playing();
  room = applyRoomCommand(room, 'r2', { type: 'guess-selection', cardIds: ['card-14'] });
  assert.deepEqual(room.score, { red: 0, blue: 1 }); assert.equal(room.phase, 'between-rounds');
  assert.throws(() => applyRoomCommand(room, 'b2', { type: 'next-round' }), /host/);
  room = applyRoomCommand(room, 'host', { type: 'next-round' });
  assert.equal(room.round, 2); assert.equal(room.game, null);
  assert.ok(room.players.every(p => p.teamLocked && !p.roundReady));
  assert.equal(room.players.find(p => p.id === 'host')!.role, 'spymaster');
  assert.equal(room.players.find(p => p.id === 'b1')!.role, 'spymaster');
  room = applyRoomCommand(room, 'host', { type: 'set-role', role: 'operative' });
  room = applyRoomCommand(room, 'b1', { type: 'set-role', role: 'operative' });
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


test('joining-lobby role choices and locks carry into the first round and become immutable during play', () => {
  let room = lobby();
  room = applyRoomCommand(room, 'host', { type: 'set-role', role: 'spymaster' });
  room = applyRoomCommand(room, 'b1', { type: 'set-role', role: 'spymaster' });
  for (const p of room.players) room = applyRoomCommand(room, p.id, { type: 'lock-role', locked: true });
  assert.equal(rolesReady(room), true);
  const chosen = structuredClone(room.players);
  room = applyRoomCommand(room, 'host', { type: 'start-match' });
  assert.deepEqual(room.players, chosen); assert.equal(rolesReady(room), true);
  room = applyRoomCommand(room, 'host', { type: 'start-round' });
  assert.deepEqual(room.players, chosen);
  assert.ok(projectRoom(room, 'host').game!.cards.every(c => c.identity !== null));
  assert.ok(projectRoom(room, 'r2').game!.cards.every(c => c.identity === null));
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'set-role', role: 'spymaster' }), /locked/);
  assert.throws(() => applyRoomCommand(room, 'host', { type: 'lock-role', locked: false }), /locked/);
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'shuffle-roles' }), /locked/);
});

test('lobby roles need a team, role locks need a locked team, and switching teams drops the old role', () => {
  let room = newRoom('ABC234', player('host'));
  assert.throws(() => applyRoomCommand(room, 'host', { type: 'set-role', role: 'spymaster' }), /Choose a team/);
  assert.throws(() => applyRoomCommand(room, 'host', { type: 'shuffle-roles' }), /Choose a team/);
  room = applyRoomCommand(room, 'host', { type: 'set-team', team: 'red' });
  room = applyRoomCommand(room, 'host', { type: 'set-role', role: 'spymaster' });
  assert.throws(() => applyRoomCommand(room, 'host', { type: 'lock-role', locked: true }), /Lock your team/);
  room = lobby();
  room = applyRoomCommand(room, 'host', { type: 'set-role', role: 'spymaster' });
  room = applyRoomCommand(room, 'b1', { type: 'set-role', role: 'spymaster' });
  room = applyRoomCommand(room, 'host', { type: 'lock-role', locked: true });
  room = applyRoomCommand(room, 'host', { type: 'lock-team', locked: false });
  assert.equal(room.players.find(p => p.id === 'host')!.roundReady, false);
  room = applyRoomCommand(room, 'host', { type: 'set-team', team: 'blue' });
  const host = room.players.find(p => p.id === 'host')!;
  assert.equal(host.role, 'operative'); assert.equal(host.roundReady, false);
  assert.equal(room.players.filter(p => p.team === 'blue' && p.role === 'spymaster').length, 1);
});

test('lobby spymaster uniqueness and team shuffling enforce the same rules as pre-round selection', () => {
  let room = lobby();
  room = applyRoomCommand(room, 'host', { type: 'set-role', role: 'spymaster' });
  room = applyRoomCommand(room, 'b1', { type: 'set-role', role: 'spymaster' });
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'set-role', role: 'spymaster' }), /already/);
  for (const p of room.players) room = applyRoomCommand(room, p.id, { type: 'lock-role', locked: true });
  const shuffled = applyRoomCommand(room, 'r2', { type: 'shuffle-roles' }, Date.now(), () => 0.99);
  assert.equal(shuffled.players.find(p => p.id === 'r2')!.role, 'spymaster');
  assert.ok(shuffled.players.filter(p => p.team === 'red').every(p => !p.roundReady));
  assert.ok(shuffled.players.filter(p => p.team === 'blue').every(p => p.roundReady));
});


test('clicking a team atomically joins and confirms it, preserving same-team roles but resetting a side switch', () => {
  const initial = newRoom('ABC234', player('host'));
  let room = applyRoomCommand(initial, 'host', { type: 'join-team', team: 'red' });
  assert.equal(initial.players[0].team, null);
  assert.equal(room.players[0].team, 'red'); assert.equal(room.players[0].teamLocked, true);
  room = applyRoomCommand(room, 'host', { type: 'set-role', role: 'spymaster' });
  room = applyRoomCommand(room, 'host', { type: 'lock-role', locked: true });
  room = applyRoomCommand(room, 'host', { type: 'join-team', team: 'red' });
  assert.equal(room.players.length, 1); assert.equal(room.players[0].role, 'spymaster'); assert.equal(room.players[0].roundReady, true);
  room = applyRoomCommand(room, 'host', { type: 'join-team', team: 'blue' });
  assert.equal(room.players[0].team, 'blue'); assert.equal(room.players[0].teamLocked, true);
  assert.equal(room.players[0].role, 'operative'); assert.equal(room.players[0].roundReady, false);
  assert.throws(() => applyRoomCommand(room, 'host', { type: 'join-team', team: 'green' as 'red' }), /Red or Blue/);
});

test('team-area switches cannot change fixed teams or admit waiting players early', () => {
  assert.throws(() => applyRoomCommand(roles(), 'r2', { type: 'join-team', team: 'blue' }), /fixed/);
  const active = joinRoom(playing(), player('late'));
  assert.throws(() => applyRoomCommand(active, 'host', { type: 'join-team', team: 'blue' }), /fixed/);
  assert.throws(() => applyRoomCommand(active, 'late', { type: 'join-team', team: 'red' }), /Wait/);
  assert.equal(active.players.length, 4); assert.equal(active.queue.length, 1);
});

test('soft countdowns preserve turns and selections at zero while allowing late clues, guesses and passing', () => {
  let room = applyRoomCommand(lobby(), 'host', { type: 'set-time-limits', clueSeconds: 5, guessSeconds: 5, timerMode: 'soft' }, 1000);
  room = applyRoomCommand(roles(room), 'host', { type: 'start-round' }, 1000);
  assert.equal(room.timerMode, 'soft'); assert.equal(room.stageDeadlineAt, 6000);
  assert.equal(expireRoomStage(room, 100000), room);
  room = applyRoomCommand(room, 'host', { type: 'game', action: { type: 'clue', word: 'QZXQZX', count: 2 } }, 100000);
  assert.equal(room.stageDeadlineAt, 105000); assert.equal(room.game!.activeTeam, 'red');
  const card = room.game!.cards.find(c => c.identity === 'red')!;
  room = applyRoomCommand(room, 'r2', { type: 'set-selection', cardIds: [card.id] }, 104000);
  assert.equal(expireRoomStage(room, 200000), room); assert.deepEqual(room.selections.r2, [card.id]);
  room = applyRoomCommand(room, 'r2', { type: 'guess-selection', cardIds: [card.id] }, 200000);
  assert.equal(room.stageDeadlineAt, 105000); assert.equal(room.game!.guessesRemaining, 1);
  room = applyRoomCommand(room, 'r2', { type: 'game', action: { type: 'end-turn' } }, 201000);
  assert.equal(room.game!.activeTeam, 'blue'); assert.equal(room.game!.guessBank.red, 1);
  assert.equal(room.stageDeadlineAt, 206000); assert.ok(room.game!.history.every(h => h.kind !== 'timeout'));
});

test('countdown mode is host-only, fixed for the match and strict for legacy rooms', () => {
  const room = lobby(); assert.equal(room.timerMode, 'strict');
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'set-time-limits', clueSeconds: 5, guessSeconds: 5, timerMode: 'soft' }), /host/);
  assert.throws(() => applyRoomCommand(room, 'host', { type: 'set-time-limits', clueSeconds: 5, guessSeconds: 5, timerMode: 'other' as 'soft' }), /soft or strict/);
  const soft = applyRoomCommand(room, 'host', { type: 'set-time-limits', clueSeconds: 5, guessSeconds: 5, timerMode: 'soft' });
  const changedLimits = applyRoomCommand(soft, 'host', { type: 'set-time-limits', clueSeconds: 10, guessSeconds: 10 });
  assert.equal(changedLimits.timerMode, 'soft');
  const playing = applyRoomCommand(roles(soft), 'host', { type: 'start-round' }, 1000);
  assert.throws(() => applyRoomCommand(playing, 'host', { type: 'set-time-limits', clueSeconds: 5, guessSeconds: 5, timerMode: 'strict' }), /fixed/);
  const restarted = applyRoomCommand(playing, 'host', { type: 'restart-round' }, 10000);
  assert.equal(restarted.timerMode, 'soft'); assert.equal(restarted.stageDeadlineAt, 15000);
  const { timerMode: _mode, ...legacy } = playing;
  const old = projectRoom(legacy as RoomState, 'r2'); assert.equal(old.timerMode, 'strict');
  assert.equal(expireRoomStage(legacy as RoomState, 6000).game!.activeTeam, 'blue');
});


test('leaving a selected team clears only that player’s team, role and readiness before a match', () => {
  let room = applyRoomCommand(newRoom('ABC234', player('host')), 'host', { type: 'join-team', team: 'red' });
  room = joinRoom(room, player('other'));
  room = applyRoomCommand(room, 'host', { type: 'set-role', role: 'spymaster' });
  room = applyRoomCommand(room, 'host', { type: 'lock-role', locked: true });
  const next = applyRoomCommand(room, 'host', { type: 'leave-team' });
  assert.equal(next.players[0].team, null); assert.equal(next.players[0].teamLocked, false);
  assert.equal(next.players[0].role, 'operative'); assert.equal(next.players[0].roundReady, false);
  assert.deepEqual(next.players[1], room.players[1]); assert.equal(room.players[0].team, 'red');
  assert.deepEqual(applyRoomCommand(next, 'host', { type: 'leave-team' }), next);
  assert.throws(() => applyRoomCommand(roles(), 'host', { type: 'leave-team' }), /fixed/);
  assert.throws(() => applyRoomCommand(playing(), 'host', { type: 'leave-team' }), /fixed/);
  const queued = joinRoom(playing(), player('waiting'));
  assert.throws(() => applyRoomCommand(queued, 'waiting', { type: 'leave-team' }), /Wait/);
});


test('only the host chooses an automatic built-in pool in the lobby', () => {
  const room = lobby();
  assert.deepEqual(room.wordList, { mode: 'standard' });
  assert.throws(() => applyRoomCommand(room, 'r2', { type: 'set-word-list', mode: 'extended' }), /host/);
  assert.throws(() => applyRoomCommand(room, 'host', { type: 'set-word-list', mode: 'unknown' as 'standard' }), /Standard or Extended/);
  assert.deepEqual(room.wordList, { mode: 'standard' });
  const configured = applyRoomCommand(room, 'host', { type: 'set-word-list', mode: 'extended' });
  assert.deepEqual(configured.wordList, { mode: 'extended' });
  assert.deepEqual(projectRoom(configured, 'r2').wordList, configured.wordList);
  assert.deepEqual(room.wordList, { mode: 'standard' });
});

test('word-list settings lock for the match and survive restarts, subsequent rounds and a new match', () => {
  let room = applyRoomCommand(lobby(), 'host', { type: 'set-word-list', mode: 'extended' });
  room = roles(room);
  const toggle = { type: 'set-word-list' as const, mode: 'standard' as const };
  assert.throws(() => applyRoomCommand(room, 'host', toggle), /fixed/);
  room = applyRoomCommand(room, 'host', { type: 'start-round' });
  assert.throws(() => applyRoomCommand(room, 'host', toggle), /fixed/);
  const settings = room.wordList;
  room = applyRoomCommand(room, 'host', { type: 'restart-round' });
  assert.deepEqual(room.wordList, settings);
  room = applyRoomCommand(room, 'host', { type: 'game', action: { type: 'clue', word: 'QZXQZX', count: 1 } });
  room = applyRoomCommand(room, 'r2', { type: 'guess-selection', cardIds: [room.game!.cards.find(card => card.identity === 'assassin')!.id] });
  assert.throws(() => applyRoomCommand(room, 'host', toggle), /fixed/);
  room = applyRoomCommand(room, 'host', { type: 'next-round' });
  for (const p of room.players) room = applyRoomCommand(room, p.id, { type: 'lock-role', locked: true });
  room = applyRoomCommand(room, 'host', { type: 'start-round' });
  assert.deepEqual(room.wordList, settings);
  room = applyRoomCommand(room, 'b1', { type: 'game', action: { type: 'clue', word: 'QZXQZX', count: 1 } });
  // Give the leading Blue team its second win and open a fresh match.
  room.game!.cards = room.game!.cards.map(card => card.identity === 'blue' ? { ...card, revealed: true } : card);
  const lastBlue = room.game!.cards.find(card => card.identity === 'blue')!;
  lastBlue.revealed = false;
  room = applyRoomCommand(room, 'b2', { type: 'guess-selection', cardIds: [lastBlue.id] });
  assert.equal(room.phase, 'complete');
  room = applyRoomCommand(room, 'host', { type: 'new-match' });
  assert.deepEqual(room.wordList, settings);
  room = applyRoomCommand(room, 'host', toggle);
  assert.deepEqual(room.wordList, { mode: 'standard' });
});

test('legacy room projection supplies Extended without changing the existing board', () => {
  const room = playing();
  const { wordList: _wordList, ...legacy } = room;
  const projected = projectRoom(legacy as RoomState, 'r2');
  assert.deepEqual(projected.wordList, { mode: 'extended' });
  assert.deepEqual(projected.game!.cards.map(card => card.word), room.game!.cards.map(card => card.word));
  assert.ok(projected.game!.cards.every(card => card.identity === null));
});
