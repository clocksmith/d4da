/**
 * Catalog Storage Layer
 *
 * IndexedDB-backed persistence for FeedMetadata and Attestations.
 * Provides a clean async API with automatic schema migrations.
 */

import type {
  FeedId,
  FeedMetadata,
  Attestation,
  Address,
  Timestamp,
  CatalogEvent,
  CatalogEventType,
} from './types';
import { timestamp, CURRENT_SCHEMA_VERSION } from './types';

// =============================================================================
// Constants
// =============================================================================

const DB_NAME = 'd4da-catalog';
const DB_VERSION = 1;

const STORES = {
  FEEDS: 'feeds',
  ATTESTATIONS: 'attestations',
  META: 'meta',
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

      // Future migrations would go here:
      // if (oldVersion < 2) { ... }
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
