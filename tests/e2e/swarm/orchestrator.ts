/**
 * Swarm Test Orchestrator
 *
 * Coordinates multi-peer Playwright tests with:
 * - Dynamic peer creation/destruction
 * - Profile-based behavior simulation
 * - Comprehensive event tracing
 * - Metrics collection and reporting
 */

import { Browser, BrowserContext, Page } from '@playwright/test';
import {
  ProfileType,
  PROFILES,
  ProfileSimulator,
  SwarmComposition,
  generatePeerAssignments,
  calculateExpectedHealth,
} from './profiles';
import { TestFeed, generateTinyFeeds, generateMediumFeeds } from './data-generators';

// =============================================================================
// Types
// =============================================================================

export interface SwarmPeer {
  id: string;
  profile: ProfileType;
  context: BrowserContext;
  page: Page;
  simulator: ProfileSimulator;
  assignedFeeds: string[];
  metrics: PeerMetrics;
}

export interface PeerMetrics {
  messagesReceived: number;
  messagesSent: number;
  bytesReceived: number;
  bytesSent: number;
  queriesHandled: number;
  queriesFailed: number;
  avgResponseTime: number;
  peakConnections: number;
  disconnectCount: number;
}

export interface TraceEvent {
  timestamp: number;
  peerId: string;
  eventType: TraceEventType;
  data: Record<string, unknown>;
}

export type TraceEventType =
  | 'peer_join'
  | 'peer_leave'
  | 'content_announce'
  | 'content_request'
  | 'content_receive'
  | 'provider_found'
  | 'provider_not_found'
  | 'dht_lookup'
  | 'dht_store'
  | 'webrtc_connect'
  | 'webrtc_disconnect'
  | 'error';

export interface SwarmMetrics {
  totalPeers: number;
  activePeers: number;
  totalFeeds: number;
  totalAnnouncements: number;
  totalQueries: number;
  successfulQueries: number;
  failedQueries: number;
  avgQueryLatency: number;
  p99QueryLatency: number;
  dhtLookups: number;
  dhtStores: number;
  webrtcConnections: number;
  bytesTransferred: number;
}

export interface SwarmConfig {
  /** Base URL to load peer page */
  baseUrl: string;
  /** Composition of the swarm */
  composition: SwarmComposition;
  /** Test feeds to distribute */
  feeds: TestFeed[];
  /** Enable detailed tracing */
  tracing: boolean;
  /** Peer startup delay (stagger joins) */
  joinDelayMs: number;
  /** Test duration in ms */
  testDurationMs: number;
}

// =============================================================================
// Swarm Orchestrator
// =============================================================================

export class SwarmOrchestrator {
  private browser: Browser;
  private config: SwarmConfig;
  private peers: Map<string, SwarmPeer> = new Map();
  private traces: TraceEvent[] = [];
  private metrics: SwarmMetrics;
  private queryLatencies: number[] = [];
  private isRunning = false;

  constructor(browser: Browser, config: SwarmConfig) {
    this.browser = browser;
    this.config = config;
    this.metrics = this.initMetrics();
  }

  private initMetrics(): SwarmMetrics {
    return {
      totalPeers: 0,
      activePeers: 0,
      totalFeeds: 0,
      totalAnnouncements: 0,
      totalQueries: 0,
      successfulQueries: 0,
      failedQueries: 0,
      avgQueryLatency: 0,
      p99QueryLatency: 0,
      dhtLookups: 0,
      dhtStores: 0,
      webrtcConnections: 0,
      bytesTransferred: 0,
    };
  }

