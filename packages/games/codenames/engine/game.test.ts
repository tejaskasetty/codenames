import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { applyAction, createGame, createOpeningGame, projectGame, remainingAgents, RuleError, validateSelection, type GameState, type Identity, type Team } from './game';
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

test('correct contacts consume exactly the clue allowance with no extra +1', () => {
  let game = createOpeningGame();
  assert.equal(game.guessesRemaining, 2);
  game = contact(game, 'red');
  assert.equal(game.guessesRemaining, 1);
  assert.equal(remainingAgents(game, 'red'), 8);
  assert.equal(game.activeTeam, 'red');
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
  assert.equal(game.guessesRemaining, 3);
});

test('local session emits changes, keeps stable projections, and rematches with alternating starters', () => {
  const session = new LocalGameSession(createOpeningGame());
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
  assert.deepEqual(next.guessBank, { red: 0, blue: 0 });
  assert.ok(next.cards.every(c => !c.revealed && c.identity === null));
  unsubscribe(); session.rematch();
  assert.equal(notifications, 2);
  assert.equal(session.getView('operative').startingTeam, 'red');
});

test('unused guesses accumulate separately per team and are added without an extra bonus', () => {
  let game = createOpeningGame();
  game = contact(game, 'red');
  game = applyAction(game, { type: 'end-turn' }, 'operative');
  assert.deepEqual(game.guessBank, { red: 1, blue: 0 });
  game = applyAction(game, { type: 'clue', word: 'MYSTERY', count: 3 }, 'spymaster');
  assert.equal(game.guessesRemaining, 3);
  game = applyAction(game, { type: 'end-turn' }, 'operative');
  assert.deepEqual(game.guessBank, { red: 1, blue: 3 });
  game = applyAction(game, { type: 'clue', word: 'CONNECTION', count: 2 }, 'spymaster');
  assert.equal(game.guessesRemaining, 3);
  assert.equal(game.guessAllowance, 3);
  assert.equal(game.clue?.carriedGuesses, 1);
  assert.deepEqual(game.guessBank, { red: 0, blue: 3 });
  game = applyAction(game, { type: 'end-turn' }, 'operative');
  assert.deepEqual(game.guessBank, { red: 3, blue: 3 });
  game = applyAction(game, { type: 'clue', word: 'FABRIC', count: 2 }, 'spymaster');
  assert.equal(game.guessesRemaining, 5);
  assert.equal(game.clue?.carriedGuesses, 3);
});

test('a wrong contact spends one guess and banks the unused balance', () => {
  const game = contact(createOpeningGame(), 'neutral');
  assert.equal(game.activeTeam, 'blue');
  assert.equal(game.guessBank.red, 1);
  assert.equal(game.guessesRemaining, 0);
});

test('selection accepts multiple contacts up to the budget without spending guesses', () => {
  const game = createOpeningGame();
  validateSelection(game, ['card-0', 'card-6'], 'operative');
  assert.equal(game.guessesRemaining, 2);
  assert.ok(game.cards.every(card => !card.revealed));
  for (const ids of [[], ['card-0', 'card-6', 'card-3'], ['card-0', 'card-0'], ['missing']])
    assert.throws(() => validateSelection(game, ids, 'operative'), RuleError);
  assert.throws(() => validateSelection(game, ['card-0'], 'spymaster'), RuleError);
  const next = contact(game, 'red');
  assert.throws(() => validateSelection(next, ['card-0'], 'operative'), RuleError);
});

test('starting a fresh session clears accumulated banks, scores and history', () => {
  const session = new LocalGameSession(createOpeningGame());
  session.dispatch({ type: 'end-turn' }, 'operative');
  assert.equal(session.getView('operative').guessBank.red, 2);
  session.start();
  const game = session.getView('operative');
  assert.equal(game.phase, 'clue');
  assert.equal(game.startingTeam, 'red');
  assert.deepEqual(game.guessBank, { red: 0, blue: 0 });
  assert.equal(game.guessesRemaining, 0);
  assert.equal(game.history.length, 0);
});


function clueTable(word: string) {
  const game = createOpeningGame();
  return { ...game, phase: 'clue' as const, clue: null, guessesRemaining: 0, guessAllowance: 0,
    cards: game.cards.map((card, i) => i === 0 ? { ...card, word } : card) };
}

test('clues reject unrevealed card words embedded anywhere, and parts of a card word', () => {
  for (const [card, word] of [
    ['MOON', ' moonlight '], ['MOON', 'HONEYMOON'], ['STONE', 'MILESTONES'],
    ['HONEY', 'HONEYBEE'], ['STAR', 'START'], ['TELESCOPE', 'SCOPE'],
    ['MOONLIGHT', 'MOON'], ['STONE', 'TONE'],
  ]) {
    const game = clueTable(card); const before = structuredClone(game);
    assert.throws(() => applyAction(game, { type: 'clue', word, count: 1 }, 'spymaster'), /common word form/);
    assert.deepEqual(game, before, `${card}/${word} must not change the turn, bank or history`);
  }
});

test('clues reject common plural and verb forms, including doubled consonants', () => {
  for (const [card, word] of [
    ['CHERRY', 'CHERRIES'], ['CHERRIES', 'CHERRY'], ['BURY', 'BURIED'],
    ['BURY', 'BURYING'], ['BURY', 'BURRYING'], ['BURIED', 'BURYING'],
    ['WAVE', 'WAVING'], ['WAVING', 'WAVE'], ['HOP', 'HOPPING'],
    ['CRY', 'CRIED'], ['LIE', 'LYING'], ['BOTTLE', 'BOTTLING'],
  ]) assert.throws(() => applyAction(clueTable(card), { type: 'clue', word, count: 1 }, 'spymaster'), RuleError, `${card}/${word}`);
});

test('clue restrictions cover unrevealed cards of either team, bystanders and the assassin', () => {
  for (const identity of ['red', 'blue', 'neutral', 'assassin'] as const) {
    const game = clueTable('SATELLITE');
    const index = game.cards.findIndex(card => card.identity === identity);
    game.cards[index] = { ...game.cards[index], word: 'WAVE' };
    assert.throws(() => applyAction(game, { type: 'clue', word: 'WAVING', count: 1 }, 'spymaster'), RuleError, identity);
  }
});

test('related meanings stay valid and revealed card words no longer restrict clues', () => {
  for (const [card, word] of [['MOON', 'MONDAY'], ['STONE', 'ROCK'], ['BURY', 'FUNERAL']]) {
    assert.equal(applyAction(clueTable(card), { type: 'clue', word, count: 1 }, 'spymaster').clue!.word, word);
  }
  const game = clueTable('BURY'); game.cards[0] = { ...game.cards[0], revealed: true };
  assert.equal(applyAction(game, { type: 'clue', word: 'BURIED', count: 1 }, 'spymaster').phase, 'guess');
});
