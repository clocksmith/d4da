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

import { describe, it, expect } from 'vitest';
import {
  StakingManager,
  createStakingManager,
  getStakingManager,
} from '../manager';
import type { StakingEvent } from '../types';
import { isOk, isErr } from '../../lib/result';
import type { Address, FeedId } from '../../catalog/types';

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

describe('Stake Creation', () => {
  it('createStake() creates a new stake successfully', () => {
    const manager = createTestManager();
    const staker = testAddress('abc123');
    const amount = 500n;

    const result = manager.createStake(staker, amount);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.staker).toBe(staker);
      expect(result.value.amount).toBe(amount);
      expect(result.value.status).toBe('pending');
      expect(result.value.slashedAmount).toBe(0n);
      expect(result.value.id.length).toBeGreaterThan(0);
    }
  });

  it('createStake() with feed IDs', () => {
    const manager = createTestManager();
    const staker = testAddress('feed123');
    const feedIds = [testFeedId('btc-usd'), testFeedId('eth-usd')];

    const result = manager.createStake(staker, 500n, feedIds);

    expect(isOk(result)).toBe(true);
    if (isOk(result)) {
      expect(result.value.feedIds.length).toBe(2);
      expect(result.value.feedIds[0]).toBe(feedIds[0]);
      expect(result.value.feedIds[1]).toBe(feedIds[1]);
    }
  });

  it('createStake() fails below minimum stake', () => {
    const manager = createTestManager();
    const staker = testAddress('lowstake');

    const result = manager.createStake(staker, 50n); // Below 100n minimum

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.message).toContain('below minimum');
    }
  });

  it('createStake() fails for existing staker', () => {
    const manager = createTestManager();
    const staker = testAddress('duplicate');

    // First stake succeeds
    const first = manager.createStake(staker, 500n);
    expect(isOk(first)).toBe(true);

    // Second stake should fail
    const second = manager.createStake(staker, 500n);
    expect(isErr(second)).toBe(true);
    if (isErr(second)) {
      expect(second.error.message).toContain('already has an active stake');
    }
  });
});

// =============================================================================
// Stake Increase Tests
// =============================================================================

describe('Stake Increase', () => {
  it('increaseStake() increases existing stake', () => {
    const manager = createTestManager();
    const staker = testAddress('increase1');

    const createResult = manager.createStake(staker, 500n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      const increaseResult = manager.increaseStake(stakeId, 200n);

      expect(isOk(increaseResult)).toBe(true);
      if (isOk(increaseResult)) {
        expect(increaseResult.value.amount).toBe(700n);
      }
    }
  });

  it('increaseStake() fails for non-existent stake', () => {
    const manager = createTestManager();

    const result = manager.increaseStake('non-existent-id', 100n);

    expect(isErr(result)).toBe(true);
    if (isErr(result)) {
      expect(result.error.message).toContain('not found');
    }
  });

  it('increaseStake() fails when exceeding maximum', () => {
    const manager = createTestManager();
    const staker = testAddress('maxstake');

    const createResult = manager.createStake(staker, 9000n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      const increaseResult = manager.increaseStake(stakeId, 2000n); // Would exceed 10000n max

      expect(isErr(increaseResult)).toBe(true);
      if (isErr(increaseResult)) {
        expect(increaseResult.error.message).toContain('exceeds maximum');
      }
    }
  });

  it('increaseStake() fails for withdrawn stake', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 0, // No cooldown for testing
      slashPercentInvalidData: 10,
      slashPercentUnavailable: 5,
    });
    const staker = testAddress('withdrawn1');

    const createResult = manager.createStake(staker, 500n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;

      // Activate, request withdrawal, and complete
      manager.activateStake(stakeId, '0x123' as any);
      manager.requestWithdrawal(stakeId);
      manager.completeWithdrawal(stakeId);

      const increaseResult = manager.increaseStake(stakeId, 100n);
      expect(isErr(increaseResult)).toBe(true);
      if (isErr(increaseResult)) {
        expect(increaseResult.error.message).toContain('status: withdrawn');
      }
    }
  });
});

// =============================================================================
// Withdrawal Tests
// =============================================================================

