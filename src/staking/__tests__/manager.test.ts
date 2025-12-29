/**
 * Staking Manager Unit Tests
 *
 * Tests for the StakingManager class operations:
 * - Create/increase stakes
 * - Request and complete withdrawals
 * - Slashing mechanism
 * - Balance tracking and statistics
 * - Event emission
 */

import {
  StakingManager,
  createStakingManager,
  getStakingManager,
} from '../manager';
import type { StakingEvent } from '../types';
import { isOk, isErr } from '../../lib/result';
import type { Address, FeedId } from '../../catalog/types';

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

// =============================================================================
// Test Helpers
// =============================================================================

/**
 * Create a test address.
 */
function testAddress(suffix: string): Address {
  return `0x${suffix.padStart(40, '0')}` as Address;
}

/**
 * Create a test feed ID.
 */
function testFeedId(name: string): FeedId {
  return `feed:${name}` as FeedId;
}

/**
 * Create a fresh StakingManager for testing.
 */
function createTestManager(): StakingManager {
  return new StakingManager({
    minStake: 100n, // Lower minimum for testing
    maxStake: 10000n, // Lower maximum for testing
    withdrawalCooldown: 1000, // 1 second for testing
    slashPercentInvalidData: 10,
    slashPercentUnavailable: 5,
  });
}

// =============================================================================
// Stake Creation Tests
// =============================================================================

async function runStakeCreationTests(): Promise<void> {
  await test('createStake() creates a new stake successfully', () => {
    const manager = createTestManager();
    const staker = testAddress('abc123');
    const amount = 500n;

    const result = manager.createStake(staker, amount);

    assert(isOk(result), 'Should succeed');
    if (isOk(result)) {
      assertEqual(result.value.staker, staker);
      assertEqual(result.value.amount, amount);
      assertEqual(result.value.status, 'pending');
      assertEqual(result.value.slashedAmount, 0n);
      assert(result.value.id.length > 0, 'Should have an ID');
    }
  });

  await test('createStake() with feed IDs', () => {
    const manager = createTestManager();
    const staker = testAddress('feed123');
    const feedIds = [testFeedId('btc-usd'), testFeedId('eth-usd')];

    const result = manager.createStake(staker, 500n, feedIds);

    assert(isOk(result), 'Should succeed');
    if (isOk(result)) {
      assertEqual(result.value.feedIds.length, 2);
      assertEqual(result.value.feedIds[0], feedIds[0]);
      assertEqual(result.value.feedIds[1], feedIds[1]);
    }
  });

  await test('createStake() fails below minimum stake', () => {
    const manager = createTestManager();
    const staker = testAddress('lowstake');

    const result = manager.createStake(staker, 50n); // Below 100n minimum

    assert(isErr(result), 'Should fail');
    if (isErr(result)) {
      assert(
        result.error.message.includes('below minimum'),
        'Should mention minimum'
      );
    }
  });

  await test('createStake() fails for existing staker', () => {
    const manager = createTestManager();
    const staker = testAddress('duplicate');

    // First stake succeeds
    const first = manager.createStake(staker, 500n);
    assert(isOk(first), 'First stake should succeed');

    // Second stake should fail
    const second = manager.createStake(staker, 500n);
    assert(isErr(second), 'Second stake should fail');
    if (isErr(second)) {
      assert(
        second.error.message.includes('already has an active stake'),
        'Should mention existing stake'
      );
    }
  });
}

// =============================================================================
// Stake Increase Tests
// =============================================================================

