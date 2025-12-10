/**
 * WebTorrent Tracker-based Signaling
 *
 * Uses public WebTorrent trackers for WebRTC signaling.
 * No centralized server needed - leverages existing BitTorrent infrastructure.
 *
 * How it works:
 * 1. All D4DA peers join a shared "swarm" (identified by info_hash)
 * 2. Trackers help peers discover each other
 * 3. WebRTC offers/answers are exchanged through tracker protocol
 * 4. Once connected, peers communicate directly via WebRTC
 *
 * Public trackers used:
 * - wss://tracker.openwebtorrent.com (OpenWebTorrent)
 * - wss://tracker.btorrent.xyz (BTorrent)
 * - wss://tracker.webtorrent.dev (WebTorrent dev)
 *
 * This is battle-tested infrastructure used by millions of WebTorrent users.
 */

import type { PeerId } from '../catalog/types';

// =============================================================================
// Types
// =============================================================================

export interface TrackerPeer {
  peerId: PeerId;
  connection?: RTCPeerConnection;
  dataChannel?: RTCDataChannel;
  lastSeen: number;
}

export interface TrackerSignalingHandlers {
  onPeerDiscovered?: (peerId: PeerId) => void;
  onPeerConnected?: (peerId: PeerId, channel: RTCDataChannel) => void;
  onPeerDisconnected?: (peerId: PeerId) => void;
  onMessage?: (from: PeerId, data: ArrayBuffer | string) => void;
  onError?: (error: Error) => void;
}

interface TrackerMessage {
  action: 'announce' | 'offer' | 'answer';
  info_hash: string;
  peer_id: string;
  offers?: Array<{ offer_id: string; offer: RTCSessionDescriptionInit }>;
  answer?: RTCSessionDescriptionInit;
  offer_id?: string;
  to_peer_id?: string;
}

// =============================================================================
// Constants
// =============================================================================

// Public WebTorrent-compatible trackers (WebSocket)
// Only use reliable trackers - unreliable ones cause console spam
const PUBLIC_TRACKERS = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.webtorrent.dev',
];

// D4DA swarm identifier (SHA-1 hash of "d4da-network-v1")
// All D4DA peers join this swarm to find each other
const D4DA_INFO_HASH = '6434646131636f6d6d756e697479763130303031'; // hex of "d4da1communityv10001"

const ANNOUNCE_INTERVAL = 30000; // Re-announce every 30s
const PEER_TIMEOUT = 90000; // Consider peer gone after 90s
const MAX_OFFERS = 3; // Max outstanding offers (keep low to reduce churn)

// =============================================================================
// TrackerSignaling Class
// =============================================================================

/**
 * WebTorrent tracker-based peer discovery and signaling
 */
const MAX_RECONNECT_ATTEMPTS = 3;

export class TrackerSignaling {
  private peerId: PeerId;
  private handlers: TrackerSignalingHandlers;
  private trackers = new Map<string, WebSocket>();
  private trackerRetries = new Map<string, number>(); // Track reconnection attempts
  private peers = new Map<PeerId, TrackerPeer>();
  private pendingOffers = new Map<string, { pc: RTCPeerConnection; peerId?: PeerId }>();
  private announceTimer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(peerId: PeerId, handlers: TrackerSignalingHandlers = {}) {
    this.peerId = peerId;
    this.handlers = handlers;
  }

  /**
   * Start tracker signaling - connect to public trackers
   */
  async start(): Promise<boolean> {
    if (this.running) return true;

    console.log('[TrackerSignaling] Starting with peer ID:', this.peerId.slice(0, 8));

    // Connect to each tracker
    const connections = await Promise.allSettled(
      PUBLIC_TRACKERS.map(url => this.connectToTracker(url))
    );

    const successCount = connections.filter(r => r.status === 'fulfilled' && r.value).length;

    if (successCount === 0) {
      console.error('[TrackerSignaling] Failed to connect to any tracker');
      return false;
    }

    console.log(`[TrackerSignaling] Connected to ${successCount}/${PUBLIC_TRACKERS.length} trackers`);

    // Start periodic announcements
    this.announceTimer = setInterval(() => {
      this.announceToTrackers();
    }, ANNOUNCE_INTERVAL);

    // Initial announce with offers
    this.announceToTrackers();

    this.running = true;
    return true;
  }

