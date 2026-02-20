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
  IceTransportPolicy,
  DiscoveryConfig,
  BootstrapNode,
  TransferStats,
} from './types';

export {
  createDefaultDHTConfig,
  createDefaultWebRTCConfig,
  createDefaultDiscoveryConfig,
  // STUN/TURN configuration helpers
  DEFAULT_STUN_SERVERS,
  createTurnServer,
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

export {
  PersistentReceiptStorage,
  getPersistentReceiptStorage,
} from './persistent-receipts';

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
// Decentralized Signaling (DHT-based)
// =============================================================================

export type {
  DHTSignalMessage,
  DecentralizedSignalingHandlers,
} from './decentralized-signaling';

export {
  DecentralizedSignaling,
  createDecentralizedSignaling,
  getDecentralizedSignaling,
  initDecentralizedSignaling,
} from './decentralized-signaling';

// =============================================================================
// Peer Relay Signaling (Every tab is a relay)
// =============================================================================

export type {
  RelayMessage,
  PeerConnectionInfo,
  PeerRelayHandlers,
} from './peer-relay-signaling';

export {
  PeerRelaySignaling,
  createPeerRelaySignaling,
  getPeerRelaySignaling,
  initPeerRelaySignaling,
} from './peer-relay-signaling';

// =============================================================================
// Tracker Signaling (WebTorrent trackers - serverless cross-network)
// =============================================================================

export type {
  TrackerPeer,
  TrackerSignalingHandlers,
} from './tracker-signaling';

export {
  TrackerSignaling,
  getTrackerSignaling,
  initTrackerSignaling,
} from './tracker-signaling';

// =============================================================================
// Broadcast Discovery (Same-origin tabs)
// =============================================================================

export type {
  BroadcastPeer,
  BroadcastMessage,
  BroadcastDiscoveryHandlers,
} from './broadcast-discovery';

export {
  BroadcastDiscovery,
  getBroadcastDiscovery,
  initBroadcastDiscovery,
} from './broadcast-discovery';

// =============================================================================
// Mesh Signaling (Serverless P2P - browsers relay for each other)
// =============================================================================

export type {
  MeshPeer,
  MeshMessage,
  MeshSignalingHandlers,
  MeshNetworkStats,
} from './mesh-signaling';

export {
  MeshSignaling,
  getMeshSignaling,
  initMeshSignaling,
} from './mesh-signaling';

// =============================================================================
// Transfer Logger (Analytics)
// =============================================================================

export {
  initTransferLogger,
  addTransferListener,
  logTransfer,
  isTransferLoggerReady,
} from './transfer-logger';

export type { TransferEventListener } from './transfer-logger';

// =============================================================================
// Network Manager (Main Orchestrator)
// =============================================================================

export type {
  NetworkConfig,
  NetworkState,
  NetworkEventHandlers,
} from './manager';

export {
  NetworkManager,
  createNetworkManager,
  getNetworkManager,
  initNetworkManager,
} from './manager';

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
import { NetworkManager, initNetworkManager, getNetworkManager } from './manager';
import { PeerRelaySignaling, initPeerRelaySignaling, getPeerRelaySignaling } from './peer-relay-signaling';
import { WebRTCConnector, createWebRTCConnector } from './webrtc-connector';
import { MeshSignaling, initMeshSignaling, getMeshSignaling } from './mesh-signaling';
import { getPersistentReceiptStorage } from './persistent-receipts';
import type { PeerId, Hash, FeedId, Address } from '../catalog/types';

/** Global network state (singleton). */
let networkDHT: KademliaDHT | null = null;
let networkPeerId: PeerId | null = null;
let networkSignaling: SignalingClient | null = null;
let networkManager: NetworkManager | null = null;
let networkPeerRelay: PeerRelaySignaling | null = null;
let networkWebRTC: WebRTCConnector | null = null;
let networkMesh: MeshSignaling | null = null;

/**
 * Generate or retrieve a peer ID.
 * Persists in sessionStorage to survive HMR reloads during development.
 * In production, this should be derived from a wallet or persistent key.
 */
function generatePeerId(): PeerId {
  const STORAGE_KEY = 'd4da_peer_id';

  // Try to retrieve existing peer ID from session storage
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (stored && stored.length === 32) {
      return stored as PeerId;
    }
  } catch {
    // sessionStorage not available (private browsing, etc.)
  }

  // Generate new peer ID
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  const hex = Array.from(array)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  // Persist for session
  try {
    sessionStorage.setItem(STORAGE_KEY, hex);
  } catch {
    // Ignore storage errors
  }

  return hex as PeerId;
}

