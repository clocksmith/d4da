/**
 * NetworkManager - Orchestrates all P2P components
 *
 * This is the main entry point for P2P functionality, wiring together:
 * - SignalingClient for WebRTC connection establishment
 * - KademliaDHT for local content indexing
 * - PeerDiscovery for peer management
 * - DataTransfer for data exchange
 * - WalletManager for receipt signing
 *
 * All the previously stubbed TODOs are now implemented here.
 */

import type { Hash, PeerId, Address, FeedId, TransferReceipt, Signature } from '../catalog/types';
import { timestamp } from '../catalog/types';
import type { Result } from '../lib/result';
import { ok, err } from '../lib/result';
import { KademliaDHT, createDHT } from './dht';
import { PeerDiscovery, createPeerDiscovery } from './discovery';
import { DataTransfer, createDataTransfer, type TransferRequestOptions, type TransferResult } from './transfer';
import { SignalingClient, createSignalingClient, type SignalingEventHandlers } from './signaling';
import { WebRTCConnection, createConnection } from './webrtc';
import { WalletManager } from '../identity/wallet';
import type { BootstrapNode, PeerInfo } from './types';
import { contentStore } from '../lib/content-store';

// =============================================================================
// Types
// =============================================================================

/**
 * Network manager configuration.
 */
export interface NetworkConfig {
  /** Signaling server URL (WebSocket). */
  signalingUrl: string;
  /** Bootstrap nodes for DHT. */
  bootstrapNodes?: BootstrapNode[];
  /** Auto-reconnect on disconnect. */
  autoReconnect?: boolean;
  /** Announce interval in ms (default: 5 minutes). */
  announceInterval?: number;
}

/**
 * Network manager state.
 */
export type NetworkState = 'disconnected' | 'connecting' | 'connected' | 'error';

/**
 * Network event handlers.
 */
export interface NetworkEventHandlers {
  onStateChange?: (state: NetworkState) => void;
  onPeerConnected?: (peerId: PeerId) => void;
  onPeerDisconnected?: (peerId: PeerId) => void;
  onDataReceived?: (hash: Hash, data: Uint8Array, from: PeerId) => void;
  onError?: (error: Error) => void;
}

// =============================================================================
// NetworkManager Class
// =============================================================================

/**
 * Main orchestrator for P2P network functionality.
 *
 * @example
 * ```ts
 * const network = new NetworkManager({
 *   signalingUrl: 'ws://localhost:8080',
 *   bootstrapNodes: [],
 * });
 *
 * await network.start(walletAddress);
 *
 * // Announce content
 * await network.announceContent(contentHash);
 *
 * // Fetch content from network
 * const result = await network.fetchContent(contentHash, feedId);
 * ```
 */
export class NetworkManager {
  private config: NetworkConfig;
  private handlers: NetworkEventHandlers;
  private state: NetworkState = 'disconnected';

  // Core components
  private signaling: SignalingClient | null = null;
  private dht: KademliaDHT | null = null;
  private discovery: PeerDiscovery | null = null;
  private transfer: DataTransfer | null = null;
  private wallet: WalletManager | null = null;

  // Our identity
  private peerId: PeerId | null = null;
  private address: Address | null = null;

  // Pending incoming connections
  private pendingIncoming: Map<PeerId, WebRTCConnection> = new Map();

  // Content we're serving
  private servedContent: Map<Hash, Uint8Array> = new Map();

  // Timers
  private announceTimer?: number;

  constructor(config: NetworkConfig, handlers: NetworkEventHandlers = {}) {
    this.config = {
      autoReconnect: true,
      announceInterval: 300000, // 5 minutes
      bootstrapNodes: [],
      ...config,
    };
    this.handlers = handlers;
  }

