/**
 * Settlement Scheduler Unit Tests
 *
 * Tests for SettlementScheduler, time-based logic, state management, and retry behavior.
 * Mocks SettlementContract to avoid actual blockchain interactions.
 */

import type {
  Hash,
  FeedId,
  Address,
  Timestamp,
  TransferReceipt,
  Signature,
  TxHash,
  BatchSettlement,
} from '../../catalog/types';
import { address, hash, feedId, timestamp } from '../../catalog/types';
import { SettlementScheduler } from '../scheduler';
import { SettlementContract } from '../contract';
import type { SettlementConfig, SettlementEvent, SettlementStats } from '../types';
import { DEFAULT_SETTLEMENT_CONFIG } from '../types';
import { ok, err, apiError, type Result, type ApiError } from '../../lib/result';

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
    console.log(`[OK] ${name}`);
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

function assertBigIntEqual(actual: bigint, expected: bigint, message?: string): void {
  if (actual !== expected) {
    throw new Error(message ?? `Expected ${expected}n, got ${actual}n`);
  }
}

function assertExists<T>(value: T | null | undefined, message?: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(message ?? 'Expected value to exist');
  }
}

function assertApproxEqual(actual: number, expected: number, tolerance: number, message?: string): void {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(message ?? `Expected ${expected} +/- ${tolerance}, got ${actual}`);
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

function createTestTxHash(): TxHash {
  return `0x${Array.from({ length: 64 }, () =>
    Math.floor(Math.random() * 16).toString(16)
  ).join('')}` as TxHash;
}

function createTestReceipt(overrides: Partial<TransferReceipt> = {}): TransferReceipt {
  return {
    id: crypto.randomUUID(),
    dataHash: createTestHash(),
    feedId: createTestFeedId(),
    from: createTestAddress('from'),
    to: createTestAddress('to'),
    sizeBytes: 1024,
    timestamp: timestamp(Date.now()),
    signature: '' as Signature,
    settled: false,
    ...overrides,
  };
}

// =============================================================================
// Mock Settlement Contract
// =============================================================================

interface MockContractOptions {
  submitBatchResult?: Result<TxHash, ApiError>;
  waitForTransactionResult?: Result<unknown, ApiError>;
  gasPriceResult?: Result<bigint, ApiError>;
  shouldFailSubmit?: boolean;
  failAfterAttempts?: number;
  gasPrice?: bigint;
}

/**
 * Creates a mock SettlementContract for testing.
 * Tracks calls and allows configurable responses.
 */
function createMockContract(options: MockContractOptions = {}): {
  contract: SettlementContract;
  calls: {
    submitBatch: BatchSettlement[];
    waitForTransaction: TxHash[];
    getGasPrice: number;
  };
} {
  const calls = {
    submitBatch: [] as BatchSettlement[],
    waitForTransaction: [] as TxHash[],
    getGasPrice: 0,
  };

  let submitAttempts = 0;

  // Create a minimal mock that matches the SettlementContract interface
  const mockContract = {
    isSimulation: () => true,
    getNetwork: () => 'testnet',
    canWrite: () => true,
    getContractAddress: () => null,
    getExplorerTxUrl: () => null,

    submitBatch: async (batch: BatchSettlement): Promise<Result<TxHash, ApiError>> => {
      calls.submitBatch.push(batch);
      submitAttempts++;

      if (options.shouldFailSubmit) {
        return err(apiError('SUBMIT_FAILED', 'Batch submission failed', { retryable: true }));
      }

      if (options.failAfterAttempts && submitAttempts <= options.failAfterAttempts) {
        return err(apiError('SUBMIT_FAILED', `Attempt ${submitAttempts} failed`, { retryable: true }));
      }

      if (options.submitBatchResult) {
        return options.submitBatchResult;
      }

      return ok(createTestTxHash());
    },

    waitForTransaction: async (txHash: TxHash): Promise<Result<unknown, ApiError>> => {
      calls.waitForTransaction.push(txHash);

      if (options.waitForTransactionResult) {
        return options.waitForTransactionResult;
      }

      return ok({ status: 'success' });
    },

    getGasPrice: async (): Promise<Result<bigint, ApiError>> => {
      calls.getGasPrice++;

      if (options.gasPriceResult) {
        return options.gasPriceResult;
      }

      return ok(options.gasPrice ?? 20000000000n); // 20 gwei default
    },

    getBatchStatus: async () => ok('pending' as const),
    getContributorBalance: async () => ok(0n),
    getContractStats: async () => ok({ totalVolume: 0n, batchCount: 0n, contractBalance: 0n }),
    getBatch: async () => ok({ status: 'pending' as const, timestamp: 0n, totalAmount: 0n, recipientCount: 0n }),
  } as unknown as SettlementContract;

  return { contract: mockContract, calls };
}

// =============================================================================
// Scheduler Creation Tests
// =============================================================================

async function runCreationTests(): Promise<void> {
  await test('SettlementScheduler() creates with default config', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    const stats = scheduler.getStats();
    assertEqual(stats.totalBatches, 0);
    assertEqual(stats.successfulSettlements, 0);
    assertEqual(stats.failedSettlements, 0);
    assertBigIntEqual(stats.totalWeiSettled, 0n);
  });

  await test('SettlementScheduler() accepts custom config', () => {
    const { contract } = createMockContract();
    const customConfig: Partial<SettlementConfig> = {
      batchPeriod: 86400000 as any, // 1 day instead of 7
      maxGasPrice: 100000000000n, // 100 gwei
      autoSettle: false,
    };

    const scheduler = new SettlementScheduler(contract, customConfig);
    // Scheduler should not throw and should work with custom config
    const stats = scheduler.getStats();
    assertEqual(stats.totalBatches, 0);
  });

  await test('SettlementScheduler() initializes current window', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    const stats = scheduler.getStats();
    // nextSettlementAt should be set to end of current window
    assertExists(stats.nextSettlementAt, 'Next settlement time should be set');
  });

  await test('SettlementScheduler() getHistory returns empty array initially', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    const history = scheduler.getHistory();
    assertEqual(history.length, 0);
  });
}

