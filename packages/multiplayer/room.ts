import { cloneGameData } from '../platform/clone';
import { HOST_RECOVERY_MS, roomEndedMessage, hostRecovery, maintainRoomPresence, playerOnline, presenceView, roomIdleClosesAt, type PresenceSnapshot, type RoomPresenceView } from './presence';
import { applyAction, createGame, expireStage, otherTeam, projectGame, validateSelection, type GameAction, type GameState, type GameView, type Role, type Team } from '../games/codenames/engine/game';
import { roomWordList, validWordListMode, wordPool, type WordListMode, type WordListSettings } from '../games/codenames/wordpacks/catalog';

export type TimerMode = 'soft' | 'strict';
export const roomTimerMode = (room: { timerMode?: TimerMode }): TimerMode => room.timerMode === 'soft' ? 'soft' : 'strict';
export interface TimeLimits { clueSeconds: number; guessSeconds: number }
export const DEFAULT_TIME_LIMITS: Readonly<TimeLimits> = { clueSeconds: 90, guessSeconds: 120 };
// Rooms persisted before timers were introduced retain their untimed rules.
export const roomTimeLimits = (room: { timeLimits?: TimeLimits }): TimeLimits => room.timeLimits || { clueSeconds: 0, guessSeconds: 0 };
export function validTimeLimit(seconds: number) {
  return Number.isInteger(seconds) && (seconds === 0 || seconds >= 5 && seconds <= 1800);
}

export type RoomVisibility = 'private' | 'public';
export const roomVisibility = (room: { visibility?: RoomVisibility }): RoomVisibility => room.visibility === 'public' ? 'public' : 'private';
export function validVisibility(value: unknown): value is RoomVisibility { return value === 'private' || value === 'public'; }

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
  code: string; hostId: string; revision: number; phase: RoomPhase; visibility: RoomVisibility;
  players: RoomPlayer[]; bestOf: number; round: number; score: Record<Team, number>;
  results: RoundResult[]; matchWinner: Team | null; game: GameState | null;
  lastReveal: { id: string; cardIds: string[]; at: number } | null;
  selections: Record<string, string[]>;
  queue: QueuedPlayer[];
  wordList: WordListSettings;
  timeLimits: TimeLimits; timerMode: TimerMode; stageDeadlineAt: number | null;
  recentCommands: string[]; createdAt: number; expiresAt: number;
  presenceStartedAt?: number; hostVotes?: Record<string, string>; endedAt?: number | null; endReason?: 'inactive' | 'empty';
  lastHostChange?: { from: string; to: string; at: number } | null;
  hostDeparture?: { playerId: string; name: string; at: number; reason: 'left' | 'disconnected' } | null;
  hostReturnSession?: RoomPlayer | null;
}
export interface RoomView extends Omit<RoomState, 'players' | 'game' | 'recentCommands' | 'queue' | 'hostVotes' | 'hostReturnSession'> {
  players: PublicPlayer[]; game: GameView | null; youId: string; winsNeeded: number;
  queue: PublicQueuedPlayer[];
  serverNow: number; presence?: RoomPresenceView;
}
/** The unauthenticated directory never projects a board, roster or player session. */
export interface PublicRoomSummary {
  code: string; hostName: string; playerCount: number; phase: RoomPhase; bestOf: number; round: number;
}
export function publicRoomSummary(room: RoomState, now: number, presence?: PresenceSnapshot): PublicRoomSummary | null {
  if (room.endedAt != null || presence && (now >= roomIdleClosesAt(room, presence, now) ||
      !room.players.some(p => playerOnline(presence, p.id, now)))) return null;
  if (roomVisibility(room) !== 'public' || room.expiresAt <= now || room.players.length === 0 || room.players.length + (room.queue?.length || 0) >= 40) return null;
  return { code: room.code, hostName: room.players.find(p => p.id === room.hostId)?.name || room.hostDeparture?.name || 'Host',
    playerCount: room.players.length, phase: room.phase, bestOf: room.bestOf, round: room.round };
}
export type RoomCommand =
  | { type: 'vote-host'; hostId: string; playerId: string }
  | { type: 'join-team'; team: Team }
  | { type: 'leave-team' }
  | { type: 'set-team'; team: Team }
  | { type: 'lock-team'; locked: boolean }
  | { type: 'set-format'; bestOf: number }
  | { type: 'set-word-list'; mode: WordListMode }
  | { type: 'set-visibility'; visibility: RoomVisibility }
  | { type: 'set-time-limits'; clueSeconds: number; guessSeconds: number; timerMode?: TimerMode }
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
export function newRoom(code: string, host: RoomPlayer, now = Date.now(), visibility: RoomVisibility = 'private'): RoomState {
  return { code, hostId: host.id, revision: 1, visibility, phase: 'lobby', players: [host], bestOf: 3,
    round: 1, score: { red: 0, blue: 0 }, results: [], matchWinner: null, game: null,
    wordList: { mode: 'standard' },
    lastReveal: null, selections: {}, queue: [], timeLimits: { ...DEFAULT_TIME_LIMITS }, timerMode: 'strict', stageDeadlineAt: null,
    presenceStartedAt: now, hostVotes: {}, endedAt: null, lastHostChange: null,
    recentCommands: [], createdAt: now, expiresAt: now + 24 * 60 * 60 * 1000 };
}

