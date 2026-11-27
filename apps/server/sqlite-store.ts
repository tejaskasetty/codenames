import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { publicRoomSummary, type RoomState } from '../../packages/multiplayer/room';
import { guardedRoomSave, PRESENCE_TOUCH_SQL, type RoomStore } from './store';
import type { PresenceSnapshot, PresenceSaveGuard } from '../../packages/multiplayer/presence';

export class SqliteRoomStore implements RoomStore {
  private db: DatabaseSync;
  constructor(filename: string, migrationDirectory: string) {
    if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
    this.db = new DatabaseSync(filename);
    this.db.exec('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS field_migrations (name TEXT PRIMARY KEY);');
    for (const file of readdirSync(migrationDirectory).filter(name => name.endsWith('.sql')).sort()) {
      if (this.db.prepare('SELECT name FROM field_migrations WHERE name = ?').get(file)) continue;
      this.db.exec('BEGIN');
      try {
        this.db.exec(readFileSync(join(migrationDirectory, file), 'utf8'));
        this.db.prepare('INSERT INTO field_migrations (name) VALUES (?)').run(file);
        this.db.exec('COMMIT');
      } catch (error) { this.db.exec('ROLLBACK'); throw error; }
    }
  }
  async listPublic(now: number) {
    const rows = this.db.prepare("SELECT state FROM rooms WHERE expires_at > ? AND json_extract(state, '$.endedAt') IS NULL AND json_extract(state, '$.visibility') = 'public' AND json_array_length(state, '$.players') > 0 AND json_array_length(state, '$.players') + COALESCE(json_array_length(state, '$.queue'), 0) < 40 ORDER BY created_at DESC, code LIMIT 100").all(now) as { state: string }[];
    const summaries = await Promise.all(rows.map(async row => { const room = JSON.parse(row.state) as RoomState; return publicRoomSummary(room, now, await this.getPresence(room.code)); }));
    return summaries.flatMap(room => room ? [room] : []);
  }
  async liveCodes(now: number) {
    const rows = this.db.prepare("SELECT code FROM rooms WHERE expires_at > ? AND json_extract(state, '$.endedAt') IS NULL").all(now) as { code: string }[];
    return rows.map(row => row.code);
  }
  async getPresence(code: string): Promise<PresenceSnapshot> {
    const rows = this.db.prepare('SELECT player_id AS playerId, last_seen_at AS lastSeenAt, connected FROM room_presence WHERE room_code = ?').all(code) as { playerId: string; lastSeenAt: number; connected: number }[];
    return Object.fromEntries(rows.map(row => [row.playerId, { lastSeenAt: row.lastSeenAt, connected: !!row.connected }]));
  }
  async setPresence(code: string, playerId: string, now: number, connected: boolean) {
    this.db.prepare(PRESENCE_TOUCH_SQL).run(code, playerId, now, connected ? 1 : 0);
  }
  async get(code: string) {
    const row = this.db.prepare('SELECT state FROM rooms WHERE code = ?').get(code) as { state: string } | undefined;
    return row ? JSON.parse(row.state) as RoomState : null;
  }
  async insert(room: RoomState) {
    return this.db.prepare('INSERT OR IGNORE INTO rooms (code, state, revision, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(room.code, JSON.stringify(room), room.revision, room.expiresAt, room.createdAt).changes === 1;
  }
  async save(room: RoomState, revision: number, guard?: PresenceSaveGuard) {
    const query = guardedRoomSave(room, revision, guard);
    return this.db.prepare(query.sql).run(...query.values).changes === 1;
  }
  close() { this.db.close(); }
}
