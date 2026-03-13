/**
 * Settlement Batch Manager Unit Tests
 *
 * Tests for BatchManager, reward calculations, and batch aggregation.
 * Uses 50/20/20/10 reward split (hardened economics).
 */

import { describe, it, expect } from 'vitest';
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

describe('BatchManager Creation', () => {
  it('BatchManager() creates with default config', () => {
    const manager = new BatchManager();
    const config = manager.getConfig();

    expect(config.batchPeriod).toBe(DEFAULT_SETTLEMENT_CONFIG.batchPeriod);
    expect(config.maxRecipientsPerBatch).toBe(DEFAULT_SETTLEMENT_CONFIG.maxRecipientsPerBatch);
    expect(config.autoSettle).toBe(DEFAULT_SETTLEMENT_CONFIG.autoSettle);
  });

  it('BatchManager() accepts custom config', () => {
    const customConfig = { maxRecipientsPerBatch: 50, autoSettle: false };
    const manager = new BatchManager(customConfig);
    const config = manager.getConfig();

    expect(config.maxRecipientsPerBatch).toBe(50);
    expect(config.autoSettle).toBe(false);
    // Defaults should still apply for unspecified
    expect(config.batchPeriod).toBe(DEFAULT_SETTLEMENT_CONFIG.batchPeriod);
  });

  it('BatchManager() accepts custom reward split', () => {
    const customSplit: RewardSplit = {
      contributorPercent: 60,
      validatorPercent: 15,
      protocolPercent: 15,
      dataFundPercent: 10,
    };
    const manager = new BatchManager({}, customSplit);
    const split = manager.getRewardSplit();

    expect(split.contributorPercent).toBe(60);
    expect(split.validatorPercent).toBe(15);
    expect(split.protocolPercent).toBe(15);
    expect(split.dataFundPercent).toBe(10);
  });

  it('BatchManager() accepts custom protocol addresses', () => {
    const customAddresses = {
      protocolTreasury: createTestAddress('treasury'),
      dataFund: createTestAddress('fund'),
    };
    const manager = new BatchManager({}, DEFAULT_REWARD_SPLIT, customAddresses);
    const addresses = manager.getProtocolAddresses();

    expect(addresses.protocolTreasury).toBe(customAddresses.protocolTreasury);
    expect(addresses.dataFund).toBe(customAddresses.dataFund);
  });

  it('BatchManager.getRewardSplit() returns default 50/20/20/10 split', () => {
    const manager = new BatchManager();
    const split = manager.getRewardSplit();

    expect(split.contributorPercent).toBe(50);
    expect(split.validatorPercent).toBe(20);
    expect(split.protocolPercent).toBe(20);
    expect(split.dataFundPercent).toBe(10);
  });

  it('BatchManager.getPricingConfig() returns default pricing', () => {
    const manager = new BatchManager();
    const pricing = manager.getPricingConfig();

    expect(pricing.baseRate).toBe(10n);
    expect(pricing.model).toBe('per_kb');
    expect(pricing.minCharge).toBe(1n);
    expect(pricing.maxCharge).toBe(0n);
  });
});

// =============================================================================
// Pricing Calculation Tests
// =============================================================================

