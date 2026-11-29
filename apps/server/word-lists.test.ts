import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApi } from './api';
import { SqliteRoomStore } from './sqlite-store';

test('authenticated word-list settings persist across SQLite restart and guests cannot change them', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'codenames-word-list-'));
  const filename = join(directory, 'rooms.sqlite');
  let store = new SqliteRoomStore(filename, resolve('drizzle'));
  let api = createApi(store, { now: () => 1000000 });
  const request = (path: string, payload?: unknown, token?: string) => new Request(`http://test.local${path}`, {
    method: payload === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
  try {
    const hosted = await (await api(request('/api/rooms', { name: 'Word host' }))).json();
    const host = hosted.credentials; const path = `/api/rooms/${host.code}`;
    assert.equal(hosted.room.wordList.mode, 'standard');
    const guest = (await (await api(request(`${path}/join`, { name: 'Word guest' }))).json()).credentials;
    const before = await (await api(request(path, undefined, host.token))).json();
    // Unknown manual entries from an older client are ignored; only the mode is saved.
    const payload = { expectedRevision: before.room.revision, commandId: 'configure-words',
      command: { type: 'set-word-list', mode: 'extended', customWords: ['FORGEDINJECTION'] } };
    const rejected = await api(request(`${path}/commands`, payload, guest.token));
    assert.equal(rejected.status, 403);
    const response = await api(request(`${path}/commands`, payload, host.token));
    assert.equal(response.status, 200);
    const configured = (await response.json()).room;
    assert.deepEqual(configured.wordList, { mode: 'extended' });
    store.close(); store = new SqliteRoomStore(filename, resolve('drizzle')); api = createApi(store, { now: () => 1000000 });
    const restored = (await (await api(request(path, undefined, guest.token))).json()).room;
    assert.deepEqual(restored.wordList, configured.wordList);
    assert.equal(restored.game, null);
    const invalid = await api(request(`${path}/commands`, { ...payload, expectedRevision: restored.revision, commandId: 'invalid-words', command: { type: 'set-word-list', mode: 'invalid' } }, host.token));
    assert.equal(invalid.status, 400);
    const unchanged = (await (await api(request(path, undefined, host.token))).json()).room;
    assert.deepEqual(unchanged.wordList, configured.wordList);
    assert.equal(unchanged.revision, restored.revision);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});
