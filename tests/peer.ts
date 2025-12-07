/**
 * Test Peer Node
 *
 * Simulates a D4DA peer for Docker-based integration testing.
 * Tests the signaling protocol and peer discovery.
 *
 * WebRTC data channels require a browser environment, so this
 * tests the signaling layer which is the critical coordination path.
 *
 * Environment variables:
 * - PEER_ID: Unique peer identifier
 * - PEER_ROLE: 'provider' or 'consumer'
 * - SIGNALING_URL: WebSocket URL of signaling server
 * - CONTENT_HASHES: Comma-separated content hashes to announce (provider)
 * - FETCH_CONTENT: Content hash to find providers for (consumer)
 */

import WebSocket from 'ws';

// Configuration from environment
const PEER_ID = process.env.PEER_ID || `peer-${Date.now()}`;
const PEER_ROLE = process.env.PEER_ROLE || 'provider';
const SIGNALING_URL = process.env.SIGNALING_URL || 'ws://localhost:8080';
const CONTENT_HASHES = (process.env.CONTENT_HASHES || '').split(',').filter(Boolean);
const FETCH_CONTENT = process.env.FETCH_CONTENT || '';

// Message types matching signaling server protocol
type SignalingMessage =
  | { type: 'register'; peerId: string; contentHashes?: string[] }
  | { type: 'announce'; peerId: string; contentHash: string }
  | { type: 'find-providers'; contentHash: string }
  | { type: 'providers'; contentHash: string; providers: string[] }
  | { type: 'registered'; peerId: string }
  | { type: 'error'; message: string };

class TestPeer {
  private ws: WebSocket | null = null;
  private registered = false;
  private foundProviders: string[] = [];

  constructor(
    private peerId: string,
    private role: 'provider' | 'consumer',
    private contentHashes: string[],
    private fetchContent: string
  ) {}

  async connect(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      console.log(`[${this.peerId}] Connecting to ${url}...`);

      this.ws = new WebSocket(url);

      this.ws.on('open', () => {
        console.log(`[${this.peerId}] Connected`);
        this.register();
      });

      this.ws.on('message', (data: Buffer) => {
        const message = JSON.parse(data.toString()) as SignalingMessage;
        this.handleMessage(message);

        if (message.type === 'registered') {
          resolve();
        }
      });

      this.ws.on('error', (err) => {
        console.error(`[${this.peerId}] WebSocket error:`, err.message);
        reject(err);
      });

      this.ws.on('close', () => {
        console.log(`[${this.peerId}] Disconnected`);
      });

      // Timeout after 10 seconds
      setTimeout(() => {
        if (!this.registered) {
          reject(new Error('Registration timeout'));
        }
      }, 10000);
    });
  }

  private register(): void {
    if (!this.ws) return;

    const message: SignalingMessage = {
      type: 'register',
      peerId: this.peerId,
      contentHashes: this.role === 'provider' ? this.contentHashes : [],
    };

    console.log(`[${this.peerId}] Registering as ${this.role}...`);
    this.ws.send(JSON.stringify(message));
  }

  private handleMessage(message: SignalingMessage): void {
    switch (message.type) {
      case 'registered':
        console.log(`[${this.peerId}] Registered successfully`);
        this.registered = true;
        this.onRegistered();
        break;

      case 'providers':
        console.log(
          `[${this.peerId}] Found ${message.providers.length} providers for ${message.contentHash}`
        );
        this.foundProviders = message.providers;
        this.onProvidersFound(message.contentHash, message.providers);
        break;

      case 'error':
        console.error(`[${this.peerId}] Error:`, message.message);
        break;
    }
  }

  private onRegistered(): void {
    if (this.role === 'provider') {
      // Announce additional content
      for (const hash of this.contentHashes) {
        this.announce(hash);
      }
      console.log(`[${this.peerId}] Provider ready, serving ${this.contentHashes.length} hashes`);
    } else if (this.role === 'consumer') {
      // Wait a bit for providers to register, then search
      setTimeout(() => {
        if (this.fetchContent) {
          this.findProviders(this.fetchContent);
        }
      }, 2000);
    }
  }

  private announce(contentHash: string): void {
    if (!this.ws) return;

    const message: SignalingMessage = {
      type: 'announce',
      peerId: this.peerId,
      contentHash,
    };

    console.log(`[${this.peerId}] Announcing content: ${contentHash}`);
    this.ws.send(JSON.stringify(message));
  }

  private findProviders(contentHash: string): void {
    if (!this.ws) return;

    const message: SignalingMessage = {
      type: 'find-providers',
      contentHash,
    };

    console.log(`[${this.peerId}] Finding providers for: ${contentHash}`);
    this.ws.send(JSON.stringify(message));
  }

  private onProvidersFound(contentHash: string, providers: string[]): void {
    if (providers.length === 0) {
      console.log(`[${this.peerId}] No providers found for ${contentHash}`);
      // Retry after delay
      setTimeout(() => this.findProviders(contentHash), 3000);
    } else {
      console.log(`[${this.peerId}] SUCCESS: Found providers:`, providers);
      // Test passed
      setTimeout(() => process.exit(0), 1000);
    }
  }

  getFoundProviders(): string[] {
    return this.foundProviders;
  }

  close(): void {
    this.ws?.close();
  }
}

// Main
async function main() {
  console.log('='.repeat(50));
  console.log(`D4DA Test Peer`);
  console.log(`  ID: ${PEER_ID}`);
  console.log(`  Role: ${PEER_ROLE}`);
  console.log(`  Signaling: ${SIGNALING_URL}`);
  if (PEER_ROLE === 'provider') {
    console.log(`  Content: ${CONTENT_HASHES.join(', ')}`);
  } else {
    console.log(`  Fetching: ${FETCH_CONTENT}`);
  }
  console.log('='.repeat(50));

  const peer = new TestPeer(
    PEER_ID,
    PEER_ROLE as 'provider' | 'consumer',
    CONTENT_HASHES,
    FETCH_CONTENT
  );

  try {
    await peer.connect(SIGNALING_URL);
    console.log(`[${PEER_ID}] Peer running...`);

    // Keep alive for providers
    if (PEER_ROLE === 'provider') {
      // Run indefinitely until stopped
      await new Promise(() => {});
    }
  } catch (err) {
    console.error(`[${PEER_ID}] Failed:`, err);
    process.exit(1);
  }
}

main().catch(console.error);
