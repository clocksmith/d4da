/**
 * Settlement Batch Manager Unit Tests
 *
 * Tests for BatchManager, reward calculations, and batch aggregation.
 * Uses 50/20/20/10 reward split (hardened economics).
 */

import type { Hash, FeedId, Address, Timestamp, TransferReceipt, Signature } from '../../catalog/types';
import { address, hash, feedId, timestamp } from '../../catalog/types';
import {
  BatchManager,
  calculateTransferPrice,
  calculateRewards,
  DEFAULT_PRICING_CONFIG,
  DEFAULT_PROTOCOL_ADDRESSES,
  type PricingConfig,
} from '../batch';
import { DEFAULT_REWARD_SPLIT, DEFAULT_SETTLEMENT_CONFIG, type RewardSplit } from '../types';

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
// BatchManager Creation Tests
// =============================================================================

async function runCreationTests(): Promise<void> {
  await test('BatchManager() creates with default config', () => {
    const manager = new BatchManager();
    const config = manager.getConfig();

    assertEqual(config.batchPeriod, DEFAULT_SETTLEMENT_CONFIG.batchPeriod);
    assertEqual(config.maxRecipientsPerBatch, DEFAULT_SETTLEMENT_CONFIG.maxRecipientsPerBatch);
    assertEqual(config.autoSettle, DEFAULT_SETTLEMENT_CONFIG.autoSettle);
  });

  await test('BatchManager() accepts custom config', () => {
    const customConfig = { maxRecipientsPerBatch: 50, autoSettle: false };
    const manager = new BatchManager(customConfig);
    const config = manager.getConfig();

    assertEqual(config.maxRecipientsPerBatch, 50);
    assertEqual(config.autoSettle, false);
    // Defaults should still apply for unspecified
    assertEqual(config.batchPeriod, DEFAULT_SETTLEMENT_CONFIG.batchPeriod);
  });

  await test('BatchManager() accepts custom reward split', () => {
    const customSplit: RewardSplit = {
      contributorPercent: 60,
      validatorPercent: 15,
      protocolPercent: 15,
      dataFundPercent: 10,
    };
    const manager = new BatchManager({}, customSplit);
    const split = manager.getRewardSplit();

    assertEqual(split.contributorPercent, 60);
    assertEqual(split.validatorPercent, 15);
    assertEqual(split.protocolPercent, 15);
    assertEqual(split.dataFundPercent, 10);
  });

  await test('BatchManager() accepts custom protocol addresses', () => {
    const customAddresses = {
      protocolTreasury: createTestAddress('treasury'),
      dataFund: createTestAddress('fund'),
    };
    const manager = new BatchManager({}, DEFAULT_REWARD_SPLIT, customAddresses);
    const addresses = manager.getProtocolAddresses();

    assertEqual(addresses.protocolTreasury, customAddresses.protocolTreasury);
    assertEqual(addresses.dataFund, customAddresses.dataFund);
  });

  await test('BatchManager.getRewardSplit() returns default 50/20/20/10 split', () => {
    const manager = new BatchManager();
    const split = manager.getRewardSplit();

    assertEqual(split.contributorPercent, 50);
    assertEqual(split.validatorPercent, 20);
    assertEqual(split.protocolPercent, 20);
    assertEqual(split.dataFundPercent, 10);
  });

  await test('BatchManager.getPricingConfig() returns default pricing', () => {
    const manager = new BatchManager();
    const pricing = manager.getPricingConfig();

    assertBigIntEqual(pricing.baseRate, 10n);
    assertEqual(pricing.model, 'per_kb');
    assertBigIntEqual(pricing.minCharge, 1n);
    assertBigIntEqual(pricing.maxCharge, 0n);
  });
}

// =============================================================================
// Pricing Calculation Tests
// =============================================================================

