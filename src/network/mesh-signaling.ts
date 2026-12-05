/**
 * Mesh Signaling Network
 *
 * Browsers can't host WebSocket servers, but they CAN relay messages
 * through WebRTC data channels. This creates a mesh where every connected
 * peer acts as a signaling relay for others.
 *
 * Architecture:
 * 1. Bootstrap: Use public WebTorrent trackers to find first peer
 * 2. Mesh: Once connected, peers relay signaling through WebRTC data channels
 * 3. Gossip: Signaling messages flood through the mesh to reach targets
 * 4. Self-healing: If a relay dies, messages route through other paths
 *
 * Message flow for new peer joining:
 * 1. NewPeer -> Tracker -> ExistingPeer (via tracker signaling)
 * 2. NewPeer <-> ExistingPeer (WebRTC established)
 * 3. NewPeer discovers OtherPeer via mesh gossip
 * 4. NewPeer -> ExistingPeer -> OtherPeer (signaling relayed via mesh)
 * 5. NewPeer <-> OtherPeer (direct WebRTC, no more relay needed)
 *
 * Every peer maintains:
 * - Direct WebRTC connections to N peers
 * - Can relay signaling messages for any peer in the mesh
 * - Shares peer list with newly connected peers
 */

import type { PeerId } from '../catalog/types';
import { TrackerSignaling, initTrackerSignaling } from './tracker-signaling';
import { initBroadcastDiscovery, BroadcastDiscovery } from './broadcast-discovery';
import type { VerifiedDataPacket } from './verified-data';
import { directRtcConfiguration } from './rtc-config';

// =============================================================================
// Types
// =============================================================================

export interface MeshPeer {
  peerId: PeerId;
  connection: RTCPeerConnection;
  dataChannel: RTCDataChannel;
  lastSeen: number;
  isRelay: boolean; // Can this peer relay for us?
}

export interface MeshConnectionStats {
  peerId: string; measuredAt: string; state: string; localType: string | null; remoteType: string | null;
  protocol: string | null; relayProtocol: string | null; bytesSent: number | null; bytesReceived: number | null;
  roundTripSeconds: number | null; error?: string;
}

export type MeshMessage =
  // Signaling messages (relayed through mesh)
  | { type: 'mesh-offer'; from: PeerId; to: PeerId; sdp: string; msgId: string; hops: number }
  | { type: 'mesh-answer'; from: PeerId; to: PeerId; sdp: string; msgId: string; hops: number }
  | { type: 'mesh-ice'; from: PeerId; to: PeerId; candidate: RTCIceCandidateInit; msgId: string; hops: number }
  // Discovery messages
  | { type: 'mesh-announce'; peerId: PeerId; peers: PeerId[] }
  | { type: 'mesh-query'; from: PeerId; seeking: PeerId; msgId: string; hops: number }
  | { type: 'mesh-found'; peerId: PeerId; via: PeerId; msgId: string }
  // Heartbeat
  | { type: 'mesh-ping'; from: PeerId; timestamp: number }
  | { type: 'mesh-pong'; from: PeerId; timestamp: number }
  // Data sharing
  | { type: 'data-request'; from: PeerId; seriesId: string; msgId: string; byHash?: boolean }
  | { type: 'data-response'; from: PeerId; to: PeerId; seriesId: string; msgId: string; data: { timestamps: number[]; values: number[] } | null; verified?: VerifiedDataPacket }
  | { type: 'data-have'; from: PeerId; seriesIds: string[]; hashes?: string[] }; // Announce what data we have

export interface MeshSignalingHandlers {
  onPeerConnected?: (peerId: PeerId) => void;
  onPeerDisconnected?: (peerId: PeerId) => void;
  onMessage?: (from: PeerId, data: ArrayBuffer | string) => void;
  onError?: (error: Error) => void;
  onNetworkStats?: (stats: MeshNetworkStats) => void;
  onPeerRecoveryNeeded?: (peerId: PeerId) => Promise<void>;
  // Data sharing handlers
  onDataRequest?: (from: PeerId, seriesId: string, msgId: string) => void;
  onDataResponse?: (from: PeerId, seriesId: string, data: { timestamps: number[]; values: number[] } | null, msgId: string, verified?: VerifiedDataPacket) => void;
  onDataHave?: (from: PeerId, seriesIds: string[]) => void;
}

export interface MeshNetworkStats {
  directPeers: number;
  knownPeers: number;
  messagesRelayed: number;
  isBootstrapped: boolean;
}

// =============================================================================
// Constants
// =============================================================================

const MAX_HOPS = 6; // Max relay hops
const MAX_DIRECT_PEERS = 8; // Target number of direct connections
const MIN_DIRECT_PEERS = 3; // Minimum to stay healthy
const HEARTBEAT_INTERVAL = 15000; // Send heartbeat every 15s
const PEER_TIMEOUT = 60000; // Consider peer stale after 60s without messages
const MESSAGE_TTL = 30000; // Don't relay messages older than 30s

// =============================================================================
// MeshSignaling Class
// =============================================================================

export class MeshSignaling {
  private applicationListeners = new Set<(from: PeerId, data: ArrayBuffer | string) => void>();
  private peerId: PeerId;
  private handlers: MeshSignalingHandlers;

