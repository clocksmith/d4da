/**
 * Staking Unit Tests
 *
 * Tests for the ValidatorRegistry and slashing implementation.
 * These are pure unit tests that test the staking module in isolation
 * without requiring network communication or blockchain interaction.
 */

import type { Address, Hash, FeedId, Timestamp } from '../../catalog/types';
import type { TransferReceipt } from '../../catalog/types';
import {
  createValidatorRegistry,
  InMemoryValidatorRegistry,
  SLASH_PERCENTAGES,
  DEFAULT_SEVERITY,
  DEFAULT_STAKING_CONFIG,
  detectInvalidDataSlash,
  detectUnavailableContentSlash,
  detectConflictingAttestationSlash,
  detectInvalidReceiptSlash,
  createSlashingConditions,
  verifyReceiptForSlashing,
  type SlashingConditions,
  type SlashingSeverity,
  type SlashingReason,
  type StakingConfig,
} from '../staking';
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

function assertGreaterThan(actual: number | bigint, expected: number | bigint, message?: string): void {
  if (actual <= expected) {
    throw new Error(message ?? `Expected ${actual} > ${expected}`);
  }
}

function assertLessThan(actual: number | bigint, expected: number | bigint, message?: string): void {
  if (actual >= expected) {
    throw new Error(message ?? `Expected ${actual} < ${expected}`);
  }
}

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestAddress(suffix: string = ''): Address {
  const base = suffix || Math.random().toString(36).substring(2, 10);
  // Create a valid Ethereum address format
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

function createTestFeedId(): FeedId {
  // UUID v4 format
  const s = () => Math.random().toString(16).substring(2, 6);
  return `${s()}${s()}-${s()}-4${s().substring(1)}-${['8', '9', 'a', 'b'][Math.floor(Math.random() * 4)]}${s().substring(1)}-${s()}${s()}${s()}` as FeedId;
}

function createTestTimestamp(offsetMs: number = 0): Timestamp {
  return (Date.now() + offsetMs) as Timestamp;
}

function createTestReceipt(overrides: Partial<TransferReceipt> = {}): TransferReceipt {
  return {
    id: crypto.randomUUID(),
    dataHash: createTestHash('data'),
    feedId: createTestFeedId(),
    from: createTestAddress('from'),
    to: createTestAddress('to'),
    sizeBytes: 1024,
    timestamp: createTestTimestamp(),
    signature: 'sig123' as any,
    settled: false,
    ...overrides,
  };
}

// =============================================================================
// Factory Function Tests
// =============================================================================

async function runFactoryTests(): Promise<void> {
  await test('createValidatorRegistry() creates registry instance', () => {
    const registry = createValidatorRegistry();

    assert(registry instanceof InMemoryValidatorRegistry, 'Should be InMemoryValidatorRegistry instance');

    registry.clear();
  });

  await test('createValidatorRegistry() accepts custom config', async () => {
    const customMinStake = 500000000000000000n; // 0.5 ETH
    const registry = createValidatorRegistry({
      minimumStake: customMinStake,
      unbondingPeriod: 86400000, // 1 day
    });

    const minStakeResult = await registry.getMinimumStake();
    assert(isOk(minStakeResult), 'getMinimumStake should succeed');
    if (isOk(minStakeResult)) {
      assertEqual(minStakeResult.value, customMinStake);
    }

    registry.clear();
  });

  await test('InMemoryValidatorRegistry constructor uses default config', async () => {
    const registry = new InMemoryValidatorRegistry();

    const minStakeResult = await registry.getMinimumStake();
    assert(isOk(minStakeResult), 'getMinimumStake should succeed');
    if (isOk(minStakeResult)) {
      assertEqual(minStakeResult.value, DEFAULT_STAKING_CONFIG.minimumStake);
    }

    registry.clear();
  });

  await test('createSlashingConditions() creates conditions with default severity', () => {
    const conditions = createSlashingConditions('invalid_data', {
      type: 'hash_mismatch',
      expected: 'hash1',
      actual: 'hash2',
    });

    assertEqual(conditions.reason, 'invalid_data');
    assertEqual(conditions.severity, DEFAULT_SEVERITY.invalid_data);
    assertEqual(conditions.evidence.type, 'hash_mismatch');
    assert(conditions.timestamp > 0, 'Should have timestamp');
  });

  await test('createSlashingConditions() accepts custom severity', () => {
    const conditions = createSlashingConditions(
      'unavailable_content',
      { type: 'timeout' },
      'critical'
    );

    assertEqual(conditions.reason, 'unavailable_content');
    assertEqual(conditions.severity, 'critical');
  });
}

// =============================================================================
// Validator Registration Tests
// =============================================================================

async function runRegistrationTests(): Promise<void> {
  await test('register() creates new validator with valid stake', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator1');
    const stakeAmount = DEFAULT_STAKING_CONFIG.minimumStake;

    const result = await registry.register(address, { amount: stakeAmount });

    assert(isOk(result), 'Registration should succeed');
    if (isOk(result)) {
      assertEqual(result.value.address, address);
      assertEqual(result.value.stakeAmount, stakeAmount);
      assertEqual(result.value.status, 'active');
      assertEqual(result.value.totalSlashed, 0n);
      assertEqual(result.value.slashingHistory.length, 0);
    }

    registry.clear();
  });

  await test('register() fails with insufficient stake', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator2');
    const insufficientStake = DEFAULT_STAKING_CONFIG.minimumStake - 1n;

    const result = await registry.register(address, { amount: insufficientStake });

    assert(isErr(result), 'Registration should fail');
    if (isErr(result)) {
      assertEqual(result.error.code, 'INSUFFICIENT_STAKE');
    }

    registry.clear();
  });

  await test('register() fails for already registered validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator3');
    const stakeAmount = DEFAULT_STAKING_CONFIG.minimumStake;

    await registry.register(address, { amount: stakeAmount });
    const result = await registry.register(address, { amount: stakeAmount });

    assert(isErr(result), 'Second registration should fail');
    if (isErr(result)) {
      assertEqual(result.error.code, 'ALREADY_REGISTERED');
    }

    registry.clear();
  });

  await test('register() stores assigned feeds', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator4');
    const feed1 = createTestFeedId();
    const feed2 = createTestFeedId();

    const result = await registry.register(address, {
      amount: DEFAULT_STAKING_CONFIG.minimumStake,
      feeds: [feed1, feed2],
    });

    assert(isOk(result), 'Registration should succeed');
    if (isOk(result)) {
      assertEqual(result.value.assignedFeeds?.length, 2);
      assert(result.value.assignedFeeds?.includes(feed1) === true, 'Should include feed1');
      assert(result.value.assignedFeeds?.includes(feed2) === true, 'Should include feed2');
    }

    registry.clear();
  });

  await test('register() stores metadata', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator5');
    const metadata = { name: 'Test Validator', url: 'https://example.com' };

    const result = await registry.register(address, {
      amount: DEFAULT_STAKING_CONFIG.minimumStake,
      metadata,
    });

    assert(isOk(result), 'Registration should succeed');
    if (isOk(result)) {
      assertEqual(result.value.metadata?.name, 'Test Validator');
      assertEqual(result.value.metadata?.url, 'https://example.com');
    }

    registry.clear();
  });
}