async function runStakeIncreaseTests(): Promise<void> {
  await test('increaseStake() increases existing stake', () => {
    const manager = createTestManager();
    const staker = testAddress('increase1');

    const createResult = manager.createStake(staker, 500n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      const increaseResult = manager.increaseStake(stakeId, 200n);

      assert(isOk(increaseResult), 'Increase should succeed');
      if (isOk(increaseResult)) {
        assertEqual(increaseResult.value.amount, 700n);
      }
    }
  });

  await test('increaseStake() fails for non-existent stake', () => {
    const manager = createTestManager();

    const result = manager.increaseStake('non-existent-id', 100n);

    assert(isErr(result), 'Should fail');
    if (isErr(result)) {
      assert(
        result.error.message.includes('not found'),
        'Should mention not found'
      );
    }
  });

  await test('increaseStake() fails when exceeding maximum', () => {
    const manager = createTestManager();
    const staker = testAddress('maxstake');

    const createResult = manager.createStake(staker, 9000n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      const increaseResult = manager.increaseStake(stakeId, 2000n); // Would exceed 10000n max

      assert(isErr(increaseResult), 'Should fail');
      if (isErr(increaseResult)) {
        assert(
          increaseResult.error.message.includes('exceeds maximum'),
          'Should mention maximum exceeded'
        );
      }
    }
  });

  await test('increaseStake() fails for withdrawn stake', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 0, // No cooldown for testing
      slashPercentInvalidData: 10,
      slashPercentUnavailable: 5,
    });
    const staker = testAddress('withdrawn1');

    const createResult = manager.createStake(staker, 500n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;

      // Activate, request withdrawal, and complete
      manager.activateStake(stakeId, '0x123' as any);
      manager.requestWithdrawal(stakeId);
      manager.completeWithdrawal(stakeId);

      const increaseResult = manager.increaseStake(stakeId, 100n);
      assert(isErr(increaseResult), 'Should fail');
      if (isErr(increaseResult)) {
        assert(
          increaseResult.error.message.includes('status: withdrawn'),
          'Should mention status'
        );
      }
    }
  });
}

// =============================================================================
// Withdrawal Tests
// =============================================================================

async function runWithdrawalTests(): Promise<void> {
  await test('requestWithdrawal() initiates withdrawal', () => {
    const manager = createTestManager();
    const staker = testAddress('withdraw1');

    const createResult = manager.createStake(staker, 500n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;

      // Activate the stake first
      manager.activateStake(stakeId, '0xabc' as any);

      const withdrawResult = manager.requestWithdrawal(stakeId);

      assert(isOk(withdrawResult), 'Withdrawal request should succeed');
      if (isOk(withdrawResult)) {
        assertEqual(withdrawResult.value.status, 'withdrawing');
        assert(withdrawResult.value.unlockAt !== undefined, 'Should have unlock time');
      }
    }
  });

  await test('requestWithdrawal() fails for pending stake', () => {
    const manager = createTestManager();
    const staker = testAddress('withdraw2');

    const createResult = manager.createStake(staker, 500n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      // Stake is still pending, not active

      const withdrawResult = manager.requestWithdrawal(stakeId);

      assert(isErr(withdrawResult), 'Should fail');
      if (isErr(withdrawResult)) {
        assert(
          withdrawResult.error.message.includes('status: pending'),
          'Should mention pending status'
        );
      }
    }
  });

  await test('completeWithdrawal() succeeds after cooldown', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 0, // No cooldown for testing
      slashPercentInvalidData: 10,
      slashPercentUnavailable: 5,
    });
    const staker = testAddress('complete1');

    const createResult = manager.createStake(staker, 500n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;

      // Activate and request withdrawal
      manager.activateStake(stakeId, '0xdef' as any);
      manager.requestWithdrawal(stakeId);

      // Complete immediately (0 cooldown)
      const completeResult = manager.completeWithdrawal(stakeId);

      assert(isOk(completeResult), 'Complete should succeed');
      if (isOk(completeResult)) {
        assertEqual(completeResult.value.status, 'withdrawn');
      }
    }
  });

  await test('completeWithdrawal() fails during cooldown', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 7 * 24 * 60 * 60 * 1000, // 7 days
      slashPercentInvalidData: 10,
      slashPercentUnavailable: 5,
    });
    const staker = testAddress('locked1');

    const createResult = manager.createStake(staker, 500n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;

      // Activate and request withdrawal
      manager.activateStake(stakeId, '0x111' as any);
      manager.requestWithdrawal(stakeId);

      // Try to complete immediately (should fail due to cooldown)
      const completeResult = manager.completeWithdrawal(stakeId);

      assert(isErr(completeResult), 'Should fail during cooldown');
      if (isErr(completeResult)) {
        assert(
          completeResult.error.message.includes('locked'),
          'Should mention locked'
        );
      }
    }
  });

  await test('completeWithdrawal() fails for non-withdrawing stake', () => {
    const manager = createTestManager();
    const staker = testAddress('notwithdrawing');

    const createResult = manager.createStake(staker, 500n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;

      // Try to complete without requesting first
      const completeResult = manager.completeWithdrawal(stakeId);

      assert(isErr(completeResult), 'Should fail');
      if (isErr(completeResult)) {
        assert(
          completeResult.error.message.includes('status: pending'),
          'Should mention status'
        );
      }
    }
  });
}

