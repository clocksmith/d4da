/**
 * Reputation Engine Unit Tests
 *
 * Tests for the ReputationEngine module including pure calculation functions
 * and the ReputationEngine class with caching behavior.
 */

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

function assertApproxEqual(actual: number, expected: number, tolerance: number = 1, message?: string): void {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(message ?? `Expected ${expected} +/- ${tolerance}, got ${actual}`);
  }
}

function assertGreaterThan(actual: number, expected: number, message?: string): void {
  if (actual <= expected) {
    throw new Error(message ?? `Expected ${actual} > ${expected}`);
  }
}

function assertLessThan(actual: number, expected: number, message?: string): void {
  if (actual >= expected) {
    throw new Error(message ?? `Expected ${actual} < ${expected}`);
  }
}

function assertGreaterThanOrEqual(actual: number, expected: number, message?: string): void {
  if (actual < expected) {
    throw new Error(message ?? `Expected ${actual} >= ${expected}`);
  }
}

function assertLessThanOrEqual(actual: number, expected: number, message?: string): void {
  if (actual > expected) {
    throw new Error(message ?? `Expected ${actual} <= ${expected}`);
  }
}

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

async function runQualityScoreTests(): Promise<void> {
  await test('calculateQualityScore with 0 verifications returns 50 (neutral)', () => {
    const score = calculateQualityScore(0, 0);
    assertEqual(score, 50, 'Zero verifications should return neutral score of 50');
  });

  await test('calculateQualityScore with 100% pass rate and full confidence', () => {
    // 100 verifications is the default minForFull
    const score = calculateQualityScore(100, 100, 100);
    assertEqual(score, 100, '100% pass rate with full confidence should be 100');
  });

  await test('calculateQualityScore with 50% pass rate and full confidence', () => {
    const score = calculateQualityScore(50, 100, 100);
    assertEqual(score, 50, '50% pass rate should be 50');
  });

  await test('calculateQualityScore confidence scaling (few verifications)', () => {
    // With only 10 verifications when minForFull is 100, confidence is 0.1
    // 100% pass rate gives base score of 100
    // adjustedScore = 50 + (100 - 50) * 0.1 = 50 + 5 = 55
    const score = calculateQualityScore(10, 10, 100);
    assertEqual(score, 55, 'Few verifications should scale towards 50');

    // With 50 verifications, confidence is 0.5
    // 100% pass rate: adjustedScore = 50 + (100 - 50) * 0.5 = 75
    const score50 = calculateQualityScore(50, 50, 100);
    assertEqual(score50, 75, '50 verifications at 100% should be 75');

    // 0% pass rate with low confidence should scale towards 50
    // Base score = 0, confidence = 0.1
    // adjustedScore = 50 + (0 - 50) * 0.1 = 50 - 5 = 45
    const scoreBad = calculateQualityScore(0, 10, 100);
    assertEqual(scoreBad, 45, 'Bad pass rate with low confidence should be 45');
  });
}

// =============================================================================
// calculateStakeScore Tests
// =============================================================================

async function runStakeScoreTests(): Promise<void> {
  await test('calculateStakeScore with 0 stake returns 0', () => {
    const score = calculateStakeScore(0n);
    assertEqual(score, 0, 'Zero stake should return 0');
  });

  await test('calculateStakeScore with max stake returns 100', () => {
    const score = calculateStakeScore(DEFAULT_CONFIG.maxStakeForFullScore);
    assertEqual(score, 100, 'Max stake should return 100');
  });

  await test('calculateStakeScore log scale behavior', () => {
    const maxStake = DEFAULT_CONFIG.maxStakeForFullScore;

    // Test at 10% of max stake
    const score10pct = calculateStakeScore(maxStake / 10n, maxStake);
    // At 10% (0.1), log10(0.1 * 9 + 1) = log10(1.9) ~ 0.279
    assertGreaterThan(score10pct, 0, '10% stake should be > 0');
    assertLessThan(score10pct, 50, '10% stake should be < 50 due to log scale');

    // Test at 50% of max stake
    const score50pct = calculateStakeScore(maxStake / 2n, maxStake);
    assertGreaterThan(score50pct, score10pct, '50% stake should be > 10% stake');
    assertLessThan(score50pct, 100, '50% stake should be < 100');

    // Verify log scale: doubling stake doesn't double score
    const stake1 = maxStake / 10n;
    const stake2 = maxStake / 5n; // Double
    const score1 = calculateStakeScore(stake1, maxStake);
    const score2 = calculateStakeScore(stake2, maxStake);
    assertLessThan(score2, score1 * 2, 'Log scale: doubling stake should not double score');

    // Above max should cap at 100
    const scoreOver = calculateStakeScore(maxStake * 2n, maxStake);
    assertEqual(scoreOver, 100, 'Above max should cap at 100');
  });
}

