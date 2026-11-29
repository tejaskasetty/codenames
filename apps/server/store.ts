import { cloneGameData } from '../../packages/platform/clone';
import { publicRoomSummary, type PublicRoomSummary, type RoomState } from '../../packages/multiplayer/room';
import { HEARTBEAT_WRITE_MS, type PresenceSaveGuard, type PresenceSnapshot } from '../../packages/multiplayer/presence';

export interface RoomStore {
  listPublic(now: number): Promise<PublicRoomSummary[]>;
  liveCodes(now: number): Promise<string[]>;
  getPresence(code: string): Promise<PresenceSnapshot>;
  setPresence(code: string, playerId: string, now: number, connected: boolean): Promise<void>;
  get(code: string): Promise<RoomState | null>;
  insert(room: RoomState): Promise<boolean>;
  save(room: RoomState, expectedRevision: number, guard?: PresenceSaveGuard): Promise<boolean>;
}
export const PRESENCE_TOUCH_SQL = `INSERT INTO room_presence (room_code, player_id, last_seen_at, connected) VALUES (?, ?, ?, ?)
  ON CONFLICT(room_code, player_id) DO UPDATE SET last_seen_at = excluded.last_seen_at, connected = excluded.connected
  WHERE excluded.last_seen_at >= room_presence.last_seen_at AND
  (excluded.connected = 0 OR room_presence.connected = 0 OR excluded.last_seen_at - room_presence.last_seen_at >= ${HEARTBEAT_WRITE_MS})`;

/** The activity check and game revision compare happen in the same SQL statement. */
export function guardedRoomSave(room: RoomState, revision: number, guard?: PresenceSaveGuard) {
  const values: (string | number)[] = [JSON.stringify(room), room.revision, room.code, revision];
  let sql = 'UPDATE rooms SET state = ?, revision = ? WHERE code = ? AND revision = ?';
  if (guard?.hostId && guard.hostAbsentBefore !== undefined) {
    sql += ' AND NOT EXISTS (SELECT 1 FROM room_presence p WHERE p.room_code = rooms.code AND p.player_id = ? AND p.last_seen_at > ?)';
    values.push(guard.hostId, guard.hostAbsentBefore);
  }
  if (guard?.inactiveBefore !== undefined) {
    sql += ' AND NOT EXISTS (SELECT 1 FROM room_presence p WHERE p.room_code = rooms.code AND p.last_seen_at > ?)';
    values.push(guard.inactiveBefore);
  }
  for (const id of guard?.removedPlayers?.ids || []) {
    sql += ' AND NOT EXISTS (SELECT 1 FROM room_presence p WHERE p.room_code = rooms.code AND p.player_id = ? AND p.last_seen_at > ?)';
    values.push(id, guard!.removedPlayers!.absentBefore);
  }
  return { sql, values };
}

