/**
 * Staking Unit Tests
 *
 * Tests for the ValidatorRegistry and slashing implementation.
 * These are pure unit tests that test the staking module in isolation
 * without requiring network communication or blockchain interaction.
 */

import { describe, it, expect } from 'vitest';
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

describe('Factory Functions', () => {
  it('createValidatorRegistry() creates registry instance', () => {
    const registry = createValidatorRegistry();

    expect(registry).toBeInstanceOf(InMemoryValidatorRegistry);

    registry.clear();
  });

  it('createValidatorRegistry() accepts custom config', async () => {
    const customMinStake = 500000000000000000n; // 0.5 ETH
    const registry = createValidatorRegistry({
      minimumStake: customMinStake,
      unbondingPeriod: 86400000, // 1 day
    });

    const minStakeResult = await registry.getMinimumStake();
    expect(isOk(minStakeResult)).toBe(true);
    if (isOk(minStakeResult)) {
      expect(minStakeResult.value).toBe(customMinStake);
    }

    registry.clear();
  });

  it('InMemoryValidatorRegistry constructor uses default config', async () => {
    const registry = new InMemoryValidatorRegistry();

    const minStakeResult = await registry.getMinimumStake();
    expect(isOk(minStakeResult)).toBe(true);
    if (isOk(minStakeResult)) {
      expect(minStakeResult.value).toBe(DEFAULT_STAKING_CONFIG.minimumStake);
    }

    registry.clear();
  });

  it('createSlashingConditions() creates conditions with default severity', () => {
    const conditions = createSlashingConditions('invalid_data', {
      type: 'hash_mismatch',
      expected: 'hash1',
      actual: 'hash2',
    });

    expect(conditions.reason).toBe('invalid_data');
    expect(conditions.severity).toBe(DEFAULT_SEVERITY.invalid_data);
    expect(conditions.evidence.type).toBe('hash_mismatch');
    expect(conditions.timestamp).toBeGreaterThan(0);
  });

  it('createSlashingConditions() accepts custom severity', () => {
    const conditions = createSlashingConditions(
      'unavailable_content',
      { type: 'timeout' },
      'critical'
    );

    expect(conditions.reason).toBe('unavailable_content');
    expect(conditions.severity).toBe('critical');
  });
});

// =============================================================================
// Validator Registration Tests
// =============================================================================

describe('Validator Registration', () => {
  it('register() creates new validator with valid stake', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator1');
    const stakeAmount = DEFAULT_STAKING_CONFIG.minimumStake;

    const result = await registry.register(address, { amount: stakeAmount });

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.address).toBe(address);
      expect(result.value.stakeAmount).toBe(stakeAmount);
      expect(result.value.status).toBe('active');
      expect(result.value.totalSlashed).toBe(0n);
      expect(result.value.slashingHistory.length).toBe(0);
    }

    registry.clear();
  });

  it('register() fails with insufficient stake', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator2');
    const insufficientStake = DEFAULT_STAKING_CONFIG.minimumStake - 1n;

    const result = await registry.register(address, { amount: insufficientStake });

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.code).toBe('INSUFFICIENT_STAKE');
    }

    registry.clear();
  });

  it('register() fails for already registered validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator3');
    const stakeAmount = DEFAULT_STAKING_CONFIG.minimumStake;

    await registry.register(address, { amount: stakeAmount });
    const result = await registry.register(address, { amount: stakeAmount });

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.code).toBe('ALREADY_REGISTERED');
    }

    registry.clear();
  });

  it('register() stores assigned feeds', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator4');
    const feed1 = createTestFeedId();
    const feed2 = createTestFeedId();

    const result = await registry.register(address, {
      amount: DEFAULT_STAKING_CONFIG.minimumStake,
      feeds: [feed1, feed2],
    });

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.assignedFeeds?.length).toBe(2);
      expect(result.value.assignedFeeds?.includes(feed1)).toBe(true);
      expect(result.value.assignedFeeds?.includes(feed2)).toBe(true);
    }

    registry.clear();
  });

  it('register() stores metadata', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator5');
    const metadata = { name: 'Test Validator', url: 'https://example.com' };

    const result = await registry.register(address, {
      amount: DEFAULT_STAKING_CONFIG.minimumStake,
      metadata,
    });

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.metadata?.name).toBe('Test Validator');
      expect(result.value.metadata?.url).toBe('https://example.com');
    }

    registry.clear();
  });
});

// =============================================================================
// Staking and Unstaking Tests
// =============================================================================