// =============================================================================
// Slashing Tests
// =============================================================================

async function runSlashingTests(): Promise<void> {
  await test('slash() slashes for invalid data', () => {
    const manager = createTestManager();
    const staker = testAddress('slash1');
    const feedId = testFeedId('btc-usd');

    const createResult = manager.createStake(staker, 1000n, [feedId]);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xslash' as any);

      const slashResult = manager.slash(stakeId, 'invalid_data', feedId, 'evidence123');

      assert(isOk(slashResult), 'Slash should succeed');
      if (isOk(slashResult)) {
        // 10% of 1000 = 100
        assertEqual(slashResult.value.amount, 100n);
        assertEqual(slashResult.value.reason, 'invalid_data');
        assertEqual(slashResult.value.feedId, feedId);
        assertEqual(slashResult.value.evidenceHash, 'evidence123');
      }

      // Check stake was updated
      const stake = manager.getStake(stakeId);
      assert(stake !== null, 'Stake should exist');
      if (stake) {
        assertEqual(stake.slashedAmount, 100n);
      }
    }
  });

  await test('slash() slashes for unavailability (lower percentage)', () => {
    const manager = createTestManager();
    const staker = testAddress('slash2');

    const createResult = manager.createStake(staker, 1000n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xslash2' as any);

      const slashResult = manager.slash(stakeId, 'unavailable');

      assert(isOk(slashResult), 'Slash should succeed');
      if (isOk(slashResult)) {
        // 5% of 1000 = 50
        assertEqual(slashResult.value.amount, 50n);
        assertEqual(slashResult.value.reason, 'unavailable');
      }
    }
  });

  await test('slash() marks stake as slashed when > 50% lost', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 1000,
      slashPercentInvalidData: 30, // Higher for testing
      slashPercentUnavailable: 5,
    });
    const staker = testAddress('slash3');

    const createResult = manager.createStake(staker, 1000n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xslash3' as any);

      // First slash: 30% = 300
      manager.slash(stakeId, 'invalid_data');
      // Second slash: 30% = 300 (total 600, > 50%)
      manager.slash(stakeId, 'invalid_data');

      const stake = manager.getStake(stakeId);
      assert(stake !== null, 'Stake should exist');
      if (stake) {
        assertEqual(stake.status, 'slashed');
        assertEqual(stake.slashedAmount, 600n);
      }
    }
  });

  await test('slash() fails for already slashed stake', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 1000,
      slashPercentInvalidData: 60, // High enough to trigger slashed status
      slashPercentUnavailable: 5,
    });
    const staker = testAddress('slash4');

    const createResult = manager.createStake(staker, 1000n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xslash4' as any);

      // First slash marks as slashed (60% > 50%)
      manager.slash(stakeId, 'invalid_data');

      // Second slash should fail
      const slashResult = manager.slash(stakeId, 'invalid_data');
      assert(isErr(slashResult), 'Should fail');
      if (isErr(slashResult)) {
        assert(
          slashResult.error.message.includes('status: slashed'),
          'Should mention slashed status'
        );
      }
    }
  });

  await test('slash() fails for withdrawn stake', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 0,
      slashPercentInvalidData: 10,
      slashPercentUnavailable: 5,
    });
    const staker = testAddress('slash5');

    const createResult = manager.createStake(staker, 500n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xslash5' as any);
      manager.requestWithdrawal(stakeId);
      manager.completeWithdrawal(stakeId);

      const slashResult = manager.slash(stakeId, 'invalid_data');
      assert(isErr(slashResult), 'Should fail');
      if (isErr(slashResult)) {
        assert(
          slashResult.error.message.includes('status: withdrawn'),
          'Should mention withdrawn status'
        );
      }
    }
  });
}