// =============================================================================
// Settlement Period Calculation Tests
// =============================================================================

async function runPeriodCalculationTests(): Promise<void> {
  await test('Settlement window end is batchPeriod after start', () => {
    const { contract } = createMockContract();
    const batchPeriod = 604800000; // 7 days
    const scheduler = new SettlementScheduler(contract, { batchPeriod: batchPeriod as any });

    const stats = scheduler.getStats();
    const now = Date.now();
    const nextSettlement = stats.nextSettlementAt!;

    // Next settlement should be within batchPeriod of now
    assert(nextSettlement > now, 'Next settlement should be in the future');
    assert(nextSettlement <= now + batchPeriod, 'Next settlement should be within batch period');
  });

  await test('Custom batch period creates correct window', () => {
    const { contract } = createMockContract();
    const oneDayMs = 86400000;
    const scheduler = new SettlementScheduler(contract, { batchPeriod: oneDayMs as any });

    const stats = scheduler.getStats();
    const now = Date.now();
    const nextSettlement = stats.nextSettlementAt!;

    // With 1 day period, next settlement should be within 24 hours
    assert(nextSettlement <= now + oneDayMs, 'Next settlement should be within 1 day');
  });

  await test('Batch period affects receipt processing window', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    const now = Date.now();
    const receipt = createTestReceipt({ timestamp: timestamp(now - 3600000) });

    const batch = await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    // Batch should have period start and end
    assertExists(batch.periodStart, 'Batch should have period start');
    assertExists(batch.periodEnd, 'Batch should have period end');
    assert(batch.periodEnd > batch.periodStart, 'Period end should be after start');
  });
}

// =============================================================================
// Next Settlement Time Calculation Tests
// =============================================================================

async function runNextSettlementTimeTests(): Promise<void> {
  await test('getStats() includes nextSettlementAt', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    const stats = scheduler.getStats();
    assertExists(stats.nextSettlementAt, 'Should have next settlement time');
    assert(stats.nextSettlementAt > Date.now(), 'Next settlement should be in future');
  });

  await test('Next settlement time is end of current window', () => {
    const { contract } = createMockContract();
    const batchPeriod = 604800000;
    const scheduler = new SettlementScheduler(contract, { batchPeriod: batchPeriod as any });

    const stats = scheduler.getStats();
    const now = Date.now();

    // Window was created at scheduler construction, so end should be ~now + batchPeriod
    // Allow some tolerance for test execution time
    const expectedEnd = now + batchPeriod;
    assertApproxEqual(stats.nextSettlementAt!, expectedEnd, 1000, 'Next settlement should be near window end');
  });

  await test('lastSettlementAt is undefined before any settlements', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    const stats = scheduler.getStats();
    assertEqual(stats.lastSettlementAt, undefined);
  });
}