describe('Staking and Unstaking', () => {
  it('stake() adds to existing validator stake', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('staker1');
    const initialStake = DEFAULT_STAKING_CONFIG.minimumStake;
    const additionalStake = 50000000000000000n; // 0.05 ETH

    await registry.register(address, { amount: initialStake });
    const result = await registry.stake(address, additionalStake);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.stakeAmount).toBe(initialStake + additionalStake);
    }

    registry.clear();
  });

  it('stake() fails for unregistered validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unknown');

    const result = await registry.stake(address, 1000000000000000000n);

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.code).toBe('NOT_FOUND');
    }

    registry.clear();
  });

  it('stake() fails for ejected validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('ejected');

    // Register and then slash with critical severity to eject
    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });
    await registry.slash(address, createSlashingConditions('collusion', { type: 'other' }, 'critical'));

    const result = await registry.stake(address, 1000000000000000000n);

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.code).toBe('EJECTED');
    }

    registry.clear();
  });

  it('stake() reactivates jailed validator meeting minimum', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('jailed');
    const minStake = DEFAULT_STAKING_CONFIG.minimumStake;

    // Register with minimum stake
    await registry.register(address, { amount: minStake });

    // Unstake to below minimum (will jail)
    await registry.unstake(address, { amount: minStake / 2n });

    // Verify jailed status
    let validatorResult = await registry.getValidator(address);
    expect(isOk(validatorResult) && validatorResult.value?.status === 'jailed').toBe(true);

    // Stake enough to meet minimum
    const result = await registry.stake(address, minStake);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.status).toBe('active');
    }

    registry.clear();
  });

  it('unstake() reduces validator stake', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unstaker1');
    const initialStake = DEFAULT_STAKING_CONFIG.minimumStake * 2n;
    const unstakeAmount = DEFAULT_STAKING_CONFIG.minimumStake / 2n;

    await registry.register(address, { amount: initialStake });
    const result = await registry.unstake(address, { amount: unstakeAmount });

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.stakeAmount).toBe(initialStake - unstakeAmount);
      expect(result.value.status).toBe('active'); // Still above minimum
    }

    registry.clear();
  });

  it('unstake() fails for unregistered validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unknown2');

    const result = await registry.unstake(address, { amount: 1n });

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.code).toBe('NOT_FOUND');
    }

    registry.clear();
  });

  it('unstake() fails if amount exceeds stake', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unstaker2');
    const initialStake = DEFAULT_STAKING_CONFIG.minimumStake;

    await registry.register(address, { amount: initialStake });
    const result = await registry.unstake(address, { amount: initialStake + 1n });

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.code).toBe('INSUFFICIENT_STAKE');
    }

    registry.clear();
  });

  it('unstake() jails validator when below minimum', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unstaker3');
    const initialStake = DEFAULT_STAKING_CONFIG.minimumStake;

    await registry.register(address, { amount: initialStake });
    const result = await registry.unstake(address, { amount: initialStake / 2n + 1n });

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.status).toBe('jailed');
    }

    registry.clear();
  });
});

// =============================================================================
// Slashing Tests
// =============================================================================

