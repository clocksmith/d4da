/**
 * Signaling Client
 *
 * WebSocket client for the signaling server that handles:
 * - Peer registration and discovery
 * - SDP offer/answer exchange
 * - ICE candidate relay
 * - Content announcements
 *
 * This bridges WebRTCConnection with the signaling server.
 */

import type { Hash, PeerId } from '../catalog/types';
import type { Result } from '../lib/result';
import { ok, err } from '../lib/result';
import type { SignalingMessage } from './webrtc';

// =============================================================================
// Types
// =============================================================================

/**
 * Messages sent to/from the signaling server.
 */
export type ServerMessage =
  | { type: 'register'; peerId: string; contentHashes?: string[] }
  | { type: 'announce'; peerId: string; contentHash: string }
  | { type: 'find-providers'; contentHash: string }
  | { type: 'providers'; contentHash: string; providers: string[] }
  | { type: 'offer'; from: string; to: string; sdp: string }
  | { type: 'answer'; from: string; to: string; sdp: string }
  | { type: 'ice-candidate'; from: string; to: string; candidate: RTCIceCandidateInit }
  | { type: 'error'; message: string }
  | { type: 'registered'; peerId: string }
  | { type: 'peer-disconnected'; peerId: string };

/**
 * Event handlers for signaling client.
 */
export interface SignalingEventHandlers {
  /** Called when an offer is received from a peer. */
  onOffer?: (from: PeerId, sdp: string) => void;
  /** Called when an answer is received from a peer. */
  onAnswer?: (from: PeerId, sdp: string) => void;
  /** Called when an ICE candidate is received. */
  onIceCandidate?: (from: PeerId, candidate: RTCIceCandidateInit) => void;
  /** Called when registration completes. */
  onRegistered?: (peerId: PeerId) => void;
  /** Called when providers are found for content. */
  onProviders?: (contentHash: Hash, providers: PeerId[]) => void;
  /** Called when a peer disconnects. */
  onPeerDisconnected?: (peerId: PeerId) => void;
  /** Called when connection state changes. */
  onConnectionChange?: (connected: boolean) => void;
  /** Called on errors. */
  onError?: (error: Error) => void;
}

/**
 * Signaling client state.
 */
export type SignalingState = 'disconnected' | 'connecting' | 'connected' | 'registered';

// =============================================================================
// SignalingClient Class
// =============================================================================

/**
 * WebSocket client for signaling server.
 *
 * @example
 * ```ts
 * const client = new SignalingClient('ws://localhost:8080', {
 *   onOffer: (from, sdp) => handleOffer(from, sdp),
 *   onAnswer: (from, sdp) => handleAnswer(from, sdp),
 *   onIceCandidate: (from, candidate) => handleIce(from, candidate),
 * });
 *
 * await client.connect();
 * await client.register(peerId, contentHashes);
 * ```
 */
export class SignalingClient {
  private url: string;
  private handlers: SignalingEventHandlers;
  private ws: WebSocket | null = null;
  private state: SignalingState = 'disconnected';
  private peerId: PeerId | null = null;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;
  private reconnectDelay = 1000;
  private reconnectStopped = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined = undefined;
  private pendingProviderRequests = new Map<string, (providers: PeerId[]) => void>();

  constructor(url: string, handlers: SignalingEventHandlers = {}) {
    this.url = url;
    this.handlers = handlers;
  }

  /**
   * Connect to the signaling server.
   */
  async connect(): Promise<Result<void, Error>> {
    if (this.state === 'connected' || this.state === 'registered') {
      return ok(undefined);
    }

    // An explicit connection request resumes a client that was intentionally
    // disconnected. Automatic reconnects still remain suppressed until this
    // method is called.
    this.reconnectStopped = false;

    return new Promise((resolve) => {
      try {
        this.state = 'connecting';
        this.ws = new WebSocket(this.url);

        this.ws.onopen = () => {
          this.state = 'connected';
          this.reconnectAttempts = 0;
          this.handlers.onConnectionChange?.(true);
          resolve(ok(undefined));
        };

        this.ws.onclose = () => {
          this.state = 'disconnected';
          this.handlers.onConnectionChange?.(false);
          if (!this.reconnectStopped) {
            this.attemptReconnect();
          }
        };

        this.ws.onerror = (event) => {
          const error = new Error('WebSocket error');
          this.handlers.onError?.(error);
          if (this.state === 'connecting') {
            resolve(err(error));
          }
        };

        this.ws.onmessage = (event) => {
          this.handleMessage(event.data);
        };
      } catch (error) {
        this.state = 'disconnected';
        resolve(err(error instanceof Error ? error : new Error(String(error))));
      }
    });
  }

