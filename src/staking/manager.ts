/**
 * Staking Manager
 *
 * Manages stake operations on Base L2:
 * - Create/increase stakes
 * - Request withdrawals
 * - Handle slashing
 * - Track stake status
 */

import type { Address, Timestamp, TxHash, FeedId } from '../catalog/types';
import { timestamp } from '../catalog/types';
import type { Result } from '../lib/result';
import { ok, err } from '../lib/result';
import type {
  Stake,
  SlashEvent,
  SlashReason,
  StakingConfig,
  StakingEvent,
  StakingStats,
  StakerStats,
} from './types';
import { DEFAULT_STAKING_CONFIG } from './types';

// =============================================================================
// Staking Manager Class
// =============================================================================

/**
 * Manages staking operations.
 *
 * Note: This is a local state manager. Actual on-chain operations
 * require integration with the staking contract via WalletManager.
 */
export class StakingManager {
  private config: StakingConfig;
  private stakes: Map<string, Stake> = new Map();
  private slashEvents: SlashEvent[] = [];
  private eventListeners: ((event: StakingEvent) => void)[] = [];

  constructor(config: Partial<StakingConfig> = {}) {
    this.config = { ...DEFAULT_STAKING_CONFIG, ...config };
  }

  // ===========================================================================
  // Stake Operations
  // ===========================================================================

  /**
   * Create a new stake.
   *
   * @param staker - Staker address
   * @param amount - Stake amount (USDC, 6 decimals)
   * @param feedIds - Feed IDs to back with this stake
   * @returns New stake record
   */
  createStake(
    staker: Address,
    amount: bigint,
    feedIds: FeedId[] = []
  ): Result<Stake, Error> {
    // Validate amount
    if (amount <= 0n) {
      return err(new Error('Stake amount must be positive'));
    }
    if (amount < this.config.minStake) {
      return err(new Error(`Stake amount ${amount} below minimum ${this.config.minStake}`));
    }

    // Check if staker already has a stake
    const existing = this.getStakeByAddress(staker);
    if (existing) {
      return err(new Error('Staker already has an active stake. Use increaseStake() instead.'));
    }

    const now = timestamp(Date.now());
    const stake: Stake = {
      id: crypto.randomUUID(),
      staker,
      amount,
      createdAt: now,
      updatedAt: now,
      status: 'pending', // Will be 'active' after on-chain confirmation
      feedIds,
      slashedAmount: 0n,
    };

    this.stakes.set(stake.id, stake);
    this.emitEvent({
      type: 'stake:created',
      timestamp: now,
      stakeId: stake.id,
      staker,
      amount,
    });

    return ok(stake);
  }

  /**
   * Increase an existing stake.
   */
  increaseStake(stakeId: string, additionalAmount: bigint): Result<Stake, Error> {
    if (additionalAmount <= 0n) {
      return err(new Error('Additional amount must be positive'));
    }

    const stake = this.stakes.get(stakeId);
    if (!stake) {
      return err(new Error('Stake not found'));
    }

    if (stake.status !== 'active' && stake.status !== 'pending') {
      return err(new Error(`Cannot increase stake with status: ${stake.status}`));
    }

    const newAmount = stake.amount + additionalAmount;
    if (newAmount > this.config.maxStake) {
      return err(new Error(`New amount ${newAmount} exceeds maximum ${this.config.maxStake}`));
    }

    const now = timestamp(Date.now());
    stake.amount = newAmount;
    stake.updatedAt = now;

    this.emitEvent({
      type: 'stake:increased',
      timestamp: now,
      stakeId: stake.id,
      staker: stake.staker,
      amount: additionalAmount,
      details: { newTotal: newAmount },
    });

    return ok(stake);
  }