describe('Withdrawal', () => {
  it('requestWithdrawal() initiates withdrawal', () => {
    const manager = createTestManager();
    const staker = testAddress('withdraw1');

    const createResult = manager.createStake(staker, 500n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;

      // Activate the stake first
      manager.activateStake(stakeId, '0xabc' as any);

      const withdrawResult = manager.requestWithdrawal(stakeId);

      expect(isOk(withdrawResult)).toBe(true);
      if (isOk(withdrawResult)) {
        expect(withdrawResult.value.status).toBe('withdrawing');
        expect(withdrawResult.value.unlockAt).toBeDefined();
      }
    }
  });

  it('requestWithdrawal() fails for pending stake', () => {
    const manager = createTestManager();
    const staker = testAddress('withdraw2');

    const createResult = manager.createStake(staker, 500n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      // Stake is still pending, not active

      const withdrawResult = manager.requestWithdrawal(stakeId);

      expect(isErr(withdrawResult)).toBe(true);
      if (isErr(withdrawResult)) {
        expect(withdrawResult.error.message).toContain('status: pending');
      }
    }
  });

  it('completeWithdrawal() succeeds after cooldown', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 0, // No cooldown for testing
      slashPercentInvalidData: 10,
      slashPercentUnavailable: 5,
    });
    const staker = testAddress('complete1');

    const createResult = manager.createStake(staker, 500n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;

      // Activate and request withdrawal
      manager.activateStake(stakeId, '0xdef' as any);
      manager.requestWithdrawal(stakeId);

      // Complete immediately (0 cooldown)
      const completeResult = manager.completeWithdrawal(stakeId);

      expect(isOk(completeResult)).toBe(true);
      if (isOk(completeResult)) {
        expect(completeResult.value.status).toBe('withdrawn');
      }
    }
  });

  it('completeWithdrawal() fails during cooldown', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 7 * 24 * 60 * 60 * 1000, // 7 days
      slashPercentInvalidData: 10,
      slashPercentUnavailable: 5,
    });
    const staker = testAddress('locked1');

    const createResult = manager.createStake(staker, 500n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;

      // Activate and request withdrawal
      manager.activateStake(stakeId, '0x111' as any);
      manager.requestWithdrawal(stakeId);

      // Try to complete immediately (should fail due to cooldown)
      const completeResult = manager.completeWithdrawal(stakeId);

      expect(isErr(completeResult)).toBe(true);
      if (isErr(completeResult)) {
        expect(completeResult.error.message).toContain('locked');
      }
    }
  });

  it('completeWithdrawal() fails for non-withdrawing stake', () => {
    const manager = createTestManager();
    const staker = testAddress('notwithdrawing');

    const createResult = manager.createStake(staker, 500n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;

      // Try to complete without requesting first
      const completeResult = manager.completeWithdrawal(stakeId);

      expect(isErr(completeResult)).toBe(true);
      if (isErr(completeResult)) {
        expect(completeResult.error.message).toContain('status: pending');
      }
    }
  });
});

// =============================================================================
// Slashing Tests
// =============================================================================

describe('Slashing', () => {
  it('slash() slashes for invalid data', () => {
    const manager = createTestManager();
    const staker = testAddress('slash1');
    const feedId = testFeedId('btc-usd');

    const createResult = manager.createStake(staker, 1000n, [feedId]);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xslash' as any);

      const slashResult = manager.slash(stakeId, 'invalid_data', feedId, 'evidence123');

      expect(isOk(slashResult)).toBe(true);
      if (isOk(slashResult)) {
        // 10% of 1000 = 100
        expect(slashResult.value.amount).toBe(100n);
        expect(slashResult.value.reason).toBe('invalid_data');
        expect(slashResult.value.feedId).toBe(feedId);
        expect(slashResult.value.evidenceHash).toBe('evidence123');
      }

      // Check stake was updated
      const stake = manager.getStake(stakeId);
      expect(stake).not.toBeNull();
      if (stake) {
        expect(stake.slashedAmount).toBe(100n);
      }
    }
  });

  it('slash() slashes for unavailability (lower percentage)', () => {
    const manager = createTestManager();
    const staker = testAddress('slash2');

    const createResult = manager.createStake(staker, 1000n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xslash2' as any);

      const slashResult = manager.slash(stakeId, 'unavailable');

      expect(isOk(slashResult)).toBe(true);
      if (isOk(slashResult)) {
        // 5% of 1000 = 50
        expect(slashResult.value.amount).toBe(50n);
        expect(slashResult.value.reason).toBe('unavailable');
      }
    }
  });

  it('slash() marks stake as slashed when > 50% lost', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 1000,
      slashPercentInvalidData: 30, // Higher for testing
      slashPercentUnavailable: 5,
    });
    const staker = testAddress('slash3');

    const createResult = manager.createStake(staker, 1000n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xslash3' as any);

      // First slash: 30% = 300
      manager.slash(stakeId, 'invalid_data');
      // Second slash: 30% = 300 (total 600, > 50%)
      manager.slash(stakeId, 'invalid_data');

      const stake = manager.getStake(stakeId);
      expect(stake).not.toBeNull();
      if (stake) {
        expect(stake.status).toBe('slashed');
        expect(stake.slashedAmount).toBe(600n);
      }
    }
  });

  it('slash() fails for already slashed stake', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 1000,
      slashPercentInvalidData: 60, // High enough to trigger slashed status
      slashPercentUnavailable: 5,
    });
    const staker = testAddress('slash4');

    const createResult = manager.createStake(staker, 1000n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xslash4' as any);

      // First slash marks as slashed (60% > 50%)
      manager.slash(stakeId, 'invalid_data');

      // Second slash should fail
      const slashResult = manager.slash(stakeId, 'invalid_data');
      expect(isErr(slashResult)).toBe(true);
      if (isErr(slashResult)) {
        expect(slashResult.error.message).toContain('status: slashed');
      }
    }
  });

  it('slash() fails for withdrawn stake', () => {
    const manager = new StakingManager({
      minStake: 100n,
      maxStake: 10000n,
      withdrawalCooldown: 0,
      slashPercentInvalidData: 10,
      slashPercentUnavailable: 5,
    });
    const staker = testAddress('slash5');

    const createResult = manager.createStake(staker, 500n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xslash5' as any);
      manager.requestWithdrawal(stakeId);
      manager.completeWithdrawal(stakeId);

      const slashResult = manager.slash(stakeId, 'invalid_data');
      expect(isErr(slashResult)).toBe(true);
      if (isErr(slashResult)) {
        expect(slashResult.error.message).toContain('status: withdrawn');
      }
    }
  });
});

