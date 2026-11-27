import { applyAction, createGame, otherTeam, projectGame, validateSelection, type GameAction, type GameState, type GameView, type Role, type Team } from '../games/codenames/engine/game';

export type RoomPhase = 'lobby' | 'roles' | 'playing' | 'between-rounds' | 'complete';
export interface RoomPlayer {
  id: string; name: string; team: Team | null; role: Role;
  teamLocked: boolean; roundReady: boolean; tokenHash: string;
}
export type PublicPlayer = Omit<RoomPlayer, 'tokenHash'>;
export interface QueuedPlayer extends RoomPlayer { approved: boolean }
export type PublicQueuedPlayer = Omit<QueuedPlayer, 'tokenHash'>;
export interface RoundResult {
  round: number; winner: Team; reason: 'agents' | 'assassin';
  boardId: string; starter: Team; finishedAt: number;
}
export interface RoomState {
  code: string; hostId: string; revision: number; phase: RoomPhase;
  players: RoomPlayer[]; bestOf: number; round: number; score: Record<Team, number>;
  results: RoundResult[]; matchWinner: Team | null; game: GameState | null;
  lastReveal: { id: string; cardIds: string[]; at: number } | null;
  selections: Record<string, string[]>;
  queue: QueuedPlayer[];
  recentCommands: string[]; createdAt: number; expiresAt: number;
}
export interface RoomView extends Omit<RoomState, 'players' | 'game' | 'recentCommands' | 'queue'> {
  players: PublicPlayer[]; game: GameView | null; youId: string; winsNeeded: number;
  queue: PublicQueuedPlayer[];
}
export type RoomCommand =
  | { type: 'set-team'; team: Team }
  | { type: 'lock-team'; locked: boolean }
  | { type: 'set-format'; bestOf: number }
  | { type: 'start-match' }
  | { type: 'set-role'; role: Role }
  | { type: 'lock-role'; locked: boolean }
  | { type: 'shuffle-roles' }
  | { type: 'start-round' }
  | { type: 'restart-round' }
  | { type: 'approve-player'; playerId: string }
  | { type: 'reject-player'; playerId: string }
  | { type: 'next-round' }
  | { type: 'new-match' }
  | { type: 'remove-player'; playerId: string }
  | { type: 'game'; action: GameAction }
  | { type: 'guess-selection'; cardIds: string[] }
  | { type: 'set-selection'; cardIds: string[] };

export class RoomError extends Error {
  constructor(message: string, readonly status = 400) { super(message); this.name = 'RoomError'; }
}
export const targetWins = (bestOf: number) => Math.floor(bestOf / 2) + 1;
export function validFormat(bestOf: number) {
  return Number.isInteger(bestOf) && bestOf >= 1 && bestOf <= 99 && bestOf % 2 === 1;
}
export function newRoom(code: string, host: RoomPlayer, now = Date.now()): RoomState {
  return { code, hostId: host.id, revision: 1, phase: 'lobby', players: [host], bestOf: 3,
    round: 1, score: { red: 0, blue: 0 }, results: [], matchWinner: null, game: null,
    lastReveal: null, selections: {}, queue: [], recentCommands: [], createdAt: now, expiresAt: now + 24 * 60 * 60 * 1000 };
}
export function cleanName(input: unknown): string {
  if (typeof input !== 'string' || !input.trim() || input.trim().length > 24) throw new RoomError('Use a name between 1 and 24 characters.');
  return input.trim();
}
export function joinRoom(room: RoomState, player: RoomPlayer): RoomState {
  const everyone = [...room.players, ...(room.queue || [])];
  if (everyone.length >= 40) throw new RoomError('This room is full.');
  if (everyone.some(p => p.name.toLocaleLowerCase() === player.name.toLocaleLowerCase())) throw new RoomError('That name is already in this room.');
  return room.phase === 'lobby' ? { ...room, players: [...room.players, player] }
    : { ...room, queue: [...(room.queue || []), { ...player, approved: false }] };
}
export function teamsReady(room: { players: readonly Pick<RoomPlayer, 'team' | 'teamLocked'>[] }) {
  return room.players.length >= 4 && room.players.every(p => p.team !== null && p.teamLocked) &&
    (['red', 'blue'] as const).every(team => room.players.filter(p => p.team === team).length >= 2);
}
export function rolesReady(room: { players: readonly Pick<RoomPlayer, 'team' | 'role' | 'roundReady'>[] }) {
  return room.players.every(p => p.roundReady) && (['red', 'blue'] as const).every(team => {
    const members = room.players.filter(p => p.team === team);
    return members.length >= 2 && members.filter(p => p.role === 'spymaster').length === 1;
  });
}
function resetRoles(room: RoomState): void {
  room.players = room.players.map(p => ({ ...p, role: 'operative', roundReady: false }));
}
function admitApproved(room: RoomState): void {
  if (room.phase === 'playing') return;
  const admitted = (room.queue || []).filter(p => p.approved && p.team && p.teamLocked);
  room.players.push(...admitted.map(({ approved: _approved, ...p }) => ({ ...p, role: 'operative' as const, roundReady: false })));
  room.queue = (room.queue || []).filter(p => !admitted.some(joined => joined.id === p.id));
}
function recordResult(room: RoomState, now: number): void {
  if (room.game?.phase !== 'finished' || !room.game.winner || room.results.some(r => r.round === room.round)) return;
  const winner = room.game.winner;
  room.score[winner]++;
  room.results.push({ round: room.round, winner, reason: room.game.finishReason!, boardId: room.game.id, starter: room.game.startingTeam, finishedAt: now });
  if (room.score[winner] >= targetWins(room.bestOf)) { room.matchWinner = winner; room.phase = 'complete'; }
  else room.phase = 'between-rounds';
  admitApproved(room);
}

