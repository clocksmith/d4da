/**
 * BroadcastChannel-based Peer Discovery
 *
 * Enables peer discovery between browser tabs on the same origin.
 * No server required - tabs directly communicate via BroadcastChannel API.
 *
 * How it works:
 * 1. Each tab announces itself on channel open
 * 2. Tabs respond to "ping" messages with their peer ID
 * 3. When a tab closes, others detect via heartbeat timeout
 * 4. Tabs can exchange WebRTC signaling messages through the channel
 *
 * This enables P2P without ANY server for same-origin scenarios.
 */

import type { PeerId } from '../catalog/types';

// =============================================================================
// Types
// =============================================================================

export interface BroadcastPeer {
  peerId: PeerId;
  lastSeen: number;
  tabId: string;
}

export type BroadcastMessage =
  | { type: 'announce'; peerId: PeerId; tabId: string }
  | { type: 'ping'; from: PeerId; tabId: string }
  | { type: 'pong'; from: PeerId; tabId: string; peers: PeerId[] }
  | { type: 'bye'; peerId: PeerId; tabId: string }
  | { type: 'offer'; from: PeerId; to: PeerId; sdp: string }
  | { type: 'answer'; from: PeerId; to: PeerId; sdp: string }
  | { type: 'ice'; from: PeerId; to: PeerId; candidate: RTCIceCandidateInit };

export interface BroadcastDiscoveryHandlers {
  onPeerDiscovered?: (peerId: PeerId) => void;
  onPeerLost?: (peerId: PeerId) => void;
  onOffer?: (from: PeerId, sdp: string) => void;
  onAnswer?: (from: PeerId, sdp: string) => void;
  onIceCandidate?: (from: PeerId, candidate: RTCIceCandidateInit) => void;
}

// =============================================================================
// Constants
// =============================================================================

const CHANNEL_NAME = 'd4da-peer-discovery';
const HEARTBEAT_INTERVAL = 5000; // Send heartbeat every 5s
const PEER_TIMEOUT = 15000; // Consider peer gone after 15s

// =============================================================================
// BroadcastDiscovery Class
// =============================================================================

/**
 * BroadcastChannel-based peer discovery for same-origin tabs
 */
export class BroadcastDiscovery {
  private channel: BroadcastChannel | null = null;
  private peerId: PeerId;
  private tabId: string;
  private handlers: BroadcastDiscoveryHandlers;
  private peers = new Map<PeerId, BroadcastPeer>();
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private lastPongTime = 0; // Throttle pong responses

  constructor(peerId: PeerId, handlers: BroadcastDiscoveryHandlers = {}) {
    this.peerId = peerId;
    this.tabId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    this.handlers = handlers;
  }

  /**
   * Start the broadcast discovery
   */
  start(): boolean {
    if (this.running) return true;

    // Check if BroadcastChannel is available
    if (typeof BroadcastChannel === 'undefined') {
      console.warn('[BroadcastDiscovery] BroadcastChannel not available');
      return false;
    }

    try {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (event) => this.handleMessage(event.data);

      // Announce ourselves
      this.broadcast({ type: 'announce', peerId: this.peerId, tabId: this.tabId });

      // Start heartbeat
      this.heartbeatTimer = setInterval(() => {
        this.broadcast({ type: 'ping', from: this.peerId, tabId: this.tabId });
      }, HEARTBEAT_INTERVAL);

      // Start cleanup of stale peers
      this.cleanupTimer = setInterval(() => {
        this.cleanupStalePeers();
      }, PEER_TIMEOUT / 2);

      this.running = true;
      console.log(`[BroadcastDiscovery] Started, peerId: ${this.peerId.slice(0, 8)}...`);
      return true;
    } catch (err) {
      console.error('[BroadcastDiscovery] Failed to start:', err);
      return false;
    }
  }

  /**
   * Stop the broadcast discovery
   */
  stop(): void {
    if (!this.running) return;

    // Announce we're leaving
    if (this.channel) {
      this.broadcast({ type: 'bye', peerId: this.peerId, tabId: this.tabId });
      this.channel.close();
      this.channel = null;
    }

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }

