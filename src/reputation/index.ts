/**
 * Reputation Module
 *
 * Calculates and tracks contributor reputation scores (0-100).
 *
 * Score is based on:
 * - Quality (40%): Verification success rate
 * - Stake (25%): Amount staked on Base L2
 * - History (15%): Account age and consistency
 * - Volume (20%): Total data served
 *
 * @module reputation
 */

export {
  ReputationEngine,
  createReputationEngine,
  getReputationEngine,
  calculateReputation,
  calculateQualityScore,
  calculateStakeScore,
  calculateHistoryScore,
  calculateVolumeScore,
  calculateOverallScore,
  DEFAULT_WEIGHTS,
  DEFAULT_CONFIG,
} from './engine';

export type {
  ReputationRecord,
  ReputationComponents,
  ReputationInput,
  ReputationWeights,
  ReputationConfig,
} from './engine';
