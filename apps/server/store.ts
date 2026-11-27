import { publicRoomSummary, type PublicRoomSummary, type RoomState } from '../../packages/multiplayer/room';

export interface RoomStore {
  listPublic(now: number): Promise<PublicRoomSummary[]>;
  get(code: string): Promise<RoomState | null>;
  insert(room: RoomState): Promise<boolean>;
  save(room: RoomState, expectedRevision: number): Promise<boolean>;
}
export class MemoryRoomStore implements RoomStore {
  private rooms = new Map<string, RoomState>();
  async listPublic(now: number) {
    return [...this.rooms.values()].sort((a, b) => b.createdAt - a.createdAt)
      .flatMap(room => { const summary = publicRoomSummary(room, now); return summary ? [summary] : []; }).slice(0, 100);
  }
  async get(code: string) { const room = this.rooms.get(code); return room ? structuredClone(room) : null; }
  async insert(room: RoomState) { if (this.rooms.has(room.code)) return false; this.rooms.set(room.code, structuredClone(room)); return true; }
  async save(room: RoomState, revision: number) { if (this.rooms.get(room.code)?.revision !== revision) return false; this.rooms.set(room.code, structuredClone(room)); return true; }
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
    const rows = await this.db.prepare("SELECT state FROM rooms WHERE expires_at > ?1 AND json_extract(state, '$.visibility') = 'public' AND json_array_length(state, '$.players') + COALESCE(json_array_length(state, '$.queue'), 0) < 40 ORDER BY created_at DESC, code LIMIT 100").bind(now).all<{ state: string }>();
    return rows.results.flatMap(row => { const summary = publicRoomSummary(JSON.parse(row.state), now); return summary ? [summary] : []; });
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
  async save(room: RoomState, expectedRevision: number) {
    const result = await this.db.prepare('UPDATE rooms SET state = ?1, revision = ?2 WHERE code = ?3 AND revision = ?4')
      .bind(JSON.stringify(room), room.revision, room.code, expectedRevision).run();
    return result.meta.changes === 1;
  }
}
