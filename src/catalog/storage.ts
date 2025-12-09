/**
 * Catalog Storage Layer
 *
 * IndexedDB-backed persistence for FeedMetadata and Attestations.
 * Provides a clean async API with automatic schema migrations.
 *
 * Phase 7: Content-Addressed Storage
 * - Store data by its SHA-256 hash (immutable)
 * - Support both browser (IndexedDB) and server (file system) environments
 * - LRU cleanup for cache management
 */

import type {
  FeedId,
  FeedMetadata,
  Attestation,
  Address,
  Timestamp,
  CatalogEvent,
  CatalogEventType,
  Hash,
} from './types';
import { timestamp, CURRENT_SCHEMA_VERSION } from './types';
import { ok, err, type Result } from '../lib/result';

// =============================================================================
// Constants
// =============================================================================

const DB_NAME = 'd4da-catalog';
const DB_VERSION = 3; // Bumped for license metadata additions

const STORES = {
  FEEDS: 'feeds',
  ATTESTATIONS: 'attestations',
  META: 'meta',
  CONTENT: 'content', // Phase 7: Content-addressed storage
} as const;

// =============================================================================
// Types
// =============================================================================

type EventCallback = (event: CatalogEvent) => void;
type Unsubscribe = () => void;

interface StorageMeta {
  key: string;
  value: unknown;
  updatedAt: number;
}

/**
 * Content storage record (Phase 7).
 * Stored in IndexedDB with hash as primary key.
 */
interface ContentRecord {
  /** SHA-256 hash of the content (primary key). */
  hash: Hash;
  /** Raw data bytes. */
  data: Uint8Array;
  /** Size in bytes. */
  sizeBytes: number;
  /** When content was first cached. */
  cachedAt: Timestamp;
  /** Last access timestamp (for LRU). */
  lastAccessedAt: Timestamp;
  /** Access count (for popularity metrics). */
  accessCount: number;
  /** Optional feed ID association. */
  feedId?: FeedId;
}

/**
 * Storage error types for content-addressed storage.
 */
export interface StorageError {
  code: 'NOT_FOUND' | 'QUOTA_EXCEEDED' | 'DB_ERROR' | 'HASH_MISMATCH' | 'INVALID_HASH';
  message: string;
  details?: unknown;
}

/**
 * Storage statistics.
 */
export interface StorageStats {
  /** Total number of cached items. */
  totalItems: number;
  /** Total bytes stored. */
  totalBytes: number;
  /** Oldest cached item timestamp. */
  oldestItem?: Timestamp;
  /** Most accessed item (for metrics). */
  mostAccessed?: { hash: Hash; count: number };
}

// =============================================================================
// IndexedDB Helpers
// =============================================================================

/**
 * Open the catalog database with schema creation/migration.
 */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      reject(new Error(`Failed to open database: ${request.error?.message}`));
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const oldVersion = event.oldVersion;

      // Initial schema creation
      if (oldVersion < 1) {
        // Feeds store with indexes
        const feedsStore = db.createObjectStore(STORES.FEEDS, { keyPath: 'id' });
        feedsStore.createIndex('contributor', 'contributor.address', { unique: false });
        feedsStore.createIndex('category', 'category', { unique: false });
        feedsStore.createIndex('createdAt', 'createdAt', { unique: false });
        feedsStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        feedsStore.createIndex('cid', 'cid', { unique: true });

        // Attestations store with indexes
        const attestationsStore = db.createObjectStore(STORES.ATTESTATIONS, { keyPath: 'id' });
        attestationsStore.createIndex('feedId', 'subject.id', { unique: false });
        attestationsStore.createIndex('attester', 'attester', { unique: false });
        attestationsStore.createIndex('timestamp', 'timestamp', { unique: false });
        attestationsStore.createIndex('type', 'type', { unique: false });

        // Meta store for arbitrary key-value pairs
        db.createObjectStore(STORES.META, { keyPath: 'key' });
      }

      // Phase 7: Content-addressed storage
      if (oldVersion < 2) {
        // Content store with hash as primary key
        const contentStore = db.createObjectStore(STORES.CONTENT, { keyPath: 'hash' });
        contentStore.createIndex('cachedAt', 'cachedAt', { unique: false });
        contentStore.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
        contentStore.createIndex('accessCount', 'accessCount', { unique: false });
        contentStore.createIndex('feedId', 'feedId', { unique: false });
        contentStore.createIndex('sizeBytes', 'sizeBytes', { unique: false });
      }

      // Phase 8: License metadata indexing
      if (oldVersion < 3) {
        const feedsStore = request.transaction?.objectStore(STORES.FEEDS);
        feedsStore?.createIndex('licenseType', 'license.type', { unique: false });
        feedsStore?.createIndex('redistributionAllowed', 'license.redistributionAllowed', { unique: false });
      }
    };
  });
}

