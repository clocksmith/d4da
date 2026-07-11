/**
 * WebRTC Connection Unit Tests
 *
 * Tests for the WebRTCConnection class which provides peer-to-peer
 * data transfer using WebRTC DataChannels.
 *
 * Note: These tests mock RTCPeerConnection since WebRTC may not be
 * available in all test environments.
 */

import { describe, it, expect } from 'vitest';
import {
  WebRTCConnection,
  createConnection,
  type SignalingMessage,
  type WebRTCEventHandlers,
} from '../webrtc';
import type { PeerId } from '../../catalog/types';
import type { PeerConnectionState, WebRTCConfig } from '../types';
import { createDefaultWebRTCConfig } from '../types';

// =============================================================================
// Mock RTCPeerConnection
// =============================================================================

/**
 * Mock RTCPeerConnection for testing without WebRTC support.
 * Simulates basic WebRTC connection behavior.
 */
class MockRTCPeerConnection {
  connectionState: RTCPeerConnectionState = 'new';
  iceConnectionState: RTCIceConnectionState = 'new';
  localDescription: RTCSessionDescription | null = null;
  remoteDescription: RTCSessionDescription | null = null;

  onicecandidate: ((event: { candidate: RTCIceCandidate | null }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  ondatachannel: ((event: { channel: MockRTCDataChannel }) => void) | null = null;
  onicecandidateerror: ((event: unknown) => void) | null = null;

  dataChannels: MockRTCDataChannel[] = [];
  iceCandidates: RTCIceCandidateInit[] = [];

  constructor(_config?: RTCConfiguration) {
    // Configuration is received but not used in mock
  }

  createDataChannel(label: string, _options?: RTCDataChannelInit): MockRTCDataChannel {
    const channel = new MockRTCDataChannel(label);
    this.dataChannels.push(channel);
    return channel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return {
      type: 'offer',
      sdp: 'mock-offer-sdp',
    };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return {
      type: 'answer',
      sdp: 'mock-answer-sdp',
    };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = desc as RTCSessionDescription;
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.remoteDescription = desc as RTCSessionDescription;
  }

  async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
    this.iceCandidates.push(candidate);
  }

  async getStats(): Promise<RTCStatsReport> {
    return new Map() as unknown as RTCStatsReport;
  }

  close(): void {
    this.connectionState = 'closed';
    this.dataChannels.forEach((ch) => ch.close());
  }

  // Test helpers
  simulateConnected(): void {
    this.connectionState = 'connected';
    this.onconnectionstatechange?.();
  }

  simulateDisconnected(): void {
    this.connectionState = 'disconnected';
    this.onconnectionstatechange?.();
  }

  simulateFailed(): void {
    this.connectionState = 'failed';
    this.onconnectionstatechange?.();
  }

  simulateIceCandidate(candidate: RTCIceCandidateInit): void {
    this.onicecandidate?.({
      candidate: {
        ...candidate,
        toJSON: () => candidate,
      } as RTCIceCandidate,
    });
  }

  simulateDataChannel(channel: MockRTCDataChannel): void {
    this.ondatachannel?.({ channel });
  }
}

/**
 * Mock RTCDataChannel for testing.
 */
class MockRTCDataChannel {
  label: string;
  readyState: RTCDataChannelState = 'connecting';
  binaryType: BinaryType = 'blob';
  bufferedAmount = 0;

  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onmessage: ((event: { data: ArrayBuffer }) => void) | null = null;

  private sentData: ArrayBuffer[] = [];

  constructor(label: string) {
    this.label = label;
  }

  send(data: ArrayBuffer): void {
    if (this.readyState !== 'open') {
      throw new Error('Data channel not open');
    }
    this.sentData.push(data);
  }

  close(): void {
    this.readyState = 'closed';
    this.onclose?.();
  }

  // Test helpers
  simulateOpen(): void {
    this.readyState = 'open';
    this.onopen?.();
  }

  simulateClose(): void {
    this.readyState = 'closed';
    this.onclose?.();
  }

