/**
 * Swarm Integration Tests
 *
 * Comprehensive P2P network tests with realistic conditions:
 * - Multiple peer profiles (power, casual, flaky, leech)
 * - Various network compositions
 * - Data sharing and discovery
 * - Churn and resilience
 *
 * Run with: npx playwright test tests/e2e/swarm/swarm.spec.ts --workers=1
 *
 * For stress testing with many peers:
 * npx playwright test tests/e2e/swarm/swarm.spec.ts --workers=1 --timeout=300000
 */

import { test, expect } from '@playwright/test';
import { createSwarmOrchestrator, SwarmOrchestrator } from './orchestrator';
import { SWARM_COMPOSITIONS, calculateExpectedHealth } from './profiles';
import {
  generateTinyFeeds,
  generateMediumFeeds,
  generateLargeFeeds,
  generateAlignmentScenarios,
  estimateFeedSetSize,
} from './data-generators';

// Increase timeout for swarm tests
test.setTimeout(120000);

// =============================================================================
// Helper Functions
// =============================================================================

async function waitForNetworkStability(
  orchestrator: SwarmOrchestrator,
  minOnlinePeers: number,
  timeoutMs = 30000
): Promise<boolean> {
  const startTime = Date.now();
  while (Date.now() - startTime < timeoutMs) {
    const status = orchestrator.getStatus();
    if (status.onlinePeers >= minOnlinePeers) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// =============================================================================
// Swarm Lifecycle Tests
// =============================================================================

test.describe('Swarm Lifecycle', () => {
  test.describe.configure({ mode: 'serial' });

  test('healthy swarm boots and stabilizes', async ({ browser }) => {
    const composition = SWARM_COMPOSITIONS.healthy;
    const expected = calculateExpectedHealth(composition);

    const orchestrator = createSwarmOrchestrator(browser, {
      baseUrl: 'http://127.0.0.1:5173',
      composition,
      feeds: generateTinyFeeds(),
      tracing: true,
      joinDelayMs: 200,
    });

    try {
      await orchestrator.start();

      const stable = await waitForNetworkStability(
        orchestrator,
        expected.expectedOnlinePeers * 0.8
      );
      expect(stable).toBe(true);

      const status = orchestrator.getStatus();
      console.log('Healthy swarm status:', status);

      expect(status.peerCount).toBe(20); // 3 + 2 + 10 + 5
      expect(status.onlinePeers).toBeGreaterThan(15);
      expect(status.feedsAvailable).toBeGreaterThan(0);
    } finally {
      await orchestrator.stop();
    }
  });

  test('bootstrap swarm with minimal peers', async ({ browser }) => {
    const composition = SWARM_COMPOSITIONS.bootstrap;

    const orchestrator = createSwarmOrchestrator(browser, {
      baseUrl: 'http://127.0.0.1:5173',
      composition,
      feeds: generateTinyFeeds(),
      joinDelayMs: 100,
    });

    try {
      await orchestrator.start();

      const status = orchestrator.getStatus();
      console.log('Bootstrap swarm status:', status);

      expect(status.peerCount).toBe(6);
      expect(status.feedsAvailable).toBeGreaterThan(0);
    } finally {
      await orchestrator.stop();
    }
  });

  test('stressed swarm handles flaky peers', async ({ browser }) => {
    const composition = SWARM_COMPOSITIONS.stressed;

    const orchestrator = createSwarmOrchestrator(browser, {
      baseUrl: 'http://127.0.0.1:5173',
      composition,
      feeds: generateTinyFeeds(),
      joinDelayMs: 100,
    });

    try {
      await orchestrator.start();

      // Wait for initial stabilization
      await new Promise((r) => setTimeout(r, 5000));

      const status = orchestrator.getStatus();
      console.log('Stressed swarm status:', status);

      // With flaky peers, expect lower online count
      expect(status.peerCount).toBe(31);
      // One power peer, five casual peers, ten leeches, and 40% of the fifteen
      // flaky peers start online. Active flaky peers may fail from there.
      expect(status.onlinePeers).toBeLessThanOrEqual(22);
    } finally {
      await orchestrator.stop();
    }
  });
});

// =============================================================================
// Data Sharing Tests
// =============================================================================

test.describe('Data Sharing', () => {
  test.describe.configure({ mode: 'serial' });

  let orchestrator: SwarmOrchestrator;

  test.beforeEach(async ({ browser }) => {
    orchestrator = createSwarmOrchestrator(browser, {
      baseUrl: 'http://127.0.0.1:5173',
      composition: SWARM_COMPOSITIONS.healthy,
      feeds: generateMediumFeeds(),
      tracing: true,
      joinDelayMs: 200,
    });
    await orchestrator.start();
    await waitForNetworkStability(orchestrator, 15);
  });

  test.afterEach(async () => {
    await orchestrator.stop();
  });

  test('consumer can discover and fetch feed from provider', async () => {
    const feeds = generateMediumFeeds();
    const targetFeed = feeds[0];

    const result = await orchestrator.executeQuery(targetFeed.id);

    expect(result.success).toBe(true);
    expect(result.latencyMs).toBeLessThan(10000);
    expect(result.providerId).toBeDefined();

    console.log(`Query succeeded in ${result.latencyMs}ms from ${result.providerId}`);
  });

  test('multiple queries succeed with acceptable latency', async () => {
    const feeds = generateMediumFeeds();
    const results: Array<{ success: boolean; latencyMs: number }> = [];

    // Run 10 queries
    for (const feed of feeds) {
      const result = await orchestrator.executeQuery(feed.id);
      results.push(result);
    }

    const successCount = results.filter((r) => r.success).length;
    const avgLatency =
      results.reduce((sum, r) => sum + r.latencyMs, 0) / results.length;

    console.log(`Queries: ${successCount}/${results.length} succeeded`);
    console.log(`Average latency: ${avgLatency.toFixed(0)}ms`);

    expect(successCount).toBeGreaterThan(results.length * 0.7); // 70% success
    expect(avgLatency).toBeLessThan(5000);
  });

  test('query metrics are tracked correctly', async () => {
    const feeds = generateTinyFeeds();

    for (const feed of feeds) {
      await orchestrator.executeQuery(feed.id);
    }

    const status = orchestrator.getStatus();
    const metrics = status.metrics;

    expect(metrics.totalQueries).toBe(feeds.length);
    expect(metrics.successfulQueries + metrics.failedQueries).toBe(feeds.length);
    expect(metrics.dhtLookups).toBeGreaterThan(0);
  });
});

// =============================================================================
// Churn Resilience Tests
// =============================================================================

test.describe('Churn Resilience', () => {
  test.describe.configure({ mode: 'serial' });

  test('network survives peer churn', async ({ browser }) => {
    const orchestrator = createSwarmOrchestrator(browser, {
      baseUrl: 'http://127.0.0.1:5173',
      composition: SWARM_COMPOSITIONS.healthy,
      feeds: generateTinyFeeds(),
      tracing: true,
    });

    try {
      await orchestrator.start();
      await waitForNetworkStability(orchestrator, 15);

      // Record pre-churn status
      const preChurn = orchestrator.getStatus();
      console.log('Pre-churn:', preChurn);

      // Simulate churn (disconnect 5 peers)
      await orchestrator.simulateChurn(5);

      // Wait for churn to take effect
      await new Promise((r) => setTimeout(r, 3000));

      const duringChurn = orchestrator.getStatus();
      console.log('During churn:', duringChurn);

      // Verify some peers went offline
      expect(duringChurn.onlinePeers).toBeLessThan(preChurn.onlinePeers);

      // Wait for recovery
      await new Promise((r) => setTimeout(r, 8000));

      const postChurn = orchestrator.getStatus();
      console.log('Post-churn:', postChurn);

      // Peers should recover
      expect(postChurn.onlinePeers).toBeGreaterThan(duringChurn.onlinePeers);
    } finally {
      await orchestrator.stop();
    }
  });

  test('queries succeed during churn', async ({ browser }) => {
    const orchestrator = createSwarmOrchestrator(browser, {
      baseUrl: 'http://127.0.0.1:5173',
      composition: SWARM_COMPOSITIONS.healthy,
      feeds: generateTinyFeeds(),
    });

    try {
      await orchestrator.start();
      await waitForNetworkStability(orchestrator, 15);

      const feeds = generateTinyFeeds();
      const results: boolean[] = [];

      // Run queries while simulating churn
      for (let i = 0; i < 5; i++) {
        // Trigger some churn
        if (i % 2 === 0) {
          orchestrator.simulateChurn(2);
        }

        for (const feed of feeds) {
          const result = await orchestrator.executeQuery(feed.id);
          results.push(result.success);
        }

        await new Promise((r) => setTimeout(r, 1000));
      }

      const successRate = results.filter(Boolean).length / results.length;
      console.log(`Success rate during churn: ${(successRate * 100).toFixed(1)}%`);

      // Should maintain at least 50% success during heavy churn
      expect(successRate).toBeGreaterThanOrEqual(0.5);
    } finally {
      await orchestrator.stop();
    }
  });
});

// =============================================================================
// Feed Alignment Tests
// =============================================================================

test.describe('Cross-Feed Alignment', () => {
  test('aligned feeds can be discovered and fetched together', async ({ browser }) => {
    const scenarios = generateAlignmentScenarios();
    const cryptoScenario = scenarios.find((s) => s.name === 'Crypto Correlation')!;

    const orchestrator = createSwarmOrchestrator(browser, {
      baseUrl: 'http://127.0.0.1:5173',
      composition: SWARM_COMPOSITIONS.healthy,
      feeds: cryptoScenario.feeds,
    });

    try {
      await orchestrator.start();
      await waitForNetworkStability(orchestrator, 15);

      // Query both correlated feeds
      const btcResult = await orchestrator.executeQuery('align-btc');
      const ethResult = await orchestrator.executeQuery('align-eth');

      expect(btcResult.success).toBe(true);
      expect(ethResult.success).toBe(true);

      console.log('Correlated feeds fetched successfully');
      console.log(`BTC latency: ${btcResult.latencyMs}ms`);
      console.log(`ETH latency: ${ethResult.latencyMs}ms`);
    } finally {
      await orchestrator.stop();
    }
  });
});

// =============================================================================
// Stress Tests (Long Running)
// =============================================================================

test.describe('Stress Tests', () => {
  // These tests are marked slow and may need increased timeout
  test.describe.configure({ mode: 'serial' });

  test('large dataset transfer', async ({ browser }) => {
    test.slow(); // Mark as slow test

    const largeFeeds = generateLargeFeeds();
    const sizeEstimate = estimateFeedSetSize(largeFeeds);
    console.log(`Testing with ${sizeEstimate.totalMB}MB across ${sizeEstimate.feedCount} feeds`);

    const orchestrator = createSwarmOrchestrator(browser, {
      baseUrl: 'http://127.0.0.1:5173',
      composition: SWARM_COMPOSITIONS.healthy,
      feeds: largeFeeds,
      joinDelayMs: 300,
    });

    try {
      await orchestrator.start();
      await waitForNetworkStability(orchestrator, 15);

      // Query each large feed
      for (const feed of largeFeeds) {
        const result = await orchestrator.executeQuery(feed.id);
        console.log(`${feed.name}: ${result.success ? 'OK' : 'FAIL'} in ${result.latencyMs}ms`);
      }

      const metrics = orchestrator.getStatus().metrics;
      console.log('Stress test metrics:', metrics);

      expect(metrics.successfulQueries).toBeGreaterThan(0);
    } finally {
      await orchestrator.stop();
    }
  });

  test('adversarial conditions (many leeches)', async ({ browser }) => {
    test.slow();

    const orchestrator = createSwarmOrchestrator(browser, {
      baseUrl: 'http://127.0.0.1:5173',
      composition: SWARM_COMPOSITIONS.adversarial,
      feeds: generateMediumFeeds(),
      joinDelayMs: 100,
    });

    try {
      await orchestrator.start();

      // With only 1 power provider and 20 leeches, stress the single provider
      const feeds = generateMediumFeeds();
      const results: boolean[] = [];

      for (const feed of feeds) {
        const result = await orchestrator.executeQuery(feed.id);
        results.push(result.success);
      }

      const successRate = results.filter(Boolean).length / results.length;
      console.log(`Adversarial success rate: ${(successRate * 100).toFixed(1)}%`);

      // Even under stress, should get some queries through
      expect(successRate).toBeGreaterThan(0.3);
    } finally {
      await orchestrator.stop();
    }
  });
});

// =============================================================================
// Tracing Tests
// =============================================================================

test.describe('Tracing', () => {
  test('trace events are captured', async ({ browser }) => {
    const orchestrator = createSwarmOrchestrator(browser, {
      baseUrl: 'http://127.0.0.1:5173',
      composition: SWARM_COMPOSITIONS.bootstrap,
      feeds: generateTinyFeeds(),
      tracing: true,
    });

    try {
      await orchestrator.start();
      await new Promise((r) => setTimeout(r, 3000));

      // Execute a query to generate trace events
      const feeds = generateTinyFeeds();
      await orchestrator.executeQuery(feeds[0].id);

      const traces = orchestrator.getTraces();
      console.log(`Captured ${traces.length} trace events`);

      // Should have join events for all peers
      const joinEvents = traces.filter((t) => t.eventType === 'peer_join');
      expect(joinEvents.length).toBeGreaterThan(0);

      // Should have announce events
      const announceEvents = traces.filter((t) => t.eventType === 'content_announce');
      expect(announceEvents.length).toBeGreaterThan(0);

      // Should have request event
      const requestEvents = traces.filter((t) => t.eventType === 'content_request');
      expect(requestEvents.length).toBe(1);

      // Export traces for inspection
      const exportedTraces = orchestrator.exportTraces();
      expect(JSON.parse(exportedTraces)).toBeInstanceOf(Array);
    } finally {
      await orchestrator.stop();
    }
  });
});