// =============================================================================
// Staking and Unstaking Tests
// =============================================================================

async function runStakingTests(): Promise<void> {
  await test('stake() adds to existing validator stake', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('staker1');
    const initialStake = DEFAULT_STAKING_CONFIG.minimumStake;
    const additionalStake = 50000000000000000n; // 0.05 ETH

    await registry.register(address, { amount: initialStake });
    const result = await registry.stake(address, additionalStake);

    assert(isOk(result), 'Stake should succeed');
    if (isOk(result)) {
      assertEqual(result.value.stakeAmount, initialStake + additionalStake);
    }

    registry.clear();
  });

  await test('stake() fails for unregistered validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unknown');

    const result = await registry.stake(address, 1000000000000000000n);

    assert(isErr(result), 'Stake should fail');
    if (isErr(result)) {
      assertEqual(result.error.code, 'NOT_FOUND');
    }

    registry.clear();
  });

  await test('stake() fails for ejected validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('ejected');

    // Register and then slash with critical severity to eject
    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });
    await registry.slash(address, createSlashingConditions('collusion', { type: 'other' }, 'critical'));

    const result = await registry.stake(address, 1000000000000000000n);

    assert(isErr(result), 'Stake should fail for ejected validator');
    if (isErr(result)) {
      assertEqual(result.error.code, 'EJECTED');
    }

    registry.clear();
  });

  await test('stake() reactivates jailed validator meeting minimum', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('jailed');
    const minStake = DEFAULT_STAKING_CONFIG.minimumStake;

    // Register with minimum stake
    await registry.register(address, { amount: minStake });

    // Unstake to below minimum (will jail)
    await registry.unstake(address, { amount: minStake / 2n });

    // Verify jailed status
    let validatorResult = await registry.getValidator(address);
    assert(isOk(validatorResult) && validatorResult.value?.status === 'jailed', 'Should be jailed');

    // Stake enough to meet minimum
    const result = await registry.stake(address, minStake);

    assert(isOk(result), 'Stake should succeed');
    if (isOk(result)) {
      assertEqual(result.value.status, 'active');
    }

    registry.clear();
  });

  await test('unstake() reduces validator stake', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unstaker1');
    const initialStake = DEFAULT_STAKING_CONFIG.minimumStake * 2n;
    const unstakeAmount = DEFAULT_STAKING_CONFIG.minimumStake / 2n;

    await registry.register(address, { amount: initialStake });
    const result = await registry.unstake(address, { amount: unstakeAmount });

    assert(isOk(result), 'Unstake should succeed');
    if (isOk(result)) {
      assertEqual(result.value.stakeAmount, initialStake - unstakeAmount);
      assertEqual(result.value.status, 'active'); // Still above minimum
    }

    registry.clear();
  });

  await test('unstake() fails for unregistered validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unknown2');

    const result = await registry.unstake(address, { amount: 1n });

    assert(isErr(result), 'Unstake should fail');
    if (isErr(result)) {
      assertEqual(result.error.code, 'NOT_FOUND');
    }

    registry.clear();
  });

  await test('unstake() fails if amount exceeds stake', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unstaker2');
    const initialStake = DEFAULT_STAKING_CONFIG.minimumStake;

    await registry.register(address, { amount: initialStake });
    const result = await registry.unstake(address, { amount: initialStake + 1n });

    assert(isErr(result), 'Unstake should fail');
    if (isErr(result)) {
      assertEqual(result.error.code, 'INSUFFICIENT_STAKE');
    }

    registry.clear();
  });

  await test('unstake() jails validator when below minimum', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unstaker3');
    const initialStake = DEFAULT_STAKING_CONFIG.minimumStake;

    await registry.register(address, { amount: initialStake });
    const result = await registry.unstake(address, { amount: initialStake / 2n + 1n });

    assert(isOk(result), 'Unstake should succeed');
    if (isOk(result)) {
      assertEqual(result.value.status, 'jailed');
    }

    registry.clear();
  });
}

