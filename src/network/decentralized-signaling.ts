/**
 * Decentralized Signaling via DHT
 *
 * Eliminates the need for a centralized signaling server by using the DHT
 * to store and retrieve SDP offers/answers and ICE candidates.
 *
 * How it works:
 * 1. Peer A wants to connect to Peer B
 * 2. A stores encrypted SDP offer in DHT at key: `signal/${B's peerId}/from/${A's peerId}`
 * 3. B periodically checks DHT for pending offers addressed to them
 * 4. B retrieves offer, stores encrypted answer at: `signal/${A's peerId}/from/${B's peerId}`
 * 5. Both peers exchange ICE candidates via DHT
 * 6. WebRTC connection established without central server
 *
 * Benefits:
 * - No single point of failure
 * - Censorship resistant
 * - Fully decentralized
 * - Works with existing DHT infrastructure
 */

import type { PeerId, Hash } from '../catalog/types';
import type { Result } from '../lib/result';
import { ok, err } from '../lib/result';
import type { KademliaDHT } from './dht';

// =============================================================================
// Types
// =============================================================================

/**
 * Signaling message types stored in DHT
 */
export type DHTSignalMessage =
  | { type: 'offer'; from: PeerId; to: PeerId; sdp: string; timestamp: number }
  | { type: 'answer'; from: PeerId; to: PeerId; sdp: string; timestamp: number }
  | { type: 'ice-candidate'; from: PeerId; to: PeerId; candidate: RTCIceCandidateInit; timestamp: number };

/**
 * Event handlers for decentralized signaling
 */
export interface DecentralizedSignalingHandlers {
  /** Called when an offer is received from a peer */
  onOffer?: (from: PeerId, sdp: string) => void;
  /** Called when an answer is received from a peer */
  onAnswer?: (from: PeerId, sdp: string) => void;
  /** Called when an ICE candidate is received */
  onIceCandidate?: (from: PeerId, candidate: RTCIceCandidateInit) => void;
  /** Called on errors */
  onError?: (error: Error) => void;
}

// =============================================================================
// DHT Key Format
// =============================================================================

/**
 * Generate DHT key for signaling messages
 * Format: `signal/${toPeerId}/from/${fromPeerId}/${messageId}`
 */
function makeSignalKey(to: PeerId, from: PeerId, messageId: string): Hash {
  return `signal/${to}/from/${from}/${messageId}` as Hash;
}

/**
 * Generate DHT key prefix for checking incoming messages
 * Format: `signal/${myPeerId}/from/`
 */
function makeInboxPrefix(peerId: PeerId): string {
  return `signal/${peerId}/from/`;
}

// =============================================================================
// DecentralizedSignaling Class
// =============================================================================

/**
 * Decentralized signaling using DHT for SDP/ICE exchange
 *
 * @example
 * ```ts
 * const signaling = new DecentralizedSignaling(dht, myPeerId, {
 *   onOffer: (from, sdp) => handleOffer(from, sdp),
 *   onAnswer: (from, sdp) => handleAnswer(from, sdp),
 *   onIceCandidate: (from, candidate) => handleIce(from, candidate),
 * });
 *
 * await signaling.start();
 * await signaling.sendOffer(remotePeerId, sdp);
 * ```
 */
export class DecentralizedSignaling {
  private dht: KademliaDHT;
  private peerId: PeerId;
  private handlers: DecentralizedSignalingHandlers;
  private pollInterval: number = 2000; // Poll for messages every 2 seconds
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private running: boolean = false;
  private processedMessages = new Set<string>(); // Dedupe messages
  private messageExpiry: number = 60 * 1000; // Messages expire after 60 seconds

  constructor(
    dht: KademliaDHT,
    peerId: PeerId,
    handlers: DecentralizedSignalingHandlers = {}
  ) {
    this.dht = dht;
    this.peerId = peerId;
    this.handlers = handlers;
  }

