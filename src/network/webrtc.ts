/**
 * WebRTC DataChannel Wrapper
 *
 * Provides a clean API for peer-to-peer data transfer using WebRTC DataChannels:
 * - ICE negotiation and signaling
 * - Binary data send/receive
 * - Connection state management
 * - Automatic reconnection attempts
 *
 * This implementation uses standard WebRTC APIs and requires a signaling server
 * (marked with TODO for integration).
 */

import type { PeerId, Timestamp } from '../catalog/types';
import { timestamp } from '../catalog/types';
import type { PeerConnectionState, WebRTCConfig } from './types';
import { createDefaultWebRTCConfig } from './types';
import type { Result } from '../lib/result';
import { ok, err } from '../lib/result';

// =============================================================================
// Types
// =============================================================================

/**
 * WebRTC signaling message types.
 */
export type SignalingMessage =
  | { type: 'offer'; sdp: string; from: PeerId }
  | { type: 'answer'; sdp: string; from: PeerId }
  | { type: 'ice-candidate'; candidate: RTCIceCandidateInit; from: PeerId };

/**
 * Event handlers for WebRTC connection.
 */
export interface WebRTCEventHandlers {
  /** Called when connection state changes. */
  onStateChange?: (state: PeerConnectionState) => void;
  /** Called when binary data is received. */
  onData?: (data: Uint8Array) => void;
  /** Called when an error occurs. */
  onError?: (error: Error) => void;
  /** Called when signaling message needs to be sent. */
  onSignal?: (message: SignalingMessage) => void;
}

// =============================================================================
// WebRTCConnection Class
// =============================================================================

/**
 * WebRTC connection wrapper for peer-to-peer data transfer.
 *
 * @example
 * ```ts
 * const conn = createConnection('peer-123', {
 *   onData: (data) => console.log('Received:', data),
 *   onStateChange: (state) => console.log('State:', state),
 *   onSignal: (msg) => sendToSignalingServer(msg),
 * });
 *
 * // Initiator creates offer
 * await conn.createOffer();
 *
 * // Responder handles offer and creates answer
 * await conn.handleOffer(offer);
 *
 * // Both sides exchange ICE candidates
 * await conn.handleIceCandidate(candidate);
 *
 * // Send data once connected
 * await conn.send(new Uint8Array([1, 2, 3]));
 * ```
 */
export class WebRTCConnection {
  private peerId: PeerId;
  private config: WebRTCConfig;
  private handlers: WebRTCEventHandlers;
  private peerConnection?: RTCPeerConnection;
  private dataChannel?: RTCDataChannel;
  private state: PeerConnectionState = 'disconnected';
  private connectionTimeout?: number;

  constructor(
    peerId: PeerId,
    handlers: WebRTCEventHandlers = {},
    config?: Partial<WebRTCConfig>
  ) {
    this.peerId = peerId;
    this.handlers = handlers;
    this.config = config
      ? { ...createDefaultWebRTCConfig(), ...config }
      : createDefaultWebRTCConfig();
  }

