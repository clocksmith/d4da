/**
 * WebRTCConnector Unit Tests
 *
 * Tests for the WebRTCConnector class which handles:
 * - WebRTC peer connection management
 * - SDP offer/answer creation and handling
 * - ICE candidate management
 * - Data channel setup and messaging
 *
 * Note: These tests mock RTCPeerConnection since no browser API is available.
 */

import { describe, it, expect } from 'vitest';
import {
  WebRTCConnector,
  createWebRTCConnector,
  type WebRTCConnectionHandlers,
  type PeerConnection,
} from '../webrtc-connector';
import type { PeerId } from '../../catalog/types';
import { isOk, isErr } from '../../lib/result';

// =============================================================================
// Mock RTCDataChannel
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

  simulateError(): void {
    this.onerror?.(new Event('error'));
  }
}

// =============================================================================
// Mock RTCPeerConnection
// =============================================================================

class MockRTCPeerConnection {
  static instances: MockRTCPeerConnection[] = [];

  connectionState: RTCPeerConnectionState = 'new';
  iceConnectionState: RTCIceConnectionState = 'new';
  iceGatheringState: RTCIceGatheringState = 'new';
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  signalingState: RTCSignalingState = 'stable';

  onconnectionstatechange: ((event: Event) => void) | null = null;
  oniceconnectionstatechange: ((event: Event) => void) | null = null;
  onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
  ondatachannel: ((event: RTCDataChannelEvent) => void) | null = null;

  dataChannels: MockRTCDataChannel[] = [];
  addedCandidates: RTCIceCandidate[] = [];

  constructor(_config?: RTCConfiguration) {
    MockRTCPeerConnection.instances.push(this);
  }

  createDataChannel(label: string, _options?: RTCDataChannelInit): MockRTCDataChannel {
    const channel = new MockRTCDataChannel(label);
    this.dataChannels.push(channel);
    return channel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'offer', sdp: 'mock-offer-sdp-v=0\r\no=-' };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: 'mock-answer-sdp-v=0\r\no=-' };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = desc;
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = desc;
  }

  async addIceCandidate(candidate: RTCIceCandidate | RTCIceCandidateInit): Promise<void> {
    this.addedCandidates.push(candidate as RTCIceCandidate);
  }

  close(): void {
    this.connectionState = 'closed';
    for (const channel of this.dataChannels) {
      channel.close();
    }
  }

  simulateConnectionStateChange(state: RTCPeerConnectionState): void {
    this.connectionState = state;
    this.onconnectionstatechange?.(new Event('connectionstatechange'));
  }

  simulateIceConnectionStateChange(state: RTCIceConnectionState): void {
    this.iceConnectionState = state;
    this.oniceconnectionstatechange?.(new Event('iceconnectionstatechange'));
  }

  simulateIceCandidate(candidate: RTCIceCandidateInit): void {
    const event = { candidate: new RTCIceCandidate(candidate) } as RTCPeerConnectionIceEvent;
    this.onicecandidate?.(event);
  }

  simulateDataChannel(channel: MockRTCDataChannel): void {
    this.ondatachannel?.({ channel } as unknown as RTCDataChannelEvent);
  }

  static reset(): void {
    MockRTCPeerConnection.instances = [];
  }
}

// Mock RTCIceCandidate
class MockRTCIceCandidate implements RTCIceCandidate {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  component: RTCIceComponent | null = null;
  foundation: string | null = null;
  port: number | null = null;
  priority: number | null = null;
  address: string | null = null;
  protocol: RTCIceProtocol | null = null;
  relatedAddress: string | null = null;
  relatedPort: number | null = null;
  tcpType: RTCIceTcpCandidateType | null = null;
  type: RTCIceCandidateType | null = null;
  usernameFragment: string | null = null;

  constructor(init?: RTCIceCandidateInit) {
    this.candidate = init?.candidate ?? '';
    this.sdpMid = init?.sdpMid ?? null;
    this.sdpMLineIndex = init?.sdpMLineIndex ?? null;
  }

  toJSON(): RTCIceCandidateInit {
    return {
      candidate: this.candidate,
      sdpMid: this.sdpMid,
      sdpMLineIndex: this.sdpMLineIndex,
    };
  }
}

// Install mocks
const originalRTCPeerConnection = (globalThis as unknown as { RTCPeerConnection?: typeof RTCPeerConnection }).RTCPeerConnection;
const originalRTCIceCandidate = (globalThis as unknown as { RTCIceCandidate?: typeof RTCIceCandidate }).RTCIceCandidate;

(globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = MockRTCPeerConnection;
(globalThis as unknown as { RTCIceCandidate: unknown }).RTCIceCandidate = MockRTCIceCandidate;

// =============================================================================
// Test Helpers
// =============================================================================

function generatePeerId(): PeerId {
  return `peer-${Math.random().toString(36).slice(2, 10)}-${Date.now()}` as PeerId;
}

function resetMocks(): void {
  MockRTCPeerConnection.reset();
}

// =============================================================================
// Tests: WebRTCConnector Class
// =============================================================================

describe('WebRTCConnector', () => {
  it('should create instance with peer ID', () => {
    resetMocks();
    const localPeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);

    expect(connector).toBeDefined();
  });

  it('should accept handlers in constructor', () => {
    resetMocks();
    const localPeerId = generatePeerId();
    let channelOpened = false;

    const connector = new WebRTCConnector(localPeerId, {
      onDataChannelOpen: () => { channelOpened = true; },
    });

    expect(connector).toBeDefined();
  });

  it('should return empty connected peers initially', () => {
    resetMocks();
    const localPeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);
    const peers = connector.getConnectedPeers();

    expect(peers.length).toBe(0);
  });

  it('should return null for unknown peer state', () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const unknownPeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);
    const state = connector.getConnectionState(unknownPeerId);

    expect(state).toBe(null);
  });

  it('createOffer should create peer connection and offer', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);
    const result = await connector.createOffer(remotePeerId);

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value).toBeDefined();
    expect(result.value.includes('mock-offer-sdp')).toBe(true);
    expect(MockRTCPeerConnection.instances.length).toBe(1);
  });

  it('createOffer should fail for existing connection', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);

    const first = await connector.createOffer(remotePeerId);
    expect(isOk(first)).toBe(true);

    const second = await connector.createOffer(remotePeerId);
    expect(isErr(second)).toBe(true);
    if (!isErr(second)) return;
    expect(second.error.message.includes('Already connected')).toBe(true);
  });

  it('handleOffer should create answer', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);
    const result = await connector.handleOffer(remotePeerId, 'remote-offer-sdp');

    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value).toBeDefined();
    expect(result.value.includes('mock-answer-sdp')).toBe(true);
  });

  it('handleOffer should fail for existing connection', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);

    const first = await connector.handleOffer(remotePeerId, 'offer-1');
    expect(isOk(first)).toBe(true);

    const second = await connector.handleOffer(remotePeerId, 'offer-2');
    expect(isErr(second)).toBe(true);
  });

  it('handleAnswer should set remote description', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);

    // First create offer
    await connector.createOffer(remotePeerId);

    // Then handle answer
    const result = await connector.handleAnswer(remotePeerId, 'remote-answer-sdp');

    expect(isOk(result)).toBe(true);

    const pc = MockRTCPeerConnection.instances[0];
    expect(pc.remoteDescription).toBeDefined();
    expect(pc.remoteDescription!.sdp).toBe('remote-answer-sdp');
  });

  it('handleAnswer should fail without prior offer', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);
    const result = await connector.handleAnswer(remotePeerId, 'answer-sdp');

    expect(isErr(result)).toBe(true);
    if (!isErr(result)) return;
    expect(result.error.message.includes('No connection found')).toBe(true);
  });

  it('handleIceCandidate should add candidate', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);

    // Create offer first to establish connection
    await connector.createOffer(remotePeerId);

    // Set remote description (needed for adding candidates)
    const pc = MockRTCPeerConnection.instances[0];
    pc.remoteDescription = { type: 'answer', sdp: 'sdp' };

    const candidate: RTCIceCandidateInit = {
      candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 12345 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
    };

    const result = await connector.handleIceCandidate(remotePeerId, candidate);

    expect(isOk(result)).toBe(true);
    expect(pc.addedCandidates.length).toBe(1);
  });

  it('handleIceCandidate should queue for pending connection', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);

    // Handle ICE without connection - should queue
    const candidate: RTCIceCandidateInit = {
      candidate: 'candidate:1 1 UDP 2130706431 192.168.1.1 12345 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
    };

    const result = await connector.handleIceCandidate(remotePeerId, candidate);

    expect(isOk(result)).toBe(true);
  });

  it('send should fail without data channel', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);

    // Create offer but data channel not open
    await connector.createOffer(remotePeerId);

    const result = await connector.send(remotePeerId, 'test message');

    expect(isErr(result)).toBe(true);
  });

  it('send should send data via open channel', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);
    await connector.createOffer(remotePeerId);

    // Simulate channel opening
    const pc = MockRTCPeerConnection.instances[0];
    const channel = pc.dataChannels[0];
    channel.simulateOpen();

    const result = await connector.send(remotePeerId, 'test message');

    expect(isOk(result)).toBe(true);
    expect(channel.sentMessages.length).toBe(1);
    expect(channel.sentMessages[0]).toBe('test message');
  });

  it('closeConnection should close peer connection', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);
    await connector.createOffer(remotePeerId);

    connector.closeConnection(remotePeerId);

    const pc = MockRTCPeerConnection.instances[0];
    expect(pc.connectionState).toBe('closed');
  });

  it('cleanup should close all connections', async () => {
    resetMocks();
    const localPeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);

    await connector.createOffer(generatePeerId());
    await connector.handleOffer(generatePeerId(), 'offer-sdp');

    expect(MockRTCPeerConnection.instances.length).toBe(2);

    connector.cleanup();

    for (const pc of MockRTCPeerConnection.instances) {
      expect(pc.connectionState).toBe('closed');
    }
  });
});