  /**
   * Start the swarm with configured composition
   */
  async start(): Promise<void> {
    console.log(`Starting swarm: ${this.config.composition.name}`);
    console.log(`Expected health:`, calculateExpectedHealth(this.config.composition));

    this.isRunning = true;
    const assignments = generatePeerAssignments(this.config.composition);
    const initialOnlineSlots = new Map<ProfileType, number>();
    const startedByProfile = new Map<ProfileType, number>();
    for (const { profile, count } of this.config.composition.peers) {
      // Stable profiles begin available and then follow their failure model.
      // Flaky cohorts begin at their declared availability so a short browser
      // test measures churn instead of an unrealistically all-online snapshot.
      const slots = profile === 'flaky'
        ? Math.round(count * PROFILES[profile].uptimeProbability)
        : count;
      initialOnlineSlots.set(profile, slots);
    }

    // Create peers with staggered joins
    for (let i = 0; i < assignments.length; i++) {
      if (!this.isRunning) break;

      const profile = assignments[i];
      const started = startedByProfile.get(profile) ?? 0;
      await this.addPeer(profile, i, started < (initialOnlineSlots.get(profile) ?? 0));
      startedByProfile.set(profile, started + 1);

      // Stagger joins to simulate realistic network growth
      if (i < assignments.length - 1) {
        await this.sleep(this.config.joinDelayMs);
      }
    }

    // Distribute feeds to providers
    await this.distributeFeeds();

    console.log(`Swarm started with ${this.peers.size} peers`);
  }

  /**
   * Stop the swarm and collect final metrics
   */
  async stop(): Promise<SwarmMetrics> {
    this.isRunning = false;

    // Stop all simulators
    for (const peer of this.peers.values()) {
      peer.simulator.stop();
    }

    // Close all contexts
    for (const peer of this.peers.values()) {
      await peer.context.close();
    }

    this.peers.clear();
    this.metrics.activePeers = 0;
    this.calculateFinalMetrics();

    console.log(`Swarm stopped. Final metrics:`, this.metrics);
    return this.metrics;
  }

  /**
   * Add a peer to the swarm
   */
  private async addPeer(
    profile: ProfileType,
    index: number,
    initiallyOnline: boolean
  ): Promise<SwarmPeer> {
    const peerId = `peer-${profile}-${index}-${Date.now()}`;
    const context = await this.browser.newContext();
    const page = await context.newPage();

    // Set up console logging for tracing
    if (this.config.tracing) {
      page.on('console', (msg) => {
        const text = msg.text();
        if (text.startsWith('[d4da]')) {
          this.parseAndTrace(peerId, text);
        }
      });
    }

    // Navigate to peer page
    const url = `${this.config.baseUrl}/e2e-peer.html?role=${profile}&peerId=${peerId}`;
    await page.goto(url);

    // Wait for peer to be ready
    await page.waitForFunction(
      () => (window as any).d4da?.isReady() === true,
      { timeout: 30000 }
    );

    // Set up behavior simulator
    const profileConfig = PROFILES[profile];
    const simulator = new ProfileSimulator(page, profileConfig);

    const peer: SwarmPeer = {
      id: peerId,
      profile,
      context,
      page,
      simulator,
      assignedFeeds: [],
      metrics: {
        messagesReceived: 0,
        messagesSent: 0,
        bytesReceived: 0,
        bytesSent: 0,
        queriesHandled: 0,
        queriesFailed: 0,
        avgResponseTime: 0,
        peakConnections: 0,
        disconnectCount: 0,
      },
    };

    this.peers.set(peerId, peer);
    this.metrics.totalPeers++;
    await simulator.start(initiallyOnline);
    if (simulator.isCurrentlyOnline()) this.metrics.activePeers++;

    this.trace({
      timestamp: Date.now(),
      peerId,
      eventType: 'peer_join',
      data: { profile },
    });

    console.log(`Added peer: ${peerId} (${profile})`);
    return peer;
  }

  /**
   * Distribute feeds to provider peers
   */
  private async distributeFeeds(): Promise<void> {
    const providers = Array.from(this.peers.values()).filter(
      (p) => PROFILES[p.profile].feedCount > 0 && p.simulator.isCurrentlyOnline()
    );

    if (providers.length === 0) {
      console.warn('No providers in swarm to distribute feeds');
      return;
    }

    let feedIndex = 0;
    for (const feed of this.config.feeds) {
      // Round-robin distribution with profile capacity
      const provider = providers[feedIndex % providers.length];
      const capacity = PROFILES[provider.profile].feedCount;

      if (provider.assignedFeeds.length < capacity) {
        await this.assignFeed(provider, feed);
        this.metrics.totalFeeds++;
      }

      feedIndex++;
    }

    console.log(`Distributed ${this.metrics.totalFeeds} feeds to ${providers.length} providers`);
  }