  simulateError(): void {
    this.onerror?.({});
  }

  simulateMessage(data: Uint8Array): void {
    this.onmessage?.({ data: data.buffer as ArrayBuffer });
  }

  getSentData(): ArrayBuffer[] {
    return this.sentData;
  }
}

/**
 * Mock RTCIceCandidate constructor.
 */
class MockRTCIceCandidate {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;

  constructor(init: RTCIceCandidateInit) {
    this.candidate = init.candidate ?? '';
    this.sdpMid = init.sdpMid ?? null;
    this.sdpMLineIndex = init.sdpMLineIndex ?? null;
  }

  toJSON(): RTCIceCandidateInit {
    return {
      candidate: this.candidate,
      sdpMid: this.sdpMid,
      sdpMLineIndex: this.sdpMLineIndex,
    };
  }
}

// =============================================================================
// Mock Setup
// =============================================================================

let originalRTCPeerConnection: typeof RTCPeerConnection | undefined;
let originalRTCIceCandidate: typeof RTCIceCandidate | undefined;
let mockPeerConnections: MockRTCPeerConnection[] = [];

function setupMocks(): void {
  mockPeerConnections = [];

  // Save originals if they exist
  if (typeof globalThis.RTCPeerConnection !== 'undefined') {
    originalRTCPeerConnection = globalThis.RTCPeerConnection;
  }
  if (typeof globalThis.RTCIceCandidate !== 'undefined') {
    originalRTCIceCandidate = globalThis.RTCIceCandidate;
  }

  // Install mocks
  (globalThis as any).RTCPeerConnection = class extends MockRTCPeerConnection {
    constructor(config?: RTCConfiguration) {
      super(config);
      mockPeerConnections.push(this);
    }
  };
  (globalThis as any).RTCIceCandidate = MockRTCIceCandidate;
}

function teardownMocks(): void {
  // Restore originals
  if (originalRTCPeerConnection) {
    (globalThis as any).RTCPeerConnection = originalRTCPeerConnection;
  } else {
    delete (globalThis as any).RTCPeerConnection;
  }

  if (originalRTCIceCandidate) {
    (globalThis as any).RTCIceCandidate = originalRTCIceCandidate;
  } else {
    delete (globalThis as any).RTCIceCandidate;
  }

  mockPeerConnections = [];
}

function getLatestMockPeerConnection(): MockRTCPeerConnection | undefined {
  return mockPeerConnections[mockPeerConnections.length - 1];
}

// =============================================================================
// Test Data Factories
// =============================================================================

function createTestPeerId(suffix: string = ''): PeerId {
  return `peer-${suffix || Math.random().toString(36).slice(2)}` as PeerId;
}

function createTestHandlers(): WebRTCEventHandlers & {
  stateChanges: PeerConnectionState[];
  receivedData: Uint8Array[];
  errors: Error[];
  signals: SignalingMessage[];
} {
  const stateChanges: PeerConnectionState[] = [];
  const receivedData: Uint8Array[] = [];
  const errors: Error[] = [];
  const signals: SignalingMessage[] = [];

  return {
    stateChanges,
    receivedData,
    errors,
    signals,
    onStateChange: (state) => stateChanges.push(state),
    onData: (data) => receivedData.push(data),
    onError: (error) => errors.push(error),
    onSignal: (message) => signals.push(message),
  };
}

// =============================================================================
// Instantiation Tests
// =============================================================================

describe('Instantiation Tests', () => {
  it('WebRTCConnection can be instantiated with peerId only', () => {
    const peerId = createTestPeerId('basic');
    const conn = new WebRTCConnection(peerId);

    expect(conn).toBeDefined();
    expect(conn.getPeerId()).toBe(peerId);
    expect(conn.getState()).toBe('disconnected');
  });

  it('WebRTCConnection can be instantiated with handlers', () => {
    const peerId = createTestPeerId('handlers');
    const handlers = createTestHandlers();
    const conn = new WebRTCConnection(peerId, handlers);

    expect(conn).toBeDefined();
    expect(conn.getPeerId()).toBe(peerId);
  });

  it('WebRTCConnection can be instantiated with custom config', () => {
    const peerId = createTestPeerId('config');
    const handlers = createTestHandlers();
    const config: Partial<WebRTCConfig> = {
      maxMessageSize: 32768,
      connectionTimeout: 15000,
      ordered: true,
    };
    const conn = new WebRTCConnection(peerId, handlers, config);

    expect(conn).toBeDefined();
    expect(conn.getPeerId()).toBe(peerId);
  });

  it('createConnection() factory creates WebRTCConnection', () => {
    const peerId = createTestPeerId('factory');
    const conn = createConnection(peerId);

    expect(conn instanceof WebRTCConnection).toBe(true);
    expect(conn.getPeerId()).toBe(peerId);
  });

  it('createConnection() with handlers', () => {
    const peerId = createTestPeerId('factory-handlers');
    const handlers = createTestHandlers();
    const conn = createConnection(peerId, handlers);

    expect(conn instanceof WebRTCConnection).toBe(true);
    expect(conn.getPeerId()).toBe(peerId);
  });

  it('createConnection() with config', () => {
    const peerId = createTestPeerId('factory-config');
    const handlers = createTestHandlers();
    const config: Partial<WebRTCConfig> = { maxMessageSize: 16384 };
    const conn = createConnection(peerId, handlers, config);

    expect(conn instanceof WebRTCConnection).toBe(true);
  });
});

// =============================================================================
// State Management Tests
// =============================================================================

describe('State Management Tests', () => {
  it('initial state is disconnected', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    expect(conn.getState()).toBe('disconnected');
  });

  it('getState() returns current connection state', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    const state = conn.getState();

    expect(
      ['disconnected', 'connecting', 'connected', 'failed', 'closed'].includes(state)
    ).toBe(true);
  });