// =============================================================================
// Query Tests
// =============================================================================

describe('Query', () => {
  it('getStake() returns stake by ID', () => {
    const manager = createTestManager();
    const staker = testAddress('query1');

    const createResult = manager.createStake(staker, 500n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stake = manager.getStake(createResult.value.id);
      expect(stake).not.toBeNull();
      if (stake) {
        expect(stake.staker).toBe(staker);
      }
    }
  });

  it('getStake() returns null for non-existent ID', () => {
    const manager = createTestManager();
    const stake = manager.getStake('non-existent');
    expect(stake).toBeNull();
  });

  it('getStakeByAddress() returns stake by address', () => {
    const manager = createTestManager();
    const staker = testAddress('query2');

    manager.createStake(staker, 500n);

    const stake = manager.getStakeByAddress(staker);
    expect(stake).not.toBeNull();
    if (stake) {
      expect(stake.staker).toBe(staker);
    }
  });

  it('getStakeByAddress() is case-insensitive', () => {
    const manager = createTestManager();
    const staker = '0xABCdef1234567890ABCDEF1234567890ABCDEF12' as Address;

    manager.createStake(staker, 500n);

    const stake = manager.getStakeByAddress(
      '0xabcdef1234567890abcdef1234567890abcdef12' as Address
    );
    expect(stake).not.toBeNull();
  });

  it('getStakesForFeed() returns stakes backing a feed', () => {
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
    expect(stakes.length).toBe(2);
  });

  it('getTotalStakeForFeed() calculates total correctly', () => {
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
    expect(total).toBe(800n);
  });

  it('getTotalStakeForFeed() excludes slashed amounts', () => {
    const manager = createTestManager();
    const feedId = testFeedId('sol-usd');

    const staker = testAddress('slashed1');
    const createResult = manager.createStake(staker, 1000n, [feedId]);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xslash' as any);
      manager.slash(stakeId, 'invalid_data'); // 10% = 100 slashed

      const total = manager.getTotalStakeForFeed(feedId);
      expect(total).toBe(900n); // 1000 - 100
    }
  });

  it('getSlashEvents() returns events for stake', () => {
    const manager = createTestManager();
    const staker = testAddress('events1');

    const createResult = manager.createStake(staker, 1000n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xevents' as any);

      manager.slash(stakeId, 'invalid_data');
      manager.slash(stakeId, 'unavailable');

      const events = manager.getSlashEvents(stakeId);
      expect(events.length).toBe(2);
      expect(events[0].reason).toBe('invalid_data');
      expect(events[1].reason).toBe('unavailable');
    }
  });
});

// =============================================================================
// Statistics Tests
// =============================================================================