  /**
   * Request stake withdrawal.
   * Initiates cooldown period before withdrawal is allowed.
   */
  requestWithdrawal(stakeId: string): Result<Stake, Error> {
    const stake = this.stakes.get(stakeId);
    if (!stake) {
      return err(new Error('Stake not found'));
    }

    if (stake.status !== 'active') {
      return err(new Error(`Cannot withdraw stake with status: ${stake.status}`));
    }

    const now = timestamp(Date.now());
    stake.status = 'withdrawing';
    stake.unlockAt = timestamp((now as number) + this.config.withdrawalCooldown);
    stake.updatedAt = now;

    this.emitEvent({
      type: 'stake:withdrawal_requested',
      timestamp: now,
      stakeId: stake.id,
      staker: stake.staker,
      amount: stake.amount,
      details: { unlockAt: stake.unlockAt },
    });

    return ok(stake);
  }

  /**
   * Complete stake withdrawal after cooldown.
   */
  completeWithdrawal(stakeId: string): Result<Stake, Error> {
    const stake = this.stakes.get(stakeId);
    if (!stake) {
      return err(new Error('Stake not found'));
    }

    if (stake.status !== 'withdrawing') {
      return err(new Error(`Cannot complete withdrawal for stake with status: ${stake.status}`));
    }

    const now = Date.now();
    if (stake.unlockAt && now < (stake.unlockAt as number)) {
      const remaining = (stake.unlockAt as number) - now;
      const days = Math.ceil(remaining / (24 * 60 * 60 * 1000));
      return err(new Error(`Withdrawal locked for ${days} more days`));
    }

    stake.status = 'withdrawn';
    stake.updatedAt = timestamp(now);

    this.emitEvent({
      type: 'stake:withdrawn',
      timestamp: timestamp(now),
      stakeId: stake.id,
      staker: stake.staker,
      amount: stake.amount - stake.slashedAmount,
    });

    return ok(stake);
  }

  // ===========================================================================
  // Slashing
  // ===========================================================================

  /**
   * Slash a stake for invalid data or unavailability.
   */
  slash(
    stakeId: string,
    reason: SlashReason,
    feedId?: FeedId,
    evidenceHash?: string
  ): Result<SlashEvent, Error> {
    const stake = this.stakes.get(stakeId);
    if (!stake) {
      return err(new Error('Stake not found'));
    }

    if (stake.status === 'withdrawn' || stake.status === 'slashed') {
      return err(new Error(`Cannot slash stake with status: ${stake.status}`));
    }

    // Calculate slash amount based on reason
    const slashPercent = reason === 'invalid_data'
      ? this.config.slashPercentInvalidData
      : this.config.slashPercentUnavailable;

    const slashAmount = (stake.amount * BigInt(slashPercent)) / 100n;
    const now = timestamp(Date.now());

    // Update stake
    stake.slashedAmount += slashAmount;
    stake.updatedAt = now;

    // If slashed more than 50% of original, mark as slashed
    if (stake.slashedAmount * 2n >= stake.amount) {
      stake.status = 'slashed';
    }

    // Create slash event
    const event: SlashEvent = {
      id: crypto.randomUUID(),
      stakeId,
      staker: stake.staker,
      amount: slashAmount,
      reason,
      feedId,
      evidenceHash,
      timestamp: now,
    };

    this.slashEvents.push(event);

    this.emitEvent({
      type: 'stake:slashed',
      timestamp: now,
      stakeId,
      staker: stake.staker,
      amount: slashAmount,
      details: { reason, feedId, totalSlashed: stake.slashedAmount },
    });

    return ok(event);
  }

  // ===========================================================================
  // Queries
  // ===========================================================================

  /**
   * Get stake by ID.
   */
  getStake(stakeId: string): Stake | null {
    return this.stakes.get(stakeId) || null;
  }

  /**
   * Get stake by staker address.
   */
  getStakeByAddress(staker: Address): Stake | null {
    for (const stake of this.stakes.values()) {
      if (stake.staker.toLowerCase() === staker.toLowerCase()) {
        return stake;
      }
    }
    return null;
  }