/**
 * Execute a transaction with automatic error handling.
 */
async function withTransaction<T>(
  db: IDBDatabase,
  storeNames: string | string[],
  mode: IDBTransactionMode,
  fn: (tx: IDBTransaction) => Promise<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, mode);

    tx.onerror = () => {
      reject(new Error(`Transaction failed: ${tx.error?.message}`));
    };

    tx.onabort = () => {
      reject(new Error(`Transaction aborted: ${tx.error?.message}`));
    };

    fn(tx)
      .then(resolve)
      .catch((err) => {
        tx.abort();
        reject(err);
      });
  });
}

/**
 * Promisify an IDBRequest.
 */
function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get all records from a cursor with optional filtering.
 */
async function getAllFromCursor<T>(
  store: IDBObjectStore | IDBIndex,
  filter?: (item: T) => boolean,
  limit?: number
): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const results: T[] = [];
    const request = store.openCursor();

    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        const item = cursor.value as T;
        if (!filter || filter(item)) {
          results.push(item);
          if (limit && results.length >= limit) {
            resolve(results);
            return;
          }
        }
        cursor.continue();
      } else {
        resolve(results);
      }
    };

    request.onerror = () => reject(request.error);
  });
}

// =============================================================================
// CatalogStorage Class
// =============================================================================

/**
 * IndexedDB-backed storage for catalog data.
 * Singleton pattern ensures single database connection.
 */
export class CatalogStorage {
  private db: IDBDatabase | null = null;
  private initPromise: Promise<void> | null = null;
  private eventListeners: Map<CatalogEventType | '*', Set<EventCallback>> = new Map();

  // ---------------------------------------------------------------------------
  // Initialization
  // ---------------------------------------------------------------------------