  it('getPeerId() returns the peer ID', () => {
    const peerId = createTestPeerId('get-peer');
    const conn = new WebRTCConnection(peerId);

    expect(conn.getPeerId()).toBe(peerId);
  });

  it('close() transitions to closed state', () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      conn.close();

      expect(conn.getState()).toBe('closed');
      expect(handlers.stateChanges.includes('closed')).toBe(true);
    } finally {
      teardownMocks();
    }
  });

  it('state changes trigger onStateChange handler', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      expect(handlers.stateChanges.includes('connecting')).toBe(true);
    } finally {
      teardownMocks();
    }
  });
});

// =============================================================================
// API Method Tests
// =============================================================================

describe('API Method Tests', () => {
  it('WebRTCConnection has createOffer method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    expect(typeof conn.createOffer === 'function').toBe(true);
  });

  it('WebRTCConnection has handleOffer method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    expect(typeof conn.handleOffer === 'function').toBe(true);
  });

  it('WebRTCConnection has handleAnswer method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    expect(typeof conn.handleAnswer === 'function').toBe(true);
  });

  it('WebRTCConnection has handleIceCandidate method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    expect(typeof conn.handleIceCandidate === 'function').toBe(true);
  });

  it('WebRTCConnection has send method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    expect(typeof conn.send === 'function').toBe(true);
  });

  it('WebRTCConnection has getState method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    expect(typeof conn.getState === 'function').toBe(true);
  });

  it('WebRTCConnection has getPeerId method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    expect(typeof conn.getPeerId === 'function').toBe(true);
  });

  it('WebRTCConnection has getStats method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    expect(typeof conn.getStats === 'function').toBe(true);
  });

  it('WebRTCConnection has close method', () => {
    const conn = new WebRTCConnection(createTestPeerId());
    expect(typeof conn.close === 'function').toBe(true);
  });
});

// =============================================================================
// Event Handler Tests
// =============================================================================

