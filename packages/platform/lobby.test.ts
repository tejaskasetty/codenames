import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { canStart, parseRoster, SAMPLE_PLAYERS, teamReadiness, validatePlayer } from './lobby';

test('each team must have exactly one spymaster and at least one operative', () => {
  assert.equal(canStart([]), false);
  assert.equal(canStart(SAMPLE_PLAYERS), true);
  for (const p of SAMPLE_PLAYERS) assert.equal(canStart(SAMPLE_PLAYERS.filter(other => other.id !== p.id)), false);
  assert.equal(teamReadiness(SAMPLE_PLAYERS, 'red').operatives.length, 1);
});
test('roster validation prevents duplicate names and multiple spymasters on one team', () => {
  assert.match(validatePlayer(SAMPLE_PLAYERS, { id: 'new', name: 'alex', team: 'blue', role: 'operative' })!, /already/);
  assert.match(validatePlayer(SAMPLE_PLAYERS, { id: 'new', name: 'Casey', team: 'red', role: 'spymaster' })!, /already/);
  assert.equal(validatePlayer(SAMPLE_PLAYERS, { ...SAMPLE_PLAYERS[0], name: '  Alex  ' }), null);
  assert.equal(validatePlayer(SAMPLE_PLAYERS, { id: 'new', name: 'Casey', team: 'red', role: 'operative' }), null);
});
test('stored local rosters are checked before being restored', () => {
  assert.deepEqual(parseRoster(SAMPLE_PLAYERS), SAMPLE_PLAYERS);
  assert.deepEqual(parseRoster([{ id: 'bad', name: 'X', team: 'green', role: 'operative' }]), []);
  assert.deepEqual(parseRoster([...SAMPLE_PLAYERS, SAMPLE_PLAYERS[0]]), []);
  assert.deepEqual(parseRoster('invalid'), []);
});
