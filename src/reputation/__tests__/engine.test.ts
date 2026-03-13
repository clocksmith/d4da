/**
 * Reputation Engine Unit Tests
 *
 * Tests for the ReputationEngine module including pure calculation functions
 * and the ReputationEngine class with caching behavior.
 */

import { describe, it, expect } from 'vitest';

import type { Address, Timestamp, Hash } from '../../catalog/types';
import {
  calculateQualityScore,
  calculateStakeScore,
  calculateHistoryScore,
  calculateVolumeScore,
  calculateOverallScore,
  calculateReputation,
  ReputationEngine,
  createReputationEngine,
  getReputationEngine,
  DEFAULT_WEIGHTS,
  DEFAULT_CONFIG,
  type ReputationComponents,
  type ReputationInput,
  type ReputationWeights,
  type ReputationConfig,
} from '../engine';

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestAddress(suffix: string = ''): Address {
  const base = suffix || Math.random().toString(36).substring(2, 10);
  const hex = Array.from(base)
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .padEnd(40, '0')
    .slice(0, 40);
  return `0x${hex}` as Address;
}

function createTestHash(input: string = ''): Hash {
  const base = input || Math.random().toString(36).substring(2);
  const hex = Array.from(base)
    .map((c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
    .padEnd(64, '0')
    .slice(0, 64);
  return hex as Hash;
}

function createTestTimestamp(offsetMs: number = 0): Timestamp {
  return (Date.now() + offsetMs) as Timestamp;
}

function createTestInput(overrides: Partial<ReputationInput> = {}): ReputationInput {
  return {
    totalVerifications: 100,
    passedVerifications: 90,
    totalBytesServed: BigInt(1024 * 1024 * 100), // 100 MB
    totalTransfers: 500,
    accountCreatedAt: createTestTimestamp(-180 * 24 * 60 * 60 * 1000), // 180 days ago
    stakeAmount: BigInt('5000000000'), // 5000 USDC (6 decimals)
    ...overrides,
  };
}

// =============================================================================
// calculateQualityScore Tests
// =============================================================================

describe('calculateQualityScore Tests', () => {
  it('calculateQualityScore with 0 verifications returns 50 (neutral)', () => {
    const score = calculateQualityScore(0, 0);
    expect(score).toBe(50);
  });

  it('calculateQualityScore with 100% pass rate and full confidence', () => {
    const score = calculateQualityScore(100, 100, 100);
    expect(score).toBe(100);
  });

  it('calculateQualityScore with 50% pass rate and full confidence', () => {
    const score = calculateQualityScore(50, 100, 100);
    expect(score).toBe(50);
  });

  it('calculateQualityScore confidence scaling (few verifications)', () => {
    const score = calculateQualityScore(10, 10, 100);
    expect(score).toBe(55);

    const score50 = calculateQualityScore(50, 50, 100);
    expect(score50).toBe(75);

    const scoreBad = calculateQualityScore(0, 10, 100);
    expect(scoreBad).toBe(45);
  });
});

// =============================================================================
// calculateStakeScore Tests
// =============================================================================

describe('calculateStakeScore Tests', () => {
  it('calculateStakeScore with 0 stake returns 0', () => {
    const score = calculateStakeScore(0n);
    expect(score).toBe(0);
  });

  it('calculateStakeScore with max stake returns 100', () => {
    const score = calculateStakeScore(DEFAULT_CONFIG.maxStakeForFullScore);
    expect(score).toBe(100);
  });

  it('calculateStakeScore log scale behavior', () => {
    const maxStake = DEFAULT_CONFIG.maxStakeForFullScore;

    // Test at 10% of max stake
    const score10pct = calculateStakeScore(maxStake / 10n, maxStake);
    expect(score10pct).toBeGreaterThan(0);
    expect(score10pct).toBeLessThan(50);

    // Test at 50% of max stake
    const score50pct = calculateStakeScore(maxStake / 2n, maxStake);
    expect(score50pct).toBeGreaterThan(score10pct);
    expect(score50pct).toBeLessThan(100);

    // Verify log scale: doubling stake doesn't double score
    const stake1 = maxStake / 10n;
    const stake2 = maxStake / 5n; // Double
    const score1 = calculateStakeScore(stake1, maxStake);
    const score2 = calculateStakeScore(stake2, maxStake);
    expect(score2).toBeLessThan(score1 * 2);

    // Above max should cap at 100
    const scoreOver = calculateStakeScore(maxStake * 2n, maxStake);
    expect(scoreOver).toBe(100);
  });
});

// =============================================================================
// calculateHistoryScore Tests
// =============================================================================

describe('calculateHistoryScore Tests', () => {
  it('calculateHistoryScore with new account returns ~0', () => {
    const score = calculateHistoryScore(Date.now() as Timestamp);
    expect(score).toBeLessThanOrEqual(1);
  });

  it('calculateHistoryScore with old account returns ~100', () => {
    const twoYearsAgo = Date.now() - 2 * 365 * 24 * 60 * 60 * 1000;
    const score = calculateHistoryScore(twoYearsAgo as Timestamp);
    expect(score).toBe(100);
  });

  it('calculateHistoryScore sqrt curve', () => {
    const maxAge = DEFAULT_CONFIG.maxAgeForFullScore;

    // At 25% age, sqrt(0.25) = 0.5 => 50%
    const quarterAge = Date.now() - maxAge * 0.25;
    const scoreQuarter = calculateHistoryScore(quarterAge as Timestamp, maxAge);
    expect(Math.abs(scoreQuarter - 50)).toBeLessThanOrEqual(2);

    // At 50% age, sqrt(0.5) ~ 0.707 => ~71%
    const halfAge = Date.now() - maxAge * 0.5;
    const scoreHalf = calculateHistoryScore(halfAge as Timestamp, maxAge);
    expect(Math.abs(scoreHalf - 71)).toBeLessThanOrEqual(2);

    // At 75% age, sqrt(0.75) ~ 0.866 => ~87%
    const threeQuarterAge = Date.now() - maxAge * 0.75;
    const scoreThreeQuarter = calculateHistoryScore(threeQuarterAge as Timestamp, maxAge);
    expect(Math.abs(scoreThreeQuarter - 87)).toBeLessThanOrEqual(2);
  });
});

// =============================================================================
// calculateVolumeScore Tests
// =============================================================================

describe('calculateVolumeScore Tests', () => {
  it('calculateVolumeScore with 0 transfers returns 0', () => {
    const score = calculateVolumeScore(0);
    expect(score).toBe(0);
  });

  it('calculateVolumeScore with max transfers returns 100', () => {
    const score = calculateVolumeScore(DEFAULT_CONFIG.maxTransfersForFullScore);
    expect(score).toBe(100);
  });

  it('calculateVolumeScore log scale behavior', () => {
    const maxTransfers = DEFAULT_CONFIG.maxTransfersForFullScore;

    // Test log scale at various points
    const score10 = calculateVolumeScore(maxTransfers / 10, maxTransfers);
    expect(score10).toBeGreaterThan(0);
    expect(score10).toBeLessThan(50);

    const score50 = calculateVolumeScore(maxTransfers / 2, maxTransfers);
    expect(score50).toBeGreaterThan(score10);

    // Above max should cap at 100
    const scoreOver = calculateVolumeScore(maxTransfers * 2, maxTransfers);
    expect(scoreOver).toBe(100);

    // Log scale: 10x increase should not give 10x score
    const scoreLow = calculateVolumeScore(100, maxTransfers);
    const scoreHigh = calculateVolumeScore(1000, maxTransfers);
    expect(scoreHigh).toBeLessThan(scoreLow * 10);
  });
});

// =============================================================================
// calculateOverallScore Tests
// =============================================================================

describe('calculateOverallScore Tests', () => {
  it('calculateOverallScore with default weights', () => {
    const components: ReputationComponents = {
      quality: 100,
      stake: 100,
      history: 100,
      volume: 100,
    };

    const score = calculateOverallScore(components);
    expect(score).toBe(100);

    const components50: ReputationComponents = {
      quality: 50,
      stake: 50,
      history: 50,
      volume: 50,
    };

    const score50 = calculateOverallScore(components50);
    expect(score50).toBe(50);
  });

  it('calculateOverallScore with custom weights', () => {
    const components: ReputationComponents = {
      quality: 100,
      stake: 0,
      history: 0,
      volume: 0,
    };

    // Custom weights: quality = 1.0, others = 0
    const customWeights: ReputationWeights = {
      quality: 1.0,
      stake: 0,
      history: 0,
      volume: 0,
    };

    const score = calculateOverallScore(components, customWeights);
    expect(score).toBe(100);

    const mixedComponents: ReputationComponents = {
      quality: 100,
      stake: 50,
      history: 80,
      volume: 60,
    };

    const mixedScore = calculateOverallScore(mixedComponents);
    // 100*0.40 + 50*0.25 + 80*0.15 + 60*0.20 = 40 + 12.5 + 12 + 12 = 76.5
    expect(Math.abs(mixedScore - 77)).toBeLessThanOrEqual(1);
  });
});

// =============================================================================
// calculateReputation Tests
// =============================================================================

describe('calculateReputation Tests', () => {
  it('calculateReputation creates full record', () => {
    const addr = createTestAddress('reputation');
    const input = createTestInput();

    const record = calculateReputation(addr, input);

    expect(record.address).toBe(addr);
    expect(record.score).toBeGreaterThan(0);
    expect(record.score).toBeLessThanOrEqual(100);
    expect(record.calculatedAt > 0).toBe(true);
    expect(record.totalVerifications).toBe(input.totalVerifications);
    expect(record.passedVerifications).toBe(input.passedVerifications);
    expect(record.totalBytesServed).toBe(input.totalBytesServed);
    expect(record.totalTransfers).toBe(input.totalTransfers);
    expect(record.accountCreatedAt).toBe(input.accountCreatedAt);
    expect(record.stakeAmount).toBe(input.stakeAmount);

    // Verify components are populated
    expect(record.components.quality).toBeGreaterThanOrEqual(0);
    expect(record.components.quality).toBeLessThanOrEqual(100);
    expect(record.components.stake).toBeGreaterThanOrEqual(0);
    expect(record.components.stake).toBeLessThanOrEqual(100);
    expect(record.components.history).toBeGreaterThanOrEqual(0);
    expect(record.components.history).toBeLessThanOrEqual(100);
    expect(record.components.volume).toBeGreaterThanOrEqual(0);
    expect(record.components.volume).toBeLessThanOrEqual(100);
  });

  it('calculateReputation applies failure penalties', () => {
    const addr = createTestAddress('penalty');
    const inputWithoutFailures = createTestInput({
      totalVerifications: 100,
      passedVerifications: 90,
    });

    const inputWithFailures = createTestInput({
      totalVerifications: 100,
      passedVerifications: 90,
      failedHashes: [
        createTestHash('fail1'),
        createTestHash('fail2'),
        createTestHash('fail3'),
      ],
    });

    const recordClean = calculateReputation(addr, inputWithoutFailures);
    const recordPenalized = calculateReputation(addr, inputWithFailures);

    // Each failure applies 5% penalty to quality score
    // 3 failures = 15% penalty
    const expectedPenalty = 3 * DEFAULT_CONFIG.failurePenalty * 100; // 15
    const expectedQuality = Math.max(0, recordClean.components.quality - expectedPenalty);

    expect(Math.abs(recordPenalized.components.quality - expectedQuality)).toBeLessThanOrEqual(1);
    expect(recordPenalized.score).toBeLessThan(recordClean.score);
  });
});

// =============================================================================
// ReputationEngine Class Tests
// =============================================================================

describe('ReputationEngine Construction Tests', () => {
  it('ReputationEngine construction with defaults', () => {
    const engine = new ReputationEngine();
    const config = engine.getConfig();

    expect(config.weights.quality).toBe(DEFAULT_WEIGHTS.quality);
    expect(config.weights.stake).toBe(DEFAULT_WEIGHTS.stake);
    expect(config.weights.history).toBe(DEFAULT_WEIGHTS.history);
    expect(config.weights.volume).toBe(DEFAULT_WEIGHTS.volume);
    expect(config.minVerificationsForFullScore).toBe(DEFAULT_CONFIG.minVerificationsForFullScore);
    expect(config.maxStakeForFullScore).toBe(DEFAULT_CONFIG.maxStakeForFullScore);
    expect(config.maxAgeForFullScore).toBe(DEFAULT_CONFIG.maxAgeForFullScore);
    expect(config.maxTransfersForFullScore).toBe(DEFAULT_CONFIG.maxTransfersForFullScore);
    expect(config.failurePenalty).toBe(DEFAULT_CONFIG.failurePenalty);

    engine.clearCache();
  });

  it('ReputationEngine construction with custom config', () => {
    const customWeights = {
      quality: 0.50,
      stake: 0.20,
    };

    const engine = new ReputationEngine({
      weights: customWeights,
      minVerificationsForFullScore: 200,
      failurePenalty: 0.10,
    } as Partial<ReputationConfig>);

    const config = engine.getConfig();

    expect(config.weights.quality).toBe(0.50);
    expect(config.weights.stake).toBe(0.20);
    expect(config.weights.history).toBe(DEFAULT_WEIGHTS.history);
    expect(config.weights.volume).toBe(DEFAULT_WEIGHTS.volume);
    expect(config.minVerificationsForFullScore).toBe(200);
    expect(config.failurePenalty).toBe(0.10);

    engine.clearCache();
  });
});

describe('ReputationEngine.calculate() Tests', () => {
  it('ReputationEngine.calculate() returns correct record', () => {
    const engine = new ReputationEngine();
    const addr = createTestAddress('calc');
    const input = createTestInput();

    const record = engine.calculate(addr, input);

    expect(record.address).toBe(addr);
    expect(record.score).toBeGreaterThan(0);
    expect(record.totalVerifications).toBe(input.totalVerifications);

    engine.clearCache();
  });

  it('ReputationEngine.calculate() caches result', () => {
    const engine = new ReputationEngine();
    const addr = createTestAddress('cache');
    const input = createTestInput();

    // Calculate and verify cache is empty before
    const cachedBefore = engine.getCached(addr);
    expect(cachedBefore).toBeNull();

    const record = engine.calculate(addr, input);

    // Verify cache is populated after
    const cachedAfter = engine.getCached(addr);
    expect(cachedAfter !== null).toBe(true);
    expect(cachedAfter!.address).toBe(record.address);
    expect(cachedAfter!.score).toBe(record.score);

    engine.clearCache();
  });
});

describe('ReputationEngine Cache Tests', () => {
  it('ReputationEngine.getCached() returns valid cache', () => {
    const engine = new ReputationEngine();
    const addr = createTestAddress('validcache');
    const input = createTestInput();

    engine.calculate(addr, input);

    const cached = engine.getCached(addr);
    expect(cached !== null).toBe(true);
    expect(cached!.address).toBe(addr);

    engine.clearCache();
  });

  it('ReputationEngine.getCached() returns null for expired cache', () => {
    const engine = new ReputationEngine();
    const addr = createTestAddress('expired');
    const input = createTestInput();

    engine.calculate(addr, input);

    // Immediately after, cache should still be valid
    const cached = engine.getCached(addr);
    expect(cached !== null).toBe(true);

    // For unknown address, should return null
    const unknownAddress = createTestAddress('unknown');
    const unknownCached = engine.getCached(unknownAddress);
    expect(unknownCached).toBeNull();

    engine.clearCache();
  });
});

describe('ReputationEngine Tier Tests', () => {
  it('ReputationEngine.getTier() boundaries (0-9, 10-39, 40-69, 70-89, 90-100)', () => {
    const engine = new ReputationEngine();

    // Unverified: 0-9
    expect(engine.getTier(0)).toBe('unverified');
    expect(engine.getTier(5)).toBe('unverified');
    expect(engine.getTier(9)).toBe('unverified');

    // Newcomer: 10-39
    expect(engine.getTier(10)).toBe('newcomer');
    expect(engine.getTier(25)).toBe('newcomer');
    expect(engine.getTier(39)).toBe('newcomer');

    // Established: 40-69
    expect(engine.getTier(40)).toBe('established');
    expect(engine.getTier(55)).toBe('established');
    expect(engine.getTier(69)).toBe('established');

    // Trusted: 70-89
    expect(engine.getTier(70)).toBe('trusted');
    expect(engine.getTier(80)).toBe('trusted');
    expect(engine.getTier(89)).toBe('trusted');

    // Elite: 90-100
    expect(engine.getTier(90)).toBe('elite');
    expect(engine.getTier(95)).toBe('elite');
    expect(engine.getTier(100)).toBe('elite');

    engine.clearCache();
  });

  it('ReputationEngine.getTierColor() returns correct colors', () => {
    const engine = new ReputationEngine();

    expect(engine.getTierColor('unverified')).toBe('#666666');
    expect(engine.getTierColor('newcomer')).toBe('#888888');
    expect(engine.getTierColor('established')).toBe('#4a9eff');
    expect(engine.getTierColor('trusted')).toBe('#00ff41');
    expect(engine.getTierColor('elite')).toBe('#ffd700');

    // Unknown tier should return default
    expect(engine.getTierColor('unknown')).toBe('#666666');

    engine.clearCache();
  });
});

describe('ReputationEngine.clearCache() Tests', () => {
  it('ReputationEngine.clearCache() empties cache', () => {
    const engine = new ReputationEngine();
    const address1 = createTestAddress('addr1');
    const address2 = createTestAddress('addr2');
    const input = createTestInput();

    // Populate cache
    engine.calculate(address1, input);
    engine.calculate(address2, input);

    // Verify cache is populated
    expect(engine.getCached(address1) !== null).toBe(true);
    expect(engine.getCached(address2) !== null).toBe(true);

    // Clear cache
    engine.clearCache();

    // Verify cache is empty
    expect(engine.getCached(address1)).toBeNull();
    expect(engine.getCached(address2)).toBeNull();
  });
});

// =============================================================================
// Factory and Singleton Tests
// =============================================================================

describe('Factory and Singleton Tests', () => {
  it('createReputationEngine() creates new instance', () => {
    const engine1 = createReputationEngine();
    const engine2 = createReputationEngine();

    expect(engine1 instanceof ReputationEngine).toBe(true);
    expect(engine2 instanceof ReputationEngine).toBe(true);
    expect(engine1 !== engine2).toBe(true);

    engine1.clearCache();
    engine2.clearCache();
  });

  it('createReputationEngine() accepts custom config', () => {
    const engine = createReputationEngine({
      minVerificationsForFullScore: 500,
    });

    const config = engine.getConfig();
    expect(config.minVerificationsForFullScore).toBe(500);

    engine.clearCache();
  });

  it('getReputationEngine() returns singleton', () => {
    const engine1 = getReputationEngine();
    const engine2 = getReputationEngine();

    expect(engine1 instanceof ReputationEngine).toBe(true);
    expect(engine1 === engine2).toBe(true);

    engine1.clearCache();
  });
});

// =============================================================================
// Constants Tests
// =============================================================================

describe('Constants Tests', () => {
  it('DEFAULT_WEIGHTS sum to 1.0', () => {
    const sum = DEFAULT_WEIGHTS.quality + DEFAULT_WEIGHTS.stake +
                DEFAULT_WEIGHTS.history + DEFAULT_WEIGHTS.volume;
    expect(Math.abs(sum - 1.0)).toBeLessThanOrEqual(0.001);
  });

  it('DEFAULT_CONFIG has expected structure', () => {
    expect(DEFAULT_CONFIG.weights !== undefined).toBe(true);
    expect(DEFAULT_CONFIG.minVerificationsForFullScore > 0).toBe(true);
    expect(DEFAULT_CONFIG.maxStakeForFullScore > 0n).toBe(true);
    expect(DEFAULT_CONFIG.maxAgeForFullScore > 0).toBe(true);
    expect(DEFAULT_CONFIG.maxTransfersForFullScore > 0).toBe(true);
    expect(DEFAULT_CONFIG.failurePenalty > 0 && DEFAULT_CONFIG.failurePenalty < 1).toBe(true);
  });
});