describe('Pricing Calculation', () => {
  it('calculateTransferPrice() uses per_kb model by default', () => {
    // 1024 bytes = 1 KB = 10 wei
    const price = calculateTransferPrice(1024);
    expect(price).toBe(10n);
  });

  it('calculateTransferPrice() rounds up KB', () => {
    // 1025 bytes = 2 KB (rounded up) = 20 wei
    const price = calculateTransferPrice(1025);
    expect(price).toBe(20n);
  });

  it('calculateTransferPrice() handles zero bytes', () => {
    // 0 bytes = 0 KB = min charge (1 wei)
    const price = calculateTransferPrice(0);
    expect(price).toBe(1n);
  });

  it('calculateTransferPrice() handles per_mb model', () => {
    const config: PricingConfig = {
      baseRate: 100n,
      model: 'per_mb',
      minCharge: 1n,
      maxCharge: 0n,
    };
    // 1 MB = 100 wei
    const price = calculateTransferPrice(1024 * 1024, config);
    expect(price).toBe(100n);
  });

  it('calculateTransferPrice() handles flat rate model', () => {
    const config: PricingConfig = {
      baseRate: 500n,
      model: 'flat',
      minCharge: 1n,
      maxCharge: 0n,
    };
    // Flat rate regardless of size
    const price1 = calculateTransferPrice(100, config);
    const price2 = calculateTransferPrice(1000000, config);
    expect(price1).toBe(500n);
    expect(price2).toBe(500n);
  });

  it('calculateTransferPrice() handles tiered model', () => {
    const config: PricingConfig = {
      baseRate: 10n,
      model: 'tiered',
      minCharge: 1n,
      maxCharge: 0n,
    };
    // <1KB: 2x base
    const priceSmall = calculateTransferPrice(500, config);
    expect(priceSmall).toBe(20n);

    // 1KB-1MB: 1x base per KB
    const priceMedium = calculateTransferPrice(2048, config);
    expect(priceMedium).toBe(20n); // 2 KB * 10n

    // >1MB: 0.5x base per KB
    const priceLarge = calculateTransferPrice(2 * 1024 * 1024, config);
    expect(priceLarge).toBe(10240n); // 2048 KB * 10n / 2
  });

  it('calculateTransferPrice() applies minimum charge', () => {
    const config: PricingConfig = {
      baseRate: 0n,
      model: 'flat',
      minCharge: 100n,
      maxCharge: 0n,
    };
    const price = calculateTransferPrice(1000, config);
    expect(price).toBe(100n);
  });

  it('calculateTransferPrice() applies maximum charge', () => {
    const config: PricingConfig = {
      baseRate: 1000n,
      model: 'per_kb',
      minCharge: 1n,
      maxCharge: 500n,
    };
    // Would be 1000n but capped at 500n
    const price = calculateTransferPrice(1024, config);
    expect(price).toBe(500n);
  });

  it('BatchManager.setPricingConfig() updates pricing', () => {
    const manager = new BatchManager();
    manager.setPricingConfig({ baseRate: 50n, model: 'flat' });
    const pricing = manager.getPricingConfig();

    expect(pricing.baseRate).toBe(50n);
    expect(pricing.model).toBe('flat');
    // Unchanged values should persist
    expect(pricing.minCharge).toBe(1n);
  });
});

// =============================================================================
// Reward Calculation Tests (50/20/20/10 split)
// =============================================================================

describe('Reward Calculation (50/20/20/10 split)', () => {
  it('calculateRewards() applies 50/20/20/10 split', () => {
    const receipt = createTestReceipt();
    const contributor = createTestAddress('contrib');
    const validator = createTestAddress('valid');
    const totalAmount = 1000n;

    const rewards = calculateRewards(receipt, contributor, validator, totalAmount);

    expect(rewards.contributorReward).toBe(500n); // 50%
    expect(rewards.validatorReward).toBe(200n);   // 20%
    expect(rewards.protocolFee).toBe(200n);       // 20%
    expect(rewards.dataFundContribution).toBe(100n); // 10%
  });

  it('calculateRewards() handles rounding remainder', () => {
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
    expect(rewards.contributorReward).toBe(53n);
    expect(rewards.validatorReward).toBe(21n);
    expect(rewards.dataFundContribution).toBe(10n);
    // Protocol gets 21 + 2 remainder = 23
    expect(rewards.protocolFee).toBe(23n);

    // Total should equal original amount
    const total =
      rewards.contributorReward +
      rewards.validatorReward +
      rewards.protocolFee +
      rewards.dataFundContribution;
    expect(total).toBe(totalAmount);
  });

  it('calculateRewards() handles zero amount', () => {
    const receipt = createTestReceipt();
    const contributor = createTestAddress('contrib');
    const validator = createTestAddress('valid');

    const rewards = calculateRewards(receipt, contributor, validator, 0n);

    expect(rewards.contributorReward).toBe(0n);
    expect(rewards.validatorReward).toBe(0n);
    expect(rewards.protocolFee).toBe(0n);
    expect(rewards.dataFundContribution).toBe(0n);
  });

  it('calculateRewards() handles large amounts', () => {
    const receipt = createTestReceipt();
    const contributor = createTestAddress('contrib');
    const validator = createTestAddress('valid');
    const totalAmount = 1000000000000000000n; // 1 ETH

    const rewards = calculateRewards(receipt, contributor, validator, totalAmount);

    expect(rewards.contributorReward).toBe(500000000000000000n); // 0.5 ETH
    expect(rewards.validatorReward).toBe(200000000000000000n);   // 0.2 ETH
    expect(rewards.protocolFee).toBe(200000000000000000n);       // 0.2 ETH
    expect(rewards.dataFundContribution).toBe(100000000000000000n); // 0.1 ETH
  });

  it('calculateRewards() accepts custom split', () => {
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

    expect(rewards.contributorReward).toBe(70n);
    expect(rewards.validatorReward).toBe(10n);
    expect(rewards.protocolFee).toBe(15n);
    expect(rewards.dataFundContribution).toBe(5n);
  });

  it('calculateRewards() throws if split does not sum to 100', () => {
    const receipt = createTestReceipt();
    const contributor = createTestAddress('contrib');
    const validator = createTestAddress('valid');
    const invalidSplit: RewardSplit = {
      contributorPercent: 50,
      validatorPercent: 20,
      protocolPercent: 20,
      dataFundPercent: 5, // Sum = 95, not 100
    };

    expect(() => {
      calculateRewards(receipt, contributor, validator, 100n, invalidSplit);
    }).toThrow(/sum to 100/);
  });

  it('calculateRewards() handles undefined validator', () => {
    const receipt = createTestReceipt();
    const contributor = createTestAddress('contrib');

    const rewards = calculateRewards(receipt, contributor, undefined, 100n);

    expect(rewards.validatorAddress).toBe(undefined);
    expect(rewards.validatorReward).toBe(20n); // Still calculated
  });

  it('calculateRewards() sets receipt ID correctly', () => {
    const receipt = createTestReceipt();
    const rewards = calculateRewards(receipt, createTestAddress(), undefined, 100n);

    expect(rewards.receiptId).toBe(receipt.id);
  });
});