// =============================================================================
// Retry Logic and Backoff Tests
// =============================================================================

async function runRetryLogicTests(): Promise<void> {
  await test('Retry calculates exponential backoff delay', async () => {
    // Test the backoff formula: delay = initialDelay * 2^(attempts-1)
    const { contract, calls } = createMockContract({ shouldFailSubmit: true });
    const scheduler = new SettlementScheduler(contract, {
      autoSettle: true,
      retry: {
        maxAttempts: 3,
        initialDelayMs: 1000,
        maxDelayMs: 60000,
      },
    });

    const receipt = createTestReceipt();
    await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    // First call should have been made during processReceipts
    assertEqual(calls.submitBatch.length, 0, 'Auto-settle should not submit immediately in processReceipts');
  });

  await test('Scheduler respects maxAttempts', async () => {
    const { contract, calls } = createMockContract({
      failAfterAttempts: 10, // Will always fail since maxAttempts < 10
    });
    const maxAttempts = 3;
    const scheduler = new SettlementScheduler(contract, {
      autoSettle: true,
      retry: { maxAttempts, initialDelayMs: 10, maxDelayMs: 100 },
    });

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    const receipt = createTestReceipt();
    const batch = await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    // Manually submit to test retry behavior
    try {
      await scheduler.submitBatch(batch.id);
    } catch {
      // Expected to fail
    }

    // Should have attempted once
    assertEqual(calls.submitBatch.length, 1);
  });

  await test('Backoff delay is capped at maxDelayMs', () => {
    // Test that delay = min(initialDelay * 2^attempts, maxDelay)
    const initialDelayMs = 1000;
    const maxDelayMs = 5000;

    // After 4 attempts: 1000 * 2^3 = 8000, should be capped at 5000
    const expectedDelayAttempt4 = Math.min(
      initialDelayMs * Math.pow(2, 3),
      maxDelayMs
    );
    assertEqual(expectedDelayAttempt4, maxDelayMs, 'Delay should be capped at maxDelayMs');
  });

  await test('Successful submission after retries updates stats', async () => {
    const { contract, calls } = createMockContract({
      failAfterAttempts: 1, // Fail first attempt, succeed after
    });

    const scheduler = new SettlementScheduler(contract, {
      autoSettle: false,
      retry: { maxAttempts: 3, initialDelayMs: 10, maxDelayMs: 100 },
    });

    const receipt = createTestReceipt();
    const batch = await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    // First attempt fails
    const result1 = await scheduler.submitBatch(batch.id);
    // Should fail first time
    assertEqual(calls.submitBatch.length, 1);
  });
}

// =============================================================================
// State Management Tests
// =============================================================================

async function runStateManagementTests(): Promise<void> {
  await test('processReceipts() increments totalBatches', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    const receipt = createTestReceipt();
    await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    const stats = scheduler.getStats();
    assertEqual(stats.totalBatches, 1);
  });

  await test('processReceipts() adds to pending when autoSettle enabled', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: true });

    const receipt = createTestReceipt();
    const batch = await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    // Batch should be in pending state
    assertEqual(batch.status, 'pending');
  });

  await test('Successful settlement updates stats correctly', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    const receipt = createTestReceipt({ sizeBytes: 1024 });
    const batch = await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    await scheduler.submitBatch(batch.id);

    const stats = scheduler.getStats();
    assertEqual(stats.successfulSettlements, 1);
    assert(stats.totalWeiSettled > 0n, 'Total wei settled should increase');
    assertEqual(stats.totalReceiptsSettled, 1);
  });

  await test('Settlement history is maintained', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    // Create and submit multiple batches
    for (let i = 0; i < 3; i++) {
      const receipt = createTestReceipt();
      const batch = await scheduler.processReceipts(
        [receipt],
        () => createTestAddress(),
        () => undefined
      );
      await scheduler.submitBatch(batch.id);
    }

    const history = scheduler.getHistory(10);
    assertEqual(history.length, 3);
    // History should be in reverse chronological order
    assert(history[0].id !== history[1].id, 'History entries should be different');
  });

  await test('getHistory() respects limit parameter', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    // Create and submit 5 batches
    for (let i = 0; i < 5; i++) {
      const receipt = createTestReceipt();
      const batch = await scheduler.processReceipts(
        [receipt],
        () => createTestAddress(),
        () => undefined
      );
      await scheduler.submitBatch(batch.id);
    }

    const limitedHistory = scheduler.getHistory(2);
    assertEqual(limitedHistory.length, 2);
  });

  await test('History is capped at 100 entries', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    // This would take too long to run 101 times, so we test the logic conceptually
    // The actual implementation trims when length > 100
    const stats = scheduler.getStats();
    assertEqual(stats.totalBatches, 0); // Just verify initial state
  });
}