export class MemoryRoomStore implements RoomStore {
  private rooms = new Map<string, RoomState>();
  private activity = new Map<string, PresenceSnapshot>();
  async listPublic(now: number) {
    const summaries = await Promise.all([...this.rooms.values()].sort((a, b) => b.createdAt - a.createdAt)
      .map(async room => publicRoomSummary(room, now, await this.getPresence(room.code))));
    return summaries.flatMap(room => room ? [room] : []).slice(0, 100);
  }
  async liveCodes(now: number) { return [...this.rooms.values()].filter(r => r.expiresAt > now && r.endedAt == null).map(r => r.code); }
  async getPresence(code: string) { return cloneGameData(this.activity.get(code) || {}); }
  async setPresence(code: string, playerId: string, now: number, connected: boolean) {
    const presence = this.activity.get(code) || {}; const previous = presence[playerId];
    if (!previous || now >= previous.lastSeenAt && (!connected || !previous.connected || now - previous.lastSeenAt >= HEARTBEAT_WRITE_MS))
      presence[playerId] = { lastSeenAt: now, connected };
    this.activity.set(code, presence);
  }
  async get(code: string) { const room = this.rooms.get(code); return room ? cloneGameData(room) : null; }
  async insert(room: RoomState) { if (this.rooms.has(room.code)) return false; this.rooms.set(room.code, cloneGameData(room)); return true; }
  async save(room: RoomState, revision: number, guard?: PresenceSaveGuard) {
    if (this.rooms.get(room.code)?.revision !== revision) return false;
    const presence = this.activity.get(room.code) || {};
    if (guard?.hostId && guard.hostAbsentBefore !== undefined && presence[guard.hostId]?.lastSeenAt > guard.hostAbsentBefore) return false;
    if (guard?.inactiveBefore !== undefined && Object.values(presence).some(p => p.lastSeenAt > guard.inactiveBefore!)) return false;
    if (guard?.removedPlayers?.ids.some(id => presence[id]?.lastSeenAt > guard.removedPlayers!.absentBefore)) return false;
    this.rooms.set(room.code, cloneGameData(room)); return true;
  }
}
export interface DatabaseBinding {
  prepare(sql: string): {
    bind(...values: (string | number)[]): {
      first<T>(): Promise<T | null>;
      all<T>(): Promise<{ results: T[] }>;
      run(): Promise<{ success: boolean; meta: { changes: number } }>;
    };
  };
}
export class D1RoomStore implements RoomStore {
  constructor(private db: DatabaseBinding) {}
  async listPublic(now: number) {
    const rows = await this.db.prepare("SELECT state FROM rooms WHERE expires_at > ?1 AND json_extract(state, '$.endedAt') IS NULL AND json_extract(state, '$.visibility') = 'public' AND json_array_length(state, '$.players') > 0 AND json_array_length(state, '$.players') + COALESCE(json_array_length(state, '$.queue'), 0) < 40 ORDER BY created_at DESC, code LIMIT 100").bind(now).all<{ state: string }>();
    const summaries = await Promise.all(rows.results.map(async row => { const room = JSON.parse(row.state) as RoomState; return publicRoomSummary(room, now, await this.getPresence(room.code)); }));
    return summaries.flatMap(room => room ? [room] : []);
  }
  async liveCodes(now: number) {
    const rows = await this.db.prepare("SELECT code FROM rooms WHERE expires_at > ? AND json_extract(state, '$.endedAt') IS NULL").bind(now).all<{ code: string }>();
    return rows.results.map(row => row.code);
  }
  async getPresence(code: string): Promise<PresenceSnapshot> {
    const rows = await this.db.prepare('SELECT player_id AS playerId, last_seen_at AS lastSeenAt, connected FROM room_presence WHERE room_code = ?').bind(code)
      .all<{ playerId: string; lastSeenAt: number; connected: number }>();
    return Object.fromEntries(rows.results.map(row => [row.playerId, { lastSeenAt: row.lastSeenAt, connected: !!row.connected }]));
  }
  async setPresence(code: string, playerId: string, now: number, connected: boolean) {
    await this.db.prepare(PRESENCE_TOUCH_SQL).bind(code, playerId, now, connected ? 1 : 0).run();
  }
  async get(code: string) {
    const row = await this.db.prepare('SELECT state FROM rooms WHERE code = ?1').bind(code).first<{ state: string }>();
    return row ? JSON.parse(row.state) as RoomState : null;
  }
  async insert(room: RoomState) {
    const result = await this.db.prepare('INSERT OR IGNORE INTO rooms (code, state, revision, expires_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(room.code, JSON.stringify(room), room.revision, room.expiresAt, room.createdAt).run();
    return result.meta.changes === 1;
  }
  async save(room: RoomState, expectedRevision: number, guard?: PresenceSaveGuard) {
    const query = guardedRoomSave(room, expectedRevision, guard);
    const result = await this.db.prepare(query.sql).bind(...query.values).run();
    return result.meta.changes === 1;
  }
}