// =============================================================================
// Slashing Tests
// =============================================================================

async function runSlashingTests(): Promise<void> {
  await test('slash() applies minor severity correctly (1%)', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('slash1');
    const initialStake = 1000000000000000000n; // 1 ETH

    await registry.register(address, { amount: initialStake });

    const conditions = createSlashingConditions('prolonged_unavailability', { type: 'timeout' }, 'minor');
    const result = await registry.slash(address, conditions);

    assert(isOk(result), 'Slash should succeed');
    if (isOk(result)) {
      const expectedSlash = initialStake / 100n; // 1%
      assertEqual(result.value.amount, expectedSlash);
    }

    const validatorResult = await registry.getValidator(address);
    if (isOk(validatorResult) && validatorResult.value) {
      const expectedRemaining = initialStake - initialStake / 100n;
      assertEqual(validatorResult.value.stakeAmount, expectedRemaining);
      assertEqual(validatorResult.value.status, 'slashed');
    }

    registry.clear();
  });

  await test('slash() applies moderate severity correctly (5%)', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('slash2');
    const initialStake = 1000000000000000000n; // 1 ETH

    await registry.register(address, { amount: initialStake });

    const conditions = createSlashingConditions('unavailable_content', { type: 'timeout' }, 'moderate');
    const result = await registry.slash(address, conditions);

    assert(isOk(result), 'Slash should succeed');
    if (isOk(result)) {
      const expectedSlash = (initialStake * 5n) / 100n; // 5%
      assertEqual(result.value.amount, expectedSlash);
    }

    registry.clear();
  });

  await test('slash() applies severe severity correctly (25%)', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('slash3');
    const initialStake = 1000000000000000000n; // 1 ETH

    await registry.register(address, { amount: initialStake });

    const conditions = createSlashingConditions('invalid_data', { type: 'hash_mismatch' }, 'severe');
    const result = await registry.slash(address, conditions);

    assert(isOk(result), 'Slash should succeed');
    if (isOk(result)) {
      const expectedSlash = (initialStake * 25n) / 100n; // 25%
      assertEqual(result.value.amount, expectedSlash);
    }

    registry.clear();
  });

  await test('slash() applies critical severity and ejects (100%)', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('slash4');
    const initialStake = DEFAULT_STAKING_CONFIG.minimumStake;

    await registry.register(address, { amount: initialStake });

    const conditions = createSlashingConditions('collusion', { type: 'other' }, 'critical');
    const result = await registry.slash(address, conditions);

    assert(isOk(result), 'Slash should succeed');
    if (isOk(result)) {
      assertEqual(result.value.amount, initialStake); // 100%
    }

    const validatorResult = await registry.getValidator(address);
    if (isOk(validatorResult) && validatorResult.value) {
      assertEqual(validatorResult.value.stakeAmount, 0n);
      assertEqual(validatorResult.value.status, 'ejected');
    }

    registry.clear();
  });

  await test('slash() fails for unregistered validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unknown3');

    const conditions = createSlashingConditions('invalid_data', { type: 'hash_mismatch' });
    const result = await registry.slash(address, conditions);

    assert(isErr(result), 'Slash should fail');
    if (isErr(result)) {
      assertEqual(result.error.code, 'NOT_FOUND');
    }

    registry.clear();
  });

  await test('slash() fails when slashing is disabled', async () => {
    const registry = createValidatorRegistry({ slashingEnabled: false });
    const address = createTestAddress('slash5');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    const conditions = createSlashingConditions('invalid_data', { type: 'hash_mismatch' });
    const result = await registry.slash(address, conditions);

    assert(isErr(result), 'Slash should fail when disabled');
    if (isErr(result)) {
      assertEqual(result.error.code, 'SLASHING_DISABLED');
    }

    registry.clear();
  });

  await test('slash() records slashing history', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('slash6');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake * 10n });

    // Apply multiple slashes
    await registry.slash(address, createSlashingConditions('unavailable_content', { type: 'timeout' }, 'minor'));
    await registry.slash(address, createSlashingConditions('invalid_data', { type: 'hash_mismatch' }, 'moderate'));

    const validatorResult = await registry.getValidator(address);
    if (isOk(validatorResult) && validatorResult.value) {
      assertEqual(validatorResult.value.slashingHistory.length, 2);
      assertEqual(validatorResult.value.failedValidations, 2);
      assertGreaterThan(validatorResult.value.totalSlashed, 0n);
    }

    registry.clear();
  });

  await test('slash() ejects when stake falls below minimum', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('slash7');
    // Just above minimum so severe slash drops below
    const initialStake = DEFAULT_STAKING_CONFIG.minimumStake + 1n;

    await registry.register(address, { amount: initialStake });

    // Severe slash (25%) will drop below minimum
    const conditions = createSlashingConditions('invalid_data', { type: 'hash_mismatch' }, 'severe');
    await registry.slash(address, conditions);

    const validatorResult = await registry.getValidator(address);
    if (isOk(validatorResult) && validatorResult.value) {
      assertEqual(validatorResult.value.status, 'ejected');
    }

    registry.clear();
  });

  await test('SLASH_PERCENTAGES has correct values', () => {
    assertEqual(SLASH_PERCENTAGES.minor, 1);
    assertEqual(SLASH_PERCENTAGES.moderate, 5);
    assertEqual(SLASH_PERCENTAGES.severe, 25);
    assertEqual(SLASH_PERCENTAGES.critical, 100);
  });

  await test('DEFAULT_SEVERITY has correct mappings', () => {
    assertEqual(DEFAULT_SEVERITY.invalid_data, 'severe');
    assertEqual(DEFAULT_SEVERITY.unavailable_content, 'moderate');
    assertEqual(DEFAULT_SEVERITY.conflicting_attestation, 'critical');
    assertEqual(DEFAULT_SEVERITY.prolonged_unavailability, 'minor');
    assertEqual(DEFAULT_SEVERITY.invalid_receipt, 'severe');
    assertEqual(DEFAULT_SEVERITY.collusion, 'critical');
  });
}