describe('Slashing', () => {
  it('slash() applies minor severity correctly (1%)', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('slash1');
    const initialStake = 1000000000000000000n; // 1 ETH

    await registry.register(address, { amount: initialStake });

    const conditions = createSlashingConditions('prolonged_unavailability', { type: 'timeout' }, 'minor');
    const result = await registry.slash(address, conditions);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      const expectedSlash = initialStake / 100n; // 1%
      expect(result.value.amount).toBe(expectedSlash);
    }

    const validatorResult = await registry.getValidator(address);
    if (isOk(validatorResult) && validatorResult.value) {
      const expectedRemaining = initialStake - initialStake / 100n;
      expect(validatorResult.value.stakeAmount).toBe(expectedRemaining);
      expect(validatorResult.value.status).toBe('slashed');
    }

    registry.clear();
  });

  it('slash() applies moderate severity correctly (5%)', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('slash2');
    const initialStake = 1000000000000000000n; // 1 ETH

    await registry.register(address, { amount: initialStake });

    const conditions = createSlashingConditions('unavailable_content', { type: 'timeout' }, 'moderate');
    const result = await registry.slash(address, conditions);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      const expectedSlash = (initialStake * 5n) / 100n; // 5%
      expect(result.value.amount).toBe(expectedSlash);
    }

    registry.clear();
  });

  it('slash() applies severe severity correctly (25%)', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('slash3');
    const initialStake = 1000000000000000000n; // 1 ETH

    await registry.register(address, { amount: initialStake });

    const conditions = createSlashingConditions('invalid_data', { type: 'hash_mismatch' }, 'severe');
    const result = await registry.slash(address, conditions);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      const expectedSlash = (initialStake * 25n) / 100n; // 25%
      expect(result.value.amount).toBe(expectedSlash);
    }

    registry.clear();
  });

  it('slash() applies critical severity and ejects (100%)', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('slash4');
    const initialStake = DEFAULT_STAKING_CONFIG.minimumStake;

    await registry.register(address, { amount: initialStake });

    const conditions = createSlashingConditions('collusion', { type: 'other' }, 'critical');
    const result = await registry.slash(address, conditions);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.amount).toBe(initialStake); // 100%
    }

    const validatorResult = await registry.getValidator(address);
    if (isOk(validatorResult) && validatorResult.value) {
      expect(validatorResult.value.stakeAmount).toBe(0n);
      expect(validatorResult.value.status).toBe('ejected');
    }

    registry.clear();
  });

  it('slash() fails for unregistered validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unknown3');

    const conditions = createSlashingConditions('invalid_data', { type: 'hash_mismatch' });
    const result = await registry.slash(address, conditions);

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.code).toBe('NOT_FOUND');
    }

    registry.clear();
  });

  it('slash() fails when slashing is disabled', async () => {
    const registry = createValidatorRegistry({ slashingEnabled: false });
    const address = createTestAddress('slash5');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    const conditions = createSlashingConditions('invalid_data', { type: 'hash_mismatch' });
    const result = await registry.slash(address, conditions);

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.code).toBe('SLASHING_DISABLED');
    }

    registry.clear();
  });

  it('slash() records slashing history', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('slash6');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake * 10n });

    // Apply multiple slashes
    await registry.slash(address, createSlashingConditions('unavailable_content', { type: 'timeout' }, 'minor'));
    await registry.slash(address, createSlashingConditions('invalid_data', { type: 'hash_mismatch' }, 'moderate'));

    const validatorResult = await registry.getValidator(address);
    if (isOk(validatorResult) && validatorResult.value) {
      expect(validatorResult.value.slashingHistory.length).toBe(2);
      expect(validatorResult.value.failedValidations).toBe(2);
      expect(validatorResult.value.totalSlashed).toBeGreaterThan(0n);
    }

    registry.clear();
  });

  it('slash() ejects when stake falls below minimum', async () => {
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
      expect(validatorResult.value.status).toBe('ejected');
    }

    registry.clear();
  });

  it('SLASH_PERCENTAGES has correct values', () => {
    expect(SLASH_PERCENTAGES.minor).toBe(1);
    expect(SLASH_PERCENTAGES.moderate).toBe(5);
    expect(SLASH_PERCENTAGES.severe).toBe(25);
    expect(SLASH_PERCENTAGES.critical).toBe(100);
  });

  it('DEFAULT_SEVERITY has correct mappings', () => {
    expect(DEFAULT_SEVERITY.invalid_data).toBe('severe');
    expect(DEFAULT_SEVERITY.unavailable_content).toBe('moderate');
    expect(DEFAULT_SEVERITY.conflicting_attestation).toBe('critical');
    expect(DEFAULT_SEVERITY.prolonged_unavailability).toBe('minor');
    expect(DEFAULT_SEVERITY.invalid_receipt).toBe('severe');
    expect(DEFAULT_SEVERITY.collusion).toBe('critical');
  });
});

// =============================================================================
// Detection Hook Tests
// =============================================================================

