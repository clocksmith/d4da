/**
 * Persistent Receipt Storage
 *
 * IndexedDB-backed receipt storage that survives page reloads.
 * Provides a simple API for storing and retrieving transfer receipts.
 */

import type { TransferReceipt, Hash, FeedId, Address, TxHash } from '../catalog/types';

const DB_NAME = 'd4da-receipts';
const DB_VERSION = 1;
const STORE_NAME = 'receipts';

/**
 * Open the IndexedDB database for receipts.
 */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;

      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('dataHash', 'dataHash', { unique: false });
        store.createIndex('feedId', 'feedId', { unique: false });
        store.createIndex('from', 'from', { unique: false });
        store.createIndex('to', 'to', { unique: false });
        store.createIndex('timestamp', 'timestamp', { unique: false });
        store.createIndex('settled', 'settled', { unique: false });
      }
    };
  });
}

/**
 * Persistent receipt storage using IndexedDB.
 */
export class PersistentReceiptStorage {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private async getDb(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDatabase();
    }
    return this.dbPromise;
  }

  async store(receipt: TransferReceipt): Promise<void> {
    const db = await this.getDb();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const request = store.put(receipt);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  }

  async get(id: string): Promise<TransferReceipt | null> {
    const db = await this.getDb();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.get(id);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result ?? null);
    });
  }

  async getByHash(dataHash: Hash): Promise<TransferReceipt[]> {
    const db = await this.getDb();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('dataHash');
      const request = index.getAll(dataHash);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result ?? []);
    });
  }

  async getUnsettled(): Promise<TransferReceipt[]> {
    const all = await this.getAll();
    return all.filter((r) => !r.settled);
  }

  async markSettled(id: string, txHash: TxHash): Promise<void> {
    const receipt = await this.get(id);

    if (!receipt) {
      throw new Error(`Receipt not found: ${id}`);
    }

    receipt.settled = true;
    receipt.settlementTx = txHash;

    await this.store(receipt);
  }

  async getAll(): Promise<TransferReceipt[]> {
    const db = await this.getDb();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const request = store.getAll();

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result ?? []);
    });
  }

  async getByAddress(address: Address): Promise<TransferReceipt[]> {
    const db = await this.getDb();
    const all = await this.getAll();

    // Filter by from or to address
    return all.filter((r) => r.from === address || r.to === address);
  }

  async getByFeedId(feedId: FeedId): Promise<TransferReceipt[]> {
    const db = await this.getDb();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('feedId');
      const request = index.getAll(feedId);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result ?? []);
    });
  }

  async getStats(): Promise<{
    total: number;
    settled: number;
    unsettled: number;
    totalSizeBytes: number;
  }> {
    const all = await this.getAll();

    const total = all.length;
    const settled = all.filter((r) => r.settled).length;
    const unsettled = total - settled;
    const totalSizeBytes = all.reduce((sum, r) => sum + r.sizeBytes, 0);

    return { total, settled, unsettled, totalSizeBytes };
  }

  async delete(id: string): Promise<void> {
    const db = await this.getDb();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const request = store.delete(id);

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  }

  async clear(): Promise<void> {
    const db = await this.getDb();

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const request = store.clear();

      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve();
    });
  }

  /**
   * Delete all settled receipts.
   * Returns the number of receipts deleted.
   */
  async clearSettled(): Promise<number> {
    const all = await this.getAll();
    const settled = all.filter((r) => r.settled);

    for (const receipt of settled) {
      await this.delete(receipt.id);
    }

    return settled.length;
  }

  /**
   * Delete receipts older than a given timestamp.
   * Returns the number of receipts deleted.
   */
  async deleteOlderThan(timestampMs: number): Promise<number> {
    const all = await this.getAll();
    const old = all.filter((r) => r.timestamp < timestampMs);

    for (const receipt of old) {
      await this.delete(receipt.id);
    }

    return old.length;
  }

  /**
   * Get receipts older than a given timestamp.
   */
  async getOlderThan(timestampMs: number): Promise<TransferReceipt[]> {
    const all = await this.getAll();
    return all.filter((r) => r.timestamp < timestampMs);
  }
}

// Singleton instance
let instance: PersistentReceiptStorage | null = null;

/**
 * Get the persistent receipt storage instance.
 */
export function getPersistentReceiptStorage(): PersistentReceiptStorage {
  if (!instance) {
    instance = new PersistentReceiptStorage();
  }
  return instance;
}