async function runPricingTests(): Promise<void> {
  await test('calculateTransferPrice() uses per_kb model by default', () => {
    // 1024 bytes = 1 KB = 10 wei
    const price = calculateTransferPrice(1024);
    assertBigIntEqual(price, 10n);
  });

  await test('calculateTransferPrice() rounds up KB', () => {
    // 1025 bytes = 2 KB (rounded up) = 20 wei
    const price = calculateTransferPrice(1025);
    assertBigIntEqual(price, 20n);
  });

  await test('calculateTransferPrice() handles zero bytes', () => {
    // 0 bytes = 0 KB = min charge (1 wei)
    const price = calculateTransferPrice(0);
    assertBigIntEqual(price, 1n);
  });

  await test('calculateTransferPrice() handles per_mb model', () => {
    const config: PricingConfig = {
      baseRate: 100n,
      model: 'per_mb',
      minCharge: 1n,
      maxCharge: 0n,
    };
    // 1 MB = 100 wei
    const price = calculateTransferPrice(1024 * 1024, config);
    assertBigIntEqual(price, 100n);
  });

  await test('calculateTransferPrice() handles flat rate model', () => {
    const config: PricingConfig = {
      baseRate: 500n,
      model: 'flat',
      minCharge: 1n,
      maxCharge: 0n,
    };
    // Flat rate regardless of size
    const price1 = calculateTransferPrice(100, config);
    const price2 = calculateTransferPrice(1000000, config);
    assertBigIntEqual(price1, 500n);
    assertBigIntEqual(price2, 500n);
  });

  await test('calculateTransferPrice() handles tiered model', () => {
    const config: PricingConfig = {
      baseRate: 10n,
      model: 'tiered',
      minCharge: 1n,
      maxCharge: 0n,
    };
    // <1KB: 2x base
    const priceSmall = calculateTransferPrice(500, config);
    assertBigIntEqual(priceSmall, 20n);

    // 1KB-1MB: 1x base per KB
    const priceMedium = calculateTransferPrice(2048, config);
    assertBigIntEqual(priceMedium, 20n); // 2 KB * 10n

    // >1MB: 0.5x base per KB
    const priceLarge = calculateTransferPrice(2 * 1024 * 1024, config);
    assertBigIntEqual(priceLarge, 10240n); // 2048 KB * 10n / 2
  });

  await test('calculateTransferPrice() applies minimum charge', () => {
    const config: PricingConfig = {
      baseRate: 0n,
      model: 'flat',
      minCharge: 100n,
      maxCharge: 0n,
    };
    const price = calculateTransferPrice(1000, config);
    assertBigIntEqual(price, 100n);
  });

  await test('calculateTransferPrice() applies maximum charge', () => {
    const config: PricingConfig = {
      baseRate: 1000n,
      model: 'per_kb',
      minCharge: 1n,
      maxCharge: 500n,
    };
    // Would be 1000n but capped at 500n
    const price = calculateTransferPrice(1024, config);
    assertBigIntEqual(price, 500n);
  });

  await test('BatchManager.setPricingConfig() updates pricing', () => {
    const manager = new BatchManager();
    manager.setPricingConfig({ baseRate: 50n, model: 'flat' });
    const pricing = manager.getPricingConfig();

    assertBigIntEqual(pricing.baseRate, 50n);
    assertEqual(pricing.model, 'flat');
    // Unchanged values should persist
    assertBigIntEqual(pricing.minCharge, 1n);
  });
}

// =============================================================================
// Reward Calculation Tests (50/20/20/10 split)
// =============================================================================

