import type { RoomState } from './room';

export const ONLINE_WINDOW_MS = 15_000;
export const HOST_RECOVERY_MS = 60_000;
export const ROOM_IDLE_MS = 5 * 60_000;
export const HEARTBEAT_WRITE_MS = 5_000;
export const INACTIVE_ROOM_MESSAGE = 'This room ended after 5 minutes with no connected players. Start a new room to play again.';

export const CLOSED_ROOM_MESSAGE = 'This room closed after the last player exited. Start a new room to play again.';
export const roomEndedMessage = (room: Pick<RoomState, 'endReason'>) => room.endReason === 'empty' ? CLOSED_ROOM_MESSAGE : INACTIVE_ROOM_MESSAGE;

export interface PresenceRecord { lastSeenAt: number; connected: boolean }
export type PresenceSnapshot = Record<string, PresenceRecord>;
export interface HostRecoveryView {
  hostId: string; availableAt: number; canChoose: boolean; candidateIds: string[];
  votesNeeded: number; tallies: Record<string, number>; yourVote: string | null;
}
export interface RoomPresenceView { onlinePlayerIds: string[]; absentPlayerIds: string[]; hostRecovery: HostRecoveryView | null }
export interface PresenceSaveGuard { hostId?: string; hostAbsentBefore?: number; inactiveBefore?: number; removedPlayers?: { ids: string[]; absentBefore: number } }

export const playerOnline = (presence: PresenceSnapshot, playerId: string, now: number) =>
  !!presence[playerId]?.connected && now - presence[playerId].lastSeenAt < ONLINE_WINDOW_MS;

export function roomIdleClosesAt(room: RoomState, presence: PresenceSnapshot, now: number) {
  return Math.max(room.presenceStartedAt ?? now, ...Object.values(presence).map(p => p.lastSeenAt)) + ROOM_IDLE_MS;
}

export function hostRecovery(room: RoomState, presence: PresenceSnapshot, now: number, playerId = ''): HostRecoveryView | null {
  if (!room.hostId || room.endedAt != null || room.players.some(p => p.id === room.hostId) && playerOnline(presence, room.hostId, now)) return null;
  const departure = room.hostDeparture?.playerId === room.hostId ? room.hostDeparture : null;
  const availableAt = (departure?.at ?? presence[room.hostId]?.lastSeenAt ?? room.presenceStartedAt ?? now) + HOST_RECOVERY_MS;
  const candidateIds = room.players.filter(p => p.id !== room.hostId && playerOnline(presence, p.id, now)).map(p => p.id);
  const tallies: Record<string, number> = Object.fromEntries(candidateIds.map(id => [id, 0]));
  for (const [voter, candidate] of Object.entries(room.hostVotes || {}))
    if (candidateIds.includes(voter) && candidateIds.includes(candidate)) tallies[candidate]++;
  return { hostId: room.hostId, availableAt, candidateIds, tallies,
    canChoose: candidateIds.length > 1 && now >= availableAt && candidateIds.includes(playerId),
    votesNeeded: Math.floor(candidateIds.length / 2) + 1,
    yourVote: candidateIds.includes(playerId) && candidateIds.includes(room.hostVotes?.[playerId] || '') ? room.hostVotes![playerId] : null };
}

/** Pure lifecycle rules, independent of HTTP and the heartbeat database. */
export function maintainRoomPresence(room: RoomState, presence: PresenceSnapshot, now: number): RoomState {
  if (room.endedAt != null) return room;
  // Old rooms receive a fresh grace period when this feature first observes them.
  if (room.presenceStartedAt == null) return { ...room, presenceStartedAt: now, hostVotes: {} };
  const idleDeadline = roomIdleClosesAt(room, presence, now);
  if (now >= idleDeadline) return { ...room, endedAt: idleDeadline, endReason: 'inactive', stageDeadlineAt: null, hostVotes: {} };
  // A team choice reserves the seat. Unassigned lobby visitors get a short
  // refresh/reconnect grace period, then release both their name and their seat.
  const departed = room.phase === 'lobby' ? room.players.filter(p => !p.team &&
    now >= (presence[p.id]?.lastSeenAt ?? room.presenceStartedAt) + ONLINE_WINDOW_MS) : [];
  if (departed.length) {
    const ids = new Set(departed.map(p => p.id));
    const host = departed.find(p => p.id === room.hostId);
    room = { ...room, players: room.players.filter(p => !ids.has(p.id)),
      hostReturnSession: host || room.hostReturnSession,
      hostDeparture: host ? { playerId: host.id, name: host.name, at: presence[host.id]?.lastSeenAt ?? room.presenceStartedAt!, reason: 'disconnected' } : room.hostDeparture,
      selections: Object.fromEntries(Object.entries(room.selections || {}).filter(([id]) => !ids.has(id))) };
  }
  const recovery = hostRecovery(room, presence, now);
  const votes = room.hostVotes || {};
  if (!recovery) return Object.keys(votes).length || room.hostDeparture || room.hostReturnSession ? { ...room, hostVotes: {}, hostDeparture: null, hostReturnSession: null } : room;
  const validVotes = Object.fromEntries(Object.entries(votes).filter(([voter, candidate]) =>
    recovery.candidateIds.includes(voter) && recovery.candidateIds.includes(candidate)));
  if (now >= recovery.availableAt) {
    const winner = recovery.candidateIds.length === 1 ? recovery.candidateIds[0]
      : recovery.candidateIds.find(id => recovery.tallies[id] >= recovery.votesNeeded);
    if (winner) return { ...room, hostId: winner, hostVotes: {}, hostDeparture: null, hostReturnSession: null, lastHostChange: { from: room.hostId, to: winner, at: now } };
  }
  return Object.keys(validVotes).length !== Object.keys(votes).length ? { ...room, hostVotes: validVotes } : room;
}

export function presenceView(room: RoomState, presence: PresenceSnapshot, now: number, playerId: string): RoomPresenceView {
  return { onlinePlayerIds: [...room.players, ...(room.queue || [])].filter(p => playerOnline(presence, p.id, now)).map(p => p.id),
    absentPlayerIds: room.players.filter(p => !playerOnline(presence, p.id, now) && now >= (presence[p.id]?.lastSeenAt ?? room.presenceStartedAt ?? now) + HOST_RECOVERY_MS).map(p => p.id),
    hostRecovery: hostRecovery(room, presence, now, playerId) };
}