  /**
   * Start the network manager and connect to the signaling server.
   *
   * @param address - Our wallet address for identification
   * @param wallet - Optional WalletManager for signing receipts
   */
  async start(address: Address, wallet?: WalletManager): Promise<Result<void, Error>> {
    if (this.state === 'connected') {
      return ok(undefined);
    }

    try {
      this.setState('connecting');
      this.address = address;
      this.wallet = wallet || null;

      // Generate peer ID from address
      this.peerId = `peer-${address.slice(2, 10)}-${Date.now().toString(36)}` as PeerId;

      // Initialize DHT
      this.dht = createDHT(this.peerId, {
        bootstrapNodes: this.config.bootstrapNodes,
      });
      await this.dht.bootstrap();

      // Initialize discovery
      this.discovery = createPeerDiscovery(this.dht, {
        bootstrapNodes: this.config.bootstrapNodes,
      });
      await this.discovery.start();

      // Initialize signaling
      this.signaling = createSignalingClient(this.config.signalingUrl, {
        onOffer: (from, sdp) => this.handleIncomingOffer(from, sdp),
        onAnswer: (from, sdp) => this.handleIncomingAnswer(from, sdp),
        onIceCandidate: (from, candidate) => this.handleIncomingIce(from, candidate),
        onProviders: (hash, providers) => this.handleProviders(hash, providers),
        onPeerDisconnected: (peerId) => this.handlePeerDisconnected(peerId),
        onConnectionChange: (connected) => {
          if (!connected && this.config.autoReconnect) {
            // Signaling reconnects automatically
          }
        },
        onError: (error) => this.handlers.onError?.(error),
      });

      const connectResult = await this.signaling.connect();
      if (!connectResult.ok) {
        this.setState('error');
        return err(connectResult.error);
      }

      // Register with signaling server
      const hashes = await contentStore.listHashes();
      const registerResult = await this.signaling.register(this.peerId, hashes);
      if (!registerResult.ok) {
        this.setState('error');
        return err(registerResult.error);
      }

      // Initialize transfer with signaling and wallet
      this.transfer = createDataTransfer(this.discovery);
      this.transfer.attachSignaling(this.signaling);
      if (this.wallet) {
        this.transfer.attachWallet(this.wallet);
      }

      // Announce ourselves
      await this.discovery.announceSelf(this.peerId, address, this.config.signalingUrl);

      // Start periodic announcements
      this.startAnnounceTimer();

      this.setState('connected');
      return ok(undefined);
    } catch (error) {
      this.setState('error');
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Stop the network manager and cleanup.
   */
  stop(): void {
    this.stopAnnounceTimer();

    if (this.signaling) {
      this.signaling.close();
      this.signaling = null;
    }

    if (this.dht) {
      this.dht.shutdown();
      this.dht = null;
    }

    if (this.discovery) {
      this.discovery.stop();
      this.discovery = null;
    }

    if (this.transfer) {
      this.transfer.cleanup();
      this.transfer = null;
    }

    for (const conn of this.pendingIncoming.values()) {
      conn.close();
    }
    this.pendingIncoming.clear();

    this.servedContent.clear();
    this.setState('disconnected');
  }

  /**
   * Announce content availability to the network.
   * This propagates the announcement through the signaling server.
   */
  async announceContent(contentHash: Hash): Promise<Result<void, Error>> {
    if (!this.isReady()) {
      return err(new Error('Network not connected'));
    }

    try {
      // Announce to local DHT
      await this.dht!.announce(contentHash, this.peerId!, this.config.signalingUrl);

      // Propagate via signaling server (this is the key fix!)
      this.signaling!.announce(contentHash);

      return ok(undefined);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /**
   * Serve content to peers requesting it.
   * Call this after storing content locally.
   */
  serveContent(contentHash: Hash, data: Uint8Array): void {
    this.servedContent.set(contentHash, data);

    // Announce availability
    if (this.isReady()) {
      this.announceContent(contentHash);
    }
  }

  /**
   * Fetch content from the P2P network.
   * First checks local cache, then queries peers.
   */
  async fetchContent(
    contentHash: Hash,
    feedId: FeedId
  ): Promise<Result<TransferResult, Error>> {
    if (!this.isReady()) {
      return err(new Error('Network not connected'));
    }

    // Check local cache first
    const localData = await contentStore.get(contentHash);
    if (localData) {
      return ok({
        data: localData,
        receipt: this.createLocalReceipt(contentHash, feedId, localData.byteLength),
        fromPeer: this.peerId!,
        durationMs: 0,
      });
    }

    // Find providers via signaling server
    const providersResult = await this.signaling!.findProviders(contentHash);
    if (!providersResult.ok) {
      return err(providersResult.error);
    }

    const providers = providersResult.value;
    if (providers.length === 0) {
      return err(new Error('No providers found for content'));
    }

    // Add providers to discovery for tracking
    for (const peerId of providers) {
      if (!this.discovery!.getPeer(peerId)) {
        this.discovery!.addPeer({
          id: peerId,
          address: '' as Address,
          multiaddr: this.config.signalingUrl,
          lastSeen: timestamp(Date.now()),
          state: 'disconnected',
          transferCount: 0,
          reputation: 50,
        });
      }
    }

    // Request data
    const result = await this.transfer!.requestData(contentHash, {
      feedId,
      fromAddress: this.address!,
    });

    if (result.ok) {
      // Sign the receipt
      const signedReceipt = await this.signReceipt(result.value.receipt);
      return ok({
        ...result.value,
        receipt: signedReceipt,
      });
    }

    return result;
  }

  /**
   * Get current network state.
   */
  getState(): NetworkState {
    return this.state;
  }

  /**
   * Check if network is ready for operations.
   */
  isReady(): boolean {
    return (
      this.state === 'connected' &&
      this.signaling !== null &&
      this.signaling.isReady() &&
      this.peerId !== null
    );
  }

  /**
   * Get our peer ID.
   */
  getPeerId(): PeerId | null {
    return this.peerId;
  }

  /**
   * Get network statistics.
   */
  getStats() {
    return {
      state: this.state,
      peerId: this.peerId,
      dht: this.dht?.getStats(),
      discovery: this.discovery?.getStats(),
      transfer: this.transfer?.getStats(),
      servedContent: this.servedContent.size,
    };
  }

  // ===========================================================================
  // Private Methods - Signaling Handlers
  // ===========================================================================

  /**
   * Handle incoming WebRTC offer from a peer.
   */
  private async handleIncomingOffer(from: PeerId, sdp: string): Promise<void> {
    if (!this.signaling?.isReady()) return;

    // Create connection for responder
    const connection = createConnection(from, {
      onStateChange: (state) => {
        if (state === 'connected') {
          this.handlers.onPeerConnected?.(from);
        } else if (state === 'closed' || state === 'failed') {
          this.pendingIncoming.delete(from);
        }
      },
      onData: (data) => this.handleIncomingData(from, data),
      onSignal: (msg) => {
        if (msg.type === 'answer') {
          this.signaling?.sendAnswer(from, msg.sdp);
        } else if (msg.type === 'ice-candidate') {
          this.signaling?.sendIceCandidate(from, msg.candidate);
        }
      },
      onError: (error) => console.error(`[Network] Connection error from ${from}:`, error),
    });

    this.pendingIncoming.set(from, connection);

    // Handle the offer
    await connection.handleOffer(sdp);
  }

  /**
   * Handle incoming answer for our offer.
   */
  private handleIncomingAnswer(from: PeerId, sdp: string): void {
    // DataTransfer handles this via attachSignaling
  }

  /**
   * Handle incoming ICE candidate.
   */
  private handleIncomingIce(from: PeerId, candidate: RTCIceCandidateInit): void {
    const conn = this.pendingIncoming.get(from);
    if (conn) {
      conn.handleIceCandidate(candidate);
    }
    // DataTransfer also handles this via attachSignaling
  }

  /**
   * Handle providers response from signaling.
   */
  private handleProviders(hash: Hash, providers: PeerId[]): void {
    // Update DHT with these providers
    if (this.dht) {
      for (const peerId of providers) {
        this.dht.announce(hash, peerId, this.config.signalingUrl);
      }
    }
  }

  /**
   * Handle peer disconnect notification.
   */
  private handlePeerDisconnected(peerId: PeerId): void {
    this.pendingIncoming.delete(peerId);
    this.handlers.onPeerDisconnected?.(peerId);
  }

  /**
   * Handle incoming data from a peer.
   * This is the data serving side.
   */
  private async handleIncomingData(from: PeerId, data: Uint8Array): Promise<void> {
    try {
      // Parse request
      const requestText = new TextDecoder().decode(data);
      const request = JSON.parse(requestText);

      if (request.contentHash) {
        // This is a data request
        const contentData = this.servedContent.get(request.contentHash as Hash);

        if (contentData) {
          // Send the data back
          const conn = this.pendingIncoming.get(from);
          if (conn && conn.getState() === 'connected') {
            await conn.send(contentData);
          }
        }
      }
    } catch (error) {
      // Not a JSON request, might be raw data
      this.handlers.onDataReceived?.('' as Hash, data, from);
    }
  }

  // ===========================================================================
  // Private Methods - Receipt Signing
  // ===========================================================================

  /**
   * Sign a transfer receipt with our wallet.
   */
  private async signReceipt(receipt: TransferReceipt): Promise<TransferReceipt> {
    if (!this.wallet || !this.wallet.isConnected()) {
      return receipt; // Return unsigned if no wallet
    }

    // Create message to sign
    const message = [
      `D4DA Transfer Receipt`,
      `ID: ${receipt.id}`,
      `Feed: ${receipt.feedId}`,
      `Hash: ${receipt.dataHash}`,
      `From: ${receipt.from}`,
      `To: ${receipt.to}`,
      `Size: ${receipt.sizeBytes}`,
      `Time: ${receipt.timestamp}`,
    ].join('\n');

    const signResult = await this.wallet.signMessage(message);

    if (signResult.ok) {
      return {
        ...receipt,
        signature: signResult.value,
      };
    }

    return receipt;
  }

  /**
   * Create a receipt for local data (no transfer occurred).
   * Local receipts don't need signatures since no actual transfer happened.
   */
  private createLocalReceipt(
    contentHash: Hash,
    feedId: FeedId,
    sizeBytes: number
  ): TransferReceipt {
    return {
      id: crypto.randomUUID(),
      dataHash: contentHash,
      feedId,
      from: this.address!,
      to: this.address!,
      sizeBytes,
      timestamp: timestamp(Date.now()),
      signature: '' as Signature, // Local receipts are unsigned (no transfer)
      settled: false,
    };
  }

  // ===========================================================================
  // Private Methods - Timers
  // ===========================================================================

  /**
   * Start periodic content announcements.
   */
  private startAnnounceTimer(): void {
    if (this.announceTimer) return;

    this.announceTimer = setInterval(async () => {
      if (!this.isReady()) return;

      // Re-announce all served content
      for (const hash of this.servedContent.keys()) {
        await this.announceContent(hash);
      }

      // Re-announce content from store
      const hashes = await contentStore.listHashes();
      for (const hash of hashes) {
        await this.announceContent(hash);
      }
    }, this.config.announceInterval) as unknown as number;
  }

  /**
   * Stop announce timer.
   */
  private stopAnnounceTimer(): void {
    if (this.announceTimer) {
      clearInterval(this.announceTimer);
      this.announceTimer = undefined;
    }
  }

  /**
   * Update state and notify handler.
   */
  private setState(state: NetworkState): void {
    if (this.state === state) return;
    this.state = state;
    this.handlers.onStateChange?.(state);
  }
}

// =============================================================================
// Factory Function
// =============================================================================

/**
 * Create a new network manager.
 */
export function createNetworkManager(
  config: NetworkConfig,
  handlers?: NetworkEventHandlers
): NetworkManager {
  return new NetworkManager(config, handlers);
}

// =============================================================================
// Module-level Singleton
// =============================================================================

let globalNetworkManager: NetworkManager | null = null;

/**
 * Get the global network manager instance.
 */
export function getNetworkManager(): NetworkManager | null {
  return globalNetworkManager;
}

/**
 * Initialize the global network manager.
 */
export async function initNetworkManager(
  config: NetworkConfig,
  address: Address,
  wallet?: WalletManager,
  handlers?: NetworkEventHandlers
): Promise<Result<NetworkManager, Error>> {
  if (globalNetworkManager) {
    globalNetworkManager.stop();
  }

  globalNetworkManager = new NetworkManager(config, handlers);
  const result = await globalNetworkManager.start(address, wallet);

  if (!result.ok) {
    globalNetworkManager = null;
    return err(result.error);
  }

  return ok(globalNetworkManager);
}
