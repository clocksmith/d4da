/**
 * Peer Behavior Profiles for Swarm Testing
 *
 * Defines different user archetypes with varying:
 * - Uptime patterns (stable, intermittent, flaky)
 * - Content contribution (provider, consumer, mixed)
 * - Response characteristics (fast, slow, unreliable)
 * - Resource availability (storage, bandwidth)
 */

import type { Page } from '@playwright/test';

// =============================================================================
// Profile Types
// =============================================================================

export type ProfileType = 'power' | 'casual' | 'flaky' | 'validator' | 'leech';

export interface PeerProfile {
  /** Profile identifier */
  type: ProfileType;
  /** Human-readable description */
  description: string;
  /** Probability of being online at any check (0-1) */
  uptimeProbability: number;
  /** Mean time between disconnects (ms), 0 = never disconnects */
  meanTimeBetweenFailures: number;
  /** Mean time to recover after disconnect (ms) */
  meanTimeToRecover: number;
  /** Response delay range [min, max] in ms */
  responseDelay: [number, number];
  /** Probability of dropping a request (0-1) */
  dropProbability: number;
  /** Number of feeds to provide */
  feedCount: number;
  /** Whether this peer validates content */
  validates: boolean;
  /** Simulated storage capacity in MB */
  storageCapacity: number;
  /** Simulated bandwidth in KB/s */
  bandwidth: number;
}

// =============================================================================
// Profile Definitions
// =============================================================================

export const PROFILES: Record<ProfileType, PeerProfile> = {
  /**
   * Power User: Always online, lots of content, fast responses
   * Example: Data center node, dedicated contributor
   */
  power: {
    type: 'power',
    description: 'High-uptime contributor with large dataset',
    uptimeProbability: 0.99,
    meanTimeBetweenFailures: 0, // Never fails
    meanTimeToRecover: 0,
    responseDelay: [10, 50],
    dropProbability: 0,
    feedCount: 20,
    validates: true,
    storageCapacity: 10000, // 10GB
    bandwidth: 10000, // 10MB/s
  },

  /**
   * Casual User: Usually online during work hours, moderate content
   * Example: Developer running on laptop
   */
  casual: {
    type: 'casual',
    description: 'Part-time contributor, moderate reliability',
    uptimeProbability: 0.7,
    meanTimeBetweenFailures: 30 * 60 * 1000, // 30 min average session
    meanTimeToRecover: 5 * 60 * 1000, // 5 min offline
    responseDelay: [50, 200],
    dropProbability: 0.02,
    feedCount: 5,
    validates: false,
    storageCapacity: 1000, // 1GB
    bandwidth: 1000, // 1MB/s
  },

  /**
   * Flaky User: Unreliable connection, frequent disconnects
   * Example: Mobile user, poor network conditions
   */
  flaky: {
    type: 'flaky',
    description: 'Unreliable peer with frequent disconnects',
    uptimeProbability: 0.4,
    meanTimeBetweenFailures: 2 * 60 * 1000, // 2 min average
    meanTimeToRecover: 30 * 1000, // 30 sec
    responseDelay: [200, 2000],
    dropProbability: 0.15,
    feedCount: 2,
    validates: false,
    storageCapacity: 100, // 100MB
    bandwidth: 100, // 100KB/s
  },

  /**
   * Validator: Stable node that validates and stakes
   * Example: Professional validator operator
   */
  validator: {
    type: 'validator',
    description: 'Stable validator node with staking',
    uptimeProbability: 0.999,
    meanTimeBetweenFailures: 0,
    meanTimeToRecover: 0,
    responseDelay: [20, 100],
    dropProbability: 0,
    feedCount: 10,
    validates: true,
    storageCapacity: 5000, // 5GB
    bandwidth: 5000, // 5MB/s
  },

  /**
   * Leech: Only consumes, never provides
   * Example: Free-tier user, read-only client
   */
  leech: {
    type: 'leech',
    description: 'Consumer-only, no content contribution',
    uptimeProbability: 0.5,
    meanTimeBetweenFailures: 10 * 60 * 1000,
    meanTimeToRecover: 60 * 1000,
    responseDelay: [100, 500],
    dropProbability: 0.05,
    feedCount: 0,
    validates: false,
    storageCapacity: 50, // 50MB cache only
    bandwidth: 500, // 500KB/s
  },
};

// =============================================================================
// Swarm Composition
// =============================================================================

export interface SwarmComposition {
  name: string;
  description: string;
  peers: Array<{ profile: ProfileType; count: number }>;
}

/**
 * Realistic swarm compositions for different test scenarios
 */
export const SWARM_COMPOSITIONS: Record<string, SwarmComposition> = {
  /**
   * Healthy network: Good mix of contributors
   */
  healthy: {
    name: 'Healthy Network',
    description: 'Well-balanced network with reliable peers',
    peers: [
      { profile: 'power', count: 3 },
      { profile: 'validator', count: 2 },
      { profile: 'casual', count: 10 },
      { profile: 'leech', count: 5 },
    ],
  },

  /**
   * Stressed network: Many flaky peers
   */
  stressed: {
    name: 'Stressed Network',
    description: 'High churn, unreliable conditions',
    peers: [
      { profile: 'power', count: 1 },
      { profile: 'casual', count: 5 },
      { profile: 'flaky', count: 15 },
      { profile: 'leech', count: 10 },
    ],
  },

  /**
   * Bootstrap: New network with few peers
   */
  bootstrap: {
    name: 'Bootstrap Phase',
    description: 'Early network with limited peers',
    peers: [
      { profile: 'power', count: 1 },
      { profile: 'casual', count: 2 },
      { profile: 'leech', count: 3 },
    ],
  },

  /**
   * Validator-heavy: Testing consensus scenarios
   */
  validatorHeavy: {
    name: 'Validator Heavy',
    description: 'Many validators for consensus testing',
    peers: [
      { profile: 'validator', count: 5 },
      { profile: 'power', count: 2 },
      { profile: 'casual', count: 3 },
    ],
  },

  /**
   * Adversarial: Many leeches, few providers
   */
  adversarial: {
    name: 'Adversarial',
    description: 'Stress test with mostly consumers',
    peers: [
      { profile: 'power', count: 1 },
      { profile: 'leech', count: 20 },
      { profile: 'flaky', count: 5 },
    ],
  },
};