    this.peers.clear();
    this.running = false;
    console.log('[BroadcastDiscovery] Stopped');
  }

  /**
   * Send WebRTC offer to a specific peer
   */
  sendOffer(to: PeerId, sdp: string): void {
    this.broadcast({ type: 'offer', from: this.peerId, to, sdp });
  }

  /**
   * Send WebRTC answer to a specific peer
   */
  sendAnswer(to: PeerId, sdp: string): void {
    this.broadcast({ type: 'answer', from: this.peerId, to, sdp });
  }

  /**
   * Send ICE candidate to a specific peer
   */
  sendIceCandidate(to: PeerId, candidate: RTCIceCandidateInit): void {
    this.broadcast({ type: 'ice', from: this.peerId, to, candidate });
  }

  /**
   * Get list of discovered peers
   */
  getPeers(): PeerId[] {
    return Array.from(this.peers.keys());
  }

  /**
   * Get peer count
   */
  getPeerCount(): number {
    return this.peers.size;
  }

  /**
   * Send pong response with throttling to reduce churn
   */
  private sendThrottledPong(): void {
    const now = Date.now();
    // Throttle pong responses to max once per 500ms
    if (now - this.lastPongTime < 500) return;
    this.lastPongTime = now;

    this.broadcast({
      type: 'pong',
      from: this.peerId,
      tabId: this.tabId,
      peers: this.getPeers(),
    });
  }

  /**
   * Check if running
   */
  isRunning(): boolean {
    return this.running;
  }

  // ===========================================================================
  // Private Methods
  // ===========================================================================

  private broadcast(message: BroadcastMessage): void {
    if (this.channel) {
      this.channel.postMessage(message);
    }
  }

  private handleMessage(message: BroadcastMessage): void {
    // Ignore our own messages
    if ('tabId' in message && message.tabId === this.tabId) {
      return;
    }

    switch (message.type) {
      case 'announce':
        this.handleAnnounce(message.peerId, message.tabId);
        // Respond with throttled pong so they know about us (max once per 500ms)
        this.sendThrottledPong();
        break;

      case 'ping':
        this.updatePeer(message.from, message.tabId);
        // Respond with throttled pong
        this.sendThrottledPong();
        break;

      case 'pong':
        this.updatePeer(message.from, message.tabId);
        break;

      case 'bye':
        this.removePeer(message.peerId);
        break;

      case 'offer':
        if (message.to === this.peerId) {
          this.handlers.onOffer?.(message.from, message.sdp);
        }
        break;

      case 'answer':
        if (message.to === this.peerId) {
          this.handlers.onAnswer?.(message.from, message.sdp);
        }
        break;

      case 'ice':
        if (message.to === this.peerId) {
          this.handlers.onIceCandidate?.(message.from, message.candidate);
        }
        break;
    }
  }

  private handleAnnounce(peerId: PeerId, tabId: string): void {
    if (peerId === this.peerId) return;

    const isNew = !this.peers.has(peerId);
    this.peers.set(peerId, { peerId, lastSeen: Date.now(), tabId });

    if (isNew) {
      console.log(`[BroadcastDiscovery] Discovered peer: ${peerId.slice(0, 8)}...`);
      this.handlers.onPeerDiscovered?.(peerId);
    }
  }

  private updatePeer(peerId: PeerId, tabId: string): void {
    if (peerId === this.peerId) return;

    const existing = this.peers.get(peerId);
    if (existing) {
      existing.lastSeen = Date.now();
    } else {
      this.handleAnnounce(peerId, tabId);
    }
  }

  private removePeer(peerId: PeerId): void {
    if (this.peers.has(peerId)) {
      this.peers.delete(peerId);
      console.log(`[BroadcastDiscovery] Peer left: ${peerId.slice(0, 8)}...`);
      this.handlers.onPeerLost?.(peerId);
    }
  }

  private cleanupStalePeers(): void {
    const now = Date.now();
    for (const [peerId, peer] of this.peers) {
      if (now - peer.lastSeen > PEER_TIMEOUT) {
        this.removePeer(peerId);
      }
    }
  }
}

// =============================================================================
// Module Singleton
// =============================================================================

let globalBroadcastDiscovery: BroadcastDiscovery | null = null;

/**
 * Get the global broadcast discovery instance
 */
export function getBroadcastDiscovery(): BroadcastDiscovery | null {
  return globalBroadcastDiscovery;
}

/**
 * Initialize the global broadcast discovery
 */
export function initBroadcastDiscovery(
  peerId: PeerId,
  handlers?: BroadcastDiscoveryHandlers
): BroadcastDiscovery | null {
  if (globalBroadcastDiscovery) {
    globalBroadcastDiscovery.stop();
  }

  globalBroadcastDiscovery = new BroadcastDiscovery(peerId, handlers);
  const started = globalBroadcastDiscovery.start();

  if (!started) {
    globalBroadcastDiscovery = null;
    return null;
  }

  return globalBroadcastDiscovery;
}
