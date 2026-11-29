import { D1RoomStore, type DatabaseBinding } from './store';

/** The small SQLite interface shared by Expo SQLite and the Node test adapter. */
export interface MobileSqliteDatabase {
  execAsync(sql: string): Promise<void>;
  getFirstAsync<T>(sql: string, ...values: (string | number)[]): Promise<T | null>;
  getAllAsync<T>(sql: string, ...values: (string | number)[]): Promise<T[]>;
  runAsync(sql: string, ...values: (string | number)[]): Promise<{ changes: number }>;
}

export async function createMobileRoomStore(db: MobileSqliteDatabase) {
  await db.execAsync(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY NOT NULL, state TEXT NOT NULL, revision INTEGER NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS room_presence (room_code TEXT NOT NULL, player_id TEXT NOT NULL, last_seen_at INTEGER NOT NULL, connected INTEGER NOT NULL,
      PRIMARY KEY (room_code, player_id), FOREIGN KEY (room_code) REFERENCES rooms(code) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS host_settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);`);
  const binding: DatabaseBinding = {
    prepare: sql => ({ bind: (...values) => ({
      first: <T>() => db.getFirstAsync<T>(sql, ...values),
      all: async <T>() => ({ results: await db.getAllAsync<T>(sql, ...values) }),
      run: async () => ({ success: true, meta: { changes: (await db.runAsync(sql, ...values)).changes } }),
    }) }),
  };
  return new D1RoomStore(binding);
}