// =============================================================================
// Behavior Simulation
// =============================================================================

/**
 * Simulates profile behavior on a page
 */
export class ProfileSimulator {
  private profile: PeerProfile;
  private page: Page;
  private isOnline = true;
  private failureTimer?: NodeJS.Timeout;
  private recoveryTimer?: NodeJS.Timeout;

  constructor(page: Page, profile: PeerProfile) {
    this.page = page;
    this.profile = profile;
  }

  /**
   * Start simulating behavior patterns
   */
  async start(initiallyOnline = true): Promise<void> {
    if (!initiallyOnline) {
      await this.setOnline(false);
      // The orchestrator selects this cohort to represent point-in-time
      // availability. Keep it offline until an explicit churn/recovery action
      // so a short test cannot randomly erase its starting condition.
      return;
    }

    if (this.profile.meanTimeBetweenFailures > 0) this.scheduleNextFailure();
  }

  /**
   * Stop simulation
   */
  stop(): void {
    if (this.failureTimer) clearTimeout(this.failureTimer);
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
    this.failureTimer = undefined;
    this.recoveryTimer = undefined;
  }

  /** Force an offline interval controlled by the orchestrator. */
  async forceOffline(): Promise<void> {
    this.stop();
    await this.setOnline(false);
  }

  /** Restore an orchestrator-controlled peer and resume profile failures. */
  async forceOnline(): Promise<void> {
    this.stop();
    await this.setOnline(true);
    if (this.profile.meanTimeBetweenFailures > 0) this.scheduleNextFailure();
  }

  /**
   * Get simulated response delay
   */
  getResponseDelay(): number {
    const [min, max] = this.profile.responseDelay;
    return min + Math.random() * (max - min);
  }

  /**
   * Check if request should be dropped
   */
  shouldDropRequest(): boolean {
    return Math.random() < this.profile.dropProbability;
  }

  /**
   * Check if peer is currently online
   */
  isCurrentlyOnline(): boolean {
    return this.isOnline;
  }

  private scheduleNextFailure(): void {
    // Exponential distribution for time to failure
    const ttf = -this.profile.meanTimeBetweenFailures * Math.log(Math.random());

    this.failureTimer = setTimeout(() => {
      this.simulateDisconnect();
    }, ttf);
  }

  private async simulateDisconnect(): Promise<void> {
    await this.setOnline(false);
    this.scheduleRecovery();
  }

  private async simulateReconnect(): Promise<void> {
    await this.setOnline(true);

    // Schedule next failure
    this.scheduleNextFailure();
  }

  private scheduleRecovery(): void {
    const ttr = -this.profile.meanTimeToRecover * Math.log(Math.random());
    this.recoveryTimer = setTimeout(() => {
      void this.simulateReconnect();
    }, Math.max(ttr, 1000)); // At least 1 second offline
  }

  private async setOnline(online: boolean): Promise<void> {
    if (this.isOnline === online) return;

    this.isOnline = online;
    console.log(`[${this.profile.type}] Simulated ${online ? 'reconnect' : 'disconnect'}`);
    await this.page.evaluate((nextOnline) => {
      if (nextOnline) return (window as any).d4da?.simulateOnline?.();
      return (window as any).d4da?.simulateOffline?.();
    }, online);
  }
}

// =============================================================================
// Utilities
// =============================================================================

/**
 * Generate peer assignments for a swarm composition
 */
export function generatePeerAssignments(
  composition: SwarmComposition
): ProfileType[] {
  const assignments: ProfileType[] = [];

  for (const { profile, count } of composition.peers) {
    for (let i = 0; i < count; i++) {
      assignments.push(profile);
    }
  }

  // Shuffle to avoid clustering
  for (let i = assignments.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [assignments[i], assignments[j]] = [assignments[j], assignments[i]];
  }

  return assignments;
}

/**
 * Calculate expected network health for a composition
 */
export function calculateExpectedHealth(composition: SwarmComposition): {
  expectedOnlinePeers: number;
  expectedProviders: number;
  expectedValidators: number;
  redundancyFactor: number;
} {
  let totalPeers = 0;
  let expectedOnline = 0;
  let providers = 0;
  let validators = 0;

  for (const { profile, count } of composition.peers) {
    const p = PROFILES[profile];
    totalPeers += count;
    expectedOnline += count * p.uptimeProbability;
    if (p.feedCount > 0) providers += count * p.uptimeProbability;
    if (p.validates) validators += count * p.uptimeProbability;
  }

  return {
    expectedOnlinePeers: Math.round(expectedOnline),
    expectedProviders: Math.round(providers),
    expectedValidators: Math.round(validators),
    redundancyFactor: providers / Math.max(1, totalPeers - providers),
  };
}
