import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readRoomInvite, roomInviteUrl } from './invites';
import { RoomClient } from './client';
import { newRoom, projectRoom } from './room';

test('shared invitation URLs carry only the public room code', () => {
  const link = roomInviteUrl('https://example.com/game/?room=OLD234&token=private#secret', ' abc234 ');
  assert.equal(link, 'https://example.com/game/?room=ABC234');
  assert.equal(readRoomInvite(link), 'ABC234');
  assert.equal(roomInviteUrl('http://192.168.1.7:8787', 'ABC234'), 'http://192.168.1.7:8787/?room=ABC234');
  assert.throws(() => roomInviteUrl('https://user:password@example.com/', 'ABC234'));
});

test('invitation input accepts normalized room codes and ignores malformed links', () => {
  assert.equal(readRoomInvite('https://example.com/?room=%20abc234%20'), 'ABC234');
  for (const input of ['not a url', 'https://example.com/', 'https://example.com/?room=TOOLONG', 'https://example.com/?room=%3Csvg%3E', 'https://example.com/?room=ABC01I']) assert.equal(readRoomInvite(input), '');
});

test('a different room invitation takes priority over a saved session; same-room reload reconnects', async context => {
  const credentials = { code: 'ABC234', token: 'a'.repeat(64), playerId: 'returning-player' };
  const room = newRoom(credentials.code, { id: credentials.playerId, name: 'Returning player', team: null, role: 'operative', teamLocked: false, roundReady: false, tokenHash: 'server-only' });
  const request = context.mock.method(globalThis, 'fetch', async () => Response.json({ room: projectRoom(room, credentials.playerId) }));
  const client = new RoomClient({ storage: { getItem: () => JSON.stringify(credentials), setItem() {}, removeItem() {} } });
  try {
    await client.resume('XYZ234');
    assert.equal(request.mock.callCount(), 0);
    assert.equal(client.getSnapshot().room, null);
    assert.equal(client.getSnapshot().resumable, true);
    await client.resume('ABC234');
    assert.equal(request.mock.callCount(), 1);
    assert.equal(client.getSnapshot().room?.youId, credentials.playerId);
  } finally { client.dispose(); }
});
