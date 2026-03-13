/**
 * Data Transfer with Proof-of-Transfer Receipts
 *
 * Manages peer-to-peer data transfer with cryptographic verification:
 * - Request data by hash from peers
 * - Verify hash matches received data
 * - Generate TransferReceipt on successful transfer
 * - Retry with different peers on failure
 * - Track transfer statistics
 *
 * Integrates with WebRTC for transport and PeerDiscovery for peer selection.
 */

import type { Hash, FeedId, Address, TransferReceipt, PeerId, Signature } from '../catalog/types';
import { timestamp } from '../catalog/types';
import type { PeerDiscovery } from './discovery';
import type { WebRTCConnection } from './webrtc';
import { createConnection } from './webrtc';
import type { SignalingClient } from './signaling';
import type { DataRequest, DataResponse } from './types';
import type { Result } from '../lib/result';
import { ok, err, apiError, ApiErrorCode } from '../lib/result';
import type { WalletManager } from '../identity/wallet';
import { logTransfer } from './transfer-logger';

// =============================================================================
// Receipt Signing
// =============================================================================

/**
 * Create the canonical message to sign for a transfer receipt.
 * This format is used for both signing and verification.
 */
export function createReceiptMessage(receipt: Omit<TransferReceipt, 'signature'>): string {
  return [
    'D4DA Transfer Receipt v1',
    `id:${receipt.id}`,
    `feed:${receipt.feedId}`,
    `hash:${receipt.dataHash}`,
    `from:${receipt.from}`,
    `to:${receipt.to}`,
    `size:${receipt.sizeBytes}`,
    `time:${receipt.timestamp}`,
  ].join('\n');
}

/**
 * Sign a transfer receipt using a wallet.
 * Returns the receipt with signature attached.
 */
export async function signTransferReceipt(
  receipt: Omit<TransferReceipt, 'signature'>,
  wallet: WalletManager
): Promise<Result<TransferReceipt, Error>> {
  if (!wallet.isConnected()) {
    // Return unsigned receipt if no wallet
    return ok({
      ...receipt,
      signature: '' as Signature,
    });
  }

  const message = createReceiptMessage(receipt);
  const signResult = await wallet.signMessage(message);

  if (!signResult.ok) {
    // Return unsigned receipt on sign failure (non-fatal)
    console.warn('[Transfer] Receipt signing failed:', signResult.error);
    return ok({
      ...receipt,
      signature: '' as Signature,
    });
  }

  return ok({
    ...receipt,
    signature: signResult.value,
  });
}

// =============================================================================
// Types
// =============================================================================

/**
 * Transfer configuration options.
 */
export interface TransferConfig {
  /** Maximum number of retry attempts per peer (default: 3). */
  maxRetriesPerPeer: number;
  /** Maximum number of different peers to try (default: 5). */
  maxPeerAttempts: number;
  /** Request timeout in milliseconds (default: 30000). */
  requestTimeout: number;
  /** Maximum data size to transfer in bytes (default: 10MB). */
  maxDataSize: number;
}

/**
 * Transfer request options.
 */
export interface TransferRequestOptions {
  /** Feed ID for receipt generation. */
  feedId: FeedId;
  /** Requester's address for receipt. */
  fromAddress: Address;
  /** Maximum time to wait for transfer (ms). */
  timeout?: number;
  /** Specific peer to request from (optional). */
  preferredPeer?: string;
}

/**
 * Transfer result with receipt.
 */
export interface TransferResult {
  /** The transferred data. */
  data: Uint8Array;
  /** Proof-of-transfer receipt. */
  receipt: TransferReceipt;
  /** Peer that provided the data. */
  fromPeer: string;
  /** Transfer duration in milliseconds. */
  durationMs: number;
}

// =============================================================================
// DataTransfer Class
// =============================================================================

/**
 * Manages data transfer between peers with receipt generation.
 *
 * @example
 * ```ts
 * const transfer = createDataTransfer(discovery, {
 *   maxRetriesPerPeer: 3,
 *   maxPeerAttempts: 5,
 * });
 *
 * const result = await transfer.requestData(contentHash, {
 *   feedId: 'feed-123',
 *   fromAddress: '0xabc...',
 * });
 *
 * if (result.ok) {
 *   console.log('Received data:', result.value.data);
 *   console.log('Receipt:', result.value.receipt);
 * }
 * ```
 */
