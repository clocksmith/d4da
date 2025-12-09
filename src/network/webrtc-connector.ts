/**
 * WebRTC Connection Manager
 *
 * Establishes and manages WebRTC data channel connections between peers.
 * Used by the peer relay signaling network to create direct peer-to-peer channels.
 */

import type { PeerId } from '../catalog/types';
import type { Result } from '../lib/result';
import { ok, err } from '../lib/result';

// =============================================================================
// Types
// =============================================================================

export interface WebRTCConnectionHandlers {
  /** Called when connection state changes */
  onConnectionStateChange?: (peerId: PeerId, state: RTCPeerConnectionState) => void;
  /** Called when data channel opens */
  onDataChannelOpen?: (peerId: PeerId, channel: RTCDataChannel) => void;
  /** Called when data channel closes */
  onDataChannelClose?: (peerId: PeerId) => void;
  /** Called when message received on data channel */
  onMessage?: (peerId: PeerId, data: string) => void;
  /** Called on errors */
  onError?: (peerId: PeerId, error: Error) => void;
}

export interface PeerConnection {
  peerId: PeerId;
  connection: RTCPeerConnection;
  dataChannel: RTCDataChannel | null;
  state: RTCPeerConnectionState;
  createdAt: number;
}

// =============================================================================
// WebRTC Configuration
// =============================================================================

const DEFAULT_RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 10,
};

// =============================================================================
// WebRTCConnector Class
// =============================================================================

/**
 * Manages WebRTC peer connections and data channels
 *
 * @example
 * ```ts
 * const connector = new WebRTCConnector(myPeerId, {
 *   onDataChannelOpen: (peerId, channel) => {
 *     console.log('Connected to:', peerId);
 *   },
 * });
 *
 * // Create offer to connect to remote peer
 * const offer = await connector.createOffer(remotePeerId);
 * // ... send offer via signaling ...
 *
 * // Handle answer from remote peer
 * await connector.handleAnswer(remotePeerId, answerSdp);
 * ```
 */
export class WebRTCConnector {
  private localPeerId: PeerId;
  private handlers: WebRTCConnectionHandlers;
  private connections = new Map<PeerId, PeerConnection>();
  private pendingIceCandidates = new Map<PeerId, RTCIceCandidate[]>();

  constructor(localPeerId: PeerId, handlers: WebRTCConnectionHandlers = {}) {
    this.localPeerId = localPeerId;
    this.handlers = handlers;
  }