function startStageClock(room: RoomState, now: number): void {
  const stage = room.phase === 'playing' ? room.game?.phase : undefined;
  const limits = roomTimeLimits(room);
  const seconds = stage === 'clue' ? limits.clueSeconds : stage === 'guess' ? limits.guessSeconds : 0;
  room.stageDeadlineAt = seconds > 0 ? now + seconds * 1000 : null;
}

/** One authoritative transition; normal polling persists it even if nobody acts. */
export function expireRoomStage(room: RoomState, now = Date.now()): RoomState {
  if (room.endedAt != null || roomTimerMode(room) === 'soft' || room.phase !== 'playing' || !room.game || room.game.phase === 'finished' ||
      room.stageDeadlineAt == null || now < room.stageDeadlineAt) return room;
  const next = { ...room, game: expireStage(room.game), selections: {}, lastReveal: null };
  startStageClock(next, now);
  return next;
}
export function cleanName(input: unknown): string {
  if (typeof input !== 'string' || !input.trim() || input.trim().length > 24) throw new RoomError('Use a name between 1 and 24 characters.');
  return input.trim();
}
export function joinRoom(room: RoomState, player: RoomPlayer, returnTokenHash?: string): RoomState {
  if (room.endedAt != null) throw new RoomError(roomEndedMessage(room), 410);
  const everyone = [...room.players, ...(room.queue || [])];
  if (everyone.length >= 40) throw new RoomError('This room is full.');
  if (everyone.some(p => p.name.toLocaleLowerCase() === player.name.toLocaleLowerCase())) throw new RoomError('That name is already in this room.');
  const former = room.hostReturnSession;
  if (former && returnTokenHash === former.tokenHash && room.hostId === former.id &&
      room.hostDeparture?.playerId === former.id && player.name.toLocaleLowerCase() === former.name.toLocaleLowerCase() &&
      (room.phase === 'lobby' || room.phase === 'roles')) {
    // Reclaim by the saved session, never by display name alone. Explicit lobby
    // exit frees the team choice; pre-round teams remain fixed for the match.
    const restored = room.phase === 'roles' ? { ...former } : { ...player, id: former.id, tokenHash: former.tokenHash };
    return { ...room, players: [...room.players, restored], hostVotes: {}, hostDeparture: null, hostReturnSession: null };
  }
  return room.phase === 'lobby' ? { ...room, hostId: room.hostId || player.id, players: [...room.players, player] }
    : { ...room, queue: [...(room.queue || []), { ...player, approved: false }] };
}
function closeEmptyLobby(room: RoomState, now: number, explicitExit: boolean): RoomState {
  if (!explicitExit || room.players.length || room.queue.length) return room;
  return { ...room, endedAt: now, endReason: 'empty', stageDeadlineAt: null, hostVotes: {}, hostDeparture: null, hostReturnSession: null };
}