  /**
   * Get all stakes for a feed.
   */
  getStakesForFeed(feedId: FeedId): Stake[] {
    return Array.from(this.stakes.values()).filter(
      (s) => s.feedIds.includes(feedId) && s.status === 'active'
    );
  }

  /**
   * Get total stake backing a feed.
   */
  getTotalStakeForFeed(feedId: FeedId): bigint {
    return this.getStakesForFeed(feedId).reduce(
      (sum, s) => sum + s.amount - s.slashedAmount,
      0n
    );
  }

  /**
   * Get slash events for a stake.
   */
  getSlashEvents(stakeId: string): SlashEvent[] {
    return this.slashEvents.filter((e) => e.stakeId === stakeId);
  }

  /**
   * Get global staking statistics.
   */
  getStats(): StakingStats {
    const activeStakes = Array.from(this.stakes.values()).filter(
      (s) => s.status === 'active' || s.status === 'pending'
    );

    const totalStaked = activeStakes.reduce((sum, s) => sum + s.amount, 0n);
    const totalSlashed = this.slashEvents.reduce((sum, e) => sum + e.amount, 0n);

    return {
      totalStaked,
      activeStakers: activeStakes.length,
      totalSlashed,
      slashEventCount: this.slashEvents.length,
      averageStake: activeStakes.length > 0 ? totalStaked / BigInt(activeStakes.length) : 0n,
    };
  }

  /**
   * Get statistics for a specific staker.
   */
  getStakerStats(address: Address): StakerStats {
    const stake = this.getStakeByAddress(address);
    const slashEvents = stake ? this.getSlashEvents(stake.id) : [];

    return {
      address,
      currentStake: stake?.amount ?? 0n,
      totalStaked: stake?.amount ?? 0n,
      totalWithdrawn: stake?.status === 'withdrawn' ? stake.amount - stake.slashedAmount : 0n,
      totalSlashed: stake?.slashedAmount ?? 0n,
      feedsBacked: stake?.feedIds.length ?? 0,
      slashCount: slashEvents.length,
    };
  }

  // ===========================================================================
  // Events
  // ===========================================================================

  /**
   * Register event listener.
   */
  onEvent(listener: (event: StakingEvent) => void): () => void {
    this.eventListeners.push(listener);
    return () => {
      const index = this.eventListeners.indexOf(listener);
      if (index >= 0) {
        this.eventListeners.splice(index, 1);
      }
    };
  }

  /**
   * Emit event to all listeners.
   */
  private emitEvent(event: StakingEvent): void {
    for (const listener of this.eventListeners) {
      try {
        listener(event);
      } catch (e) {
        console.error('[Staking] Event listener error:', e);
      }
    }
  }

  // ===========================================================================
  // Configuration
  // ===========================================================================

  /**
   * Get current configuration.
   */
  getConfig(): StakingConfig {
    return { ...this.config };
  }

  /**
   * Activate a pending stake (called after on-chain confirmation).
   */
  activateStake(stakeId: string, txHash: TxHash): Result<Stake, Error> {
    const stake = this.stakes.get(stakeId);
    if (!stake) {
      return err(new Error('Stake not found'));
    }

    if (stake.status !== 'pending') {
      return err(new Error(`Cannot activate stake with status: ${stake.status}`));
    }

    stake.status = 'active';
    stake.depositTxHash = txHash;
    stake.updatedAt = timestamp(Date.now());

    return ok(stake);
  }
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Create a new staking manager.
 */
export function createStakingManager(
  config?: Partial<StakingConfig>
): StakingManager {
  return new StakingManager(config);
}

// =============================================================================
// Global Singleton
// =============================================================================

let globalManager: StakingManager | null = null;

/**
 * Get the global staking manager.
 */
export function getStakingManager(): StakingManager {
  if (!globalManager) {
    globalManager = new StakingManager();
  }
  return globalManager;
}