describe('Statistics', () => {
  it('getStats() returns global statistics', () => {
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
    expect(stats.totalStaked).toBe(1200n);
    expect(stats.activeStakers).toBe(2);
    expect(stats.totalSlashed).toBe(70n);
    expect(stats.slashEventCount).toBe(1);
    expect(stats.averageStake).toBe(600n);
  });

  it('getStats() handles empty state', () => {
    const manager = createTestManager();

    const stats = manager.getStats();
    expect(stats.totalStaked).toBe(0n);
    expect(stats.activeStakers).toBe(0);
    expect(stats.totalSlashed).toBe(0n);
    expect(stats.slashEventCount).toBe(0);
    expect(stats.averageStake).toBe(0n);
  });

  it('getStakerStats() returns individual statistics', () => {
    const manager = createTestManager();
    const staker = testAddress('indiv1');
    const feedId = testFeedId('btc-usd');

    const createResult = manager.createStake(staker, 1000n, [feedId]);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      manager.activateStake(stakeId, '0xindiv' as any);
      manager.slash(stakeId, 'invalid_data'); // 100 slashed

      const stats = manager.getStakerStats(staker);
      expect(stats.address).toBe(staker);
      expect(stats.currentStake).toBe(1000n);
      expect(stats.totalSlashed).toBe(100n);
      expect(stats.feedsBacked).toBe(1);
      expect(stats.slashCount).toBe(1);
    }
  });

  it('getStakerStats() handles non-existent staker', () => {
    const manager = createTestManager();
    const staker = testAddress('nonexistent');

    const stats = manager.getStakerStats(staker);
    expect(stats.currentStake).toBe(0n);
    expect(stats.totalSlashed).toBe(0n);
    expect(stats.feedsBacked).toBe(0);
  });
});

// =============================================================================
// Event Tests
// =============================================================================

describe('Events', () => {
  it('onEvent() registers listener and receives events', () => {
    const manager = createTestManager();
    const events: StakingEvent[] = [];

    manager.onEvent((event) => events.push(event));

    const staker = testAddress('event1');
    manager.createStake(staker, 500n);

    expect(events.length).toBe(1);
    expect(events[0].type).toBe('stake:created');
    expect(events[0].staker).toBe(staker);
  });

  it('onEvent() unsubscribe works', () => {
    const manager = createTestManager();
    const events: StakingEvent[] = [];

    const unsubscribe = manager.onEvent((event) => events.push(event));

    manager.createStake(testAddress('unsub1'), 500n);
    expect(events.length).toBe(1);

    unsubscribe();

    manager.createStake(testAddress('unsub2'), 500n);
    expect(events.length).toBe(1); // Should not receive second event
  });

  it('events are emitted for all operations', () => {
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
    expect(isOk(result)).toBe(true);

    if (isOk(result)) {
      const stakeId = result.value.id;
      manager.increaseStake(stakeId, 100n);
      manager.activateStake(stakeId, '0xall' as any);
      manager.slash(stakeId, 'invalid_data');
      manager.requestWithdrawal(stakeId);
      manager.completeWithdrawal(stakeId);

      expect(events.length).toBe(5);
      expect(events[0].type).toBe('stake:created');
      expect(events[1].type).toBe('stake:increased');
      expect(events[2].type).toBe('stake:slashed');
      expect(events[3].type).toBe('stake:withdrawal_requested');
      expect(events[4].type).toBe('stake:withdrawn');
    }
  });
});

// =============================================================================
// Activation Tests
// =============================================================================

describe('Activation', () => {
  it('activateStake() activates pending stake', () => {
    const manager = createTestManager();
    const staker = testAddress('activate1');

    const createResult = manager.createStake(staker, 500n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;
      const txHash = '0xabc123' as any;

      const activateResult = manager.activateStake(stakeId, txHash);

      expect(isOk(activateResult)).toBe(true);
      if (isOk(activateResult)) {
        expect(activateResult.value.status).toBe('active');
        expect(activateResult.value.depositTxHash).toBe(txHash);
      }
    }
  });

  it('activateStake() fails for non-pending stake', () => {
    const manager = createTestManager();
    const staker = testAddress('activate2');

    const createResult = manager.createStake(staker, 500n);
    expect(isOk(createResult)).toBe(true);

    if (isOk(createResult)) {
      const stakeId = createResult.value.id;

      // Activate once
      manager.activateStake(stakeId, '0x1' as any);

      // Try to activate again
      const secondActivate = manager.activateStake(stakeId, '0x2' as any);

      expect(isErr(secondActivate)).toBe(true);
      if (isErr(secondActivate)) {
        expect(secondActivate.error.message).toContain('status: active');
      }
    }
  });
});

// =============================================================================
// Factory Function Tests
// =============================================================================

describe('Factory Functions', () => {
  it('createStakingManager() creates new instance', () => {
    const manager = createStakingManager({ minStake: 50n });
    const config = manager.getConfig();
    expect(config.minStake).toBe(50n);
  });

  it('getStakingManager() returns singleton', () => {
    const manager1 = getStakingManager();
    const manager2 = getStakingManager();
    expect(manager1 === manager2).toBe(true);
  });

  it('getConfig() returns configuration copy', () => {
    const manager = createTestManager();
    const config = manager.getConfig();

    expect(config.minStake).toBe(100n);
    expect(config.maxStake).toBe(10000n);
    expect(config.slashPercentInvalidData).toBe(10);
    expect(config.slashPercentUnavailable).toBe(5);
  });
});