  /**
   * Initialize the storage (idempotent).
   */
  async init(): Promise<void> {
    if (this.db) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      this.db = await openDatabase();

      // Store schema version in meta
      await this.setMeta('schemaVersion', CURRENT_SCHEMA_VERSION);
    })();

    return this.initPromise;
  }

  /**
   * Close the database connection.
   */
  close(): void {
    if (this.db) {
      this.db.close();
      this.db = null;
      this.initPromise = null;
    }
  }

  /**
   * Ensure database is initialized before operations.
   */
  private async ensureInit(): Promise<IDBDatabase> {
    await this.init();
    if (!this.db) {
      throw new Error('Database not initialized');
    }
    return this.db;
  }

  // ---------------------------------------------------------------------------
  // Feed Operations
  // ---------------------------------------------------------------------------

  /**
   * Store a feed in the database.
   */
  async putFeed(feed: FeedMetadata): Promise<void> {
    const db = await this.ensureInit();

    await withTransaction(db, STORES.FEEDS, 'readwrite', async (tx) => {
      const store = tx.objectStore(STORES.FEEDS);
      await promisifyRequest(store.put(feed));
    });

    this.emit('feed:created', { feedId: feed.id, payload: feed });
  }

  /**
   * Get a feed by ID.
   */
  async getFeed(id: FeedId): Promise<FeedMetadata | null> {
    const db = await this.ensureInit();

    return withTransaction(db, STORES.FEEDS, 'readonly', async (tx) => {
      const store = tx.objectStore(STORES.FEEDS);
      const result = await promisifyRequest(store.get(id));
      return result ?? null;
    });
  }

  /**
   * Delete a feed by ID.
   */
  async deleteFeed(id: FeedId): Promise<boolean> {
    const db = await this.ensureInit();

    const feed = await this.getFeed(id);
    if (!feed) return false;

    await withTransaction(db, STORES.FEEDS, 'readwrite', async (tx) => {
      const store = tx.objectStore(STORES.FEEDS);
      await promisifyRequest(store.delete(id));
    });

    this.emit('feed:deleted', { feedId: id, payload: { id } });
    return true;
  }

  /**
   * Update a feed (partial update).
   */
  async updateFeed(
    id: FeedId,
    updates: Partial<Omit<FeedMetadata, 'id' | 'createdAt' | 'contributor'>>
  ): Promise<FeedMetadata | null> {
    const db = await this.ensureInit();

    return withTransaction(db, STORES.FEEDS, 'readwrite', async (tx) => {
      const store = tx.objectStore(STORES.FEEDS);
      const existing = await promisifyRequest(store.get(id));

      if (!existing) return null;

      const updated: FeedMetadata = {
        ...existing,
        ...updates,
        id: existing.id,
        createdAt: existing.createdAt,
        contributor: existing.contributor,
        updatedAt: timestamp(Date.now()),
      };

      await promisifyRequest(store.put(updated));
      this.emit('feed:updated', { feedId: id, payload: updated });
      return updated;
    });
  }

  /**
   * Get all feeds (optionally filtered).
   */
  async getAllFeeds(options?: {
    filter?: (feed: FeedMetadata) => boolean;
    limit?: number;
  }): Promise<FeedMetadata[]> {
    const db = await this.ensureInit();

    return withTransaction(db, STORES.FEEDS, 'readonly', async (tx) => {
      const store = tx.objectStore(STORES.FEEDS);
      return getAllFromCursor<FeedMetadata>(store, options?.filter, options?.limit);
    });
  }

  /**
   * Get feeds by contributor address.
   */
  async getFeedsByContributor(address: Address): Promise<FeedMetadata[]> {
    const db = await this.ensureInit();

    return withTransaction(db, STORES.FEEDS, 'readonly', async (tx) => {
      const store = tx.objectStore(STORES.FEEDS);
      const index = store.index('contributor');
      const request = index.getAll(address);
      return promisifyRequest(request);
    });
  }

  /**
   * Get feeds by category.
   */
  async getFeedsByCategory(category: string): Promise<FeedMetadata[]> {
    const db = await this.ensureInit();

    return withTransaction(db, STORES.FEEDS, 'readonly', async (tx) => {
      const store = tx.objectStore(STORES.FEEDS);
      const index = store.index('category');
      const request = index.getAll(category);
      return promisifyRequest(request);
    });
  }

  /**
   * Get multiple feeds by IDs in a single transaction (batch query).
   * More efficient than calling getFeed() multiple times.
   */
  async getFeedsBatch(ids: FeedId[]): Promise<Map<FeedId, FeedMetadata>> {
    if (ids.length === 0) {
      return new Map();
    }

    const db = await this.ensureInit();

    return withTransaction(db, STORES.FEEDS, 'readonly', async (tx) => {
      const store = tx.objectStore(STORES.FEEDS);
      const results = new Map<FeedId, FeedMetadata>();

      // Fetch all in parallel within the same transaction
      const promises = ids.map(async (id) => {
        const feed = await promisifyRequest(store.get(id));
        if (feed) {
          results.set(id, feed);
        }
      });

      await Promise.all(promises);
      return results;
    });
  }

  /**
   * Count total feeds.
   */
  async countFeeds(): Promise<number> {
    const db = await this.ensureInit();

    return withTransaction(db, STORES.FEEDS, 'readonly', async (tx) => {
      const store = tx.objectStore(STORES.FEEDS);
      return promisifyRequest(store.count());
    });
  }

  // ---------------------------------------------------------------------------
  // Attestation Operations
  // ---------------------------------------------------------------------------

  /**
   * Store an attestation.
   */
  async putAttestation(attestation: Attestation): Promise<void> {
    const db = await this.ensureInit();

    await withTransaction(db, STORES.ATTESTATIONS, 'readwrite', async (tx) => {
      const store = tx.objectStore(STORES.ATTESTATIONS);
      await promisifyRequest(store.put(attestation));
    });

    this.emit('attestation:created', {
      feedId: attestation.subject.id as FeedId,
      payload: attestation,
    });
  }

  /**
   * Get attestation by ID.
   */
  async getAttestation(id: string): Promise<Attestation | null> {
    const db = await this.ensureInit();

    return withTransaction(db, STORES.ATTESTATIONS, 'readonly', async (tx) => {
      const store = tx.objectStore(STORES.ATTESTATIONS);
      const result = await promisifyRequest(store.get(id));
      return result ?? null;
    });
  }

  /**
   * Get all attestations for a feed.
   */
  async getAttestationsForFeed(feedId: FeedId): Promise<Attestation[]> {
    const db = await this.ensureInit();

    return withTransaction(db, STORES.ATTESTATIONS, 'readonly', async (tx) => {
      const store = tx.objectStore(STORES.ATTESTATIONS);
      const index = store.index('feedId');
      const request = index.getAll(feedId);
      return promisifyRequest(request);
    });
  }

  /**
   * Get attestations by attester address.
   */
  async getAttestationsByAttester(address: Address): Promise<Attestation[]> {
    const db = await this.ensureInit();

    return withTransaction(db, STORES.ATTESTATIONS, 'readonly', async (tx) => {
      const store = tx.objectStore(STORES.ATTESTATIONS);
      const index = store.index('attester');
      const request = index.getAll(address);
      return promisifyRequest(request);
    });
  }

  /**
   * Get attestations for multiple feeds in a single transaction (batch query).
   * More efficient than calling getAttestationsForFeed() multiple times.
   */
  async getAttestationsForFeedsBatch(feedIds: FeedId[]): Promise<Map<FeedId, Attestation[]>> {
    if (feedIds.length === 0) {
      return new Map();
    }

    const db = await this.ensureInit();

    return withTransaction(db, STORES.ATTESTATIONS, 'readonly', async (tx) => {
      const store = tx.objectStore(STORES.ATTESTATIONS);
      const index = store.index('feedId');
      const results = new Map<FeedId, Attestation[]>();

      // Initialize empty arrays for all requested feedIds
      for (const feedId of feedIds) {
        results.set(feedId, []);
      }

      // Fetch all in parallel within the same transaction
      const promises = feedIds.map(async (feedId) => {
        const attestations = await promisifyRequest(index.getAll(feedId));
        results.set(feedId, attestations);
      });

      await Promise.all(promises);
      return results;
    });
  }

  /**
   * Revoke an attestation.
   */
  async revokeAttestation(id: string, reason: string): Promise<boolean> {
    const db = await this.ensureInit();

    return withTransaction(db, STORES.ATTESTATIONS, 'readwrite', async (tx) => {
      const store = tx.objectStore(STORES.ATTESTATIONS);
      const existing = await promisifyRequest(store.get(id));

      if (!existing) return false;

      const updated: Attestation = {
        ...existing,
        valid: false,
        revocationReason: reason,
      };

      await promisifyRequest(store.put(updated));
      this.emit('attestation:revoked', {
        feedId: updated.subject.id as FeedId,
        payload: updated,
      });
      return true;
    });
  }

  // ---------------------------------------------------------------------------
  // Meta Operations
  // ---------------------------------------------------------------------------

  /**
   * Set a meta key-value pair.
   */
  async setMeta(key: string, value: unknown): Promise<void> {
    const db = await this.ensureInit();

    await withTransaction(db, STORES.META, 'readwrite', async (tx) => {
      const store = tx.objectStore(STORES.META);
      const meta: StorageMeta = {
        key,
        value,
        updatedAt: Date.now(),
      };
      await promisifyRequest(store.put(meta));
    });
  }

  /**
   * Get a meta value by key.
   */
  async getMeta<T>(key: string): Promise<T | null> {
    const db = await this.ensureInit();

    return withTransaction(db, STORES.META, 'readonly', async (tx) => {
      const store = tx.objectStore(STORES.META);
      const result = await promisifyRequest(store.get(key));
      return result ? (result.value as T) : null;
    });
  }

  // ---------------------------------------------------------------------------
  // Bulk Operations
  // ---------------------------------------------------------------------------

  /**
   * Clear all data (use with caution).
   */
  async clearAll(): Promise<void> {
    const db = await this.ensureInit();

    await withTransaction(
      db,
      [STORES.FEEDS, STORES.ATTESTATIONS, STORES.META],
      'readwrite',
      async (tx) => {
        await promisifyRequest(tx.objectStore(STORES.FEEDS).clear());
        await promisifyRequest(tx.objectStore(STORES.ATTESTATIONS).clear());
        await promisifyRequest(tx.objectStore(STORES.META).clear());
      }
    );
  }

  /**
   * Export all data for backup/migration.
   */
  async exportAll(): Promise<{
    feeds: FeedMetadata[];
    attestations: Attestation[];
    meta: StorageMeta[];
  }> {
    const db = await this.ensureInit();

    return withTransaction(
      db,
      [STORES.FEEDS, STORES.ATTESTATIONS, STORES.META],
      'readonly',
      async (tx) => {
        const feeds = await promisifyRequest(tx.objectStore(STORES.FEEDS).getAll());
        const attestations = await promisifyRequest(tx.objectStore(STORES.ATTESTATIONS).getAll());
        const meta = await promisifyRequest(tx.objectStore(STORES.META).getAll());
        return { feeds, attestations, meta };
      }
    );
  }

  /**
   * Import data from backup.
   */
  async importAll(data: {
    feeds?: FeedMetadata[];
    attestations?: Attestation[];
  }): Promise<{ feedsImported: number; attestationsImported: number }> {
    const db = await this.ensureInit();

    return withTransaction(
      db,
      [STORES.FEEDS, STORES.ATTESTATIONS],
      'readwrite',
      async (tx) => {
        let feedsImported = 0;
        let attestationsImported = 0;

        if (data.feeds) {
          const feedsStore = tx.objectStore(STORES.FEEDS);
          for (const feed of data.feeds) {
            await promisifyRequest(feedsStore.put(feed));
            feedsImported++;
          }
        }

        if (data.attestations) {
          const attestationsStore = tx.objectStore(STORES.ATTESTATIONS);
          for (const attestation of data.attestations) {
            await promisifyRequest(attestationsStore.put(attestation));
            attestationsImported++;
          }
        }

        return { feedsImported, attestationsImported };
      }
    );
  }

  // ---------------------------------------------------------------------------
  // Content-Addressed Storage (Phase 7)
  // ---------------------------------------------------------------------------

  /**
   * Store data by its SHA-256 hash.
   * No-op if hash already exists (content-addressed storage is immutable).
   *
   * @param hash - SHA-256 hash of the content
   * @param data - Raw data bytes
   * @param feedId - Optional feed ID for association
   * @returns Success or error result
   */
  async storeByHash(hash: Hash, data: Uint8Array, feedId?: FeedId): Promise<Result<void, StorageError>> {
    try {
      const db = await this.ensureInit();

      // Check if hash already exists (immutable - no need to store again)
      const exists = await this.hasHash(hash);
      if (exists) {
        return ok(undefined);
      }

      // Verify hash matches data
      const computedHash = await this.computeHash(data);
      if (computedHash !== hash) {
        return err({
          code: 'HASH_MISMATCH',
          message: `Hash mismatch: expected ${hash}, got ${computedHash}`,
        });
      }

      const now = timestamp(Date.now());
      const record: ContentRecord = {
        hash,
        data,
        sizeBytes: data.byteLength,
        cachedAt: now,
        lastAccessedAt: now,
        accessCount: 0,
        feedId,
      };

      await withTransaction(db, STORES.CONTENT, 'readwrite', async (tx) => {
        const store = tx.objectStore(STORES.CONTENT);
        await promisifyRequest(store.put(record));
      });

      return ok(undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      // Check for quota exceeded error
      if (message.includes('quota') || message.includes('QuotaExceededError')) {
        return err({
          code: 'QUOTA_EXCEEDED',
          message: 'Storage quota exceeded',
          details: error,
        });
      }

      return err({
        code: 'DB_ERROR',
        message: `Failed to store content: ${message}`,
        details: error,
      });
    }
  }

  /**
   * Get data by hash.
   * Updates last accessed timestamp and access count.
   *
   * @param hash - SHA-256 hash of the content
   * @returns Data or null if not found
   */
  async getByHash(hash: Hash): Promise<Result<Uint8Array | null, StorageError>> {
    try {
      const db = await this.ensureInit();

      return await withTransaction(db, STORES.CONTENT, 'readwrite', async (tx) => {
        const store = tx.objectStore(STORES.CONTENT);
        const record = await promisifyRequest(store.get(hash)) as ContentRecord | undefined;

        if (!record) {
          return ok(null);
        }

        // Update access metadata (LRU tracking)
        const updated: ContentRecord = {
          ...record,
          lastAccessedAt: timestamp(Date.now()),
          accessCount: record.accessCount + 1,
        };

        await promisifyRequest(store.put(updated));
        return ok(record.data);
      });
    } catch (error) {
      return err({
        code: 'DB_ERROR',
        message: error instanceof Error ? error.message : String(error),
        details: error,
      });
    }
  }

  /**
   * Check if hash exists in storage.
   *
   * @param hash - SHA-256 hash to check
   * @returns True if exists, false otherwise
   */
  async hasHash(hash: Hash): Promise<boolean> {
    try {
      const db = await this.ensureInit();

      return await withTransaction(db, STORES.CONTENT, 'readonly', async (tx) => {
        const store = tx.objectStore(STORES.CONTENT);
        const count = await promisifyRequest(store.count(hash));
        return count > 0;
      });
    } catch (error) {
      console.error('Failed to check hash existence:', error);
      return false;
    }
  }

  /**
   * List all stored hashes.
   * Useful for DHT announcements and sync operations.
   *
   * @returns Array of all hashes in storage
   */
  async listHashes(): Promise<Hash[]> {
    try {
      const db = await this.ensureInit();

      return await withTransaction(db, STORES.CONTENT, 'readonly', async (tx) => {
        const store = tx.objectStore(STORES.CONTENT);
        const records = await promisifyRequest(store.getAllKeys()) as Hash[];
        return records;
      });
    } catch (error) {
      console.error('Failed to list hashes:', error);
      return [];
    }
  }

  /**
   * Get storage statistics.
   *
   * @returns Storage stats including total items, bytes, and oldest item
   */
  async getStorageStats(): Promise<StorageStats> {
    try {
      const db = await this.ensureInit();

      return await withTransaction(db, STORES.CONTENT, 'readonly', async (tx) => {
        const store = tx.objectStore(STORES.CONTENT);
        const records = await promisifyRequest(store.getAll()) as ContentRecord[];

        let totalBytes = 0;
        let oldestItem: Timestamp | undefined;
        let mostAccessed: { hash: Hash; count: number } | undefined;

        for (const record of records) {
          totalBytes += record.sizeBytes;

          if (!oldestItem || record.cachedAt < oldestItem) {
            oldestItem = record.cachedAt;
          }

          if (!mostAccessed || record.accessCount > mostAccessed.count) {
            mostAccessed = { hash: record.hash, count: record.accessCount };
          }
        }

        return {
          totalItems: records.length,
          totalBytes,
          oldestItem,
          mostAccessed,
        };
      });
    } catch (error) {
      console.error('Failed to get storage stats:', error);
      return {
        totalItems: 0,
        totalBytes: 0,
      };
    }
  }

  /**
   * Cleanup old/unused items using LRU strategy.
   *
   * @param options - Cleanup options (maxBytes or maxAge)
   * @returns Number of items removed
   */
  async cleanup(options: { maxBytes?: number; maxAge?: number } = {}): Promise<number> {
    try {
      const db = await this.ensureInit();

      return await withTransaction(db, STORES.CONTENT, 'readwrite', async (tx) => {
        const store = tx.objectStore(STORES.CONTENT);
        const records = await promisifyRequest(store.getAll()) as ContentRecord[];

        const itemsToDelete: Hash[] = [];
        const now = Date.now();

        // Sort by last accessed (LRU - least recently used first)
        records.sort((a, b) => a.lastAccessedAt - b.lastAccessedAt);

        let currentBytes = records.reduce((sum, r) => sum + r.sizeBytes, 0);

        for (const record of records) {
          let shouldDelete = false;

          // Delete if exceeds max age
          if (options.maxAge && now - record.lastAccessedAt > options.maxAge) {
            shouldDelete = true;
          }

          // Delete if exceeds max bytes (remove oldest until under limit)
          if (options.maxBytes && currentBytes > options.maxBytes) {
            shouldDelete = true;
            currentBytes -= record.sizeBytes;
          }

          if (shouldDelete) {
            itemsToDelete.push(record.hash);
          }
        }

        // Delete items
        for (const hash of itemsToDelete) {
          await promisifyRequest(store.delete(hash));
        }

        return itemsToDelete.length;
      });
    } catch (error) {
      console.error('Failed to cleanup storage:', error);
      return 0;
    }
  }

  /**
   * Compute SHA-256 hash of data.
   * Uses Web Crypto API for fast, secure hashing.
   *
   * @param data - Data to hash
   * @returns Hex-encoded SHA-256 hash
   */
  private async computeHash(data: Uint8Array): Promise<Hash> {
    // Create a proper ArrayBuffer for Web Crypto API
    const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return hashHex as Hash;
  }

  // ---------------------------------------------------------------------------
  // Event System
  // ---------------------------------------------------------------------------

  /**
   * Subscribe to catalog events.
   */
  on(type: CatalogEventType | '*', callback: EventCallback): Unsubscribe {
    if (!this.eventListeners.has(type)) {
      this.eventListeners.set(type, new Set());
    }
    this.eventListeners.get(type)!.add(callback);

    return () => {
      this.eventListeners.get(type)?.delete(callback);
    };
  }

  /**
   * Emit a catalog event.
   */
  private emit(type: CatalogEventType, data: Omit<CatalogEvent, 'type' | 'timestamp'>): void {
    const event: CatalogEvent = {
      type,
      timestamp: timestamp(Date.now()),
      ...data,
    };

    // Notify type-specific listeners
    this.eventListeners.get(type)?.forEach((cb) => cb(event));

    // Notify wildcard listeners
    this.eventListeners.get('*')?.forEach((cb) => cb(event));
  }
}