async function runRewardCalculationTests(): Promise<void> {
  await test('calculateRewards() applies 50/20/20/10 split', () => {
    const receipt = createTestReceipt();
    const contributor = createTestAddress('contrib');
    const validator = createTestAddress('valid');
    const totalAmount = 1000n;

    const rewards = calculateRewards(receipt, contributor, validator, totalAmount);

    assertBigIntEqual(rewards.contributorReward, 500n); // 50%
    assertBigIntEqual(rewards.validatorReward, 200n);   // 20%
    assertBigIntEqual(rewards.protocolFee, 200n);       // 20%
    assertBigIntEqual(rewards.dataFundContribution, 100n); // 10%
  });

  await test('calculateRewards() handles rounding remainder', () => {
    const receipt = createTestReceipt();
    const contributor = createTestAddress('contrib');
    const validator = createTestAddress('valid');
    // 107n is not evenly divisible by 100
    const totalAmount = 107n;

    const rewards = calculateRewards(receipt, contributor, validator, totalAmount);

    // 50% of 107 = 53.5 -> 53
    // 20% of 107 = 21.4 -> 21
    // 20% of 107 = 21.4 -> 21
    // 10% of 107 = 10.7 -> 10
    // Sum = 105, remainder = 2 goes to protocol
    assertBigIntEqual(rewards.contributorReward, 53n);
    assertBigIntEqual(rewards.validatorReward, 21n);
    assertBigIntEqual(rewards.dataFundContribution, 10n);
    // Protocol gets 21 + 2 remainder = 23
    assertBigIntEqual(rewards.protocolFee, 23n);

    // Total should equal original amount
    const total =
      rewards.contributorReward +
      rewards.validatorReward +
      rewards.protocolFee +
      rewards.dataFundContribution;
    assertBigIntEqual(total, totalAmount);
  });

  await test('calculateRewards() handles zero amount', () => {
    const receipt = createTestReceipt();
    const contributor = createTestAddress('contrib');
    const validator = createTestAddress('valid');

    const rewards = calculateRewards(receipt, contributor, validator, 0n);

    assertBigIntEqual(rewards.contributorReward, 0n);
    assertBigIntEqual(rewards.validatorReward, 0n);
    assertBigIntEqual(rewards.protocolFee, 0n);
    assertBigIntEqual(rewards.dataFundContribution, 0n);
  });

  await test('calculateRewards() handles large amounts', () => {
    const receipt = createTestReceipt();
    const contributor = createTestAddress('contrib');
    const validator = createTestAddress('valid');
    const totalAmount = 1000000000000000000n; // 1 ETH

    const rewards = calculateRewards(receipt, contributor, validator, totalAmount);

    assertBigIntEqual(rewards.contributorReward, 500000000000000000n); // 0.5 ETH
    assertBigIntEqual(rewards.validatorReward, 200000000000000000n);   // 0.2 ETH
    assertBigIntEqual(rewards.protocolFee, 200000000000000000n);       // 0.2 ETH
    assertBigIntEqual(rewards.dataFundContribution, 100000000000000000n); // 0.1 ETH
  });

  await test('calculateRewards() accepts custom split', () => {
    const receipt = createTestReceipt();
    const contributor = createTestAddress('contrib');
    const validator = createTestAddress('valid');
    const totalAmount = 100n;
    const customSplit: RewardSplit = {
      contributorPercent: 70,
      validatorPercent: 10,
      protocolPercent: 15,
      dataFundPercent: 5,
    };

    const rewards = calculateRewards(receipt, contributor, validator, totalAmount, customSplit);

    assertBigIntEqual(rewards.contributorReward, 70n);
    assertBigIntEqual(rewards.validatorReward, 10n);
    assertBigIntEqual(rewards.protocolFee, 15n);
    assertBigIntEqual(rewards.dataFundContribution, 5n);
  });

  await test('calculateRewards() throws if split does not sum to 100', () => {
    const receipt = createTestReceipt();
    const contributor = createTestAddress('contrib');
    const validator = createTestAddress('valid');
    const invalidSplit: RewardSplit = {
      contributorPercent: 50,
      validatorPercent: 20,
      protocolPercent: 20,
      dataFundPercent: 5, // Sum = 95, not 100
    };

    let threw = false;
    try {
      calculateRewards(receipt, contributor, validator, 100n, invalidSplit);
    } catch (e) {
      threw = true;
      assert(e instanceof Error, 'Should throw Error');
      if (e instanceof Error) {
        assert(e.message.includes('sum to 100'), 'Error should mention sum');
      }
    }
    assert(threw, 'Should throw for invalid split');
  });

  await test('calculateRewards() handles undefined validator', () => {
    const receipt = createTestReceipt();
    const contributor = createTestAddress('contrib');

    const rewards = calculateRewards(receipt, contributor, undefined, 100n);

    assertEqual(rewards.validatorAddress, undefined);
    assertBigIntEqual(rewards.validatorReward, 20n); // Still calculated
  });

  await test('calculateRewards() sets receipt ID correctly', () => {
    const receipt = createTestReceipt();
    const rewards = calculateRewards(receipt, createTestAddress(), undefined, 100n);

    assertEqual(rewards.receiptId, receipt.id);
  });
}