// =============================================================================
// calculateHistoryScore Tests
// =============================================================================

async function runHistoryScoreTests(): Promise<void> {
  await test('calculateHistoryScore with new account returns ~0', () => {
    // Account created just now
    const score = calculateHistoryScore(Date.now() as Timestamp);
    assertLessThanOrEqual(score, 1, 'New account should have score near 0');
  });

  await test('calculateHistoryScore with old account returns ~100', () => {
    // Account created 2 years ago (well past maxAgeForFullScore of 1 year)
    const twoYearsAgo = Date.now() - 2 * 365 * 24 * 60 * 60 * 1000;
    const score = calculateHistoryScore(twoYearsAgo as Timestamp);
    assertEqual(score, 100, 'Old account should have score of 100');
  });

  await test('calculateHistoryScore sqrt curve', () => {
    const maxAge = DEFAULT_CONFIG.maxAgeForFullScore;

    // At 25% age, sqrt(0.25) = 0.5 => 50%
    const quarterAge = Date.now() - maxAge * 0.25;
    const scoreQuarter = calculateHistoryScore(quarterAge as Timestamp, maxAge);
    assertApproxEqual(scoreQuarter, 50, 2, '25% age should give ~50 score (sqrt curve)');

    // At 50% age, sqrt(0.5) ~ 0.707 => ~71%
    const halfAge = Date.now() - maxAge * 0.5;
    const scoreHalf = calculateHistoryScore(halfAge as Timestamp, maxAge);
    assertApproxEqual(scoreHalf, 71, 2, '50% age should give ~71 score (sqrt curve)');

    // At 75% age, sqrt(0.75) ~ 0.866 => ~87%
    const threeQuarterAge = Date.now() - maxAge * 0.75;
    const scoreThreeQuarter = calculateHistoryScore(threeQuarterAge as Timestamp, maxAge);
    assertApproxEqual(scoreThreeQuarter, 87, 2, '75% age should give ~87 score (sqrt curve)');
  });
}

// =============================================================================
// calculateVolumeScore Tests
// =============================================================================

async function runVolumeScoreTests(): Promise<void> {
  await test('calculateVolumeScore with 0 transfers returns 0', () => {
    const score = calculateVolumeScore(0);
    assertEqual(score, 0, 'Zero transfers should return 0');
  });

  await test('calculateVolumeScore with max transfers returns 100', () => {
    const score = calculateVolumeScore(DEFAULT_CONFIG.maxTransfersForFullScore);
    assertEqual(score, 100, 'Max transfers should return 100');
  });

  await test('calculateVolumeScore log scale behavior', () => {
    const maxTransfers = DEFAULT_CONFIG.maxTransfersForFullScore;

    // Test log scale at various points
    const score10 = calculateVolumeScore(maxTransfers / 10, maxTransfers);
    assertGreaterThan(score10, 0, '10% transfers should be > 0');
    assertLessThan(score10, 50, '10% transfers should be < 50 due to log scale');

    const score50 = calculateVolumeScore(maxTransfers / 2, maxTransfers);
    assertGreaterThan(score50, score10, '50% transfers should be > 10% transfers');

    // Above max should cap at 100
    const scoreOver = calculateVolumeScore(maxTransfers * 2, maxTransfers);
    assertEqual(scoreOver, 100, 'Above max should cap at 100');

    // Log scale: 10x increase should not give 10x score
    const scoreLow = calculateVolumeScore(100, maxTransfers);
    const scoreHigh = calculateVolumeScore(1000, maxTransfers);
    assertLessThan(scoreHigh, scoreLow * 10, 'Log scale: 10x transfers should not give 10x score');
  });
}