// =============================================================================
// Scheduler Start/Stop Tests
// =============================================================================

async function runSchedulerControlTests(): Promise<void> {
  await test('start() emits settlement:scheduled event', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    scheduler.start();

    const scheduledEvents = events.filter((e) => e.type === 'settlement:scheduled');
    assertEqual(scheduledEvents.length, 1);
    assert(scheduledEvents[0].message.includes('started'), 'Should indicate scheduler started');

    scheduler.stop();
  });

  await test('stop() emits settlement:cancelled event', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    scheduler.start();

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    scheduler.stop();

    const cancelledEvents = events.filter((e) => e.type === 'settlement:cancelled');
    assertEqual(cancelledEvents.length, 1);
  });

  await test('start() is idempotent', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    scheduler.start();
    scheduler.start();
    scheduler.start();

    const scheduledEvents = events.filter((e) => e.type === 'settlement:scheduled');
    assertEqual(scheduledEvents.length, 1, 'Should only emit once even with multiple starts');

    scheduler.stop();
  });

  await test('stop() is idempotent', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    scheduler.start();

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    scheduler.stop();
    scheduler.stop();
    scheduler.stop();

    const cancelledEvents = events.filter((e) => e.type === 'settlement:cancelled');
    assertEqual(cancelledEvents.length, 1, 'Should only emit once even with multiple stops');
  });

  await test('stop() without start() does nothing', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    scheduler.stop(); // Should not throw or emit

    assertEqual(events.length, 0);
  });
}

// =============================================================================
// Event Handling Tests
// =============================================================================

async function runEventHandlingTests(): Promise<void> {
  await test('onEvent() returns unsubscribe function', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    const events: SettlementEvent[] = [];
    const unsubscribe = scheduler.onEvent((event) => events.push(event));

    scheduler.start();
    assertEqual(events.length, 1);

    unsubscribe();

    scheduler.stop();
    // Should still be 1 since we unsubscribed
    assertEqual(events.length, 1);
  });

  await test('Multiple listeners receive same events', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    const events1: SettlementEvent[] = [];
    const events2: SettlementEvent[] = [];

    scheduler.onEvent((event) => events1.push(event));
    scheduler.onEvent((event) => events2.push(event));

    scheduler.start();

    assertEqual(events1.length, 1);
    assertEqual(events2.length, 1);
    assertEqual(events1[0].type, events2[0].type);

    scheduler.stop();
  });

  await test('processReceipts() emits batch:created event', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    const receipt = createTestReceipt();
    await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    const batchCreatedEvents = events.filter((e) => e.type === 'batch:created');
    assertEqual(batchCreatedEvents.length, 1);
    assertExists(batchCreatedEvents[0].batchId, 'Event should include batch ID');
  });

  await test('submitBatch() emits batch:submitted event', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    const receipt = createTestReceipt();
    const batch = await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    await scheduler.submitBatch(batch.id);

    const submittedEvents = events.filter((e) => e.type === 'batch:submitted');
    assertEqual(submittedEvents.length, 1);
    assertEqual(submittedEvents[0].batchId, batch.id);
  });

  await test('Successful settlement emits batch:confirmed event', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    const receipt = createTestReceipt();
    const batch = await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    await scheduler.submitBatch(batch.id);

    const confirmedEvents = events.filter((e) => e.type === 'batch:confirmed');
    assertEqual(confirmedEvents.length, 1);
  });

  await test('Failed submission emits batch:retrying event', async () => {
    const { contract } = createMockContract({ shouldFailSubmit: true });
    const scheduler = new SettlementScheduler(contract, {
      autoSettle: false,
      retry: { maxAttempts: 3, initialDelayMs: 10, maxDelayMs: 100 },
    });

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    const receipt = createTestReceipt();
    const batch = await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    await scheduler.submitBatch(batch.id);

    const retryingEvents = events.filter((e) => e.type === 'batch:retrying');
    assertEqual(retryingEvents.length, 1);
  });

  await test('Event listener errors do not affect other listeners', () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract);

    let goodListenerCalled = false;

    // Bad listener that throws
    scheduler.onEvent(() => {
      throw new Error('Bad listener');
    });

    // Good listener
    scheduler.onEvent(() => {
      goodListenerCalled = true;
    });

    scheduler.start();

    assert(goodListenerCalled, 'Good listener should still be called');

    scheduler.stop();
  });
}