// =============================================================================
// Batch Aggregation Tests
// =============================================================================

async function runAggregationTests(): Promise<void> {
  await test('aggregateReceipts() creates batch from receipts', () => {
    const manager = new BatchManager();
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000), // 1 day ago
      end: timestamp(now),
    };

    const receipt1 = createTestReceipt({ timestamp: timestamp(now - 3600000), sizeBytes: 1024 });
    const receipt2 = createTestReceipt({ timestamp: timestamp(now - 7200000), sizeBytes: 2048 });

    const contributor = createTestAddress('contrib');
    const validator = createTestAddress('valid');

    const batch = manager.aggregateReceipts(
      [receipt1, receipt2],
      window,
      () => contributor,
      () => validator
    );

    assertEqual(batch.receiptCount, 2);
    assertEqual(batch.status, 'pending');
    assert(batch.recipients.length > 0, 'Should have recipients');
    assert(batch.totalAmount > 0n, 'Should have total amount');
  });

  await test('aggregateReceipts() filters out settled receipts', () => {
    const manager = new BatchManager();
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000),
      end: timestamp(now),
    };

    const unsettled = createTestReceipt({ timestamp: timestamp(now - 3600000), settled: false });
    const settled = createTestReceipt({ timestamp: timestamp(now - 3600000), settled: true });

    const batch = manager.aggregateReceipts(
      [unsettled, settled],
      window,
      () => createTestAddress(),
      () => undefined
    );

    assertEqual(batch.receiptCount, 1);
  });

  await test('aggregateReceipts() filters receipts outside time window', () => {
    const manager = new BatchManager();
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000), // 1 day ago
      end: timestamp(now),
    };

    const inWindow = createTestReceipt({ timestamp: timestamp(now - 3600000) });
    const beforeWindow = createTestReceipt({ timestamp: timestamp(now - 200000000) });
    const afterWindow = createTestReceipt({ timestamp: timestamp(now + 3600000) });

    const batch = manager.aggregateReceipts(
      [inWindow, beforeWindow, afterWindow],
      window,
      () => createTestAddress(),
      () => undefined
    );

    assertEqual(batch.receiptCount, 1);
  });

  await test('aggregateReceipts() aggregates rewards by recipient', () => {
    const manager = new BatchManager();
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000),
      end: timestamp(now),
    };

    // Same contributor for both receipts
    const contributor = createTestAddress('contrib');
    const receipt1 = createTestReceipt({ timestamp: timestamp(now - 3600000), sizeBytes: 1024 });
    const receipt2 = createTestReceipt({ timestamp: timestamp(now - 7200000), sizeBytes: 1024 });

    const batch = manager.aggregateReceipts(
      [receipt1, receipt2],
      window,
      () => contributor,
      () => undefined
    );

    // Contributor should appear once with aggregated amount
    const contributorRecipient = batch.recipients.find(
      (r) => r.address === contributor && r.type === 'contributor'
    );
    assertExists(contributorRecipient, 'Contributor should be in recipients');
  });

  await test('aggregateReceipts() includes protocol and data fund recipients', () => {
    const manager = new BatchManager();
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000),
      end: timestamp(now),
    };

    const receipt = createTestReceipt({ timestamp: timestamp(now - 3600000), sizeBytes: 1024 });

    const batch = manager.aggregateReceipts(
      [receipt],
      window,
      () => createTestAddress(),
      () => undefined
    );

    const protocolRecipient = batch.recipients.find((r) => r.type === 'protocol');
    const dataFundRecipient = batch.recipients.find((r) => r.type === 'data_fund');

    assertExists(protocolRecipient, 'Protocol should be in recipients');
    assertExists(dataFundRecipient, 'Data fund should be in recipients');
  });

  await test('aggregateReceipts() generates batch ID from window', () => {
    const manager = new BatchManager();
    const window = {
      start: timestamp(new Date('2024-01-01').getTime()),
      end: timestamp(new Date('2024-01-07').getTime()),
    };

    const batch = manager.aggregateReceipts([], window, () => createTestAddress(), () => undefined);

    assert(batch.id.includes('batch-'), 'ID should start with batch-');
    assert(batch.id.includes('2024-01-01'), 'ID should include start date');
    assert(batch.id.includes('2024-01-07'), 'ID should include end date');
  });

  await test('aggregateReceipts() handles empty receipt array', () => {
    const manager = new BatchManager();
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000),
      end: timestamp(now),
    };

    const batch = manager.aggregateReceipts([], window, () => createTestAddress(), () => undefined);

    assertEqual(batch.receiptCount, 0);
    assertBigIntEqual(batch.totalAmount, 0n);
    assertEqual(batch.status, 'pending');
  });
}

