/**
 * Unified Content Store
 *
 * Bridges catalog storage (IndexedDB) with the DuckDB content index so data is
 * hashed, cached, and announced exactly once. Other layers interact with this
 * module instead of juggling catalog storage + worker RPCs separately.
 */
import { sha256 } from '../catalog/attestation';
import type { FeedId, Hash } from '../catalog/types';
import {
  storeByHash as storageStoreByHash,
  getByHash as storageGetByHash,
  hasHash as storageHasHash,
  listHashes as storageListHashes,
  type StorageError,
} from '../catalog/storage';
import type { Result } from './result';
import type { DatabaseService } from './db';

interface AnnounceOptions {
  feedId?: FeedId;
  sizeBytes?: number;
  licenseAllowed: boolean;
}

type AnnounceFn = (hash: Hash, options: AnnounceOptions) => Promise<void>;

function assertOk<T>(result: Result<T, StorageError>): T {
  if (!result.ok) {
    throw new Error(result.error.message);
  }
  return result.value;
}

export class ContentStore {
  private db: DatabaseService | null = null;
  private announceFn: AnnounceFn | null = null;

  attachDatabase(service: DatabaseService): () => void {
    this.db = service;
    return () => { if (this.db === service) this.db = null; };
  }

  onAnnounce(fn: AnnounceFn): void {
    this.announceFn = fn;
  }

  async has(hashValue: Hash): Promise<boolean> {
    return storageHasHash(hashValue);
  }

  async get(hashValue: Hash): Promise<Uint8Array | null> {
    const result = await storageGetByHash(hashValue);
    if (!result.ok) {
      console.warn('[ContentStore] Failed to read hash', hashValue, result.error);
      return null;
    }

    if (result.value && this.db) {
      await this.db.updateContentAccess(hashValue);
    }
    return result.value;
  }

  async storeData(
    data: Uint8Array,
    options: Omit<AnnounceOptions, 'sizeBytes'>
  ): Promise<Hash> {
    const computedHash = await sha256(data);
    await this.storeByHash(computedHash, data, options.feedId, options);
    return computedHash;
  }

  async storeByHash(
    hashValue: Hash,
    data: Uint8Array,
    feedId: FeedId | undefined,
    options: Omit<AnnounceOptions, 'feedId' | 'sizeBytes'>
  ): Promise<void> {
    assertOk(await storageStoreByHash(hashValue, data, feedId));

    if (this.db) {
      await this.db.indexContent(hashValue, feedId, data.byteLength);
    }

    if (this.announceFn) {
      const licenseAllowed = options.licenseAllowed === true;
      if (!licenseAllowed) {
        throw new Error('[ContentStore] Announce blocked: license not permitted or missing');
      }
      await this.announceFn(hashValue, {
        feedId,
        sizeBytes: data.byteLength,
        licenseAllowed,
      });
    }
  }

  async listHashes(): Promise<Hash[]> {
    return storageListHashes();
  }
}

export const contentStore = new ContentStore();

/** Convenience helpers for dependency injection. */
export function attachContentDatabase(service: DatabaseService): () => void {
  return contentStore.attachDatabase(service);
}

export function registerContentAnnouncer(fn: AnnounceFn): void {
  contentStore.onAnnounce(fn);
}
