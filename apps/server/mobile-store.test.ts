import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMobileRoomStore, type MobileSqliteDatabase } from './mobile-store';
import { createApi } from './api';

function adapter(db: DatabaseSync): MobileSqliteDatabase {
  return {
    execAsync: async sql => { db.exec(sql); },
    getFirstAsync: async <T>(sql: string, ...values: (string | number)[]) => db.prepare(sql).get(...values) as T || null,
    getAllAsync: async <T>(sql: string, ...values: (string | number)[]) => db.prepare(sql).all(...values) as T[],
    runAsync: async (sql, ...values) => ({ changes: Number(db.prepare(sql).run(...values).changes) }),
  };
}
test('phone SQLite persists rooms and sessions, rejects stale updates and guards live host presence', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'codenames-phone-')); const file = join(directory, 'phone.sqlite');
  let db = new DatabaseSync(file);
  try {
    let store = await createMobileRoomStore(adapter(db));
    const api = createApi(store, { now: () => 1000000 });
    const hosted = await (await api(new Request('http://phone/api/rooms', { method: 'POST', body: JSON.stringify({ name: 'Phone host', visibility: 'public' }) }))).json();
    db.close(); db = new DatabaseSync(file); store = await createMobileRoomStore(adapter(db));
    const restored = createApi(store, { now: () => 1001000 });
    const response = await restored(new Request(`http://phone/api/rooms/${hosted.credentials.code}`, { headers: { authorization: `Bearer ${hosted.credentials.token}` } }));
    assert.equal(response.status, 200); assert.equal((await response.json()).room.hostId, hosted.credentials.playerId);
    const room = (await store.get(hosted.credentials.code))!;
    assert.equal((await store.listPublic(1001000)).length, 1);
    const next = { ...room, revision: room.revision + 1 };
    assert.equal(await store.save(next, room.revision, { hostId: room.hostId, hostAbsentBefore: 999000 }), false);
    assert.equal(await store.save(next, room.revision, { inactiveBefore: 999000 }), false);
    assert.equal(await store.save(next, room.revision), true);
    assert.equal(await store.save({ ...next, revision: next.revision + 1 }, room.revision), false);
    assert.equal((await store.getPresence(room.code))[room.hostId].connected, true);
  } finally { db.close(); rmSync(directory, { recursive: true, force: true }); }
});
