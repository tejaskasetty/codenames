import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { applyAction, createGame, createOpeningGame, remainingAgents } from './game';
import { roomWordList, wordKey, wordPool } from '../wordpacks/catalog';
import { FIELD_NOTES } from '../wordpacks/field-notes';
import { STANDARD_WORDS } from '../wordpacks/standard';

function seeded(seed: number) { return () => { seed = Math.imul(seed, 1664525) + 1013904223 | 0; return (seed >>> 0) / 4294967296; }; }

test('Standard is the verified original English base pack, with 400 distinct entries', () => {
  assert.equal(STANDARD_WORDS.length, 400);
  assert.equal(new Set(STANDARD_WORDS.map(wordKey)).size, 400);
  assert.equal(createHash('sha256').update(STANDARD_WORDS.join('\n') + '\n').digest('hex'),
    'd681d6af295938eb3a1bb1dec53045df11fdcd9e1251c657fdbc07c9c2c9aed9');
  assert.ok(STANDARD_WORDS.includes('ICE CREAM'));
});

test('Extended automatically combines the built-in collections with no manual entries', () => {
  const pool = wordPool({ mode: 'extended' });
  assert.equal(FIELD_NOTES.length, 132);
  assert.equal(pool.length, 499);
  for (const word of [...STANDARD_WORDS, ...FIELD_NOTES]) assert.ok(pool.includes(word), word);
  assert.equal(new Set(pool.map(wordKey)).size, pool.length);
  assert.deepEqual(wordPool({ mode: 'standard' }), STANDARD_WORDS);
});

test('retired manual-entry fields cannot add words to either automatic pool', () => {
  for (const mode of ['standard', 'extended'] as const) {
    const legacy = { wordList: { mode, customWords: ['FORGEDINJECTION'] } };
    const settings = roomWordList(legacy);
    assert.deepEqual(settings, { mode });
    assert.ok(!wordPool(legacy.wordList).includes('FORGEDINJECTION'));
    assert.ok(!wordPool(settings).includes('FORGEDINJECTION'));
  }
});

test('selected pools deal 25 distinct contacts with correct identity counts for either starter', () => {
  const additions = FIELD_NOTES.filter(word => !STANDARD_WORDS.includes(word));
  const encountered = new Set<string>();
  for (const mode of ['standard', 'extended'] as const) for (const team of ['red', 'blue'] as const) for (let seed = 0; seed < 80; seed++) {
    const pool = wordPool({ mode });
    const game = createGame(seeded(seed), team, pool);
    assert.equal(game.cards.length, 25);
    assert.equal(new Set(game.cards.map(card => wordKey(card.word))).size, 25);
    assert.ok(game.cards.every(card => pool.includes(card.word)));
    assert.equal(remainingAgents(game, team), 9);
    assert.equal(remainingAgents(game, team === 'red' ? 'blue' : 'red'), 8);
    assert.equal(game.cards.filter(card => card.identity === 'neutral').length, 7);
    assert.equal(game.cards.filter(card => card.identity === 'assassin').length, 1);
    if (mode === 'extended') for (const card of game.cards) encountered.add(card.word);
  }
  assert.ok(additions.some(word => encountered.has(word)), 'Extended deals words beyond the Standard pool');
  assert.throws(() => createGame(Math.random, 'red', STANDARD_WORDS.slice(0, 24)), /25 distinct/);
  assert.throws(() => createGame(Math.random, 'red', [...STANDARD_WORDS, 'ICECREAM']), /25 distinct/);
});

test('compound card clues reject joined spellings, components and common component forms', () => {
  for (const [cardWord, clueWord] of [['ICE CREAM', 'ICECREAM'], ['ICE CREAM', 'CREAMING'], ['LOCH NESS', 'NESS'],
    ['SCUBA DIVER', 'DIVERS'], ["TRAVELLER'S TALE", 'TALES'], ['PAPER-PLANE', 'PLANE']]) {
    const opening = createOpeningGame();
    const game = { ...opening, phase: 'clue' as const, clue: null,
      cards: opening.cards.map((card, i) => i === 0 ? { ...card, word: cardWord } : card) };
    assert.throws(() => applyAction(game, { type: 'clue', word: clueWord, count: 1 }, 'spymaster'), /common word form/);
    game.cards[0] = { ...game.cards[0], revealed: true };
    assert.equal(applyAction(game, { type: 'clue', word: clueWord, count: 1 }, 'spymaster').phase, 'guess');
  }
});