// =============================================================================
// Query Tests
// =============================================================================

async function runQueryTests(): Promise<void> {
  await test('getStake() returns stake by ID', () => {
    const manager = createTestManager();
    const staker = testAddress('query1');

    const createResult = manager.createStake(staker, 500n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stake = manager.getStake(createResult.value.id);
      assert(stake !== null, 'Should find stake');
      if (stake) {
        assertEqual(stake.staker, staker);
      }
    }
  });

  await test('getStake() returns null for non-existent ID', () => {
    const manager = createTestManager();
    const stake = manager.getStake('non-existent');
    assertEqual(stake, null);
  });

  await test('getStakeByAddress() returns stake by address', () => {
    const manager = createTestManager();
    const staker = testAddress('query2');

    manager.createStake(staker, 500n);

    const stake = manager.getStakeByAddress(staker);
    assert(stake !== null, 'Should find stake');
    if (stake) {
      assertEqual(stake.staker, staker);
    }
  });

  await test('getStakeByAddress() is case-insensitive', () => {
    const manager = createTestManager();
    const staker = '0xABCdef1234567890ABCDEF1234567890ABCDEF12' as Address;

    manager.createStake(staker, 500n);

    const stake = manager.getStakeByAddress(
      '0xabcdef1234567890abcdef1234567890abcdef12' as Address
    );
    assert(stake !== null, 'Should find stake with different case');
  });

  await test('getStakesForFeed() returns stakes backing a feed', () => {
    const manager = createTestManager();
    const feedId = testFeedId('btc-usd');

    const staker1 = testAddress('feed1');
    const staker2 = testAddress('feed2');
    const staker3 = testAddress('feed3');

    const r1 = manager.createStake(staker1, 500n, [feedId]);
    const r2 = manager.createStake(staker2, 600n, [feedId]);
    const r3 = manager.createStake(staker3, 700n, [testFeedId('other')]);

    // Activate stakes
    if (isOk(r1)) manager.activateStake(r1.value.id, '0x1' as any);
    if (isOk(r2)) manager.activateStake(r2.value.id, '0x2' as any);
    if (isOk(r3)) manager.activateStake(r3.value.id, '0x3' as any);

    const stakes = manager.getStakesForFeed(feedId);
    assertEqual(stakes.length, 2);
  });

  await test('getTotalStakeForFeed() calculates total correctly', () => {
    const manager = createTestManager();
    const feedId = testFeedId('eth-usd');

    const staker1 = testAddress('total1');
    const staker2 = testAddress('total2');

    const r1 = manager.createStake(staker1, 500n, [feedId]);
    const r2 = manager.createStake(staker2, 300n, [feedId]);

    // Activate stakes
    if (isOk(r1)) manager.activateStake(r1.value.id, '0x1' as any);
    if (isOk(r2)) manager.activateStake(r2.value.id, '0x2' as any);

    const total = manager.getTotalStakeForFeed(feedId);
    assertEqual(total, 800n);
  });

  await test('getTotalStakeForFeed() excludes slashed amounts', () => {
    const manager = createTestManager();
    const feedId = testFeedId('sol-usd');

    const staker = testAddress('slashed1');
    const createResult = manager.createStake(staker, 1000n, [feedId]);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xslash' as any);
      manager.slash(stakeId, 'invalid_data'); // 10% = 100 slashed

      const total = manager.getTotalStakeForFeed(feedId);
      assertEqual(total, 900n); // 1000 - 100
    }
  });

  await test('getSlashEvents() returns events for stake', () => {
    const manager = createTestManager();
    const staker = testAddress('events1');

    const createResult = manager.createStake(staker, 1000n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xevents' as any);

      manager.slash(stakeId, 'invalid_data');
      manager.slash(stakeId, 'unavailable');

      const events = manager.getSlashEvents(stakeId);
      assertEqual(events.length, 2);
      assertEqual(events[0].reason, 'invalid_data');
      assertEqual(events[1].reason, 'unavailable');
    }
  });
}