  /**
   * Assign a feed to a peer
   */
  private async assignFeed(peer: SwarmPeer, feed: TestFeed): Promise<void> {
    // Inject feed data into peer
    await peer.page.evaluate(
      ({ feedId, timestamps, values }) => {
        (window as any).d4da.ingestFeed(feedId, timestamps, values);
      },
      {
        feedId: feed.id,
        timestamps: Array.from(feed.timestamps),
        values: Array.from(feed.values),
      }
    );

    // Announce to network
    await peer.page.evaluate(
      (feedId) => (window as any).d4da.announceFeed(feedId),
      feed.id
    );

    peer.assignedFeeds.push(feed.id);
    this.metrics.totalAnnouncements++;

    this.trace({
      timestamp: Date.now(),
      peerId: peer.id,
      eventType: 'content_announce',
      data: {
        feedId: feed.id,
        pointCount: feed.pointCount,
        resolution: feed.resolution,
      },
    });
  }

  /**
   * Execute a query from a random consumer peer
   */
  async executeQuery(feedId: string): Promise<{
    success: boolean;
    latencyMs: number;
    providerId?: string;
  }> {
    // Find a peer that doesn't have this feed (consumer)
    const consumers = Array.from(this.peers.values()).filter(
      (p) => !p.assignedFeeds.includes(feedId) && p.simulator.isCurrentlyOnline()
    );

    if (consumers.length === 0) {
      return { success: false, latencyMs: 0 };
    }

    const consumer = consumers[Math.floor(Math.random() * consumers.length)];
    const startTime = Date.now();

    this.trace({
      timestamp: startTime,
      peerId: consumer.id,
      eventType: 'content_request',
      data: { feedId },
    });

    this.metrics.totalQueries++;

    try {
      const result = await consumer.page.evaluate(
        async (fid) => {
          const data = await (window as any).d4da.fetchFeed(fid);
          return {
            success: !!data,
            providerId: data?.providerId,
            pointCount: data?.pointCount,
          };
        },
        feedId
      );

      const latencyMs = Date.now() - startTime;
      this.queryLatencies.push(latencyMs);

      if (result.success) {
        this.metrics.successfulQueries++;
        this.trace({
          timestamp: Date.now(),
          peerId: consumer.id,
          eventType: 'content_receive',
          data: { feedId, latencyMs, providerId: result.providerId },
        });
      } else {
        this.metrics.failedQueries++;
        this.trace({
          timestamp: Date.now(),
          peerId: consumer.id,
          eventType: 'provider_not_found',
          data: { feedId },
        });
      }

      return {
        success: result.success,
        latencyMs,
        providerId: result.providerId,
      };
    } catch (error) {
      this.metrics.failedQueries++;
      const latencyMs = Date.now() - startTime;

      this.trace({
        timestamp: Date.now(),
        peerId: consumer.id,
        eventType: 'error',
        data: { feedId, error: String(error) },
      });

      return { success: false, latencyMs };
    }
  }

  /**
   * Simulate peer churn (disconnect/reconnect)
   */
  async simulateChurn(count: number): Promise<void> {
    const peers = Array.from(this.peers.values()).filter((peer) =>
      peer.simulator.isCurrentlyOnline()
    );
    const shuffled = peers.sort(() => Math.random() - 0.5);
    const toChurn = shuffled.slice(0, count);

    for (const peer of toChurn) {
      // Disconnect
      await peer.simulator.forceOffline();
      peer.metrics.disconnectCount++;
      this.metrics.activePeers--;

      this.trace({
        timestamp: Date.now(),
        peerId: peer.id,
        eventType: 'peer_leave',
        data: { reason: 'churn' },
      });

      // Reconnect after delay
      setTimeout(async () => {
        if (this.isRunning && this.peers.has(peer.id)) {
          await peer.simulator.forceOnline();
          this.metrics.activePeers++;

          this.trace({
            timestamp: Date.now(),
            peerId: peer.id,
            eventType: 'peer_join',
            data: { reason: 'reconnect' },
          });
        }
      }, 2000 + Math.random() * 5000);
    }
  }