/** A team reserves a seat until explicit exit; a departed host starts a recovery countdown. */
export function leaveRoom(room: RoomState, actorId: string, now = Date.now(), releaseSeat = false): { room: RoomState; seatReserved: boolean } {
  const player = room.players.find(p => p.id === actorId);
  const queued = (room.queue || []).find(p => p.id === actorId);
  if (!player && !queued) throw new RoomError('Your player session is no longer in this room.', 401);
  if (queued) return queued.teamLocked && !releaseSeat ? { room, seatReserved: true }
    : { room: closeEmptyLobby({ ...room, queue: room.queue.filter(p => p.id !== actorId) }, now, releaseSeat), seatReserved: false };
  const canRelease = room.phase === 'lobby' || releaseSeat && room.phase === 'roles';
  if (!canRelease || player!.team !== null && !releaseSeat) return { room, seatReserved: true };
  const players = room.players.filter(p => p.id !== actorId);
  const hostLeft = room.hostId === actorId;
  return { room: closeEmptyLobby({ ...room, players, hostVotes: hostLeft ? {} : room.hostVotes,
    hostDeparture: hostLeft ? { playerId: actorId, name: player!.name, at: now, reason: 'left' } : room.hostDeparture,
    hostReturnSession: hostLeft ? player! : room.hostReturnSession,
    selections: Object.fromEntries(Object.entries(room.selections || {}).filter(([id]) => id !== actorId)) }, now, releaseSeat), seatReserved: false };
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
function reopenRoleReadiness(room: RoomState): void {
  room.players = room.players.map(p => ({ ...p, roundReady: false }));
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
export function applyRoomCommand(room: RoomState, actorId: string, command: RoomCommand, now = Date.now(), random: () => number = Math.random, presence?: PresenceSnapshot): RoomState {
  if (room.endedAt != null) throw new RoomError(roomEndedMessage(room), 410);
  if (['game', 'guess-selection', 'set-selection'].includes(command.type) && expireRoomStage(room, now) !== room)
    throw new RoomError('Time is up. Wait for the updated turn.', 409);
  const next = cloneGameData(room);
  next.visibility = roomVisibility(next);
  next.selections ||= {};
  next.queue ||= [];
  next.wordList = roomWordList(next);
  next.timeLimits = roomTimeLimits(next);
  next.timerMode = roomTimerMode(next);
  next.stageDeadlineAt ??= null;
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
  const beforeRound = () => {
    if (next.phase !== 'lobby' && next.phase !== 'roles') throw new RoomError('Roles are locked while a round is in progress.', 409);
    if (!player.team) throw new RoomError('Choose a team before choosing your role.');
  };
  switch (command.type) {
    case 'vote-host': {
      if (command.hostId !== next.hostId) throw new RoomError('The host changed. Review the room and choose again.', 409);
      const recovery = presence && hostRecovery(next, presence, now, player.id);
      if (!recovery?.canChoose) throw new RoomError('Wait for the host reconnect grace period before choosing a replacement.', 409);
      if (!recovery.candidateIds.includes(command.playerId)) throw new RoomError('Choose a connected player in this room.');
      next.hostVotes = { ...(next.hostVotes || {}), [player.id]: command.playerId }; break;
    }
    case 'join-team':
      phase('lobby');
      if (!['red', 'blue'].includes(command.team)) throw new RoomError('Choose Red or Blue.');
      if (player.team !== command.team) { player.role = 'operative'; player.roundReady = false; }
      player.team = command.team; player.teamLocked = true; break;
    case 'leave-team':
      phase('lobby');
      player.team = null; player.teamLocked = false; player.role = 'operative'; player.roundReady = false; break;
    case 'set-team':
      phase('lobby');
      if (!['red', 'blue'].includes(command.team)) throw new RoomError('Choose Red or Blue.');
      if (player.teamLocked) throw new RoomError('Unlock your team choice before changing sides.');
      if (player.team !== command.team) { player.role = 'operative'; player.roundReady = false; }
      player.team = command.team; break;
    case 'lock-team':
      phase('lobby'); if (typeof command.locked !== 'boolean') throw new RoomError('Choose whether to lock your team.');
      if (!player.team) throw new RoomError('Choose a team before locking in.');
      player.teamLocked = command.locked; if (!command.locked) player.roundReady = false; break;
    case 'set-visibility':
      host(); if (!validVisibility(command.visibility)) throw new RoomError('Choose a public or private room.');
      next.visibility = command.visibility; break;
    case 'set-format':
      host(); phase('lobby'); if (!validFormat(command.bestOf)) throw new RoomError('Best-of must be an odd number from 1 to 99.');
      next.bestOf = command.bestOf; break;
    case 'set-word-list':
      host(); phase('lobby');
      if (!validWordListMode(command.mode)) throw new RoomError('Choose Standard or Extended words.');
      next.wordList = { mode: command.mode };
      break;
    case 'set-time-limits':
      host(); phase('lobby');
      if (!validTimeLimit(command.clueSeconds) || !validTimeLimit(command.guessSeconds))
        throw new RoomError('Each timer must be 0 (off), or a whole number of seconds from 5 to 1800.');
      if (command.timerMode !== undefined && !['soft', 'strict'].includes(command.timerMode)) throw new RoomError('Choose a soft or strict countdown.');
      next.timeLimits = { clueSeconds: command.clueSeconds, guessSeconds: command.guessSeconds };
      next.timerMode = command.timerMode ?? roomTimerMode(next); break;
    case 'remove-player':
      host();
      if (next.phase !== 'lobby' && !(next.phase === 'roles' && presence &&
          !playerOnline(presence, command.playerId, now) && now >= (presence[command.playerId]?.lastSeenAt ?? next.presenceStartedAt ?? now) + HOST_RECOVERY_MS))
        throw new RoomError('Players can be removed in the lobby, or after staying disconnected before a round.', 409);
      if (command.playerId === next.hostId) throw new RoomError('The host must remain in the room.');
      if (!next.players.some(p => p.id === command.playerId)) throw new RoomError('Player not found.');
      next.players = next.players.filter(p => p.id !== command.playerId); break;
    case 'start-match':
      host(); phase('lobby'); if (!teamsReady(next)) throw new RoomError('Both teams need at least two players, and everyone must lock in.');
      next.phase = 'roles'; break;
    case 'set-role':
      beforeRound(); if (!['operative', 'spymaster'].includes(command.role)) throw new RoomError('Choose a valid role.');
      if (command.role === 'spymaster' && next.players.some(p => p.team === player.team && p.id !== player.id && p.role === 'spymaster'))
        throw new RoomError('Your team already has a spymaster. They can step down, or your team can shuffle roles.');
      player.role = command.role; player.roundReady = false; break;
    case 'lock-role':
      beforeRound(); if (typeof command.locked !== 'boolean') throw new RoomError('Choose whether to lock your role.');
      if (command.locked && !player.teamLocked) throw new RoomError('Lock your team before locking your role.');
      player.roundReady = command.locked; break;
    case 'shuffle-roles': {
      beforeRound(); const members = next.players.filter(p => p.team === player.team);
      const chosen = members[Math.floor(random() * members.length)];
      next.players = next.players.map(p => p.team === player.team ? { ...p, role: p.id === chosen.id ? 'spymaster' : 'operative', roundReady: false } : p);
      break;
    }
    case 'start-round':
      host(); phase('roles'); if (!rolesReady(next)) throw new RoomError('Each team needs one spymaster, and every player must lock their role.');
      next.game = createGame(random, next.round % 2 === 1 ? 'red' : 'blue', wordPool(next.wordList)); next.lastReveal = null; next.selections = {}; next.phase = 'playing'; break;
    case 'restart-round':
      host(); phase('playing');
      next.game = createGame(random, next.round % 2 === 1 ? 'red' : 'blue', wordPool(next.wordList)); next.lastReveal = null; next.selections = {}; break;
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
      host(); phase('between-rounds'); next.round++; next.phase = 'roles'; next.game = null; next.lastReveal = null; next.selections = {}; reopenRoleReadiness(next); break;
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
  if (room.game?.id !== next.game?.id || room.game?.turn !== next.game?.turn || room.game?.phase !== next.game?.phase ||
      room.phase !== next.phase || command.type === 'restart-round') startStageClock(next, now);
  return presence ? maintainRoomPresence(next, presence, now) : next;
}

export function projectRoom(room: RoomState, playerId: string, now = Date.now(), presence?: PresenceSnapshot): RoomView {
  const waiting = (room.queue || []).find(p => p.id === playerId);
  const player = room.players.find(p => p.id === playerId) || waiting;
  if (!player) throw new RoomError('Your player session is no longer in this room.', 401);
  const { recentCommands: _commands, hostVotes: _votes, hostReturnSession: _hostReturnSession, players, game, queue, ...rest } = room;
  return { ...rest, visibility: roomVisibility(room), players: players.map(({ tokenHash: _secret, ...p }) => p), youId: playerId,
    queue: (queue || []).map(({ tokenHash: _secret, ...p }) => p),
    selections: waiting ? {} : Object.fromEntries(Object.entries(room.selections || {}).filter(([id]) => players.some(p => p.id === id && p.team === player.team))),
    wordList: roomWordList(room), timeLimits: roomTimeLimits(room), timerMode: roomTimerMode(room), stageDeadlineAt: room.stageDeadlineAt ?? null, serverNow: now,
    ...(presence ? { presence: presenceView(room, presence, now, playerId) } : {}),
    winsNeeded: targetWins(room.bestOf), game: game && !waiting ? projectGame(game, player.role) : null };
}