describe('Event Handler Tests', () => {
  it('onStateChange is called on state transitions', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      expect(handlers.stateChanges.length > 0).toBe(true);
      expect(handlers.stateChanges[0]).toBe('connecting');
    } finally {
      teardownMocks();
    }
  });

  it('onSignal is called when offer is created', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      expect(handlers.signals.length > 0).toBe(true);
      expect(handlers.signals[0].type).toBe('offer');
      const offerSignal = handlers.signals[0];
      if (offerSignal.type === 'offer') {
        expect(offerSignal.sdp).toBeDefined();
      }
    } finally {
      teardownMocks();
    }
  });

  it('onSignal is called when answer is created', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.handleOffer('remote-offer-sdp');

      const answerSignals = handlers.signals.filter((s) => s.type === 'answer');
      expect(answerSignals.length > 0).toBe(true);
      expect(answerSignals[0].type).toBe('answer');
    } finally {
      teardownMocks();
    }
  });

  it('onSignal is called for ICE candidates', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      expect(mockPc).toBeDefined();

      mockPc!.simulateIceCandidate({
        candidate: 'candidate:123',
        sdpMid: '0',
        sdpMLineIndex: 0,
      });

      const iceSignals = handlers.signals.filter((s) => s.type === 'ice-candidate');
      expect(iceSignals.length > 0).toBe(true);
    } finally {
      teardownMocks();
    }
  });

  it('signals an offer before candidates gathered during setLocalDescription()', async () => {
    setupMocks();
    const originalSetLocalDescription = MockRTCPeerConnection.prototype.setLocalDescription;
    try {
      MockRTCPeerConnection.prototype.setLocalDescription = async function (desc) {
        await originalSetLocalDescription.call(this, desc);
        this.simulateIceCandidate({
          candidate: 'candidate:during-local-description',
          sdpMid: '0',
          sdpMLineIndex: 0,
        });
      };

      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);
      const result = await conn.createOffer();

      expect(result.ok).toBe(true);
      expect(handlers.signals.map((signal) => signal.type)).toEqual([
        'offer',
        'ice-candidate',
      ]);
    } finally {
      MockRTCPeerConnection.prototype.setLocalDescription = originalSetLocalDescription;
      teardownMocks();
    }
  });

  it('signals an answer before candidates gathered during setLocalDescription()', async () => {
    setupMocks();
    const originalSetLocalDescription = MockRTCPeerConnection.prototype.setLocalDescription;
    try {
      MockRTCPeerConnection.prototype.setLocalDescription = async function (desc) {
        await originalSetLocalDescription.call(this, desc);
        this.simulateIceCandidate({
          candidate: 'candidate:during-local-description',
          sdpMid: '0',
          sdpMLineIndex: 0,
        });
      };

      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);
      const result = await conn.handleOffer('remote-offer-sdp');

      expect(result.ok).toBe(true);
      expect(handlers.signals.map((signal) => signal.type)).toEqual([
        'answer',
        'ice-candidate',
      ]);
    } finally {
      MockRTCPeerConnection.prototype.setLocalDescription = originalSetLocalDescription;
      teardownMocks();
    }
  });

  it('onError is called on connection failure', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      expect(mockPc).toBeDefined();
      mockPc!.simulateFailed();

      expect(handlers.errors.length > 0).toBe(true);
      expect(handlers.stateChanges.includes('failed')).toBe(true);
    } finally {
      teardownMocks();
    }
  });

  it('connection works without handlers', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());
      const result = await conn.createOffer();

      // Should not throw
      expect(result.ok).toBe(true);
    } finally {
      teardownMocks();
    }
  });
});

// =============================================================================
// Offer/Answer/ICE Handling Tests
// =============================================================================