// =============================================================================
// Detection Hook Tests
// =============================================================================

async function runDetectionHookTests(): Promise<void> {
  await test('detectInvalidDataSlash() returns null when hashes match', () => {
    const receipt = createTestReceipt();
    const hash = createTestHash('same');

    const conditions = detectInvalidDataSlash(receipt, hash, hash);

    assertEqual(conditions, null);
  });

  await test('detectInvalidDataSlash() returns conditions when hashes differ', () => {
    const receipt = createTestReceipt();
    const expectedHash = createTestHash('expected');
    const actualHash = createTestHash('actual');

    const conditions = detectInvalidDataSlash(receipt, expectedHash, actualHash);

    assert(conditions !== null, 'Should return conditions');
    assertEqual(conditions!.reason, 'invalid_data');
    assertEqual(conditions!.severity, 'severe');
    assertEqual(conditions!.evidence.type, 'hash_mismatch');
    assertEqual(conditions!.evidence.expected, expectedHash);
    assertEqual(conditions!.evidence.actual, actualHash);
    assert(conditions!.evidence.relatedIds?.includes(receipt.id) === true, 'Should include receipt ID');
  });

  await test('detectUnavailableContentSlash() returns null within grace period', () => {
    const validatorAddress = createTestAddress('validator');
    const contentHash = createTestHash('content');
    const feedId = createTestFeedId();
    const announcedAt = createTestTimestamp(-1000); // 1 second ago

    const conditions = detectUnavailableContentSlash(
      validatorAddress,
      contentHash,
      feedId,
      announcedAt
    );

    assertEqual(conditions, null);
  });

  await test('detectUnavailableContentSlash() returns conditions after grace period', () => {
    const validatorAddress = createTestAddress('validator');
    const contentHash = createTestHash('content');
    const feedId = createTestFeedId();
    // Announced well past grace period
    const announcedAt = (Date.now() - DEFAULT_STAKING_CONFIG.unavailabilityGracePeriod - 1000) as Timestamp;

    const conditions = detectUnavailableContentSlash(
      validatorAddress,
      contentHash,
      feedId,
      announcedAt
    );

    assert(conditions !== null, 'Should return conditions');
    assertEqual(conditions!.reason, 'unavailable_content');
    assertEqual(conditions!.severity, 'moderate');
    assertEqual(conditions!.evidence.type, 'timeout');
  });

  await test('detectUnavailableContentSlash() respects custom config grace period', () => {
    const validatorAddress = createTestAddress('validator');
    const contentHash = createTestHash('content');
    const feedId = createTestFeedId();
    const customGrace = 1000; // 1 second
    const announcedAt = (Date.now() - 2000) as Timestamp; // 2 seconds ago

    const conditions = detectUnavailableContentSlash(
      validatorAddress,
      contentHash,
      feedId,
      announcedAt,
      { ...DEFAULT_STAKING_CONFIG, unavailabilityGracePeriod: customGrace }
    );

    assert(conditions !== null, 'Should return conditions with custom grace period');
  });

  await test('detectConflictingAttestationSlash() returns critical conditions', () => {
    const validatorAddress = createTestAddress('validator');
    const feedId = createTestFeedId();
    const hash1 = createTestHash('hash1');
    const hash2 = createTestHash('hash2');
    const attestationIds: [string, string] = ['att1', 'att2'];

    const conditions = detectConflictingAttestationSlash(
      validatorAddress,
      feedId,
      hash1,
      hash2,
      attestationIds
    );

    assertEqual(conditions.reason, 'conflicting_attestation');
    assertEqual(conditions.severity, 'critical');
    assertEqual(conditions.evidence.type, 'conflicting_signatures');
    assert(conditions.evidence.relatedIds?.includes('att1') === true, 'Should include first attestation');
    assert(conditions.evidence.relatedIds?.includes('att2') === true, 'Should include second attestation');
  });

  await test('detectInvalidReceiptSlash() returns severe conditions', () => {
    const receipt = createTestReceipt();
    const reason = 'Invalid signature';

    const conditions = detectInvalidReceiptSlash(receipt, reason);

    assertEqual(conditions.reason, 'invalid_receipt');
    assertEqual(conditions.severity, 'severe');
    assertEqual(conditions.evidence.type, 'receipt_fraud');
    assertEqual(conditions.evidence.actual, reason);
    assert(conditions.evidence.relatedIds?.includes(receipt.id) === true, 'Should include receipt ID');
  });
}