  /**
   * Create an offer to connect to a remote peer
   * Returns the SDP offer to be sent via signaling
   */
  async createOffer(remotePeerId: PeerId): Promise<Result<string, Error>> {
    try {
      // Check if already connected
      if (this.connections.has(remotePeerId)) {
        return err(new Error(`Already connected to ${remotePeerId}`));
      }

      // Create peer connection
      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIG);

      // Create data channel (as offerer)
      const dataChannel = pc.createDataChannel('d4da-relay', {
        ordered: true,
        maxRetransmits: 3,
      });

      // Set up data channel handlers
      this.setupDataChannel(remotePeerId, dataChannel);

      // Store connection
      this.connections.set(remotePeerId, {
        peerId: remotePeerId,
        connection: pc,
        dataChannel,
        state: pc.connectionState,
        createdAt: Date.now(),
      });

      // Set up connection handlers
      this.setupConnectionHandlers(remotePeerId, pc);

      // Create offer
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      console.log(`[WebRTC] Created offer for ${remotePeerId.slice(0, 8)}...`);

      return ok(offer.sdp!);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Handle incoming offer from remote peer
   * Returns the SDP answer to be sent back via signaling
   */
  async handleOffer(remotePeerId: PeerId, offerSdp: string): Promise<Result<string, Error>> {
    try {
      // Check if already connected
      if (this.connections.has(remotePeerId)) {
        return err(new Error(`Already connected to ${remotePeerId}`));
      }

      // Create peer connection
      const pc = new RTCPeerConnection(DEFAULT_RTC_CONFIG);

      // Store connection (data channel will come from remote)
      this.connections.set(remotePeerId, {
        peerId: remotePeerId,
        connection: pc,
        dataChannel: null, // Will be set when remote creates it
        state: pc.connectionState,
        createdAt: Date.now(),
      });

      // Set up connection handlers
      this.setupConnectionHandlers(remotePeerId, pc);

      // Handle incoming data channel
      pc.ondatachannel = (event) => {
        const dataChannel = event.channel;
        const conn = this.connections.get(remotePeerId);
        if (conn) {
          conn.dataChannel = dataChannel;
          this.setupDataChannel(remotePeerId, dataChannel);
        }
      };

      // Set remote description
      await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });

      // Create answer
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      console.log(`[WebRTC] Created answer for ${remotePeerId.slice(0, 8)}...`);

      // Process any pending ICE candidates
      const pending = this.pendingIceCandidates.get(remotePeerId) || [];
      for (const candidate of pending) {
        await pc.addIceCandidate(candidate);
      }
      this.pendingIceCandidates.delete(remotePeerId);

      return ok(answer.sdp!);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Handle answer from remote peer (after we sent an offer)
   */
  async handleAnswer(remotePeerId: PeerId, answerSdp: string): Promise<Result<void, Error>> {
    try {
      const conn = this.connections.get(remotePeerId);
      if (!conn) {
        return err(new Error(`No connection found for ${remotePeerId}`));
      }

      await conn.connection.setRemoteDescription({ type: 'answer', sdp: answerSdp });

      console.log(`[WebRTC] Processed answer from ${remotePeerId.slice(0, 8)}...`);

      // Process any pending ICE candidates
      const pending = this.pendingIceCandidates.get(remotePeerId) || [];
      for (const candidate of pending) {
        await conn.connection.addIceCandidate(candidate);
      }
      this.pendingIceCandidates.delete(remotePeerId);

      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Handle ICE candidate from remote peer
   */
  async handleIceCandidate(remotePeerId: PeerId, candidate: RTCIceCandidateInit): Promise<Result<void, Error>> {
    try {
      const conn = this.connections.get(remotePeerId);

      if (!conn) {
        // Store for later if connection not ready yet
        const pending = this.pendingIceCandidates.get(remotePeerId) || [];
        pending.push(new RTCIceCandidate(candidate));
        this.pendingIceCandidates.set(remotePeerId, pending);
        return ok(undefined);
      }

      // Check if remote description is set
      if (!conn.connection.remoteDescription) {
        // Store for later
        const pending = this.pendingIceCandidates.get(remotePeerId) || [];
        pending.push(new RTCIceCandidate(candidate));
        this.pendingIceCandidates.set(remotePeerId, pending);
        return ok(undefined);
      }

      await conn.connection.addIceCandidate(candidate);
      console.log(`[WebRTC] Added ICE candidate for ${remotePeerId.slice(0, 8)}...`);

      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Send data to a peer via data channel
   */
  async send(remotePeerId: PeerId, data: string): Promise<Result<void, Error>> {
    try {
      const conn = this.connections.get(remotePeerId);

      if (!conn || !conn.dataChannel) {
        return err(new Error(`No data channel for ${remotePeerId}`));
      }

      if (conn.dataChannel.readyState !== 'open') {
        return err(new Error(`Data channel not open for ${remotePeerId}`));
      }

      conn.dataChannel.send(data);
      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Close connection to a peer
   */
  closeConnection(remotePeerId: PeerId): void {
    const conn = this.connections.get(remotePeerId);
    if (conn) {
      if (conn.dataChannel) {
        conn.dataChannel.close();
      }
      conn.connection.close();
      this.connections.delete(remotePeerId);
      this.pendingIceCandidates.delete(remotePeerId);
      console.log(`[WebRTC] Closed connection to ${remotePeerId.slice(0, 8)}...`);
    }
  }

  /**
   * Get all connected peer IDs
   */
  getConnectedPeers(): PeerId[] {
    const connected: PeerId[] = [];
    for (const [peerId, conn] of this.connections) {
      if (conn.dataChannel?.readyState === 'open') {
        connected.push(peerId);
      }
    }
    return connected;
  }

  /**
   * Get connection state for a peer
   */
  getConnectionState(remotePeerId: PeerId): RTCPeerConnectionState | null {
    return this.connections.get(remotePeerId)?.state || null;
  }

  /**
   * Cleanup all connections
   */
  cleanup(): void {
    for (const peerId of this.connections.keys()) {
      this.closeConnection(peerId);
    }
  }

  // ===========================================================================
  // Private Methods
  // ===========================================================================

  private setupConnectionHandlers(remotePeerId: PeerId, pc: RTCPeerConnection): void {
    // ICE candidate handler
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        // In a real implementation, this would be sent via signaling
        console.log(`[WebRTC] ICE candidate for ${remotePeerId.slice(0, 8)}...`);
      }
    };

    // Connection state change handler
    pc.onconnectionstatechange = () => {
      const conn = this.connections.get(remotePeerId);
      if (conn) {
        conn.state = pc.connectionState;
        console.log(`[WebRTC] Connection state for ${remotePeerId.slice(0, 8)}: ${pc.connectionState}`);
        this.handlers.onConnectionStateChange?.(remotePeerId, pc.connectionState);

        // Clean up failed connections
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          this.closeConnection(remotePeerId);
        }
      }
    };

    // ICE connection state handler
    pc.oniceconnectionstatechange = () => {
      console.log(`[WebRTC] ICE state for ${remotePeerId.slice(0, 8)}: ${pc.iceConnectionState}`);
    };
  }

  private setupDataChannel(remotePeerId: PeerId, channel: RTCDataChannel): void {
    channel.onopen = () => {
      console.log(`[WebRTC] Data channel opened to ${remotePeerId.slice(0, 8)}...`);
      this.handlers.onDataChannelOpen?.(remotePeerId, channel);
    };

    channel.onclose = () => {
      console.log(`[WebRTC] Data channel closed to ${remotePeerId.slice(0, 8)}...`);
      this.handlers.onDataChannelClose?.(remotePeerId);
    };

    channel.onmessage = (event) => {
      this.handlers.onMessage?.(remotePeerId, event.data);
    };

    channel.onerror = (event) => {
      const error = new Error(`Data channel error for ${remotePeerId}`);
      console.error('[WebRTC] Data channel error:', event);
      this.handlers.onError?.(remotePeerId, error);
    };
  }
}

// =============================================================================
// Export
// =============================================================================

export function createWebRTCConnector(
  localPeerId: PeerId,
  handlers?: WebRTCConnectionHandlers
): WebRTCConnector {
  return new WebRTCConnector(localPeerId, handlers);
}
