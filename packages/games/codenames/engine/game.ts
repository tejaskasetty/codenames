import { FIELD_NOTES } from '../wordpacks/field-notes';
import { wordKey } from '../wordpacks/catalog';

export type Team = 'red' | 'blue';
export type Role = 'operative' | 'spymaster';
export type Identity = Team | 'neutral' | 'assassin';
export type Phase = 'clue' | 'guess' | 'finished';
export interface Card { id: string; word: string; identity: Identity; revealed: boolean }
export interface Clue { word: string; count: number; carriedGuesses: number; team: Team; turn: number }
export interface LogEntry {
  id: number;
  kind: 'clue' | 'guess' | 'pass' | 'win' | 'timeout';
  team: Team;
  text: string;
  identity?: Identity;
}
export interface GameState {
  id: string;
  cards: Card[];
  activeTeam: Team;
  startingTeam: Team;
  phase: Phase;
  turn: number;
  clue: Clue | null;
  guessesRemaining: number;
  guessAllowance: number;
  guessBank: Record<Team, number>;
  winner: Team | null;
  finishReason: 'agents' | 'assassin' | null;
  history: LogEntry[];
}
export interface CardView extends Omit<Card, 'identity'> { identity: Identity | null }
export interface GameView extends Omit<GameState, 'cards'> {
  cards: CardView[];
  remaining: Record<Team, number>;
}
export type GameAction =
  | { type: 'clue'; word: string; count: number }
  | { type: 'guess'; cardId: string }
  | { type: 'end-turn' };

export class RuleError extends Error { name = 'RuleError'; }
export const otherTeam = (team: Team): Team => team === 'red' ? 'blue' : 'red';
export const remainingAgents = (state: Pick<GameState, 'cards'>, team: Team) =>
  state.cards.filter(card => card.identity === team && !card.revealed).length;

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function createGame(random: () => number = Math.random, startingTeam: Team = 'red', words: readonly string[] = FIELD_NOTES): GameState {
  if (words.length < 25 || new Set(words.map(wordKey)).size !== words.length) throw new RuleError('A board needs at least 25 distinct words.');
  const identities: Identity[] = shuffled([
    ...Array<Identity>(9).fill(startingTeam),
    ...Array<Identity>(8).fill(otherTeam(startingTeam)),
    ...Array<Identity>(7).fill('neutral'), 'assassin' as const,
  ], random);
  return {
    id: `field-${Math.floor(random() * 0xffffff).toString(36)}`,
    cards: shuffled(words, random).slice(0, 25).map((word, i) => ({
      id: `card-${i}`, word, identity: identities[i], revealed: false,
    })),
    activeTeam: startingTeam, startingTeam, phase: 'clue', turn: 1,
    clue: null, guessesRemaining: 0, guessAllowance: 0, guessBank: { red: 0, blue: 0 },
    winner: null, finishReason: null, history: [],
  };
}

/** A ready-to-play opening table; subsequent games are freshly shuffled. */
export function createOpeningGame(): GameState {
  const identities: Identity[] = [
    'red', 'blue', 'neutral', 'red', 'blue',
    'neutral', 'red', 'blue', 'red', 'neutral',
    'blue', 'red', 'neutral', 'blue', 'assassin',
    'red', 'neutral', 'blue', 'red', 'blue',
    'neutral', 'red', 'blue', 'neutral', 'red',
  ];
  const state = createGame(() => 0.5);
  state.cards = FIELD_NOTES.slice(0, 25).map((word, i) => ({
    id: `card-${i}`, word, identity: identities[i], revealed: false,
  }));
  return applyAction(state, { type: 'clue', word: 'ORBIT', count: 2 }, 'spymaster');
}

function log(state: GameState, entry: Omit<LogEntry, 'id'>): GameState {
  return { ...state, history: [...state.history, { ...entry, id: state.history.length + 1 }] };
}

function finish(state: GameState, winner: Team, reason: 'agents' | 'assassin'): GameState {
  return log({ ...state, phase: 'finished', winner, finishReason: reason, guessesRemaining: 0 }, {
    kind: 'win', team: winner,
    text: reason === 'assassin' ? 'The assassin was contacted. Mission over.' : 'Every agent is home. Mission accomplished.',
  });
}

function nextTurn(state: GameState): GameState {
  return { ...state, activeTeam: otherTeam(state.activeTeam), turn: state.turn + 1,
    phase: 'clue', clue: null, guessesRemaining: 0, guessAllowance: 0,
    guessBank: { ...state.guessBank, [state.activeTeam]: state.guessesRemaining } };
}

/** Called only by the room server after its canonical stage deadline expires. */
export function expireStage(state: GameState): GameState {
  if (state.phase === 'finished') return state;
  const unused = state.phase === 'guess' ? state.guessesRemaining : state.guessBank[state.activeTeam];
  return nextTurn(log({ ...state, guessesRemaining: unused }, {
    kind: 'timeout', team: state.activeTeam,
    text: state.phase === 'clue' ? 'Clue time expired. Turn passed.' : `Guessing time expired. ${unused} unused guesses banked.`,
  }));
}

