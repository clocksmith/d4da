/**
 * Transfer Receipt Unit Tests
 *
 * Tests for the receipt creation, storage, and verification.
 * These are unit tests that don't require wallet signing or network.
 */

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
// Test Utilities
// =============================================================================

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
  duration: number;
}

const results: TestResult[] = [];

async function test(name: string, fn: () => Promise<void> | void): Promise<void> {
  const start = performance.now();
  try {
    await fn();
    results.push({
      name,
      passed: true,
      duration: performance.now() - start,
    });
    console.log(`✓ ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`☒ ${name}: ${message}`);
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}, got ${actual}`);
  }
}

function assertExists<T>(value: T | null | undefined, message?: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message ?? 'Expected value to exist');
  }
}

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestAddress(suffix: string = ''): Address {
  const hex = (suffix + Math.random().toString(16).slice(2))
    .padEnd(40, '0')
    .slice(0, 40);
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

async function runCreationTests(): Promise<void> {
  await test('createTransferReceipt() creates receipt with all fields', () => {
    const params = createTestReceiptParams();
    const receipt = createTransferReceipt(params);

    assertExists(receipt.id, 'Should have ID');
    assertEqual(receipt.dataHash, params.dataHash);
    assertEqual(receipt.feedId, params.feedId);
    assertEqual(receipt.from, params.from);
    assertEqual(receipt.to, params.to);
    assertEqual(receipt.sizeBytes, params.sizeBytes);
    assert(receipt.timestamp > 0, 'Should have timestamp');
    assertEqual(receipt.signature, '' as Signature);
    assertEqual(receipt.settled, false);
    assertEqual(receipt.settlementTx, undefined);
  });

  await test('createTransferReceipt() generates unique IDs', () => {
    const params = createTestReceiptParams();

    const receipt1 = createTransferReceipt(params);
    const receipt2 = createTransferReceipt(params);

    assert(receipt1.id !== receipt2.id, 'IDs should be unique');
  });

  await test('createTransferReceipt() uses current timestamp', () => {
    const before = Date.now();
    const params = createTestReceiptParams();
    const receipt = createTransferReceipt(params);
    const after = Date.now();

    assert(
      (receipt.timestamp as number) >= before,
      'Timestamp should be >= start'
    );
    assert(
      (receipt.timestamp as number) <= after,
      'Timestamp should be <= end'
    );
  });

  await test('createTransferReceipt() handles zero size', () => {
    const params = { ...createTestReceiptParams(), sizeBytes: 0 };
    const receipt = createTransferReceipt(params);

    assertEqual(receipt.sizeBytes, 0);
  });

  await test('createTransferReceipt() handles large size', () => {
    const params = { ...createTestReceiptParams(), sizeBytes: 1_000_000_000 };
    const receipt = createTransferReceipt(params);

    assertEqual(receipt.sizeBytes, 1_000_000_000);
  });
}

// =============================================================================
// Storage Factory Tests
// =============================================================================

async function runStorageFactoryTests(): Promise<void> {
  await test('createReceiptStorage() creates InMemoryReceiptStorage', () => {
    const storage = createReceiptStorage();

    assert(
      storage instanceof InMemoryReceiptStorage,
      'Should be InMemoryReceiptStorage instance'
    );
  });
}

// =============================================================================
// Storage Store/Get Tests
// =============================================================================

async function runStoreGetTests(): Promise<void> {
  await test('store() and get() roundtrip', async () => {
    const storage = createReceiptStorage();
    const receipt = createTransferReceipt(createTestReceiptParams());

    const storeResult = await storage.store(receipt);
    assert(isOk(storeResult), 'Store should succeed');

    const getResult = await storage.get(receipt.id);
    assert(isOk(getResult), 'Get should succeed');
    if (isOk(getResult)) {
      assertExists(getResult.value);
      assertEqual(getResult.value.id, receipt.id);
      assertEqual(getResult.value.dataHash, receipt.dataHash);
    }
  });

  await test('get() returns null for non-existent ID', async () => {
    const storage = createReceiptStorage();

    const result = await storage.get('non-existent-id');
    assert(isOk(result), 'Get should succeed');
    if (isOk(result)) {
      assertEqual(result.value, null);
    }
  });

  await test('store() overwrites existing receipt', async () => {
    const storage = createReceiptStorage();
    const receipt1 = createTransferReceipt(createTestReceiptParams());
    const receipt2 = { ...receipt1, sizeBytes: 2048 };

    await storage.store(receipt1);
    await storage.store(receipt2);

    const result = await storage.get(receipt1.id);
    assert(isOk(result), 'Get should succeed');
    if (isOk(result)) {
      assertExists(result.value);
      assertEqual(result.value.sizeBytes, 2048);
    }
  });
}

// =============================================================================
// Query by Feed Tests
// =============================================================================

async function runQueryByFeedTests(): Promise<void> {
  await test('getByFeed() returns matching receipts', async () => {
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
    assert(isOk(result), 'getByFeed should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 2);
      assert(
        result.value.every((r) => r.feedId === feedIdA),
        'All should have feedIdA'
      );
    }
  });

  await test('getByFeed() returns empty for no matches', async () => {
    const storage = createReceiptStorage();
    const feedIdA = createTestFeedId();
    const feedIdB = createTestFeedId();

    const receipt = createTransferReceipt({ ...createTestReceiptParams(), feedId: feedIdA });
    await storage.store(receipt);

    const result = await storage.getByFeed(feedIdB);
    assert(isOk(result), 'getByFeed should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 0);
    }
  });
}

// =============================================================================
// Query by Address Tests
// =============================================================================

async function runQueryByAddressTests(): Promise<void> {
  await test('getByFrom() returns receipts from address', async () => {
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
    assert(isOk(result), 'getByFrom should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 2);
    }
  });

  await test('getByFrom() is case-insensitive', async () => {
    const storage = createReceiptStorage();
    const addressLower = address('0xabcdefabcdefabcdefabcdefabcdefabcdef1234');

    const params = { ...createTestReceiptParams(), from: addressLower };
    await storage.store(createTransferReceipt(params));

    // Query with uppercase
    const addressUpper = '0xABCDEFABCDEFABCDEFABCDEFABCDEFABCDEF1234' as Address;
    const result = await storage.getByFrom(addressUpper);

    assert(isOk(result), 'getByFrom should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 1);
    }
  });

  await test('getByTo() returns receipts to address', async () => {
    const storage = createReceiptStorage();
    const addressA = createTestAddress('A');
    const addressB = createTestAddress('B');

    const params1 = { ...createTestReceiptParams(), to: addressA };
    const params2 = { ...createTestReceiptParams(), to: addressB };

    await storage.store(createTransferReceipt(params1));
    await storage.store(createTransferReceipt(params2));

    const result = await storage.getByTo(addressA);
    assert(isOk(result), 'getByTo should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 1);
      assertEqual(result.value[0].to.toLowerCase(), addressA.toLowerCase());
    }
  });

  await test('getByTo() is case-insensitive', async () => {
    const storage = createReceiptStorage();
    const addressLower = address('0x1234567890abcdef1234567890abcdef12345678');

    const params = { ...createTestReceiptParams(), to: addressLower };
    await storage.store(createTransferReceipt(params));

    const addressUpper = '0x1234567890ABCDEF1234567890ABCDEF12345678' as Address;
    const result = await storage.getByTo(addressUpper);

    assert(isOk(result), 'getByTo should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 1);
    }
  });
}

// =============================================================================
// Settlement Tests
// =============================================================================

async function runSettlementTests(): Promise<void> {
  await test('getUnsettled() returns unsettled receipts', async () => {
    const storage = createReceiptStorage();

    const receipt1 = createTransferReceipt(createTestReceiptParams());
    const receipt2 = createTransferReceipt(createTestReceiptParams());

    await storage.store(receipt1);
    await storage.store({ ...receipt2, settled: true });

    const result = await storage.getUnsettled();
    assert(isOk(result), 'getUnsettled should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 1);
      assertEqual(result.value[0].id, receipt1.id);
    }
  });

  await test('markSettled() updates receipt', async () => {
    const storage = createReceiptStorage();
    const receipt = createTransferReceipt(createTestReceiptParams());
    await storage.store(receipt);

    const txHash = '0x' + 'a'.repeat(64) as TxHash;
    const result = await storage.markSettled(receipt.id, txHash);

    assert(isOk(result), 'markSettled should succeed');

    const getResult = await storage.get(receipt.id);
    assert(isOk(getResult), 'Get should succeed');
    if (isOk(getResult)) {
      assertExists(getResult.value);
      assertEqual(getResult.value.settled, true);
      assertEqual(getResult.value.settlementTx, txHash);
    }
  });

  await test('markSettled() fails for non-existent receipt', async () => {
    const storage = createReceiptStorage();

    const txHash = '0x' + 'b'.repeat(64) as TxHash;
    const result = await storage.markSettled('non-existent', txHash);

    assert(isErr(result), 'markSettled should fail');
    if (isErr(result)) {
      assert(
        result.error.message.includes('not found'),
        'Should indicate not found'
      );
    }
  });

  await test('getUnsettled() excludes settled receipts', async () => {
    const storage = createReceiptStorage();

    const receipt = createTransferReceipt(createTestReceiptParams());
    await storage.store(receipt);

    // Initially unsettled
    let result = await storage.getUnsettled();
    assert(isOk(result) && result.value.length === 1, 'Should have 1 unsettled');

    // Mark as settled
    const txHash = '0x' + 'c'.repeat(64) as TxHash;
    await storage.markSettled(receipt.id, txHash);

    // Now settled
    result = await storage.getUnsettled();
    assert(isOk(result), 'getUnsettled should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 0);
    }
  });
}

// =============================================================================
// Delete Tests
// =============================================================================

async function runDeleteTests(): Promise<void> {
  await test('delete() removes receipt', async () => {
    const storage = createReceiptStorage();
    const receipt = createTransferReceipt(createTestReceiptParams());

    await storage.store(receipt);

    const deleteResult = await storage.delete(receipt.id);
    assert(isOk(deleteResult), 'Delete should succeed');

    const getResult = await storage.get(receipt.id);
    assert(isOk(getResult), 'Get should succeed');
    if (isOk(getResult)) {
      assertEqual(getResult.value, null);
    }
  });

  await test('delete() succeeds for non-existent receipt', async () => {
    const storage = createReceiptStorage();

    const result = await storage.delete('does-not-exist');
    assert(isOk(result), 'Delete should succeed even for non-existent');
  });
}

// =============================================================================
// Helper Method Tests
// =============================================================================

async function runHelperMethodTests(): Promise<void> {
  await test('getAll() returns all receipts', () => {
    const storage = new InMemoryReceiptStorage();

    const receipt1 = createTransferReceipt(createTestReceiptParams());
    const receipt2 = createTransferReceipt(createTestReceiptParams());

    storage.store(receipt1);
    storage.store(receipt2);

    const all = storage.getAll();
    assertEqual(all.length, 2);
  });

  await test('getStats() returns accurate statistics', async () => {
    const storage = new InMemoryReceiptStorage();

    const receipt1 = createTransferReceipt({ ...createTestReceiptParams(), sizeBytes: 100 });
    const receipt2 = createTransferReceipt({ ...createTestReceiptParams(), sizeBytes: 200 });
    const receipt3 = createTransferReceipt({ ...createTestReceiptParams(), sizeBytes: 300 });

    await storage.store(receipt1);
    await storage.store(receipt2);
    await storage.store({ ...receipt3, settled: true });

    const stats = storage.getStats();
    assertEqual(stats.total, 3);
    assertEqual(stats.unsettled, 2);
    assertEqual(stats.settled, 1);
    assertEqual(stats.totalSizeBytes, 600);
  });

  await test('clear() removes all receipts', async () => {
    const storage = new InMemoryReceiptStorage();

    await storage.store(createTransferReceipt(createTestReceiptParams()));
    await storage.store(createTransferReceipt(createTestReceiptParams()));

    assertEqual(storage.getAll().length, 2);

    storage.clear();

    assertEqual(storage.getAll().length, 0);
  });
}

// =============================================================================
// Edge Cases Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('storage handles many receipts', async () => {
    const storage = createReceiptStorage();
    const count = 100;

    // Store many receipts
    for (let i = 0; i < count; i++) {
      const receipt = createTransferReceipt(createTestReceiptParams());
      await storage.store(receipt);
    }

    const stats = (storage as InMemoryReceiptStorage).getStats();
    assertEqual(stats.total, count);
  });

  await test('storage handles receipts with same dataHash', async () => {
    const storage = createReceiptStorage();
    const dataHash = createTestHash();

    const receipt1 = createTransferReceipt({ ...createTestReceiptParams(), dataHash });
    const receipt2 = createTransferReceipt({ ...createTestReceiptParams(), dataHash });

    await storage.store(receipt1);
    await storage.store(receipt2);

    const stats = (storage as InMemoryReceiptStorage).getStats();
    assertEqual(stats.total, 2);
  });

  await test('receipt timestamp is number', () => {
    const receipt = createTransferReceipt(createTestReceiptParams());

    assert(typeof receipt.timestamp === 'number', 'Timestamp should be number');
    assert(!isNaN(receipt.timestamp as number), 'Timestamp should not be NaN');
    assert(isFinite(receipt.timestamp as number), 'Timestamp should be finite');
  });

  await test('receipt ID is valid UUID format', () => {
    const receipt = createTransferReceipt(createTestReceiptParams());

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    assert(uuidRegex.test(receipt.id), 'ID should be valid UUID');
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllReceiptsTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  console.log('=== D4DA Receipt Unit Tests ===\n');

  console.log('--- Receipt Creation Tests ---');
  await runCreationTests();

  console.log('\n--- Storage Factory Tests ---');
  await runStorageFactoryTests();

  console.log('\n--- Store/Get Tests ---');
  await runStoreGetTests();

  console.log('\n--- Query by Feed Tests ---');
  await runQueryByFeedTests();

  console.log('\n--- Query by Address Tests ---');
  await runQueryByAddressTests();

  console.log('\n--- Settlement Tests ---');
  await runSettlementTests();

  console.log('\n--- Delete Tests ---');
  await runDeleteTests();

  console.log('\n--- Helper Method Tests ---');
  await runHelperMethodTests();

  console.log('\n--- Edge Case Tests ---');
  await runEdgeCaseTests();

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;

  console.log('\n=== Summary ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log('\nFailed tests:');
    results.filter((r) => !r.passed).forEach((r) => {
      console.log(`  - ${r.name}: ${r.error}`);
    });
  }

  return { passed, failed, results };
}

// Auto-run if loaded directly
if (typeof window !== 'undefined') {
  (window as any).runReceiptsTests = runAllReceiptsTests;
}