  /**
   * Stop tracker signaling
   */
  stop(): void {
    if (!this.running) return;

    if (this.announceTimer) {
      clearInterval(this.announceTimer);
      this.announceTimer = null;
    }

    // Close all tracker connections
    for (const [url, ws] of this.trackers) {
      ws.close();
    }
    this.trackers.clear();

    // Close all peer connections
    for (const [_, peer] of this.peers) {
      peer.connection?.close();
    }
    this.peers.clear();

    // Close pending offers
    for (const [_, pending] of this.pendingOffers) {
      pending.pc.close();
    }
    this.pendingOffers.clear();

    this.running = false;
    console.log('[TrackerSignaling] Stopped');
  }

  /**
   * Get connected peer count
   */
  getPeerCount(): number {
    return this.peers.size;
  }

  /**
   * Get list of peer IDs
   */
  getPeers(): PeerId[] {
    return Array.from(this.peers.keys());
  }

  /**
   * Check if running
   */
  isRunning(): boolean {
    return this.running;
  }

  /**
   * Send message to a specific peer
   */
  sendToPeer(peerId: PeerId, data: string | ArrayBuffer): boolean {
    const peer = this.peers.get(peerId);
    if (!peer?.dataChannel || peer.dataChannel.readyState !== 'open') {
      return false;
    }

    try {
      peer.dataChannel.send(data as string);
      return true;
    } catch (err) {
      console.error('[TrackerSignaling] Send error:', err);
      return false;
    }
  }

  /**
   * Broadcast message to all connected peers
   */
  broadcast(data: string | ArrayBuffer): number {
    let sent = 0;
    for (const peerId of this.peers.keys()) {
      if (this.sendToPeer(peerId, data)) {
        sent++;
      }
    }
    return sent;
  }

  // ===========================================================================
  // Private Methods
  // ===========================================================================

  private async connectToTracker(url: string, isReconnect = false): Promise<boolean> {
    // Check retry limit
    const retries = this.trackerRetries.get(url) || 0;
    if (isReconnect && retries >= MAX_RECONNECT_ATTEMPTS) {
      // Silently give up after max retries
      return false;
    }

    return new Promise((resolve) => {
      try {
        const ws = new WebSocket(url);

        const timeout = setTimeout(() => {
          ws.close();
          resolve(false);
        }, 10000);

        ws.onopen = () => {
          clearTimeout(timeout);
          this.trackers.set(url, ws);
          this.trackerRetries.set(url, 0); // Reset retries on success
          console.log(`[TrackerSignaling] Connected to ${url}`);
          resolve(true);
        };

        ws.onclose = () => {
          clearTimeout(timeout);
          this.trackers.delete(url);
          // Try to reconnect after delay (with backoff)
          if (this.running) {
            const currentRetries = this.trackerRetries.get(url) || 0;
            if (currentRetries < MAX_RECONNECT_ATTEMPTS) {
              this.trackerRetries.set(url, currentRetries + 1);
              const delay = 5000 * (currentRetries + 1); // Exponential backoff
              setTimeout(() => this.connectToTracker(url, true), delay);
            }
          }
        };

        ws.onerror = () => {
          clearTimeout(timeout);
          resolve(false);
        };

        ws.onmessage = (event) => {
          this.handleTrackerMessage(url, event.data);
        };
      } catch (err) {
        resolve(false);
      }
    });
  }

  private async announceToTrackers(): Promise<void> {
    // Create offers for potential peers
    const offers: Array<{ offer_id: string; offer: RTCSessionDescriptionInit }> = [];

    for (let i = 0; i < MAX_OFFERS && this.pendingOffers.size < MAX_OFFERS; i++) {
      const offerId = this.generateOfferId();
      const pc = this.createPeerConnection(offerId);
      const dc = pc.createDataChannel('d4da', { ordered: true });
      this.setupDataChannel(dc, offerId);

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        // Wait for ICE gathering
        await this.waitForIceGathering(pc);

        this.pendingOffers.set(offerId, { pc });
        console.log(`[TrackerSignaling] Created offer with full ID: "${offerId}"`);
        offers.push({
          offer_id: offerId,
          offer: pc.localDescription!,
        });
      } catch (err) {
        pc.close();
        console.error('[TrackerSignaling] Failed to create offer:', err);
      }
    }

