import type { PublicRoomSummary, RoomCommand, RoomView, RoomVisibility } from './room';

export interface Credentials { code: string; playerId: string; token: string }
interface SavedSession extends Credentials { name?: string; released?: boolean; atMenu?: boolean; serverUrl?: string }
export interface PreviousRoom { code: string; name: string; seatReserved: boolean }
export interface StorageLike {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
  removeItem(key: string): void | Promise<void>;
}
export interface ConnectionState {
  room: RoomView | null; busy: boolean; status: 'idle' | 'connecting' | 'connected' | 'reconnecting';
  error: string; serverUrl: string; resumable: boolean; previousRoom: PreviousRoom | null;
}
const STORAGE_KEY = 'field-office-room-v1';

/** HTTP polling is shared by web and native; the server always owns the canonical game. */
export class RoomClient {
  private state: ConnectionState;
  private credentials: SavedSession | null = null;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;
  private failures = 0;
  private away = false;
  private storage: StorageLike | null;
  private allowRelative: boolean;
  private entryServerUrl: string;
  private entryServerSelected: boolean;
  private prepareServer?: (serverUrl: string) => Promise<void>;
  private restoring: Promise<void> = Promise.resolve();
  private persisting: Promise<void> = Promise.resolve();
  private credentialsVersion = 0;
  private serverClock: { now: number; receivedAt: number } | null = null;
  getServerNow = () => this.serverClock
    ? this.serverClock.now + performance.now() - this.serverClock.receivedAt : Date.now();
  constructor(options: { serverUrl?: string; storage?: StorageLike | null; allowRelative?: boolean; prepareServer?: (serverUrl: string) => Promise<void> } = {}) {
    this.storage = options.storage || null; this.allowRelative = options.allowRelative ?? true;
    this.entryServerUrl = options.serverUrl || ''; this.entryServerSelected = options.serverUrl !== undefined; this.prepareServer = options.prepareServer;
    this.state = { room: null, busy: false, status: 'idle', error: '', serverUrl: options.serverUrl || '', resumable: false, previousRoom: null };
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      if (typeof raw === 'string') this.restore(raw);
      else if (raw) {
        const version = this.credentialsVersion;
        this.restoring = raw.then(value => { if (version === this.credentialsVersion) this.restore(value); }).catch(() => {});
      }
    } catch { /* No recoverable player session. */ }
  }
  private restore(raw: string | null) {
    try {
      const saved = JSON.parse(raw || 'null');
      if (saved && /^[A-Z2-9]{6}$/.test(saved.code) && /^[a-f0-9]{64}$/.test(saved.token) && typeof saved.playerId === 'string') {
        this.credentials = { code: saved.code, token: saved.token, playerId: saved.playerId,
          name: typeof saved.name === 'string' ? saved.name : '', released: saved.released === true, atMenu: saved.atMenu === true,
          serverUrl: typeof saved.serverUrl === 'string' ? saved.serverUrl : this.state.serverUrl };
        if (!this.entryServerSelected) this.entryServerUrl = this.credentials.serverUrl!;
        this.update({ serverUrl: this.credentials.serverUrl!, resumable: true,
          previousRoom: { code: saved.code, name: this.credentials.name || '', seatReserved: !this.credentials.released } });
      }
    } catch { /* No recoverable player session. */ }
  }
  getSnapshot = () => this.state;
  // A saved room keeps its own endpoint; it must not select the server for new games.
  getEntryServerUrl = () => this.entryServerUrl;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(patch: Partial<ConnectionState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(listener => listener()); }
  private accept(room: RoomView) {
    if (this.state.room?.code === room.code && this.state.room.revision > room.revision) return;
    if (Number.isFinite(room.serverNow)) this.serverClock = { now: room.serverNow, receivedAt: performance.now() };
    this.failures = 0;
    if (this.state.room?.revision === room.revision && this.state.room?.code === room.code && this.state.status === 'connected' && JSON.stringify(this.state.room.presence) === JSON.stringify(room.presence)) return;
    const member = [...room.players, ...(room.queue || [])].find(p => p.id === room.youId);
    if (this.credentials && member) this.credentials.name = member.name;
    this.update({ room, status: this.away ? 'reconnecting' : 'connected', resumable: true,
      previousRoom: { code: room.code, name: member?.name || '', seatReserved: true } });
  }
  setServerUrl = (value: string) => {
    if (this.state.room) return;
    const trimmed = value.trim();
    if (!trimmed && this.allowRelative) { this.entryServerSelected = true; this.entryServerUrl = ''; this.update({ serverUrl: '' }); return; }
    try { const url = new URL(trimmed); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(); this.entryServerSelected = true; this.entryServerUrl = url.origin; this.update({ serverUrl: url.origin }); }
    catch { throw new Error('Enter the room server’s http:// or https:// address.'); }
  };
  private async request(path: string, init: RequestInit = {}, serverUrl = this.state.serverUrl) {
    if (!serverUrl && !this.allowRelative) throw new Error('Enter the room server address first.');
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(serverUrl + path, { ...init, signal: controller.signal, cache: 'no-store', headers: { 'content-type': 'application/json', ...init.headers } });
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) throw new Error('The room service did not respond. Check the server address.');
      const data = await response.json();
      if (!response.ok) {
        if (data.room) this.accept(data.room);
        const error = new Error(data.error || 'The request could not be completed.') as Error & { status?: number };
        error.status = response.status; throw error;
      }
      return data;
    } finally { clearTimeout(timeout); }
  }
  private persist(value: string | null) {
    this.persisting = this.persisting.then(async () => {
      if (value === null) await this.storage?.removeItem(STORAGE_KEY);
      else await this.storage?.setItem(STORAGE_KEY, value);
    }).catch(() => { /* Player stays connected in memory if secure storage is unavailable. */ });
    return this.persisting;
  }
  private remember() {
    return this.persist(JSON.stringify(this.credentials));
  }
  private schedule() {
    clearTimeout(this.timer);
    if (this.credentials && !this.away && !this.credentials.atMenu && !this.credentials.released) this.timer = setTimeout(() => { void this.refresh(); }, Math.min(8000, 1000 * 2 ** this.failures));
  }
  refresh = async () => {
    const credentials = this.credentials; const generation = this.generation;
    if (!credentials || this.away || credentials.atMenu || credentials.released) return;
    try {
      const data = await this.request(`/api/rooms/${credentials.code}`, { headers: { authorization: `Bearer ${credentials.token}` } });
      if (generation !== this.generation) return;
      this.accept(data.room);
    } catch (error) {
      if (generation !== this.generation) return;
      if ((error as {status?:number}).status === 401 && credentials.name) {
        this.credentials = { ...credentials, released: true, atMenu: true };
        await this.remember();
        if (generation !== this.generation) return;
        this.update({ room: null, status: 'idle', busy: false, resumable: true,
          previousRoom: { code: credentials.code, name: credentials.name, seatReserved: false },
          error: 'Your seat was released while you were away. Rejoin the room to choose a team.' });
        return;
      }
      if ([401, 404, 410].includes((error as {status?:number}).status || 0)) {
        this.disconnect(); this.update({ error: (error as Error).message }); return;
      }
      this.failures++; this.update({ status: 'reconnecting', error: 'Connection interrupted. Reconnecting to the room…' });
    } finally { if (generation === this.generation) this.schedule(); }
  };
  setActive = (active: boolean) => {
    if (active) { this.away = false; void this.refresh(); return; }
    if (this.away) return;
    this.away = true; clearTimeout(this.timer);
    const credentials = this.credentials;
    if (!credentials || credentials.atMenu || credentials.released) return;
    this.update({ status: 'reconnecting' });
    void this.request(`/api/rooms/${credentials.code}/presence`, { method: 'POST', keepalive: true,
      headers: { authorization: `Bearer ${credentials.token}` }, body: JSON.stringify({ connected: false }) }).catch(() => {});
  };
  resume = async (inviteCode?: string) => {
    await this.restoring;
    if (!this.credentials || this.credentials.atMenu || this.credentials.released || (inviteCode && this.credentials.code !== inviteCode)) return;
    const saved = this.credentials; const generation = this.generation;
    const serverUrl = saved.serverUrl ?? this.state.serverUrl;
    await this.prepareServer?.(serverUrl);
    if (generation !== this.generation || saved !== this.credentials) return;
    this.away = false; this.update({ serverUrl, status: 'connecting', error: '' }); await this.refresh();
  };
  rejoin = async () => {
    await this.restoring;
    const saved = this.credentials;
    if (!saved || this.state.busy) return;
    this.update({ serverUrl: saved.serverUrl ?? this.state.serverUrl, error: '' });
    if (saved.released) {
      if (!saved.name) { this.update({ error: 'Enter your name to rejoin this room.' }); return; }
      await this.connect(saved.name, saved.code, 'private', saved.serverUrl ?? this.state.serverUrl); return;
    }
    saved.atMenu = false; await this.remember();
    if (saved !== this.credentials) return;
    await this.resume();
  };
  checkPreviousRoom = async () => {
    await this.restoring;
    const saved = this.credentials; const generation = this.generation;
    if (!saved || this.away || this.state.room || this.state.busy || !this.state.previousRoom) return;
    try { await this.request(`/api/rooms/${saved.code}/status`, {}, saved.serverUrl ?? this.state.serverUrl); }
    catch (error) {
      if (generation === this.generation && saved === this.credentials &&
          [404, 410].includes((error as {status?:number}).status || 0)) await this.disconnect();
      // A temporary server/network outage keeps the saved room available to retry.
    }
  };
  listPublicRooms = async (): Promise<PublicRoomSummary[]> => (await this.request('/api/rooms', {}, this.entryServerUrl)).rooms;
  connect = async (name: string, code?: string, visibility: RoomVisibility = 'private', serverUrl?: string) => {
    await this.restoring;
    serverUrl ??= this.entryServerUrl;
    if (this.state.busy) return;
    const saved = this.credentials;
    if (code && saved && !saved.released && saved.code === code.trim().toUpperCase() &&
        saved.serverUrl === serverUrl && saved.name?.toLocaleLowerCase() === name.trim().toLocaleLowerCase()) {
      await this.rejoin(); return;
    }
    this.credentialsVersion++;
    const generation = ++this.generation; clearTimeout(this.timer);
    this.update({ serverUrl, busy: true, status: 'connecting', error: '' });
    try {
      await this.prepareServer?.(serverUrl);
      if (generation !== this.generation) return;
      const normalized = code?.trim().toUpperCase();
      if (code !== undefined && !/^[A-Z2-9]{6}$/.test(normalized || '')) throw new Error('Enter the six-character room code.');
      const returnSession = saved && saved.code === normalized && saved.serverUrl === serverUrl && saved.name?.toLocaleLowerCase() === name.trim().toLocaleLowerCase();
      const data = await this.request(code === undefined ? '/api/rooms' : `/api/rooms/${normalized}/join`, { method: 'POST', ...(returnSession ? { headers: { authorization: `Bearer ${saved.token}` } } : {}), body: JSON.stringify(code === undefined ? { name, visibility } : { name }) }, serverUrl);
      if (generation !== this.generation) return;
      const member = [...data.room.players, ...(data.room.queue || [])].find((p: { id: string }) => p.id === data.room.youId);
      this.credentials = { ...data.credentials, name: member?.name || name.trim(), serverUrl, released: false, atMenu: false };
      await this.remember();
      if (generation !== this.generation) return;
      this.accept(data.room); this.update({ error: '' }); this.schedule();
    } catch (error) {
      if (generation === this.generation) {
        if ((error as { status?: number }).status === 410 && this.credentials?.code === code?.trim().toUpperCase() && this.credentials?.serverUrl === this.state.serverUrl) void this.disconnect();
        this.update({ status: 'idle', error: error instanceof Error ? error.message : 'Could not connect.' });
      }
    }
    finally { if (generation === this.generation) this.update({ busy: false }); }
  };
  command = async (command: RoomCommand): Promise<RoomView> => {
    const credentials = this.credentials; const room = this.state.room;
    if (!credentials || !room || this.away || this.state.status !== 'connected') throw new Error('Reconnect to the room before continuing.');
    if (this.state.busy) throw new Error('Wait for your previous action to finish.');
    const generation = this.generation;
    this.update({ busy: true, error: '' });
    const payload = { command, expectedRevision: room.revision, commandId: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}` };
    try {
      // Reuse the same id on a lost response; the server deduplicates before revision checks.
      let data;
      try { data = await this.request(`/api/rooms/${room.code}/commands`, { method: 'POST', headers: { authorization: `Bearer ${credentials.token}` }, body: JSON.stringify(payload) }); }
      catch (error) {
        if ((error as {status?:number}).status !== undefined) throw error;
        data = await this.request(`/api/rooms/${room.code}/commands`, { method: 'POST', headers: { authorization: `Bearer ${credentials.token}` }, body: JSON.stringify(payload) });
      }
      if (generation === this.generation) { this.accept(data.room); this.update({ error: '' }); }
      return data.room;
    } catch (error) {
      if (generation === this.generation) {
        if ((error as { status?: number }).status === 410) void this.disconnect();
        this.update({ error: (error as Error).message });
      }
      throw error;
    }
    finally { if (generation === this.generation) this.update({ busy: false }); }
  };
  clearError = () => this.update({ error: '' });
  leave = async (options: { releaseSeat?: boolean } = {}) => {
    const credentials = this.credentials; const room = this.state.room;
    if (!credentials || !room || this.state.busy) return;
    const member = [...room.players, ...(room.queue || [])].find(p => p.id === room.youId);
    const generation = ++this.generation; this.credentialsVersion++; clearTimeout(this.timer);
    this.update({ busy: true, error: '' });
    try {
      let seatReserved = false;
      try {
        const sendLeave = () => this.request(`/api/rooms/${room.code}/leave`, { method: 'POST', headers: { authorization: `Bearer ${credentials.token}` }, ...(options.releaseSeat ? { body: JSON.stringify({ releaseSeat: true }) } : {}) });
        let result;
        try { result = await sendLeave(); }
        catch (error) {
          if ((error as { status?: number }).status !== undefined) throw error;
          result = await sendLeave();
        }
        if (result.roomClosed) { if (generation === this.generation) await this.disconnect(); return; }
        seatReserved = result.seatReserved;
      } catch (error) {
        // An already-removed/expired seat is safe to leave; other failures need a retry.
        if ((error as { status?: number }).status === 410) {
          if (generation === this.generation) { void this.disconnect(); this.update({ error: (error as Error).message }); }
          return;
        }
        if (![401, 404].includes((error as { status?: number }).status || 0)) throw error;
      }
      if (generation !== this.generation) return;
      this.credentials = { ...credentials, name: member?.name || credentials.name, released: !seatReserved, atMenu: true };
      await this.remember();
      if (generation !== this.generation) return;
      this.update({ room: null, status: 'idle', busy: false, error: '', resumable: true,
        previousRoom: { code: room.code, name: this.credentials!.name || '', seatReserved } });
    } catch (error) {
      if (generation === this.generation) { this.update({ busy: false, error: (error as Error).message }); this.schedule(); }
      throw error;
    }
  };
  leaveLobby = () => this.leave({ releaseSeat: true });
  suspend = () => { void this.leave().catch(() => {}); };
  disconnect = () => { this.generation++; this.credentialsVersion++; clearTimeout(this.timer); this.credentials = null; this.update({ room: null, status: 'idle', busy: false, resumable: false, previousRoom: null, error: '' }); return this.persist(null); };
  dispose = () => { this.generation++; clearTimeout(this.timer); };
}