// =============================================================================
// Batch Aggregation Tests
// =============================================================================

describe('Batch Aggregation', () => {
  it('aggregateReceipts() creates batch from receipts', () => {
    const manager = new BatchManager({ minBatchAmount: 0n, minRecipientAmount: 0n });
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

    expect(batch.receiptCount).toBe(2);
    expect(batch.status).toBe('pending');
    expect(batch.recipients.length).toBeGreaterThan(0);
    expect(batch.totalAmount).toBeGreaterThan(0n);
  });

  it('aggregateReceipts() filters out settled receipts', () => {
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

    expect(batch.receiptCount).toBe(1);
  });

  it('aggregateReceipts() filters receipts outside time window', () => {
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

    expect(batch.receiptCount).toBe(1);
  });

  it('aggregateReceipts() aggregates rewards by recipient', () => {
    const manager = new BatchManager({ minBatchAmount: 0n, minRecipientAmount: 0n });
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
    expect(contributorRecipient).toBeDefined();
  });

  it('aggregateReceipts() includes protocol and data fund recipients', () => {
    const manager = new BatchManager({ minBatchAmount: 0n, minRecipientAmount: 0n });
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

    expect(protocolRecipient).toBeDefined();
    expect(dataFundRecipient).toBeDefined();
  });

  it('aggregateReceipts() generates batch ID from window', () => {
    const manager = new BatchManager();
    const window = {
      start: timestamp(new Date('2024-01-01').getTime()),
      end: timestamp(new Date('2024-01-07').getTime()),
    };

    const batch = manager.aggregateReceipts([], window, () => createTestAddress(), () => undefined);

    expect(batch.id).toContain('batch-');
    expect(batch.id).toContain('2024-01-01');
    expect(batch.id).toContain('2024-01-07');
  });

  it('aggregateReceipts() handles empty receipt array', () => {
    const manager = new BatchManager();
    const now = Date.now();
    const window = {
      start: timestamp(now - 86400000),
      end: timestamp(now),
    };

    const batch = manager.aggregateReceipts([], window, () => createTestAddress(), () => undefined);

    expect(batch.receiptCount).toBe(0);
    expect(batch.totalAmount).toBe(0n);
    expect(batch.status).toBe('pending');
  });
});

// =============================================================================
// Batch Validation Tests
// =============================================================================

