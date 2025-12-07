/**
 * P2P Network Layer Types (Layer 3)
 *
 * This file defines the core data structures for the P2P network:
 * - PeerInfo: Information about network peers
 * - DataAnnouncement: DHT content announcements
 * - DataRequest: Request for data from peers
 * - DataResponse: Response containing requested data
 * - DHTConfig: DHT configuration options
 * - PeerConnectionState: WebRTC connection states
 *
 * These types use branded types from catalog/types.ts for type safety.
 * This file intentionally contains zero runtime logic.
 */

import type { PeerId, Hash, Address, Timestamp } from '../catalog/types';

// =============================================================================
// Peer Information
// =============================================================================

/**
 * Connection state for a peer connection.
 */
export type PeerConnectionState =
  | 'disconnected'  // Not connected
  | 'connecting'    // ICE negotiation in progress
  | 'connected'     // DataChannel open and ready
  | 'failed'        // Connection failed
  | 'closed';       // Connection explicitly closed

/**
 * Information about a peer in the network.
 */
export interface PeerInfo {
  /** Unique peer identifier (public key hash or similar). */
  id: PeerId;
  /** Wallet address for this peer (for receipts). */
  address: Address;
  /** Multiaddress or connection info (JSON stringified for WebRTC). */
  multiaddr: string;
  /** Last seen timestamp. */
  lastSeen: Timestamp;
  /** Current connection state. */
  state: PeerConnectionState;
  /** Round-trip time in milliseconds (if connected). */
  rtt?: number;
  /** Number of successful transfers. */
  transferCount: number;
  /** Reputation score (0-100). */
  reputation: number;
}

// =============================================================================
// DHT Messages
// =============================================================================

/**
 * Announcement of data availability in the DHT.
 * Peers announce what content they have to the DHT.
 */
export interface DataAnnouncement {
  /** Content hash being announced. */
  contentHash: Hash;
  /** Peer announcing availability. */
  peerId: PeerId;
  /** Peer's wallet address. */
  peerAddress: Address;
  /** Timestamp of announcement. */
  timestamp: Timestamp;
  /** TTL for this announcement (ms). */
  ttl: number;
}

/**
 * Request for data from the network.
 */
export interface DataRequest {
  /** Unique request identifier. */
  requestId: string;
  /** Hash of the data being requested. */
  contentHash: Hash;
  /** Peer requesting the data. */
  fromPeer: PeerId;
  /** Timestamp of request. */
  timestamp: Timestamp;
  /** Maximum acceptable response time (ms). */
  timeout: number;
}

/**
 * Response containing requested data.
 */
export interface DataResponse {
  /** Request ID this responds to. */
  requestId: string;
  /** Hash of the data (for verification). */
  contentHash: Hash;
  /** Peer providing the data. */
  fromPeer: PeerId;
  /** Actual data payload (binary). */
  data: Uint8Array;
  /** Size in bytes. */
  sizeBytes: number;
  /** Timestamp of response. */
  timestamp: Timestamp;
  /** Success status. */
  success: boolean;
  /** Error message (if failed). */
  error?: string;
}

// =============================================================================
// DHT Configuration
// =============================================================================

/**
 * Bootstrap node configuration.
 */
export interface BootstrapNode {
  /** Peer ID of bootstrap node. */
  peerId: PeerId;
  /** Connection address/multiaddr. */
  multiaddr: string;
  /** Optional address (for receipts). */
  address?: Address;
}

/**
 * DHT configuration options.
 */
export interface DHTConfig {
  /** Bootstrap nodes for initial DHT discovery. */
  bootstrapNodes: BootstrapNode[];
  /** Kademlia k-bucket size (default: 20). */
  bucketSize: number;
  /** Number of parallel lookups (default: 3). */
  alpha: number;
  /** DHT refresh interval in milliseconds (default: 3600000 = 1 hour). */
  refreshInterval: number;
  /** Announcement TTL in milliseconds (default: 86400000 = 24 hours). */
  announceTTL: number;
  /** Maximum number of providers to return per lookup (default: 20). */
  maxProviders: number;
}

// =============================================================================
// WebRTC Configuration
// =============================================================================

/**
 * WebRTC connection configuration.
 */
export interface WebRTCConfig {
  /** ICE servers for NAT traversal. */
  iceServers: RTCIceServer[];
  /** Maximum message size in bytes (default: 65536 = 64KB). */
  maxMessageSize: number;
  /** Connection timeout in milliseconds (default: 30000). */
  connectionTimeout: number;
  /** Enable ordered delivery (default: false for performance). */
  ordered: boolean;
  /** Maximum retransmits (default: 0 for unreliable). */
  maxRetransmits: number;
}

// =============================================================================
// Transfer Statistics
// =============================================================================

/**
 * Statistics for data transfers.
 */
export interface TransferStats {
  /** Total bytes sent. */
  bytesSent: number;
  /** Total bytes received. */
  bytesReceived: number;
  /** Number of successful transfers. */
  successfulTransfers: number;
  /** Number of failed transfers. */
  failedTransfers: number;
  /** Average transfer speed (bytes/sec). */
  avgSpeed: number;
  /** Last transfer timestamp. */
  lastTransfer?: Timestamp;
}

// =============================================================================
// Discovery Configuration
// =============================================================================

/**
 * Peer discovery configuration.
 */
export interface DiscoveryConfig {
  /** Bootstrap nodes for initial discovery. */
  bootstrapNodes: BootstrapNode[];
  /** Maximum number of active peers to maintain (default: 50). */
  maxPeers: number;
  /** Minimum reputation score to accept peer (default: 0). */
  minReputation: number;
  /** Peer announcement interval in milliseconds (default: 300000 = 5 min). */
  announceInterval: number;
  /** Peer timeout in milliseconds (default: 600000 = 10 min). */
  peerTimeout: number;
}

// =============================================================================
// Factory Functions
// =============================================================================

/**
 * Create default DHT configuration.
 */
export function createDefaultDHTConfig(bootstrapNodes: BootstrapNode[] = []): DHTConfig {
  return {
    bootstrapNodes,
    bucketSize: 20,
    alpha: 3,
    refreshInterval: 3600000, // 1 hour
    announceTTL: 86400000, // 24 hours
    maxProviders: 20,
  };
}

/**
 * Create default WebRTC configuration.
 */
export function createDefaultWebRTCConfig(): WebRTCConfig {
  return {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
    ],
    maxMessageSize: 65536, // 64KB
    connectionTimeout: 30000, // 30 seconds
    ordered: false, // Unordered for performance
    maxRetransmits: 0, // Unreliable for performance
  };
}

/**
 * Create default discovery configuration.
 */
export function createDefaultDiscoveryConfig(bootstrapNodes: BootstrapNode[] = []): DiscoveryConfig {
  return {
    bootstrapNodes,
    maxPeers: 50,
    minReputation: 0,
    announceInterval: 300000, // 5 minutes
    peerTimeout: 600000, // 10 minutes
  };
}
