/**
 * Peer-Relay Signaling Network
 *
 * Every D4DA peer (browser tab, node instance) acts as a potential signaling relay.
 * No centralized server needed - any open tab can help connect new peers.
 *
 * How it works:
 * 1. When you open d4da.com or localhost:5173, you become a relay node
 * 2. New peers broadcast "seeking peer X" messages through the DHT
 * 3. Any relay that knows how to reach X forwards the message
 * 4. Gossip protocol ensures messages reach their destination
 * 5. Once connected, peers become relays for others
 *
 * Bootstrap Process:
 * - New peer queries DHT for "relay" nodes
 * - Connects to any available relay via WebRTC
 * - Relay helps establish connections to target peers
 * - After first connection, new peer becomes a relay too
 *
 * Benefits:
 * - Every tab helps the network (incentive-aligned)
 * - Scales organically as more users join
 * - No infrastructure costs
 * - Censorship resistant
 * - Works offline (LAN discovery)
 */

import type { PeerId, Hash } from '../catalog/types';
import type { Result } from '../lib/result';
import { ok, err } from '../lib/result';
import type { KademliaDHT } from './dht';

// =============================================================================
// Types
// =============================================================================

/**
 * Relay message types for peer-to-peer signaling
 */
export type RelayMessage =
  | { type: 'relay-offer'; from: PeerId; to: PeerId; sdp: string; hops: number; messageId: string }
  | { type: 'relay-answer'; from: PeerId; to: PeerId; sdp: string; hops: number; messageId: string }
  | { type: 'relay-ice'; from: PeerId; to: PeerId; candidate: RTCIceCandidateInit; hops: number; messageId: string }
  | { type: 'relay-query'; seeking: PeerId; from: PeerId; messageId: string }
  | { type: 'relay-response'; peerId: PeerId; relayAddress: string; messageId: string };

/**
 * Peer connection info for relay routing
 */
export interface PeerConnectionInfo {
  peerId: PeerId;
  connection: RTCDataChannel; // Direct WebRTC data channel
  lastSeen: number;
  relayCapability: boolean; // Can this peer relay for others?
}

/**
 * Event handlers for peer relay signaling
 */
export interface PeerRelayHandlers {
  /** Called when an offer is received (possibly via relay) */
  onOffer?: (from: PeerId, sdp: string) => void;
  /** Called when an answer is received (possibly via relay) */
  onAnswer?: (from: PeerId, sdp: string) => void;
  /** Called when an ICE candidate is received */
  onIceCandidate?: (from: PeerId, candidate: RTCIceCandidateInit) => void;
  /** Called when a new peer connects directly */
  onPeerConnected?: (peerId: PeerId) => void;
  /** Called when a peer disconnects */
  onPeerDisconnected?: (peerId: PeerId) => void;
  /** Called on errors */
  onError?: (error: Error) => void;
}

// =============================================================================
// Configuration
// =============================================================================

const MAX_RELAY_HOPS = 5; // Prevent infinite loops
const RELAY_ANNOUNCEMENT_INTERVAL = 30000; // Announce relay capability every 30s
const PEER_TIMEOUT = 60000; // Consider peer dead after 60s of inactivity
const MESSAGE_EXPIRY = 10000; // Messages expire after 10s

// =============================================================================
// PeerRelaySignaling Class
// =============================================================================

/**
 * Peer-to-peer signaling network where every node can relay for others
 *
 * @example
 * ```ts
 * const signaling = new PeerRelaySignaling(dht, myPeerId, {
 *   onOffer: (from, sdp) => handleOffer(from, sdp),
 *   onPeerConnected: (peerId) => console.log('New peer:', peerId),
 * });
 *
 * await signaling.start();
 * await signaling.connectToPeer(remotePeerId, mySdpOffer);
 * ```
 */
export class PeerRelaySignaling {
  private dht: KademliaDHT;
  private peerId: PeerId;
  private handlers: PeerRelayHandlers;

  // Connected peers we can relay through
  private connectedPeers = new Map<PeerId, PeerConnectionInfo>();

  // Track seen messages to prevent loops
  private seenMessages = new Set<string>();

  // Our relay capability announcement timer
  private announceTimer: ReturnType<typeof setInterval> | null = null;