// =============================================================================
// Tests: Event Handlers
// =============================================================================

describe('WebRTCConnector Event Handlers', () => {
  it('should call onDataChannelOpen handler', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const opened: Array<{ peerId: PeerId; channel: RTCDataChannel }> = [];

    const connector = new WebRTCConnector(localPeerId, {
      onDataChannelOpen: (peerId, channel) => opened.push({ peerId, channel }),
    });

    await connector.createOffer(remotePeerId);

    const pc = MockRTCPeerConnection.instances[0];
    const channel = pc.dataChannels[0];
    channel.simulateOpen();

    expect(opened.length).toBe(1);
    expect(opened[0].peerId).toBe(remotePeerId);
  });

  it('should call onDataChannelClose handler', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const closed: PeerId[] = [];

    const connector = new WebRTCConnector(localPeerId, {
      onDataChannelClose: (peerId) => closed.push(peerId),
    });

    await connector.createOffer(remotePeerId);

    const pc = MockRTCPeerConnection.instances[0];
    const channel = pc.dataChannels[0];
    channel.simulateOpen();
    channel.close();

    expect(closed.length).toBe(1);
    expect(closed[0]).toBe(remotePeerId);
  });

  it('should call onMessage handler', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const messages: Array<{ peerId: PeerId; data: string }> = [];

    const connector = new WebRTCConnector(localPeerId, {
      onMessage: (peerId, data) => messages.push({ peerId, data }),
    });

    await connector.createOffer(remotePeerId);

    const pc = MockRTCPeerConnection.instances[0];
    const channel = pc.dataChannels[0];
    channel.simulateOpen();
    channel.simulateMessage('test message');

    expect(messages.length).toBe(1);
    expect(messages[0].peerId).toBe(remotePeerId);
    expect(messages[0].data).toBe('test message');
  });

  it('should call onConnectionStateChange handler', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const states: Array<{ peerId: PeerId; state: RTCPeerConnectionState }> = [];

    const connector = new WebRTCConnector(localPeerId, {
      onConnectionStateChange: (peerId, state) => states.push({ peerId, state }),
    });

    await connector.createOffer(remotePeerId);

    const pc = MockRTCPeerConnection.instances[0];
    pc.simulateConnectionStateChange('connected');

    expect(states.length).toBe(1);
    expect(states[0].state).toBe('connected');
  });

  it('should call onError handler', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();
    const errors: Array<{ peerId: PeerId; error: Error }> = [];

    const connector = new WebRTCConnector(localPeerId, {
      onError: (peerId, error) => errors.push({ peerId, error }),
    });

    await connector.createOffer(remotePeerId);

    const pc = MockRTCPeerConnection.instances[0];
    const channel = pc.dataChannels[0];
    channel.simulateOpen();
    channel.simulateError();

    expect(errors.length).toBe(1);
    expect(errors[0].peerId).toBe(remotePeerId);
  });

  it('should auto-close on failed connection', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const remotePeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);
    await connector.createOffer(remotePeerId);

    const pc = MockRTCPeerConnection.instances[0];
    pc.simulateConnectionStateChange('failed');

    expect(pc.connectionState).toBe('closed');
  });
});

// =============================================================================
// Tests: Factory Function
// =============================================================================

describe('createWebRTCConnector', () => {
  it('should create instance', () => {
    resetMocks();
    const localPeerId = generatePeerId();

    const connector = createWebRTCConnector(localPeerId);

    expect(connector).toBeDefined();
  });

  it('should accept handlers', () => {
    resetMocks();
    const localPeerId = generatePeerId();

    const connector = createWebRTCConnector(localPeerId, {
      onDataChannelOpen: () => {},
    });

    expect(connector).toBeDefined();
  });
});

// =============================================================================
// Tests: Edge Cases
// =============================================================================

describe('WebRTCConnector Edge Cases', () => {
  it('closeConnection on non-existent peer should not throw', () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const unknownPeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);

    // Should not throw
    connector.closeConnection(unknownPeerId);
  });

  it('send to non-existent peer should fail', async () => {
    resetMocks();
    const localPeerId = generatePeerId();
    const unknownPeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);
    const result = await connector.send(unknownPeerId, 'test');

    expect(isErr(result)).toBe(true);
  });

  it('cleanup should be idempotent', async () => {
    resetMocks();
    const localPeerId = generatePeerId();

    const connector = new WebRTCConnector(localPeerId);
    await connector.createOffer(generatePeerId());

    connector.cleanup();
    connector.cleanup();
    connector.cleanup();

    expect(connector.getConnectedPeers().length).toBe(0);
  });
});