/**
 * Bootstrap options.
 */
export interface BootstrapOptions {
  /** Signaling server URL (e.g., 'ws://localhost:8080'). */
  signalingUrl?: string;
  /** Wallet address for P2P identity (enables full P2P with receipts). */
  walletAddress?: Address;
  /** Use full NetworkManager (default: true when signalingUrl is provided). */
  useNetworkManager?: boolean;
  /**
   * Use decentralized signaling (peer-relay network).
   * When true, every D4DA tab becomes a signaling relay.
   * Eliminates need for centralized signaling server.
   * Default: true (recommended for production)
   */
  useDecentralizedSignaling?: boolean;
  /**
   * Use mesh signaling (serverless P2P via WebTorrent trackers + WebRTC relay).
   * This enables cross-network P2P without any centralized server.
   * Default: true
   */
  useMeshSignaling?: boolean;
}

/**
 * Bootstrap the P2P network layer.
 *
 * This function:
 * 1. Creates a DHT instance with a generated peer ID
 * 2. Wires ContentStore announcements to DHT.announce()
 * 3. Bootstraps the DHT with known nodes
 * 4. Connects to signaling server for WebRTC peer discovery
 * 5. Uses NetworkManager for full P2P functionality when signaling is available
 *
 * Call this once at app startup, after attachContentDatabase().
 *
 * @param options - Bootstrap options
 * @returns The DHT instance, peer ID, signaling client, network manager, and mesh
 */
