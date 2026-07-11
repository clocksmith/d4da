/**
 * Swarm Testing Module
 *
 * Exports for programmatic swarm testing:
 *
 * @example
 * ```typescript
 * import { createSwarmOrchestrator, SWARM_COMPOSITIONS, generateMediumFeeds } from './swarm';
 *
 * const orchestrator = createSwarmOrchestrator(browser, {
 *   baseUrl: 'http://127.0.0.1:5173',
 *   composition: SWARM_COMPOSITIONS.healthy,
 *   feeds: generateMediumFeeds(),
 * });
 *
 * await orchestrator.start();
 * const result = await orchestrator.executeQuery('feed-id');
 * const metrics = await orchestrator.stop();
 * ```
 */

// Profiles - types
export type { ProfileType, PeerProfile, SwarmComposition } from './profiles';

// Profiles - values
export {
  PROFILES,
  SWARM_COMPOSITIONS,
  ProfileSimulator,
  generatePeerAssignments,
  calculateExpectedHealth,
} from './profiles';

// Data generators - types
export type {
  TestFeed,
  DataPattern,
  FeedGeneratorOptions,
  AlignmentScenario,
  SizeEstimate,
} from './data-generators';

// Data generators - values
export {
  generateFeed,
  generateTinyFeeds,
  generateMediumFeeds,
  generateLargeFeeds,
  generateAlignmentScenarios,
  estimateFeedSetSize,
} from './data-generators';

// Orchestrator - types
export type {
  SwarmPeer,
  PeerMetrics,
  TraceEvent,
  TraceEventType,
  SwarmMetrics,
  SwarmConfig,
} from './orchestrator';

// Orchestrator - values
export { SwarmOrchestrator, createSwarmOrchestrator } from './orchestrator';