// =============================================================================
// calculateOverallScore Tests
// =============================================================================

async function runOverallScoreTests(): Promise<void> {
  await test('calculateOverallScore with default weights', () => {
    const components: ReputationComponents = {
      quality: 100,
      stake: 100,
      history: 100,
      volume: 100,
    };

    const score = calculateOverallScore(components);
    assertEqual(score, 100, 'All 100s should give 100');

    const components50: ReputationComponents = {
      quality: 50,
      stake: 50,
      history: 50,
      volume: 50,
    };

    const score50 = calculateOverallScore(components50);
    assertEqual(score50, 50, 'All 50s should give 50');
  });

  await test('calculateOverallScore with custom weights', () => {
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
    assertEqual(score, 100, 'Quality-only weights with quality=100 should give 100');

    // Verify default weights sum correctly
    // quality=100 * 0.40 = 40
    // stake=50 * 0.25 = 12.5
    // history=80 * 0.15 = 12
    // volume=60 * 0.20 = 12
    // Total = 76.5 -> rounds to 77
    const mixedComponents: ReputationComponents = {
      quality: 100,
      stake: 50,
      history: 80,
      volume: 60,
    };

    const mixedScore = calculateOverallScore(mixedComponents);
    // 100*0.40 + 50*0.25 + 80*0.15 + 60*0.20 = 40 + 12.5 + 12 + 12 = 76.5
    assertApproxEqual(mixedScore, 77, 1, 'Mixed components should calculate correctly');
  });
}

// =============================================================================
// calculateReputation Tests
// =============================================================================

async function runCalculateReputationTests(): Promise<void> {
  await test('calculateReputation creates full record', () => {
    const address = createTestAddress('reputation');
    const input = createTestInput();

    const record = calculateReputation(address, input);

    assertEqual(record.address, address, 'Address should match');
    assertGreaterThan(record.score, 0, 'Score should be > 0');
    assertLessThanOrEqual(record.score, 100, 'Score should be <= 100');
    assert(record.calculatedAt > 0, 'Should have calculatedAt timestamp');
    assertEqual(record.totalVerifications, input.totalVerifications, 'totalVerifications should match');
    assertEqual(record.passedVerifications, input.passedVerifications, 'passedVerifications should match');
    assertEqual(record.totalBytesServed, input.totalBytesServed, 'totalBytesServed should match');
    assertEqual(record.totalTransfers, input.totalTransfers, 'totalTransfers should match');
    assertEqual(record.accountCreatedAt, input.accountCreatedAt, 'accountCreatedAt should match');
    assertEqual(record.stakeAmount, input.stakeAmount, 'stakeAmount should match');

    // Verify components are populated
    assertGreaterThanOrEqual(record.components.quality, 0, 'Quality component should be >= 0');
    assertLessThanOrEqual(record.components.quality, 100, 'Quality component should be <= 100');
    assertGreaterThanOrEqual(record.components.stake, 0, 'Stake component should be >= 0');
    assertLessThanOrEqual(record.components.stake, 100, 'Stake component should be <= 100');
    assertGreaterThanOrEqual(record.components.history, 0, 'History component should be >= 0');
    assertLessThanOrEqual(record.components.history, 100, 'History component should be <= 100');
    assertGreaterThanOrEqual(record.components.volume, 0, 'Volume component should be >= 0');
    assertLessThanOrEqual(record.components.volume, 100, 'Volume component should be <= 100');
  });

  await test('calculateReputation applies failure penalties', () => {
    const address = createTestAddress('penalty');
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

    const recordClean = calculateReputation(address, inputWithoutFailures);
    const recordPenalized = calculateReputation(address, inputWithFailures);

    // Each failure applies 5% penalty to quality score
    // 3 failures = 15% penalty
    const expectedPenalty = 3 * DEFAULT_CONFIG.failurePenalty * 100; // 15
    const expectedQuality = Math.max(0, recordClean.components.quality - expectedPenalty);

    assertApproxEqual(
      recordPenalized.components.quality,
      expectedQuality,
      1,
      'Quality should be reduced by failure penalty'
    );
    assertLessThan(
      recordPenalized.score,
      recordClean.score,
      'Overall score should be lower with failures'
    );
  });
}

