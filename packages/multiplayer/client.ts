import type { PublicRoomSummary, RoomCommand, RoomView, RoomVisibility } from './room';

export interface Credentials { code: string; playerId: string; token: string }
export interface StorageLike {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): void | Promise<void>;
  removeItem(key: string): void | Promise<void>;
}
export interface ConnectionState {
  room: RoomView | null; busy: boolean; status: 'idle' | 'connecting' | 'connected' | 'reconnecting';
  error: string; serverUrl: string; resumable: boolean;
}
const STORAGE_KEY = 'field-office-room-v1';

/** HTTP polling is shared by web and native; the server always owns the canonical game. */
export class RoomClient {
  private state: ConnectionState;
  private credentials: Credentials | null = null;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;
  private failures = 0;
  private storage: StorageLike | null;
  private allowRelative: boolean;
  private restoring: Promise<void> = Promise.resolve();
  private persisting: Promise<void> = Promise.resolve();
  private credentialsVersion = 0;
  private serverClock: { now: number; receivedAt: number } | null = null;
  getServerNow = () => this.serverClock
    ? this.serverClock.now + performance.now() - this.serverClock.receivedAt : Date.now();
  constructor(options: { serverUrl?: string; storage?: StorageLike | null; allowRelative?: boolean } = {}) {
    this.storage = options.storage || null; this.allowRelative = options.allowRelative ?? true;
    this.state = { room: null, busy: false, status: 'idle', error: '', serverUrl: options.serverUrl || '', resumable: false };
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
        this.credentials = { code: saved.code, token: saved.token, playerId: saved.playerId };
        this.update({ serverUrl: typeof saved.serverUrl === 'string' ? saved.serverUrl : this.state.serverUrl, resumable: true });
      }
    } catch { /* No recoverable player session. */ }
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(patch: Partial<ConnectionState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach(listener => listener()); }
  private accept(room: RoomView) {
    if (this.state.room?.code === room.code && this.state.room.revision > room.revision) return;
    if (Number.isFinite(room.serverNow)) this.serverClock = { now: room.serverNow, receivedAt: performance.now() };
    this.failures = 0;
    if (this.state.room?.revision === room.revision && this.state.room?.code === room.code && this.state.status === 'connected') return;
    this.update({ room, status: 'connected', resumable: true });
  }
  setServerUrl = (value: string) => {
    if (this.state.room) return;
    const trimmed = value.trim();
    if (!trimmed && this.allowRelative) { this.update({ serverUrl: '' }); return; }
    try { const url = new URL(trimmed); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(); this.update({ serverUrl: url.origin }); }
    catch { throw new Error('Enter the room server’s http:// or https:// address.'); }
  };
  private async request(path: string, init: RequestInit = {}) {
    if (!this.state.serverUrl && !this.allowRelative) throw new Error('Enter the room server address first.');
    const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(this.state.serverUrl + path, { ...init, signal: controller.signal, cache: 'no-store', headers: { 'content-type': 'application/json', ...init.headers } });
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
    return this.persist(JSON.stringify({ ...this.credentials, serverUrl: this.state.serverUrl }));
  }
  private schedule() {
    clearTimeout(this.timer);
    if (this.credentials) this.timer = setTimeout(() => { void this.refresh(); }, Math.min(8000, 1000 * 2 ** this.failures));
  }
  refresh = async () => {
    const credentials = this.credentials; const generation = this.generation;
    if (!credentials) return;
    try {
      const data = await this.request(`/api/rooms/${credentials.code}`, { headers: { authorization: `Bearer ${credentials.token}` } });
      if (generation !== this.generation) return;
      this.accept(data.room);
    } catch (error) {
      if (generation !== this.generation) return;
      if ((error as {status?:number}).status === 401 || (error as {status?:number}).status === 404) {
        this.disconnect(); this.update({ error: (error as Error).message }); return;
      }
      this.failures++; this.update({ status: 'reconnecting', error: 'Connection interrupted. Reconnecting to the room…' });
    } finally { if (generation === this.generation) this.schedule(); }
  };
  resume = async (inviteCode?: string) => { await this.restoring; if (!this.credentials || (inviteCode && this.credentials.code !== inviteCode)) return; this.update({ status: 'connecting', error: '' }); await this.refresh(); };
  listPublicRooms = async (): Promise<PublicRoomSummary[]> => (await this.request('/api/rooms')).rooms;
  connect = async (name: string, code?: string, visibility: RoomVisibility = 'private') => {
    await this.restoring;
    if (this.state.busy) return;
    this.credentialsVersion++;
    const generation = ++this.generation; clearTimeout(this.timer);
    this.update({ busy: true, status: 'connecting', error: '' });
    try {
      const normalized = code?.trim().toUpperCase();
      if (code !== undefined && !/^[A-Z2-9]{6}$/.test(normalized || '')) throw new Error('Enter the six-character room code.');
      const data = await this.request(code === undefined ? '/api/rooms' : `/api/rooms/${normalized}/join`, { method: 'POST', body: JSON.stringify(code === undefined ? { name, visibility } : { name }) });
      if (generation !== this.generation) return;
      this.credentials = data.credentials; await this.remember();
      if (generation !== this.generation) return;
      this.accept(data.room); this.update({ error: '' }); this.schedule();
    } catch (error) { if (generation === this.generation) this.update({ status: 'idle', error: error instanceof Error ? error.message : 'Could not connect.' }); }
    finally { if (generation === this.generation) this.update({ busy: false }); }
  };
  command = async (command: RoomCommand): Promise<RoomView> => {
    const credentials = this.credentials; const room = this.state.room;
    if (!credentials || !room || this.state.status !== 'connected') throw new Error('Reconnect to the room before continuing.');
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
    } catch (error) { if (generation === this.generation) this.update({ error: (error as Error).message }); throw error; }
    finally { if (generation === this.generation) this.update({ busy: false }); }
  };
  clearError = () => this.update({ error: '' });
  suspend = () => { this.generation++; clearTimeout(this.timer); this.update({ room: null, status: 'idle', busy: false, error: '', resumable: !!this.credentials }); };
  disconnect = () => { this.generation++; this.credentialsVersion++; clearTimeout(this.timer); this.credentials = null; this.update({ room: null, status: 'idle', busy: false, resumable: false, error: '' }); return this.persist(null); };
  dispose = () => { this.generation++; clearTimeout(this.timer); };
}
