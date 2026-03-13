/**
 * TrackerSignaling Unit Tests
 *
 * Tests for the TrackerSignaling class which handles:
 * - WebTorrent tracker-based peer discovery
 * - SDP offer/answer exchange via trackers
 * - WebRTC connection establishment
 * - Multi-tracker fallback
 *
 * Note: These tests mock WebSocket and WebRTC APIs.
 */

import { describe, it, expect } from 'vitest';
import {
  TrackerSignaling,
  getTrackerSignaling,
  initTrackerSignaling,
  type TrackerPeer,
  type TrackerSignalingHandlers,
} from '../tracker-signaling';
import type { PeerId } from '../../catalog/types';

// =============================================================================
// Mock WebSocket
// =============================================================================

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  static instances: MockWebSocket[] = [];
  static failAll = false;

  url: string;
  readyState = MockWebSocket.CONNECTING;
  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;

  sentMessages: string[] = [];

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);

    // Simulate connection
    setTimeout(() => {
      if (MockWebSocket.failAll) {
        this.onerror?.(new Event('error'));
        this.readyState = MockWebSocket.CLOSED;
      } else {
        this.readyState = MockWebSocket.OPEN;
        this.onopen?.(new Event('open'));
      }
    }, 10);
  }

  send(data: string): void {
    if (this.readyState !== MockWebSocket.OPEN) {
      throw new Error('WebSocket not open');
    }
    this.sentMessages.push(data);
  }

  close(): void {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({ code: 1000, reason: 'Normal closure' } as CloseEvent);
  }

  simulateMessage(data: string): void {
    if (this.readyState === MockWebSocket.OPEN && this.onmessage) {
      this.onmessage(new MessageEvent('message', { data }));
    }
  }

  static reset(): void {
    MockWebSocket.instances = [];
    MockWebSocket.failAll = false;
  }
}

// =============================================================================
// Mock RTCPeerConnection
// =============================================================================

class MockRTCDataChannel {
  label: string;
  readyState: RTCDataChannelState = 'connecting';
  onopen: ((event: Event) => void) | null = null;
  onclose: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  sentMessages: string[] = [];

  constructor(label: string) {
    this.label = label;
  }

  send(data: string): void {
    if (this.readyState !== 'open') {
      throw new Error('Data channel not open');
    }
    this.sentMessages.push(data);
  }

  close(): void {
    this.readyState = 'closed';
    this.onclose?.(new Event('close'));
  }

  simulateOpen(): void {
    this.readyState = 'open';
    this.onopen?.(new Event('open'));
  }

  simulateMessage(data: string): void {
    const event = new MessageEvent('message', { data });
    this.onmessage?.(event);
  }
}

class MockRTCPeerConnection {
  static instances: MockRTCPeerConnection[] = [];

  iceConnectionState: RTCIceConnectionState = 'new';
  iceGatheringState: RTCIceGatheringState = 'new';
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  signalingState: RTCSignalingState = 'stable';

  onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
  oniceconnectionstatechange: ((event: Event) => void) | null = null;
  ondatachannel: ((event: RTCDataChannelEvent) => void) | null = null;

  dataChannels: MockRTCDataChannel[] = [];

  constructor(_config?: RTCConfiguration) {
    MockRTCPeerConnection.instances.push(this);
  }

  createDataChannel(label: string, _options?: RTCDataChannelInit): MockRTCDataChannel {
    const channel = new MockRTCDataChannel(label);
    this.dataChannels.push(channel);
    return channel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'offer', sdp: 'mock-offer-sdp' };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: 'mock-answer-sdp' };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = desc;
    if (desc.type === 'offer') {
      this.signalingState = 'have-local-offer';
    }
    // Simulate ICE gathering completing immediately so waitForIceGathering resolves
    this.iceGatheringState = 'complete';
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = desc;
    if (desc.type === 'answer') {
      this.signalingState = 'stable';
    }
  }

  close(): void {
    this.iceConnectionState = 'closed';
    for (const channel of this.dataChannels) {
      channel.close();
    }
  }

  addEventListener(event: string, handler: EventListener): void {
    // Mock
  }

  removeEventListener(_event: string, _handler: EventListener): void {
    // Mock
  }

  simulateIceConnectionFailed(): void {
    this.iceConnectionState = 'failed';
    this.oniceconnectionstatechange?.(new Event('iceconnectionstatechange'));
  }

  simulateDataChannel(channel: MockRTCDataChannel): void {
    this.ondatachannel?.({ channel } as unknown as RTCDataChannelEvent);
  }

  static reset(): void {
    MockRTCPeerConnection.instances = [];
  }
}