describe('Batch Validation', () => {
  it('validateBatch() returns valid for good batch', () => {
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

    expect(result.valid).toBe(true);
    expect(result.error).toBe(undefined);
  });

  it('validateBatch() rejects batch below minimum amount', () => {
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

    expect(result.valid).toBe(false);
    expect(result.error).toContain('below minimum');
  });

  it('validateBatch() rejects batch with no recipients', () => {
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

    expect(result.valid).toBe(false);
    expect(result.error).toContain('no recipients');
  });

  it('validateBatch() rejects batch exceeding max recipients', () => {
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

    expect(result.valid).toBe(false);
    expect(result.error).toContain('max is');
  });

  it('validateBatch() rejects recipient below minimum amount', () => {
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

    expect(result.valid).toBe(false);
    expect(result.error).toContain('below minimum');
  });

  it('validateBatch() rejects mismatched total amount', () => {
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

    expect(result.valid).toBe(false);
    expect(result.error).toContain('mismatch');
  });
});

// =============================================================================
// Batch Splitting Tests
// =============================================================================

describe('Batch Splitting', () => {
  it('splitBatch() returns single batch when within limit', () => {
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

    expect(batches.length).toBe(1);
    expect(batches[0].id).toBe(batch.id);
  });

  it('splitBatch() splits large batch into chunks', () => {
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

    expect(batches.length).toBe(2);
    expect(batches[0].recipients.length).toBe(2);
    expect(batches[1].recipients.length).toBe(2);
    expect(batches[0].id).toContain('-0');
    expect(batches[1].id).toContain('-1');
  });

  it('splitBatch() preserves period info in chunks', () => {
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

    expect(batches.length).toBe(2);
    expect(batches[0].periodStart).toBe(periodStart);
    expect(batches[0].periodEnd).toBe(periodEnd);
    expect(batches[1].periodStart).toBe(periodStart);
    expect(batches[1].periodEnd).toBe(periodEnd);
  });

  it('splitBatch() calculates correct totals per chunk', () => {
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

    expect(batches[0].totalAmount).toBe(150n); // 100 + 50
    expect(batches[1].totalAmount).toBe(30n);
  });
});

// =============================================================================
// Configuration Update Tests
// =============================================================================

describe('Configuration Update', () => {
  it('updateConfig() merges partial config', () => {
    const manager = new BatchManager();
    const originalPeriod = manager.getConfig().batchPeriod;

    manager.updateConfig({ maxRecipientsPerBatch: 200 });

    const config = manager.getConfig();
    expect(config.maxRecipientsPerBatch).toBe(200);
    expect(config.batchPeriod).toBe(originalPeriod);
  });

  it('setProtocolAddresses() updates addresses', () => {
    const manager = new BatchManager();
    const newTreasury = createTestAddress('new-treasury');

    manager.setProtocolAddresses({ protocolTreasury: newTreasury });

    const addresses = manager.getProtocolAddresses();
    expect(addresses.protocolTreasury).toBe(newTreasury);
    // Data fund should remain default
    expect(addresses.dataFund).toBe(DEFAULT_PROTOCOL_ADDRESSES.dataFund);
  });
});

// =============================================================================
// Edge Case Tests
// =============================================================================

describe('Edge Cases', () => {
  it('handles duplicate receipt IDs in different feeds', () => {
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

    expect(batch.receiptCount).toBe(2);
  });

  it('handles receipts with zero size', () => {
    const manager = new BatchManager({ minBatchAmount: 0n, minRecipientAmount: 0n });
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
    expect(batch.receiptCount).toBe(1);
    expect(batch.totalAmount).toBeGreaterThan(0n);
  });

  it('handles very large batch (many receipts)', () => {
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

    expect(batch.receiptCount).toBe(100);
  });

  it('handles receipts at exact window boundaries', () => {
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
    expect(batch.receiptCount).toBe(2);
  });

  it('handles same contributor and validator address', () => {
    const manager = new BatchManager({ minBatchAmount: 0n, minRecipientAmount: 0n });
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

    // Same address appears once (Map uses address as key, so contributor+validator amounts are merged)
    const sameAddressRecipients = batch.recipients.filter((r) => r.address === sameAddress);
    expect(sameAddressRecipients.length).toBe(1);
  });

  it('handles all receipts being settled', () => {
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

    expect(batch.receiptCount).toBe(0);
    expect(batch.totalAmount).toBe(0n);
  });

  it('batch total equals sum of recipient amounts', () => {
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
    expect(batch.totalAmount).toBe(sumOfRecipients);
  });
});
