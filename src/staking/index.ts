/**
 * Staking Module
 *
 * Manages stake operations on Base L2:
 * - Create/increase stakes with USDC
 * - Request withdrawals (7-day cooldown)
 * - Handle slashing for invalid data
 * - Track stake status and statistics
 *
 * Staking is used to:
 * - Increase reputation score (stake component = 25%)
 * - Enable high-value data feeds
 * - Provide economic security via slashing
 *
 * @module staking
 */

// Types
export type {
  Stake,
  SlashEvent,
  SlashReason,
  StakeStatus,
  StakingConfig,
  StakingEvent,
  StakingEventType,
  StakingStats,
  StakerStats,
} from './types';

export { DEFAULT_STAKING_CONFIG } from './types';

// Manager
export {
  StakingManager,
  createStakingManager,
  getStakingManager,
} from './manager';
