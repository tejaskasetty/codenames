import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { applyAction, createGame, createOpeningGame, projectGame, remainingAgents, RuleError, type GameState, type Identity, type Team } from './game';
import { LocalGameSession } from '../../../multiplayer/session';

function seeded(seed: number) { return () => { seed = Math.imul(seed, 1664525) + 1013904223 | 0; return (seed >>> 0) / 4294967296; }; }
function contact(state: GameState, identity: Identity) {
  const card = state.cards.find(c => c.identity === identity && !c.revealed)!;
  return applyAction(state, { type: 'guess', cardId: card.id }, 'operative');
}
function allButOne(state: GameState, team: Team) {
  let kept = false;
  return { ...state, cards: state.cards.map(card => {
    if (card.identity !== team) return card;
    if (!kept) { kept = true; return card; }
    return { ...card, revealed: true };
  }) };
}

test('new boards have 25 unique words and the correct distribution for either starter', () => {
  for (const team of ['red', 'blue'] as const) for (let seed = 0; seed < 50; seed++) {
    const game = createGame(seeded(seed), team);
    assert.equal(game.cards.length, 25);
    assert.equal(new Set(game.cards.map(c => c.word)).size, 25);
    assert.equal(remainingAgents(game, team), 9);
    assert.equal(remainingAgents(game, team === 'red' ? 'blue' : 'red'), 8);
    assert.equal(game.cards.filter(c => c.identity === 'neutral').length, 7);
    assert.equal(game.cards.filter(c => c.identity === 'assassin').length, 1);
    assert.equal(game.phase, 'clue');
  }
});

test('operative projection conceals every unrevealed identity; spymaster sees the key', () => {
  const game = createOpeningGame();
  assert.ok(projectGame(game, 'operative').cards.every(c => c.identity === null));
  assert.ok(projectGame(game, 'spymaster').cards.every(c => c.identity !== null));
  const next = contact(game, 'red');
  assert.equal(projectGame(next, 'operative').cards.filter(c => c.identity !== null).length, 1);
  assert.equal(game.cards.filter(c => c.revealed).length, 0, 'rule application must not mutate the previous state');
});

test('correct contacts decrement scores and allow the clue number plus one guesses', () => {
  let game = createOpeningGame();
  assert.equal(game.guessesRemaining, 3);
  game = contact(game, 'red');
  assert.equal(game.guessesRemaining, 2);
  assert.equal(remainingAgents(game, 'red'), 8);
  assert.equal(game.activeTeam, 'red');
  game = contact(game, 'red');
  assert.equal(game.guessesRemaining, 1);
  game = contact(game, 'red');
  assert.equal(game.activeTeam, 'blue');
  assert.equal(game.phase, 'clue');
  assert.equal(game.clue, null);
  assert.equal(game.turn, 2);
});

test('bystanders and opposing agents end the turn, with opposing contacts affecting their score', () => {
  for (const identity of ['neutral', 'blue'] as const) {
    const game = contact(createOpeningGame(), identity);
    assert.equal(game.activeTeam, 'blue');
    assert.equal(game.phase, 'clue');
    assert.equal(game.guessesRemaining, 0);
    assert.equal(remainingAgents(game, 'blue'), identity === 'blue' ? 7 : 8);
  }
});

test('assassin immediately awards the mission to the opposing team and rejects further actions', () => {
  const game = contact(createOpeningGame(), 'assassin');
  assert.equal(game.winner, 'blue');
  assert.equal(game.finishReason, 'assassin');
  assert.equal(game.phase, 'finished');
  assert.ok(projectGame(game, 'operative').cards.every(c => c.identity !== null));
  assert.throws(() => contact(game, 'red'), RuleError);
});

test('the last agent wins for its owner, including an opponent revealing it', () => {
  for (const team of ['red', 'blue'] as const) {
    const game = contact(allButOne(createOpeningGame(), team), team);
    assert.equal(game.winner, team);
    assert.equal(game.finishReason, 'agents');
    assert.equal(game.phase, 'finished');
  }
});

test('clues enforce role, phase, one word, board restrictions, and valid counts', () => {
  const game = createGame(seeded(10));
  for (const word of ['', 'two words', 'HI-THERE', '123', game.cards[0].word, 'a'.repeat(25)])
    assert.throws(() => applyAction(game, { type: 'clue', word, count: 2 }, 'spymaster'), RuleError);
  for (const count of [0, -1, 1.5, 10, Number.NaN])
    assert.throws(() => applyAction(game, { type: 'clue', word: 'CONNECTION', count }, 'spymaster'), RuleError);
  assert.throws(() => applyAction(game, { type: 'clue', word: 'CONNECTION', count: 2 }, 'operative'), RuleError);
  const next = applyAction(game, { type: 'clue', word: '  connection  ', count: 2 }, 'spymaster');
  assert.equal(next.clue?.word, 'CONNECTION');
  assert.throws(() => applyAction(next, { type: 'clue', word: 'OTHER', count: 2 }, 'spymaster'), RuleError);
});

test('guesses reject invalid roles, missing cards, repeated contacts, and pre-clue guesses', () => {
  const game = createOpeningGame();
  assert.throws(() => applyAction(game, { type: 'guess', cardId: game.cards[0].id }, 'spymaster'), RuleError);
  assert.throws(() => applyAction(game, { type: 'guess', cardId: 'missing' }, 'operative'), RuleError);
  const next = applyAction(game, { type: 'guess', cardId: game.cards[0].id }, 'operative');
  assert.throws(() => applyAction(next, { type: 'guess', cardId: game.cards[0].id }, 'operative'), RuleError);
  assert.throws(() => applyAction(createGame(), { type: 'guess', cardId: 'card-0' }, 'operative'), RuleError);
  assert.throws(() => applyAction(createGame(), { type: 'end-turn' }, 'operative'), RuleError);
});

test('end turn passes to the other team and allows a new clue', () => {
  let game = applyAction(createOpeningGame(), { type: 'end-turn' }, 'operative');
  assert.equal(game.activeTeam, 'blue');
  assert.equal(game.clue, null);
  game = applyAction(game, { type: 'clue', word: 'MYSTERY', count: 3 }, 'spymaster');
  assert.equal(game.clue?.team, 'blue');
  assert.equal(game.guessesRemaining, 4);
});

test('local session emits changes, keeps stable projections, and rematches with alternating starters', () => {
  const session = new LocalGameSession();
  let notifications = 0;
  const unsubscribe = session.subscribe(() => notifications++);
  const before = session.getView('operative');
  assert.equal(before, session.getView('operative'));
  session.dispatch({ type: 'guess', cardId: 'card-0' }, 'operative');
  assert.equal(notifications, 1);
  assert.notEqual(before, session.getView('operative'));
  session.rematch();
  const next = session.getView('operative');
  assert.equal(next.startingTeam, 'blue');
  assert.equal(next.phase, 'clue');
  assert.equal(next.remaining.blue, 9);
  assert.equal(next.history.length, 0);
  assert.ok(next.cards.every(c => !c.revealed && c.identity === null));
  unsubscribe(); session.rematch();
  assert.equal(notifications, 2);
  assert.equal(session.getView('operative').startingTeam, 'red');
});