// =============================================================================
// Batch Validation Tests
// =============================================================================

async function runValidationTests(): Promise<void> {
  await test('validateBatch() returns valid for good batch', () => {
    const manager = new BatchManager({ minBatchAmount: 100n, minRecipientAmount: 10n });

    const batch = {
      id: 'test-batch',
      periodStart: timestamp(Date.now() - 86400000),
      periodEnd: timestamp(Date.now()),
      recipients: [
        { address: createTestAddress(), amount: 500n, type: 'contributor' as const },
        { address: createTestAddress(), amount: 200n, type: 'protocol' as const },
      ],
      totalAmount: 700n,
      receiptCount: 5,
      status: 'pending' as const,
    };

    const result = manager.validateBatch(batch);

    assertEqual(result.valid, true);
    assertEqual(result.error, undefined);
  });

  await test('validateBatch() rejects batch below minimum amount', () => {
    const manager = new BatchManager({ minBatchAmount: 1000n });

    const batch = {
      id: 'test-batch',
      periodStart: timestamp(Date.now() - 86400000),
      periodEnd: timestamp(Date.now()),
      recipients: [{ address: createTestAddress(), amount: 500n, type: 'contributor' as const }],
      totalAmount: 500n,
      receiptCount: 1,
      status: 'pending' as const,
    };

    const result = manager.validateBatch(batch);

    assertEqual(result.valid, false);
    assert(result.error !== undefined && result.error.includes('below minimum'), 'Error should mention minimum');
  });

  await test('validateBatch() rejects batch with no recipients', () => {
    const manager = new BatchManager({ minBatchAmount: 0n });

    const batch = {
      id: 'test-batch',
      periodStart: timestamp(Date.now() - 86400000),
      periodEnd: timestamp(Date.now()),
      recipients: [],
      totalAmount: 0n,
      receiptCount: 0,
      status: 'pending' as const,
    };

    const result = manager.validateBatch(batch);

    assertEqual(result.valid, false);
    assert(result.error !== undefined && result.error.includes('no recipients'), 'Error should mention no recipients');
  });

  await test('validateBatch() rejects batch exceeding max recipients', () => {
    const manager = new BatchManager({ maxRecipientsPerBatch: 2, minBatchAmount: 0n, minRecipientAmount: 0n });

    const batch = {
      id: 'test-batch',
      periodStart: timestamp(Date.now() - 86400000),
      periodEnd: timestamp(Date.now()),
      recipients: [
        { address: createTestAddress(), amount: 10n, type: 'contributor' as const },
        { address: createTestAddress(), amount: 10n, type: 'validator' as const },
        { address: createTestAddress(), amount: 10n, type: 'protocol' as const },
      ],
      totalAmount: 30n,
      receiptCount: 1,
      status: 'pending' as const,
    };

    const result = manager.validateBatch(batch);

    assertEqual(result.valid, false);
    assert(result.error !== undefined && result.error.includes('max is'), 'Error should mention max recipients');
  });

  await test('validateBatch() rejects recipient below minimum amount', () => {
    const manager = new BatchManager({ minBatchAmount: 0n, minRecipientAmount: 100n });

    const batch = {
      id: 'test-batch',
      periodStart: timestamp(Date.now() - 86400000),
      periodEnd: timestamp(Date.now()),
      recipients: [
        { address: createTestAddress(), amount: 50n, type: 'contributor' as const },
      ],
      totalAmount: 50n,
      receiptCount: 1,
      status: 'pending' as const,
    };

    const result = manager.validateBatch(batch);

    assertEqual(result.valid, false);
    assert(result.error !== undefined && result.error.includes('below minimum'), 'Error should mention recipient minimum');
  });

  await test('validateBatch() rejects mismatched total amount', () => {
    const manager = new BatchManager({ minBatchAmount: 0n, minRecipientAmount: 0n });

    const batch = {
      id: 'test-batch',
      periodStart: timestamp(Date.now() - 86400000),
      periodEnd: timestamp(Date.now()),
      recipients: [
        { address: createTestAddress(), amount: 100n, type: 'contributor' as const },
        { address: createTestAddress(), amount: 50n, type: 'protocol' as const },
      ],
      totalAmount: 200n, // Wrong! Should be 150n
      receiptCount: 1,
      status: 'pending' as const,
    };

    const result = manager.validateBatch(batch);

    assertEqual(result.valid, false);
    assert(result.error !== undefined && result.error.includes('mismatch'), 'Error should mention mismatch');
  });
}

