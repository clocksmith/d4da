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

const CHUNK_MAGIC = new Uint8Array([0x44, 0x34, 0x44, 0x41]); // D4DA
const CHUNK_VERSION = 1;
const CHUNK_HEADER_BYTES = 17;

interface IncomingChunkAssembly {
  chunks: Array<Uint8Array | undefined>;
  received: number;
  timeout: ReturnType<typeof setTimeout>;
}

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
  private pendingIceCandidates: RTCIceCandidateInit[] = [];
  private localDescriptionSignaled = false;
  private pendingLocalIceCandidates: RTCIceCandidateInit[] = [];
  private nextMessageId = 1;
  private incomingChunkAssemblies = new Map<number, IncomingChunkAssembly>();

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
      this.localDescriptionSignaled = false;
      this.pendingLocalIceCandidates = [];
      this.peerConnection = new RTCPeerConnection({
        iceServers: this.config.iceServers,
        iceTransportPolicy: this.config.iceTransportPolicy,
      });

      // Setup event handlers
      this.setupPeerConnectionHandlers();

      // Create data channel (initiator creates it)
      const dataChannelOptions: RTCDataChannelInit = {
        ordered: this.config.ordered,
      };
      if (this.config.maxRetransmits !== undefined) {
        dataChannelOptions.maxRetransmits = this.config.maxRetransmits;
      }
      this.dataChannel = this.peerConnection.createDataChannel('data', dataChannelOptions);

      this.setupDataChannelHandlers();

      // Create offer
      const offer = await this.peerConnection.createOffer();
      await this.peerConnection.setLocalDescription(offer);

      // Send offer through signaling
      const localSdp = this.peerConnection.localDescription?.sdp ?? offer.sdp;
      if (this.handlers.onSignal && localSdp) {
        this.handlers.onSignal({
          type: 'offer',
          sdp: localSdp,
          from: this.peerId,
        });
      }
      this.flushPendingLocalIceCandidates();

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
      this.localDescriptionSignaled = false;
      this.pendingLocalIceCandidates = [];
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
      await this.flushPendingIceCandidates();

      // Create answer
      const answer = await this.peerConnection.createAnswer();
      await this.peerConnection.setLocalDescription(answer);

      // Send answer through signaling
      const localSdp = this.peerConnection.localDescription?.sdp ?? answer.sdp;
      if (this.handlers.onSignal && localSdp) {
        this.handlers.onSignal({
          type: 'answer',
          sdp: localSdp,
          from: this.peerId,
        });
      }
      this.flushPendingLocalIceCandidates();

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
      await this.flushPendingIceCandidates();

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
      // Signaling and RTCPeerConnection callbacks are independent. A remote
      // candidate can arrive before the offer/answer has installed a remote
      // description; adding it immediately is rejected by browsers. Preserve
      // it and flush in arrival order once negotiation reaches that boundary.
      if (!this.peerConnection || !this.peerConnection.remoteDescription) {
        this.pendingIceCandidates.push(candidate);
        return ok(undefined);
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

      if (data.byteLength <= this.config.maxMessageSize) {
        await this.sendFrame(data);
        return ok(undefined);
      }

      const payloadSize = this.config.maxMessageSize - CHUNK_HEADER_BYTES;
      if (payloadSize <= 0) {
        return err(new Error(`Maximum message size must exceed ${CHUNK_HEADER_BYTES} bytes`));
      }

      const messageId = this.nextMessageId;
      this.nextMessageId = this.nextMessageId === 0xffffffff ? 1 : this.nextMessageId + 1;
      const totalChunks = Math.ceil(data.byteLength / payloadSize);

      for (let index = 0; index < totalChunks; index++) {
        const start = index * payloadSize;
        const payload = data.subarray(start, Math.min(start + payloadSize, data.byteLength));
        const frame = new Uint8Array(CHUNK_HEADER_BYTES + payload.byteLength);
        frame.set(CHUNK_MAGIC, 0);
        const view = new DataView(frame.buffer);
        view.setUint8(4, CHUNK_VERSION);
        view.setUint32(5, messageId);
        view.setUint32(9, index);
        view.setUint32(13, totalChunks);
        frame.set(payload, CHUNK_HEADER_BYTES);
        await this.sendFrame(frame);
      }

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

    this.pendingIceCandidates = [];
    this.localDescriptionSignaled = false;
    this.pendingLocalIceCandidates = [];
    for (const assembly of this.incomingChunkAssemblies.values()) {
      clearTimeout(assembly.timeout);
    }
    this.incomingChunkAssemblies.clear();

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
      if (!event.candidate) return;

      const candidate = event.candidate.toJSON();
      // Firefox can emit a candidate while setLocalDescription() is still
      // resolving. WebSocket ordering only helps after the initial offer or
      // answer has been sent, so hold candidates until that signaling message
      // is on the wire. Otherwise a responder can receive and discard a
      // candidate before it knows which peer connection to create.
      if (!this.localDescriptionSignaled) {
        this.pendingLocalIceCandidates.push(candidate);
        return;
      }
      this.signalLocalIceCandidate(candidate);
    };

    // Handle connection state changes
    this.peerConnection.onconnectionstatechange = () => {
      if (!this.peerConnection) return;

      switch (this.peerConnection.connectionState) {
        case 'connected':
          // The peer connection can become connected before its data channel
          // is open. Transport readiness is reported by dataChannel.onopen.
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

    // RTCDataChannel defaults to Blob delivery in browsers. The transport API
    // promises Uint8Array payloads, so request ArrayBuffer delivery explicitly.
    this.dataChannel.binaryType = 'arraybuffer';

    this.dataChannel.onopen = () => {
      this.clearConnectionTimeout();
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
      if (event.data instanceof ArrayBuffer) {
        this.handleIncomingFrame(new Uint8Array(event.data));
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

  /** Add ICE candidates that arrived before the remote description. */
  private async flushPendingIceCandidates(): Promise<void> {
    if (!this.peerConnection?.remoteDescription) return;

    const candidates = this.pendingIceCandidates;
    this.pendingIceCandidates = [];
    for (const candidate of candidates) {
      await this.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
    }
  }

  /** Signal locally gathered candidates after the initial SDP message. */
  private flushPendingLocalIceCandidates(): void {
    this.localDescriptionSignaled = true;
    const candidates = this.pendingLocalIceCandidates;
    this.pendingLocalIceCandidates = [];
    for (const candidate of candidates) {
      this.signalLocalIceCandidate(candidate);
    }
  }

  private signalLocalIceCandidate(candidate: RTCIceCandidateInit): void {
    this.handlers.onSignal?.({
      type: 'ice-candidate',
      candidate,
      from: this.peerId,
    });
  }

  private async sendFrame(data: Uint8Array): Promise<void> {
    const channel = this.dataChannel;
    if (!channel || channel.readyState !== 'open') {
      throw new Error('Data channel not open');
    }

    const highWaterMark = this.config.maxMessageSize * 16;
    while (channel.readyState === 'open' && channel.bufferedAmount > highWaterMark) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    if (channel.readyState !== 'open') throw new Error('Data channel closed while sending');

    channel.send(
      (data.buffer as ArrayBuffer).slice(data.byteOffset, data.byteOffset + data.byteLength)
    );
  }

  private handleIncomingFrame(data: Uint8Array): void {
    if (!this.isChunkFrame(data)) {
      this.handlers.onData?.(data);
      return;
    }

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const messageId = view.getUint32(5);
    const index = view.getUint32(9);
    const totalChunks = view.getUint32(13);
    if (totalChunks < 2 || index >= totalChunks) {
      this.handlers.onData?.(data);
      return;
    }

    let assembly = this.incomingChunkAssemblies.get(messageId);
    if (!assembly || assembly.chunks.length !== totalChunks) {
      if (assembly) clearTimeout(assembly.timeout);
      assembly = {
        chunks: new Array(totalChunks),
        received: 0,
        timeout: setTimeout(() => {
          this.incomingChunkAssemblies.delete(messageId);
        }, this.config.connectionTimeout),
      };
      this.incomingChunkAssemblies.set(messageId, assembly);
    }

    if (!assembly.chunks[index]) {
      assembly.chunks[index] = data.slice(CHUNK_HEADER_BYTES);
      assembly.received++;
    }
    if (assembly.received !== totalChunks) return;

    clearTimeout(assembly.timeout);
    this.incomingChunkAssemblies.delete(messageId);
    const totalBytes = assembly.chunks.reduce((sum, chunk) => sum + (chunk?.byteLength ?? 0), 0);
    const message = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of assembly.chunks) {
      if (!chunk) return;
      message.set(chunk, offset);
      offset += chunk.byteLength;
    }
    this.handlers.onData?.(message);
  }

  private isChunkFrame(data: Uint8Array): boolean {
    if (data.byteLength < CHUNK_HEADER_BYTES || data[4] !== CHUNK_VERSION) return false;
    return CHUNK_MAGIC.every((byte, index) => data[index] === byte);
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