export class DataTransfer {
  private discovery: PeerDiscovery;
  private config: TransferConfig;
  private signaling: SignalingClient | null = null;
  private wallet: WalletManager | null = null;
  private pendingRequests: Map<string, DataRequest> = new Map();
  private activeConnections: Map<string, WebRTCConnection> = new Map();
  private pendingOffers: Map<string, WebRTCConnection> = new Map(); // peerId -> connection waiting for answer
  private stats = {
    totalRequests: 0,
    successfulTransfers: 0,
    failedTransfers: 0,
    totalBytesReceived: 0,
  };

  constructor(discovery: PeerDiscovery, config?: Partial<TransferConfig>) {
    this.discovery = discovery;
    this.config = {
      maxRetriesPerPeer: 3,
      maxPeerAttempts: 5,
      requestTimeout: 30000,
      maxDataSize: 10 * 1024 * 1024, // 10MB
      ...config,
    };
  }

  /**
   * Attach a signaling client for WebRTC connections.
   * Must be called before requestData() for P2P transfers to work.
   */
  attachSignaling(signaling: SignalingClient): void {
    this.signaling = signaling;

    // Handle incoming signaling messages
    signaling['handlers'].onAnswer = (from: PeerId, sdp: string) => {
      const conn = this.pendingOffers.get(from);
      if (conn) {
        conn.handleAnswer(sdp);
      }
    };

    signaling['handlers'].onIceCandidate = (from: PeerId, candidate: RTCIceCandidateInit) => {
      const conn = this.activeConnections.get(from) || this.pendingOffers.get(from);
      if (conn) {
        conn.handleIceCandidate(candidate);
      }
    };
  }

  /**
   * Attach a wallet for signing transfer receipts.
   * If not attached, receipts will be unsigned.
   */
  attachWallet(wallet: WalletManager): void {
    this.wallet = wallet;
  }