    // Send announce to all trackers
    // WebTorrent tracker protocol requires numwant to request peer offers
    const message: TrackerMessage & { numwant?: number } = {
      action: 'announce',
      info_hash: D4DA_INFO_HASH,
      peer_id: this.peerId,
      numwant: 10, // Request offers from up to 10 peers
      offers: offers.length > 0 ? offers : undefined,
    };

    for (const [url, ws] of this.trackers) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(message));
      }
    }

    if (offers.length > 0) {
      console.log(`[TrackerSignaling] Announced with ${offers.length} offers`);
    }
  }

  private async handleTrackerMessage(trackerUrl: string, data: string): Promise<void> {
    try {
      const message = JSON.parse(data);

      // Debug: log all incoming messages (truncated)
      console.log(`[TrackerSignaling] Raw message from ${trackerUrl.split('/')[2]}:`, JSON.stringify(message).slice(0, 150));

      // Skip messages from ourselves
      if (message.peer_id === this.peerId) return;

      if (message.offer && message.offer_id) {
        // Received an offer - create answer
        await this.handleOffer(message.peer_id, message.offer_id, message.offer, trackerUrl);
      } else if (message.answer && message.offer_id) {
        // Received an answer to our offer
        console.log(`[TrackerSignaling] Received answer from ${message.peer_id?.slice(0, 8)} for offer ID: ${message.offer_id}`);
        console.log(`[TrackerSignaling] Our pending offer IDs:`, Array.from(this.pendingOffers.keys()));
        console.log(`[TrackerSignaling] Full answer message:`, JSON.stringify(message).slice(0, 200));
        await this.handleAnswer(message.peer_id, message.offer_id, message.answer);
      } else {
        // Log what type of message we got
        console.log(`[TrackerSignaling] Got message type: action=${message.action}, has offer=${!!message.offer}, has answer=${!!message.answer}`);
      }
    } catch (err) {
      // Ignore parse errors - tracker may send non-JSON
    }
  }

  private async handleOffer(
    remotePeerId: PeerId,
    offerId: string,
    offer: RTCSessionDescriptionInit,
    trackerUrl: string
  ): Promise<void> {
    // Don't connect to ourselves
    if (remotePeerId === this.peerId) return;

    // Don't duplicate connections
    if (this.peers.has(remotePeerId)) return;

    console.log(`[TrackerSignaling] Received offer from ${remotePeerId.slice(0, 8)}`);

    const pc = this.createPeerConnection(offerId, remotePeerId);

    pc.ondatachannel = (event) => {
      console.log(`[TrackerSignaling] Data channel received from ${remotePeerId.slice(0, 8)}`);
      this.setupDataChannel(event.channel, offerId, remotePeerId);
    };

    try {
      await pc.setRemoteDescription(offer);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      // Wait for ICE
      await this.waitForIceGathering(pc);

      // Send answer back through tracker
      const ws = this.trackers.get(trackerUrl);
      if (ws?.readyState === WebSocket.OPEN) {
        console.log(`[TrackerSignaling] Sending answer to ${remotePeerId.slice(0, 8)} via ${trackerUrl}`);
        ws.send(JSON.stringify({
          action: 'announce',
          info_hash: D4DA_INFO_HASH,
          peer_id: this.peerId,
          to_peer_id: remotePeerId,
          offer_id: offerId,
          answer: pc.localDescription,
        }));
      } else {
        console.warn(`[TrackerSignaling] Tracker ${trackerUrl} not ready to send answer`);
      }
    } catch (err) {
      pc.close();
      console.error('[TrackerSignaling] Failed to handle offer:', err);
    }
  }

  private async handleAnswer(
    remotePeerId: PeerId,
    offerId: string,
    answer: RTCSessionDescriptionInit
  ): Promise<void> {
    const pending = this.pendingOffers.get(offerId);
    if (!pending) {
      // Normal race condition - offer may have been cleaned up or handled via different path
      return;
    }

    // Check if connection is still in the right state to accept an answer
    if (pending.pc.signalingState !== 'have-local-offer') {
      // Connection already established or in wrong state - ignore
      return;
    }

    console.log(`[TrackerSignaling] Processing answer from ${remotePeerId.slice(0, 8)}, signalingState: ${pending.pc.signalingState}`);

    try {
      pending.peerId = remotePeerId;
      await pending.pc.setRemoteDescription(answer);
      console.log(`[TrackerSignaling] Set remote description for ${remotePeerId.slice(0, 8)}, new signalingState: ${pending.pc.signalingState}, iceState: ${pending.pc.iceConnectionState}`);
    } catch (err) {
      console.error(`[TrackerSignaling] Failed to set remote description:`, err);
      pending.pc.close();
      this.pendingOffers.delete(offerId);
    }
  }

  private createPeerConnection(offerId: string, remotePeerId?: PeerId): RTCPeerConnection {
    const pc = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
      ],
    });

    pc.oniceconnectionstatechange = () => {
      const targetPeer = remotePeerId || this.pendingOffers.get(offerId)?.peerId;
      console.log(`[TrackerSignaling] ICE state for ${targetPeer?.slice(0, 8) || 'unknown'}: ${pc.iceConnectionState}`);
      if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected') {
        const pending = this.pendingOffers.get(offerId);
        if (pending?.peerId) {
          this.handlePeerDisconnect(pending.peerId);
        }
        this.pendingOffers.delete(offerId);
        pc.close();
      }
    };

    return pc;
  }

  private setupDataChannel(
    dc: RTCDataChannel,
    offerId: string,
    remotePeerId?: PeerId
  ): void {
    console.log(`[TrackerSignaling] Setting up data channel for offer ${offerId.slice(-8)}, remotePeer: ${remotePeerId?.slice(0, 8) || 'unknown'}, readyState: ${dc.readyState}`);

    dc.onopen = () => {
      const pending = this.pendingOffers.get(offerId);
      const peerId = remotePeerId || pending?.peerId;

      console.log(`[TrackerSignaling] Data channel OPENED for ${peerId?.slice(0, 8) || 'unknown'}`);

      if (!peerId) {
        console.warn('[TrackerSignaling] Data channel opened but no peer ID');
        return;
      }

      this.pendingOffers.delete(offerId);

      // Register the peer
      this.peers.set(peerId, {
        peerId,
        connection: pending?.pc,
        dataChannel: dc,
        lastSeen: Date.now(),
      });

      console.log(`[TrackerSignaling] Connected to peer: ${peerId.slice(0, 8)}`);
      this.handlers.onPeerDiscovered?.(peerId);
      this.handlers.onPeerConnected?.(peerId, dc);
    };

    dc.onclose = () => {
      const pending = this.pendingOffers.get(offerId);
      const peerId = remotePeerId || pending?.peerId;
      if (peerId) {
        this.handlePeerDisconnect(peerId);
      }
    };

    dc.onmessage = (event) => {
      const pending = this.pendingOffers.get(offerId);
      const peerId = remotePeerId || pending?.peerId;
      if (peerId) {
        const peer = this.peers.get(peerId);
        if (peer) peer.lastSeen = Date.now();
        this.handlers.onMessage?.(peerId, event.data);
      }
    };

    dc.onerror = (event) => {
      this.handlers.onError?.(new Error('DataChannel error'));
    };
  }

  private handlePeerDisconnect(peerId: PeerId): void {
    if (this.peers.has(peerId)) {
      const peer = this.peers.get(peerId)!;
      peer.connection?.close();
      this.peers.delete(peerId);
      console.log(`[TrackerSignaling] Peer disconnected: ${peerId.slice(0, 8)}`);
      this.handlers.onPeerDisconnected?.(peerId);
    }
  }

  private waitForIceGathering(pc: RTCPeerConnection, timeout = 5000): Promise<void> {
    return new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') {
        resolve();
        return;
      }

      const timer = setTimeout(resolve, timeout);

      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(timer);
          resolve();
        }
      };
    });
  }

  private generateOfferId(): string {
    // Keep offer IDs short - trackers truncate long IDs (~20 char limit)
    return `${this.peerId.slice(0, 4)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

// =============================================================================
// Module Singleton
// =============================================================================

let globalTrackerSignaling: TrackerSignaling | null = null;

/**
 * Get the global tracker signaling instance
 */
export function getTrackerSignaling(): TrackerSignaling | null {
  return globalTrackerSignaling;
}

/**
 * Initialize the global tracker signaling
 */
export async function initTrackerSignaling(
  peerId: PeerId,
  handlers?: TrackerSignalingHandlers
): Promise<TrackerSignaling | null> {
  if (globalTrackerSignaling) {
    globalTrackerSignaling.stop();
  }

  globalTrackerSignaling = new TrackerSignaling(peerId, handlers);
  const started = await globalTrackerSignaling.start();

  if (!started) {
    globalTrackerSignaling = null;
    return null;
  }

  return globalTrackerSignaling;
}