/** Server-owned permissions and match state. Actor identity comes from its session token. */
export function applyRoomCommand(room: RoomState, actorId: string, command: RoomCommand, now = Date.now(), random: () => number = Math.random): RoomState {
  const next = structuredClone(room);
  next.selections ||= {};
  next.queue ||= [];
  const player = next.players.find(p => p.id === actorId);
  const queued = next.queue.find(p => p.id === actorId);
  if (queued) {
    if (command.type === 'set-team') {
      if (!['red', 'blue'].includes(command.team)) throw new RoomError('Choose Red or Blue.');
      if (queued.teamLocked) throw new RoomError('Unlock your team choice before changing sides.');
      queued.team = command.team; queued.approved = false;
    } else if (command.type === 'lock-team') {
      if (!queued.team || typeof command.locked !== 'boolean') throw new RoomError('Choose a team before requesting entry.');
      queued.teamLocked = command.locked; if (!command.locked) queued.approved = false;
    } else throw new RoomError('Wait for host approval and the end of the current round before playing.', 403);
    return next;
  }
  if (!player) throw new RoomError('Your player session is no longer in this room.', 401);
  const host = () => { if (player.id !== next.hostId) throw new RoomError('Only the host can do that.', 403); };
  const phase = (wanted: RoomPhase) => { if (next.phase !== wanted) throw new RoomError(wanted === 'lobby' ? 'Teams are fixed for this match.' : 'That action is unavailable at this stage.', 409); };
  switch (command.type) {
    case 'set-team':
      phase('lobby');
      if (!['red', 'blue'].includes(command.team)) throw new RoomError('Choose Red or Blue.');
      if (player.teamLocked) throw new RoomError('Unlock your team choice before changing sides.');
      player.team = command.team; break;
    case 'lock-team':
      phase('lobby'); if (typeof command.locked !== 'boolean') throw new RoomError('Choose whether to lock your team.');
      if (!player.team) throw new RoomError('Choose a team before locking in.');
      player.teamLocked = command.locked; break;
    case 'set-format':
      host(); phase('lobby'); if (!validFormat(command.bestOf)) throw new RoomError('Best-of must be an odd number from 1 to 99.');
      next.bestOf = command.bestOf; break;
    case 'remove-player':
      host(); phase('lobby');
      if (command.playerId === next.hostId) throw new RoomError('The host must remain in the room.');
      if (!next.players.some(p => p.id === command.playerId)) throw new RoomError('Player not found.');
      next.players = next.players.filter(p => p.id !== command.playerId); break;
    case 'start-match':
      host(); phase('lobby'); if (!teamsReady(next)) throw new RoomError('Both teams need at least two players, and everyone must lock in.');
      next.phase = 'roles'; resetRoles(next); break;
    case 'set-role':
      phase('roles'); if (!['operative', 'spymaster'].includes(command.role)) throw new RoomError('Choose a valid role.');
      if (command.role === 'spymaster' && next.players.some(p => p.team === player.team && p.id !== player.id && p.role === 'spymaster'))
        throw new RoomError('Your team already has a spymaster. They can step down, or your team can shuffle roles.');
      player.role = command.role; player.roundReady = false; break;
    case 'lock-role':
      phase('roles'); if (typeof command.locked !== 'boolean') throw new RoomError('Choose whether to lock your role.');
      player.roundReady = command.locked; break;
    case 'shuffle-roles': {
      phase('roles'); const members = next.players.filter(p => p.team === player.team);
      const chosen = members[Math.floor(random() * members.length)];
      next.players = next.players.map(p => p.team === player.team ? { ...p, role: p.id === chosen.id ? 'spymaster' : 'operative', roundReady: false } : p);
      break;
    }
    case 'start-round':
      host(); phase('roles'); if (!rolesReady(next)) throw new RoomError('Each team needs one spymaster, and every player must lock their role.');
      next.game = createGame(random, next.round % 2 === 1 ? 'red' : 'blue'); next.lastReveal = null; next.selections = {}; next.phase = 'playing'; break;
    case 'restart-round':
      host(); phase('playing');
      next.game = createGame(random, next.round % 2 === 1 ? 'red' : 'blue'); next.lastReveal = null; next.selections = {}; break;
    case 'approve-player': {
      host(); const waiting = next.queue.find(p => p.id === command.playerId);
      if (!waiting) throw new RoomError('That player is no longer waiting.', 409);
      if (!waiting.team || !waiting.teamLocked) throw new RoomError('That player must choose and lock a team first.');
      waiting.approved = true; admitApproved(next); break;
    }
    case 'reject-player':
      host(); if (!next.queue.some(p => p.id === command.playerId)) throw new RoomError('That player is no longer waiting.', 409);
      next.queue = next.queue.filter(p => p.id !== command.playerId); break;
    case 'next-round':
      host(); phase('between-rounds'); next.round++; next.phase = 'roles'; next.game = null; next.lastReveal = null; next.selections = {}; resetRoles(next); break;
    case 'new-match':
      host(); phase('complete'); next.phase = 'lobby'; next.round = 1; next.score = { red: 0, blue: 0 }; next.results = [];
      next.matchWinner = null; next.game = null; next.lastReveal = null; next.selections = {};
      next.players = next.players.map(p => ({ ...p, role: 'operative', teamLocked: false, roundReady: false })); break;
    case 'set-selection':
      phase('playing');
      if (!next.game || player.team !== next.game.activeTeam) throw new RoomError('It is the other team’s turn.', 403);
      if (player.role !== 'operative' || next.game.phase !== 'guess') throw new RoomError('Only operatives can select contacts after a clue.', 403);
      if (!Array.isArray(command.cardIds) || command.cardIds.some(id => typeof id !== 'string')) throw new RoomError('Choose valid contacts.');
      if (command.cardIds.length) validateSelection(next.game, command.cardIds, player.role);
      next.selections[player.id] = [...command.cardIds];
      break;
    case 'game':
    case 'guess-selection': {
      phase('playing');
      if (!next.game || player.team !== next.game.activeTeam) throw new RoomError('It is the other team’s turn.', 403);
      const before = next.game;
      if (command.type === 'guess-selection') {
        if (!Array.isArray(command.cardIds) || command.cardIds.some(id => typeof id !== 'string')) throw new RoomError('Choose valid contacts.');
        validateSelection(before, command.cardIds, player.role);
        const revealed: string[] = [];
        for (const cardId of command.cardIds) {
          if (next.game.phase !== 'guess' || next.game.turn !== before.turn) break;
          next.game = applyAction(next.game, { type: 'guess', cardId }, player.role); revealed.push(cardId);
        }
        next.lastReveal = { id: `${next.game.id}-${next.game.history.length}`, cardIds: revealed, at: now };
      } else {
        if (!command.action || !['clue', 'guess', 'end-turn'].includes(command.action.type)) throw new RoomError('Unknown game action.');
        next.game = applyAction(before, command.action, player.role);
        next.lastReveal = command.action.type === 'guess' ? { id: `${next.game.id}-${next.game.history.length}`, cardIds: [command.action.cardId], at: now } : null;
      }
      if (next.game.turn !== before.turn || next.game.phase !== 'guess') next.selections = {};
      else for (const id of Object.keys(next.selections)) next.selections[id] = next.selections[id].filter(cardId => next.game!.cards.some(c => c.id === cardId && !c.revealed)).slice(0, next.game.guessesRemaining);
      recordResult(next, now); break;
    }
    default: throw new RoomError('Unknown room action.');
  }
  return next;
}

export function projectRoom(room: RoomState, playerId: string): RoomView {
  const waiting = (room.queue || []).find(p => p.id === playerId);
  const player = room.players.find(p => p.id === playerId) || waiting;
  if (!player) throw new RoomError('Your player session is no longer in this room.', 401);
  const { recentCommands: _commands, players, game, queue, ...rest } = room;
  return { ...rest, players: players.map(({ tokenHash: _secret, ...p }) => p), youId: playerId,
    queue: (queue || []).map(({ tokenHash: _secret, ...p }) => p),
    selections: waiting ? {} : Object.fromEntries(Object.entries(room.selections || {}).filter(([id]) => players.some(p => p.id === id && p.team === player.team))),
    winsNeeded: targetWins(room.bestOf), game: game && !waiting ? projectGame(game, player.role) : null };
}