describe('Offer/Answer/ICE Tests', () => {
  it('createOffer() returns success result', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());
      const result = await conn.createOffer();

      expect(result.ok).toBe(true);
      expect(conn.getState()).toBe('connecting');
    } finally {
      teardownMocks();
    }
  });

  it('handleOffer() returns success result', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());
      const result = await conn.handleOffer('remote-sdp');

      expect(result.ok).toBe(true);
      expect(conn.getState()).toBe('connecting');
    } finally {
      teardownMocks();
    }
  });

  it('handleAnswer() requires existing peer connection', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      // Try to handle answer without creating offer first
      const result = await conn.handleAnswer('answer-sdp');

      expect(!result.ok).toBe(true);
      if (!result.ok) {
        expect(result.error.message.includes('No peer connection')).toBe(true);
      }
    } finally {
      teardownMocks();
    }
  });

  it('handleAnswer() succeeds after createOffer()', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      await conn.createOffer();
      const result = await conn.handleAnswer('answer-sdp');

      expect(result.ok).toBe(true);
    } finally {
      teardownMocks();
    }
  });

  it('handleIceCandidate() queues candidates received before an offer', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      const result = await conn.handleIceCandidate({
        candidate: 'candidate:123',
        sdpMid: '0',
        sdpMLineIndex: 0,
      });

      expect(result.ok).toBe(true);

      const offerResult = await conn.handleOffer('remote-sdp');
      expect(offerResult.ok).toBe(true);
      expect(mockPeerConnections[0].iceCandidates).toHaveLength(1);
      expect(mockPeerConnections[0].iceCandidates[0].candidate).toBe('candidate:123');
    } finally {
      teardownMocks();
    }
  });

  it('handleIceCandidate() waits for the answer before adding candidates', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      await conn.createOffer();
      const result = await conn.handleIceCandidate({
        candidate: 'candidate:123',
        sdpMid: '0',
        sdpMLineIndex: 0,
      });

      expect(result.ok).toBe(true);
      expect(mockPeerConnections[0].iceCandidates).toHaveLength(0);

      const answerResult = await conn.handleAnswer('answer-sdp');
      expect(answerResult.ok).toBe(true);
      expect(mockPeerConnections[0].iceCandidates).toHaveLength(1);
    } finally {
      teardownMocks();
    }
  });

  it('offer includes peerId in from field', async () => {
    setupMocks();
    try {
      const peerId = createTestPeerId('from-test');
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(peerId, handlers);

      await conn.createOffer();

      const offer = handlers.signals.find((s) => s.type === 'offer');
      expect(offer).toBeDefined();
      expect(offer!.from).toBe(peerId);
    } finally {
      teardownMocks();
    }
  });

  it('answer includes peerId in from field', async () => {
    setupMocks();
    try {
      const peerId = createTestPeerId('from-test');
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(peerId, handlers);

      await conn.handleOffer('offer-sdp');

      const answer = handlers.signals.find((s) => s.type === 'answer');
      expect(answer).toBeDefined();
      expect(answer!.from).toBe(peerId);
    } finally {
      teardownMocks();
    }
  });
});

// =============================================================================
// Data Channel Send Tests
// =============================================================================