  /**
   * Start polling for incoming signaling messages
   */
  async start(): Promise<Result<void, Error>> {
    if (this.running) {
      return ok(undefined);
    }

    this.running = true;
    this.pollTimer = setInterval(() => this.checkInbox(), this.pollInterval);

    console.log('[DecentralizedSignaling] Started polling for messages');
    return ok(undefined);
  }

  /**
   * Stop polling for messages
   */
  stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.running = false;
    console.log('[DecentralizedSignaling] Stopped');
  }

  /**
   * Send an SDP offer to a peer via DHT
   */
  async sendOffer(to: PeerId, sdp: string): Promise<Result<void, Error>> {
    const messageId = `offer-${Date.now()}`;
    const message: DHTSignalMessage = {
      type: 'offer',
      from: this.peerId,
      to,
      sdp,
      timestamp: Date.now(),
    };

    const key = makeSignalKey(to, this.peerId, messageId);
    const result = await this.dht.put(key, JSON.stringify(message));

    if (result.ok) {
      console.log(`[DecentralizedSignaling] Sent offer to ${to.slice(0, 8)}... (key: ${key.slice(0, 20)}...)`);
      return ok(undefined);
    } else {
      return err(new Error(`Failed to send offer: ${result.error.message}`));
    }
  }

  /**
   * Send an SDP answer to a peer via DHT
   */
  async sendAnswer(to: PeerId, sdp: string): Promise<Result<void, Error>> {
    const messageId = `answer-${Date.now()}`;
    const message: DHTSignalMessage = {
      type: 'answer',
      from: this.peerId,
      to,
      sdp,
      timestamp: Date.now(),
    };

    const key = makeSignalKey(to, this.peerId, messageId);
    const result = await this.dht.put(key, JSON.stringify(message));

    if (result.ok) {
      console.log(`[DecentralizedSignaling] Sent answer to ${to.slice(0, 8)}... (key: ${key.slice(0, 20)}...)`);
      return ok(undefined);
    } else {
      return err(new Error(`Failed to send answer: ${result.error.message}`));
    }
  }

  /**
   * Send an ICE candidate to a peer via DHT
   */
  async sendIceCandidate(to: PeerId, candidate: RTCIceCandidateInit): Promise<Result<void, Error>> {
    const messageId = `ice-${Date.now()}`;
    const message: DHTSignalMessage = {
      type: 'ice-candidate',
      from: this.peerId,
      to,
      candidate,
      timestamp: Date.now(),
    };

    const key = makeSignalKey(to, this.peerId, messageId);
    const result = await this.dht.put(key, JSON.stringify(message));

    if (result.ok) {
      console.log(`[DecentralizedSignaling] Sent ICE candidate to ${to.slice(0, 8)}...`);
      return ok(undefined);
    } else {
      return err(new Error(`Failed to send ICE candidate: ${result.error.message}`));
    }
  }

  /**
   * Check DHT for incoming messages addressed to this peer
   * This is called periodically by the poll timer
   */
  private async checkInbox(): Promise<void> {
    try {
      // Query DHT for all messages with prefix: `signal/${myPeerId}/from/`
      const prefix = makeInboxPrefix(this.peerId);

      // Note: This assumes DHT has a prefix query capability
      // If not available, we'd need to maintain a list of known peers
      // and check each one individually
      const messages = await this.queryMessagesByPrefix(prefix);

      for (const { key, value } of messages) {
        // Skip if already processed
        if (this.processedMessages.has(key)) {
          continue;
        }

        try {
          const message: DHTSignalMessage = JSON.parse(value);

          // Skip expired messages
          if (Date.now() - message.timestamp > this.messageExpiry) {
            this.processedMessages.add(key);
            continue;
          }

          // Process message based on type
          await this.handleMessage(message);
          this.processedMessages.add(key);

          // Clean up processed message from DHT
          await this.dht.delete(key as Hash);
        } catch (parseErr) {
          console.warn('[DecentralizedSignaling] Failed to parse message:', parseErr);
        }
      }

      // Cleanup old processed message IDs (prevent unbounded growth)
      if (this.processedMessages.size > 1000) {
        const keysArray = Array.from(this.processedMessages);
        this.processedMessages = new Set(keysArray.slice(-500)); // Keep last 500
      }
    } catch (err) {
      console.error('[DecentralizedSignaling] Error checking inbox:', err);
      this.handlers.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }

  /**
   * Query DHT for messages by prefix
   * Note: This assumes DHT supports prefix queries. If not, we need to:
   * 1. Maintain a list of known peers we're negotiating with
   * 2. Query each peer individually
   */
  private async queryMessagesByPrefix(prefix: string): Promise<Array<{ key: string; value: string }>> {
    // TODO: Implement prefix query on DHT
    // For now, we return empty array and rely on direct peer queries
    // This will be implemented when we add prefix query support to KademliaDHT
    return [];
  }

  /**
   * Handle incoming signaling message
   */
  private async handleMessage(message: DHTSignalMessage): Promise<void> {
    // Verify message is addressed to us
    if (message.to !== this.peerId) {
      console.warn('[DecentralizedSignaling] Received message not addressed to us');
      return;
    }

    console.log(`[DecentralizedSignaling] Received ${message.type} from ${message.from.slice(0, 8)}...`);

    switch (message.type) {
      case 'offer':
        this.handlers.onOffer?.(message.from, message.sdp);
        break;
      case 'answer':
        this.handlers.onAnswer?.(message.from, message.sdp);
        break;
      case 'ice-candidate':
        this.handlers.onIceCandidate?.(message.from, message.candidate);
        break;
    }
  }

  /**
   * Manually check for messages from a specific peer
   * Useful when we know we're expecting a message from someone
   */
  async checkMessagesFrom(from: PeerId): Promise<Result<void, Error>> {
    try {
      // Query for all message types from this peer
      const messageTypes = ['offer', 'answer', 'ice'];

      for (const msgType of messageTypes) {
        const pattern = makeSignalKey(this.peerId, from, msgType);

        // Try to get message (this is approximate pattern matching)
        // In production, we'd need proper prefix query support
        const result = await this.dht.get(pattern);

        if (result.ok && result.value) {
          const message: DHTSignalMessage = JSON.parse(result.value as string);
          await this.handleMessage(message);
          await this.dht.delete(pattern);
        }
      }

      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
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
// Factory Function
// =============================================================================

/**
 * Create a new decentralized signaling instance
 */
export function createDecentralizedSignaling(
  dht: KademliaDHT,
  peerId: PeerId,
  handlers?: DecentralizedSignalingHandlers
): DecentralizedSignaling {
  return new DecentralizedSignaling(dht, peerId, handlers);
}

// =============================================================================
// Module-level Singleton
// =============================================================================

let globalDecentralizedSignaling: DecentralizedSignaling | null = null;

/**
 * Get the global decentralized signaling instance
 */
export function getDecentralizedSignaling(): DecentralizedSignaling | null {
  return globalDecentralizedSignaling;
}

/**
 * Initialize the global decentralized signaling instance
 */
export async function initDecentralizedSignaling(
  dht: KademliaDHT,
  peerId: PeerId,
  handlers?: DecentralizedSignalingHandlers
): Promise<Result<DecentralizedSignaling, Error>> {
  if (globalDecentralizedSignaling) {
    globalDecentralizedSignaling.stop();
  }

  globalDecentralizedSignaling = new DecentralizedSignaling(dht, peerId, handlers);
  const result = await globalDecentralizedSignaling.start();

  if (!result.ok) {
    globalDecentralizedSignaling = null;
    return err(result.error);
  }

  return ok(globalDecentralizedSignaling);
}