describe('Detection Hooks', () => {
  it('detectInvalidDataSlash() returns null when hashes match', () => {
    const receipt = createTestReceipt();
    const hash = createTestHash('same');

    const conditions = detectInvalidDataSlash(receipt, hash, hash);

    expect(conditions).toBeNull();
  });

  it('detectInvalidDataSlash() returns conditions when hashes differ', () => {
    const receipt = createTestReceipt();
    const expectedHash = createTestHash('expected');
    const actualHash = createTestHash('actual');

    const conditions = detectInvalidDataSlash(receipt, expectedHash, actualHash);

    expect(conditions).not.toBeNull();
    expect(conditions!.reason).toBe('invalid_data');
    expect(conditions!.severity).toBe('severe');
    expect(conditions!.evidence.type).toBe('hash_mismatch');
    expect(conditions!.evidence.expected).toBe(expectedHash);
    expect(conditions!.evidence.actual).toBe(actualHash);
    expect(conditions!.evidence.relatedIds?.includes(receipt.id)).toBe(true);
  });

  it('detectUnavailableContentSlash() returns null within grace period', () => {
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

    expect(conditions).toBeNull();
  });

  it('detectUnavailableContentSlash() returns conditions after grace period', () => {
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

    expect(conditions).not.toBeNull();
    expect(conditions!.reason).toBe('unavailable_content');
    expect(conditions!.severity).toBe('moderate');
    expect(conditions!.evidence.type).toBe('timeout');
  });

  it('detectUnavailableContentSlash() respects custom config grace period', () => {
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

    expect(conditions).not.toBeNull();
  });

  it('detectConflictingAttestationSlash() returns critical conditions', () => {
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

    expect(conditions.reason).toBe('conflicting_attestation');
    expect(conditions.severity).toBe('critical');
    expect(conditions.evidence.type).toBe('conflicting_signatures');
    expect(conditions.evidence.relatedIds?.includes('att1')).toBe(true);
    expect(conditions.evidence.relatedIds?.includes('att2')).toBe(true);
  });

  it('detectInvalidReceiptSlash() returns severe conditions', () => {
    const receipt = createTestReceipt();
    const reason = 'Invalid signature';

    const conditions = detectInvalidReceiptSlash(receipt, reason);

    expect(conditions.reason).toBe('invalid_receipt');
    expect(conditions.severity).toBe('severe');
    expect(conditions.evidence.type).toBe('receipt_fraud');
    expect(conditions.evidence.actual).toBe(reason);
    expect(conditions.evidence.relatedIds?.includes(receipt.id)).toBe(true);
  });
});

// =============================================================================
// Query Tests
// =============================================================================

describe('Query', () => {
  it('getActiveValidators() returns only active validators', async () => {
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

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(2);
      expect(result.value.some((v) => v.address === active1)).toBe(true);
      expect(result.value.some((v) => v.address === active2)).toBe(true);
      expect(result.value.some((v) => v.address === jailed)).toBe(false);
    }

    registry.clear();
  });

  it('isActiveValidator() returns true for active validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('active');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    const result = await registry.isActiveValidator(address);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBe(true);
    }

    registry.clear();
  });

  it('isActiveValidator() returns false for jailed validator', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('jailed');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });
    await registry.unstake(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake / 2n + 1n });

    const result = await registry.isActiveValidator(address);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBe(false);
    }

    registry.clear();
  });

  it('isActiveValidator() returns false for unregistered address', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unknown');

    const result = await registry.isActiveValidator(address);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBe(false);
    }

    registry.clear();
  });

  it('getValidator() returns validator info', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    const result = await registry.getValidator(address);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).not.toBeNull();
      expect(result.value!.address).toBe(address);
    }

    registry.clear();
  });

  it('getValidator() returns null for unknown address', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('unknown');

    const result = await registry.getValidator(address);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBeNull();
    }

    registry.clear();
  });

  it('getValidatorsForFeed() returns validators assigned to feed', async () => {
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
    expect(isOk(result1)).toBe(true);
    if (isOk(result1)) {
      expect(result1.value.length).toBe(2);
    }

    const result2 = await registry.getValidatorsForFeed(feed2);
    expect(isOk(result2)).toBe(true);
    if (isOk(result2)) {
      expect(result2.value.length).toBe(2);
    }

    registry.clear();
  });

  it('getValidatorsForFeed() excludes non-active validators', async () => {
    const registry = createValidatorRegistry();
    const feedId = createTestFeedId();

    const active = createTestAddress('active');
    const jailed = createTestAddress('jailed');

    await registry.register(active, { amount: DEFAULT_STAKING_CONFIG.minimumStake, feeds: [feedId] });
    await registry.register(jailed, { amount: DEFAULT_STAKING_CONFIG.minimumStake, feeds: [feedId] });

    // Jail one
    await registry.unstake(jailed, { amount: DEFAULT_STAKING_CONFIG.minimumStake / 2n + 1n });

    const result = await registry.getValidatorsForFeed(feedId);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(1);
      expect(result.value[0].address).toBe(active);
    }

    registry.clear();
  });

  it('getValidatorsForFeed() returns empty for unknown feed', async () => {
    const registry = createValidatorRegistry();
    const feedId = createTestFeedId();

    const result = await registry.getValidatorsForFeed(feedId);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.length).toBe(0);
    }

    registry.clear();
  });

  it('getTotalStaked() returns sum of all stakes', async () => {
    const registry = createValidatorRegistry();

    const v1 = createTestAddress('v1');
    const v2 = createTestAddress('v2');
    const stake1 = DEFAULT_STAKING_CONFIG.minimumStake;
    const stake2 = DEFAULT_STAKING_CONFIG.minimumStake * 2n;

    await registry.register(v1, { amount: stake1 });
    await registry.register(v2, { amount: stake2 });

    const result = await registry.getTotalStaked();

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBe(stake1 + stake2);
    }

    registry.clear();
  });

  it('getTotalStaked() returns 0 with no validators', async () => {
    const registry = createValidatorRegistry();

    const result = await registry.getTotalStaked();

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBe(0n);
    }

    registry.clear();
  });
});

