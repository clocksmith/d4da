/**
 * Transfer Receipt Unit Tests
 *
 * Tests for the receipt creation, storage, and verification.
 * These are unit tests that don't require wallet signing or network.
 */

import { describe, it, expect } from 'vitest';
import type { Hash, FeedId, Address, TxHash, Signature, TransferReceipt } from '../../catalog/types';
import { address, hash, feedId } from '../../catalog/types';
import {
  createTransferReceipt,
  InMemoryReceiptStorage,
  createReceiptStorage,
  type CreateReceiptParams,
} from '../receipts';
import { isOk, isErr } from '../../lib/result';

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestAddress(_suffix: string = ''): Address {
  const hex = Array.from({ length: 40 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return address(`0x${hex}`);
}

function createTestHash(): Hash {
  const hex = Array.from({ length: 64 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('');
  return hash(hex);
}

function createTestFeedId(): FeedId {
  return feedId(crypto.randomUUID());
}

function createTestReceiptParams(): CreateReceiptParams {
  return {
    dataHash: createTestHash(),
    feedId: createTestFeedId(),
    from: createTestAddress('from'),
    to: createTestAddress('to'),
    sizeBytes: 1024,
  };
}

// =============================================================================
// Receipt Creation Tests
// =============================================================================

describe('Receipt Creation Tests', () => {
  it('createTransferReceipt() creates receipt with all fields', () => {
    const params = createTestReceiptParams();
    const receipt = createTransferReceipt(params);

    expect(receipt.id).toBeDefined();
    expect(receipt.dataHash).toBe(params.dataHash);
    expect(receipt.feedId).toBe(params.feedId);
    expect(receipt.from).toBe(params.from);
    expect(receipt.to).toBe(params.to);
    expect(receipt.sizeBytes).toBe(params.sizeBytes);
    expect(receipt.timestamp > 0).toBe(true);
    expect(receipt.signature).toBe('' as Signature);
    expect(receipt.settled).toBe(false);
    expect(receipt.settlementTx).toBe(undefined);
  });

  it('createTransferReceipt() generates unique IDs', () => {
    const params = createTestReceiptParams();

    const receipt1 = createTransferReceipt(params);
    const receipt2 = createTransferReceipt(params);

    expect(receipt1.id !== receipt2.id).toBe(true);
  });

  it('createTransferReceipt() uses current timestamp', () => {
    const before = Date.now();
    const params = createTestReceiptParams();
    const receipt = createTransferReceipt(params);
    const after = Date.now();

    expect(
      (receipt.timestamp as number) >= before
    ).toBe(true);
    expect(
      (receipt.timestamp as number) <= after
    ).toBe(true);
  });

  it('createTransferReceipt() handles zero size', () => {
    const params = { ...createTestReceiptParams(), sizeBytes: 0 };
    const receipt = createTransferReceipt(params);

    expect(receipt.sizeBytes).toBe(0);
  });

  it('createTransferReceipt() handles large size', () => {
    const params = { ...createTestReceiptParams(), sizeBytes: 1_000_000_000 };
    const receipt = createTransferReceipt(params);

    expect(receipt.sizeBytes).toBe(1_000_000_000);
  });
});

// =============================================================================
// Storage Factory Tests
// =============================================================================

describe('Storage Factory Tests', () => {
  it('createReceiptStorage() creates InMemoryReceiptStorage', () => {
    const storage = createReceiptStorage();

    expect(
      storage instanceof InMemoryReceiptStorage
    ).toBe(true);
  });
});

// =============================================================================
// Storage Store/Get Tests
// =============================================================================

describe('Store/Get Tests', () => {
  it('store() and get() roundtrip', async () => {
    const storage = createReceiptStorage();
    const receipt = createTransferReceipt(createTestReceiptParams());

    const storeResult = await storage.store(receipt);
    expect(isOk(storeResult)).toBe(true);

    const getResult = await storage.get(receipt.id);
    expect(isOk(getResult)).toBe(true);
    if (isOk(getResult)) {
      expect(getResult.value).toBeDefined();
      expect(getResult.value!.id).toBe(receipt.id);
      expect(getResult.value!.dataHash).toBe(receipt.dataHash);
    }
  });

  it('get() returns null for non-existent ID', async () => {
    const storage = createReceiptStorage();

    const result = await storage.get('non-existent-id');
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBe(null);
    }
  });

  it('store() overwrites existing receipt', async () => {
    const storage = createReceiptStorage();
    const receipt1 = createTransferReceipt(createTestReceiptParams());
    const receipt2 = { ...receipt1, sizeBytes: 2048 };

    await storage.store(receipt1);
    await storage.store(receipt2);

    const result = await storage.get(receipt1.id);
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBeDefined();
      expect(result.value!.sizeBytes).toBe(2048);
    }
  });
});

// =============================================================================
// Query by Feed Tests
// =============================================================================

describe('Query by Feed Tests', () => {
  it('getByFeed() returns matching receipts', async () => {
    const storage = createReceiptStorage();
    const feedIdA = createTestFeedId();
    const feedIdB = createTestFeedId();

    // Create receipts for different feeds
    const receipt1 = createTransferReceipt({ ...createTestReceiptParams(), feedId: feedIdA });
    const receipt2 = createTransferReceipt({ ...createTestReceiptParams(), feedId: feedIdA });
    const receipt3 = createTransferReceipt({ ...createTestReceiptParams(), feedId: feedIdB });

    await storage.store(receipt1);
    await storage.store(receipt2);
    await storage.store(receipt3);

    const result = await storage.getByFeed(feedIdA);
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(2);
      expect(
        result.value.every((r) => r.feedId === feedIdA)
      ).toBe(true);
    }
  });

  it('getByFeed() returns empty for no matches', async () => {
    const storage = createReceiptStorage();
    const feedIdA = createTestFeedId();
    const feedIdB = createTestFeedId();

    const receipt = createTransferReceipt({ ...createTestReceiptParams(), feedId: feedIdA });
    await storage.store(receipt);

    const result = await storage.getByFeed(feedIdB);
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(0);
    }
  });
});