export async function bootstrapNetwork(options: BootstrapOptions = {}): Promise<{
  dht: KademliaDHT;
  peerId: PeerId;
  signaling: SignalingClient | null;
  manager: NetworkManager | null;
  peerRelay: PeerRelaySignaling | null;
  mesh: MeshSignaling | null;
}> {
  if (networkDHT && networkPeerId) {
    return {
      dht: networkDHT,
      peerId: networkPeerId,
      signaling: networkSignaling,
      manager: networkManager,
      peerRelay: networkPeerRelay,
      mesh: networkMesh,
    };
  }

  // Get signaling URL from options or environment
  const signalingUrl = options.signalingUrl ||
    (typeof globalThis !== 'undefined' && (globalThis as Record<string, unknown>).__D4DA_SIGNALING_URL__ as string) ||
    (typeof location !== 'undefined' && location.hostname === 'localhost' ? 'ws://localhost:8080' : null);
  const walletAddress = options.walletAddress;

  // If we have a signaling URL and wallet address, use full NetworkManager
  const useManager = options.useNetworkManager !== false && signalingUrl && options.walletAddress;

  if (useManager) {
    console.log('[Network] Using full NetworkManager with P2P support');

    const managerResult = await initNetworkManager(
      { signalingUrl },
      options.walletAddress!,
      undefined, // wallet manager - optional for signing
      {
        onStateChange: (state) => {
          console.log('[Network] Manager state:', state);
        },
        onPeerConnected: (peerId) => {
          console.log('[Network] Peer connected:', peerId);
        },
        onPeerDisconnected: (peerId) => {
          console.log('[Network] Peer disconnected:', peerId);
        },
        onError: (error) => {
          console.warn('[Network] Manager error:', error);
        },
      }
    );

    if (managerResult.ok) {
      networkManager = managerResult.value;
      networkPeerId = networkManager.getPeerId();
      // NetworkManager has its own DHT, but we expose it for compatibility
      networkDHT = createDHT(networkPeerId!);
      await networkDHT.bootstrap();

      // Wire ContentStore to NetworkManager for announcements
      registerContentAnnouncer(async (hash: Hash, options) => {
        if (options.licenseAllowed !== true) {
          console.warn('[Network] Skipping DHT announce for non-redistributable or unknown license:', hash, options?.feedId);
          return;
        }
        if (networkManager?.isReady()) {
          await networkManager.announceContent(hash);
          console.log('[Network] Announced via NetworkManager:', hash);
        }
      });

      console.log('[Network] Full P2P network ready, peer ID:', networkPeerId);
      return {
        dht: networkDHT,
        peerId: networkPeerId!,
        signaling: null,
        manager: networkManager,
        peerRelay: null, // NetworkManager handles its own signaling
        mesh: null,
      };
    } else {
      console.warn('[Network] NetworkManager init failed, falling back to DHT-only:', managerResult.error);
    }
  }

  // Fallback: DHT-only mode with mesh signaling (production default)
  console.log('[Network] Using mesh signaling mode (serverless P2P)');

  // Generate peer ID (in production, derive from wallet)
  const peerId = generatePeerId();

  // Create DHT instance
  const dht = createDHT(peerId);

  // Wire ContentStore announcements to DHT
  registerContentAnnouncer(async (hash: Hash, options) => {
    if (options.licenseAllowed !== true) {
      console.warn('[Network] Skipping DHT announce for non-redistributable or unknown license:', hash, options?.feedId);
      return;
    }
    const announceAddress = walletAddress ?? `local:${peerId}`;
    const result = await dht.announce(hash, peerId, announceAddress);
    if (!result.ok) {
      console.warn('[Network] Failed to announce content:', hash, result.error);
    } else {
      console.log('[Network] Announced content to DHT:', hash, options?.feedId, options?.sizeBytes);
    }

    // Also announce to signaling server if connected
    if (networkSignaling?.isReady()) {
      networkSignaling.announce(hash);
    }
  });

  // Bootstrap the DHT
  const bootstrapResult = await dht.bootstrap();
  if (!bootstrapResult.ok) {
    console.warn('[Network] DHT bootstrap failed:', bootstrapResult.error);
  }

  networkDHT = dht;
  networkPeerId = peerId;

  // Connect to signaling server for bootstrap (even with peer relay enabled)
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
      const registerResult = await networkSignaling.register(peerId, []);
      if (registerResult.ok) {
        console.log('[Network] Registered with signaling server');

        // Initialize WebRTC connector first
        networkWebRTC = createWebRTCConnector(peerId, {
          onDataChannelOpen: (remotePeerId, channel) => {
            console.log('[WebRTC] Connected to:', remotePeerId.slice(0, 8));
          },
          onDataChannelClose: (remotePeerId) => {
            console.log('[WebRTC] Disconnected from:', remotePeerId.slice(0, 8));
          },
          onMessage: (remotePeerId, data) => {
            console.log('[WebRTC] Message from:', remotePeerId.slice(0, 8));
          },
          onError: (remotePeerId, error) => {
            console.warn('[WebRTC] Error with:', remotePeerId.slice(0, 8), error);
          },
        });

        // Initialize peer relay signaling AFTER connecting to signaling server
        const useDecentralized = options.useDecentralizedSignaling !== false;
        if (useDecentralized) {
          console.log('[Network] Initializing peer relay signaling (every tab is a relay)');
          const relayResult = await initPeerRelaySignaling(dht, peerId, {
            onPeerConnected: (connectedPeerId) => {
              console.log('[PeerRelay] Peer connected:', connectedPeerId.slice(0, 8));
              // Attempt to establish WebRTC connection
              if (networkWebRTC) {
                networkWebRTC.createOffer(connectedPeerId).then(offerResult => {
                  if (offerResult.ok && networkPeerRelay) {
                    console.log('[WebRTC] Created offer for:', connectedPeerId.slice(0, 8));
                    // Send offer via peer relay
                    networkPeerRelay.sendOffer(connectedPeerId, offerResult.value);
                  }
                });
              }
            },
            onPeerDisconnected: (disconnectedPeerId) => {
              console.log('[PeerRelay] Peer disconnected:', disconnectedPeerId.slice(0, 8));
              // Close WebRTC connection
              if (networkWebRTC) {
                networkWebRTC.closeConnection(disconnectedPeerId);
              }
            },
            onOffer: async (from, sdp) => {
              console.log('[PeerRelay] Received offer from:', from.slice(0, 8));
              if (networkWebRTC && networkPeerRelay) {
                const answerResult = await networkWebRTC.handleOffer(from, sdp);
                if (answerResult.ok) {
                  console.log('[WebRTC] Created answer for:', from.slice(0, 8));
                  networkPeerRelay.sendAnswer(from, answerResult.value);
                }
              }
            },
            onAnswer: async (from, sdp) => {
              console.log('[PeerRelay] Received answer from:', from.slice(0, 8));
              if (networkWebRTC) {
                await networkWebRTC.handleAnswer(from, sdp);
              }
            },
            onIceCandidate: async (from, candidate) => {
              console.log('[PeerRelay] Received ICE candidate from:', from.slice(0, 8));
              if (networkWebRTC) {
                await networkWebRTC.handleIceCandidate(from, candidate);
              }
            },
            onError: (error) => {
              console.warn('[PeerRelay] Error:', error);
            },
          });

          if (relayResult.ok) {
            networkPeerRelay = relayResult.value;
            console.log('[Network] Peer relay signaling active - this tab can relay for others!');
          } else {
            console.warn('[Network] Peer relay init failed:', relayResult.error);
          }
        }
      } else {
        console.warn('[Network] Signaling registration failed:', registerResult.error);
      }
    } else {
      console.warn('[Network] Failed to connect to signaling server:', signalingResult.error);
    }
  }

  // Initialize mesh signaling for serverless P2P (production mode)
  const useMesh = options.useMeshSignaling !== false;
  if (useMesh && !networkSignaling) {
    console.log('[Network] Initializing mesh signaling (serverless P2P via WebTorrent trackers)');
    const mesh = await initMeshSignaling(peerId, {
      onPeerConnected: (connectedPeerId) => {
        console.log('[Mesh] Peer connected:', connectedPeerId.slice(0, 8));
      },
      onPeerDisconnected: (disconnectedPeerId) => {
        console.log('[Mesh] Peer disconnected:', disconnectedPeerId.slice(0, 8));
      },
      onMessage: (from, data) => {
        console.log('[Mesh] Message from:', from.slice(0, 8));
      },
      onNetworkStats: (stats) => {
        if (stats.directPeers > 0) {
          console.log(`[Mesh] Network: ${stats.directPeers} direct peers, ${stats.knownPeers} known`);
        }
      },
      onError: (error) => {
        console.warn('[Mesh] Error:', error.message);
      },
    });

    if (mesh) {
      networkMesh = mesh;
      console.log('[Network] Mesh signaling active - connecting to global P2P network');
    }
  }

  console.log('[Network] P2P network bootstrapped, peer ID:', peerId);

  return {
    dht,
    peerId,
    signaling: networkSignaling,
    manager: null,
    peerRelay: networkPeerRelay,
    mesh: networkMesh,
  };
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

