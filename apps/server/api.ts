import { applyRoomCommand, cleanName, expireRoomStage, joinRoom, leaveRoom, newRoom, projectRoom, validVisibility, RoomError, type RoomCommand, type RoomPlayer, type RoomState } from '../../packages/multiplayer/room';
import { HOST_RECOVERY_MS, roomEndedMessage, ONLINE_WINDOW_MS, ROOM_IDLE_MS, maintainRoomPresence, roomIdleClosesAt } from '../../packages/multiplayer/presence';
import type { RoomStore } from './store';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export interface RoomSecurity {
  randomBytes(length: number): Uint8Array;
  randomUUID(): string;
  sha256(value: string): Promise<string>;
}
const webSecurity: RoomSecurity = {
  randomBytes: length => crypto.getRandomValues(new Uint8Array(length)),
  randomUUID: () => crypto.randomUUID(),
  sha256: async input => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)))].map(n => n.toString(16).padStart(2, '0')).join(''),
};
export const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
function code(security: RoomSecurity) { return [...security.randomBytes(6)].map(n => CODE_ALPHABET[n % CODE_ALPHABET.length]).join(''); }
function token(security: RoomSecurity) { return [...security.randomBytes(32)].map(n => n.toString(16).padStart(2, '0')).join(''); }
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
async function body(request: Request): Promise<Record<string, unknown>> {
  if (Number(request.headers.get('content-length') || 0) > 8192) throw new RoomError('Request is too large.', 413);
  const text = await request.text(); if (text.length > 8192) throw new RoomError('Request is too large.', 413);
  try { const value = JSON.parse(text); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); return value; }
  catch { throw new RoomError('Send a valid JSON request.'); }
}
async function makePlayer(name: unknown, security: RoomSecurity): Promise<{ player: RoomPlayer; token: string }> {
  const secret = token(security);
  return { token: secret, player: { id: security.randomUUID(), name: cleanName(name), team: null, role: 'operative', teamLocked: false, roundReady: false, tokenHash: await security.sha256(secret) } };
}
async function authenticate(request: Request, room: RoomState, security: RoomSecurity): Promise<RoomPlayer> {
  const bearer = request.headers.get('authorization') || '';
  if (!/^Bearer [a-f0-9]{64}$/.test(bearer)) throw new RoomError('Rejoin this room with your player session.', 401);
  const digest = await security.sha256(bearer.slice(7));
  const player = [...room.players, ...(room.queue || [])].find(p => p.tokenHash === digest);
  if (!player) throw new RoomError('This player session is invalid or was removed.', 401);
  return player;
}
async function load(store: RoomStore, roomCode: string, now: number) {
  const room = await store.get(roomCode);
  if (room?.endedAt != null) throw new RoomError(roomEndedMessage(room), 410);
  if (!room || room.expiresAt <= now) throw new RoomError('Room not found or expired. Check the code and server address.', 404);
  return room;
}