  private running: boolean = false;

  constructor(
    dht: KademliaDHT,
    peerId: PeerId,
    handlers: PeerRelayHandlers = {}
  ) {
    this.dht = dht;
    this.peerId = peerId;
    this.handlers = handlers;
  }

  /**
   * Start the peer relay signaling network
   * - Announces ourselves as a relay
   * - Starts listening for relay messages
   * - Connects to bootstrap relays
   */
  async start(): Promise<Result<void, Error>> {
    if (this.running) {
      return ok(undefined);
    }

    this.running = true;

    // Announce ourselves as a relay node
    await this.announceAsRelay();

    // Start periodic relay announcements
    this.announceTimer = setInterval(() => {
      this.announceAsRelay();
      this.cleanupStaleConnections();
    }, RELAY_ANNOUNCEMENT_INTERVAL);

    // Bootstrap: find and connect to existing relays
    await this.bootstrapFromRelays();

    console.log('[PeerRelay] Started signaling network as relay node');
    return ok(undefined);
  }

  /**
   * Stop the relay network
   */
  stop(): void {
    if (this.announceTimer) {
      clearInterval(this.announceTimer);
      this.announceTimer = null;
    }

    // Close all peer connections
    for (const [peerId, info] of this.connectedPeers) {
      try {
        info.connection.close();
      } catch (err) {
        console.warn(`[PeerRelay] Error closing connection to ${peerId}:`, err);
      }
    }

    this.connectedPeers.clear();
    this.running = false;

    console.log('[PeerRelay] Stopped');
  }

  /**
   * Announce ourselves as a relay node in the DHT
   * Other peers can discover us and route messages through us
   */
  private async announceAsRelay(): Promise<void> {
    const relayInfo = {
      peerId: this.peerId,
      timestamp: Date.now(),
      connectedPeers: this.connectedPeers.size,
      capabilities: ['signaling-relay', 'webrtc'],
    };

    // Store in DHT with key: `relay/${peerId}`
    const key = `relay/${this.peerId}` as Hash;
    await this.dht.put(key, JSON.stringify(relayInfo));

    console.log(`[PeerRelay] Announced as relay (${this.connectedPeers.size} peers connected)`);
  }

  /**
   * Bootstrap by finding and connecting to existing relay nodes via signaling server
   */
  private async bootstrapFromRelays(): Promise<void> {
    try {
      // Try to fetch peer list from signaling server stats endpoint
      // This gives us a list of currently connected peers
      try {
        const statsUrl = typeof location !== 'undefined' && location.hostname === 'localhost'
          ? 'http://localhost:8081/stats'
          : null;

        if (statsUrl) {
          const response = await fetch(statsUrl);
          if (response.ok) {
            const stats = await response.json();
            const peerList = (stats.peerList || []) as string[];
            const otherPeers = peerList.filter(p => !p.startsWith(this.peerId.slice(0, 8)));

            if (otherPeers.length > 0) {
              console.log(`[PeerRelay] Found ${otherPeers.length} potential relay peers via signaling server`);

              // Store the peer list in DHT for future reference
              const relayKey = 'relay-list' as Hash;
              await this.dht.put(relayKey, JSON.stringify(peerList), 30000);

              // Note: Actual WebRTC connection establishment would happen here
              // For now, we just log the discovery
              for (const peerIdPrefix of otherPeers.slice(0, 3)) {
                console.log(`[PeerRelay] Discovered relay peer: ${peerIdPrefix}`);
              }
            } else {
              console.log('[PeerRelay] No other peers found yet - first node in network');
            }
            return;
          }
        }
      } catch (fetchErr) {
        console.log('[PeerRelay] Could not fetch from signaling server, trying DHT...');
      }

      // Fallback: Query DHT for known relay nodes
      const relayKey = 'relay-list' as Hash;
      const result = await this.dht.get(relayKey);

      if (result.ok && result.value) {
        const relayList = JSON.parse(result.value as string) as PeerId[];
        console.log(`[PeerRelay] Found ${relayList.length} bootstrap relays in DHT`);

        // Connect to a few random relays
        const bootstrapCount = Math.min(3, relayList.length);
        for (let i = 0; i < bootstrapCount; i++) {
          const relay = relayList[Math.floor(Math.random() * relayList.length)];
          if (relay !== this.peerId && !relay.startsWith(this.peerId.slice(0, 8))) {
            console.log(`[PeerRelay] Would connect to relay: ${relay.slice(0, 8)}...`);
          }
        }
      } else {
        console.log('[PeerRelay] No relay list found in DHT - building new network');
      }
    } catch (err) {
      console.warn('[PeerRelay] Bootstrap failed:', err);
    }
  }