  // Direct WebRTC connections
  private peers = new Map<PeerId, MeshPeer>();

  // Known peers in the mesh (may not have direct connection)
  private knownPeers = new Set<PeerId>();

  // Pending connections (waiting for signaling to complete)
  private pendingConnections = new Map<PeerId, RTCPeerConnection>();

  // Message dedup (prevent relay loops)
  private seenMessages = new Map<string, number>(); // msgId -> timestamp

  // Bootstrap mechanisms
  private trackerSignaling: TrackerSignaling | null = null;
  private broadcastDiscovery: BroadcastDiscovery | null = null;

  // Stats
  private messagesRelayed = 0;

  // Timers
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private maintenanceTimer: ReturnType<typeof setInterval> | null = null;

  private running = false;
  private stopped = false;
  private lifecycleStarted = false;
  private recoveryTimers = new Map<PeerId, ReturnType<typeof setTimeout>>();
  private connectionTimers = new Map<PeerId, ReturnType<typeof setTimeout>>();
  private recoveryAttempts = new Map<PeerId, number>();

  constructor(peerId: PeerId, handlers: MeshSignalingHandlers = {},
    private rtcConfigProvider: (forceRefresh?: boolean) => Promise<RTCConfiguration> = async () => directRtcConfiguration(),
    private options: { legacyDiscovery: boolean } = { legacyDiscovery: true }) {
    this.peerId = peerId;
    this.handlers = handlers;
  }

  /**
   * Start the mesh signaling network
   */
  async start(): Promise<boolean> {
    if (!this.options.legacyDiscovery) throw new Error('Room connections require an authorized invitation');
    if (this.running) return true;
    this.stopped = false; this.ensureLifecycle();

    console.log('[MeshSignaling] Starting mesh network, peerId:', this.peerId.slice(0, 8));
    console.log('[MeshSignaling] User agent:', navigator.userAgent);

    // 1. Start BroadcastChannel for same-origin discovery
    this.broadcastDiscovery = initBroadcastDiscovery(this.peerId, {
      onPeerDiscovered: (peerId) => this.handleBroadcastPeerDiscovered(peerId),
      onOffer: (from, sdp) => this.handleIncomingOffer(from, sdp),
      onAnswer: (from, sdp) => this.handleIncomingAnswer(from, sdp),
      onIceCandidate: (from, candidate) => this.handleIncomingIce(from, candidate),
    });

    // 2. Start WebTorrent tracker signaling for cross-network bootstrap
    this.trackerSignaling = await initTrackerSignaling(this.peerId, {
      onPeerConnected: (peerId, channel, connection) => this.handleTrackerPeerConnected(peerId, channel, connection),
      onPeerDisconnected: (peerId) => this.handlePeerDisconnected(peerId),
      onMessage: (from, data) => this.handleMeshMessage(from, data),
      onError: (err) => this.handlers.onError?.(err),
    }, this.rtcConfigProvider);

    // Start mesh maintenance (ensure healthy connections)
    this.maintenanceTimer = setInterval(() => {
      this.maintainMesh();
    }, HEARTBEAT_INTERVAL * 3);

    this.running = true;
    console.log('[MeshSignaling] Mesh network started');

    return true;
  }