// =============================================================================
// Receipt Verification Tests
// =============================================================================

describe('Receipt Verification', () => {
  it('verifyReceiptForSlashing() returns null for non-validator sender', async () => {
    const registry = createValidatorRegistry();
    const receipt = createTestReceipt();

    const result = await verifyReceiptForSlashing(receipt, registry, {
      signatureValid: true,
    });

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBeNull();
    }

    registry.clear();
  });

  it('verifyReceiptForSlashing() returns conditions for invalid signature', async () => {
    const registry = createValidatorRegistry();
    const validatorAddress = createTestAddress('validator');

    await registry.register(validatorAddress, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    const receipt = createTestReceipt({ from: validatorAddress });

    const result = await verifyReceiptForSlashing(receipt, registry, {
      signatureValid: false,
    });

    expect(isOk(result)).toBe(true);
    if (isOk(result) && result.value) {
      expect(result.value.reason).toBe('invalid_receipt');
    }

    registry.clear();
  });

  it('verifyReceiptForSlashing() returns conditions for hash mismatch', async () => {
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

    expect(isOk(result)).toBe(true);
    if (isOk(result) && result.value) {
      expect(result.value.reason).toBe('invalid_data');
    }

    registry.clear();
  });

  it('verifyReceiptForSlashing() returns null for valid receipt', async () => {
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

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value).toBeNull();
    }

    registry.clear();
  });
});

// =============================================================================
// Slashing Record Tests
// =============================================================================

describe('Slashing Records', () => {
  it('getSlashingRecord() returns stored record', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });

    const slashResult = await registry.slash(address, createSlashingConditions('invalid_data', { type: 'hash_mismatch' }));

    expect(isOk(slashResult)).toBe(true);
    if (isOk(slashResult)) {
      const record = registry.getSlashingRecord(slashResult.value.id);
      expect(record).not.toBe(undefined);
      expect(record?.id).toBe(slashResult.value.id);
    }

    registry.clear();
  });

  it('getSlashingRecord() returns undefined for unknown ID', () => {
    const registry = createValidatorRegistry();

    const record = registry.getSlashingRecord('unknown-id');
    expect(record).toBe(undefined);

    registry.clear();
  });

  it('getAllSlashingRecords() returns all records', async () => {
    const registry = createValidatorRegistry();

    const v1 = createTestAddress('v1');
    const v2 = createTestAddress('v2');

    await registry.register(v1, { amount: DEFAULT_STAKING_CONFIG.minimumStake * 10n });
    await registry.register(v2, { amount: DEFAULT_STAKING_CONFIG.minimumStake * 10n });

    await registry.slash(v1, createSlashingConditions('invalid_data', { type: 'hash_mismatch' }, 'minor'));
    await registry.slash(v2, createSlashingConditions('unavailable_content', { type: 'timeout' }, 'minor'));
    await registry.slash(v1, createSlashingConditions('invalid_receipt', { type: 'receipt_fraud' }, 'minor'));

    const records = registry.getAllSlashingRecords();
    expect(records.length).toBe(3);

    registry.clear();
  });

  it('clear() removes all data', async () => {
    const registry = createValidatorRegistry();
    const address = createTestAddress('validator');

    await registry.register(address, { amount: DEFAULT_STAKING_CONFIG.minimumStake });
    await registry.slash(address, createSlashingConditions('invalid_data', { type: 'hash_mismatch' }, 'minor'));

    registry.clear();

    const validatorResult = await registry.getValidator(address);
    expect(isOk(validatorResult) && validatorResult.value === null).toBe(true);

    const records = registry.getAllSlashingRecords();
    expect(records.length).toBe(0);
  });
});
