import { canonicalize, digestBytes } from '../lib/signed-record';
import type { RoomState } from './types';

export interface RoomCommitOptions { requireAbsent?: boolean; signal?: AbortSignal }

export interface RoomStore {
  load(id: string): Promise<RoomState | null>;
  list(): Promise<RoomState[]>;
  commit(state: RoomState, artifacts?: Map<string, Uint8Array>, options?: RoomCommitOptions): Promise<void>;
  getBytes(hash: string): Promise<Uint8Array | null>;
  putBytes(hash: string, bytes: Uint8Array): Promise<void>;
}

export class MemoryRoomStore implements RoomStore {
  private rooms = new Map<string, RoomState>();
  private bytes = new Map<string, Uint8Array>();
  async load(id: string) { return structuredClone(this.rooms.get(id) ?? null); }
  async list() { return structuredClone([...this.rooms.values()]); }
  async commit(state: RoomState, artifacts = new Map<string, Uint8Array>(), options: RoomCommitOptions = {}) {
    state = structuredClone(state);
    artifacts = new Map([...artifacts].map(([hash, bytes]) => [hash, new Uint8Array(bytes)]));
    for (const [hash, bytes] of artifacts) if (await digestBytes(bytes) !== hash) throw new Error('Artifact digest mismatch');
    options.signal?.throwIfAborted();
    if (options.requireAbsent && this.rooms.has(state.room.payload.id)) throw new Error('Room already exists');
    for (const [hash, bytes] of artifacts) this.bytes.set(hash, new Uint8Array(bytes));
    this.rooms.set(state.room.payload.id, structuredClone(state));
  }
  async getBytes(hash: string) { const bytes = this.bytes.get(hash); return bytes ? new Uint8Array(bytes) : null; }
  async putBytes(hash: string, bytes: Uint8Array) {
    bytes = new Uint8Array(bytes);
    if (await digestBytes(bytes) !== hash) throw new Error('Artifact digest mismatch');
    this.bytes.set(hash, new Uint8Array(bytes));
  }
}

/** Room state, accepted artifacts, and outbox commit in one IndexedDB transaction. */
export class IndexedRoomStore implements RoomStore {
  private connection: Promise<IDBDatabase>;
  constructor() {
    this.connection = new Promise((resolve, reject) => {
      const open = indexedDB.open('d4da-forecast-rooms-v1', 1);
      open.onupgradeneeded = () => {
        open.result.createObjectStore('rooms');
        open.result.createObjectStore('artifacts');
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  }
  private async read<T>(store: string, key?: string): Promise<T> {
    const db = await this.connection;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const request = key === undefined ? tx.objectStore(store).getAll() : tx.objectStore(store).get(key);
      request.onsuccess = () => resolve(request.result as T);
      request.onerror = () => reject(request.error);
    });
  }
  async load(id: string) { return await this.read<RoomState | undefined>('rooms', id) ?? null; }
  async list() { return this.read<RoomState[]>('rooms'); }
  async getBytes(hash: string) { return await this.read<Uint8Array | undefined>('artifacts', hash) ?? null; }
  async commit(state: RoomState, artifacts = new Map<string, Uint8Array>(), options: RoomCommitOptions = {}) {
    state = structuredClone(state);
    artifacts = new Map([...artifacts].map(([hash, bytes]) => [hash, new Uint8Array(bytes)]));
    for (const [hash, bytes] of artifacts) if (await digestBytes(bytes) !== hash) throw new Error('Artifact digest mismatch');
    if (canonicalize(state).length > 32 * 1024 * 1024) throw new Error('Room metadata limit exceeded; export/archive history');
    const db = await this.connection;
    options.signal?.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['rooms', 'artifacts'], 'readwrite');
      const cancel = () => tx.abort();
      options.signal?.addEventListener('abort', cancel, { once: true });
      const cleanup = () => options.signal?.removeEventListener('abort', cancel);
      const rooms = tx.objectStore('rooms');
      if (options.requireAbsent) rooms.add(state, state.room.payload.id);
      else rooms.put(state, state.room.payload.id);
      for (const [hash, bytes] of artifacts) tx.objectStore('artifacts').put(bytes, hash);
      tx.oncomplete = () => { cleanup(); resolve(); };
      tx.onabort = () => { cleanup(); reject(options.signal?.reason ?? tx.error ?? new Error('Room commit aborted')); };
    });
  }
  async putBytes(hash: string, bytes: Uint8Array) {
    bytes = new Uint8Array(bytes);
    if (await digestBytes(bytes) !== hash) throw new Error('Artifact digest mismatch');
    const db = await this.connection;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('artifacts', 'readwrite');
      tx.objectStore('artifacts').put(new Uint8Array(bytes), hash);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Artifact commit aborted'));
    });
  }
}