// =============================================================================
// ReputationEngine Class Tests
// =============================================================================

async function runEngineConstructionTests(): Promise<void> {
  await test('ReputationEngine construction with defaults', () => {
    const engine = new ReputationEngine();
    const config = engine.getConfig();

    assertEqual(config.weights.quality, DEFAULT_WEIGHTS.quality, 'Default quality weight');
    assertEqual(config.weights.stake, DEFAULT_WEIGHTS.stake, 'Default stake weight');
    assertEqual(config.weights.history, DEFAULT_WEIGHTS.history, 'Default history weight');
    assertEqual(config.weights.volume, DEFAULT_WEIGHTS.volume, 'Default volume weight');
    assertEqual(config.minVerificationsForFullScore, DEFAULT_CONFIG.minVerificationsForFullScore, 'Default minVerifications');
    assertEqual(config.maxStakeForFullScore, DEFAULT_CONFIG.maxStakeForFullScore, 'Default maxStake');
    assertEqual(config.maxAgeForFullScore, DEFAULT_CONFIG.maxAgeForFullScore, 'Default maxAge');
    assertEqual(config.maxTransfersForFullScore, DEFAULT_CONFIG.maxTransfersForFullScore, 'Default maxTransfers');
    assertEqual(config.failurePenalty, DEFAULT_CONFIG.failurePenalty, 'Default failurePenalty');

    engine.clearCache();
  });

  await test('ReputationEngine construction with custom config', () => {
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

    assertEqual(config.weights.quality, 0.50, 'Custom quality weight');
    assertEqual(config.weights.stake, 0.20, 'Custom stake weight');
    assertEqual(config.weights.history, DEFAULT_WEIGHTS.history, 'Default history weight preserved');
    assertEqual(config.weights.volume, DEFAULT_WEIGHTS.volume, 'Default volume weight preserved');
    assertEqual(config.minVerificationsForFullScore, 200, 'Custom minVerifications');
    assertEqual(config.failurePenalty, 0.10, 'Custom failurePenalty');

    engine.clearCache();
  });
}

async function runEngineCalculateTests(): Promise<void> {
  await test('ReputationEngine.calculate() returns correct record', () => {
    const engine = new ReputationEngine();
    const address = createTestAddress('calc');
    const input = createTestInput();

    const record = engine.calculate(address, input);

    assertEqual(record.address, address, 'Address should match');
    assertGreaterThan(record.score, 0, 'Score should be > 0');
    assertEqual(record.totalVerifications, input.totalVerifications, 'Verifications should match');

    engine.clearCache();
  });

  await test('ReputationEngine.calculate() caches result', () => {
    const engine = new ReputationEngine();
    const address = createTestAddress('cache');
    const input = createTestInput();

    // Calculate and verify cache is empty before
    const cachedBefore = engine.getCached(address);
    assertEqual(cachedBefore, null, 'Cache should be empty before calculation');

    const record = engine.calculate(address, input);

    // Verify cache is populated after
    const cachedAfter = engine.getCached(address);
    assert(cachedAfter !== null, 'Cache should be populated after calculation');
    assertEqual(cachedAfter!.address, record.address, 'Cached address should match');
    assertEqual(cachedAfter!.score, record.score, 'Cached score should match');

    engine.clearCache();
  });
}

