/**
 * P2P Network Layer - Public API
 *
 * This is the main entry point for the D4DA P2P network layer.
 * It exports all public types, classes, and functions for:
 * - DHT-based peer and content discovery
 * - WebRTC peer-to-peer connections
 * - Peer discovery and management
 * - Data transfer with verification
 * - Proof-of-transfer receipt handling
 *
 * @example
 * ```ts
 * import {
 *   createDHT,
 *   createPeerDiscovery,
 *   createDataTransfer,
 *   createReceiptStorage,
 *   signReceipt,
 * } from './network';
 *
 * // Setup network
 * const dht = createDHT('my-peer-id');
 * await dht.bootstrap();
 *
 * const discovery = createPeerDiscovery(dht);
 * await discovery.start();
 *
 * const transfer = createDataTransfer(discovery);
 *
 * // Request data
 * const result = await transfer.requestData(contentHash, {
 *   feedId: 'feed-123',
 *   fromAddress: '0xabc...',
 * });
 * ```
 */

// =============================================================================
// Types
// =============================================================================

export type {
  PeerInfo,
  PeerConnectionState,
  DataAnnouncement,
  DataRequest,
  DataResponse,
  DHTConfig,
  WebRTCConfig,
  DiscoveryConfig,
  BootstrapNode,
  TransferStats,
} from './types';

export {
  createDefaultDHTConfig,
  createDefaultWebRTCConfig,
  createDefaultDiscoveryConfig,
} from './types';

// =============================================================================
// DHT
// =============================================================================

export { KademliaDHT, createDHT } from './dht';

// =============================================================================
// WebRTC
// =============================================================================

export type { SignalingMessage, WebRTCEventHandlers } from './webrtc';
export { WebRTCConnection, createConnection } from './webrtc';

// =============================================================================
// Discovery
// =============================================================================

export { PeerDiscovery, createPeerDiscovery } from './discovery';

// =============================================================================
// Transfer
// =============================================================================

export type {
  TransferConfig,
  TransferRequestOptions,
  TransferResult,
} from './transfer';
export { DataTransfer, createDataTransfer } from './transfer';

// =============================================================================
// Receipts
// =============================================================================

export type {
  CreateReceiptParams,
  ReceiptStorage,
} from './receipts';

export {
  createTransferReceipt,
  signReceipt,
  verifyTransferReceipt,
  InMemoryReceiptStorage,
  createReceiptStorage,
} from './receipts';

// =============================================================================
// Signaling
// =============================================================================

export type {
  ServerMessage,
  SignalingEventHandlers,
  SignalingState,
} from './signaling';

export {
  SignalingClient,
  createSignalingClient,
  getSignalingClient,
  initSignalingClient,
} from './signaling';

// =============================================================================
// Re-export catalog types used by network layer
// =============================================================================

export type {
  PeerId,
  Hash,
  Address,
  Timestamp,
  TransferReceipt,
  FeedId,
  Signature,
  TxHash,
} from '../catalog/types';

// =============================================================================
// Network Bootstrap
// =============================================================================

import { KademliaDHT, createDHT } from './dht';
import { registerContentAnnouncer } from '../lib/content-store';
import { SignalingClient, initSignalingClient, getSignalingClient } from './signaling';
import type { PeerId, Hash, FeedId } from '../catalog/types';

/** Global network state (singleton). */
let networkDHT: KademliaDHT | null = null;
let networkPeerId: PeerId | null = null;
let networkSignaling: SignalingClient | null = null;

/**
 * Generate a random peer ID.
 * In production, this should be derived from a wallet or persistent key.
 */
function generatePeerId(): PeerId {
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  const hex = Array.from(array)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return hex as PeerId;
}

/**
 * Bootstrap options.
 */
export interface BootstrapOptions {
  /** Signaling server URL (e.g., 'ws://localhost:8080'). */
  signalingUrl?: string;
}