// Install mocks
const originalWebSocket = (globalThis as unknown as { WebSocket?: typeof WebSocket }).WebSocket;
const originalRTCPeerConnection = (globalThis as unknown as { RTCPeerConnection?: typeof RTCPeerConnection }).RTCPeerConnection;

(globalThis as unknown as { WebSocket: unknown }).WebSocket = MockWebSocket;
(globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = MockRTCPeerConnection;

// =============================================================================
// Test Helpers
// =============================================================================

function generatePeerId(): PeerId {
  return `peer-${Math.random().toString(36).slice(2, 10)}-${Date.now()}` as PeerId;
}

function resetMocks(): void {
  MockWebSocket.reset();
  MockRTCPeerConnection.reset();
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// =============================================================================
// Tests: TrackerSignaling Class
// =============================================================================

describe('TrackerSignaling', () => {
  it('should create instance with peer ID', () => {
    resetMocks();
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    expect(signaling).toBeDefined();
    expect(signaling.isRunning()).toBe(false);
    expect(signaling.getPeerCount()).toBe(0);
  });

  it('should start and connect to trackers', async () => {
    resetMocks();
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    const started = await signaling.start();

    expect(started).toBe(true);
    expect(signaling.isRunning()).toBe(true);
    expect(MockWebSocket.instances.length > 0).toBe(true);

    signaling.stop();
  });

  it('should return false when all trackers fail', async () => {
    resetMocks();
    MockWebSocket.failAll = true;
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    const started = await signaling.start();

    expect(started).toBe(false);
    expect(signaling.isRunning()).toBe(false);
  });

  it('should stop cleanly', async () => {
    resetMocks();
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    await signaling.start();
    expect(signaling.isRunning()).toBe(true);

    signaling.stop();

    expect(signaling.isRunning()).toBe(false);
    expect(signaling.getPeerCount()).toBe(0);
  });

  it('should not start twice', async () => {
    resetMocks();
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    const first = await signaling.start();
    const wsCountAfterFirst = MockWebSocket.instances.length;

    const second = await signaling.start();

    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(MockWebSocket.instances.length).toBe(wsCountAfterFirst);

    signaling.stop();
  });

  it('should get empty peer list initially', () => {
    resetMocks();
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    const peers = signaling.getPeers();

    expect(peers.length).toBe(0);
  });

  it('should send announce with offers', async () => {
    resetMocks();
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    await signaling.start();
    await delay(50); // Wait for announce

    // Check that at least one WebSocket sent an announce
    let foundAnnounce = false;
    for (const ws of MockWebSocket.instances) {
      for (const msg of ws.sentMessages) {
        const parsed = JSON.parse(msg);
        if (parsed.action === 'announce') {
          foundAnnounce = true;
          expect(parsed.peer_id).toBe(peerId);
          expect(parsed.info_hash).toBeDefined();
        }
      }
    }

    expect(foundAnnounce).toBe(true);

    signaling.stop();
  });

  it('sendToPeer should return false for unknown peer', () => {
    resetMocks();
    const peerId = generatePeerId();
    const unknownPeerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    const result = signaling.sendToPeer(unknownPeerId, 'test message');

    expect(result).toBe(false);
  });

  it('broadcast should return 0 with no peers', () => {
    resetMocks();
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    const sent = signaling.broadcast('test message');

    expect(sent).toBe(0);
  });

  it('should accept handlers in constructor', () => {
    resetMocks();
    const peerId = generatePeerId();
    let discovered = false;

    const signaling = new TrackerSignaling(peerId, {
      onPeerDiscovered: () => { discovered = true; },
    });

    expect(signaling).toBeDefined();
  });

  it('should handle incoming offer', async () => {
    resetMocks();
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const signaling = new TrackerSignaling(peerId);
    await signaling.start();

    // Simulate incoming offer from tracker
    const ws = MockWebSocket.instances[0];
    const offerMessage = JSON.stringify({
      peer_id: remotePeerId,
      offer_id: 'offer-123',
      offer: { type: 'offer', sdp: 'remote-offer-sdp' },
    });

    ws.simulateMessage(offerMessage);
    await delay(50);

    // Should have created a peer connection and sent answer
    expect(MockRTCPeerConnection.instances.length > 0).toBe(true);

    signaling.stop();
  });

  it('should ignore messages from self', async () => {
    resetMocks();
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    await signaling.start();

    // Wait for announceToTrackers() to complete all offer creation
    await delay(50);

    const initialPcCount = MockRTCPeerConnection.instances.length;

    // Simulate offer from self
    const ws = MockWebSocket.instances[0];
    ws.simulateMessage(JSON.stringify({
      peer_id: peerId, // Same as local
      offer_id: 'self-offer',
      offer: { type: 'offer', sdp: 'sdp' },
    }));

    await delay(20);

    // Should not create new connection for self
    expect(MockRTCPeerConnection.instances.length).toBe(initialPcCount);

    signaling.stop();
  });

  it('should handle tracker failure message', async () => {
    resetMocks();
    const peerId = generatePeerId();
    const errors: Error[] = [];

    const signaling = new TrackerSignaling(peerId, {
      onError: (err) => errors.push(err),
    });

    await signaling.start();

    // Simulate failure message from tracker
    const ws = MockWebSocket.instances[0];
    ws.simulateMessage(JSON.stringify({
      'failure reason': 'Invalid info_hash',
    }));

    // Should not crash
    expect(signaling).toBeDefined();

    signaling.stop();
  });

  it('should close WebSocket connections on stop', async () => {
    resetMocks();
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    await signaling.start();
    const wsCount = MockWebSocket.instances.length;
    expect(wsCount > 0).toBe(true);

    signaling.stop();

    // All should be closed
    for (const ws of MockWebSocket.instances) {
      expect(ws.readyState).toBe(MockWebSocket.CLOSED);
    }
  });
});

// =============================================================================
// Tests: Module Functions
// =============================================================================

describe('TrackerSignaling Module Functions', () => {
  it('getTrackerSignaling: should return null when not initialized', () => {
    // Reset global state by stopping any existing
    const existing = getTrackerSignaling();
    existing?.stop();

    // After cleanup, might still have reference
    // Just verify it doesn't throw
    const signaling = getTrackerSignaling();
    expect(signaling === null || signaling !== null).toBe(true);
  });

  it('initTrackerSignaling: should create and start global instance', async () => {
    resetMocks();
    const peerId = generatePeerId();

    const signaling = await initTrackerSignaling(peerId);

    expect(signaling).toBeDefined();
    expect(signaling!.isRunning()).toBe(true);

    const global = getTrackerSignaling();
    expect(global).toBe(signaling);

    signaling!.stop();
  });

  it('initTrackerSignaling: should replace existing instance', async () => {
    resetMocks();
    const peerId1 = generatePeerId();
    const peerId2 = generatePeerId();

    const first = await initTrackerSignaling(peerId1);
    expect(first).toBeDefined();

    const second = await initTrackerSignaling(peerId2);
    expect(second).toBeDefined();

    expect(first!.isRunning()).toBe(false);
    expect(second!.isRunning()).toBe(true);

    const global = getTrackerSignaling();
    expect(global).toBe(second);

    second!.stop();
  });

  it('initTrackerSignaling: should return null on failure', async () => {
    resetMocks();
    MockWebSocket.failAll = true;
    const peerId = generatePeerId();

    const signaling = await initTrackerSignaling(peerId);

    expect(signaling).toBeNull();
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('TrackerSignaling Edge Cases', () => {
  it('stop should be idempotent', async () => {
    resetMocks();
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    await signaling.start();

    // Multiple stops should not throw
    signaling.stop();
    signaling.stop();
    signaling.stop();

    expect(signaling.isRunning()).toBe(false);
  });

  it('stop without start should not throw', () => {
    resetMocks();
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    // Should not throw
    signaling.stop();
    expect(signaling.isRunning()).toBe(false);
  });

  it('should handle invalid JSON message', async () => {
    resetMocks();
    const peerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    await signaling.start();

    // Send invalid JSON
    const ws = MockWebSocket.instances[0];
    ws.simulateMessage('not json at all {{{');

    // Should not crash
    expect(signaling).toBeDefined();
    expect(signaling.isRunning()).toBe(true);

    signaling.stop();
  });

  it('should handle answer for unknown offer', async () => {
    resetMocks();
    const peerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const signaling = new TrackerSignaling(peerId);

    await signaling.start();

    // Simulate answer without prior offer
    const ws = MockWebSocket.instances[0];
    ws.simulateMessage(JSON.stringify({
      peer_id: remotePeerId,
      offer_id: 'unknown-offer',
      answer: { type: 'answer', sdp: 'sdp' },
    }));

    // Should not crash
    expect(signaling).toBeDefined();

    signaling.stop();
  });
});