/** Same request handler powers the LAN server and the hosted Worker. */
export function createApi(store: RoomStore, options: { now?: () => number; security?: RoomSecurity } = {}) {
  const now = options.now || Date.now;
  const security = options.security || webSecurity;
  const random = () => { const bytes = security.randomBytes(4); return new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0) / 4294967296; };
  const project = async (room: RoomState, playerId: string) => projectRoom(room, playerId, now(), await store.getPresence(room.code));
  async function currentRoom(roomCode: string, returning?: Request): Promise<RoomState> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const room = await load(store, roomCode, now());
      const time = now();
      let presence = await store.getPresence(roomCode);
      // Authenticate a reconnect before pruning/electing, but never revive a room
      // whose all-player inactivity deadline has already passed.
      if (returning && attempt === 0 && time < roomIdleClosesAt(room, presence, time)) {
        const player = await authenticate(returning, room, security);
        await store.setPresence(roomCode, player.id, time, true);
        presence = await store.getPresence(roomCode);
      }
      const maintained = maintainRoomPresence(room, presence, time);
      const expired = expireRoomStage(maintained, time);
      if (expired === room) return room;
      expired.revision = room.revision + 1;
      const removedIds = room.players.filter(p => !expired.players.some(remaining => remaining.id === p.id)).map(p => p.id);
      const guard = {
        ...(expired.endedAt != null ? { inactiveBefore: time - ROOM_IDLE_MS } : {}),
        ...(expired.hostId !== room.hostId && room.players.some(p => p.id === room.hostId) ? { hostId: room.hostId, hostAbsentBefore: time - HOST_RECOVERY_MS } : {}),
        ...(removedIds.length ? { removedPlayers: { ids: removedIds, absentBefore: time - ONLINE_WINDOW_MS } } : {}),
      };
      if (await store.save(expired, room.revision, guard)) {
        if (expired.endedAt != null) throw new RoomError(roomEndedMessage(expired), 410);
        return expired;
      }
    }
    throw new RoomError('The room is updating. Please try again.', 503);
  }
  const sweepInactiveRooms = async () => {
    for (const roomCode of await store.liveCodes(now())) {
      try { await currentRoom(roomCode); }
      catch (error) { if (!(error instanceof RoomError) || ![404, 410].includes(error.status)) throw error; }
    }
  };
  const handle = async (request: Request): Promise<Response> => {
    try {
      const url = new URL(request.url);
      if (url.pathname === '/api/health' && request.method === 'GET') return json({ status: 'ok', protocol: 1 });
      if (url.pathname === '/api/rooms' && request.method === 'GET') return json({ rooms: await store.listPublic(now()) });
      if (url.pathname === '/api/rooms' && request.method === 'POST') {
        const input = await body(request);
        if (input.visibility !== undefined && !validVisibility(input.visibility)) throw new RoomError('Choose a public or private room.');
        const visibility = input.visibility === 'public' ? 'public' : 'private';
        const joined = await makePlayer(input.name, security);
        for (let attempt = 0; attempt < 8; attempt++) {
          const room = newRoom(code(security), joined.player, now(), visibility);
          if (await store.insert(room)) {
            await store.setPresence(room.code, joined.player.id, now(), true);
            return json({ credentials: { code: room.code, token: joined.token, playerId: joined.player.id }, room: await project(room, joined.player.id) }, 201);
          }
        }
        throw new RoomError('Please try hosting again.', 503);
      }
      const match = url.pathname.match(/^\/api\/rooms\/([A-Z2-9]{6})(?:\/(join|commands|leave|presence|status))?$/);
      if (!match) return json({ error: 'Not found.' }, 404);
      const roomCode = match[1]; let room = match[2] === 'join' ? await load(store, roomCode, now()) : await currentRoom(roomCode, !match[2] && request.method === 'GET' || match[2] === 'commands' && request.method === 'POST' ? request : undefined);
      if (match[2] === 'status' && request.method === 'GET') return json({ open: true });
      if (match[2] === 'join' && request.method === 'POST') {
        const input = await body(request); const joined = await makePlayer(input.name, security);
        const bearer = request.headers.get('authorization') || '';
        const returnTokenHash = /^Bearer [a-f0-9]{64}$/.test(bearer) ? await security.sha256(bearer.slice(7)) : undefined;
        for (let attempt = 0; attempt < 5; attempt++) {
          // A retry after a lost host-return response uses the same saved session.
          const existingHost = room.players.find(p => p.id === room.hostId && p.tokenHash === returnTokenHash && p.name.toLocaleLowerCase() === joined.player.name.toLocaleLowerCase());
          if (existingHost) {
            room = await currentRoom(roomCode, request);
            return json({ credentials: { code: roomCode, token: bearer.slice(7), playerId: existingHost.id }, room: await project(room, existingHost.id) });
          }
          const former = room.hostReturnSession;
          const hostReturning = former && returnTokenHash === former.tokenHash && room.hostId === former.id &&
            room.hostDeparture?.playerId === former.id && joined.player.name.toLocaleLowerCase() === former.name.toLocaleLowerCase() &&
            (room.phase === 'lobby' || room.phase === 'roles');
          // Let an authenticated returning host cancel recovery before election,
          // while still enforcing the room's all-player inactivity deadline.
          if (!hostReturning || now() >= roomIdleClosesAt(room, await store.getPresence(roomCode), now())) room = await currentRoom(roomCode);
          const next = joinRoom(room, joined.player, returnTokenHash); next.revision = room.revision + 1;
          if (await store.save(next, room.revision)) {
            const hostRestored = !!room.hostReturnSession && next.hostReturnSession === null;
            const member = [...next.players, ...next.queue].find(p => hostRestored ? p.id === room.hostId : p.tokenHash === joined.player.tokenHash)!;
            await store.setPresence(roomCode, member.id, now(), true);
            return json({ credentials: { code: roomCode, token: hostRestored ? bearer.slice(7) : joined.token, playerId: member.id }, room: await project(next, member.id) }, 201);
          }
          room = await load(store, roomCode, now());
        }
        throw new RoomError('The room changed. Please try joining again.', 409);
      }
      const player = await authenticate(request, room, security);
      if (match[2] === 'presence' && request.method === 'POST') {
        const input = await body(request);
        if (input.connected !== false) throw new RoomError('Use the room connection to reconnect.');
        await store.setPresence(roomCode, player.id, now(), false);
        return json({ disconnected: true });
      }
      if (match[2] === 'leave' && request.method === 'POST') {
        const raw = await request.text();
        let releaseSeat = false;
        if (raw) {
          if (raw.length > 8192) throw new RoomError('Request is too large.', 413);
          let input; try { input = JSON.parse(raw); } catch { throw new RoomError('Send a valid JSON request.'); }
          if (!input || typeof input !== 'object' || Array.isArray(input) || input.releaseSeat !== undefined && typeof input.releaseSeat !== 'boolean') throw new RoomError('Choose whether to release the lobby seat.');
          releaseSeat = input.releaseSeat === true;
        }
        await store.setPresence(roomCode, player.id, now(), false);
        for (let attempt = 0; attempt < 5; attempt++) {
          room = await currentRoom(roomCode);
          const leaving = leaveRoom(room, player.id, now(), releaseSeat);
          if (leaving.seatReserved) return json({ seatReserved: true });
          leaving.room.revision = room.revision + 1;
          if (await store.save(leaving.room, room.revision)) return json({ seatReserved: false, ...(leaving.room.endedAt != null ? { roomClosed: true } : {}) });
        }
        throw new RoomError('The room is updating. Please try leaving again.', 409);
      }
      if ((!match[2] && request.method === 'GET') || (match[2] === 'commands' && request.method === 'POST')) {
        await store.setPresence(roomCode, player.id, now(), true);
        room = await currentRoom(roomCode);
      }
      if (!match[2] && request.method === 'GET') return json({ room: await project(room, player.id) });
      if (match[2] !== 'commands' || request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
      const input = await body(request);
      if (typeof input.commandId !== 'string' || !/^[a-zA-Z0-9-]{8,100}$/.test(input.commandId)) throw new RoomError('Invalid command identifier.');
      if (!input.command || typeof input.command !== 'object' || typeof (input.command as {type?:unknown}).type !== 'string') throw new RoomError('Invalid room action.');
      const key = `${player.id}:${input.commandId}`;
      const command = input.command as RoomCommand;
      // Absolute choices affect only this actor. Revalidate them against the newest
      // room so unrelated joins/readiness updates do not require a second click.
      const personalChoice = ['vote-host', 'join-team', 'leave-team', 'set-team', 'lock-team', 'set-role', 'lock-role', 'set-selection'].includes(command.type);
      for (let attempt = 0; attempt < 5; attempt++) {
        room = await currentRoom(roomCode);
        if (room.recentCommands.includes(key)) return json({ room: await project(room, player.id) });
        if (!personalChoice && input.expectedRevision !== room.revision) return json({ error: 'The room changed. Review the latest state and try again.', room: await project(room, player.id) }, 409);
        const next = applyRoomCommand(room, player.id, command, now(), random, await store.getPresence(roomCode));
        next.revision = room.revision + 1; next.recentCommands = [...room.recentCommands.slice(-99), key];
        const guard = next.hostId !== room.hostId && room.players.some(p => p.id === room.hostId) ? { hostId: room.hostId, hostAbsentBefore: now() - HOST_RECOVERY_MS } : undefined;
        if (await store.save(next, room.revision, guard)) return json({ room: await project(next, player.id) });
        room = await currentRoom(roomCode);
        if (!personalChoice) break;
      }
      return json({ error: 'Another player acted first. Review the latest state and try again.', room: await project(room, player.id) }, 409);
    } catch (error) {
      if (error instanceof RoomError) return json({ error: error.message }, error.status);
      if (error instanceof Error && error.name === 'RuleError') return json({ error: error.message }, 400);
      console.error('Room API failed:', error instanceof Error ? error.message : 'Unknown server error');
      return json({ error: 'The room service is unavailable. Please try again.' }, 503);
    }
  };
  return Object.assign(handle, { sweepInactiveRooms });
}