  /**
   * Request data from the network by content hash.
   * Automatically finds peers, verifies data, and generates receipt.
   *
   * @param contentHash - SHA-256 hash of the data to retrieve
   * @param options - Transfer request options
   */
  async requestData(
    contentHash: Hash,
    options: TransferRequestOptions
  ): Promise<Result<TransferResult, Error>> {
    const startTime = Date.now();
    this.stats.totalRequests++;

    try {
      // Find peers that have this content
      const peersResult = await this.discovery.discoverPeers(contentHash);

      if (!peersResult.ok) {
        return err(peersResult.error);
      }

      const peers = peersResult.value;

      if (peers.length === 0) {
        this.stats.failedTransfers++;
        return err(new Error('No peers found with this content'));
      }

      // Sort peers by reputation
      const sortedPeers = [...peers].sort((a, b) => b.reputation - a.reputation);

      // Prefer a specific peer if requested
      const preferredPeer = options.preferredPeer;
      if (preferredPeer) {
        const preferredIndex = sortedPeers.findIndex((p) => p.id === preferredPeer);
        if (preferredIndex > 0) {
          const [preferred] = sortedPeers.splice(preferredIndex, 1);
          sortedPeers.unshift(preferred);
        }
      }

      // Try each peer until success or max attempts
      let lastError: Error | null = null;

      for (
        let i = 0;
        i < Math.min(sortedPeers.length, this.config.maxPeerAttempts);
        i++
      ) {
        const peer = sortedPeers[i];

        const isPreferred = preferredPeer === peer.id;

        // Skip if peer doesn't meet minimum requirements
        if (!isPreferred && peer.reputation < 20) {
          continue;
        }

        // Try to transfer from this peer
        const result = await this.transferFromPeer(
          peer.id,
          contentHash,
          options
        );

        if (result.ok) {
          // Success!
          this.stats.successfulTransfers++;
          this.stats.totalBytesReceived += result.value.data.byteLength;

          // Update peer reputation
          this.discovery.recordSuccessfulTransfer(peer.id);

          const durationMs = Date.now() - startTime;

          // Log transfer for dashboard/analytics
          await logTransfer({
            contentHash,
            fromPeer: peer.id,
            toPeer: options.fromAddress,
            sizeBytes: result.value.data.byteLength,
            durationMs,
            success: true,
            receiptId: result.value.receipt.id,
          });

          return ok({
            ...result.value,
            durationMs,
          });
        }

        // Failed - try next peer
        lastError = result.error;
        this.discovery.recordFailedTransfer(peer.id);

        // Log failed transfer attempt
        await logTransfer({
          contentHash,
          fromPeer: peer.id,
          toPeer: options.fromAddress,
          sizeBytes: 0,
          durationMs: Date.now() - startTime,
          success: false,
        });
      }

      // All peers failed
      this.stats.failedTransfers++;
      return err(
        lastError || new Error('All peer transfer attempts failed')
      );
    } catch (error) {
      this.stats.failedTransfers++;
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Get transfer statistics.
   */
  getStats() {
    return {
      ...this.stats,
      successRate:
        this.stats.totalRequests > 0
          ? this.stats.successfulTransfers / this.stats.totalRequests
          : 0,
    };
  }

  /**
   * Cleanup all active connections.
   */
  cleanup(): void {
    for (const conn of this.activeConnections.values()) {
      conn.close();
    }
    for (const conn of this.pendingOffers.values()) {
      conn.close();
    }

    this.activeConnections.clear();
    this.pendingOffers.clear();
    this.pendingRequests.clear();
  }

  // ===========================================================================
  // Private Methods
  // ===========================================================================

  /**
   * Transfer data from a specific peer.
   */
  private async transferFromPeer(
    peerId: string,
    contentHash: Hash,
    options: TransferRequestOptions
  ): Promise<Result<Omit<TransferResult, 'durationMs'>, Error>> {
    const requestId = crypto.randomUUID();
    const now = timestamp(Date.now());

    // Create request
    const request: DataRequest = {
      requestId,
      contentHash,
      fromPeer: peerId as PeerId,
      timestamp: now,
      timeout: options.timeout || this.config.requestTimeout,
    };

    this.pendingRequests.set(requestId, request);

    try {
      // Get or create connection to peer
      let connection = this.activeConnections.get(peerId);

      if (!connection || connection.getState() !== 'connected') {
        // Create new connection
        const connResult = await this.createConnection(peerId);

        if (!connResult.ok) {
          return err(connResult.error);
        }

        connection = connResult.value;
      }

      // Request data from peer
      const response = await this.requestFromConnection(
        connection,
        request,
        options.timeout
      );

      if (!response.ok) {
        return err(response.error);
      }

      const data = response.value;

      // Verify hash
      const verifyResult = await this.verifyDataHash(data, contentHash);

      if (!verifyResult.ok) {
        return err(new Error('Data hash verification failed'));
      }

      // Get peer info for receipt
      const peerInfo = this.discovery.getPeer(peerId as PeerId);

      if (!peerInfo) {
        return err(new Error('Peer info not found'));
      }

      // Generate unsigned receipt data
      const unsignedReceipt = {
        id: crypto.randomUUID(),
        dataHash: contentHash,
        feedId: options.feedId,
        from: peerInfo.address,
        to: options.fromAddress,
        sizeBytes: data.byteLength,
        timestamp: timestamp(Date.now()),
        settled: false,
      };

      // Sign receipt if wallet is attached
      let receipt: TransferReceipt;
      if (this.wallet) {
        const signResult = await signTransferReceipt(unsignedReceipt, this.wallet);
        if (!signResult.ok) {
          return err(signResult.error);
        }
        receipt = signResult.value;
      } else {
        receipt = {
          ...unsignedReceipt,
          signature: '' as Signature,
        };
      }

      return ok({
        data,
        receipt,
        fromPeer: peerId,
      });
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.pendingRequests.delete(requestId);
    }
  }

  /**
   * Create and establish connection to a peer via signaling server.
   */
  private async createConnection(
    peerId: string
  ): Promise<Result<WebRTCConnection, Error>> {
    // Check if signaling is available
    if (!this.signaling?.isReady()) {
      return err(new Error('Signaling server not connected'));
    }

    return new Promise((resolve) => {
      let resolved = false;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const targetPeerId = peerId as PeerId;

      const cleanup = () => {
        if (timeoutId !== undefined) {
          clearTimeout(timeoutId);
          timeoutId = undefined;
        }
      };

      const connection = createConnection(targetPeerId, {
        onStateChange: (state) => {
          if (resolved) return;

          if (state === 'connected') {
            resolved = true;
            cleanup();
            this.pendingOffers.delete(peerId);
            this.activeConnections.set(peerId, connection);
            resolve(ok(connection));
          } else if (state === 'failed' || state === 'closed') {
            resolved = true;
            cleanup();
            this.pendingOffers.delete(peerId);
            resolve(err(new Error(`Connection ${state}`)));
          }
        },
        onError: (error) => {
          if (!resolved) {
            resolved = true;
            cleanup();
            this.pendingOffers.delete(peerId);
            resolve(err(error));
          }
        },
        onSignal: (msg) => {
          // Send signaling message through the signaling server
          if (!this.signaling?.isReady()) {
            console.warn('[DataTransfer] Cannot send signal: signaling not ready');
            return;
          }

          switch (msg.type) {
            case 'offer':
              this.signaling.sendOffer(targetPeerId, msg.sdp);
              break;
            case 'answer':
              this.signaling.sendAnswer(targetPeerId, msg.sdp);
              break;
            case 'ice-candidate':
              this.signaling.sendIceCandidate(targetPeerId, msg.candidate);
              break;
          }
        },
      });

      // Track pending offer
      this.pendingOffers.set(peerId, connection);

      // Initiate connection
      connection.createOffer().then((result) => {
        if (!result.ok && !resolved) {
          resolved = true;
          cleanup();
          this.pendingOffers.delete(peerId);
          resolve(err(result.error));
        }
      });

      // Timeout
      timeoutId = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          this.pendingOffers.delete(peerId);
          connection.close();
          resolve(err(new Error('Connection timeout')));
        }
      }, this.config.requestTimeout);
    });
  }

  /**
   * Request data from an established connection.
   */
  private async requestFromConnection(
    connection: WebRTCConnection,
    request: DataRequest,
    timeout?: number
  ): Promise<Result<Uint8Array, Error>> {
    return new Promise((resolve) => {
      let resolved = false;
      let receivedData: Uint8Array | null = null;
      let checkInterval: ReturnType<typeof setInterval> | undefined;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;

      const finish = (result: Result<Uint8Array, Error>) => {
        if (resolved) return;
        resolved = true;
        if (checkInterval !== undefined) clearInterval(checkInterval);
        if (timeoutId !== undefined) clearTimeout(timeoutId);
        resolve(result);
      };

      // Setup data handler
      const originalOnData = connection['handlers'].onData;

      connection['handlers'].onData = (data: Uint8Array) => {
        if (!resolved) {
          receivedData = data;
        }

        // Call original handler
        originalOnData?.(data);
      };

      // Send request
      const requestData = new TextEncoder().encode(JSON.stringify(request));

      connection.send(requestData).then((result) => {
        if (!result.ok) {
          finish(err(result.error));
        }
      });

      // Wait for response or timeout
      checkInterval = setInterval(() => {
        if (receivedData) {
          finish(ok(receivedData));
        }
      }, 100);

      timeoutId = setTimeout(() => {
        finish(err(new Error('Request timeout')));
      }, timeout || this.config.requestTimeout);
    });
  }

  /**
   * Verify that data matches the expected hash.
   */
  private async verifyDataHash(
    data: Uint8Array,
    expectedHash: Hash
  ): Promise<Result<boolean, Error>> {
    try {
      // Compute SHA-256 hash of data
      const hashBuffer = await crypto.subtle.digest('SHA-256', data as BufferSource);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const computedHash = hashArray
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      const matches = computedHash.toLowerCase() === expectedHash.toLowerCase();

      return ok(matches);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a new data transfer instance.
 *
 * @param discovery - Peer discovery instance
 * @param config - Optional transfer configuration
 * @returns DataTransfer instance
 *
 * @example
 * ```ts
 * const transfer = createDataTransfer(discovery, {
 *   maxRetriesPerPeer: 3,
 *   maxPeerAttempts: 5,
 *   requestTimeout: 30000,
 * });
 * ```
 */
export function createDataTransfer(
  discovery: PeerDiscovery,
  config?: Partial<TransferConfig>
): DataTransfer {
  return new DataTransfer(discovery, config);
}
