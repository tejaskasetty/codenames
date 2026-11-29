import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, connect } from 'node:net';
import { once } from 'node:events';
import { createHttpConnection } from './http-connection';
import { createApi } from '../../apps/server/api';
import { MemoryRoomStore } from '../../apps/server/store';

test('phone HTTP transport handles fragmented UTF-8 JSON, real clients, authentication and bounded requests', async t => {
  const api = createApi(new MemoryRoomStore());
  const server = createServer(socket => {
    const http = createHttpConnection(api, bytes => socket.end(Buffer.from(bytes)));
    socket.on('data', data => http.feed(data)); socket.on('close', () => http.close());
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const port = (server.address() as { port: number }).port; const base = `http://127.0.0.1:${port}`;
  const raw = async (parts: (string | Buffer)[]) => {
    const socket = connect(port, '127.0.0.1'); await once(socket, 'connect');
    const chunks: Buffer[] = []; socket.on('data', data => chunks.push(data));
    const ended = once(socket, 'end');
    for (const part of parts) { socket.write(part); await new Promise(resolve => setTimeout(resolve, 2)); }
    await ended; return Buffer.concat(chunks).toString('utf8');
  };
  const body = Buffer.from(JSON.stringify({ name: 'André', visibility: 'public' }));
  const response = await raw([`POST /api/rooms HTTP/1.1\r\nHost: phone.local\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n`, body.subarray(0, 15), body.subarray(15)]);
  assert.match(response, /^HTTP\/1.1 201/);
  const hosted = JSON.parse(response.split('\r\n\r\n')[1]);
  assert.equal(hosted.room.players[0].name, 'André');
  assert.equal((await fetch(`${base}/api/rooms/${hosted.credentials.code}`)).status, 401);
  const guest = await fetch(`${base}/api/rooms/${hosted.credentials.code}/join`, { method: 'POST', body: JSON.stringify({ name: 'Phone guest' }) });
  assert.equal(guest.status, 201);
  const room = await (await fetch(`${base}/api/rooms/${hosted.credentials.code}`, { headers: { authorization: `Bearer ${hosted.credentials.token}` } })).json();
  assert.equal(room.room.players.length, 2);
  const directory = await (await fetch(`${base}/api/rooms`)).json();
  assert.equal(directory.rooms[0].hostName, 'André'); assert.ok(!JSON.stringify(directory).includes(hosted.credentials.token));
  assert.match(await raw(['POST /api/rooms HTTP/1.1\r\nHost: phone\r\nContent-Length: 9000\r\n\r\n']), /^HTTP\/1.1 413/);
  assert.match(await raw(['GET //external.invalid/ HTTP/1.1\r\nHost: phone\r\n\r\n']), /^HTTP\/1.1 400/);
  const chunk = Buffer.from(JSON.stringify({ name: 'Chunk guest' }));
  const chunked = await raw([`POST /api/rooms/${hosted.credentials.code}/join HTTP/1.1\r\nHost: phone\r\nTransfer-Encoding: chunked\r\n\r\n${chunk.length.toString(16)}\r\n`, chunk, '\r\n0\r\n\r\n']);
  assert.match(chunked, /^HTTP\/1.1 201/);
});
