import { applyRoomCommand, cleanName, expireRoomStage, joinRoom, newRoom, projectRoom, validVisibility, RoomError, type RoomCommand, type RoomPlayer, type RoomState } from '../../packages/multiplayer/room';
import type { RoomStore } from './store';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
function code() { return [...crypto.getRandomValues(new Uint8Array(6))].map(n => CODE_ALPHABET[n % CODE_ALPHABET.length]).join(''); }
function token() { return [...crypto.getRandomValues(new Uint8Array(32))].map(n => n.toString(16).padStart(2, '0')).join(''); }
async function hash(input: string) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)))].map(n => n.toString(16).padStart(2, '0')).join(''); }
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
async function body(request: Request): Promise<Record<string, unknown>> {
  if (Number(request.headers.get('content-length') || 0) > 8192) throw new RoomError('Request is too large.', 413);
  const text = await request.text(); if (text.length > 8192) throw new RoomError('Request is too large.', 413);
  try { const value = JSON.parse(text); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); return value; }
  catch { throw new RoomError('Send a valid JSON request.'); }
}
async function makePlayer(name: unknown): Promise<{ player: RoomPlayer; token: string }> {
  const secret = token();
  return { token: secret, player: { id: crypto.randomUUID(), name: cleanName(name), team: null, role: 'operative', teamLocked: false, roundReady: false, tokenHash: await hash(secret) } };
}
async function authenticate(request: Request, room: RoomState): Promise<RoomPlayer> {
  const bearer = request.headers.get('authorization') || '';
  if (!/^Bearer [a-f0-9]{64}$/.test(bearer)) throw new RoomError('Rejoin this room with your player session.', 401);
  const digest = await hash(bearer.slice(7));
  const player = [...room.players, ...(room.queue || [])].find(p => p.tokenHash === digest);
  if (!player) throw new RoomError('This player session is invalid or was removed.', 401);
  return player;
}
async function load(store: RoomStore, roomCode: string, now: number) {
  const room = await store.get(roomCode);
  if (!room || room.expiresAt <= now) throw new RoomError('Room not found or expired. Check the code and server address.', 404);
  return room;
}

/** Same request handler powers the LAN server and the hosted Worker. */
export function createApi(store: RoomStore, options: { now?: () => number } = {}) {
  const now = options.now || Date.now;
  const project = (room: RoomState, playerId: string) => projectRoom(room, playerId, now());
  async function currentRoom(roomCode: string): Promise<RoomState> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const room = await load(store, roomCode, now());
      const expired = expireRoomStage(room, now());
      if (expired === room) return room;
      expired.revision = room.revision + 1;
      if (await store.save(expired, room.revision)) return expired;
    }
    throw new RoomError('The room is updating. Please try again.', 503);
  }
  return async (request: Request): Promise<Response> => {
    try {
      const url = new URL(request.url);
      if (url.pathname === '/api/health' && request.method === 'GET') return json({ status: 'ok', protocol: 1 });
      if (url.pathname === '/api/rooms' && request.method === 'GET') return json({ rooms: await store.listPublic(now()) });
      if (url.pathname === '/api/rooms' && request.method === 'POST') {
        const input = await body(request);
        if (input.visibility !== undefined && !validVisibility(input.visibility)) throw new RoomError('Choose a public or private room.');
        const visibility = input.visibility === 'public' ? 'public' : 'private';
        const joined = await makePlayer(input.name);
        for (let attempt = 0; attempt < 8; attempt++) {
          const room = newRoom(code(), joined.player, now(), visibility);
          if (await store.insert(room)) return json({ credentials: { code: room.code, token: joined.token, playerId: joined.player.id }, room: project(room, joined.player.id) }, 201);
        }
        throw new RoomError('Please try hosting again.', 503);
      }
      const match = url.pathname.match(/^\/api\/rooms\/([A-Z2-9]{6})(?:\/(join|commands))?$/);
      if (!match) return json({ error: 'Not found.' }, 404);
      const roomCode = match[1]; let room = await currentRoom(roomCode);
      if (match[2] === 'join' && request.method === 'POST') {
        const input = await body(request); const joined = await makePlayer(input.name);
        for (let attempt = 0; attempt < 5; attempt++) {
          const next = joinRoom(room, joined.player); next.revision = room.revision + 1;
          if (await store.save(next, room.revision)) return json({ credentials: { code: roomCode, token: joined.token, playerId: joined.player.id }, room: project(next, joined.player.id) }, 201);
          room = await currentRoom(roomCode);
        }
        throw new RoomError('The room changed. Please try joining again.', 409);
      }
      const player = await authenticate(request, room);
      if (!match[2] && request.method === 'GET') return json({ room: project(room, player.id) });
      if (match[2] !== 'commands' || request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
      const input = await body(request);
      if (typeof input.commandId !== 'string' || !/^[a-zA-Z0-9-]{8,100}$/.test(input.commandId)) throw new RoomError('Invalid command identifier.');
      if (!input.command || typeof input.command !== 'object' || typeof (input.command as {type?:unknown}).type !== 'string') throw new RoomError('Invalid room action.');
      const key = `${player.id}:${input.commandId}`;
      const command = input.command as RoomCommand;
      // Absolute choices affect only this actor. Revalidate them against the newest
      // room so unrelated joins/readiness updates do not require a second click.
      const personalChoice = ['join-team', 'set-team', 'lock-team', 'set-role', 'lock-role', 'set-selection'].includes(command.type);
      for (let attempt = 0; attempt < 5; attempt++) {
        room = await currentRoom(roomCode);
        if (room.recentCommands.includes(key)) return json({ room: project(room, player.id) });
        if (!personalChoice && input.expectedRevision !== room.revision) return json({ error: 'The room changed. Review the latest state and try again.', room: project(room, player.id) }, 409);
        const next = applyRoomCommand(room, player.id, command, now(), secureRandom);
        next.revision = room.revision + 1; next.recentCommands = [...room.recentCommands.slice(-99), key];
        if (await store.save(next, room.revision)) return json({ room: project(next, player.id) });
        room = await currentRoom(roomCode);
        if (!personalChoice) break;
      }
      return json({ error: 'Another player acted first. Review the latest state and try again.', room: project(room, player.id) }, 409);
    } catch (error) {
      if (error instanceof RoomError) return json({ error: error.message }, error.status);
      if (error instanceof Error && error.name === 'RuleError') return json({ error: error.message }, 400);
      console.error('Room API failed:', error instanceof Error ? error.message : 'Unknown server error');
      return json({ error: 'The room service is unavailable. Please try again.' }, 503);
    }
  };
}