// =============================================================================
// Query by Address Tests
// =============================================================================

describe('Query by Address Tests', () => {
  it('getByFrom() returns receipts from address', async () => {
    const storage = createReceiptStorage();
    const addressA = createTestAddress('A');
    const addressB = createTestAddress('B');

    const params1 = { ...createTestReceiptParams(), from: addressA };
    const params2 = { ...createTestReceiptParams(), from: addressA };
    const params3 = { ...createTestReceiptParams(), from: addressB };

    await storage.store(createTransferReceipt(params1));
    await storage.store(createTransferReceipt(params2));
    await storage.store(createTransferReceipt(params3));

    const result = await storage.getByFrom(addressA);
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(2);
    }
  });

  it('getByFrom() is case-insensitive', async () => {
    const storage = createReceiptStorage();
    const addressLower = address('0xabcdefabcdefabcdefabcdefabcdefabcdef1234');

    const params = { ...createTestReceiptParams(), from: addressLower };
    await storage.store(createTransferReceipt(params));

    // Query with uppercase
    const addressUpper = '0xABCDEFABCDEFABCDEFABCDEFABCDEFABCDEF1234' as Address;
    const result = await storage.getByFrom(addressUpper);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(1);
    }
  });

  it('getByTo() returns receipts to address', async () => {
    const storage = createReceiptStorage();
    const addressA = createTestAddress('A');
    const addressB = createTestAddress('B');

    const params1 = { ...createTestReceiptParams(), to: addressA };
    const params2 = { ...createTestReceiptParams(), to: addressB };

    await storage.store(createTransferReceipt(params1));
    await storage.store(createTransferReceipt(params2));

    const result = await storage.getByTo(addressA);
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(1);
      expect(result.value[0].to.toLowerCase()).toBe(addressA.toLowerCase());
    }
  });

  it('getByTo() is case-insensitive', async () => {
    const storage = createReceiptStorage();
    const addressLower = address('0x1234567890abcdef1234567890abcdef12345678');

    const params = { ...createTestReceiptParams(), to: addressLower };
    await storage.store(createTransferReceipt(params));

    const addressUpper = '0x1234567890ABCDEF1234567890ABCDEF12345678' as Address;
    const result = await storage.getByTo(addressUpper);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(1);
    }
  });
});

// =============================================================================
// Settlement Tests
// =============================================================================

describe('Settlement Tests', () => {
  it('getUnsettled() returns unsettled receipts', async () => {
    const storage = createReceiptStorage();

    const receipt1 = createTransferReceipt(createTestReceiptParams());
    const receipt2 = createTransferReceipt(createTestReceiptParams());

    await storage.store(receipt1);
    await storage.store({ ...receipt2, settled: true });

    const result = await storage.getUnsettled();
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(1);
      expect(result.value[0].id).toBe(receipt1.id);
    }
  });

  it('markSettled() updates receipt', async () => {
    const storage = createReceiptStorage();
    const receipt = createTransferReceipt(createTestReceiptParams());
    await storage.store(receipt);

    const txHash = '0x' + 'a'.repeat(64) as TxHash;
    const result = await storage.markSettled(receipt.id, txHash);

    expect(isOk(result)).toBe(true);

    const getResult = await storage.get(receipt.id);
    expect(isOk(getResult)).toBe(true);
    if (isOk(getResult)) {
      expect(getResult.value).toBeDefined();
      expect(getResult.value!.settled).toBe(true);
      expect(getResult.value!.settlementTx).toBe(txHash);
    }
  });

  it('markSettled() fails for non-existent receipt', async () => {
    const storage = createReceiptStorage();

    const txHash = '0x' + 'b'.repeat(64) as TxHash;
    const result = await storage.markSettled('non-existent', txHash);

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(
        result.error.message.includes('not found')
      ).toBe(true);
    }
  });

  it('getUnsettled() excludes settled receipts', async () => {
    const storage = createReceiptStorage();

    const receipt = createTransferReceipt(createTestReceiptParams());
    await storage.store(receipt);

    // Initially unsettled
    let result = await storage.getUnsettled();
    expect(isOk(result) && result.value.length === 1).toBe(true);

    // Mark as settled
    const txHash = '0x' + 'c'.repeat(64) as TxHash;
    await storage.markSettled(receipt.id, txHash);

    // Now settled
    result = await storage.getUnsettled();
    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(0);
    }
  });
});