// =============================================================================
// Batch Splitting Tests
// =============================================================================

async function runSplittingTests(): Promise<void> {
  await test('splitBatch() returns single batch when within limit', () => {
    const manager = new BatchManager({ maxRecipientsPerBatch: 10 });

    const batch = {
      id: 'test-batch',
      periodStart: timestamp(Date.now() - 86400000),
      periodEnd: timestamp(Date.now()),
      recipients: [
        { address: createTestAddress(), amount: 100n, type: 'contributor' as const },
        { address: createTestAddress(), amount: 50n, type: 'protocol' as const },
      ],
      totalAmount: 150n,
      receiptCount: 2,
      status: 'pending' as const,
    };

    const batches = manager.splitBatch(batch);

    assertEqual(batches.length, 1);
    assertEqual(batches[0].id, batch.id);
  });

  await test('splitBatch() splits large batch into chunks', () => {
    const manager = new BatchManager({ maxRecipientsPerBatch: 2 });

    const batch = {
      id: 'test-batch',
      periodStart: timestamp(Date.now() - 86400000),
      periodEnd: timestamp(Date.now()),
      recipients: [
        { address: createTestAddress(), amount: 100n, type: 'contributor' as const },
        { address: createTestAddress(), amount: 50n, type: 'validator' as const },
        { address: createTestAddress(), amount: 30n, type: 'protocol' as const },
        { address: createTestAddress(), amount: 20n, type: 'data_fund' as const },
      ],
      totalAmount: 200n,
      receiptCount: 4,
      status: 'pending' as const,
    };

    const batches = manager.splitBatch(batch);

    assertEqual(batches.length, 2);
    assertEqual(batches[0].recipients.length, 2);
    assertEqual(batches[1].recipients.length, 2);
    assert(batches[0].id.includes('-0'), 'First chunk should have -0 suffix');
    assert(batches[1].id.includes('-1'), 'Second chunk should have -1 suffix');
  });

  await test('splitBatch() preserves period info in chunks', () => {
    const manager = new BatchManager({ maxRecipientsPerBatch: 1 });
    const periodStart = timestamp(Date.now() - 86400000);
    const periodEnd = timestamp(Date.now());

    const batch = {
      id: 'test-batch',
      periodStart,
      periodEnd,
      recipients: [
        { address: createTestAddress(), amount: 100n, type: 'contributor' as const },
        { address: createTestAddress(), amount: 50n, type: 'protocol' as const },
      ],
      totalAmount: 150n,
      receiptCount: 2,
      status: 'pending' as const,
    };

    const batches = manager.splitBatch(batch);

    assertEqual(batches.length, 2);
    assertEqual(batches[0].periodStart, periodStart);
    assertEqual(batches[0].periodEnd, periodEnd);
    assertEqual(batches[1].periodStart, periodStart);
    assertEqual(batches[1].periodEnd, periodEnd);
  });

  await test('splitBatch() calculates correct totals per chunk', () => {
    const manager = new BatchManager({ maxRecipientsPerBatch: 2 });

    const batch = {
      id: 'test-batch',
      periodStart: timestamp(Date.now() - 86400000),
      periodEnd: timestamp(Date.now()),
      recipients: [
        { address: createTestAddress(), amount: 100n, type: 'contributor' as const },
        { address: createTestAddress(), amount: 50n, type: 'validator' as const },
        { address: createTestAddress(), amount: 30n, type: 'protocol' as const },
      ],
      totalAmount: 180n,
      receiptCount: 3,
      status: 'pending' as const,
    };

    const batches = manager.splitBatch(batch);

    assertBigIntEqual(batches[0].totalAmount, 150n); // 100 + 50
    assertBigIntEqual(batches[1].totalAmount, 30n);
  });
}