  /**
   * Register this peer with the signaling server.
   */
  async register(peerId: PeerId, contentHashes: Hash[] = []): Promise<Result<void, Error>> {
    if (this.state !== 'connected' && this.state !== 'registered') {
      return err(new Error('Not connected to signaling server'));
    }

    this.peerId = peerId;

    return new Promise((resolve) => {
      const originalHandler = this.handlers.onRegistered;

      this.handlers.onRegistered = (registeredId) => {
        this.state = 'registered';
        this.handlers.onRegistered = originalHandler;
        originalHandler?.(registeredId);
        resolve(ok(undefined));
      };

      this.send({
        type: 'register',
        peerId,
        contentHashes: contentHashes as string[],
      });

      // Timeout after 5 seconds
      setTimeout(() => {
        if (this.state !== 'registered') {
          this.handlers.onRegistered = originalHandler;
          resolve(err(new Error('Registration timeout')));
        }
      }, 5000);
    });
  }

  /**
   * Announce content availability.
   */
  announce(contentHash: Hash): void {
    if (!this.peerId || this.state !== 'registered') {
      console.warn('[Signaling] Cannot announce: not registered');
      return;
    }

    this.send({
      type: 'announce',
      peerId: this.peerId,
      contentHash: contentHash as string,
    });
  }

  /**
   * Find providers for content hash.
   */
  async findProviders(contentHash: Hash): Promise<Result<PeerId[], Error>> {
    if (this.state !== 'registered') {
      return err(new Error('Not registered with signaling server'));
    }

    return new Promise((resolve) => {
      this.pendingProviderRequests.set(contentHash as string, (providers) => {
        resolve(ok(providers));
      });

      this.send({
        type: 'find-providers',
        contentHash: contentHash as string,
      });

      // Timeout after 10 seconds
      setTimeout(() => {
        if (this.pendingProviderRequests.has(contentHash as string)) {
          this.pendingProviderRequests.delete(contentHash as string);
          resolve(ok([])); // Return empty array on timeout
        }
      }, 10000);
    });
  }

  /**
   * Send an SDP offer to a peer.
   */
  sendOffer(to: PeerId, sdp: string): void {
    if (!this.peerId) {
      console.warn('[Signaling] Cannot send offer: not registered');
      return;
    }

    this.send({
      type: 'offer',
      from: this.peerId,
      to,
      sdp,
    });
  }

  /**
   * Send an SDP answer to a peer.
   */
  sendAnswer(to: PeerId, sdp: string): void {
    if (!this.peerId) {
      console.warn('[Signaling] Cannot send answer: not registered');
      return;
    }

    this.send({
      type: 'answer',
      from: this.peerId,
      to,
      sdp,
    });
  }

  /**
   * Send an ICE candidate to a peer.
   */
  sendIceCandidate(to: PeerId, candidate: RTCIceCandidateInit): void {
    if (!this.peerId) {
      console.warn('[Signaling] Cannot send ICE candidate: not registered');
      return;
    }

    this.send({
      type: 'ice-candidate',
      from: this.peerId,
      to,
      candidate,
    });
  }

  /**
   * Get current state.
   */
  getState(): SignalingState {
    return this.state;
  }

  /**
   * Get local peer ID.
   */
  getPeerId(): PeerId | null {
    return this.peerId;
  }

  /**
   * Check if connected and registered.
   */
  isReady(): boolean {
    return this.state === 'registered';
  }