// =============================================================================
// Delete Tests
// =============================================================================

describe('Delete Tests', () => {
  it('delete() removes receipt', async () => {
    const storage = createReceiptStorage();
    const receipt = createTransferReceipt(createTestReceiptParams());

    await storage.store(receipt);

    const deleteResult = await storage.delete(receipt.id);
    expect(isOk(deleteResult)).toBe(true);

    const getResult = await storage.get(receipt.id);
    expect(isOk(getResult)).toBe(true);
    if (isOk(getResult)) {
      expect(getResult.value).toBe(null);
    }
  });

  it('delete() succeeds for non-existent receipt', async () => {
    const storage = createReceiptStorage();

    const result = await storage.delete('does-not-exist');
    expect(isOk(result)).toBe(true);
  });
});

// =============================================================================
// Helper Method Tests
// =============================================================================

describe('Helper Method Tests', () => {
  it('getAll() returns all receipts', () => {
    const storage = new InMemoryReceiptStorage();

    const receipt1 = createTransferReceipt(createTestReceiptParams());
    const receipt2 = createTransferReceipt(createTestReceiptParams());

    storage.store(receipt1);
    storage.store(receipt2);

    const all = storage.getAll();
    expect(all.length).toBe(2);
  });

  it('getStats() returns accurate statistics', async () => {
    const storage = new InMemoryReceiptStorage();

    const receipt1 = createTransferReceipt({ ...createTestReceiptParams(), sizeBytes: 100 });
    const receipt2 = createTransferReceipt({ ...createTestReceiptParams(), sizeBytes: 200 });
    const receipt3 = createTransferReceipt({ ...createTestReceiptParams(), sizeBytes: 300 });

    await storage.store(receipt1);
    await storage.store(receipt2);
    await storage.store({ ...receipt3, settled: true });

    const stats = storage.getStats();
    expect(stats.total).toBe(3);
    expect(stats.unsettled).toBe(2);
    expect(stats.settled).toBe(1);
    expect(stats.totalSizeBytes).toBe(600);
  });

  it('clear() removes all receipts', async () => {
    const storage = new InMemoryReceiptStorage();

    await storage.store(createTransferReceipt(createTestReceiptParams()));
    await storage.store(createTransferReceipt(createTestReceiptParams()));

    expect(storage.getAll().length).toBe(2);

    storage.clear();

    expect(storage.getAll().length).toBe(0);
  });
});

// =============================================================================
// Edge Cases Tests
// =============================================================================

describe('Edge Case Tests', () => {
  it('storage handles many receipts', async () => {
    const storage = createReceiptStorage();
    const count = 100;

    // Store many receipts
    for (let i = 0; i < count; i++) {
      const receipt = createTransferReceipt(createTestReceiptParams());
      await storage.store(receipt);
    }

    const stats = (storage as InMemoryReceiptStorage).getStats();
    expect(stats.total).toBe(count);
  });

  it('storage handles receipts with same dataHash', async () => {
    const storage = createReceiptStorage();
    const dataHash = createTestHash();

    const receipt1 = createTransferReceipt({ ...createTestReceiptParams(), dataHash });
    const receipt2 = createTransferReceipt({ ...createTestReceiptParams(), dataHash });

    await storage.store(receipt1);
    await storage.store(receipt2);

    const stats = (storage as InMemoryReceiptStorage).getStats();
    expect(stats.total).toBe(2);
  });

  it('receipt timestamp is number', () => {
    const receipt = createTransferReceipt(createTestReceiptParams());

    expect(typeof receipt.timestamp === 'number').toBe(true);
    expect(!isNaN(receipt.timestamp as number)).toBe(true);
    expect(isFinite(receipt.timestamp as number)).toBe(true);
  });

  it('receipt ID is valid UUID format', () => {
    const receipt = createTransferReceipt(createTestReceiptParams());

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    expect(uuidRegex.test(receipt.id)).toBe(true);
  });
});