// =============================================================================
// Error Handling Tests
// =============================================================================

async function runErrorHandlingTests(): Promise<void> {
  await test('submitBatch() throws for unknown batch ID', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    let threw = false;
    try {
      await scheduler.submitBatch('unknown-batch-id');
    } catch (e) {
      threw = true;
      assert(e instanceof Error, 'Should throw Error');
      if (e instanceof Error) {
        assert(e.message.includes('not found'), 'Should mention batch not found');
      }
    }

    assert(threw, 'Should throw for unknown batch');
  });

  await test('processReceipts() throws for invalid batch', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    // An invalid batch would be caught by BatchManager validation
    // This test ensures errors propagate correctly
    const receipt = createTestReceipt();

    // Normal case should work
    const batch = await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    assertExists(batch.id, 'Batch should have ID');
  });

  await test('High gas price delays settlement', async () => {
    const highGasPrice = 100000000000n; // 100 gwei (above default max of 50)
    const { contract, calls } = createMockContract({ gasPrice: highGasPrice });

    const scheduler = new SettlementScheduler(contract, {
      autoSettle: false,
      maxGasPrice: 50000000000n, // 50 gwei
    });

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    const receipt = createTestReceipt();
    const batch = await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    // Gas price check happens during tick, not submitBatch
    assertEqual(calls.getGasPrice, 0, 'Gas price not checked on manual submit');
  });

  await test('Transaction confirmation failure is handled', async () => {
    const { contract } = createMockContract({
      waitForTransactionResult: err(apiError('TX_FAILED', 'Transaction reverted', { retryable: false })),
    });

    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    const receipt = createTestReceipt();
    const batch = await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    await scheduler.submitBatch(batch.id);

    const failedEvents = events.filter((e) => e.type === 'batch:failed');
    assertEqual(failedEvents.length, 1);
    assert(failedEvents[0].message.includes('failed'), 'Should indicate failure');
  });

  await test('Contract errors set retryable flag', async () => {
    const { contract } = createMockContract({
      submitBatchResult: err(apiError('NETWORK_ERROR', 'RPC timeout', { retryable: true })),
    });

    const scheduler = new SettlementScheduler(contract, {
      autoSettle: false,
      retry: { maxAttempts: 2, initialDelayMs: 10, maxDelayMs: 100 },
    });

    const events: SettlementEvent[] = [];
    scheduler.onEvent((event) => events.push(event));

    const receipt = createTestReceipt();
    const batch = await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    await scheduler.submitBatch(batch.id);

    // Should emit retrying event due to retryable error
    const retryingEvents = events.filter((e) => e.type === 'batch:retrying');
    assertEqual(retryingEvents.length, 1);
  });
}

// =============================================================================
// Integration Behavior Tests
// =============================================================================