  /**
   * Disconnect without discarding peer identity.
   *
   * Automatic reconnection is suppressed until connect() is called explicitly.
   * This supports intentional offline/online transitions in swarm clients.
   */
  disconnect(): void {
    this.reconnectStopped = true;
    if (this.reconnectTimer !== undefined) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    // Resolve any pending provider requests as empty
    for (const [, callback] of this.pendingProviderRequests) {
      callback([]);
    }
    this.pendingProviderRequests.clear();
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.state = 'disconnected';
  }

  /**
   * Permanently close this client and discard peer identity.
   */
  close(): void {
    this.disconnect();
    this.reconnectAttempts = this.maxReconnectAttempts;
    this.peerId = null;
  }

  // ===========================================================================
  // Private Methods
  // ===========================================================================

  /**
   * Send a message to the signaling server.
   */
  private send(message: ServerMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      console.warn('[Signaling] Cannot send: WebSocket not open');
      return;
    }

    this.ws.send(JSON.stringify(message));
  }

  /**
   * Handle incoming message from server.
   */
  private handleMessage(data: string): void {
    try {
      const message = JSON.parse(data) as ServerMessage;

      switch (message.type) {
        case 'registered':
          this.state = 'registered';
          this.handlers.onRegistered?.(message.peerId as PeerId);
          break;

        case 'providers': {
          const callback = this.pendingProviderRequests.get(message.contentHash);
          if (callback) {
            this.pendingProviderRequests.delete(message.contentHash);
            callback(message.providers as PeerId[]);
          }
          this.handlers.onProviders?.(
            message.contentHash as Hash,
            message.providers as PeerId[]
          );
          break;
        }

        case 'offer':
          this.handlers.onOffer?.(message.from as PeerId, message.sdp);
          break;

        case 'answer':
          this.handlers.onAnswer?.(message.from as PeerId, message.sdp);
          break;

        case 'ice-candidate':
          this.handlers.onIceCandidate?.(message.from as PeerId, message.candidate);
          break;

        case 'peer-disconnected':
          this.handlers.onPeerDisconnected?.(message.peerId as PeerId);
          break;

        case 'error':
          this.handlers.onError?.(new Error(message.message));
          break;
      }
    } catch (error) {
      console.error('[Signaling] Failed to parse message:', error);
    }
  }

  /**
   * Stop reconnection attempts (e.g., when mesh signaling is active).
   */
  stopReconnecting(): void {
    this.reconnectStopped = true;
  }

  /**
   * Attempt to reconnect after disconnection.
   */
  private attemptReconnect(): void {
    if (this.reconnectStopped) {
      return; // Mesh signaling is active, no need to reconnect
    }
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.warn('[Signaling] Max reconnect attempts reached');
      return;
    }

    // Clear any existing reconnect timer to prevent stacking
    if (this.reconnectTimer !== undefined) {
      clearTimeout(this.reconnectTimer);
    }

    this.reconnectAttempts++;
    const delay = this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1);

    console.log(`[Signaling] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})`);

    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = undefined;
      if (this.reconnectStopped) return;
      const result = await this.connect();
      if (result.ok && this.peerId) {
        // Re-register after reconnect
        await this.register(this.peerId, []);
      }
    }, delay);
  }
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Create a new signaling client.
 */
export function createSignalingClient(
  url: string,
  handlers?: SignalingEventHandlers
): SignalingClient {
  return new SignalingClient(url, handlers);
}

// =============================================================================
// Module-level Singleton
// =============================================================================

let globalSignalingClient: SignalingClient | null = null;

/**
 * Get or create the global signaling client.
 */
export function getSignalingClient(): SignalingClient | null {
  return globalSignalingClient;
}

/**
 * Initialize the global signaling client.
 */
export async function initSignalingClient(
  url: string,
  handlers?: SignalingEventHandlers
): Promise<Result<SignalingClient, Error>> {
  if (globalSignalingClient) {
    globalSignalingClient.close();
  }

  globalSignalingClient = new SignalingClient(url, handlers);
  const result = await globalSignalingClient.connect();

  if (!result.ok) {
    globalSignalingClient.stopReconnecting(); // Prevent orphan reconnect attempts
    globalSignalingClient = null;
    return err(result.error);
  }

  return ok(globalSignalingClient);
}