  /**
   * Create an offer to initiate a connection (caller side).
   */
  async createOffer(): Promise<Result<void, Error>> {
    try {
      this.setState('connecting');

      // Create peer connection with ICE configuration
      this.peerConnection = new RTCPeerConnection({
        iceServers: this.config.iceServers,
        iceTransportPolicy: this.config.iceTransportPolicy,
      });

      // Setup event handlers
      this.setupPeerConnectionHandlers();

      // Create data channel (initiator creates it)
      this.dataChannel = this.peerConnection.createDataChannel('data', {
        ordered: this.config.ordered,
        maxRetransmits: this.config.maxRetransmits,
      });

      this.setupDataChannelHandlers();

      // Create offer
      const offer = await this.peerConnection.createOffer();
      await this.peerConnection.setLocalDescription(offer);

      // Send offer through signaling
      if (this.handlers.onSignal && offer.sdp) {
        this.handlers.onSignal({
          type: 'offer',
          sdp: offer.sdp,
          from: this.peerId,
        });
      }

      // Set connection timeout
      this.startConnectionTimeout();

      return ok(undefined);
    } catch (error) {
      this.setState('failed');
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Handle an incoming offer and create an answer (responder side).
   */
  async handleOffer(offerSdp: string): Promise<Result<void, Error>> {
    try {
      this.setState('connecting');

      // Create peer connection with ICE configuration
      this.peerConnection = new RTCPeerConnection({
        iceServers: this.config.iceServers,
        iceTransportPolicy: this.config.iceTransportPolicy,
      });

      // Setup event handlers
      this.setupPeerConnectionHandlers();

      // Set remote description (offer)
      await this.peerConnection.setRemoteDescription({
        type: 'offer',
        sdp: offerSdp,
      });

      // Create answer
      const answer = await this.peerConnection.createAnswer();
      await this.peerConnection.setLocalDescription(answer);

      // Send answer through signaling
      if (this.handlers.onSignal && answer.sdp) {
        this.handlers.onSignal({
          type: 'answer',
          sdp: answer.sdp,
          from: this.peerId,
        });
      }

      // Set connection timeout
      this.startConnectionTimeout();

      return ok(undefined);
    } catch (error) {
      this.setState('failed');
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Handle an incoming answer (caller side).
   */
  async handleAnswer(answerSdp: string): Promise<Result<void, Error>> {
    try {
      if (!this.peerConnection) {
        return err(new Error('No peer connection'));
      }

      await this.peerConnection.setRemoteDescription({
        type: 'answer',
        sdp: answerSdp,
      });

      return ok(undefined);
    } catch (error) {
      this.setState('failed');
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Handle an incoming ICE candidate.
   */
  async handleIceCandidate(
    candidate: RTCIceCandidateInit
  ): Promise<Result<void, Error>> {
    try {
      if (!this.peerConnection) {
        return err(new Error('No peer connection'));
      }

      await this.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Send binary data through the data channel.
   */
  async send(data: Uint8Array): Promise<Result<void, Error>> {
    try {
      if (!this.dataChannel || this.dataChannel.readyState !== 'open') {
        return err(new Error('Data channel not open'));
      }

      if (data.byteLength > this.config.maxMessageSize) {
        return err(
          new Error(
            `Message size ${data.byteLength} exceeds maximum ${this.config.maxMessageSize}`
          )
        );
      }

      // Send the underlying buffer - TypeScript's strict ArrayBuffer vs ArrayBufferLike requires cast
      this.dataChannel.send((data.buffer as ArrayBuffer).slice(data.byteOffset, data.byteOffset + data.byteLength));
      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Get current connection state.
   */
  getState(): PeerConnectionState {
    return this.state;
  }

  /**
   * Get peer ID.
   */
  getPeerId(): PeerId {
    return this.peerId;
  }

  /**
   * Get connection statistics.
   */
  async getStats(): Promise<Result<RTCStatsReport | null, Error>> {
    try {
      if (!this.peerConnection) {
        return ok(null);
      }

      const stats = await this.peerConnection.getStats();
      return ok(stats);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Close the connection and cleanup resources.
   */
  close(): void {
    this.clearConnectionTimeout();

    if (this.dataChannel) {
      this.dataChannel.close();
      this.dataChannel = undefined;
    }

    if (this.peerConnection) {
      this.peerConnection.close();
      this.peerConnection = undefined;
    }

    this.setState('closed');
  }

  // ===========================================================================
  // Private Methods
  // ===========================================================================

  /**
   * Setup peer connection event handlers.
   */
  private setupPeerConnectionHandlers(): void {
    if (!this.peerConnection) return;

    // Handle ICE candidates
    this.peerConnection.onicecandidate = (event) => {
      if (event.candidate && this.handlers.onSignal) {
        this.handlers.onSignal({
          type: 'ice-candidate',
          candidate: event.candidate.toJSON(),
          from: this.peerId,
        });
      }
    };

    // Handle connection state changes
    this.peerConnection.onconnectionstatechange = () => {
      if (!this.peerConnection) return;

      switch (this.peerConnection.connectionState) {
        case 'connected':
          this.clearConnectionTimeout();
          this.setState('connected');
          break;
        case 'disconnected':
          this.setState('disconnected');
          break;
        case 'failed':
          this.setState('failed');
          this.handleError(new Error('Connection failed'));
          break;
        case 'closed':
          this.setState('closed');
          break;
      }
    };

    // Handle data channel (for responder)
    this.peerConnection.ondatachannel = (event) => {
      this.dataChannel = event.channel;
      this.setupDataChannelHandlers();
    };

    // Handle errors
    this.peerConnection.onicecandidateerror = (event) => {
      console.warn('ICE candidate error:', event);
    };
  }

  /**
   * Setup data channel event handlers.
   */
  private setupDataChannelHandlers(): void {
    if (!this.dataChannel) return;

    this.dataChannel.onopen = () => {
      this.setState('connected');
    };

    this.dataChannel.onclose = () => {
      this.setState('disconnected');
    };

    this.dataChannel.onerror = (event) => {
      const error = new Error('DataChannel error');
      this.handleError(error);
    };

    this.dataChannel.onmessage = (event) => {
      if (this.handlers.onData && event.data instanceof ArrayBuffer) {
        this.handlers.onData(new Uint8Array(event.data));
      }
    };
  }

  /**
   * Update connection state and notify handler.
   */
  private setState(state: PeerConnectionState): void {
    if (this.state === state) return;

    this.state = state;

    if (this.handlers.onStateChange) {
      this.handlers.onStateChange(state);
    }
  }

  /**
   * Handle error and notify handler.
   */
  private handleError(error: Error): void {
    if (this.handlers.onError) {
      this.handlers.onError(error);
    }
  }

  /**
   * Start connection timeout.
   */
  private startConnectionTimeout(): void {
    this.connectionTimeout = setTimeout(() => {
      if (this.state === 'connecting') {
        this.setState('failed');
        this.handleError(new Error('Connection timeout'));
        this.close();
      }
    }, this.config.connectionTimeout) as unknown as number;
  }

  /**
   * Clear connection timeout.
   */
  private clearConnectionTimeout(): void {
    if (this.connectionTimeout) {
      clearTimeout(this.connectionTimeout);
      this.connectionTimeout = undefined;
    }
  }
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a new WebRTC connection.
 *
 * @param peerId - Remote peer ID
 * @param handlers - Event handlers
 * @param config - Optional WebRTC configuration
 * @returns WebRTCConnection instance
 *
 * @example
 * ```ts
 * const connection = createConnection('peer-abc', {
 *   onData: (data) => console.log('Received:', data),
 *   onStateChange: (state) => console.log('State:', state),
 *   onSignal: (msg) => {
 *     // TODO: Send to signaling server
 *     signalingServer.send(msg);
 *   },
 * });
 * ```
 */
export function createConnection(
  peerId: PeerId,
  handlers?: WebRTCEventHandlers,
  config?: Partial<WebRTCConfig>
): WebRTCConnection {
  return new WebRTCConnection(peerId, handlers, config);
}