describe('Send Tests', () => {
  it('configures binary data channels to deliver ArrayBuffer payloads', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());
      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      expect(mockPc?.dataChannels[0].binaryType).toBe('arraybuffer');
    } finally {
      teardownMocks();
    }
  });

  it('send() fails when data channel not open', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());
      const data = new Uint8Array([1, 2, 3]);

      const result = await conn.send(data);

      expect(!result.ok).toBe(true);
      if (!result.ok) {
        expect(result.error.message.includes('not open')).toBe(true);
      }
    } finally {
      teardownMocks();
    }
  });

  it('send() fragments oversized messages within the frame limit', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const config = { maxMessageSize: 100 };
      const conn = new WebRTCConnection(createTestPeerId(), handlers, config);

      await conn.createOffer();

      // Simulate open data channel: first open the data channel itself,
      // then simulate the peer connection becoming connected
      const mockPc = getLatestMockPeerConnection();
      expect(mockPc).toBeDefined();
      // Open the data channel so readyState becomes 'open'
      if (mockPc!.dataChannels.length > 0) {
        mockPc!.dataChannels[0].simulateOpen();
      }
      mockPc!.simulateConnected();

      // Try to send oversized data
      const largeData = new Uint8Array(200);
      const result = await conn.send(largeData);

      expect(result.ok).toBe(true);
      const frames = mockPc!.dataChannels[0].getSentData();
      expect(frames.length).toBeGreaterThan(1);
      expect(frames.every((frame) => frame.byteLength <= config.maxMessageSize)).toBe(true);
    } finally {
      teardownMocks();
    }
  });

  it('send() reassembles fragmented messages for the receiver', async () => {
    setupMocks();
    try {
      const sender = new WebRTCConnection(createTestPeerId(), {}, { maxMessageSize: 100 });

      await sender.createOffer();
      const senderPc = getLatestMockPeerConnection();
      senderPc!.dataChannels[0].simulateOpen();

      const original = new Uint8Array(250).map((_, index) => index % 251);
      const sendResult = await sender.send(original);
      expect(sendResult.ok).toBe(true);

      const handlers = createTestHandlers();
      const receiver = new WebRTCConnection(createTestPeerId(), handlers, { maxMessageSize: 100 });
      await receiver.handleOffer('offer-sdp');
      const receiverPc = getLatestMockPeerConnection();
      const receiverChannel = new MockRTCDataChannel('data');
      receiverPc!.simulateDataChannel(receiverChannel);

      for (const frame of senderPc!.dataChannels[0].getSentData()) {
        receiverChannel.simulateMessage(new Uint8Array(frame));
      }

      expect(handlers.receivedData).toHaveLength(1);
      expect(handlers.receivedData[0]).toEqual(original);
    } finally {
      teardownMocks();
    }
  });

  it('send() with empty data', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      // Without open channel, this should fail with "not open" error
      const emptyData = new Uint8Array(0);
      const result = await conn.send(emptyData);

      expect(!result.ok).toBe(true);
    } finally {
      teardownMocks();
    }
  });
});

// =============================================================================
// Connection Timeout Tests
// =============================================================================

describe('Timeout Tests', () => {
  it('connection timeout is configurable', () => {
    const config = createDefaultWebRTCConfig();
    expect(config.connectionTimeout).toBe(30000);

    const customConfig = createDefaultWebRTCConfig({ connectionTimeout: 5000 });
    expect(customConfig.connectionTimeout).toBe(5000);
  });

  it('connection timeout triggers failed state', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      // Use very short timeout for testing
      const conn = new WebRTCConnection(createTestPeerId(), handlers, {
        connectionTimeout: 50,
      });

      await conn.createOffer();

      // Wait for timeout
      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(handlers.stateChanges.includes('failed')).toBe(true);
      expect(handlers.errors.some((e) => e.message.includes('timeout'))).toBe(true);
    } finally {
      teardownMocks();
    }
  });

  it('successful connection clears timeout', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers, {
        connectionTimeout: 100,
      });

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      expect(mockPc).toBeDefined();
      mockPc!.simulateConnected();
      mockPc!.dataChannels[0].simulateOpen();

      // Wait past the timeout
      await new Promise((resolve) => setTimeout(resolve, 150));

      // Should still be connected, not failed
      expect(conn.getState()).toBe('connected');
      expect(!handlers.errors.some((e) => e.message.includes('timeout'))).toBe(true);
    } finally {
      teardownMocks();
    }
  });
});

// =============================================================================
// Cleanup Tests
// =============================================================================

describe('Cleanup Tests', () => {
  it('close() cleans up peer connection', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      expect(mockPc).toBeDefined();

      conn.close();

      expect(mockPc!.connectionState).toBe('closed');
      expect(conn.getState()).toBe('closed');
    } finally {
      teardownMocks();
    }
  });

  it('close() can be called multiple times', () => {
    const conn = new WebRTCConnection(createTestPeerId());

    conn.close();
    conn.close();
    conn.close();

    expect(conn.getState()).toBe('closed');
  });

  it('close() can be called without creating connection', () => {
    const conn = new WebRTCConnection(createTestPeerId());

    // Should not throw
    conn.close();
    expect(conn.getState()).toBe('closed');
  });

  it('close() emits state change once', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      conn.close();
      conn.close();

      const closedCount = handlers.stateChanges.filter((s) => s === 'closed').length;
      expect(closedCount).toBe(1);
    } finally {
      teardownMocks();
    }
  });

  it('getStats() returns null after close', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      await conn.createOffer();
      conn.close();

      const result = await conn.getStats();

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe(null);
      }
    } finally {
      teardownMocks();
    }
  });
});