// =============================================================================
// Configuration Update Tests
// =============================================================================

async function runConfigUpdateTests(): Promise<void> {
  await test('updateConfig() merges partial config', () => {
    const manager = new BatchManager();
    const originalPeriod = manager.getConfig().batchPeriod;

    manager.updateConfig({ maxRecipientsPerBatch: 200 });

    const config = manager.getConfig();
    assertEqual(config.maxRecipientsPerBatch, 200);
    assertEqual(config.batchPeriod, originalPeriod);
  });

  await test('setProtocolAddresses() updates addresses', () => {
    const manager = new BatchManager();
    const newTreasury = createTestAddress('new-treasury');

    manager.setProtocolAddresses({ protocolTreasury: newTreasury });

    const addresses = manager.getProtocolAddresses();
    assertEqual(addresses.protocolTreasury, newTreasury);
    // Data fund should remain default
    assertEqual(addresses.dataFund, DEFAULT_PROTOCOL_ADDRESSES.dataFund);
  });
}

// =============================================================================
// Edge Case Tests
// =============================================================================

async function runEdgeCaseTests(): Promise<void> {
  await test('handles duplicate receipt IDs in different feeds', () => {
    const manager = new BatchManager();
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000),
      end: timestamp(now),
    };

    const feed1 = createTestFeedId();
    const feed2 = createTestFeedId();
    const receipt1 = createTestReceipt({ feedId: feed1, timestamp: timestamp(now - 3600000) });
    const receipt2 = createTestReceipt({ feedId: feed2, timestamp: timestamp(now - 7200000) });

    const batch = manager.aggregateReceipts(
      [receipt1, receipt2],
      window,
      () => createTestAddress(),
      () => undefined
    );

    assertEqual(batch.receiptCount, 2);
  });

  await test('handles receipts with zero size', () => {
    const manager = new BatchManager();
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000),
      end: timestamp(now),
    };

    const receipt = createTestReceipt({ timestamp: timestamp(now - 3600000), sizeBytes: 0 });

    const batch = manager.aggregateReceipts(
      [receipt],
      window,
      () => createTestAddress(),
      () => undefined
    );

    // Zero bytes should still create a batch with minimum charge
    assertEqual(batch.receiptCount, 1);
    assert(batch.totalAmount > 0n, 'Should have minimum amount');
  });

  await test('handles very large batch (many receipts)', () => {
    const manager = new BatchManager({ minRecipientAmount: 0n });
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000),
      end: timestamp(now),
    };

    const receipts = Array.from({ length: 100 }, () =>
      createTestReceipt({ timestamp: timestamp(now - 3600000), sizeBytes: 1024 })
    );

    const batch = manager.aggregateReceipts(
      receipts,
      window,
      () => createTestAddress(),
      () => undefined
    );

    assertEqual(batch.receiptCount, 100);
  });

  await test('handles receipts at exact window boundaries', () => {
    const manager = new BatchManager();
    const now = Date.now();
    const windowStart = now - 86400000;
    const windowEnd = now;
    const window = {
      start: timestamp(windowStart),
      end: timestamp(windowEnd),
    };

    const receiptAtStart = createTestReceipt({ timestamp: timestamp(windowStart) });
    const receiptAtEnd = createTestReceipt({ timestamp: timestamp(windowEnd) });
    const receiptJustBefore = createTestReceipt({ timestamp: timestamp(windowStart - 1) });
    const receiptJustAfter = createTestReceipt({ timestamp: timestamp(windowEnd + 1) });

    const batch = manager.aggregateReceipts(
      [receiptAtStart, receiptAtEnd, receiptJustBefore, receiptJustAfter],
      window,
      () => createTestAddress(),
      () => undefined
    );

    // Only receipts within [start, end] inclusive should be counted
    assertEqual(batch.receiptCount, 2);
  });

  await test('handles same contributor and validator address', () => {
    const manager = new BatchManager();
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000),
      end: timestamp(now),
    };

    const sameAddress = createTestAddress('same');
    const receipt = createTestReceipt({ timestamp: timestamp(now - 3600000) });

    const batch = manager.aggregateReceipts(
      [receipt],
      window,
      () => sameAddress,
      () => sameAddress
    );

    // Same address should appear twice (once as contributor, once as validator)
    const sameAddressRecipients = batch.recipients.filter((r) => r.address === sameAddress);
    assertEqual(sameAddressRecipients.length, 2);
  });

  await test('handles all receipts being settled', () => {
    const manager = new BatchManager();
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000),
      end: timestamp(now),
    };

    const receipt1 = createTestReceipt({ timestamp: timestamp(now - 3600000), settled: true });
    const receipt2 = createTestReceipt({ timestamp: timestamp(now - 7200000), settled: true });

    const batch = manager.aggregateReceipts(
      [receipt1, receipt2],
      window,
      () => createTestAddress(),
      () => undefined
    );

    assertEqual(batch.receiptCount, 0);
    assertBigIntEqual(batch.totalAmount, 0n);
  });

  await test('batch total equals sum of recipient amounts', () => {
    const manager = new BatchManager({ minRecipientAmount: 0n });
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000),
      end: timestamp(now),
    };

    const receipts = Array.from({ length: 10 }, () =>
      createTestReceipt({ timestamp: timestamp(now - 3600000), sizeBytes: 1024 })
    );

    const batch = manager.aggregateReceipts(
      receipts,
      window,
      () => createTestAddress(),
      () => createTestAddress()
    );

    const sumOfRecipients = batch.recipients.reduce((sum, r) => sum + r.amount, 0n);
    assertBigIntEqual(batch.totalAmount, sumOfRecipients);
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllBatchTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear previous results
  results.length = 0;

  console.log('=== D4DA Batch Manager Unit Tests ===\n');

  console.log('--- BatchManager Creation Tests ---');
  await runCreationTests();

  console.log('\n--- Pricing Calculation Tests ---');
  await runPricingTests();

  console.log('\n--- Reward Calculation Tests (50/20/20/10) ---');
  await runRewardCalculationTests();

  console.log('\n--- Batch Aggregation Tests ---');
  await runAggregationTests();

  console.log('\n--- Batch Validation Tests ---');
  await runValidationTests();

  console.log('\n--- Batch Splitting Tests ---');
  await runSplittingTests();

  console.log('\n--- Configuration Update Tests ---');
  await runConfigUpdateTests();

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

// Auto-run if loaded directly in browser
if (typeof window !== 'undefined') {
  (window as any).runBatchTests = runAllBatchTests;
}
