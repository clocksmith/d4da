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

export * from './bootstrap';