// =============================================================================
// Stats Tests
// =============================================================================

describe('Stats Tests', () => {
  it('getStats() returns null without connection', async () => {
    const conn = new WebRTCConnection(createTestPeerId());

    const result = await conn.getStats();

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toBe(null);
    }
  });

  it('getStats() returns stats with active connection', async () => {
    setupMocks();
    try {
      const conn = new WebRTCConnection(createTestPeerId());

      await conn.createOffer();

      const result = await conn.getStats();

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBeDefined();
      }
    } finally {
      teardownMocks();
    }
  });
});

// =============================================================================
// Type Safety Tests
// =============================================================================

describe('Type Safety Tests', () => {
  it('SignalingMessage type covers all cases', () => {
    const offer: SignalingMessage = {
      type: 'offer',
      sdp: 'sdp',
      from: 'peer' as PeerId,
    };
    const answer: SignalingMessage = {
      type: 'answer',
      sdp: 'sdp',
      from: 'peer' as PeerId,
    };
    const ice: SignalingMessage = {
      type: 'ice-candidate',
      candidate: { candidate: '' },
      from: 'peer' as PeerId,
    };

    expect(offer.type).toBe('offer');
    expect(answer.type).toBe('answer');
    expect(ice.type).toBe('ice-candidate');
  });

  it('WebRTCEventHandlers properties are optional', () => {
    const handlers: WebRTCEventHandlers = {};

    expect(handlers.onStateChange).toBe(undefined);
    expect(handlers.onData).toBe(undefined);
    expect(handlers.onError).toBe(undefined);
    expect(handlers.onSignal).toBe(undefined);
  });

  it('PeerConnectionState type is valid', () => {
    const states: PeerConnectionState[] = [
      'disconnected',
      'connecting',
      'connected',
      'failed',
      'closed',
    ];

    expect(states.length).toBe(5);
    expect(states.every((s) => typeof s === 'string')).toBe(true);
  });
});

// =============================================================================
// Config Tests
// =============================================================================

describe('Config Tests', () => {
  it('createDefaultWebRTCConfig() returns valid config', () => {
    const config = createDefaultWebRTCConfig();

    expect(Array.isArray(config.iceServers)).toBe(true);
    expect(config.iceServers.length > 0).toBe(true);
    expect(config.iceServers.length).toBeLessThan(5);
    expect(config.iceTransportPolicy).toBe('all');
    expect(config.maxMessageSize).toBe(65536);
    expect(config.connectionTimeout).toBe(30000);
    expect(config.ordered).toBe(true);
    expect(config.maxRetransmits).toBeUndefined();
  });

  it('createDefaultWebRTCConfig() accepts overrides', () => {
    const config = createDefaultWebRTCConfig({
      maxMessageSize: 32768,
      ordered: true,
    });

    expect(config.maxMessageSize).toBe(32768);
    expect(config.ordered).toBe(true);
    // Other values should be defaults
    expect(config.connectionTimeout).toBe(30000);
  });

  it('WebRTCConnection uses provided config', async () => {
    setupMocks();
    try {
      const config: Partial<WebRTCConfig> = {
        maxMessageSize: 1024,
      };
      const conn = new WebRTCConnection(createTestPeerId(), {}, config);

      await conn.createOffer();

      // Try to send data larger than config limit
      const largeData = new Uint8Array(2048);
      const result = await conn.send(largeData);

      expect(!result.ok).toBe(true);
    } finally {
      teardownMocks();
    }
  });
});