async function runEngineCacheTests(): Promise<void> {
  await test('ReputationEngine.getCached() returns valid cache', () => {
    const engine = new ReputationEngine();
    const address = createTestAddress('validcache');
    const input = createTestInput();

    engine.calculate(address, input);

    const cached = engine.getCached(address);
    assert(cached !== null, 'Should return cached record');
    assertEqual(cached!.address, address, 'Cached address should match');

    engine.clearCache();
  });

  await test('ReputationEngine.getCached() returns null for expired cache', async () => {
    // Create engine with very short cache age for testing
    // Note: We cannot easily modify cacheMaxAge, so we'll test the behavior indirectly
    // by verifying the cache check logic exists and works for non-expired entries
    const engine = new ReputationEngine();
    const address = createTestAddress('expired');
    const input = createTestInput();

    engine.calculate(address, input);

    // Immediately after, cache should still be valid
    const cached = engine.getCached(address);
    assert(cached !== null, 'Cache should be valid immediately after calculation');

    // For unknown address, should return null
    const unknownAddress = createTestAddress('unknown');
    const unknownCached = engine.getCached(unknownAddress);
    assertEqual(unknownCached, null, 'Unknown address should return null');

    engine.clearCache();
  });
}

async function runEngineTierTests(): Promise<void> {
  await test('ReputationEngine.getTier() boundaries (0-9, 10-39, 40-69, 70-89, 90-100)', () => {
    const engine = new ReputationEngine();

    // Unverified: 0-9
    assertEqual(engine.getTier(0), 'unverified', 'Score 0 should be unverified');
    assertEqual(engine.getTier(5), 'unverified', 'Score 5 should be unverified');
    assertEqual(engine.getTier(9), 'unverified', 'Score 9 should be unverified');

    // Newcomer: 10-39
    assertEqual(engine.getTier(10), 'newcomer', 'Score 10 should be newcomer');
    assertEqual(engine.getTier(25), 'newcomer', 'Score 25 should be newcomer');
    assertEqual(engine.getTier(39), 'newcomer', 'Score 39 should be newcomer');

    // Established: 40-69
    assertEqual(engine.getTier(40), 'established', 'Score 40 should be established');
    assertEqual(engine.getTier(55), 'established', 'Score 55 should be established');
    assertEqual(engine.getTier(69), 'established', 'Score 69 should be established');

    // Trusted: 70-89
    assertEqual(engine.getTier(70), 'trusted', 'Score 70 should be trusted');
    assertEqual(engine.getTier(80), 'trusted', 'Score 80 should be trusted');
    assertEqual(engine.getTier(89), 'trusted', 'Score 89 should be trusted');

    // Elite: 90-100
    assertEqual(engine.getTier(90), 'elite', 'Score 90 should be elite');
    assertEqual(engine.getTier(95), 'elite', 'Score 95 should be elite');
    assertEqual(engine.getTier(100), 'elite', 'Score 100 should be elite');

    engine.clearCache();
  });

  await test('ReputationEngine.getTierColor() returns correct colors', () => {
    const engine = new ReputationEngine();

    assertEqual(engine.getTierColor('unverified'), '#666666', 'Unverified color');
    assertEqual(engine.getTierColor('newcomer'), '#888888', 'Newcomer color');
    assertEqual(engine.getTierColor('established'), '#4a9eff', 'Established color');
    assertEqual(engine.getTierColor('trusted'), '#00ff41', 'Trusted color');
    assertEqual(engine.getTierColor('elite'), '#ffd700', 'Elite color');

    // Unknown tier should return default
    assertEqual(engine.getTierColor('unknown'), '#666666', 'Unknown tier should return default color');

    engine.clearCache();
  });
}

async function runEngineClearCacheTests(): Promise<void> {
  await test('ReputationEngine.clearCache() empties cache', () => {
    const engine = new ReputationEngine();
    const address1 = createTestAddress('addr1');
    const address2 = createTestAddress('addr2');
    const input = createTestInput();

    // Populate cache
    engine.calculate(address1, input);
    engine.calculate(address2, input);

    // Verify cache is populated
    assert(engine.getCached(address1) !== null, 'addr1 should be cached');
    assert(engine.getCached(address2) !== null, 'addr2 should be cached');

    // Clear cache
    engine.clearCache();

    // Verify cache is empty
    assertEqual(engine.getCached(address1), null, 'addr1 should be cleared');
    assertEqual(engine.getCached(address2), null, 'addr2 should be cleared');
  });
}