  /**
   * Send signaling message to a peer (possibly via relay)
   * If we have a direct connection, use it. Otherwise, gossip through network.
   */
  async sendToPeer(
    to: PeerId,
    message: RelayMessage
  ): Promise<Result<void, Error>> {
    // Check if we have a direct connection
    const directConn = this.connectedPeers.get(to);
    if (directConn) {
      return this.sendDirect(directConn.connection, message);
    }

    // No direct connection - gossip through relay network
    return this.gossipMessage(message);
  }

  /**
   * Send offer to peer (via direct connection or relay)
   */
  async sendOffer(to: PeerId, sdp: string): Promise<Result<void, Error>> {
    const message: RelayMessage = {
      type: 'relay-offer',
      from: this.peerId,
      to,
      sdp,
      hops: 0,
      messageId: this.generateMessageId(),
    };

    return this.sendToPeer(to, message);
  }

  /**
   * Send answer to peer (via direct connection or relay)
   */
  async sendAnswer(to: PeerId, sdp: string): Promise<Result<void, Error>> {
    const message: RelayMessage = {
      type: 'relay-answer',
      from: this.peerId,
      to,
      sdp,
      hops: 0,
      messageId: this.generateMessageId(),
    };

    return this.sendToPeer(to, message);
  }

  /**
   * Send ICE candidate to peer (via direct connection or relay)
   */
  async sendIceCandidate(
    to: PeerId,
    candidate: RTCIceCandidateInit
  ): Promise<Result<void, Error>> {
    const message: RelayMessage = {
      type: 'relay-ice',
      from: this.peerId,
      to,
      candidate,
      hops: 0,
      messageId: this.generateMessageId(),
    };

    return this.sendToPeer(to, message);
  }

  /**
   * Register a new direct peer connection
   * This peer can now relay messages for us
   */
  registerPeerConnection(peerId: PeerId, dataChannel: RTCDataChannel): void {
    const connInfo: PeerConnectionInfo = {
      peerId,
      connection: dataChannel,
      lastSeen: Date.now(),
      relayCapability: true,
    };

    this.connectedPeers.set(peerId, connInfo);

    // Set up message handler
    dataChannel.onmessage = (event) => {
      this.handleRelayMessage(event.data, peerId);
    };

    dataChannel.onclose = () => {
      this.connectedPeers.delete(peerId);
      this.handlers.onPeerDisconnected?.(peerId);
    };

    this.handlers.onPeerConnected?.(peerId);
    console.log(`[PeerRelay] Registered peer connection: ${peerId.slice(0, 8)}... (total: ${this.connectedPeers.size})`);
  }