/** Validates a staged queue before the first reveal. Selection itself spends nothing. */
export function validateSelection(state: GameView | GameState, ids: readonly string[], role: Role): void {
  if (role !== 'operative' || state.phase !== 'guess') throw new RuleError('Only operatives can select contacts after a clue.');
  if (ids.length === 0) throw new RuleError('Select at least one contact.');
  if (ids.length > state.guessesRemaining) throw new RuleError(`You have ${state.guessesRemaining} guesses available.`);
  if (new Set(ids).size !== ids.length) throw new RuleError('Each contact can only be selected once.');
  for (const id of ids) {
    const card = state.cards.find(candidate => candidate.id === id);
    if (!card || card.revealed) throw new RuleError('Select only unrevealed contacts on this table.');
  }
}

/** Small, deterministic spelling checks; related meanings remain valid clues. */
function clueWordForms(word: string): Set<string> {
  const forms = new Set([word]);
  const addStem = (stem: string, silentE = false) => {
    if (stem.length < 3) return;
    forms.add(stem);
    if (silentE) forms.add(stem + 'E');
    // Handles doubled consonants in endings, including a repeated-letter typo.
    forms.add(stem.replace(/([B-DF-HJ-NP-TV-Z])\1+/g, '$1'));
  };
  if (word.endsWith('S') && !word.endsWith('SS')) addStem(word.slice(0, -1));
  if (/(CH|SH|S|X|Z)ES$/.test(word)) addStem(word.slice(0, -2));
  if (word.endsWith('IES') || word.endsWith('IED')) addStem(word.slice(0, -3) + 'Y');
  for (const ending of ['ING', 'ED']) {
    if (!word.endsWith(ending)) continue;
    const stem = word.slice(0, -ending.length);
    addStem(stem, true);
    if (ending === 'ED' && stem.endsWith('I')) addStem(stem.slice(0, -1) + 'Y');
    if (ending === 'ING' && stem.endsWith('Y')) addStem(stem.slice(0, -1) + 'IE');
  }
  return forms;
}

/** Pure rules boundary. Transport/server implementations can reuse it unchanged. */
export function applyAction(state: GameState, action: GameAction, role: Role): GameState {
  if (state.phase === 'finished') throw new RuleError('This mission is complete. Start a rematch.');
  if (action.type === 'clue') {
    if (role !== 'spymaster') throw new RuleError('Only the spymaster can send a clue.');
    if (state.phase !== 'clue') throw new RuleError('A clue has already been sent this turn.');
    const word = action.word.trim().toUpperCase();
    if (!/^[A-Z]+$/.test(word)) throw new RuleError('Use a single word, with letters only.');
    if (word.length > 24) throw new RuleError('Keep your clue to 24 letters or fewer.');
    if (!Number.isInteger(action.count) || action.count < 1 || action.count > remainingAgents(state, state.activeTeam))
      throw new RuleError('Choose a number up to your remaining agents.');
    const forms = clueWordForms(word);
    const conflict = state.cards.find(card => {
      if (card.revealed) return false;
      // Official and custom packs include compounds such as ICE CREAM.
      const parts = [wordKey(card.word), ...card.word.toUpperCase().replace(/['’]/g, '').split(/[^A-Z]+/).filter(Boolean)];
      return parts.some(tableWord => word.includes(tableWord) || tableWord.includes(word) ||
        [...clueWordForms(tableWord)].some(form => forms.has(form)));
    });
    if (conflict) throw new RuleError(`Your clue cannot use “${conflict.word}”, part of it, or a common word form while that card is unrevealed.`);
    const carriedGuesses = state.guessBank[state.activeTeam];
    const allowance = action.count + carriedGuesses;
    const clue = { word, count: action.count, carriedGuesses, team: state.activeTeam, turn: state.turn };
    return log({ ...state, clue, phase: 'guess', guessesRemaining: allowance, guessAllowance: allowance,
      guessBank: { ...state.guessBank, [state.activeTeam]: 0 } }, {
      kind: 'clue', team: state.activeTeam, text: `${word} · ${action.count}`,
    });
  }
  if (role !== 'operative') throw new RuleError('Switch to operative view to make a guess.');
  if (state.phase !== 'guess') throw new RuleError('Wait for your spymaster to send a clue.');
  if (action.type === 'end-turn') return nextTurn(log(state, {
    kind: 'pass', team: state.activeTeam, text: `Ended the turn. ${state.guessesRemaining} unused guesses banked.`,
  }));
  const card = state.cards.find(candidate => candidate.id === action.cardId);
  if (!card) throw new RuleError('That card is not on the table.');
  if (card.revealed) throw new RuleError('That card has already been revealed.');
  let next = log({ ...state, guessesRemaining: state.guessesRemaining - 1,
    cards: state.cards.map(candidate => candidate.id === card.id ? { ...candidate, revealed: true } : candidate),
  }, { kind: 'guess', team: state.activeTeam, text: card.word, identity: card.identity });
  if (card.identity === 'assassin') return finish(next, otherTeam(state.activeTeam), 'assassin');
  // An opponent's last agent wins for them, even when revealed by the other team.
  for (const team of ['red', 'blue'] as const)
    if (remainingAgents(next, team) === 0) return finish(next, team, 'agents');
  if (card.identity !== state.activeTeam || next.guessesRemaining === 0) next = nextTurn(next);
  return next;
}

/** Operative render models never contain unrevealed identities. */
export function projectGame(state: GameState, role: Role): GameView {
  return { ...state, remaining: { red: remainingAgents(state, 'red'), blue: remainingAgents(state, 'blue') },
    cards: state.cards.map(card => ({ ...card,
      identity: role === 'spymaster' || card.revealed || state.phase === 'finished' ? card.identity : null,
    })),
  };
}
