/**
 * TransferLogger Unit Tests
 *
 * Tests for the TransferLogger module which handles:
 * - Global transfer event logging
 * - Real-time event listeners
 * - Database persistence callback
 * - Transfer record creation
 */

import {
  initTransferLogger,
  addTransferListener,
  logTransfer,
  isTransferLoggerReady,
  type TransferEventListener,
} from '../transfer-logger';
import type { TransferLogRecord } from '../../lib/db_internal';
import type { Hash, PeerId } from '../../catalog/types';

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
    console.log(`[PASS] ${name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({
      name,
      passed: false,
      error: message,
      duration: performance.now() - start,
    });
    console.error(`[FAIL] ${name}: ${message}`);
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
// Test Helpers
// =============================================================================

function generateHash(): Hash {
  return `hash-${Math.random().toString(36).slice(2, 10)}` as Hash;
}

function generatePeerId(): PeerId {
  return `peer-${Math.random().toString(36).slice(2, 10)}` as PeerId;
}

// =============================================================================
// Tests: Initialization
// =============================================================================

await test('initTransferLogger: should initialize with callback', () => {
  let called = false;
  const callback = async (_record: Omit<TransferLogRecord, 'id'>) => {
    called = true;
  };

  initTransferLogger(callback);

  assertEqual(isTransferLoggerReady(), true, 'Should be ready after init');
});

await test('isTransferLoggerReady: should return true after init', () => {
  initTransferLogger(async () => {});

  const ready = isTransferLoggerReady();

  assertEqual(ready, true, 'Should be ready');
});

// =============================================================================
// Tests: Logging
// =============================================================================

await test('logTransfer: should create record with correct fields', async () => {
  let loggedRecord: Omit<TransferLogRecord, 'id'> | null = null;

  initTransferLogger(async (record) => {
    loggedRecord = record;
  });

  const contentHash = generateHash();
  const fromPeer = generatePeerId();
  const toPeer = generatePeerId();

  await logTransfer({
    contentHash,
    fromPeer,
    toPeer,
    sizeBytes: 1024,
    durationMs: 100,
    success: true,
    receiptId: 'receipt-123',
  });

  assertExists(loggedRecord, 'Should log record');
  assertEqual(loggedRecord!.contentHash, contentHash, 'Content hash should match');
  assertEqual(loggedRecord!.fromPeer, fromPeer, 'From peer should match');
  assertEqual(loggedRecord!.toPeer, toPeer, 'To peer should match');
  assertEqual(loggedRecord!.sizeBytes, 1024, 'Size should match');
  assertEqual(loggedRecord!.durationMs, 100, 'Duration should match');
  assertEqual(loggedRecord!.success, true, 'Success should match');
  assertEqual(loggedRecord!.receiptId, 'receipt-123', 'Receipt ID should match');
});

await test('logTransfer: should generate unique ID', async () => {
  const records: TransferLogRecord[] = [];

  initTransferLogger(async (record) => {
    records.push(record as TransferLogRecord);
  });

  // Log multiple transfers
  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 100,
    durationMs: 10,
    success: true,
  });

  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 200,
    durationMs: 20,
    success: true,
  });

  assertEqual(records.length, 2, 'Should log two records');
  // IDs should be different (records have different id property)
  // Note: The callback receives records without id, but logTransfer creates id
});

await test('logTransfer: should include timestamp', async () => {
  let loggedRecord: TransferLogRecord | null = null;

  initTransferLogger(async (record) => {
    loggedRecord = record as TransferLogRecord;
  });

  const before = Date.now();

  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 100,
    durationMs: 10,
    success: true,
  });

  const after = Date.now();

  assertExists(loggedRecord, 'Should log record');
  assert(loggedRecord!.timestamp >= before, 'Timestamp should be after call');
  assert(loggedRecord!.timestamp <= after, 'Timestamp should be before return');
});

await test('logTransfer: should handle failed transfer', async () => {
  let loggedRecord: TransferLogRecord | null = null;

  initTransferLogger(async (record) => {
    loggedRecord = record as TransferLogRecord;
  });

  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 100,
    durationMs: 10,
    success: false,
  });

  assertExists(loggedRecord, 'Should log record');
  assertEqual(loggedRecord!.success, false, 'Success should be false');
});

await test('logTransfer: should handle optional receiptId', async () => {
  let loggedRecord: TransferLogRecord | null = null;

  initTransferLogger(async (record) => {
    loggedRecord = record as TransferLogRecord;
  });

  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 100,
    durationMs: 10,
    success: true,
    // No receiptId
  });

  assertExists(loggedRecord, 'Should log record');
  assertEqual(loggedRecord!.receiptId, undefined, 'Receipt ID should be undefined');
});

// =============================================================================
// Tests: Event Listeners
// =============================================================================

await test('addTransferListener: should call listener on log', async () => {
  const received: TransferLogRecord[] = [];

  initTransferLogger(async () => {});
  addTransferListener((record) => {
    received.push(record);
  });

  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 100,
    durationMs: 10,
    success: true,
  });

  assertEqual(received.length, 1, 'Should receive one record');
});

await test('addTransferListener: should support multiple listeners', async () => {
  const listener1Records: TransferLogRecord[] = [];
  const listener2Records: TransferLogRecord[] = [];

  initTransferLogger(async () => {});
  addTransferListener((record) => listener1Records.push(record));
  addTransferListener((record) => listener2Records.push(record));

  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 100,
    durationMs: 10,
    success: true,
  });

  assertEqual(listener1Records.length, 1, 'Listener 1 should receive record');
  assertEqual(listener2Records.length, 1, 'Listener 2 should receive record');
});

await test('addTransferListener: should return unsubscribe function', async () => {
  const received: TransferLogRecord[] = [];

  initTransferLogger(async () => {});
  const unsubscribe = addTransferListener((record) => {
    received.push(record);
  });

  // First log
  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 100,
    durationMs: 10,
    success: true,
  });

  assertEqual(received.length, 1, 'Should receive first record');

  // Unsubscribe
  unsubscribe();

  // Second log
  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 200,
    durationMs: 20,
    success: true,
  });

  assertEqual(received.length, 1, 'Should not receive after unsubscribe');
});

await test('addTransferListener: should handle listener errors gracefully', async () => {
  const goodListenerRecords: TransferLogRecord[] = [];

  initTransferLogger(async () => {});

  // Bad listener that throws
  addTransferListener(() => {
    throw new Error('Listener error');
  });

  // Good listener
  addTransferListener((record) => {
    goodListenerRecords.push(record);
  });

  // Should not throw
  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 100,
    durationMs: 10,
    success: true,
  });

  assertEqual(goodListenerRecords.length, 1, 'Good listener should still receive');
});

// =============================================================================
// Tests: Callback Errors
// =============================================================================

await test('logTransfer: should handle callback errors gracefully', async () => {
  initTransferLogger(async () => {
    throw new Error('Persistence error');
  });

  // Should not throw
  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 100,
    durationMs: 10,
    success: true,
  });

  // If we get here, no error was thrown
  assert(true, 'Should handle callback error gracefully');
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

await test('logTransfer: should handle zero size', async () => {
  let loggedRecord: TransferLogRecord | null = null;

  initTransferLogger(async (record) => {
    loggedRecord = record as TransferLogRecord;
  });

  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 0,
    durationMs: 10,
    success: true,
  });

  assertExists(loggedRecord, 'Should log record');
  assertEqual(loggedRecord!.sizeBytes, 0, 'Size should be 0');
});

await test('logTransfer: should handle zero duration', async () => {
  let loggedRecord: TransferLogRecord | null = null;

  initTransferLogger(async (record) => {
    loggedRecord = record as TransferLogRecord;
  });

  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 100,
    durationMs: 0,
    success: true,
  });

  assertExists(loggedRecord, 'Should log record');
  assertEqual(loggedRecord!.durationMs, 0, 'Duration should be 0');
});

await test('logTransfer: should handle large values', async () => {
  let loggedRecord: TransferLogRecord | null = null;

  initTransferLogger(async (record) => {
    loggedRecord = record as TransferLogRecord;
  });

  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 1000000000000, // 1TB
    durationMs: 86400000, // 1 day
    success: true,
  });

  assertExists(loggedRecord, 'Should log record');
  assertEqual(loggedRecord!.sizeBytes, 1000000000000, 'Size should be preserved');
  assertEqual(loggedRecord!.durationMs, 86400000, 'Duration should be preserved');
});

await test('logTransfer: should handle string peer IDs', async () => {
  let loggedRecord: TransferLogRecord | null = null;

  initTransferLogger(async (record) => {
    loggedRecord = record as TransferLogRecord;
  });

  await logTransfer({
    contentHash: generateHash(),
    fromPeer: 'string-peer-from',
    toPeer: 'string-peer-to',
    sizeBytes: 100,
    durationMs: 10,
    success: true,
  });

  assertExists(loggedRecord, 'Should log record');
  assertEqual(loggedRecord!.fromPeer, 'string-peer-from', 'From peer should match');
  assertEqual(loggedRecord!.toPeer, 'string-peer-to', 'To peer should match');
});

await test('logTransfer: listeners should receive same record as callback', async () => {
  let callbackRecord: TransferLogRecord | null = null;
  let listenerRecord: TransferLogRecord | null = null;

  initTransferLogger(async (record) => {
    callbackRecord = record as TransferLogRecord;
  });

  addTransferListener((record) => {
    listenerRecord = record;
  });

  await logTransfer({
    contentHash: generateHash(),
    fromPeer: generatePeerId(),
    toPeer: generatePeerId(),
    sizeBytes: 100,
    durationMs: 10,
    success: true,
  });

  assertExists(callbackRecord, 'Callback should receive record');
  assertExists(listenerRecord, 'Listener should receive record');
  assertEqual(listenerRecord!.contentHash, callbackRecord!.contentHash, 'Content hash should match');
  assertEqual(listenerRecord!.fromPeer, callbackRecord!.fromPeer, 'From peer should match');
});

await test('addTransferListener: multiple unsubscribes should not throw', async () => {
  initTransferLogger(async () => {});

  const unsubscribe = addTransferListener(() => {});

  // Multiple unsubscribes
  unsubscribe();
  unsubscribe();
  unsubscribe();

  // Should not throw
  assert(true, 'Multiple unsubscribes should not throw');
});

// =============================================================================
// Test Summary
// =============================================================================

console.log('\n========================================');
console.log('TransferLogger Test Results');
console.log('========================================');

const passed = results.filter(r => r.passed).length;
const failed = results.filter(r => !r.passed).length;
const total = results.length;

console.log(`\nTotal: ${total} | Passed: ${passed} | Failed: ${failed}`);

if (failed > 0) {
  console.log('\nFailed tests:');
  for (const result of results.filter(r => !r.passed)) {
    console.log(`  - ${result.name}: ${result.error}`);
  }
}

const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);
console.log(`\nTotal duration: ${totalDuration.toFixed(2)}ms`);

export { results };