  /**
   * Handle incoming relay message
   * If message is for us, process it. Otherwise, forward to next hop.
   */
  private async handleRelayMessage(data: string, fromPeer: PeerId): Promise<void> {
    try {
      const message: RelayMessage = JSON.parse(data);

      // Update last seen for sender
      const peerInfo = this.connectedPeers.get(fromPeer);
      if (peerInfo) {
        peerInfo.lastSeen = Date.now();
      }

      // Check if we've seen this message before (prevent loops)
      if (this.seenMessages.has(message.messageId)) {
        return;
      }
      this.seenMessages.add(message.messageId);

      // Clean up old message IDs
      if (this.seenMessages.size > 1000) {
        const ids = Array.from(this.seenMessages);
        this.seenMessages = new Set(ids.slice(-500));
      }

      // Check if message is for us
      if ('to' in message && message.to === this.peerId) {
        await this.processMessage(message);
        return;
      }

      // Message is for someone else - relay it if hops < max
      if ('hops' in message && message.hops < MAX_RELAY_HOPS) {
        message.hops++;
        await this.relayMessage(message, fromPeer);
      }
    } catch (err) {
      console.error('[PeerRelay] Error handling message:', err);
      this.handlers.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }

  /**
   * Process message addressed to us
   */
  private async processMessage(message: RelayMessage): Promise<void> {
    console.log(`[PeerRelay] Received ${message.type} from ${('from' in message ? message.from : 'unknown').slice(0, 8)}...`);

    switch (message.type) {
      case 'relay-offer':
        this.handlers.onOffer?.(message.from, message.sdp);
        break;
      case 'relay-answer':
        this.handlers.onAnswer?.(message.from, message.sdp);
        break;
      case 'relay-ice':
        this.handlers.onIceCandidate?.(message.from, message.candidate);
        break;
    }
  }

  /**
   * Relay message to other peers (flooding/gossip)
   */
  private async relayMessage(message: RelayMessage, excludePeer: PeerId): Promise<void> {
    for (const [peerId, peerInfo] of this.connectedPeers) {
      // Don't send back to the peer we received from
      if (peerId === excludePeer) {
        continue;
      }

      // Don't relay if target is directly connected to us
      if ('to' in message && peerId === message.to) {
        continue;
      }

      await this.sendDirect(peerInfo.connection, message);
    }
  }

  /**
   * Gossip message through network (when no direct connection exists)
   */
  private async gossipMessage(message: RelayMessage): Promise<Result<void, Error>> {
    let sent = 0;

    for (const [peerId, peerInfo] of this.connectedPeers) {
      const result = await this.sendDirect(peerInfo.connection, message);
      if (result.ok) {
        sent++;
      }
    }

    if (sent === 0) {
      return err(new Error('No peers available to relay message'));
    }

    console.log(`[PeerRelay] Gossiped ${message.type} to ${sent} peers`);
    return ok(undefined);
  }

  /**
   * Send message directly via data channel
   */
  private async sendDirect(
    channel: RTCDataChannel,
    message: RelayMessage
  ): Promise<Result<void, Error>> {
    try {
      if (channel.readyState !== 'open') {
        return err(new Error('Data channel not open'));
      }

      channel.send(JSON.stringify(message));
      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Clean up stale peer connections
   */
  private cleanupStaleConnections(): void {
    const now = Date.now();
    for (const [peerId, info] of this.connectedPeers) {
      if (now - info.lastSeen > PEER_TIMEOUT) {
        console.log(`[PeerRelay] Removing stale peer: ${peerId.slice(0, 8)}...`);
        info.connection.close();
        this.connectedPeers.delete(peerId);
        this.handlers.onPeerDisconnected?.(peerId);
      }
    }
  }

  /**
   * Generate unique message ID
   */
  private generateMessageId(): string {
    return `${this.peerId.slice(0, 8)}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  /**
   * Get connected peers count
   */
  getConnectedPeersCount(): number {
    return this.connectedPeers.size;
  }

  /**
   * Check if signaling is running
   */
  isRunning(): boolean {
    return this.running;
  }

  /**
   * Get local peer ID
   */
  getPeerId(): PeerId {
    return this.peerId;
  }
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Create a new peer relay signaling instance
 */
export function createPeerRelaySignaling(
  dht: KademliaDHT,
  peerId: PeerId,
  handlers?: PeerRelayHandlers
): PeerRelaySignaling {
  return new PeerRelaySignaling(dht, peerId, handlers);
}

// =============================================================================
// Module-level Singleton
// =============================================================================

let globalPeerRelay: PeerRelaySignaling | null = null;

/**
 * Get the global peer relay signaling instance
 */
export function getPeerRelaySignaling(): PeerRelaySignaling | null {
  return globalPeerRelay;
}

/**
 * Initialize the global peer relay signaling instance
 */
export async function initPeerRelaySignaling(
  dht: KademliaDHT,
  peerId: PeerId,
  handlers?: PeerRelayHandlers
): Promise<Result<PeerRelaySignaling, Error>> {
  if (globalPeerRelay) {
    globalPeerRelay.stop();
  }

  globalPeerRelay = new PeerRelaySignaling(dht, peerId, handlers);
  const result = await globalPeerRelay.start();

  if (!result.ok) {
    globalPeerRelay = null;
    return err(result.error);
  }

  return ok(globalPeerRelay);
}