// =============================================================================
// Statistics Tests
// =============================================================================

async function runStatisticsTests(): Promise<void> {
  await test('getStats() returns global statistics', () => {
    const manager = createTestManager();

    const staker1 = testAddress('stats1');
    const staker2 = testAddress('stats2');

    const r1 = manager.createStake(staker1, 500n);
    const r2 = manager.createStake(staker2, 700n);

    if (isOk(r1)) manager.activateStake(r1.value.id, '0x1' as any);
    if (isOk(r2)) {
      manager.activateStake(r2.value.id, '0x2' as any);
      manager.slash(r2.value.id, 'invalid_data'); // 70 slashed
    }

    const stats = manager.getStats();
    assertEqual(stats.totalStaked, 1200n);
    assertEqual(stats.activeStakers, 2);
    assertEqual(stats.totalSlashed, 70n);
    assertEqual(stats.slashEventCount, 1);
    assertEqual(stats.averageStake, 600n);
  });

  await test('getStats() handles empty state', () => {
    const manager = createTestManager();

    const stats = manager.getStats();
    assertEqual(stats.totalStaked, 0n);
    assertEqual(stats.activeStakers, 0);
    assertEqual(stats.totalSlashed, 0n);
    assertEqual(stats.slashEventCount, 0);
    assertEqual(stats.averageStake, 0n);
  });

  await test('getStakerStats() returns individual statistics', () => {
    const manager = createTestManager();
    const staker = testAddress('indiv1');
    const feedId = testFeedId('btc-usd');

    const createResult = manager.createStake(staker, 1000n, [feedId]);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xindiv' as any);
      manager.slash(stakeId, 'invalid_data'); // 100 slashed

      const stats = manager.getStakerStats(staker);
      assertEqual(stats.address, staker);
      assertEqual(stats.currentStake, 1000n);
      assertEqual(stats.totalSlashed, 100n);
      assertEqual(stats.feedsBacked, 1);
      assertEqual(stats.slashCount, 1);
    }
  });

  await test('getStakerStats() handles non-existent staker', () => {
    const manager = createTestManager();
    const staker = testAddress('nonexistent');

    const stats = manager.getStakerStats(staker);
    assertEqual(stats.currentStake, 0n);
    assertEqual(stats.totalSlashed, 0n);
    assertEqual(stats.feedsBacked, 0);
  });
}

// =============================================================================
// Event Tests
// =============================================================================

async function runEventTests(): Promise<void> {
  await test('onEvent() registers listener and receives events', () => {
    const manager = createTestManager();
    const events: StakingEvent[] = [];

    manager.onEvent((event) => events.push(event));

    const staker = testAddress('event1');
    manager.createStake(staker, 500n);

    assertEqual(events.length, 1);
    assertEqual(events[0].type, 'stake:created');
    assertEqual(events[0].staker, staker);
  });

  await test('onEvent() unsubscribe works', () => {
    const manager = createTestManager();
    const events: StakingEvent[] = [];

    const unsubscribe = manager.onEvent((event) => events.push(event));

    manager.createStake(testAddress('unsub1'), 500n);
    assertEqual(events.length, 1);

    unsubscribe();

    manager.createStake(testAddress('unsub2'), 500n);
    assertEqual(events.length, 1); // Should not receive second event
  });

  await test('events are emitted for all operations', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 0,
      slashPercentInvalidData: 10,
      slashPercentUnavailable: 5,
    });
    const events: StakingEvent[] = [];

    manager.onEvent((event) => events.push(event));

    const staker = testAddress('allevents');
    const result = manager.createStake(staker, 500n);
    assert(isOk(result), 'Create should succeed');

    if (isOk(result)) {
      const stakeId = result.value.id;
      manager.increaseStake(stakeId, 100n);
      manager.activateStake(stakeId, '0xall' as any);
      manager.slash(stakeId, 'invalid_data');
      manager.requestWithdrawal(stakeId);
      manager.completeWithdrawal(stakeId);

      assertEqual(events.length, 5);
      assertEqual(events[0].type, 'stake:created');
      assertEqual(events[1].type, 'stake:increased');
      assertEqual(events[2].type, 'stake:slashed');
      assertEqual(events[3].type, 'stake:withdrawal_requested');
      assertEqual(events[4].type, 'stake:withdrawn');
    }
  });
}