// =============================================================================
// Query Tests
// =============================================================================

async function runQueryTests(): Promise<void> {
  await test('getActiveValidators() returns only active validators', async () => {
    const registry = createValidatorRegistry();

    // Register multiple validators with different states
    const active1 = createTestAddress('active1');
    const active2 = createTestAddress('active2');
    const jailed = createTestAddress('jailed');

    await registry.register(active1, { amount: DEFAULT_STAKING_CONFIG.minimumStake });
    await registry.register(active2, { amount: DEFAULT_STAKING_CONFIG.minimumStake });
    await registry.register(jailed, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    // Jail one by unstaking below minimum
    await registry.unstake(jailed, { amount: DEFAULT_STAKING_CONFIG.minimumStake / 2n + 1n });

    const result = await registry.getActiveValidators();

    assert(isOk(result), 'getActiveValidators should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 2);
      assert(result.value.some((v) => v.address === active1), 'Should include active1');
      assert(result.value.some((v) => v.address === active2), 'Should include active2');
      assert(!result.value.some((v) => v.address === jailed), 'Should not include jailed');
    }

    registry.clear();
  });

  await test('isActiveValidator() returns true for active validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('active');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    const result = await registry.isActiveValidator(address);

    assert(isOk(result), 'isActiveValidator should succeed');
    if (isOk(result)) {
      assertEqual(result.value, true);
    }

    registry.clear();
  });

  await test('isActiveValidator() returns false for jailed validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('jailed');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });
    await registry.unstake(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake / 2n + 1n });

    const result = await registry.isActiveValidator(address);

    assert(isOk(result), 'isActiveValidator should succeed');
    if (isOk(result)) {
      assertEqual(result.value, false);
    }

    registry.clear();
  });

  await test('isActiveValidator() returns false for unregistered address', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unknown');

    const result = await registry.isActiveValidator(address);

    assert(isOk(result), 'isActiveValidator should succeed');
    if (isOk(result)) {
      assertEqual(result.value, false);
    }

    registry.clear();
  });

  await test('getValidator() returns validator info', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    const result = await registry.getValidator(address);

    assert(isOk(result), 'getValidator should succeed');
    if (isOk(result)) {
      assert(result.value !== null, 'Should return validator');
      assertEqual(result.value!.address, address);
    }

    registry.clear();
  });

  await test('getValidator() returns null for unknown address', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unknown');

    const result = await registry.getValidator(address);

    assert(isOk(result), 'getValidator should succeed');
    if (isOk(result)) {
      assertEqual(result.value, null);
    }

    registry.clear();
  });

  await test('getValidatorsForFeed() returns validators assigned to feed', async () => {
    const registry = createValidatorRegistry();
    const feed1 = createTestFeedId();
    const feed2 = createTestFeedId();

    const validator1 = createTestAddress('v1');
    const validator2 = createTestAddress('v2');
    const validator3 = createTestAddress('v3');

    await registry.register(validator1, { amount: DEFAULT_STAKING_CONFIG.minimumStake, feeds: [feed1] });
    await registry.register(validator2, { amount: DEFAULT_STAKING_CONFIG.minimumStake, feeds: [feed1, feed2] });
    await registry.register(validator3, { amount: DEFAULT_STAKING_CONFIG.minimumStake, feeds: [feed2] });

    const result1 = await registry.getValidatorsForFeed(feed1);
    assert(isOk(result1), 'getValidatorsForFeed should succeed');
    if (isOk(result1)) {
      assertEqual(result1.value.length, 2);
    }

    const result2 = await registry.getValidatorsForFeed(feed2);
    assert(isOk(result2), 'getValidatorsForFeed should succeed');
    if (isOk(result2)) {
      assertEqual(result2.value.length, 2);
    }

    registry.clear();
  });

  await test('getValidatorsForFeed() excludes non-active validators', async () => {
    const registry = createValidatorRegistry();
    const feedId = createTestFeedId();

    const active = createTestAddress('active');
    const jailed = createTestAddress('jailed');

    await registry.register(active, { amount: DEFAULT_STAKING_CONFIG.minimumStake, feeds: [feedId] });
    await registry.register(jailed, { amount: DEFAULT_STAKING_CONFIG.minimumStake, feeds: [feedId] });

    // Jail one
    await registry.unstake(jailed, { amount: DEFAULT_STAKING_CONFIG.minimumStake / 2n + 1n });

    const result = await registry.getValidatorsForFeed(feedId);

    assert(isOk(result), 'getValidatorsForFeed should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 1);
      assertEqual(result.value[0].address, active);
    }

    registry.clear();
  });

  await test('getValidatorsForFeed() returns empty for unknown feed', async () => {
    const registry = createValidatorRegistry();
    const feedId = createTestFeedId();

    const result = await registry.getValidatorsForFeed(feedId);

    assert(isOk(result), 'getValidatorsForFeed should succeed');
    if (isOk(result)) {
      assertEqual(result.value.length, 0);
    }

    registry.clear();
  });

  await test('getTotalStaked() returns sum of all stakes', async () => {
    const registry = createValidatorRegistry();

    const v1 = createTestAddress('v1');
    const v2 = createTestAddress('v2');
    const stake1 = DEFAULT_STAKING_CONFIG.minimumStake;
    const stake2 = DEFAULT_STAKING_CONFIG.minimumStake * 2n;

    await registry.register(v1, { amount: stake1 });
    await registry.register(v2, { amount: stake2 });

    const result = await registry.getTotalStaked();

    assert(isOk(result), 'getTotalStaked should succeed');
    if (isOk(result)) {
      assertEqual(result.value, stake1 + stake2);
    }

    registry.clear();
  });

  await test('getTotalStaked() returns 0 with no validators', async () => {
    const registry = createValidatorRegistry();

    const result = await registry.getTotalStaked();

    assert(isOk(result), 'getTotalStaked should succeed');
    if (isOk(result)) {
      assertEqual(result.value, 0n);
    }

    registry.clear();
  });
}