/**
 * Get the current NetworkManager instance.
 * Returns null if network hasn't been bootstrapped with full P2P support.
 */
export function getNetworkManagerInstance(): NetworkManager | null {
  return networkManager;
}

/**
 * Get the current PeerRelaySignaling instance.
 * Returns null if decentralized signaling hasn't been initialized.
 */
export function getNetworkPeerRelay(): PeerRelaySignaling | null {
  return networkPeerRelay;
}

/**
 * Get the current WebRTCConnector instance.
 * Returns null if WebRTC hasn't been initialized.
 */
export function getNetworkWebRTC(): WebRTCConnector | null {
  return networkWebRTC;
}

/**
 * Get the current MeshSignaling instance.
 * Returns null if mesh signaling hasn't been initialized.
 */
export function getNetworkMesh(): MeshSignaling | null {
  return networkMesh;
}

/**
 * Expose network stats globally for the network dashboard.
 * Call this after bootstrapNetwork() to enable the /network/ dashboard.
 */
export function exposeNetworkForDashboard(): void {
  (window as unknown as Record<string, unknown>).__D4DA_NETWORK__ = {
    getStats: () => {
      if (networkManager) {
        return networkManager.getStats();
      }
      // Fallback for DHT-only mode
      return {
        state: networkMesh ? 'connected' : 'disconnected',
        peerId: networkPeerId,
        dht: networkDHT?.getStats(),
        servedContent: 0,
      };
    },
    getMeshStats: () => networkMesh?.getStats(),
    getReceiptStats: async () => {
      try {
        const storage = getPersistentReceiptStorage();
        return await storage.getStats();
      } catch {
        return { total: 0, settled: 0, unsettled: 0, totalSizeBytes: 0 };
      }
    },
    getStorageStats: async () => {
      try {
        // Import contentStore dynamically to avoid circular deps
        const { contentStore } = await import('../lib/content-store');
        const hashes = await contentStore.listHashes();
        // Count and estimate size
        let totalBytes = 0;
        for (const hash of hashes) {
          const data = await contentStore.get(hash);
          if (data) totalBytes += data.byteLength;
        }
        return { totalItems: hashes.length, totalBytes };
      } catch {
        return { totalItems: 0, totalBytes: 0 };
      }
    },
    getPeers: () => {
      const peers: Array<{
        id: string;
        address: string;
        state: string;
        reputation: number;
        transferCount: number;
        lastSeen: number;
        rtt?: number;
      }> = [];

      // Get mesh peers
      if (networkMesh) {
        const connectedPeerIds = networkMesh.getConnectedPeers();
        for (const peerId of connectedPeerIds) {
          const peerInfo = networkMesh.getPeerInfo(peerId);
          peers.push({
            id: peerId,
            address: 'mesh',
            state: 'connected',
            reputation: 100, // Mesh peers start with full reputation
            transferCount: 0,
            lastSeen: peerInfo?.lastSeen ?? Date.now(),
          });
        }
      }

      return peers;
    },
  };
  console.log('[Network] Dashboard API exposed on window.__D4DA_NETWORK__');
}