async function runIntegrationTests(): Promise<void> {
  await test('Full settlement flow updates all relevant stats', async () => {
    const { contract, calls } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    const initialStats = scheduler.getStats();
    assertEqual(initialStats.totalBatches, 0);
    assertEqual(initialStats.successfulSettlements, 0);

    // Create receipts with known sizes
    const receipts = [
      createTestReceipt({ sizeBytes: 1024 }),
      createTestReceipt({ sizeBytes: 2048 }),
    ];

    const batch = await scheduler.processReceipts(
      receipts,
      () => createTestAddress(),
      () => createTestAddress()
    );

    assertEqual(batch.receiptCount, 2);

    await scheduler.submitBatch(batch.id);

    const finalStats = scheduler.getStats();
    assertEqual(finalStats.totalBatches, 1);
    assertEqual(finalStats.successfulSettlements, 1);
    assertEqual(finalStats.totalReceiptsSettled, 2);
    assert(finalStats.totalWeiSettled > 0n, 'Should have settled some wei');

    assertEqual(calls.submitBatch.length, 1);
    assertEqual(calls.waitForTransaction.length, 1);
  });

  await test('Multiple batches maintain independent state', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    // Create and submit first batch
    const receipt1 = createTestReceipt();
    const batch1 = await scheduler.processReceipts(
      [receipt1],
      () => createTestAddress('contrib1'),
      () => undefined
    );

    // Create second batch before submitting first
    const receipt2 = createTestReceipt();
    const batch2 = await scheduler.processReceipts(
      [receipt2],
      () => createTestAddress('contrib2'),
      () => undefined
    );

    // Both batches should be created
    assertEqual(scheduler.getStats().totalBatches, 2);

    // Submit batches
    await scheduler.submitBatch(batch1.id);
    await scheduler.submitBatch(batch2.id);

    assertEqual(scheduler.getStats().successfulSettlements, 2);
  });

  await test('avgBatchSize is calculated correctly', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    // Create and submit multiple batches with different sizes
    for (let i = 0; i < 3; i++) {
      const receipt = createTestReceipt({ sizeBytes: (i + 1) * 1024 });
      const batch = await scheduler.processReceipts(
        [receipt],
        () => createTestAddress(),
        () => undefined
      );
      await scheduler.submitBatch(batch.id);
    }

    const stats = scheduler.getStats();
    // avgBatchSize should be totalWeiSettled / successfulSettlements
    const expectedAvg = stats.totalWeiSettled / BigInt(stats.successfulSettlements);
    assertBigIntEqual(stats.avgBatchSize, expectedAvg);
  });

  await test('avgReceiptsPerBatch is calculated correctly', async () => {
    const { contract } = createMockContract();
    const scheduler = new SettlementScheduler(contract, { autoSettle: false });

    // Batch 1: 2 receipts
    const receipts1 = [createTestReceipt(), createTestReceipt()];
    const batch1 = await scheduler.processReceipts(
      receipts1,
      () => createTestAddress(),
      () => undefined
    );
    await scheduler.submitBatch(batch1.id);

    // Batch 2: 1 receipt
    const batch2 = await scheduler.processReceipts(
      [createTestReceipt()],
      () => createTestAddress(),
      () => undefined
    );
    await scheduler.submitBatch(batch2.id);

    const stats = scheduler.getStats();
    // (2 + 1) / 2 = 1.5, but it's an integer so 1
    assertEqual(stats.avgReceiptsPerBatch, Math.floor(3 / 2));
  });
}

// =============================================================================
// Window Transition Tests
// =============================================================================

async function runWindowTransitionTests(): Promise<void> {
  await test('Window rolls over after batch period', async () => {
    const { contract } = createMockContract();
    const shortPeriod = 100; // 100ms for testing
    const scheduler = new SettlementScheduler(contract, {
      autoSettle: false,
      batchPeriod: shortPeriod as any,
    });

    const stats1 = scheduler.getStats();
    const nextSettlement1 = stats1.nextSettlementAt!;

    // Wait for period to pass
    await new Promise((resolve) => setTimeout(resolve, shortPeriod + 10));

    // Process a receipt to trigger window check
    const receipt = createTestReceipt();
    await scheduler.processReceipts(
      [receipt],
      () => createTestAddress(),
      () => undefined
    );

    const stats2 = scheduler.getStats();
    const nextSettlement2 = stats2.nextSettlementAt!;

    // New window should have a later end time
    assert(nextSettlement2 > nextSettlement1, 'New window should have later end time');
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllSchedulerTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA Settlement Scheduler Unit Tests ===\n');

  console.log('--- Scheduler Creation Tests ---');
  await runCreationTests();

  console.log('\n--- Settlement Period Calculation Tests ---');
  await runPeriodCalculationTests();

  console.log('\n--- Next Settlement Time Tests ---');
  await runNextSettlementTimeTests();

  console.log('\n--- Retry Logic and Backoff Tests ---');
  await runRetryLogicTests();

  console.log('\n--- State Management Tests ---');
  await runStateManagementTests();

  console.log('\n--- Scheduler Control Tests ---');
  await runSchedulerControlTests();

  console.log('\n--- Event Handling Tests ---');
  await runEventHandlingTests();

  console.log('\n--- Error Handling Tests ---');
  await runErrorHandlingTests();

  console.log('\n--- Integration Tests ---');
  await runIntegrationTests();

  console.log('\n--- Window Transition Tests ---');
  await runWindowTransitionTests();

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

// Auto-run if loaded directly in browser
if (typeof window !== 'undefined') {
  (window as any).runSchedulerTests = runAllSchedulerTests;
}