/**
 * Bootstrap the P2P network layer.
 *
 * This function:
 * 1. Creates a DHT instance with a generated peer ID
 * 2. Wires ContentStore announcements to DHT.announce()
 * 3. Bootstraps the DHT with known nodes
 * 4. Optionally connects to a signaling server for WebRTC
 *
 * Call this once at app startup, after attachContentDatabase().
 *
 * @param options - Bootstrap options
 * @returns The DHT instance, peer ID, and optional signaling client
 */
export async function bootstrapNetwork(options: BootstrapOptions = {}): Promise<{
  dht: KademliaDHT;
  peerId: PeerId;
  signaling: SignalingClient | null;
}> {
  if (networkDHT && networkPeerId) {
    return { dht: networkDHT, peerId: networkPeerId, signaling: networkSignaling };
  }

  // Generate peer ID (in production, derive from wallet)
  const peerId = generatePeerId();

  // Create DHT instance
  const dht = createDHT(peerId);

  // Wire ContentStore announcements to DHT
  // When content is stored, announce it to the DHT so peers can find it
  registerContentAnnouncer(async (hash: Hash, feedId?: FeedId, sizeBytes?: number) => {
    // Announce to DHT that this peer has this content
    const result = await dht.announce(hash, peerId, `local:${peerId}`);
    if (!result.ok) {
      console.warn('[Network] Failed to announce content:', hash, result.error);
    } else {
      console.log('[Network] Announced content to DHT:', hash, feedId, sizeBytes);
    }

    // Also announce to signaling server if connected
    if (networkSignaling?.isReady()) {
      networkSignaling.announce(hash);
    }
  });

  // Bootstrap the DHT (connect to known nodes)
  const bootstrapResult = await dht.bootstrap();
  if (!bootstrapResult.ok) {
    console.warn('[Network] DHT bootstrap failed:', bootstrapResult.error);
    // Continue anyway - local operation still works
  }

  // Store for singleton access
  networkDHT = dht;
  networkPeerId = peerId;

  // Connect to signaling server if URL provided
  const signalingUrl = options.signalingUrl ||
    (typeof globalThis !== 'undefined' && (globalThis as Record<string, unknown>).__D4DA_SIGNALING_URL__ as string);

  if (signalingUrl) {
    console.log('[Network] Connecting to signaling server:', signalingUrl);
    const signalingResult = await initSignalingClient(signalingUrl, {
      onConnectionChange: (connected) => {
        console.log('[Network] Signaling connection:', connected ? 'connected' : 'disconnected');
      },
      onError: (error) => {
        console.warn('[Network] Signaling error:', error);
      },
      onPeerDisconnected: (disconnectedPeerId) => {
        console.log('[Network] Peer disconnected:', disconnectedPeerId);
      },
    });

    if (signalingResult.ok) {
      networkSignaling = signalingResult.value;

      // Register with signaling server
      const registerResult = await networkSignaling.register(peerId, []);
      if (registerResult.ok) {
        console.log('[Network] Registered with signaling server');
      } else {
        console.warn('[Network] Signaling registration failed:', registerResult.error);
      }
    } else {
      console.warn('[Network] Failed to connect to signaling server:', signalingResult.error);
    }
  }

  console.log('[Network] P2P network bootstrapped, peer ID:', peerId);

  return { dht, peerId, signaling: networkSignaling };
}

/**
 * Get the current network DHT instance.
 * Returns null if network hasn't been bootstrapped yet.
 */
export function getNetworkDHT(): KademliaDHT | null {
  return networkDHT;
}

/**
 * Get the current peer ID.
 * Returns null if network hasn't been bootstrapped yet.
 */
export function getNetworkPeerId(): PeerId | null {
  return networkPeerId;
}

/**
 * Get the current signaling client.
 * Returns null if not connected to a signaling server.
 */
export function getNetworkSignaling(): SignalingClient | null {
  return networkSignaling;
}