  /**
   * Get current swarm status
   */
  getStatus(): {
    peerCount: number;
    onlinePeers: number;
    feedsAvailable: number;
    metrics: SwarmMetrics;
  } {
    const onlinePeers = Array.from(this.peers.values()).filter((p) =>
      p.simulator.isCurrentlyOnline()
    ).length;

    const feedsAvailable = new Set(
      Array.from(this.peers.values())
        .filter((p) => p.simulator.isCurrentlyOnline())
        .flatMap((p) => p.assignedFeeds)
    ).size;

    return {
      peerCount: this.peers.size,
      onlinePeers,
      feedsAvailable,
      metrics: { ...this.metrics, activePeers: onlinePeers },
    };
  }

  /**
   * Get all trace events
   */
  getTraces(): TraceEvent[] {
    return [...this.traces];
  }

  /**
   * Get traces for a specific peer
   */
  getPeerTraces(peerId: string): TraceEvent[] {
    return this.traces.filter((t) => t.peerId === peerId);
  }

  /**
   * Export traces as JSON
   */
  exportTraces(): string {
    return JSON.stringify(this.traces, null, 2);
  }

  /**
   * Record a trace event
   */
  private trace(event: TraceEvent): void {
    if (this.config.tracing) {
      this.traces.push(event);
    }
  }

  /**
   * Parse console log and extract trace event
   */
  private parseAndTrace(peerId: string, log: string): void {
    // Parse structured logs from the peer
    // Format: [d4da] EVENT_TYPE: {json data}
    const match = log.match(/\[d4da\] (\w+): (.+)/);
    if (match) {
      try {
        const eventType = match[1].toLowerCase() as TraceEventType;
        const data = JSON.parse(match[2]);
        this.trace({
          timestamp: Date.now(),
          peerId,
          eventType,
          data,
        });

        // Update metrics based on event
        this.updateMetricsFromEvent(eventType, data);
      } catch {
        // Ignore parse errors
      }
    }
  }

  /**
   * Update metrics from trace event
   */
  private updateMetricsFromEvent(eventType: TraceEventType, data: Record<string, unknown>): void {
    switch (eventType) {
      case 'dht_lookup':
        this.metrics.dhtLookups++;
        break;
      case 'dht_store':
        this.metrics.dhtStores++;
        break;
      case 'webrtc_connect':
        this.metrics.webrtcConnections++;
        break;
    }

    if (typeof data.bytes === 'number') {
      this.metrics.bytesTransferred += data.bytes;
    }
  }

  /**
   * Calculate final aggregated metrics
   */
  private calculateFinalMetrics(): void {
    if (this.queryLatencies.length > 0) {
      this.metrics.avgQueryLatency =
        this.queryLatencies.reduce((a, b) => a + b, 0) / this.queryLatencies.length;

      const sorted = [...this.queryLatencies].sort((a, b) => a - b);
      const p99Index = Math.floor(sorted.length * 0.99);
      this.metrics.p99QueryLatency = sorted[p99Index] || sorted[sorted.length - 1];
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createSwarmOrchestrator(
  browser: Browser,
  config: Partial<SwarmConfig> & { baseUrl: string; composition: SwarmComposition }
): SwarmOrchestrator {
  const fullConfig: SwarmConfig = {
    baseUrl: config.baseUrl,
    composition: config.composition,
    feeds: config.feeds || [...generateTinyFeeds(), ...generateMediumFeeds()],
    tracing: config.tracing ?? true,
    joinDelayMs: config.joinDelayMs ?? 500,
    testDurationMs: config.testDurationMs ?? 60000,
  };

  return new SwarmOrchestrator(browser, fullConfig);
}