// =============================================================================
// Singleton Export
// =============================================================================

/** Shared storage instance. */
export const catalogStorage = new CatalogStorage();

// =============================================================================
// Content-Addressed Storage Convenience Exports (Phase 7)
// =============================================================================

/**
 * Store data by its SHA-256 hash (convenience wrapper).
 * No-op if hash already exists (content-addressed storage is immutable).
 *
 * @param hash - SHA-256 hash of the content
 * @param data - Raw data bytes
 * @param feedId - Optional feed ID for association
 * @returns Success or error result
 */
export async function storeByHash(hash: Hash, data: Uint8Array, feedId?: FeedId): Promise<Result<void, StorageError>> {
  return catalogStorage.storeByHash(hash, data, feedId);
}

/**
 * Get data by hash (convenience wrapper).
 * Updates last accessed timestamp and access count.
 *
 * @param hash - SHA-256 hash of the content
 * @returns Data or null if not found
 */
export async function getByHash(hash: Hash): Promise<Result<Uint8Array | null, StorageError>> {
  return catalogStorage.getByHash(hash);
}

/**
 * Check if hash exists in storage (convenience wrapper).
 *
 * @param hash - SHA-256 hash to check
 * @returns True if exists, false otherwise
 */
export async function hasHash(hash: Hash): Promise<boolean> {
  return catalogStorage.hasHash(hash);
}

/**
 * List all stored hashes (convenience wrapper).
 * Useful for DHT announcements and sync operations.
 *
 * @returns Array of all hashes in storage
 */
export async function listHashes(): Promise<Hash[]> {
  return catalogStorage.listHashes();
}

/**
 * Get storage statistics (convenience wrapper).
 *
 * @returns Storage stats including total items, bytes, and oldest item
 */
export async function getStorageStats(): Promise<StorageStats> {
  return catalogStorage.getStorageStats();
}

/**
 * Cleanup old/unused items using LRU strategy (convenience wrapper).
 *
 * @param options - Cleanup options (maxBytes or maxAge)
 * @returns Number of items removed
 */
export async function cleanup(options: { maxBytes?: number; maxAge?: number } = {}): Promise<number> {
  return catalogStorage.cleanup(options);
}