// =============================================================================
// Activation Tests
// =============================================================================

async function runActivationTests(): Promise<void> {
  await test('activateStake() activates pending stake', () => {
    const manager = createTestManager();
    const staker = testAddress('activate1');

    const createResult = manager.createStake(staker, 500n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      const txHash = '0xabc123' as any;

      const activateResult = manager.activateStake(stakeId, txHash);

      assert(isOk(activateResult), 'Activate should succeed');
      if (isOk(activateResult)) {
        assertEqual(activateResult.value.status, 'active');
        assertEqual(activateResult.value.depositTxHash, txHash);
      }
    }
  });

  await test('activateStake() fails for non-pending stake', () => {
    const manager = createTestManager();
    const staker = testAddress('activate2');

    const createResult = manager.createStake(staker, 500n);
    assert(isOk(createResult), 'Create should succeed');

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;

      // Activate once
      manager.activateStake(stakeId, '0x1' as any);

      // Try to activate again
      const secondActivate = manager.activateStake(stakeId, '0x2' as any);

      assert(isErr(secondActivate), 'Should fail');
      if (isErr(secondActivate)) {
        assert(
          secondActivate.error.message.includes('status: active'),
          'Should mention active status'
        );
      }
    }
  });
}

// =============================================================================
// Factory Function Tests
// =============================================================================

async function runFactoryTests(): Promise<void> {
  await test('createStakingManager() creates new instance', () => {
    const manager = createStakingManager({ minStake: 50n });
    const config = manager.getConfig();
    assertEqual(config.minStake, 50n);
  });

  await test('getStakingManager() returns singleton', () => {
    const manager1 = getStakingManager();
    const manager2 = getStakingManager();
    assert(manager1 === manager2, 'Should return same instance');
  });

  await test('getConfig() returns configuration copy', () => {
    const manager = createTestManager();
    const config = manager.getConfig();

    assertEqual(config.minStake, 100n);
    assertEqual(config.maxStake, 10000n);
    assertEqual(config.slashPercentInvalidData, 10);
    assertEqual(config.slashPercentUnavailable, 5);
  });
}

// =============================================================================
// Test Runner
// =============================================================================

export async function runAllStakingManagerTests(): Promise<{
  passed: number;
  failed: number;
  results: TestResult[];
}> {
  // Clear results
  results.length = 0;

  console.log('=== D4DA Staking Manager Tests ===\n');

  console.log('--- Stake Creation Tests ---');
  await runStakeCreationTests();

  console.log('\n--- Stake Increase Tests ---');
  await runStakeIncreaseTests();

  console.log('\n--- Withdrawal Tests ---');
  await runWithdrawalTests();

  console.log('\n--- Slashing Tests ---');
  await runSlashingTests();

  console.log('\n--- Query Tests ---');
  await runQueryTests();

  console.log('\n--- Statistics Tests ---');
  await runStatisticsTests();

  console.log('\n--- Event Tests ---');
  await runEventTests();

  console.log('\n--- Activation Tests ---');
  await runActivationTests();

  console.log('\n--- Factory Function Tests ---');
  await runFactoryTests();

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
  (window as any).runStakingManagerTests = runAllStakingManagerTests;
}