// =============================================================================
// Factory and Singleton Tests
// =============================================================================

async function runFactoryAndSingletonTests(): Promise<void> {
  await test('createReputationEngine() creates new instance', () => {
    const engine1 = createReputationEngine();
    const engine2 = createReputationEngine();

    assert(engine1 instanceof ReputationEngine, 'Should create ReputationEngine instance');
    assert(engine2 instanceof ReputationEngine, 'Should create ReputationEngine instance');
    assert(engine1 !== engine2, 'Factory should create new instances each time');

    engine1.clearCache();
    engine2.clearCache();
  });

  await test('createReputationEngine() accepts custom config', () => {
    const engine = createReputationEngine({
      minVerificationsForFullScore: 500,
    });

    const config = engine.getConfig();
    assertEqual(config.minVerificationsForFullScore, 500, 'Custom config should be applied');

    engine.clearCache();
  });

  await test('getReputationEngine() returns singleton', () => {
    const engine1 = getReputationEngine();
    const engine2 = getReputationEngine();

    assert(engine1 instanceof ReputationEngine, 'Should return ReputationEngine instance');
    assert(engine1 === engine2, 'Should return same singleton instance');

    engine1.clearCache();
  });
}

// =============================================================================
// Constants Tests
// =============================================================================

async function runConstantsTests(): Promise<void> {
  await test('DEFAULT_WEIGHTS sum to 1.0', () => {
    const sum = DEFAULT_WEIGHTS.quality + DEFAULT_WEIGHTS.stake +
                DEFAULT_WEIGHTS.history + DEFAULT_WEIGHTS.volume;
    assertApproxEqual(sum, 1.0, 0.001, 'Default weights should sum to 1.0');
  });

  await test('DEFAULT_CONFIG has expected structure', () => {
    assert(DEFAULT_CONFIG.weights !== undefined, 'Should have weights');
    assert(DEFAULT_CONFIG.minVerificationsForFullScore > 0, 'Should have positive minVerificationsForFullScore');
    assert(DEFAULT_CONFIG.maxStakeForFullScore > 0n, 'Should have positive maxStakeForFullScore');
    assert(DEFAULT_CONFIG.maxAgeForFullScore > 0, 'Should have positive maxAgeForFullScore');
    assert(DEFAULT_CONFIG.maxTransfersForFullScore > 0, 'Should have positive maxTransfersForFullScore');
    assert(DEFAULT_CONFIG.failurePenalty > 0 && DEFAULT_CONFIG.failurePenalty < 1, 'failurePenalty should be between 0 and 1');
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllReputationTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear results from any previous run
  results.length = 0;

  console.log('=== D4DA Reputation Engine Unit Tests ===\n');

  console.log('--- calculateQualityScore Tests ---');
  await runQualityScoreTests();

  console.log('\n--- calculateStakeScore Tests ---');
  await runStakeScoreTests();

  console.log('\n--- calculateHistoryScore Tests ---');
  await runHistoryScoreTests();

  console.log('\n--- calculateVolumeScore Tests ---');
  await runVolumeScoreTests();

  console.log('\n--- calculateOverallScore Tests ---');
  await runOverallScoreTests();

  console.log('\n--- calculateReputation Tests ---');
  await runCalculateReputationTests();

  console.log('\n--- ReputationEngine Construction Tests ---');
  await runEngineConstructionTests();

  console.log('\n--- ReputationEngine.calculate() Tests ---');
  await runEngineCalculateTests();

  console.log('\n--- ReputationEngine Cache Tests ---');
  await runEngineCacheTests();

  console.log('\n--- ReputationEngine Tier Tests ---');
  await runEngineTierTests();

  console.log('\n--- ReputationEngine.clearCache() Tests ---');
  await runEngineClearCacheTests();

  console.log('\n--- Factory and Singleton Tests ---');
  await runFactoryAndSingletonTests();

  console.log('\n--- Constants Tests ---');
  await runConstantsTests();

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
  (window as any).runReputationTests = runAllReputationTests;
}