// =============================================================================
// Receipt Verification Tests
// =============================================================================

async function runReceiptVerificationTests(): Promise<void> {
  await test('verifyReceiptForSlashing() returns null for non-validator sender', async () => {
    const registry = createValidatorRegistry();
    const receipt = createTestReceipt();

    const result = await verifyReceiptForSlashing(receipt, registry, {
      signatureValid: true,
    });

    assert(isOk(result), 'Verification should succeed');
    if (isOk(result)) {
      assertEqual(result.value, null);
    }

    registry.clear();
  });

  await test('verifyReceiptForSlashing() returns conditions for invalid signature', async () => {
    const registry = createValidatorRegistry();
    const validatorAddress = createTestAddress('validator');

    await registry.register(validatorAddress, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    const receipt = createTestReceipt({ from: validatorAddress });

    const result = await verifyReceiptForSlashing(receipt, registry, {
      signatureValid: false,
    });

    assert(isOk(result), 'Verification should succeed');
    if (isOk(result) && result.value) {
      assertEqual(result.value.reason, 'invalid_receipt');
    }

    registry.clear();
  });

  await test('verifyReceiptForSlashing() returns conditions for hash mismatch', async () => {
    const registry = createValidatorRegistry();
    const validatorAddress = createTestAddress('validator');

    await registry.register(validatorAddress, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    const receipt = createTestReceipt({ from: validatorAddress });
    const expectedHash = createTestHash('expected');
    const actualHash = createTestHash('actual');

    const result = await verifyReceiptForSlashing(receipt, registry, {
      signatureValid: true,
      expectedHash,
      actualHash,
    });

    assert(isOk(result), 'Verification should succeed');
    if (isOk(result) && result.value) {
      assertEqual(result.value.reason, 'invalid_data');
    }

    registry.clear();
  });

  await test('verifyReceiptForSlashing() returns null for valid receipt', async () => {
    const registry = createValidatorRegistry();
    const validatorAddress = createTestAddress('validator');
    const hash = createTestHash('same');

    await registry.register(validatorAddress, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    const receipt = createTestReceipt({ from: validatorAddress });

    const result = await verifyReceiptForSlashing(receipt, registry, {
      signatureValid: true,
      expectedHash: hash,
      actualHash: hash,
    });

    assert(isOk(result), 'Verification should succeed');
    if (isOk(result)) {
      assertEqual(result.value, null);
    }

    registry.clear();
  });
}

// =============================================================================
// Slashing Record Tests
// =============================================================================

async function runSlashingRecordTests(): Promise<void> {
  await test('getSlashingRecord() returns stored record', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    const slashResult = await registry.slash(address, createSlashingConditions('invalid_data', { type: 'hash_mismatch' }));

    assert(isOk(slashResult), 'Slash should succeed');
    if (isOk(slashResult)) {
      const record = registry.getSlashingRecord(slashResult.value.id);
      assert(record !== undefined, 'Should find record');
      assertEqual(record?.id, slashResult.value.id);
    }

    registry.clear();
  });

  await test('getSlashingRecord() returns undefined for unknown ID', () => {
    const registry = createValidatorRegistry();

    const record = registry.getSlashingRecord('unknown-id');
    assertEqual(record, undefined);

    registry.clear();
  });

  await test('getAllSlashingRecords() returns all records', async () => {
    const registry = createValidatorRegistry();

    const v1 = createTestAddress('v1');
    const v2 = createTestAddress('v2');

    await registry.register(v1, { amount: DEFAULT_STAKING_CONFIG.minimumStake * 10n });
    await registry.register(v2, { amount: DEFAULT_STAKING_CONFIG.minimumStake * 10n });

    await registry.slash(v1, createSlashingConditions('invalid_data', { type: 'hash_mismatch' }, 'minor'));
    await registry.slash(v2, createSlashingConditions('unavailable_content', { type: 'timeout' }, 'minor'));
    await registry.slash(v1, createSlashingConditions('invalid_receipt', { type: 'receipt_fraud' }, 'minor'));

    const records = registry.getAllSlashingRecords();
    assertEqual(records.length, 3);

    registry.clear();
  });

  await test('clear() removes all data', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });
    await registry.slash(address, createSlashingConditions('invalid_data', { type: 'hash_mismatch' }, 'minor'));

    registry.clear();

    const validatorResult = await registry.getValidator(address);
    assert(isOk(validatorResult) && validatorResult.value === null, 'Validator should be cleared');

    const records = registry.getAllSlashingRecords();
    assertEqual(records.length, 0);
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllStakingTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear results from any previous run
  results.length = 0;

  console.log('=== D4DA Staking Unit Tests ===\n');

  console.log('--- Factory Function Tests ---');
  await runFactoryTests();

  console.log('\n--- Validator Registration Tests ---');
  await runRegistrationTests();

  console.log('\n--- Staking and Unstaking Tests ---');
  await runStakingTests();

  console.log('\n--- Slashing Tests ---');
  await runSlashingTests();

  console.log('\n--- Detection Hook Tests ---');
  await runDetectionHookTests();

  console.log('\n--- Query Tests ---');
  await runQueryTests();

  console.log('\n--- Receipt Verification Tests ---');
  await runReceiptVerificationTests();

  console.log('\n--- Slashing Record Tests ---');
  await runSlashingRecordTests();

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
  (window as any).runStakingTests = runAllStakingTests;
}