// =============================================================================
// Edge Case Tests
// =============================================================================

describe('Edge Case Tests', () => {
  it('handles connection state transitions correctly', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      expect(mockPc).toBeDefined();

      // The peer connection alone is not send-ready.
      mockPc!.simulateConnected();
      expect(handlers.stateChanges.includes('connected')).toBe(false);

      mockPc!.dataChannels[0].simulateOpen();
      expect(handlers.stateChanges.includes('connected')).toBe(true);

      mockPc!.simulateDisconnected();
      expect(handlers.stateChanges.includes('disconnected')).toBe(true);
    } finally {
      teardownMocks();
    }
  });

  it('handles rapid state changes', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      expect(mockPc).toBeDefined();

      // Rapid state changes
      mockPc!.simulateConnected();
      mockPc!.dataChannels[0].simulateOpen();
      mockPc!.simulateDisconnected();
      mockPc!.simulateConnected();
      mockPc!.simulateFailed();

      // Should not throw, all states should be recorded
      expect(handlers.stateChanges.length >= 4).toBe(true);
    } finally {
      teardownMocks();
    }
  });

  it('same state change does not trigger duplicate handler call', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.createOffer();

      const mockPc = getLatestMockPeerConnection();
      expect(mockPc).toBeDefined();

      mockPc!.simulateConnected();
      mockPc!.dataChannels[0].simulateOpen();
      mockPc!.dataChannels[0].simulateOpen();
      mockPc!.dataChannels[0].simulateOpen();

      const connectedCount = handlers.stateChanges.filter((s) => s === 'connected').length;
      expect(connectedCount).toBe(1);
    } finally {
      teardownMocks();
    }
  });

  it('handles ondatachannel for responder', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.handleOffer('offer-sdp');

      const mockPc = getLatestMockPeerConnection();
      expect(mockPc).toBeDefined();

      // Simulate incoming data channel (for responder)
      const incomingChannel = new MockRTCDataChannel('incoming');
      mockPc!.simulateDataChannel(incomingChannel);

      // Simulate channel open
      incomingChannel.simulateOpen();

      expect(handlers.stateChanges.includes('connected')).toBe(true);
    } finally {
      teardownMocks();
    }
  });

  it('handles data channel messages', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.handleOffer('offer-sdp');

      const mockPc = getLatestMockPeerConnection();
      expect(mockPc).toBeDefined();

      const incomingChannel = new MockRTCDataChannel('data');
      mockPc!.simulateDataChannel(incomingChannel);
      incomingChannel.simulateOpen();

      // Simulate incoming message
      const testData = new Uint8Array([1, 2, 3, 4, 5]);
      incomingChannel.simulateMessage(testData);

      expect(handlers.receivedData.length).toBe(1);
      expect(handlers.receivedData[0].length).toBe(5);
    } finally {
      teardownMocks();
    }
  });

  it('handles data channel errors', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.handleOffer('offer-sdp');

      const mockPc = getLatestMockPeerConnection();
      expect(mockPc).toBeDefined();

      const incomingChannel = new MockRTCDataChannel('data');
      mockPc!.simulateDataChannel(incomingChannel);
      incomingChannel.simulateOpen();
      incomingChannel.simulateError();

      expect(handlers.errors.length > 0).toBe(true);
    } finally {
      teardownMocks();
    }
  });

  it('handles data channel close', async () => {
    setupMocks();
    try {
      const handlers = createTestHandlers();
      const conn = new WebRTCConnection(createTestPeerId(), handlers);

      await conn.handleOffer('offer-sdp');

      const mockPc = getLatestMockPeerConnection();
      expect(mockPc).toBeDefined();

      const incomingChannel = new MockRTCDataChannel('data');
      mockPc!.simulateDataChannel(incomingChannel);
      incomingChannel.simulateOpen();
      incomingChannel.simulateClose();

      expect(handlers.stateChanges.includes('disconnected')).toBe(true);
    } finally {
      teardownMocks();
    }
  });
});