  /**
   * Stop the mesh network
   */
  stop(): void {
    this.stopped = true;
    for (const timer of this.recoveryTimers.values()) clearTimeout(timer);
    for (const timer of this.connectionTimers.values()) clearTimeout(timer);
    this.recoveryTimers.clear(); this.connectionTimers.clear(); this.recoveryAttempts.clear();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.resumeConnections); window.removeEventListener('pageshow', this.resumeConnections);
      document.removeEventListener('visibilitychange', this.resumeConnections);
    }
    this.lifecycleStarted = false;

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    if (this.maintenanceTimer) {
      clearInterval(this.maintenanceTimer);
      this.maintenanceTimer = null;
    }

    // Close all peer connections
    const active = [...this.peers.values()];
    this.peers.clear();
    for (const peer of active) peer.connection.close();

    // Close pending connections
    const pending = [...this.pendingConnections.values()];
    this.pendingConnections.clear();
    for (const pc of pending) pc.close();

    // Stop bootstrap mechanisms
    this.trackerSignaling?.stop();
    this.broadcastDiscovery?.stop();

    this.running = false;
    console.log('[MeshSignaling] Stopped');
  }

  /**
   * Connect to a specific peer (via mesh relay if needed)
   */
  async connectToPeer(targetPeerId: PeerId): Promise<boolean> {
    if (this.peers.has(targetPeerId)) return true; // Already connected
    if (this.pendingConnections.has(targetPeerId)) return true; // Already connecting

    console.log(`[MeshSignaling] Initiating connection to ${targetPeerId.slice(0, 8)}`);

    // Create offer
    const pc = await this.createPeerConnection(targetPeerId);
    const dc = pc.createDataChannel('d4da-mesh', { ordered: true });
    this.setupDataChannel(dc, targetPeerId);

    this.pendingConnections.set(targetPeerId, pc);

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this.waitForIceGathering(pc);

      // Send offer through mesh (it will relay through connected peers)
      this.sendMeshMessage({
        type: 'mesh-offer',
        from: this.peerId,
        to: targetPeerId,
        sdp: JSON.stringify(pc.localDescription),
        msgId: this.generateMsgId(),
        hops: 0,
      });

      return true;
    } catch (err) {
      pc.close();
      this.pendingConnections.delete(targetPeerId);
      console.error('[MeshSignaling] Failed to create offer:', err);
      return false;
    }
  }

  /**
   * Send data to a specific peer
   */
  sendToPeer(peerId: PeerId, data: string | ArrayBuffer): boolean {
    const peer = this.peers.get(peerId);
    if (!peer || peer.dataChannel.readyState !== 'open' || ['failed', 'disconnected', 'closed'].includes(peer.connection.iceConnectionState)) {
      return false;
    }

    try {
      peer.dataChannel.send(data as string);
      return true;
    } catch (err) {
      return false;
    }
  }

  /** Application protocols share the established channels, not mesh handlers. */
  private peerConnectionListeners = new Set<(peer: PeerId) => void>();

  subscribePeerConnections(listener: (peer: PeerId) => void): () => void {
    this.peerConnectionListeners.add(listener);
    return () => this.peerConnectionListeners.delete(listener);
  }

  subscribeMessages(listener: (from: PeerId, data: ArrayBuffer | string) => void): () => void {
    this.applicationListeners.add(listener);
    return () => this.applicationListeners.delete(listener);
  }

  /** Explicit SDP exchange uses the same connection and channel lifecycle as discovery. */
  async createDirectOffer(to: PeerId): Promise<RTCSessionDescriptionInit> {
    if (this.peers.has(to) || this.pendingConnections.has(to)) throw new Error('Peer already connected or pending');
    const pc = await this.createPeerConnection(to);
    this.pendingConnections.set(to, pc);
    const channel = pc.createDataChannel('d4da-mesh', { ordered: true });
    this.setupDataChannel(channel, to);
    try {
      await pc.setLocalDescription(await pc.createOffer());
      await this.waitForIceGathering(pc);
      return pc.localDescription!.toJSON();
    } catch (error) { this.disconnectPeer(to, pc); throw error; }
  }

  async acceptDirectOffer(from: PeerId, offer: RTCSessionDescriptionInit, restart = false): Promise<RTCSessionDescriptionInit> {
    const existing = this.peers.get(from)?.connection ?? this.pendingConnections.get(from);
    if (offer.type !== 'offer' || (!restart && existing)) throw new Error('Invalid or duplicate peer offer');
    const pc = existing ?? await this.createPeerConnection(from);
    if (existing && pc.signalingState === 'have-local-offer') {
      if (this.peerId < from) throw new Error('Simultaneous connection offer ignored');
      await pc.setLocalDescription({ type: 'rollback' });
    }
    if (restart && existing) pc.setConfiguration(await this.rtcConfigProvider(true));
    this.pendingConnections.set(from, pc);
    pc.ondatachannel = event => this.setupDataChannel(event.channel, from);
    try {
      await pc.setRemoteDescription(offer);
      await pc.setLocalDescription(await pc.createAnswer());
      await this.waitForIceGathering(pc);
      return pc.localDescription!.toJSON();
    } catch (error) { this.disconnectPeer(from, pc); throw error; }
  }

  async restartDirectOffer(to: PeerId): Promise<RTCSessionDescriptionInit> {
    const pc = this.peers.get(to)?.connection ?? this.pendingConnections.get(to);
    if (!pc || pc.signalingState === 'closed') return this.createDirectOffer(to);
    if (pc.signalingState !== 'stable') throw new Error('Connection negotiation is already pending');
    pc.setConfiguration(await this.rtcConfigProvider(true));
    try {
      await pc.setLocalDescription(await pc.createOffer({ iceRestart: true }));
      this.pendingConnections.set(to, pc); this.armConnectionTimeout(to, pc);
      await this.waitForIceGathering(pc);
      return pc.localDescription!.toJSON();
    } catch (error) { this.disconnectPeer(to, pc); throw error; }
  }

  async acceptDirectAnswer(from: PeerId, answer: RTCSessionDescriptionInit): Promise<void> {
    const pc = this.pendingConnections.get(from);
    if (!pc || pc.signalingState !== 'have-local-offer' || answer.type !== 'answer') throw new Error('No matching peer offer');
    try { await pc.setRemoteDescription(answer); }
    catch (error) { this.disconnectPeer(from, pc); throw error; }
  }

  closeDirectConnection(peerId: PeerId): void { this.disconnectPeer(peerId); }

  bufferedBytes(peerId: PeerId): number {
    return this.peers.get(peerId)?.dataChannel.bufferedAmount ?? 0;
  }

  private deliverApplicationMessage(from: PeerId, data: ArrayBuffer | string): void {
    this.handlers.onMessage?.(from, data);
    for (const listener of this.applicationListeners) listener(from, data);
  }

  /**
   * Broadcast data to all connected peers
   */
  broadcast(data: string | ArrayBuffer): number {
    let sent = 0;
    for (const peerId of this.peers.keys()) {
      if (this.sendToPeer(peerId, data)) sent++;
    }
    return sent;
  }

  /**
   * Request data from all connected peers
   * Returns immediately - responses come via onDataResponse handler
   */
  requestData(seriesId: string, msgId = this.generateMsgId(), recipients?: PeerId[]): string {
    const request: MeshMessage = {
      type: 'data-request',
      from: this.peerId,
      seriesId,
      msgId,
    };
    if (recipients) for (const peer of recipients) this.sendToPeer(peer, JSON.stringify(request));
    else this.broadcast(JSON.stringify(request));
    console.log(`[MeshSignaling] Requested data for ${seriesId} from ${this.peers.size} peers`);
    return msgId;
  }

  setSeriesHandlers(handlers: Pick<MeshSignalingHandlers, 'onDataRequest' | 'onDataResponse'>): () => void {
    const previous = { onDataRequest: this.handlers.onDataRequest, onDataResponse: this.handlers.onDataResponse };
    Object.assign(this.handlers, handlers);
    return () => {
      if (this.handlers.onDataRequest === handlers.onDataRequest) this.handlers.onDataRequest = previous.onDataRequest;
      if (this.handlers.onDataResponse === handlers.onDataResponse) this.handlers.onDataResponse = previous.onDataResponse;
    };
  }

  /**
   * Send data response to a specific peer
   */
  sendDataResponse(
    to: PeerId,
    seriesId: string,
    msgId: string,
    data: { timestamps: number[]; values: number[] } | null,
    verified?: VerifiedDataPacket
  ): void {
    const response: MeshMessage = {
      type: 'data-response',
      from: this.peerId,
      to,
      seriesId,
      msgId,
      data,
      verified,
    };
    this.sendToPeer(to, JSON.stringify(response));
    if (data) {
      const verifiedTag = verified ? ' [VERIFIED]' : '';
      console.log(`[MeshSignaling] Sent ${data.timestamps.length} points for ${seriesId} to ${to.slice(0, 8)}${verifiedTag}`);
    }
  }

  /**
   * Announce what series we have to all peers
   */
  announceData(seriesIds: string[]): void {
    const msg: MeshMessage = {
      type: 'data-have',
      from: this.peerId,
      seriesIds,
    };
    this.broadcast(JSON.stringify(msg));
  }

  /**
   * Get network stats
   */
  getStats(): MeshNetworkStats {
    return {
      directPeers: this.getConnectedPeers().length,
      knownPeers: this.knownPeers.size,
      messagesRelayed: this.messagesRelayed,
      isBootstrapped: this.peers.size >= MIN_DIRECT_PEERS,
    };
  }

  /**
   * Get list of directly connected peers
   */
  getConnectedPeers(): PeerId[] {
    return [...this.peers].filter(([, peer]) => peer.dataChannel.readyState === 'open' &&
      !['failed', 'disconnected', 'closed'].includes(peer.connection.iceConnectionState)).map(([id]) => id);
  }

  /** Selected ICE pair only. Retain transport counters without exposing IP addresses. */
  async connectionStats(): Promise<MeshConnectionStats[]> {
    return Promise.all([...this.peers].map(async ([peerId, peer]) => {
      const base = { peerId, measuredAt: new Date().toISOString(), state: peer.connection.connectionState,
        localType: null, remoteType: null, protocol: null, relayProtocol: null, bytesSent: null, bytesReceived: null, roundTripSeconds: null };
      try {
        const report = await peer.connection.getStats();
        const entries = [...report.values()];
        const transport = entries.find(entry => entry.type === 'transport' && typeof entry.selectedCandidatePairId === 'string');
        const nominated = entries.filter(entry => entry.type === 'candidate-pair' && entry.state === 'succeeded' && entry.nominated);
        const pair = transport ? report.get(transport.selectedCandidatePairId) : nominated.length === 1 ? nominated[0] : undefined;
        if (!pair) return base;
        const local = report.get(pair.localCandidateId), remote = report.get(pair.remoteCandidateId);
        const text = (value: unknown) => typeof value === 'string' ? value : null;
        const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
        return { ...base, localType: text(local?.candidateType), remoteType: text(remote?.candidateType),
          protocol: text(local?.protocol), relayProtocol: text(local?.relayProtocol),
          bytesSent: number(pair.bytesSent), bytesReceived: number(pair.bytesReceived), roundTripSeconds: number(pair.currentRoundTripTime) };
      } catch (error) { return { ...base, error: String(error) }; }
    }));
  }

  /**
   * Get peer info including lastSeen
   */
  getPeerInfo(peerId: PeerId): { lastSeen: number } | null {
    const peer = this.peers.get(peerId);
    return peer ? { lastSeen: peer.lastSeen } : null;
  }

  /**
   * Check if running
   */
  isRunning(): boolean {
    return this.running;
  }

  /**
   * Check if ready (has enough peers)
   */
  isReady(): boolean {
    return this.peers.size > 0;
  }

  // ===========================================================================
  // Private - Bootstrap Handlers
  // ===========================================================================

  private handleBroadcastPeerDiscovered(peerId: PeerId): void {
    if (peerId === this.peerId) return;
    this.knownPeers.add(peerId);

    // Initiate connection via BroadcastChannel
    if (!this.peers.has(peerId) && !this.pendingConnections.has(peerId)) {
      this.connectViaBroadcast(peerId);
    }
  }

  private async connectViaBroadcast(targetPeerId: PeerId): Promise<void> {
    const pc = await this.createPeerConnection(targetPeerId);
    const dc = pc.createDataChannel('d4da-mesh', { ordered: true });
    this.setupDataChannel(dc, targetPeerId);
    this.pendingConnections.set(targetPeerId, pc);

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this.waitForIceGathering(pc);

      this.broadcastDiscovery?.sendOffer(targetPeerId, JSON.stringify(pc.localDescription));
    } catch (err) {
      pc.close();
      this.pendingConnections.delete(targetPeerId);
    }
  }

  private handleTrackerPeerConnected(peerId: PeerId, channel: RTCDataChannel, pc: RTCPeerConnection): void {
    // Preserve the actual tracker-owned connection for statistics and recovery.
    this.setupDataChannel(channel, peerId, pc);
    this.watchConnection(peerId, pc);
    this.registerPeer(peerId, pc, channel);

    // Share our peer list with the new peer
    this.sendPeerAnnouncement(peerId);
  }

  // ===========================================================================
  // Private - Mesh Message Handling
  // ===========================================================================

  private handleMeshMessage(from: PeerId, data: ArrayBuffer | string): void {
    // Update lastSeen for ANY message from this peer (keeps peer alive)
    const peer = this.peers.get(from);
    if (peer) {
      peer.lastSeen = Date.now();
    }

    try {
      const strData = typeof data === 'string' ? data : new TextDecoder().decode(data);
      const message: MeshMessage = JSON.parse(strData);
      if (!message || typeof message !== 'object' || typeof message.type !== 'string' ||
          !(message.type.startsWith('mesh-') || ['data-request', 'data-response', 'data-have'].includes(message.type))) {
        this.deliverApplicationMessage(from, data);
        return;
      }
      this.routeMeshMessage(message, from);
    } catch (err) {
      // Not a mesh message - pass to handler
      this.deliverApplicationMessage(from, data);
    }
  }

  private routeMeshMessage(message: MeshMessage, receivedFrom: PeerId): void {
    if (!this.options.legacyDiscovery && !['mesh-ping', 'mesh-pong'].includes(message.type)) return;
    const now = Date.now();

    // Check for message loops
    // Responses share the request ID. A rejected response must not suppress
    // another provider's valid response; the acceptance owner consumes requests.
    if ('msgId' in message && message.type !== 'data-response') {
      if (this.seenMessages.has(message.msgId)) return;
      this.seenMessages.set(message.msgId, now);

      // TTL-based cleanup - remove messages older than MESSAGE_TTL (30s)
      if (this.seenMessages.size > 500) {
        for (const [msgId, timestamp] of this.seenMessages) {
          if (now - timestamp > MESSAGE_TTL) {
            this.seenMessages.delete(msgId);
          }
        }
      }
    }

    switch (message.type) {
      case 'mesh-offer':
        if (message.to === this.peerId) {
          this.handleIncomingOffer(message.from, message.sdp);
        } else if (message.hops < MAX_HOPS) {
          this.relayMessage({ ...message, hops: message.hops + 1 }, receivedFrom);
        }
        break;

      case 'mesh-answer':
        if (message.to === this.peerId) {
          this.handleIncomingAnswer(message.from, message.sdp);
        } else if (message.hops < MAX_HOPS) {
          this.relayMessage({ ...message, hops: message.hops + 1 }, receivedFrom);
        }
        break;

      case 'mesh-ice':
        if (message.to === this.peerId) {
          this.handleIncomingIce(message.from, message.candidate);
        } else if (message.hops < MAX_HOPS) {
          this.relayMessage({ ...message, hops: message.hops + 1 }, receivedFrom);
        }
        break;

      case 'mesh-announce':
        this.handlePeerAnnouncement(message);
        break;

      case 'mesh-ping':
        this.sendToPeer(receivedFrom, JSON.stringify({
          type: 'mesh-pong',
          from: this.peerId,
          timestamp: message.timestamp,
        }));
        break;

      case 'mesh-pong': {
        // Update last seen
        const peer = this.peers.get(receivedFrom);
        if (peer) peer.lastSeen = Date.now();
        break;
      }

      case 'mesh-query':
        if (message.seeking === this.peerId) {
          // They're looking for us - send response
          this.sendMeshMessage({
            type: 'mesh-found',
            peerId: this.peerId,
            via: receivedFrom,
            msgId: message.msgId,
          });
        } else if (message.hops < MAX_HOPS) {
          this.relayMessage({ ...message, hops: message.hops + 1 }, receivedFrom);
        }
        break;

      case 'mesh-found':
        // Found the peer we were looking for
        console.log(`[MeshSignaling] Found peer ${message.peerId.slice(0, 8)} via ${message.via.slice(0, 8)}`);
        this.connectToPeer(message.peerId);
        break;

      case 'data-request':
        if (message.from !== receivedFrom) break;
        // Someone is asking for data - let the app handle it
        this.handlers.onDataRequest?.(message.from, message.seriesId, message.msgId);
        break;

      case 'data-response':
        if (message.from !== receivedFrom) break;
        if (message.to === this.peerId) {
          // Data response for us - pass along verified packet if present
          this.handlers.onDataResponse?.(message.from, message.seriesId, message.data, message.msgId, message.verified);
        }
        break;

      case 'data-have':
        if (message.from !== receivedFrom) break;
        // Peer is announcing what data they have
        console.log(`[MeshSignaling] Peer ${message.from.slice(0, 8)} has: [${message.seriesIds.join(', ')}]`);
        this.handlers.onDataHave?.(message.from, message.seriesIds);
        break;
    }
  }

  private relayMessage(message: MeshMessage, excludePeer: PeerId): void {
    const data = JSON.stringify(message);
    let relayed = 0;

    for (const [peerId, peer] of this.peers) {
      if (peerId === excludePeer) continue;
      if (peer.dataChannel.readyState === 'open') {
        try {
          peer.dataChannel.send(data);
          relayed++;
        } catch (err) {
          // Ignore send errors
        }
      }
    }

    if (relayed > 0) {
      this.messagesRelayed++;
    }
  }

  private sendMeshMessage(message: MeshMessage): void {
    // Send to all connected peers (they will relay if needed)
    const data = JSON.stringify(message);
    for (const [_, peer] of this.peers) {
      if (peer.dataChannel.readyState === 'open') {
        peer.dataChannel.send(data);
      }
    }

    // Also try broadcast channel for same-origin
    if ('to' in message && this.broadcastDiscovery) {
      if (message.type === 'mesh-offer') {
        this.broadcastDiscovery.sendOffer(message.to, message.sdp);
      } else if (message.type === 'mesh-answer') {
        this.broadcastDiscovery.sendAnswer(message.to, message.sdp);
      } else if (message.type === 'mesh-ice') {
        this.broadcastDiscovery.sendIceCandidate(message.to, message.candidate);
      }
    }
  }

  // ===========================================================================
  // Private - Signaling Handlers
  // ===========================================================================

  private async handleIncomingOffer(from: PeerId, sdpJson: string): Promise<void> {
    if (this.peers.has(from)) return; // Already connected

    console.log(`[MeshSignaling] Received offer from ${from.slice(0, 8)}`);

    const pc = await this.createPeerConnection(from);
    this.pendingConnections.set(from, pc);

    pc.ondatachannel = (event) => {
      this.setupDataChannel(event.channel, from);
    };

    try {
      const sdp = JSON.parse(sdpJson);
      await pc.setRemoteDescription(sdp);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await this.waitForIceGathering(pc);

      // Send answer through mesh
      this.sendMeshMessage({
        type: 'mesh-answer',
        from: this.peerId,
        to: from,
        sdp: JSON.stringify(pc.localDescription),
        msgId: this.generateMsgId(),
        hops: 0,
      });
    } catch (err) {
      pc.close();
      console.error('[MeshSignaling] Failed to handle offer:', err);
    }
  }

  private async handleIncomingAnswer(from: PeerId, sdpJson: string): Promise<void> {
    const pc = this.pendingConnections.get(from);
    if (!pc) {
      // This is normal - can happen when we connected via a different path (e.g., BroadcastChannel)
      // or if the answer arrives after we already established the connection
      return;
    }

    // Check if connection is still in the right state to accept an answer
    if (pc.signalingState !== 'have-local-offer') {
      // Connection already established or in wrong state - ignore silently
      return;
    }

    console.log(`[MeshSignaling] Received answer from ${from.slice(0, 8)}`);

    try {
      const sdp = JSON.parse(sdpJson);
      await pc.setRemoteDescription(sdp);
    } catch (err) {
      pc.close();
      this.pendingConnections.delete(from);
      // Silently handle - this is often a race condition
    }
  }

  private async handleIncomingIce(from: PeerId, candidate: RTCIceCandidateInit): Promise<void> {
    const pc = this.pendingConnections.get(from) || this.peers.get(from)?.connection;
    if (!pc) return;

    try {
      await pc.addIceCandidate(candidate);
    } catch (err) {
      // Ignore ICE errors
    }
  }

  // ===========================================================================
  // Private - Peer Management
  // ===========================================================================

  private registerPeer(peerId: PeerId, pc: RTCPeerConnection, dc: RTCDataChannel): void {
    if (this.stopped) { pc.close(); return; }
    this.pendingConnections.delete(peerId);
    this.knownPeers.add(peerId);

    // Check if we already have a working connection to this peer
    const existingPeer = this.peers.get(peerId);
    if (existingPeer?.connection === pc) return;
    if (existingPeer && existingPeer.dataChannel.readyState === 'open') {
      // Already have a working connection - close the new one
      console.log(`[MeshSignaling] Already connected to ${peerId.slice(0, 8)}, ignoring duplicate`);
      pc.close();
      return;
    }

    // Close old connection if it exists but isn't working
    if (existingPeer) {
      this.peers.delete(peerId);
      existingPeer.connection.close();
    }

    const peer: MeshPeer = {
      peerId,
      connection: pc,
      dataChannel: dc,
      lastSeen: Date.now(),
      isRelay: true,
    };

    const isNew = !this.peers.has(peerId);
    this.peers.set(peerId, peer);
    this.clearConnectionTimers(peerId);
    console.log(`[MeshSignaling] Connected to peer: ${peerId.slice(0, 8)} (total: ${this.peers.size})`);

    // Only notify if this is a genuinely new peer
    if (isNew) {
      this.handlers.onPeerConnected?.(peerId);
      for (const listener of this.peerConnectionListeners) listener(peerId);
    }
    this.updateStats();
  }

  private handlePeerDisconnected(peerId: PeerId): void { this.disconnectPeer(peerId); }

  private disconnectPeer(peerId: PeerId, expected?: RTCPeerConnection): void {
    const peer = this.peers.get(peerId);
    const pending = this.pendingConnections.get(peerId);
    // A late close from a replaced channel must never close its replacement.
    if (expected && peer?.connection !== expected && pending !== expected) return;
    this.peers.delete(peerId); this.pendingConnections.delete(peerId); this.clearConnectionTimers(peerId);
    if (peer) {
      peer.connection.close();
      console.log(`[MeshSignaling] Disconnected from peer: ${peerId.slice(0, 8)}`);
    }

    if (pending && pending !== peer?.connection) pending.close();
    if (peer || pending) { this.handlers.onPeerDisconnected?.(peerId); this.updateStats(); }
  }

  private handlePeerAnnouncement(message: { peerId: PeerId; peers: PeerId[] }): void {
    // Add announced peers to known list
    for (const peerId of message.peers) {
      if (peerId !== this.peerId) {
        this.knownPeers.add(peerId);
      }
    }

    // If we need more peers, try to connect to some
    if (this.peers.size < MIN_DIRECT_PEERS) {
      for (const peerId of message.peers) {
        if (peerId !== this.peerId && !this.peers.has(peerId) && !this.pendingConnections.has(peerId)) {
          this.connectToPeer(peerId);
          if (this.pendingConnections.size >= MAX_DIRECT_PEERS) break;
        }
      }
    }
  }

  private sendPeerAnnouncement(toPeerId: PeerId): void {
    if (!this.options.legacyDiscovery) return;
    const announcement: MeshMessage = {
      type: 'mesh-announce',
      peerId: this.peerId,
      peers: Array.from(this.knownPeers).slice(0, 20), // Share up to 20 known peers
    };

    this.sendToPeer(toPeerId, JSON.stringify(announcement));
  }

  // ===========================================================================
  // Private - Connection Setup
  // ===========================================================================

  private async createPeerConnection(targetPeerId: PeerId): Promise<RTCPeerConnection> {
    if (this.stopped) throw new Error('Mesh connection is stopped');
    if (this.peers.size + this.pendingConnections.size >= 16) throw new Error('Peer connection limit');
    this.ensureLifecycle();
    const configuration = await this.rtcConfigProvider();
    if (this.stopped) throw new Error('Mesh stopped during RTC configuration');
    const pc = new RTCPeerConnection(configuration);
    this.armConnectionTimeout(targetPeerId, pc);

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.sendMeshMessage({
          type: 'mesh-ice',
          from: this.peerId,
          to: targetPeerId,
          candidate: event.candidate.toJSON(),
          msgId: this.generateMsgId(),
          hops: 0,
        });
      }
    };

    this.watchConnection(targetPeerId, pc);
    return pc;
  }

  private watchConnection(targetPeerId: PeerId, pc: RTCPeerConnection) {
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        this.clearConnectionTimers(targetPeerId); this.recoveryAttempts.delete(targetPeerId);
        if (this.peers.get(targetPeerId)?.connection === pc && pc.signalingState === 'stable') this.pendingConnections.delete(targetPeerId);
      } else if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected') {
        this.scheduleRecovery(targetPeerId, pc, pc.iceConnectionState === 'failed' ? 0 : 8000);
      } else if (pc.iceConnectionState === 'closed') {
        this.disconnectPeer(targetPeerId, pc);
      }
      this.updateStats();
    };

  }

  private setupDataChannel(dc: RTCDataChannel, peerId: PeerId, connection?: RTCPeerConnection): void {
    let owner = connection;
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => {
      const pc = this.pendingConnections.get(peerId);
      if (pc) {
        owner = pc;
        this.registerPeer(peerId, pc, dc);
        this.sendPeerAnnouncement(peerId);
      }
    };

    dc.onclose = () => {
      if (owner) this.disconnectPeer(peerId, owner);
    };

    dc.onmessage = (event) => {
      this.handleMeshMessage(peerId, event.data);
    };
  }

  private waitForIceGathering(pc: RTCPeerConnection, timeout = 10000): Promise<void> {
    return new Promise((resolve, reject) => {
      const hasCandidates = () => /^a=candidate:/m.test(pc.localDescription?.sdp ?? '');
      // A restart can retain the previous generation's "complete" state until
      // the browser begins gathering for the newly installed, empty SDP.
      if (pc.iceGatheringState === 'complete' && hasCandidates()) {
        resolve();
        return;
      }

      let resolved = false;
      const timer = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          pc.removeEventListener('icegatheringstatechange', handler);
          if (hasCandidates()) resolve();
          else reject(new Error('ICE gathering produced no candidates; check relay availability and allocation limits'));
        }
      }, timeout);

      const handler = () => {
        if (pc.iceGatheringState === 'complete' && !resolved) {
          resolved = true;
          clearTimeout(timer);
          pc.removeEventListener('icegatheringstatechange', handler);
          if (hasCandidates()) resolve();
          else reject(new Error('ICE gathering produced no candidates; check relay availability and allocation limits'));
        }
      };

      pc.addEventListener('icegatheringstatechange', handler);
    });
  }

  private clearConnectionTimers(peerId: PeerId) {
    clearTimeout(this.connectionTimers.get(peerId)); this.connectionTimers.delete(peerId);
    clearTimeout(this.recoveryTimers.get(peerId)); this.recoveryTimers.delete(peerId);
  }
  private armConnectionTimeout(peerId: PeerId, pc: RTCPeerConnection) {
    clearTimeout(this.connectionTimers.get(peerId));
    this.connectionTimers.set(peerId, setTimeout(() => {
      this.handlers.onError?.(new Error('Peer connection timed out; retry its invitation or check the relay service'));
      this.disconnectPeer(peerId, pc);
    }, 60000));
  }
  private scheduleRecovery(peerId: PeerId, pc: RTCPeerConnection, delay: number) {
    if (this.stopped || this.recoveryTimers.has(peerId)) return;
    this.recoveryTimers.set(peerId, setTimeout(() => {
      this.recoveryTimers.delete(peerId);
      if (this.stopped || (typeof navigator !== 'undefined' && navigator.onLine === false) ||
          !['failed', 'disconnected'].includes(pc.iceConnectionState)) return;
      const attempts = (this.recoveryAttempts.get(peerId) ?? 0) + 1;
      this.recoveryAttempts.set(peerId, attempts);
      if (attempts > 3) { this.disconnectPeer(peerId, pc); return; }
      this.armConnectionTimeout(peerId, pc);
      const recover = this.handlers.onPeerRecoveryNeeded;
      if (recover) void recover(peerId).catch(error => this.handlers.onError?.(error instanceof Error ? error : new Error(String(error))));
      else this.handlers.onError?.(new Error('Peer connection interrupted; exchange a fresh connection message'));
    }, delay));
  }
  readonly resumeConnections = () => {
    if (this.stopped || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return;
    for (const [peerId, peer] of this.peers) {
      peer.lastSeen = Date.now();
      if (['failed', 'disconnected'].includes(peer.connection.iceConnectionState)) this.scheduleRecovery(peerId, peer.connection, 0);
    }
    this.sendHeartbeats();
  };
  private ensureLifecycle() {
    if (this.lifecycleStarted) return;
    this.lifecycleStarted = true;
    this.heartbeatTimer = setInterval(() => { this.sendHeartbeats(); this.cleanupStalePeers(); }, HEARTBEAT_INTERVAL);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.resumeConnections); window.addEventListener('pageshow', this.resumeConnections);
      document.addEventListener('visibilitychange', this.resumeConnections);
    }
  }

  // ===========================================================================
  // Private - Maintenance
  // ===========================================================================

  private sendHeartbeats(): void {
    const ping: MeshMessage = {
      type: 'mesh-ping',
      from: this.peerId,
      timestamp: Date.now(),
    };
    const data = JSON.stringify(ping);

    for (const [_, peer] of this.peers) {
      if (peer.dataChannel.readyState === 'open') {
        try { peer.dataChannel.send(data); } catch { /* ICE recovery owns transport failure. */ }
      }
    }
  }

  private cleanupStalePeers(): void {
    const now = Date.now();
    for (const [peerId, peer] of this.peers) {
      if (now - peer.lastSeen > PEER_TIMEOUT && ['failed', 'disconnected'].includes(peer.connection.iceConnectionState)) {
        this.scheduleRecovery(peerId, peer.connection, 0);
      }
    }
  }

  private maintainMesh(): void {
    // If we don't have enough peers, try to connect to more known peers
    if (this.peers.size < MIN_DIRECT_PEERS && this.knownPeers.size > this.peers.size) {
      for (const peerId of this.knownPeers) {
        if (!this.peers.has(peerId) && !this.pendingConnections.has(peerId)) {
          this.connectToPeer(peerId);
          if (this.pendingConnections.size >= MAX_DIRECT_PEERS) break;
        }
      }
    }
  }

  private updateStats(): void {
    this.handlers.onNetworkStats?.(this.getStats());
  }

  private generateMsgId(): string {
    return `${this.peerId.slice(0, 8)}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

// =============================================================================
// Module Singleton
// =============================================================================

let globalMeshSignaling: MeshSignaling | null = null;

export function getMeshSignaling(): MeshSignaling | null {
  return globalMeshSignaling;
}

export async function initMeshSignaling(
  peerId: PeerId,
  handlers?: MeshSignalingHandlers
): Promise<MeshSignaling | null> {
  if (globalMeshSignaling) {
    globalMeshSignaling.stop();
  }

  globalMeshSignaling = new MeshSignaling(peerId, handlers);
  const started = await globalMeshSignaling.start();

  if (!started) {
    globalMeshSignaling = null;
    return null;
  }

  return globalMeshSignaling;
}
